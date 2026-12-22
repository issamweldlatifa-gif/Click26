import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { FinLedgerTraceability, RefundStatus, VoucherOperation, PayOperation } from "../../services/fin-ledger/src/operations.mjs";
import { createC26PayService } from "../../services/fin-ledger/src/c26-pay-service.mjs";
import { createSyntheticFinLedgerAdapter } from "../../services/fin-ledger/src/synthetic-adapter.mjs";
import {
  createHarness as createCommerceOrdersHarness,
  confirmCommand as confirmCommerceOrder,
  review as reviewCommerceOrder,
} from "../../services/commerce-orders/test/fakes.mjs";
import {
  createActiveVoucher,
  createHarness,
  DEFAULT_ORDER_SNAPSHOT,
  makeBalanceRead,
  makeCommand,
  makePaymentReference,
  makePaymentReconcile,
  makeRefundAdvance,
  makeRefundRead,
  makeSplitPayment,
} from "../../services/fin-ledger/test/fakes.mjs";

const contract = JSON.parse(await readFile(
  new URL("../../services/fin-ledger/contracts/cli06-pay-fin-ledger.schema.json", import.meta.url),
  "utf8",
));

function commandOperations(schema) {
  return schema.oneOf.map(({ $ref }) => {
    const name = $ref.split("/").at(-1);
    const command = schema.$defs[name];
    return [command.allOf[1].properties.operation.const, command["x-c26-function-id"]];
  }).sort(([left], [right]) => left.localeCompare(right));
}

test("CLI06, PAY-IDEA-01, F419–F424, and F106–F109 contracts match the traced operations", () => {
  assert.equal(contract.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.deepEqual(
    commandOperations(contract),
    Object.entries(FinLedgerTraceability).sort(([left], [right]) => left.localeCompare(right)),
  );
  assert.deepEqual(
    Object.keys(contract["x-c26-operation-result-contracts"]).sort(),
    Object.keys(FinLedgerTraceability).sort(),
  );
  for (const resultRef of Object.values(contract["x-c26-operation-result-contracts"])) {
    assert.ok(contract.$defs[resultRef.split("/").at(-1)]);
  }
});

test("F022/F023/F024 keep CLI06 read/intent-only while F424 stores value on the same closed-loop voucher", async () => {
  const harness = createHarness();
  const created = await harness.port.createVoucher(makeCommand(VoucherOperation.F424_VOUCHER_CREATE, {
    voucherId: "voucher-c26-e2e",
    faceValueMinor: 100000,
  }, { idempotencyKey: "idem-create-e2e-voucher" }));
  assert.equal(created.result.status, "INACTIVE");

  const inactiveBalance = await harness.cli06.readBalance(makeBalanceRead("voucher-c26-e2e"));
  assert.equal(inactiveBalance.result.availableMinor, 0);
  const activated = await harness.port.activateVoucher(makeCommand(VoucherOperation.F424_VOUCHER_ACTIVATE, {
    voucherId: "voucher-c26-e2e",
    activationEvidenceRef: "sandbox-activation-e2e",
  }, { idempotencyKey: "idem-activate-e2e-voucher" }));
  assert.equal(activated.result.status, "ACTIVE");
  assert.equal(activated.result.availableMinor, 100000);

  const beforeTopUp = harness.adapter.getSnapshot();
  const topUp = await harness.cli06.requestTopUp(makeCommand("CLI06.F023.top-up.request", {
    voucherId: "voucher-c26-e2e",
    requestedAmountMinor: 25000,
  }, { idempotencyKey: "idem-topup-e2e" }));
  assert.equal(topUp.result.status, "REQUESTED");
  assert.equal(topUp.result.creditedMinor, 0);
  assert.equal(topUp.result.balanceMinorAfter, 100000);
  assert.equal(harness.adapter.getSnapshot().vouchers[0].balanceMinor, beforeTopUp.vouchers[0].balanceMinor);

  const refund = harness.adapter.seedRefund({ refundId: "refund-e2e", amountMinor: 20000 });
  assert.equal(refund.status, RefundStatus.Requested);
  const status = await harness.cli06.readRefundStatus(makeRefundRead("refund-e2e"));
  assert.equal(status.result.status, "REQUESTED");
  assert.equal(status.result.cashDisbursementEnabled, false);
  assert.deepEqual(Object.keys(harness.cli06).sort(), ["readBalance", "readRefundStatus", "requestTopUp"]);
});

test("F419/F420 redeem partially, retain surplus on the same voucher, and exactly match an explicit supplement", async () => {
  const firstOrder = {
    ...structuredClone(DEFAULT_ORDER_SNAPSHOT),
    totalMinor: 100000,
    paidToDateMinor: 0,
    amountDueMinor: 100000,
    parcels: [{ parcelId: "parcel-first", packageRevision: "package-first-v1", amountMinor: 100000 }],
  };
  const harness = createHarness({ orderSnapshot: firstOrder });
  await createActiveVoucher(harness, { voucherId: "voucher-split", faceValueMinor: 100000 });

  const firstReference = await harness.c26Pay.createPaymentReference(makePaymentReference({
    orderId: firstOrder.orderId,
    amountMinor: 80000,
    expiresAt: "2026-12-17T12:10:00.000Z",
  }, { idempotencyKey: "idem-f419-partial" }));
  const firstPayment = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
    paymentReferenceId: firstReference.result.referenceId,
    orderId: firstOrder.orderId,
    voucherId: "voucher-split",
  }, { idempotencyKey: "idem-f420-partial" }));
  assert.equal(firstPayment.status, "Success");
  assert.equal(firstPayment.result.voucher.contributionMinor, 80000);
  assert.equal(firstPayment.result.voucher.balanceBeforeMinor, 100000);
  assert.equal(firstPayment.result.voucher.balanceAfterMinor, 20000);
  assert.equal(firstPayment.result.remainingOnOrderMinor, 20000);
  assert.equal(firstPayment.result.realMoneyMoved, false);

  const secondOrder = {
    orderId: "order-second",
    orderRevision: "order-second-v1",
    paymentRevision: "payment-second-v1",
    priceRevision: "price-second-v1",
    planRevision: "plan-second-v1",
    currencyCode: "TND",
    totalMinor: 50000,
    paidToDateMinor: 0,
    amountDueMinor: 50000,
    parcels: [{ parcelId: "parcel-second", packageRevision: "package-second-v1", amountMinor: 50000 }],
  };
  harness.setOrderSnapshot(secondOrder);
  const secondReference = await harness.c26Pay.createPaymentReference(makePaymentReference({
    orderId: secondOrder.orderId,
    amountMinor: 50000,
    expiresAt: "2026-12-17T12:10:00.000Z",
  }, { idempotencyKey: "idem-f419-split" }));
  const supplement = {
    selectionId: "tender-choice-maryam-1",
    methodCode: "SYNTHETIC_SELECTED_TENDER",
    amountMinor: 30000,
    explicitlySelected: true,
    evidenceRef: "synthetic-collection-evidence-1",
  };
  harness.adapter.recordSyntheticSupplementEvidence({
    evidenceRef: supplement.evidenceRef,
    paymentReferenceId: secondReference.result.referenceId,
    paymentIdempotencyKey: "idem-f420-split",
    selectionId: supplement.selectionId,
    methodCode: supplement.methodCode,
    amountMinor: supplement.amountMinor,
  });
  const secondCommand = makeSplitPayment({
    paymentReferenceId: secondReference.result.referenceId,
    orderId: secondOrder.orderId,
    voucherId: "voucher-split",
    supplement,
  }, { idempotencyKey: "idem-f420-split" });
  const secondPayment = await harness.c26Pay.executeSplitPayment(secondCommand);
  assert.equal(secondPayment.status, "Success");
  assert.equal(secondPayment.result.voucher.contributionMinor, 20000);
  assert.equal(secondPayment.result.voucher.balanceBeforeMinor, 20000);
  assert.equal(secondPayment.result.voucher.balanceAfterMinor, 0);
  assert.equal(secondPayment.result.supplement.explicitlySelected, true);
  assert.equal(secondPayment.result.supplement.methodCode, "SYNTHETIC_SELECTED_TENDER");
  assert.equal(secondPayment.result.supplement.amountMinor, 30000);
  assert.equal(secondPayment.result.remainingOnOrderBeforeSupplementMinor, 30000);
  assert.equal(secondPayment.result.remainingOnOrderMinor, 0);
  assert.equal(secondPayment.result.matchedTotalMinor, 50000);
  assert.equal(secondPayment.result.exactAmountMatched, true);
  assert.equal(secondPayment.result.orderConfirmationAllowed, true);
  assert.equal(secondPayment.result.realMoneyMoved, false);

  const balance = await harness.cli06.readBalance(makeBalanceRead("voucher-split"));
  assert.equal(balance.result.availableMinor, 0);
  const snapshot = harness.adapter.getSnapshot();
  assert.equal(snapshot.collectionMatches.length, 1);
  assert.equal(snapshot.collectionMatches[0].functionId, "F107");
  assert.equal(snapshot.movements.filter(({ movementKind }) => movementKind === "SYNTHETIC_VOUCHER_REDEMPTION").length, 2);
  assert.ok(snapshot.movements.every(({ accountingEntryCreated, realMoneyMoved }) => !accountingEntryCreated && !realMoneyMoved));
});

test("F419 permits sequential partials against current due, but prevents concurrent or cumulative overpayment", async () => {
  const harness = createHarness();
  await createActiveVoucher(harness, { voucherId: "voucher-sequential", faceValueMinor: 50000 });

  const candidates = await Promise.all([
    harness.c26Pay.createPaymentReference(makePaymentReference({ amountMinor: 30000 }, {
      idempotencyKey: "idem-f419-sequential-a",
    })),
    harness.c26Pay.createPaymentReference(makePaymentReference({ amountMinor: 30000 }, {
      idempotencyKey: "idem-f419-sequential-b",
    })),
  ]);
  const firstReference = candidates.find(({ status }) => status === "Success");
  const concurrentRejection = candidates.find(({ status }) => status === "Rejected");
  assert.ok(firstReference);
  assert.equal(concurrentRejection.reasonCode, "PAYMENT_ATTEMPT_ALREADY_OPEN");

  const firstPayment = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
    paymentReferenceId: firstReference.result.referenceId,
    voucherId: "voucher-sequential",
  }, { idempotencyKey: "idem-f420-sequential-a" }));
  assert.equal(firstPayment.status, "Success");
  assert.equal(firstPayment.result.paidToDateMinor, 0);
  assert.equal(firstPayment.result.amountDueMinorBefore, 50000);
  assert.equal(firstPayment.result.remainingOnOrderMinor, 20000);
  assert.equal(firstPayment.result.orderConfirmationAllowed, true);
  assert.equal(harness.orderSnapshot.paidToDateMinor, 30000);
  assert.equal(harness.orderSnapshot.amountDueMinor, 20000);
  assert.notEqual(harness.orderSnapshot.paymentRevision, DEFAULT_ORDER_SNAPSHOT.paymentRevision);

  const tooLarge = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 20001,
  }, { idempotencyKey: "idem-f419-over-due" }));
  assert.equal(tooLarge.reasonCode, "PAYMENT_AMOUNT_EXCEEDS_DUE");

  const secondReference = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 20000,
  }, { idempotencyKey: "idem-f419-sequential-second" }));
  assert.equal(secondReference.status, "Success");
  assert.equal(secondReference.result.paymentRevision, harness.orderSnapshot.paymentRevision);
  assert.equal(secondReference.result.paidToDateMinor, 30000);
  assert.equal(secondReference.result.amountDueMinor, 20000);
  const competingSecondReference = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 1,
  }, { idempotencyKey: "idem-f419-competing-second-revision" }));
  assert.equal(competingSecondReference.reasonCode, "PAYMENT_ATTEMPT_ALREADY_OPEN");
  const secondPayment = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
    paymentReferenceId: secondReference.result.referenceId,
    voucherId: "voucher-sequential",
  }, { idempotencyKey: "idem-f420-sequential-second" }));
  assert.equal(secondPayment.status, "Success");
  assert.equal(secondPayment.result.remainingOnOrderMinor, 0);
  assert.equal(harness.orderSnapshot.paidToDateMinor, 50000);
  assert.equal(harness.orderSnapshot.amountDueMinor, 0);
  assert.equal(harness.orderSnapshot.totalMinor, harness.orderSnapshot.paidToDateMinor);
  assert.equal(harness.adapter.getSnapshot().vouchers[0].balanceMinor, 0);
  const afterFullMatch = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 1,
  }, { idempotencyKey: "idem-f419-after-full-match" }));
  assert.equal(afterFullMatch.reasonCode, "PAYMENT_AMOUNT_EXCEEDS_DUE");
});

test("Commerce owns and advances the payment snapshot across sequential F419/F420 partials", async () => {
  const commerce = createCommerceOrdersHarness();
  const reviewed = await reviewCommerceOrder(commerce);
  assert.equal(reviewed.status, "Success");
  const confirmed = await commerce.service.confirmOrder(confirmCommerceOrder(
    reviewed.result.reviewId,
    reviewed.result.quoteRevision,
  ));
  assert.equal(confirmed.status, "Success");
  const orderId = confirmed.result.order.orderId;
  const firstSnapshot = commerce.service.readPaymentSnapshot({ orderId });
  assert.equal(firstSnapshot.totalMinor, 11200);

  const adapter = createSyntheticFinLedgerAdapter({ now: () => new Date("2026-12-17T12:00:00.000Z") });
  const pay = createC26PayService({ finLedgerPort: adapter.port, orderPort: commerce.service });
  await createActiveVoucher({ port: adapter.port }, { voucherId: "voucher-commerce-partials", faceValueMinor: 11200 });

  const firstReference = await pay.createPaymentReference(makePaymentReference({
    orderId,
    amountMinor: 4200,
    expiresAt: "2026-12-17T12:10:00.000Z",
  }, { idempotencyKey: "idem-f419-commerce-first" }));
  assert.equal(firstReference.status, "Success");
  assert.equal(firstReference.result.paymentRevision, firstSnapshot.paymentRevision);
  const firstMatch = await pay.executeSplitPayment(makeSplitPayment({
    orderId,
    paymentReferenceId: firstReference.result.referenceId,
    voucherId: "voucher-commerce-partials",
  }, { idempotencyKey: "idem-f420-commerce-first" }));
  assert.equal(firstMatch.status, "Success");
  assert.equal(firstMatch.result.orderConfirmationAllowed, true);
  assert.equal(firstMatch.result.commercePaymentMatch.amountDueMinor, 7000);

  const secondSnapshot = commerce.service.readPaymentSnapshot({ orderId });
  assert.notEqual(secondSnapshot.paymentRevision, firstSnapshot.paymentRevision);
  assert.equal(secondSnapshot.paidToDateMinor, 4200);
  assert.equal(secondSnapshot.amountDueMinor, 7000);
  const secondReference = await pay.createPaymentReference(makePaymentReference({
    orderId,
    amountMinor: secondSnapshot.amountDueMinor,
    expiresAt: "2026-12-17T12:10:00.000Z",
  }, { idempotencyKey: "idem-f419-commerce-second" }));
  assert.equal(secondReference.status, "Success");
  assert.equal(secondReference.result.paymentRevision, secondSnapshot.paymentRevision);
  const secondMatch = await pay.executeSplitPayment(makeSplitPayment({
    orderId,
    paymentReferenceId: secondReference.result.referenceId,
    voucherId: "voucher-commerce-partials",
  }, { idempotencyKey: "idem-f420-commerce-second" }));
  assert.equal(secondMatch.status, "Success");
  assert.equal(secondMatch.result.commercePaymentMatch.amountDueMinor, 0);

  const finalSnapshot = commerce.service.readPaymentSnapshot({ orderId });
  assert.equal(finalSnapshot.paidToDateMinor, finalSnapshot.totalMinor);
  assert.equal(finalSnapshot.amountDueMinor, 0);
  assert.notEqual(finalSnapshot.paymentRevision, secondSnapshot.paymentRevision);
  assert.equal(commerce.service.getOrderSnapshot(orderId).paymentStarted, false,
    "F420 signals Commerce; it does not confirm the order or claim a real payment");
  assert.equal(commerce.service.getOrderSnapshot(orderId).realMoneyMoved, false);
});

test("F420 refuses an implicit or mismatched complement and accepts the exact chosen amount once", async () => {
  const harness = createHarness();
  await createActiveVoucher(harness, { voucherId: "voucher-exact-match", faceValueMinor: 20000 });
  const reference = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 50000,
    expiresAt: "2026-12-17T12:10:00.000Z",
  }, { idempotencyKey: "idem-f419-exact" }));
  const paymentReferenceId = reference.result.referenceId;
  const noSupplement = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
    paymentReferenceId,
    voucherId: "voucher-exact-match",
  }, { idempotencyKey: "idem-f420-no-supplement" }));
  assert.equal(noSupplement.reasonCode, "SUPPLEMENT_SELECTION_REQUIRED");

  const chosen = {
    selectionId: "tender-choice-exact",
    methodCode: "SYNTHETIC_SELECTED_TENDER",
    amountMinor: 29999,
    explicitlySelected: true,
    evidenceRef: "evidence-mismatch-amount",
  };
  const mismatch = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
    paymentReferenceId,
    voucherId: "voucher-exact-match",
    supplement: chosen,
  }, { idempotencyKey: "idem-f420-mismatched-amount" }));
  assert.equal(mismatch.reasonCode, "SUPPLEMENT_AMOUNT_MISMATCH");

  const before = harness.adapter.getSnapshot();
  const exactSupplement = { ...chosen, amountMinor: 30000, evidenceRef: "evidence-exact-amount" };
  harness.adapter.recordSyntheticSupplementEvidence({
    evidenceRef: exactSupplement.evidenceRef,
    paymentReferenceId,
    paymentIdempotencyKey: "idem-f420-exact-once",
    selectionId: exactSupplement.selectionId,
    methodCode: exactSupplement.methodCode,
    amountMinor: exactSupplement.amountMinor,
  });
  const exactCommand = makeSplitPayment({
    paymentReferenceId,
    voucherId: "voucher-exact-match",
    supplement: exactSupplement,
  }, { idempotencyKey: "idem-f420-exact-once" });
  const exact = await harness.c26Pay.executeSplitPayment(exactCommand);
  const replay = await harness.c26Pay.executeSplitPayment({ ...exactCommand, messageId: "message-f420-exact-replay" });
  assert.equal(exact.status, "Success");
  assert.equal(exact.result.matchedTotalMinor, 50000);
  assert.equal(replay.status, "Success");
  assert.equal(replay.result.voucher.balanceAfterMinor, 0);

  const conflict = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
    paymentReferenceId,
    voucherId: "voucher-exact-match",
    supplement: { ...exactSupplement, amountMinor: 30001 },
  }, { idempotencyKey: "idem-f420-exact-once" }));
  assert.equal(conflict.reasonCode, "IDEMPOTENCY_PAYLOAD_CONFLICT");
  const after = harness.adapter.getSnapshot();
  assert.equal(after.vouchers[0].balanceMinor, 0);
  assert.equal(after.collectionMatches.length, before.collectionMatches.length + 1);
  assert.equal(after.movements.filter(({ movementKind }) => movementKind === "SYNTHETIC_VOUCHER_REDEMPTION").length, 1);
});

test("Unknown after the synthetic deduction blocks confirmation/retry until same-reference, same-key reconciliation", async () => {
  const harness = createHarness({ unknownAfterCommitKeys: ["idem-f420-unknown"] });
  await createActiveVoucher(harness, { voucherId: "voucher-unknown", faceValueMinor: 80000 });
  const reference = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 50000,
    expiresAt: "2026-12-17T12:10:00.000Z",
  }, { idempotencyKey: "idem-f419-unknown" }));
  const command = makeSplitPayment({
    paymentReferenceId: reference.result.referenceId,
    voucherId: "voucher-unknown",
  }, { idempotencyKey: "idem-f420-unknown" });
  const unknown = await harness.c26Pay.executeSplitPayment(command);
  assert.equal(unknown.status, "Unknown");
  assert.equal(unknown.result.mutationApplied, true);
  assert.equal(unknown.result.orderConfirmationAllowed, false);
  assert.equal(unknown.result.reconciliationRequired, true);
  assert.equal(unknown.result.nextAction, "RECONCILE_SAME_REFERENCE_AND_KEY");

  const afterFirst = harness.adapter.getSnapshot();
  assert.equal(afterFirst.vouchers[0].balanceMinor, 30000);
  assert.equal(afterFirst.movements.filter(({ movementKind }) => movementKind === "SYNTHETIC_VOUCHER_REDEMPTION").length, 1);
  const replayBeforeReconcile = await harness.c26Pay.executeSplitPayment({ ...command, messageId: "message-unknown-replay" });
  assert.equal(replayBeforeReconcile.status, "Unknown");
  assert.equal(harness.adapter.getSnapshot().vouchers[0].balanceMinor, 30000);

  const secondKey = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
    paymentReferenceId: reference.result.referenceId,
    voucherId: "voucher-unknown",
  }, { idempotencyKey: "idem-f420-new-key-before-reconcile" }));
  assert.equal(secondKey.reasonCode, "PAYMENT_RECONCILIATION_REQUIRED");
  assert.equal(harness.adapter.getSnapshot().vouchers[0].balanceMinor, 30000);
  const newReferenceBeforeReconcile = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 10000,
  }, { idempotencyKey: "idem-f419-unknown-before-reconcile" }));
  assert.equal(newReferenceBeforeReconcile.reasonCode, "PAYMENT_RECONCILIATION_REQUIRED");

  const reconciled = await harness.c26Pay.reconcileSplitPayment(makePaymentReconcile({
    paymentReferenceId: reference.result.referenceId,
    targetIdempotencyKey: "idem-f420-unknown",
  }, { idempotencyKey: "idem-f420-reconcile-unknown" }));
  assert.equal(reconciled.status, "Success");
  assert.equal(reconciled.result.paymentStatus, "MATCHED");
  assert.equal(reconciled.result.alreadyApplied, true);
  assert.equal(reconciled.result.orderConfirmationAllowed, true);
  assert.equal(reconciled.result.realMoneyMoved, false);
  const newReferenceAfterReconcile = await harness.c26Pay.createPaymentReference(makePaymentReference({
    amountMinor: 10000,
  }, { idempotencyKey: "idem-f419-unknown-after-reconcile" }));
  assert.equal(newReferenceAfterReconcile.reasonCode, "PAYMENT_AMOUNT_EXCEEDS_DUE");
  assert.equal(harness.orderSnapshot.paidToDateMinor, 50000);
  assert.equal(harness.orderSnapshot.amountDueMinor, 0);

  const replayAfterReconcile = await harness.c26Pay.executeSplitPayment({ ...command, messageId: "message-known-replay" });
  assert.equal(replayAfterReconcile.status, "Success");
  assert.equal(replayAfterReconcile.result.orderConfirmationAllowed, true);
  const finalState = harness.adapter.getSnapshot();
  assert.equal(finalState.vouchers[0].balanceMinor, 30000);
  assert.equal(finalState.movements.filter(({ movementKind }) => movementKind === "SYNTHETIC_VOUCHER_REDEMPTION").length, 1);

  const wrongReference = await harness.c26Pay.reconcileSplitPayment(makePaymentReconcile({
    paymentReferenceId: "another-reference",
    targetIdempotencyKey: "idem-f420-unknown",
  }, { idempotencyKey: "idem-f420-reconcile-wrong-reference" }));
  assert.equal(wrongReference.reasonCode, "RECONCILIATION_REFERENCE_MISMATCH");
});

test("Commerce write uncertainty holds the order until same-reference, same-key reconciliation", async () => {
  const harness = createHarness();
  await createActiveVoucher(harness, { voucherId: "voucher-commerce-unknown", faceValueMinor: 50000 });
  let lostResponsesRemaining = 2;
  const orderPort = {
    readPaymentSnapshot: (input) => harness.orderPort.readPaymentSnapshot(input),
    async recordMatchedPayment(input) {
      const committed = await harness.orderPort.recordMatchedPayment(input);
      if (lostResponsesRemaining > 0) {
        lostResponsesRemaining -= 1;
        throw new Error("Commerce committed, response was lost");
      }
      return committed;
    },
  };
  const pay = createC26PayService({ finLedgerPort: harness.port, orderPort });
  const reference = await pay.createPaymentReference(makePaymentReference({ amountMinor: 20000 }, {
    idempotencyKey: "idem-f419-commerce-unknown",
  }));
  const command = makeSplitPayment({
    paymentReferenceId: reference.result.referenceId,
    voucherId: "voucher-commerce-unknown",
  }, { idempotencyKey: "idem-f420-commerce-unknown" });
  const unknown = await pay.executeSplitPayment(command);
  assert.equal(unknown.status, "Unknown");
  assert.equal(unknown.result.orderConfirmationAllowed, false);
  assert.equal(unknown.result.reconciliationRequired, true);
  assert.equal(unknown.result.reconciliationHoldApplied, true);
  assert.equal(harness.orderSnapshot.paidToDateMinor, 20000);
  assert.equal(harness.orderSnapshot.amountDueMinor, 30000);

  const newAttempt = await pay.createPaymentReference(makePaymentReference({ amountMinor: 1 }, {
    idempotencyKey: "idem-f419-commerce-blocked",
  }));
  assert.equal(newAttempt.reasonCode, "PAYMENT_RECONCILIATION_REQUIRED");
  const replayBeforeReconcile = await pay.executeSplitPayment({ ...command, messageId: "message-commerce-unknown-replay" });
  assert.equal(replayBeforeReconcile.status, "Unknown");
  assert.equal(harness.adapter.getSnapshot().vouchers[0].balanceMinor, 30000);

  const reconcileCommand = makePaymentReconcile({
    paymentReferenceId: reference.result.referenceId,
    targetIdempotencyKey: command.idempotencyKey,
  }, { idempotencyKey: "idem-f420-commerce-reconcile" });
  const reconcileUnknown = await pay.reconcileSplitPayment(reconcileCommand);
  assert.equal(reconcileUnknown.status, "Unknown");
  assert.equal(reconcileUnknown.result.orderConfirmationAllowed, false);
  assert.equal(reconcileUnknown.result.reconciliationHoldApplied, true);
  const reconciled = await pay.reconcileSplitPayment({
    ...reconcileCommand,
    messageId: "message-retry-same-commerce-reconcile",
  });
  assert.equal(reconciled.status, "Success");
  assert.equal(reconciled.result.orderConfirmationAllowed, true);
  assert.equal(reconciled.result.reconciliationRequired, false);
  assert.equal(harness.orderSnapshot.paidToDateMinor, 20000);
  assert.equal(harness.orderSnapshot.amountDueMinor, 30000);
  assert.equal(harness.adapter.getSnapshot().paymentReferences[0].status, "MATCHED");
  assert.equal(harness.adapter.getSnapshot().movements.filter(({ movementKind }) => movementKind === "SYNTHETIC_VOUCHER_REDEMPTION").length, 1);
});

test("F419 reference is invalidated by changed price, plan, or parcel package revision", async (t) => {
  await t.test("price and order revision change", async () => {
    const harness = createHarness();
    await createActiveVoucher(harness, { voucherId: "voucher-revision-price", faceValueMinor: 40000 });
    const reference = await harness.c26Pay.createPaymentReference(makePaymentReference({
      amountMinor: 20000,
      expiresAt: "2026-12-17T12:10:00.000Z",
    }, { idempotencyKey: "idem-f419-revision-price" }));
    const changed = {
      ...harness.orderSnapshot,
      orderRevision: "order-rev-2",
      priceRevision: "price-rev-2",
      totalMinor: 51000,
      paidToDateMinor: 0,
      amountDueMinor: 51000,
      parcels: [{ ...harness.orderSnapshot.parcels[0], amountMinor: 51000 }],
    };
    harness.setOrderSnapshot(changed);
    const outcome = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
      paymentReferenceId: reference.result.referenceId,
      voucherId: "voucher-revision-price",
    }, { idempotencyKey: "idem-f420-revision-price" }));
    assert.equal(outcome.reasonCode, "PAYMENT_REFERENCE_INVALIDATED");
    assert.equal(harness.port.readPaymentReference(reference.result.referenceId).status, "INVALIDATED");
    assert.equal(harness.adapter.getSnapshot().vouchers[0].balanceMinor, 40000);
  });

  await t.test("plan/package revision change with the same total", async () => {
    const harness = createHarness();
    const reference = await harness.c26Pay.createPaymentReference(makePaymentReference({
      amountMinor: 20000,
      expiresAt: "2026-12-17T12:10:00.000Z",
    }, { idempotencyKey: "idem-f419-revision-plan" }));
    harness.setOrderSnapshot({
      ...harness.orderSnapshot,
      planRevision: "plan-rev-2",
      parcels: [{ ...harness.orderSnapshot.parcels[0], packageRevision: "package-rev-2" }],
    });
    const outcome = await harness.c26Pay.executeSplitPayment(makeSplitPayment({
      paymentReferenceId: reference.result.referenceId,
      orderId: DEFAULT_ORDER_SNAPSHOT.orderId,
      supplement: {
        selectionId: "tender-revision",
        methodCode: "SYNTHETIC_SELECTED_TENDER",
        amountMinor: 20000,
        explicitlySelected: true,
        evidenceRef: "evidence-revision",
      },
    }, { idempotencyKey: "idem-f420-revision-plan" }));
    assert.equal(outcome.reasonCode, "PAYMENT_REFERENCE_INVALIDATED");
    assert.equal(harness.adapter.getSnapshot().collectionMatches.length, 0);
  });
});

test("F024/F109 displays each refund phase and never implies a cash payout", async () => {
  const harness = createHarness();
  harness.adapter.seedRefund({ refundId: "refund-track-e2e", amountMinor: 18000 });
  const path = [RefundStatus.Verified, RefundStatus.Authorized, RefundStatus.Settled];
  for (const [index, status] of path.entries()) {
    const advanced = await harness.port.advanceRefundStatus(makeRefundAdvance({
      refundId: "refund-track-e2e",
      nextStatus: status,
      evidenceRef: `refund-evidence-${index}`,
    }, { idempotencyKey: `idem-f109-e2e-${index}` }));
    assert.equal(advanced.status, "Success");
    assert.equal(advanced.result.status, status);
    const displayed = await harness.cli06.readRefundStatus(makeRefundRead("refund-track-e2e", {
      messageId: `message-f024-e2e-${index}`,
      idempotencyKey: `idem-f024-e2e-${index}`,
    }));
    assert.equal(displayed.result.status, status);
    assert.equal(displayed.result.cashDisbursementEnabled, false);
    assert.equal(displayed.result.realMoneyMoved, false);
  }
  const cashOut = await harness.port.cashOutVoucher(makeCommand(VoucherOperation.F424_VOUCHER_CASH_OUT, {
    voucherId: "unknown-voucher",
    amountMinor: 1,
  }, { idempotencyKey: "idem-f424-cash-out-e2e" }));
  assert.equal(cashOut.reasonCode, "VOUCHER_CASH_OUT_PROHIBITED");
});
