ALTER TABLE identity.sessions
  ADD COLUMN auth_method text NOT NULL DEFAULT 'otp'
  CHECK (auth_method IN ('otp', 'passkey'));

ALTER TABLE identity.passkey_challenges
  DROP CONSTRAINT passkey_challenges_purpose_check;
ALTER TABLE identity.passkey_challenges
  ADD CONSTRAINT passkey_challenges_purpose_check
  CHECK (purpose IN ('registration', 'authentication', 'registration_recovery'));

CREATE TABLE identity.recovery_codes (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES identity.accounts(id),
  code_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  invalidated_at timestamptz
);
CREATE INDEX recovery_codes_account_id_idx ON identity.recovery_codes (account_id);

CREATE TABLE identity.recovery_requests (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES identity.accounts(id),
  recovery_code_id text NOT NULL REFERENCES identity.recovery_codes(id),
  status text NOT NULL CHECK (status IN ('pending_review', 'approved', 'rejected', 'completed')),
  reviewer_ref text,
  review_reason text,
  created_at timestamptz NOT NULL,
  decided_at timestamptz,
  completed_at timestamptz
);
CREATE INDEX recovery_requests_account_id_idx ON identity.recovery_requests (account_id);

CREATE TABLE identity.recovery_enrollment_tokens (
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES identity.recovery_requests(id),
  account_id text NOT NULL REFERENCES identity.accounts(id),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
