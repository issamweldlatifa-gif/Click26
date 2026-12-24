-- Every FIN terminal result leaves an inbox row, also when Commerce never
-- recorded a receipt or had already rejected the request. The row holds the
-- complete signed event. Its queryable columns are generated from that event and
-- from the stored outcome, so they cannot disagree with them.
-- An older no-effect result that was acknowledged without a row gets one when
-- FIN's stored event is delivered again; it is not reconstructed here.
ALTER TABLE commerce.synthetic_fin_inbox
  DROP CONSTRAINT synthetic_fin_inbox_reference_id_fkey,
  ADD CONSTRAINT inbox_has_decision FOREIGN KEY (reference_id) REFERENCES commerce.payment_decisions (payment_reference_id),
  ADD COLUMN order_id text NOT NULL GENERATED ALWAYS AS (payload->'event'->>'orderId') STORED,
  ADD COLUMN revision_before text NOT NULL GENERATED ALWAYS AS (payload->'event'->>'paymentRevision') STORED,
  ADD COLUMN fence bigint NOT NULL GENERATED ALWAYS AS ((payload->'event'->>'fence')::bigint) STORED,
  ADD COLUMN amount_minor bigint NOT NULL GENERATED ALWAYS AS ((payload->'event'->>'amountMinor')::bigint) STORED,
  ADD COLUMN fin_status text NOT NULL GENERATED ALWAYS AS (payload->'event'->>'status') STORED,
  ADD COLUMN effect text NOT NULL GENERATED ALWAYS AS (applied_result->>'effect') STORED,
  -- NULL when there was no receipt, so nothing in the payment state changed.
  ADD COLUMN revision_after text GENERATED ALWAYS AS (applied_result->>'paymentRevision') STORED,
  ADD COLUMN recorded_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT inbox_row_matches_event CHECK (payload->'event'->>'referenceId' = reference_id AND (payload->'event'->>'resultVersion')::bigint = result_version
    AND payload ? 'signature' AND payload ? 'keyId' AND payload_fingerprint ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT inbox_effect_matches_status CHECK (
    (fin_status = 'SUCCEEDED' AND effect = 'PAID' AND revision_after IS NOT NULL) OR (fin_status IN ('NO_EFFECT','CANCELLED_NO_EFFECT') AND effect = 'NONE'));
CREATE INDEX synthetic_fin_inbox_order ON commerce.synthetic_fin_inbox (order_id, fence);

-- The balance and the revision move only together with the inbox row that
-- explains them. These functions run as their owner with a fixed search path.
CREATE FUNCTION commerce.guard_payment_state() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.paid_minor <> 0 THEN RAISE EXCEPTION 'A new payment state starts unpaid' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - ARRAY['payment_revision','paid_minor','due_minor'] <> to_jsonb(OLD) - ARRAY['payment_revision','paid_minor','due_minor'] THEN
    RAISE EXCEPTION 'Only a FIN result may change a payment state' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_state_guard BEFORE INSERT OR UPDATE ON commerce.payment_state FOR EACH ROW EXECUTE FUNCTION commerce.guard_payment_state();
CREATE FUNCTION commerce.verify_payment_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (NEW.payment_revision, NEW.paid_minor, NEW.due_minor) IS DISTINCT FROM (OLD.payment_revision, OLD.paid_minor, OLD.due_minor) AND NOT EXISTS (
    SELECT 1 FROM commerce.synthetic_fin_inbox i WHERE i.order_id=NEW.order_id AND i.revision_before=OLD.payment_revision AND i.revision_after=NEW.payment_revision
      AND NEW.paid_minor-OLD.paid_minor = CASE i.effect WHEN 'PAID' THEN i.amount_minor ELSE 0 END
  ) THEN RAISE EXCEPTION 'Payment change requires its FIN inbox result' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER payment_change_has_inbox_result AFTER UPDATE ON commerce.payment_state DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION commerce.verify_payment_change();

-- A result either closes the matching receipt and moves the revision, or belongs
-- to a reference that has no receipt. A receipt closes only through a result.
CREATE FUNCTION commerce.verify_result_applied() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a commerce.synthetic_fin_attempts; i commerce.synthetic_fin_inbox;
BEGIN
  SELECT * INTO a FROM commerce.synthetic_fin_attempts WHERE reference_id=NEW.reference_id;
  SELECT * INTO i FROM commerce.synthetic_fin_inbox WHERE reference_id=NEW.reference_id ORDER BY result_version DESC LIMIT 1;
  IF a.reference_id IS NULL THEN
    IF i.revision_after IS NOT NULL THEN RAISE EXCEPTION 'FIN result has no receipt to apply to' USING ERRCODE='23514'; END IF;
  ELSIF i.reference_id IS NULL THEN
    IF a.terminal OR a.result_version <> 0 THEN RAISE EXCEPTION 'A receipt closes only through a FIN result' USING ERRCODE='23514'; END IF;
  ELSIF NOT a.terminal OR i.revision_after IS NULL OR a.result_version <> i.result_version OR a.order_id <> i.order_id OR a.fence <> i.fence
      OR a.amount_minor <> i.amount_minor OR a.revision_before <> i.revision_before OR a.attempt_key <> i.payload->'event'->>'attemptKey' THEN
    RAISE EXCEPTION 'FIN result does not match its receipt' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME = 'synthetic_fin_inbox' AND NOT EXISTS (
      SELECT 1 FROM commerce.payment_state s WHERE s.order_id=i.order_id AND s.payment_revision=i.revision_after) THEN
    RAISE EXCEPTION 'FIN result was recorded without its payment change' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER inbox_result_is_applied AFTER INSERT ON commerce.synthetic_fin_inbox DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION commerce.verify_result_applied();
CREATE CONSTRAINT TRIGGER receipt_closes_with_result AFTER INSERT OR UPDATE ON commerce.synthetic_fin_attempts DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION commerce.verify_result_applied();
