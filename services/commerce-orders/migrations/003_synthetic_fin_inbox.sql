-- Isolated synthetic inbox prototype, not a trusted transport or production API.
CREATE TABLE commerce.synthetic_fin_attempts (
  reference_id text PRIMARY KEY CHECK (length(reference_id) > 0),
  attempt_key text NOT NULL CHECK (length(attempt_key) > 0),
  order_id text NOT NULL REFERENCES commerce.payment_state(order_id),
  revision_before text NOT NULL,
  fence bigint NOT NULL CHECK (fence > 0 AND fence <= 9007199254740991),
  intent_seq bigint NOT NULL CHECK (intent_seq > 0 AND intent_seq <= 9007199254740991),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 9007199254740991),
  binding_fingerprint text NOT NULL,
  result_version bigint NOT NULL DEFAULT 0 CHECK (result_version BETWEEN 0 AND 9007199254740991),
  terminal boolean NOT NULL DEFAULT false,
  UNIQUE (order_id, revision_before)
);
CREATE TABLE commerce.synthetic_fin_inbox (
  reference_id text NOT NULL REFERENCES commerce.synthetic_fin_attempts(reference_id),
  result_version bigint NOT NULL CHECK (result_version > 0),
  payload_fingerprint text NOT NULL,
  payload jsonb NOT NULL,
  applied_result jsonb NOT NULL,
  PRIMARY KEY (reference_id, result_version)
);
