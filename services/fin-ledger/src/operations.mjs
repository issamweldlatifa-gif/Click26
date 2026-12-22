export const Cli06Operation = Object.freeze({
  F022_BALANCE_READ: "CLI06.F022.balance.read",
  F023_TOP_UP_REQUEST: "CLI06.F023.top-up.request",
  F024_REFUND_STATUS_READ: "CLI06.F024.refund.status.read",
});

export const PayOperation = Object.freeze({
  F419_PAYMENT_REFERENCE_CREATE: "PAY.F419.payment-reference.create",
  F420_PAYMENT_EXECUTE: "PAY.F420.split-payment.execute",
  F420_PAYMENT_RECONCILE: "PAY.F420.split-payment.reconcile",
});

export const FinLedgerOperation = Object.freeze({
  F106_SYNTHETIC_MOVEMENT: "HQ03.F106.synthetic-movement.record",
  F107_COLLECTION_MATCH: "HQ03.F107.collection.match",
  F108_SETTLEMENT_ELIGIBILITY_READ: "HQ03.F108.settlement-eligibility.read",
  F109_REFUND_STATUS_READ: "HQ03.F109.refund-status.read",
  F109_REFUND_STATUS_ADVANCE: "HQ03.F109.refund-status.advance",
});

export const FinLedgerTraceability = Object.freeze({
  [Cli06Operation.F022_BALANCE_READ]: "F022",
  [Cli06Operation.F023_TOP_UP_REQUEST]: "F023",
  [Cli06Operation.F024_REFUND_STATUS_READ]: "F024",
  [PayOperation.F419_PAYMENT_REFERENCE_CREATE]: "F419",
  [PayOperation.F420_PAYMENT_EXECUTE]: "F420",
  [PayOperation.F420_PAYMENT_RECONCILE]: "F420",
  [FinLedgerOperation.F106_SYNTHETIC_MOVEMENT]: "F106",
  [FinLedgerOperation.F107_COLLECTION_MATCH]: "F107",
  [FinLedgerOperation.F108_SETTLEMENT_ELIGIBILITY_READ]: "F108",
  [FinLedgerOperation.F109_REFUND_STATUS_READ]: "F109",
  [FinLedgerOperation.F109_REFUND_STATUS_ADVANCE]: "F109",
});

export const RefundStatus = Object.freeze({
  Requested: "REQUESTED",
  Verified: "VERIFIED",
  Authorized: "AUTHORIZED",
  Settled: "SETTLED",
  Failed: "FAILED",
});

export const VoucherStatus = Object.freeze({
  Inactive: "INACTIVE",
  Active: "ACTIVE",
});

export const PaymentReferenceStatus = Object.freeze({
  Open: "OPEN",
  Matched: "MATCHED",
  ReconciliationRequired: "RECONCILIATION_REQUIRED",
  Invalidated: "INVALIDATED",
  Expired: "EXPIRED",
});
