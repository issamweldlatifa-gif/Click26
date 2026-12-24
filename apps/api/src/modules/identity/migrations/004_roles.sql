CREATE TABLE identity.account_roles (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES identity.accounts(id),
  role text NOT NULL CHECK (role IN ('customer', 'seller', 'staff', 'admin', 'finance')),
  granted_by text NOT NULL,
  granted_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX account_roles_active_unique_idx
  ON identity.account_roles (account_id, role) WHERE revoked_at IS NULL;
CREATE INDEX account_roles_account_id_idx ON identity.account_roles (account_id);
