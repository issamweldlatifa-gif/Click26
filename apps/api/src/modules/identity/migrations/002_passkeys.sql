CREATE TABLE identity.passkey_credentials (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES identity.accounts(id),
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}',
  aaguid text,
  created_at timestamptz NOT NULL,
  last_used_at timestamptz
);
CREATE INDEX passkey_credentials_account_id_idx ON identity.passkey_credentials (account_id);

CREATE TABLE identity.passkey_challenges (
  id text PRIMARY KEY,
  account_id text REFERENCES identity.accounts(id),
  purpose text NOT NULL CHECK (purpose IN ('registration', 'authentication')),
  challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL
);
