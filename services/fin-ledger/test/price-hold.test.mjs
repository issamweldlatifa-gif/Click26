import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHarness, createActiveVoucher, makePaymentReference, makeSplitPayment, makePaymentReconcile, makeCommand, outcomeFor, DEFAULT_ORDER_SNAPSHOT } from './fakes.mjs';
import { createC26PayService } from '../src/c26-pay-service.mjs';
import { createSyntheticFinLedgerAdapter } from '../src/synthetic-adapter.mjs';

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


test('wrapped Commerce snapshots cannot bypass HOLD; unknown reads preserve the caller envelope', async () => {
  const h=createHarness(); const before=h.adapter.getSnapshot();
  let readStatus='Success';
  const orderPort={
    async readPaymentSnapshot({orderId}) {
      const read=makeCommand('COMMERCE.order-payment-snapshot.read',{orderId},{idempotencyKey:'snapshot-read'});
      return readStatus==='Success' ? outcomeFor(read,'Success',{result:structuredClone(DEFAULT_ORDER_SNAPSHOT)}) :
        outcomeFor(read,'Unknown',{reasonCode:'COMMERCE_SNAPSHOT_UNKNOWN'});
    },
    async recordMatchedPayment() { throw new Error('no matching during F419'); },
  };
  const service=createC26PayService({finLedgerPort:h.port,orderPort});
  const command=makePaymentReference({amountMinor:10000},{messageId:'wrapped-hold-message',correlationId:'wrapped-hold-correlation',idempotencyKey:'wrapped-hold-key'});
  const blocked=await service.createPaymentReference(command);
  assert.equal(blocked.status,'Rejected'); assert.equal(blocked.reasonCode,'FINAL_PRICE_AUTHORITY_UNAVAILABLE');
  assert.equal(blocked.commandMessageId,command.messageId); assert.equal(blocked.correlationId,command.correlationId);
  assert.deepEqual(h.adapter.getSnapshot(),before);
  readStatus='Unknown';
  const unknown=await service.createPaymentReference(command);
  assert.equal(unknown.status,'Unknown'); assert.equal(unknown.reasonCode,'COMMERCE_SNAPSHOT_UNKNOWN');
  assert.equal(unknown.commandMessageId,command.messageId); assert.equal(unknown.correlationId,command.correlationId);
  assert.deepEqual(h.adapter.getSnapshot(),before);
});

test('an installed authority still requires a valid signature for the exact snapshot', async () => {
  for (const look of [true, {}, { approves: () => true }]) assert.throws(() => createSyntheticFinLedgerAdapter({ priceAuthority: look }), /must verify signed approvals/);
  const refusals = {
    'bad signature': a => ({ ...a, signature: Buffer.alloc(64).toString('base64') }),
    'changed total': a => ({ ...a, claims: { ...a.claims, finalTotalMinor: 49999 } }),
    'other order context': a => ({ ...a, orderContext: { ...a.orderContext, planRevision: 'other-plan' } }),
    'no approval': () => null,
  };
  for (const [name, tamperApproval] of Object.entries(refusals)) {
    const h=createHarness({ signedPrice:true, tamperApproval }); await createActiveVoucher(h,{voucherId:'signed-hold',faceValueMinor:20000});
    const before=h.adapter.getSnapshot();
    const outcome=await h.c26Pay.createPaymentReference(makePaymentReference({amountMinor:10000},{idempotencyKey:'signed-hold-f419'}));
    assert.equal(outcome.reasonCode,'FINAL_PRICE_UNVERIFIED',name);
    assert.deepEqual(h.adapter.getSnapshot().paymentReferences,before.paymentReferences);
  }
  // An approval that stops being valid after F419 also stops F420.
  let revoked=false;
  const h=createHarness({ signedPrice:true, tamperApproval:a => revoked ? null : a }); await createActiveVoucher(h,{voucherId:'revoked',faceValueMinor:20000});
  const reference=await h.c26Pay.createPaymentReference(makePaymentReference({amountMinor:10000},{idempotencyKey:'revoked-f419'}));
  assert.equal(reference.status,'Success'); revoked=true;
  const before=h.adapter.getSnapshot();
  const paid=await h.c26Pay.executeSplitPayment(makeSplitPayment({paymentReferenceId:reference.result.referenceId,voucherId:'revoked'},{idempotencyKey:'revoked-f420'}));
  assert.equal(paid.reasonCode,'FINAL_PRICE_UNVERIFIED');
  const after=h.adapter.getSnapshot();
  assert.deepEqual(after.vouchers,before.vouchers); assert.deepEqual(after.movements,before.movements);
});
