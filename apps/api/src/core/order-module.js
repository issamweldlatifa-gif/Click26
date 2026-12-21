"use strict";

const { SkeletonError } = require("./errors");

function clone(value) {
  return value == null ? value : { ...value };
}

const ALLOWED = {
  AWAITING_CONFIRMATION: new Set(["CONFIRMED", "CONFIRMATION_UNKNOWN"]),
  CONFIRMED: new Set(["READY_FOR_HANDOVER"]),
  READY_FOR_HANDOVER: new Set(["IN_TRANSIT_SIMULATED"]),
  CONFIRMATION_UNKNOWN: new Set(),
  IN_TRANSIT_SIMULATED: new Set(),
};

function createOrderModule({ now = () => new Date() } = {}) {
  const orders = new Map();
  const byIdempotencyKey = new Map();
  let sequence = 0;

  function createPending({ idempotencyKey, fingerprint, sku, quantity }) {
    const existing = byIdempotencyKey.get(idempotencyKey);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new SkeletonError("IDEMPOTENCY_KEY_REUSED");
      return { order: clone(orders.get(existing.orderId)), replayed: true };
    }

    sequence += 1;
    const order = {
      id: `ORD-DEMO-${String(sequence).padStart(4, "0")}`,
      status: "AWAITING_CONFIRMATION",
      c26PayStatus: "PENDING_SIMULATION",
      sku,
      quantity,
      createdAt: now().toISOString(),
      demoOnly: true,
    };
    orders.set(order.id, order);
    byIdempotencyKey.set(idempotencyKey, { fingerprint, orderId: order.id });
    return { order: clone(order), replayed: false };
  }

  function findByIdempotencyKey(idempotencyKey) {
    const entry = byIdempotencyKey.get(idempotencyKey);
    if (!entry) return null;
    return { fingerprint: entry.fingerprint, order: clone(orders.get(entry.orderId)) };
  }

  function get(orderId) {
    const order = orders.get(orderId);
    if (!order) throw new SkeletonError("ORDER_NOT_FOUND");
    return clone(order);
  }

  function transition(orderId, nextStatus, c26PayStatus) {
    const order = orders.get(orderId);
    if (!order) throw new SkeletonError("ORDER_NOT_FOUND");
    if (!ALLOWED[order.status]?.has(nextStatus)) throw new SkeletonError("INVALID_ORDER_TRANSITION");
    order.status = nextStatus;
    if (c26PayStatus) order.c26PayStatus = c26PayStatus;
    return clone(order);
  }

  return { createPending, findByIdempotencyKey, get, transition };
}

module.exports = { createOrderModule };
