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
