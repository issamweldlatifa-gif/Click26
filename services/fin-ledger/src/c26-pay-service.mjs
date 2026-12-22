import {
  OutcomeStatus,
  makeOutcome,
  validateCommandEnvelope,
  validateOutcome,
} from "../../../packages/api-contracts/index.mjs";
import { PayOperation } from "./operations.mjs";

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value, allowed) {
  if (!isRecord(value)) return false;
  const keys = new Set(allowed);
  return Object.keys(value).every((key) => keys.has(key));
}

function opaqueId(value) {
  return typeof value === "string" && value.length > 0 && value.trim() === value && !/\s/.test(value);
}

function positiveMinor(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function nonNegativeMinor(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

const OUTCOME_STATUSES = new Set(Object.values(OutcomeStatus));

function rejected(command, reasonCode, result = {}) {
  return makeOutcome(command, OutcomeStatus.Rejected, { reasonCode, result });
}

function unknown(command, reasonCode, result = {}) {
  return makeOutcome(command, OutcomeStatus.Unknown, { reasonCode, result });
}

function validatePayload(command, operation, required, optional = []) {
  validateCommandEnvelope(command);
  if (command.operation !== operation) throw new TypeError(`Expected operation ${operation}; received ${command.operation}`);
  if (!hasOnlyKeys(command.payload, [...required, ...optional])) return false;
  return required.every((field) => Object.hasOwn(command.payload, field));
}

function validateSupplement(supplement) {
  if (!isRecord(supplement) || !hasOnlyKeys(supplement, [
    "selectionId",
    "methodCode",
    "amountMinor",
    "explicitlySelected",
    "evidenceRef",
  ])) return false;
  return opaqueId(supplement.selectionId) &&
    opaqueId(supplement.methodCode) &&
    positiveMinor(supplement.amountMinor) &&
    supplement.explicitlySelected === true &&
    opaqueId(supplement.evidenceRef);
}

export function createC26PayService({ finLedgerPort, orderPort }) {
  if (!finLedgerPort || typeof finLedgerPort.createPaymentReference !== "function" ||
      typeof finLedgerPort.executeSplitPayment !== "function" ||
      typeof finLedgerPort.reconcileSplitPayment !== "function" ||
      typeof finLedgerPort.markPaymentReconciliationRequired !== "function" ||
      typeof finLedgerPort.acknowledgeCommercePaymentMatch !== "function" ||
      typeof finLedgerPort.lookupIdempotency !== "function") {
    throw new TypeError("C26 Pay requires the isolated fin-ledger port and idempotency lookup");
  }
  if (!orderPort || typeof orderPort.readPaymentSnapshot !== "function" ||
      typeof orderPort.recordMatchedPayment !== "function") {
    throw new TypeError("C26 Pay requires Commerce payment snapshot and match-recording ports");
  }

  async function getOrderSnapshot(command, orderId) {
    let response;
    try {
      response = await orderPort.readPaymentSnapshot({ orderId, refs: structuredClone(command.refs) });
    } catch {
      return {
        outcome: unknown(command, "ORDER_SNAPSHOT_READ_UNKNOWN", {
          orderId,
          mutationApplied: false,
          orderConfirmationAllowed: false,
        }),
      };
    }
    if (response === null || response === undefined) {
      return { outcome: rejected(command, "ORDER_NOT_FOUND", { orderId }) };
    }
    if (isRecord(response) && OUTCOME_STATUSES.has(response.status)) {
      try {
        validateOutcome(response);
      } catch {
        return {
          outcome: unknown(command, "ORDER_SNAPSHOT_RESPONSE_INVALID", {
            orderId,
            mutationApplied: false,
            orderConfirmationAllowed: false,
          }),
        };
      }
      if (response.status === OutcomeStatus.Success) {
        if (!isRecord(response.result)) {
          return {
            outcome: unknown(command, "ORDER_SNAPSHOT_RESPONSE_INVALID", {
              orderId,
              mutationApplied: false,
              orderConfirmationAllowed: false,
            }),
          };
        }
        return { snapshot: response.result };
      }
      const options = { refs: command.refs };
      if (response.reasonCode !== undefined) options.reasonCode = response.reasonCode;
      if (response.result !== undefined) options.result = response.result;
      return { outcome: makeOutcome(command, response.status, options) };
    }
    return { snapshot: response };
  }

  function deferPaymentForReconciliation(paymentReferenceId, paymentIdempotencyKey) {
    try {
      return finLedgerPort.markPaymentReconciliationRequired({ paymentReferenceId, paymentIdempotencyKey }) === true;
    } catch {
      return false;
    }
  }

  async function applyCommercePaymentMatch(command, finOutcome, targetPaymentIdempotencyKey) {
    const match = finOutcome?.result;
    const orderId = command.payload.orderId ?? match?.orderId;
    const paymentReferenceId = match?.paymentReferenceId;
    const paymentIdempotencyKey = targetPaymentIdempotencyKey ??
      match?.paymentIdempotencyKey ?? match?.targetIdempotencyKey;
    const paymentRevision = match?.paymentRevision;
    const paidToDateMinor = match?.paidToDateMinor;
    const amountDueMinor = match?.amountDueMinorBefore ?? match?.amountDueMinor;
    const amountMinor = match?.selectedAmountMinor ?? match?.amountMinor;
    if (
      !isRecord(match) ||
      !opaqueId(orderId) ||
      !opaqueId(paymentReferenceId) ||
      !opaqueId(paymentIdempotencyKey) ||
      !opaqueId(paymentRevision) ||
      match.syntheticOnly !== true ||
      match.realMoneyMoved !== false ||
      match.currencyCode !== "TND" ||
      !nonNegativeMinor(paidToDateMinor) ||
      !nonNegativeMinor(amountDueMinor) ||
      !positiveMinor(amountMinor) ||
      amountMinor > amountDueMinor ||
      !Number.isSafeInteger(paidToDateMinor + amountMinor)
    ) {
      return unknown(command, "FIN_PAYMENT_MATCH_UNVERIFIED", {
        paymentStatus: "UNKNOWN",
        orderConfirmationAllowed: false,
        reconciliationRequired: true,
        mutationApplied: true,
      });
    }

    const input = {
      orderId,
      paymentReferenceId,
      paymentIdempotencyKey,
      paymentRevision,
      currencyCode: match.currencyCode,
      syntheticOnly: true,
      paidToDateMinor,
      amountDueMinor,
      amountMinor,
    };
    let response;
    try {
      response = await orderPort.recordMatchedPayment(structuredClone(input));
    } catch {
      const reconciliationHoldApplied = deferPaymentForReconciliation(paymentReferenceId, paymentIdempotencyKey);
      return unknown(command, "COMMERCE_PAYMENT_MATCH_UNKNOWN", {
        ...match,
        orderId,
        paymentStatus: "UNKNOWN",
        orderConfirmationAllowed: false,
        reconciliationRequired: true,
        mutationApplied: true,
        reconciliationHoldApplied,
        nextAction: "RECONCILE_SAME_REFERENCE_AND_KEY",
      });
    }

    const expectedPaidToDateMinor = paidToDateMinor + amountMinor;
    const expectedAmountDueMinor = amountDueMinor - amountMinor;
    const verified = isRecord(response) &&
      response.status === "MATCHED" &&
      response.orderId === orderId &&
      response.paymentReferenceId === paymentReferenceId &&
      response.paymentIdempotencyKey === paymentIdempotencyKey &&
      response.currencyCode === match.currencyCode &&
      response.syntheticOnly === true &&
      response.accountingEntryCreated === false &&
      response.realMoneyMoved === false &&
      response.paymentRevisionBefore === paymentRevision &&
      opaqueId(response.paymentRevisionAfter) &&
      response.paymentRevisionAfter !== paymentRevision &&
      response.amountMinor === amountMinor &&
      response.paidToDateMinor === expectedPaidToDateMinor &&
      response.amountDueMinor === expectedAmountDueMinor;
    if (!verified) {
      const conflictCode = isRecord(response) && typeof response.reasonCode === "string"
        ? response.reasonCode
        : "COMMERCE_MATCH_RESULT_UNVERIFIED";
      const reconciliationHoldApplied = deferPaymentForReconciliation(paymentReferenceId, paymentIdempotencyKey);
      return unknown(command, "COMMERCE_PAYMENT_MATCH_UNKNOWN", {
        ...match,
        orderId,
        paymentStatus: "UNKNOWN",
        orderConfirmationAllowed: false,
        reconciliationRequired: true,
        mutationApplied: true,
        reconciliationHoldApplied,
        commerceReasonCode: conflictCode,
        nextAction: "RECONCILE_SAME_REFERENCE_AND_KEY",
      });
    }

    let acknowledged = false;
    try {
      acknowledged = await finLedgerPort.acknowledgeCommercePaymentMatch({
        paymentReferenceId,
        paymentIdempotencyKey,
      }) === true;
    } catch {
      acknowledged = false;
    }
    if (!acknowledged) {
      const reconciliationHoldApplied = deferPaymentForReconciliation(paymentReferenceId, paymentIdempotencyKey);
      return unknown(command, "FIN_PAYMENT_MATCH_ACK_UNKNOWN", {
        ...match,
        orderId,
        paymentStatus: "UNKNOWN",
        orderConfirmationAllowed: false,
        reconciliationRequired: true,
        mutationApplied: true,
        reconciliationHoldApplied,
        nextAction: "RECONCILE_SAME_REFERENCE_AND_KEY",
      });
    }

    return makeOutcome(command, OutcomeStatus.Success, {
      refs: finOutcome.refs ?? command.refs,
      result: {
        ...match,
        orderConfirmationAllowed: true,
        reconciliationRequired: false,
        commercePaymentMatch: {
          paymentReferenceId,
          paymentRevision: response.paymentRevisionAfter,
          paidToDateMinor: response.paidToDateMinor,
          amountDueMinor: response.amountDueMinor,
        },
      },
    });
  }

  async function createPaymentReference(command) {
    const valid = validatePayload(command, PayOperation.F419_PAYMENT_REFERENCE_CREATE, [
      "orderId",
      "amountMinor",
      "expiresAt",
    ]);
    if (!valid || !opaqueId(command.payload.orderId) || !positiveMinor(command.payload.amountMinor) ||
        typeof command.payload.expiresAt !== "string") {
      return rejected(command, "INVALID_REQUEST");
    }
    const replay = await finLedgerPort.lookupIdempotency(command);
    if (replay) return replay;
    const orderRead = await getOrderSnapshot(command, command.payload.orderId);
    if (orderRead.outcome) return orderRead.outcome;
    return finLedgerPort.createPaymentReference(command, orderRead.snapshot);
  }

  async function executeSplitPayment(command) {
    const valid = validatePayload(command, PayOperation.F420_PAYMENT_EXECUTE, [
      "paymentReferenceId",
      "orderId",
    ], ["voucherId", "supplement"]);
    if (
      !valid ||
      !opaqueId(command.payload.paymentReferenceId) ||
      !opaqueId(command.payload.orderId) ||
      (command.payload.voucherId !== undefined && !opaqueId(command.payload.voucherId)) ||
      (command.payload.supplement !== undefined && !validateSupplement(command.payload.supplement))
    ) return rejected(command, "INVALID_REQUEST");

    const replay = await finLedgerPort.lookupIdempotency(command);
    if (replay) {
      if (replay.status === OutcomeStatus.Success && replay.result?.paymentStatus === "MATCHED") {
        return applyCommercePaymentMatch(command, replay, command.idempotencyKey);
      }
      return replay;
    }
    const orderRead = await getOrderSnapshot(command, command.payload.orderId);
    if (orderRead.outcome) return orderRead.outcome;
    const paymentOutcome = await finLedgerPort.executeSplitPayment(command, orderRead.snapshot);
    if (paymentOutcome?.status === OutcomeStatus.Success && paymentOutcome.result?.paymentStatus === "MATCHED") {
      return applyCommercePaymentMatch(command, paymentOutcome, command.idempotencyKey);
    }
    return paymentOutcome;
  }

  async function reconcileSplitPayment(command) {
    const valid = validatePayload(command, PayOperation.F420_PAYMENT_RECONCILE, [
      "paymentReferenceId",
      "targetIdempotencyKey",
    ]);
    if (!valid || !opaqueId(command.payload.paymentReferenceId) || !opaqueId(command.payload.targetIdempotencyKey)) {
      return rejected(command, "INVALID_REQUEST");
    }
    const reconciliation = await finLedgerPort.reconcileSplitPayment(command);
    if (reconciliation?.status === OutcomeStatus.Success && reconciliation.result?.paymentStatus === "MATCHED") {
      return applyCommercePaymentMatch(command, reconciliation, command.payload.targetIdempotencyKey);
    }
    return reconciliation;
  }

  return Object.freeze({
    createPaymentReference,
    executeSplitPayment,
    reconcileSplitPayment,
  });
}
