-- migrations/0003_battles.sql: finished average-of-5 battles between two accounts.
-- Times are milliseconds by round, NULL for a DNF; a forfeited battle keeps the rounds it reached.
CREATE TABLE "battles" (
  id uuid PRIMARY KEY,
  player_a uuid NOT NULL REFERENCES "accounts" (id) ON DELETE CASCADE,
  player_b uuid NOT NULL REFERENCES "accounts" (id) ON DELETE CASCADE,
  scrambles text[] NOT NULL,
  a_times integer[] NOT NULL,
  b_times integer[] NOT NULL,
  a_average integer,
  b_average integer,
  winner uuid,
  forfeit_by uuid,
  created_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX battles_player_a ON "battles" (player_a, finished_at);
CREATE INDEX battles_player_b ON "battles" (player_b, finished_at);
