/** The ledger table's contract name (database.md, State and Data). */
export declare const MIGRATIONS_LEDGER_TABLE = "schema_migrations";
/**
 * The walk's refusal of a recorded migration file whose content changed
 * after a database recorded it (DB-L0-03). It names the file and the first
 * twelve hex characters of the recorded and the current hash, and its
 * `detail` and message name the remedy. Nothing ran: the walk refuses
 * before any file, so the caller's start fails as for a failed file.
 */
export declare class MigrationEditedError extends Error {
    /** The edited file's name, as the ledger records it. */
    readonly file: string;
    /** The recorded hash's first twelve hex characters. */
    readonly recorded: string;
    /** The current file's hash's first twelve hex characters. */
    readonly current: string;
    readonly code = "migration_edited";
    /** The remedy, in words a builder acts on. */
    readonly detail: string;
    constructor(
    /** The edited file's name, as the ledger records it. */
    file: string, 
    /** The recorded hash's first twelve hex characters. */
    recorded: string, 
    /** The current file's hash's first twelve hex characters. */
    current: string);
}
/** The advisory lock's contract key, hashed by `hashtext` on the server
 *  (database.md, Integration Invariants and Default Policy). A walk of an
 *  earlier version takes the same key for its session, and the server makes
 *  the two kinds of lock on one key wait for each other, so an old walk and
 *  a new one starting together still take turns. */
export declare const MIGRATIONS_LOCK_KEY = "mark_one_database_migrations";
export interface MigrationQueryResult {
    rows: Array<Record<string, unknown>>;
}
/** One connection's query surface: statement text plus optional values. */
export type MigrationQuery = (text: string, values?: unknown[]) => Promise<MigrationQueryResult>;
/** The application's migration files: names listed, content read by name. */
export interface MigrationFiles {
    list(): string[] | Promise<string[]>;
    read(name: string): string | Promise<string>;
}
/**
 * Apply every `.sql` file the ledger does not record, in name order, and
 * answer the names this call applied.
 *
 * The first transaction makes the ledger where it is absent and reads it.
 * Before any file runs, each listed file the ledger records is read and
 * hashed: a recorded hash that differs refuses the walk with
 * `MigrationEditedError`, and a row recorded with no hash, as a ledger
 * written before the hash holds, takes the current file's hash. A recorded
 * name with no file listed is skipped.
 *
 * Each new file then runs in a transaction of its own, which reads the
 * file's ledger row again under the lock. A row found there was written by
 * another walk while this one waited: the file is skipped and its name is
 * not answered, or, where that row's hash differs from this file's, the walk
 * refuses with `MigrationEditedError`. Otherwise the file runs and is
 * recorded with its hash, and the transaction commits. A failing file rolls
 * its own transaction back and throws, the caller's refuse-to-serve; the
 * files committed before it stay applied and recorded. A COMMIT that fails
 * throws too (integration.md, the Migration function reference).
 *
 * Non-`.sql` names are ignored, so a directory listing can be passed
 * unfiltered. One leading byte-order mark (U+FEFF) is stripped from each
 * file's text before it runs, because an editor that saves UTF-8 with a BOM
 * would otherwise hand the server a statement it refuses; a U+FEFF anywhere
 * else is passed as written, and the ledger records the file's name as for
 * any file, its hash read without the leading mark.
 */
export declare function applyMigrations(query: MigrationQuery, files: MigrationFiles): Promise<string[]>;
