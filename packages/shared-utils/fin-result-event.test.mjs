import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { SealPurpose, createDatabaseSealer, databaseSealKey } from './database-seal.mjs';
import { createFinResultSigner, createFinResultVerifier, finResultFingerprint, isFinResultSigner, isFinResultVerifier } from './fin-result-event.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ format: 'pem', type: 'spki' }).toString();
const databaseSealer = createDatabaseSealer({ purpose: SealPurpose.FinResult, keyId: 'seal-key', secret: Buffer.alloc(32, 7) });
const signer = createFinResultSigner({ privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(), keyId: 'fin-key', databaseSealer });
const verifier = createFinResultVerifier({ publicKeyPem, keyId: 'fin-key' });
const event = { eventVersion: 1, referenceId: 'ref', attemptKey: 'attempt', orderId: 'order', paymentRevision: 'revision', fence: 1, intentSeq: 1, resultVersion: 1,
  amountMinor: 100, currencyCode: 'TND', status: 'SUCCEEDED', priceApprovalId: 'approval', priceApprovalFingerprint: 'a'.repeat(64), syntheticOnly: true };

test('a sealed FIN result survives storage key reordering and any changed field breaks it', () => {
  const sealed = signer.seal(event);
  assert.deepEqual(verifier.open(sealed), event);
  const reordered = Object.fromEntries(Object.entries(event).reverse());
  assert.deepEqual(verifier.open({ ...sealed, event: reordered }), event);
  assert.equal(finResultFingerprint(reordered), finResultFingerprint(event));
  const changes = { referenceId: 'x', attemptKey: 'x', orderId: 'x', paymentRevision: 'x', fence: 2, intentSeq: 2, resultVersion: 2, amountMinor: 101, status: 'NO_EFFECT', priceApprovalId: 'x', priceApprovalFingerprint: 'b'.repeat(64) };
  for (const [field, value] of Object.entries(changes)) assert.equal(verifier.open({ ...sealed, event: { ...event, [field]: value } }), null, field);
});

test('malformed, foreign and unsigned envelopes are refused without throwing', () => {
  const sealed = signer.seal(event), foreign = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  for (const bad of [undefined, null, [], event, { ...sealed, keyId: 'other' }, { ...sealed, extra: 1 }, { ...sealed, signature: '' }, { ...sealed, event: { ...event, extra: 1 } },
    createFinResultSigner({ privateKeyPem: foreign, keyId: 'fin-key', databaseSealer }).seal(event)]) assert.equal(verifier.open(bad), null);
  for (const change of [{ status: 'UNKNOWN' }, { status: 'REJECTED' }, { syntheticOnly: false }, { currencyCode: 'EUR' }, { amountMinor: 0 }, { fence: null }]) assert.throws(() => signer.seal({ ...event, ...change }), TypeError);
});

test('look-alikes are not accepted as a signer or verifier', () => {
  assert.equal(isFinResultSigner(signer), true); assert.equal(isFinResultVerifier(verifier), true);
  assert.equal(isFinResultSigner({ ...signer }), false); assert.equal(isFinResultVerifier({ ...verifier }), false);
  assert.throws(() => createFinResultVerifier({ publicKeyPem }), TypeError);
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'pem', type: 'spki' }).toString();
  assert.throws(() => createFinResultVerifier({ publicKeyPem: rsa, keyId: 'fin-key' }), /Ed25519/);
});

test('a database seal covers one purpose and one event, and matches the key blocks a database checks', () => {
  const secret = Buffer.alloc(32, 7), result = { purpose: SealPurpose.FinResult, keyId: 'seal-key', secret };
  const fingerprint = finResultFingerprint(event), seal = createDatabaseSealer(result).seal(fingerprint);
  assert.deepEqual(signer.seal(event).seal, seal);
  const { innerKey, outerKey } = databaseSealKey(result), sha = (...parts) => createHash('sha256').update(Buffer.concat(parts)).digest();
  assert.equal(sha(outerKey, sha(innerKey, Buffer.from(`click26.db-seal.v1\nfin-result\n${fingerprint}`))).toString('hex'), seal.mac);
  const acknowledgement = createDatabaseSealer({ ...result, purpose: SealPurpose.CommerceAcknowledgement });
  assert.notEqual(acknowledgement.seal(fingerprint).mac, seal.mac);
  assert.throws(() => signer.seal({ ...event, extra: 1 }), TypeError);
  const privateKeyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  for (const databaseSealer of [undefined, acknowledgement, { seal: () => seal }]) assert.throws(() => createFinResultSigner({ privateKeyPem, keyId: 'fin-key', databaseSealer }), /database sealer/);
  for (const bad of [undefined, { ...result, purpose: 'other' }, { ...result, keyId: 'a b' }, { ...result, secret: Buffer.alloc(31) }, { ...result, secret: Buffer.alloc(65) }, { ...result, secret: 'x'.repeat(32) }]) assert.throws(() => createDatabaseSealer(bad), TypeError);
  assert.throws(() => createDatabaseSealer(result).seal('not-a-fingerprint'), TypeError);
});
