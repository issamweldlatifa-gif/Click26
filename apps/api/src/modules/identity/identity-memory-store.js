// In-memory IdentityStore for tests and local development only. Rows are
// returned as copies so callers can never mutate stored state.
export function createIdentityMemoryStore() {
  const accountsById = new Map();
  const accountsByPhone = new Map();
  const challenges = [];
  const sessions = new Map();
  const passkeyCredentials = new Map();
  const passkeyChallenges = new Map();
  const recoveryCodes = new Map();
  const recoveryRequests = new Map();
  const recoveryEnrollmentTokens = new Map();
  const accountRoles = new Map();
  const copy = (row) => (row ? { ...row } : null);
  const copyCredential = (row) =>
    row
      ? { ...row, publicKey: Buffer.from(row.publicKey), transports: [...(row.transports || [])] }
      : null;

  return {
    async findAccountByPhone(phoneNumber) {
      return copy(accountsByPhone.get(phoneNumber));
    },
    async findAccountById(id) {
      return copy(accountsById.get(id));
    },
    async insertAccountIfAbsent(account) {
      const existing = accountsByPhone.get(account.phoneNumber);
      if (existing) return { ...existing };
      const row = { ...account };
      accountsById.set(row.id, row);
      accountsByPhone.set(row.phoneNumber, row);
      return { ...row };
    },
    async findLatestOtpChallenge(accountId) {
      for (let i = challenges.length - 1; i >= 0; i--) {
        if (challenges[i].accountId === accountId) return { ...challenges[i] };
      }
      return null;
    },
    async countOtpChallengesSince(accountId, sinceMs) {
      return challenges.filter((c) => c.accountId === accountId && c.createdAt >= sinceMs).length;
    },
    async replaceOtpChallenge(accountId, consumedAtMs, challenge) {
      for (const c of challenges) {
        if (c.accountId === accountId && c.consumedAt == null) c.consumedAt = consumedAtMs;
      }
      challenges.push({ ...challenge });
    },
    async recordOtpFailure(challengeId, atMs, maxAttempts) {
      const challenge = challenges.find((c) => c.id === challengeId);
      if (!challenge) return { attempts: 0, consumed: true };
      if (challenge.consumedAt == null) {
        challenge.attempts += 1;
        if (challenge.attempts >= maxAttempts) challenge.consumedAt = atMs;
      }
      return { attempts: challenge.attempts, consumed: challenge.consumedAt != null };
    },
    async consumeOtpChallenge(challengeId, atMs) {
      const challenge = challenges.find((c) => c.id === challengeId);
      if (!challenge || challenge.consumedAt != null) return false;
      challenge.consumedAt = atMs;
      return true;
    },
    async insertSession(session) {
      sessions.set(session.id, { ...session });
    },
    async findSessionByTokenHash(tokenHash) {
      for (const session of sessions.values()) {
        if (session.tokenHash === tokenHash) return { ...session };
      }
      return null;
    },
    async revokeSession(id, atMs) {
      const session = sessions.get(id);
      if (session && session.revokedAt == null) session.revokedAt = atMs;
    },
    async revokeAllSessions(accountId, atMs) {
      for (const session of sessions.values()) {
        if (session.accountId === accountId && session.revokedAt == null) session.revokedAt = atMs;
      }
    },
    async touchSession(id, atMs) {
      const session = sessions.get(id);
      if (session) session.lastSeenAt = atMs;
    },
    async insertPasskeyCredential(credential) {
      for (const existing of passkeyCredentials.values()) {
        if (existing.credentialId === credential.credentialId) {
          const error = new Error('PASSKEY_CREDENTIAL_EXISTS');
          error.code = 'PASSKEY_CREDENTIAL_EXISTS';
          throw error;
        }
      }
      passkeyCredentials.set(credential.id, copyCredential(credential));
    },
    async listPasskeyCredentials(accountId) {
      return [...passkeyCredentials.values()]
        .filter((c) => c.accountId === accountId)
        .map(copyCredential);
    },
    async getPasskeyCredentialByCredentialId(credentialId) {
      for (const credential of passkeyCredentials.values()) {
        if (credential.credentialId === credentialId) return copyCredential(credential);
      }
      return null;
    },
    async updatePasskeyCredentialCounter(id, counter, lastUsedAtMs) {
      const credential = passkeyCredentials.get(id);
      if (!credential) return false;
      // WebAuthn counters are monotonic when supported; allow repeated zero for
      // authenticators that do not implement a signature counter.
      if (!(counter > credential.counter || (credential.counter === 0 && counter === 0))) return false;
      credential.counter = counter;
      credential.lastUsedAt = lastUsedAtMs;
      return true;
    },
    async markPasskeyEnrolled(accountId, atMs) {
      const account = accountsById.get(accountId);
      if (account) {
        account.passkeyEnrolled = true;
        account.updatedAt = atMs;
      }
    },
    async insertPasskeyChallenge(challenge) {
      passkeyChallenges.set(challenge.id, { ...challenge });
    },
    async getPasskeyChallenge(id) {
      return copy(passkeyChallenges.get(id));
    },
    async consumePasskeyChallenge(id, atMs) {
      const challenge = passkeyChallenges.get(id);
      if (!challenge || challenge.consumedAt != null) return false;
      challenge.consumedAt = atMs;
      return true;
    },
    async insertRecoveryCode(code) {
      recoveryCodes.set(code.id, { ...code });
    },
    async getRecoveryCodeByHash(codeHash) {
      for (const code of recoveryCodes.values()) {
        if (code.codeHash === codeHash) return { ...code };
      }
      return null;
    },
    async consumeRecoveryCode(id, atMs) {
      const code = recoveryCodes.get(id);
      if (!code || code.usedAt != null || code.invalidatedAt != null || atMs >= code.expiresAt) return false;
      code.usedAt = atMs;
      return true;
    },
    async invalidateRecoveryCodesForAccount(accountId, atMs, exceptId) {
      let invalidated = 0;
      for (const code of recoveryCodes.values()) {
        if (
          code.accountId === accountId &&
          code.usedAt == null &&
          code.invalidatedAt == null &&
          code.id !== exceptId
        ) {
          code.invalidatedAt = atMs;
          invalidated += 1;
        }
      }
      return invalidated;
    },
    async listActiveRecoveryCodes(accountId, atMs) {
      return [...recoveryCodes.values()]
        .filter(
          (c) =>
            c.accountId === accountId &&
            c.usedAt == null &&
            c.invalidatedAt == null &&
            (atMs == null || c.expiresAt > atMs),
        )
        .map((c) => ({ ...c }));
    },
    async insertRecoveryRequest(request) {
      recoveryRequests.set(request.id, { ...request });
    },
    async getRecoveryRequest(id) {
      return copy(recoveryRequests.get(id));
    },
    async decideRecoveryRequest(id, status, reviewerRef, reason, atMs) {
      const request = recoveryRequests.get(id);
      if (!request || request.status !== 'pending_review') return false;
      request.status = status;
      request.reviewerRef = reviewerRef;
      request.reviewReason = reason;
      request.decidedAt = atMs;
      return true;
    },
    async completeRecoveryRequest(id, atMs) {
      const request = recoveryRequests.get(id);
      if (!request || request.status !== 'approved') return false;
      request.status = 'completed';
      request.completedAt = atMs;
      return true;
    },
    async rejectPendingRecoveryRequests(accountId, exceptId, atMs, reason) {
      let rejected = 0;
      for (const request of recoveryRequests.values()) {
        if (request.accountId === accountId && request.status === 'pending_review' && request.id !== exceptId) {
          request.status = 'rejected';
          request.reviewReason = reason;
          request.decidedAt = atMs;
          rejected += 1;
        }
      }
      return rejected;
    },
    async insertRecoveryEnrollmentToken(token) {
      recoveryEnrollmentTokens.set(token.id, { ...token });
    },
    async getRecoveryEnrollmentTokenByHash(tokenHash) {
      for (const token of recoveryEnrollmentTokens.values()) {
        if (token.tokenHash === tokenHash) return { ...token };
      }
      return null;
    },
    async consumeRecoveryEnrollmentToken(id, atMs) {
      const token = recoveryEnrollmentTokens.get(id);
      if (!token || token.usedAt != null || atMs >= token.expiresAt) return false;
      token.usedAt = atMs;
      return true;
    },
    async insertRoleIfAbsent(roleRow) {
      for (const existing of accountRoles.values()) {
        if (existing.accountId === roleRow.accountId && existing.role === roleRow.role && existing.revokedAt == null) {
          return { ...existing };
        }
      }
      const row = { ...roleRow };
      accountRoles.set(row.id, row);
      return { ...row };
    },
    async listActiveRoles(accountId) {
      return [...accountRoles.values()]
        .filter((r) => r.accountId === accountId && r.revokedAt == null)
        .sort((a, b) => a.grantedAt - b.grantedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((r) => ({ ...r }));
    },
    async findActiveRole(accountId, role) {
      for (const row of accountRoles.values()) {
        if (row.accountId === accountId && row.role === role && row.revokedAt == null) return { ...row };
      }
      return null;
    },
    async revokeRole(accountId, role, atMs) {
      for (const row of accountRoles.values()) {
        if (row.accountId === accountId && row.role === role && row.revokedAt == null) {
          row.revokedAt = atMs;
          return true;
        }
      }
      return false;
    },
  };
}
