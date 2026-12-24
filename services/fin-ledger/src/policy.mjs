import { readFileSync } from "node:fs";
import { RefundStatus, VoucherStatus } from "./operations.mjs";

const refundStatuses = new Set(Object.values(RefundStatus));
const expectedTransitions = Object.freeze({
  [RefundStatus.Requested]: [RefundStatus.Verified, RefundStatus.Failed],
  [RefundStatus.Verified]: [RefundStatus.Authorized, RefundStatus.Failed],
  [RefundStatus.Authorized]: [RefundStatus.Settled, RefundStatus.Failed],
  [RefundStatus.Settled]: [],
  [RefundStatus.Failed]: [],
});

function assertRecord(value, path) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
}

function assertOnlyKeys(value, allowed, path) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new TypeError(`${path}.${key} is not part of the CLI06 sandbox policy`);
  }
}

function assertSameArray(actual, expected, path) {
  if (!Array.isArray(actual) || actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
    throw new TypeError(`${path} must be [${expected.join(", ")}]`);
  }
}

export function validateCli06SandboxPolicy(policy) {
  assertRecord(policy, "policy");
  assertOnlyKeys(policy, new Set([
    "policyVersion",
    "executionMode",
    "currencyCode",
    "fractionalDigits",
    "realMoneyEnabled",
    "externalProvidersEnabled",
    "automatedSettlementEnabled",
    "topUp",
    "paymentReference",
    "voucher",
    "splitPayment",
    "refundWorkflow",
    "journal",
  ]), "policy");

  if (policy.policyVersion !== "cli06-sandbox-v1" || policy.executionMode !== "SYNTHETIC_SANDBOX") {
    throw new TypeError("CLI06 must remain on the versioned synthetic sandbox policy");
  }
  if (policy.currencyCode !== "TND" || policy.fractionalDigits !== 3) {
    throw new TypeError("CLI06 sandbox amounts must use integer millimes in TND");
  }
  for (const field of ["realMoneyEnabled", "externalProvidersEnabled", "automatedSettlementEnabled"]) {
    if (policy[field] !== false) throw new TypeError(`policy.${field} must remain false while J42 is open`);
  }

  assertRecord(policy.topUp, "policy.topUp");
  assertOnlyKeys(policy.topUp, new Set(["createsIntentOnly", "autoCreditBalance"]), "policy.topUp");
  if (policy.topUp.createsIntentOnly !== true || policy.topUp.autoCreditBalance !== false) {
    throw new TypeError("top-up may create an intent only; it must never credit a balance automatically");
  }

  assertRecord(policy.paymentReference, "policy.paymentReference");
  assertOnlyKeys(policy.paymentReference, new Set([
    "expiryPolicy",
    "businessDurationDecision",
    "invalidateOnOrderSnapshotChange",
  ]), "policy.paymentReference");
  if (
    policy.paymentReference.expiryPolicy !== "CALLER_SUPPLIED" ||
    policy.paymentReference.businessDurationDecision !== "UNRESOLVED" ||
    policy.paymentReference.invalidateOnOrderSnapshotChange !== true
  ) {
    throw new TypeError("F419 expiry is injected without choosing the unresolved business duration; order changes must invalidate the reference");
  }

  assertRecord(policy.voucher, "policy.voucher");
  assertOnlyKeys(policy.voucher, new Set([
    "initialStatus",
    "activationRequiresSyntheticEvidence",
    "allowPartialRedemption",
    "retainSurplusOnSameVoucher",
    "allowCashOut",
    "allowBalanceTransfer",
    "scope",
  ]), "policy.voucher");
  if (policy.voucher.initialStatus !== VoucherStatus.Inactive) throw new TypeError("new vouchers must start INACTIVE");
  if (policy.voucher.activationRequiresSyntheticEvidence !== true) throw new TypeError("voucher activation must require sandbox evidence");
  if (policy.voucher.allowPartialRedemption !== true || policy.voucher.retainSurplusOnSameVoucher !== true) {
    throw new TypeError("partial redemption must retain any surplus on the same voucher");
  }
  if (policy.voucher.allowCashOut !== false || policy.voucher.allowBalanceTransfer !== false) {
    throw new TypeError("Voucher C26 cannot be cashed out or transferred");
  }
  if (policy.voucher.scope !== "CLICK26_ONLY") throw new TypeError("Voucher C26 must remain closed-loop inside Click26");

  assertRecord(policy.splitPayment, "policy.splitPayment");
  assertOnlyKeys(policy.splitPayment, new Set([
    "requireExplicitSupplementSelection",
    "requireExactMatch",
    "automaticFallback",
    "unknownRequiresReconciliation",
  ]), "policy.splitPayment");
  if (policy.splitPayment.requireExplicitSupplementSelection !== true || policy.splitPayment.requireExactMatch !== true) {
    throw new TypeError("split payment requires explicit selection and an exact total match");
  }
  if (policy.splitPayment.automaticFallback !== false || policy.splitPayment.unknownRequiresReconciliation !== true) {
    throw new TypeError("split payment cannot fall back automatically and unknown results must be reconciled");
  }

  assertRecord(policy.refundWorkflow, "policy.refundWorkflow");
  assertOnlyKeys(policy.refundWorkflow, new Set(["statuses", "transitions", "cashDisbursementEnabled", "settlementMode"]), "policy.refundWorkflow");
  assertSameArray(policy.refundWorkflow.statuses, Object.values(RefundStatus), "policy.refundWorkflow.statuses");
  if (policy.refundWorkflow.cashDisbursementEnabled !== false || policy.refundWorkflow.settlementMode !== "SYNTHETIC_STATUS_ONLY") {
    throw new TypeError("refund progression cannot issue a cash disbursement or represent real settlement");
  }
  assertRecord(policy.refundWorkflow.transitions, "policy.refundWorkflow.transitions");
  assertOnlyKeys(policy.refundWorkflow.transitions, refundStatuses, "policy.refundWorkflow.transitions");
  for (const status of refundStatuses) {
    assertSameArray(policy.refundWorkflow.transitions[status], expectedTransitions[status], `policy.refundWorkflow.transitions.${status}`);
  }

  assertRecord(policy.journal, "policy.journal");
  assertOnlyKeys(policy.journal, new Set([
    "syntheticMovementEventsEnabled",
    "formalAccountingPostingsEnabled",
    "chartOfAccountsEnabled",
  ]), "policy.journal");
  if (
    policy.journal.syntheticMovementEventsEnabled !== true ||
    policy.journal.formalAccountingPostingsEnabled !== false ||
    policy.journal.chartOfAccountsEnabled !== false
  ) {
    throw new TypeError("the sandbox may record synthetic domain events only; formal accounting and chart-of-accounts postings are disabled");
  }

  return policy;
}

export function loadCli06SandboxPolicy() {
  const policy = JSON.parse(
    readFileSync(new URL("../policies/cli06-sandbox-policy.json", import.meta.url), "utf8"),
  );
  return validateCli06SandboxPolicy(policy);
}
