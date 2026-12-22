// Upgrades from the previous schema, in throwaway databases created here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool, migrate } from '../../packages/pg-store/index.mjs';
import { finMigrations } from '../../services/fin-ledger/src/migrations.mjs';
import { commerceMigrations } from '../../services/commerce-orders/src/migrations.mjs';

const adminUrl=process.env.PG_TEST_ADMIN_URL;
if (!adminUrl || process.env.C26_ALLOW_DISPOSABLE_POSTGRES_SETUP !== '1') throw new Error('Explicit disposable PostgreSQL setup opt-in required');
if (!['127.0.0.1','localhost','::1','[::1]'].includes(new URL(adminUrl).hostname)) throw new Error('Only a local disposable server is allowed');

async function withDatabase(run) {
  const name=`c26_ci_upgrade_${randomUUID().replaceAll('-','')}`, admin=createPool(adminUrl), url=new URL(adminUrl); url.pathname=`/${name}`;
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    const pool=createPool(url.toString());
    try { await run(pool); } finally { await pool.end(); }
  // Not FORCE: pool.end() returns before the server closes the session, and
  // killing it then raises a late error. A plain DROP waits for it to finish.
  } finally { await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); }
}
const versions=async (pool,schema) => (await pool.query(`SELECT max(version) v FROM ${schema}.schema_migrations`)).rows[0].v;
const reserve=async (pool,state='RESERVED') => {
  await pool.query(`INSERT INTO fin_ledger.idempotency(key,fingerprint,result) VALUES('k','f','{}');
    INSERT INTO fin_ledger.vouchers(voucher_id,status,balance_minor,reserved_minor,currency_code) VALUES('v','ACTIVE',10,10,'TND');
    INSERT INTO fin_ledger.payment_references(reference_id,order_id,payment_revision,amount_minor,currency_code,status) VALUES('r','o','p',10,'TND','${state}');
    INSERT INTO fin_ledger.payment_reservations(reference_id,attempt_key,voucher_id,voucher_minor,supplement_minor,state,release_decision,release_result)
      VALUES('r','k','v',10,0,'${state}',${state === 'RELEASED' ? "'{}','{}'" : 'NULL,NULL'})`);
};

test('FIN upgrade keeps an old unresolved hold, unbound and not payable', () => withDatabase(async (pool) => {
  await migrate(pool,'fin_ledger',finMigrations.slice(0,-1)); await reserve(pool);
  await migrate(pool,'fin_ledger',finMigrations); await migrate(pool,'fin_ledger',finMigrations);
  assert.equal(await versions(pool,'fin_ledger'),'010');
  const row=(await pool.query('SELECT r.status,r.price_approval_id,p.state,v.reserved_minor::int held FROM fin_ledger.payment_references r JOIN fin_ledger.payment_reservations p USING(reference_id) JOIN fin_ledger.vouchers v USING(voucher_id)')).rows[0];
  assert.deepEqual(row,{status:'RESERVED',price_approval_id:null,state:'RESERVED',held:10});
}));

test('FIN upgrade refuses old terminal rows instead of inventing signed events', () => withDatabase(async (pool) => {
  await migrate(pool,'fin_ledger',finMigrations.slice(0,-1)); await reserve(pool,'RELEASED');
  await assert.rejects(migrate(pool,'fin_ledger',finMigrations),/require reconciliation before the signed outbox/);
  assert.equal(await versions(pool,'fin_ledger'),'009');
}));

test('Commerce upgrade refuses attempts bound through fixture callbacks and keeps unsigned prices unpayable', () => withDatabase(async (pool) => {
  await migrate(pool,'commerce',commerceMigrations.slice(0,-1));
  await pool.query(`INSERT INTO commerce.payment_state(order_id,payment_revision,currency_code,price_status,estimated_total_minor,final_total_minor,final_source_ref,approved_by,approved_at,total_minor,paid_minor,due_minor)
    VALUES('o','p','TND','FINAL_APPROVED',10,10,'claimed','someone',now(),10,0,10);
    INSERT INTO commerce.synthetic_fin_attempts(reference_id,attempt_key,order_id,revision_before,fence,intent_seq,amount_minor,binding_fingerprint) VALUES('r','k','o','p',1,1,10,'f')`);
  await assert.rejects(migrate(pool,'commerce',commerceMigrations),/require reconciliation before signed price binding/);
  assert.equal(await versions(pool,'commerce'),'004');
  await pool.query('DELETE FROM commerce.synthetic_fin_attempts'); await migrate(pool,'commerce',commerceMigrations);
  assert.equal((await pool.query('SELECT price_approval_id FROM commerce.payment_state')).rows[0].price_approval_id,null);
}));
