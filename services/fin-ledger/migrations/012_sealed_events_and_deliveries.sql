-- FIN's events and their deliveries now carry proof of origin that the database
-- checks for every role, and FIN issues a single number per order.
-- Earlier events have no seal and earlier deliveries have no provable answer.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_ledger.synthetic_terminal_outbox) THEN
    RAISE EXCEPTION 'Existing FIN events have no database seal and require reconciliation';
  END IF;
END $$;

-- One counter per order. It continues above every number already issued, whether
-- that was a fence or an intent. `intent_seq` stays in the signed message and
-- receives the same number. Issued values on older reservations do not change.
ALTER TABLE fin_ledger.order_fences DISABLE TRIGGER order_fence_guard;
UPDATE fin_ledger.order_fences SET fence_counter = GREATEST(fence_counter, intent_counter);
ALTER TABLE fin_ledger.order_fences ENABLE TRIGGER order_fence_guard;
ALTER TABLE fin_ledger.order_fences DROP CONSTRAINT order_fence_range, DROP COLUMN intent_counter,
  ADD CONSTRAINT order_fence_range CHECK (fence_counter BETWEEN 1 AND 9007199254740991);
CREATE OR REPLACE FUNCTION fin_ledger.guard_order_fence() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.order_id <> OLD.order_id OR NEW.fence_counter <> OLD.fence_counter+1 THEN
    RAISE EXCEPTION 'The fence counter only advances by one' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION fin_ledger.issue_order_fence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target text;
BEGIN
  IF NEW.state <> 'RESERVED' OR NEW.fence IS NOT NULL OR NEW.intent_seq IS NOT NULL THEN
    RAISE EXCEPTION 'A reservation starts RESERVED and receives its fence from the ledger' USING ERRCODE='23514';
  END IF;
  SELECT order_id INTO target FROM fin_ledger.payment_references WHERE reference_id=NEW.reference_id;
  IF target IS NULL THEN RAISE EXCEPTION 'Unknown payment reference' USING ERRCODE='23503'; END IF;
  INSERT INTO fin_ledger.order_fences AS f (order_id, fence_counter) VALUES (target, 1)
    ON CONFLICT (order_id) DO UPDATE SET fence_counter=f.fence_counter+1
    RETURNING f.fence_counter INTO NEW.fence;
  NEW.intent_seq := NEW.fence;
  RETURN NEW;
END $$;

-- Keys for the seals that this database checks. The owner installs and removes
-- them; no service role may read this table or call the check.
CREATE TABLE fin_ledger.seal_keys (
  purpose text NOT NULL CHECK (purpose IN ('fin-result','commerce-ack')),
  key_id text NOT NULL CHECK (length(key_id) > 0),
  inner_key bytea NOT NULL CHECK (length(inner_key) = 64),
  outer_key bytea NOT NULL CHECK (length(outer_key) = 64),
  PRIMARY KEY (purpose, key_id)
);
REVOKE ALL ON fin_ledger.seal_keys FROM PUBLIC;
-- The fingerprint of packages/shared-utils/fin-result-event.mjs, recomputed from
-- the stored event. A test compares the two.
CREATE FUNCTION fin_ledger.fin_result_fingerprint(event jsonb) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT encode(sha256(convert_to('["click26.fin-terminal-result.v1",' || concat_ws(',', event->'eventVersion', event->'referenceId', event->'attemptKey', event->'orderId',
    event->'paymentRevision', event->'fence', event->'intentSeq', event->'resultVersion', event->'amountMinor', event->'currencyCode', event->'status',
    event->'priceApprovalId', event->'priceApprovalFingerprint', event->'syntheticOnly') || ']', 'UTF8')), 'hex')
$$;
-- HMAC-SHA256 with the two padded key blocks. No key, no seal: it fails closed.
CREATE FUNCTION fin_ledger.seal_is_valid(wanted text, fingerprint text, seal jsonb) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM fin_ledger.seal_keys k WHERE k.purpose = wanted AND k.key_id = seal->>'keyId'
    AND seal->>'mac' = encode(sha256(k.outer_key || sha256(k.inner_key || convert_to(E'click26.db-seal.v1\n' || wanted || E'\n' || fingerprint, 'UTF8'))), 'hex'))
$$;
REVOKE ALL ON FUNCTION fin_ledger.seal_is_valid(text, text, jsonb), fin_ledger.fin_result_fingerprint(jsonb) FROM PUBLIC;

-- An event enters the outbox only with the seal of FIN's result signer, so the
-- deciding role's connection alone cannot publish, and therefore cannot decide.
ALTER TABLE fin_ledger.synthetic_terminal_outbox ADD COLUMN seal jsonb NOT NULL;
CREATE FUNCTION fin_ledger.verify_event_seal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT fin_ledger.seal_is_valid('fin-result', fin_ledger.fin_result_fingerprint(NEW.payload), NEW.seal) THEN
    RAISE EXCEPTION 'A FIN event requires the seal of the FIN result signer' USING ERRCODE='23514', CONSTRAINT='outbox_requires_fin_seal';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_is_sealed BEFORE INSERT ON fin_ledger.synthetic_terminal_outbox FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_event_seal();

-- DELIVERED means that Commerce answered for this exact event. The delivery role
-- can read events, so matching fields alone would prove nothing; it cannot make
-- Commerce's seal. It can still delay or block a delivery, which stays visible
-- and holds back the later events of that order.
CREATE FUNCTION fin_ledger.verify_delivery() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE fingerprint text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'PENDING' OR NEW.acknowledgement IS NOT NULL THEN RAISE EXCEPTION 'A delivery starts PENDING' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.state = 'DELIVERED' AND OLD.state <> 'DELIVERED' THEN
    SELECT fin_ledger.fin_result_fingerprint(o.payload) INTO fingerprint FROM fin_ledger.synthetic_terminal_outbox o
      WHERE o.reference_id=NEW.reference_id AND o.result_version=NEW.result_version;
    IF NOT COALESCE(NEW.acknowledgement @> jsonb_build_object('status','APPLIED','referenceId',NEW.reference_id,'resultVersion',NEW.result_version,'eventFingerprint',fingerprint)
        AND fin_ledger.seal_is_valid('commerce-ack', fingerprint, NEW.acknowledgement->'seal'), false) THEN
      RAISE EXCEPTION 'A delivery requires Commerce''s sealed acknowledgement of this event' USING ERRCODE='23514', CONSTRAINT='delivery_requires_commerce_ack';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER delivery_is_acknowledged BEFORE INSERT OR UPDATE ON fin_ledger.synthetic_outbox_deliveries FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_delivery();
