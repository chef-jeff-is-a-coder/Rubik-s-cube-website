-- migrations/0001_accounts.sql: each signed-in person's username, and their saved times.

-- One row per signed-in account: the username they chose. Usernames are unique, ignoring case.
CREATE TABLE "profiles" (
  owner text PRIMARY KEY,
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9_-]{3,20}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX profiles_username_unique ON "profiles" (lower(username));

-- One row per timed solve or training attempt. The id is made in the browser, so copying
-- times that were saved in a browser into an account never creates duplicates.
CREATE TABLE "solves" (
  owner text NOT NULL,
  id uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('solves', 'oll', 'pll')),
  time_ms integer NOT NULL CHECK (time_ms BETWEEN 1 AND 3600000),
  scramble text CHECK (scramble IS NULL OR char_length(scramble) <= 300),
  case_id text CHECK (case_id IS NULL OR char_length(case_id) <= 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner, id)
);
CREATE INDEX solves_owner_mode_created ON "solves" (owner, mode, created_at, id);
