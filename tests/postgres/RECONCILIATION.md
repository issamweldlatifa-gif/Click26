# Reconciliation plan for older sandbox data

**Status: proposed, not approved. Do not run it.** The project owner declined to reconcile or change older data for now. Do not create evidence for past events, change records or release holds. Any later work needs a precise plan, a test with synthetic data in a temporary database, and a separate approval before it touches actual data. HOLD remains.

No migration converts old financial rows by guessing. Each one stops, in its own transaction, when it finds rows that it could only accept by inventing evidence. This page says how to find those rows and who has to decide.

Every database so far is synthetic and disposable, so the correct action today is to recreate it. The steps below apply only if a database must be kept.

## Rules

1. Take a backup, stop the services and the delivery worker, and run the read-only queries with the migration role.
2. FIN decides the outcome of a FIN row. Commerce never infers it from its own rejection, from a timeout or from a missing row.
3. Never delete or edit a terminal row, a movement or a match, and never sign an event for an old decision as if it had been signed at the time. A correction is a new, separately authorised record.
4. An unresolved hold stays held until FIN signs a decision for it.
5. Without a decision the migration stays blocked. Do not bypass its check.

## What each migration refuses

| Before | Find the rows | Decision needed |
| --- | --- | --- |
| Commerce `004` | Q1 | Was the match a real synthetic payment? It already changed the balance, so it is not a receipt. |
| Commerce `005` | Q2 | Which signed price does the attempt belong to? If none exists, keep the attempt out of the upgraded database. |
| FIN `009` | Q3 | F424 data needs its own authorised task. |
| FIN `010` | Q4 | Which old terminal results should Commerce learn about, and who confirms each one? |
| FIN `011` | Q5 | Which authority confirms each old release? |
| FIN `011` | Q6 | Why do the status, the hold and the reservation disagree? Find the cause first. |
| FIN `012` | Q7 | Does Commerce hold the same result? An old `DELIVERED` has no provable acknowledgement, and an old event has no seal. |
| Commerce `007` | Q8 | Does FIN hold the same signed event? If not, treat the payment as unexplained. |
| Commerce `008` | Q9 | Did FIN really make this request, with this fence? A decision without FIN's sealed statement may hold a false fence. |

```sql
-- Q1 (Commerce at 003)
SELECT payment_reference_id, order_id, amount_minor FROM commerce.payment_decisions WHERE result->>'status' = 'MATCHED';
-- Q2 (Commerce at 004)
SELECT reference_id, order_id, amount_minor, terminal FROM commerce.synthetic_fin_attempts;
-- Q3 (FIN at 008)
SELECT voucher_id FROM fin_ledger.vouchers WHERE face_value_minor IS NOT NULL OR activation_reference_id IS NOT NULL OR activation_evidence_ref IS NOT NULL;
SELECT movement_id, reference_id FROM fin_ledger.synthetic_movements WHERE operation = 'F424';
-- Q4 (FIN at 009)
SELECT reference_id, state, voucher_minor, supplement_minor FROM fin_ledger.payment_reservations WHERE state IN ('FINALIZED','RELEASED');
SELECT reference_id, result_version FROM fin_ledger.synthetic_terminal_outbox;
-- Q5 (FIN at 010)
SELECT reference_id, release_decision FROM fin_ledger.payment_reservations WHERE state = 'RELEASED';
-- Q6 (FIN at 010)
SELECT r.reference_id, r.status, p.state FROM fin_ledger.payment_references r LEFT JOIN fin_ledger.payment_reservations p USING (reference_id)
 WHERE r.status <> CASE p.state WHEN 'RESERVED' THEN 'RESERVED' WHEN 'FINALIZED' THEN 'MATCHED' ELSE 'OPEN' END;
SELECT v.voucher_id, v.reserved_minor, COALESCE(sum(p.voucher_minor), 0) AS held FROM fin_ledger.vouchers v
 LEFT JOIN fin_ledger.payment_reservations p ON p.voucher_id = v.voucher_id AND p.state = 'RESERVED'
 GROUP BY v.voucher_id, v.reserved_minor HAVING v.reserved_minor <> COALESCE(sum(p.voucher_minor), 0);
-- Q7 (FIN at 011)
SELECT o.reference_id, o.result_version, o.payload, o.key_id, o.signature, d.state, d.acknowledgement FROM fin_ledger.synthetic_terminal_outbox o
 LEFT JOIN fin_ledger.synthetic_outbox_deliveries d USING (reference_id, result_version) ORDER BY o.outbox_seq;
-- Q8 (Commerce at 006)
SELECT reference_id, result_version, payload_fingerprint, payload, applied_result FROM commerce.synthetic_fin_inbox;
-- Q9 (Commerce at 007)
SELECT d.payment_reference_id, d.idempotency_key, d.order_id, d.fence, d.result->>'status' AS status, a.terminal FROM commerce.payment_decisions d
 LEFT JOIN commerce.synthetic_fin_attempts a ON a.reference_id = d.payment_reference_id ORDER BY d.order_id, d.fence;
```

## Rows that upgrade but still need attention

- **Holds without a price binding or a fence.** They stay held and cannot be finalized or released: `SELECT reference_id FROM fin_ledger.payment_reservations WHERE state = 'RESERVED' AND fence IS NULL;`
- **Reservations whose fence and intent differ.** Issued numbers do not change, and the order's counter continues above both: `SELECT reference_id, fence, intent_seq FROM fin_ledger.payment_reservations WHERE fence <> intent_seq;`

Compare Q7 and Q8 by reference, version and signed content. A FIN event without a Commerce row was not delivered, whatever its delivery state says. That includes no-effect results that Commerce `005` and earlier acknowledged without a row. A Commerce row without the same FIN event needs an investigation. How to carry matching pairs over the upgrade is **not designed**: it needs an authority that may seal old events, and none exists.
