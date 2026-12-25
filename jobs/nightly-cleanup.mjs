// jobs/nightly-cleanup.mjs: a background job run by the nightly schedule.
// It removes expired sign-in sessions, clears PIN lockouts that have run out,
// and logs the site's totals. Every step is safe to run twice.
import { openLivePool } from '../src/db.mjs';

const pool = openLivePool();
const started = Date.now();
try {
  const sessions = await pool.query('DELETE FROM "sessions" WHERE expires_at < now()');
  const lockouts = await pool.query(
    'UPDATE "accounts" SET failed_pins = 0, locked_until = NULL WHERE locked_until IS NOT NULL AND locked_until < now()',
  );
  const { rows: [totals] } = await pool.query(`
    SELECT (SELECT count(*) FROM "accounts")::int AS accounts,
           (SELECT count(*) FROM "sessions")::int AS sessions,
           (SELECT count(*) FROM "solves")::int AS solves,
           (SELECT count(*) FROM "battles")::int AS battles`);
  console.log(`Removed ${sessions.rowCount} expired sessions and cleared ${lockouts.rowCount} expired lockouts.`);
  console.log(
    `Totals: ${totals.accounts} accounts, ${totals.sessions} active sessions, ${totals.solves} solves, ${totals.battles} battles.`,
  );
  console.log(`Done in ${Date.now() - started} ms.`);
} catch (error) {
  console.error('nightly cleanup failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end?.();
}
