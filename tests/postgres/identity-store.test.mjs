import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool, migrate } from '@c26/pg-store';
import { createIdentityPostgresStore } from '../../apps/api/src/modules/identity/identity-postgres-store.js';
import { identityMigrations } from '../../apps/api/src/modules/identity/migrations.mjs';

// CI PostgreSQL job only: exercises createIdentityPostgresStore itself (no raw
// SQL substitutes). The runtime pool is handed to the store so this file owns
// its lifecycle, matching tests/postgres/stores.test.mjs.
const migrationUrl = process.env.IDENTITY_MIGRATION_DATABASE_URL;
const runtimeUrl = process.env.IDENTITY_DATABASE_URL;
if (!migrationUrl || !runtimeUrl) throw new Error('IDENTITY_MIGRATION_DATABASE_URL and IDENTITY_DATABASE_URL are required; use disposable test databases');
const migrationPool = createPool(migrationUrl);
const runtimePool = createPool(runtimeUrl);
const store = createIdentityPostgresStore(runtimePool);
after(async () => { await migrationPool.end(); await runtimePool.end(); });

const suffix = () => randomUUID().replace(/-/g, '').slice(0, 12);
const freshPhone = () => `+216${randomUUID().replace(/\D/g, '').slice(0, 8).padStart(8, '0')}`;
const nowMs = () => Date.now();

before(async () => {
  await migrate(migrationPool, 'identity', identityMigrations);
});

async function createAccount(phoneNumber = freshPhone()) {
  const at = nowMs();
  return store.insertAccountIfAbsent({
    id: `acc-${suffix()}`,
    phoneNumber,
    passkeyEnrolled: false,
    createdAt: at,
    updatedAt: at,
  });
}

test('duplicate account creation returns the one existing account', async () => {
  const phone = freshPhone();
  const first = await createAccount(phone);
  const at = nowMs();
  const second = await store.insertAccountIfAbsent({
    id: `acc-${suffix()}`,
    phoneNumber: phone,
    passkeyEnrolled: false,
    createdAt: at,
    updatedAt: at,
  });
  assert.equal(second.id, first.id);
  assert.equal((await store.findAccountByPhone(phone)).id, first.id);
});

test('OTP challenge replacement invalidates the previous and attempts are counted', async () => {
  const account = await createAccount();
  const at = nowMs();
  const makeChallenge = (id, createdAt) => ({
    id,
    accountId: account.id,
    codeHash: `hash-${suffix()}`,
    purpose: 'enrollment',
    attempts: 0,
    expiresAt: createdAt + 60 * 1000,
    consumedAt: null,
    createdAt,
  });
  const first = makeChallenge(`otp-${suffix()}`, at);
  const second = makeChallenge(`otp-${suffix()}`, at + 1000);
  await store.replaceOtpChallenge(account.id, at, first);
  await store.replaceOtpChallenge(account.id, at + 1000, second);
  const latest = await store.findLatestOtpChallenge(account.id);
  assert.equal(latest.id, second.id);

  let failure = await store.recordOtpFailure(second.id, at + 2000, 5);
  assert.deepEqual(failure, { attempts: 1, consumed: false });
  failure = await store.recordOtpFailure(second.id, at + 3000, 5);
  assert.deepEqual(failure, { attempts: 2, consumed: false });
  await store.recordOtpFailure(second.id, at + 4000, 5);
  await store.recordOtpFailure(second.id, at + 5000, 5);
  failure = await store.recordOtpFailure(second.id, at + 6000, 5);
  assert.deepEqual(failure, { attempts: 5, consumed: true });

  const consumed = await store.findLatestOtpChallenge(account.id);
  assert.equal(consumed.attempts, 5);
  assert.notEqual(consumed.consumedAt, null);
});

test('session token hash is stored and the session is revocable', async () => {
  const account = await createAccount();
  const at = nowMs();
  const tokenHash = `token-hash-${suffix()}`;
  await store.insertSession({
    id: `ses-${suffix()}`,
    accountId: account.id,
    tokenHash,
    createdAt: at,
    expiresAt: at + 60 * 1000,
    lastSeenAt: at,
    revokedAt: null,
  });
  const found = await store.findSessionByTokenHash(tokenHash);
  assert.equal(found.accountId, account.id);
  assert.equal(found.tokenHash, tokenHash);
  assert.equal('token' in found, false);
  assert.equal(found.revokedAt, null);

  await store.revokeSession(found.id, at + 1000);
  const revoked = await store.findSessionByTokenHash(tokenHash);
  assert.notEqual(revoked.revokedAt, null);
});

test('passkey credential: duplicate rejected, account listing, counter update', async () => {
  const account = await createAccount();
  const at = nowMs();
  const credential = {
    id: `pk-${suffix()}`,
    accountId: account.id,
    credentialId: `cred-${suffix()}`,
    publicKey: Buffer.from(`public-key-${suffix()}`),
    counter: 3,
    transports: ['internal'],
    aaguid: 'fake-aaguid',
    createdAt: at,
    lastUsedAt: null,
  };
  await store.insertPasskeyCredential(credential);
  await assert.rejects(
    store.insertPasskeyCredential({ ...credential, id: `pk-${suffix()}` }),
    /duplicate|unique|PASSKEY_CREDENTIAL_EXISTS/i,
  );

  const listed = await store.listPasskeyCredentials(account.id);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].credentialId, credential.credentialId);
  assert.equal(listed[0].counter, 3);
  assert.deepEqual(listed[0].transports, ['internal']);

  const fetched = await store.getPasskeyCredentialByCredentialId(credential.credentialId);
  assert.equal(fetched.id, credential.id);
  assert.equal(Buffer.from(fetched.publicKey).toString('utf8'), credential.publicKey.toString('utf8'));

  await store.updatePasskeyCredentialCounter(credential.id, 7, at + 5000);
  const updated = await store.getPasskeyCredentialByCredentialId(credential.credentialId);
  assert.equal(updated.counter, 7);
  assert.equal(updated.lastUsedAt, at + 5000);
});

test('passkey challenge is consumed exactly once and enrollment flag is set', async () => {
  const account = await createAccount();
  const at = nowMs();
  const challenge = {
    id: `pkch-${suffix()}`,
    accountId: account.id,
    purpose: 'authentication',
    challenge: `challenge-${suffix()}`,
    expiresAt: at + 60 * 1000,
    consumedAt: null,
    createdAt: at,
  };
  await store.insertPasskeyChallenge(challenge);
  assert.equal(await store.consumePasskeyChallenge(challenge.id, at + 1000), true);
  assert.equal(await store.consumePasskeyChallenge(challenge.id, at + 2000), false);
  const consumed = await store.getPasskeyChallenge(challenge.id);
  assert.equal(consumed.consumedAt, at + 1000);
  assert.equal(consumed.purpose, 'authentication');

  await store.markPasskeyEnrolled(account.id, at + 3000);
  const enrolled = await store.findAccountById(account.id);
  assert.equal(enrolled.passkeyEnrolled, true);
});
