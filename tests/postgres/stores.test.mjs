import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { createPool, migrate, transaction, idempotent } from '../../packages/pg-store/index.mjs';
import { readFile } from 'node:fs/promises';
import { PostgresCommerceStore } from '../../services/commerce-orders/src/postgres-store.mjs';
import { SyntheticFinInbox } from '../../services/commerce-orders/src/synthetic-fin-inbox.mjs';
import { PostgresFinLedgerStore } from '../../services/fin-ledger/src/postgres-store.mjs';
import { finMigrations } from '../../services/fin-ledger/src/migrations.mjs';
import { commerceMigrations } from '../../services/commerce-orders/src/migrations.mjs';
import { createCommerceDecisionServer } from '../../services/commerce-orders/src/decision-https.mjs';
import { createCommerceDecisionClient, createSyntheticFinRuntime, createFencedFinTestRuntime } from '../../services/fin-ledger/src/commerce-decision-client.mjs';
import { createTestCertificates } from './tls-fixture.mjs';
import { createSyntheticPaymentFlow } from '../../services/fin-ledger/src/synthetic-payment-flow.mjs';

const commerceUrl = process.env.COMMERCE_DATABASE_URL;
const finUrl = process.env.FIN_LEDGER_DATABASE_URL;
if (!commerceUrl || !finUrl) throw new Error('COMMERCE_DATABASE_URL and FIN_LEDGER_DATABASE_URL are required; use disposable test databases');
const migrationPools = [createPool(process.env.COMMERCE_MIGRATION_DATABASE_URL || commerceUrl), createPool(process.env.FIN_LEDGER_MIGRATION_DATABASE_URL || finUrl)];
const pools = [createPool(commerceUrl), createPool(commerceUrl), createPool(finUrl), createPool(finUrl)];
const [c1,c2] = [new PostgresCommerceStore(pools[0]),new PostgresCommerceStore(pools[1])];
let f1,f2,decisionServer,tls,commerceClient;
const prefix = `test-${randomUUID()}`;
const id = (suffix) => `${prefix}-${suffix}`;
// Explicit synthetic approval fixture, never authority for real settlement.
const approvedPrice = (total) => ({priceStatus:'FINAL_APPROVED', estimatedTotalMinor:total, finalTotalMinor:total, finalSourceRef:id('synthetic-price-source'), approvedBy:id('synthetic-approver'), approvedAt:'2026-01-01T00:00:00Z'});
before(async () => {
  // Parallel migration calls exercise the migration lock and repeatability.
  await Promise.all([migrate(migrationPools[0], 'commerce', commerceMigrations),
    migrate(migrationPools[0], 'commerce', commerceMigrations),
    migrate(migrationPools[1], 'fin_ledger', finMigrations),
    migrate(migrationPools[1], 'fin_ledger', finMigrations)]);
  tls=createTestCertificates();
  decisionServer=createCommerceDecisionServer({store:c1,key:tls.read('commerce.key'),cert:tls.read('commerce.crt'),ca:tls.read('ca.crt'),expectedClientCertificate:tls.read('fin.crt')});
  await new Promise((resolve,reject)=>{decisionServer.once('error',reject);decisionServer.listen(0,'127.0.0.1',resolve);});
  process.env.C26_TEST_COMMERCE_URL=`https://127.0.0.1:${decisionServer.address().port}/`;
  process.env.C26_TEST_CA=tls.file('ca.crt'); process.env.C26_TEST_FIN_KEY=tls.file('fin.key'); process.env.C26_TEST_FIN_CERT=tls.file('fin.crt');
  commerceClient=createCommerceDecisionClient({url:process.env.C26_TEST_COMMERCE_URL,key:tls.read('fin.key'),cert:tls.read('fin.crt'),ca:tls.read('ca.crt')});
  f1=createSyntheticFinRuntime({pool:pools[2],commerceClient}); f2=createSyntheticFinRuntime({pool:pools[3],commerceClient});
});
after(async () => {
  if (decisionServer) await new Promise((resolve)=>{decisionServer.close(resolve); decisionServer.closeAllConnections();});
  await Promise.all([...pools, ...migrationPools].map(pool => pool.end()));
  if (tls) tls.cleanup();
});

test('commerce concurrent instances serialize one revision and persist replay and key conflicts', async () => {
  const orderId=id('order');
  await c1.createPaymentState({ orderId, paymentRevision:id('rev'), currencyCode:'TND', ...approvedPrice(1000), syntheticOnly:true });
  const input = { orderId, paymentReferenceId:id('ref-1'), paymentRevision:id('rev'), idempotencyKey:id('match-1'), currencyCode:'TND', paidToDateMinor:0, amountDueMinor:1000, amountMinor:600, syntheticOnly:true };
  const other = { ...input, paymentReferenceId:id('ref-2'), idempotencyKey:id('match-2') };
  const results = await Promise.all([c1.recordMatchedPayment(input), c2.recordMatchedPayment(other)]);
  assert.equal(results.filter(x => x.status === 'MATCHED').length, 1);
  assert.equal(results.filter(x => x.reasonCode === 'PAYMENT_STATE_MISMATCH').length, 1);
  const winner = results[0].status === 'MATCHED' ? input : other;
  const won = results.find(x => x.status === 'MATCHED');
  assert.deepEqual(await c2.recordMatchedPayment(winner), won);
  assert.equal((await c1.recordMatchedPayment({...winner, amountMinor: 500})).reasonCode, 'IDEMPOTENCY_PAYLOAD_CONFLICT');
  assert.equal((await c2.readPaymentState(orderId)).amountDueMinor, 400);
  const rows = await pools[0].query('SELECT count(*)::int AS n FROM commerce.payment_matches WHERE order_id=$1', [orderId]);
  assert.equal(rows.rows[0].n, 1);
});

test('commerce requires provenance for approved prices and never accepts real settlements', async () => {
  const base = { orderId:id('estimate'),paymentRevision:id('price-rev'),currencyCode:'TND',priceStatus:'ESTIMATE_ONLY',estimatedTotalMinor:100,syntheticOnly:true };
  await c1.createPaymentState(base);
  const result = await c1.recordMatchedPayment({ orderId:base.orderId,paymentRevision:base.paymentRevision,paymentReferenceId:id('real-ref'),idempotencyKey:id('real-key'),currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:100,syntheticOnly:false });
  assert.equal(result.reasonCode,'SYNTHETIC_ONLY');
  assert.equal((await c1.readPaymentState(base.orderId)).amountDueMinor,100);
  await assert.rejects(() => c1.createPaymentState({...base,orderId:id('bad-final'),priceStatus:'FINAL_APPROVED',finalTotalMinor:100}));
  const approved = {...base,orderId:id('approved-final'),priceStatus:'FINAL_APPROVED',finalTotalMinor:120,finalSourceRef:id('approval-source'),approvedBy:id('approver'),approvedAt:'2026-01-01T00:00:00Z'};
  await c1.createPaymentState(approved);
  const approvedState = await c1.readPaymentState(approved.orderId);
  assert.equal(approvedState.totalMinor,120); assert.equal(approvedState.finalSourceRef,approved.finalSourceRef);
  await assert.rejects(() => pools[0].query(`INSERT INTO commerce.payment_state(order_id,payment_revision,currency_code,price_status,estimated_total_minor,final_total_minor,total_minor,paid_minor,due_minor) VALUES ($1,'r','TND','FINAL_APPROVED',100,100,100,0,100)`, [id('bad-sql')]), {code:'23514'});
});

test('FIN reservations hold voucher and evidence atomically across independent instances', async () => {
  const voucherId=id('voucher'), evidenceRef=id('evidence');
  await f1.createVoucher({voucherId,balanceMinor:500});
  await f1.createEvidence({evidenceRef,amountMinor:300});
  await f1.createReference({referenceId:id('fref-1'),orderId:id('ford-1'),paymentRevision:id('frev-1'),amountMinor:700});
  await f1.createReference({referenceId:id('fref-2'),orderId:id('ford-2'),paymentRevision:id('frev-2'),amountMinor:700});
  const input = {referenceId:id('fref-1'),voucherId,idempotencyKey:id('fkey-1'),voucherMinor:400,supplementMinor:300,evidenceRef,syntheticOnly:true};
  const other = {...input,referenceId:id('fref-2'),idempotencyKey:id('fkey-2')};
  const results = await Promise.all([f1.reservePayment(input),f2.reservePayment(other)]);
  assert.equal(results.filter(x=>x.status==='RESERVED').length,1);
  const winner=results[0].status==='RESERVED'?input:other;
  const outcome=results.find(x=>x.status==='RESERVED');
  assert.deepEqual(await f2.reservePayment(winner),outcome);
  assert.equal((await f1.reservePayment({...winner,voucherMinor:399})).reasonCode,'IDEMPOTENCY_PAYLOAD_CONFLICT');
  const voucher = (await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.balance_minor),500); assert.equal(Number(voucher.reserved_minor),400);
  assert.equal((await pools[3].query('SELECT count(*)::int AS n FROM fin_ledger.payment_reservations WHERE voucher_id=$1',[voucherId])).rows[0].n,1);
});

test('FIN database enforces one unresolved reference per order', async () => {
  const orderId=id('unique-order');
  await f1.createReference({referenceId:id('uniq-1'),orderId,paymentRevision:id('unique-rev'),amountMinor:1});
  await assert.rejects(() => f2.createReference({referenceId:id('uniq-2'),orderId,paymentRevision:id('unique-rev'),amountMinor:1}), {code:'23505'});
});

test('same commerce key in concurrent independent pools and after reconnect replays one result', async () => {
  const orderId=id('restart-order');
  await c1.createPaymentState({orderId,paymentRevision:id('restart-rev'),currencyCode:'TND',...approvedPrice(90),syntheticOnly:true});
  const command={orderId,paymentRevision:id('restart-rev'),paymentReferenceId:id('restart-ref'),idempotencyKey:id('restart-key'),currencyCode:'TND',paidToDateMinor:0,amountDueMinor:90,amountMinor:90,syntheticOnly:true};
  const [first,second]=await Promise.all([c1.recordMatchedPayment(command),c2.recordMatchedPayment(command)]);
  assert.equal(first.status,'MATCHED'); assert.deepEqual(second,first);
  const freshPool=createPool(commerceUrl);
  try { assert.deepEqual(await new PostgresCommerceStore(freshPool).recordMatchedPayment(command),first); }
  finally { await freshPool.end(); }
});

test('FIN evidence cannot be reserved twice even when two different vouchers have enough balance', async () => {
  const evidenceRef=id('shared-evidence');
  await f1.createEvidence({evidenceRef,amountMinor:50});
  for (const n of [1,2]) {
    await f1.createVoucher({voucherId:id(`ev-voucher-${n}`),balanceMinor:100});
    await f1.createReference({referenceId:id(`ev-ref-${n}`),orderId:id(`ev-order-${n}`),paymentRevision:id(`ev-rev-${n}`),amountMinor:100});
  }
  const command=(n)=>({referenceId:id(`ev-ref-${n}`),voucherId:id(`ev-voucher-${n}`),idempotencyKey:id(`ev-key-${n}`),voucherMinor:50,supplementMinor:50,evidenceRef,syntheticOnly:true});
  const outcomes=await Promise.all([f1.reservePayment(command(1)),f2.reservePayment(command(2))]);
  assert.equal(outcomes.filter(x=>x.status==='RESERVED').length,1);
  assert.equal(outcomes.filter(x=>x.reasonCode==='EVIDENCE_ALREADY_USED').length,1);
  const reserved=await pools[2].query('SELECT sum(reserved_minor)::int AS total FROM fin_ledger.vouchers WHERE voucher_id = ANY($1)',[[id('ev-voucher-1'),id('ev-voucher-2')]]);
  assert.equal(reserved.rows[0].total,50);
});

test('separate Node processes compete for the same commerce revision', async () => {
  const orderId=id('process-order');
  await c1.createPaymentState({orderId,paymentRevision:id('process-rev'),currencyCode:'TND',...approvedPrice(100),syntheticOnly:true});
  const base={orderId,paymentRevision:id('process-rev'),currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:70,syntheticOnly:true};
  const workers=[1,2].map(() => fork(fileURLToPath(new URL('./worker.mjs', import.meta.url)), [], {stdio:['ignore','ignore','inherit','ipc']}));
  try {
    const ready = await Promise.all(workers.map(w => new Promise((resolve,reject) => {w.once('message',resolve);w.once('error',reject);w.once('exit',code => { if(code) reject(new Error(`worker exited ${code}`)); });})));
    assert.notEqual(ready[0].pid,ready[1].pid); assert.notEqual(ready[0].pid,process.pid);
    const responses=workers.map(w=>new Promise((resolve,reject)=>{w.once('message',resolve); w.once('error',reject);}));
    workers.forEach((w,i)=>w.send({...base,paymentReferenceId:id(`process-ref-${i}`),idempotencyKey:id(`process-key-${i}`)}));
    const outcomes=await Promise.all(responses);
    assert.ok(outcomes.every(x=>!x.error),JSON.stringify(outcomes));
    assert.equal(outcomes.filter(x=>x.result.status==='MATCHED').length,1);
    assert.equal(outcomes.filter(x=>x.result.reasonCode==='PAYMENT_STATE_MISMATCH').length,1);
  } finally { workers.forEach(w=>{if (w.connected) w.kill();}); }
});

test('F424 PostgreSQL activation is outside scope and its storage is absent', async () => {
  assert.equal(typeof f1.createInactiveVoucher,'undefined');
  assert.equal(typeof f1.activateVoucher,'undefined');
  const columns=(await pools[2].query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema='fin_ledger' AND table_name='vouchers' AND column_name=ANY($1::text[])`,
    [['face_value_minor','activation_reference_id','activation_evidence_ref']])).rows;
  assert.deepEqual(columns,[]);
});

test('removing F424 storage refuses existing activation metadata or movements', async () => {
  const sql=await readFile(new URL('../../services/fin-ledger/migrations/009_remove_f424_postgres.sql',import.meta.url),'utf8');
  for (const scenario of ['metadata','movement']) {
    const client=await migrationPools[1].connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE fin_ledger.synthetic_movements DROP CONSTRAINT synthetic_postgres_f420_only');
      await client.query('ALTER TABLE fin_ledger.vouchers ADD COLUMN face_value_minor bigint, ADD COLUMN activation_reference_id text, ADD COLUMN activation_evidence_ref text');
      const voucherId=id(`legacy-${scenario}`);
      await client.query("INSERT INTO fin_ledger.vouchers(voucher_id,status,balance_minor,currency_code,face_value_minor) VALUES ($1,'ACTIVE',1,'TND',$2)",[voucherId,scenario==='metadata'?1:null]);
      if (scenario==='movement') await client.query("INSERT INTO fin_ledger.synthetic_movements(movement_id,reference_id,voucher_id,movement_kind,amount_minor,operation) VALUES ($1,$2,$3,'ACTIVATION',1,'F424')",[id('legacy-movement'),id('legacy-ref'),voucherId]);
      await assert.rejects(client.query(sql),/F424 data requires separate reconciliation/);
    } finally { await client.query('ROLLBACK'); client.release(); }
  }
});

test('Unknown retains reservation; failed FIN finalize rolls back and retry finalizes once', async () => {
  const orderId=id('flow-order'), voucherId=id('flow-voucher'),referenceId=id('flow-ref'),attemptKey=id('flow-key');
  await f1.createVoucher({voucherId,balanceMinor:500});
  await f1.createEvidence({evidenceRef:id('flow-evidence'),amountMinor:300});
  await f1.createReference({referenceId,orderId,paymentRevision:id('flow-rev'),amountMinor:700});
  const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:400,supplementMinor:300,evidenceRef:id('flow-evidence'),syntheticOnly:true};
  assert.equal((await f1.reservePayment(reservation)).status,'RESERVED');
  await c1.createPaymentState({orderId,paymentRevision:id('flow-rev'),currencyCode:'TND',...approvedPrice(1000),syntheticOnly:true});
  const command={orderId,paymentReferenceId:referenceId,paymentRevision:id('flow-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:1000,amountMinor:700,syntheticOnly:true};
  const commerceMatch=await c1.recordMatchedPayment(command);
  assert.equal(commerceMatch.status,'MATCHED');
  assert.equal((await f2.markReconciliationRequired({referenceId,attemptKey})).status,'UNKNOWN');
  assert.equal((await f2.markReconciliationRequired({referenceId,attemptKey:id('wrong')})).reasonCode,'RESERVATION_NOT_FOUND');
  let v=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(v.balance_minor),500); assert.equal(Number(v.reserved_minor),400);
  // Force an F107 failure after F106 insertion; the whole FIN transaction must roll back.
  await migrationPools[1].query(`CREATE OR REPLACE FUNCTION fin_ledger.test_fail_f107() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected F107 failure'; END $$`);
  await migrationPools[1].query('CREATE TRIGGER test_fail_f107 BEFORE INSERT ON fin_ledger.collection_matches FOR EACH ROW EXECUTE FUNCTION fin_ledger.test_fail_f107()');
  try { await assert.rejects(() => f1.finalizePayment({referenceId,attemptKey,commerceMatch}), /injected F107 failure/); }
  finally { await migrationPools[1].query('DROP TRIGGER test_fail_f107 ON fin_ledger.collection_matches'); await migrationPools[1].query('DROP FUNCTION fin_ledger.test_fail_f107()'); }
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,0);
  v=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(v.balance_minor),500); assert.equal(Number(v.reserved_minor),400);
  assert.deepEqual(await c2.recordMatchedPayment(command),commerceMatch);
  const finalized=await f2.finalizePayment({referenceId,attemptKey,commerceMatch});
  assert.equal(finalized.status,'FINALIZED');
  assert.deepEqual(await f1.finalizePayment({referenceId,attemptKey,commerceMatch}),finalized);
  assert.deepEqual(await f1.reservePayment(reservation),finalized);
  assert.equal((await f1.finalizePayment({referenceId,attemptKey,commerceMatch:{...commerceMatch,amountDueMinor:1}})).reasonCode,'COMMERCE_MATCH_UNVERIFIED');
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.collection_matches WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  v=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(v.balance_minor),100); assert.equal(Number(v.reserved_minor),0);
});

test('restricted service roles cannot perform schema DDL or change migration records', async () => {
  for (const [pool,schema] of [[pools[0],'commerce'],[pools[2],'fin_ledger']]) {
    const role=(await pool.query('SELECT rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user')).rows[0];
    assert.deepEqual(role,{rolsuper:false,rolcreatedb:false,rolcreaterole:false});
    await assert.rejects(() => pool.query(`CREATE TABLE ${schema}.test_forbidden_ddl (n integer)`),{code:'42501'});
    await assert.rejects(() => pool.query(`DELETE FROM ${schema}.schema_migrations`),{code:'42501'});
    const auditTable = schema === 'commerce' ? 'payment_matches' : 'synthetic_movements';
    await assert.rejects(() => pool.query(`DELETE FROM ${schema}.${auditTable}`),{code:'42501'});
    const auditId = schema === 'commerce' ? 'payment_reference_id' : 'reference_id';
    await assert.rejects(() => pool.query(`UPDATE ${schema}.${auditTable} SET ${auditId} = ${auditId}`), {code:'42501'});
    if (schema === 'fin_ledger') {
      await assert.rejects(() => pool.query('UPDATE fin_ledger.supplement_evidence SET amount_minor=amount_minor'), {code:'42501'});
      for (const column of ['reference_id','order_id','payment_revision','amount_minor','currency_code','synthetic_only']) {
        await assert.rejects(() => pool.query(`UPDATE fin_ledger.payment_references SET ${column}=${column}`), {code:'42501'});
      }
    }
  }
});

test('service roles cannot connect across database boundaries', async () => {
  for (const url of [process.env.COMMERCE_CROSS_DATABASE_URL,process.env.FIN_CROSS_DATABASE_URL]) {
    assert.ok(url,'Cross-database test URLs are required');
    const pool=createPool(url);
    try { await assert.rejects(() => pool.query('SELECT 1'), {code:'42501'}); }
    finally { await pool.end(); }
  }
});

test('separate FIN processes cannot reserve the same evidence or overspend a voucher', async () => {
  const voucherId=id('process-voucher'), evidenceRef=id('process-evidence');
  await f1.createVoucher({voucherId,balanceMinor:100});
  await f1.createEvidence({evidenceRef,amountMinor:50});
  for (const n of [1,2]) await f1.createReference({referenceId:id(`fp-ref-${n}`),orderId:id(`fp-order-${n}`),paymentRevision:id(`fp-rev-${n}`),amountMinor:130});
  const workers=[1,2].map(()=>fork(fileURLToPath(new URL('./worker-fin.mjs',import.meta.url)),[],{stdio:['ignore','ignore','inherit','ipc']}));
  try {
    const ready=await Promise.all(workers.map(w=>new Promise((resolve,reject)=>{w.once('message',resolve);w.once('error',reject);w.once('exit',code=>{if(code) reject(new Error(`worker exited ${code}`));});})));
    assert.notEqual(ready[0].pid,ready[1].pid); assert.notEqual(ready[0].pid,process.pid);
    const responses=workers.map(w=>new Promise((resolve,reject)=>{w.once('message',resolve);w.once('error',reject);}));
    workers.forEach((w,i)=>w.send({referenceId:id(`fp-ref-${i+1}`),voucherId,idempotencyKey:id(`fp-key-${i+1}`),voucherMinor:80,supplementMinor:50,evidenceRef,syntheticOnly:true}));
    const outcomes=await Promise.all(responses);
    assert.ok(outcomes.every(x=>!x.error),JSON.stringify(outcomes));
    assert.equal(outcomes.filter(x=>x.result.status==='RESERVED').length,1);
    const row=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
    assert.equal(Number(row.balance_minor),100); assert.equal(Number(row.reserved_minor),80);
    assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.payment_reservations WHERE evidence_ref=$1',[evidenceRef])).rows[0].n,1);
  } finally { workers.forEach(w=>{if(w.connected) w.kill();}); }
});

test('mismatched supplement leaves voucher and evidence unreserved', async () => {
  const voucherId=id('rollback-voucher'),referenceId=id('rollback-ref'),evidenceRef=id('rollback-evidence');
  await f1.createVoucher({voucherId,balanceMinor:100}); await f1.createEvidence({evidenceRef,amountMinor:19});
  await f1.createReference({referenceId,orderId:id('rollback-order'),paymentRevision:id('rollback-rev'),amountMinor:100});
  const outcome=await f1.reservePayment({referenceId,voucherId,evidenceRef,idempotencyKey:id('rollback-key'),voucherMinor:80,supplementMinor:20,syntheticOnly:true});
  assert.equal(outcome.reasonCode,'EVIDENCE_MISMATCH');
  const voucher=(await pools[2].query('SELECT reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.reserved_minor),0);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.payment_reservations WHERE reference_id=$1',[referenceId])).rows[0].n,0);
  assert.equal((await pools[2].query('SELECT status FROM fin_ledger.payment_references WHERE reference_id=$1',[referenceId])).rows[0].status,'OPEN');
});

test('FIN fails closed when Commerce verification is absent or unavailable', async () => {
  const voucherId=id('unverified-voucher'),referenceId=id('unverified-ref'),attemptKey=id('unverified-key'),orderId=id('unverified-order');
  await f1.createVoucher({voucherId,balanceMinor:100});
  await f1.createReference({referenceId,orderId,paymentRevision:id('unverified-rev'),amountMinor:100});
  await f1.reservePayment({referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:0,syntheticOnly:true});
  const untrusted={status:'MATCHED',orderId,paymentReferenceId:referenceId,paymentIdempotencyKey:attemptKey,paymentRevisionBefore:id('unverified-rev'),paymentRevisionAfter:id('unverified-next'),currencyCode:'TND',amountMinor:100,paidToDateMinor:100,amountDueMinor:0,syntheticOnly:true,realMoneyMoved:false,accountingEntryCreated:false};
  const absent=new PostgresFinLedgerStore(pools[2]);
  assert.equal((await absent.finalizePayment({referenceId,attemptKey,commerceMatch:untrusted})).reasonCode,'COMMERCE_VERIFIER_NOT_CONFIGURED');
  const untrustedCA=createCommerceDecisionClient({url:process.env.C26_TEST_COMMERCE_URL,key:tls.read('fin.key'),cert:tls.read('fin.crt'),ca:tls.read('fin.crt')});
  const unavailable=new PostgresFinLedgerStore(pools[2],{commerceClient:untrustedCA});
  assert.equal((await unavailable.finalizePayment({referenceId,attemptKey,commerceMatch:untrusted})).reasonCode,'COMMERCE_MATCH_UNVERIFIED');
  const row=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(row.balance_minor),100); assert.equal(Number(row.reserved_minor),100);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,0);
});

async function runIsolatedWorker(filename, message) {
  const worker=fork(fileURLToPath(new URL(filename,import.meta.url)),[],{stdio:['ignore','ignore','inherit','ipc']});
  try {
    await new Promise((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code) reject(new Error(`worker exited ${code}`));});});
    const response=new Promise((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject);});
    worker.send(message);
    const output=await response;
    assert.equal(output.error,undefined);
    await new Promise((resolve,reject)=>{if(worker.exitCode!==null) return worker.exitCode===0?resolve():reject(new Error('worker failed'));worker.once('exit',code=>code===0?resolve():reject(new Error(`worker exited ${code}`)));});
    return output.result;
  } finally { if(worker.connected) worker.kill(); }
}

test('a new process resumes each persisted phase and replays the same FIN and Commerce effects', async () => {
  const voucherId=id('restart-voucher'),referenceId=id('restart-fin-ref'),attemptKey=id('restart-fin-key'),orderId=id('restart-flow-order');
  await f1.createVoucher({voucherId,balanceMinor:600});
  await f1.createEvidence({evidenceRef:id('restart-flow-evidence'),amountMinor:100});
  await f1.createReference({referenceId,orderId,paymentRevision:id('restart-flow-rev'),amountMinor:500});
  await c1.createPaymentState({orderId,paymentRevision:id('restart-flow-rev'),currencyCode:'TND',...approvedPrice(900),syntheticOnly:true});
  const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:400,supplementMinor:100,evidenceRef:id('restart-flow-evidence'),syntheticOnly:true};
  const commerceCommand={orderId,paymentReferenceId:referenceId,paymentRevision:id('restart-flow-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:900,amountMinor:500,syntheticOnly:true};
  const held=await runIsolatedWorker('./worker-fin.mjs',{action:'reservePayment',input:reservation});
  assert.equal(held.status,'RESERVED');
  assert.deepEqual(await runIsolatedWorker('./worker-fin.mjs',{action:'reservePayment',input:reservation}),held);
  const matched=await runIsolatedWorker('./worker.mjs',commerceCommand);
  assert.equal(matched.status,'MATCHED');
  assert.equal((await runIsolatedWorker('./worker-fin.mjs',{action:'markReconciliationRequired',input:{referenceId,attemptKey}})).status,'UNKNOWN');
  const replay=await runIsolatedWorker('./worker.mjs',commerceCommand);
  assert.deepEqual(replay,matched);
  const finalized=await runIsolatedWorker('./worker-fin.mjs',{action:'finalizePayment',input:{referenceId,attemptKey,commerceMatch:replay}});
  assert.equal(finalized.status,'FINALIZED');
  assert.deepEqual(await runIsolatedWorker('./worker-fin.mjs',{action:'finalizePayment',input:{referenceId,attemptKey,commerceMatch:replay}}),finalized);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.collection_matches WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.payment_matches WHERE payment_reference_id=$1',[referenceId])).rows[0].n,1);
});

test('caller-supplied operation cannot collide idempotency across FIN operations', async () => {
  const voucherId=id('operation-voucher'),referenceId=id('operation-ref'),key=id('operation-key');
  await f1.createVoucher({voucherId,balanceMinor:100});
  await f1.createReference({referenceId,orderId:id('operation-order'),paymentRevision:id('operation-rev'),amountMinor:100});
  const input={voucherId,referenceId,idempotencyKey:key,voucherMinor:100,supplementMinor:0,syntheticOnly:true,operation:'spoof'};
  // Simulate a different FIN operation, not a removed activation endpoint.
  await transaction(pools[2], client => idempotent(client,'fin_ledger',key,{...input,operation:'fin.other'},async()=>({status:'DONE'})));
  assert.equal((await f2.reservePayment(input)).reasonCode,'IDEMPOTENCY_PAYLOAD_CONFLICT');
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.payment_reservations WHERE reference_id=$1',[referenceId])).rows[0].n,0);
});

async function crashAfterCommit(filename, message) {
  const worker=fork(fileURLToPath(new URL(filename,import.meta.url)),[],{stdio:['ignore','ignore','inherit','ipc']});
  try {
    await new Promise((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>reject(new Error(`worker exited early ${code}`)));});
    const exit=new Promise((resolve,reject)=>{worker.once('exit',(code,signal)=>resolve({code,signal}));worker.once('error',reject);});
    worker.send(message);
    assert.equal((await exit).signal,'SIGKILL');
  } finally { if(worker.connected) worker.kill('SIGKILL'); }
}

test('process death after each commit preserves same-key replay and exactly-once synthetic effects', async () => {
  const voucherId=id('crash-voucher'),referenceId=id('crash-ref'),attemptKey=id('crash-key'),orderId=id('crash-order');
  await f1.createVoucher({voucherId,balanceMinor:500});
  await f1.createEvidence({evidenceRef:id('crash-evidence'),amountMinor:100});
  await f1.createReference({referenceId,orderId,paymentRevision:id('crash-rev'),amountMinor:400});
  await c1.createPaymentState({orderId,paymentRevision:id('crash-rev'),currencyCode:'TND',...approvedPrice(800),syntheticOnly:true});
  const reserve={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:300,supplementMinor:100,evidenceRef:id('crash-evidence'),syntheticOnly:true};
  const command={orderId,paymentReferenceId:referenceId,paymentRevision:id('crash-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:800,amountMinor:400,syntheticOnly:true};
  await crashAfterCommit('./worker-fin.mjs',{action:'reservePayment',input:reserve,crashAfterCommit:true});
  assert.equal((await runIsolatedWorker('./worker-fin.mjs',{action:'reservePayment',input:reserve})).status,'RESERVED');
  await crashAfterCommit('./worker.mjs',{action:'crashAfterCommit',input:command});
  assert.equal((await runIsolatedWorker('./worker-fin.mjs',{action:'markReconciliationRequired',input:{referenceId,attemptKey}})).status,'UNKNOWN');
  const matched=await runIsolatedWorker('./worker.mjs',command);
  assert.equal(matched.status,'MATCHED');
  const fin={referenceId,attemptKey,commerceMatch:matched};
  await crashAfterCommit('./worker-fin.mjs',{action:'finalizePayment',input:fin,crashAfterCommit:true});
  assert.equal((await runIsolatedWorker('./worker-fin.mjs',{action:'finalizePayment',input:fin})).status,'FINALIZED');
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.collection_matches WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.payment_matches WHERE payment_reference_id=$1',[referenceId])).rows[0].n,1);
});

test('Commerce records a terminal bound rejection and never later matches that reference under another key', async () => {
  const orderId=id('decision-later-order'), paymentReferenceId=id('decision-ref'), idempotencyKey=id('decision-key');
  const input={orderId,paymentReferenceId,idempotencyKey,paymentRevision:id('decision-rev'),currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:100,syntheticOnly:true};
  const rejected=await c1.recordMatchedPayment(input);
  assert.equal(rejected.reasonCode,'ORDER_NOT_FOUND');
  const receipt=await c2.readPaymentDecision({paymentReferenceId,idempotencyKey});
  assert.equal(receipt.status,'REJECTED'); assert.equal(receipt.orderId,orderId);
  assert.equal(receipt.paymentRevision,input.paymentRevision); assert.equal(receipt.amountMinor,100);
  assert.deepEqual(receipt.result,rejected);
  assert.equal((await c2.readPaymentDecision({paymentReferenceId,idempotencyKey:id('other-key')})).status,'UNKNOWN');
  await c2.createPaymentState({orderId,paymentRevision:input.paymentRevision,currencyCode:'TND',...approvedPrice(100),syntheticOnly:true});
  assert.equal((await c2.recordMatchedPayment({...input,idempotencyKey:id('new-key')})).reasonCode,'PAYMENT_REFERENCE_CONFLICT');
  assert.deepEqual(await c1.recordMatchedPayment(input),rejected);
  assert.equal((await c1.readPaymentState(orderId)).amountDueMinor,100);
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.payment_matches WHERE payment_reference_id=$1',[paymentReferenceId])).rows[0].n,0);
  await assert.rejects(() => pools[0].query('DELETE FROM commerce.payment_decisions WHERE payment_reference_id=$1',[paymentReferenceId]),{code:'42501'});
  await assert.rejects(() => pools[0].query('UPDATE commerce.payment_decisions SET result=result WHERE payment_reference_id=$1',[paymentReferenceId]),{code:'42501'});
});

test('Commerce persists a bound match receipt and treats an unknown attempt as Unknown', async () => {
  const orderId=id('decision-match-order'),paymentReferenceId=id('decision-match-ref'),idempotencyKey=id('decision-match-key');
  await c1.createPaymentState({orderId,paymentRevision:id('decision-match-rev'),currencyCode:'TND',...approvedPrice(500),syntheticOnly:true});
  const input={orderId,paymentReferenceId,idempotencyKey,paymentRevision:id('decision-match-rev'),currencyCode:'TND',paidToDateMinor:0,amountDueMinor:500,amountMinor:300,syntheticOnly:true};
  assert.deepEqual(await c1.readPaymentDecision({paymentReferenceId,idempotencyKey}),{status:'UNKNOWN'});
  const matched=await c1.recordMatchedPayment(input);
  const decision=await c2.readPaymentDecision({paymentReferenceId,idempotencyKey});
  assert.equal(decision.status,'MATCHED'); assert.equal(decision.amountMinor,300); assert.equal(decision.paymentRevision,input.paymentRevision);
  assert.deepEqual(decision.result,matched);
});

test('runtime requires mTLS configuration and FIN refuses forged Commerce matches', async () => {
  assert.throws(()=>createSyntheticFinRuntime({pool:pools[2]}),/authenticated Commerce client/);
  assert.throws(()=>createSyntheticFinRuntime({pool:pools[2],commerceClient:{verifyCommerceMatch:async()=>true}}),/authenticated Commerce client/);
  assert.throws(()=>new PostgresFinLedgerStore(pools[2],{verifyCommerceMatch:async()=>true}),/Only an authenticated Commerce client/);
  assert.throws(()=>createCommerceDecisionClient({url:'http://127.0.0.1/',key:tls.read('fin.key'),cert:tls.read('fin.crt'),ca:tls.read('ca.crt')}),/HTTPS origin/);
  assert.throws(()=>createCommerceDecisionClient({url:process.env.C26_TEST_COMMERCE_URL,key:'invalid',cert:'invalid',ca:'invalid'}));
  const wrongClient=createCommerceDecisionClient({url:process.env.C26_TEST_COMMERCE_URL,key:tls.read('other.key'),cert:tls.read('other.crt'),ca:tls.read('ca.crt')});
  await assert.rejects(()=>wrongClient.readCommerceDecision({referenceId:id('not-authorized'),attemptKey:id('not-authorized-key')}));
  const wrongCA=createCommerceDecisionClient({url:process.env.C26_TEST_COMMERCE_URL,key:tls.read('fin.key'),cert:tls.read('fin.crt'),ca:tls.read('fin.crt')});
  await assert.rejects(()=>wrongCA.readCommerceDecision({referenceId:id('wrong-ca'),attemptKey:id('wrong-ca-key')}));
  const voucherId=id('forged-voucher'),referenceId=id('forged-ref'),attemptKey=id('forged-key'),orderId=id('forged-order');
  await f1.createVoucher({voucherId,balanceMinor:100});
  await f1.createReference({referenceId,orderId,paymentRevision:id('forged-rev'),amountMinor:100});
  await f1.reservePayment({referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:0,syntheticOnly:true});
  const forged={status:'MATCHED',orderId,paymentReferenceId:referenceId,paymentIdempotencyKey:attemptKey,paymentRevisionBefore:id('forged-rev'),paymentRevisionAfter:id('forged-next'),currencyCode:'TND',amountMinor:100,paidToDateMinor:100,amountDueMinor:0,syntheticOnly:true,realMoneyMoved:false,accountingEntryCreated:false};
  assert.equal((await f1.finalizePayment({referenceId,attemptKey,commerceMatch:forged})).reasonCode,'COMMERCE_MATCH_UNVERIFIED');
  const voucher=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.balance_minor),100); assert.equal(Number(voucher.reserved_minor),100);
});

test('Commerce rejection without a FIN terminal decision retains both holds', async () => {
  const voucherId=id('release-voucher'),referenceId=id('release-ref'),attemptKey=id('release-key'),orderId=id('release-missing-order'),evidenceRef=id('release-evidence');
  await f1.createVoucher({voucherId,balanceMinor:200}); await f1.createEvidence({evidenceRef,amountMinor:50});
  await f1.createReference({referenceId,orderId,paymentRevision:id('release-rev'),amountMinor:150});
  const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:50,evidenceRef,syntheticOnly:true};
  assert.equal((await f1.reservePayment(reservation)).status,'RESERVED');
  assert.equal((await f1.markReconciliationRequired({referenceId,attemptKey})).status,'UNKNOWN');
  assert.equal((await f2.releaseAfterConfirmedFailure({referenceId,attemptKey})).status,'UNKNOWN');
  let voucher=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.balance_minor),200); assert.equal(Number(voucher.reserved_minor),100);
  assert.equal((await pools[2].query('SELECT state FROM fin_ledger.payment_reservations WHERE reference_id=$1',[referenceId])).rows[0].state,'RESERVED');
  const command={orderId,paymentReferenceId:referenceId,paymentRevision:id('release-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:150,amountMinor:150,syntheticOnly:true};
  assert.equal((await c1.recordMatchedPayment(command)).reasonCode,'ORDER_NOT_FOUND');
  const [released,replayed]=await Promise.all([f1.releaseAfterConfirmedFailure({referenceId,attemptKey}),f2.releaseAfterConfirmedFailure({referenceId,attemptKey})]);
  assert.equal(released.status,'UNKNOWN'); assert.deepEqual(replayed,released);
  assert.equal((await f2.reservePayment(reservation)).status,'RESERVED');
  voucher=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.balance_minor),200); assert.equal(Number(voucher.reserved_minor),100);
  assert.equal((await pools[2].query('SELECT state FROM fin_ledger.payment_reservations WHERE reference_id=$1',[referenceId])).rows[0].state,'RESERVED');
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,0);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.collection_matches WHERE reference_id=$1',[referenceId])).rows[0].n,0);
  await f1.createVoucher({voucherId:id('reuse-voucher'),balanceMinor:200});
  await f1.createReference({referenceId:id('reuse-ref'),orderId:id('reuse-order'),paymentRevision:id('reuse-rev'),amountMinor:150});
  assert.equal((await f1.reservePayment({...reservation,voucherId:id('reuse-voucher'),referenceId:id('reuse-ref'),idempotencyKey:id('reuse-key')})).reasonCode,'EVIDENCE_ALREADY_USED');
});

test('UNKNOWN after Commerce rejection retains a committed hold across process death', async () => {
  const voucherId=id('release-crash-voucher'),referenceId=id('release-crash-ref'),attemptKey=id('release-crash-key'),orderId=id('release-crash-order');
  await f1.createVoucher({voucherId,balanceMinor:100});
  await f1.createReference({referenceId,orderId,paymentRevision:id('release-crash-rev'),amountMinor:100});
  const reserve={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:0,syntheticOnly:true};
  await f1.reservePayment(reserve);
  const command={orderId,paymentReferenceId:referenceId,paymentRevision:id('release-crash-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:100,syntheticOnly:true};
  assert.equal((await c1.recordMatchedPayment(command)).reasonCode,'ORDER_NOT_FOUND');
  await crashAfterCommit('./worker-fin.mjs',{action:'releaseAfterConfirmedFailure',input:{referenceId,attemptKey},crashAfterCommit:true});
  const result=await runIsolatedWorker('./worker-fin.mjs',{action:'releaseAfterConfirmedFailure',input:{referenceId,attemptKey}});
  assert.equal(result.status,'UNKNOWN'); assert.equal((await f1.reservePayment(reserve)).status,'RESERVED');
  const voucher=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.balance_minor),100); assert.equal(Number(voucher.reserved_minor),100);
});

test('sandbox coordinator reconciles a lost Commerce response with the same reference and key', async () => {
  const voucherId=id('coord-voucher'),referenceId=id('coord-ref'),attemptKey=id('coord-key'),orderId=id('coord-order');
  await f1.createVoucher({voucherId,balanceMinor:500}); await f1.createEvidence({evidenceRef:id('coord-proof'),amountMinor:100});
  await f1.createReference({referenceId,orderId,paymentRevision:id('coord-rev'),amountMinor:400});
  await c1.createPaymentState({orderId,paymentRevision:id('coord-rev'),currencyCode:'TND',...approvedPrice(600),syntheticOnly:true});
  const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:300,supplementMinor:100,evidenceRef:id('coord-proof'),syntheticOnly:true};
  const commerceCommand={orderId,paymentReferenceId:referenceId,paymentRevision:id('coord-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:600,amountMinor:400,syntheticOnly:true};
  let first=true;
  const flaky={recordMatchedPayment:async command=>{const result=await c1.recordMatchedPayment(command);if(first){first=false;throw new Error('lost response after commit');}return result;}};
  const flow=createSyntheticPaymentFlow({fin:f1,commerce:flaky});
  assert.equal((await flow.execute({reservation,commerceCommand})).status,'UNKNOWN');
  const held=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(held.balance_minor),500); assert.equal(Number(held.reserved_minor),300);
  const result=await flow.reconcile({reservation,commerceCommand});
  assert.equal(result.status,'FINALIZED'); assert.deepEqual(await flow.reconcile({reservation,commerceCommand}),result);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.collection_matches WHERE reference_id=$1',[referenceId])).rows[0].n,1);
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.payment_matches WHERE payment_reference_id=$1',[referenceId])).rows[0].n,1);
});

test('sandbox flow keeps hold for forged match and rejects real settlement before any effect', async () => {
  const voucherId=id('coord-forged-voucher'),referenceId=id('coord-forged-ref'),attemptKey=id('coord-forged-key'),orderId=id('coord-forged-order');
  await f1.createVoucher({voucherId,balanceMinor:100}); await f1.createReference({referenceId,orderId,paymentRevision:id('coord-forged-rev'),amountMinor:100});
  const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:0,syntheticOnly:true};
  const commerceCommand={orderId,paymentReferenceId:referenceId,paymentRevision:id('coord-forged-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:100,syntheticOnly:true};
  let calls=0;
  const fake={recordMatchedPayment:async()=>{calls++;return {status:'MATCHED',orderId,paymentReferenceId:referenceId,paymentIdempotencyKey:attemptKey,paymentRevisionBefore:id('coord-forged-rev'),paymentRevisionAfter:id('forged-after'),currencyCode:'TND',amountMinor:100,paidToDateMinor:100,amountDueMinor:0,syntheticOnly:true,realMoneyMoved:false,accountingEntryCreated:false};}};
  const flow=createSyntheticPaymentFlow({fin:f1,commerce:fake});
  assert.equal((await flow.execute({reservation:{...reservation,syntheticOnly:false},commerceCommand})).status,'REJECTED');
  assert.equal(calls,0);
  let row=(await pools[2].query('SELECT reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0]; assert.equal(Number(row.reserved_minor),0);
  assert.equal((await flow.execute({reservation,commerceCommand})).status,'UNKNOWN');
  row=(await pools[2].query('SELECT reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0]; assert.equal(Number(row.reserved_minor),100);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,0);
});

test('sandbox coordinator retains hold after Commerce rejection without FIN decision', async () => {
  const voucherId=id('coord-release-voucher'),referenceId=id('coord-release-ref'),attemptKey=id('coord-release-key'),orderId=id('coord-release-missing');
  await f1.createVoucher({voucherId,balanceMinor:100}); await f1.createReference({referenceId,orderId,paymentRevision:id('coord-release-rev'),amountMinor:100});
  const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:0,syntheticOnly:true};
  const commerceCommand={orderId,paymentReferenceId:referenceId,paymentRevision:id('coord-release-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:100,syntheticOnly:true};
  const flow=createSyntheticPaymentFlow({fin:f1,commerce:c1});
  const result=await flow.execute({reservation,commerceCommand});
  assert.equal(result.status,'UNKNOWN'); assert.deepEqual(await flow.reconcile({reservation,commerceCommand}),result);
  const row=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(row.balance_minor),100); assert.equal(Number(row.reserved_minor),100);
});

test('fenced test composition holds after receipt, rejection and timeout, including replay', async () => {
  assert.throws(() => createFencedFinTestRuntime({pool:pools[2],commerceClient:{}}), /authenticated Commerce client/);
  const fin=createFencedFinTestRuntime({pool:pools[2],commerceClient});
  for (const scenario of ['receipt','rejected','timeout']) {
    const voucherId=id(`fenced-flow-${scenario}-voucher`),referenceId=id(`fenced-flow-${scenario}-ref`);
    const attemptKey=id(`fenced-flow-${scenario}-key`),orderId=id(`fenced-flow-${scenario}-order`),revision=id(`fenced-flow-${scenario}-rev`);
    await fin.createVoucher({voucherId,balanceMinor:100});
    await fin.createReference({referenceId,orderId,paymentRevision:revision,amountMinor:100});
    const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:0,syntheticOnly:true};
    const commerceCommand={orderId,paymentReferenceId:referenceId,paymentRevision:revision,idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:100,syntheticOnly:true};
    const commerce={recordMatchedPayment:async () => {
      if (scenario === 'timeout') throw new Error('simulated timeout');
      return {status:scenario === 'receipt' ? 'RECEIPT' : 'REJECTED'};
    }};
    const flow=createSyntheticPaymentFlow({fin,commerce});
    assert.equal((await flow.execute({reservation,commerceCommand})).status,'UNKNOWN');
    assert.equal((await flow.reconcile({reservation,commerceCommand})).status,'UNKNOWN');
    const replay=await fin.reservePayment(reservation);
    assert.equal(replay.fence,1); assert.equal(replay.intentSeq,1);
    const row=(await pools[2].query(`SELECT r.status,r.fence_counter,r.intent_counter,p.state,p.fence,p.intent_seq,p.reconciliation_required,v.reserved_minor
      FROM fin_ledger.payment_references r JOIN fin_ledger.payment_reservations p USING(reference_id)
      JOIN fin_ledger.vouchers v ON v.voucher_id=p.voucher_id WHERE r.reference_id=$1`,[referenceId])).rows[0];
    assert.equal(row.status,'RESERVED'); assert.equal(row.state,'RESERVED'); assert.equal(row.reconciliation_required,true);
    for (const key of ['fence_counter','intent_counter','fence','intent_seq']) assert.equal(Number(row[key]),1);
    assert.equal(Number(row.reserved_minor),100);
    assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_terminal_outbox WHERE reference_id=$1',[referenceId])).rows[0].n,0);
  }
});

test('Commerce serializes a shared reference even when different orders race', async () => {
  const paymentReferenceId=id('shared-racing-ref');
  for (const n of [1,2]) await c1.createPaymentState({orderId:id(`shared-order-${n}`),paymentRevision:id(`shared-rev-${n}`),currencyCode:'TND',...approvedPrice(100),syntheticOnly:true});
  const command=(n)=>({orderId:id(`shared-order-${n}`),paymentReferenceId,paymentRevision:id(`shared-rev-${n}`),idempotencyKey:id(`shared-key-${n}`),currencyCode:'TND',paidToDateMinor:0,amountDueMinor:100,amountMinor:100,syntheticOnly:true});
  const results=await Promise.all([c1.recordMatchedPayment(command(1)),c2.recordMatchedPayment(command(2))]);
  assert.equal(results.filter(x=>x.status==='MATCHED').length,1);
  assert.equal(results.filter(x=>x.reasonCode==='PAYMENT_REFERENCE_CONFLICT').length,1);
  const states=await Promise.all([c1.readPaymentState(id('shared-order-1')),c2.readPaymentState(id('shared-order-2'))]);
  assert.deepEqual(states.map(x=>x.paidToDateMinor).sort((a,b)=>a-b),[0,100]);
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.payment_decisions WHERE payment_reference_id=$1',[paymentReferenceId])).rows[0].n,1);
});

test('ESTIMATE_ONLY cannot match or finalize even in the synthetic financial flow', async () => {
  const voucherId=id('estimate-gate-voucher'),referenceId=id('estimate-gate-ref'),attemptKey=id('estimate-gate-key'),orderId=id('estimate-gate-order'),evidenceRef=id('estimate-gate-evidence');
  await f1.createVoucher({voucherId,balanceMinor:200});
  await f1.createEvidence({evidenceRef,amountMinor:50});
  await f1.createReference({referenceId,orderId,paymentRevision:id('estimate-gate-rev'),amountMinor:150});
  await c1.createPaymentState({orderId,paymentRevision:id('estimate-gate-rev'),currencyCode:'TND',priceStatus:'ESTIMATE_ONLY',estimatedTotalMinor:150,syntheticOnly:true});
  const reservation={referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:50,evidenceRef,syntheticOnly:true};
  const commerceCommand={orderId,paymentReferenceId:referenceId,paymentRevision:id('estimate-gate-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:150,amountMinor:150,syntheticOnly:true};
  const result=await createSyntheticPaymentFlow({fin:f1,commerce:c1}).execute({reservation,commerceCommand});
  assert.equal(result.status,'UNKNOWN');
  const decision=await c1.readPaymentDecision({paymentReferenceId:referenceId,idempotencyKey:attemptKey});
  assert.equal(decision.status,'REJECTED'); assert.equal(decision.result.reasonCode,'FINAL_PRICE_REQUIRED');
  const payment=await c1.readPaymentState(orderId); assert.equal(payment.paymentRevision,commerceCommand.paymentRevision); assert.equal(payment.paidToDateMinor,0); assert.equal(payment.amountDueMinor,150);
  const voucher=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.balance_minor),200); assert.equal(Number(voucher.reserved_minor),100);
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.payment_matches WHERE payment_reference_id=$1',[referenceId])).rows[0].n,0);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,0);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.collection_matches WHERE reference_id=$1',[referenceId])).rows[0].n,0);
});

test('authenticated legacy match lacking final approval remains reserved for review', async () => {
  const voucherId=id('legacy-price-voucher'),referenceId=id('legacy-price-ref'),attemptKey=id('legacy-price-key'),orderId=id('legacy-price-order'),revision=id('legacy-price-rev');
  await f1.createVoucher({voucherId,balanceMinor:100});
  await f1.createReference({referenceId,orderId,paymentRevision:revision,amountMinor:100});
  await f1.reservePayment({referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor:100,supplementMinor:0,syntheticOnly:true});
  const legacy={status:'MATCHED',orderId,paymentReferenceId:referenceId,paymentIdempotencyKey:attemptKey,paymentRevisionBefore:revision,paymentRevisionAfter:id('legacy-next'),currencyCode:'TND',amountMinor:100,paidToDateMinor:100,amountDueMinor:0,syntheticOnly:true,realMoneyMoved:false,accountingEntryCreated:false};
  // A pre-guard receipt is inserted by the migration-owner fixture; FIN must
  // not accept it merely because the HTTPS read authenticates its source.
  await migrationPools[0].query('INSERT INTO commerce.idempotency (key,fingerprint,result) VALUES ($1,$2,$3::jsonb)',[attemptKey,'synthetic-legacy-fixture',JSON.stringify(legacy)]);
  await migrationPools[0].query(`INSERT INTO commerce.payment_decisions (payment_reference_id,idempotency_key,order_id,revision_before,amount_minor,currency_code,request_fingerprint,result) VALUES ($1,$2,$3,$4,100,'TND',$5,$6::jsonb)`,[referenceId,attemptKey,orderId,revision,'synthetic-legacy-fixture',JSON.stringify(legacy)]);
  assert.equal((await f1.finalizePayment({referenceId,attemptKey,commerceMatch:legacy})).reasonCode,'COMMERCE_MATCH_INVALID');
  const voucher=(await pools[2].query('SELECT balance_minor,reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0];
  assert.equal(Number(voucher.balance_minor),100); assert.equal(Number(voucher.reserved_minor),100);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.synthetic_movements WHERE reference_id=$1',[referenceId])).rows[0].n,0);
});

test('approved synthetic match uses the final amount and returns approval provenance', async () => {
  const orderId=id('final-price-order'), referenceId=id('final-price-ref'), attemptKey=id('final-price-key');
  await c1.createPaymentState({orderId,paymentRevision:id('final-price-rev'),currencyCode:'TND',...approvedPrice(120),estimatedTotalMinor:100,syntheticOnly:true});
  const result=await c1.recordMatchedPayment({orderId,paymentReferenceId:referenceId,paymentRevision:id('final-price-rev'),idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:120,amountMinor:120,syntheticOnly:true});
  assert.equal(result.status,'MATCHED'); assert.equal(result.finalTotalMinor,120);
  assert.equal(result.finalSourceRef,id('synthetic-price-source')); assert.equal(result.approvedBy,id('synthetic-approver'));
  const snapshot=await c1.readPaymentState(orderId);
  assert.equal(snapshot.estimatedTotalMinor,100); assert.equal(snapshot.totalMinor,120); assert.equal(snapshot.amountDueMinor,0);
});

test('F420 redemption uniqueness is scoped to the synthetic operation', async () => {
  const voucherId = id('scope-voucher');
  const referenceId = id('scope-reference');
  await f1.createVoucher({ voucherId, balanceMinor: 10 });
  const insert = (movementId, kind, operation) => pools[2].query(
    `INSERT INTO fin_ledger.synthetic_movements
     (movement_id, reference_id, voucher_id, movement_kind, amount_minor, operation)
     VALUES ($1,$2,$3,$4,1,$5)`, [movementId, referenceId, voucherId, kind, operation]);
  const client = await pools[2].connect();
  try {
    await client.query('BEGIN');
    const sql = `INSERT INTO fin_ledger.synthetic_movements
      (movement_id,reference_id,voucher_id,movement_kind,amount_minor,operation) VALUES ($1,$2,$3,'REDEMPTION',1,'F420')`;
    await client.query(sql,[id('scope-f420-1'),referenceId,voucherId]);
    await assert.rejects(client.query(sql,[id('scope-f420-2'),referenceId,voucherId]), { code:'23505' });
    await client.query('ROLLBACK');
  } finally { client.release(); }
  await assert.rejects(insert(id('scope-not-finalized'), 'REDEMPTION', 'F420'), {code:'23514'});
  await assert.rejects(insert(id('scope-null'), 'REDEMPTION', null), { code: '23502' });
  await assert.rejects(insert(id('scope-mislabel'), 'REDEMPTION', 'F424'), { code: '23514' });
  // New sandbox scope forbids F424, without changing the earlier uniqueness index.
  await assert.rejects(insert(id('scope-other'), 'ACTIVATION', 'F424'), {code:'23514'});
  const admin=await migrationPools[1].connect();
  try {
    await admin.query('BEGIN');
    await admin.query('ALTER TABLE fin_ledger.synthetic_movements DROP CONSTRAINT synthetic_postgres_f420_only');
    const sql=`INSERT INTO fin_ledger.synthetic_movements(movement_id,reference_id,voucher_id,movement_kind,amount_minor,operation) VALUES ($1,$2,$3,'ACTIVATION',1,'F424')`;
    await admin.query(sql,[id('scope-other-1'),referenceId,voucherId]);
    await admin.query(sql,[id('scope-other-2'),referenceId,voucherId]);
  } finally { await admin.query('ROLLBACK'); admin.release(); }
});

test('synthetic FIN inbox fences, orders, deduplicates and atomically applies one terminal result', async () => {
  // Test verifiers are fixtures only; they are not a trusted production identity.
  const fixtures = {verifyBinding: async () => true, verifyPrice: async () => true, verifyFinResult: async e => e.fixtureAuthenticated === true};
  assert.throws(() => new SyntheticFinInbox(pools[0]), TypeError);
  const inbox1 = new SyntheticFinInbox(pools[0], fixtures), inbox2 = new SyntheticFinInbox(pools[1], fixtures);
  const orderId=id('inbox-order'), ref=id('inbox-reference'), attempt=id('inbox-attempt'), revision=id('inbox-revision');
  await c1.createPaymentState({orderId,paymentRevision:revision,currencyCode:'TND',...approvedPrice(1000),syntheticOnly:true});
  const binding={referenceId:ref,attemptKey:attempt,orderId,paymentRevision:revision,fence:9,intentSeq:3,amountMinor:400,currencyCode:'TND',syntheticOnly:true};
  assert.equal((await inbox1.bindAttempt(binding)).status,'BOUND');
  assert.equal((await c1.readPaymentState(orderId)).paymentRevision,revision);
  const event={referenceId:ref,attemptKey:attempt,orderId,fence:9,intentSeq:3,amountMinor:400,currencyCode:'TND',syntheticOnly:true,resultVersion:1,status:'SUCCEEDED',fixtureAuthenticated:true};
  assert.equal((await inbox1.applyResult({...event,fixtureAuthenticated:false})).reasonCode,'FIN_RESULT_UNVERIFIED');
  assert.equal((await inbox1.applyResult({...event,attemptKey:id('wrong-attempt')})).reasonCode,'FIN_RESULT_BINDING_MISMATCH');
  assert.equal((await inbox1.applyResult({...event,fence:8})).reasonCode,'FIN_RESULT_BINDING_MISMATCH');
  assert.equal((await inbox1.applyResult({...event,resultVersion:2})).reasonCode,'FIN_RESULT_VERSION_GAP');
  assert.equal((await c1.readPaymentState(orderId)).paymentRevision,revision);
  const [one,two]=await Promise.all([inbox1.applyResult(event),inbox2.applyResult(event)]);
  assert.equal(one.status,'APPLIED'); assert.deepEqual(two,one);
  assert.equal(one.paidToDateMinor,400); assert.equal(one.amountDueMinor,600); assert.notEqual(one.paymentRevision,revision);
  assert.equal((await inbox1.applyResult({...event,status:'NO_EFFECT'})).reasonCode,'FIN_RESULT_VERSION_CONFLICT');
  assert.equal((await inbox1.applyResult({...event,resultVersion:2})).reasonCode,'FIN_RESULT_ALREADY_TERMINAL');
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.synthetic_fin_inbox WHERE reference_id=$1',[ref])).rows[0].n,1);
});

test('synthetic FIN no-effect updates revision once; a failed inbox insert rolls everything back', async () => {
  const fixtures={verifyBinding: async () => true,verifyPrice: async () => true,verifyFinResult: async () => true};
  const inbox=new SyntheticFinInbox(pools[0],fixtures);
  const orderId=id('inbox-rollback-order'),ref=id('inbox-rollback-ref'),attempt=id('inbox-rollback-attempt'),revision=id('inbox-rollback-revision');
  await c1.createPaymentState({orderId,paymentRevision:revision,currencyCode:'TND',...approvedPrice(700),syntheticOnly:true});
  const binding={referenceId:ref,attemptKey:attempt,orderId,paymentRevision:revision,fence:1,intentSeq:1,amountMinor:300,currencyCode:'TND',syntheticOnly:true};
  const denied=new SyntheticFinInbox(pools[0],{...fixtures,verifyPrice:async () => false});
  assert.equal((await denied.bindAttempt(binding)).reasonCode,'BINDING_OR_PRICE_UNVERIFIED');
  assert.equal((await inbox.bindAttempt(binding)).status,'BOUND');
  const event={referenceId:ref,attemptKey:attempt,orderId,fence:1,intentSeq:1,amountMinor:300,currencyCode:'TND',syntheticOnly:true,resultVersion:1,status:'NO_EFFECT'};
  await migrationPools[0].query("CREATE FUNCTION commerce.test_inbox_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected inbox failure'; END $$");
  await migrationPools[0].query('CREATE TRIGGER test_inbox_failure BEFORE INSERT ON commerce.synthetic_fin_inbox FOR EACH ROW EXECUTE FUNCTION commerce.test_inbox_failure()');
  try { await assert.rejects(inbox.applyResult(event), /injected inbox failure/); }
  finally { await migrationPools[0].query('DROP TRIGGER test_inbox_failure ON commerce.synthetic_fin_inbox'); await migrationPools[0].query('DROP FUNCTION commerce.test_inbox_failure()'); }
  const before=await c1.readPaymentState(orderId);
  assert.equal(before.paymentRevision,revision); assert.equal(before.paidToDateMinor,0);
  const result=await inbox.applyResult(event);
  assert.equal(result.status,'APPLIED'); assert.notEqual(result.paymentRevision,revision);
  assert.equal(result.paidToDateMinor,0); assert.equal(result.amountDueMinor,700);
  assert.deepEqual(await inbox.applyResult(event),result);
});

test('synthetic FIN terminal release is atomic, fenced, durable and replayable to Commerce inbox', async () => {
  let decisionStatus='UNKNOWN';
  // Local test fixture, not an identity or an authorized production policy.
  const authority={decideNoEffect:async input => ({...input,status:decisionStatus})};
  const fin=new PostgresFinLedgerStore(pools[2],{finAuthority:authority});
  const inbox=new SyntheticFinInbox(pools[0],{verifyBinding:async () => true,verifyPrice:async () => true,verifyFinResult:async () => true});
  const orderId=id('terminal-order'), ref=id('terminal-ref'), attempt=id('terminal-attempt'), voucherId=id('terminal-voucher'), evidenceRef=id('terminal-evidence'), revision=id('terminal-revision');
  await c1.createPaymentState({orderId,paymentRevision:revision,currencyCode:'TND',...approvedPrice(700),syntheticOnly:true});
  await fin.createVoucher({voucherId,balanceMinor:500}); await fin.createEvidence({evidenceRef,amountMinor:300});
  await fin.createReference({referenceId:ref,orderId,paymentRevision:revision,amountMinor:700});
  const reservation={referenceId:ref,idempotencyKey:attempt,voucherId,voucherMinor:400,supplementMinor:300,evidenceRef,syntheticOnly:true};
  const held = await fin.reservePayment(reservation);
  assert.equal(held.status,'RESERVED');
  const binding={referenceId:ref,attemptKey:attempt,orderId,paymentRevision:revision,fence:held.fence,intentSeq:held.intentSeq,amountMinor:700,currencyCode:'TND',syntheticOnly:true};
  assert.equal((await inbox.bindAttempt(binding)).status,'BOUND');
  assert.equal((await fin.releaseAfterConfirmedFailure({referenceId:ref,attemptKey:attempt})).status,'UNKNOWN');
  assert.equal(Number((await pools[2].query('SELECT reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0].reserved_minor),400);
  decisionStatus='NO_EFFECT';
  await migrationPools[1].query("CREATE FUNCTION fin_ledger.test_terminal_outbox_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected outbox failure'; END $$");
  await migrationPools[1].query('CREATE TRIGGER test_terminal_outbox_failure BEFORE INSERT ON fin_ledger.synthetic_terminal_outbox FOR EACH ROW EXECUTE FUNCTION fin_ledger.test_terminal_outbox_failure()');
  try { await assert.rejects(fin.releaseAfterConfirmedFailure({referenceId:ref,attemptKey:attempt}),/injected outbox failure/); }
  finally { await migrationPools[1].query('DROP TRIGGER test_terminal_outbox_failure ON fin_ledger.synthetic_terminal_outbox'); await migrationPools[1].query('DROP FUNCTION fin_ledger.test_terminal_outbox_failure()'); }
  assert.equal(Number((await pools[2].query('SELECT reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0].reserved_minor),400);
  assert.equal((await fin.readReservedAttempt({referenceId:ref,attemptKey:attempt})).reservationState,'RESERVED');
  const [a,b]=await Promise.all([fin.releaseAfterConfirmedFailure({referenceId:ref,attemptKey:attempt}),fin.releaseAfterConfirmedFailure({referenceId:ref,attemptKey:attempt})]);
  assert.equal(a.status,'RELEASED'); assert.deepEqual(a,b); assert.deepEqual(await fin.reservePayment(reservation),a);
  assert.equal(Number((await pools[2].query('SELECT reserved_minor FROM fin_ledger.vouchers WHERE voucher_id=$1',[voucherId])).rows[0].reserved_minor),0);
  assert.equal((await fin.releaseAfterConfirmedFailure({referenceId:ref,attemptKey:id('wrong-terminal-attempt')})).reasonCode,'RESERVATION_NOT_FOUND');
  const outbox=await pools[2].query('SELECT payload FROM fin_ledger.synthetic_terminal_outbox WHERE reference_id=$1',[ref]);
  assert.equal(outbox.rowCount,1);
  const applied=await inbox.applyResult(outbox.rows[0].payload);
  assert.equal(applied.status,'APPLIED'); assert.equal(applied.paidToDateMinor,0); assert.equal(applied.amountDueMinor,700);
  assert.notEqual(applied.paymentRevision,revision); assert.deepEqual(await inbox.applyResult(outbox.rows[0].payload),applied);
  // Evidence becomes reusable only after the same FIN attempt is terminal no-effect.
  const nextRef=id('terminal-next-ref'), nextAttempt=id('terminal-next-attempt');
  await fin.createReference({referenceId:nextRef,orderId:id('terminal-next-order'),paymentRevision:id('terminal-next-revision'),amountMinor:400});
  const next=await fin.reservePayment({referenceId:nextRef,idempotencyKey:nextAttempt,voucherId,voucherMinor:100,supplementMinor:300,evidenceRef,syntheticOnly:true});
  assert.equal(next.status,'RESERVED');
});

// The HTTPS sentinel checks dispatch only; it does not assert a network failure.
test('release without FIN authority never calls configured Commerce client', async () => {
  let calls=0;
  const original=https.request;
  https.request=function(...args) { calls++; return original.apply(this,args); };
  try {
    const store=new PostgresFinLedgerStore(pools[2],{commerceClient});
    const result=await store.releaseAfterConfirmedFailure({referenceId:id('sentinel-ref'),attemptKey:id('sentinel-attempt')});
    assert.equal(result.status,'UNKNOWN'); assert.equal(calls,0);
  } finally { https.request=original; }
});

test('Commerce records only a receipt and leaves payment unchanged until FIN inbox applies a result', async () => {
  const orderId=id('receipt-order'), revision=id('receipt-revision');
  await c1.createPaymentState({orderId,paymentRevision:revision,currencyCode:'TND',...approvedPrice(500),syntheticOnly:true});
  const command={orderId,paymentReferenceId:id('receipt-reference'),paymentRevision:revision,idempotencyKey:id('receipt-key'),currencyCode:'TND',paidToDateMinor:0,amountDueMinor:500,amountMinor:200,syntheticOnly:true};
  const receipt=await c1.recordMatchedPayment(command);
  assert.equal(receipt.status,'RECEIPT'); assert.deepEqual(await c2.recordMatchedPayment(command),receipt);
  const state=await c1.readPaymentState(orderId);
  assert.equal(state.paymentRevision,revision); assert.equal(state.paidToDateMinor,0); assert.equal(state.amountDueMinor,500);
  assert.equal((await pools[0].query('SELECT count(*)::int n FROM commerce.payment_matches WHERE payment_reference_id=$1',[command.paymentReferenceId])).rows[0].n,0);
  assert.equal((await c2.recordMatchedPayment({...command,paymentReferenceId:id('other-receipt'),idempotencyKey:id('other-receipt-key')})).status,'REJECTED');
});

test('F107 cannot be committed without the matching finalized reservation', async () => {
  const referenceId=id('unfinal-f107-ref'), voucherId=id('unfinal-f107-voucher'), evidenceRef=id('unfinal-f107-evidence');
  await f1.createVoucher({voucherId,balanceMinor:50}); await f1.createEvidence({evidenceRef,amountMinor:50});
  await f1.createReference({referenceId,orderId:id('unfinal-f107-order'),paymentRevision:id('unfinal-f107-revision'),amountMinor:100});
  await f1.reservePayment({referenceId,voucherId,evidenceRef,idempotencyKey:id('unfinal-f107-attempt'),voucherMinor:50,supplementMinor:50,syntheticOnly:true});
  await assert.rejects(pools[2].query('INSERT INTO fin_ledger.collection_matches(reference_id,evidence_ref,amount_minor) VALUES($1,$2,50)',[referenceId,evidenceRef]), {code:'23514'});
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.collection_matches WHERE reference_id=$1',[referenceId])).rows[0].n,0);
});

test('FIN allocates fence once inside reservation idempotency; rollback and process death are safe', async () => {
  // Fixture is deliberately unable to approve any terminal decision.
  const authority={decideNoEffect:async () => ({status:'UNKNOWN'})};
  const one=new PostgresFinLedgerStore(pools[2],{finAuthority:authority});
  const two=new PostgresFinLedgerStore(pools[3],{finAuthority:authority});
  const voucherId=id('fence-voucher'),referenceId=id('fence-ref'),attemptKey=id('fence-attempt');
  await one.createVoucher({voucherId,balanceMinor:500});
  await one.createReference({referenceId,orderId:id('fence-order'),paymentRevision:id('fence-revision'),amountMinor:100});
  const input={referenceId,idempotencyKey:attemptKey,voucherId,voucherMinor:100,supplementMinor:0,syntheticOnly:true};
  await migrationPools[1].query("CREATE FUNCTION fin_ledger.test_fence_insert_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected reservation failure'; END $$");
  await migrationPools[1].query('CREATE TRIGGER test_fence_insert_failure BEFORE INSERT ON fin_ledger.payment_reservations FOR EACH ROW EXECUTE FUNCTION fin_ledger.test_fence_insert_failure()');
  try { await assert.rejects(one.reservePayment(input),/injected reservation failure/); }
  finally { await migrationPools[1].query('DROP TRIGGER test_fence_insert_failure ON fin_ledger.payment_reservations'); await migrationPools[1].query('DROP FUNCTION fin_ledger.test_fence_insert_failure()'); }
  let ref=(await pools[2].query('SELECT status,fence_counter,intent_counter FROM fin_ledger.payment_references WHERE reference_id=$1',[referenceId])).rows[0];
  assert.equal(ref.status,'OPEN'); assert.equal(Number(ref.fence_counter),0); assert.equal(Number(ref.intent_counter),0);
  assert.equal((await pools[2].query('SELECT count(*)::int n FROM fin_ledger.idempotency WHERE key=$1',[attemptKey])).rows[0].n,0);
  const [a,b]=await Promise.all([one.reservePayment(input),two.reservePayment(input)]);
  assert.equal(a.status,'RESERVED'); assert.deepEqual(a,b); assert.equal(a.fence,1); assert.equal(a.intentSeq,1);
  assert.deepEqual(await two.reservePayment(input),a);
  assert.equal((await one.reservePayment({...input,voucherMinor:99})).reasonCode,'IDEMPOTENCY_PAYLOAD_CONFLICT');
  ref=(await pools[2].query('SELECT fence_counter,intent_counter FROM fin_ledger.payment_references WHERE reference_id=$1',[referenceId])).rows[0];
  assert.equal(Number(ref.fence_counter),1); assert.equal(Number(ref.intent_counter),1);
  const stored=(await pools[2].query('SELECT fence,intent_seq FROM fin_ledger.payment_reservations WHERE reference_id=$1',[referenceId])).rows[0];
  assert.equal(Number(stored.fence),a.fence); assert.equal(Number(stored.intent_seq),a.intentSeq);
  const crashRef=id('fence-crash-ref'), crashKey=id('fence-crash-key');
  await one.createReference({referenceId:crashRef,orderId:id('fence-crash-order'),paymentRevision:id('fence-crash-rev'),amountMinor:100});
  const crashInput={...input,referenceId:crashRef,idempotencyKey:crashKey};
  await crashAfterCommit('./worker-fenced-fin.mjs',{input:crashInput,crashAfterCommit:true});
  const replay=await runIsolatedWorker('./worker-fenced-fin.mjs',{input:crashInput});
  assert.equal(replay.status,'RESERVED'); assert.equal(replay.fence,1); assert.equal(replay.intentSeq,1);
  assert.deepEqual(await one.reservePayment(crashInput),replay);
  const crashCounters=(await pools[2].query('SELECT fence_counter,intent_counter FROM fin_ledger.payment_references WHERE reference_id=$1',[crashRef])).rows[0];
  assert.equal(Number(crashCounters.fence_counter),1); assert.equal(Number(crashCounters.intent_counter),1);
});
