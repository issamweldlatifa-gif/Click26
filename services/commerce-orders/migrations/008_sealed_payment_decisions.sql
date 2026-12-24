-- A decision row raises the order's fence and an attempt occupies its revision,
-- so neither may rest on the word of a service role. Every decision now carries
-- the sealed FIN message it answers, and every attempt its RECEIPT decision.
-- mTLS stops an unknown network caller; this stops a direct database write.
-- Earlier decisions have no such evidence, and none is invented for them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM commerce.payment_decisions) OR EXISTS (SELECT 1 FROM commerce.synthetic_fin_attempts) THEN
    RAISE EXCEPTION 'Existing payment decisions have no sealed FIN evidence and require reconciliation';
  END IF;
END $$;
ALTER TABLE commerce.seal_keys DROP CONSTRAINT seal_keys_purpose_check, ADD CONSTRAINT seal_keys_purpose_check CHECK (purpose IN ('fin-result','fin-hold','commerce-ack'));

-- The fingerprint of packages/shared-utils/fin-hold-statement.mjs. A test compares the two.
CREATE FUNCTION commerce.fin_hold_fingerprint(hold jsonb) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT encode(sha256(convert_to('["click26.fin-hold.v1",' || concat_ws(',', hold->'holdVersion', hold->'referenceId', hold->'attemptKey', hold->'orderId',
    hold->'paymentRevision', hold->'fence', hold->'intentSeq', hold->'amountMinor', hold->'currencyCode', hold->'priceApprovalId',
    hold->'priceApprovalFingerprint', hold->'syntheticOnly') || ']', 'UTF8')), 'hex')
$$;
REVOKE ALL ON FUNCTION commerce.fin_hold_fingerprint(jsonb) FROM PUBLIC;

-- The complete signed message: FIN's hold statement, or the no-effect result that
-- closed a reference for which Commerce had no request.
-- The decision row is its own replay record. A separate key table that a service
-- role may write would let that role block a real attempt, so it is not used here.
ALTER TABLE commerce.payment_decisions DROP CONSTRAINT payment_decisions_idempotency_key_fkey, ADD COLUMN evidence jsonb NOT NULL, ALTER COLUMN fence SET NOT NULL, ALTER COLUMN intent_seq SET NOT NULL;
CREATE FUNCTION commerce.verify_decision_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE body jsonb; proved boolean;
BEGIN
  IF NEW.evidence ? 'hold' THEN
    body := NEW.evidence->'hold';
    proved := commerce.seal_is_valid('fin-hold', commerce.fin_hold_fingerprint(body), NEW.evidence->'seal') AND NEW.request_fingerprint = commerce.fin_hold_fingerprint(body);
  ELSE
    body := NEW.evidence->'event';
    proved := commerce.seal_is_valid('fin-result', commerce.fin_result_fingerprint(body), NEW.evidence->'seal') AND NEW.request_fingerprint = 'fin-terminal:' || commerce.fin_result_fingerprint(body)
      AND body->>'status' IN ('NO_EFFECT','CANCELLED_NO_EFFECT') AND NEW.result->>'status' = 'REJECTED' AND NEW.result->>'reasonCode' = 'FIN_ALREADY_TERMINAL';
  END IF;
  IF proved IS NOT TRUE OR (NEW.payment_reference_id, NEW.idempotency_key, NEW.order_id, NEW.revision_before, NEW.currency_code, NEW.amount_minor::text, NEW.fence::text, NEW.intent_seq::text)
      IS DISTINCT FROM (body->>'referenceId', body->>'attemptKey', body->>'orderId', body->>'paymentRevision', body->>'currencyCode', body->>'amountMinor', body->>'fence', body->>'intentSeq') THEN
    RAISE EXCEPTION 'A payment decision requires the sealed FIN message it answers' USING ERRCODE='23514', CONSTRAINT='decision_requires_fin_evidence';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER decision_has_evidence BEFORE INSERT ON commerce.payment_decisions FOR EACH ROW EXECUTE FUNCTION commerce.verify_decision_evidence();

-- An attempt repeats its own RECEIPT decision and has the newest fence.
CREATE OR REPLACE FUNCTION commerce.verify_receipt_fence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('commerce:order-fence:' || NEW.order_id, 0));
  IF NOT EXISTS (SELECT 1 FROM commerce.payment_decisions d WHERE d.payment_reference_id=NEW.reference_id AND d.result->>'status'='RECEIPT' AND d.idempotency_key=NEW.attempt_key
      AND d.order_id=NEW.order_id AND d.revision_before=NEW.revision_before AND d.fence=NEW.fence AND d.intent_seq=NEW.intent_seq AND d.amount_minor=NEW.amount_minor
      AND d.request_fingerprint=NEW.binding_fingerprint AND d.evidence->'hold'->>'priceApprovalId'=NEW.price_approval_id AND d.evidence->'hold'->>'priceApprovalFingerprint'=NEW.price_approval_fingerprint) THEN
    RAISE EXCEPTION 'An attempt requires its own RECEIPT decision' USING ERRCODE='23514', CONSTRAINT='attempt_requires_receipt';
  END IF;
  IF EXISTS (SELECT 1 FROM commerce.payment_decisions WHERE order_id=NEW.order_id AND payment_reference_id<>NEW.reference_id AND fence>=NEW.fence) THEN
    RAISE EXCEPTION 'A newer request of this order has already been decided' USING ERRCODE='23514', CONSTRAINT='receipt_requires_newest_fence';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION commerce.verify_receipt_attempt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.result->>'status' = 'RECEIPT' AND NOT EXISTS (SELECT 1 FROM commerce.synthetic_fin_attempts WHERE reference_id=NEW.payment_reference_id) THEN
    RAISE EXCEPTION 'A RECEIPT decision requires its attempt' USING ERRCODE='23514', CONSTRAINT='receipt_requires_attempt';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER receipt_has_attempt AFTER INSERT ON commerce.payment_decisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION commerce.verify_receipt_attempt();
