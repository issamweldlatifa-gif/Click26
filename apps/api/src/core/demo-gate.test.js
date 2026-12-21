"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { isDemoSkeletonEnabled, apiBindHost } = require("./demo-gate");

test("demo routes remain disabled without both development mode and explicit flag", () => {
  assert.equal(isDemoSkeletonEnabled({}), false);
  assert.equal(isDemoSkeletonEnabled({ NODE_ENV: "development" }), false);
  assert.equal(isDemoSkeletonEnabled({ C26_ENABLE_DEMO_SKELETON: "1" }), false);
  assert.equal(isDemoSkeletonEnabled({ NODE_ENV: "production", C26_ENABLE_DEMO_SKELETON: "1" }), false);
});

test("demo mode requires explicit local development opt-in", () => {
  assert.equal(isDemoSkeletonEnabled({ NODE_ENV: "development", C26_ENABLE_DEMO_SKELETON: "1" }), true);
});

test("demo mode binds to loopback and normal mode binds to all interfaces", () => {
  assert.equal(apiBindHost({ NODE_ENV: "development", C26_ENABLE_DEMO_SKELETON: "1" }), "127.0.0.1");
  assert.equal(apiBindHost({ NODE_ENV: "development" }), "0.0.0.0");
  assert.equal(apiBindHost({ NODE_ENV: "production", C26_ENABLE_DEMO_SKELETON: "1" }), "0.0.0.0");
});
