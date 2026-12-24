import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHarness, makeCommand } from './fakes.mjs';
import { FinLedgerOperation } from '../src/operations.mjs';

test('F106 and F107 are not independent public payment operations on the synthetic adapter', async () => {
  const h = createHarness();
  const before = h.adapter.getSnapshot();
  const exported = { ...h.adapter, ...h.port };
  for (const name of ['recordSyntheticMovement', 'recordMovement', 'createMovement', 'recordCollectionMatch', 'createCollectionMatch', 'buildMovementRecord', 'buildCollectionMatchRecord']) {
    assert.equal(typeof exported[name], 'undefined', name);
  }
  for (const operation of [FinLedgerOperation.F106_SYNTHETIC_MOVEMENT, FinLedgerOperation.F107_COLLECTION_MATCH]) {
    const forged = makeCommand(operation, { orderId: 'order-1', paymentReferenceId: 'forged-reference', amountMinor: 100 });
    assert.throws(() => h.port.createPaymentReference(forged, h.orderSnapshot), /Expected operation/);
    assert.throws(() => h.port.executeSplitPayment(forged, h.orderSnapshot), /Expected operation/);
  }
  const after = h.adapter.getSnapshot();
  assert.deepEqual(after.movements, before.movements);
  assert.deepEqual(after.collectionMatches, before.collectionMatches);
  assert.deepEqual(after.vouchers, before.vouchers);
});
