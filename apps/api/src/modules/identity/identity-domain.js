import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const DEFAULT_CONFIG = Object.freeze({
  otpTtlMs: 5 * 60 * 1000,
  maxAttempts: 5,
  resendIntervalMs: 60 * 1000,
  maxChallengesPerHour: 5,
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  tokenBytes: 32,
});

const DEFAULT_PASSKEY_CONFIG = Object.freeze({
  challengeTtlMs: 5 * 60 * 1000,
  maxCredentialsPerAccount: 10,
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

export function createIdentityService({ store, clock, random, delivery, pepper, config, webauthn, passkeyConfig } = {}) {
  if (!store) throw new Error('Identity store is required');
  const cfg = { ...DEFAULT_CONFIG, ...(config || {}) };
  const pkCfg = { ...DEFAULT_PASSKEY_CONFIG, ...(passkeyConfig || {}) };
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

  async function issueSession(accountId, at) {
    const token = Buffer.from(rand.bytes(cfg.tokenBytes)).toString('base64url');
    const session = {
      id: newId('ses'),
      accountId,
      tokenHash: hashToken(token),
      createdAt: at,
      expiresAt: at + cfg.sessionTtlMs,
      lastSeenAt: at,
      revokedAt: null,
    };
    await store.insertSession(session);
    return { token, accountId, sessionId: session.id, expiresAt: session.expiresAt };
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
    return issueSession(account.id, at);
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

  // --- Passkey (WebAuthn) -------------------------------------------------
  // All cryptography is delegated to the injected adapter (@simplewebauthn/
  // server in production). Challenges are single-use: every finish call
  // consumes its challenge before verification, success or failure. There is
  // never a fallback to OTP or SMS here.

  function requireWebauthn() {
    if (!webauthn) fail('PASSKEY_NOT_CONFIGURED');
  }

  async function loadUsablePasskeyChallenge(challengeId, purpose, accountId, at) {
    const challenge = typeof challengeId === 'string' && challengeId
      ? await store.getPasskeyChallenge(challengeId)
      : null;
    if (
      !challenge ||
      challenge.purpose !== purpose ||
      challenge.consumedAt != null ||
      at >= challenge.expiresAt ||
      (accountId !== undefined && challenge.accountId !== accountId)
    ) {
      fail('PASSKEY_CHALLENGE_INVALID');
    }
    return challenge;
  }

  async function startPasskeyRegistration(token) {
    const auth = await authenticate(token);
    const account = await store.findAccountById(auth.accountId);
    if (!account) fail('SESSION_INVALID');
    requireWebauthn();
    const existing = await store.listPasskeyCredentials(account.id);
    if (existing.length >= pkCfg.maxCredentialsPerAccount) fail('PASSKEY_LIMIT_REACHED');
    const options = await webauthn.generateRegistrationOptions({
      userName: account.phoneNumber,
      userID: account.id,
      excludeCredentials: existing.map((c) => ({ id: c.credentialId, transports: c.transports })),
    });
    const at = now();
    const challengeId = newId('pkch');
    await store.insertPasskeyChallenge({
      id: challengeId,
      accountId: account.id,
      purpose: 'registration',
      challenge: options.challenge,
      expiresAt: at + pkCfg.challengeTtlMs,
      consumedAt: null,
      createdAt: at,
    });
    return { challengeId, options };
  }

  async function finishPasskeyRegistration(token, response, challengeId) {
    const auth = await authenticate(token);
    requireWebauthn();
    const at = now();
    const challenge = await loadUsablePasskeyChallenge(challengeId, 'registration', auth.accountId, at);
    // Consume before verification: first use wins, success or failure.
    if (!(await store.consumePasskeyChallenge(challenge.id, at))) fail('PASSKEY_CHALLENGE_INVALID');
    if (!response || typeof response !== 'object') fail('PASSKEY_VERIFICATION_FAILED');
    let result;
    try {
      result = await webauthn.verifyRegistrationResponse({
        response,
        expectedChallenge: challenge.challenge,
      });
    } catch {
      fail('PASSKEY_VERIFICATION_FAILED');
    }
    if (!result || !result.verified || result.userVerified === false || !result.credentialId || !result.publicKey) {
      fail('PASSKEY_VERIFICATION_FAILED');
    }
    if (await store.getPasskeyCredentialByCredentialId(result.credentialId)) {
      fail('PASSKEY_CREDENTIAL_EXISTS');
    }
    const responseTransports =
      response.response && Array.isArray(response.response.transports) ? response.response.transports : [];
    const credential = {
      id: newId('pk'),
      accountId: auth.accountId,
      credentialId: result.credentialId,
      publicKey: Buffer.from(result.publicKey),
      counter: result.counter ?? 0,
      transports: Array.isArray(result.transports) && result.transports.length ? result.transports : responseTransports,
      aaguid: result.aaguid ?? null,
      createdAt: at,
      lastUsedAt: null,
    };
    try {
      await store.insertPasskeyCredential(credential);
    } catch (error) {
      if (error && (error.code === 'PASSKEY_CREDENTIAL_EXISTS' || error.code === '23505')) {
        fail('PASSKEY_CREDENTIAL_EXISTS');
      }
      throw error;
    }
    await store.markPasskeyEnrolled(auth.accountId, at);
    return { accountId: auth.accountId, credentialId: credential.credentialId, passkeyEnrolled: true };
  }

  async function startPasskeyAuthentication(rawPhoneNumber) {
    requireWebauthn();
    const phoneNumber = normalizePhoneNumber(rawPhoneNumber);
    const account = await store.findAccountByPhone(phoneNumber);
    const credentials = account ? await store.listPasskeyCredentials(account.id) : [];
    const options = await webauthn.generateAuthenticationOptions({
      allowCredentials: credentials.map((c) => ({ id: c.credentialId, transports: c.transports })),
    });
    const at = now();
    const challengeId = newId('pkch');
    await store.insertPasskeyChallenge({
      id: challengeId,
      accountId: account ? account.id : null,
      purpose: 'authentication',
      challenge: options.challenge,
      expiresAt: at + pkCfg.challengeTtlMs,
      consumedAt: null,
      createdAt: at,
    });
    // Unknown numbers get the identical shape with empty allowCredentials.
    return { challengeId, options };
  }

  async function finishPasskeyAuthentication(response, challengeId) {
    requireWebauthn();
    const at = now();
    const challenge = await loadUsablePasskeyChallenge(challengeId, 'authentication', undefined, at);
    if (!(await store.consumePasskeyChallenge(challenge.id, at))) fail('PASSKEY_CHALLENGE_INVALID');
    if (!challenge.accountId) fail('PASSKEY_VERIFICATION_FAILED');
    if (!response || typeof response !== 'object' || typeof response.id !== 'string' || !response.id) {
      fail('PASSKEY_VERIFICATION_FAILED');
    }
    const credential = await store.getPasskeyCredentialByCredentialId(response.id);
    if (!credential || credential.accountId !== challenge.accountId) {
      fail('PASSKEY_VERIFICATION_FAILED');
    }
    let result;
    try {
      result = await webauthn.verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge.challenge,
        credential: {
          credentialId: credential.credentialId,
          publicKey: credential.publicKey,
          counter: credential.counter,
          transports: credential.transports,
        },
      });
    } catch {
      fail('PASSKEY_VERIFICATION_FAILED');
    }
    if (!result || !result.verified || result.userVerified === false) fail('PASSKEY_VERIFICATION_FAILED');
    if (result.credentialId && result.credentialId !== credential.credentialId) {
      fail('PASSKEY_VERIFICATION_FAILED');
    }
    const newCounter = result.newCounter ?? 0;
    // A stored counter above zero that does not increase means a cloned
    // authenticator: refuse and leave the stored counter untouched.
    if (credential.counter > 0 && newCounter <= credential.counter) fail('PASSKEY_COUNTER_REGRESSION');
    await store.updatePasskeyCredentialCounter(credential.id, newCounter, at);
    return issueSession(challenge.accountId, at);
  }

  return {
    requestOtp,
    verifyOtp,
    authenticate,
    revokeSession,
    revokeAllSessions,
    assertPasskeyEnrolled,
    startPasskeyRegistration,
    finishPasskeyRegistration,
    startPasskeyAuthentication,
    finishPasskeyAuthentication,
  };
}
