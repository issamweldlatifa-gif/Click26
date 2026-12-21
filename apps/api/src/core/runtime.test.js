"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createDemoCore, SkeletonError } = require("./runtime");

const IDEM = "demo-order-0001";
const ORDER = { sku: "DEMO-SKU-01", quantity: 1 };

function expectCode(code, operation) {
  assert.throws(operation, (error) => error instanceof SkeletonError && error.code === code);
}

test("happy path: simulated match -> reserve -> warehouse -> transport status", async () => {
  const core = createDemoCore();
  const created = await core.createOrder(IDEM, ORDER);
  const orderId = created.order.id;

  assert.equal(created.mode, "DEMO_ONLY");
  assert.equal(created.persistence, "IN_MEMORY");
  assert.equal(created.realMoneyMoved, false);
  assert.equal(created.order.status, "CONFIRMED");
  assert.equal(created.c26Pay.status, "SIMULATED_MATCHED");
  assert.equal(created.inventory.status, "HELD");
  assert.equal(created.inventory.reservedTotal, 1);
  assert.equal(created.warehouse.status, "OPEN");
  assert.equal(created.transport.status, "WAITING_FOR_WAREHOUSE");

  const ready = core.markWarehouseReady(orderId, {
    eventId: "demo-scan-0001",
    actorRole: "warehouse_operator",
  });
  assert.equal(ready.order.status, "READY_FOR_HANDOVER");
  assert.equal(ready.warehouse.status, "READY_FOR_TRANSPORT");
  assert.equal(ready.transport.status, "READY_FOR_HANDOVER");

  const moving = core.markInTransit(orderId, {
    eventId: "demo-move-0001",
    actorRole: "transport_operator",
  });
  assert.equal(moving.order.status, "IN_TRANSIT_SIMULATED");
  assert.equal(moving.transport.status, "IN_TRANSIT_SIMULATED");
  assert.equal(moving.realMoneyMoved, false);
  assert.deepEqual(
    moving.eventTrail.map((event) => event.type),
    [
      "OrderSubmitted",
      "InventoryReserved",
      "C26PayMatchSimulated",
      "OrderConfirmed",
      "WarehouseTaskOpened",
      "WarehouseReadyForTransport",
      "TransportStatusSimulated",
    ],
  );
});

test("duplicate order submission returns one order and one reservation", async () => {
  let payCalls = 0;
  const core = createDemoCore({ simulateC26Pay: async () => { payCalls += 1; return "MATCHED"; } });
  const first = await core.createOrder(IDEM, ORDER);
  const replay = await core.createOrder(IDEM, ORDER);

  assert.equal(first.order.id, replay.order.id);
  assert.equal(replay.replayed, true);
  assert.equal(payCalls, 1);
  assert.equal(replay.inventory.reservedTotal, 1);
  assert.equal(replay.eventTrail.filter((event) => event.type === "WarehouseTaskOpened").length, 1);
});

test("same idempotency key with a different request is rejected", async () => {
  const core = createDemoCore();
  await core.createOrder(IDEM, ORDER);
  await assert.rejects(
    core.createOrder(IDEM, { sku: "DEMO-SKU-02", quantity: 1 }),
    (error) => error instanceof SkeletonError && error.code === "IDEMPOTENCY_KEY_REUSED",
  );
});

test("unknown C26 Pay result keeps the order unresolved and creates no warehouse task", async () => {
  let payCalls = 0;
  const core = createDemoCore({ simulateC26Pay: async () => { payCalls += 1; return "UNKNOWN"; } });
  const first = await core.createOrder(IDEM, ORDER);
  const replay = await core.createOrder(IDEM, ORDER);

  assert.equal(first.order.status, "CONFIRMATION_UNKNOWN");
  assert.equal(first.c26Pay.status, "UNKNOWN");
  assert.equal(first.inventory.status, "HELD");
  assert.equal(first.warehouse, null);
  assert.equal(first.transport, null);
  assert.equal(replay.order.id, first.order.id);
  assert.equal(replay.replayed, true);
  assert.equal(payCalls, 1);
});

test("simulated interruption becomes unknown, not a second attempt", async () => {
  let payCalls = 0;
  const core = createDemoCore({
    simulateC26Pay: async () => {
      payCalls += 1;
      throw new Error("SIMULATED_CONNECTION_LOSS");
    },
  });
  const first = await core.createOrder(IDEM, ORDER);
  const replay = await core.createOrder(IDEM, ORDER);

  assert.equal(first.order.status, "CONFIRMATION_UNKNOWN");
  assert.equal(first.c26Pay.status, "UNKNOWN");
  assert.equal(replay.order.status, "CONFIRMATION_UNKNOWN");
  assert.equal(payCalls, 1);
});

test("concurrent duplicate submissions do not reserve twice", async () => {
  let payCalls = 0;
  const core = createDemoCore({
    simulateC26Pay: async () => {
      payCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return "MATCHED";
    },
  });
  const [a, b] = await Promise.all([core.createOrder(IDEM, ORDER), core.createOrder(IDEM, ORDER)]);
  const final = core.getOrder(a.order.id);

  assert.equal(a.order.id, b.order.id);
  assert.equal(final.inventory.reservedTotal, 1);
  assert.equal(final.eventTrail.filter((event) => event.type === "WarehouseTaskOpened").length, 1);
  assert.equal(payCalls, 1);
});

test("stock exhaustion creates no second order", async () => {
  const core = createDemoCore();
  await core.createOrder(IDEM, ORDER);
  await assert.rejects(
    core.createOrder("demo-order-0002", ORDER),
    (error) => error instanceof SkeletonError && error.code === "STOCK_UNAVAILABLE",
  );
});

test("warehouse and transport actions enforce demo role and state", async () => {
  const core = createDemoCore();
  const pending = await core.createOrder(IDEM, ORDER);
  const orderId = pending.order.id;

  expectCode("FORBIDDEN_ROLE", () => core.markWarehouseReady(orderId, {
    eventId: "demo-scan-0001", actorRole: "transport_operator",
  }));
  expectCode("ORDER_NOT_READY_FOR_TRANSPORT", () => core.markInTransit(orderId, {
    eventId: "demo-move-0001", actorRole: "transport_operator",
  }));
});

test("warehouse and transport event identifiers make repeated actions idempotent", async () => {
  const core = createDemoCore();
  const created = await core.createOrder(IDEM, ORDER);
  const orderId = created.order.id;
  const scan = { eventId: "demo-scan-0001", actorRole: "warehouse_operator" };
  const ready = core.markWarehouseReady(orderId, scan);
  const readyReplay = core.markWarehouseReady(orderId, scan);

  assert.equal(readyReplay.replayed, true);
  assert.equal(readyReplay.eventTrail.filter((event) => event.type === "WarehouseReadyForTransport").length, 1);

  const handover = { eventId: "demo-move-0001", actorRole: "transport_operator" };
  const moving = core.markInTransit(orderId, handover);
  const movingReplay = core.markInTransit(orderId, handover);
  assert.equal(movingReplay.replayed, true);
  assert.equal(movingReplay.eventTrail.filter((event) => event.type === "TransportStatusSimulated").length, 1);

  expectCode("EVENT_KEY_REUSED", () => core.markInTransit(orderId, {
    eventId: "demo-scan-0001", actorRole: "transport_operator",
  }));
  assert.equal(moving.order.status, "IN_TRANSIT_SIMULATED");
});

test("rejects non-demo payload fields and requires idempotency key", async () => {
  const core = createDemoCore();
  await assert.rejects(
    core.createOrder(undefined, ORDER),
    (error) => error instanceof SkeletonError && error.code === "IDEMPOTENCY_KEY_REQUIRED",
  );
  await assert.rejects(
    core.createOrder("demo-order-0001", { ...ORDER, customerName: "not accepted" }),
    (error) => error instanceof SkeletonError && error.code === "INVALID_ORDER_INPUT",
  );
});
