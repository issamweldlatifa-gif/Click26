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

const VALID_ROLES = Object.freeze(['customer', 'seller', 'staff', 'admin', 'finance']);

const DEFAULT_RECOVERY_CONFIG = Object.freeze({
  codeCount: 10,
  codeTtlMs: 90 * 24 * 60 * 60 * 1000,
  enrollmentTokenTtlMs: 30 * 60 * 1000,
});

const BASE32HEX_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUV';

function base32hexEncode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32HEX_ALPHABET[(value >> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32HEX_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

export function normalizePhoneNumber(value) {
  if (typeof value !== 'string' || !/^\+216\d{8}$/.test(value)) fail('INVALID_PHONE_NUMBER');
  return value;
}

export function createIdentityService({ store, clock, random, delivery, pepper, config, webauthn, passkeyConfig, recoveryConfig, rolesConfig, audit } = {}) {
  if (!store) throw new Error('Identity store is required');
  const cfg = { ...DEFAULT_CONFIG, ...(config || {}) };
  const pkCfg = { ...DEFAULT_PASSKEY_CONFIG, ...(passkeyConfig || {}) };
  const rcCfg = { ...DEFAULT_RECOVERY_CONFIG, ...(recoveryConfig || {}) };
  const rolesCfg = { stepUpWindowMs: 10 * 60 * 1000, ...(rolesConfig || {}) };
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
  // Optional audit sink (E1-04): when present, events are appended after the
  // action succeeds and failures propagate (fail closed). Absent, the
  // service behaves exactly as before.
  const auditAppend = async (event) => {
    if (audit) await audit.append(event);
  };

  function hashesEqual(a, b) {
    const left = Buffer.from(String(a), 'utf8');
    const right = Buffer.from(String(b), 'utf8');
    return left.length === right.length && timingSafeEqual(left, right);
  }

  async function issueSession(accountId, at, authMethod) {
    const token = Buffer.from(rand.bytes(cfg.tokenBytes)).toString('base64url');
    const session = {
      id: newId('ses'),
      accountId,
      authMethod,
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
    // Base role: granted idempotently on every requestOtp and never
    // revocable — accounts created before roles existed are backfilled here.
    await store.insertRoleIfAbsent({
      id: newId('role'),
      accountId: account.id,
      role: 'customer',
      grantedBy: 'system',
      grantedAt: at,
      revokedAt: null,
    });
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
    // The read above is only a pre-check. The store's atomic consume is the
    // single-use decision under concurrency; never issue a session if another
    // verifier consumed this challenge first.
    if (!(await store.consumeOtpChallenge(challenge.id, at))) fail('OTP_INVALID');
    return issueSession(account.id, at, 'otp');
  }

  async function authenticate(token) {
    if (typeof token !== 'string' || !token) fail('SESSION_INVALID');
    const at = now();
    const session = await store.findSessionByTokenHash(hashToken(token));
    if (!session || session.revokedAt != null || at >= session.expiresAt) fail('SESSION_INVALID');
    await store.touchSession(session.id, at);
    return { accountId: session.accountId, sessionId: session.id, expiresAt: session.expiresAt, createdAt: session.createdAt, authMethod: session.authMethod || 'otp' };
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
    await auditAppend({ actorId: auth.accountId, action: 'passkey.registered', subjectId: auth.accountId });
    const credentialCount = (await store.listPasskeyCredentials(auth.accountId)).length;
    return {
      accountId: auth.accountId,
      credentialId: credential.credentialId,
      passkeyEnrolled: true,
      credentialCount,
      ...(credentialCount >= 2 ? { warning: 'second_authenticator_added' } : {}),
    };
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
    if (!Number.isSafeInteger(newCounter) || newCounter < 0) fail('PASSKEY_VERIFICATION_FAILED');
    // A stored counter above zero that does not increase means a cloned
    // authenticator: refuse and leave the stored counter untouched. The store
    // repeats this check atomically so concurrent verifications cannot regress it.
    if (credential.counter > 0 && newCounter <= credential.counter) fail('PASSKEY_COUNTER_REGRESSION');
    if (!(await store.updatePasskeyCredentialCounter(credential.id, newCounter, at))) fail('PASSKEY_COUNTER_REGRESSION');
    return issueSession(challenge.accountId, at, 'passkey');
  }


  // --- Passkey recovery (E1-02c) -------------------------------------------
  // A recovery code alone grants nothing: it opens a human-reviewed request.
  // Only an approval yields a short-lived enrollment token, and only that
  // token (never a session) can register a replacement credential. Human
  // review stays domain-only here; HTTP binding arrives with roles (4d).

  const hashRecoveryCode = (normalized) =>
    createHmac('sha256', pepperKey).update(`recovery-code:${normalized}`).digest('hex');
  const hashRecoveryToken = (token) =>
    createHmac('sha256', pepperKey).update(`recovery-token:${token}`).digest('hex');

  function normalizeRecoveryCode(value) {
    if (typeof value !== 'string') fail('RECOVERY_CODE_INVALID');
    const normalized = value.replace(/[\s-]/g, '').toUpperCase();
    if (!/^[0-9A-V]{32}$/.test(normalized)) fail('RECOVERY_CODE_INVALID');
    return normalized;
  }

  async function generateRecoveryCodes(token) {
    const auth = await authenticate(token);
    // Gate: generating recovery codes from an OTP bootstrap session would be
    // a security downgrade, so only a passkey-authenticated session of an
    // enrolled account may mint codes.
    if (auth.authMethod !== 'passkey') fail('RECOVERY_PASSKEY_SESSION_REQUIRED');
    const account = await store.findAccountById(auth.accountId);
    if (!account || !account.passkeyEnrolled) fail('RECOVERY_PASSKEY_SESSION_REQUIRED');
    const at = now();
    // Rotation: a fresh batch invalidates every still-active earlier code.
    await store.invalidateRecoveryCodesForAccount(account.id, at);
    const codes = [];
    const expiresAt = at + rcCfg.codeTtlMs;
    for (let i = 0; i < rcCfg.codeCount; i++) {
      const normalized = base32hexEncode(Buffer.from(rand.bytes(20)));
      codes.push(normalized.match(/.{4}/g).join('-'));
      await store.insertRecoveryCode({
        id: newId('rec'),
        accountId: account.id,
        codeHash: hashRecoveryCode(normalized),
        createdAt: at,
        expiresAt,
        usedAt: null,
        invalidatedAt: null,
      });
    }
    // Shown once, here; only hashes are ever stored.
    return { codes, expiresAt };
  }

  async function redeemRecoveryCode(code) {
    const normalized = normalizeRecoveryCode(code);
    const at = now();
    const record = await store.getRecoveryCodeByHash(hashRecoveryCode(normalized));
    if (!record) fail('RECOVERY_CODE_INVALID');
    // Atomic single use; every failure mode answers identically.
    if (!(await store.consumeRecoveryCode(record.id, at))) fail('RECOVERY_CODE_INVALID');
    const request = {
      id: newId('req'),
      accountId: record.accountId,
      recoveryCodeId: record.id,
      status: 'pending_review',
      reviewerRef: null,
      reviewReason: null,
      createdAt: at,
      decidedAt: null,
      completedAt: null,
    };
    await store.insertRecoveryRequest(request);
    return { recoveryRequestId: request.id, status: 'pending_review' };
  }

  function requireReviewFields(review) {
    if (
      !review ||
      typeof review.reviewerRef !== 'string' || !review.reviewerRef.trim() ||
      typeof review.reason !== 'string' || !review.reason.trim()
    ) {
      fail('RECOVERY_REVIEW_FIELDS_REQUIRED');
    }
    return { reviewerRef: review.reviewerRef, reason: review.reason };
  }

  async function approveRecoveryRequest(requestId, review) {
    const { reviewerRef, reason } = requireReviewFields(review);
    const at = now();
    const request = await store.getRecoveryRequest(requestId);
    if (!request) fail('RECOVERY_REQUEST_INVALID');
    if (!(await store.decideRecoveryRequest(request.id, 'approved', reviewerRef, reason, at))) {
      fail('RECOVERY_REQUEST_NOT_PENDING');
    }
    const enrollmentToken = Buffer.from(rand.bytes(32)).toString('base64url');
    const expiresAt = at + rcCfg.enrollmentTokenTtlMs;
    await store.insertRecoveryEnrollmentToken({
      id: newId('rtk'),
      requestId: request.id,
      accountId: request.accountId,
      tokenHash: hashRecoveryToken(enrollmentToken),
      createdAt: at,
      expiresAt,
      usedAt: null,
    });
    await auditAppend({ actorId: reviewerRef, action: 'recovery.approved', subjectId: request.accountId, reason });
    // Returned once, to the deciding reviewer, for out-of-band delivery (4d).
    return { recoveryRequestId: request.id, status: 'approved', accountId: request.accountId, enrollmentToken, expiresAt };
  }

  async function rejectRecoveryRequest(requestId, review) {
    const { reviewerRef, reason } = requireReviewFields(review);
    const at = now();
    const request = await store.getRecoveryRequest(requestId);
    if (!request) fail('RECOVERY_REQUEST_INVALID');
    if (!(await store.decideRecoveryRequest(request.id, 'rejected', reviewerRef, reason, at))) {
      fail('RECOVERY_REQUEST_NOT_PENDING');
    }
    await auditAppend({ actorId: reviewerRef, action: 'recovery.rejected', subjectId: request.accountId, reason });
    return { recoveryRequestId: request.id, status: 'rejected' };
  }

  async function resolveRecoveryEnrollmentToken(token, at) {
    if (typeof token !== 'string' || !token) fail('RECOVERY_TOKEN_INVALID');
    const record = await store.getRecoveryEnrollmentTokenByHash(hashRecoveryToken(token));
    if (!record || record.usedAt != null || at >= record.expiresAt) fail('RECOVERY_TOKEN_INVALID');
    return record;
  }

  async function startPasskeyRegistrationRecovery(token) {
    requireWebauthn();
    const at = now();
    const tokenRecord = await resolveRecoveryEnrollmentToken(token, at);
    const account = await store.findAccountById(tokenRecord.accountId);
    if (!account) fail('RECOVERY_TOKEN_INVALID');
    const existing = await store.listPasskeyCredentials(account.id);
    const options = await webauthn.generateRegistrationOptions({
      userName: account.phoneNumber,
      userID: account.id,
      excludeCredentials: existing.map((c) => ({ id: c.credentialId, transports: c.transports })),
    });
    const challengeId = newId('pkch');
    await store.insertPasskeyChallenge({
      id: challengeId,
      accountId: account.id,
      purpose: 'registration_recovery',
      challenge: options.challenge,
      expiresAt: at + pkCfg.challengeTtlMs,
      consumedAt: null,
      createdAt: at,
    });
    return { challengeId, options };
  }

  async function finishPasskeyRegistrationRecovery(token, response, challengeId) {
    requireWebauthn();
    const at = now();
    const tokenRecord = await resolveRecoveryEnrollmentToken(token, at);
    const request = await store.getRecoveryRequest(tokenRecord.requestId);
    if (!request || request.status !== 'approved') fail('RECOVERY_TOKEN_INVALID');
    const challenge = await loadUsablePasskeyChallenge(challengeId, 'registration_recovery', tokenRecord.accountId, at);
    // Consume before verification: first use wins, success or failure.
    if (!(await store.consumePasskeyChallenge(challenge.id, at))) fail('PASSKEY_CHALLENGE_INVALID');
    // The enrollment token burns on first use too: a failed verification
    // consumes it and the reviewer must approve again for a fresh token.
    if (!(await store.consumeRecoveryEnrollmentToken(tokenRecord.id, at))) fail('RECOVERY_TOKEN_INVALID');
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
      accountId: tokenRecord.accountId,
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
    await store.markPasskeyEnrolled(tokenRecord.accountId, at);
    await store.completeRecoveryRequest(request.id, at);
    await store.revokeAllSessions(tokenRecord.accountId, at);
    // Mandatory rotation after recovery: remaining codes die, and every
    // other still-pending request for this account is rejected as superseded.
    await store.invalidateRecoveryCodesForAccount(tokenRecord.accountId, at);
    await store.rejectPendingRecoveryRequests(tokenRecord.accountId, request.id, at, 'superseded_by_recovery');
    await auditAppend({ actorId: tokenRecord.accountId, action: 'recovery.completed', subjectId: tokenRecord.accountId });
    // Deliberately no session is issued: the user signs in afterwards with
    // the new passkey via authenticate/options + authenticate/verify.
    return { credentialId: credential.credentialId, passkeyEnrolled: true, sessionsRevoked: true };
  }


  // --- Roles, authorization and step-up (E1-03) ----------------------------
  // Roles live in account_roles memberships (an account may hold two), never
  // as a column on accounts. 'customer' is the non-revocable base role.
  // Grant/revoke require an admin caller with a fresh passkey session
  // (step-up); nobody can confer a role they do not themselves hold.

  function requireValidRole(role) {
    if (typeof role !== 'string' || !VALID_ROLES.includes(role)) fail('ROLE_INVALID');
    return role;
  }

  async function hasRole(accountId, role) {
    requireValidRole(role);
    return (await store.findActiveRole(accountId, role)) != null;
  }

  async function requireRole(token, ...roles) {
    const auth = await authenticate(token);
    for (const role of roles) {
      if (await hasRole(auth.accountId, role)) return auth;
    }
    fail('ROLE_REQUIRED');
  }

  async function requireStepUp(token) {
    const auth = await authenticate(token);
    // AR-02-D04: the stronger check at the sensitive action. Only a passkey
    // session counts, and only within the step-up window from its creation;
    // a fresh OTP session never suffices, however new it is.
    if (auth.authMethod !== 'passkey' || now() - auth.createdAt > rolesCfg.stepUpWindowMs) {
      fail('STEP_UP_REQUIRED');
    }
    return auth;
  }

  async function getMyRoles(token) {
    const auth = await authenticate(token);
    const account = await store.findAccountById(auth.accountId);
    if (!account) fail('SESSION_INVALID');
    const active = await store.listActiveRoles(account.id);
    return {
      accountId: account.id,
      phoneNumber: account.phoneNumber,
      passkeyEnrolled: account.passkeyEnrolled,
      roles: active.map((r) => r.role),
    };
  }

  async function requireAdminStepUp(token) {
    const auth = await requireStepUp(token);
    if (!(await hasRole(auth.accountId, 'admin'))) fail('ROLE_REQUIRED');
    return auth;
  }

  async function grantRole(callerToken, input = {}) {
    const auth = await requireAdminStepUp(callerToken);
    const role = requireValidRole(input.role);
    const target = typeof input.accountId === 'string' && input.accountId
      ? await store.findAccountById(input.accountId)
      : null;
    if (!target) fail('ROLE_INVALID');
    const at = now();
    const existedBefore = (await store.findActiveRole(target.id, role)) != null;
    const granted = await store.insertRoleIfAbsent({
      id: newId('role'),
      accountId: target.id,
      role,
      grantedBy: auth.accountId,
      grantedAt: at,
      revokedAt: null,
    });
    if (!existedBefore) {
      await auditAppend({ actorId: auth.accountId, action: 'role.granted', subjectId: target.id, reason: role });
    }
    return { accountId: target.id, role, grantedBy: granted.grantedBy, grantedAt: granted.grantedAt };
  }

  async function revokeRole(callerToken, input = {}) {
    const auth = await requireAdminStepUp(callerToken);
    const role = requireValidRole(input.role);
    if (role === 'customer') fail('ROLE_BASE_NON_REVOCABLE');
    const target = typeof input.accountId === 'string' && input.accountId
      ? await store.findAccountById(input.accountId)
      : null;
    if (!target) fail('ROLE_INVALID');
    const revoked = await store.revokeRole(target.id, role, now());
    if (revoked) {
      await auditAppend({ actorId: auth.accountId, action: 'role.revoked', subjectId: target.id, reason: role });
    }
    return { accountId: target.id, role, revoked };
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
    generateRecoveryCodes,
    redeemRecoveryCode,
    approveRecoveryRequest,
    rejectRecoveryRequest,
    startPasskeyRegistrationRecovery,
    finishPasskeyRegistrationRecovery,
    getMyRoles,
    grantRole,
    revokeRole,
    requireRole,
    requireStepUp,
    hasRole,
  };
}
