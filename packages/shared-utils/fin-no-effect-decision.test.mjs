import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createNoEffectDecisionSigner, createNoEffectDecisionVerifier, isNoEffectDecisionVerifier } from './fin-no-effect-decision.mjs';
import { SealPurpose, createDatabaseSealer } from './database-seal.mjs';
import { createFinResultSigner, createFinResultVerifier } from './fin-result-event.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ format: 'pem', type: 'spki' }).toString(), privateKeyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const signer = createNoEffectDecisionSigner({ privateKeyPem, keyId: 'key' }), verifier = createNoEffectDecisionVerifier({ publicKeyPem, keyId: 'key' });
const decision = { decisionVersion: 1, decisionId: 'decision', referenceId: 'ref', attemptKey: 'attempt', orderId: 'order', paymentRevision: 'revision', fence: 1, intentSeq: 1,
  amountMinor: 100, currencyCode: 'TND', status: 'NO_EFFECT', decidedAt: '2026-01-01T00:00:00.000Z', syntheticOnly: true };

test('a no-effect decision is bound to every field and cannot express another outcome', () => {
  const sealed = signer.seal(decision);
  assert.deepEqual(verifier.open(sealed), decision);
  const changes = { decisionId: 'x', referenceId: 'x', attemptKey: 'x', orderId: 'x', paymentRevision: 'x', fence: 2, intentSeq: 2, amountMinor: 1, status: 'CANCELLED_NO_EFFECT', decidedAt: '2026-01-02T00:00:00.000Z' };
  for (const [field, value] of Object.entries(changes)) assert.equal(verifier.open({ ...sealed, decision: { ...decision, [field]: value } }), null, field);
  for (const change of [{ status: 'SUCCEEDED' }, { status: 'UNKNOWN' }, { decidedAt: 'yesterday' }, { syntheticOnly: false }, { fence: 0 }, { extra: 1 }]) assert.throws(() => signer.seal({ ...decision, ...change }), TypeError);
  assert.equal(isNoEffectDecisionVerifier({ ...verifier }), false);
});

test('a signature of one message type is never valid for another, even with the same key', () => {
  const event = { eventVersion: 1, referenceId: 'ref', attemptKey: 'attempt', orderId: 'order', paymentRevision: 'revision', fence: 1, intentSeq: 1, resultVersion: 1,
    amountMinor: 100, currencyCode: 'TND', status: 'NO_EFFECT', priceApprovalId: 'approval', priceApprovalFingerprint: 'a'.repeat(64), syntheticOnly: true };
  const databaseSealer = createDatabaseSealer({ purpose: SealPurpose.FinResult, keyId: 'seal', secret: Buffer.alloc(32, 1) });
  const result = createFinResultSigner({ privateKeyPem, keyId: 'key', databaseSealer }).seal(event);
  assert.equal(verifier.open(result), null);
  assert.equal(verifier.open({ keyId: 'key', decision, signature: result.signature }), null);
  assert.equal(createFinResultVerifier({ publicKeyPem, keyId: 'key' }).open({ keyId: 'key', event, signature: signer.seal(decision).signature, seal: result.seal }), null);
  // The same key under two names is still recognised as one key.
  assert.equal(createFinResultSigner({ privateKeyPem, keyId: 'other-name', databaseSealer }).keyFingerprint, verifier.keyFingerprint);
});
