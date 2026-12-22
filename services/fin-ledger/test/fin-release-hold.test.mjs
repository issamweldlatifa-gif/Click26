import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresFinLedgerStore } from '../src/postgres-store.mjs';
test('F420 release stays UNKNOWN without a durable FIN terminal no-effect decision', async () => {
  const pool = { query() { throw new Error('unexpected database query'); }, connect() { throw new Error('unexpected transaction'); } };
  const store = new PostgresFinLedgerStore(pool);
  for (const extra of [{}, { decision: { status: 'REJECTED', syntheticOnly: true } }, { status: 'CANCELLED', noEffect: true }]) {
    assert.deepEqual(await store.releaseAfterConfirmedFailure({ referenceId: 'ref-1', attemptKey: 'attempt-1', ...extra }), {
      status: 'UNKNOWN', reasonCode: 'FIN_TERMINAL_NO_EFFECT_NOT_AVAILABLE', reconciliationRequired: true,
    });
  }
});

test('F420 release rejects invalid reference and attempt identifiers', async () => {
  const store = new PostgresFinLedgerStore({});
  await assert.rejects(store.releaseAfterConfirmedFailure({ referenceId: '', attemptKey: 'attempt-1' }), TypeError);
  await assert.rejects(store.releaseAfterConfirmedFailure({ referenceId: 'ref-1', attemptKey: '' }), TypeError);
});

test('release with no FIN authority does not touch the database', async () => {
  let calls = 0;
  const pool = { connect() { calls++; throw new Error('unexpected transaction'); }, query() { calls++; throw new Error('unexpected query'); } };
  const store = new PostgresFinLedgerStore(pool);
  const result = await store.releaseAfterConfirmedFailure({ referenceId: 'ref-1', attemptKey: 'attempt-1' });
  assert.deepEqual(result, { status: 'UNKNOWN', reasonCode: 'FIN_TERMINAL_NO_EFFECT_NOT_AVAILABLE', reconciliationRequired: true });
  assert.equal(calls, 0);
});
