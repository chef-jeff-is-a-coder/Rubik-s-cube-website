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
import { type MigrationFiles } from './migrations.js';
/** The migration files reader, served from the main entry too (DB-03), so a
 *  test reads its migration folder through the function its process reads it with. */
export { migrationsFrom } from './files.js';
/** One field of an engine's answer, named as PGlite and node-pg both name it. */
export interface EngineField {
    name: string;
    dataTypeID: number;
}
/** The engine's answer for one statement — PGlite's `Results`, read structurally. */
export interface EngineResult {
    rows: Array<Record<string, unknown>>;
    fields?: EngineField[];
    /** The statement's command word, `SELECT`, `INSERT`, `CREATE`. */
    command?: string;
    /** The command tag's count for this statement alone; absent where the tag carries none. */
    rowCount?: number;
    /** Cumulative across the statements of one `exec`; never read here. */
    affectedRows?: number;
}
/** The per-call options the double hands the engine: parsers, and for a
 *  parameterized statement serializers, keyed by type OID. */
export interface EngineQueryOptions {
    parsers?: Record<number, (value: string) => unknown>;
    serializers?: Record<number, (value: unknown) => string>;
}
/**
 * The embedded engine, structurally: the members of a PGlite instance the
 * double reads. The engine package is `@electric-sql/pglite`, installed by
 * the application as a development dependency at 0.5.8, the version the
 * double is proved against, and constructed in the test as
 * `new PGlite()` from `import { PGlite } from '@electric-sql/pglite'`; this
 * package declares no dependency on it. `query` is the extended protocol
 * over one statement, `exec` the simple protocol over a text of one or more statements answering one
 * result per statement, `close` ends the engine, and `waitReady`, where
 * present, resolves once the engine has booted.
 */
export interface DatabaseEngine {
    query(sql: string, params?: unknown[], options?: EngineQueryOptions): Promise<EngineResult>;
    exec(sql: string, options?: EngineQueryOptions): Promise<EngineResult[]>;
    close?(): Promise<void>;
    waitReady?: Promise<unknown>;
}
/** The double's own refusals; the schema's refusals are the engine's SQLSTATEs.
 *  The `query_` names each refuse one member of node-pg's query-config
 *  object the double does not reproduce, or an object it cannot read. */
export type DatabaseDoubleRefusal = 'engine_required' | 'session_held' | 'pool_ended' | 'query_text_required' | 'query_row_mode_unsupported' | 'query_types_unsupported' | 'query_binary_unsupported' | 'query_callback_unsupported' | 'query_submittable_unsupported';
/** An error the double throws, carrying the refusal name as `code`. */
export declare class DatabaseDoubleError extends Error {
    readonly code: DatabaseDoubleRefusal;
    constructor(code: DatabaseDoubleRefusal, message: string);
}
/** node-pg's result envelope, the members an application reads. */
export interface DoubleQueryResult {
    rows: Array<Record<string, unknown>>;
    /** The command tag's count per statement; null where the tag carries none. */
    rowCount: number | null;
    command: string;
    fields: EngineField[];
}
/** node-pg's query-config object, the members the double reads with node-pg's
 *  results; the failover pool's `DriverQueryConfig` names the same members.
 *  `values` given beside the object replace its own. A `name` or
 *  `queryMode: 'extended'` sends the text through the extended protocol, so
 *  a text of several statements is refused 42601, and a name reused for
 *  another text rejects as node-pg rejects it. `query_timeout` is accepted
 *  and never fires: the engine answers inside the test's own thread. */
export interface DoubleQueryConfig {
    text: string;
    values?: unknown[];
    name?: string;
    queryMode?: 'extended';
    query_timeout?: number;
}
/** A checked-out client: the one session until `release()`. An error passed
 *  to `release`, as node-pg's signature admits, is ignored: the one session
 *  goes back as a plain release returns it. */
export interface DoubleClient {
    query(text: string | DoubleQueryConfig, values?: unknown[]): Promise<DoubleQueryResult>;
    release(error?: unknown): void;
}
/** The `pg.Pool` surface an application consumes. */
export interface DoublePool {
    query(text: string | DoubleQueryConfig, values?: unknown[]): Promise<DoubleQueryResult>;
    connect(): Promise<DoubleClient>;
    end(): Promise<void>;
}
export interface DatabaseDoubleOptions {
    /** The engine the test constructed, a PGlite instance from `@electric-sql/pglite` 0.5.8, the application's development dependency. */
    engine: DatabaseEngine;
    /** The application's migration files, applied at construction through the package's walk. */
    files?: MigrationFiles;
    /** The bound a `pool.query` or `connect()` waits on a checked-out client before refusing `session_held`; 5000 ms by default. */
    waitMs?: number;
}
export interface DatabaseDouble {
    pool: DoublePool;
    /** The migration file names the construction-time walk applied, in apply order. */
    applied: string[];
    /** Every statement issued through the pool or a client, in the package suite's encoding. */
    statements: string[];
    /** Truncate every public table but the ledger, identities restarted. */
    reset(): Promise<void>;
    /** End the engine. */
    close(): Promise<void>;
}
/** The default bound on a wait for the session. */
export declare const DEFAULT_WAIT_MS = 5000;
/** The type OIDs whose parsers the double aligns with node-pg's defaults. */
export declare const ALIGNED_TYPE_OIDS: {
    readonly int8: 20;
    readonly int8Array: 1016;
    readonly bytea: 17;
    readonly date: 1082;
};
/** The scripted session's encoding, which the package suite reads. */
export declare function encodeStatement(text: string, values?: unknown[]): string;
/**
 * Construct the double over the test's engine, the migration files applied
 * through the package's walk over one checked-out client, and answer the
 * pool, what the walk applied, the recording, `reset`, and `close`. The
 * engine is a PGlite instance from `@electric-sql/pglite`, which the
 * application installs as a development dependency at 0.5.8:
 * `npm install --save-dev @electric-sql/pglite@0.5.8`.
 */
export declare function createDatabaseDouble(options: DatabaseDoubleOptions): Promise<DatabaseDouble>;
