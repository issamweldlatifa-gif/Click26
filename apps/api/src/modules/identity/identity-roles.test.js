"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createIdentityService } = require("./identity-domain.js");
const { createIdentityMemoryStore } = require("./identity-memory-store.js");

const ADMIN_PHONE = "+21610000001";
const USER_PHONE = "+21610000002";
const OTHER_PHONE = "+21610000003";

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

test("a new account receives the customer base role automatically", async () => {
  const ctx = makeService();
  const { token, account } = await bootstrap(ctx, USER_PHONE);
  const active = await ctx.store.listActiveRoles(account.id);
  assert.deepEqual(active.map((r) => r.role), ["customer"]);
  assert.equal(active[0].grantedBy, "system");
  const mine = await ctx.service.getMyRoles(token);
  assert.deepEqual(mine.roles, ["customer"]);
});

test("customer role is backfilled for pre-roles accounts on requestOtp, exactly once", async () => {
  const ctx = makeService();
  // An account created directly in the store (as pre-4d accounts were) has
  // no roles at all until requestOtp runs.
  const legacy = await ctx.store.insertAccountIfAbsent({
    id: "acc-legacy",
    phoneNumber: USER_PHONE,
    passkeyEnrolled: false,
    createdAt: ctx.clock.now(),
    updatedAt: ctx.clock.now(),
  });
  assert.deepEqual(await ctx.store.listActiveRoles(legacy.id), []);

  await ctx.service.requestOtp(USER_PHONE);
  const granted = await ctx.store.listActiveRoles(legacy.id);
  assert.equal(granted.length, 1);
  assert.equal(granted[0].role, "customer");
  assert.equal(granted[0].grantedBy, "system");

  ctx.clock.advance(61000);
  await ctx.service.requestOtp(USER_PHONE);
  const afterSecond = await ctx.store.listActiveRoles(legacy.id);
  assert.equal(afterSecond.length, 1);
  assert.equal(afterSecond[0].id, granted[0].id);
});

test("a customer with a fresh passkey session still cannot grant roles", async () => {
  const ctx = makeService();
  const user = await bootstrap(ctx, USER_PHONE);
  await enroll(ctx, user.token, "cred-user");
  const other = await bootstrap(ctx, OTHER_PHONE);
  const userPasskey = await passkeyLogin(ctx, USER_PHONE, "cred-user");
  await rejectsWithCode(
    ctx.service.grantRole(userPasskey, { accountId: other.account.id, role: "seller" }),
    "ROLE_REQUIRED",
  );
  // And nobody can confer a role on themselves without holding admin.
  await rejectsWithCode(
    ctx.service.grantRole(userPasskey, { accountId: user.account.id, role: "admin" }),
    "ROLE_REQUIRED",
  );
});

test("staff cannot grant roles either (admin only)", async () => {
  const ctx = makeService();
  const user = await bootstrap(ctx, USER_PHONE);
  await enroll(ctx, user.token, "cred-user");
  await seedRole(ctx, user.account.id, "staff");
  const other = await bootstrap(ctx, OTHER_PHONE);
  const userPasskey = await passkeyLogin(ctx, USER_PHONE, "cred-user");
  await rejectsWithCode(
    ctx.service.grantRole(userPasskey, { accountId: other.account.id, role: "seller" }),
    "ROLE_REQUIRED",
  );
});

test("an admin OTP session never satisfies step-up, however fresh", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  await rejectsWithCode(
    ctx.service.grantRole(admin.otpToken, { accountId: target.account.id, role: "seller" }),
    "STEP_UP_REQUIRED",
  );
  await rejectsWithCode(ctx.service.requireStepUp(admin.otpToken), "STEP_UP_REQUIRED");
});

test("an admin passkey session older than the step-up window is refused", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  ctx.clock.advance(11 * 60 * 1000);
  await rejectsWithCode(
    ctx.service.grantRole(admin.passkeyToken, { accountId: target.account.id, role: "seller" }),
    "STEP_UP_REQUIRED",
  );
});

test("an admin with a fresh passkey grants seller; duplicate grant is idempotent", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  const granted = await ctx.service.grantRole(admin.passkeyToken, {
    accountId: target.account.id,
    role: "seller",
  });
  assert.equal(granted.role, "seller");
  assert.equal(granted.grantedBy, admin.account.id);
  assert.equal(await ctx.service.hasRole(target.account.id, "seller"), true);

  const again = await ctx.service.grantRole(admin.passkeyToken, {
    accountId: target.account.id,
    role: "seller",
  });
  assert.equal(again.grantedBy, admin.account.id);
  const sellers = (await ctx.store.listActiveRoles(target.account.id)).filter((r) => r.role === "seller");
  assert.equal(sellers.length, 1);
  assert.deepEqual([...(await ctx.service.getMyRoles(target.token)).roles].sort(), ["customer", "seller"]);
});

test("revoking a role stops access immediately", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  await ctx.service.grantRole(admin.passkeyToken, { accountId: target.account.id, role: "seller" });
  assert.equal(await ctx.service.hasRole(target.account.id, "seller"), true);

  const revoked = await ctx.service.revokeRole(admin.passkeyToken, {
    accountId: target.account.id,
    role: "seller",
  });
  assert.equal(revoked.revoked, true);
  assert.equal(await ctx.service.hasRole(target.account.id, "seller"), false);
  await rejectsWithCode(ctx.service.requireRole(target.token, "seller"), "ROLE_REQUIRED");
  assert.deepEqual((await ctx.service.getMyRoles(target.token)).roles, ["customer"]);
});

test("the customer base role can never be revoked", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  await rejectsWithCode(
    ctx.service.revokeRole(admin.passkeyToken, { accountId: target.account.id, role: "customer" }),
    "ROLE_BASE_NON_REVOCABLE",
  );
  assert.equal(await ctx.service.hasRole(target.account.id, "customer"), true);
});

test("unknown roles are rejected on grant, revoke and hasRole", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const target = await bootstrap(ctx, USER_PHONE);
  await rejectsWithCode(
    ctx.service.grantRole(admin.passkeyToken, { accountId: target.account.id, role: "superuser" }),
    "ROLE_INVALID",
  );
  await rejectsWithCode(
    ctx.service.revokeRole(admin.passkeyToken, { accountId: target.account.id, role: "superuser" }),
    "ROLE_INVALID",
  );
  await rejectsWithCode(ctx.service.hasRole(target.account.id, "superuser"), "ROLE_INVALID");
});

test("me returns account identity fields and active roles", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const mine = await ctx.service.getMyRoles(admin.passkeyToken);
  assert.equal(mine.accountId, admin.account.id);
  assert.equal(mine.phoneNumber, ADMIN_PHONE);
  assert.equal(mine.passkeyEnrolled, true);
  assert.deepEqual([...mine.roles].sort(), ["admin", "customer"]);
});

test("admin and staff approve recovery with reviewerRef derived from the session account", async () => {
  const ctx = makeService();
  const admin = await makeAdmin(ctx);
  const user = await bootstrap(ctx, USER_PHONE);
  await enroll(ctx, user.token, "cred-user");
  const userPasskey = await passkeyLogin(ctx, USER_PHONE, "cred-user");
  const { codes } = await ctx.service.generateRecoveryCodes(userPasskey);

  const first = await ctx.service.redeemRecoveryCode(codes[0]);
  const auth = await ctx.service.requireRole(admin.passkeyToken, "admin", "staff");
  await ctx.service.requireStepUp(admin.passkeyToken);
  const approved = await ctx.service.approveRecoveryRequest(first.recoveryRequestId, {
    reviewerRef: auth.accountId,
    reason: "identity verified",
  });
  assert.equal(approved.status, "approved");
  assert.equal((await ctx.store.getRecoveryRequest(first.recoveryRequestId)).reviewerRef, admin.account.id);

  // Staff (seeded) with a fresh passkey session may decide the next one.
  const staff = await bootstrap(ctx, OTHER_PHONE);
  await enroll(ctx, staff.token, "cred-staff");
  await seedRole(ctx, staff.account.id, "staff");
  const staffPasskey = await passkeyLogin(ctx, OTHER_PHONE, "cred-staff");
  const second = await ctx.service.redeemRecoveryCode(codes[1]);
  const staffAuth = await ctx.service.requireRole(staffPasskey, "admin", "staff");
  await ctx.service.requireStepUp(staffPasskey);
  await ctx.service.approveRecoveryRequest(second.recoveryRequestId, {
    reviewerRef: staffAuth.accountId,
    reason: "verified too",
  });
  assert.equal((await ctx.store.getRecoveryRequest(second.recoveryRequestId)).reviewerRef, staff.account.id);
});

test("staff with an OTP session cannot approve (step-up required)", async () => {
  const ctx = makeService();
  const staff = await bootstrap(ctx, USER_PHONE);
  await seedRole(ctx, staff.account.id, "staff");
  const auth = await ctx.service.requireRole(staff.token, "admin", "staff");
  assert.equal(auth.accountId, staff.account.id);
  await rejectsWithCode(ctx.service.requireStepUp(staff.token), "STEP_UP_REQUIRED");
});

test("revoke-all kills every session of the account and spares other accounts", async () => {
  const ctx = makeService();
  const user = await bootstrap(ctx, USER_PHONE);
  await enroll(ctx, user.token, "cred-user");
  const userPasskey = await passkeyLogin(ctx, USER_PHONE, "cred-user");
  const other = await bootstrap(ctx, OTHER_PHONE);

  await ctx.service.authenticate(user.token);
  await ctx.service.authenticate(userPasskey);
  await ctx.service.authenticate(other.token);

  const auth = await ctx.service.authenticate(userPasskey);
  await ctx.service.revokeAllSessions(auth.accountId);
  await rejectsWithCode(ctx.service.authenticate(user.token), "SESSION_INVALID");
  await rejectsWithCode(ctx.service.authenticate(userPasskey), "SESSION_INVALID");
  assert.equal((await ctx.service.authenticate(other.token)).accountId, other.account.id);

  // Single-session revoke still works as in 4a.
  const fresh = await passkeyLogin(ctx, OTHER_PHONE, "cred-other").catch(() => null);
  assert.equal(fresh, null); // other never enrolled a passkey in this test
  const otherSecond = await bootstrap(ctx, "+21610000004");
  await ctx.service.revokeSession(otherSecond.token);
  await rejectsWithCode(ctx.service.authenticate(otherSecond.token), "SESSION_INVALID");
});
