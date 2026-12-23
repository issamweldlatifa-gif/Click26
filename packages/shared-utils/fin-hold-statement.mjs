import { SealPurpose } from './database-seal.mjs';
import { defineSignedMessage, opaque, positive } from './signed-message.mjs';

// FIN's statement that one attempt holds a reservation. FIN builds it from its own
// committed rows, never from caller input, and it is the only request for which
// Commerce records a receipt or a rejection. mTLS identifies the caller; this
// statement proves that the reference, the attempt and the fence are FIN's, also
// to the Commerce database. It has no expiry: the fence and the revision decide
// whether it is still current. Synthetic sandbox only.
const message = defineSignedMessage({
  name: 'FIN hold statement', domain: 'click26.fin-hold.v1', bodyKey: 'hold', sealPurpose: SealPurpose.FinHold,
  fields: ['holdVersion', 'referenceId', 'attemptKey', 'orderId', 'paymentRevision', 'fence', 'intentSeq', 'amountMinor', 'currencyCode',
    'priceApprovalId', 'priceApprovalFingerprint', 'syntheticOnly'],
  valid: hold => hold.holdVersion === 1 && ['referenceId', 'attemptKey', 'orderId', 'paymentRevision', 'priceApprovalId'].every(k => opaque(hold[k])) &&
    ['fence', 'intentSeq', 'amountMinor'].every(k => positive(hold[k])) && hold.currencyCode === 'TND' && hold.syntheticOnly === true &&
    /^[a-f0-9]{64}$/.test(hold.priceApprovalFingerprint),
});

export const createFinHoldSigner = message.createSigner;
export const createFinHoldVerifier = message.createVerifier;
export const finHoldFingerprint = message.fingerprint;
export const isFinHoldSigner = message.isSigner;
export const isFinHoldVerifier = message.isVerifier;
