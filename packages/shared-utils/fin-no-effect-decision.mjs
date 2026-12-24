import { defineSignedMessage, opaque, positive } from './signed-message.mjs';

// A FIN authority's decision that one exact attempt had no effect. It is the only
// input that can release a hold, and it is signed with a key of its own: neither
// the service that asks for the release nor the result signer can issue it.
// Services only verify; no service composition holds the decision private key.
const STATUSES = new Set(['NO_EFFECT', 'CANCELLED_NO_EFFECT']);
const iso = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
const message = defineSignedMessage({
  name: 'FIN no-effect decision', domain: 'click26.fin-no-effect-decision.v1', bodyKey: 'decision',
  fields: ['decisionVersion', 'decisionId', 'referenceId', 'attemptKey', 'orderId', 'paymentRevision', 'fence', 'intentSeq',
    'amountMinor', 'currencyCode', 'status', 'decidedAt', 'syntheticOnly'],
  valid: decision => decision.decisionVersion === 1 &&
    ['decisionId', 'referenceId', 'attemptKey', 'orderId', 'paymentRevision'].every(k => opaque(decision[k])) &&
    ['fence', 'intentSeq', 'amountMinor'].every(k => positive(decision[k])) &&
    decision.currencyCode === 'TND' && STATUSES.has(decision.status) && iso(decision.decidedAt) && decision.syntheticOnly === true,
});

export const createNoEffectDecisionSigner = message.createSigner;
export const createNoEffectDecisionVerifier = message.createVerifier;
export const isNoEffectDecisionVerifier = message.isVerifier;
