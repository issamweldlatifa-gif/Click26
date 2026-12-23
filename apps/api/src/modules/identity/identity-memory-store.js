// In-memory IdentityStore for tests and local development only. Rows are
// returned as copies so callers can never mutate stored state.
export function createIdentityMemoryStore() {
  const accountsById = new Map();
  const accountsByPhone = new Map();
  const challenges = [];
  const sessions = new Map();
  const passkeyCredentials = new Map();
  const passkeyChallenges = new Map();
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
      if (credential) {
        credential.counter = counter;
        credential.lastUsedAt = lastUsedAtMs;
      }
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
  };
}
