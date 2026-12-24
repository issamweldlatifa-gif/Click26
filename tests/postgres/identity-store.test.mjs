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

test('concurrent OTP challenge consumption succeeds exactly once', async () => {
  const account = await createAccount();
  const at = nowMs();
  const challenge = {
    id: `otp-${suffix()}`,
    accountId: account.id,
    codeHash: `hash-${suffix()}`,
    purpose: 'enrollment',
    attempts: 0,
    expiresAt: at + 60 * 1000,
    consumedAt: null,
    createdAt: at,
  };
  await store.replaceOtpChallenge(account.id, at, challenge);

  const outcomes = await Promise.all([
    store.consumeOtpChallenge(challenge.id, at + 1000),
    store.consumeOtpChallenge(challenge.id, at + 2000),
  ]);
  assert.deepEqual(outcomes.sort(), [false, true]);
  assert.notEqual((await store.findLatestOtpChallenge(account.id)).consumedAt, null);
});

test('session token hash is stored and the session is revocable', async () => {
  const account = await createAccount();
  const at = nowMs();
  const tokenHash = `token-hash-${suffix()}`;
  await store.insertSession({
    id: `ses-${suffix()}`,
    accountId: account.id,
    authMethod: 'otp',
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

  assert.equal(await store.updatePasskeyCredentialCounter(credential.id, 7, at + 5000), true);
  const updated = await store.getPasskeyCredentialByCredentialId(credential.credentialId);
  assert.equal(updated.counter, 7);
  assert.equal(updated.lastUsedAt, at + 5000);
});

test('concurrent passkey counter updates never overwrite a higher counter', async () => {
  const account = await createAccount();
  const at = nowMs();
  const credential = {
    id: `pk-${suffix()}`,
    accountId: account.id,
    credentialId: `cred-${suffix()}`,
    publicKey: Buffer.from(`public-key-${suffix()}`),
    counter: 1,
    transports: ['internal'],
    aaguid: null,
    createdAt: at,
    lastUsedAt: null,
  };
  await store.insertPasskeyCredential(credential);

  await Promise.all([
    store.updatePasskeyCredentialCounter(credential.id, 3, at + 3000),
    store.updatePasskeyCredentialCounter(credential.id, 2, at + 2000),
  ]);
  const updated = await store.getPasskeyCredentialByCredentialId(credential.credentialId);
  assert.equal(updated.counter, 3);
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

test('auth_method is stored and returned for otp and passkey sessions', async () => {
  const account = await createAccount();
  const at = nowMs();
  for (const [method, offset] of [['otp', 1000], ['passkey', 2000]]) {
    const tokenHash = `token-hash-${suffix()}`;
    await store.insertSession({
      id: `ses-${suffix()}`,
      accountId: account.id,
      authMethod: method,
      tokenHash,
      createdAt: at + offset,
      expiresAt: at + offset + 60 * 1000,
      lastSeenAt: at + offset,
      revokedAt: null,
    });
    const found = await store.findSessionByTokenHash(tokenHash);
    assert.equal(found.authMethod, method);
  }
});

function makeRecoveryCode(accountId, createdAt) {
  return {
    id: `rec-${suffix()}`,
    accountId,
    codeHash: `code-hash-${suffix()}`,
    createdAt,
    expiresAt: createdAt + 90 * 24 * 60 * 60 * 1000,
    usedAt: null,
    invalidatedAt: null,
  };
}

test('recovery code: insert, lookup by hash, single consume, invalidation', async () => {
  const account = await createAccount();
  const at = nowMs();
  const first = makeRecoveryCode(account.id, at);
  const second = makeRecoveryCode(account.id, at + 1000);
  await store.insertRecoveryCode(first);
  await store.insertRecoveryCode(second);

  const found = await store.getRecoveryCodeByHash(first.codeHash);
  assert.equal(found.id, first.id);
  assert.equal(found.usedAt, null);

  assert.equal(await store.consumeRecoveryCode(first.id, at + 2000), true);
  assert.equal(await store.consumeRecoveryCode(first.id, at + 3000), false);
  const consumed = await store.getRecoveryCodeByHash(first.codeHash);
  assert.equal(consumed.usedAt, at + 2000);

  assert.equal(await store.invalidateRecoveryCodesForAccount(account.id, at + 4000), 1);
  assert.equal((await store.listActiveRecoveryCodes(account.id)).length, 0);
  const invalidated = await store.getRecoveryCodeByHash(second.codeHash);
  assert.equal(invalidated.invalidatedAt, at + 4000);
  assert.equal(await store.consumeRecoveryCode(second.id, at + 5000), false);
});

function makeRecoveryRequest(accountId, recoveryCodeId, createdAt) {
  return {
    id: `req-${suffix()}`,
    accountId,
    recoveryCodeId,
    status: 'pending_review',
    reviewerRef: null,
    reviewReason: null,
    createdAt,
    decidedAt: null,
    completedAt: null,
  };
}

test('recovery request lifecycle: decide once from pending, then complete from approved', async () => {
  const account = await createAccount();
  const at = nowMs();
  const code = makeRecoveryCode(account.id, at);
  await store.insertRecoveryCode(code);
  const request = makeRecoveryRequest(account.id, code.id, at + 1000);
  await store.insertRecoveryRequest(request);

  assert.equal(await store.decideRecoveryRequest(request.id, 'approved', 'reviewer-1', 'verified', at + 2000), true);
  assert.equal(await store.decideRecoveryRequest(request.id, 'rejected', 'reviewer-2', 'late', at + 3000), false);

  const decided = await store.getRecoveryRequest(request.id);
  assert.equal(decided.status, 'approved');
  assert.equal(decided.reviewerRef, 'reviewer-1');
  assert.equal(decided.reviewReason, 'verified');
  assert.equal(decided.decidedAt, at + 2000);

  assert.equal(await store.completeRecoveryRequest(request.id, at + 4000), true);
  assert.equal(await store.completeRecoveryRequest(request.id, at + 5000), false);
  const completed = await store.getRecoveryRequest(request.id);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.completedAt, at + 4000);
});

test('rejectPendingRecoveryRequests rejects only other pending requests of the account', async () => {
  const account = await createAccount();
  const at = nowMs();
  const makePending = async (offset) => {
    const code = makeRecoveryCode(account.id, at + offset);
    await store.insertRecoveryCode(code);
    const request = makeRecoveryRequest(account.id, code.id, at + offset + 500);
    await store.insertRecoveryRequest(request);
    return request;
  };
  const kept = await makePending(1000);
  const superseded = await makePending(3000);

  assert.equal(await store.rejectPendingRecoveryRequests(account.id, kept.id, at + 5000, 'superseded_by_recovery'), 1);
  assert.equal((await store.getRecoveryRequest(kept.id)).status, 'pending_review');
  const rejected = await store.getRecoveryRequest(superseded.id);
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.reviewReason, 'superseded_by_recovery');
  assert.equal(rejected.decidedAt, at + 5000);
});

test('recovery enrollment token: insert, lookup by hash, single consume', async () => {
  const account = await createAccount();
  const at = nowMs();
  const code = makeRecoveryCode(account.id, at);
  await store.insertRecoveryCode(code);
  const request = makeRecoveryRequest(account.id, code.id, at + 1000);
  await store.insertRecoveryRequest(request);
  const token = {
    id: `rtk-${suffix()}`,
    requestId: request.id,
    accountId: account.id,
    tokenHash: `token-hash-${suffix()}`,
    createdAt: at + 2000,
    expiresAt: at + 2000 + 30 * 60 * 1000,
    usedAt: null,
  };
  await store.insertRecoveryEnrollmentToken(token);

  const found = await store.getRecoveryEnrollmentTokenByHash(token.tokenHash);
  assert.equal(found.id, token.id);
  assert.equal(found.requestId, request.id);
  assert.equal(found.usedAt, null);

  assert.equal(await store.consumeRecoveryEnrollmentToken(token.id, at + 3000), true);
  assert.equal(await store.consumeRecoveryEnrollmentToken(token.id, at + 4000), false);
  const consumed = await store.getRecoveryEnrollmentTokenByHash(token.tokenHash);
  assert.equal(consumed.usedAt, at + 3000);
});

function makeRole(accountId, role, grantedAt, grantedBy = 'test-admin') {
  return {
    id: `role-${suffix()}`,
    accountId,
    role,
    grantedBy,
    grantedAt,
    revokedAt: null,
  };
}

test('roles: idempotent insert, listing, atomic revoke, re-grant after revoke', async () => {
  const account = await createAccount();
  const at = nowMs();

  const customer = await store.insertRoleIfAbsent(makeRole(account.id, 'customer', at, 'system'));
  assert.equal(customer.role, 'customer');
  assert.equal(customer.grantedBy, 'system');
  assert.equal(customer.revokedAt, null);

  // Partial unique index: a second active row for the same account+role is
  // impossible; insertRoleIfAbsent returns the existing membership.
  const duplicate = await store.insertRoleIfAbsent(makeRole(account.id, 'customer', at + 1000, 'system'));
  assert.equal(duplicate.id, customer.id);
  assert.equal((await store.listActiveRoles(account.id)).filter((r) => r.role === 'customer').length, 1);

  const seller = await store.insertRoleIfAbsent(makeRole(account.id, 'seller', at + 2000));
  assert.equal(seller.grantedBy, 'test-admin');
  const found = await store.findActiveRole(account.id, 'seller');
  assert.equal(found.id, seller.id);
  assert.deepEqual((await store.listActiveRoles(account.id)).map((r) => r.role), ['customer', 'seller']);

  assert.equal(await store.revokeRole(account.id, 'seller', at + 3000), true);
  assert.equal(await store.revokeRole(account.id, 'seller', at + 4000), false);
  assert.equal(await store.findActiveRole(account.id, 'seller'), null);
  assert.deepEqual((await store.listActiveRoles(account.id)).map((r) => r.role), ['customer']);

  // After revocation the partial index permits a fresh active membership.
  const regranted = await store.insertRoleIfAbsent(makeRole(account.id, 'seller', at + 5000));
  assert.notEqual(regranted.id, seller.id);
  assert.equal(regranted.revokedAt, null);
  assert.deepEqual((await store.listActiveRoles(account.id)).map((r) => r.role), ['customer', 'seller']);
});
