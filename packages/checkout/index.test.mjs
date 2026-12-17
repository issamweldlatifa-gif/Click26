import test from "node:test";
import assert from "node:assert/strict";
import { preview } from "./index.mjs";
test("Independent advances, never an extra fee", () =>
  assert.deepEqual(
    preview([
      { amount: 100000, deposit: 5000 },
      { amount: 60000, deposit: 8000 },
    ]),
    { total: 160000, advance: 13000, due: 147000 },
  ));
test("No cash due for exact advance", () =>
  assert.equal(preview([{ amount: 7000, deposit: 7000 }]).due, 0));
test("Reject empty cart", () => assert.throws(() => preview([])));
for (const deposit of [4999, 8001, 5000.5, NaN])
  test(`Reject deposit ${deposit}`, () =>
    assert.throws(() => preview([{ amount: 100000, deposit }])));
test("No negative balance", () =>
  assert.throws(() => preview([{ amount: 4000, deposit: 5000 }])));
