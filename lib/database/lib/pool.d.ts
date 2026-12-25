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
import { type MigrationFiles, type MigrationQueryResult } from './migrations.js';
/** The platform's failover window: the time a production server takes to
 *  answer again after a restart (DB-L0-03). The boot walk starts no
 *  attempt past it, measured from its first. */
export declare const DEFAULT_FAILOVER_WINDOW_MS = 120000;
/** Each connect's bound, so a request path whose connect meets a restart
 *  answers its own error rather than waiting on the network. */
export declare const DEFAULT_CONNECT_TIMEOUT_MS = 5000;
/** The boot walk's wait between attempts. */
export declare const BOOT_RETRY_MS = 1000;
/** The code of the boot walk's rejection when a lost connection outlasts the
 *  window. */
export declare const FAILOVER_WINDOW_ENDED = "failover_window_ended";
/**
 * Whether an error is a lost connection: the class a restart produces and
 * the boot walk retries. A refusal the server answered on a live session, a
 * failed migration file or a rejected password among them, is not one. An
 * error carrying an `errors` list, as a connect to several addresses
 * rejects, is one where any of its members is.
 */
export declare function isConnectionLoss(error: unknown): boolean;
/** A listener for a driver's `error` event. */
export type ErrorListener = (error: Error) => void;
/** `pg`'s query-config object, the members this module's surface types: the
 *  ones the test double's `DoubleQueryConfig` reads with `pg`'s results, so
 *  a data layer typed against either pool calls the other alike. The pool
 *  hands the object to the driver unchanged, and `pg` reads every member it
 *  knows, these and others such as `rowMode` and `types`, which the double
 *  refuses and this type leaves out. */
export interface DriverQueryConfig {
    text: string;
    values?: unknown[];
    name?: string;
    queryMode?: 'extended';
    query_timeout?: number;
}
/** One checked-out client of the driver's pool: the `pg` client's surface
 *  this module reads. `on` and `removeListener` are the event emitter's, and
 *  a client without them carries no listener. */
export interface DriverClient {
    query(text: string | DriverQueryConfig, values?: unknown[]): Promise<MigrationQueryResult>;
    release(error?: Error | boolean): void;
    on?(event: 'error', listener: ErrorListener): unknown;
    removeListener?(event: 'error', listener: ErrorListener): unknown;
}
/** The driver's pool, as the consumer's factory builds it: the `pg.Pool`
 *  surface this module reads. */
export interface DriverPool<C extends DriverClient = DriverClient> {
    connect(): Promise<C>;
    query(text: string | DriverQueryConfig, values?: unknown[]): Promise<MigrationQueryResult>;
    end(): Promise<void>;
    on(event: 'error', listener: ErrorListener): unknown;
}
/** The two settings the factory builds the driver's pool from, named as the
 *  `pg.Pool` options name them, so a factory spreads them into its options. */
export interface DriverPoolSettings {
    max: number;
    connectionTimeoutMillis: number;
}
export interface FailoverPoolOptions<P extends DriverPool = DriverPool> {
    /** The consumer's factory: builds the driver's pool from the settings,
     *  called once. */
    connect: (settings: DriverPoolSettings) => P;
    /** The pool's maximum, the plan's `connection_limit` the composer read
     *  from `APP_DATABASE_CONNECTION_LIMIT`: a positive integer. */
    max: number;
    /** The failover window in milliseconds; 120,000 by default. */
    windowMs?: number;
    /** Each connect's bound in milliseconds; 5,000 by default. */
    connectTimeoutMs?: number;
    /** Hears each session the server or the network ended, an idle client's
     *  and a checked-out one's. A listener that throws is read as having
     *  heard. */
    onConnectionLoss?: ErrorListener;
}
/** The pool `createFailoverPool` answers: the `pg.Pool` surface a data layer
 *  consumes, the driver's pool beneath it, and the settings it was built
 *  with, which `bootWalk` reads its window from. */
export interface FailoverPool<P extends DriverPool = DriverPool> {
    /** The driver pool's `query`, a text or a query-config object handed over unchanged. */
    query(text: string | DriverQueryConfig, values?: unknown[]): Promise<MigrationQueryResult>;
    /** A client of the driver's pool, its error listener installed until its release. */
    connect(): Promise<DriverClient>;
    end(): Promise<void>;
    /** The pool the factory built, for what this surface does not carry. */
    readonly driverPool: P;
    readonly max: number;
    readonly windowMs: number;
    readonly connectTimeoutMs: number;
}
/** The boot walk's rejection when a lost connection outlasts the window,
 *  its `cause` the last loss. */
export declare class FailoverPoolError extends Error {
    readonly code: typeof FAILOVER_WINDOW_ENDED;
    constructor(message: string, options: {
        cause: unknown;
    });
}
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
export declare function createFailoverPool<P extends DriverPool>(options: FailoverPoolOptions<P>): FailoverPool<P>;
/** The pool `bootWalk` checks its client out of: any pool of the `pg.Pool`
 *  shape, its window read where it is a failover pool. */
export interface BootPool {
    connect(): Promise<DriverClient>;
    readonly windowMs?: number;
}
export interface BootWalkOptions {
    /** Hears each lost attempt the walk retries, with its number from 1. */
    onRetry?: (error: unknown, attempt: number) => void;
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
export declare function bootWalk(pool: BootPool, files: MigrationFiles, options?: BootWalkOptions): Promise<string[]>;
