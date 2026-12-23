"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createIdentityService } = require("./identity-domain.js");
const { createIdentityMemoryStore } = require("./identity-memory-store.js");
const { createAuditService } = require("../audit/audit-domain.js");
const { createAuditMemoryStore } = require("../audit/audit-memory-store.js");

const ADMIN_PHONE = "+21610000001";
const USER_PHONE = "+21610000002";
const OTHER_PHONE = "+21610000003";

// Fake WebAuthn adapter, same surface as identity-roles.test.js.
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

function makeService(withAudit = true) {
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
  const auditStore = createAuditMemoryStore();
  const audit = withAudit
    ? createAuditService({ store: auditStore, pepper: "audit-test-pepper", clock })
    : undefined;
  const service = createIdentityService({
    store,
    clock,
    delivery,
    pepper: "test-pepper",
    webauthn: makeFakeWebauthn(),
    audit,
  });
  return { service, store, clock, deliveries, audit, auditStore };
}

const rejectsWithCode = (promise, code) =>
  assert.rejects(promise, (error) => error && error.code === code);

async function bootstrap(ctx, phone) {
  await ctx.service.requestOtp(phone);
  const delivery = ctx.deliveries[ctx.deliveries.length - 1];
  const verified = await ctx.service.verifyOtp(phone, delivery.code);
  const account = await ctx.store.findAccountByPhone(phone);
  return { token: verified.token, account };
}

async function enroll(ctx, token, credentialId) {
  const start = await ctx.service.startPasskeyRegistration(token);
  return ctx.service.finishPasskeyRegistration(token, { id: credentialId, type: "public-key" }, start.challengeId);
}

async function passkeyLogin(ctx, phone, credentialId) {
  const start = await ctx.service.startPasskeyAuthentication(phone);
  const login = await ctx.service.finishPasskeyAuthentication({ id: credentialId }, start.challengeId);
  return login.token;
}

let seedSequence = 0;
async function seedRole(ctx, accountId, role) {
  seedSequence += 1;
  return ctx.store.insertRoleIfAbsent({
    id: `role-seed-${seedSequence}`,
    accountId,
    role,
    grantedBy: "test-seed",
    grantedAt: ctx.clock.now(),
    revokedAt: null,
  });
}

async function makeAdmin(ctx) {
  const { token: otpToken, account } = await bootstrap(ctx, ADMIN_PHONE);
  await enroll(ctx, otpToken, "cred-admin");
  await seedRole(ctx, account.id, "admin");
  const passkeyToken = await passkeyLogin(ctx, ADMIN_PHONE, "cred-admin");
  return { otpToken, passkeyToken, account };
}

test("granting a role writes exactly one role.granted audit event (actor, action, subject)", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);

  await ctx.service.grantRole(admin.passkeyToken, { accountId: target.account.id, role: "seller" });
  let events = await ctx.audit.listEvents({ action: "role.granted" });
  assert.equal(events.length, 1);
  assert.equal(events[0].actorId, admin.account.id);
  assert.equal(events[0].subjectId, target.account.id);
  assert.equal(events[0].reason, "seller");
  assert.equal(await ctx.audit.verifyChain(), true);

  // An idempotent duplicate grant creates no new membership and no new event.
  await ctx.service.grantRole(admin.passkeyToken, { accountId: target.account.id, role: "seller" });
  events = await ctx.audit.listEvents({ action: "role.granted" });
  assert.equal(events.length, 1);

  // Revoking writes role.revoked with the admin as actor.
  await ctx.service.revokeRole(admin.passkeyToken, { accountId: target.account.id, role: "seller" });
  const revocations = await ctx.audit.listEvents({ action: "role.revoked" });
  assert.equal(revocations.length, 1);
  assert.equal(revocations[0].actorId, admin.account.id);
  assert.equal(revocations[0].subjectId, target.account.id);
});

test("a rejected grant (customer caller) writes no audit event", async () => {
  const ctx = makeService();
  const user = await bootstrap(ctx, USER_PHONE);
  await enroll(ctx, user.token, "cred-user");
  const other = await bootstrap(ctx, OTHER_PHONE);
  const userPasskey = await passkeyLogin(ctx, USER_PHONE, "cred-user");
  await rejectsWithCode(
    ctx.service.grantRole(userPasskey, { accountId: other.account.id, role: "seller" }),
    "ROLE_REQUIRED",
  );
  // The customer's own passkey registration is audited; nothing else was.
  const all = await ctx.audit.listEvents({});
  assert.deepEqual(all.map((e) => e.action), ["passkey.registered"]);
});

test("approving a recovery request writes recovery.approved with the review reason", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const user = await bootstrap(ctx, USER_PHONE);
  await enroll(ctx, user.token, "cred-user");
  const userPasskey = await passkeyLogin(ctx, USER_PHONE, "cred-user");
  const { codes } = await ctx.service.generateRecoveryCodes(userPasskey);
  const { recoveryRequestId } = await ctx.service.redeemRecoveryCode(codes[0]);

  await ctx.service.approveRecoveryRequest(recoveryRequestId, {
    reviewerRef: admin.account.id,
    reason: "identity verified by phone callback",
  });
  const events = await ctx.audit.listEvents({ action: "recovery.approved" });
  assert.equal(events.length, 1);
  assert.equal(events[0].actorId, admin.account.id);
  assert.equal(events[0].subjectId, user.account.id);
  assert.equal(events[0].reason, "identity verified by phone callback");
});

test("completing a recovery registration writes recovery.completed for the account", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const user = await bootstrap(ctx, USER_PHONE);
  await enroll(ctx, user.token, "cred-user");
  const userPasskey = await passkeyLogin(ctx, USER_PHONE, "cred-user");
  const { codes } = await ctx.service.generateRecoveryCodes(userPasskey);
  const { recoveryRequestId } = await ctx.service.redeemRecoveryCode(codes[0]);
  const approved = await ctx.service.approveRecoveryRequest(recoveryRequestId, {
    reviewerRef: admin.account.id,
    reason: "lost phone",
  });
  const start = await ctx.service.startPasskeyRegistrationRecovery(approved.enrollmentToken);
  await ctx.service.finishPasskeyRegistrationRecovery(
    approved.enrollmentToken,
    { id: "cred-new", type: "public-key" },
    start.challengeId,
  );
  const events = await ctx.audit.listEvents({ action: "recovery.completed" });
  assert.equal(events.length, 1);
  assert.equal(events[0].actorId, user.account.id);
  assert.equal(events[0].subjectId, user.account.id);
  assert.equal(await ctx.audit.verifyChain(), true);
});

test("a service constructed without an audit sink behaves exactly as before", async () => {
  const ctx = makeService(false);
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  const granted = await ctx.service.grantRole(admin.passkeyToken, {
    accountId: target.account.id,
    role: "seller",
  });
  assert.equal(granted.role, "seller");
  assert.equal(await ctx.service.hasRole(target.account.id, "seller"), true);
});

test("audit append failures propagate to the caller (fail closed)", async () => {
  const ctx = makeService(false);
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  ctx.service = createIdentityService({
    store: ctx.store,
    clock: ctx.clock,
    pepper: "test-pepper",
    webauthn: makeFakeWebauthn(),
    audit: {
      append: async () => {
        throw new Error("audit sink down");
      },
    },
  });
  await assert.rejects(
    ctx.service.grantRole(admin.passkeyToken, { accountId: target.account.id, role: "seller" }),
    /audit sink down/,
  );
});
