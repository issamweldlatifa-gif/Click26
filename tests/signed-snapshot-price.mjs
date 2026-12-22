// Test-only price authority for the in-memory services: an ephemeral key signs
// the snapshot that the test itself supplies. It is not proof of a real approval.
import { generateKeyPairSync, sign } from 'node:crypto';
import { priceApprovalFingerprint } from '../packages/shared-utils/price-approval.mjs';
import { canonicalPriceApprovalClaims, createSignedPriceApprovalVerifier } from '../packages/shared-utils/signed-price-approval.mjs';
import { createSnapshotPriceAuthority } from '../packages/shared-utils/snapshot-price-authority.mjs';

export function createTestPriceAuthority({ readSnapshot, now, tamper = (approval) => approval }) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const verifier = createSignedPriceApprovalVerifier({ publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(), keyId: 'test-key', now });
  return createSnapshotPriceAuthority({ verifier, readApproval({ orderId }) {
    const snapshot = readSnapshot({ orderId });
    const orderContext = { orderId, orderRevision: snapshot.orderRevision, planRevision: snapshot.planRevision, currency: snapshot.currencyCode,
      parcels: snapshot.parcels.map(({ parcelId, packageRevision }) => ({ parcelId, packageRevision, lines: [{ offerId: 'test-offer', offerVersion: 'v1', quantity: 1 }] })) };
    const amounts = new Map(snapshot.parcels.map((p) => [p.parcelId, p.amountMinor]));
    const claims = { approvalId: `approval-${orderId}`, keyId: 'test-key', orderId, approvedOrderRevision: snapshot.orderRevision,
      approvedParcelsFingerprint: priceApprovalFingerprint({ ...orderContext, parcels: orderContext.parcels.map((p) => ({ ...p, allocationMinor: amounts.get(p.parcelId) })) }),
      parcelAllocationsMinor: snapshot.parcels.map(({ parcelId, amountMinor }) => ({ parcelId, amountMinor })), finalTotalMinor: snapshot.totalMinor, currency: snapshot.currencyCode,
      issuedAt: new Date(now().getTime() - 3600000).toISOString(), expiresAt: new Date(now().getTime() + 3600000).toISOString() };
    return tamper({ claims, signature: sign(null, canonicalPriceApprovalClaims(claims), privateKey).toString('base64'), orderContext });
  } });
}
