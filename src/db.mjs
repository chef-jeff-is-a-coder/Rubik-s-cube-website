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

    async saveBattle(b) {
      await pool.query(
        `INSERT INTO "battles" (id, player_a, player_b, scrambles, a_times, b_times, a_average, b_average, winner, forfeit_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [b.id, b.playerA, b.playerB, b.scrambles, b.aTimes, b.bTimes, b.aAverage, b.bAverage, b.winner, b.forfeitBy, b.createdAt],
      );
    },

    // The account's win/loss/tie record and its 20 most recent battles, from its own side.
    async battleHistory(accountId) {
      const record = await pool.query(
        `SELECT count(*) FILTER (WHERE winner = $1)::int AS wins,
                count(*) FILTER (WHERE winner IS NOT NULL AND winner <> $1)::int AS losses,
                count(*) FILTER (WHERE winner IS NULL)::int AS ties
           FROM "battles" WHERE player_a = $1 OR player_b = $1`,
        [accountId],
      );
      const { rows } = await pool.query(
        `SELECT b.id, b.finished_at, o.username AS opponent,
                CASE WHEN b.winner IS NULL THEN 'tie' WHEN b.winner = $1 THEN 'win' ELSE 'loss' END AS outcome,
                b.forfeit_by IS NOT NULL AS forfeit,
                CASE WHEN b.player_a = $1 THEN b.a_average ELSE b.b_average END AS your_average,
                CASE WHEN b.player_a = $1 THEN b.b_average ELSE b.a_average END AS their_average
           FROM "battles" b
           JOIN "accounts" o ON o.id = CASE WHEN b.player_a = $1 THEN b.player_b ELSE b.player_a END
          WHERE b.player_a = $1 OR b.player_b = $1
          ORDER BY b.finished_at DESC LIMIT 20`,
        [accountId],
      );
      return {
        record: record.rows[0],
        battles: rows.map((row) => ({
          id: row.id,
          opponent: row.opponent,
          outcome: row.outcome,
          forfeit: row.forfeit,
          yourAverage: row.your_average,
          theirAverage: row.their_average,
          date: new Date(row.finished_at).toISOString(),
        })),
      };
    },

    // Battle rankings for everyone, plus the signed-in account's own numbers (`me`, null when signed out).
    // A win streak is a run of wins in a row; a loss or a tie ends it. Forfeit wins count as wins.
    async battleStats(account) {
      const accountId = account?.id ?? null;
      const { rows } = await pool.query(
        `WITH results AS (
           SELECT player_a AS player, id, finished_at,
                  CASE WHEN winner = player_a THEN 'win' WHEN winner IS NULL THEN 'tie' ELSE 'loss' END AS outcome
             FROM "battles"
           UNION ALL
           SELECT player_b, id, finished_at,
                  CASE WHEN winner = player_b THEN 'win' WHEN winner IS NULL THEN 'tie' ELSE 'loss' END
             FROM "battles"
         ), runs AS (
           -- Each non-win starts a new group, so the wins in a group form one streak.
           SELECT player, outcome,
                  sum(CASE WHEN outcome = 'win' THEN 0 ELSE 1 END)
                    OVER (PARTITION BY player ORDER BY finished_at, id ROWS UNBOUNDED PRECEDING) AS grp
             FROM results
         ), streaks AS (
           SELECT player, grp, count(*) FILTER (WHERE outcome = 'win') AS run FROM runs GROUP BY player, grp
         ), per AS (
           SELECT player, max(run)::int AS best, (array_agg(run ORDER BY grp DESC))[1]::int AS current
             FROM streaks GROUP BY player
         ), totals AS (
           SELECT player,
                  count(*) FILTER (WHERE outcome = 'win')::int AS wins,
                  count(*) FILTER (WHERE outcome = 'loss')::int AS losses,
                  count(*) FILTER (WHERE outcome = 'tie')::int AS ties,
                  count(*)::int AS played
             FROM results GROUP BY player
         ), ranked AS (
           SELECT a.username, t.*, p.best, p.current,
                  rank() OVER (ORDER BY t.wins DESC)::int AS wins_rank,
                  rank() OVER (ORDER BY p.best DESC)::int AS best_rank,
                  count(*) OVER ()::int AS players
             FROM totals t JOIN per p USING (player) JOIN "accounts" a ON a.id = t.player
         )
         SELECT * FROM ranked
          WHERE (wins > 0 AND wins_rank <= 10) OR (best > 0 AND best_rank <= 10) OR player = $1::uuid`,
        [accountId],
      );
      const players = rows[0]?.players ?? 0;
      const leaders = (rankKey, valueKey) => rows
        .filter((row) => row[valueKey] > 0 && row[rankKey] <= 10)
        .sort((x, y) => x[rankKey] - y[rankKey] || x.username.localeCompare(y.username))
        .map((row) => ({ rank: row[rankKey], username: row.username, value: row[valueKey], played: row.played }));

      let me = null;
      if (account) {
        const mine = rows.find((row) => row.player === accountId);
        const wins = await pool.query(
          'SELECT finished_at FROM "battles" WHERE winner = $1 ORDER BY finished_at LIMIT 10000',
          [accountId],
        );
        me = {
          username: account.username,
          wins: mine?.wins ?? 0,
          losses: mine?.losses ?? 0,
          ties: mine?.ties ?? 0,
          played: mine?.played ?? 0,
          currentStreak: mine?.current ?? 0,
          bestStreak: mine?.best ?? 0,
          winsRank: mine ? mine.wins_rank : null,
          bestStreakRank: mine ? mine.best_rank : null,
          winDates: wins.rows.map((row) => new Date(row.finished_at).toISOString()),
        };
      }
      return { players, mostWins: leaders('wins_rank', 'wins'), bestStreaks: leaders('best_rank', 'best'), me };
    },

    async clearMode(owner, mode) {
      const { rowCount } = await pool.query('DELETE FROM "solves" WHERE owner = $1 AND mode = $2', [owner, mode]);
      return rowCount;
    },
  };
}
