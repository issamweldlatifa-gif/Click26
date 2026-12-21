"use strict";

const { SkeletonError } = require("./errors");
const { createInventoryModule } = require("./inventory-module");
const { createOrderModule } = require("./order-module");
const { createWarehouseModule } = require("./warehouse-module");
const { createTransportModule } = require("./transport-module");

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function validateKey(key, code) {
  if (typeof key !== "string" || !KEY_PATTERN.test(key)) throw new SkeletonError(code);
}

function normalizeOrder(idempotencyKey, body) {
  validateKey(idempotencyKey, "IDEMPOTENCY_KEY_REQUIRED");
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new SkeletonError("INVALID_ORDER_INPUT");
  }
  const allowed = new Set(["sku", "quantity"]);
  if (Object.keys(body).some((key) => !allowed.has(key))) throw new SkeletonError("INVALID_ORDER_INPUT");
  if (typeof body.sku !== "string" || !/^[A-Z0-9-]{3,64}$/.test(body.sku)) {
    throw new SkeletonError("INVALID_ORDER_INPUT");
  }
  if (!Number.isSafeInteger(body.quantity) || body.quantity !== 1) {
    throw new SkeletonError("INVALID_ORDER_INPUT");
  }
  return { sku: body.sku, quantity: body.quantity };
}

function createDemoCore({ simulateC26Pay = async () => "MATCHED", now = () => new Date() } = {}) {
  const inventory = createInventoryModule();
  const orders = createOrderModule({ now });
  const warehouse = createWarehouseModule();
  const transport = createTransportModule();
  const eventsByOrder = new Map();
  const operationKeys = new Map();
  let eventSequence = 0;

  function record(orderId, type, details = {}) {
    eventSequence += 1;
    const event = {
      id: `EV-DEMO-${String(eventSequence).padStart(5, "0")}`,
      type,
      orderId,
      occurredAt: now().toISOString(),
      source: "INTERNAL_DEMO_CORE",
      details,
    };
    const trail = eventsByOrder.get(orderId) || [];
    trail.push(event);
    eventsByOrder.set(orderId, trail);
  }

  function snapshot(orderId, replayed = false) {
    const order = orders.get(orderId);
    return {
      mode: "DEMO_ONLY",
      persistence: "IN_MEMORY",
      realMoneyMoved: false,
      replayed,
      order,
      c26Pay: {
        mode: "SIMULATION",
        status: order.c26PayStatus,
        realMoneyMoved: false,
      },
      inventory: inventory.forOrder(orderId),
      warehouse: warehouse.getForOrder(orderId),
      transport: transport.getForOrder(orderId),
      eventTrail: clone(eventsByOrder.get(orderId) || []),
    };
  }

  function findOperationReplay(kind, eventId, fingerprint) {
    const existing = operationKeys.get(eventId);
    if (!existing) return null;
    if (existing !== `${kind}:${fingerprint}`) throw new SkeletonError("EVENT_KEY_REUSED");
    return true;
  }

  async function createOrder(idempotencyKey, body) {
    const input = normalizeOrder(idempotencyKey, body);
    const fingerprint = JSON.stringify(input);
    const existing = orders.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new SkeletonError("IDEMPOTENCY_KEY_REUSED");
      return snapshot(existing.order.id, true);
    }

    if (!inventory.canReserve(input.sku, input.quantity)) throw new SkeletonError("STOCK_UNAVAILABLE");

    const created = orders.createPending({
      idempotencyKey,
      fingerprint,
      sku: input.sku,
      quantity: input.quantity,
    });
    const orderId = created.order.id;
    inventory.reserve(orderId, input.sku, input.quantity);
    record(orderId, "OrderSubmitted", { sku: input.sku, quantity: input.quantity });
    record(orderId, "InventoryReserved", { reservationStatus: "HELD" });

    let paymentResult = "UNKNOWN";
    try {
      const simulated = await simulateC26Pay({ orderId, sku: input.sku, quantity: input.quantity });
      if (simulated === "MATCHED") paymentResult = "MATCHED";
    } catch {
      // A timeout/connection loss is an unknown result, never proof of failure or success.
      paymentResult = "UNKNOWN";
    }

    if (paymentResult === "MATCHED") {
      orders.transition(orderId, "CONFIRMED", "SIMULATED_MATCHED");
      warehouse.openForOrder(orderId);
      transport.openForOrder(orderId);
      record(orderId, "C26PayMatchSimulated", { realMoneyMoved: false });
      record(orderId, "OrderConfirmed", { source: "DEMO_SIMULATION" });
      record(orderId, "WarehouseTaskOpened", { taskStatus: "OPEN" });
    } else {
      orders.transition(orderId, "CONFIRMATION_UNKNOWN", "UNKNOWN");
      record(orderId, "C26PayResultUnknown", { action: "RECONCILIATION_REQUIRED" });
    }
    return snapshot(orderId, false);
  }

  function getOrder(orderId) {
    return snapshot(orderId, false);
  }

  function markWarehouseReady(orderId, { eventId, actorRole } = {}) {
    validateKey(eventId, "EVENT_KEY_REQUIRED");
    if (actorRole !== "warehouse_operator") throw new SkeletonError("FORBIDDEN_ROLE");
    const fingerprint = `${orderId}:WAREHOUSE_READY`;
    if (findOperationReplay("warehouse", eventId, fingerprint)) return snapshot(orderId, true);

    const order = orders.get(orderId);
    if (order.status !== "CONFIRMED") throw new SkeletonError("ORDER_NOT_READY_FOR_WAREHOUSE");
    const task = warehouse.getForOrder(orderId);
    if (!task || task.status !== "OPEN") throw new SkeletonError("WAREHOUSE_TASK_NOT_OPEN");

    warehouse.markReadyForTransport(orderId);
    transport.markReadyForHandover(orderId);
    orders.transition(orderId, "READY_FOR_HANDOVER");
    operationKeys.set(eventId, `warehouse:${fingerprint}`);
    record(orderId, "WarehouseReadyForTransport", { source: "DEMO_OPERATOR_ACTION" });
    return snapshot(orderId, false);
  }

  function markInTransit(orderId, { eventId, actorRole } = {}) {
    validateKey(eventId, "EVENT_KEY_REQUIRED");
    if (actorRole !== "transport_operator") throw new SkeletonError("FORBIDDEN_ROLE");
    const fingerprint = `${orderId}:IN_TRANSIT_SIMULATED`;
    if (findOperationReplay("transport", eventId, fingerprint)) return snapshot(orderId, true);

    const order = orders.get(orderId);
    if (order.status !== "READY_FOR_HANDOVER") throw new SkeletonError("ORDER_NOT_READY_FOR_TRANSPORT");
    transport.markInTransitSimulated(orderId);
    orders.transition(orderId, "IN_TRANSIT_SIMULATED");
    operationKeys.set(eventId, `transport:${fingerprint}`);
    record(orderId, "TransportStatusSimulated", { status: "IN_TRANSIT_SIMULATED" });
    return snapshot(orderId, false);
  }

  return { createOrder, getOrder, markWarehouseReady, markInTransit };
}

module.exports = { createDemoCore, SkeletonError };
