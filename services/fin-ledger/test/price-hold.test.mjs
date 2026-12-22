import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHarness, createActiveVoucher, makePaymentReference, makeSplitPayment, makePaymentReconcile } from './fakes.mjs';

test('F419/F420 and reconciliation fail closed without a trusted final-price authority', async () => {
  const h=createHarness();await createActiveVoucher(h,{voucherId:'hold-voucher',faceValueMinor:20000});
  const before=h.adapter.getSnapshot();
  const reference=makePaymentReference({amountMinor:10000},{idempotencyKey:'hold-f419'});
  assert.equal((await h.c26Pay.createPaymentReference(reference)).reasonCode,'FINAL_PRICE_AUTHORITY_UNAVAILABLE');
  assert.equal((await h.c26Pay.createPaymentReference(reference)).reasonCode,'FINAL_PRICE_AUTHORITY_UNAVAILABLE');
  const command=makeSplitPayment({paymentReferenceId:'old-reference',voucherId:'hold-voucher'},{idempotencyKey:'hold-f420'});
  assert.equal((await h.c26Pay.executeSplitPayment(command)).reasonCode,'FINAL_PRICE_AUTHORITY_UNAVAILABLE');
  const reconciliation=await h.c26Pay.reconcileSplitPayment(makePaymentReconcile({paymentReferenceId:'old-reference',targetIdempotencyKey:'old-key'},{idempotencyKey:'hold-reconcile'}));
  assert.equal(reconciliation.status,'Unknown');assert.equal(reconciliation.reasonCode,'FINAL_PRICE_AUTHORITY_UNAVAILABLE');
  const after=h.adapter.getSnapshot();
  assert.deepEqual(after.vouchers,before.vouchers);assert.deepEqual(after.movements,before.movements);
  assert.deepEqual(after.collectionMatches,before.collectionMatches);assert.deepEqual(after.paymentReferences,before.paymentReferences);
  assert.deepEqual(after.paymentAttempts,before.paymentAttempts);
});
