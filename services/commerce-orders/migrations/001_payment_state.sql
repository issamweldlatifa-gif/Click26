CREATE TABLE commerce.idempotency (
  key text PRIMARY KEY CHECK (length(key) > 0),
  fingerprint text NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce.payment_state (
  order_id text PRIMARY KEY CHECK (length(order_id) > 0),
  payment_revision text NOT NULL CHECK (length(payment_revision) > 0),
  currency_code text NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  price_status text NOT NULL CHECK (price_status IN ('ESTIMATE_ONLY', 'FINAL_APPROVED')),
  estimated_total_minor bigint NOT NULL CHECK (estimated_total_minor BETWEEN 0 AND 9007199254740991),
  final_total_minor bigint CHECK (final_total_minor BETWEEN 0 AND 9007199254740991),
  final_source_ref text,
  approved_by text,
  approved_at timestamptz,
  total_minor bigint NOT NULL CHECK (total_minor BETWEEN 0 AND 9007199254740991),
  paid_minor bigint NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
  due_minor bigint NOT NULL CHECK (due_minor >= 0),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only),
  CHECK (paid_minor + due_minor = total_minor),
  CHECK ((price_status = 'ESTIMATE_ONLY' AND final_total_minor IS NULL AND final_source_ref IS NULL AND approved_by IS NULL AND approved_at IS NULL AND total_minor = estimated_total_minor)
      OR (price_status = 'FINAL_APPROVED' AND final_total_minor IS NOT NULL AND final_source_ref IS NOT NULL AND length(final_source_ref) > 0 AND approved_by IS NOT NULL AND length(approved_by) > 0 AND approved_at IS NOT NULL AND total_minor = final_total_minor))
);
CREATE TABLE commerce.payment_matches (
  payment_reference_id text PRIMARY KEY CHECK (length(payment_reference_id) > 0),
  idempotency_key text NOT NULL UNIQUE REFERENCES commerce.idempotency(key),
  order_id text NOT NULL REFERENCES commerce.payment_state(order_id),
  revision_before text NOT NULL,
  revision_after text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, revision_before)
);
