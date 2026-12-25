/**
 * The failover pool (DB-02; DB-L0-03's failover clause): the live pool an
 * application composes once at its process entry, and the boot walk that
 * retries the migration walk across the platform's failover window.
 *
 * A restart of the server ends every session it held, and the server
 * answers no connection until it is ready again, inside the platform's
 * failover window of 120 seconds. Three things keep a
 * process alive across it, and this module holds all three so no consumer
 * builds them by hand: a listener for the pool's `error` event, which the
 * `pg` pool emits for an idle client whose session ended; a listener on each
 * checked-out client, which `pg` emits on when that client's session ends;
 * and a bound on each connect, so a request path answers its own error
 * rather than waiting the window out. An `error` event with no listener ends
 * a Node process, which is what the two listeners prevent.
 *
 * The driver is the consumer's: `createFailoverPool` takes a factory that
 * builds the driver's pool from the two settings this module owns, the
 * maximum and the connect bound, so the module imports no driver and the
 * package keeps `dependencies: []`. `max` is the one place the connection
 * limit enters: the process entry's composer reads it from
 * `APP_DATABASE_CONNECTION_LIMIT`, and this module reads no environment
 * variable (integration.md, the connection setting). It imports the
 * package's own walk and nothing else, starts no timer beyond the boot
 * walk's wait between attempts, registers no process hook, and names no
 * application.
 */
import { applyMigrations } from './migrations.js';
/** The platform's failover window: the time a production server takes to
 *  answer again after a restart (DB-L0-03). The boot walk starts no
 *  attempt past it, measured from its first. */
export const DEFAULT_FAILOVER_WINDOW_MS = 120_000;
/** Each connect's bound, so a request path whose connect meets a restart
 *  answers its own error rather than waiting on the network. */
export const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;
/** The boot walk's wait between attempts. */
export const BOOT_RETRY_MS = 1_000;
/** The code of the boot walk's rejection when a lost connection outlasts the
 *  window. */
export const FAILOVER_WINDOW_ENDED = 'failover_window_ended';
/** Node's socket error codes for a connection refused or ended, and
 *  PostgreSQL's SQLSTATE codes for a terminated session (57P01), a crash
 *  shutdown (57P02), a server starting or recovering (57P03), and the
 *  connection-exception class (08000, 08001, 08003, 08006). */
const LOSS_CODES = new Set([
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'EPIPE',
    'EHOSTUNREACH',
    'ENETUNREACH',
    'EAI_AGAIN',
    '57P01',
    '57P02',
    '57P03',
    '08000',
    '08001',
    '08003',
    '08006',
]);
/** `pg`'s messages for the same class, which it raises with no code. */
const LOSS_MESSAGES = [
    'Connection terminated unexpectedly',
    'Connection terminated due to connection timeout',
    'Client has encountered a connection error and is not queryable',
    'timeout exceeded when trying to connect',
];
/**
 * Whether an error is a lost connection: the class a restart produces and
 * the boot walk retries. A refusal the server answered on a live session, a
 * failed migration file or a rejected password among them, is not one. An
 * error carrying an `errors` list, as a connect to several addresses
 * rejects, is one where any of its members is.
 */
export function isConnectionLoss(error) {
    if (error === null || typeof error !== 'object')
        return false;
    const { code, message, errors } = error;
    if (typeof code === 'string' && LOSS_CODES.has(code))
        return true;
    if (typeof message === 'string' && LOSS_MESSAGES.some((m) => message.includes(m)))
        return true;
    return Array.isArray(errors) && errors.some(isConnectionLoss);
}
/** The boot walk's rejection when a lost connection outlasts the window,
 *  its `cause` the last loss. */
export class FailoverPoolError extends Error {
    code;
    constructor(message, options) {
        super(message, options);
        this.name = 'FailoverPoolError';
        this.code = FAILOVER_WINDOW_ENDED;
    }
}
const isPositiveInteger = (value) => typeof value === 'number' && Number.isInteger(value) && value > 0;
const settingOf = (name, value, fallback) => {
    if (value === undefined)
        return fallback;
    if (!isPositiveInteger(value))
        throw new TypeError(`createFailoverPool: ${name} must be a positive integer of milliseconds, not ${String(value)}`);
    return value;
};
/**
 * The live pool. Calls `connect` once with `{ max, connectionTimeoutMillis }`
 * and answers a pool over the driver's pool it builds, with these listeners
 * installed: one for the driver pool's `error` event, and at each checkout
 * one for the client's, removed at that client's release. Each hands the
 * ended session's error to `onConnectionLoss`. A checked-out client whose
 * session ended goes back to the driver's pool with that error at its
 * release, even where the caller releases it plainly, so the driver's pool
 * discards it; the statement in flight still rejects to its caller, and the
 * next checkout opens a new connection.
 */
export function createFailoverPool(options) {
    const settings = options ?? {};
    const { connect, max, onConnectionLoss } = settings;
    if (typeof connect !== 'function')
        throw new TypeError('createFailoverPool: connect must be the factory that builds the driver\'s pool');
    if (!isPositiveInteger(max))
        throw new TypeError(`createFailoverPool: max must be a positive integer, the plan's connection_limit, not ${String(max)}`);
    if (onConnectionLoss !== undefined && typeof onConnectionLoss !== 'function')
        throw new TypeError('createFailoverPool: onConnectionLoss must be a function where it is given');
    const windowMs = settingOf('windowMs', settings.windowMs, DEFAULT_FAILOVER_WINDOW_MS);
    const connectTimeoutMs = settingOf('connectTimeoutMs', settings.connectTimeoutMs, DEFAULT_CONNECT_TIMEOUT_MS);
    const report = (error) => {
        try {
            onConnectionLoss?.(error);
        }
        catch {
            // A throw here would escape the driver's emit and end the process,
            // which is what the listener exists to prevent.
        }
    };
    const driverPool = connect({ max, connectionTimeoutMillis: connectTimeoutMs });
    if (!driverPool || typeof driverPool.connect !== 'function' || typeof driverPool.query !== 'function' || typeof driverPool.end !== 'function' || typeof driverPool.on !== 'function') {
        throw new TypeError('createFailoverPool: the factory answered no pool with connect, query, end, and on');
    }
    driverPool.on('error', report);
    return {
        query: (text, values) => driverPool.query(text, values),
        async connect() {
            const client = await driverPool.connect();
            let lost;
            const listener = (error) => {
                lost ??= error;
                report(error);
            };
            if (typeof client.on === 'function')
                client.on('error', listener);
            const release = client.release;
            client.release = (error) => {
                client.release = release;
                if (typeof client.removeListener === 'function')
                    client.removeListener('error', listener);
                return release.call(client, error || lost);
            };
            return client;
        },
        end: () => driverPool.end(),
        driverPool,
        max,
        windowMs,
        connectTimeoutMs,
    };
}
/** One attempt: a client checked out, the walk run over it, the client
 *  released plainly where the walk answers and with its failure where it
 *  throws, so the pool discards a session the server ended or that a
 *  failed rollback left inside a transaction (integration.md, the walk). */
async function walkOnce(pool, files) {
    const client = await pool.connect();
    let applied;
    try {
        applied = await applyMigrations((text, values) => client.query(text, values), files);
    }
    catch (error) {
        client.release(error instanceof Error ? error : true);
        throw error;
    }
    client.release();
    return applied;
}
/**
 * The boot walk across the failover window. Runs the package's walk over one
 * checked-out client and answers the names it applied. Where the attempt
 * fails with a lost connection, it waits `BOOT_RETRY_MS` and tries again, and
 * starts no attempt past the pool's window from the first; a loss at the
 * window's end rejects with a `FailoverPoolError` whose code is
 * `failover_window_ended`, its cause the last loss. Any other failure
 * rejects at once, unchanged, and the process entry refuses to serve. A pool
 * that carries no window, the test double's among them, is read at the
 * default window. The re-run is safe: each file commits with its ledger row
 * in one transaction, and the lock ends with that transaction. The wait's timer
 * is not unref'd: before `listen`, it is what keeps the process alive
 * through the window.
 */
export async function bootWalk(pool, files, options = {}) {
    const windowMs = isPositiveInteger(pool.windowMs) ? pool.windowMs : DEFAULT_FAILOVER_WINDOW_MS;
    const deadline = Date.now() + windowMs;
    for (let attempt = 1;; attempt += 1) {
        try {
            return await walkOnce(pool, files);
        }
        catch (error) {
            if (!isConnectionLoss(error))
                throw error;
            if (Date.now() + BOOT_RETRY_MS > deadline) {
                const detail = error instanceof Error ? error.message : String(error);
                throw new FailoverPoolError(`the database answered no connection within the failover window of ${windowMs} ms (${attempt} attempts); the last loss: ${detail}`, { cause: error });
            }
            options.onRetry?.(error, attempt);
            await new Promise((resolve) => setTimeout(resolve, BOOT_RETRY_MS));
            // A late timer or a callback that took the time can end the wait past
            // the window: then no attempt starts (DB-02; issue 12688).
            if (Date.now() > deadline) {
                const detail = error instanceof Error ? error.message : String(error);
                throw new FailoverPoolError(`the database answered no connection within the failover window of ${windowMs} ms (${attempt} attempts); the last loss: ${detail}`, { cause: error });
            }
        }
    }
}
