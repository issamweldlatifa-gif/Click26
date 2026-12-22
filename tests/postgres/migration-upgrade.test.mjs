// Upgrades from the previous schema, in throwaway databases created here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool, migrate } from '../../packages/pg-store/index.mjs';
import { finMigrations } from '../../services/fin-ledger/src/migrations.mjs';
import { commerceMigrations } from '../../services/commerce-orders/src/migrations.mjs';
import { SyntheticFinInbox } from '../../services/commerce-orders/src/synthetic-fin-inbox.mjs';
import { createSignedFixture } from './signed-fixture.mjs';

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
const upTo=(migrations,version) => migrations.filter(m => m.version <= version);
const reserve=async (pool,state='RESERVED') => {
  await pool.query(`INSERT INTO fin_ledger.idempotency(key,fingerprint,result) VALUES('k','f','{}');
    INSERT INTO fin_ledger.vouchers(voucher_id,status,balance_minor,reserved_minor,currency_code) VALUES('v','ACTIVE',10,10,'TND');
    INSERT INTO fin_ledger.payment_references(reference_id,order_id,payment_revision,amount_minor,currency_code,status) VALUES('r','o','p',10,'TND','${state}');
    INSERT INTO fin_ledger.payment_reservations(reference_id,attempt_key,voucher_id,voucher_minor,supplement_minor,state,release_decision,release_result)
      VALUES('r','k','v',10,0,'${state}',${state === 'RELEASED' ? "'{}','{}'" : 'NULL,NULL'})`);
};

test('FIN upgrade keeps an old unresolved hold, unbound and not payable', () => withDatabase(async (pool) => {
  await migrate(pool,'fin_ledger',upTo(finMigrations,'009')); await reserve(pool);
  await migrate(pool,'fin_ledger',finMigrations); await migrate(pool,'fin_ledger',finMigrations);
  assert.equal(await versions(pool,'fin_ledger'),'012');
  const row=(await pool.query('SELECT r.status,r.price_approval_id,p.state,v.reserved_minor::int held FROM fin_ledger.payment_references r JOIN fin_ledger.payment_reservations p USING(reference_id) JOIN fin_ledger.vouchers v USING(voucher_id)')).rows[0];
  assert.deepEqual(row,{status:'RESERVED',price_approval_id:null,state:'RESERVED',held:10});
  // An unfenced older hold stays unfenced; no fence is invented for it.
  assert.equal((await pool.query('SELECT count(*)::int n FROM fin_ledger.order_fences')).rows[0].n,0);
}));

test('FIN upgrade refuses old terminal rows instead of inventing signed events', () => withDatabase(async (pool) => {
  await migrate(pool,'fin_ledger',upTo(finMigrations,'009')); await reserve(pool,'RELEASED');
  await assert.rejects(migrate(pool,'fin_ledger',finMigrations),/require reconciliation before the signed outbox/);
  assert.equal(await versions(pool,'fin_ledger'),'009');
}));

test('Commerce upgrade refuses attempts bound through fixture callbacks and keeps unsigned prices unpayable', () => withDatabase(async (pool) => {
  await migrate(pool,'commerce',upTo(commerceMigrations,'004'));
  await pool.query(`INSERT INTO commerce.payment_state(order_id,payment_revision,currency_code,price_status,estimated_total_minor,final_total_minor,final_source_ref,approved_by,approved_at,total_minor,paid_minor,due_minor)
    VALUES('o','p','TND','FINAL_APPROVED',10,10,'claimed','someone',now(),10,0,10);
    INSERT INTO commerce.synthetic_fin_attempts(reference_id,attempt_key,order_id,revision_before,fence,intent_seq,amount_minor,binding_fingerprint) VALUES('r','k','o','p',1,1,10,'f')`);
  await assert.rejects(migrate(pool,'commerce',commerceMigrations),/require reconciliation before signed price binding/);
  assert.equal(await versions(pool,'commerce'),'004');
  await pool.query('DELETE FROM commerce.synthetic_fin_attempts'); await migrate(pool,'commerce',commerceMigrations);
  assert.equal((await pool.query('SELECT price_approval_id FROM commerce.payment_state')).rows[0].price_approval_id,null);
}));

test('FIN order fences continue after the highest fence already issued for that order', () => withDatabase(async (pool) => {
  await migrate(pool,'fin_ledger',upTo(finMigrations,'010')); await reserve(pool);
  await pool.query("UPDATE fin_ledger.payment_references SET fence_counter=2,intent_counter=5; UPDATE fin_ledger.payment_reservations SET fence=2,intent_seq=5");
  await migrate(pool,'fin_ledger',finMigrations);
  assert.deepEqual((await pool.query('SELECT order_id,fence_counter::int f FROM fin_ledger.order_fences')).rows,[{order_id:'o',f:5}]);
  // One number from here on; the numbers already issued stay as they were.
  assert.deepEqual((await pool.query('SELECT fence::int f,intent_seq::int i FROM fin_ledger.payment_reservations')).rows,[{f:2,i:5}]);
  await assert.rejects(pool.query('UPDATE fin_ledger.order_fences SET fence_counter=0'),{code:'23514'});
}));

test('FIN upgrade refuses releases without a signed decision and holds that do not add up', async () => {
  for (const [state,damage,message] of [['RELEASED','UPDATE fin_ledger.vouchers SET reserved_minor=0',/no signed decision/],['RESERVED','UPDATE fin_ledger.vouchers SET reserved_minor=9',/disagree and require reconciliation/],['RESERVED',"UPDATE fin_ledger.payment_references SET status='OPEN'",/disagree and require reconciliation/]])
    await withDatabase(async (pool) => {
      await migrate(pool,'fin_ledger',upTo(finMigrations,'009')); await reserve(pool);
      await migrate(pool,'fin_ledger',upTo(finMigrations,'010'));
      if (state === 'RELEASED') await pool.query(`ALTER TABLE fin_ledger.payment_reservations DISABLE TRIGGER terminal_reservation_has_outbox;
        UPDATE fin_ledger.payment_reservations SET state='RELEASED',release_decision='{}',release_result='{}'; UPDATE fin_ledger.payment_references SET status='RELEASED'`);
      await pool.query(damage);
      await assert.rejects(migrate(pool,'fin_ledger',finMigrations),message);
      assert.equal(await versions(pool,'fin_ledger'),'010');
    });
});

test('an older no-effect acknowledgement without an inbox row is completed by delivering the event again', () => withDatabase(async (pool) => {
  const {resultSigner,finResultVerifier,priceVerifier,installSealKeys}=createSignedFixture();
  const event={eventVersion:1,referenceId:'r',attemptKey:'k',orderId:'o',paymentRevision:'p',fence:1,intentSeq:1,resultVersion:1,amountMinor:10,currencyCode:'TND',status:'NO_EFFECT',priceApprovalId:'a',priceApprovalFingerprint:'a'.repeat(64),syntheticOnly:true};
  const {finResultFingerprint}=await import('../../packages/shared-utils/fin-result-event.mjs'), hash=finResultFingerprint(event);
  await migrate(pool,'commerce',upTo(commerceMigrations,'005'));
  // Exactly what the previous version stored for a reference it had never seen.
  const closed=JSON.stringify({status:'REJECTED',reasonCode:'FIN_ALREADY_TERMINAL',eventFingerprint:hash});
  await pool.query('INSERT INTO commerce.idempotency(key,fingerprint,result) VALUES($1,$2,$3)',['k',`fin-terminal:${hash}`,closed]);
  await pool.query("INSERT INTO commerce.payment_decisions(payment_reference_id,idempotency_key,order_id,revision_before,amount_minor,currency_code,request_fingerprint,result,fence,intent_seq) VALUES('r','k','o','p',10,'TND',$1,$2,1,1)",[`fin-terminal:${hash}`,closed]);
  await migrate(pool,'commerce',commerceMigrations); await installSealKeys({commerce:pool});
  const inbox=new SyntheticFinInbox(pool,{finResultVerifier,priceVerifier});
  assert.equal((await inbox.applyResult(resultSigner.seal({...event,status:'CANCELLED_NO_EFFECT'}))).reasonCode,'FIN_RESULT_BINDING_MISMATCH');
  const applied=await inbox.applyResult(resultSigner.seal(event));
  assert.equal(applied.status,'APPLIED'); assert.deepEqual(await inbox.applyResult(resultSigner.seal(event)),applied);
  assert.equal((await pool.query('SELECT count(*)::int n FROM commerce.synthetic_fin_inbox')).rows[0].n,1);
}));

test('upgrades refuse earlier FIN events and results that carry no database seal', async () => {
  await withDatabase(async (pool) => {
    await migrate(pool,'fin_ledger',upTo(finMigrations,'011'));
    await pool.query(`SET session_replication_role=replica; INSERT INTO fin_ledger.synthetic_terminal_outbox(reference_id,result_version,attempt_key,fence,intent_seq,payload,key_id,signature) VALUES('r',1,'k',1,1,'{"status":"SUCCEEDED"}','k','s'); RESET session_replication_role`);
    await assert.rejects(migrate(pool,'fin_ledger',finMigrations),/no database seal/); assert.equal(await versions(pool,'fin_ledger'),'011');
  });
  await withDatabase(async (pool) => {
    await migrate(pool,'commerce',upTo(commerceMigrations,'006'));
    await pool.query(`SET session_replication_role=replica; INSERT INTO commerce.synthetic_fin_inbox(reference_id,result_version,payload_fingerprint,payload,applied_result)
      VALUES('r',1,repeat('a',64),'{"keyId":"k","signature":"s","event":{"referenceId":"r","resultVersion":1,"orderId":"o","paymentRevision":"p","fence":1,"amountMinor":1,"status":"NO_EFFECT"}}','{"effect":"NONE"}'); RESET session_replication_role`);
    await assert.rejects(migrate(pool,'commerce',commerceMigrations),/no database seal/); assert.equal(await versions(pool,'commerce'),'006');
  });
});
