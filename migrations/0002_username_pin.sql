-- migrations/0002_username_pin.sql: the site keeps its own accounts, a username and a PIN,
-- in place of Turn Zero sign-in. No profile rows existed when this was written.

DROP TABLE "profiles";

-- One row per account. The PIN is kept only as a salted scrypt hash. Wrong PINs count up
-- and lock the account for a while, so a 4 to 6 digit PIN cannot simply be guessed.
CREATE TABLE "accounts" (
  id uuid PRIMARY KEY,
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9_-]{3,20}$'),
  pin_hash bytea NOT NULL,
  pin_salt bytea NOT NULL,
  failed_pins integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX accounts_username_unique ON "accounts" (lower(username));

-- One row per signed-in browser. Only a hash of the cookie's token is kept.
CREATE TABLE "sessions" (
  token_hash bytea PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES "accounts" (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_account ON "sessions" (account_id);
