-- Order-wide fences, signed no-effect decisions, and database-side guards. The
-- guards hold for every role: a service role can neither choose or reset a fence
-- nor force a state, a balance or an event that disagrees with the ledger.
-- PostgreSQL cannot check Ed25519, so the guards compare the content of an event
-- with the ledger; Commerce checks the signature before any effect.
-- Refuse older rows that these rules could only accept by inventing evidence.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_ledger.payment_reservations WHERE state = 'RELEASED') THEN
    RAISE EXCEPTION 'Existing releases have no signed decision and require reconciliation';
  END IF;
  IF EXISTS (SELECT 1 FROM fin_ledger.payment_references r LEFT JOIN fin_ledger.payment_reservations p USING (reference_id)
             WHERE r.status <> CASE p.state WHEN 'RESERVED' THEN 'RESERVED' WHEN 'FINALIZED' THEN 'MATCHED' ELSE 'OPEN' END)
     OR EXISTS (SELECT 1 FROM fin_ledger.vouchers v WHERE v.reserved_minor <> COALESCE(
             (SELECT sum(p.voucher_minor) FROM fin_ledger.payment_reservations p WHERE p.voucher_id=v.voucher_id AND p.state='RESERVED'), 0)) THEN
    RAISE EXCEPTION 'Existing statuses or holds disagree and require reconciliation';
  END IF;
END $$;

-- One counter per order: a new reference of an order fences every older one.
CREATE TABLE fin_ledger.order_fences (
  order_id text PRIMARY KEY CHECK (length(order_id) > 0),
  fence_counter bigint NOT NULL,
  intent_counter bigint NOT NULL,
  CONSTRAINT order_fence_range CHECK (fence_counter BETWEEN 1 AND 9007199254740991 AND intent_counter BETWEEN 1 AND 9007199254740991)
);
INSERT INTO fin_ledger.order_fences (order_id, fence_counter, intent_counter)
  SELECT order_id, max(fence_counter), max(intent_counter) FROM fin_ledger.payment_references GROUP BY order_id HAVING max(fence_counter) > 0;
-- The issued values stay on their reservations; keep one source for the counter.
ALTER TABLE fin_ledger.payment_references DROP COLUMN fence_counter, DROP COLUMN intent_counter;

CREATE FUNCTION fin_ledger.guard_order_fence() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.order_id <> OLD.order_id OR NEW.fence_counter <> OLD.fence_counter+1 OR NEW.intent_counter <> OLD.intent_counter+1 THEN
    RAISE EXCEPTION 'Fence counters only advance by one' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_fence_guard BEFORE UPDATE OR DELETE ON fin_ledger.order_fences FOR EACH ROW EXECUTE FUNCTION fin_ledger.guard_order_fence();

-- Runs as its owner: no service role has write access to the counter table.
CREATE FUNCTION fin_ledger.issue_order_fence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target text;
BEGIN
  IF NEW.state <> 'RESERVED' OR NEW.fence IS NOT NULL OR NEW.intent_seq IS NOT NULL THEN
    RAISE EXCEPTION 'A reservation starts RESERVED and receives its fence from the ledger' USING ERRCODE='23514';
  END IF;
  SELECT order_id INTO target FROM fin_ledger.payment_references WHERE reference_id=NEW.reference_id;
  IF target IS NULL THEN RAISE EXCEPTION 'Unknown payment reference' USING ERRCODE='23503'; END IF;
  INSERT INTO fin_ledger.order_fences AS f (order_id, fence_counter, intent_counter) VALUES (target, 1, 1)
    ON CONFLICT (order_id) DO UPDATE SET fence_counter=f.fence_counter+1, intent_counter=f.intent_counter+1
    RETURNING f.fence_counter, f.intent_counter INTO NEW.fence, NEW.intent_seq;
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_receives_fence BEFORE INSERT ON fin_ledger.payment_reservations FOR EACH ROW EXECUTE FUNCTION fin_ledger.issue_order_fence();

-- Bindings never change, states only move forward, and a terminal row is frozen.
CREATE FUNCTION fin_ledger.guard_reservation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable text[] := ARRAY['state','reconciliation_required','commerce_fingerprint','commerce_match','finalized_result','release_decision','release_result'];
BEGIN
  IF OLD.state <> 'RESERVED' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A terminal reservation is final' USING ERRCODE='23514'; END IF;
  IF to_jsonb(NEW) - mutable <> to_jsonb(OLD) - mutable THEN RAISE EXCEPTION 'A reservation binding is immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_guard BEFORE UPDATE ON fin_ledger.payment_reservations FOR EACH ROW EXECUTE FUNCTION fin_ledger.guard_reservation();
CREATE FUNCTION fin_ledger.guard_reference() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'OPEN' THEN RAISE EXCEPTION 'A reference starts OPEN' USING ERRCODE='23514'; END IF;
  ELSIF to_jsonb(NEW) - 'status' <> to_jsonb(OLD) - 'status' THEN
    RAISE EXCEPTION 'A reference binding is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reference_guard BEFORE INSERT OR UPDATE ON fin_ledger.payment_references FOR EACH ROW EXECUTE FUNCTION fin_ledger.guard_reference();

-- The balance is always explained: opening value minus recorded redemptions, and
-- the reserved part is always the sum of unresolved reservations.
ALTER TABLE fin_ledger.vouchers ADD COLUMN opening_minor bigint;
UPDATE fin_ledger.vouchers v SET opening_minor = v.balance_minor + COALESCE((SELECT sum(m.amount_minor) FROM fin_ledger.synthetic_movements m WHERE m.voucher_id=v.voucher_id), 0);
ALTER TABLE fin_ledger.vouchers ALTER COLUMN opening_minor SET NOT NULL, ADD CONSTRAINT voucher_opening_range CHECK (opening_minor BETWEEN 0 AND 9007199254740991);
CREATE INDEX reservations_by_voucher ON fin_ledger.payment_reservations (voucher_id) WHERE state = 'RESERVED';
CREATE INDEX movements_by_voucher ON fin_ledger.synthetic_movements (voucher_id);
CREATE FUNCTION fin_ledger.guard_voucher() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN NEW.opening_minor := NEW.balance_minor;
  ELSIF to_jsonb(NEW) - ARRAY['balance_minor','reserved_minor'] <> to_jsonb(OLD) - ARRAY['balance_minor','reserved_minor'] THEN
    RAISE EXCEPTION 'A voucher identity is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER voucher_guard BEFORE INSERT OR UPDATE ON fin_ledger.vouchers FOR EACH ROW EXECUTE FUNCTION fin_ledger.guard_voucher();
CREATE FUNCTION fin_ledger.verify_voucher() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_ledger.vouchers v WHERE v.voucher_id=NEW.voucher_id AND (
      v.reserved_minor <> COALESCE((SELECT sum(p.voucher_minor) FROM fin_ledger.payment_reservations p WHERE p.voucher_id=v.voucher_id AND p.state='RESERVED'), 0)
      OR v.balance_minor <> v.opening_minor - COALESCE((SELECT sum(m.amount_minor) FROM fin_ledger.synthetic_movements m WHERE m.voucher_id=v.voucher_id), 0))) THEN
    RAISE EXCEPTION 'Voucher amounts disagree with reservations and movements' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER voucher_is_explained AFTER INSERT OR UPDATE ON fin_ledger.vouchers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_voucher();
CREATE CONSTRAINT TRIGGER voucher_is_explained AFTER INSERT OR UPDATE ON fin_ledger.payment_reservations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_voucher();
CREATE CONSTRAINT TRIGGER voucher_is_explained AFTER INSERT ON fin_ledger.synthetic_movements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_voucher();

-- One check of the whole attempt at commit: reference status, F106/F107 effects,
-- stored results and the published event must all tell the same story.
CREATE FUNCTION fin_ledger.verify_attempt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r fin_ledger.payment_references; p fin_ledger.payment_reservations; o fin_ledger.synthetic_terminal_outbox; d jsonb;
BEGIN
  SELECT * INTO r FROM fin_ledger.payment_references WHERE reference_id=NEW.reference_id;
  SELECT * INTO p FROM fin_ledger.payment_reservations WHERE reference_id=NEW.reference_id;
  SELECT * INTO o FROM fin_ledger.synthetic_terminal_outbox WHERE reference_id=NEW.reference_id ORDER BY result_version DESC LIMIT 1;
  IF r.status <> (CASE p.state WHEN 'RESERVED' THEN 'RESERVED' WHEN 'FINALIZED' THEN 'MATCHED' WHEN 'RELEASED' THEN 'RELEASED' ELSE 'OPEN' END) THEN
    RAISE EXCEPTION 'Reference status disagrees with its reservation' USING ERRCODE='23514';
  END IF;
  IF p.reference_id IS NOT NULL AND p.voucher_minor + p.supplement_minor <> r.amount_minor THEN
    RAISE EXCEPTION 'Reservation does not cover its reference' USING ERRCODE='23514';
  END IF;
  IF COALESCE(p.state, 'RESERVED') = 'RESERVED' THEN
    IF o.reference_id IS NOT NULL THEN RAISE EXCEPTION 'A FIN event requires a terminal reservation' USING ERRCODE='23514'; END IF;
    RETURN NULL;
  END IF;
  IF (p.state = 'FINALIZED' AND p.voucher_minor > 0) <> EXISTS (SELECT 1 FROM fin_ledger.synthetic_movements WHERE reference_id=p.reference_id AND operation='F420')
     OR (p.state = 'FINALIZED' AND p.supplement_minor > 0) <> EXISTS (SELECT 1 FROM fin_ledger.collection_matches WHERE reference_id=p.reference_id) THEN
    RAISE EXCEPTION 'Terminal state disagrees with its F106/F107 effects' USING ERRCODE='23514';
  END IF;
  IF o.reference_id IS NULL OR o.attempt_key <> p.attempt_key OR o.fence <> p.fence OR o.intent_seq <> p.intent_seq
     OR (p.state = 'FINALIZED') <> (o.payload->>'status' = 'SUCCEEDED')
     OR o.payload - 'status' <> jsonb_build_object('eventVersion',1,'referenceId',r.reference_id,'attemptKey',p.attempt_key,'orderId',r.order_id,'paymentRevision',r.payment_revision,
          'fence',p.fence,'intentSeq',p.intent_seq,'resultVersion',o.result_version,'amountMinor',r.amount_minor,'currencyCode',r.currency_code,
          'priceApprovalId',r.price_approval_id,'priceApprovalFingerprint',r.price_approval_fingerprint,'syntheticOnly',true) THEN
    RAISE EXCEPTION 'Terminal reservation requires an event with the same content' USING ERRCODE='23514';
  END IF;
  IF p.state = 'RELEASED' THEN
    d := p.release_decision->'decision';
    IF d IS NULL OR NOT p.release_decision ?& ARRAY['keyId','signature'] OR d->'status' IS DISTINCT FROM o.payload->'status'
       OR NOT d @> jsonb_build_object('referenceId',r.reference_id,'attemptKey',p.attempt_key,'orderId',r.order_id,'paymentRevision',r.payment_revision,
            'fence',p.fence,'intentSeq',p.intent_seq,'amountMinor',r.amount_minor,'currencyCode',r.currency_code) THEN
      RAISE EXCEPTION 'A release requires the signed decision for this attempt' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER attempt_is_consistent AFTER INSERT OR UPDATE ON fin_ledger.payment_references DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_attempt();
CREATE CONSTRAINT TRIGGER attempt_is_consistent AFTER INSERT OR UPDATE ON fin_ledger.payment_reservations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_attempt();
CREATE CONSTRAINT TRIGGER attempt_is_consistent AFTER INSERT ON fin_ledger.synthetic_terminal_outbox DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_attempt();

-- A stored answer changes only once, from the reservation to its final result.
CREATE FUNCTION fin_ledger.guard_idempotency() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF to_jsonb(NEW) - 'result' <> to_jsonb(OLD) - 'result' OR (OLD.result IS NOT NULL AND NEW.result IS DISTINCT FROM OLD.result AND NOT EXISTS (
      SELECT 1 FROM fin_ledger.payment_reservations p WHERE p.attempt_key=OLD.key AND NEW.result = COALESCE(p.finalized_result, p.release_result))) THEN
    RAISE EXCEPTION 'An idempotent answer is final' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER idempotency_guard BEFORE UPDATE ON fin_ledger.idempotency FOR EACH ROW EXECUTE FUNCTION fin_ledger.guard_idempotency();

-- Delivery progress cannot be undone and a lease token cannot be reused.
CREATE FUNCTION fin_ledger.guard_delivery() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (OLD.state = 'DELIVERED' AND NEW IS DISTINCT FROM OLD) OR (NEW.reference_id, NEW.result_version) <> (OLD.reference_id, OLD.result_version)
     OR NEW.lease_token NOT IN (OLD.lease_token, OLD.lease_token+1) OR NEW.attempts < OLD.attempts THEN
    RAISE EXCEPTION 'Delivery progress only moves forward' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER delivery_guard BEFORE UPDATE ON fin_ledger.synthetic_outbox_deliveries FOR EACH ROW EXECUTE FUNCTION fin_ledger.guard_delivery();
