import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const DEFAULT_CONFIG = Object.freeze({
  otpTtlMs: 5 * 60 * 1000,
  maxAttempts: 5,
  resendIntervalMs: 60 * 1000,
  maxChallengesPerHour: 5,
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  tokenBytes: 32,
});

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

export function normalizePhoneNumber(value) {
  if (typeof value !== 'string' || !/^\+216\d{8}$/.test(value)) fail('INVALID_PHONE_NUMBER');
  return value;
}

export function createIdentityService({ store, clock, random, delivery, pepper, config } = {}) {
  if (!store) throw new Error('Identity store is required');
  const cfg = { ...DEFAULT_CONFIG, ...(config || {}) };
  const now = () => (clock && typeof clock.now === 'function' ? clock.now() : Date.now());
  const rand = random || {
    int: (maxExclusive) => randomInt(maxExclusive),
    bytes: (size) => randomBytes(size),
  };
  const deliverSimulated = delivery || { deliverOtp: async () => {} };
  // An injected pepper keys every hash. Without one (local development only;
  // the module refuses to boot in production without IDENTITY_OTP_PEPPER) a
  // per-process random pepper is generated, so hashes never use a fixed secret.
  const pepperKey = pepper || Buffer.from(rand.bytes(32)).toString('hex');

  const hashOtp = (accountId, code) =>
    createHmac('sha256', pepperKey).update(`otp:${accountId}:${code}`).digest('hex');
  const hashToken = (token) =>
    createHmac('sha256', pepperKey).update(`session:${token}`).digest('hex');
  const newId = (prefix) => `${prefix}_${Buffer.from(rand.bytes(16)).toString('hex')}`;

  function hashesEqual(a, b) {
    const left = Buffer.from(String(a), 'utf8');
    const right = Buffer.from(String(b), 'utf8');
    return left.length === right.length && timingSafeEqual(left, right);
  }

  async function requestOtp(rawPhoneNumber) {
    const phoneNumber = normalizePhoneNumber(rawPhoneNumber);
    const at = now();
    let account = await store.findAccountByPhone(phoneNumber);
    if (!account) {
      account = await store.insertAccountIfAbsent({
        id: newId('acc'),
        phoneNumber,
        passkeyEnrolled: false,
        createdAt: at,
        updatedAt: at,
      });
    }
    // One generic shape from here on: no account enumeration, and no challenge
    // is ever issued for a Passkey-enrolled account.
    if (account.passkeyEnrolled) return { status: 'OTP_REQUESTED' };
    const latest = await store.findLatestOtpChallenge(account.id);
    if (latest && at - latest.createdAt < cfg.resendIntervalMs) return { status: 'OTP_REQUESTED' };
    const recent = await store.countOtpChallengesSince(account.id, at - 60 * 60 * 1000);
    if (recent >= cfg.maxChallengesPerHour) return { status: 'OTP_REQUESTED' };
    const code = String(rand.int(1000000)).padStart(6, '0');
    await store.replaceOtpChallenge(account.id, at, {
      id: newId('otp'),
      accountId: account.id,
      codeHash: hashOtp(account.id, code),
      purpose: 'enrollment',
      attempts: 0,
      expiresAt: at + cfg.otpTtlMs,
      consumedAt: null,
      createdAt: at,
    });
    await deliverSimulated.deliverOtp(phoneNumber, code);
    return { status: 'OTP_REQUESTED' };
  }

  async function verifyOtp(rawPhoneNumber, code) {
    const phoneNumber = normalizePhoneNumber(rawPhoneNumber);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) fail('OTP_INVALID');
    const at = now();
    const account = await store.findAccountByPhone(phoneNumber);
    if (!account) fail('OTP_INVALID');
    const challenge = await store.findLatestOtpChallenge(account.id);
    if (!challenge || challenge.consumedAt != null || at >= challenge.expiresAt) fail('OTP_INVALID');
    if (!hashesEqual(hashOtp(account.id, code), challenge.codeHash)) {
      await store.recordOtpFailure(challenge.id, at, cfg.maxAttempts);
      fail('OTP_INVALID');
    }
    await store.consumeOtpChallenge(challenge.id, at);
    const token = Buffer.from(rand.bytes(cfg.tokenBytes)).toString('base64url');
    const session = {
      id: newId('ses'),
      accountId: account.id,
      tokenHash: hashToken(token),
      createdAt: at,
      expiresAt: at + cfg.sessionTtlMs,
      lastSeenAt: at,
      revokedAt: null,
    };
    await store.insertSession(session);
    return { token, accountId: account.id, sessionId: session.id, expiresAt: session.expiresAt };
  }

  async function authenticate(token) {
    if (typeof token !== 'string' || !token) fail('SESSION_INVALID');
    const at = now();
    const session = await store.findSessionByTokenHash(hashToken(token));
    if (!session || session.revokedAt != null || at >= session.expiresAt) fail('SESSION_INVALID');
    await store.touchSession(session.id, at);
    return { accountId: session.accountId, sessionId: session.id, expiresAt: session.expiresAt };
  }

  async function revokeSession(token) {
    if (typeof token === 'string' && token) {
      const session = await store.findSessionByTokenHash(hashToken(token));
      if (session && session.revokedAt == null) await store.revokeSession(session.id, now());
    }
    return { revoked: true };
  }

  async function revokeAllSessions(accountId) {
    await store.revokeAllSessions(accountId, now());
    return { revoked: true };
  }

  async function assertPasskeyEnrolled(accountId) {
    const account = await store.findAccountById(accountId);
    if (!account || !account.passkeyEnrolled) fail('PASSKEY_ENROLLMENT_REQUIRED');
    return { accountId };
  }

  return { requestOtp, verifyOtp, authenticate, revokeSession, revokeAllSessions, assertPasskeyEnrolled };
}
