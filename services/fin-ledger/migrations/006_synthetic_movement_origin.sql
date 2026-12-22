-- This table currently supports only F420 redemptions and F424 activations.
-- Refuse to classify old unlabelled rows by guessing their origin.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_ledger.synthetic_movements WHERE operation IS NULL) THEN
    RAISE EXCEPTION 'Unclassified synthetic movements require explicit reconciliation';
  END IF;
END $$;
ALTER TABLE fin_ledger.synthetic_movements
  DROP CONSTRAINT synthetic_movements_operation_check,
  ALTER COLUMN operation SET NOT NULL,
  ADD CONSTRAINT synthetic_movement_operation_kind CHECK (
    (operation = 'F420' AND movement_kind = 'REDEMPTION') OR
    (operation = 'F424' AND movement_kind = 'ACTIVATION')
  );
