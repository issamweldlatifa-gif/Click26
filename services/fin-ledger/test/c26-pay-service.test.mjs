import assert from "node:assert/strict";
import { test } from "node:test";
import { createC26PayService } from "../src/c26-pay-service.mjs";
import {
  createHarness,
  DEFAULT_ORDER_SNAPSHOT,
  makeCommand,
  makePaymentReference,
  outcomeFor,
} from "./fakes.mjs";

test("F419 reads Commerce's payment snapshot and does not select an unresolved expiry duration", async () => {
  const harness = createHarness({ signedPrice: true });
  const outcome = await harness.c26Pay.createPaymentReference(makePaymentReference({
    orderId: DEFAULT_ORDER_SNAPSHOT.orderId,
    amountMinor: 18000,
    expiresAt: "2026-12-17T12:15:00.000Z",
  }, { idempotencyKey: "idem-f419-reference" }));

  assert.equal(outcome.status, "Success");
  assert.equal(outcome.result.status, "OPEN");
  assert.equal(outcome.result.amountMinor, 18000);
  assert.equal(outcome.result.orderTotalMinor, 50000);
  assert.equal(outcome.result.expiryPolicy, "CALLER_SUPPLIED");
  assert.equal(outcome.result.businessDurationDecision, "UNRESOLVED");
  assert.equal(outcome.result.realMoneyMoved, false);
  assert.equal(outcome.result.accountingEntryCreated, false);
  assert.equal(harness.orderReads, 1);
  assert.equal(typeof harness.c26Pay.confirmOrder, "undefined");
});

test("C26 Pay unwraps a successful order-port outcome and preserves the caller envelope on read failure", async () => {
  const harness = createHarness({ signedPrice: true });
  const orderPort = {
    async readPaymentSnapshot({ orderId }) {
      const readCommand = makeCommand("COMMERCE.order-payment-snapshot.read", { orderId }, {
        messageId: "message-commerce-snapshot",
        correlationId: "correlation-commerce-snapshot",
        idempotencyKey: "idem-commerce-snapshot",
      });
      return outcomeFor(readCommand, "Success", { result: structuredClone(DEFAULT_ORDER_SNAPSHOT) });
    },
    async recordMatchedPayment() {
      throw new Error("not exercised by this F419-only test");
    },
  };
  const asynchronousLedgerPort = {
    ...harness.port,
    lookupIdempotency: async (command) => harness.port.lookupIdempotency(command),
  };
  const service = createC26PayService({ finLedgerPort: asynchronousLedgerPort, orderPort });
  const command = makePaymentReference({ amountMinor: 25000 }, {
    messageId: "message-f419-wrapped-order",
    correlationId: "correlation-f419-wrapped-order",
    idempotencyKey: "idem-f419-wrapped-order",
  });
  const outcome = await service.createPaymentReference(command);
  assert.equal(outcome.status, "Success");
  assert.equal(outcome.commandMessageId, command.messageId);
  assert.ok(outcome.result.referenceId);
  assert.equal(harness.adapter.getSnapshot().paymentReferences.length, 1);

  const unknownOrderPort = {
    async readPaymentSnapshot({ orderId }) {
      const readCommand = makeCommand("COMMERCE.order-payment-snapshot.read", { orderId }, {
        messageId: "message-commerce-unknown",
        correlationId: "correlation-commerce-unknown",
        idempotencyKey: "idem-commerce-unknown",
      });
      return outcomeFor(readCommand, "Unknown", { reasonCode: "COMMERCE_SNAPSHOT_UNKNOWN" });
    },
    async recordMatchedPayment() {
      throw new Error("not exercised by this F419-only test");
    },
  };
  const unknownService = createC26PayService({ finLedgerPort: harness.port, orderPort: unknownOrderPort });
  const unknownCommand = makePaymentReference({ amountMinor: 10000 }, {
    messageId: "message-f419-order-unknown",
    correlationId: "correlation-f419-order-unknown",
    idempotencyKey: "idem-f419-order-unknown",
  });
  const unknown = await unknownService.createPaymentReference(unknownCommand);
  assert.equal(unknown.status, "Unknown");
  assert.equal(unknown.commandMessageId, unknownCommand.messageId);
  assert.equal(unknown.correlationId, unknownCommand.correlationId);
  assert.equal(unknown.reasonCode, "COMMERCE_SNAPSHOT_UNKNOWN");
  assert.equal(harness.adapter.getSnapshot().paymentReferences.length, 1);
});

test("F419 rejects a missing order instead of minting a detached payment reference", async () => {
  const harness = createHarness({ orderSnapshot: null });
  const outcome = await harness.c26Pay.createPaymentReference(makePaymentReference({
    orderId: "order-not-found",
    amountMinor: 1000,
  }, { idempotencyKey: "idem-f419-missing-order" }));
  assert.equal(outcome.status, "Rejected");
  assert.equal(outcome.reasonCode, "ORDER_NOT_FOUND");
  assert.equal(harness.adapter.getSnapshot().paymentReferences.length, 0);
});
