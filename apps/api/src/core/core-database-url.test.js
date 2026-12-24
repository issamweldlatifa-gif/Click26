import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE_DATABASE_SCOPES, coreDatabaseUrl } from "./core-database-url.js";

test("one CORE_DATABASE_URL serves every core scope", () => {
  const env = { CORE_DATABASE_URL: "postgres://core" };
  for (const scope of Object.keys(CORE_DATABASE_SCOPES)) {
    assert.equal(coreDatabaseUrl(scope, env), "postgres://core");
  }
});

test("a dedicated variable wins over the shared one", () => {
  const env = { CORE_DATABASE_URL: "postgres://core", CATALOG_DATABASE_URL: "postgres://catalog" };
  assert.equal(coreDatabaseUrl("catalog", env), "postgres://catalog");
  assert.equal(coreDatabaseUrl("audit", env), "postgres://core");
});

test("missing configuration is an empty string, not a crash", () => {
  assert.equal(coreDatabaseUrl("identity", {}), "");
});

test("unknown scopes are refused instead of guessing a variable", () => {
  assert.throws(() => coreDatabaseUrl("payments", {}), /Unknown core database scope/);
});
