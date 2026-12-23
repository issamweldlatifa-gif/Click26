"use strict";

const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const { createIdentityService } = require("./identity-domain.js");
const { createIdentityMemoryStore } = require("./identity-memory-store.js");

const PHONE = "+21612345678";
const DAY_MS = 24 * 60 * 60 * 1000;

// Fake WebAuthn adapter, same surface as identity-passkeys.test.js.
function makeFakeWebauthn() {
  let sequence = 0;
  return {
    async generateRegistrationOptions({ userName, userID, excludeCredentials }) {
      sequence += 1;
      return {
        challenge: `fake-reg-challenge-${sequence}`,
        rp: { name: "Click26", id: "localhost" },
        user: { id: Buffer.from(String(userID)).toString("base64url"), name: userName },
        excludeCredentials: excludeCredentials || [],
        authenticatorSelection: { userVerification: "required" },
      };
    },
    async verifyRegistrationResponse({ response }) {
      if (!response || response.__fail) return { verified: false };
      return {
        verified: true,
        credentialId: response.id,
        publicKey: Buffer.from(response.publicKey || "fake-public-key"),
        counter: response.counter ?? 1,
        transports: response.transports || ["internal"],
        aaguid: "fake-aaguid",
        userVerified: response.__uvFalse ? false : true,
      };
    },
    async generateAuthenticationOptions({ allowCredentials }) {
      sequence += 1;
      return {
        challenge: `fake-auth-challenge-${sequence}`,
        allowCredentials: allowCredentials || [],
        userVerification: "required",
      };
    },
    async verifyAuthenticationResponse({ response, credential }) {
      if (!response || response.id !== credential.credentialId) return { verified: false };
      return {
        verified: true,
        credentialId: response.id,
        newCounter: response.newCounter ?? credential.counter + 1,
        userVerified: response.__uvFalse ? false : true,
      };
    },
  };
}

function makeService() {
  let now = 1700000000000;
  const clock = {
    now: () => now,
    advance: (ms) => {
      now += ms;
    },
  };
  const deliveries = [];
  const delivery = {
    deliverOtp: async (phoneNumber, code) => {
      deliveries.push({ phoneNumber, code });
    },
  };
  const store = createIdentityMemoryStore();
  const service = createIdentityService({
    store,
    clock,
    delivery,
    pepper: "test-pepper",
    webauthn: makeFakeWebauthn(),
  });
  return { service, store, clock, deliveries };
}

const rejectsWithCode = (promise, code) =>
  assert.rejects(promise, (error) => error && error.code === code);

async function bootstrapSession(ctx, phone = PHONE) {
  await ctx.service.requestOtp(phone);
  const delivery = ctx.deliveries[ctx.deliveries.length - 1];
  const verified = await ctx.service.verifyOtp(phone, delivery.code);
  assert.equal(verified && (await ctx.service.authenticate(verified.token)).authMethod, "otp");
  return verified.token;
}

async function enroll(ctx, token, credentialId = "cred-1") {
  const start = await ctx.service.startPasskeyRegistration(token);
  return ctx.service.finishPasskeyRegistration(token, { id: credentialId, type: "public-key" }, start.challengeId);
}

async function passkeyLogin(ctx, credentialId = "cred-1", phone = PHONE) {
  const start = await ctx.service.startPasskeyAuthentication(phone);
  const login = await ctx.service.finishPasskeyAuthentication({ id: credentialId }, start.challengeId);
  assert.equal((await ctx.service.authenticate(login.token)).authMethod, "passkey");
  return login.token;
}

async function enrolledContext() {
  const ctx = makeService();
  const otpToken = await bootstrapSession(ctx);
  await enroll(ctx, otpToken, "cred-1");
  const passkeyToken = await passkeyLogin(ctx, "cred-1");
  const account = await ctx.store.findAccountByPhone(PHONE);
  return { ...ctx, account, otpToken, passkeyToken };
}

function hashOf(code) {
  const normalized = code.replace(/[\s-]/g, "").toUpperCase();
  return createHmac("sha256", "test-pepper").update(`recovery-code:${normalized}`).digest("hex");
}

test("generating recovery codes from an OTP session is rejected; passkey session works", async () => {
  const ctx = makeService();
  const otpToken = await bootstrapSession(ctx);
  await rejectsWithCode(ctx.service.generateRecoveryCodes(otpToken), "RECOVERY_PASSKEY_SESSION_REQUIRED");
  await rejectsWithCode(ctx.service.generateRecoveryCodes("not-a-session"), "SESSION_INVALID");

  await enroll(ctx, otpToken, "cred-1");
  const passkeyToken = await passkeyLogin(ctx, "cred-1");
  const { codes, expiresAt } = await ctx.service.generateRecoveryCodes(passkeyToken);
  assert.equal(codes.length, 10);
  for (const code of codes) assert.match(code, /^[0-9A-V]{4}(-[0-9A-V]{4}){7}$/);
  assert.equal(new Set(codes).size, 10);
  assert.equal(expiresAt, ctx.clock.now() + 90 * DAY_MS);
});

test("recovery codes are stored as hashes only, never plaintext", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const active = await ctx.store.listActiveRecoveryCodes(ctx.account.id);
  assert.equal(active.length, 10);
  for (const row of active) {
    assert.match(row.codeHash, /^[0-9a-f]{64}$/);
    assert.deepEqual(Object.keys(row).sort(), [
      "accountId",
      "codeHash",
      "createdAt",
      "expiresAt",
      "id",
      "invalidatedAt",
      "usedAt",
    ]);
  }
  const serialized = JSON.stringify(active);
  for (const code of codes) {
    assert.equal(serialized.includes(code), false);
    assert.equal(serialized.includes(code.replace(/-/g, "")), false);
  }
  // Stored hashes are exactly HMAC(pepper, 'recovery-code:' + normalized).
  assert.deepEqual(new Set(active.map((r) => r.codeHash)), new Set(codes.map(hashOf)));
});

test("regenerating invalidates the previous batch (rotation)", async () => {
  const ctx = await enrolledContext();
  const first = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const second = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  await rejectsWithCode(ctx.service.redeemRecoveryCode(first.codes[0]), "RECOVERY_CODE_INVALID");
  const active = await ctx.store.listActiveRecoveryCodes(ctx.account.id);
  assert.equal(active.length, 10);
  assert.deepEqual(new Set(active.map((r) => r.codeHash)), new Set(second.codes.map(hashOf)));
  const redeemed = await ctx.service.redeemRecoveryCode(second.codes[0]);
  assert.equal(redeemed.status, "pending_review");
});

test("unknown, malformed or missing codes all fail with the same generic error", async () => {
  const ctx = await enrolledContext();
  await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  for (const bad of ["0000-0000-0000-0000-0000-0000-0000-0000", "garbage!", "", undefined, null, 42]) {
    await rejectsWithCode(ctx.service.redeemRecoveryCode(bad), "RECOVERY_CODE_INVALID");
  }
});

test("successful redeem opens pending_review only: no session, no enrollment token", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const result = await ctx.service.redeemRecoveryCode(codes[0]);
  assert.deepEqual(Object.keys(result).sort(), ["recoveryRequestId", "status"]);
  assert.equal(result.status, "pending_review");
  const request = await ctx.store.getRecoveryRequest(result.recoveryRequestId);
  assert.equal(request.status, "pending_review");
  assert.equal(request.accountId, ctx.account.id);
  // The same code cannot be redeemed twice.
  await rejectsWithCode(ctx.service.redeemRecoveryCode(codes[0]), "RECOVERY_CODE_INVALID");
  // Spaced/lowercase presentation of another code normalizes and works.
  const variant = await ctx.service.redeemRecoveryCode(codes[1].toLowerCase().replace(/-/g, " "));
  assert.equal(variant.status, "pending_review");
});

test("approval requires reviewerRef and reason, records them, and cannot be repeated", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const { recoveryRequestId } = await ctx.service.redeemRecoveryCode(codes[0]);
  await rejectsWithCode(ctx.service.approveRecoveryRequest(recoveryRequestId, {}), "RECOVERY_REVIEW_FIELDS_REQUIRED");
  await rejectsWithCode(
    ctx.service.approveRecoveryRequest(recoveryRequestId, { reviewerRef: "reviewer-1" }),
    "RECOVERY_REVIEW_FIELDS_REQUIRED",
  );
  await rejectsWithCode(
    ctx.service.approveRecoveryRequest(recoveryRequestId, { reviewerRef: " ", reason: "x" }),
    "RECOVERY_REVIEW_FIELDS_REQUIRED",
  );

  const approved = await ctx.service.approveRecoveryRequest(recoveryRequestId, {
    reviewerRef: "reviewer-1",
    reason: "identity verified by phone callback",
  });
  assert.equal(approved.status, "approved");
  assert.equal(approved.accountId, ctx.account.id);
  assert.equal(approved.expiresAt, ctx.clock.now() + 30 * 60 * 1000);
  assert.equal(typeof approved.enrollmentToken, "string");
  assert.ok(approved.enrollmentToken.length >= 32);
  const request = await ctx.store.getRecoveryRequest(recoveryRequestId);
  assert.equal(request.status, "approved");
  assert.equal(request.reviewerRef, "reviewer-1");
  assert.equal(request.reviewReason, "identity verified by phone callback");
  assert.equal(typeof request.decidedAt, "number");

  await rejectsWithCode(
    ctx.service.approveRecoveryRequest(recoveryRequestId, { reviewerRef: "reviewer-2", reason: "again" }),
    "RECOVERY_REQUEST_NOT_PENDING",
  );
  await rejectsWithCode(
    ctx.service.rejectRecoveryRequest(recoveryRequestId, { reviewerRef: "reviewer-2", reason: "late no" }),
    "RECOVERY_REQUEST_NOT_PENDING",
  );
});

test("rejection requires audit fields, mints no token, and cannot be repeated", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const { recoveryRequestId } = await ctx.service.redeemRecoveryCode(codes[0]);
  await rejectsWithCode(
    ctx.service.rejectRecoveryRequest(recoveryRequestId, { reason: "no fields" }),
    "RECOVERY_REVIEW_FIELDS_REQUIRED",
  );
  const rejected = await ctx.service.rejectRecoveryRequest(recoveryRequestId, {
    reviewerRef: "reviewer-9",
    reason: "could not verify identity",
  });
  assert.deepEqual(rejected, { recoveryRequestId, status: "rejected" });
  assert.equal((await ctx.store.getRecoveryRequest(recoveryRequestId)).status, "rejected");
  await rejectsWithCode(
    ctx.service.rejectRecoveryRequest(recoveryRequestId, { reviewerRef: "reviewer-9", reason: "again" }),
    "RECOVERY_REQUEST_NOT_PENDING",
  );
});

test("recovery registration before approval, or with a session token, is rejected", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  await ctx.service.redeemRecoveryCode(codes[0]); // pending_review, not approved
  await rejectsWithCode(ctx.service.startPasskeyRegistrationRecovery("junk-token"), "RECOVERY_TOKEN_INVALID");
  await rejectsWithCode(ctx.service.startPasskeyRegistrationRecovery(ctx.passkeyToken), "RECOVERY_TOKEN_INVALID");
  await rejectsWithCode(ctx.service.startPasskeyRegistrationRecovery(ctx.otpToken), "RECOVERY_TOKEN_INVALID");
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistrationRecovery("junk-token", { id: "cred-x" }, "pkch_whatever"),
    "RECOVERY_TOKEN_INVALID",
  );
});

test("an expired enrollment token cannot start recovery registration", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const { recoveryRequestId } = await ctx.service.redeemRecoveryCode(codes[0]);
  const approved = await ctx.service.approveRecoveryRequest(recoveryRequestId, {
    reviewerRef: "reviewer-1",
    reason: "ok",
  });
  ctx.clock.advance(31 * 60 * 1000);
  await rejectsWithCode(
    ctx.service.startPasskeyRegistrationRecovery(approved.enrollmentToken),
    "RECOVERY_TOKEN_INVALID",
  );
});

test("full recovery: completes request, revokes sessions, rotates codes, issues no session", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const first = await ctx.service.redeemRecoveryCode(codes[0]);
  const otherPending = await ctx.service.redeemRecoveryCode(codes[1]);
  const approved = await ctx.service.approveRecoveryRequest(first.recoveryRequestId, {
    reviewerRef: "reviewer-1",
    reason: "lost phone, verified",
  });

  const start = await ctx.service.startPasskeyRegistrationRecovery(approved.enrollmentToken);
  const result = await ctx.service.finishPasskeyRegistrationRecovery(
    approved.enrollmentToken,
    { id: "cred-new", type: "public-key" },
    start.challengeId,
  );
  assert.deepEqual(result, { credentialId: "cred-new", passkeyEnrolled: true, sessionsRevoked: true });
  // Deliberately no session: the user signs in with the new passkey next.
  assert.equal("token" in result, false);
  assert.equal("sessionId" in result, false);

  assert.equal((await ctx.store.getRecoveryRequest(first.recoveryRequestId)).status, "completed");
  // The other pending request was rejected as superseded.
  assert.equal((await ctx.store.getRecoveryRequest(otherPending.recoveryRequestId)).status, "rejected");
  // Every prior session (passkey and OTP bootstrap) is revoked.
  await rejectsWithCode(ctx.service.authenticate(ctx.passkeyToken), "SESSION_INVALID");
  await rejectsWithCode(ctx.service.authenticate(ctx.otpToken), "SESSION_INVALID");
  // Remaining recovery codes were invalidated by the mandatory rotation.
  await rejectsWithCode(ctx.service.redeemRecoveryCode(codes[2]), "RECOVERY_CODE_INVALID");
  // The enrollment token is single-use.
  await rejectsWithCode(ctx.service.startPasskeyRegistrationRecovery(approved.enrollmentToken), "RECOVERY_TOKEN_INVALID");
  // Signing in with the new passkey works.
  const login = await ctx.service.finishPasskeyAuthentication(
    { id: "cred-new" },
    (await ctx.service.startPasskeyAuthentication(PHONE)).challengeId,
  );
  assert.equal((await ctx.service.authenticate(login.token)).authMethod, "passkey");
});

test("a failed recovery verification burns the enrollment token (first use wins)", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const { recoveryRequestId } = await ctx.service.redeemRecoveryCode(codes[0]);
  const approved = await ctx.service.approveRecoveryRequest(recoveryRequestId, {
    reviewerRef: "reviewer-1",
    reason: "ok",
  });
  const start = await ctx.service.startPasskeyRegistrationRecovery(approved.enrollmentToken);
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistrationRecovery(
      approved.enrollmentToken,
      { id: "cred-x", __fail: true },
      start.challengeId,
    ),
    "PASSKEY_VERIFICATION_FAILED",
  );
  // The token was consumed by the failed attempt: it cannot be reused.
  await rejectsWithCode(
    ctx.service.startPasskeyRegistrationRecovery(approved.enrollmentToken),
    "RECOVERY_TOKEN_INVALID",
  );
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistrationRecovery(approved.enrollmentToken, { id: "cred-y" }, start.challengeId),
    "RECOVERY_TOKEN_INVALID",
  );
});

test("duplicate credential through recovery registration is rejected", async () => {
  const ctx = await enrolledContext();
  const { codes } = await ctx.service.generateRecoveryCodes(ctx.passkeyToken);
  const { recoveryRequestId } = await ctx.service.redeemRecoveryCode(codes[0]);
  const approved = await ctx.service.approveRecoveryRequest(recoveryRequestId, {
    reviewerRef: "reviewer-1",
    reason: "ok",
  });
  const start = await ctx.service.startPasskeyRegistrationRecovery(approved.enrollmentToken);
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistrationRecovery(approved.enrollmentToken, { id: "cred-1" }, start.challengeId),
    "PASSKEY_CREDENTIAL_EXISTS",
  );
});

test("a second authenticator returns credentialCount 2 and the immediate warning", async () => {
  const ctx = makeService();
  const otpToken = await bootstrapSession(ctx);
  const first = await enroll(ctx, otpToken, "cred-1");
  assert.equal(first.credentialCount, 1);
  assert.equal(first.warning, undefined);
  const second = await enroll(ctx, otpToken, "cred-2");
  assert.equal(second.credentialCount, 2);
  assert.equal(second.warning, "second_authenticator_added");
});
