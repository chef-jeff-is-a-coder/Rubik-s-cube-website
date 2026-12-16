// src/db.mjs: the database pool, migrations, and the profiles and solves data layer.
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { bootWalk, createFailoverPool, migrationsFrom } from '@turnzero/database';

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));
const HEALTH_READ_MS = 2_000;
const LIST_LIMIT = 5000;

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

    async username(owner) {
      const { rows } = await pool.query('SELECT username FROM "profiles" WHERE owner = $1', [owner]);
      return rows[0]?.username ?? null;
    },

    // Sets or changes the owner's username. Returns 'taken' when someone else holds it, ignoring case.
    async setUsername(owner, username) {
      try {
        await pool.query(
          `INSERT INTO "profiles" (owner, username) VALUES ($1, $2)
           ON CONFLICT (owner) DO UPDATE SET username = EXCLUDED.username`,
          [owner, username],
        );
        return 'ok';
      } catch (error) {
        if (error?.code === '23505') return 'taken';
        throw error;
      }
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
