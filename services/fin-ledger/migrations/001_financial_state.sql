CREATE TABLE fin_ledger.idempotency (
  key text PRIMARY KEY CHECK (length(key) > 0),
  fingerprint text NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fin_ledger.vouchers (
  voucher_id text PRIMARY KEY CHECK (length(voucher_id) > 0),
  status text NOT NULL CHECK (status IN ('INACTIVE', 'ACTIVE')),
  balance_minor bigint NOT NULL CHECK (balance_minor BETWEEN 0 AND 9007199254740991),
  reserved_minor bigint NOT NULL DEFAULT 0 CHECK (reserved_minor >= 0 AND reserved_minor <= balance_minor),
  currency_code text NOT NULL CHECK (currency_code = 'TND'),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only)
);
CREATE TABLE fin_ledger.payment_references (
  reference_id text PRIMARY KEY CHECK (length(reference_id) > 0),
  order_id text NOT NULL CHECK (length(order_id) > 0),
  payment_revision text NOT NULL CHECK (length(payment_revision) > 0),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
  currency_code text NOT NULL CHECK (currency_code = 'TND'),
  status text NOT NULL CHECK (status IN ('OPEN', 'RESERVED', 'MATCHED', 'RELEASED')),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only)
);
CREATE UNIQUE INDEX one_unresolved_reference_per_order ON fin_ledger.payment_references(order_id) WHERE status IN ('OPEN', 'RESERVED');
CREATE UNIQUE INDEX one_matched_reference_per_revision ON fin_ledger.payment_references(order_id, payment_revision) WHERE status = 'MATCHED';
CREATE TABLE fin_ledger.supplement_evidence (
  evidence_ref text PRIMARY KEY CHECK (length(evidence_ref) > 0),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
  currency_code text NOT NULL CHECK (currency_code = 'TND'),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only)
);
CREATE TABLE fin_ledger.payment_reservations (
  reference_id text PRIMARY KEY REFERENCES fin_ledger.payment_references(reference_id),
  attempt_key text NOT NULL UNIQUE REFERENCES fin_ledger.idempotency(key),
  voucher_id text NOT NULL REFERENCES fin_ledger.vouchers(voucher_id),
  voucher_minor bigint NOT NULL CHECK (voucher_minor >= 0),
  evidence_ref text REFERENCES fin_ledger.supplement_evidence(evidence_ref),
  supplement_minor bigint NOT NULL CHECK (supplement_minor >= 0),
  state text NOT NULL CHECK (state IN ('RESERVED', 'FINALIZED', 'RELEASED')),
  CHECK ((supplement_minor = 0 AND evidence_ref IS NULL) OR (supplement_minor > 0 AND evidence_ref IS NOT NULL))
);
CREATE UNIQUE INDEX evidence_used_once ON fin_ledger.payment_reservations(evidence_ref) WHERE evidence_ref IS NOT NULL AND state IN ('RESERVED', 'FINALIZED');
CREATE TABLE fin_ledger.synthetic_movements (
  movement_id text PRIMARY KEY,
  reference_id text NOT NULL,
  voucher_id text NOT NULL REFERENCES fin_ledger.vouchers(voucher_id),
  movement_kind text NOT NULL CHECK (movement_kind IN ('ACTIVATION', 'REDEMPTION')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only),
  UNIQUE (reference_id, movement_kind)
);
CREATE TABLE fin_ledger.collection_matches (
  reference_id text PRIMARY KEY REFERENCES fin_ledger.payment_references(reference_id),
  evidence_ref text NOT NULL UNIQUE REFERENCES fin_ledger.supplement_evidence(evidence_ref),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only)
);
