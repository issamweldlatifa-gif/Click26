"use strict";

const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const { createAuditService } = require("./audit-domain.js");
const { createAuditMemoryStore } = require("./audit-memory-store.js");

function makeAudit() {
  let now = 1700000000000;
  const clock = {
    now: () => now,
    advance: (ms) => {
      now += ms;
    },
  };
  const store = createAuditMemoryStore();
  const service = createAuditService({ store, pepper: "audit-test-pepper", clock });
  return { service, store, clock };
}

function expectedHash(event) {
  return createHmac("sha256", "audit-test-pepper")
    .update(`${event.prevHash}|${event.actorId}|${event.action}|${event.subjectId}|${event.reason ?? ""}|${event.createdAt}`)
    .digest("hex");
}

test("first event links to the genesis hash; second links to the first", async () => {
  const { service } = makeAudit();
  const first = await service.append({
    actorId: "acc-admin",
    action: "role.granted",
    subjectId: "acc-user",
    reason: "seller",
  });
  assert.equal(first.prevHash, "0".repeat(64));
  assert.equal(first.hash, expectedHash(first));

  const second = await service.append({
    actorId: "acc-admin",
    action: "passkey.registered",
    subjectId: "acc-admin",
  });
  assert.equal(second.prevHash, first.hash);
  assert.equal(second.hash, expectedHash(second));
  assert.equal(second.reason, null);
  assert.equal(await service.verifyChain(), true);
});

test("verifyChain detects a tampered event", async () => {
  const { service, store } = makeAudit();
  await service.append({ actorId: "acc-admin", action: "role.granted", subjectId: "acc-user", reason: "seller" });
  await service.append({ actorId: "acc-admin", action: "passkey.registered", subjectId: "acc-admin" });

  const tamperedStore = {
    ...store,
    getAllEvents: async () => {
      const events = await store.getAllEvents();
      events[0] = { ...events[0], reason: "forged-after-the-fact" };
      return events;
    },
  };
  const tampered = createAuditService({ store: tamperedStore, pepper: "audit-test-pepper" });
  assert.equal(await tampered.verifyChain(), false);
  // Untouched view still verifies.
  assert.equal(await service.verifyChain(), true);
});

test("listEvents filters by actor, action, subject and since, ordered with limit", async () => {
  const { service, clock } = makeAudit();
  const first = await service.append({ actorId: "acc-a", action: "role.granted", subjectId: "acc-u1", reason: "seller" });
  clock.advance(1000);
  const second = await service.append({ actorId: "acc-b", action: "recovery.approved", subjectId: "acc-u2", reason: "ok" });
  clock.advance(1000);
  const third = await service.append({ actorId: "acc-a", action: "role.revoked", subjectId: "acc-u1", reason: "seller" });

  assert.deepEqual((await service.listEvents({ actorId: "acc-a" })).map((e) => e.id), [first.id, third.id]);
  assert.deepEqual((await service.listEvents({ action: "role.granted" })).map((e) => e.id), [first.id]);
  assert.deepEqual((await service.listEvents({ subjectId: "acc-u1" })).map((e) => e.id), [first.id, third.id]);
  assert.deepEqual((await service.listEvents({ since: second.createdAt })).map((e) => e.id), [second.id, third.id]);
  assert.deepEqual((await service.listEvents({ actorId: "acc-a", action: "role.revoked" })).map((e) => e.id), [third.id]);
  assert.deepEqual((await service.listEvents({})).map((e) => e.id), [first.id, second.id, third.id]);
  assert.deepEqual((await service.listEvents({ limit: 2 })).map((e) => e.id), [first.id, second.id]);
});

test("only closed actions are accepted", async () => {
  const { service } = makeAudit();
  await assert.rejects(
    service.append({ actorId: "acc-a", action: "money.moved", subjectId: "acc-b" }),
    (error) => error && error.code === "AUDIT_ACTION_INVALID",
  );
  await assert.rejects(
    service.append({ action: "role.granted", subjectId: "acc-b" }),
    (error) => error && error.code === "AUDIT_EVENT_INVALID",
  );
});

test("the store surface has no update or delete methods", async () => {
  const store = createAuditMemoryStore();
  assert.deepEqual(Object.keys(store).sort(), ["appendEvent", "getAllEvents", "getLastHash", "listEvents"]);
  for (const forbidden of ["updateEvent", "deleteEvent", "update", "delete", "remove", "truncate"]) {
    assert.equal(typeof store[forbidden], "undefined");
  }
});

test("concurrent appends still form one valid chain", async () => {
  const { service } = makeAudit();
  const appended = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      service.append({ actorId: `acc-${i}`, action: "passkey.registered", subjectId: `acc-${i}` }),
    ),
  );
  assert.equal(new Set(appended.map((e) => e.hash)).size, 5);
  assert.equal((await service.listEvents({})).length, 5);
  assert.equal(await service.verifyChain(), true);
});

test("an empty chain verifies", async () => {
  const { service } = makeAudit();
  assert.equal(await service.verifyChain(), true);
  assert.deepEqual(await service.listEvents({}), []);
});
