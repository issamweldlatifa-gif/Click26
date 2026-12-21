"use strict";

const { SkeletonError } = require("./errors");

function copy(value) {
  return value == null ? value : { ...value };
}

function createInventoryModule() {
  const stock = new Map([["DEMO-SKU-01", { available: 1, reserved: 0 }]]);
  const reservations = new Map();

  function canReserve(sku, quantity) {
    const item = stock.get(sku);
    return Boolean(item && Number.isSafeInteger(quantity) && quantity > 0 && item.available >= quantity);
  }

  function reserve(orderId, sku, quantity) {
    const existing = reservations.get(orderId);
    if (existing) {
      if (existing.sku !== sku || existing.quantity !== quantity) {
        throw new SkeletonError("RESERVATION_CONFLICT");
      }
      return copy(existing);
    }

    if (!canReserve(sku, quantity)) throw new SkeletonError("STOCK_UNAVAILABLE");
    const item = stock.get(sku);
    item.available -= quantity;
    item.reserved += quantity;
    const reservation = { orderId, sku, quantity, status: "HELD" };
    reservations.set(orderId, reservation);
    return copy(reservation);
  }

  function forOrder(orderId) {
    const reservation = reservations.get(orderId);
    if (!reservation) return null;
    const item = stock.get(reservation.sku);
    return {
      ...copy(reservation),
      availableAfter: item.available,
      reservedTotal: item.reserved,
      mode: "DEMO_ONLY",
    };
  }

  return { canReserve, reserve, forOrder };
}

module.exports = { createInventoryModule };
