"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createIdentityService } = require("./identity-domain.js");
const { createIdentityMemoryStore } = require("./identity-memory-store.js");

const PHONE = "+21612345678";
const DAY_MS = 24 * 60 * 60 * 1000;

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
  const service = createIdentityService({ store, clock, delivery, pepper: "test-pepper" });
  return { service, store, clock, deliveries };
}

const rejectsWithCode = (promise, code) =>
  assert.rejects(promise, (error) => error && error.code === code);

test("phone normalization accepts only +216 followed by exactly 8 digits", async () => {
  const { service } = makeService();
  assert.deepEqual(await service.requestOtp(PHONE), { status: "OTP_REQUESTED" });
  for (const bad of ["0021612345678", "+2161234567", "+216123456789", "12345678", "+33612345678", "", 21612345678, null]) {
    await rejectsWithCode(service.requestOtp(bad), "INVALID_PHONE_NUMBER");
    await rejectsWithCode(service.verifyOtp(bad, "123456"), "INVALID_PHONE_NUMBER");
  }
});

test("OTP happy path: hash-only storage, single use, session issued", async () => {
  const { service, store, deliveries } = makeService();
  await service.requestOtp(PHONE);
  assert.equal(deliveries.length, 1);
  const { code } = deliveries[0];
  assert.match(code, /^\d{6}$/);
  const account = await store.findAccountByPhone(PHONE);
  const challenge = await store.findLatestOtpChallenge(account.id);
  assert.notEqual(challenge.codeHash, code);
  assert.equal(challenge.codeHash.length, 64);
  const verified = await service.verifyOtp(PHONE, code);
  assert.equal(typeof verified.token, "string");
  assert.ok(verified.token.length >= 32);
  assert.equal(verified.accountId, account.id);
  // Single use: the same code can never verify twice.
  await rejectsWithCode(service.verifyOtp(PHONE, code), "OTP_INVALID");
  const auth = await service.authenticate(verified.token);
  assert.equal(auth.accountId, account.id);
});

test("concurrent verification of one OTP issues exactly one session", async () => {
  const { service, deliveries } = makeService();
  await service.requestOtp(PHONE);
  const { code } = deliveries[0];

  const outcomes = await Promise.allSettled([
    service.verifyOtp(PHONE, code),
    service.verifyOtp(PHONE, code),
  ]);
  const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
  const rejected = outcomes.filter((outcome) => outcome.status === "rejected");

  assert.equal(fulfilled.length, 1);
  assert.equal(typeof fulfilled[0].value.token, "string");
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "OTP_INVALID");
});

test("wrong codes count attempts; correct code still works before the limit", async () => {
  const { service, deliveries } = makeService();
  await service.requestOtp(PHONE);
  const { code } = deliveries[0];
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 4; i++) {
    await rejectsWithCode(service.verifyOtp(PHONE, wrong), "OTP_INVALID");
  }
  const verified = await service.verifyOtp(PHONE, code);
  assert.equal(typeof verified.token, "string");
});

test("five wrong attempts invalidate the challenge", async () => {
  const { service, deliveries } = makeService();
  await service.requestOtp(PHONE);
  const { code } = deliveries[0];
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) {
    await rejectsWithCode(service.verifyOtp(PHONE, wrong), "OTP_INVALID");
  }
  await rejectsWithCode(service.verifyOtp(PHONE, code), "OTP_INVALID");
});

test("OTP expires after 5 minutes", async () => {
  const { service, clock, deliveries } = makeService();
  await service.requestOtp(PHONE);
  clock.advance(5 * 60 * 1000 + 1);
  await rejectsWithCode(service.verifyOtp(PHONE, deliveries[0].code), "OTP_INVALID");
});

test("resend is spaced 60s and a new challenge invalidates the previous code", async () => {
  const { service, clock, deliveries } = makeService();
  await service.requestOtp(PHONE);
  const firstCode = deliveries[0].code;
  clock.advance(30000);
  await service.requestOtp(PHONE);
  assert.equal(deliveries.length, 1);
  clock.advance(31000);
  await service.requestOtp(PHONE);
  assert.equal(deliveries.length, 2);
  await rejectsWithCode(service.verifyOtp(PHONE, firstCode), "OTP_INVALID");
  const verified = await service.verifyOtp(PHONE, deliveries[1].code);
  assert.equal(typeof verified.token, "string");
});

test("at most 5 challenges per hour per phone", async () => {
  const { service, clock, deliveries } = makeService();
  for (let i = 0; i < 5; i++) {
    await service.requestOtp(PHONE);
    clock.advance(61000);
  }
  assert.equal(deliveries.length, 5);
  await service.requestOtp(PHONE);
  assert.equal(deliveries.length, 5);
});

test("requestOtp shape never reveals whether the account already exists", async () => {
  const { service, store, deliveries } = makeService();
  const unknown = await service.requestOtp("+21611111111");
  const known = await service.requestOtp("+21622222222");
  assert.deepEqual(unknown, { status: "OTP_REQUESTED" });
  assert.deepEqual(known, unknown);
  // A Passkey-enrolled account gets the same shape but no challenge at all.
  await store.insertAccountIfAbsent({
    id: "acc-passkey",
    phoneNumber: "+21633333333",
    passkeyEnrolled: true,
    createdAt: 0,
    updatedAt: 0,
  });
  const passkey = await service.requestOtp("+21633333333");
  assert.deepEqual(passkey, unknown);
  assert.equal(await store.findLatestOtpChallenge("acc-passkey"), null);
  assert.equal(deliveries.filter((d) => d.phoneNumber === "+21633333333").length, 0);
});

test("one account per phone, even under concurrent enrollment requests", async () => {
  const { service, store } = makeService();
  await Promise.all([service.requestOtp(PHONE), service.requestOtp(PHONE)]);
  const first = await store.findAccountByPhone(PHONE);
  const again = await store.insertAccountIfAbsent({
    id: "acc-intruder",
    phoneNumber: PHONE,
    passkeyEnrolled: false,
    createdAt: 0,
    updatedAt: 0,
  });
  assert.equal(again.id, first.id);
});

test("sessions: individual revoke, revoke-all, and absolute 7-day expiry", async () => {
  const { service, clock, deliveries } = makeService();
  await service.requestOtp(PHONE);
  const first = await service.verifyOtp(PHONE, deliveries[0].code);
  assert.equal((await service.authenticate(first.token)).accountId, first.accountId);
  await service.revokeSession(first.token);
  await rejectsWithCode(service.authenticate(first.token), "SESSION_INVALID");

  clock.advance(61000);
  await service.requestOtp(PHONE);
  const second = await service.verifyOtp(PHONE, deliveries[1].code);
  clock.advance(61000);
  await service.requestOtp(PHONE);
  const third = await service.verifyOtp(PHONE, deliveries[2].code);
  await service.authenticate(second.token);
  await service.authenticate(third.token);
  await service.revokeAllSessions(first.accountId);
  await rejectsWithCode(service.authenticate(second.token), "SESSION_INVALID");
  await rejectsWithCode(service.authenticate(third.token), "SESSION_INVALID");

  clock.advance(61000);
  await service.requestOtp(PHONE);
  const fourth = await service.verifyOtp(PHONE, deliveries[3].code);
  clock.advance(7 * DAY_MS + 1);
  await rejectsWithCode(service.authenticate(fourth.token), "SESSION_INVALID");
  await rejectsWithCode(service.authenticate("not-a-real-token"), "SESSION_INVALID");
});

test("assertPasskeyEnrolled rejects until enrollment (4b) sets the flag", async () => {
  const { service, store } = makeService();
  await service.requestOtp(PHONE);
  const account = await store.findAccountByPhone(PHONE);
  await rejectsWithCode(service.assertPasskeyEnrolled(account.id), "PASSKEY_ENROLLMENT_REQUIRED");
  await rejectsWithCode(service.assertPasskeyEnrolled("acc-missing"), "PASSKEY_ENROLLMENT_REQUIRED");
  await store.insertAccountIfAbsent({
    id: "acc-enrolled",
    phoneNumber: "+21644444444",
    passkeyEnrolled: true,
    createdAt: 0,
    updatedAt: 0,
  });
  assert.deepEqual(await service.assertPasskeyEnrolled("acc-enrolled"), { accountId: "acc-enrolled" });
});
