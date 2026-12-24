import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { SealPurpose, createDatabaseSealer } from './database-seal.mjs';
import { createFinHoldSigner, createFinHoldVerifier, finHoldFingerprint, isFinHoldSigner, isFinHoldVerifier } from './fin-hold-statement.mjs';
import { createFinResultSigner } from './fin-result-event.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const privateKeyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(), secret = Buffer.alloc(32, 7);
const databaseSealer = createDatabaseSealer({ purpose: SealPurpose.FinHold, keyId: 'seal-key', secret });
const signer = createFinHoldSigner({ privateKeyPem, keyId: 'fin-key', databaseSealer });
const verifier = createFinHoldVerifier({ publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(), keyId: 'fin-key' });
const hold = { holdVersion: 1, referenceId: 'ref', attemptKey: 'attempt', orderId: 'order', paymentRevision: 'revision', fence: 1, intentSeq: 1, amountMinor: 100,
  currencyCode: 'TND', priceApprovalId: 'approval', priceApprovalFingerprint: 'a'.repeat(64), syntheticOnly: true };

test('a hold statement binds every field, and any changed field breaks it', () => {
  const sealed = signer.seal(hold);
  assert.deepEqual(verifier.open(sealed), hold);
  assert.deepEqual(sealed.seal, databaseSealer.seal(finHoldFingerprint(hold)));
  const changes = { referenceId: 'x', attemptKey: 'x', orderId: 'x', paymentRevision: 'x', fence: 2, intentSeq: 2, amountMinor: 101, priceApprovalId: 'x', priceApprovalFingerprint: 'b'.repeat(64) };
  assert.deepEqual([...Object.keys(changes), 'holdVersion', 'currencyCode', 'syntheticOnly'].sort(), Object.keys(hold).sort());
  for (const [field, value] of Object.entries(changes)) {
    assert.equal(verifier.open({ ...sealed, hold: { ...hold, [field]: value } }), null, field);
    assert.notEqual(finHoldFingerprint({ ...hold, [field]: value }), finHoldFingerprint(hold), field);
  }
});

test('a hold statement cannot be made for unusable values or without its own seal', () => {
  for (const change of [{ holdVersion: 2 }, { fence: 0 }, { fence: null }, { fence: Number.MAX_SAFE_INTEGER + 1 }, { intentSeq: 1.5 }, { amountMinor: 0 }, { currencyCode: 'EUR' }, { syntheticOnly: false }, { orderId: '' }, { extra: 1 }])
    assert.throws(() => signer.seal({ ...hold, ...change }), TypeError, JSON.stringify(change));
  const other = createDatabaseSealer({ purpose: SealPurpose.FinResult, keyId: 'seal-key', secret });
  assert.throws(() => createFinHoldSigner({ privateKeyPem, keyId: 'fin-key', databaseSealer: other }), /database sealer/);
  assert.notEqual(other.seal(finHoldFingerprint(hold)).mac, databaseSealer.seal(finHoldFingerprint(hold)).mac);
});

test('a FIN result made with the same key is not a hold statement, and look-alikes are refused', () => {
  const event = { eventVersion: 1, referenceId: 'ref', attemptKey: 'attempt', orderId: 'order', paymentRevision: 'revision', fence: 1, intentSeq: 1, resultVersion: 1,
    amountMinor: 100, currencyCode: 'TND', status: 'NO_EFFECT', priceApprovalId: 'approval', priceApprovalFingerprint: 'a'.repeat(64), syntheticOnly: true };
  const result = createFinResultSigner({ privateKeyPem, keyId: 'fin-key', databaseSealer: createDatabaseSealer({ purpose: SealPurpose.FinResult, keyId: 'seal-key', secret }) }).seal(event);
  for (const bad of [undefined, null, [], hold, result, { ...result, hold }, { keyId: 'fin-key', hold, signature: result.signature, seal: result.seal }, { ...signer.seal(hold), extra: 1 }]) assert.equal(verifier.open(bad), null);
  assert.equal(isFinHoldSigner(signer), true); assert.equal(isFinHoldVerifier(verifier), true);
  assert.equal(isFinHoldSigner({ ...signer }), false); assert.equal(isFinHoldVerifier({ ...verifier }), false);
});
