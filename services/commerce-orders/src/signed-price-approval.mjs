import { createPublicKey, verify } from 'node:crypto';
import { priceApprovalFingerprint } from '../../../packages/shared-utils/price-approval.mjs';

// Experimental verifier only: not connected to payment, persistence, or replay
// protection. The server supplies the key, clock, current order, and approval.
// Do not use this module as an authorization boundary without those controls.
const FIELDS = ['approvalId', 'keyId', 'orderId', 'approvedOrderRevision', 'approvedParcelsFingerprint', 'parcelAllocationsMinor', 'finalTotalMinor', 'currency', 'issuedAt', 'expiresAt'];
const opaque = x => typeof x === 'string' && x.length > 0 && x.trim() === x && !/\s/.test(x);
const minor = x => Number.isSafeInteger(x) && x >= 0;
const iso = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));

// Versioned, UTF-8 JSON with fixed fields and order. The signer must use the
// exact same protocol. Allocations are sorted before signing; duplicates fail.
export function canonicalPriceApprovalClaims(claims) {
  if (!exactKeys(claims, FIELDS) || !opaque(claims.approvalId) || !opaque(claims.keyId) || !opaque(claims.orderId) ||
      !opaque(claims.approvedOrderRevision) || !/^[a-f0-9]{64}$/.test(claims.approvedParcelsFingerprint) ||
      !minor(claims.finalTotalMinor) || !/^[A-Z]{3}$/.test(claims.currency) || !iso(claims.issuedAt) || !iso(claims.expiresAt) ||
      !Array.isArray(claims.parcelAllocationsMinor) || claims.parcelAllocationsMinor.length === 0) throw new TypeError('invalid signed price claims');
  const seen = new Set(); let total = 0;
  const allocations = claims.parcelAllocationsMinor.map(entry => {
    if (!exactKeys(entry, ['parcelId', 'amountMinor']) || !opaque(entry.parcelId) || !minor(entry.amountMinor) || seen.has(entry.parcelId)) throw new TypeError('invalid allocation');
    seen.add(entry.parcelId); total += entry.amountMinor;
    if (!Number.isSafeInteger(total)) throw new TypeError('allocation overflow');
    return { parcelId: entry.parcelId, amountMinor: entry.amountMinor };
  }).sort((a, b) => a.parcelId < b.parcelId ? -1 : a.parcelId > b.parcelId ? 1 : 0);
  if (total !== claims.finalTotalMinor || Date.parse(claims.issuedAt) >= Date.parse(claims.expiresAt)) throw new TypeError('invalid total or validity period');
  return Buffer.from(JSON.stringify({ version: 1, approvalId: claims.approvalId, keyId: claims.keyId, orderId: claims.orderId,
    approvedOrderRevision: claims.approvedOrderRevision, approvedParcelsFingerprint: claims.approvedParcelsFingerprint,
    parcelAllocationsMinor: allocations, finalTotalMinor: claims.finalTotalMinor, currency: claims.currency,
    issuedAt: claims.issuedAt, expiresAt: claims.expiresAt }), 'utf8');
}

export function createSignedPriceApprovalVerifier({ publicKeyPem, keyId, now } = {}) {
  if (!opaque(keyId) || typeof publicKeyPem !== 'string' || typeof now !== 'function') throw new TypeError('configured public key, keyId, and clock are required');
  const key = createPublicKey(publicKeyPem);
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') throw new TypeError('Ed25519 public key is required');
  return Object.freeze({
    verify({ claims, signature, orderContext } = {}) {
      try {
        const payload = canonicalPriceApprovalClaims(claims);
        if (claims.keyId !== keyId || typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return false;
        const sig = Buffer.from(signature, 'base64');
        if (sig.length !== 64 || sig.toString('base64') !== signature || !verify(null, payload, key, sig)) return false;
        const current = now(); const timestamp = current instanceof Date ? current.getTime() : NaN;
        if (!Number.isFinite(timestamp) || timestamp < Date.parse(claims.issuedAt) || timestamp >= Date.parse(claims.expiresAt)) return false;
        if (!orderContext || orderContext.orderId !== claims.orderId || orderContext.orderRevision !== claims.approvedOrderRevision || orderContext.currency !== claims.currency || !Array.isArray(orderContext.parcels)) return false;
        const allocations = new Map(claims.parcelAllocationsMinor.map(x => [x.parcelId, x.amountMinor]));
        if (allocations.size !== orderContext.parcels.length) return false;
        const orderParcelIds = new Set();
        for (const parcel of orderContext.parcels) {
          if (!parcel || !opaque(parcel.parcelId) || orderParcelIds.has(parcel.parcelId) || !allocations.has(parcel.parcelId)) return false;
          orderParcelIds.add(parcel.parcelId);
        }
        const context = { ...orderContext, parcels: orderContext.parcels.map(p => ({ ...p, allocationMinor: allocations.get(p.parcelId) })) };
        return priceApprovalFingerprint(context) === claims.approvedParcelsFingerprint;
      } catch { return false; }
    },
  });
}
