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
          authMethod: r.auth_method,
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
  const accountRoleRow = (r) =>
    r
      ? {
          id: r.id,
          accountId: r.account_id,
          role: r.role,
          grantedBy: r.granted_by,
          grantedAt: msRequired(r.granted_at),
          revokedAt: msNullable(r.revoked_at),
        }
      : null;
  const recoveryCodeRow = (r) =>
    r
      ? {
          id: r.id,
          accountId: r.account_id,
          codeHash: r.code_hash,
          createdAt: msRequired(r.created_at),
          expiresAt: msRequired(r.expires_at),
          usedAt: msNullable(r.used_at),
          invalidatedAt: msNullable(r.invalidated_at),
        }
      : null;
  const recoveryRequestRow = (r) =>
    r
      ? {
          id: r.id,
          accountId: r.account_id,
          recoveryCodeId: r.recovery_code_id,
          status: r.status,
          reviewerRef: r.reviewer_ref,
          reviewReason: r.review_reason,
          createdAt: msRequired(r.created_at),
          decidedAt: msNullable(r.decided_at),
          completedAt: msNullable(r.completed_at),
        }
      : null;
  const recoveryEnrollmentTokenRow = (r) =>
    r
      ? {
          id: r.id,
          requestId: r.request_id,
          accountId: r.account_id,
          tokenHash: r.token_hash,
          createdAt: msRequired(r.created_at),
          expiresAt: msRequired(r.expires_at),
          usedAt: msNullable(r.used_at),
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
        'INSERT INTO identity.sessions (id, account_id, auth_method, token_hash, created_at, expires_at, last_seen_at, revoked_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [
          session.id,
          session.accountId,
          session.authMethod || 'otp',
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
        'SELECT id, account_id, auth_method, token_hash, created_at, expires_at, last_seen_at, revoked_at '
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
      const { rowCount } = await pool.query(
        'UPDATE identity.passkey_credentials SET counter = $2, last_used_at = $3 '
          + 'WHERE id = $1 AND (counter < $2 OR (counter = 0 AND $2 = 0))',
        [id, counter, iso(lastUsedAtMs)],
      );
      return rowCount > 0;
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
    async insertRecoveryCode(code) {
      await pool.query(
        'INSERT INTO identity.recovery_codes (id, account_id, code_hash, created_at, expires_at, used_at, invalidated_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          code.id,
          code.accountId,
          code.codeHash,
          iso(code.createdAt),
          iso(code.expiresAt),
          code.usedAt == null ? null : iso(code.usedAt),
          code.invalidatedAt == null ? null : iso(code.invalidatedAt),
        ],
      );
    },
    async getRecoveryCodeByHash(codeHash) {
      const { rows } = await pool.query(
        'SELECT id, account_id, code_hash, created_at, expires_at, used_at, invalidated_at '
          + 'FROM identity.recovery_codes WHERE code_hash = $1',
        [codeHash],
      );
      return recoveryCodeRow(rows[0]);
    },
    async consumeRecoveryCode(id, atMs) {
      const { rowCount } = await pool.query(
        'UPDATE identity.recovery_codes SET used_at = $2 WHERE id = $1 '
          + 'AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > $2',
        [id, iso(atMs)],
      );
      return rowCount > 0;
    },
    async invalidateRecoveryCodesForAccount(accountId, atMs, exceptId) {
      const { rowCount } = await pool.query(
        'UPDATE identity.recovery_codes SET invalidated_at = $2 WHERE account_id = $1 '
          + 'AND used_at IS NULL AND invalidated_at IS NULL AND id <> $3',
        [accountId, iso(atMs), exceptId == null ? '' : exceptId],
      );
      return rowCount;
    },
    async listActiveRecoveryCodes(accountId, atMs) {
      const sql =
        'SELECT id, account_id, code_hash, created_at, expires_at, used_at, invalidated_at '
        + 'FROM identity.recovery_codes WHERE account_id = $1 AND used_at IS NULL AND invalidated_at IS NULL';
      const { rows } = atMs == null
        ? await pool.query(sql + ' ORDER BY created_at, id', [accountId])
        : await pool.query(sql + ' AND expires_at > $2 ORDER BY created_at, id', [accountId, iso(atMs)]);
      return rows.map(recoveryCodeRow);
    },
    async insertRecoveryRequest(request) {
      await pool.query(
        'INSERT INTO identity.recovery_requests (id, account_id, recovery_code_id, status, reviewer_ref, review_reason, created_at, decided_at, completed_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [
          request.id,
          request.accountId,
          request.recoveryCodeId,
          request.status,
          request.reviewerRef,
          request.reviewReason,
          iso(request.createdAt),
          request.decidedAt == null ? null : iso(request.decidedAt),
          request.completedAt == null ? null : iso(request.completedAt),
        ],
      );
    },
    async getRecoveryRequest(id) {
      const { rows } = await pool.query(
        'SELECT id, account_id, recovery_code_id, status, reviewer_ref, review_reason, created_at, decided_at, completed_at '
          + 'FROM identity.recovery_requests WHERE id = $1',
        [id],
      );
      return recoveryRequestRow(rows[0]);
    },
    async decideRecoveryRequest(id, status, reviewerRef, reason, atMs) {
      const { rowCount } = await pool.query(
        "UPDATE identity.recovery_requests SET status = $2, reviewer_ref = $3, review_reason = $4, decided_at = $5 "
          + "WHERE id = $1 AND status = 'pending_review'",
        [id, status, reviewerRef, reason, iso(atMs)],
      );
      return rowCount > 0;
    },
    async completeRecoveryRequest(id, atMs) {
      const { rowCount } = await pool.query(
        "UPDATE identity.recovery_requests SET status = 'completed', completed_at = $2 "
          + "WHERE id = $1 AND status = 'approved'",
        [id, iso(atMs)],
      );
      return rowCount > 0;
    },
    async rejectPendingRecoveryRequests(accountId, exceptId, atMs, reason) {
      const { rowCount } = await pool.query(
        "UPDATE identity.recovery_requests SET status = 'rejected', review_reason = $3, decided_at = $2 "
          + "WHERE account_id = $1 AND status = 'pending_review' AND id <> $4",
        [accountId, iso(atMs), reason, exceptId],
      );
      return rowCount;
    },
    async insertRecoveryEnrollmentToken(token) {
      await pool.query(
        'INSERT INTO identity.recovery_enrollment_tokens (id, request_id, account_id, token_hash, created_at, expires_at, used_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          token.id,
          token.requestId,
          token.accountId,
          token.tokenHash,
          iso(token.createdAt),
          iso(token.expiresAt),
          token.usedAt == null ? null : iso(token.usedAt),
        ],
      );
    },
    async getRecoveryEnrollmentTokenByHash(tokenHash) {
      const { rows } = await pool.query(
        'SELECT id, request_id, account_id, token_hash, created_at, expires_at, used_at '
          + 'FROM identity.recovery_enrollment_tokens WHERE token_hash = $1',
        [tokenHash],
      );
      return recoveryEnrollmentTokenRow(rows[0]);
    },
    async consumeRecoveryEnrollmentToken(id, atMs) {
      const { rowCount } = await pool.query(
        'UPDATE identity.recovery_enrollment_tokens SET used_at = $2 WHERE id = $1 '
          + 'AND used_at IS NULL AND expires_at > $2',
        [id, iso(atMs)],
      );
      return rowCount > 0;
    },
    async insertRoleIfAbsent(roleRow) {
      const { rows, rowCount } = await pool.query(
        'INSERT INTO identity.account_roles (id, account_id, role, granted_by, granted_at, revoked_at) '
          + 'VALUES ($1, $2, $3, $4, $5, $6) '
          + 'ON CONFLICT (account_id, role) WHERE revoked_at IS NULL DO NOTHING '
          + 'RETURNING id, account_id, role, granted_by, granted_at, revoked_at',
        [
          roleRow.id,
          roleRow.accountId,
          roleRow.role,
          roleRow.grantedBy,
          iso(roleRow.grantedAt),
          roleRow.revokedAt == null ? null : iso(roleRow.revokedAt),
        ],
      );
      if (rowCount) return accountRoleRow(rows[0]);
      const { rows: existing } = await pool.query(
        'SELECT id, account_id, role, granted_by, granted_at, revoked_at FROM identity.account_roles '
          + 'WHERE account_id = $1 AND role = $2 AND revoked_at IS NULL',
        [roleRow.accountId, roleRow.role],
      );
      if (!existing[0]) throw new Error('Identity role missing after insert conflict');
      return accountRoleRow(existing[0]);
    },
    async listActiveRoles(accountId) {
      const { rows } = await pool.query(
        'SELECT id, account_id, role, granted_by, granted_at, revoked_at FROM identity.account_roles '
          + 'WHERE account_id = $1 AND revoked_at IS NULL ORDER BY granted_at, id',
        [accountId],
      );
      return rows.map(accountRoleRow);
    },
    async findActiveRole(accountId, role) {
      const { rows } = await pool.query(
        'SELECT id, account_id, role, granted_by, granted_at, revoked_at FROM identity.account_roles '
          + 'WHERE account_id = $1 AND role = $2 AND revoked_at IS NULL',
        [accountId, role],
      );
      return accountRoleRow(rows[0]);
    },
    async revokeRole(accountId, role, atMs) {
      const { rowCount } = await pool.query(
        'UPDATE identity.account_roles SET revoked_at = $2 WHERE account_id = $1 AND role = $3 AND revoked_at IS NULL',
        [accountId, iso(atMs), role],
      );
      return rowCount > 0;
    },
  };
}
