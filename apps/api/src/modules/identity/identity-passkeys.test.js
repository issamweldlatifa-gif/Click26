"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createIdentityService } = require("./identity-domain.js");
const { createIdentityMemoryStore } = require("./identity-memory-store.js");

const PHONE = "+21612345678";
const PHONE_B = "+21687654321";
const UNKNOWN_PHONE = "+21699999999";

// Fake WebAuthn adapter injected into the domain: it mimics the pinned
// @simplewebauthn/server surface (options + verify results) with no crypto.
// `__uvFalse` simulates a response without user verification; `__fail`
// simulates a failed verification.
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

function makeConcurrentCounterWebauthn() {
  const adapter = makeFakeWebauthn();
  let arrivals = 0;
  let release;
  const bothVerified = new Promise((resolve) => { release = resolve; });
  return {
    ...adapter,
    async verifyAuthenticationResponse({ response }) {
      arrivals += 1;
      if (arrivals === 2) release();
      await bothVerified;
      return {
        verified: true,
        credentialId: response.id,
        newCounter: response.newCounter,
        userVerified: true,
      };
    },
  };
}

function makeService(passkeyConfig, webauthn = makeFakeWebauthn()) {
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
    webauthn,
    passkeyConfig,
  });
  return { service, store, clock, deliveries };
}

const rejectsWithCode = (promise, code) =>
  assert.rejects(promise, (error) => error && error.code === code);

async function bootstrapSession(ctx, phone = PHONE) {
  await ctx.service.requestOtp(phone);
  const delivery = ctx.deliveries[ctx.deliveries.length - 1];
  const verified = await ctx.service.verifyOtp(phone, delivery.code);
  return verified.token;
}

async function enroll(ctx, token, credentialId = "cred-1", responseExtra = {}) {
  const start = await ctx.service.startPasskeyRegistration(token);
  return ctx.service.finishPasskeyRegistration(
    token,
    { id: credentialId, type: "public-key", response: { transports: ["internal"] }, ...responseExtra },
    start.challengeId,
  );
}

test("successful registration stores a public key only and sets passkey_enrolled", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  const account = await ctx.store.findAccountByPhone(PHONE);
  await rejectsWithCode(ctx.service.assertPasskeyEnrolled(account.id), "PASSKEY_ENROLLMENT_REQUIRED");

  const result = await enroll(ctx, token);
  assert.equal(result.passkeyEnrolled, true);
  assert.equal(result.credentialId, "cred-1");

  assert.deepEqual(await ctx.service.assertPasskeyEnrolled(account.id), { accountId: account.id });
  const credentials = await ctx.store.listPasskeyCredentials(account.id);
  assert.equal(credentials.length, 1);
  assert.equal(credentials[0].credentialId, "cred-1");
  assert.equal(Buffer.from(credentials[0].publicKey).toString("utf8"), "fake-public-key");
  assert.equal(credentials[0].counter, 1);
  assert.equal(credentials[0].aaguid, "fake-aaguid");
  // No private material anywhere in the stored record.
  assert.equal(JSON.stringify(credentials[0]).includes("private"), false);
  assert.equal(credentials[0].lastUsedAt, null);
});

test("registration without a valid session is rejected", async () => {
  const ctx = makeService();
  await rejectsWithCode(ctx.service.startPasskeyRegistration("not-a-session"), "SESSION_INVALID");
  await rejectsWithCode(ctx.service.startPasskeyRegistration(undefined), "SESSION_INVALID");
  const token = await bootstrapSession(ctx);
  const start = await ctx.service.startPasskeyRegistration(token);
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistration("not-a-session", { id: "cred-1" }, start.challengeId),
    "SESSION_INVALID",
  );
});

test("UV=false registration is rejected and consumes the challenge", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  const account = await ctx.store.findAccountByPhone(PHONE);
  const start = await ctx.service.startPasskeyRegistration(token);
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistration(token, { id: "cred-1", __uvFalse: true }, start.challengeId),
    "PASSKEY_VERIFICATION_FAILED",
  );
  // The challenge was consumed by the failed attempt.
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistration(token, { id: "cred-1" }, start.challengeId),
    "PASSKEY_CHALLENGE_INVALID",
  );
  await rejectsWithCode(ctx.service.assertPasskeyEnrolled(account.id), "PASSKEY_ENROLLMENT_REQUIRED");
  assert.equal((await ctx.store.listPasskeyCredentials(account.id)).length, 0);
});

test("expired or replayed registration challenges are rejected", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  const expired = await ctx.service.startPasskeyRegistration(token);
  ctx.clock.advance(5 * 60 * 1000 + 1);
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistration(token, { id: "cred-1" }, expired.challengeId),
    "PASSKEY_CHALLENGE_INVALID",
  );
  const start = await ctx.service.startPasskeyRegistration(token);
  await ctx.service.finishPasskeyRegistration(token, { id: "cred-9" }, start.challengeId);
  // Replay of the consumed challenge.
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistration(token, { id: "cred-10" }, start.challengeId),
    "PASSKEY_CHALLENGE_INVALID",
  );
});

test("duplicate credential registration is rejected", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  await enroll(ctx, token, "cred-1");
  const second = await ctx.service.startPasskeyRegistration(token);
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistration(token, { id: "cred-1" }, second.challengeId),
    "PASSKEY_CREDENTIAL_EXISTS",
  );
  const account = await ctx.store.findAccountByPhone(PHONE);
  assert.equal((await ctx.store.listPasskeyCredentials(account.id)).length, 1);
});

test("successful passkey login issues a revocable session and updates the counter", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  await enroll(ctx, token, "cred-1");
  const account = await ctx.store.findAccountByPhone(PHONE);

  const start = await ctx.service.startPasskeyAuthentication(PHONE);
  assert.equal(start.options.allowCredentials.length, 1);
  assert.equal(start.options.allowCredentials[0].id, "cred-1");
  const login = await ctx.service.finishPasskeyAuthentication({ id: "cred-1" }, start.challengeId);
  assert.equal(login.accountId, account.id);
  assert.equal(typeof login.token, "string");
  // Same session rules as OTP bootstrap (4a): authenticates, then revocable.
  assert.equal((await ctx.service.authenticate(login.token)).accountId, account.id);
  await ctx.service.revokeSession(login.token);
  await rejectsWithCode(ctx.service.authenticate(login.token), "SESSION_INVALID");

  const [credential] = await ctx.store.listPasskeyCredentials(account.id);
  assert.equal(credential.counter, 2); // registration stored 1; login reported 2
  assert.equal(typeof credential.lastUsedAt, "number");
});

test("counter regression is rejected with no session and no counter update", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  await enroll(ctx, token, "cred-1", { counter: 5 });
  const account = await ctx.store.findAccountByPhone(PHONE);

  const regressed = await ctx.service.startPasskeyAuthentication(PHONE);
  await rejectsWithCode(
    ctx.service.finishPasskeyAuthentication({ id: "cred-1", newCounter: 5 }, regressed.challengeId),
    "PASSKEY_COUNTER_REGRESSION",
  );
  const [credential] = await ctx.store.listPasskeyCredentials(account.id);
  assert.equal(credential.counter, 5);
  assert.equal(credential.lastUsedAt, null);

  // A strictly increasing counter still logs in afterwards.
  const ok = await ctx.service.startPasskeyAuthentication(PHONE);
  const login = await ctx.service.finishPasskeyAuthentication({ id: "cred-1", newCounter: 6 }, ok.challengeId);
  assert.equal(login.accountId, account.id);
});

test("concurrent passkey verification cannot regress the stored counter", async () => {
  const ctx = makeService(undefined, makeConcurrentCounterWebauthn());
  const token = await bootstrapSession(ctx);
  await enroll(ctx, token, "cred-concurrent", { counter: 1 });

  const first = await ctx.service.startPasskeyAuthentication(PHONE);
  const second = await ctx.service.startPasskeyAuthentication(PHONE);
  const outcomes = await Promise.allSettled([
    ctx.service.finishPasskeyAuthentication(
      { id: "cred-concurrent", newCounter: 3 },
      first.challengeId,
    ),
    ctx.service.finishPasskeyAuthentication(
      { id: "cred-concurrent", newCounter: 2 },
      second.challengeId,
    ),
  ]);

  assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
  const rejected = outcomes.find((outcome) => outcome.status === "rejected");
  assert.equal(rejected.reason.code, "PASSKEY_COUNTER_REGRESSION");
  const account = await ctx.store.findAccountByPhone(PHONE);
  const [credential] = await ctx.store.listPasskeyCredentials(account.id);
  assert.equal(credential.counter, 3);
});

test("unknown phone gets the generic options shape and verification is rejected", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  await enroll(ctx, token, "cred-1");

  const known = await ctx.service.startPasskeyAuthentication(PHONE);
  const unknown = await ctx.service.startPasskeyAuthentication(UNKNOWN_PHONE);
  assert.deepEqual(Object.keys(unknown).sort(), Object.keys(known).sort());
  assert.deepEqual(unknown.options.allowCredentials, []);
  assert.equal(typeof unknown.challengeId, "string");

  await rejectsWithCode(
    ctx.service.finishPasskeyAuthentication({ id: "cred-1" }, unknown.challengeId),
    "PASSKEY_VERIFICATION_FAILED",
  );
});

test("finishing without a challengeId is rejected on both flows", async () => {
  const ctx = makeService();
  const token = await bootstrapSession(ctx);
  await enroll(ctx, token, "cred-1");
  await rejectsWithCode(
    ctx.service.finishPasskeyAuthentication({ id: "cred-1" }, undefined),
    "PASSKEY_CHALLENGE_INVALID",
  );
  await rejectsWithCode(
    ctx.service.finishPasskeyAuthentication({ id: "cred-1" }, ""),
    "PASSKEY_CHALLENGE_INVALID",
  );
  await rejectsWithCode(
    ctx.service.finishPasskeyRegistration(token, { id: "cred-2" }, undefined),
    "PASSKEY_CHALLENGE_INVALID",
  );
});

test("a credential belonging to another account cannot log in here", async () => {
  const ctx = makeService();
  const tokenA = await bootstrapSession(ctx, PHONE);
  await enroll(ctx, tokenA, "cred-a");
  const tokenB = await bootstrapSession(ctx, PHONE_B);
  await enroll(ctx, tokenB, "cred-b");

  const startB = await ctx.service.startPasskeyAuthentication(PHONE_B);
  await rejectsWithCode(
    ctx.service.finishPasskeyAuthentication({ id: "cred-a" }, startB.challengeId),
    "PASSKEY_VERIFICATION_FAILED",
  );
});

test("registration beyond maxCredentialsPerAccount is rejected", async () => {
  const ctx = makeService({ maxCredentialsPerAccount: 1 });
  const token = await bootstrapSession(ctx);
  await enroll(ctx, token, "cred-1");
  await rejectsWithCode(ctx.service.startPasskeyRegistration(token), "PASSKEY_LIMIT_REACHED");
});
