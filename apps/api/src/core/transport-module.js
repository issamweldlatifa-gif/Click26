"use strict";

const { SkeletonError } = require("./errors");

function clone(value) {
  return value == null ? value : { ...value };
}

function createTransportModule() {
  const states = new Map();

  function openForOrder(orderId) {
    if (!states.has(orderId)) {
      states.set(orderId, {
        orderId,
        status: "WAITING_FOR_WAREHOUSE",
        source: "INTERNAL_DEMO",
      });
    }
    return clone(states.get(orderId));
  }

  function getForOrder(orderId) {
    return clone(states.get(orderId) || null);
  }

  function markReadyForHandover(orderId) {
    const state = states.get(orderId);
    if (!state) throw new SkeletonError("TRANSPORT_STATE_NOT_FOUND");
    if (state.status !== "WAITING_FOR_WAREHOUSE") throw new SkeletonError("INVALID_TRANSPORT_TRANSITION");
    state.status = "READY_FOR_HANDOVER";
    return clone(state);
  }

  function markInTransitSimulated(orderId) {
    const state = states.get(orderId);
    if (!state) throw new SkeletonError("TRANSPORT_STATE_NOT_FOUND");
    if (state.status !== "READY_FOR_HANDOVER") throw new SkeletonError("INVALID_TRANSPORT_TRANSITION");
    state.status = "IN_TRANSIT_SIMULATED";
    return clone(state);
  }

  return { openForOrder, getForOrder, markReadyForHandover, markInTransitSimulated };
}

module.exports = { createTransportModule };
