import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool, migrate } from '@c26/pg-store';
import { createAuditPostgresStore } from '../../apps/api/src/modules/audit/audit-postgres-store.js';
import { createAuditService } from '../../apps/api/src/modules/audit/audit-domain.js';
import { auditMigrations } from '../../apps/api/src/modules/audit/migrations.mjs';

// CI PostgreSQL job only: exercises createAuditPostgresStore itself through
// the audit service (advisory-lock appends, hash chain, filtered lists).
// The runtime pool is handed to the store so this file owns its lifecycle.
const migrationUrl = process.env.AUDIT_MIGRATION_DATABASE_URL;
const runtimeUrl = process.env.AUDIT_DATABASE_URL;
if (!migrationUrl || !runtimeUrl) throw new Error('AUDIT_MIGRATION_DATABASE_URL and AUDIT_DATABASE_URL are required; use disposable test databases');
const migrationPool = createPool(migrationUrl);
const runtimePool = createPool(runtimeUrl);
const store = createAuditPostgresStore(runtimePool);
after(async () => { await migrationPool.end(); await runtimePool.end(); });

const suffix = () => randomUUID().replace(/-/g, '').slice(0, 12);
let tick = Date.now() - 100000;
const clock = { now: () => (tick += 1000) };
const service = createAuditService({ store, pepper: 'audit-ci-pepper', clock });

before(async () => {
  await migrate(migrationPool, 'audit', auditMigrations);
});

test('audit chain: genesis link, linkage, verification and filtered listing', async () => {
  const actor = `acc-admin-${suffix()}`;
  const subject = `acc-user-${suffix()}`;
  const first = await service.append({ actorId: actor, action: 'role.granted', subjectId: subject, reason: 'seller' });
  assert.equal(first.prevHash, '0'.repeat(64));
  const second = await service.append({ actorId: actor, action: 'recovery.approved', subjectId: subject, reason: 'verified' });
  assert.equal(second.prevHash, first.hash);
  const third = await service.append({ actorId: actor, action: 'recovery.completed', subjectId: subject });
  assert.equal(third.prevHash, second.hash);

  assert.equal(await service.verifyChain(), true);
  assert.equal(await store.getLastHash(), third.hash);

  const granted = await service.listEvents({ actorId: actor, action: 'role.granted' });
  assert.deepEqual(granted.map((e) => e.id), [first.id]);
  assert.equal(granted[0].reason, 'seller');
  const bySubject = await service.listEvents({ subjectId: subject });
  assert.deepEqual(bySubject.map((e) => e.id), [first.id, second.id, third.id]);
  const sinceSecond = await service.listEvents({ actorId: actor, since: second.createdAt });
  assert.deepEqual(sinceSecond.map((e) => e.id), [second.id, third.id]);
});

test('concurrent appends serialize into one valid chain', async () => {
  const actor = `acc-admin-${suffix()}`;
  const appended = await Promise.all(
    Array.from({ length: 4 }, (_, i) =>
      service.append({ actorId: actor, action: 'passkey.registered', subjectId: `acc-subject-${i}-${suffix()}` }),
    ),
  );
  assert.equal(new Set(appended.map((e) => e.hash)).size, 4);
  const mine = await service.listEvents({ actorId: actor });
  assert.equal(mine.length, 4);
  assert.equal(await service.verifyChain(), true);
});
