import { createHash } from 'node:crypto';

// Structural consistency only. This does not authenticate an authority or channel.
const id = value => typeof value === 'string' && value.length > 0 && value.trim() === value && !/\s/.test(value);
const minor = value => Number.isSafeInteger(value) && value >= 0;
const isoTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));

// The caller must supply actual server-owned order data, not customer-provided approval data.
// This is a proposed internal shape, not an authenticated approval protocol.
export function priceApprovalFingerprint({ orderId, orderRevision, planRevision, parcels }) {
  if (!id(orderId) || !id(orderRevision) || !id(planRevision) || !Array.isArray(parcels) || !parcels.length) throw new TypeError('invalid approval context');
  const seen = new Set();
  const canonical = parcels.map(parcel => {
    if (!parcel || !id(parcel.parcelId) || !id(parcel.packageRevision) || seen.has(parcel.parcelId) || !minor(parcel.allocationMinor) || !Array.isArray(parcel.lines) || !parcel.lines.length) throw new TypeError('invalid parcel');
    seen.add(parcel.parcelId);
    const lineIds = new Set();
    const lines = parcel.lines.map(line => {
      if (!line || !id(line.offerId) || !id(line.offerVersion) || !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || lineIds.has(line.offerId)) throw new TypeError('invalid parcel line');
      lineIds.add(line.offerId);
      return { offerId: line.offerId, offerVersion: line.offerVersion, quantity: line.quantity };
    }).sort((a, b) => a.offerId < b.offerId ? -1 : a.offerId > b.offerId ? 1 : 0);
    return { parcelId: parcel.parcelId, packageRevision: parcel.packageRevision, allocationMinor: parcel.allocationMinor, lines };
  }).sort((a, b) => a.parcelId < b.parcelId ? -1 : a.parcelId > b.parcelId ? 1 : 0);
  return createHash('sha256').update(JSON.stringify({ version: 1, orderId, orderRevision, planRevision, parcels: canonical })).digest('hex');
}

export function isConsistentFinalPrice(snapshot) {
  try {
    if (!snapshot || snapshot.pricingStatus !== 'FINAL_APPROVED' || !minor(snapshot.finalTotalMinor) || !snapshot.priceApproval) return false;
    const approval = snapshot.priceApproval;
    if (!id(approval.approvalId) || approval.approvedBy !== 'pricing-authority' || !isoTime(approval.approvedAt) || approval.approvedOrderRevision !== snapshot.orderRevision) return false;
    let total = 0;
    for (const parcel of snapshot.parcels ?? []) {
      if (!minor(parcel.allocationMinor)) return false;
      total += parcel.allocationMinor;
      if (!Number.isSafeInteger(total)) return false;
    }
    return total === snapshot.finalTotalMinor && approval.approvedParcelsFingerprint === priceApprovalFingerprint(snapshot);
  } catch { return false; }
}
