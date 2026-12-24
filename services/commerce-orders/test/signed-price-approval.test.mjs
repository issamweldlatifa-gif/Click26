import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { priceApprovalFingerprint } from '../../../packages/shared-utils/price-approval.mjs';
import { canonicalPriceApprovalClaims, createSignedPriceApprovalVerifier } from '../src/signed-price-approval.mjs';

function fixture() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const orderContext = { orderId: 'order-1', orderRevision: 'revision-1', planRevision: 'plan-1', currency: 'TND',
    parcels: [{ parcelId: 'parcel-1', packageRevision: 'package-1', lines: [{ offerId: 'offer-1', offerVersion: 'v1', quantity: 2 }] }] };
  const claims = { approvalId: 'approval-1', keyId: 'test-key-1', orderId: 'order-1', approvedOrderRevision: 'revision-1',
    approvedParcelsFingerprint: priceApprovalFingerprint({ ...orderContext, parcels: orderContext.parcels.map(p => ({ ...p, allocationMinor: 125 })) }),
    parcelAllocationsMinor: [{ parcelId: 'parcel-1', amountMinor: 125 }], finalTotalMinor: 125, currency: 'TND',
    issuedAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-02T00:00:00.000Z' };
  const signature = sign(null, canonicalPriceApprovalClaims(claims), privateKey).toString('base64');
  const verifier = createSignedPriceApprovalVerifier({ publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(), keyId: 'test-key-1', now: () => new Date('2026-01-01T12:00:00.000Z') });
  return { verifier, claims, signature, orderContext, publicKey, privateKey };
}

test('isolated Ed25519 verifier accepts signed current server-owned context', () => {
  const f = fixture(); assert.equal(f.verifier.verify(f), true);
});

test('isolated verifier rejects tampered claims, contexts and signature', async t => {
  const changes = {
    approvalId: f => { f.claims.approvalId = 'other'; },
    keyId: f => { f.claims.keyId = 'other'; },
    finalTotalMinor: f => { f.claims.finalTotalMinor++; },
    allocation: f => { f.claims.parcelAllocationsMinor[0].amountMinor++; },
    revision: f => { f.orderContext.orderRevision = 'revision-2'; },
    plan: f => { f.orderContext.planRevision = 'plan-2'; },
    parcel: f => { f.orderContext.parcels[0].parcelId = 'parcel-2'; },
    package: f => { f.orderContext.parcels[0].packageRevision = 'package-2'; },
    offer: f => { f.orderContext.parcels[0].lines[0].offerVersion = 'v2'; },
    quantity: f => { f.orderContext.parcels[0].lines[0].quantity++; },
    signature: f => { f.signature = Buffer.alloc(64).toString('base64'); },
    missingSignature: f => { delete f.signature; },
  };
  for (const [name, change] of Object.entries(changes)) await t.test(name, () => { const f = fixture(); change(f); assert.equal(f.verifier.verify(f), false); });
});

test('isolated verifier rejects wrong key, missing configuration and expired claims', () => {
  const f = fixture(); const wrong = generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'}).toString();
  assert.equal(createSignedPriceApprovalVerifier({publicKeyPem:wrong,keyId:'test-key-1',now:()=>new Date('2026-01-01T12:00:00.000Z')}).verify(f), false);
  assert.equal(createSignedPriceApprovalVerifier({publicKeyPem:f.publicKey.export({format:'pem',type:'spki'}).toString(),keyId:'test-key-1',now:()=>new Date('2026-01-02T00:00:00.000Z')}).verify(f), false);
  assert.throws(() => createSignedPriceApprovalVerifier({keyId:'test-key-1',now:()=>new Date()}));
});

test('signed claims must have exactly the current server parcel IDs, including when counts match', async t => {
  for (const scenario of ['extra-id', 'missing-current-id', 'equal-count-different-id']) await t.test(scenario, () => {
    const f = fixture();
    const other = { parcelId: 'parcel-2', packageRevision: 'package-2', lines: [{ offerId: 'offer-2', offerVersion: 'v1', quantity: 1 }] };
    const signedParcels = structuredClone(f.orderContext.parcels);
    if (scenario === 'extra-id') signedParcels.push(other);
    if (scenario === 'missing-current-id') f.orderContext.parcels.push(other);
    if (scenario === 'equal-count-different-id') signedParcels[0].parcelId = 'parcel-other';
    f.claims.parcelAllocationsMinor = signedParcels.map((p, i) => ({ parcelId: p.parcelId, amountMinor: i === 0 ? 125 : 0 }));
    f.claims.approvedParcelsFingerprint = priceApprovalFingerprint({ ...f.orderContext, parcels: signedParcels.map((p, i) => ({ ...p, allocationMinor: i === 0 ? 125 : 0 })) });
    f.signature = sign(null, canonicalPriceApprovalClaims(f.claims), f.privateKey).toString('base64');
    assert.equal(f.verifier.verify({ ...f, orderContext: { ...f.orderContext, parcels: signedParcels } }), true);
    assert.equal(f.verifier.verify(f), false);
  });
});
