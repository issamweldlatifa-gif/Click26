-- Commerce remembers the highest fence of every decision, rejections included,
-- and its database accepts a FIN result only with the seal of FIN's signer.
-- Earlier results have no seal.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM commerce.synthetic_fin_inbox) THEN
    RAISE EXCEPTION 'Existing FIN results have no database seal and require reconciliation';
  END IF;
END $$;

-- The decision row is the watermark: it is append-only and exists for every
-- receipt, every rejection and every FIN result.
CREATE INDEX payment_decisions_order_fence ON commerce.payment_decisions (order_id, fence);
CREATE FUNCTION commerce.verify_receipt_fence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('commerce:order-fence:' || NEW.order_id, 0));
  IF EXISTS (SELECT 1 FROM commerce.payment_decisions WHERE order_id=NEW.order_id AND payment_reference_id<>NEW.reference_id AND fence>=NEW.fence) THEN
    RAISE EXCEPTION 'A newer request of this order has already been decided' USING ERRCODE='23514', CONSTRAINT='receipt_requires_newest_fence';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER receipt_has_newest_fence BEFORE INSERT ON commerce.synthetic_fin_attempts FOR EACH ROW EXECUTE FUNCTION commerce.verify_receipt_fence();

-- Keys for the seals that this database checks. The owner installs and removes
-- them; no service role may read this table or call the check.
CREATE TABLE commerce.seal_keys (
  purpose text NOT NULL CHECK (purpose IN ('fin-result','commerce-ack')),
  key_id text NOT NULL CHECK (length(key_id) > 0),
  inner_key bytea NOT NULL CHECK (length(inner_key) = 64),
  outer_key bytea NOT NULL CHECK (length(outer_key) = 64),
  PRIMARY KEY (purpose, key_id)
);
REVOKE ALL ON commerce.seal_keys FROM PUBLIC;
-- The fingerprint of packages/shared-utils/fin-result-event.mjs, recomputed from
-- the stored event. A test compares the two.
CREATE FUNCTION commerce.fin_result_fingerprint(event jsonb) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT encode(sha256(convert_to('["click26.fin-terminal-result.v1",' || concat_ws(',', event->'eventVersion', event->'referenceId', event->'attemptKey', event->'orderId',
    event->'paymentRevision', event->'fence', event->'intentSeq', event->'resultVersion', event->'amountMinor', event->'currencyCode', event->'status',
    event->'priceApprovalId', event->'priceApprovalFingerprint', event->'syntheticOnly') || ']', 'UTF8')), 'hex')
$$;
-- HMAC-SHA256 with the two padded key blocks. No key, no seal: it fails closed.
CREATE FUNCTION commerce.seal_is_valid(wanted text, fingerprint text, seal jsonb) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM commerce.seal_keys k WHERE k.purpose = wanted AND k.key_id = seal->>'keyId'
    AND seal->>'mac' = encode(sha256(k.outer_key || sha256(k.inner_key || convert_to(E'click26.db-seal.v1\n' || wanted || E'\n' || fingerprint, 'UTF8'))), 'hex'))
$$;
REVOKE ALL ON FUNCTION commerce.seal_is_valid(text, text, jsonb), commerce.fin_result_fingerprint(jsonb) FROM PUBLIC;

-- The inbox role's connection alone cannot invent a result, and so cannot move a
-- balance: migration 006 ties every balance change to an inbox row.
CREATE FUNCTION commerce.verify_result_seal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE fingerprint text := commerce.fin_result_fingerprint(NEW.payload->'event');
BEGIN
  IF NEW.payload_fingerprint IS DISTINCT FROM fingerprint OR NOT commerce.seal_is_valid('fin-result', fingerprint, NEW.payload->'seal') THEN
    RAISE EXCEPTION 'A FIN result requires the seal of the FIN result signer' USING ERRCODE='23514', CONSTRAINT='inbox_requires_fin_seal';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER result_is_sealed BEFORE INSERT ON commerce.synthetic_fin_inbox FOR EACH ROW EXECUTE FUNCTION commerce.verify_result_seal();
