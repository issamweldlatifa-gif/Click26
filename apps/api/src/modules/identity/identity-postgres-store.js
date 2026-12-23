import { createPool, transaction } from '@c26/pg-store';

// PostgreSQL IdentityStore. Every statement stays inside the identity schema;
// schema names are never interpolated from configuration. The factory accepts
// either a connection string (the module passes IDENTITY_DATABASE_URL) or an
// existing pool, so integration tests own the pool lifecycle — the same
// pattern as the commerce/fin stores under tests/postgres.
export function createIdentityPostgresStore(connectionStringOrPool) {
  const pool =
    typeof connectionStringOrPool === 'string' ? createPool(connectionStringOrPool) : connectionStringOrPool;
  if (!pool) throw new Error('Identity postgres store requires a connection string or pool');
  const iso = (ms) => new Date(ms).toISOString();
  const msRequired = (value) => new Date(value).getTime();
  const msNullable = (value) => (value == null ? null : new Date(value).getTime());

  const accountRow = (r) =>
    r
      ? {
          id: r.id,
          phoneNumber: r.phone_number,
          passkeyEnrolled: r.passkey_enrolled,
          createdAt: msRequired(r.created_at),
          updatedAt: msRequired(r.updated_at),
        }
      : null;
  const challengeRow = (r) =>
    r
      ? {
          id: r.id,
          accountId: r.account_id,
          codeHash: r.code_hash,
          purpose: r.purpose,
          attempts: r.attempts,
          expiresAt: msRequired(r.expires_at),
          consumedAt: msNullable(r.consumed_at),
          createdAt: msRequired(r.created_at),
        }
      : null;
  const sessionRow = (r) =>
    r
      ? {
          id: r.id,
          accountId: r.account_id,
          tokenHash: r.token_hash,
          createdAt: msRequired(r.created_at),
          expiresAt: msRequired(r.expires_at),
          lastSeenAt: msRequired(r.last_seen_at),
          revokedAt: msNullable(r.revoked_at),
        }
      : null;
  const credentialRow = (r) =>
    r
      ? {
          id: r.id,
          accountId: r.account_id,
          credentialId: r.credential_id,
          publicKey: Buffer.from(r.public_key),
          counter: Number(r.counter),
          transports: r.transports || [],
          aaguid: r.aaguid,
          createdAt: msRequired(r.created_at),
          lastUsedAt: msNullable(r.last_used_at),
        }
      : null;
  const passkeyChallengeRow = (r) =>
    r
      ? {
          id: r.id,
          accountId: r.account_id,
          purpose: r.purpose,
          challenge: r.challenge,
          expiresAt: msRequired(r.expires_at),
          consumedAt: msNullable(r.consumed_at),
          createdAt: msRequired(r.created_at),
        }
      : null;

  async function findAccountByPhone(phoneNumber) {
    const { rows } = await pool.query(
      'SELECT id, phone_number, passkey_enrolled, created_at, updated_at FROM identity.accounts WHERE phone_number = $1',
      [phoneNumber],
    );
    return accountRow(rows[0]);
  }

  return {
    findAccountByPhone,
    async findAccountById(id) {
      const { rows } = await pool.query(
        'SELECT id, phone_number, passkey_enrolled, created_at, updated_at FROM identity.accounts WHERE id = $1',
        [id],
      );
      return accountRow(rows[0]);
    },
    async insertAccountIfAbsent(account) {
      const { rows, rowCount } = await pool.query(
        'INSERT INTO identity.accounts (id, phone_number, passkey_enrolled, created_at, updated_at) '
          + 'VALUES ($1, $2, $3, $4, $5) ON CONFLICT (phone_number) DO NOTHING '
          + 'RETURNING id, phone_number, passkey_enrolled, created_at, updated_at',
        [account.id, account.phoneNumber, account.passkeyEnrolled, iso(account.createdAt), iso(account.updatedAt)],
      );
      if (rowCount) return accountRow(rows[0]);
      const existing = await findAccountByPhone(account.phoneNumber);
      if (!existing) throw new Error('Identity account missing after insert conflict');
      return existing;
    },
    async findLatestOtpChallenge(accountId) {
      const { rows } = await pool.query(
        'SELECT id, account_id, code_hash, purpose, attempts, expires_at, consumed_at, created_at '
          + 'FROM identity.otp_challenges WHERE account_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
        [accountId],
      );
      return challengeRow(rows[0]);
    },
    async countOtpChallengesSince(accountId, sinceMs) {
      const { rows } = await pool.query(
        'SELECT count(*)::int AS n FROM identity.otp_challenges WHERE account_id = $1 AND created_at >= $2',
        [accountId, iso(sinceMs)],
      );
      return rows[0].n;
    },
    async replaceOtpChallenge(accountId, consumedAtMs, challenge) {
      await transaction(pool, async (client) => {
        await client.query(
          'UPDATE identity.otp_challenges SET consumed_at = $2 WHERE account_id = $1 AND consumed_at IS NULL',
          [accountId, iso(consumedAtMs)],
        );
        await client.query(
          'INSERT INTO identity.otp_challenges (id, account_id, code_hash, purpose, attempts, expires_at, consumed_at, created_at) '
            + 'VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [
            challenge.id,
            challenge.accountId,
            challenge.codeHash,
            challenge.purpose,
            challenge.attempts,
            iso(challenge.expiresAt),
            challenge.consumedAt == null ? null : iso(challenge.consumedAt),
            iso(challenge.createdAt),
          ],
        );
      });
    },
    async recordOtpFailure(challengeId, atMs, maxAttempts) {
      const { rows } = await pool.query(
        'UPDATE identity.otp_challenges SET attempts = attempts + 1, '
          + 'consumed_at = CASE WHEN attempts + 1 >= $3 THEN $2::timestamptz ELSE consumed_at END '
          + 'WHERE id = $1 AND consumed_at IS NULL RETURNING attempts, consumed_at',
        [challengeId, iso(atMs), maxAttempts],
      );
      if (rows[0]) return { attempts: rows[0].attempts, consumed: rows[0].consumed_at != null };
      return { attempts: 0, consumed: true };
    },
    async consumeOtpChallenge(challengeId, atMs) {
      const { rowCount } = await pool.query(
        'UPDATE identity.otp_challenges SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL',
        [challengeId, iso(atMs)],
      );
      return rowCount > 0;
    },
    async insertSession(session) {
      await pool.query(
        'INSERT INTO identity.sessions (id, account_id, token_hash, created_at, expires_at, last_seen_at, revoked_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          session.id,
          session.accountId,
          session.tokenHash,
          iso(session.createdAt),
          iso(session.expiresAt),
          iso(session.lastSeenAt),
          session.revokedAt == null ? null : iso(session.revokedAt),
        ],
      );
    },
    async findSessionByTokenHash(tokenHash) {
      const { rows } = await pool.query(
        'SELECT id, account_id, token_hash, created_at, expires_at, last_seen_at, revoked_at '
          + 'FROM identity.sessions WHERE token_hash = $1',
        [tokenHash],
      );
      return sessionRow(rows[0]);
    },
    async revokeSession(id, atMs) {
      await pool.query(
        'UPDATE identity.sessions SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL',
        [id, iso(atMs)],
      );
    },
    async revokeAllSessions(accountId, atMs) {
      await pool.query(
        'UPDATE identity.sessions SET revoked_at = $2 WHERE account_id = $1 AND revoked_at IS NULL',
        [accountId, iso(atMs)],
      );
    },
    async touchSession(id, atMs) {
      await pool.query('UPDATE identity.sessions SET last_seen_at = $2 WHERE id = $1', [id, iso(atMs)]);
    },
    async insertPasskeyCredential(credential) {
      await pool.query(
        'INSERT INTO identity.passkey_credentials (id, account_id, credential_id, public_key, counter, transports, aaguid, created_at, last_used_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [
          credential.id,
          credential.accountId,
          credential.credentialId,
          Buffer.from(credential.publicKey),
          credential.counter ?? 0,
          credential.transports || [],
          credential.aaguid ?? null,
          iso(credential.createdAt),
          credential.lastUsedAt == null ? null : iso(credential.lastUsedAt),
        ],
      );
    },
    async listPasskeyCredentials(accountId) {
      const { rows } = await pool.query(
        'SELECT id, account_id, credential_id, public_key, counter, transports, aaguid, created_at, last_used_at '
          + 'FROM identity.passkey_credentials WHERE account_id = $1 ORDER BY created_at, id',
        [accountId],
      );
      return rows.map(credentialRow);
    },
    async getPasskeyCredentialByCredentialId(credentialId) {
      const { rows } = await pool.query(
        'SELECT id, account_id, credential_id, public_key, counter, transports, aaguid, created_at, last_used_at '
          + 'FROM identity.passkey_credentials WHERE credential_id = $1',
        [credentialId],
      );
      return credentialRow(rows[0]);
    },
    async updatePasskeyCredentialCounter(id, counter, lastUsedAtMs) {
      await pool.query(
        'UPDATE identity.passkey_credentials SET counter = $2, last_used_at = $3 WHERE id = $1',
        [id, counter, iso(lastUsedAtMs)],
      );
    },
    async markPasskeyEnrolled(accountId, atMs) {
      await pool.query(
        'UPDATE identity.accounts SET passkey_enrolled = true, updated_at = $2 WHERE id = $1',
        [accountId, iso(atMs)],
      );
    },
    async insertPasskeyChallenge(challenge) {
      await pool.query(
        'INSERT INTO identity.passkey_challenges (id, account_id, purpose, challenge, expires_at, consumed_at, created_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          challenge.id,
          challenge.accountId,
          challenge.purpose,
          challenge.challenge,
          iso(challenge.expiresAt),
          challenge.consumedAt == null ? null : iso(challenge.consumedAt),
          iso(challenge.createdAt),
        ],
      );
    },
    async getPasskeyChallenge(id) {
      const { rows } = await pool.query(
        'SELECT id, account_id, purpose, challenge, expires_at, consumed_at, created_at '
          + 'FROM identity.passkey_challenges WHERE id = $1',
        [id],
      );
      return passkeyChallengeRow(rows[0]);
    },
    async consumePasskeyChallenge(id, atMs) {
      const { rowCount } = await pool.query(
        'UPDATE identity.passkey_challenges SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL',
        [id, iso(atMs)],
      );
      return rowCount > 0;
    },
  };
}
