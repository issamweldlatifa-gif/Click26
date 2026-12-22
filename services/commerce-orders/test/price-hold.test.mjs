import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHarness, review, confirmCommand } from './fakes.mjs';

test('Commerce refuses estimate and caller-supplied approval without changing the payment snapshot', async () => {
  const h=createHarness(); const reviewed=await review(h);
  const confirmed=await h.service.confirmOrder(confirmCommand(reviewed.result.reviewId,reviewed.result.quoteRevision));
  const orderId=confirmed.result.order.orderId; const before=h.service.readPaymentSnapshot({orderId});
  const match={orderId,paymentReferenceId:'hold-reference',paymentIdempotencyKey:'hold-key',paymentRevision:before.paymentRevision,currencyCode:'TND',syntheticOnly:true,paidToDateMinor:0,amountDueMinor:before.amountDueMinor,amountMinor:100};
  const result=h.service.recordMatchedPayment(match);
  assert.equal(result.status,'REJECTED');assert.equal(result.reasonCode,'FINAL_PRICE_AUTHORITY_UNAVAILABLE');
  assert.equal(h.service.recordMatchedPayment({...match,priceApproval:{approvedBy:'pricing-authority'}}).status,'REJECTED');
  assert.deepEqual(h.service.recordMatchedPayment(match),result);
  assert.deepEqual(h.service.readPaymentSnapshot({orderId}),before);
});

test('competing and repeated allocations remain unchanged while authority is unavailable', async () => {
  const h=createHarness(); const reviewed=await review(h);
  const confirmed=await h.service.confirmOrder(confirmCommand(reviewed.result.reviewId,reviewed.result.quoteRevision));
  const orderId=confirmed.result.order.orderId; const before=h.service.readPaymentSnapshot({orderId});
  const base={orderId,paymentRevision:before.paymentRevision,currencyCode:'TND',syntheticOnly:true,
    paidToDateMinor:before.paidToDateMinor,amountDueMinor:before.amountDueMinor,amountMinor:100};
  const requests=[{...base,paymentReferenceId:'hold-race-1',paymentIdempotencyKey:'hold-race-key-1'},
    {...base,paymentReferenceId:'hold-race-2',paymentIdempotencyKey:'hold-race-key-2'}];
  const results=await Promise.all(requests.map(request => Promise.resolve().then(() => h.service.recordMatchedPayment(request))));
  for (const result of results) assert.deepEqual(result,{status:'REJECTED',reasonCode:'FINAL_PRICE_AUTHORITY_UNAVAILABLE'});
  for (const request of requests) assert.deepEqual(h.service.recordMatchedPayment(request),results[0]);
  assert.deepEqual(h.service.readPaymentSnapshot({orderId}),before);
});

test('an installed authority still refuses an allocation without a valid signature for the current snapshot', async () => {
  for (const tamperApproval of [() => null, a => ({...a,signature:Buffer.alloc(64).toString('base64')}), a => ({...a,claims:{...a.claims,finalTotalMinor:1}})]) {
    const h=createHarness({signedPrice:true,tamperApproval}); const reviewed=await review(h);
    const confirmed=await h.service.confirmOrder(confirmCommand(reviewed.result.reviewId,reviewed.result.quoteRevision));
    const orderId=confirmed.result.order.orderId; const before=h.service.readPaymentSnapshot({orderId});
    const match={orderId,paymentReferenceId:'unsigned-reference',paymentIdempotencyKey:'unsigned-key',paymentRevision:before.paymentRevision,currencyCode:'TND',syntheticOnly:true,paidToDateMinor:0,amountDueMinor:before.amountDueMinor,amountMinor:100};
    assert.deepEqual(h.service.recordMatchedPayment(match),{status:'REJECTED',reasonCode:'FINAL_PRICE_UNVERIFIED'});
    assert.deepEqual(h.service.readPaymentSnapshot({orderId}),before);
  }
});
