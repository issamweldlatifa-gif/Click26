// Receipt -> FIN decision -> signed outbox -> mTLS delivery -> Commerce inbox.
// Needs migrated databases with runtime grants, and the serial runner in package.json.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createPool } from '../../packages/pg-store/index.mjs';
import { PostgresCommerceStore } from '../../services/commerce-orders/src/postgres-store.mjs';
import { SyntheticFinInbox } from '../../services/commerce-orders/src/synthetic-fin-inbox.mjs';
import { createCommerceDecisionServer } from '../../services/commerce-orders/src/decision-https.mjs';
import { PostgresFinLedgerStore } from '../../services/fin-ledger/src/postgres-store.mjs';
import { TerminalOutbox, createFinResultDeliveryWorker } from '../../services/fin-ledger/src/terminal-outbox.mjs';
import { createCommerceDecisionClient, createSyntheticFinRuntime } from '../../services/fin-ledger/src/commerce-decision-client.mjs';
import { createSyntheticPaymentFlow } from '../../services/fin-ledger/src/synthetic-payment-flow.mjs';
import { createTestCertificates } from './tls-fixture.mjs';
import { createSignedFixture, priceVerifierFromEnv } from './signed-fixture.mjs';

for (const name of ['COMMERCE_DATABASE_URL','FIN_LEDGER_DATABASE_URL','COMMERCE_MIGRATION_DATABASE_URL','FIN_LEDGER_MIGRATION_DATABASE_URL'])
  if (!process.env[name]) throw new Error(`${name} is required; use disposable test databases`);
const commercePools=[0,1].map(() => createPool(process.env.COMMERCE_DATABASE_URL)), finPools=[0,1].map(() => createPool(process.env.FIN_LEDGER_DATABASE_URL));
const finAdmin=createPool(process.env.FIN_LEDGER_MIGRATION_DATABASE_URL);
const {approvedPrice,withPrice,signPrice,priceVerifier,resultSigner,finResultVerifier,foreignResultSigner,foreignPriceKey}=createSignedFixture();
const commerce=new PostgresCommerceStore(commercePools[0],{priceVerifier});
const inboxes=commercePools.map(pool => new SyntheticFinInbox(pool,{finResultVerifier,priceVerifier}));
const outbox=new TerminalOutbox(finPools[0]);
const prefix=`flow-${randomUUID()}`, id=suffix => `${prefix}-${suffix}`;
let tls,server,client,fin,flow;

const serverFor=(options={}) => createCommerceDecisionServer({store:commerce,inbox:inboxes[0],key:tls.read('commerce.key'),cert:tls.read('commerce.crt'),ca:tls.read('ca.crt'),expectedClientCertificate:tls.read('fin.crt'),...options});
const clientFor=(port,name='fin') => createCommerceDecisionClient({url:`https://127.0.0.1:${port}/`,key:tls.read(`${name}.key`),cert:tls.read(`${name}.crt`),ca:tls.read('ca.crt'),timeoutMs:2000});
async function listen(instance,port=0) { await new Promise((resolve,reject) => {instance.once('error',reject);instance.listen(port,'127.0.0.1',resolve);}); return instance.address().port; }
const close=(instance) => new Promise(resolve => {instance.close(resolve);instance.closeAllConnections();});
const deliverer=(overrides={}) => createFinResultDeliveryWorker({outbox,commerceClient:client,owner:id(`worker-${randomUUID()}`),leaseMs:5000,baseDelayMs:1,maxDelayMs:5,...overrides});
// FIN's no-effect decision comes from a separate composition, never from the flow.
const finDeciding=(status,pool=finPools[0]) => new PostgresFinLedgerStore(pool,{commerceClient:client,resultSigner,priceVerifier,finAuthority:{decideNoEffect:async input => ({...input,status})}});

before(async () => {
  // Events left by an earlier run belong to it; keep them out of these assertions.
  await finAdmin.query("UPDATE fin_ledger.synthetic_outbox_deliveries SET state='BLOCKED',settled_at=now(),lease_owner=NULL,lease_expires_at=NULL,last_error='earlier test run' WHERE state='PENDING'");
  tls=createTestCertificates(); server=serverFor();
  const port=await listen(server);
  Object.assign(process.env,{C26_TEST_COMMERCE_URL:`https://127.0.0.1:${port}/`,C26_TEST_CA:tls.file('ca.crt'),C26_TEST_FIN_KEY:tls.file('fin.key'),C26_TEST_FIN_CERT:tls.file('fin.crt')});
  client=clientFor(port);
  fin=createSyntheticFinRuntime({pool:finPools[0],commerceClient:client,resultSigner,priceVerifier});
  flow=createSyntheticPaymentFlow({fin,commerce});
});
after(async () => { if (server) await close(server); await Promise.all([...commercePools,...finPools,finAdmin].map(pool => pool.end())); tls?.cleanup(); });

async function payment(name,{total=1000,voucherMinor=300,supplementMinor=100,order=true,orderId=id(`${name}-order`),revision=id(`${name}-rev`)}={}) {
  const referenceId=id(`${name}-ref`),attemptKey=id(`${name}-key`),voucherId=id(`${name}-voucher`),evidenceRef=supplementMinor ? id(`${name}-evidence`) : undefined;
  const amountMinor=voucherMinor+supplementMinor;
  if (order) await commerce.createPaymentState({orderId,paymentRevision:revision,currencyCode:'TND',...approvedPrice(orderId,total),syntheticOnly:true});
  await fin.createVoucher({voucherId,balanceMinor:500});
  if (evidenceRef) await fin.createEvidence({evidenceRef,amountMinor:supplementMinor});
  await fin.createReference(withPrice({referenceId,orderId,paymentRevision:revision,amountMinor,orderTotal:total}));
  return {orderId,revision,referenceId,attemptKey,voucherId,total,amountMinor,voucherMinor,ids:{referenceId,attemptKey},
    reservation:{referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor,supplementMinor,...(evidenceRef ? {evidenceRef} : {}),syntheticOnly:true},
    commerceCommand:{orderId,paymentReferenceId:referenceId,paymentRevision:revision,idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:total,amountMinor,syntheticOnly:true}};
}
async function snapshot(p) {
  const f=(await finPools[1].query(`SELECT r.status,r.fence_counter::int fence,p.state,v.balance_minor::int balance,v.reserved_minor::int reserved,
    (SELECT count(*)::int FROM fin_ledger.synthetic_movements WHERE reference_id=$1) movements,(SELECT count(*)::int FROM fin_ledger.collection_matches WHERE reference_id=$1) collections,
    (SELECT count(*)::int FROM fin_ledger.synthetic_terminal_outbox WHERE reference_id=$1) events,(SELECT state FROM fin_ledger.synthetic_outbox_deliveries WHERE reference_id=$1) delivery
    FROM fin_ledger.payment_references r LEFT JOIN fin_ledger.payment_reservations p USING(reference_id) JOIN fin_ledger.vouchers v ON v.voucher_id=$2 WHERE r.reference_id=$1`,[p.referenceId,p.voucherId])).rows[0];
  const c=await commerce.readPaymentState(p.orderId);
  return {...f,paid:c?.paidToDateMinor,due:c?.amountDueMinor,revisionChanged:c && c.paymentRevision !== p.revision,
    applied:(await commercePools[1].query('SELECT count(*)::int n FROM commerce.synthetic_fin_inbox WHERE reference_id=$1',[p.referenceId])).rows[0].n};
}
const HELD={status:'RESERVED',state:'RESERVED',fence:1,balance:500,reserved:300,movements:0,collections:0,events:0,delivery:null};
const PAID={status:'MATCHED',state:'FINALIZED',fence:1,balance:200,reserved:0,movements:1,collections:1,events:1,delivery:'DELIVERED',paid:400,due:600,revisionChanged:true,applied:1};
const FREED={status:'RELEASED',state:'RELEASED',fence:1,balance:500,reserved:0,movements:0,collections:0,events:1,delivery:'DELIVERED',paid:0,due:1000,revisionChanged:true,applied:1};
const UNPAID={paid:0,due:1000,revisionChanged:false,applied:0};
const envelopeOf=async (referenceId) => { const r=(await finPools[0].query('SELECT payload,key_id,signature FROM fin_ledger.synthetic_terminal_outbox WHERE reference_id=$1',[referenceId])).rows[0]; return {keyId:r.key_id,event:r.payload,signature:r.signature}; };
async function deliverUntil(p,worker=deliverer()) {
  const deadline=Date.now()+10000;
  while (Date.now() < deadline) {
    const row=(await finPools[1].query('SELECT state FROM fin_ledger.synthetic_outbox_deliveries WHERE reference_id=$1',[p.referenceId])).rows[0];
    if (row.state !== 'PENDING') return row.state;
    if (!await worker.runOnce()) await sleep(10);
  }
  throw new Error('delivery did not settle');
}

test('success: Commerce is paid only by FIN signed result delivered over mTLS, once', async () => {
  const p=await payment('success');
  const done=await flow.execute(p);
  assert.equal(done.status,'FINALIZED');
  assert.deepEqual(await snapshot(p),{...PAID,...UNPAID,delivery:'PENDING'});
  assert.equal((await client.readCommerceDecision(p.ids)).finResult,null);
  assert.deepEqual(await deliverer().runOnce(),{outcome:'DELIVERED',referenceId:p.referenceId,resultVersion:1});
  assert.deepEqual(await snapshot(p),PAID);
  assert.equal((await client.readCommerceDecision(p.ids)).finResult.finStatus,'SUCCEEDED');
  assert.equal(await deliverer().runOnce(),null);
  // Replays from any side change nothing.
  assert.deepEqual(await flow.reconcile(p),done);
  assert.equal((await inboxes[1].applyResult(await envelopeOf(p.referenceId))).status,'APPLIED');
  assert.deepEqual(await snapshot(p),PAID);
});

for (const status of ['NO_EFFECT','CANCELLED_NO_EFFECT']) test(`${status}: the hold is released only by FIN's decision, then Commerce is closed`, async () => {
  const p=await payment(`free-${status}`);
  assert.equal((await fin.reservePayment(p.reservation)).status,'RESERVED');
  assert.equal((await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1})).status,'RECEIPT');
  // No authority, an undecided one, and a decision for another fence all hold.
  assert.equal((await fin.releaseAfterConfirmedFailure(p.ids)).status,'UNKNOWN');
  assert.equal((await finDeciding('UNKNOWN').releaseAfterConfirmedFailure(p.ids)).status,'UNKNOWN');
  const wrongFence=new PostgresFinLedgerStore(finPools[0],{resultSigner,finAuthority:{decideNoEffect:async x => ({...x,fence:2,status})}});
  assert.equal((await wrongFence.releaseAfterConfirmedFailure(p.ids)).status,'UNKNOWN');
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  assert.equal((await finDeciding(status).releaseAfterConfirmedFailure(p.ids)).finStatus,status);
  assert.equal(await deliverUntil(p),'DELIVERED');
  assert.deepEqual(await snapshot(p),FREED);
  assert.equal((await flow.reconcile(p)).status,'RELEASED');
  assert.equal((await fin.finalizePayment({...p.ids,commerceReceipt:(await client.readCommerceDecision(p.ids)).result})).reasonCode,'RESERVATION_NOT_PENDING');
});

async function crash(message) {
  const worker=fork(fileURLToPath(new URL('./worker-crash.mjs',import.meta.url)),[],{stdio:['ignore','ignore','inherit','ipc']});
  const replies=[]; worker.on('message',m => { if (m.ready) worker.send(message); else replies.push(m); });
  const signal=await new Promise((resolve,reject) => {worker.once('exit',(_,s) => resolve(s));worker.once('error',reject);});
  assert.equal(signal,'SIGKILL',`${message.step} did not reach its crash point: ${JSON.stringify(replies)}`);
}

const crashPoints=['reserve','receipt','finalize','claim','apply','settle'].flatMap(step => ['before','after'].map(at => ({step,at})));
for (const terminal of ['SUCCEEDED','NO_EFFECT']) for (const {step,at} of crashPoints) {
  const action=step === 'finalize' && terminal === 'NO_EFFECT' ? 'release' : step;
  test(`process death ${at} the ${action} commit recovers to one ${terminal} effect`, async () => {
    const p=await payment(`crash-${terminal}-${step}-${at}`), order=['reserve','receipt','finalize','claim','apply','settle'], reach=order.indexOf(step);
    const command={...p.commerceCommand,fence:1,intentSeq:1};
    const run={
      reserve:async () => assert.equal((await fin.reservePayment(p.reservation)).status,'RESERVED'),
      receipt:async () => assert.equal((await commerce.recordMatchedPayment(command)).status,'RECEIPT'),
      finalize:async () => assert.match((terminal === 'SUCCEEDED' ? await fin.finalizePayment({...p.ids,commerceReceipt:await commerce.recordMatchedPayment(command)})
        : await finDeciding(terminal).releaseAfterConfirmedFailure(p.ids)).status,/^(FINALIZED|RELEASED)$/),
    };
    for (const name of order.slice(0,Math.min(reach,3))) await run[name]();
    const input={reserve:p.reservation,receipt:command,finalize:terminal === 'SUCCEEDED' ? {...p.ids,commerceReceipt:reach === 2 ? await commerce.recordMatchedPayment(command) : null} : p.ids,
      apply:reach === 4 ? await envelopeOf(p.referenceId) : null}[step];
    await crash({step:action,at,input,decision:terminal});
    // The interrupted commit is all or nothing.
    const mid=await snapshot(p);
    if (step === 'finalize') assert.deepEqual(mid,{...(at === 'before' ? HELD : {...(terminal === 'SUCCEEDED' ? PAID : FREED),delivery:'PENDING'}),...UNPAID});
    if (step === 'apply') assert.equal(mid.applied,at === 'before' ? 0 : 1);
    // Commerce has already applied the result in both settle cases.
    if (step === 'settle') { assert.equal(mid.applied,1); assert.equal(mid.delivery,at === 'before' ? 'PENDING' : 'DELIVERED'); }
    for (const name of order.slice(Math.min(reach,3),3)) await run[name]();
    assert.equal(await deliverUntil(p),'DELIVERED');
    assert.deepEqual(await snapshot(p),terminal === 'SUCCEEDED' ? PAID : FREED);
  });
}

test('a failed outbox write rolls back the whole FIN success decision', async () => {
  const p=await payment('outbox-failure');
  await finAdmin.query("CREATE FUNCTION fin_ledger.test_success_outbox_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected outbox failure'; END $$");
  await finAdmin.query('CREATE TRIGGER test_success_outbox_failure BEFORE INSERT ON fin_ledger.synthetic_outbox_deliveries FOR EACH ROW EXECUTE FUNCTION fin_ledger.test_success_outbox_failure()');
  try { assert.equal((await flow.execute(p)).reasonCode,'FIN_FINALIZE_UNKNOWN'); }
  finally { await finAdmin.query('DROP TRIGGER test_success_outbox_failure ON fin_ledger.synthetic_outbox_deliveries'); await finAdmin.query('DROP FUNCTION fin_ledger.test_success_outbox_failure()'); }
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  assert.equal((await flow.reconcile(p)).status,'FINALIZED');
  assert.equal(await deliverUntil(p),'DELIVERED'); assert.deepEqual(await snapshot(p),PAID);
});

test('the database refuses a terminal reservation without its event', async () => {
  const p=await payment('no-event'); await fin.reservePayment(p.reservation);
  await assert.rejects(finPools[0].query(`UPDATE fin_ledger.payment_reservations SET state='FINALIZED',commerce_fingerprint='x',commerce_match='{}',finalized_result='{}' WHERE reference_id=$1`,[p.referenceId]),{code:'23514'});
  await assert.rejects(finPools[0].query(`UPDATE fin_ledger.payment_reservations SET state='RELEASED',release_decision='{}',release_result='{}' WHERE reference_id=$1`,[p.referenceId]),{code:'23514'});
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
});

test('racing finalize and release yield one decision and one event', async () => {
  for (let n=0;n<8;n++) {
    const p=await payment(`race-${n}`); await fin.reservePayment(p.reservation);
    const receipt=await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1});
    const calls=[() => fin.finalizePayment({...p.ids,commerceReceipt:receipt}),() => finDeciding('NO_EFFECT',finPools[1]).releaseAfterConfirmedFailure(p.ids),() => fin.reservePayment(p.reservation)];
    const results=await Promise.all((n % 2 ? calls : calls.reverse()).map(call => call()));
    const won=new Set(results.map(r => r.status).filter(s => s === 'FINALIZED' || s === 'RELEASED'));
    assert.equal(won.size,1);
    assert.equal(await deliverUntil(p),'DELIVERED');
    assert.deepEqual(await snapshot(p),won.has('FINALIZED') ? PAID : FREED);
  }
});

test('concurrent workers deliver each event once', async () => {
  const items=[]; for (let n=0;n<6;n++) { const p=await payment(`parallel-${n}`); assert.equal((await flow.execute(p)).status,'FINALIZED'); items.push(p); }
  const workers=[0,1,2].map(n => deliverer({outbox:new TerminalOutbox(finPools[n % 2]),owner:id(`parallel-worker-${n}`)}));
  const reports=(await Promise.all(workers.map(async worker => { const seen=[]; for (let r;(r=await worker.runOnce());) seen.push(r); return seen; }))).flat();
  assert.deepEqual(reports.map(r => r.referenceId).sort(),items.map(p => p.referenceId).sort());
  assert.ok(reports.every(r => r.outcome === 'DELIVERED'));
  for (const p of items) assert.deepEqual(await snapshot(p),PAID);
});

test('a worker that lost its lease cannot settle over its successor', async () => {
  const p=await payment('lease'); await flow.execute(p);
  const stale=await outbox.claim({owner:id('slow'),leaseMs:60});
  assert.equal(stale.referenceId,p.referenceId);
  assert.equal(await outbox.claim({owner:id('early'),leaseMs:60}),null);
  await sleep(90);
  const current=await outbox.claim({owner:id('successor'),leaseMs:5000});
  assert.equal(current.leaseToken,stale.leaseToken+1); assert.equal(current.attempts,2);
  assert.equal(await outbox.markBlocked(stale,'LATE'),false); assert.equal(await outbox.markDelivered(stale,{}),false); assert.equal(await outbox.scheduleRetry(stale,1,'LATE'),false);
  assert.equal(await outbox.markDelivered(current,await inboxes[0].applyResult(current.envelope)),true);
  assert.deepEqual(await snapshot(p),PAID);
});

test('events of one order stay in order, and the inbox also survives reordering', async () => {
  const first=await payment('order-1'); await flow.execute(first);
  // Commerce refuses a second payment while the first result is undelivered.
  const second=await payment('order-2',{order:false,orderId:first.orderId,revision:first.revision});
  assert.equal((await flow.execute(second)).status,'UNKNOWN');
  assert.equal((await commerce.readPaymentDecision({paymentReferenceId:second.referenceId,idempotencyKey:second.attemptKey})).result.reasonCode,'PAYMENT_REVISION_PENDING');
  await finDeciding('NO_EFFECT').releaseAfterConfirmedFailure(second.ids);
  const lease=await outbox.claim({owner:id('order-worker'),leaseMs:5000});
  assert.equal(lease.referenceId,first.referenceId);
  assert.equal(await outbox.claim({owner:id('order-worker-2'),leaseMs:5000}),null);
  // Direct out-of-order delivery is harmless: the second has no effect to apply.
  const envelope=await envelopeOf(second.referenceId), early=await inboxes[0].applyResult(envelope);
  assert.equal(early.effect,'NONE'); assert.equal(early.receiptRecorded,false);
  assert.equal((await snapshot(first)).paid,0);
  assert.equal(await outbox.scheduleRetry(lease,1,'test'),true);
  assert.equal(await deliverUntil(first),'DELIVERED'); assert.equal(await deliverUntil(second),'DELIVERED');
  assert.deepEqual(await inboxes[0].applyResult(envelope),early);
  assert.deepEqual(await snapshot(first),PAID);
  // The applied revision opens the next payment of the same order.
  const state=await commerce.readPaymentState(first.orderId);
  const third=await payment('order-3',{order:false,orderId:first.orderId,revision:state.paymentRevision});
  Object.assign(third.commerceCommand,{paidToDateMinor:400,amountDueMinor:600});
  assert.equal((await flow.execute(third)).status,'FINALIZED'); assert.equal(await deliverUntil(third),'DELIVERED');
  assert.equal((await commerce.readPaymentState(first.orderId)).paidToDateMinor,800);
});

test('a no-effect result closes the reference before a delayed Commerce request', async () => {
  const p=await payment('late'); await fin.reservePayment(p.reservation);
  await finDeciding('CANCELLED_NO_EFFECT').releaseAfterConfirmedFailure(p.ids);
  assert.equal(await deliverUntil(p),'DELIVERED');
  assert.equal((await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1})).status,'REJECTED');
  const decision=await client.readCommerceDecision(p.ids);
  assert.equal(decision.status,'REJECTED'); assert.equal(decision.result.reasonCode,'FIN_ALREADY_TERMINAL');
  assert.deepEqual(await snapshot(p),{...FREED,revisionChanged:false,applied:0});
  // The same race without a fixed winner: a receipt is never left open.
  for (let n=0;n<10;n++) {
    const q=await payment(`late-race-${n}`); await fin.reservePayment(q.reservation); await finDeciding('NO_EFFECT').releaseAfterConfirmedFailure(q.ids);
    const envelope=await envelopeOf(q.referenceId), command={...q.commerceCommand,fence:1,intentSeq:1};
    const [,applied]=await Promise.all([commerce.recordMatchedPayment(command),inboxes[1].applyResult(envelope)]);
    assert.equal(applied.status,'APPLIED');
    assert.equal((await commercePools[0].query('SELECT count(*)::int n FROM commerce.synthetic_fin_attempts WHERE reference_id=$1 AND NOT terminal',[q.referenceId])).rows[0].n,0);
    assert.equal((await commerce.readPaymentState(q.orderId)).paidToDateMinor,0);
    assert.equal(await deliverUntil(q),'DELIVERED');
  }
});

test('Commerce outage and refused identity are retried; the FIN decision never changes', async () => {
  const p=await payment('outage'); await flow.execute(p);
  const down=serverFor(), port=await listen(down); await close(down);
  assert.equal((await deliverer({commerceClient:clientFor(port)}).runOnce()).outcome,'RETRY');
  await sleep(10);
  assert.equal((await deliverer({commerceClient:clientFor(server.address().port,'other')}).runOnce()).outcome,'RETRY');
  assert.deepEqual(await snapshot(p),{...PAID,...UNPAID,delivery:'PENDING'});
  const row=(await finPools[0].query('SELECT attempts,last_error,lease_owner FROM fin_ledger.synthetic_outbox_deliveries WHERE reference_id=$1',[p.referenceId])).rows[0];
  assert.equal(row.attempts,2); assert.match(row.last_error,/403/); assert.equal(row.lease_owner,null);
  // The polling loop recovers by itself and stops on abort.
  const stop=new AbortController(), loop=deliverer().run({signal:stop.signal,idleMs:5});
  while ((await snapshot(p)).delivery !== 'DELIVERED') await sleep(10);
  stop.abort(); await loop;
  assert.deepEqual(await snapshot(p),PAID);
});

test('an explicit refusal is blocked for review, holds later events, and can be requeued', async () => {
  const p=await payment('refused'); await flow.execute(p);
  const wrongInbox=new SyntheticFinInbox(commercePools[0],{priceVerifier,finResultVerifier:(await import('../../packages/shared-utils/fin-result-event.mjs')).createFinResultVerifier({publicKeyPem:process.env.C26_TEST_PRICE_PUBLIC_KEY,keyId:'test-fin-result-key'})});
  const misconfigured=serverFor({inbox:wrongInbox}), port=await listen(misconfigured);
  try { assert.equal((await deliverer({commerceClient:clientFor(port)}).runOnce()).outcome,'BLOCKED'); } finally { await close(misconfigured); }
  assert.deepEqual(await snapshot(p),{...PAID,...UNPAID,delivery:'BLOCKED'});
  assert.equal(await deliverer().runOnce(),null);
  assert.equal(await outbox.requeueBlocked({referenceId:p.referenceId,resultVersion:1}),true);
  assert.equal(await outbox.requeueBlocked({referenceId:p.referenceId,resultVersion:1}),false);
  assert.equal(await deliverUntil(p),'DELIVERED'); assert.deepEqual(await snapshot(p),PAID);
});

test('the delivery route needs mTLS identity, a configured inbox and FIN signature', async () => {
  const p=await payment('route'); await flow.execute(p);
  const envelope=await envelopeOf(p.referenceId);
  assert.throws(() => serverFor({inbox:{applyResult:async () => ({status:'APPLIED'})}}),TypeError);
  const readOnly=serverFor({inbox:undefined}), port=await listen(readOnly);
  try { await assert.rejects(clientFor(port).deliverFinResult(envelope),/404/); } finally { await close(readOnly); }
  assert.equal((await client.deliverFinResult(foreignResultSigner.seal(envelope.event))).reasonCode,'FIN_RESULT_UNVERIFIED');
  assert.equal((await client.deliverFinResult({...envelope,event:{...envelope.event,amountMinor:1}})).reasonCode,'FIN_RESULT_UNVERIFIED');
  assert.throws(() => createFinResultDeliveryWorker({outbox,commerceClient:{deliverFinResult:async () => ({})},owner:'x'}),TypeError);
  assert.equal((await snapshot(p)).paid,0);
  assert.equal(await deliverUntil(p),'DELIVERED');
});

test('a payment reference requires a price signed for this order and amount', async () => {
  const orderId=id('reference-order'), base={referenceId:id('reference-ref'),orderId,paymentRevision:id('reference-rev'),amountMinor:100}, good=signPrice({orderId,total:100});
  const refused=[undefined,{...good,signature:Buffer.alloc(64).toString('base64')},signPrice({orderId:id('reference-other'),total:100}),signPrice({orderId,total:99}),
    signPrice({orderId,total:100,privateKey:foreignPriceKey}),signPrice({orderId,total:100,issuedAt:new Date(0),expiresAt:new Date(1000)}),{...good,orderContext:{...good.orderContext,planRevision:'changed'}}];
  for (const priceApproval of refused) await assert.rejects(fin.createReference({...base,priceApproval}),/not verified/);
  await assert.rejects(new PostgresFinLedgerStore(finPools[0]).createReference({...base,priceApproval:good}),/signed price verifier is required/);
  assert.equal((await finPools[0].query('SELECT count(*)::int n FROM fin_ledger.payment_references WHERE order_id=$1',[orderId])).rows[0].n,0);
  await fin.createReference({...base,priceApproval:good});
});

test('a different approval, or an expired one, keeps the hold; expiry after the receipt does not strand the result', async () => {
  // FIN and Commerce hold different signed approvals for the same order and total.
  const p=await payment('approval-mismatch');
  const other=await payment('approval-other',{order:false}); // FIN side only
  await commerce.createPaymentState({orderId:other.orderId,paymentRevision:other.revision,currencyCode:'TND',priceStatus:'FINAL_APPROVED',estimatedTotalMinor:1000,priceApproval:signPrice({orderId:other.orderId,total:1000,approvalId:id('second-approval')}),syntheticOnly:true});
  assert.equal((await flow.execute(other)).reasonCode,'FIN_FINALIZE_UNKNOWN');
  assert.deepEqual(await snapshot(other),{...HELD,...UNPAID});
  const later=new PostgresCommerceStore(commercePools[0],{priceVerifier:priceVerifierFromEnv(() => new Date(Date.now()+7200000))});
  assert.equal((await createSyntheticPaymentFlow({fin,commerce:later}).execute(p)).status,'UNKNOWN');
  assert.equal((await client.readCommerceDecision(p.ids)).result.reasonCode,'FINAL_PRICE_UNVERIFIED');
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  const q=await payment('approval-expiry'); await flow.execute(q);
  const expiredInbox=new SyntheticFinInbox(commercePools[0],{finResultVerifier,priceVerifier:priceVerifierFromEnv(() => new Date(Date.now()+7200000))});
  assert.equal((await expiredInbox.applyResult(await envelopeOf(q.referenceId))).effect,'PAID');
  assert.equal(await deliverUntil(q),'DELIVERED'); assert.deepEqual(await snapshot(q),PAID);
});

test('missing configuration never decides, and never burns the attempt', async () => {
  const p=await payment('unconfigured');
  const unsigned=createSyntheticFinRuntime({pool:finPools[0],commerceClient:client,priceVerifier});
  assert.equal((await createSyntheticPaymentFlow({fin:unsigned,commerce:new PostgresCommerceStore(commercePools[0])}).execute(p)).status,'UNKNOWN');
  assert.equal((await client.readCommerceDecision(p.ids)).status,'UNKNOWN');
  assert.equal((await createSyntheticPaymentFlow({fin:unsigned,commerce}).execute(p)).reasonCode,'FIN_FINALIZE_UNKNOWN');
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  assert.throws(() => new PostgresFinLedgerStore(finPools[0],{resultSigner:{seal:event => ({keyId:'x',event,signature:'x'})}}),TypeError);
  assert.throws(() => new PostgresCommerceStore(commercePools[0],{priceVerifier:{evaluate:() => ({})}}),TypeError);
  assert.equal((await flow.reconcile(p)).status,'FINALIZED'); assert.equal(await deliverUntil(p),'DELIVERED');
});
