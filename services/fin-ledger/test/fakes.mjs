import { makeOutcome, OutcomeStatus } from "../../../packages/api-contracts/index.mjs";
import { createCli06Service } from "../src/cli06-service.mjs";
import { createC26PayService } from "../src/c26-pay-service.mjs";
import {
  Cli06Operation,
  FinLedgerOperation,
  PayOperation,
  VoucherOperation,
} from "../src/operations.mjs";
import { createSyntheticFinLedgerAdapter } from "../src/synthetic-adapter.mjs";

export const TEST_TIME = "2026-12-17T12:00:00.000Z";
export const DEFAULT_ORDER_SNAPSHOT = Object.freeze({
  orderId: "order-1",
  orderRevision: "order-rev-1",
  paymentRevision: "payment-rev-1",
  priceRevision: "price-rev-1",
  planRevision: "plan-rev-1",
  currencyCode: "TND",
  totalMinor: 50000,
  paidToDateMinor: 0,
  amountDueMinor: 50000,
  parcels: [
    { parcelId: "parcel-1", packageRevision: "package-rev-1", amountMinor: 50000 },
  ],
});

export function makeCommand(operation, payload, options = {}) {
  const safeOperation = operation.replaceAll(".", "-");
  const command = {
    contractVersion: "1",
    messageId: options.messageId ?? `message-${safeOperation}`,
    correlationId: options.correlationId ?? "correlation-cli06-test-1",
    idempotencyKey: options.idempotencyKey ?? `idem-${safeOperation}`,
    operation,
    refs: structuredClone(options.refs ?? {}),
    payload: structuredClone(payload),
  };
  if (options.causationId) command.causationId = options.causationId;
  return command;
}

export function createHarness({
  orderSnapshot = DEFAULT_ORDER_SNAPSHOT,
  now = () => new Date(TEST_TIME),
  unknownAfterCommitKeys = [],
  supplementReadThrows = false,
  idFactory = (kind, index) => `${kind}-${String(index).padStart(4, "0")}`,
} = {}) {
  let currentOrderSnapshot = structuredClone(orderSnapshot);
  let orderReads = 0;
  let paymentRevisionSequence = 0;
  const paymentMatchRecords = new Map();
  const adapter = createSyntheticFinLedgerAdapter({
    now,
    unknownAfterCommitKeys,
    idFactory,
  });
  const orderPort = {
    async readPaymentSnapshot({ orderId }) {
      orderReads += 1;
      if (supplementReadThrows) throw new Error("synthetic order read interruption");
      if (!currentOrderSnapshot || currentOrderSnapshot.orderId !== orderId) return null;
      return structuredClone(currentOrderSnapshot);
    },
    async recordMatchedPayment(input) {
      const prior = paymentMatchRecords.get(input.paymentReferenceId);
      if (prior) {
        if (JSON.stringify(prior.input) !== JSON.stringify(input)) {
          return { status: "REJECTED", reasonCode: "PAYMENT_REFERENCE_ALREADY_RECORDED" };
        }
        return structuredClone(prior.result);
      }
      if (!currentOrderSnapshot || currentOrderSnapshot.orderId !== input.orderId) {
        return { status: "REJECTED", reasonCode: "ORDER_NOT_FOUND" };
      }
      if (
        currentOrderSnapshot.paymentRevision !== input.paymentRevision ||
        currentOrderSnapshot.currencyCode !== input.currencyCode ||
        currentOrderSnapshot.paidToDateMinor !== input.paidToDateMinor ||
        currentOrderSnapshot.amountDueMinor !== input.amountDueMinor
      ) return { status: "REJECTED", reasonCode: "PAYMENT_REVISION_CONFLICT" };
      if (input.amountMinor > currentOrderSnapshot.amountDueMinor) {
        return { status: "REJECTED", reasonCode: "PAYMENT_AMOUNT_EXCEEDS_DUE" };
      }
      const paidToDateMinor = currentOrderSnapshot.paidToDateMinor + input.amountMinor;
      const amountDueMinor = currentOrderSnapshot.amountDueMinor - input.amountMinor;
      paymentRevisionSequence += 1;
      const paymentRevisionAfter = `${currentOrderSnapshot.paymentRevision}-next-${paymentRevisionSequence}`;
      const result = {
        status: "MATCHED",
        orderId: input.orderId,
        paymentReferenceId: input.paymentReferenceId,
        paymentIdempotencyKey: input.paymentIdempotencyKey,
        paymentRevisionBefore: input.paymentRevision,
        paymentRevisionAfter,
        amountMinor: input.amountMinor,
        currencyCode: currentOrderSnapshot.currencyCode,
        syntheticOnly: true,
        accountingEntryCreated: false,
        realMoneyMoved: false,
        paidToDateMinor,
        amountDueMinor,
      };
      currentOrderSnapshot = {
        ...currentOrderSnapshot,
        paymentRevision: paymentRevisionAfter,
        paidToDateMinor,
        amountDueMinor,
      };
      paymentMatchRecords.set(input.paymentReferenceId, { input: structuredClone(input), result: structuredClone(result) });
      return structuredClone(result);
    },
  };
  const cli06 = createCli06Service({ finLedgerPort: adapter.port });
  const c26Pay = createC26PayService({ finLedgerPort: adapter.port, orderPort });

  return {
    adapter,
    port: adapter.port,
    cli06,
    c26Pay,
    orderPort,
    get orderReads() { return orderReads; },
    get orderSnapshot() { return structuredClone(currentOrderSnapshot); },
    setOrderSnapshot(nextSnapshot) { currentOrderSnapshot = structuredClone(nextSnapshot); },
  };
}

export async function createActiveVoucher(harness, {
  voucherId = "voucher-1",
  faceValueMinor = 100000,
  createKey = `idem-create-${voucherId}`,
  activateKey = `idem-activate-${voucherId}`,
} = {}) {
  const created = await harness.port.createVoucher(makeCommand(VoucherOperation.F424_VOUCHER_CREATE, {
    voucherId,
    faceValueMinor,
  }, { idempotencyKey: createKey }));
  if (created.status !== OutcomeStatus.Success) return { created, activated: null };
  const activated = await harness.port.activateVoucher(makeCommand(VoucherOperation.F424_VOUCHER_ACTIVATE, {
    voucherId,
    activationEvidenceRef: `synthetic-activation-${voucherId}`,
  }, { idempotencyKey: activateKey }));
  return { created, activated };
}

export function makeBalanceRead(voucherId, options = {}) {
  return makeCommand(Cli06Operation.F022_BALANCE_READ, { voucherId }, options);
}

export function makeTopUpRequest(voucherId, requestedAmountMinor, options = {}) {
  return makeCommand(Cli06Operation.F023_TOP_UP_REQUEST, { voucherId, requestedAmountMinor }, options);
}

export function makeRefundRead(refundId, options = {}) {
  return makeCommand(Cli06Operation.F024_REFUND_STATUS_READ, { refundId }, options);
}

export function makePaymentReference({
  orderId = DEFAULT_ORDER_SNAPSHOT.orderId,
  amountMinor = DEFAULT_ORDER_SNAPSHOT.totalMinor,
  expiresAt = "2026-12-17T12:05:00.000Z",
} = {}, options = {}) {
  return makeCommand(PayOperation.F419_PAYMENT_REFERENCE_CREATE, {
    orderId,
    amountMinor,
    expiresAt,
  }, options);
}

export function makeSplitPayment({
  paymentReferenceId,
  orderId = DEFAULT_ORDER_SNAPSHOT.orderId,
  voucherId,
  supplement,
} = {}, options = {}) {
  const payload = { paymentReferenceId, orderId };
  if (voucherId !== undefined) payload.voucherId = voucherId;
  if (supplement !== undefined) payload.supplement = structuredClone(supplement);
  return makeCommand(PayOperation.F420_PAYMENT_EXECUTE, payload, options);
}

export function makePaymentReconcile({ paymentReferenceId, targetIdempotencyKey }, options = {}) {
  return makeCommand(PayOperation.F420_PAYMENT_RECONCILE, {
    paymentReferenceId,
    targetIdempotencyKey,
  }, options);
}

export function makeRefundAdvance({ refundId, nextStatus, evidenceRef }, options = {}) {
  return makeCommand(FinLedgerOperation.F109_REFUND_STATUS_ADVANCE, {
    refundId,
    nextStatus,
    evidenceRef,
  }, options);
}

export function outcomeFor(command, status, options = {}) {
  return makeOutcome(command, status, options);
}
