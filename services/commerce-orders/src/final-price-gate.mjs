import { isConsistentFinalPrice } from '../../../packages/shared-utils/price-approval.mjs';

// Experimental read-only boundary. NOT wired to payment operations. The two
// dependencies must be installed by server composition, never by a command.
// It does not provide transaction isolation, durable uniqueness, or issuer
// authentication; production use remains on HOLD.
export function createFinalPriceGate({ readOrderContext, pricingAuthorityPort } = {}) {
  if (typeof readOrderContext !== 'function') throw new TypeError('readOrderContext is required');
  if (pricingAuthorityPort !== undefined && (pricingAuthorityPort === null || typeof pricingAuthorityPort.readApproval !== 'function')) {
    throw new TypeError('pricingAuthorityPort.readApproval must be a function');
  }
  return Object.freeze({
    async readApprovedPrice(orderId) {
      if (typeof orderId !== 'string' || !orderId || orderId.trim() !== orderId || /\s/.test(orderId) || !pricingAuthorityPort) return null;
      try {
        const context = await readOrderContext(orderId);
        if (!context || context.orderId !== orderId || !Array.isArray(context.parcels)) return null;
        const original = structuredClone(context);
        // Only an ID leaves the order service. No customer-supplied approval is accepted.
        const issued = await pricingAuthorityPort.readApproval({ orderId });
        if (!issued || !Array.isArray(issued.parcelAllocationsMinor)) return null;
        const allocations = new Map();
        for (const entry of issued.parcelAllocationsMinor) {
          if (!entry || typeof entry.parcelId !== 'string' || allocations.has(entry.parcelId)) return null;
          allocations.set(entry.parcelId, entry.amountMinor);
        }
        if (allocations.size !== original.parcels.length) return null;
        const snapshot = {
          orderId: original.orderId,
          orderRevision: original.orderRevision,
          planRevision: original.planRevision,
          estimatedTotalMinor: original.estimatedTotalMinor,
          pricingStatus: 'FINAL_APPROVED',
          finalTotalMinor: issued.finalTotalMinor,
          parcels: original.parcels.map(parcel => ({ ...parcel, allocationMinor: allocations.get(parcel.parcelId) })),
          priceApproval: structuredClone(issued.priceApproval),
        };
        if (!isConsistentFinalPrice(snapshot)) return null;
        // A read-after-read check catches changes during the port call but is not
        // an atomic check-and-commit and cannot protect financial side effects.
        const current = await readOrderContext(orderId);
        if (JSON.stringify(original) !== JSON.stringify(current)) return null;
        return structuredClone(snapshot);
      } catch {
        return null;
      }
    },
  });
}
