-- Both tables are synthetic and their F420 effects must be bound to the
-- finalized reservation, including its exact voucher/evidence and amount.
-- Refuse to infer or silently repair older inconsistent records.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM fin_ledger.synthetic_movements m
    LEFT JOIN fin_ledger.payment_reservations r ON r.reference_id=m.reference_id
    WHERE m.operation='F420' AND (r.reference_id IS NULL OR r.state <> 'FINALIZED'
      OR r.voucher_id <> m.voucher_id OR r.voucher_minor <> m.amount_minor)
  ) OR EXISTS (
    SELECT 1 FROM fin_ledger.collection_matches m
    LEFT JOIN fin_ledger.payment_reservations r ON r.reference_id=m.reference_id
    WHERE r.reference_id IS NULL OR r.state <> 'FINALIZED'
      OR r.evidence_ref IS DISTINCT FROM m.evidence_ref OR r.supplement_minor <> m.amount_minor
  ) THEN
    RAISE EXCEPTION 'Existing synthetic effects require reconciliation';
  END IF;
END $$;
CREATE FUNCTION fin_ledger.verify_synthetic_f420_effect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'synthetic_movements' THEN
    IF NEW.operation = 'F420' AND NOT EXISTS (
      SELECT 1 FROM fin_ledger.payment_reservations r WHERE r.reference_id=NEW.reference_id
      AND r.state='FINALIZED' AND r.voucher_id=NEW.voucher_id AND r.voucher_minor=NEW.amount_minor
    ) THEN RAISE EXCEPTION 'F420 movement requires matching finalized reservation' USING ERRCODE='23514'; END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM fin_ledger.payment_reservations r WHERE r.reference_id=NEW.reference_id
      AND r.state='FINALIZED' AND r.evidence_ref=NEW.evidence_ref AND r.supplement_minor=NEW.amount_minor
    ) THEN RAISE EXCEPTION 'F420 collection requires matching finalized reservation' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER f420_movement_has_final_reservation
  AFTER INSERT ON fin_ledger.synthetic_movements DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_synthetic_f420_effect();
CREATE CONSTRAINT TRIGGER f420_collection_has_final_reservation
  AFTER INSERT ON fin_ledger.collection_matches DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION fin_ledger.verify_synthetic_f420_effect();
