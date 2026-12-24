import assert from 'node:assert/strict';
import test from 'node:test';
import { ALLOWED_SCHEMAS, migrate } from './index.mjs';

test('migrate rejects a schema outside the closed allowlist without touching the pool', async () => {
  let touched = false;
  const pool = {
    connect: async () => {
      touched = true;
    },
  };
  await assert.rejects(() => migrate(pool, 'core', []), /Unknown service schema/);
  assert.equal(touched, false);
});

test('ALLOWED_SCHEMAS is exactly the closed commerce/fin_ledger/identity/audit/catalog set', () => {
  assert.deepEqual([...ALLOWED_SCHEMAS], ['commerce', 'fin_ledger', 'identity', 'audit', 'catalog']);
});
