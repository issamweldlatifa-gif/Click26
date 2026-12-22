-- Experimental FIN-owned terminal records. Existing attempts remain unfenced
-- and cannot use the new terminal release path without explicit reconciliation.
ALTER TABLE fin_ledger.payment_reservations
  ADD COLUMN fence bigint CHECK (fence BETWEEN 1 AND 9007199254740991),
  ADD COLUMN intent_seq bigint CHECK (intent_seq BETWEEN 1 AND 9007199254740991),
  ADD CONSTRAINT fence_and_intent_together CHECK ((fence IS NULL) = (intent_seq IS NULL));
CREATE TABLE fin_ledger.synthetic_terminal_outbox (
  reference_id text NOT NULL REFERENCES fin_ledger.payment_reservations(reference_id),
  result_version bigint NOT NULL CHECK (result_version > 0),
  attempt_key text NOT NULL,
  fence bigint NOT NULL CHECK (fence > 0),
  intent_seq bigint NOT NULL CHECK (intent_seq > 0),
  payload jsonb NOT NULL,
  PRIMARY KEY (reference_id, result_version)
);
