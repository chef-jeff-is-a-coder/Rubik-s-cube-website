/**
 * The database package's test double (DB-L0-06, the promise; DB-01, the
 * module's contract; FTR-L0-26 as amended, test-double reference code served
 * at the package's `testing` subpath): a `pg.Pool`-shaped pool over an
 * injected embedded PostgreSQL engine — a PGlite instance the test
 * constructs from `@electric-sql/pglite`, the application's development
 * dependency at 0.5.8 — with the application's migration files applied through the
 * package's own boot walk (DB-L0-03), so an application's tests run its
 * data layer over PostgreSQL's own semantics with no server in the loop.
 *
 * The engine is injected, never imported: the package declares no
 * dependency, the module is typed against the structural `DatabaseEngine`
 * interface a PGlite instance satisfies, and a missing or malformed engine
 * refuses at once by name (`engine_required`). One probe statement,
 * `SELECT 1`, runs on the engine before the walk and refuses by the same
 * name an engine whose answer carries no `rows` array or no numeric
 * `rowCount`: the envelope below reads the count per statement from the
 * engine's answer, so an engine version lacking that member would pass the
 * structural check and report null counts silently; the probe is the
 * double's own and is not recorded. The module reads no environment, names
 * no application (FTR-L0-98), and imports only the package's own walk and
 * its migration files reader, `migrationsFrom(dir)`, which it re-exports
 * beside the factory (DB-03); the engine is why the module shares the
 * package's `platforms: [server]` home.
 *
 * What the pool reproduces of node-pg, and why:
 * - One session, handed to one caller at a time. `connect()` checks the
 *   session out and every `pool.query` takes the same turn, in arrival
 *   order, so two callers never interleave `BEGIN` and `COMMIT` on the one
 *   session (measured: two interleaved transactions on one PGlite session
 *   commit as one). A caller holding a client uses that client's `query`; a
 *   `pool.query` or a second `connect()` issued meanwhile waits for the
 *   release, and a wait past `waitMs` refuses by name (`session_held`)
 *   rather than hanging.
 * - The envelope follows node-pg's, not the engine's: `rowCount` is the
 *   command tag's count per statement, which the engine answers per
 *   statement, and null where the tag carries none (`CREATE`, `BEGIN`,
 *   `COMMIT`), never the engine's `affectedRows`, which accumulates across
 *   the statements of one multi-statement text; `rows`, `fields`, and
 *   `command` pass through.
 * - A statement with values runs through the engine's extended-protocol
 *   `query`, and one without through the simple-protocol `exec`, the last
 *   statement's envelope answered, so a multi-statement migration file runs
 *   whole as it does through node-pg's simple protocol.
 * - `query` takes node-pg's query-config object beside the text form, read
 *   as node-pg reads it: `values` given beside the object replace its own,
 *   and a `name`, `queryMode: 'extended'`, or `rows` sends the text through
 *   the extended protocol as node-pg prepares it, a name reused for another
 *   text rejecting with node-pg's own message. `query_timeout` and `portal`
 *   are accepted and change nothing: the engine answers inside the test's
 *   own thread, so no read timeout could fire before its answer. A member
 *   that would change what node-pg answers and the engine cannot reproduce
 *   refuses by a name of its own rather than answering another shape:
 *   `rowMode: 'array'`, `types`, `binary`, a callback, a submittable, and an
 *   object with no text.
 * - Type parsers installed per call align four types with node-pg's default
 *   parsers where the engine's differ: `int8` (OID 20) answers a string,
 *   `int8[]` (OID 1016) strings, `bytea` (OID 17) a `Buffer`, and `date`
 *   (OID 1082) local midnight, so `count(*)` reads alike on both. `interval`
 *   is not aligned; the contract's Verification section lists that and the
 *   double's other limits, one sentence each.
 * - `statements` records every statement a caller issued through the pool
 *   or a checked-out client, the walk's included, in the package suite's
 *   encoding: the text, or `<text> -- <JSON values>` where values rode it.
 *   `reset()`'s own two statements are the double's housekeeping and are
 *   not recorded.
 * - `reset()` runs `TRUNCATE ... RESTART IDENTITY CASCADE` over every table
 *   of the public schema but the ledger. `end()` refuses further checkouts
 *   by name (`pool_ended`) and leaves the engine open, because the engine is
 *   the test's to close; `close()` ends the engine.
 */
import { MIGRATIONS_LEDGER_TABLE, applyMigrations } from './migrations.js';
/** The migration files reader, served from the main entry too (DB-03), so a
 *  test reads its migration folder through the function its process reads it with. */
export { migrationsFrom } from './files.js';
/** An error the double throws, carrying the refusal name as `code`. */
export class DatabaseDoubleError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'DatabaseDoubleError';
        this.code = code;
    }
}
/** The default bound on a wait for the session. */
export const DEFAULT_WAIT_MS = 5000;
/** The type OIDs whose parsers the double aligns with node-pg's defaults. */
export const ALIGNED_TYPE_OIDS = { int8: 20, int8Array: 1016, bytea: 17, date: 1082 };
/** `{1,2,NULL}` as node-pg's `int8[]` parser answers it: strings, null for NULL. */
function parseInt8Array(text) {
    const inner = text.trim().replace(/^\{/, '').replace(/\}$/, '');
    if (inner === '')
        return [];
    return inner.split(',').map((item) => (item === 'NULL' ? null : item.replace(/^"(.*)"$/, '$1')));
}
/** `\x…` hex text as node-pg's `bytea` parser answers it: a `Buffer`. */
function parseBytea(text) {
    return text.startsWith('\\x') ? Buffer.from(text.slice(2), 'hex') : Buffer.from(text, 'binary');
}
/** `YYYY-MM-DD` as node-pg's default `date` parser answers it: local midnight. */
function parseDate(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : text;
}
const parsers = {
    [ALIGNED_TYPE_OIDS.int8]: (value) => value,
    [ALIGNED_TYPE_OIDS.int8Array]: parseInt8Array,
    [ALIGNED_TYPE_OIDS.bytea]: parseBytea,
    [ALIGNED_TYPE_OIDS.date]: parseDate,
};
/** The `boolean` type's OID, whose parameter the engine's own serializer
 *  would judge before the engine reads it. */
const BOOL_OID = 16;
/** A `boolean` parameter as node-pg sends it: a JS boolean as `true` or
 *  `false`, an object with its own `toPostgres()` as what that answers, and
 *  any other value as its text, so the engine parses the text and
 *  refuses one it cannot read with 22P02 (DB-01), where PGlite's own
 *  serializer would throw an error carrying no SQLSTATE. */
function serializeBoolean(value) {
    if (typeof value === 'boolean')
        return value ? 'true' : 'false';
    const own = value?.toPostgres;
    if (typeof own === 'function')
        return serializeBoolean(own.call(value));
    if (value instanceof Date)
        return value.toISOString();
    if (typeof value === 'object')
        return JSON.stringify(value);
    return String(value);
}
const serializers = {
    [BOOL_OID]: serializeBoolean,
};
/** The scripted session's encoding, which the package suite reads. */
export function encodeStatement(text, values) {
    return values && values.length > 0 ? `${text} -- ${JSON.stringify(values)}` : text;
}
const envelope = (result) => ({
    rows: result?.rows ?? [],
    rowCount: typeof result?.rowCount === 'number' ? result.rowCount : null,
    command: result?.command ?? '',
    fields: result?.fields ?? [],
});
const refuseMember = (code, what) => new DatabaseDoubleError(code, `the database double does not reproduce ${what} — pass a text, or { text, values }, and read the rows node-pg answers by default`);
/**
 * A call's arguments read as node-pg's `Query` reads them (pg's
 * `normalizeQueryConfig`): a text, or a query-config object whose `values`
 * the second argument replaces where it is given. A member that would change
 * node-pg's answer to one the engine cannot give refuses by its own name.
 */
function statementOf(config, values) {
    if (typeof values === 'function')
        throw refuseMember('query_callback_unsupported', 'a callback: query answers a promise');
    if (typeof config === 'string')
        return { text: config, values: values, extended: false };
    if (typeof config !== 'object' || config === null) {
        throw new DatabaseDoubleError('query_text_required', 'query needs a text, or a query-config object whose text is a string');
    }
    const given = config;
    if (typeof given.submit === 'function')
        throw refuseMember('query_submittable_unsupported', 'a submittable such as a cursor or a stream');
    if (given.callback != null)
        throw refuseMember('query_callback_unsupported', 'a callback: query answers a promise');
    if (typeof given.text !== 'string') {
        throw new DatabaseDoubleError('query_text_required', 'query needs a text, or a query-config object whose text is a string; a name alone, re-running a prepared statement, is not reproduced');
    }
    if (given.rowMode === 'array')
        throw refuseMember('query_row_mode_unsupported', "rowMode: 'array', rows as arrays");
    if (given.types != null)
        throw refuseMember('query_types_unsupported', 'types, the per-query type parsers');
    if (given.binary)
        throw refuseMember('query_binary_unsupported', 'binary, results in the binary format');
    // node-pg prepares on any truthy name and keys its statements by the name as a string.
    const name = given.name ? String(given.name) : undefined;
    return {
        text: given.text,
        values: (values ? values : given.values),
        extended: given.queryMode === 'extended' || name !== undefined || Boolean(given.rows),
        name,
    };
}
/**
 * One session handed to one holder at a time, the waiters admitted in
 * arrival order, a wait past the bound refused by name.
 */
function turns(waitMs) {
    let held = false;
    const waiting = [];
    const release = () => {
        const next = waiting.shift();
        if (next) {
            clearTimeout(next.timer);
            next.admit();
        }
        else {
            held = false;
        }
    };
    const once = () => {
        let done = false;
        return () => {
            if (done)
                return;
            done = true;
            release();
        };
    };
    const acquire = () => {
        if (!held) {
            held = true;
            return Promise.resolve(once());
        }
        return new Promise((resolve, reject) => {
            const waiter = {
                admit: () => resolve(once()),
                timer: setTimeout(() => {
                    const at = waiting.indexOf(waiter);
                    if (at >= 0)
                        waiting.splice(at, 1);
                    reject(new DatabaseDoubleError('session_held', `the session has been checked out for more than ${waitMs} ms — a caller holding a client queries through that client`));
                }, waitMs),
            };
            waiting.push(waiter);
        });
    };
    return { acquire };
}
const isEngine = (engine) => typeof engine === 'object' &&
    engine !== null &&
    typeof engine.query === 'function' &&
    typeof engine.exec === 'function';
/** The one statement run on the engine before the walk, to read the shape of its answer. */
const PROBE_STATEMENT = 'SELECT 1';
/** The engine version the double is proved against, the one the contract names. */
const PROVED_ENGINE_VERSION = '0.5.8';
/**
 * What the probe's answer lacks of the members the envelope reads — the
 * `rows` array, or the per-statement numeric `rowCount` an older engine
 * answers only as the cumulative `affectedRows` — or null where it lacks
 * neither.
 */
const probeLacks = (answer) => {
    if (typeof answer !== 'object' || answer === null || !Array.isArray(answer.rows))
        return 'rows array';
    if (typeof answer.rowCount !== 'number')
        return 'numeric rowCount';
    return null;
};
/**
 * Construct the double over the test's engine, the migration files applied
 * through the package's walk over one checked-out client, and answer the
 * pool, what the walk applied, the recording, `reset`, and `close`. The
 * engine is a PGlite instance from `@electric-sql/pglite`, which the
 * application installs as a development dependency at 0.5.8:
 * `npm install --save-dev @electric-sql/pglite@0.5.8`.
 */
export async function createDatabaseDouble(options) {
    const engine = options?.engine;
    if (!isEngine(engine)) {
        throw new DatabaseDoubleError('engine_required', 'createDatabaseDouble needs an engine with query and exec — construct a PGlite instance in the test and pass it as `engine`');
    }
    if (engine.waitReady)
        await engine.waitReady;
    const lacks = probeLacks(await engine.query(PROBE_STATEMENT));
    if (lacks !== null) {
        throw new DatabaseDoubleError('engine_required', 'createDatabaseDouble needs an engine whose answer carries rows and a numeric rowCount per statement — the answer to `' +
            PROBE_STATEMENT +
            '` carries no ' +
            lacks +
            '; the double is proved against @electric-sql/pglite ' +
            PROVED_ENGINE_VERSION +
            ', so install that version as a development dependency and pass a PGlite instance as `engine`');
    }
    const waitMs = options.waitMs ?? DEFAULT_WAIT_MS;
    const statements = [];
    const { acquire } = turns(waitMs);
    let ended = false;
    /** The prepared statements' texts by name: node-pg keeps them per
     *  connection, and the double has one session. */
    const prepared = new Map();
    /** One statement on the session: recorded, routed by protocol, parsed, enveloped. */
    const run = async ({ text, values, extended, name }, record = true) => {
        if (name !== undefined && prepared.has(name) && prepared.get(name) !== text) {
            throw new Error(`Prepared statements must be unique - '${name}' was used for a different statement`);
        }
        if (record)
            statements.push(encodeStatement(text, values));
        const hasValues = Boolean(values && values.length > 0);
        if (!hasValues && !extended) {
            const results = await engine.exec(text, { parsers });
            return envelope(results[results.length - 1]);
        }
        const result = envelope(await engine.query(text, hasValues ? values : undefined, hasValues ? { parsers, serializers } : { parsers }));
        // A name is recorded as prepared once its statement has answered.
        if (name !== undefined)
            prepared.set(name, text);
        return result;
    };
    const refuseEnded = () => new DatabaseDoubleError('pool_ended', 'the pool has ended — construct a new double, or close the engine');
    /** A turn on the session for one statement. */
    const turn = async (statement, record = true) => {
        if (ended)
            throw refuseEnded();
        const release = await acquire();
        try {
            return await run(statement, record);
        }
        finally {
            release();
        }
    };
    const connect = async () => {
        if (ended)
            throw refuseEnded();
        const release = await acquire();
        let released = false;
        return {
            // A released client's query takes its own turn, as a client back in a
            // pool would; a held client's runs on the session it holds.
            query: async (config, values) => {
                const statement = statementOf(config, values);
                return released ? turn(statement) : run(statement);
            },
            release: () => {
                if (released)
                    return;
                released = true;
                release();
            },
        };
    };
    const pool = {
        query: async (config, values) => turn(statementOf(config, values)),
        connect,
        end: async () => {
            ended = true;
        },
    };
    let applied = [];
    if (options.files) {
        const client = await connect();
        try {
            applied = await applyMigrations(client.query, options.files);
        }
        finally {
            client.release();
        }
    }
    const reset = async () => {
        statements.length = 0;
        const tables = await turn({
            text: `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> $1 ORDER BY tablename`,
            values: [MIGRATIONS_LEDGER_TABLE],
            extended: false,
        }, false);
        const names = tables.rows.map((row) => `"${String(row.tablename).replace(/"/g, '""')}"`);
        if (names.length === 0)
            return;
        await turn({ text: `TRUNCATE TABLE ${names.join(', ')} RESTART IDENTITY CASCADE`, extended: false }, false);
    };
    const close = async () => {
        ended = true;
        if (typeof engine.close === 'function')
            await engine.close();
    };
    return { pool, applied, statements, reset, close };
}
