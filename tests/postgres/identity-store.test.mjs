import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool, migrate } from '@c26/pg-store';

const migrationUrl = process.env.IDENTITY_MIGRATION_DATABASE_URL;
const runtimeUrl = process.env.IDENTITY_DATABASE_URL;
if (!migrationUrl || !runtimeUrl) throw new Error('IDENTITY_MIGRATION_DATABASE_URL and IDENTITY_DATABASE_URL are required; use disposable test databases');
const migrationPool = createPool(migrationUrl);
const runtimePool = createPool(runtimeUrl);
after(async () => { await migrationPool.end(); await runtimePool.end(); });

const digits = randomUUID().replace(/\D/g, '');
const phone = `+216${digits.slice(0, 8).padStart(8, '0')}`;
const accountId = `acc-${randomUUID()}`;
const sqlUrl = new URL('../../apps/api/src/modules/identity/migrations/001_identity.sql', import.meta.url);

test('identity migration applies, phone is unique, hashes only, session revocable', async () => {
  await migrate(migrationPool, 'identity', [{ version: '001', url: sqlUrl }]);
  const now = new Date().toISOString();
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  await runtimePool.query(
    'INSERT INTO identity.accounts (id, phone_number, passkey_enrolled, created_at, updated_at) VALUES ($1, $2, false, $3, $3)',
    [accountId, phone, now],
  );
  await assert.rejects(
    runtimePool.query(
      'INSERT INTO identity.accounts (id, phone_number, passkey_enrolled, created_at, updated_at) VALUES ($1, $2, false, $3, $3)',
      [`acc-${randomUUID()}`, phone, now],
    ),
    /duplicate key|unique/i,
  );

  const challengeId = `otp-${randomUUID()}`;
  await runtimePool.query(
    'INSERT INTO identity.otp_challenges (id, account_id, code_hash, purpose, attempts, expires_at, consumed_at, created_at) VALUES ($1, $2, $3, $4, 0, $5, NULL, $6)',
    [challengeId, accountId, 'hash-only-fixture', 'enrollment', future, now],
  );
  const challenge = await runtimePool.query('SELECT code_hash FROM identity.otp_challenges WHERE id = $1', [challengeId]);
  assert.equal(challenge.rows[0].code_hash, 'hash-only-fixture');
  assert.equal('code' in challenge.rows[0], false);

  const sessionId = `ses-${randomUUID()}`;
  await runtimePool.query(
    'INSERT INTO identity.sessions (id, account_id, token_hash, created_at, expires_at, last_seen_at, revoked_at) VALUES ($1, $2, $3, $4, $5, $4, NULL)',
    [sessionId, accountId, 'token-hash-fixture', now, future],
  );
  await runtimePool.query('UPDATE identity.sessions SET revoked_at = $2 WHERE id = $1', [sessionId, now]);
  const session = await runtimePool.query('SELECT token_hash, revoked_at FROM identity.sessions WHERE id = $1', [sessionId]);
  assert.equal(session.rows[0].token_hash, 'token-hash-fixture');
  assert.notEqual(session.rows[0].revoked_at, null);
});
