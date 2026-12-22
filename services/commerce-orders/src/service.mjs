import {
  CONTRACT_VERSION,
  OutcomeStatus,
  makeOutcome,
  validateCommandEnvelope,
  validateFlowReferences,
  validateOutcome,
} from "../../../packages/api-contracts/index.mjs";
import { CommerceOperation as Op } from "./operations.mjs";
import { isSnapshotPriceAuthority } from "../../../packages/shared-utils/snapshot-price-authority.mjs";

const TERMINAL_STATUSES = new Set([OutcomeStatus.Success, OutcomeStatus.Rejected]);
const UNRESOLVED_STATUSES = new Set([OutcomeStatus.Pending, OutcomeStatus.Unknown]);
const ESTIMATE_ONLY = "ESTIMATE_ONLY";
const clone = (value) => structuredClone(value);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function hasOnlyKeys(value, allowedKeys) {
  const allowed = new Set(allowedKeys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function nonEmpty(value) {
  return typeof value === "string" && value.length > 0 && value.trim() === value && !/\s/.test(value);
}

function safeDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function currentIso(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("now() must return a valid date");
  return date.toISOString();
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function addMinor(left, right) {
  const sum = left + right;
  if (!Number.isSafeInteger(sum)) throw new RangeError("QUOTE_OVERFLOW");
  return sum;
}

function commandInputError(command, operation, requiredKeys, allowedKeys = requiredKeys) {
  validateCommandEnvelope(command);
  if (command.operation !== operation) {
    throw new TypeError(`Expected operation ${operation}; received ${command.operation}`);
  }
  if (!isRecord(command.payload)) return "INVALID_REQUEST";
  if (!hasOnlyKeys(command.payload, allowedKeys)) return "INVALID_REQUEST";
  if (requiredKeys.some((key) => !Object.hasOwn(command.payload, key))) return "INVALID_REQUEST";
  return null;
}

function rejected(command, reasonCode, result = {}, refs = command.refs) {
  return makeOutcome(command, OutcomeStatus.Rejected, { reasonCode, result, refs });
}

function unresolved(command, status, reasonCode, result = {}, refs = command.refs) {
  if (!UNRESOLVED_STATUSES.has(status)) throw new TypeError("unresolved status must be Pending or Unknown");
  return makeOutcome(command, status, { reasonCode, result, refs });
}

function validateOffer(offer, expectedId, nowMs) {
  if (!isRecord(offer) || offer.id !== expectedId || !nonEmpty(offer.version)) return "OFFER_NOT_VERIFIABLE";
  if (offer.status !== "PUBLISHED") return "OFFER_NOT_PUBLISHED";
  if (!nonEmpty(offer.currencyCode) || !/^[A-Z]{3}$/.test(offer.currencyCode)) return "OFFER_NOT_VERIFIABLE";
  if (!Number.isSafeInteger(offer.unitPriceMinor) || offer.unitPriceMinor < 0) return "OFFER_NOT_VERIFIABLE";
  const expiresAt = safeDate(offer.expiresAt);
  if (expiresAt === null) return "OFFER_EXPIRY_UNVERIFIED";
  if (expiresAt <= nowMs) return "OFFER_EXPIRED";
  return null;
}

function validateSelections(selections) {
  if (!Array.isArray(selections) || selections.length === 0) return null;
  const seen = new Set();
  const normalized = [];
  for (const selection of selections) {
    if (!isRecord(selection) || !hasOnlyKeys(selection, ["offerId", "offerVersion", "quantity"])) return null;
    if (!nonEmpty(selection.offerId) || !nonEmpty(selection.offerVersion)) return null;
    if (!Number.isSafeInteger(selection.quantity) || selection.quantity < 1 || seen.has(selection.offerId)) return null;
    seen.add(selection.offerId);
    normalized.push({
      offerId: selection.offerId,
      offerVersion: selection.offerVersion,
      quantity: selection.quantity,
    });
  }
  return normalized;
}

function validateParcelPlan(plan, selections) {
  if (!isRecord(plan) || !hasOnlyKeys(plan, ["revision", "parcels"])) return null;
  if (!nonEmpty(plan.revision) || !Array.isArray(plan.parcels) || plan.parcels.length === 0) return null;
  const selected = new Map(selections.map((selection) => [selection.offerId, selection.quantity]));
  const allocated = new Map(selections.map((selection) => [selection.offerId, 0]));
  const parcelIds = new Set();
  const parcels = [];

  for (const parcel of plan.parcels) {
    if (!isRecord(parcel) || !hasOnlyKeys(parcel, ["parcelId", "lines"])) return null;
    if (!nonEmpty(parcel.parcelId) || parcelIds.has(parcel.parcelId)) return null;
    if (!Array.isArray(parcel.lines) || parcel.lines.length === 0) return null;
    parcelIds.add(parcel.parcelId);
    const lineOffers = new Set();
    const lines = [];
    for (const line of parcel.lines) {
      if (!isRecord(line) || !hasOnlyKeys(line, ["offerId", "quantity"])) return null;
      if (!nonEmpty(line.offerId) || !Number.isSafeInteger(line.quantity) || line.quantity < 1) return null;
      if (!selected.has(line.offerId) || lineOffers.has(line.offerId)) return null;
      lineOffers.add(line.offerId);
      const quantity = allocated.get(line.offerId) + line.quantity;
      if (!Number.isSafeInteger(quantity) || quantity > selected.get(line.offerId)) return null;
      allocated.set(line.offerId, quantity);
      lines.push({ offerId: line.offerId, quantity: line.quantity });
    }
    parcels.push({ parcelId: parcel.parcelId, lines });
  }

  for (const [offerId, quantity] of selected) {
    if (allocated.get(offerId) !== quantity) return null;
  }
  return { revision: plan.revision, parcels };
}

function validateQuoteResult(quote, plan, selections, offersById, nowMs) {
  if (!isRecord(quote) || !hasOnlyKeys(quote, ["revision", "currencyCode", "expiresAt", "parcels"])) {
    return { error: "QUOTE_NOT_VERIFIABLE" };
  }
  if (!nonEmpty(quote.revision)) return { error: "QUOTE_NOT_VERIFIABLE" };
  if (!nonEmpty(quote.currencyCode) || !/^[A-Z]{3}$/.test(quote.currencyCode)) return { error: "QUOTE_NOT_VERIFIABLE" };
  const expiresAt = safeDate(quote.expiresAt);
  if (expiresAt === null) return { error: "QUOTE_EXPIRY_UNVERIFIED" };
  if (expiresAt <= nowMs) return { error: "QUOTE_EXPIRED" };
  if (!Array.isArray(quote.parcels) || quote.parcels.length !== plan.parcels.length) {
    return { error: "QUOTE_PARCEL_MISMATCH" };
  }

  const selectionCurrencies = new Set(selections.map((selection) => offersById.get(selection.offerId)?.currencyCode));
  if (selectionCurrencies.size !== 1 || !selectionCurrencies.has(quote.currencyCode)) {
    return { error: "QUOTE_CURRENCY_MISMATCH" };
  }

  const quoteByParcel = new Map();
  for (const parcelQuote of quote.parcels) {
    if (!isRecord(parcelQuote) || !hasOnlyKeys(parcelQuote, ["parcelId", "estimatedShippingMinor", "estimatedAdvanceMinor"])) {
      return { error: "QUOTE_PARCEL_MISMATCH" };
    }
    if (!nonEmpty(parcelQuote.parcelId) || quoteByParcel.has(parcelQuote.parcelId)) {
      return { error: "QUOTE_PARCEL_MISMATCH" };
    }
    if (!Number.isSafeInteger(parcelQuote.estimatedShippingMinor) || parcelQuote.estimatedShippingMinor < 0) {
      return { error: "QUOTE_NOT_VERIFIABLE" };
    }
    if (!Number.isSafeInteger(parcelQuote.estimatedAdvanceMinor) || parcelQuote.estimatedAdvanceMinor < 0) {
      return { error: "QUOTE_NOT_VERIFIABLE" };
    }
    quoteByParcel.set(parcelQuote.parcelId, parcelQuote);
  }

  try {
    let productSubtotalMinor = 0;
    let estimatedShippingMinor = 0;
    let estimatedAdvanceMinor = 0;
    const parcels = [];

    for (const parcel of plan.parcels) {
      const parcelQuote = quoteByParcel.get(parcel.parcelId);
      if (!parcelQuote) return { error: "QUOTE_PARCEL_MISMATCH" };
      let parcelProductMinor = 0;
      const lines = [];
      for (const line of parcel.lines) {
        const offer = offersById.get(line.offerId);
        if (!offer) return { error: "QUOTE_OFFER_MISMATCH" };
        const lineTotalMinor = offer.unitPriceMinor * line.quantity;
        if (!Number.isSafeInteger(lineTotalMinor)) return { error: "QUOTE_OVERFLOW" };
        parcelProductMinor = addMinor(parcelProductMinor, lineTotalMinor);
        lines.push({
          offerId: line.offerId,
          offerVersion: offer.version,
          quantity: line.quantity,
          unitPriceMinor: offer.unitPriceMinor,
        });
      }

      const estimatedTotalMinor = addMinor(parcelProductMinor, parcelQuote.estimatedShippingMinor);
      if (parcelQuote.estimatedAdvanceMinor > estimatedTotalMinor) return { error: "ADVANCE_EXCEEDS_PARCEL_TOTAL" };
      const remainingMinor = estimatedTotalMinor - parcelQuote.estimatedAdvanceMinor;
      productSubtotalMinor = addMinor(productSubtotalMinor, parcelProductMinor);
      estimatedShippingMinor = addMinor(estimatedShippingMinor, parcelQuote.estimatedShippingMinor);
      estimatedAdvanceMinor = addMinor(estimatedAdvanceMinor, parcelQuote.estimatedAdvanceMinor);
      parcels.push({
        parcelId: parcel.parcelId,
        lines,
        productSubtotalMinor: parcelProductMinor,
        estimatedShippingMinor: parcelQuote.estimatedShippingMinor,
        estimatedAdvanceMinor: parcelQuote.estimatedAdvanceMinor,
        estimatedTotalMinor,
        remainingMinor,
      });
    }

    const estimatedTotalMinor = addMinor(productSubtotalMinor, estimatedShippingMinor);
    if (estimatedAdvanceMinor > estimatedTotalMinor) return { error: "ADVANCE_EXCEEDS_TOTAL" };
    return {
      snapshot: {
        tariffStatus: ESTIMATE_ONLY,
        planRevision: plan.revision,
        quoteRevision: quote.revision,
        currencyCode: quote.currencyCode,
        expiresAt: quote.expiresAt,
        offerSnapshots: selections.map((selection) => {
          const offer = offersById.get(selection.offerId);
          return {
            offerId: offer.id,
            offerVersion: offer.version,
            unitPriceMinor: offer.unitPriceMinor,
            currencyCode: offer.currencyCode,
            expiresAt: offer.expiresAt,
            quantity: selection.quantity,
          };
        }),
        parcels,
        totals: {
          productSubtotalMinor,
          estimatedShippingMinor,
          estimatedTotalMinor,
          estimatedAdvanceMinor,
          remainingMinor: estimatedTotalMinor - estimatedAdvanceMinor,
        },
      },
    };
  } catch (error) {
    return { error: error instanceof RangeError ? "QUOTE_OVERFLOW" : "QUOTE_NOT_VERIFIABLE" };
  }
}

function makeAdapterCommand(parent, operation, suffix, payload, idempotencyKey = `${parent.idempotencyKey}.${suffix}`) {
  const command = {
    contractVersion: CONTRACT_VERSION,
    messageId: `${parent.messageId}.${suffix}`,
    correlationId: parent.correlationId,
    causationId: parent.messageId,
    idempotencyKey,
    operation,
    refs: clone(parent.refs),
    payload,
  };
  return validateCommandEnvelope(command);
}

function inspectAdapterOutcome(value, adapterCommand) {
  try {
    validateOutcome(value);
  } catch {
    return { status: OutcomeStatus.Unknown, reasonCode: "ADAPTER_OUTCOME_UNVERIFIED" };
  }
  if (
    value.commandMessageId !== adapterCommand.messageId ||
    value.correlationId !== adapterCommand.correlationId ||
    value.idempotencyKey !== adapterCommand.idempotencyKey
  ) {
    return { status: OutcomeStatus.Unknown, reasonCode: "ADAPTER_CORRELATION_MISMATCH" };
  }
  return value;
}

function adapterOutcomeForCaller(callerCommand, adapterOutcome, fallbackReason) {
  if (adapterOutcome.status === OutcomeStatus.Success) return null;
  const reasonCode = adapterOutcome.reasonCode ?? fallbackReason;
  if (adapterOutcome.status === OutcomeStatus.Rejected) return rejected(callerCommand, reasonCode);
  return unresolved(callerCommand, adapterOutcome.status, reasonCode);
}

function compareOfferToSnapshot(current, snapshot) {
  if (current.unitPriceMinor !== snapshot.unitPriceMinor || current.currencyCode !== snapshot.currencyCode) {
    return "PRICE_CHANGED";
  }
  if (current.version !== snapshot.offerVersion) return "OFFER_CHANGED";
  return null;
}

function isPaymentMatchInput(value) {
  return isRecord(value) && hasOnlyKeys(value, [
    "orderId",
    "paymentReferenceId",
    "paymentIdempotencyKey",
    "paymentRevision",
    "currencyCode",
    "syntheticOnly",
    "paidToDateMinor",
    "amountDueMinor",
    "amountMinor",
  ]) &&
    nonEmpty(value.orderId) &&
    nonEmpty(value.paymentReferenceId) &&
    nonEmpty(value.paymentIdempotencyKey) &&
    nonEmpty(value.paymentRevision) &&
    typeof value.currencyCode === "string" && /^[A-Z]{3}$/.test(value.currencyCode) &&
    value.syntheticOnly === true &&
    Number.isSafeInteger(value.paidToDateMinor) && value.paidToDateMinor >= 0 &&
    Number.isSafeInteger(value.amountDueMinor) && value.amountDueMinor >= 0 &&
    Number.isSafeInteger(value.amountMinor) && value.amountMinor > 0;
}

export function createCommerceOrdersService({
  catalogPort,
  availabilityPort,
  parcelPlanner,
  quotePort,
  inventoryPort,
  idFactory,
  now = () => new Date(),
  priceAuthority,
}) {
  if (!catalogPort || typeof catalogPort.getVideo !== "function" || typeof catalogPort.getOffer !== "function") {
    throw new TypeError("catalogPort.getVideo and catalogPort.getOffer are required");
  }
  if (!availabilityPort || typeof availabilityPort.lookupAvailability !== "function") {
    throw new TypeError("availabilityPort.lookupAvailability is required");
  }
  if (!parcelPlanner || typeof parcelPlanner.plan !== "function") throw new TypeError("parcelPlanner.plan is required");
  if (!quotePort || typeof quotePort.quote !== "function") throw new TypeError("quotePort.quote is required; no tariff is hardcoded");
  if (!inventoryPort || typeof inventoryPort.reserveAtomic !== "function" || typeof inventoryPort.lookupReservation !== "function") {
    throw new TypeError("inventoryPort.reserveAtomic and inventoryPort.lookupReservation are required");
  }
  if (typeof idFactory !== "function") throw new TypeError("idFactory is required; identifier format is intentionally unspecified");
  if (priceAuthority !== undefined && !isSnapshotPriceAuthority(priceAuthority)) throw new TypeError("priceAuthority must verify signed approvals");

  const reviews = new Map();
  const reviewRequests = new Map();
  const reviewClaims = new Map();
  const confirmationAttempts = new Map();
  const orders = new Map();
  const paymentSnapshots = new Map();
  const paymentMatches = new Map();
  const paymentMatchKeys = new Map();
  const generatedIds = new Map();

  function makeGeneratedId(kind) {
    const id = idFactory(kind);
    validateFlowReferences({ orderId: id });
    const generatedForKind = generatedIds.get(kind) ?? new Set();
    if (generatedForKind.has(id)) throw new Error(`ID_COLLISION:${kind}`);
    generatedForKind.add(id);
    generatedIds.set(kind, generatedForKind);
    return id;
  }

  async function fetchVideo(command, videoId) {
    let video;
    try {
      video = await catalogPort.getVideo({ videoId, correlationId: command.correlationId });
    } catch {
      return { outcome: unresolved(command, OutcomeStatus.Unknown, "VIDEO_LOOKUP_UNKNOWN") };
    }
    if (!isRecord(video) || video.id !== videoId) return { outcome: rejected(command, "VIDEO_NOT_FOUND") };
    if (video.status !== "PUBLISHED") return { outcome: rejected(command, "VIDEO_NOT_PUBLISHED") };
    if (!nonEmpty(video.mediaRef)) return { outcome: rejected(command, "VIDEO_NOT_VERIFIABLE") };
    return { video };
  }

  async function fetchOffer(command, offerId) {
    let offer;
    try {
      offer = await catalogPort.getOffer({ offerId, correlationId: command.correlationId });
    } catch {
      return { outcome: unresolved(command, OutcomeStatus.Unknown, "OFFER_LOOKUP_UNKNOWN") };
    }
    if (!isRecord(offer) || offer.id !== offerId) return { outcome: rejected(command, "OFFER_NOT_FOUND") };
    const reasonCode = validateOffer(offer, offerId, new Date(currentIso(now)).getTime());
    if (reasonCode) return { outcome: rejected(command, reasonCode) };
    return { offer };
  }

  async function readAvailability(command, offer, requiredQuantity, suffix, unavailableReason, operation) {
    const adapterCommand = makeAdapterCommand(
      command,
      operation,
      suffix,
      { offerId: offer.id, offerVersion: offer.version, requiredQuantity },
    );
    let raw;
    try {
      raw = await availabilityPort.lookupAvailability(adapterCommand);
    } catch {
      return { outcome: unresolved(command, OutcomeStatus.Unknown, "AVAILABILITY_LOOKUP_UNKNOWN") };
    }
    const adapterOutcome = inspectAdapterOutcome(raw, adapterCommand);
    const mapped = adapterOutcomeForCaller(command, adapterOutcome, "AVAILABILITY_UNVERIFIED");
    if (mapped) return { outcome: mapped };

    const availabilityResult = adapterOutcome.result;
    const checkedAt = safeDate(availabilityResult?.checkedAt);
    if (
      availabilityResult?.offerId !== offer.id ||
      availabilityResult?.offerVersion !== offer.version ||
      availabilityResult?.freshness !== "CURRENT" ||
      checkedAt === null ||
      checkedAt > new Date(currentIso(now)).getTime() ||
      !Number.isSafeInteger(availabilityResult?.availableQuantity) ||
      availabilityResult.availableQuantity < 0
    ) {
      return { outcome: unresolved(command, OutcomeStatus.Unknown, "AVAILABILITY_UNVERIFIED") };
    }
    if (availabilityResult.availableQuantity < requiredQuantity) return { outcome: rejected(command, unavailableReason) };
    return { availableQuantity: availabilityResult.availableQuantity };
  }

  async function fetchCurrentSelection(command, selections, { availabilityOperation, suffixPrefix }) {
    const offersById = new Map();
    for (let index = 0; index < selections.length; index += 1) {
      const selection = selections[index];
      const fetched = await fetchOffer(command, selection.offerId);
      if (fetched.outcome) return { outcome: fetched.outcome };
      if (fetched.offer.version !== selection.offerVersion) return { outcome: rejected(command, "OFFER_CHANGED") };
      const availability = await readAvailability(
        command,
        fetched.offer,
        selection.quantity,
        `${suffixPrefix}-${index}`,
        "STOCK_UNAVAILABLE",
        availabilityOperation,
      );
      if (availability.outcome) return { outcome: availability.outcome };
      offersById.set(selection.offerId, clone(fetched.offer));
    }
    return { offersById };
  }

  async function planParcels(command, selections, suffix, operation) {
    const adapterCommand = makeAdapterCommand(command, operation, suffix, { selections: clone(selections) });
    let raw;
    try {
      raw = await parcelPlanner.plan(adapterCommand);
    } catch {
      return { outcome: unresolved(command, OutcomeStatus.Unknown, "PARCEL_PLAN_UNKNOWN") };
    }
    const adapterOutcome = inspectAdapterOutcome(raw, adapterCommand);
    const mapped = adapterOutcomeForCaller(command, adapterOutcome, "PARCEL_PLAN_UNVERIFIED");
    if (mapped) return { outcome: mapped };
    const plan = validateParcelPlan(adapterOutcome.result, selections);
    if (!plan) return { outcome: rejected(command, "PARCEL_PLAN_INVALID") };
    return { plan };
  }

  async function estimateParcels(command, selections, offersById, plan, suffix, operation) {
    const adapterCommand = makeAdapterCommand(
      command,
      operation,
      suffix,
      {
        selections: clone(selections),
        offers: selections.map((selection) => {
          const offer = offersById.get(selection.offerId);
          return {
            offerId: offer.id,
            offerVersion: offer.version,
            unitPriceMinor: offer.unitPriceMinor,
            currencyCode: offer.currencyCode,
          };
        }),
        plan: clone(plan),
      },
    );
    let raw;
    try {
      raw = await quotePort.quote(adapterCommand);
    } catch {
      return { outcome: unresolved(command, OutcomeStatus.Unknown, "QUOTE_UNKNOWN") };
    }
    const adapterOutcome = inspectAdapterOutcome(raw, adapterCommand);
    const mapped = adapterOutcomeForCaller(command, adapterOutcome, "QUOTE_UNVERIFIED");
    if (mapped) return { outcome: mapped };

    const built = validateQuoteResult(
      adapterOutcome.result,
      plan,
      selections,
      offersById,
      new Date(currentIso(now)).getTime(),
    );
    if (built.error) return { outcome: rejected(command, built.error) };
    return { snapshot: built.snapshot };
  }

  async function playVideo(command) {
    const inputError = commandInputError(command, Op.F013_VIDEO_PLAY, ["videoId"]);
    if (inputError) return rejected(command, inputError);
    const { videoId } = command.payload;
    if (!nonEmpty(videoId)) return rejected(command, "INVALID_VIDEO_ID");
    const fetched = await fetchVideo(command, videoId);
    if (fetched.outcome) return fetched.outcome;
    return makeOutcome(command, OutcomeStatus.Success, {
      result: {
        videoId: fetched.video.id,
        mediaRef: fetched.video.mediaRef,
        linkedOfferId: nonEmpty(fetched.video.offerId) ? fetched.video.offerId : null,
      },
    });
  }

  async function openOfferFromVideo(command) {
    const inputError = commandInputError(command, Op.F014_OFFER_OPEN, ["videoId"]);
    if (inputError) return rejected(command, inputError);
    const { videoId } = command.payload;
    if (!nonEmpty(videoId)) return rejected(command, "INVALID_VIDEO_ID");
    const fetchedVideo = await fetchVideo(command, videoId);
    if (fetchedVideo.outcome) return fetchedVideo.outcome;
    if (!nonEmpty(fetchedVideo.video.offerId)) return rejected(command, "OFFER_LINK_MISSING");

    const fetchedOffer = await fetchOffer(command, fetchedVideo.video.offerId);
    if (fetchedOffer.outcome) return fetchedOffer.outcome;
    const availability = await readAvailability(
      command,
      fetchedOffer.offer,
      1,
      "offer-availability",
      "OFFER_UNAVAILABLE",
      Op.F014_AVAILABILITY_LOOKUP,
    );
    if (availability.outcome) return availability.outcome;

    return makeOutcome(command, OutcomeStatus.Success, {
      result: {
        videoId,
        offerId: fetchedOffer.offer.id,
        offerVersion: fetchedOffer.offer.version,
        offerStatus: "PUBLISHED",
        expiresAt: fetchedOffer.offer.expiresAt,
        currencyCode: fetchedOffer.offer.currencyCode,
        unitPriceMinor: fetchedOffer.offer.unitPriceMinor,
        availableQuantity: availability.availableQuantity,
        availability: "AVAILABLE",
      },
    });
  }

  async function buildReview(command, selections) {
    const current = await fetchCurrentSelection(command, selections, {
      availabilityOperation: Op.F018_AVAILABILITY_LOOKUP,
      suffixPrefix: "review-availability",
    });
    if (current.outcome) return current.outcome;

    const planned = await planParcels(command, selections, "parcel-plan", Op.F018_PARCEL_PLAN);
    if (planned.outcome) return planned.outcome;
    const estimated = await estimateParcels(
      command,
      selections,
      current.offersById,
      planned.plan,
      "quote-estimate",
      Op.F018_QUOTE_ESTIMATE,
    );
    if (estimated.outcome) return estimated.outcome;

    const reviewId = makeGeneratedId("checkout-review");
    if (reviews.has(reviewId)) throw new Error("REVIEW_ID_COLLISION");
    const review = {
      reviewId,
      correlationId: command.correlationId,
      createdAt: currentIso(now),
      selections: clone(selections),
      plan: clone(planned.plan),
      quoteSnapshot: clone(estimated.snapshot),
    };
    reviews.set(reviewId, review);
    return makeOutcome(command, OutcomeStatus.Success, {
      result: {
        reviewId,
        quoteRevision: review.quoteSnapshot.quoteRevision,
        currencyCode: review.quoteSnapshot.currencyCode,
        tariffStatus: review.quoteSnapshot.tariffStatus,
        parcelCount: review.quoteSnapshot.parcels.length,
        estimatedTotalMinor: review.quoteSnapshot.totals.estimatedTotalMinor,
        estimatedAdvanceMinor: review.quoteSnapshot.totals.estimatedAdvanceMinor,
        remainingMinor: review.quoteSnapshot.totals.remainingMinor,
      },
    });
  }

  async function runReviewRequest(request) {
    if (request.inFlight) return clone(request.outcome);
    request.outcome = unresolved(request.originalCommand, OutcomeStatus.Pending, "REVIEW_IN_PROGRESS");
    const promise = Promise.resolve()
      .then(() => buildReview(request.originalCommand, request.selections))
      .catch(() => unresolved(request.originalCommand, OutcomeStatus.Unknown, "REVIEW_RESULT_UNKNOWN"));
    request.inFlight = promise;
    try {
      request.outcome = await promise;
      return clone(request.outcome);
    } finally {
      if (request.inFlight === promise) request.inFlight = null;
    }
  }

  async function reviewParcels(command) {
    const inputError = commandInputError(command, Op.F018_PARCEL_REVIEW, ["selections"]);
    if (inputError) return rejected(command, inputError);
    const selections = validateSelections(command.payload.selections);
    if (!selections) return rejected(command, "INVALID_SELECTIONS");

    const key = command.idempotencyKey;
    const fingerprint = canonical({ correlationId: command.correlationId, refs: command.refs, selections });
    let request = reviewRequests.get(key);
    if (request) {
      if (request.fingerprint !== fingerprint) return rejected(command, "IDEMPOTENCY_KEY_REUSE");
      if (request.inFlight) return clone(request.outcome);
      if (TERMINAL_STATUSES.has(request.outcome.status)) return clone(request.outcome);
    } else {
      request = {
        fingerprint,
        originalCommand: clone(command),
        selections: clone(selections),
        outcome: unresolved(command, OutcomeStatus.Pending, "REVIEW_IN_PROGRESS"),
        inFlight: null,
      };
      reviewRequests.set(key, request);
    }
    return runReviewRequest(request);
  }

  function presentQuote(command) {
    const inputError = commandInputError(command, Op.F019_QUOTE_PRESENT, ["reviewId"]);
    if (inputError) return rejected(command, inputError);
    const { reviewId } = command.payload;
    if (!nonEmpty(reviewId)) return rejected(command, "INVALID_REVIEW_ID");
    const review = reviews.get(reviewId);
    if (!review || review.correlationId !== command.correlationId) return rejected(command, "REVIEW_NOT_FOUND");
    const expiresAt = safeDate(review.quoteSnapshot.expiresAt);
    if (expiresAt === null || expiresAt <= new Date(currentIso(now)).getTime()) return rejected(command, "QUOTE_EXPIRED");
    return makeOutcome(command, OutcomeStatus.Success, { result: clone(review.quoteSnapshot) });
  }

  function storeRejectedAttempt(command, fingerprint, reasonCode, reviewId, result = {}) {
    const outcome = rejected(command, reasonCode, {
      reviewId: nonEmpty(reviewId) ? reviewId : null,
      orderCreated: false,
      paymentStarted: false,
      realMoneyMoved: false,
      ...result,
    });
    confirmationAttempts.set(command.idempotencyKey, {
      fingerprint,
      idempotencyKey: command.idempotencyKey,
      correlationId: command.correlationId,
      reviewId,
      originalCommand: clone(command),
      outcome,
      phase: "complete",
      reservationStarted: false,
      inFlight: null,
      order: null,
    });
    return clone(outcome);
  }

  function settleAttempt(attempt, status, reasonCode, result = {}, refs = attempt.originalCommand.refs) {
    const safeResult = {
      orderCreated: Boolean(attempt.order),
      paymentStarted: false,
      realMoneyMoved: false,
      ...result,
    };
    attempt.outcome = status === OutcomeStatus.Rejected
      ? rejected(attempt.originalCommand, reasonCode, safeResult, refs)
      : unresolved(attempt.originalCommand, status, reasonCode, safeResult, refs);
    if (TERMINAL_STATUSES.has(status)) attempt.phase = "complete";
    return attempt.outcome;
  }

  function finalizeOrder(attempt, reservationRef) {
    if (attempt.order) return attempt.outcome;
    if (!nonEmpty(reservationRef)) {
      attempt.phase = "reservation";
      return settleAttempt(attempt, OutcomeStatus.Unknown, "RESERVATION_REFERENCE_UNVERIFIED", {
        reviewId: attempt.reviewId,
        orderCreated: false,
        paymentStarted: false,
        realMoneyMoved: false,
      });
    }

    const review = reviews.get(attempt.reviewId);
    if (!review) return settleAttempt(attempt, OutcomeStatus.Unknown, "REVIEW_STATE_UNAVAILABLE", { orderCreated: false });
    const orderId = makeGeneratedId("order");
    if (orders.has(orderId)) throw new Error("ORDER_ID_COLLISION");
    const order = {
      orderId,
      status: "CREATED",
      confirmationState: "CONFIRMED_ONCE",
      createdAt: currentIso(now),
      correlationId: attempt.correlationId,
      reviewId: review.reviewId,
      offerSnapshots: clone(review.quoteSnapshot.offerSnapshots),
      parcelSnapshots: clone(review.quoteSnapshot.parcels),
      quoteSnapshot: clone(review.quoteSnapshot),
      inventoryReservationRef: reservationRef,
      paymentState: "NOT_STARTED",
      paymentStarted: false,
      realMoneyMoved: false,
    };
    const totalMinor = review.quoteSnapshot.totals.estimatedTotalMinor;
    const paymentSnapshot = {
      orderId,
      orderRevision: orderId,
      paymentRevision: makeGeneratedId("payment-revision"),
      priceRevision: review.quoteSnapshot.quoteRevision,
      planRevision: review.quoteSnapshot.planRevision,
      currencyCode: review.quoteSnapshot.currencyCode,
      totalMinor,
      paidToDateMinor: 0,
      amountDueMinor: totalMinor,
      parcels: review.quoteSnapshot.parcels.map((parcel) => ({
        parcelId: parcel.parcelId,
        packageRevision: review.quoteSnapshot.planRevision,
        amountMinor: parcel.estimatedTotalMinor,
      })),
    };
    orders.set(orderId, order);
    paymentSnapshots.set(orderId, paymentSnapshot);
    attempt.order = order;
    attempt.phase = "complete";
    const refs = { ...attempt.originalCommand.refs, orderId };
    validateFlowReferences(refs);
    attempt.outcome = makeOutcome(attempt.originalCommand, OutcomeStatus.Success, {
      refs,
      result: {
        order: clone(order),
        paymentStarted: false,
        realMoneyMoved: false,
      },
    });
    return attempt.outcome;
  }

  function mapReservationOutcome(attempt, adapterOutcome) {
    if (adapterOutcome.status === OutcomeStatus.Success) {
      const reservationRef = adapterOutcome.result?.reservationRef;
      return finalizeOrder(attempt, reservationRef);
    }
    if (adapterOutcome.status === OutcomeStatus.Rejected) {
      return settleAttempt(attempt, OutcomeStatus.Rejected, adapterOutcome.reasonCode ?? "STOCK_UNAVAILABLE", {
        reviewId: attempt.reviewId,
        orderCreated: false,
        paymentStarted: false,
        realMoneyMoved: false,
      });
    }
    attempt.phase = "reservation";
    return settleAttempt(attempt, adapterOutcome.status, adapterOutcome.reasonCode ?? "RESERVATION_RESULT_UNKNOWN", {
      reviewId: attempt.reviewId,
      orderCreated: false,
      paymentStarted: false,
      realMoneyMoved: false,
    });
  }

  async function runPreflight(attempt) {
    const review = reviews.get(attempt.reviewId);
    if (!review) return settleAttempt(attempt, OutcomeStatus.Rejected, "REVIEW_NOT_FOUND", { orderCreated: false });
    const nowMs = new Date(currentIso(now)).getTime();
    if (safeDate(review.quoteSnapshot.expiresAt) <= nowMs) {
      return settleAttempt(attempt, OutcomeStatus.Rejected, "QUOTE_EXPIRED", { reviewId: review.reviewId, orderCreated: false });
    }

    const currentOffers = new Map();
    for (let index = 0; index < review.selections.length; index += 1) {
      const selection = review.selections[index];
      const fetched = await fetchOffer(attempt.originalCommand, selection.offerId);
      if (fetched.outcome) {
        attempt.phase = "preflight";
        if (fetched.outcome.status === OutcomeStatus.Rejected) {
          return settleAttempt(attempt, OutcomeStatus.Rejected, fetched.outcome.reasonCode, { reviewId: review.reviewId, orderCreated: false });
        }
        return settleAttempt(attempt, fetched.outcome.status, fetched.outcome.reasonCode, { reviewId: review.reviewId, orderCreated: false });
      }
      const offerSnapshot = review.quoteSnapshot.offerSnapshots.find((entry) => entry.offerId === selection.offerId);
      const changed = compareOfferToSnapshot(fetched.offer, offerSnapshot);
      if (changed) {
        return settleAttempt(attempt, OutcomeStatus.Rejected, changed, {
          reviewId: review.reviewId,
          orderCreated: false,
          refreshReviewRequired: true,
          offerId: selection.offerId,
          previousOfferVersion: offerSnapshot.offerVersion,
          currentOfferVersion: fetched.offer.version,
          previousUnitPriceMinor: offerSnapshot.unitPriceMinor,
          currentUnitPriceMinor: fetched.offer.unitPriceMinor,
          currencyCode: fetched.offer.currencyCode,
        });
      }
      if (fetched.offer.version !== selection.offerVersion) {
        return settleAttempt(attempt, OutcomeStatus.Rejected, "OFFER_CHANGED", {
          reviewId: review.reviewId,
          orderCreated: false,
          refreshReviewRequired: true,
          offerId: selection.offerId,
        });
      }
      currentOffers.set(selection.offerId, clone(fetched.offer));

      const availability = await readAvailability(
        attempt.originalCommand,
        fetched.offer,
        selection.quantity,
        `confirm-availability-${index}`,
        "STOCK_UNAVAILABLE",
        Op.F020_AVAILABILITY_LOOKUP,
      );
      if (availability.outcome) {
        attempt.phase = "preflight";
        if (availability.outcome.status === OutcomeStatus.Rejected) {
          return settleAttempt(attempt, OutcomeStatus.Rejected, availability.outcome.reasonCode, { reviewId: review.reviewId, orderCreated: false });
        }
        return settleAttempt(attempt, availability.outcome.status, availability.outcome.reasonCode, { reviewId: review.reviewId, orderCreated: false });
      }
    }

    const planned = await planParcels(
      attempt.originalCommand,
      review.selections,
      "confirm-parcel-plan",
      Op.F020_PARCEL_PLAN_REVALIDATE,
    );
    if (planned.outcome) {
      attempt.phase = "preflight";
      if (planned.outcome.status === OutcomeStatus.Rejected) {
        return settleAttempt(attempt, OutcomeStatus.Rejected, planned.outcome.reasonCode, {
          reviewId: review.reviewId,
          orderCreated: false,
          refreshReviewRequired: true,
        });
      }
      return settleAttempt(attempt, planned.outcome.status, planned.outcome.reasonCode, { reviewId: review.reviewId, orderCreated: false });
    }
    if (canonical(review.plan) !== canonical(planned.plan)) {
      return settleAttempt(attempt, OutcomeStatus.Rejected, "PARCEL_PLAN_CHANGED", {
        reviewId: review.reviewId,
        orderCreated: false,
        refreshReviewRequired: true,
      });
    }

    const estimated = await estimateParcels(
      attempt.originalCommand,
      review.selections,
      currentOffers,
      planned.plan,
      "confirm-quote",
      Op.F020_QUOTE_REVALIDATE,
    );
    if (estimated.outcome) {
      attempt.phase = "preflight";
      if (estimated.outcome.status === OutcomeStatus.Rejected) {
        return settleAttempt(attempt, OutcomeStatus.Rejected, estimated.outcome.reasonCode, {
          reviewId: review.reviewId,
          orderCreated: false,
          refreshReviewRequired: true,
        });
      }
      return settleAttempt(attempt, estimated.outcome.status, estimated.outcome.reasonCode, { reviewId: review.reviewId, orderCreated: false });
    }
    if (canonical(review.quoteSnapshot) !== canonical(estimated.snapshot)) {
      return settleAttempt(attempt, OutcomeStatus.Rejected, "QUOTE_CHANGED", {
        reviewId: review.reviewId,
        orderCreated: false,
        refreshReviewRequired: true,
        previousQuoteRevision: review.quoteSnapshot.quoteRevision,
        currentQuoteRevision: estimated.snapshot.quoteRevision,
        previousEstimatedTotalMinor: review.quoteSnapshot.totals.estimatedTotalMinor,
        currentEstimatedTotalMinor: estimated.snapshot.totals.estimatedTotalMinor,
      });
    }
    return null;
  }

  async function runConfirmation(attempt) {
    const preflightOutcome = await runPreflight(attempt);
    if (preflightOutcome) return preflightOutcome;

    const review = reviews.get(attempt.reviewId);
    const adapterCommand = makeAdapterCommand(
      attempt.originalCommand,
      Op.F020_INVENTORY_RESERVE,
      "inventory-reserve",
      {
        reviewId: attempt.reviewId,
        selections: clone(review.selections),
        planRevision: review.quoteSnapshot.planRevision,
        quoteRevision: review.quoteSnapshot.quoteRevision,
        offerSnapshots: clone(review.quoteSnapshot.offerSnapshots),
        parcelSnapshots: clone(review.quoteSnapshot.parcels),
      },
      attempt.originalCommand.idempotencyKey,
    );
    attempt.phase = "reservation";
    attempt.reservationStarted = true;
    let raw;
    try {
      raw = await inventoryPort.reserveAtomic(adapterCommand);
    } catch {
      raw = null;
    }
    const adapterOutcome = raw
      ? inspectAdapterOutcome(raw, adapterCommand)
      : { status: OutcomeStatus.Unknown, reasonCode: "RESERVATION_RESULT_UNKNOWN" };
    return mapReservationOutcome(attempt, adapterOutcome);
  }

  async function runAttemptWork(attempt, work) {
    if (attempt.inFlight) return attempt.inFlight;
    const promise = Promise.resolve().then(work).catch(() => {
      attempt.phase = attempt.reservationStarted ? "reservation" : "preflight";
      return settleAttempt(attempt, OutcomeStatus.Unknown, "CONFIRMATION_RESULT_UNKNOWN", {
        reviewId: attempt.reviewId,
        orderCreated: Boolean(attempt.order),
        paymentStarted: false,
        realMoneyMoved: false,
      });
    });
    attempt.inFlight = promise;
    try {
      return await promise;
    } finally {
      if (attempt.inFlight === promise) attempt.inFlight = null;
    }
  }

  async function confirmOrder(command) {
    const inputError = commandInputError(command, Op.F020_ORDER_CONFIRM, ["reviewId", "confirmedQuoteRevision"]);
    if (inputError) return rejected(command, inputError);
    const { reviewId, confirmedQuoteRevision } = command.payload;
    if (!nonEmpty(reviewId) || !nonEmpty(confirmedQuoteRevision)) return rejected(command, "INVALID_CONFIRMATION");
    if (command.refs.orderId) return rejected(command, "ORDER_REFERENCE_ALREADY_SET");

    const fingerprint = canonical({
      correlationId: command.correlationId,
      refs: command.refs,
      reviewId,
      confirmedQuoteRevision,
    });
    const existing = confirmationAttempts.get(command.idempotencyKey);
    if (existing) {
      if (existing.fingerprint !== fingerprint) return rejected(command, "IDEMPOTENCY_KEY_REUSE");
      return clone(existing.outcome);
    }

    const review = reviews.get(reviewId);
    if (!review || review.correlationId !== command.correlationId) {
      return storeRejectedAttempt(command, fingerprint, "REVIEW_NOT_FOUND", reviewId);
    }
    if (confirmedQuoteRevision !== review.quoteSnapshot.quoteRevision) {
      return storeRejectedAttempt(command, fingerprint, "QUOTE_REVISION_MISMATCH", reviewId, { refreshReviewRequired: true });
    }
    if (safeDate(review.quoteSnapshot.expiresAt) <= new Date(currentIso(now)).getTime()) {
      return storeRejectedAttempt(command, fingerprint, "QUOTE_EXPIRED", reviewId, { refreshReviewRequired: true });
    }
    const claimedBy = reviewClaims.get(reviewId);
    if (claimedBy && claimedBy !== command.idempotencyKey) {
      return storeRejectedAttempt(command, fingerprint, "REVIEW_ALREADY_CLAIMED", reviewId);
    }

    reviewClaims.set(reviewId, command.idempotencyKey);
    const attempt = {
      fingerprint,
      idempotencyKey: command.idempotencyKey,
      correlationId: command.correlationId,
      reviewId,
      originalCommand: clone(command),
      outcome: unresolved(command, OutcomeStatus.Pending, "CONFIRMATION_IN_PROGRESS", {
        reviewId,
        orderCreated: false,
        paymentStarted: false,
        realMoneyMoved: false,
      }),
      phase: "preflight",
      reservationStarted: false,
      inFlight: null,
      order: null,
    };
    confirmationAttempts.set(command.idempotencyKey, attempt);
    await runAttemptWork(attempt, () => runConfirmation(attempt));
    return clone(attempt.outcome);
  }

  function queryOutcome(command, attempt) {
    const result = {
      targetIdempotencyKey: attempt.idempotencyKey,
      reviewId: attempt.reviewId,
      attemptStatus: attempt.outcome.status,
      orderCreated: Boolean(attempt.order),
      paymentStarted: false,
      realMoneyMoved: false,
      queried: true,
    };
    if (attempt.order) result.order = clone(attempt.order);
    return makeOutcome(command, attempt.outcome.status, {
      reasonCode: attempt.outcome.reasonCode,
      refs: clone(attempt.outcome.refs),
      result,
    });
  }

  async function queryAttempt(command) {
    const inputError = commandInputError(command, Op.F021_ATTEMPT_QUERY, ["targetIdempotencyKey"]);
    if (inputError) return rejected(command, inputError);
    const targetIdempotencyKey = command.payload.targetIdempotencyKey;
    if (!nonEmpty(targetIdempotencyKey)) return rejected(command, "INVALID_ATTEMPT_KEY");
    const attempt = confirmationAttempts.get(targetIdempotencyKey);
    if (!attempt || attempt.correlationId !== command.correlationId) return rejected(command, "ATTEMPT_NOT_FOUND");
    if (attempt.inFlight) return queryOutcome(command, attempt);
    if (TERMINAL_STATUSES.has(attempt.outcome.status)) return queryOutcome(command, attempt);

    if (!attempt.reservationStarted) {
      await runAttemptWork(attempt, () => runConfirmation(attempt));
      return queryOutcome(command, attempt);
    }

    const adapterCommand = makeAdapterCommand(
      command,
      Op.F021_RESERVATION_LOOKUP,
      "reservation-query",
      { targetIdempotencyKey, reviewId: attempt.reviewId },
    );
    let raw;
    try {
      raw = await inventoryPort.lookupReservation(adapterCommand);
    } catch {
      raw = null;
    }
    const adapterOutcome = raw
      ? inspectAdapterOutcome(raw, adapterCommand)
      : { status: OutcomeStatus.Unknown, reasonCode: "RESERVATION_LOOKUP_UNKNOWN" };
    const echoedKey = adapterOutcome.result?.targetIdempotencyKey;
    if (echoedKey !== targetIdempotencyKey) {
      attempt.outcome = unresolved(attempt.originalCommand, OutcomeStatus.Unknown, "RESERVATION_LOOKUP_UNVERIFIED", {
        reviewId: attempt.reviewId,
        orderCreated: false,
        paymentStarted: false,
        realMoneyMoved: false,
      });
      return queryOutcome(command, attempt);
    }

    if (adapterOutcome.status === OutcomeStatus.Success) {
      const reservationRef = adapterOutcome.result?.reservationRef;
      if (!nonEmpty(reservationRef)) {
        attempt.outcome = unresolved(attempt.originalCommand, OutcomeStatus.Unknown, "RESERVATION_REFERENCE_UNVERIFIED", {
          reviewId: attempt.reviewId,
          orderCreated: false,
          paymentStarted: false,
          realMoneyMoved: false,
        });
      } else {
        finalizeOrder(attempt, reservationRef);
      }
    } else if (adapterOutcome.status === OutcomeStatus.Rejected) {
      settleAttempt(attempt, OutcomeStatus.Rejected, adapterOutcome.reasonCode ?? "RESERVATION_NOT_FOUND", {
        reviewId: attempt.reviewId,
        orderCreated: false,
        paymentStarted: false,
        realMoneyMoved: false,
      });
    } else {
      attempt.outcome = unresolved(attempt.originalCommand, adapterOutcome.status, adapterOutcome.reasonCode ?? "RESERVATION_RESULT_UNKNOWN", {
        reviewId: attempt.reviewId,
        orderCreated: false,
        paymentStarted: false,
        realMoneyMoved: false,
      });
    }
    return queryOutcome(command, attempt);
  }

  function readPaymentSnapshot({ orderId } = {}) {
    if (!nonEmpty(orderId)) return null;
    const snapshot = paymentSnapshots.get(orderId);
    return snapshot ? clone(snapshot) : null;
  }

  // Not configurable from client input or a flag. The default composition has no
  // authority and stays on HOLD. An installed one opens nothing by itself: each
  // allocation also needs a valid signature for the exact current snapshot.
  function trustedFinalPriceAuthorityAvailable() { return priceAuthority !== undefined; }

  function recordMatchedPayment(input) {
    if (!isPaymentMatchInput(input)) return { status: "REJECTED", reasonCode: "INVALID_PAYMENT_MATCH" };
    // No caller-supplied flag or structural fingerprint can override this hold.
    if (!trustedFinalPriceAuthorityAvailable()) return { status: "REJECTED", reasonCode: "FINAL_PRICE_AUTHORITY_UNAVAILABLE" };
    const fingerprint = canonical(input);
    const priorByReference = paymentMatches.get(input.paymentReferenceId);
    const priorByKey = paymentMatchKeys.get(input.paymentIdempotencyKey);
    const prior = priorByReference ?? priorByKey;
    if (prior) {
      if (
        prior.fingerprint !== fingerprint ||
        prior.result.paymentReferenceId !== input.paymentReferenceId ||
        prior.result.paymentIdempotencyKey !== input.paymentIdempotencyKey
      ) return { status: "REJECTED", reasonCode: "PAYMENT_IDEMPOTENCY_CONFLICT" };
      return clone(prior.result);
    }

    const current = paymentSnapshots.get(input.orderId);
    if (!current) return { status: "REJECTED", reasonCode: "ORDER_NOT_FOUND" };
    if (!priceAuthority.approves(current)) return { status: "REJECTED", reasonCode: "FINAL_PRICE_UNVERIFIED" };
    if (
      current.paymentRevision !== input.paymentRevision ||
      current.currencyCode !== input.currencyCode ||
      current.paidToDateMinor !== input.paidToDateMinor ||
      current.amountDueMinor !== input.amountDueMinor
    ) return { status: "REJECTED", reasonCode: "PAYMENT_REVISION_CONFLICT" };
    if (input.amountMinor > current.amountDueMinor) {
      return { status: "REJECTED", reasonCode: "PAYMENT_AMOUNT_EXCEEDS_DUE" };
    }

    const paidToDateMinor = current.paidToDateMinor + input.amountMinor;
    const amountDueMinor = current.amountDueMinor - input.amountMinor;
    if (
      !Number.isSafeInteger(paidToDateMinor) ||
      !Number.isSafeInteger(amountDueMinor) ||
      paidToDateMinor + amountDueMinor !== current.totalMinor
    ) return { status: "REJECTED", reasonCode: "PAYMENT_TOTAL_INVARIANT_FAILED" };

    const nextSnapshot = {
      ...current,
      paymentRevision: makeGeneratedId("payment-revision"),
      paidToDateMinor,
      amountDueMinor,
    };
    const result = {
      status: "MATCHED",
      orderId: input.orderId,
      paymentReferenceId: input.paymentReferenceId,
      paymentIdempotencyKey: input.paymentIdempotencyKey,
      paymentRevisionBefore: current.paymentRevision,
      paymentRevisionAfter: nextSnapshot.paymentRevision,
      amountMinor: input.amountMinor,
      paidToDateMinor,
      amountDueMinor,
      currencyCode: current.currencyCode,
      syntheticOnly: true,
      accountingEntryCreated: false,
      realMoneyMoved: false,
    };

    // A single synchronous replacement is the Commerce-side allocation boundary in this in-memory reference adapter.
    const paymentMatchRecord = { fingerprint, result: clone(result) };
    paymentSnapshots.set(input.orderId, nextSnapshot);
    paymentMatches.set(input.paymentReferenceId, paymentMatchRecord);
    paymentMatchKeys.set(input.paymentIdempotencyKey, paymentMatchRecord);
    return clone(result);
  }

  function getOrderSnapshot(orderId) {
    const order = orders.get(orderId);
    return order ? clone(order) : null;
  }

  return Object.freeze({
    playVideo,
    openOfferFromVideo,
    reviewParcels,
    presentQuote,
    confirmOrder,
    queryAttempt,
    getOrderSnapshot,
    readPaymentSnapshot,
    recordMatchedPayment,
  });
}
