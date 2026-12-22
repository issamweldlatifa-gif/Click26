import { defineSignedMessage, opaque, positive } from './signed-message.mjs';

// Versioned FIN terminal-result message. FIN signs it inside its own database
// transaction; Commerce verifies the signature before reading any field. mTLS
// protects the transport, this signature protects the message at rest and on
// replay. Synthetic sandbox only: key custody and rotation are not designed.
export const FinTerminalStatus = Object.freeze({
  Succeeded: 'SUCCEEDED',
  NoEffect: 'NO_EFFECT',
  CancelledNoEffect: 'CANCELLED_NO_EFFECT',
});
const STATUSES = new Set(Object.values(FinTerminalStatus));
const message = defineSignedMessage({
  name: 'FIN terminal result', domain: 'click26.fin-terminal-result.v1', bodyKey: 'event',
  fields: ['eventVersion', 'referenceId', 'attemptKey', 'orderId', 'paymentRevision', 'fence', 'intentSeq', 'resultVersion',
    'amountMinor', 'currencyCode', 'status', 'priceApprovalId', 'priceApprovalFingerprint', 'syntheticOnly'],
  valid: event => event.eventVersion === 1 &&
    ['referenceId', 'attemptKey', 'orderId', 'paymentRevision', 'priceApprovalId'].every(k => opaque(event[k])) &&
    ['fence', 'intentSeq', 'resultVersion', 'amountMinor'].every(k => positive(event[k])) &&
    event.currencyCode === 'TND' && STATUSES.has(event.status) && event.syntheticOnly === true && /^[a-f0-9]{64}$/.test(event.priceApprovalFingerprint),
});

export const createFinResultSigner = message.createSigner;
export const createFinResultVerifier = message.createVerifier;
export const finResultFingerprint = message.fingerprint;
export const isFinResultSigner = message.isSigner;
export const isFinResultVerifier = message.isVerifier;
