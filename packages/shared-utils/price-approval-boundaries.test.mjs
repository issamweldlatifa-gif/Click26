import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isConsistentFinalPrice, priceApprovalFingerprint } from './price-approval.mjs';

// This is a structural contract test, not a trusted authority or a payment path.
function approvedFixture() {
  const snapshot = {
    orderId: 'order-1', orderRevision: 'order-revision-1', planRevision: 'plan-revision-1',
    pricingStatus: 'FINAL_APPROVED', estimatedTotalMinor: 80, finalTotalMinor: 130,
    parcels: [
      { parcelId: 'parcel-1', packageRevision: 'package-1', allocationMinor: 70, lines: [{ offerId: 'offer-1', offerVersion: 'version-1', quantity: 2 }] },
      { parcelId: 'parcel-2', packageRevision: 'package-2', allocationMinor: 60, lines: [{ offerId: 'offer-2', offerVersion: 'version-2', quantity: 1 }] },
    ],
  };
  snapshot.priceApproval = { approvalId: 'approval-1', approvedBy: 'pricing-authority', approvedAt: '2026-01-01T00:00:00Z', approvedOrderRevision: snapshot.orderRevision, approvedParcelsFingerprint: priceApprovalFingerprint(snapshot) };
  return snapshot;
}

test('structural approval binds order, plan, parcel, package, offer, version, quantity and allocation', async t => {
  const changes = {
    order: x => { x.orderId = 'other-order'; },
    revision: x => { x.orderRevision = 'other-revision'; },
    plan: x => { x.planRevision = 'other-plan'; },
    parcel: x => { x.parcels[0].parcelId = 'other-parcel'; },
    package: x => { x.parcels[0].packageRevision = 'other-package'; },
    offer: x => { x.parcels[0].lines[0].offerId = 'other-offer'; },
    version: x => { x.parcels[0].lines[0].offerVersion = 'other-version'; },
    quantity: x => { x.parcels[0].lines[0].quantity += 1; },
    allocation: x => { x.parcels[0].allocationMinor += 1; x.parcels[1].allocationMinor -= 1; },
    allocationSum: x => { x.parcels[0].allocationMinor += 1; x.priceApproval.approvedParcelsFingerprint = priceApprovalFingerprint(x); },
    finalTotal: x => { x.finalTotalMinor = x.estimatedTotalMinor; },
  };
  assert.equal(isConsistentFinalPrice(approvedFixture()), true);
  for (const [name, mutate] of Object.entries(changes)) await t.test(name, () => {
    const changed = approvedFixture(); mutate(changed);
    assert.equal(isConsistentFinalPrice(changed), false);
  });
});

test('structural consistency must not be confused with pricing-authority authentication', () => {
  const forged = approvedFixture();
  forged.priceApproval.approvalId = 'client-forged-approval';
  // Consistency deliberately cannot authenticate issuer. Services must not trust this alone.
  assert.equal(isConsistentFinalPrice(forged), true);
});
