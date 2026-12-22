import { makeOutcome, OutcomeStatus } from "../../../packages/api-contracts/index.mjs";
import { CommerceOperation as Op } from "../src/operations.mjs";
import { createCommerceOrdersService } from "../src/service.mjs";
import { createTestPriceAuthority } from "../../../tests/signed-snapshot-price.mjs";

export const TEST_TIME = "2026-12-17T12:00:00.000Z";
export const DEFAULT_OFFER = Object.freeze({
  id: "offer-1",
  version: "offer-v1",
  status: "PUBLISHED",
  currencyCode: "TND",
  unitPriceMinor: 10000,
  expiresAt: "2027-01-01T00:00:00.000Z",
});
export const DEFAULT_VIDEO = Object.freeze({
  id: "video-1",
  status: "PUBLISHED",
  mediaRef: "media-video-1",
  offerId: DEFAULT_OFFER.id,
});

export function makeCommand(operation, payload, options = {}) {
  const command = {
    contractVersion: "1",
    messageId: options.messageId ?? `message-${operation.replaceAll(".", "-")}`,
    correlationId: options.correlationId ?? "correlation-test-1",
    idempotencyKey: options.idempotencyKey ?? `idem-${operation.replaceAll(".", "-")}`,
    operation,
    refs: structuredClone(options.refs ?? {}),
    payload: structuredClone(payload),
  };
  if (options.causationId) command.causationId = options.causationId;
  return command;
}

export function createHarness({
  offers = [DEFAULT_OFFER],
  videos = [DEFAULT_VIDEO],
  stock = { [DEFAULT_OFFER.id]: 10 },
  parcelize,
  planRevision = "plan-v1",
  quoteRevision = "quote-v1",
  quoteExpiresAt = "2026-12-18T12:00:00.000Z",
  estimatedShippingMinor = 1200,
  estimatedAdvanceMinor = 500,
  availabilityOverride,
  plannerOverride,
  quoteOverride,
  reserveResponse,
  lookupOverride,
  inventoryPortOverride,
  // Opt in explicitly; the default harness keeps the payment HOLD.
  signedPrice = false,
  tamperApproval,
} = {}) {
  const offerStore = new Map(offers.map((offer) => [offer.id, structuredClone(offer)]));
  const videoStore = new Map(videos.map((video) => [video.id, structuredClone(video)]));
  const stockStore = new Map(Object.entries(stock));
  const counters = {
    catalogVideoReads: 0,
    catalogOfferReads: 0,
    availabilityReads: 0,
    parcelPlans: 0,
    quotes: 0,
    reservations: 0,
    reservationLookups: 0,
    ordersGenerated: 0,
  };
  const reservations = new Map();
  const reservationAttempts = new Map();
  let idCounter = 0;

  const catalogPort = {
    async getVideo({ videoId }) {
      counters.catalogVideoReads += 1;
      return videoStore.has(videoId) ? structuredClone(videoStore.get(videoId)) : null;
    },
    async getOffer({ offerId }) {
      counters.catalogOfferReads += 1;
      return offerStore.has(offerId) ? structuredClone(offerStore.get(offerId)) : null;
    },
  };

  const availabilityPort = {
    async lookupAvailability(command) {
      counters.availabilityReads += 1;
      if (availabilityOverride) return availabilityOverride(command, counters);
      const { offerId, offerVersion } = command.payload;
      const result = makeOutcome(command, OutcomeStatus.Success, {
        result: {
          offerId,
          offerVersion,
          availableQuantity: stockStore.get(offerId) ?? 0,
          checkedAt: TEST_TIME,
          freshness: "CURRENT",
        },
      });
      return result;
    },
  };

  const parcelPlanner = {
    async plan(command) {
      counters.parcelPlans += 1;
      if (plannerOverride) return plannerOverride(command, counters);
      const selections = command.payload.selections;
      const parcels = parcelize
        ? parcelize(structuredClone(selections), counters)
        : selections.map((selection) => ({
          parcelId: `parcel-${selection.offerId}`,
          lines: [{ offerId: selection.offerId, quantity: selection.quantity }],
        }));
      return makeOutcome(command, OutcomeStatus.Success, {
        result: { revision: planRevision, parcels },
      });
    },
  };

  const quotePort = {
    async quote(command) {
      counters.quotes += 1;
      if (quoteOverride) return quoteOverride(command, counters);
      const parcels = command.payload.plan.parcels.map((parcel) => ({
        parcelId: parcel.parcelId,
        estimatedShippingMinor: typeof estimatedShippingMinor === "function"
          ? estimatedShippingMinor(parcel, counters)
          : estimatedShippingMinor,
        estimatedAdvanceMinor: typeof estimatedAdvanceMinor === "function"
          ? estimatedAdvanceMinor(parcel, counters)
          : estimatedAdvanceMinor,
      }));
      return makeOutcome(command, OutcomeStatus.Success, {
        result: {
          revision: quoteRevision,
          currencyCode: command.payload.offers[0].currencyCode,
          expiresAt: quoteExpiresAt,
          parcels,
        },
      });
    },
  };

  const defaultInventoryPort = {
    reserveAtomic(command) {
      counters.reservations += 1;
      const key = command.idempotencyKey;
      const fingerprint = JSON.stringify(command.payload);
      const prior = reservationAttempts.get(key);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          return makeOutcome(command, OutcomeStatus.Rejected, { reasonCode: "IDEMPOTENCY_KEY_REUSE" });
        }
        return structuredClone(prior.outcome);
      }

      const selections = command.payload.selections;
      const insufficient = selections.find((selection) => (stockStore.get(selection.offerId) ?? 0) < selection.quantity);
      if (insufficient) {
        const outcome = makeOutcome(command, OutcomeStatus.Rejected, { reasonCode: "STOCK_UNAVAILABLE" });
        reservationAttempts.set(key, { fingerprint, outcome: structuredClone(outcome) });
        return outcome;
      }

      for (const selection of selections) {
        stockStore.set(selection.offerId, (stockStore.get(selection.offerId) ?? 0) - selection.quantity);
      }
      const reservationRef = `reservation-${reservations.size + 1}`;
      const record = { reservationRef, selections: structuredClone(selections) };
      reservations.set(key, record);
      const outcome = reserveResponse
        ? reserveResponse(command, record)
        : makeOutcome(command, OutcomeStatus.Success, { result: { reservationRef } });
      reservationAttempts.set(key, { fingerprint, outcome: structuredClone(outcome) });
      return outcome;
    },
    async lookupReservation(command) {
      counters.reservationLookups += 1;
      if (lookupOverride) return lookupOverride(command, counters, reservations);
      const targetIdempotencyKey = command.payload.targetIdempotencyKey;
      const reservation = reservations.get(targetIdempotencyKey);
      if (reservation) {
        return makeOutcome(command, OutcomeStatus.Success, {
          result: { targetIdempotencyKey, reservationRef: reservation.reservationRef },
        });
      }
      return makeOutcome(command, OutcomeStatus.Rejected, {
        reasonCode: "RESERVATION_NOT_FOUND",
        result: { targetIdempotencyKey },
      });
    },
  };

  const inventoryPort = inventoryPortOverride ?? defaultInventoryPort;
  const priceAuthority = signedPrice ? createTestPriceAuthority({
    readSnapshot: (input) => service.readPaymentSnapshot(input),
    now: () => new Date(TEST_TIME),
    tamper: tamperApproval,
  }) : undefined;
  const service = createCommerceOrdersService({
    priceAuthority,
    catalogPort,
    availabilityPort,
    parcelPlanner,
    quotePort,
    inventoryPort,
    idFactory(kind) {
      idCounter += 1;
      if (kind === "order") counters.ordersGenerated += 1;
      return `${kind}-${String(idCounter).padStart(4, "0")}`;
    },
    now: () => new Date(TEST_TIME),
  });

  return {
    service,
    counters,
    priceAuthority,
    offers: offerStore,
    videos: videoStore,
    stock: stockStore,
    reservations,
    reservationAttempts,
    inventoryPort,
    catalogPort,
    availabilityPort,
    parcelPlanner,
    quotePort,
  };
}

export async function review(harness, selections = [{
  offerId: DEFAULT_OFFER.id,
  offerVersion: DEFAULT_OFFER.version,
  quantity: 1,
}], options = {}) {
  return harness.service.reviewParcels(makeCommand(Op.F018_PARCEL_REVIEW, { selections }, {
    correlationId: options.correlationId ?? "correlation-test-1",
    messageId: options.messageId ?? "message-f018-review",
    idempotencyKey: options.idempotencyKey ?? "idem-f018-review",
    refs: options.refs,
  }));
}

export function confirmCommand(reviewId, quoteRevision, options = {}) {
  return makeCommand(Op.F020_ORDER_CONFIRM, {
    reviewId,
    confirmedQuoteRevision: quoteRevision,
  }, {
    correlationId: options.correlationId ?? "correlation-test-1",
    messageId: options.messageId ?? "message-f020-confirm",
    idempotencyKey: options.idempotencyKey ?? "idem-f020-confirm",
    refs: options.refs,
  });
}

export function queryCommand(targetIdempotencyKey, options = {}) {
  return makeCommand(Op.F021_ATTEMPT_QUERY, { targetIdempotencyKey }, {
    correlationId: options.correlationId ?? "correlation-test-1",
    messageId: options.messageId ?? "message-f021-query",
    idempotencyKey: options.idempotencyKey ?? "idem-f021-query",
    refs: options.refs,
  });
}
