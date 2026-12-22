-- Preexisting matches have already changed the payment revision. They require
-- explicit reconciliation, not reinterpretation as receipts.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM commerce.payment_decisions WHERE result->>'status' = 'MATCHED') THEN
    RAISE EXCEPTION 'Existing matched decisions require reconciliation before receipt-only migration';
  END IF;
END $$;
ALTER TABLE commerce.payment_decisions DROP CONSTRAINT payment_decisions_result_check;
ALTER TABLE commerce.payment_decisions ADD CONSTRAINT payment_decisions_result_check
  CHECK (result->>'status' IN ('RECEIPT', 'REJECTED'));
CREATE UNIQUE INDEX one_receipt_per_order_revision ON commerce.payment_decisions (order_id, revision_before)
  WHERE result->>'status' = 'RECEIPT';
