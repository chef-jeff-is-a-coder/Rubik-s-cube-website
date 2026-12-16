// src/db.mjs: the database pool, migrations, and the accounts, sessions and solves data layer.
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { bootWalk, createFailoverPool, migrationsFrom } from '@turnzero/database';

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));
const HEALTH_READ_MS = 2_000;
const LIST_LIMIT = 5000;
export const MAX_WRONG_PINS = 5;
export const LOCK_MINUTES = 15;

export function openLivePool() {
  const url = process.env.APP_DATABASE_URL;
  if (!url) throw new Error('APP_DATABASE_URL is not set');
  const limit = process.env.APP_DATABASE_CONNECTION_LIMIT ?? '';
  const max = /^[1-9][0-9]*$/.test(limit) ? Number(limit) : 1;
  return createFailoverPool({
    connect: (settings) => new pg.Pool({ connectionString: url, ...settings }),
    max,
    onConnectionLoss: (error) => console.warn('database session ended:', error.message),
  });
}

export function migrate(pool) {
  return bootWalk(pool, migrationsFrom(MIGRATIONS), {
    onRetry: (error, attempt) => {
      if (attempt === 1) console.warn('database unreachable at start; retrying:', error.message);
    },
  });
}

// A row as the page uses it: time in seconds, date as an ISO string.
const asSolve = (row) => ({
  id: row.id,
  time: row.time_ms / 1000,
  scramble: row.scramble ?? '',
  caseId: row.case_id ?? undefined,
  date: new Date(row.created_at).toISOString(),
});

export function createDataLayer(pool) {
  return {
    async reachable() {
      let timer;
      const late = new Promise((resolve) => { timer = setTimeout(resolve, HEALTH_READ_MS, 'late'); });
      try {
        return (await Promise.race([pool.query('SELECT 1'), late])) !== 'late';
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    },

    // Creates an account. Returns 'taken' when the username is in use, ignoring case.
    async createAccount(id, username, pinHash, pinSalt) {
      try {
        await pool.query(
          'INSERT INTO "accounts" (id, username, pin_hash, pin_salt) VALUES ($1, $2, $3, $4)',
          [id, username, pinHash, pinSalt],
        );
        return 'ok';
      } catch (error) {
        if (error?.code === '23505') return 'taken';
        throw error;
      }
    },

    async accountByUsername(username) {
      const { rows } = await pool.query(
        `SELECT id, username, pin_hash, pin_salt, locked_until > now() AS locked
           FROM "accounts" WHERE lower(username) = lower($1)`,
        [username],
      );
      return rows[0] ?? null;
    },

    // A wrong PIN: the fifth in a row locks the account for LOCK_MINUTES.
    async recordWrongPin(id) {
      await pool.query(
        `UPDATE "accounts" SET
           locked_until = CASE WHEN failed_pins + 1 >= ${MAX_WRONG_PINS} THEN now() + interval '${LOCK_MINUTES} minutes' ELSE locked_until END,
           failed_pins = CASE WHEN failed_pins + 1 >= ${MAX_WRONG_PINS} THEN 0 ELSE failed_pins + 1 END
         WHERE id = $1`,
        [id],
      );
    },

    async clearWrongPins(id) {
      await pool.query('UPDATE "accounts" SET failed_pins = 0, locked_until = NULL WHERE id = $1', [id]);
    },

    async createSession(tokenHash, accountId, days) {
      await pool.query('DELETE FROM "sessions" WHERE expires_at < now()');
      await pool.query(
        `INSERT INTO "sessions" (token_hash, account_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`,
        [tokenHash, accountId, days],
      );
    },

    // The account behind a session token's hash, or null when it is unknown or expired.
    async sessionAccount(tokenHash) {
      const { rows } = await pool.query(
        `SELECT a.id, a.username FROM "sessions" s JOIN "accounts" a ON a.id = s.account_id
          WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [tokenHash],
      );
      return rows[0] ?? null;
    },

    async deleteSession(tokenHash) {
      await pool.query('DELETE FROM "sessions" WHERE token_hash = $1', [tokenHash]);
    },

    // Oldest first, the order the page keeps.
    async listSolves(owner, mode) {
      const { rows } = await pool.query(
        `SELECT * FROM (
           SELECT id, time_ms, scramble, case_id, created_at FROM "solves"
            WHERE owner = $1 AND mode = $2 ORDER BY created_at DESC, id DESC LIMIT ${LIST_LIMIT}
         ) recent ORDER BY created_at, id`,
        [owner, mode],
      );
      return rows.map(asSolve);
    },

    // Adds solves, skipping any id the owner already has. Returns how many were new.
    async addSolves(owner, mode, solves) {
      if (!solves.length) return 0;
      const values = [];
      const params = [owner, mode];
      for (const solve of solves) {
        const at = params.length;
        params.push(solve.id, solve.timeMs, solve.scramble, solve.caseId, solve.date);
        values.push(`($1, $${at + 1}, $2, $${at + 2}, $${at + 3}, $${at + 4}, $${at + 5})`);
      }
      const { rowCount } = await pool.query(
        `INSERT INTO "solves" (owner, id, mode, time_ms, scramble, case_id, created_at)
         VALUES ${values.join(', ')} ON CONFLICT (owner, id) DO NOTHING`,
        params,
      );
      return rowCount;
    },

    async deleteSolve(owner, id) {
      const { rowCount } = await pool.query('DELETE FROM "solves" WHERE owner = $1 AND id = $2', [owner, id]);
      return rowCount === 1;
    },

    async clearMode(owner, mode) {
      const { rowCount } = await pool.query('DELETE FROM "solves" WHERE owner = $1 AND mode = $2', [owner, mode]);
      return rowCount;
    },
  };
}
