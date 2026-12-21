"use strict";

const { SkeletonError } = require("./errors");

function clone(value) {
  return value == null ? value : { ...value };
}

function createWarehouseModule() {
  const tasks = new Map();
  let sequence = 0;

  function openForOrder(orderId) {
    const existing = tasks.get(orderId);
    if (existing) return clone(existing);
    sequence += 1;
    const task = {
      id: `WH-DEMO-${String(sequence).padStart(4, "0")}`,
      orderId,
      status: "OPEN",
      mode: "DEMO_ONLY",
    };
    tasks.set(orderId, task);
    return clone(task);
  }

  function getForOrder(orderId) {
    return clone(tasks.get(orderId) || null);
  }

  function markReadyForTransport(orderId) {
    const task = tasks.get(orderId);
    if (!task) throw new SkeletonError("WAREHOUSE_TASK_NOT_FOUND");
    if (task.status !== "OPEN") throw new SkeletonError("WAREHOUSE_TASK_NOT_OPEN");
    task.status = "READY_FOR_TRANSPORT";
    return clone(task);
  }

  return { openForOrder, getForOrder, markReadyForTransport };
}

module.exports = { createWarehouseModule };
