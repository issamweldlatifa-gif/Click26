-- Every FIN terminal state is now published, success included. Older terminal
-- rows have no signed event; refuse to publish or guess one for them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_ledger.payment_reservations WHERE state IN ('FINALIZED','RELEASED'))
     OR EXISTS (SELECT 1 FROM fin_ledger.synthetic_terminal_outbox) THEN
    RAISE EXCEPTION 'Existing terminal results require reconciliation before the signed outbox';
  END IF;
END $$;
-- NULL marks a reference created before signed price binding. It keeps any hold
-- and can be neither reserved nor finalized.
ALTER TABLE fin_ledger.payment_references
  ADD COLUMN price_approval_id text,
  ADD COLUMN price_approval_fingerprint text CHECK (price_approval_fingerprint ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT price_approval_binding_together CHECK ((price_approval_id IS NULL) = (price_approval_fingerprint IS NULL));
ALTER TABLE fin_ledger.synthetic_terminal_outbox
  ADD COLUMN outbox_seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  ADD COLUMN key_id text NOT NULL CHECK (length(key_id) > 0),
  ADD COLUMN signature text NOT NULL CHECK (length(signature) > 0),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT outbox_status CHECK (payload->>'status' IN ('SUCCEEDED','NO_EFFECT','CANCELLED_NO_EFFECT'));
-- Delivery progress is separate from the append-only event.
CREATE TABLE fin_ledger.synthetic_outbox_deliveries (
  reference_id text NOT NULL,
  result_version bigint NOT NULL,
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','DELIVERED','BLOCKED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_owner text,
  lease_token bigint NOT NULL DEFAULT 0 CHECK (lease_token >= 0),
  lease_expires_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  acknowledgement jsonb,
  settled_at timestamptz,
  PRIMARY KEY (reference_id, result_version),
  FOREIGN KEY (reference_id, result_version) REFERENCES fin_ledger.synthetic_terminal_outbox (reference_id, result_version),
  CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL)),
  CHECK ((state = 'PENDING') = (settled_at IS NULL)),
  CHECK (state <> 'DELIVERED' OR acknowledgement IS NOT NULL)
);
CREATE INDEX outbox_deliveries_due ON fin_ledger.synthetic_outbox_deliveries (next_attempt_at) WHERE state = 'PENDING';
-- A terminal reservation cannot commit without its matching event and delivery.
CREATE FUNCTION fin_ledger.verify_terminal_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state IN ('FINALIZED','RELEASED') AND NOT EXISTS (
    SELECT 1 FROM fin_ledger.synthetic_terminal_outbox o
    JOIN fin_ledger.synthetic_outbox_deliveries d USING (reference_id, result_version)
    WHERE o.reference_id=NEW.reference_id AND o.attempt_key=NEW.attempt_key AND o.fence=NEW.fence AND o.intent_seq=NEW.intent_seq
      AND ((NEW.state='FINALIZED') = (o.payload->>'status'='SUCCEEDED'))
  ) THEN RAISE EXCEPTION 'Terminal reservation requires a matching outbox event' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER terminal_reservation_has_outbox
  AFTER INSERT OR UPDATE OF state ON fin_ledger.payment_reservations DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_terminal_outbox();
