-- FIN owns these per-reference counters. Reservation and fence allocation
-- commit together; values are never published before that commit.
ALTER TABLE fin_ledger.payment_references
  ADD COLUMN fence_counter bigint NOT NULL DEFAULT 0 CHECK (fence_counter BETWEEN 0 AND 9007199254740991),
  ADD COLUMN intent_counter bigint NOT NULL DEFAULT 0 CHECK (intent_counter BETWEEN 0 AND 9007199254740991);
-- Preserve already stored experimental fences; do not assign identity or invent
-- a fence for legacy unfenced attempts.
UPDATE fin_ledger.payment_references r
SET fence_counter=p.fence, intent_counter=p.intent_seq
FROM fin_ledger.payment_reservations p
WHERE p.reference_id=r.reference_id AND p.fence IS NOT NULL AND p.intent_seq IS NOT NULL;
