import { OutcomeStatus, validateCommandEnvelope } from "../../../packages/api-contracts/index.mjs";
import {
  Cli06Operation,
  FinLedgerOperation,
  PaymentReferenceStatus,
  PayOperation,
  RefundStatus,
  VoucherOperation,
  VoucherStatus,
} from "./operations.mjs";
import { loadCli06SandboxPolicy, validateCli06SandboxPolicy } from "./policy.mjs";
import {
  clone,
  commandInputError,
  hasOnlyKeys,
  isMinor,
  isOpaqueId,
  isRecord,
  makeInternalCommand,
  parseDateTime,
  pending,
  rejected,
  stablePayloadHash,
  succeeded,
  unknown,
} from "./contract-utils.mjs";

const REFUND_TRANSITION_OPERATION = FinLedgerOperation.F109_REFUND_STATUS_ADVANCE;
const CURRENCY = "TND";
const REFUND_STATUS_VALUES = new Set(Object.values(RefundStatus));

function normalizePaymentSnapshot(snapshot, expectedOrderId) {
  if (!isRecord(snapshot) || !hasOnlyKeys(snapshot, [
    "orderId",
    "orderRevision",
    "paymentRevision",
    "priceRevision",
    "planRevision",
    "currencyCode",
    "totalMinor",
    "paidToDateMinor",
    "amountDueMinor",
    "parcels",
  ])) return null;
  if (
    !isOpaqueId(snapshot.orderId) || snapshot.orderId !== expectedOrderId ||
    !isOpaqueId(snapshot.orderRevision) ||
    !isOpaqueId(snapshot.paymentRevision) ||
    !isOpaqueId(snapshot.priceRevision) ||
    !isOpaqueId(snapshot.planRevision) ||
    snapshot.currencyCode !== CURRENCY ||
    !isMinor(snapshot.totalMinor) ||
    !isMinor(snapshot.paidToDateMinor) ||
    !isMinor(snapshot.amountDueMinor) ||
    !Number.isSafeInteger(snapshot.paidToDateMinor + snapshot.amountDueMinor) ||
    snapshot.paidToDateMinor + snapshot.amountDueMinor !== snapshot.totalMinor ||
    !Array.isArray(snapshot.parcels) || snapshot.parcels.length === 0
  ) return null;

  const parcelIds = new Set();
  const parcels = [];
  let parcelTotalMinor = 0;
  for (const parcel of snapshot.parcels) {
    if (!isRecord(parcel) || !hasOnlyKeys(parcel, ["parcelId", "packageRevision", "amountMinor"])) return null;
    if (
      !isOpaqueId(parcel.parcelId) || parcelIds.has(parcel.parcelId) ||
      !isOpaqueId(parcel.packageRevision) ||
      !isMinor(parcel.amountMinor)
    ) return null;
    parcelIds.add(parcel.parcelId);
    parcelTotalMinor += parcel.amountMinor;
    if (!Number.isSafeInteger(parcelTotalMinor)) return null;
    parcels.push({
      parcelId: parcel.parcelId,
      packageRevision: parcel.packageRevision,
      amountMinor: parcel.amountMinor,
    });
  }
  if (parcelTotalMinor !== snapshot.totalMinor) return null;
  parcels.sort((left, right) => left.parcelId.localeCompare(right.parcelId));
  return {
    orderId: snapshot.orderId,
    orderRevision: snapshot.orderRevision,
    paymentRevision: snapshot.paymentRevision,
    priceRevision: snapshot.priceRevision,
    planRevision: snapshot.planRevision,
    currencyCode: snapshot.currencyCode,
    totalMinor: snapshot.totalMinor,
    paidToDateMinor: snapshot.paidToDateMinor,
    amountDueMinor: snapshot.amountDueMinor,
    parcels,
  };
}

function snapshotHash(snapshot) {
  // normalizePaymentSnapshot has already fixed the key and parcel order.
  return JSON.stringify(snapshot);
}

function isExplicitSupplement(value) {
  return isRecord(value) &&
    hasOnlyKeys(value, ["selectionId", "methodCode", "amountMinor", "explicitlySelected", "evidenceRef"]) &&
    isOpaqueId(value.selectionId) &&
    isOpaqueId(value.methodCode) &&
    isMinor(value.amountMinor, { allowZero: false }) &&
    value.explicitlySelected === true &&
    isOpaqueId(value.evidenceRef);
}

function asIso(now) {
  const value = now();
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("now() must return a valid date");
  return date.toISOString();
}

function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const nested of Object.values(value)) deepFreeze(nested);
  return value;
}

function buildOutcomeForCache(command, status, result = {}, reasonCode) {
  if (status === OutcomeStatus.Success) return succeeded(command, result);
  if (status === OutcomeStatus.Pending) return pending(command, reasonCode, result);
  if (status === OutcomeStatus.Unknown) return unknown(command, reasonCode, result);
  return rejected(command, reasonCode, result);
}

export function createSyntheticFinLedgerAdapter({
  policy = loadCli06SandboxPolicy(),
  now = () => new Date(),
  idFactory,
  unknownAfterCommitKeys = [],
} = {}) {
  const effectivePolicy = deepFreeze(structuredClone(validateCli06SandboxPolicy(policy)));
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (idFactory !== undefined && typeof idFactory !== "function") throw new TypeError("idFactory must be a function");

  const counters = {
    balanceReads: 0,
    topUpRequests: 0,
    refundReads: 0,
    refundAdvances: 0,
    voucherCreations: 0,
    voucherActivations: 0,
    paymentReferences: 0,
    paymentExecutions: 0,
    paymentReconciliations: 0,
    collectionMatches: 0,
    syntheticMovements: 0,
    settlementEligibilityReads: 0,
  };
  let generatedId = 0;
  const makeId = (kind) => {
    generatedId += 1;
    const candidate = idFactory ? idFactory(kind, generatedId) : `${kind}-${String(generatedId).padStart(6, "0")}`;
    if (!isOpaqueId(candidate)) throw new TypeError(`idFactory(${kind}) must return an opaque ID`);
    return candidate;
  };

  const state = {
    vouchers: new Map(),
    topUpIntents: new Map(),
    paymentReferences: new Map(),
    paymentAttempts: new Map(),
    supplementEvidence: new Map(),
    refundCases: new Map(),
    idempotency: new Map(),
    movements: [],
    collectionMatches: [],
    refundEvents: [],
  };
  const unknownKeySet = new Set(unknownAfterCommitKeys);

  function idempotencyReplay(command) {
    const payloadHash = stablePayloadHash(command);
    const prior = state.idempotency.get(command.idempotencyKey);
    if (!prior) return { handled: false, payloadHash };
    if (prior.payloadHash !== payloadHash) {
      return {
        handled: true,
        outcome: rejected(command, "IDEMPOTENCY_PAYLOAD_CONFLICT"),
      };
    }
    return { handled: true, outcome: clone(prior.outcome) };
  }

  function runIdempotent(command, handler) {
    const replay = idempotencyReplay(command);
    if (replay.handled) return replay.outcome;
    const outcome = handler(replay.payloadHash);
    state.idempotency.set(command.idempotencyKey, {
      payloadHash: replay.payloadHash,
      command: clone(command),
      outcome: clone(outcome),
    });
    return clone(outcome);
  }

  function buildMovementRecord(parent, movement) {
    const internalCommand = makeInternalCommand(
      parent,
      FinLedgerOperation.F106_SYNTHETIC_MOVEMENT,
      "f106",
      {
        movementKind: movement.movementKind,
        paymentReferenceId: movement.paymentReferenceId,
        voucherId: movement.voucherId,
        amountMinor: movement.amountMinor,
      },
      `${parent.idempotencyKey}.f106`,
    );
    return {
      movementId: makeId("synthetic-movement"),
      functionId: "F106",
      operation: internalCommand.operation,
      idempotencyKey: parent.idempotencyKey,
      internalIdempotencyKey: internalCommand.idempotencyKey,
      movementKind: movement.movementKind,
      paymentReferenceId: movement.paymentReferenceId,
      voucherId: movement.voucherId,
      amountMinor: movement.amountMinor,
      currencyCode: CURRENCY,
      createdAt: asIso(now),
      syntheticOnly: true,
      accountingEntryCreated: false,
      realMoneyMoved: false,
    };
  }


  function validateReadCommand(command, operation, requiredKeys, optionalKeys = []) {
    return commandInputError(command, operation, requiredKeys, optionalKeys);
  }

  function readBalance(command) {
    const inputError = validateReadCommand(command, Cli06Operation.F022_BALANCE_READ, ["voucherId"]);
    if (inputError) return rejected(command, inputError);
    if (!isOpaqueId(command.payload.voucherId)) return rejected(command, "INVALID_REQUEST");
    counters.balanceReads += 1;
    const voucher = state.vouchers.get(command.payload.voucherId);
    if (!voucher) return rejected(command, "VOUCHER_NOT_FOUND");
    return succeeded(command, {
      voucherId: voucher.voucherId,
      voucherStatus: voucher.status,
      currencyCode: voucher.currencyCode,
      availableMinor: voucher.status === VoucherStatus.Active ? voucher.balanceMinor : 0,
      balanceScope: effectivePolicy.voucher.scope,
      generalWalletIncluded: false,
      realMoneyMoved: false,
      sourceFunctionId: "F424",
    });
  }

  function requestTopUp(command) {
    const inputError = validateReadCommand(command, Cli06Operation.F023_TOP_UP_REQUEST, ["voucherId", "requestedAmountMinor"]);
    if (inputError) return rejected(command, inputError);
    const { voucherId, requestedAmountMinor } = command.payload;
    if (!isOpaqueId(voucherId) || !isMinor(requestedAmountMinor, { allowZero: false })) {
      return rejected(command, "INVALID_REQUEST");
    }
    return runIdempotent(command, () => {
      const voucher = state.vouchers.get(voucherId);
      if (!voucher) return rejected(command, "VOUCHER_NOT_FOUND");
      if (voucher.status !== VoucherStatus.Active) return rejected(command, "VOUCHER_NOT_ACTIVE");
      counters.topUpRequests += 1;
      const intent = {
        intentId: makeId("top-up-intent"),
        voucherId,
        requestedAmountMinor,
        currencyCode: CURRENCY,
        status: "REQUESTED",
        creditedMinor: 0,
        balanceMinorAfter: voucher.balanceMinor,
        nextAction: "AWAIT_VERIFICATION",
        createdAt: asIso(now),
        realMoneyMoved: false,
      };
      state.topUpIntents.set(intent.intentId, intent);
      return succeeded(command, intent);
    });
  }

  function createVoucher(command) {
    const inputError = validateReadCommand(command, VoucherOperation.F424_VOUCHER_CREATE, ["voucherId", "faceValueMinor"]);
    if (inputError) return rejected(command, inputError);
    const { voucherId, faceValueMinor } = command.payload;
    if (!isOpaqueId(voucherId) || !isMinor(faceValueMinor, { allowZero: false })) {
      return rejected(command, "INVALID_REQUEST");
    }
    return runIdempotent(command, () => {
      if (state.vouchers.has(voucherId)) return rejected(command, "VOUCHER_ID_ALREADY_EXISTS");
      counters.voucherCreations += 1;
      const voucher = {
        voucherId,
        status: VoucherStatus.Inactive,
        scope: effectivePolicy.voucher.scope,
        currencyCode: CURRENCY,
        faceValueMinor,
        balanceMinor: 0,
        createdAt: asIso(now),
        activatedAt: null,
        activationEvidenceRef: null,
        version: 1,
      };
      state.vouchers.set(voucherId, voucher);
      return succeeded(command, {
        voucherId,
        status: voucher.status,
        scope: voucher.scope,
        currencyCode: voucher.currencyCode,
        faceValueMinor,
        availableMinor: 0,
        realMoneyMoved: false,
        accountingEntryCreated: false,
      });
    });
  }

  function activateVoucher(command) {
    const inputError = validateReadCommand(command, VoucherOperation.F424_VOUCHER_ACTIVATE, ["voucherId", "activationEvidenceRef"]);
    if (inputError) return rejected(command, inputError);
    const { voucherId, activationEvidenceRef } = command.payload;
    if (!isOpaqueId(voucherId) || !isOpaqueId(activationEvidenceRef)) return rejected(command, "INVALID_REQUEST");
    return runIdempotent(command, () => {
      const voucher = state.vouchers.get(voucherId);
      if (!voucher) return rejected(command, "VOUCHER_NOT_FOUND");
      if (voucher.status !== VoucherStatus.Inactive) return rejected(command, "VOUCHER_NOT_INACTIVE");

      const activatedAt = asIso(now);
      // One activation per voucher: derive an injective, retry-stable synthetic reference.
      const activationReferenceId = `voucher-activation-${Buffer.from(voucherId, "utf16le").toString("hex")}`;
      const movementRecord = buildMovementRecord(command, {
        movementKind: "SYNTHETIC_VOUCHER_ACTIVATION",
        paymentReferenceId: activationReferenceId,
        voucherId,
        amountMinor: voucher.faceValueMinor,
      });
      const outcome = succeeded(command, {
        voucherId,
        status: VoucherStatus.Active,
        scope: voucher.scope,
        currencyCode: voucher.currencyCode,
        availableMinor: voucher.faceValueMinor,
        activationEvidenceRef,
        syntheticOnly: true,
        realMoneyMoved: false,
        accountingEntryCreated: false,
      });

      // Stage the full state replacement before committing the balance and F106 event together.
      const nextVoucher = {
        ...voucher,
        status: VoucherStatus.Active,
        balanceMinor: voucher.faceValueMinor,
        activatedAt,
        activationEvidenceRef,
        activationReferenceId,
        version: voucher.version + 1,
      };
      const nextVouchers = new Map(state.vouchers);
      nextVouchers.set(voucherId, nextVoucher);
      const nextMovements = [...state.movements, movementRecord];
      Object.assign(state, { vouchers: nextVouchers, movements: nextMovements });
      counters.syntheticMovements += 1;
      counters.voucherActivations += 1;
      return outcome;
    });
  }

  // Temporary fail-closed hold: the current adapter has no authenticated source
  // of final-price approval. Structural fields and caller flags are not authority.
  function trustedFinalPriceAuthorityAvailable() { return false; }

  function createPaymentReference(command, orderSnapshot) {
    const inputError = validateReadCommand(command, PayOperation.F419_PAYMENT_REFERENCE_CREATE, [
      "orderId",
      "amountMinor",
      "expiresAt",
    ]);
    if (inputError) return rejected(command, inputError);
    const { orderId, amountMinor, expiresAt } = command.payload;
    if (!isOpaqueId(orderId) || !isMinor(amountMinor, { allowZero: false })) return rejected(command, "INVALID_REQUEST");
    if (!trustedFinalPriceAuthorityAvailable()) return rejected(command, "FINAL_PRICE_AUTHORITY_UNAVAILABLE", { orderConfirmationAllowed: false });
    return runIdempotent(command, () => {
      const normalizedSnapshot = normalizePaymentSnapshot(orderSnapshot, orderId);
      if (!normalizedSnapshot) return unknown(command, "ORDER_SNAPSHOT_UNVERIFIED", { orderConfirmationAllowed: false });
      const unresolvedReference = [...state.paymentReferences.values()].find((existing) =>
        existing.orderId === orderId && existing.status === PaymentReferenceStatus.ReconciliationRequired,
      );
      if (unresolvedReference) {
        return rejected(command, "PAYMENT_RECONCILIATION_REQUIRED", {
          paymentReferenceId: unresolvedReference.referenceId,
          paymentRevision: unresolvedReference.paymentRevision,
          confirmationAllowed: false,
        });
      }
      if (amountMinor > normalizedSnapshot.amountDueMinor) {
        return rejected(command, "PAYMENT_AMOUNT_EXCEEDS_DUE", {
          amountDueMinor: normalizedSnapshot.amountDueMinor,
          requestedAmountMinor: amountMinor,
        });
      }
      const expiresAtMs = parseDateTime(expiresAt);
      if (expiresAtMs === null) return rejected(command, "PAYMENT_REFERENCE_EXPIRY_REQUIRED");
      const createdAt = asIso(now);
      const currentTime = new Date(createdAt).getTime();
      if (expiresAtMs <= currentTime) return rejected(command, "PAYMENT_REFERENCE_EXPIRY_NOT_FUTURE");

      const currentSnapshotHash = snapshotHash(normalizedSnapshot);
      for (const existing of state.paymentReferences.values()) {
        if (existing.orderId !== orderId) continue;
        if (existing.snapshot.paymentRevision !== normalizedSnapshot.paymentRevision) continue;
        if (existing.status === PaymentReferenceStatus.Matched) {
          return rejected(command, "PAYMENT_REVISION_ALREADY_MATCHED", {
            paymentReferenceId: existing.referenceId,
            paymentRevision: normalizedSnapshot.paymentRevision,
          });
        }
        if (existing.status !== PaymentReferenceStatus.Open) continue;
        const existingExpiryMs = parseDateTime(existing.expiresAt);
        if (existing.snapshotHash !== currentSnapshotHash) {
          existing.status = PaymentReferenceStatus.Invalidated;
          existing.invalidatedAt = createdAt;
          continue;
        }
        if (existingExpiryMs === null || existingExpiryMs <= currentTime) {
          existing.status = PaymentReferenceStatus.Expired;
          existing.expiredAt = createdAt;
          continue;
        }
        return rejected(command, "PAYMENT_ATTEMPT_ALREADY_OPEN", {
          paymentReferenceId: existing.referenceId,
          paymentRevision: normalizedSnapshot.paymentRevision,
        });
      }

      const referenceId = makeId("payment-reference");
      const reference = {
        referenceId,
        orderId,
        amountMinor,
        currencyCode: normalizedSnapshot.currencyCode,
        orderTotalMinor: normalizedSnapshot.totalMinor,
        paymentRevision: normalizedSnapshot.paymentRevision,
        paidToDateMinor: normalizedSnapshot.paidToDateMinor,
        amountDueMinor: normalizedSnapshot.amountDueMinor,
        snapshot: normalizedSnapshot,
        snapshotHash: currentSnapshotHash,
        expiresAt,
        status: PaymentReferenceStatus.Open,
        idempotencyKey: command.idempotencyKey,
        createdAt,
      };
      const outcome = succeeded(command, {
        referenceId,
        orderId,
        amountMinor,
        currencyCode: reference.currencyCode,
        orderRevision: normalizedSnapshot.orderRevision,
        paymentRevision: normalizedSnapshot.paymentRevision,
        priceRevision: normalizedSnapshot.priceRevision,
        planRevision: normalizedSnapshot.planRevision,
        parcelIds: normalizedSnapshot.parcels.map(({ parcelId }) => parcelId),
        orderTotalMinor: reference.orderTotalMinor,
        paidToDateMinor: reference.paidToDateMinor,
        amountDueMinor: reference.amountDueMinor,
        expiresAt,
        status: reference.status,
        expiryPolicy: effectivePolicy.paymentReference.expiryPolicy,
        businessDurationDecision: effectivePolicy.paymentReference.businessDurationDecision,
        realMoneyMoved: false,
        accountingEntryCreated: false,
      });
      state.paymentReferences.set(referenceId, reference);
      counters.paymentReferences += 1;
      return outcome;
    });
  }

  function buildCollectionMatchRecord(parent, supplement, paymentReferenceId) {
    const internalCommand = makeInternalCommand(
      parent,
      FinLedgerOperation.F107_COLLECTION_MATCH,
      "f107",
      {
        paymentReferenceId,
        paymentIdempotencyKey: parent.idempotencyKey,
        selectionId: supplement.selectionId,
        methodCode: supplement.methodCode,
        amountMinor: supplement.amountMinor,
        evidenceRef: supplement.evidenceRef,
      },
      `${parent.idempotencyKey}.f107`,
    );
    return {
      matchId: makeId("collection-match"),
      functionId: "F107",
      operation: internalCommand.operation,
      idempotencyKey: parent.idempotencyKey,
      internalIdempotencyKey: internalCommand.idempotencyKey,
      paymentReferenceId,
      selectionId: supplement.selectionId,
      methodCode: supplement.methodCode,
      amountMinor: supplement.amountMinor,
      evidenceRef: supplement.evidenceRef,
      status: "MATCHED",
      matchedAt: asIso(now),
      syntheticOnly: true,
      realMoneyMoved: false,
    };
  }


  function executeSplitPayment(command, orderSnapshot) {
    const inputError = validateReadCommand(command, PayOperation.F420_PAYMENT_EXECUTE, [
      "paymentReferenceId",
      "orderId",
    ], ["voucherId", "supplement"]);
    if (inputError) return rejected(command, inputError);
    const { paymentReferenceId, orderId, voucherId, supplement } = command.payload;
    if (!isOpaqueId(paymentReferenceId) || !isOpaqueId(orderId)) return rejected(command, "INVALID_REQUEST");
    if (voucherId !== undefined && !isOpaqueId(voucherId)) return rejected(command, "INVALID_REQUEST");
    if (supplement !== undefined && !isExplicitSupplement(supplement)) return rejected(command, "INVALID_REQUEST");
    if (!trustedFinalPriceAuthorityAvailable()) return rejected(command, "FINAL_PRICE_AUTHORITY_UNAVAILABLE", { confirmationAllowed: false });

    return runIdempotent(command, (executePayloadHash) => {
      counters.paymentExecutions += 1;
      const reference = state.paymentReferences.get(paymentReferenceId);
      if (!reference) return rejected(command, "PAYMENT_REFERENCE_NOT_FOUND");
      if (reference.orderId !== orderId) return rejected(command, "PAYMENT_REFERENCE_ORDER_MISMATCH");
      if (reference.status === PaymentReferenceStatus.ReconciliationRequired) {
        return rejected(command, "PAYMENT_RECONCILIATION_REQUIRED", { confirmationAllowed: false });
      }
      if (reference.status === PaymentReferenceStatus.Invalidated) return rejected(command, "PAYMENT_REFERENCE_INVALIDATED");
      if (reference.status === PaymentReferenceStatus.Expired) return rejected(command, "PAYMENT_REFERENCE_EXPIRED");
      if (reference.status === PaymentReferenceStatus.Matched) return rejected(command, "PAYMENT_REFERENCE_ALREADY_MATCHED");
      if (reference.status !== PaymentReferenceStatus.Open) return rejected(command, "PAYMENT_REFERENCE_NOT_OPEN");

      const normalizedSnapshot = normalizePaymentSnapshot(orderSnapshot, orderId);
      if (!normalizedSnapshot) return unknown(command, "ORDER_SNAPSHOT_UNVERIFIED", { confirmationAllowed: false });
      if (snapshotHash(normalizedSnapshot) !== reference.snapshotHash) {
        reference.status = PaymentReferenceStatus.Invalidated;
        reference.invalidatedAt = asIso(now);
        return rejected(command, "PAYMENT_REFERENCE_INVALIDATED", {
          previousOrderRevision: reference.snapshot.orderRevision,
          currentOrderRevision: normalizedSnapshot.orderRevision,
          confirmationAllowed: false,
        });
      }
      const expiresAtMs = parseDateTime(reference.expiresAt);
      if (expiresAtMs === null || expiresAtMs <= new Date(asIso(now)).getTime()) {
        reference.status = PaymentReferenceStatus.Expired;
        return rejected(command, "PAYMENT_REFERENCE_EXPIRED", { confirmationAllowed: false });
      }

      const selectedAmountMinor = reference.amountMinor;
      let voucher = null;
      if (voucherId !== undefined) {
        voucher = state.vouchers.get(voucherId);
        if (!voucher) return rejected(command, "VOUCHER_NOT_FOUND");
        if (voucher.status !== VoucherStatus.Active) return rejected(command, "VOUCHER_NOT_ACTIVE");
      }
      const voucherBalanceBeforeMinor = voucher?.balanceMinor ?? 0;
      const voucherContributionMinor = Math.min(voucherBalanceBeforeMinor, selectedAmountMinor);
      const expectedSupplementMinor = selectedAmountMinor - voucherContributionMinor;

      if (expectedSupplementMinor === 0 && supplement !== undefined) {
        return rejected(command, "UNEXPECTED_SUPPLEMENT_SELECTION", { confirmationAllowed: false });
      }
      if (expectedSupplementMinor > 0 && supplement === undefined) {
        return rejected(command, "SUPPLEMENT_SELECTION_REQUIRED", { expectedSupplementMinor, confirmationAllowed: false });
      }
      if (supplement !== undefined && supplement.amountMinor !== expectedSupplementMinor) {
        return rejected(command, "SUPPLEMENT_AMOUNT_MISMATCH", {
          expectedSupplementMinor,
          selectedSupplementMinor: supplement.amountMinor,
          confirmationAllowed: false,
        });
      }

      let collectionMatchRecord = null;
      let evidence = null;
      if (supplement !== undefined) {
        evidence = state.supplementEvidence.get(supplement.evidenceRef);
        if (!evidence) return rejected(command, "SUPPLEMENT_EVIDENCE_NOT_FOUND", { confirmationAllowed: false });
        if (
          evidence.paymentReferenceId !== paymentReferenceId ||
          evidence.paymentIdempotencyKey !== command.idempotencyKey ||
          evidence.selectionId !== supplement.selectionId ||
          evidence.methodCode !== supplement.methodCode ||
          evidence.amountMinor !== supplement.amountMinor
        ) return rejected(command, "SUPPLEMENT_EVIDENCE_MISMATCH", { confirmationAllowed: false });
        if (evidence.usedByPaymentKey && evidence.usedByPaymentKey !== command.idempotencyKey) {
          return rejected(command, "SUPPLEMENT_EVIDENCE_ALREADY_USED", { confirmationAllowed: false });
        }
        if (evidence.usedByPaymentKey === command.idempotencyKey) {
          return rejected(command, "PAYMENT_RECONCILIATION_REQUIRED", { confirmationAllowed: false });
        }
        collectionMatchRecord = buildCollectionMatchRecord(command, supplement, paymentReferenceId);
      }

      const voucherBalanceAfterMinor = voucherBalanceBeforeMinor - voucherContributionMinor;
      if (voucherBalanceAfterMinor < 0) return rejected(command, "VOUCHER_BALANCE_INSUFFICIENT");
      const nextVoucher = voucher ? {
        ...voucher,
        balanceMinor: voucherBalanceAfterMinor,
        version: voucher.version + (voucherContributionMinor > 0 ? 1 : 0),
      } : null;
      const movementRecord = voucherContributionMinor > 0
        ? buildMovementRecord(command, {
          movementKind: "SYNTHETIC_VOUCHER_REDEMPTION",
          paymentReferenceId,
          voucherId,
          amountMinor: voucherContributionMinor,
        })
        : null;
      const evidenceMatchedAt = collectionMatchRecord ? asIso(now) : null;

      const remainingOnOrderBeforeSupplementMinor = normalizedSnapshot.amountDueMinor - voucherContributionMinor;
      const remainingOnOrderMinor = normalizedSnapshot.amountDueMinor - selectedAmountMinor;
      const paymentResult = {
        paymentReferenceId,
        paymentIdempotencyKey: command.idempotencyKey,
        paymentStatus: "MATCHED",
        currencyCode: reference.currencyCode,
        paymentRevision: reference.paymentRevision,
        paidToDateMinor: reference.paidToDateMinor,
        amountDueMinorBefore: reference.amountDueMinor,
        selectedAmountMinor,
        voucher: {
          applied: voucherContributionMinor > 0,
          voucherId: voucher?.voucherId ?? null,
          contributionMinor: voucherContributionMinor,
          balanceBeforeMinor: voucherBalanceBeforeMinor,
          balanceAfterMinor: voucherBalanceAfterMinor,
          scope: effectivePolicy.voucher.scope,
        },
        supplement: {
          selected: supplement !== undefined,
          explicitlySelected: supplement?.explicitlySelected ?? false,
          selectionId: supplement?.selectionId ?? null,
          methodCode: supplement?.methodCode ?? null,
          amountMinor: supplement?.amountMinor ?? 0,
          evidenceRef: supplement?.evidenceRef ?? null,
          matchId: collectionMatchRecord?.matchId ?? null,
        },
        matchedTotalMinor: voucherContributionMinor + (supplement?.amountMinor ?? 0),
        remainingOnOrderBeforeSupplementMinor,
        remainingOnOrderMinor,
        exactAmountMatched: voucherContributionMinor + (supplement?.amountMinor ?? 0) === selectedAmountMinor,
        orderConfirmationAllowed: true,
        reconciliationRequired: false,
        syntheticMovementId: movementRecord?.movementId ?? null,
        syntheticOnly: true,
        accountingEntryCreated: false,
        realMoneyMoved: false,
      };
      const simulateUnknown = unknownKeySet.has(command.idempotencyKey);
      const paymentAttempt = {
        paymentReferenceId,
        paymentIdempotencyKey: command.idempotencyKey,
        executePayloadHash,
        executeCommand: clone(command),
        orderSnapshotHash: reference.snapshotHash,
        status: simulateUnknown ? "RECONCILIATION_REQUIRED" : "MATCHED",
        result: clone(simulateUnknown ? {
          ...paymentResult,
          paymentStatus: "UNKNOWN",
          orderConfirmationAllowed: false,
          reconciliationRequired: true,
        } : paymentResult),
        movementId: movementRecord?.movementId ?? null,
        collectionMatchId: collectionMatchRecord?.matchId ?? null,
        createdAt: asIso(now),
      };
      const outcome = simulateUnknown
        ? unknown(command, "PAYMENT_RESULT_UNKNOWN", {
          ...paymentAttempt.result,
          mutationApplied: true,
          nextAction: "RECONCILE_SAME_REFERENCE_AND_KEY",
        })
        : succeeded(command, paymentResult);

      // Prepare replacement state first; then commit the voucher, F106/F107, attempt, and reference together.
      const nextVouchers = new Map(state.vouchers);
      if (nextVoucher) nextVouchers.set(voucherId, nextVoucher);
      const nextPaymentReferences = new Map(state.paymentReferences);
      nextPaymentReferences.set(paymentReferenceId, {
        ...reference,
        status: simulateUnknown ? PaymentReferenceStatus.ReconciliationRequired : PaymentReferenceStatus.Matched,
      });
      const nextPaymentAttempts = new Map(state.paymentAttempts);
      nextPaymentAttempts.set(command.idempotencyKey, paymentAttempt);
      const nextSupplementEvidence = new Map(state.supplementEvidence);
      if (collectionMatchRecord) {
        nextSupplementEvidence.set(supplement.evidenceRef, {
          ...evidence,
          usedByPaymentKey: command.idempotencyKey,
          matchedAt: evidenceMatchedAt,
        });
      }
      const nextMovements = movementRecord ? [...state.movements, movementRecord] : state.movements;
      const nextCollectionMatches = collectionMatchRecord
        ? [...state.collectionMatches, collectionMatchRecord]
        : state.collectionMatches;
      Object.assign(state, {
        vouchers: nextVouchers,
        paymentReferences: nextPaymentReferences,
        paymentAttempts: nextPaymentAttempts,
        supplementEvidence: nextSupplementEvidence,
        movements: nextMovements,
        collectionMatches: nextCollectionMatches,
      });
      if (movementRecord) counters.syntheticMovements += 1;
      if (collectionMatchRecord) counters.collectionMatches += 1;
      return outcome;
    });
  }

  function reconcileSplitPayment(command) {
    const inputError = validateReadCommand(command, PayOperation.F420_PAYMENT_RECONCILE, [
      "paymentReferenceId",
      "targetIdempotencyKey",
    ]);
    if (inputError) return rejected(command, inputError);
    const { paymentReferenceId, targetIdempotencyKey } = command.payload;
    if (!isOpaqueId(paymentReferenceId) || !isOpaqueId(targetIdempotencyKey)) return rejected(command, "INVALID_REQUEST");
    // A historical/unknown attempt cannot be converted to MATCHED merely by
    // retrying while authority and current approval cannot be verified.
    if (!trustedFinalPriceAuthorityAvailable()) return unknown(command, "FINAL_PRICE_AUTHORITY_UNAVAILABLE", { confirmationAllowed: false, reconciliationRequired: true });

    return runIdempotent(command, () => {
      counters.paymentReconciliations += 1;
      const attempt = state.paymentAttempts.get(targetIdempotencyKey);
      if (!attempt) return rejected(command, "PAYMENT_ATTEMPT_NOT_FOUND", { confirmationAllowed: false });
      if (attempt.paymentReferenceId !== paymentReferenceId) {
        return rejected(command, "RECONCILIATION_REFERENCE_MISMATCH", { confirmationAllowed: false });
      }
      const reference = state.paymentReferences.get(paymentReferenceId);
      if (!reference) return rejected(command, "PAYMENT_REFERENCE_NOT_FOUND");
      if (attempt.status === "RECONCILIATION_REQUIRED") {
        attempt.status = "MATCHED";
        attempt.result = {
          ...attempt.result,
          paymentStatus: "MATCHED",
          orderConfirmationAllowed: true,
          reconciliationRequired: false,
          mutationApplied: true,
        };
        reference.status = PaymentReferenceStatus.Matched;
        const storedExecution = state.idempotency.get(targetIdempotencyKey);
        if (storedExecution && storedExecution.payloadHash === attempt.executePayloadHash) {
          storedExecution.outcome = succeeded(attempt.executeCommand, attempt.result);
        }
      }
      const resolved = attempt.status === "MATCHED";
      return succeeded(command, {
        paymentReferenceId,
        targetIdempotencyKey,
        orderId: reference.orderId,
        currencyCode: reference.currencyCode,
        paymentRevision: reference.paymentRevision,
        paidToDateMinor: reference.paidToDateMinor,
        amountDueMinor: reference.amountDueMinor,
        amountMinor: attempt.result.selectedAmountMinor,
        paymentStatus: resolved ? "MATCHED" : "UNKNOWN",
        alreadyApplied: attempt.movementId !== null || attempt.result.voucher?.contributionMinor === 0,
        orderConfirmationAllowed: resolved,
        reconciliationRequired: !resolved,
        voucher: clone(attempt.result.voucher),
        supplement: clone(attempt.result.supplement),
        matchedTotalMinor: attempt.result.matchedTotalMinor,
        remainingOnOrderMinor: attempt.result.remainingOnOrderMinor,
        syntheticOnly: true,
        accountingEntryCreated: false,
        realMoneyMoved: false,
      });
    });
  }

  function markPaymentReconciliationRequired({ paymentReferenceId, paymentIdempotencyKey } = {}) {
    if (!isOpaqueId(paymentReferenceId) || !isOpaqueId(paymentIdempotencyKey)) return false;
    const reference = state.paymentReferences.get(paymentReferenceId);
    const attempt = state.paymentAttempts.get(paymentIdempotencyKey);
    const storedExecution = state.idempotency.get(paymentIdempotencyKey);
    if (
      !reference || !attempt || !storedExecution ||
      attempt.paymentReferenceId !== paymentReferenceId ||
      storedExecution.payloadHash !== attempt.executePayloadHash
    ) return false;
    if (
      attempt.status === "RECONCILIATION_REQUIRED" &&
      reference.status === PaymentReferenceStatus.ReconciliationRequired
    ) return true;
    if (attempt.status !== "MATCHED" || reference.status !== PaymentReferenceStatus.Matched) return false;

    const deferredResult = {
      ...attempt.result,
      paymentStatus: "UNKNOWN",
      orderConfirmationAllowed: false,
      reconciliationRequired: true,
      mutationApplied: true,
      nextAction: "RECONCILE_SAME_REFERENCE_AND_KEY",
    };
    const deferredOutcome = unknown(attempt.executeCommand, "PAYMENT_RESULT_UNKNOWN", deferredResult);
    attempt.status = "RECONCILIATION_REQUIRED";
    attempt.result = deferredResult;
    reference.status = PaymentReferenceStatus.ReconciliationRequired;
    storedExecution.outcome = deferredOutcome;
    return true;
  }

  function acknowledgeCommercePaymentMatch({ paymentReferenceId, paymentIdempotencyKey } = {}) {
    if (!isOpaqueId(paymentReferenceId) || !isOpaqueId(paymentIdempotencyKey)) return false;
    if (!trustedFinalPriceAuthorityAvailable()) return false;
    const reference = state.paymentReferences.get(paymentReferenceId);
    const attempt = state.paymentAttempts.get(paymentIdempotencyKey);
    const storedExecution = state.idempotency.get(paymentIdempotencyKey);
    if (
      !reference || !attempt || !storedExecution ||
      attempt.paymentReferenceId !== paymentReferenceId ||
      storedExecution.payloadHash !== attempt.executePayloadHash
    ) return false;
    if (attempt.status === "MATCHED" && reference.status === PaymentReferenceStatus.Matched) return true;
    if (
      attempt.status !== "RECONCILIATION_REQUIRED" ||
      reference.status !== PaymentReferenceStatus.ReconciliationRequired
    ) return false;

    const resolvedResult = {
      ...attempt.result,
      paymentStatus: "MATCHED",
      orderConfirmationAllowed: true,
      reconciliationRequired: false,
      mutationApplied: true,
    };
    const resolvedOutcome = succeeded(attempt.executeCommand, resolvedResult);
    attempt.status = "MATCHED";
    attempt.result = resolvedResult;
    reference.status = PaymentReferenceStatus.Matched;
    storedExecution.outcome = resolvedOutcome;
    return true;
  }

  function readPaymentReference(referenceId) {
    if (!isOpaqueId(referenceId)) return null;
    const reference = state.paymentReferences.get(referenceId);
    if (!reference) return null;
    return {
      referenceId: reference.referenceId,
      orderId: reference.orderId,
      amountMinor: reference.amountMinor,
      orderTotalMinor: reference.orderTotalMinor,
      paidToDateMinor: reference.paidToDateMinor,
      amountDueMinor: reference.amountDueMinor,
      currencyCode: reference.currencyCode,
      status: reference.status,
      expiresAt: reference.expiresAt,
      orderRevision: reference.snapshot.orderRevision,
      paymentRevision: reference.paymentRevision,
      priceRevision: reference.snapshot.priceRevision,
      planRevision: reference.snapshot.planRevision,
      parcelIds: reference.snapshot.parcels.map(({ parcelId }) => parcelId),
    };
  }

  function readRefundStatus(command) {
    const acceptedOperations = new Set([
      Cli06Operation.F024_REFUND_STATUS_READ,
      FinLedgerOperation.F109_REFUND_STATUS_READ,
    ]);
    if (!acceptedOperations.has(command?.operation)) {
      throw new TypeError(`Expected F024/F109 refund status read; received ${command?.operation}`);
    }
    const inputError = commandInputError(command, command.operation, ["refundId"]);
    if (inputError) return rejected(command, inputError);
    const { refundId } = command.payload;
    if (!isOpaqueId(refundId)) return rejected(command, "INVALID_REQUEST");
    counters.refundReads += 1;
    const refund = state.refundCases.get(refundId);
    if (!refund) return rejected(command, "REFUND_NOT_FOUND");
    return succeeded(command, {
      refundId,
      status: refund.status,
      history: clone(refund.history),
      sourcePaymentReferenceId: refund.sourcePaymentReferenceId ?? null,
      amountMinor: refund.amountMinor ?? null,
      currencyCode: refund.currencyCode,
      statusFunctionId: "F109",
      cashDisbursementEnabled: false,
      settlementMode: effectivePolicy.refundWorkflow.settlementMode,
      realMoneyMoved: false,
    });
  }

  function advanceRefundStatus(command) {
    const inputError = validateReadCommand(command, REFUND_TRANSITION_OPERATION, ["refundId", "nextStatus", "evidenceRef"]);
    if (inputError) return rejected(command, inputError);
    const { refundId, nextStatus, evidenceRef } = command.payload;
    if (!isOpaqueId(refundId) || !isOpaqueId(evidenceRef) || !REFUND_STATUS_VALUES.has(nextStatus)) {
      return rejected(command, "INVALID_REQUEST");
    }
    return runIdempotent(command, () => {
      counters.refundAdvances += 1;
      const refund = state.refundCases.get(refundId);
      if (!refund) return rejected(command, "REFUND_NOT_FOUND");
      const allowed = effectivePolicy.refundWorkflow.transitions[refund.status] ?? [];
      if (!allowed.includes(nextStatus)) {
        return rejected(command, "INVALID_REFUND_STATUS_TRANSITION", {
          currentStatus: refund.status,
          requestedStatus: nextStatus,
        });
      }
      const transition = {
        from: refund.status,
        status: nextStatus,
        evidenceRef,
        changedAt: asIso(now),
        functionId: "F109",
        syntheticOnly: true,
        realMoneyMoved: false,
      };
      refund.status = nextStatus;
      refund.history.push(transition);
      state.refundEvents.push({ refundId, ...clone(transition) });
      return succeeded(command, {
        refundId,
        status: refund.status,
        history: clone(refund.history),
        evidenceRef,
        cashDisbursementEnabled: false,
        settlementMode: effectivePolicy.refundWorkflow.settlementMode,
        realMoneyMoved: false,
      });
    });
  }

  function readSettlementEligibility(command) {
    const inputError = validateReadCommand(command, FinLedgerOperation.F108_SETTLEMENT_ELIGIBILITY_READ, ["settlementRefId"]);
    if (inputError) return rejected(command, inputError);
    if (!isOpaqueId(command.payload.settlementRefId)) return rejected(command, "INVALID_REQUEST");
    counters.settlementEligibilityReads += 1;
    return succeeded(command, {
      settlementRefId: command.payload.settlementRefId,
      evaluationStatus: "NOT_CONFIGURED",
      eligible: false,
      releaseAllowed: false,
      reasonCode: "J42_OPEN_POLICY_UNCONFIGURED",
      functionId: "F108",
      realMoneyMoved: false,
    });
  }

  function cashOutVoucher(command) {
    const inputError = validateReadCommand(command, VoucherOperation.F424_VOUCHER_CASH_OUT, ["voucherId", "amountMinor"]);
    if (inputError) return rejected(command, inputError);
    if (!isOpaqueId(command.payload.voucherId) || !isMinor(command.payload.amountMinor, { allowZero: false })) {
      return rejected(command, "INVALID_REQUEST");
    }
    return runIdempotent(command, () => rejected(command, "VOUCHER_CASH_OUT_PROHIBITED", {
      realMoneyMoved: false,
      balanceChanged: false,
    }));
  }

  function transferVoucher(command) {
    const inputError = validateReadCommand(command, VoucherOperation.F424_VOUCHER_TRANSFER, ["voucherId", "targetVoucherId", "amountMinor"]);
    if (inputError) return rejected(command, inputError);
    if (
      !isOpaqueId(command.payload.voucherId) ||
      !isOpaqueId(command.payload.targetVoucherId) ||
      !isMinor(command.payload.amountMinor, { allowZero: false })
    ) return rejected(command, "INVALID_REQUEST");
    return runIdempotent(command, () => rejected(command, "VOUCHER_BALANCE_TRANSFER_PROHIBITED", {
      realMoneyMoved: false,
      balanceChanged: false,
    }));
  }

  function readIdempotency(command) {
    validateCommandEnvelope(command);
    // Do not replay a prior successful F419/F420 or reconcile result around the
    // hold. An old effect may exist, so report Unknown instead of rejecting it.
    if (!trustedFinalPriceAuthorityAvailable() && [PayOperation.F419_PAYMENT_REFERENCE_CREATE, PayOperation.F420_PAYMENT_EXECUTE, PayOperation.F420_PAYMENT_RECONCILE].includes(command.operation)) {
      const prior = idempotencyReplay(command);
      if (prior.handled) return prior.outcome.status === OutcomeStatus.Rejected ? clone(prior.outcome) : unknown(command, "FINAL_PRICE_AUTHORITY_UNAVAILABLE", { confirmationAllowed: false, reconciliationRequired: true });
    }
    const replay = idempotencyReplay(command);
    return replay.handled ? clone(replay.outcome) : null;
  }

  function recordSyntheticSupplementEvidence(evidence) {
    if (!isRecord(evidence) || !hasOnlyKeys(evidence, [
      "evidenceRef",
      "paymentReferenceId",
      "paymentIdempotencyKey",
      "selectionId",
      "methodCode",
      "amountMinor",
    ])) throw new TypeError("synthetic supplement evidence has an invalid shape");
    if (
      !isOpaqueId(evidence.evidenceRef) ||
      !isOpaqueId(evidence.paymentReferenceId) ||
      !isOpaqueId(evidence.paymentIdempotencyKey) ||
      !isOpaqueId(evidence.selectionId) ||
      !isOpaqueId(evidence.methodCode) ||
      !isMinor(evidence.amountMinor, { allowZero: false })
    ) throw new TypeError("synthetic supplement evidence is not verifiable");
    if (state.supplementEvidence.has(evidence.evidenceRef)) throw new TypeError("synthetic evidenceRef must be unique");
    state.supplementEvidence.set(evidence.evidenceRef, {
      ...clone(evidence),
      syntheticOnly: true,
      usedByPaymentKey: null,
      createdAt: asIso(now),
    });
    return clone(state.supplementEvidence.get(evidence.evidenceRef));
  }

  function seedRefund({
    refundId,
    status = RefundStatus.Requested,
    sourcePaymentReferenceId = null,
    amountMinor = null,
  }) {
    if (!isOpaqueId(refundId) || !REFUND_STATUS_VALUES.has(status)) throw new TypeError("seed refund requires an ID and a known status");
    if (state.refundCases.has(refundId)) throw new TypeError("refundId must be unique");
    if (amountMinor !== null && !isMinor(amountMinor, { allowZero: false })) throw new TypeError("refund amount must be positive integer millimes");
    if (sourcePaymentReferenceId !== null && !isOpaqueId(sourcePaymentReferenceId)) throw new TypeError("source payment reference must be an opaque ID");
    const refund = {
      refundId,
      status,
      sourcePaymentReferenceId,
      amountMinor,
      currencyCode: CURRENCY,
      history: [{
        from: null,
        status,
        evidenceRef: "synthetic-fixture",
        changedAt: asIso(now),
        functionId: "F109",
        syntheticOnly: true,
        realMoneyMoved: false,
      }],
    };
    state.refundCases.set(refundId, refund);
    return clone(refund);
  }

  function getSnapshot() {
    return {
      vouchers: [...state.vouchers.values()].map(clone),
      topUpIntents: [...state.topUpIntents.values()].map(clone),
      paymentReferences: [...state.paymentReferences.values()].map(({ snapshotHash: _hash, ...reference }) => clone(reference)),
      paymentAttempts: [...state.paymentAttempts.values()].map(clone),
      movements: state.movements.map(clone),
      collectionMatches: state.collectionMatches.map(clone),
      supplementEvidence: [...state.supplementEvidence.values()].map(clone),
      refunds: [...state.refundCases.values()].map(clone),
      refundEvents: state.refundEvents.map(clone),
      idempotency: [...state.idempotency.entries()].map(([key, record]) => ({
        key,
        payloadHash: record.payloadHash,
        outcome: clone(record.outcome),
      })),
      counters: { ...counters },
    };
  }

  const port = Object.freeze({
    readBalance,
    requestTopUp,
    readRefundStatus,
    advanceRefundStatus,
    createVoucher,
    activateVoucher,
    createPaymentReference,
    executeSplitPayment,
    reconcileSplitPayment,
    markPaymentReconciliationRequired,
    acknowledgeCommercePaymentMatch,
    readPaymentReference,
    readSettlementEligibility,
    cashOutVoucher,
    transferVoucher,
    lookupIdempotency: readIdempotency,
  });

  return Object.freeze({
    port,
    counters,
    recordSyntheticSupplementEvidence,
    seedRefund,
    getSnapshot,
  });
}
