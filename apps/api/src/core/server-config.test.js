"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { apiBindHost, apiPort } = require("./server-config");

test("API binds loopback by default, uses the service interface in production, and supports an explicit container override", () => {
  assert.equal(apiBindHost({}), "127.0.0.1");
  assert.equal(apiBindHost({ NODE_ENV: "development" }), "127.0.0.1");
  assert.equal(apiBindHost({ NODE_ENV: "test" }), "127.0.0.1");
  assert.equal(apiBindHost({ NODE_ENV: "production" }), "0.0.0.0");
  assert.equal(apiBindHost({ NODE_ENV: "development", API_BIND_HOST: "0.0.0.0" }), "0.0.0.0");
  assert.equal(apiBindHost({ NODE_ENV: "production", API_BIND_HOST: "127.0.0.1" }), "127.0.0.1");
  assert.throws(() => apiBindHost({ API_BIND_HOST: "192.168.1.5" }), /API_BIND_HOST must be/);
});

test("API port uses PORT, then API_PORT, then the documented local default", () => {
  assert.equal(apiPort({}), 3001);
  assert.equal(apiPort({ API_PORT: "3100" }), 3100);
  assert.equal(apiPort({ PORT: "8080", API_PORT: "3100" }), 8080);
});

test("API port rejects malformed and out-of-range values during startup", () => {
  for (const PORT of ["0", "65536", "-1", "3.5", "abc", " 3001"]) {
    assert.throws(() => apiPort({ PORT }), /integer between 1 and 65535/);
  }
});
