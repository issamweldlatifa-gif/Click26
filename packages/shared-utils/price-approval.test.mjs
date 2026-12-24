import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceApprovalFingerprint, isConsistentFinalPrice } from './price-approval.mjs';

function fixture() {
  const snapshot = {orderId:'order-1',orderRevision:'order-rev-1',planRevision:'plan-1',pricingStatus:'FINAL_APPROVED',estimatedTotalMinor:90,finalTotalMinor:120,parcels:[
    {parcelId:'parcel-2',packageRevision:'pack-2',allocationMinor:70,lines:[{offerId:'offer-2',offerVersion:'v1',quantity:1}]},
    {parcelId:'parcel-1',packageRevision:'pack-1',allocationMinor:50,lines:[{offerId:'offer-1',offerVersion:'v1',quantity:2}]},
  ]};
  snapshot.priceApproval={approvalId:'approval-1',approvedBy:'pricing-authority',approvedAt:'2026-01-01T00:00:00Z',approvedOrderRevision:snapshot.orderRevision,approvedParcelsFingerprint:priceApprovalFingerprint(snapshot)};
  return snapshot;
}

test('price approval consistency binds revision, parcels, quantities and final allocations', () => {
  const snapshot=fixture();
  assert.equal(isConsistentFinalPrice(snapshot),true);
  const reordered=structuredClone(snapshot);reordered.parcels.reverse();assert.equal(isConsistentFinalPrice(reordered),true);
  for(const mutate of [
    x=>{x.pricingStatus='ESTIMATE_ONLY'}, x=>{delete x.priceApproval}, x=>{x.priceApproval.approvedBy='customer'},
    x=>{x.orderRevision='changed'}, x=>{x.parcels[0].lines[0].quantity++}, x=>{x.parcels[0].allocationMinor++},
    x=>{x.finalTotalMinor=90}, x=>{x.priceApproval.approvedAt='not-a-date'}, x=>{x.parcels.push(x.parcels[0])},
  ]) {const changed=structuredClone(snapshot);mutate(changed);assert.equal(isConsistentFinalPrice(changed),false);}
});
