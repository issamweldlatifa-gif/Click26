-- Do not guess the origin of existing redemptions. This experimental migration
-- requires explicit reconciliation before it can be used on a nonempty ledger.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_ledger.synthetic_movements WHERE movement_kind = 'REDEMPTION') THEN
    RAISE EXCEPTION 'Existing redemptions require an explicit operation classification';
  END IF;
END $$;
ALTER TABLE fin_ledger.synthetic_movements
  ADD COLUMN operation text CHECK (operation IS NULL OR operation = 'F420');
ALTER TABLE fin_ledger.synthetic_movements
  DROP CONSTRAINT synthetic_movements_reference_id_movement_kind_key;
CREATE UNIQUE INDEX f420_one_redemption_per_reference
  ON fin_ledger.synthetic_movements (reference_id)
  WHERE synthetic_only AND operation = 'F420' AND movement_kind = 'REDEMPTION';
