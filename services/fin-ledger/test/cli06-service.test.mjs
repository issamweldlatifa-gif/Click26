import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createActiveVoucher,
  createHarness,
  makeBalanceRead,
  makeRefundRead,
  makeTopUpRequest,
} from "./fakes.mjs";
import { RefundStatus } from "../src/operations.mjs";

test("CLI06 F022 formats only the voucher balance and never reads a general wallet or writes a balance", async () => {
  const harness = createHarness();
  await createActiveVoucher(harness, { voucherId: "voucher-read-only", faceValueMinor: 100123 });
  const before = harness.adapter.getSnapshot();
  const outcome = await harness.cli06.readBalance(makeBalanceRead("voucher-read-only"));
  const after = harness.adapter.getSnapshot();

  assert.equal(outcome.status, "Success");
  assert.equal(outcome.result.availableMinor, 100123);
  assert.equal(outcome.result.availableAmountText, "100.123 TND");
  assert.equal(outcome.result.balanceScope, "CLICK26_ONLY");
  assert.equal(outcome.result.balanceSubject, "VOUCHER_ONLY");
  assert.equal(outcome.result.generalWalletIncluded, false);
  // F424 is outside this scope: neither the port nor CLI06 may name it as a source.
  const direct = await harness.port.readBalance(makeBalanceRead("voucher-read-only"));
  for (const answer of [outcome, direct]) assert.equal(JSON.stringify(answer).includes("F424"), false);
  assert.equal(outcome.result.realMoneyMoved, false);
  assert.equal(after.vouchers[0].balanceMinor, before.vouchers[0].balanceMinor);
  assert.deepEqual(Object.keys(harness.cli06).sort(), ["readBalance", "readRefundStatus", "requestTopUp"]);
});

test("CLI06 F023 creates a top-up intent without crediting or combining balances", async () => {
  const harness = createHarness();
  await createActiveVoucher(harness, { voucherId: "voucher-top-up", faceValueMinor: 30000 });
  const before = harness.adapter.getSnapshot();
  const command = makeTopUpRequest("voucher-top-up", 15000, { idempotencyKey: "idem-topup-one" });
  const first = await harness.cli06.requestTopUp(command);
  const replay = await harness.cli06.requestTopUp({ ...command, messageId: "message-topup-replay" });
  const after = harness.adapter.getSnapshot();

  assert.equal(first.status, "Success");
  assert.equal(first.result.status, "REQUESTED");
  assert.equal(first.result.creditedMinor, 0);
  assert.equal(first.result.creditedAmountText, "0.000 TND");
  assert.equal(first.result.requestedAmountText, "15.000 TND");
  assert.equal(first.result.intentOnly, true);
  assert.equal(first.result.realMoneyMoved, false);
  assert.equal(replay.result.intentId, first.result.intentId);
  assert.equal(after.topUpIntents.length, 1);
  assert.equal(after.vouchers[0].balanceMinor, before.vouchers[0].balanceMinor);
  assert.equal(after.movements.length, before.movements.length);
});

test("CLI06 F024 is a status read over the F109 refund source of truth", async () => {
  const harness = createHarness();
  harness.adapter.seedRefund({ refundId: "refund-cli06", amountMinor: 8000 });
  const initial = await harness.cli06.readRefundStatus(makeRefundRead("refund-cli06"));
  assert.equal(initial.result.status, RefundStatus.Requested);
  assert.equal(initial.result.statusLabelAr, "مطلوب");

  const advanced = await harness.port.advanceRefundStatus({
    contractVersion: "1",
    messageId: "message-f109-verified",
    correlationId: "correlation-refund",
    idempotencyKey: "idem-f109-verified",
    operation: "HQ03.F109.refund-status.advance",
    refs: {},
    payload: { refundId: "refund-cli06", nextStatus: RefundStatus.Verified, evidenceRef: "proof-verified" },
  });
  assert.equal(advanced.status, "Success");
  const next = await harness.cli06.readRefundStatus(makeRefundRead("refund-cli06", {
    messageId: "message-f024-second-read",
    idempotencyKey: "idem-f024-second-read",
  }));
  assert.equal(next.result.status, RefundStatus.Verified);
  assert.equal(next.result.statusFunctionId, "F109");
  assert.equal(next.result.cashDisbursementEnabled, false);
  assert.equal(next.result.realMoneyMoved, false);
});
