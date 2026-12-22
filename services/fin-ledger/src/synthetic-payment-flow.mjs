import { isSyntheticFinRuntime } from './commerce-decision-client.mjs';

const unknown = (referenceId,attemptKey,reasonCode) => ({status:'UNKNOWN',referenceId,attemptKey,reasonCode,reconciliationRequired:true,syntheticOnly:true,realMoneyMoved:false});

// Isolated sandbox coordinator, NOT wired to Sprint 2 or a production endpoint.
// FIN and Commerce retain separate local transactions; a retry uses the same input.
// The flow ends at FIN's durable decision. The outbox worker, not this caller,
// carries that decision to Commerce.
export function createSyntheticPaymentFlow({fin,commerce}) {
  if (!isSyntheticFinRuntime(fin) || !commerce || typeof commerce.recordMatchedPayment !== 'function')
    throw new TypeError('Synthetic flow requires an authenticated FIN runtime and a Commerce port');

  async function hold(referenceId,attemptKey,reasonCode) {
    try {
      const outcome=await fin.markReconciliationRequired({referenceId,attemptKey});
      if (outcome?.status === 'FINALIZED' || outcome?.status === 'RELEASED') return outcome;
    } catch { /* a pending reservation is never released on an error */ }
    return unknown(referenceId,attemptKey,reasonCode);
  }

  async function execute({reservation,commerceCommand} = {}) {
    const referenceId=reservation?.referenceId, attemptKey=reservation?.idempotencyKey;
    if (!reservation || !commerceCommand || reservation.syntheticOnly !== true || commerceCommand.syntheticOnly !== true ||
      referenceId !== commerceCommand.paymentReferenceId || attemptKey !== commerceCommand.idempotencyKey ||
      !Number.isSafeInteger(reservation.voucherMinor) || !Number.isSafeInteger(reservation.supplementMinor) ||
      reservation.voucherMinor < 0 || reservation.supplementMinor < 0 ||
      !Number.isSafeInteger(reservation.voucherMinor + reservation.supplementMinor) ||
      reservation.voucherMinor + reservation.supplementMinor !== commerceCommand.amountMinor) {
      return {status:'REJECTED',reasonCode:'SYNTHETIC_INPUT_MISMATCH'};
    }
    let reserved;
    try { reserved=await fin.reservePayment(reservation); }
    catch { return unknown(referenceId,attemptKey,'FIN_RESERVE_UNKNOWN'); }
    if (reserved?.status === 'FINALIZED' || reserved?.status === 'RELEASED' || reserved?.status === 'REJECTED') return reserved;
    if (reserved?.status !== 'RESERVED') return unknown(referenceId,attemptKey,'FIN_RESERVE_UNVERIFIED');
    let attempt;
    try { attempt=await fin.readReservedAttempt({referenceId,attemptKey}); }
    catch { return hold(referenceId,attemptKey,'FIN_READ_UNKNOWN'); }
    if (!attempt || attempt.referenceStatus !== 'RESERVED' || attempt.reservationState !== 'RESERVED' ||
      attempt.orderId !== commerceCommand.orderId || attempt.paymentRevision !== commerceCommand.paymentRevision ||
      attempt.amountMinor !== commerceCommand.amountMinor || attempt.currencyCode !== commerceCommand.currencyCode) {
      return hold(referenceId,attemptKey,'FIN_COMMERCE_INPUT_MISMATCH');
    }
    if (!Number.isSafeInteger(reserved.fence) || !Number.isSafeInteger(reserved.intentSeq)) return hold(referenceId,attemptKey,'FIN_FENCE_MISSING');
    let decision;
    try { decision=await commerce.recordMatchedPayment({...commerceCommand,fence:reserved.fence,intentSeq:reserved.intentSeq}); }
    catch { return hold(referenceId,attemptKey,'COMMERCE_RECEIPT_UNKNOWN'); }
    if (decision?.status === 'RECEIPT') {
      try {
        const outcome=await fin.finalizePayment({referenceId,attemptKey,commerceReceipt:decision});
        if (outcome?.status === 'FINALIZED') return outcome;
      } catch { /* commit may have happened; reconcile, never repeat blindly */ }
      return hold(referenceId,attemptKey,'FIN_FINALIZE_UNKNOWN');
    }
    if (decision?.status === 'REJECTED') {
      // Only FIN may turn this into a release; without its decision it is a hold.
      try {
        const outcome=await fin.releaseAfterConfirmedFailure({referenceId,attemptKey});
        if (outcome?.status === 'RELEASED') return outcome;
      } catch { /* no confirmed release; keep the hold */ }
      return hold(referenceId,attemptKey,'COMMERCE_REJECTION_UNVERIFIED');
    }
    return hold(referenceId,attemptKey,'COMMERCE_RECEIPT_UNKNOWN');
  }
  return Object.freeze({execute,reconcile:execute});
}
