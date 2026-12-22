import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextAction, OutcomeStatus, makeOutcome } from "../../../packages/api-contracts/index.mjs";
import { CommerceOperation as Op, CommerceTraceability } from "../src/operations.mjs";
import {
  confirmCommand,
  createHarness,
  DEFAULT_OFFER,
  DEFAULT_VIDEO,
  makeCommand,
  queryCommand,
  review,
  TEST_TIME,
} from "./fakes.mjs";

const serviceSchema = JSON.parse(readFileSync(new URL("../contracts/commerce-orders.schema.json", import.meta.url), "utf8"));

function makeQuoteOutcome(command, {
  revision = "quote-v1",
  currencyCode = "TND",
  expiresAt = "2026-12-18T12:00:00.000Z",
  estimatedShippingMinor = 1200,
  estimatedAdvanceMinor = 500,
} = {}) {
  return makeOutcome(command, OutcomeStatus.Success, {
    result: {
      revision,
      currencyCode,
      expiresAt,
      parcels: command.payload.plan.parcels.map((parcel) => ({
        parcelId: parcel.parcelId,
        estimatedShippingMinor: typeof estimatedShippingMinor === "function"
          ? estimatedShippingMinor(parcel)
          : estimatedShippingMinor,
        estimatedAdvanceMinor: typeof estimatedAdvanceMinor === "function"
          ? estimatedAdvanceMinor(parcel)
          : estimatedAdvanceMinor,
      })),
    },
  });
}

function reviewIdOf(outcome) {
  assert.equal(outcome.status, OutcomeStatus.Success);
  return outcome.result.reviewId;
}

test("F013–F021 operations, schemas, and test artifacts map to the exact functional inventory IDs", () => {
  assert.equal(serviceSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(serviceSchema.$id, "urn:c26:commerce-orders:cli03-cli05:v1");
  assert.equal(serviceSchema.$defs.NonNegativeMinor.maximum, Number.MAX_SAFE_INTEGER);
  assert.equal(serviceSchema.$defs.PositiveQuantity.maximum, Number.MAX_SAFE_INTEGER);
  assert.ok(serviceSchema.$defs.OrderPaymentSnapshot);
  assert.ok(serviceSchema.$defs.OrderPaymentMatchInput);
  assert.ok(serviceSchema.$defs.OrderPaymentMatchRecord);
  assert.deepEqual(
    Object.keys(CommerceTraceability).sort(),
    Object.values(Op).sort(),
    "every public and adapter operation must carry a functional ID",
  );
  assert.deepEqual(
    Object.values(CommerceTraceability).sort(),
    ["F013", "F014", "F014", "F018", "F018", "F018", "F018", "F019", "F020", "F020", "F020", "F020", "F020", "F021", "F021"].sort(),
  );

  const commandSchemas = serviceSchema.oneOf.map((entry) => {
    const name = entry.$ref.split("/").at(-1);
    return [
      serviceSchema.$defs[name].allOf[1].properties.operation.const,
      serviceSchema.$defs[name]["x-c26-function-id"],
    ];
  });
  assert.deepEqual(
    commandSchemas.sort(([left], [right]) => left.localeCompare(right)),
    Object.entries(CommerceTraceability).sort(([left], [right]) => left.localeCompare(right)),
  );
  assert.deepEqual(
    Object.keys(serviceSchema["x-c26-operation-result-contracts"]).sort(),
    Object.values(Op).sort(),
    "each operation must map to its response/adapter-result contract",
  );
  for (const schemaRef of Object.values(serviceSchema["x-c26-operation-result-contracts"])) {
    assert.ok(serviceSchema.$defs[schemaRef.split("/").at(-1)], `Missing result schema ${schemaRef}`);
  }
  assert.equal(serviceSchema.$defs.QuoteSnapshot.properties.tariffStatus.const, "ESTIMATE_ONLY");
  assert.equal(serviceSchema.$defs.AvailabilityResult.properties.freshness.const, "CURRENT");
});

test("F013 plays only a published, verifiable video; its linked offer is not treated as availability", async () => {
  const harness = createHarness();
  const command = makeCommand(Op.F013_VIDEO_PLAY, { videoId: DEFAULT_VIDEO.id });
  const result = await harness.service.playVideo(command);
  assert.equal(result.status, OutcomeStatus.Success);
  assert.equal(result.result.mediaRef, DEFAULT_VIDEO.mediaRef);
  assert.equal(result.result.linkedOfferId, DEFAULT_OFFER.id);
  assert.equal(harness.counters.availabilityReads, 0, "F013 playback does not imply purchase availability");

  const draftHarness = createHarness({ videos: [{ ...DEFAULT_VIDEO, status: "DRAFT" }] });
  const draftResult = await draftHarness.service.playVideo(makeCommand(Op.F013_VIDEO_PLAY, { videoId: DEFAULT_VIDEO.id }));
  assert.equal(draftResult.status, OutcomeStatus.Rejected);
  assert.equal(draftResult.reasonCode, "VIDEO_NOT_PUBLISHED");
});

test("F014 opens a linked offer only while published, unexpired, and authoritatively available", async (t) => {
  await t.test("published available offer succeeds", async () => {
    const harness = createHarness();
    const outcome = await harness.service.openOfferFromVideo(makeCommand(Op.F014_OFFER_OPEN, { videoId: DEFAULT_VIDEO.id }));
    assert.equal(outcome.status, OutcomeStatus.Success);
    assert.equal(outcome.result.availability, "AVAILABLE");
    assert.equal(outcome.result.availableQuantity, 10);
  });

  await t.test("unpublished and expired offers are rejected", async () => {
    const unpublished = createHarness({ offers: [{ ...DEFAULT_OFFER, status: "DRAFT" }] });
    const unpublishedResult = await unpublished.service.openOfferFromVideo(makeCommand(Op.F014_OFFER_OPEN, { videoId: DEFAULT_VIDEO.id }));
    assert.equal(unpublishedResult.reasonCode, "OFFER_NOT_PUBLISHED");
    assert.equal(unpublished.counters.availabilityReads, 0);

    const expired = createHarness({ offers: [{ ...DEFAULT_OFFER, expiresAt: "2026-12-17T11:59:59.000Z" }] });
    const expiredResult = await expired.service.openOfferFromVideo(makeCommand(Op.F014_OFFER_OPEN, { videoId: DEFAULT_VIDEO.id }));
    assert.equal(expiredResult.reasonCode, "OFFER_EXPIRED");
  });

  await t.test("zero stock is rejected rather than assumed available", async () => {
    const harness = createHarness({ stock: { [DEFAULT_OFFER.id]: 0 } });
    const outcome = await harness.service.openOfferFromVideo(makeCommand(Op.F014_OFFER_OPEN, { videoId: DEFAULT_VIDEO.id }));
    assert.equal(outcome.status, OutcomeStatus.Rejected);
    assert.equal(outcome.reasonCode, "OFFER_UNAVAILABLE");
  });

  await t.test("stale or mismatched availability returns Unknown, never Success", async () => {
    const harness = createHarness({
      availabilityOverride: (command) => makeOutcome(command, OutcomeStatus.Success, {
        result: {
          offerId: DEFAULT_OFFER.id,
          offerVersion: "old-version",
          availableQuantity: 50,
          checkedAt: TEST_TIME,
          freshness: "CURRENT",
        },
      }),
    });
    const outcome = await harness.service.openOfferFromVideo(makeCommand(Op.F014_OFFER_OPEN, { videoId: DEFAULT_VIDEO.id }));
    assert.equal(outcome.status, OutcomeStatus.Unknown);
    assert.equal(outcome.nextAction, NextAction.Reconcile);
    assert.equal(outcome.reasonCode, "AVAILABILITY_UNVERIFIED");
  });
});

test("F018 review and F019 presentation freeze offer versions and estimate each actual checkout parcel", async () => {
  const offerA = { ...DEFAULT_OFFER, id: "offer-a", version: "offer-a-v3", unitPriceMinor: 10000 };
  const offerB = { ...DEFAULT_OFFER, id: "offer-b", version: "offer-b-v2", unitPriceMinor: 20000 };
  const harness = createHarness({
    offers: [offerA, offerB],
    stock: { "offer-a": 4, "offer-b": 3 },
    parcelize: (selections) => [
      { parcelId: "parcel-actual-a", lines: [{ offerId: "offer-a", quantity: selections.find((s) => s.offerId === "offer-a").quantity }] },
      { parcelId: "parcel-actual-b", lines: [{ offerId: "offer-b", quantity: selections.find((s) => s.offerId === "offer-b").quantity }] },
    ],
    estimatedShippingMinor: (parcel) => parcel.parcelId.endsWith("a") ? 700 : 900,
    estimatedAdvanceMinor: (parcel) => parcel.parcelId.endsWith("a") ? 500 : 800,
  });
  const selections = [
    { offerId: "offer-a", offerVersion: "offer-a-v3", quantity: 2 },
    { offerId: "offer-b", offerVersion: "offer-b-v2", quantity: 1 },
  ];
  const reviewOutcome = await review(harness, selections);
  const reviewId = reviewIdOf(reviewOutcome);
  const presented = await harness.service.presentQuote(makeCommand(Op.F019_QUOTE_PRESENT, { reviewId }, {
    messageId: "message-f019-present",
    idempotencyKey: "idem-f019-present",
  }));

  assert.equal(presented.status, OutcomeStatus.Success);
  const snapshot = presented.result;
  assert.equal(snapshot.tariffStatus, "ESTIMATE_ONLY");
  assert.equal(snapshot.currencyCode, "TND");
  assert.deepEqual(snapshot.offerSnapshots.map(({ offerId, offerVersion, unitPriceMinor, quantity }) => ({ offerId, offerVersion, unitPriceMinor, quantity })), [
    { offerId: "offer-a", offerVersion: "offer-a-v3", unitPriceMinor: 10000, quantity: 2 },
    { offerId: "offer-b", offerVersion: "offer-b-v2", unitPriceMinor: 20000, quantity: 1 },
  ]);
  assert.deepEqual(snapshot.parcels.map(({ parcelId, productSubtotalMinor, estimatedShippingMinor, estimatedAdvanceMinor, estimatedTotalMinor, remainingMinor }) => ({
    parcelId, productSubtotalMinor, estimatedShippingMinor, estimatedAdvanceMinor, estimatedTotalMinor, remainingMinor,
  })), [
    { parcelId: "parcel-actual-a", productSubtotalMinor: 20000, estimatedShippingMinor: 700, estimatedAdvanceMinor: 500, estimatedTotalMinor: 20700, remainingMinor: 20200 },
    { parcelId: "parcel-actual-b", productSubtotalMinor: 20000, estimatedShippingMinor: 900, estimatedAdvanceMinor: 800, estimatedTotalMinor: 20900, remainingMinor: 20100 },
  ]);
  assert.deepEqual(snapshot.totals, {
    productSubtotalMinor: 40000,
    estimatedShippingMinor: 1600,
    estimatedTotalMinor: 41600,
    estimatedAdvanceMinor: 1300,
    remainingMinor: 40300,
  });

  const confirmed = await harness.service.confirmOrder(confirmCommand(reviewId, snapshot.quoteRevision));
  assert.equal(confirmed.status, OutcomeStatus.Success);
  assert.equal(confirmed.result.order.paymentState, "NOT_STARTED");
  assert.equal(confirmed.result.paymentStarted, false);
  assert.equal(confirmed.result.realMoneyMoved, false);
  assert.deepEqual(confirmed.result.order.parcelSnapshots, snapshot.parcels);
  assert.deepEqual(confirmed.result.order.offerSnapshots, snapshot.offerSnapshots);
  assert.equal(confirmed.result.order.quoteSnapshot.tariffStatus, "ESTIMATE_ONLY");
  assert.equal(harness.counters.reservations, 1);
  assert.equal(harness.counters.ordersGenerated, 1);
});

test("Commerce owns a revisioned payment due snapshot and records exact matches idempotently", async () => {
  const harness = createHarness({ signedPrice: true });
  const reviewed = await review(harness);
  const reviewId = reviewIdOf(reviewed);
  const confirmed = await harness.service.confirmOrder(confirmCommand(reviewId, reviewed.result.quoteRevision));
  const orderId = confirmed.result.order.orderId;
  const initial = harness.service.readPaymentSnapshot({ orderId });
  assert.equal(initial.totalMinor, 11200);
  assert.equal(initial.paidToDateMinor, 0);
  assert.equal(initial.amountDueMinor, 11200);
  assert.equal(initial.parcels.reduce((total, parcel) => total + parcel.amountMinor, 0), initial.totalMinor);

  const firstMatch = {
    orderId,
    paymentReferenceId: "payment-reference-commerce-1",
    paymentIdempotencyKey: "idem-payment-commerce-1",
    paymentRevision: initial.paymentRevision,
    currencyCode: initial.currencyCode,
    syntheticOnly: true,
    paidToDateMinor: initial.paidToDateMinor,
    amountDueMinor: initial.amountDueMinor,
    amountMinor: 5000,
  };
  const first = harness.service.recordMatchedPayment(firstMatch);
  assert.equal(first.status, "MATCHED");
  assert.equal(first.paymentRevisionBefore, initial.paymentRevision);
  assert.notEqual(first.paymentRevisionAfter, initial.paymentRevision);
  assert.equal(first.paidToDateMinor, 5000);
  assert.equal(first.amountDueMinor, 6200);
  assert.deepEqual(harness.service.recordMatchedPayment(firstMatch), first, "same reference and payment key must replay without another allocation");
  assert.equal(harness.service.recordMatchedPayment({
    ...firstMatch,
    paymentReferenceId: "payment-reference-commerce-key-conflict",
  }).reasonCode, "PAYMENT_IDEMPOTENCY_CONFLICT");

  const afterFirst = harness.service.readPaymentSnapshot({ orderId });
  assert.equal(afterFirst.paymentRevision, first.paymentRevisionAfter);
  assert.equal(afterFirst.paidToDateMinor, 5000);
  assert.equal(afterFirst.amountDueMinor, 6200);
  assert.equal(harness.service.recordMatchedPayment({
    ...firstMatch,
    paymentReferenceId: "payment-reference-commerce-stale",
    paymentIdempotencyKey: "idem-payment-commerce-stale",
  }).reasonCode, "PAYMENT_REVISION_CONFLICT");
  assert.equal(harness.service.recordMatchedPayment({
    ...firstMatch,
    paymentReferenceId: "payment-reference-commerce-overdue",
    paymentIdempotencyKey: "idem-payment-commerce-overdue",
    paymentRevision: afterFirst.paymentRevision,
    paidToDateMinor: afterFirst.paidToDateMinor,
    amountDueMinor: afterFirst.amountDueMinor,
    amountMinor: afterFirst.amountDueMinor + 1,
  }).reasonCode, "PAYMENT_AMOUNT_EXCEEDS_DUE");

  const second = harness.service.recordMatchedPayment({
    orderId,
    paymentReferenceId: "payment-reference-commerce-2",
    paymentIdempotencyKey: "idem-payment-commerce-2",
    paymentRevision: afterFirst.paymentRevision,
    currencyCode: afterFirst.currencyCode,
    syntheticOnly: true,
    paidToDateMinor: afterFirst.paidToDateMinor,
    amountDueMinor: afterFirst.amountDueMinor,
    amountMinor: afterFirst.amountDueMinor,
  });
  assert.equal(second.status, "MATCHED");
  const finalSnapshot = harness.service.readPaymentSnapshot({ orderId });
  assert.equal(finalSnapshot.paidToDateMinor, finalSnapshot.totalMinor);
  assert.equal(finalSnapshot.amountDueMinor, 0);
  assert.notEqual(finalSnapshot.paymentRevision, afterFirst.paymentRevision);
});

test("Commerce serializes competing allocations against one paymentRevision", async () => {
  const harness = createHarness({ signedPrice: true });
  const reviewed = await review(harness);
  const confirmed = await harness.service.confirmOrder(confirmCommand(
    reviewIdOf(reviewed),
    reviewed.result.quoteRevision,
  ));
  const orderId = confirmed.result.order.orderId;
  const snapshot = harness.service.readPaymentSnapshot({ orderId });
  const first = {
    orderId,
    paymentReferenceId: "payment-reference-race-a",
    paymentIdempotencyKey: "idem-payment-race-a",
    paymentRevision: snapshot.paymentRevision,
    currencyCode: snapshot.currencyCode,
    syntheticOnly: true,
    paidToDateMinor: snapshot.paidToDateMinor,
    amountDueMinor: snapshot.amountDueMinor,
    amountMinor: 7000,
  };
  const second = {
    ...first,
    paymentReferenceId: "payment-reference-race-b",
    paymentIdempotencyKey: "idem-payment-race-b",
  };
  const results = await Promise.all([
    Promise.resolve().then(() => harness.service.recordMatchedPayment(first)),
    Promise.resolve().then(() => harness.service.recordMatchedPayment(second)),
  ]);
  assert.equal(results.filter(({ status }) => status === "MATCHED").length, 1);
  assert.equal(results.filter(({ reasonCode }) => reasonCode === "PAYMENT_REVISION_CONFLICT").length, 1);
  const after = harness.service.readPaymentSnapshot({ orderId });
  assert.equal(after.paidToDateMinor, 7000);
  assert.equal(after.amountDueMinor, 4200);
  assert.equal(after.paidToDateMinor + after.amountDueMinor, after.totalMinor);
});

test("F018/F020 never turn an unknown availability read into stock or a purchase", async () => {
  const harness = createHarness({
    availabilityOverride: (command) => makeOutcome(command, OutcomeStatus.Unknown, { reasonCode: "STOCK_READ_TIMEOUT" }),
  });
  const outcome = await review(harness);
  assert.equal(outcome.status, OutcomeStatus.Unknown);
  assert.equal(outcome.nextAction, NextAction.Reconcile);
  assert.equal(outcome.reasonCode, "STOCK_READ_TIMEOUT");
  assert.equal(harness.counters.parcelPlans, 0);
  assert.equal(harness.counters.reservations, 0);
});

test("F020 rejects a changed published offer price before reserving stock", async () => {
  const harness = createHarness();
  const reviewOutcome = await review(harness);
  const reviewId = reviewIdOf(reviewOutcome);
  harness.offers.set(DEFAULT_OFFER.id, {
    ...DEFAULT_OFFER,
    version: "offer-v2",
    unitPriceMinor: DEFAULT_OFFER.unitPriceMinor + 1000,
  });

  const outcome = await harness.service.confirmOrder(confirmCommand(reviewId, reviewOutcome.result.quoteRevision));
  assert.equal(outcome.status, OutcomeStatus.Rejected);
  assert.equal(outcome.reasonCode, "PRICE_CHANGED");
  assert.equal(outcome.result.refreshReviewRequired, true);
  assert.equal(outcome.result.previousUnitPriceMinor, DEFAULT_OFFER.unitPriceMinor);
  assert.equal(outcome.result.currentUnitPriceMinor, DEFAULT_OFFER.unitPriceMinor + 1000);
  assert.equal(outcome.result.orderCreated, false);
  assert.equal(outcome.result.paymentStarted, false);
  assert.equal(harness.counters.reservations, 0);
  assert.equal(harness.counters.ordersGenerated, 0);
});

test("F020 rechecks current stock after review and never confirms an unavailable offer", async () => {
  const harness = createHarness({ stock: { [DEFAULT_OFFER.id]: 1 } });
  const reviewed = await review(harness);
  const reviewId = reviewIdOf(reviewed);
  harness.stock.set(DEFAULT_OFFER.id, 0);

  const outcome = await harness.service.confirmOrder(confirmCommand(reviewId, reviewed.result.quoteRevision));
  assert.equal(outcome.status, OutcomeStatus.Rejected);
  assert.equal(outcome.reasonCode, "STOCK_UNAVAILABLE");
  assert.equal(outcome.result.orderCreated, false);
  assert.equal(harness.counters.reservations, 0);
  assert.equal(harness.counters.ordersGenerated, 0);
});

test("F020 rejects changed parcel plans or changed parcel estimates before reservation", async (t) => {
  await t.test("parcel grouping changed", async () => {
    let planRevision = "plan-v1";
    const harness = createHarness({
      plannerOverride: (command) => {
        const selection = command.payload.selections[0];
        return makeOutcome(command, OutcomeStatus.Success, {
          result: {
            revision: planRevision,
            parcels: [{ parcelId: `parcel-${planRevision}`, lines: [{ offerId: selection.offerId, quantity: selection.quantity }] }],
          },
        });
      },
    });
    const reviewed = await review(harness);
    planRevision = "plan-v2";
    const confirmed = await harness.service.confirmOrder(confirmCommand(reviewIdOf(reviewed), reviewed.result.quoteRevision));
    assert.equal(confirmed.reasonCode, "PARCEL_PLAN_CHANGED");
    assert.equal(confirmed.result.refreshReviewRequired, true);
    assert.equal(harness.counters.reservations, 0);
  });

  await t.test("shipping estimate changed", async () => {
    let quoteCall = 0;
    const harness = createHarness({
      quoteOverride: (command) => {
        quoteCall += 1;
        return makeQuoteOutcome(command, {
          revision: quoteCall === 1 ? "quote-v1" : "quote-v2",
          estimatedShippingMinor: quoteCall === 1 ? 1200 : 1400,
        });
      },
    });
    const reviewed = await review(harness);
    const confirmed = await harness.service.confirmOrder(confirmCommand(reviewIdOf(reviewed), reviewed.result.quoteRevision));
    assert.equal(confirmed.reasonCode, "QUOTE_CHANGED");
    assert.equal(confirmed.result.refreshReviewRequired, true);
    assert.equal(confirmed.result.previousEstimatedTotalMinor, 11200);
    assert.equal(confirmed.result.currentEstimatedTotalMinor, 11400);
    assert.equal(harness.counters.reservations, 0);
  });
});

test("F020 serializes the last item atomically across competing confirmations", async () => {
  const harness = createHarness({
    stock: { [DEFAULT_OFFER.id]: 1 },
    availabilityOverride: (command) => makeOutcome(command, OutcomeStatus.Success, {
      result: {
        offerId: DEFAULT_OFFER.id,
        offerVersion: DEFAULT_OFFER.version,
        availableQuantity: 1,
        checkedAt: TEST_TIME,
        freshness: "CURRENT",
      },
    }),
  });
  const reviewOne = await review(harness, undefined, {
    correlationId: "correlation-buyer-1",
    idempotencyKey: "idem-review-buyer-1",
    messageId: "message-review-buyer-1",
  });
  const reviewTwo = await review(harness, undefined, {
    correlationId: "correlation-buyer-2",
    idempotencyKey: "idem-review-buyer-2",
    messageId: "message-review-buyer-2",
  });
  const firstCommand = confirmCommand(reviewIdOf(reviewOne), reviewOne.result.quoteRevision, {
    correlationId: "correlation-buyer-1",
    idempotencyKey: "idem-confirm-buyer-1",
    messageId: "message-confirm-buyer-1",
  });
  const secondCommand = confirmCommand(reviewIdOf(reviewTwo), reviewTwo.result.quoteRevision, {
    correlationId: "correlation-buyer-2",
    idempotencyKey: "idem-confirm-buyer-2",
    messageId: "message-confirm-buyer-2",
  });

  const outcomes = await Promise.all([
    harness.service.confirmOrder(firstCommand),
    harness.service.confirmOrder(secondCommand),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === OutcomeStatus.Success).length, 1);
  assert.equal(outcomes.filter((outcome) => outcome.status === OutcomeStatus.Rejected).length, 1);
  assert.equal(harness.stock.get(DEFAULT_OFFER.id), 0);
  assert.equal(harness.counters.reservations, 2, "both callers reach the atomic reservation boundary after optimistic availability checks");
  assert.equal(harness.reservations.size, 1, "only one atomic reservation consumed the last item");
  assert.equal(harness.counters.ordersGenerated, 1);
});

test("F020 idempotency returns Pending during an in-flight reserve, then the same single order", async () => {
  let reserveCalls = 0;
  let resolveStarted;
  let resolveReservation;
  const started = new Promise((resolve) => { resolveStarted = resolve; });
  const reservationResult = new Promise((resolve) => { resolveReservation = resolve; });
  const inventoryPortOverride = {
    reserveAtomic(command) {
      reserveCalls += 1;
      resolveStarted(command);
      return reservationResult;
    },
    async lookupReservation(command) {
      return makeOutcome(command, OutcomeStatus.Unknown, {
        reasonCode: "RESERVATION_STILL_PENDING",
        result: { targetIdempotencyKey: command.payload.targetIdempotencyKey },
      });
    },
  };
  const harness = createHarness({ inventoryPortOverride });
  const reviewed = await review(harness);
  const command = confirmCommand(reviewIdOf(reviewed), reviewed.result.quoteRevision, {
    idempotencyKey: "idem-double-click",
    messageId: "message-confirm-first-click",
  });
  const firstPromise = harness.service.confirmOrder(command);
  const reserveCommand = await started;
  const retry = await harness.service.confirmOrder({ ...command, messageId: "message-confirm-retry" });
  assert.equal(retry.status, OutcomeStatus.Pending);
  assert.equal(retry.nextAction, NextAction.Poll);
  assert.equal(reserveCalls, 1);

  resolveReservation(makeOutcome(reserveCommand, OutcomeStatus.Success, {
    result: { reservationRef: "reservation-double-click" },
  }));
  const first = await firstPromise;
  const replay = await harness.service.confirmOrder({ ...command, messageId: "message-confirm-replay" });
  assert.equal(first.status, OutcomeStatus.Success);
  assert.equal(replay.status, OutcomeStatus.Success);
  assert.equal(replay.refs.orderId, first.refs.orderId);
  assert.equal(reserveCalls, 1, "a replay never calls the inventory side effect again");
});

test("F020 Unknown reservation is reconciled by F021 using the original idempotency key", async () => {
  const harness = createHarness({
    reserveResponse: (command) => makeOutcome(command, OutcomeStatus.Unknown, { reasonCode: "RESERVATION_REPLY_LOST" }),
  });
  const reviewed = await review(harness);
  const originalKey = "idem-confirm-unknown";
  const confirm = await harness.service.confirmOrder(confirmCommand(reviewIdOf(reviewed), reviewed.result.quoteRevision, {
    idempotencyKey: originalKey,
    messageId: "message-confirm-unknown",
  }));
  assert.equal(confirm.status, OutcomeStatus.Unknown);
  assert.equal(confirm.nextAction, NextAction.Reconcile);
  assert.equal(confirm.result.orderCreated, false);
  assert.equal(harness.counters.reservations, 1);
  assert.equal(harness.counters.ordersGenerated, 0);

  const reconciled = await harness.service.queryAttempt(queryCommand(originalKey));
  assert.equal(reconciled.status, OutcomeStatus.Success);
  assert.equal(reconciled.result.targetIdempotencyKey, originalKey);
  assert.equal(reconciled.result.orderCreated, true);
  assert.equal(reconciled.result.paymentStarted, false);
  assert.equal(reconciled.result.realMoneyMoved, false);
  assert.equal(reconciled.refs.orderId, reconciled.result.order.orderId);
  assert.equal(harness.counters.reservations, 1, "reconciliation looks up; it does not reserve a second time");
  assert.equal(harness.counters.reservationLookups, 1);
  assert.equal(harness.stock.get(DEFAULT_OFFER.id), 9);

  const repeatedQuery = await harness.service.queryAttempt(queryCommand(originalKey, {
    idempotencyKey: "idem-f021-query-again",
    messageId: "message-f021-query-again",
  }));
  assert.equal(repeatedQuery.status, OutcomeStatus.Success);
  assert.equal(repeatedQuery.refs.orderId, reconciled.refs.orderId);
  assert.equal(harness.counters.reservationLookups, 1, "resolved attempts return the stored result");
});

test("F021 refuses a reservation lookup that does not echo the target key", async () => {
  const harness = createHarness({
    reserveResponse: (command) => makeOutcome(command, OutcomeStatus.Unknown, { reasonCode: "RESERVATION_REPLY_LOST" }),
    lookupOverride: (command) => makeOutcome(command, OutcomeStatus.Success, {
      result: { targetIdempotencyKey: "some-other-attempt", reservationRef: "wrong-reservation" },
    }),
  });
  const reviewed = await review(harness);
  const key = "idem-f021-target-bound";
  await harness.service.confirmOrder(confirmCommand(reviewIdOf(reviewed), reviewed.result.quoteRevision, { idempotencyKey: key }));
  const outcome = await harness.service.queryAttempt(queryCommand(key));
  assert.equal(outcome.status, OutcomeStatus.Unknown);
  assert.equal(outcome.reasonCode, "RESERVATION_LOOKUP_UNVERIFIED");
  assert.equal(outcome.result.orderCreated, false);
  assert.equal(harness.counters.ordersGenerated, 0);
});

test("F020 rejects reuse of the confirmation idempotency key with changed semantics", async () => {
  const harness = createHarness();
  const firstReview = await review(harness);
  const firstCommand = confirmCommand(reviewIdOf(firstReview), firstReview.result.quoteRevision, {
    idempotencyKey: "idem-confirm-reuse",
  });
  const first = await harness.service.confirmOrder(firstCommand);
  assert.equal(first.status, OutcomeStatus.Success);

  const changed = await harness.service.confirmOrder({
    ...firstCommand,
    messageId: "message-confirm-changed",
    payload: { ...firstCommand.payload, confirmedQuoteRevision: "different-revision" },
  });
  assert.equal(changed.status, OutcomeStatus.Rejected);
  assert.equal(changed.reasonCode, "IDEMPOTENCY_KEY_REUSE");
  assert.equal(harness.counters.reservations, 1);
  assert.equal(harness.counters.ordersGenerated, 1);
});

test("F019 returns only a live estimate and F020 refuses an expired estimate", async () => {
  const harness = createHarness({ quoteExpiresAt: "2026-12-17T11:59:59.000Z" });
  const reviewed = await review(harness);
  assert.equal(reviewed.status, OutcomeStatus.Rejected);
  assert.equal(reviewed.reasonCode, "QUOTE_EXPIRED");
  assert.equal(harness.counters.reservations, 0);
});

test("F018 rejects malformed parcel allocation and arithmetic overflow", async (t) => {
  await t.test("unallocated quantity", async () => {
    const harness = createHarness({
      plannerOverride: (command) => makeOutcome(command, OutcomeStatus.Success, {
        result: { revision: "plan-invalid", parcels: [] },
      }),
    });
    const outcome = await review(harness);
    assert.equal(outcome.status, OutcomeStatus.Rejected);
    assert.equal(outcome.reasonCode, "PARCEL_PLAN_INVALID");
  });

  await t.test("minor-unit overflow", async () => {
    const expensiveOffer = { ...DEFAULT_OFFER, unitPriceMinor: Number.MAX_SAFE_INTEGER };
    const harness = createHarness({ offers: [expensiveOffer] });
    const outcome = await review(harness, [{ offerId: expensiveOffer.id, offerVersion: expensiveOffer.version, quantity: 2 }]);
    assert.equal(outcome.status, OutcomeStatus.Rejected);
    assert.equal(outcome.reasonCode, "QUOTE_OVERFLOW");
  });
});

test("F014 linked offer cannot be opened when the video has no offer", async () => {
  const video = { ...DEFAULT_VIDEO, offerId: null };
  const harness = createHarness({ videos: [video] });
  const outcome = await harness.service.openOfferFromVideo(makeCommand(Op.F014_OFFER_OPEN, { videoId: video.id }));
  assert.equal(outcome.status, OutcomeStatus.Rejected);
  assert.equal(outcome.reasonCode, "OFFER_LINK_MISSING");
  assert.equal(harness.counters.availabilityReads, 0);
});
