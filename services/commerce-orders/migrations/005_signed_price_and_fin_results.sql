-- Bind payments to a signed final price and to FIN's authenticated result.
-- Earlier inbox attempts were bound through fixture callbacks and carry no
-- approval evidence; do not invent it for them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM commerce.synthetic_fin_attempts) THEN
    RAISE EXCEPTION 'Existing FIN attempts require reconciliation before signed price binding';
  END IF;
END $$;
-- Append-only evidence. The primary key prevents reuse of an approval.
CREATE TABLE commerce.synthetic_price_approvals (
  approval_id text PRIMARY KEY CHECK (length(approval_id) > 0),
  order_id text NOT NULL CHECK (length(order_id) > 0),
  key_id text NOT NULL CHECK (length(key_id) > 0),
  final_total_minor bigint NOT NULL CHECK (final_total_minor BETWEEN 0 AND 9007199254740991),
  claims_fingerprint text NOT NULL CHECK (claims_fingerprint ~ '^[a-f0-9]{64}$'),
  claims jsonb NOT NULL,
  signature text NOT NULL,
  order_context jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only),
  UNIQUE (order_id, approval_id)
);
-- FINAL_APPROVED rows without evidence keep their data but cannot be paid.
ALTER TABLE commerce.payment_state
  ADD COLUMN price_approval_id text,
  ADD CONSTRAINT payment_state_price_approval_fkey FOREIGN KEY (order_id, price_approval_id)
    REFERENCES commerce.synthetic_price_approvals (order_id, approval_id),
  ADD CONSTRAINT payment_state_price_approval_source CHECK (
    price_approval_id IS NULL OR (price_status = 'FINAL_APPROVED' AND final_source_ref = price_approval_id));
ALTER TABLE commerce.payment_decisions
  ADD COLUMN fence bigint CHECK (fence BETWEEN 1 AND 9007199254740991),
  ADD COLUMN intent_seq bigint CHECK (intent_seq BETWEEN 1 AND 9007199254740991),
  ADD CONSTRAINT decision_fence_and_intent_together CHECK ((fence IS NULL) = (intent_seq IS NULL));
ALTER TABLE commerce.synthetic_fin_attempts
  ADD COLUMN price_approval_id text NOT NULL REFERENCES commerce.synthetic_price_approvals (approval_id),
  ADD COLUMN price_approval_fingerprint text NOT NULL CHECK (price_approval_fingerprint ~ '^[a-f0-9]{64}$'),
  -- The approval was valid when Commerce accepted the receipt. A later expiry
  -- must not strand a result that FIN has already made final.
  ADD COLUMN price_verified_at timestamptz NOT NULL;
