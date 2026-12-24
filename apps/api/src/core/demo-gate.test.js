"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { isDemoSkeletonEnabled, isIdentityExperimentEnabled } = require("./demo-gate");

test("demo routes remain disabled without both development mode and explicit flag", () => {
  assert.equal(isDemoSkeletonEnabled({}), false);
  assert.equal(isDemoSkeletonEnabled({ NODE_ENV: "development" }), false);
  assert.equal(isDemoSkeletonEnabled({ C26_ENABLE_DEMO_SKELETON: "1" }), false);
  assert.equal(isDemoSkeletonEnabled({ NODE_ENV: "production", C26_ENABLE_DEMO_SKELETON: "1" }), false);
});

test("demo mode requires explicit local development opt-in", () => {
  assert.equal(isDemoSkeletonEnabled({ NODE_ENV: "development", C26_ENABLE_DEMO_SKELETON: "1" }), true);
});

test("identity HTTP experiment is off unless explicitly enabled in development", () => {
  assert.equal(isIdentityExperimentEnabled({}), false);
  assert.equal(isIdentityExperimentEnabled({ NODE_ENV: "development" }), false);
  assert.equal(isIdentityExperimentEnabled({ C26_ENABLE_IDENTITY_EXPERIMENT: "1" }), false);
  assert.equal(isIdentityExperimentEnabled({ NODE_ENV: "test", C26_ENABLE_IDENTITY_EXPERIMENT: "1" }), false);
  assert.equal(isIdentityExperimentEnabled({ NODE_ENV: "production", C26_ENABLE_IDENTITY_EXPERIMENT: "1" }), false);
  assert.equal(isIdentityExperimentEnabled({ NODE_ENV: "development", C26_ENABLE_IDENTITY_EXPERIMENT: "1" }), true);
});
