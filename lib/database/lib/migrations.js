/**
 * The boot migration walk (DB-L0-03): ordered `.sql` files applied once
 * each, recorded in the ledger table, each file applied and recorded in its
 * own transaction. The caller invokes the walk at boot and refuses to serve
 * when it throws (database.md, Integration Invariants and Default Policy).
 *
 * Concurrently starting replicas do not race it, because every transaction
 * of the walk opens by taking one advisory lock for that transaction alone
 * (`pg_advisory_xact_lock`). The server releases such a lock at the
 * transaction's COMMIT or ROLLBACK, so the walk never unlocks, and nothing
 * of it rests on session state between two transactions. That is what lets
 * it run through a pooler in transaction mode, which may hand each
 * transaction a different server connection. The ledger is made and read in
 * the walk's first transaction. A file's own transaction reads that file's
 * ledger row again under the lock, since another replica may have applied
 * it while this one waited.
 *
 * The seams are the caller's: `query` is one client's query surface, so the
 * statements of one transaction ride one connection, and `files` lists and
 * reads the application's migration files. The caller releases that client
 * with any failure the walk throws, so a pool discards a session a failed
 * rollback left inside a transaction. The module reads no environment,
 * names no application, and imports only Node's `crypto` for the files'
 * content hash; the PostgreSQL session behind `query` is why the package
 * declares `platforms: [server]` (FTR-L0-62; SVC-L0-02).
 *
 * The ledger records each applied file's content hash beside its name, so
 * a file edited after a database recorded it refuses the walk rather than
 * being skipped unseen (DB-L0-03; #2374).
 */
import { createHash } from 'node:crypto';
/** The ledger table's contract name (database.md, State and Data). */
export const MIGRATIONS_LEDGER_TABLE = 'schema_migrations';
/** The number of hex characters of each hash a refusal names. */
const HASH_PREFIX_LENGTH = 12;
/**
 * The walk's refusal of a recorded migration file whose content changed
 * after a database recorded it (DB-L0-03). It names the file and the first
 * twelve hex characters of the recorded and the current hash, and its
 * `detail` and message name the remedy. Nothing ran: the walk refuses
 * before any file, so the caller's start fails as for a failed file.
 */
export class MigrationEditedError extends Error {
    file;
    recorded;
    current;
    code = 'migration_edited';
    /** The remedy, in words a builder acts on. */
    detail;
    constructor(
    /** The edited file's name, as the ledger records it. */
    file, 
    /** The recorded hash's first twelve hex characters. */
    recorded, 
    /** The current file's hash's first twelve hex characters. */
    current) {
        const detail = 'add a new migration file for the change and never edit an applied one; ' +
            'where only the development database recorded the file, clear the development database ' +
            '(clear_development_database) so the next start applies the edited file';
        super(`migration ${file} was edited after the database recorded it ` +
            `(recorded sha256 ${recorded}, now ${current}): ${detail}`);
        this.file = file;
        this.recorded = recorded;
        this.current = current;
        this.name = 'MigrationEditedError';
        this.detail = detail;
    }
}
/** The advisory lock's contract key, hashed by `hashtext` on the server
 *  (database.md, Integration Invariants and Default Policy). A walk of an
 *  earlier version takes the same key for its session, and the server makes
 *  the two kinds of lock on one key wait for each other, so an old walk and
 *  a new one starting together still take turns. */
export const MIGRATIONS_LOCK_KEY = 'mark_one_database_migrations';
/** The statement that takes the walk's lock for the open transaction. */
const LOCK_STATEMENT = `SELECT pg_advisory_xact_lock(hashtext('${MIGRATIONS_LOCK_KEY}'))`;
/** A file's text without one leading U+FEFF, the one place the walk reads
 *  that character as a byte-order mark (integration.md, the Migration
 *  function reference). */
function withoutLeadingBom(text) {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
/** The content hash of a file as the walk runs it: the text without one
 *  leading byte-order mark, CRLF and a lone CR read as LF, SHA-256 as
 *  lowercase hex. A checkout that rewrites line ends, such as Git's
 *  `autocrlf` on Windows, therefore reads the hash the commit holds. */
function contentHash(text) {
    return createHash('sha256')
        .update(withoutLeadingBom(text).replace(/\r\n?/g, '\n'), 'utf8')
        .digest('hex');
}
/**
 * Run `body` inside one transaction that takes the walk's lock first, commit
 * it, and answer what `body` answers. A failure rolls the transaction back,
 * which ends the lock, and is thrown on; a rollback that fails adds nothing
 * to the failure already propagating, which is the one the caller releases
 * its client with.
 */
async function underLock(query, body) {
    await query('BEGIN');
    try {
        await query(LOCK_STATEMENT);
        const answer = await body();
        await query('COMMIT');
        return answer;
    }
    catch (e) {
        try {
            await query('ROLLBACK');
        }
        catch {
            // the throw below carries the failure; a refused rollback adds nothing
        }
        throw e;
    }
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
export async function applyMigrations(query, files) {
    const absent = await underLock(query, async () => {
        await query(`CREATE TABLE IF NOT EXISTS ${MIGRATIONS_LEDGER_TABLE} (name text PRIMARY KEY, applied timestamptz NOT NULL DEFAULT now())`);
        // The hash column, added in place so a ledger written before it gains
        // it at its next start; the lock serializes the add like the rest. The
        // column is read from the catalogue first and the ALTER sent only where
        // it is absent: an ALTER takes the table's exclusive lock before it
        // reads IF NOT EXISTS, so it would wait behind any session holding a
        // lock on the ledger, an account export's share lock among them, at
        // every start and before any migration file could set lock_timeout.
        const column = await query(`SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('${MIGRATIONS_LEDGER_TABLE}') AND attname = 'sha256' AND NOT attisdropped`);
        if (column.rows.length === 0) {
            await query(`ALTER TABLE ${MIGRATIONS_LEDGER_TABLE} ADD COLUMN IF NOT EXISTS sha256 text`);
        }
        const ledger = await query(`SELECT name, sha256 FROM ${MIGRATIONS_LEDGER_TABLE}`);
        const recorded = new Map();
        for (const row of ledger.rows) {
            recorded.set(row.name, typeof row.sha256 === 'string' ? row.sha256 : null);
        }
        const names = (await files.list()).filter((n) => n.endsWith('.sql')).sort();
        const backfills = [];
        // Every recorded file is checked before any file runs, so an edited
        // file refuses the walk with nothing applied after it.
        for (const name of names) {
            if (!recorded.has(name))
                continue;
            const current = contentHash(await files.read(name));
            const stored = recorded.get(name);
            if (stored === null || stored === undefined) {
                backfills.push([name, current]);
            }
            else if (stored !== current) {
                throw new MigrationEditedError(name, stored.slice(0, HASH_PREFIX_LENGTH), current.slice(0, HASH_PREFIX_LENGTH));
            }
        }
        for (const [name, hash] of backfills) {
            await query(`UPDATE ${MIGRATIONS_LEDGER_TABLE} SET sha256 = $2 WHERE name = $1 AND sha256 IS NULL`, [name, hash]);
        }
        return names.filter((name) => !recorded.has(name));
    });
    const appliedNow = [];
    for (const name of absent) {
        const text = await files.read(name);
        const sql = withoutLeadingBom(text);
        const hash = contentHash(text);
        const applied = await underLock(query, async () => {
            // The ledger was read in an earlier transaction, and the lock was free
            // between that one and this: another walk may have applied this file.
            const row = await query(`SELECT sha256 FROM ${MIGRATIONS_LEDGER_TABLE} WHERE name = $1`, [name]);
            if (row.rows.length > 0) {
                const stored = row.rows[0].sha256;
                if (typeof stored === 'string' && stored !== hash) {
                    throw new MigrationEditedError(name, stored.slice(0, HASH_PREFIX_LENGTH), hash.slice(0, HASH_PREFIX_LENGTH));
                }
                return false;
            }
            await query(sql);
            await query(`INSERT INTO ${MIGRATIONS_LEDGER_TABLE} (name, sha256) VALUES ($1, $2)`, [name, hash]);
            return true;
        });
        if (applied)
            appliedNow.push(name);
    }
    return appliedNow;
}
