ALTER TABLE fin_ledger.payment_reservations
  ADD COLUMN reconciliation_required boolean NOT NULL DEFAULT false,
  ADD COLUMN commerce_fingerprint text,
  ADD COLUMN commerce_match jsonb,
  ADD COLUMN finalized_result jsonb,
  ADD CONSTRAINT finalized_has_result CHECK (
    (state = 'FINALIZED' AND commerce_fingerprint IS NOT NULL AND commerce_match IS NOT NULL AND finalized_result IS NOT NULL)
    OR (state <> 'FINALIZED' AND commerce_fingerprint IS NULL AND commerce_match IS NULL AND finalized_result IS NULL)
  );
ALTER TABLE fin_ledger.vouchers
  ADD COLUMN face_value_minor bigint CHECK (face_value_minor BETWEEN 1 AND 9007199254740991),
  ADD COLUMN activation_reference_id text UNIQUE,
  ADD COLUMN activation_evidence_ref text;
