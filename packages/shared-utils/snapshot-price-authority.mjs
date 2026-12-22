import { isSignedPriceApprovalVerifier } from './signed-price-approval.mjs';

// Checks a Commerce payment snapshot against an Ed25519-signed final price. A
// service without this authority keeps every payment on HOLD; installing it is
// not an on/off switch, because each operation needs its own valid signature.
// No production composition installs it. `readApproval({ orderId })` is owned by
// the server and returns { claims, signature, orderContext }, never client data.
const authorities = new WeakSet();

export function createSnapshotPriceAuthority({ verifier, readApproval } = {}) {
  if (!isSignedPriceApprovalVerifier(verifier) || typeof readApproval !== 'function') throw new TypeError('Signed price verifier and approval reader are required');
  const authority = Object.freeze({
    approves(snapshot) {
      try {
        const { claims, signature, orderContext } = structuredClone(readApproval({ orderId: snapshot.orderId }));
        const evidence = verifier.evaluate({ claims, signature, orderContext });
        if (!evidence || evidence.orderId !== snapshot.orderId || evidence.orderRevision !== snapshot.orderRevision ||
            evidence.currency !== snapshot.currencyCode || evidence.finalTotalMinor !== snapshot.totalMinor ||
            orderContext.planRevision !== snapshot.planRevision || orderContext.parcels.length !== snapshot.parcels.length) return false;
        const allocations = new Map(claims.parcelAllocationsMinor.map(x => [x.parcelId, x.amountMinor]));
        const revisions = new Map(orderContext.parcels.map(x => [x.parcelId, x.packageRevision]));
        return snapshot.parcels.every(p => allocations.get(p.parcelId) === p.amountMinor && revisions.get(p.parcelId) === p.packageRevision);
      } catch { return false; }
    },
  });
  authorities.add(authority);
  return authority;
}

export const isSnapshotPriceAuthority = value => authorities.has(value);
