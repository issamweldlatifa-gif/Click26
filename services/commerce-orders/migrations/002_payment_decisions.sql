-- Terminal, append-only decisions bind a reference to exactly one attempt.
-- A confirmed rejection must remain terminal before FIN can safely release.
CREATE TABLE commerce.payment_decisions (
  payment_reference_id text PRIMARY KEY CHECK (length(payment_reference_id) > 0),
  idempotency_key text NOT NULL UNIQUE REFERENCES commerce.idempotency(key),
  order_id text NOT NULL CHECK (length(order_id) > 0),
  revision_before text NOT NULL CHECK (length(revision_before) > 0),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
  currency_code text NOT NULL CHECK (currency_code = 'TND'),
  request_fingerprint text NOT NULL CHECK (length(request_fingerprint) > 0),
  result jsonb NOT NULL CHECK (result->>'status' IN ('MATCHED', 'REJECTED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Migrate committed successful matches. Earlier rejects cannot safely be
-- reconstructed from the old idempotency table and remain non-authoritative.
INSERT INTO commerce.payment_decisions
  (payment_reference_id,idempotency_key,order_id,revision_before,amount_minor,currency_code,request_fingerprint,result,created_at)
SELECT m.payment_reference_id,m.idempotency_key,m.order_id,m.revision_before,m.amount_minor,m.currency_code,i.fingerprint,i.result,m.created_at
FROM commerce.payment_matches m JOIN commerce.idempotency i ON i.key=m.idempotency_key;
