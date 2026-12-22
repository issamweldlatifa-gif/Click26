ALTER TABLE fin_ledger.payment_reservations
  ADD COLUMN release_decision jsonb,
  ADD COLUMN release_result jsonb,
  ADD CONSTRAINT released_has_evidence CHECK (
    (state = 'RELEASED' AND release_decision IS NOT NULL AND release_result IS NOT NULL)
    OR (state <> 'RELEASED' AND release_decision IS NULL AND release_result IS NULL)
  );
