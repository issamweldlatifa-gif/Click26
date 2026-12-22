import {
  OutcomeStatus,
  makeOutcome,
  validateCommandEnvelope,
} from "../../../packages/api-contracts/index.mjs";
import { Cli06Operation } from "./operations.mjs";

const REFUND_STATUS_LABELS_AR = Object.freeze({
  REQUESTED: "مطلوب",
  VERIFIED: "تمّ التحقق",
  AUTHORIZED: "مخوّل للمراجعة النهائية",
  SETTLED: "مغلق في المحاكاة فقط",
  FAILED: "فشل",
});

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

function formatTnd(amountMinor) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) return null;
  const whole = Math.floor(amountMinor / 1000);
  const millimes = String(amountMinor % 1000).padStart(3, "0");
  return `${whole}.${millimes} TND`;
}

function rejected(command, reasonCode) {
  return makeOutcome(command, OutcomeStatus.Rejected, { reasonCode });
}

function validateCommand(command, operation, requiredKeys, optionalKeys = []) {
  validateCommandEnvelope(command);
  if (command.operation !== operation) throw new TypeError(`Expected operation ${operation}; received ${command.operation}`);
  if (!hasOnlyKeys(command.payload, [...requiredKeys, ...optionalKeys])) return false;
  return requiredKeys.every((key) => Object.hasOwn(command.payload, key));
}

function formatSuccess(command, outcome, result) {
  return makeOutcome(command, OutcomeStatus.Success, {
    refs: outcome.refs,
    result,
  });
}

export function createCli06Service({ finLedgerPort }) {
  if (!finLedgerPort || typeof finLedgerPort.readBalance !== "function" ||
      typeof finLedgerPort.requestTopUp !== "function" ||
      typeof finLedgerPort.readRefundStatus !== "function") {
    throw new TypeError("CLI06 requires read-balance, request-intent, and refund-status ports");
  }

  async function readBalance(command) {
    const valid = validateCommand(command, Cli06Operation.F022_BALANCE_READ, ["voucherId"]);
    if (!valid || !opaqueId(command.payload.voucherId)) return rejected(command, "INVALID_REQUEST");
    const outcome = await finLedgerPort.readBalance(command);
    if (outcome.status !== OutcomeStatus.Success) return outcome;
    const result = outcome.result;
    if (!isRecord(result) || result.currencyCode !== "TND" || !Number.isSafeInteger(result.availableMinor) || result.availableMinor < 0) {
      return rejected(command, "BALANCE_READ_UNVERIFIED");
    }
    return formatSuccess(command, outcome, {
      voucherId: result.voucherId,
      voucherStatus: result.voucherStatus,
      currencyCode: result.currencyCode,
      availableMinor: result.availableMinor,
      availableAmountText: formatTnd(result.availableMinor),
      balanceScope: "CLICK26_ONLY",
      balanceSubject: "VOUCHER_ONLY",
      generalWalletIncluded: false,
      realMoneyMoved: false,
      sourceFunctionId: result.sourceFunctionId,
    });
  }

  async function requestTopUp(command) {
    const valid = validateCommand(command, Cli06Operation.F023_TOP_UP_REQUEST, ["voucherId", "requestedAmountMinor"]);
    if (!valid || !opaqueId(command.payload.voucherId) || !positiveMinor(command.payload.requestedAmountMinor)) {
      return rejected(command, "INVALID_REQUEST");
    }
    const outcome = await finLedgerPort.requestTopUp(command);
    if (outcome.status !== OutcomeStatus.Success) return outcome;
    const result = outcome.result;
    if (!isRecord(result) || !opaqueId(result.intentId) || result.creditedMinor !== 0) {
      return rejected(command, "TOP_UP_INTENT_UNVERIFIED");
    }
    return formatSuccess(command, outcome, {
      ...result,
      requestedAmountText: formatTnd(result.requestedAmountMinor),
      creditedAmountText: formatTnd(result.creditedMinor),
      intentOnly: true,
      realMoneyMoved: false,
    });
  }

  async function readRefundStatus(command) {
    const valid = validateCommand(command, Cli06Operation.F024_REFUND_STATUS_READ, ["refundId"]);
    if (!valid || !opaqueId(command.payload.refundId)) return rejected(command, "INVALID_REQUEST");
    const outcome = await finLedgerPort.readRefundStatus(command);
    if (outcome.status !== OutcomeStatus.Success) return outcome;
    const result = outcome.result;
    if (!isRecord(result) || !Object.hasOwn(REFUND_STATUS_LABELS_AR, result.status)) {
      return rejected(command, "REFUND_STATUS_UNVERIFIED");
    }
    return formatSuccess(command, outcome, {
      ...result,
      statusLabelAr: REFUND_STATUS_LABELS_AR[result.status],
      cashDisbursementEnabled: false,
      realMoneyMoved: false,
    });
  }

  // CLI06 intentionally has no journal-writing, balance-setting, or payment-execution method.
  return Object.freeze({ readBalance, requestTopUp, readRefundStatus });
}
