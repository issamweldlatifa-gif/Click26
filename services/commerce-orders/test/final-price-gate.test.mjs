import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFinalPriceGate } from '../src/final-price-gate.mjs';
import { priceApprovalFingerprint } from '../../../packages/shared-utils/price-approval.mjs';

function fixture() {
  let context = { orderId: 'order-1', orderRevision: 'order-r1', planRevision: 'plan-r1', estimatedTotalMinor: 80,
    parcels: [{ parcelId: 'parcel-1', packageRevision: 'package-r1', lines: [{ offerId: 'offer-1', offerVersion: 'offer-r1', quantity: 2 }] }] };
  let issued = { finalTotalMinor: 120, parcelAllocationsMinor: [{ parcelId: 'parcel-1', amountMinor: 120 }] };
  issued.priceApproval = { approvalId: 'test-authority-1', approvedBy: 'pricing-authority', approvedAt: '2026-01-01T00:00:00Z', approvedOrderRevision: context.orderRevision,
    approvedParcelsFingerprint: priceApprovalFingerprint({ ...context, parcels: context.parcels.map(p => ({ ...p, allocationMinor: 120 })) }) };
  const gate = createFinalPriceGate({ readOrderContext: async () => structuredClone(context), pricingAuthorityPort: { async readApproval() { return structuredClone(issued); } } });
  return { gate, context: () => context, issued: () => issued };
}

test('server-composed test authority supplies a distinct final price to the isolated read gate', async () => {
  const f = fixture();
  const result = await f.gate.readApprovedPrice('order-1');
  assert.equal(result.pricingStatus, 'FINAL_APPROVED');
  assert.equal(result.estimatedTotalMinor, 80);
  assert.equal(result.finalTotalMinor, 120);
  assert.equal(result.parcels[0].allocationMinor, 120);
  result.finalTotalMinor = 1;
  assert.equal((await f.gate.readApprovedPrice('order-1')).finalTotalMinor, 120);
});

test('gate stays closed for missing authority, forged caller arguments, and invalid issuer data', async () => {
  const f = fixture();
  const absent = createFinalPriceGate({ readOrderContext: async () => structuredClone(f.context()) });
  assert.equal(await absent.readApprovedPrice('order-1', f.issued()), null);
  const forged = structuredClone(f.issued()); forged.finalTotalMinor = 80;
  assert.equal((await f.gate.readApprovedPrice('order-1', forged)).finalTotalMinor, 120);
  f.issued().priceApproval.approvedBy = 'customer';
  assert.equal(await f.gate.readApprovedPrice('order-1'), null);
  assert.equal(await createFinalPriceGate({ readOrderContext: async () => f.context(), pricingAuthorityPort: { async readApproval() { throw new Error('offline'); } } }).readApprovedPrice('order-1'), null);
});

test('gate rejects changes to order, plan, package, parcel, offer and quantity as well as mismatched allocations', async t => {
  const changes = {
    orderRevision: x => { x.context().orderRevision = 'order-r2'; },
    planRevision: x => { x.context().planRevision = 'plan-r2'; },
    parcel: x => { x.context().parcels[0].parcelId = 'parcel-2'; },
    package: x => { x.context().parcels[0].packageRevision = 'package-r2'; },
    offer: x => { x.context().parcels[0].lines[0].offerVersion = 'offer-r2'; },
    quantity: x => { x.context().parcels[0].lines[0].quantity++; },
    allocation: x => { x.issued().parcelAllocationsMinor[0].amountMinor++; },
    duplicate: x => { x.issued().parcelAllocationsMinor.push({ ...x.issued().parcelAllocationsMinor[0] }); },
  };
  for (const [name, mutate] of Object.entries(changes)) await t.test(name, async () => {
    const f = fixture(); mutate(f); assert.equal(await f.gate.readApprovedPrice('order-1'), null);
  });
});

test('gate detects an order context changed while the authority was being read', async () => {
  const f = fixture();
  const gate = createFinalPriceGate({ readOrderContext: async () => structuredClone(f.context()), pricingAuthorityPort: { async readApproval() { f.context().orderRevision = 'order-r2'; return f.issued(); } } });
  assert.equal(await gate.readApprovedPrice('order-1'), null);
});
