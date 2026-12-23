// In-memory IdentityStore for tests and local development only. Rows are
// returned as copies so callers can never mutate stored state.
export function createIdentityMemoryStore() {
  const accountsById = new Map();
  const accountsByPhone = new Map();
  const challenges = [];
  const sessions = new Map();
  const copy = (row) => (row ? { ...row } : null);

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
  };
}
