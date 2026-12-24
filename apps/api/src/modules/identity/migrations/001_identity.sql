CREATE TABLE identity.accounts (
  id text PRIMARY KEY,
  phone_number text NOT NULL UNIQUE,
  passkey_enrolled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE identity.otp_challenges (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES identity.accounts(id),
  code_hash text NOT NULL,
  purpose text NOT NULL DEFAULT 'enrollment' CHECK (purpose = 'enrollment'),
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE INDEX otp_challenges_account_id_idx ON identity.otp_challenges (account_id);
CREATE INDEX otp_challenges_code_hash_idx ON identity.otp_challenges (code_hash);

CREATE TABLE identity.sessions (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES identity.accounts(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX sessions_account_id_idx ON identity.sessions (account_id);
