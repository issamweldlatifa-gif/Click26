import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FinLedgerTraceability,
  FinLedgerOperation,
  PayOperation,
  VoucherOperation,
  RefundStatus,
  VoucherStatus,
} from "../src/operations.mjs";
import { loadCli06SandboxPolicy, validateCli06SandboxPolicy } from "../src/policy.mjs";
import { createSyntheticFinLedgerAdapter } from "../src/synthetic-adapter.mjs";
import {
  createHarness,
  createActiveVoucher,
  makeCommand,
  makePaymentReference,
  makeRefundAdvance,
  makeSplitPayment,
} from "./fakes.mjs";

const schema = JSON.parse(await (await import("node:fs/promises")).readFile(
  new URL("../contracts/cli06-pay-fin-ledger.schema.json", import.meta.url),
  "utf8",
));

test("F022–F024, F419–F424, and F106–F109 map every public/internal operation to a stable function ID", () => {
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.$defs.Minor.maximum, Number.MAX_SAFE_INTEGER);
  assert.ok(schema.$defs.OrderPaymentSnapshot);
  const operationMappings = schema.oneOf.map(({ $ref }) => {
    const commandName = $ref.split("/").at(-1);
    const commandSchema = schema.$defs[commandName];
    return [commandSchema.allOf[1].properties.operation.const, commandSchema["x-c26-function-id"]];
  }).sort(([left], [right]) => left.localeCompare(right));
  assert.deepEqual(operationMappings, Object.entries(FinLedgerTraceability).sort(([left], [right]) => left.localeCompare(right)));
  assert.equal(FinLedgerTraceability[FinLedgerOperation.F106_SYNTHETIC_MOVEMENT], "F106");
  assert.equal(FinLedgerTraceability[FinLedgerOperation.F107_COLLECTION_MATCH], "F107");
  assert.equal(FinLedgerTraceability[FinLedgerOperation.F108_SETTLEMENT_ELIGIBILITY_READ], "F108");
  assert.equal(FinLedgerTraceability[FinLedgerOperation.F109_REFUND_STATUS_READ], "F109");
  assert.equal(FinLedgerTraceability[FinLedgerOperation.F109_REFUND_STATUS_ADVANCE], "F109");
  assert.equal(FinLedgerTraceability[PayOperation.F419_PAYMENT_REFERENCE_CREATE], "F419");
  assert.equal(FinLedgerTraceability[PayOperation.F420_PAYMENT_EXECUTE], "F420");
  assert.equal(FinLedgerTraceability[VoucherOperation.F424_VOUCHER_CREATE], "F424");
  assert.deepEqual(
    Object.keys(schema["x-c26-operation-result-contracts"]).sort(),
    Object.values(schema["x-c26-functional-traceability"]).flatMap((group) => Object.values(group).flat()).sort(),
  );
  for (const ref of Object.values(schema["x-c26-operation-result-contracts"])) {
    assert.ok(schema.$defs[ref.split("/").at(-1)], `missing response contract ${ref}`);
  }
});

test("sandbox policy is versioned, closed-loop, synthetic-only, and fails closed if opened", () => {
  const policy = loadCli06SandboxPolicy();
  assert.equal(policy.executionMode, "SYNTHETIC_SANDBOX");
  assert.equal(policy.currencyCode, "TND");
  assert.equal(policy.fractionalDigits, 3);
  assert.equal(policy.voucher.initialStatus, "INACTIVE");
  assert.equal(policy.voucher.allowCashOut, false);
  assert.equal(policy.voucher.allowBalanceTransfer, false);
  assert.equal(policy.paymentReference.businessDurationDecision, "UNRESOLVED");
  assert.equal(policy.journal.formalAccountingPostingsEnabled, false);
  assert.throws(() => validateCli06SandboxPolicy({ ...structuredClone(policy), realMoneyEnabled: true }), /must remain false/);
  assert.throws(() => validateCli06SandboxPolicy({
    ...structuredClone(policy),
    voucher: { ...policy.voucher, allowCashOut: true },
  }), /cannot be cashed out or transferred/);

  const callerOwnedPolicy = loadCli06SandboxPolicy();
  const adapter = createSyntheticFinLedgerAdapter({ policy: callerOwnedPolicy });
  callerOwnedPolicy.refundWorkflow.transitions[RefundStatus.Requested].push(RefundStatus.Settled);
  adapter.seedRefund({ refundId: "refund-policy-immutable" });
  const skipped = adapter.port.advanceRefundStatus(makeRefundAdvance({
    refundId: "refund-policy-immutable",
    nextStatus: RefundStatus.Settled,
    evidenceRef: "evidence-policy-mutation",
  }, { idempotencyKey: "idem-policy-mutation" }));
  assert.equal(skipped.reasonCode, "INVALID_REFUND_STATUS_TRANSITION");
  assert.equal(adapter.getSnapshot().refunds[0].status, RefundStatus.Requested);
});

test("F424 creates INACTIVE, activates ACTIVE, and permanently rejects cash-out and balance transfer", async () => {
  const harness = createHarness();
  const { created, activated } = await createActiveVoucher(harness, {
    voucherId: "voucher-closed-loop",
    faceValueMinor: 84000,
  });
  assert.equal(created.status, "Success");
  assert.equal(created.result.status, "INACTIVE");
  assert.equal(created.result.availableMinor, 0);
  assert.equal(activated.status, "Success");
  assert.equal(activated.result.status, "ACTIVE");
  assert.equal(activated.result.availableMinor, 84000);
  assert.equal(activated.result.realMoneyMoved, false);
  assert.equal(activated.result.accountingEntryCreated, false);

  const before = harness.adapter.getSnapshot();
  const cashOut = await harness.port.cashOutVoucher(makeCommand(VoucherOperation.F424_VOUCHER_CASH_OUT, {
    voucherId: "voucher-closed-loop",
    amountMinor: 1000,
  }, { idempotencyKey: "idem-voucher-cash-out" }));
  const transfer = await harness.port.transferVoucher(makeCommand(VoucherOperation.F424_VOUCHER_TRANSFER, {
    voucherId: "voucher-closed-loop",
    targetVoucherId: "voucher-other",
    amountMinor: 1000,
  }, { idempotencyKey: "idem-voucher-transfer" }));
  assert.equal(cashOut.reasonCode, "VOUCHER_CASH_OUT_PROHIBITED");
  assert.equal(transfer.reasonCode, "VOUCHER_BALANCE_TRANSFER_PROHIBITED");
  assert.equal(cashOut.result.balanceChanged, false);
  assert.equal(transfer.result.realMoneyMoved, false);
  const after = harness.adapter.getSnapshot();
  assert.equal(after.vouchers[0].balanceMinor, before.vouchers[0].balanceMinor);
});

test("F424 activation stages F106 before committing the voucher balance", () => {
  let failMovementId = true;
  const adapter = createSyntheticFinLedgerAdapter({
    idFactory: (kind, index) => {
      if (failMovementId && kind === "synthetic-movement") throw new Error("synthetic F106 ID failure");
      return `${kind}-${index}`;
    },
  });
  const created = adapter.port.createVoucher(makeCommand(VoucherOperation.F424_VOUCHER_CREATE, {
    voucherId: "voucher-atomic-activation",
    faceValueMinor: 9000,
  }, { idempotencyKey: "idem-atomic-voucher-create" }));
  assert.equal(created.status, "Success");

  const activationCommand = makeCommand(VoucherOperation.F424_VOUCHER_ACTIVATE, {
    voucherId: "voucher-atomic-activation",
    activationEvidenceRef: "synthetic-atomic-proof",
  }, { idempotencyKey: "idem-atomic-voucher-activate" });
  assert.throws(() => adapter.port.activateVoucher(activationCommand), /synthetic F106 ID failure/);
  const afterFailure = adapter.getSnapshot();
  assert.equal(afterFailure.vouchers[0].status, VoucherStatus.Inactive);
  assert.equal(afterFailure.vouchers[0].balanceMinor, 0);
  assert.equal(afterFailure.movements.length, 0);
  assert.equal(afterFailure.counters.voucherActivations, 0);
  assert.equal(afterFailure.idempotency.some(({ key }) => key === activationCommand.idempotencyKey), false);

  failMovementId = false;
  const retry = adapter.port.activateVoucher(activationCommand);
  assert.equal(retry.status, "Success");
  assert.equal(adapter.getSnapshot().vouchers[0].balanceMinor, 9000);
  assert.equal(adapter.getSnapshot().movements.length, 1);
});

test("activation F106 references are distinct and stable across idempotent retries", () => {
  const adapter = createSyntheticFinLedgerAdapter();
  const references = [];
  for (const voucherId of ["v-one", "v-two"]) {
    assert.equal(adapter.port.createVoucher(makeCommand(VoucherOperation.F424_VOUCHER_CREATE, {
      voucherId, faceValueMinor: 1000,
    }, { idempotencyKey: `create-${voucherId}` })).status, "Success");
    const command = makeCommand(VoucherOperation.F424_VOUCHER_ACTIVATE, {
      voucherId, activationEvidenceRef: `evidence-${voucherId}`,
    }, { idempotencyKey: `activate-${voucherId}` });
    const first = adapter.port.activateVoucher(command);
    assert.deepEqual(adapter.port.activateVoucher(command), first);
    const snapshot = adapter.getSnapshot();
    const voucher = snapshot.vouchers.find((entry) => entry.voucherId === voucherId);
    const movements = snapshot.movements.filter((entry) => entry.voucherId === voucherId);
    assert.equal(movements.length, 1);
    assert.equal(movements[0].paymentReferenceId, voucher.activationReferenceId);
    references.push(voucher.activationReferenceId);
  }
  assert.notEqual(references[0], references[1]);
});

test("F420 stages F106 and F107 before committing voucher or evidence state", async () => {
  let failMovementId = false;
  const harness = createHarness({
    idFactory: (kind, index) => {
      if (failMovementId && kind === "synthetic-movement") throw new Error("synthetic F106 ID failure");
      return `${kind}-${String(index).padStart(4, "0")}`;
    },
  });
  await createActiveVoucher(harness, { voucherId: "voucher-atomic-payment", faceValueMinor: 20000 });
  const reference = await harness.c26Pay.createPaymentReference(makePaymentReference({ amountMinor: 50000 }, {
    idempotencyKey: "idem-atomic-f419",
  }));
  const supplement = {
    selectionId: "selection-atomic",
    methodCode: "SYNTHETIC_SELECTED_TENDER",
    amountMinor: 30000,
    explicitlySelected: true,
    evidenceRef: "evidence-atomic",
  };
  const paymentKey = "idem-atomic-f420";
  harness.adapter.recordSyntheticSupplementEvidence({
    evidenceRef: supplement.evidenceRef,
    paymentReferenceId: reference.result.referenceId,
    paymentIdempotencyKey: paymentKey,
    selectionId: supplement.selectionId,
    methodCode: supplement.methodCode,
    amountMinor: supplement.amountMinor,
  });
  const command = makeSplitPayment({
    paymentReferenceId: reference.result.referenceId,
    voucherId: "voucher-atomic-payment",
    supplement,
  }, { idempotencyKey: paymentKey });
  const before = harness.adapter.getSnapshot();

  failMovementId = true;
  await assert.rejects(harness.c26Pay.executeSplitPayment(command), /synthetic F106 ID failure/);
  const afterFailure = harness.adapter.getSnapshot();
  assert.equal(afterFailure.vouchers[0].balanceMinor, before.vouchers[0].balanceMinor);
  assert.equal(afterFailure.collectionMatches.length, 0);
  assert.equal(afterFailure.movements.length, before.movements.length);
  assert.equal(afterFailure.supplementEvidence[0].usedByPaymentKey, null);
  assert.equal(afterFailure.paymentAttempts.length, 0);
  assert.equal(harness.port.readPaymentReference(reference.result.referenceId).status, "OPEN");
  assert.equal(afterFailure.idempotency.some(({ key }) => key === paymentKey), false);

  failMovementId = false;
  const retry = await harness.c26Pay.executeSplitPayment(command);
  assert.equal(retry.status, "Success");
  assert.equal(harness.adapter.getSnapshot().collectionMatches.length, 1);
  assert.equal(harness.adapter.getSnapshot().vouchers[0].balanceMinor, 0);
});

test("F109 refund progression permits REQUESTED → VERIFIED → AUTHORIZED → SETTLED or FAILED only", async () => {
  const harness = createHarness();
  harness.adapter.seedRefund({
    refundId: "refund-happy-path",
    sourcePaymentReferenceId: "payment-ref-origin",
    amountMinor: 12000,
  });
  const skipped = await harness.port.advanceRefundStatus(makeRefundAdvance({
    refundId: "refund-happy-path",
    nextStatus: RefundStatus.Authorized,
    evidenceRef: "evidence-skip",
  }, { idempotencyKey: "idem-refund-invalid-transition" }));
  assert.equal(skipped.reasonCode, "INVALID_REFUND_STATUS_TRANSITION");
  assert.equal(harness.adapter.getSnapshot().refunds[0].status, RefundStatus.Requested);

  for (const [index, status] of [RefundStatus.Verified, RefundStatus.Authorized, RefundStatus.Settled].entries()) {
    const advanced = await harness.port.advanceRefundStatus(makeRefundAdvance({
      refundId: "refund-happy-path",
      nextStatus: status,
      evidenceRef: `evidence-refund-${index}`,
    }, { idempotencyKey: `idem-refund-step-${index}` }));
    assert.equal(advanced.status, "Success");
    assert.equal(advanced.result.status, status);
    assert.equal(advanced.result.cashDisbursementEnabled, false);
    assert.equal(advanced.result.realMoneyMoved, false);
  }
  const terminal = await harness.cli06.readRefundStatus(makeCommand("CLI06.F024.refund.status.read", {
    refundId: "refund-happy-path",
  }));
  assert.equal(terminal.status, "Success");
  assert.equal(terminal.result.status, "SETTLED");
  assert.equal(terminal.result.history.length, 4);
  assert.equal(terminal.result.cashDisbursementEnabled, false);

  harness.adapter.seedRefund({ refundId: "refund-failure-path" });
  const failed = await harness.port.advanceRefundStatus(makeRefundAdvance({
    refundId: "refund-failure-path",
    nextStatus: RefundStatus.Failed,
    evidenceRef: "evidence-refund-failed",
  }, { idempotencyKey: "idem-refund-failed" }));
  assert.equal(failed.result.status, "FAILED");
  const terminalFailure = await harness.port.advanceRefundStatus(makeRefundAdvance({
    refundId: "refund-failure-path",
    nextStatus: RefundStatus.Verified,
    evidenceRef: "evidence-after-failure",
  }, { idempotencyKey: "idem-refund-after-failure" }));
  assert.equal(terminalFailure.reasonCode, "INVALID_REFUND_STATUS_TRANSITION");
});

test("F108 reports eligibility as unconfigured and cannot release a settlement while J42 is open", () => {
  const harness = createHarness();
  const outcome = harness.port.readSettlementEligibility(makeCommand(
    FinLedgerOperation.F108_SETTLEMENT_ELIGIBILITY_READ,
    { settlementRefId: "settlement-ref-1" },
  ));
  assert.equal(outcome.status, "Success");
  assert.equal(outcome.result.evaluationStatus, "NOT_CONFIGURED");
  assert.equal(outcome.result.eligible, false);
  assert.equal(outcome.result.releaseAllowed, false);
  assert.equal(outcome.result.reasonCode, "J42_OPEN_POLICY_UNCONFIGURED");
  assert.equal(outcome.result.realMoneyMoved, false);
});
