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
import { finResultFingerprint } from '../../packages/shared-utils/fin-result-event.mjs';

for (const name of ['COMMERCE_DATABASE_URL','FIN_LEDGER_DATABASE_URL','COMMERCE_MIGRATION_DATABASE_URL','FIN_LEDGER_MIGRATION_DATABASE_URL',
  'COMMERCE_INBOX_DATABASE_URL','FIN_DECIDER_DATABASE_URL','FIN_DELIVERY_DATABASE_URL'])
  if (!process.env[name]) throw new Error(`${name} is required; use disposable test databases`);
const commercePools=[0,1].map(() => createPool(process.env.COMMERCE_DATABASE_URL)), finPools=[0,1].map(() => createPool(process.env.FIN_LEDGER_DATABASE_URL));
// Each responsibility connects with its own restricted role.
const inboxPools=[0,1].map(() => createPool(process.env.COMMERCE_INBOX_DATABASE_URL)), decisionPools=[0,1].map(() => createPool(process.env.FIN_DECIDER_DATABASE_URL)), deliveryPools=[0,1].map(() => createPool(process.env.FIN_DELIVERY_DATABASE_URL));
const commerceAdmin=createPool(process.env.COMMERCE_MIGRATION_DATABASE_URL), finAdmin=createPool(process.env.FIN_LEDGER_MIGRATION_DATABASE_URL);
const {approvedPrice,withPrice,signPrice,priceVerifier,resultSigner,finResultVerifier,foreignResultSigner,foreignPriceKey,decideNoEffect,noEffectVerifier,foreignDecisionSigner,installSealKeys,acknowledgementSealer,foreignAcknowledgementSealer}=createSignedFixture();
const commerce=new PostgresCommerceStore(commercePools[0],{priceVerifier});
const inboxes=inboxPools.map(pool => new SyntheticFinInbox(pool,{finResultVerifier,priceVerifier}));
const outbox=new TerminalOutbox(deliveryPools[0]);
const prefix=`flow-${randomUUID()}`, id=suffix => `${prefix}-${suffix}`;
let tls,server,client,fin,flow;

const serverFor=(options={}) => createCommerceDecisionServer({store:commerce,inbox:inboxes[0],acknowledgementSealer,key:tls.read('commerce.key'),cert:tls.read('commerce.crt'),ca:tls.read('ca.crt'),expectedClientCertificate:tls.read('fin.crt'),...options});
const clientFor=(port,name='fin') => createCommerceDecisionClient({url:`https://127.0.0.1:${port}/`,key:tls.read(`${name}.key`),cert:tls.read(`${name}.crt`),ca:tls.read('ca.crt'),timeoutMs:2000});
async function listen(instance,port=0) { await new Promise((resolve,reject) => {instance.once('error',reject);instance.listen(port,'127.0.0.1',resolve);}); return instance.address().port; }
const close=(instance) => new Promise(resolve => {instance.close(resolve);instance.closeAllConnections();});
const deliverer=(overrides={}) => createFinResultDeliveryWorker({outbox,commerceClient:client,owner:id(`worker-${randomUUID()}`),leaseMs:5000,baseDelayMs:1,maxDelayMs:5,...overrides});
// Fixture rows need the migration role: service roles cannot create value.
const seed=new PostgresFinLedgerStore(finAdmin);
// FIN's no-effect decision is signed outside the services, never by the flow.
const releasing=(pool=decisionPools[0],verifier=noEffectVerifier) => new PostgresFinLedgerStore(finPools[0],{decisionPool:pool,resultSigner,noEffectVerifier:verifier});
const release=async (ids,status='NO_EFFECT',{pool,...changes}={}) => releasing(pool).releaseAfterConfirmedFailure({...ids,decision:await decideNoEffect(finPools[0],ids,status,changes)});

before(async () => {
  await installSealKeys({commerce:commerceAdmin,fin:finAdmin});
  // Events left by an earlier run belong to it; keep them out of these assertions.
  await finAdmin.query("UPDATE fin_ledger.synthetic_outbox_deliveries SET state='BLOCKED',settled_at=now(),lease_owner=NULL,lease_expires_at=NULL,last_error='earlier test run' WHERE state='PENDING'");
  tls=createTestCertificates(); server=serverFor();
  const port=await listen(server);
  Object.assign(process.env,{C26_TEST_COMMERCE_URL:`https://127.0.0.1:${port}/`,C26_TEST_CA:tls.file('ca.crt'),C26_TEST_FIN_KEY:tls.file('fin.key'),C26_TEST_FIN_CERT:tls.file('fin.crt')});
  client=clientFor(port);
  fin=createSyntheticFinRuntime({pool:finPools[0],decisionPool:decisionPools[0],commerceClient:client,resultSigner,priceVerifier});
  flow=createSyntheticPaymentFlow({fin,commerce});
});
after(async () => { if (server) await close(server); await Promise.all([...commercePools,...inboxPools,...finPools,...decisionPools,...deliveryPools,commerceAdmin,finAdmin].map(pool => pool.end())); tls?.cleanup(); });

async function payment(name,{total=1000,voucherMinor=300,supplementMinor=100,order=true,orderId=id(`${name}-order`),revision=id(`${name}-rev`)}={}) {
  const referenceId=id(`${name}-ref`),attemptKey=id(`${name}-key`),voucherId=id(`${name}-voucher`),evidenceRef=supplementMinor ? id(`${name}-evidence`) : undefined;
  const amountMinor=voucherMinor+supplementMinor;
  if (order) await commerce.createPaymentState({orderId,paymentRevision:revision,currencyCode:'TND',...approvedPrice(orderId,total),syntheticOnly:true});
  await seed.createVoucher({voucherId,balanceMinor:500});
  if (evidenceRef) await seed.createEvidence({evidenceRef,amountMinor:supplementMinor});
  await fin.createReference(withPrice({referenceId,orderId,paymentRevision:revision,amountMinor,orderTotal:total}));
  return {orderId,revision,referenceId,attemptKey,voucherId,total,amountMinor,voucherMinor,ids:{referenceId,attemptKey},
    reservation:{referenceId,voucherId,idempotencyKey:attemptKey,voucherMinor,supplementMinor,...(evidenceRef ? {evidenceRef} : {}),syntheticOnly:true},
    commerceCommand:{orderId,paymentReferenceId:referenceId,paymentRevision:revision,idempotencyKey:attemptKey,currencyCode:'TND',paidToDateMinor:0,amountDueMinor:total,amountMinor,syntheticOnly:true}};
}
async function snapshot(p) {
  const f=(await finPools[1].query(`SELECT r.status,p.fence::int fence,p.state,v.balance_minor::int balance,v.reserved_minor::int reserved,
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
const envelopeOf=async (referenceId) => { const r=(await finPools[0].query('SELECT payload,key_id,signature,seal FROM fin_ledger.synthetic_terminal_outbox WHERE reference_id=$1',[referenceId])).rows[0]; return {keyId:r.key_id,event:r.payload,signature:r.signature,seal:r.seal}; };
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
  const good=await decideNoEffect(finPools[0],p.ids,status);
  // The payment runtime cannot release even with a valid decision in hand.
  assert.equal((await fin.releaseAfterConfirmedFailure({...p.ids,decision:good})).status,'UNKNOWN');
  // Nothing, a bare claim, a changed or foreign signature, and FIN's own result key all hold.
  const asResult=resultSigner.seal({eventVersion:1,...p.ids,orderId:p.orderId,paymentRevision:p.revision,fence:1,intentSeq:1,resultVersion:1,amountMinor:p.amountMinor,currencyCode:'TND',status,priceApprovalId:'x',priceApprovalFingerprint:'0'.repeat(64),syntheticOnly:true});
  for (const decision of [undefined,{status},good.decision,{...good,decision:{...good.decision,fence:2}},await decideNoEffect(finPools[0],p.ids,status,{signer:foreignDecisionSigner}),asResult])
    assert.equal((await releasing().releaseAfterConfirmedFailure({...p.ids,decision})).status,'UNKNOWN');
  // Correctly signed, but for another attempt.
  for (const change of [{fence:2},{intentSeq:2},{amountMinor:1},{orderId:'other'},{paymentRevision:'other'},{referenceId:'other'},{attemptKey:'other'}])
    assert.equal((await release(p.ids,status,change)).status,'UNKNOWN',JSON.stringify(change));
  for (const unsignable of ['UNKNOWN','SUCCEEDED']) await assert.rejects(decideNoEffect(finPools[0],p.ids,unsignable),TypeError);
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  assert.equal((await release(p.ids,status)).finStatus,status);
  const stored=(await finPools[0].query('SELECT release_decision FROM fin_ledger.payment_reservations WHERE reference_id=$1',[p.referenceId])).rows[0].release_decision;
  assert.equal(noEffectVerifier.open(stored).status,status);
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
        : await release(p.ids,terminal)).status,/^(FINALIZED|RELEASED)$/),
    };
    for (const name of order.slice(0,Math.min(reach,3))) await run[name]();
    const input={reserve:p.reservation,receipt:command,finalize:terminal === 'SUCCEEDED' ? {...p.ids,commerceReceipt:reach === 2 ? await commerce.recordMatchedPayment(command) : null} : reach === 2 ? {...p.ids,decision:await decideNoEffect(finPools[0],p.ids,terminal)} : p.ids,
      apply:reach === 4 ? await envelopeOf(p.referenceId) : null}[step];
    await crash({step:action,at,input});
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
  await assert.rejects(decisionPools[0].query(`UPDATE fin_ledger.payment_reservations SET state='FINALIZED',commerce_fingerprint='x',commerce_match='{}',finalized_result='{}' WHERE reference_id=$1`,[p.referenceId]),{code:'23514'});
  await assert.rejects(decisionPools[0].query(`UPDATE fin_ledger.payment_reservations SET state='RELEASED',release_decision='{}',release_result='{}' WHERE reference_id=$1`,[p.referenceId]),{code:'23514'});
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
});

test('racing finalize and release yield one decision and one event', async () => {
  for (let n=0;n<8;n++) {
    const p=await payment(`race-${n}`); await fin.reservePayment(p.reservation);
    const receipt=await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1});
    const calls=[() => fin.finalizePayment({...p.ids,commerceReceipt:receipt}),() => release(p.ids,'NO_EFFECT',{pool:decisionPools[1]}),() => fin.reservePayment(p.reservation)];
    const results=await Promise.all((n % 2 ? calls : calls.reverse()).map(call => call()));
    const won=new Set(results.map(r => r.status).filter(s => s === 'FINALIZED' || s === 'RELEASED'));
    assert.equal(won.size,1);
    assert.equal(await deliverUntil(p),'DELIVERED');
    assert.deepEqual(await snapshot(p),won.has('FINALIZED') ? PAID : FREED);
  }
});

test('concurrent workers deliver each event once', async () => {
  const items=[]; for (let n=0;n<6;n++) { const p=await payment(`parallel-${n}`); assert.equal((await flow.execute(p)).status,'FINALIZED'); items.push(p); }
  const workers=[0,1,2].map(n => deliverer({outbox:new TerminalOutbox(deliveryPools[n % 2]),owner:id(`parallel-worker-${n}`)}));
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
  assert.equal(await outbox.markDelivered(current,await client.deliverFinResult(current.envelope)),true);
  assert.deepEqual(await snapshot(p),PAID);
});

test('events of one order stay in order, and the inbox also survives reordering', async () => {
  const first=await payment('order-1'); await flow.execute(first);
  // Commerce refuses a second payment while the first result is undelivered.
  const second=await payment('order-2',{order:false,orderId:first.orderId,revision:first.revision});
  assert.equal((await flow.execute(second)).status,'UNKNOWN');
  assert.equal((await commerce.readPaymentDecision({paymentReferenceId:second.referenceId,idempotencyKey:second.attemptKey})).result.reasonCode,'PAYMENT_REVISION_PENDING');
  await release(second.ids);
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
  await release(p.ids,'CANCELLED_NO_EFFECT');
  assert.equal(await deliverUntil(p),'DELIVERED');
  assert.equal((await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1})).status,'REJECTED');
  const decision=await client.readCommerceDecision(p.ids);
  assert.equal(decision.status,'REJECTED'); assert.equal(decision.result.reasonCode,'FIN_ALREADY_TERMINAL');
  assert.deepEqual(await snapshot(p),{...FREED,revisionChanged:false});
  // The same race without a fixed winner: a receipt is never left open.
  for (let n=0;n<10;n++) {
    const q=await payment(`late-race-${n}`); await fin.reservePayment(q.reservation); await release(q.ids);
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
  const deadline=Date.now()+10000;
  while ((await snapshot(p)).delivery !== 'DELIVERED' && Date.now() < deadline) await sleep(10);
  stop.abort(); await loop;
  assert.deepEqual(await snapshot(p),PAID);
});

test('an explicit refusal is blocked for review, holds later events, and can be requeued', async () => {
  const p=await payment('refused'); await flow.execute(p);
  const wrongInbox=new SyntheticFinInbox(inboxPools[0],{priceVerifier,finResultVerifier:(await import('../../packages/shared-utils/fin-result-event.mjs')).createFinResultVerifier({publicKeyPem:process.env.C26_TEST_PRICE_PUBLIC_KEY,keyId:'test-fin-result-key'})});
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
  const expiredInbox=new SyntheticFinInbox(inboxPools[0],{finResultVerifier,priceVerifier:priceVerifierFromEnv(() => new Date(Date.now()+7200000))});
  assert.equal((await expiredInbox.applyResult(await envelopeOf(q.referenceId))).effect,'PAID');
  assert.equal(await deliverUntil(q),'DELIVERED'); assert.deepEqual(await snapshot(q),PAID);
});

test('missing configuration never decides, and never burns the attempt', async () => {
  const p=await payment('unconfigured');
  const unsigned=createSyntheticFinRuntime({pool:finPools[0],decisionPool:decisionPools[0],commerceClient:client,priceVerifier});
  assert.equal((await createSyntheticPaymentFlow({fin:unsigned,commerce:new PostgresCommerceStore(commercePools[0])}).execute(p)).status,'UNKNOWN');
  assert.equal((await client.readCommerceDecision(p.ids)).status,'UNKNOWN');
  assert.equal((await createSyntheticPaymentFlow({fin:unsigned,commerce}).execute(p)).reasonCode,'FIN_FINALIZE_UNKNOWN');
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  assert.throws(() => new PostgresFinLedgerStore(finPools[0],{resultSigner:{seal:event => ({keyId:'x',event,signature:'x'})}}),TypeError);
  assert.throws(() => new PostgresCommerceStore(commercePools[0],{priceVerifier:{evaluate:() => ({})}}),TypeError);
  assert.equal((await flow.reconcile(p)).status,'FINALIZED'); assert.equal(await deliverUntil(p),'DELIVERED');
});

const inboxRows=async (referenceId) => (await commercePools[0].query('SELECT * FROM commerce.synthetic_fin_inbox WHERE reference_id=$1',[referenceId])).rows;
test('a no-effect result after a Commerce rejection keeps its signed event, and only one', async () => {
  const p=await payment('rejected-then-free'); await fin.reservePayment(p.reservation);
  assert.equal((await commerce.recordMatchedPayment({...p.commerceCommand,amountDueMinor:999,fence:1,intentSeq:1})).reasonCode,'PAYMENT_STATE_MISMATCH');
  assert.equal((await release(p.ids)).status,'RELEASED');
  const envelope=await envelopeOf(p.referenceId);
  // A failed record leaves no partial trace, so the delivery can be repeated.
  await commerceAdmin.query("CREATE FUNCTION commerce.test_no_receipt_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected inbox failure'; END $$");
  await commerceAdmin.query('CREATE TRIGGER test_no_receipt_failure BEFORE INSERT ON commerce.synthetic_fin_inbox FOR EACH ROW EXECUTE FUNCTION commerce.test_no_receipt_failure()');
  try { await assert.rejects(inboxes[0].applyResult(envelope),/injected inbox failure/); }
  finally { await commerceAdmin.query('DROP TRIGGER test_no_receipt_failure ON commerce.synthetic_fin_inbox'); await commerceAdmin.query('DROP FUNCTION commerce.test_no_receipt_failure()'); }
  assert.deepEqual(await inboxRows(p.referenceId),[]);
  const [one,two]=await Promise.all(inboxes.map(inbox => inbox.applyResult(envelope)));
  assert.equal(one.status,'APPLIED'); assert.equal(one.receiptRecorded,false); assert.deepEqual(two,one);
  const [row,...others]=await inboxRows(p.referenceId);
  assert.equal(others.length,0); assert.deepEqual(finResultVerifier.open(row.payload),envelope.event); assert.equal(row.payload_fingerprint,one.eventFingerprint);
  assert.equal(row.fin_status,'NO_EFFECT'); assert.equal(row.order_id,p.orderId); assert.equal(row.revision_after,null); assert.deepEqual(row.applied_result,one);
  // Another signed answer for the same version is a conflict, never a replacement.
  assert.equal((await inboxes[0].applyResult(resultSigner.seal({...envelope.event,status:'CANCELLED_NO_EFFECT'}))).reasonCode,'FIN_RESULT_VERSION_CONFLICT');
  assert.equal(await deliverUntil(p),'DELIVERED'); assert.deepEqual(await snapshot(p),{...FREED,revisionChanged:false});
  const decision=await client.readCommerceDecision(p.ids);
  assert.equal(decision.result.reasonCode,'PAYMENT_STATE_MISMATCH'); assert.deepEqual(decision.finResult,one);
});

for (const at of ['before','after']) test(`process death ${at} recording a no-effect result without a receipt recovers to one record`, async () => {
  const p=await payment(`crash-no-receipt-${at}`); await fin.reservePayment(p.reservation); await release(p.ids);
  await crash({step:'apply',at,input:await envelopeOf(p.referenceId)});
  assert.equal((await inboxRows(p.referenceId)).length,at === 'before' ? 0 : 1);
  assert.equal(await deliverUntil(p),'DELIVERED'); assert.deepEqual(await snapshot(p),{...FREED,revisionChanged:false});
  assert.equal((await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1})).status,'REJECTED');
});

test('the fence is order-wide: a newer reference shuts out a delayed request for an older one', async () => {
  const first=await payment('fence-old'); assert.equal((await fin.reservePayment(first.reservation)).fence,1); await release(first.ids);
  const second=await payment('fence-new',{order:false,orderId:first.orderId,revision:first.revision});
  const held=await fin.reservePayment(second.reservation); assert.equal(held.fence,2); assert.equal(held.intentSeq,2);
  assert.deepEqual(await fin.reservePayment(second.reservation),held);
  await release(second.ids);
  // The newer result reaches Commerce first; the old worker wakes up afterwards.
  assert.equal((await inboxes[0].applyResult(await envelopeOf(second.referenceId))).status,'APPLIED');
  assert.equal((await commerce.recordMatchedPayment({...first.commerceCommand,fence:1,intentSeq:1})).reasonCode,'FENCE_STALE');
  assert.equal(await deliverUntil(first),'DELIVERED'); assert.equal(await deliverUntil(second),'DELIVERED');
  const third=await payment('fence-next',{order:false,orderId:first.orderId,revision:first.revision});
  assert.equal((await flow.execute(third)).fence,3); assert.equal(await deliverUntil(third),'DELIVERED');
  assert.equal((await commerce.readPaymentState(first.orderId)).paidToDateMinor,400);
  // Other orders are independent.
  assert.equal((await fin.reservePayment((await payment('fence-other')).reservation)).fence,1);
});

test('the no-effect authority needs a key of its own', async () => {
  const {createNoEffectDecisionVerifier}=await import('../../packages/shared-utils/fin-no-effect-decision.mjs');
  for (const publicKeyPem of [process.env.C26_TEST_FIN_RESULT_PUBLIC_KEY,process.env.C26_TEST_PRICE_PUBLIC_KEY])
    assert.throws(() => new PostgresFinLedgerStore(finPools[0],{resultSigner,priceVerifier,noEffectVerifier:createNoEffectDecisionVerifier({publicKeyPem,keyId:'renamed'})}),/its own key/);
  assert.throws(() => new PostgresFinLedgerStore(finPools[0],{noEffectVerifier:{open:x => x.decision}}),TypeError);
  assert.throws(() => new PostgresFinLedgerStore(finPools[0],{finAuthority:{decideNoEffect:async () => ({status:'NO_EFFECT'})}}),TypeError);
});

// Runs the statements in one transaction, so deferred checks see all of them.
async function attack(pool,...statements) {
  const connection=await pool.connect();
  try { await connection.query('BEGIN'); for (const [text,values] of statements) await connection.query(text,values); await connection.query('COMMIT'); }
  catch (error) { await connection.query('ROLLBACK'); throw error; } finally { connection.release(); }
}
const DENIED={code:'42501'}, REFUSED={code:'23514'};

test('no FIN role can set a fence, force a state or balance, or undo a terminal result', async () => {
  const p=await payment('attack'); await fin.reservePayment(p.reservation); const ref=[p.referenceId];
  const open=await payment('attack-open');
  // Counters: no service role can write them, and even the owner cannot rewind them.
  for (const pool of [finPools[0],decisionPools[0],deliveryPools[0]]) for (const sql of ['UPDATE fin_ledger.order_fences SET fence_counter=1','DELETE FROM fin_ledger.order_fences',"INSERT INTO fin_ledger.order_fences VALUES('x',1)"])
    await assert.rejects(attack(pool,[sql]),DENIED,sql);
  for (const sql of ['UPDATE fin_ledger.order_fences SET fence_counter=fence_counter WHERE order_id=$1','UPDATE fin_ledger.order_fences SET fence_counter=0 WHERE order_id=$1','DELETE FROM fin_ledger.order_fences WHERE order_id=$1'])
    await assert.rejects(attack(finAdmin,[sql,[p.orderId]]),REFUSED,sql);
  // The reservation role: no fence, terminal column, effect, event, balance or new value.
  const reserve=`INSERT INTO fin_ledger.payment_reservations(reference_id,attempt_key,voucher_id,voucher_minor,supplement_minor,state`;
  for (const [sql,values] of [[`${reserve},fence,intent_seq) VALUES($1,$2,$3,400,0,'RESERVED',9,9)`,[open.referenceId,p.attemptKey,open.voucherId]],
    ["UPDATE fin_ledger.payment_reservations SET state='RELEASED' WHERE reference_id=$1",ref],['UPDATE fin_ledger.payment_reservations SET fence=9 WHERE reference_id=$1',ref],['UPDATE fin_ledger.vouchers SET balance_minor=0 WHERE voucher_id=$1',[p.voucherId]],
    ["INSERT INTO fin_ledger.vouchers(voucher_id,status,balance_minor,currency_code) VALUES('minted','ACTIVE',1000,'TND')"],["INSERT INTO fin_ledger.supplement_evidence(evidence_ref,amount_minor,currency_code) VALUES('minted',1,'TND')"],
    ["INSERT INTO fin_ledger.synthetic_movements(movement_id,reference_id,voucher_id,movement_kind,amount_minor,operation) VALUES('m',$1,$2,'REDEMPTION',300,'F420')",[p.referenceId,p.voucherId]],
    ["INSERT INTO fin_ledger.synthetic_terminal_outbox(reference_id,result_version,attempt_key,fence,intent_seq,payload,key_id,signature,seal) VALUES($1,1,'k',1,1,'{\"status\":\"NO_EFFECT\"}','k','s','{}')",ref]])
    await assert.rejects(attack(finPools[0],[sql,values]),DENIED,sql);
  // What it may write must still agree with the ledger at commit.
  for (const statements of [[['UPDATE fin_ledger.vouchers SET reserved_minor=0 WHERE voucher_id=$1',[p.voucherId]]],[["UPDATE fin_ledger.payment_references SET status='RELEASED' WHERE reference_id=$1",ref]],[["UPDATE fin_ledger.payment_references SET status='OPEN' WHERE reference_id=$1",ref]],
    [["UPDATE fin_ledger.payment_references SET status='RESERVED' WHERE reference_id=$1",[open.referenceId]]],
    [["INSERT INTO fin_ledger.payment_references(reference_id,order_id,payment_revision,amount_minor,currency_code,status) VALUES($1,'x','x',1,'TND','MATCHED')",[id('attack-born-matched')]]],
    [["INSERT INTO fin_ledger.idempotency(key,fingerprint) VALUES($1,'f')",[open.attemptKey]],[`${reserve}) VALUES($1,$2,$3,1,0,'RESERVED')`,[open.referenceId,open.attemptKey,open.voucherId]],["UPDATE fin_ledger.payment_references SET status='RESERVED' WHERE reference_id=$1",[open.referenceId]],['UPDATE fin_ledger.vouchers SET reserved_minor=1 WHERE voucher_id=$1',[open.voucherId]]],
    [["UPDATE fin_ledger.idempotency SET result='{\"status\":\"FINALIZED\"}' WHERE key=$1",[p.attemptKey]]]])
    await assert.rejects(attack(finPools[0],...statements),REFUSED,JSON.stringify(statements));
  // The deciding role cannot open references, and cannot decide half an outcome.
  await assert.rejects(attack(decisionPools[0],["INSERT INTO fin_ledger.payment_references(reference_id,order_id,payment_revision,amount_minor,currency_code,status) VALUES('x','x','x',1,'TND','OPEN')"]),DENIED);
  const good=await decideNoEffect(finPools[0],p.ids), event={eventVersion:1,...p.ids,orderId:p.orderId,paymentRevision:p.revision,fence:1,intentSeq:1,resultVersion:1,amountMinor:400,currencyCode:'TND',status:'NO_EFFECT',priceApprovalId:`approval-${p.orderId}`,
    priceApprovalFingerprint:(await finPools[0].query('SELECT price_approval_fingerprint f FROM fin_ledger.payment_references WHERE reference_id=$1',ref)).rows[0].f,syntheticOnly:true};
  const free=['UPDATE fin_ledger.vouchers SET reserved_minor=0 WHERE voucher_id=$1',[p.voucherId]], status=["UPDATE fin_ledger.payment_references SET status='RELEASED' WHERE reference_id=$1",ref];
  const state=decision => ["UPDATE fin_ledger.payment_reservations SET state='RELEASED',release_decision=$2,release_result='{}' WHERE reference_id=$1",[p.referenceId,decision]];
  const publish=payload => ["INSERT INTO fin_ledger.synthetic_terminal_outbox(reference_id,result_version,attempt_key,fence,intent_seq,payload,key_id,signature,seal) VALUES($1,1,$2,1,1,$3,'k','forged',$4)",[p.referenceId,p.attemptKey,payload,resultSigner.seal(payload).seal]];
  const deliver=['INSERT INTO fin_ledger.synthetic_outbox_deliveries(reference_id,result_version) VALUES($1,1)',ref];
  for (const statements of [[free],[publish(event),deliver],[status,free,state(good)],[status,state(good),publish(event),deliver],[status,free,state({}),publish(event),deliver],[status,free,state({...good,decision:{...good.decision,fence:2}}),publish(event),deliver],
    [status,free,state(good),publish({...event,amountMinor:1}),deliver],[status,free,state(good),publish({...event,status:'SUCCEEDED'}),deliver],[['UPDATE fin_ledger.vouchers SET balance_minor=balance_minor-1 WHERE voucher_id=$1',[p.voucherId]]]])
    await assert.rejects(attack(decisionPools[0],...statements),REFUSED,JSON.stringify(statements));
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  // A real decision is final for every role, and so is its delivery.
  await release(p.ids); assert.equal(await deliverUntil(p),'DELIVERED');
  for (const sql of ["UPDATE fin_ledger.payment_reservations SET state='RESERVED',release_decision=NULL,release_result=NULL WHERE reference_id=$1","UPDATE fin_ledger.payment_reservations SET release_result='{}' WHERE reference_id=$1"])
    await assert.rejects(attack(decisionPools[0],[sql,ref]),REFUSED,sql);
  for (const table of ['payment_reservations','vouchers','payment_references','idempotency']) await assert.rejects(attack(deliveryPools[0],[`SELECT 1 FROM fin_ledger.${table}`]),DENIED,table);
  await assert.rejects(attack(deliveryPools[0],["UPDATE fin_ledger.synthetic_outbox_deliveries SET state='PENDING',settled_at=NULL WHERE reference_id=$1",ref]),REFUSED);
  assert.deepEqual(await snapshot(p),{...FREED,revisionChanged:false});
});

test('no Commerce role can move a balance or close a receipt outside the inbox', async () => {
  const p=await payment('commerce-attack'); await flow.execute(p); const order=[p.orderId], ref=[p.referenceId], envelope=await envelopeOf(p.referenceId);
  for (const [sql,values] of [['UPDATE commerce.payment_state SET paid_minor=400,due_minor=600 WHERE order_id=$1',order],["UPDATE commerce.payment_state SET payment_revision='x' WHERE order_id=$1",order],
    ['UPDATE commerce.synthetic_fin_attempts SET terminal=true WHERE reference_id=$1',ref],["INSERT INTO commerce.synthetic_fin_inbox(reference_id,result_version,payload_fingerprint,payload,applied_result) VALUES($1,1,'x','{}','{}')",ref]])
    await assert.rejects(attack(commercePools[0],[sql,values]),DENIED,sql);
  await assert.rejects(attack(commercePools[0],["INSERT INTO commerce.payment_state(order_id,payment_revision,currency_code,price_status,estimated_total_minor,total_minor,paid_minor,due_minor) VALUES($1,'r','TND','ESTIMATE_ONLY',10,10,10,0)",[id('born-paid')]]),REFUSED);
  await assert.rejects(attack(inboxPools[0],["INSERT INTO commerce.payment_state(order_id,payment_revision,currency_code,price_status,estimated_total_minor,total_minor,paid_minor,due_minor) VALUES($1,'r','TND','ESTIMATE_ONLY',10,10,0,10)",[id('inbox-order')]]),DENIED);
  const pay=(revision,amount=400) => ['UPDATE commerce.payment_state SET paid_minor=paid_minor+$2,due_minor=due_minor-$2,payment_revision=$3 WHERE order_id=$1',[p.orderId,amount,revision]];
  const close=['UPDATE commerce.synthetic_fin_attempts SET terminal=true,result_version=1 WHERE reference_id=$1',ref];
  const record=(payload,applied) => ['INSERT INTO commerce.synthetic_fin_inbox(reference_id,result_version,payload_fingerprint,payload,applied_result) VALUES($1,1,$2,$3,$4)',[p.referenceId,finResultFingerprint(payload.event),payload,applied]];
  const sealed=changes => resultSigner.seal({...envelope.event,...changes});
  const paid={effect:'PAID',paymentRevision:'r2'};
  for (const statements of [[pay('r2')],[close],[pay('r2'),close],[record(envelope,paid)],[record(envelope,paid),close],[record(envelope,paid),close,pay('r2',500)],[record(envelope,paid),close,pay('r3')],[record(envelope,paid),pay('r2')],
    [record(envelope,{effect:'NONE'})],[record(sealed({status:'NO_EFFECT'}),paid),close,pay('r2')],[record(sealed({fence:2}),paid),close,pay('r2')]])
    await assert.rejects(attack(inboxPools[0],...statements),REFUSED,JSON.stringify(statements));
  assert.equal((await snapshot(p)).paid,0);
  assert.equal(await deliverUntil(p),'DELIVERED'); assert.deepEqual(await snapshot(p),PAID);
  await assert.rejects(attack(inboxPools[0],pay('r9')),REFUSED);
});

test('a hijacked database role cannot publish or apply a result that FIN did not sign', async () => {
  const p=await payment('hijack'); await fin.reservePayment(p.reservation);
  const receipt=await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1});
  // The attacker has the deciding role's connection but not FIN's result keys.
  const forger=createSyntheticFinRuntime({pool:finPools[0],decisionPool:decisionPools[0],commerceClient:client,resultSigner:foreignResultSigner,priceVerifier});
  await assert.rejects(forger.finalizePayment({...p.ids,commerceReceipt:receipt}),{constraint:'outbox_requires_fin_seal'});
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID});
  assert.equal((await fin.finalizePayment({...p.ids,commerceReceipt:receipt})).status,'FINALIZED');
  // The attacker has the inbox role's connection and writes a whole, consistent payment.
  const envelope=await envelopeOf(p.referenceId), forged=foreignResultSigner.seal(envelope.event), foreign=foreignAcknowledgementSealer.seal(finResultFingerprint(envelope.event));
  const pay=(payload,fingerprint=finResultFingerprint(envelope.event)) => [['INSERT INTO commerce.synthetic_fin_inbox(reference_id,result_version,payload_fingerprint,payload,applied_result) VALUES($1,1,$2,$3,$4)',[p.referenceId,fingerprint,payload,{effect:'PAID',paymentRevision:'r2'}]],
    ['UPDATE commerce.synthetic_fin_attempts SET terminal=true,result_version=1 WHERE reference_id=$1',[p.referenceId]],['UPDATE commerce.payment_state SET paid_minor=paid_minor+400,due_minor=due_minor-400,payment_revision=$2 WHERE order_id=$1',[p.orderId,'r2']]];
  for (const payload of [forged,{...envelope,seal:foreign},{...envelope,seal:{}},{...envelope,seal:null},{...envelope,event:{...envelope.event,amountMinor:300}},{keyId:envelope.keyId,event:envelope.event,signature:envelope.signature}])
    await assert.rejects(attack(inboxPools[0],...pay(payload)),{constraint:'inbox_requires_fin_seal'},JSON.stringify(payload));
  await assert.rejects(attack(inboxPools[0],...pay(envelope,'0'.repeat(64))),{constraint:'inbox_requires_fin_seal'});
  // The normal path refuses the same event explicitly, so its delivery is blocked, not retried.
  assert.equal((await inboxes[0].applyResult({...envelope,seal:foreign})).reasonCode,'FIN_RESULT_SEAL_INVALID');
  assert.deepEqual(await snapshot(p),{...PAID,...UNPAID,delivery:'PENDING'});
  // No service role can read a seal key or use the database to test one.
  for (const [schema,pools] of [['commerce',[commercePools[0],inboxPools[0]]],['fin_ledger',[finPools[0],decisionPools[0],deliveryPools[0]]]]) for (const pool of pools)
    for (const [sql,message] of [[`SELECT * FROM ${schema}.seal_keys`,/table seal_keys/],[`INSERT INTO ${schema}.seal_keys VALUES('fin-result','x','','')`,/table seal_keys/],[`SELECT ${schema}.seal_is_valid('fin-result','x','{}')`,/function seal_is_valid/]]) await assert.rejects(attack(pool,[sql]),{...DENIED,message},sql);
  assert.equal(await deliverUntil(p),'DELIVERED'); assert.deepEqual(await snapshot(p),PAID);
});

test('limit: whoever holds the deciding connection and the seal key is still stopped by the signature in Commerce', async () => {
  const p=await payment('stolen-seal'); await fin.reservePayment(p.reservation);
  const receipt=await commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1});
  const {generateKeyPairSync}=await import('node:crypto'), {createFinResultSigner}=await import('../../packages/shared-utils/fin-result-event.mjs'), {SealPurpose,createDatabaseSealer}=await import('../../packages/shared-utils/database-seal.mjs');
  const thief=createFinResultSigner({privateKeyPem:generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}).toString(),keyId:'test-fin-result-key',
    databaseSealer:createDatabaseSealer({purpose:SealPurpose.FinResult,keyId:'test-fin-result-seal',secret:Buffer.from(process.env.C26_TEST_FIN_RESULT_SEAL_SECRET,'hex')})});
  const forger=createSyntheticFinRuntime({pool:finPools[0],decisionPool:decisionPools[0],commerceClient:client,resultSigner:thief,priceVerifier});
  assert.equal((await forger.finalizePayment({...p.ids,commerceReceipt:receipt})).status,'FINALIZED');
  assert.equal(await deliverUntil(p),'BLOCKED');
  assert.deepEqual(await snapshot(p),{...PAID,...UNPAID,delivery:'BLOCKED'});
  assert.equal((await finPools[0].query('SELECT last_error FROM fin_ledger.synthetic_outbox_deliveries WHERE reference_id=$1',[p.referenceId])).rows[0].last_error,'FIN_RESULT_UNVERIFIED');
});

test('the delivery role cannot record a delivery that Commerce did not confirm', async () => {
  const p=await payment('ack-attack'); await flow.execute(p);
  const other=await payment('ack-other'); await flow.execute(other);
  const event=(await envelopeOf(p.referenceId)).event, eventFingerprint=finResultFingerprint(event);
  const deliver=acknowledgement => ["UPDATE fin_ledger.synthetic_outbox_deliveries SET state='DELIVERED',settled_at=now(),lease_owner=NULL,lease_expires_at=NULL,acknowledgement=$2 WHERE reference_id=$1",[p.referenceId,acknowledgement]];
  // The role can read the event, so it can invent everything except Commerce's seal.
  const invented={status:'APPLIED',referenceId:p.referenceId,resultVersion:1,eventFingerprint};
  const otherAnswer=await client.deliverFinResult(await envelopeOf(other.referenceId)); assert.equal(otherAnswer.status,'APPLIED');
  const refused={constraint:'delivery_requires_commerce_ack'};
  for (const answer of [{},invented,{...invented,seal:null},{...invented,seal:{}},{...invented,seal:foreignAcknowledgementSealer.seal(eventFingerprint)},{...invented,seal:(await envelopeOf(p.referenceId)).seal},otherAnswer,{...invented,seal:otherAnswer.seal},
    {...invented,status:'REJECTED',seal:acknowledgementSealer.seal(eventFingerprint)}])
    await assert.rejects(attack(deliveryPools[0],deliver(answer)),refused,JSON.stringify(answer));
  await assert.rejects(attack(deliveryPools[0],["UPDATE fin_ledger.synthetic_outbox_deliveries SET state='BLOCKED',settled_at=now() WHERE reference_id=$1",[p.referenceId]],deliver(invented)),refused);
  assert.deepEqual(await snapshot(p),{...PAID,...UNPAID,delivery:'PENDING'});
  // An answer that the worker cannot prove is retried; the event is not lost.
  const unproven=serverFor({acknowledgementSealer:foreignAcknowledgementSealer}), port=await listen(unproven);
  try { assert.equal((await deliverer({commerceClient:clientFor(port)}).runOnce()).outcome,'RETRY'); } finally { await close(unproven); }
  const row=(await finPools[0].query('SELECT state,last_error,lease_owner FROM fin_ledger.synthetic_outbox_deliveries WHERE reference_id=$1',[p.referenceId])).rows[0];
  assert.deepEqual(row,{state:'PENDING',last_error:'COMMERCE_ACKNOWLEDGEMENT_UNPROVEN',lease_owner:null});
  assert.throws(() => serverFor({acknowledgementSealer:undefined}),TypeError); assert.throws(() => serverFor({acknowledgementSealer:{seal:() => ({})}}),TypeError);
  assert.equal(await deliverUntil(p),'DELIVERED'); assert.equal(await deliverUntil(other),'DELIVERED');
  assert.deepEqual(await snapshot(p),PAID);
});

test('both databases compute the event fingerprint that the services compute', async () => {
  const event={eventVersion:1,referenceId:'r"\\/\u0001é😀',attemptKey:'a,b]',orderId:'o\u007f',paymentRevision:'<&>',fence:Number.MAX_SAFE_INTEGER,intentSeq:1,resultVersion:1,amountMinor:1,currencyCode:'TND',status:'NO_EFFECT',priceApprovalId:'[1]',priceApprovalFingerprint:'a'.repeat(64),syntheticOnly:true};
  for (const [pool,schema] of [[commerceAdmin,'commerce'],[finAdmin,'fin_ledger']])
    assert.equal((await pool.query(`SELECT ${schema}.fin_result_fingerprint($1) f`,[event])).rows[0].f,finResultFingerprint(event));
});

test('a newer request that Commerce rejected still shuts out a delayed older one', async () => {
  const first=await payment('watermark-old'); await fin.reservePayment(first.reservation); await release(first.ids);
  const second=await payment('watermark-new',{order:false,orderId:first.orderId,revision:first.revision}); assert.equal((await fin.reservePayment(second.reservation)).fence,2);
  assert.equal((await commerce.recordMatchedPayment({...second.commerceCommand,amountDueMinor:999,fence:2,intentSeq:2})).reasonCode,'PAYMENT_STATE_MISMATCH');
  assert.equal((await commerce.recordMatchedPayment({...first.commerceCommand,fence:1,intentSeq:1})).reasonCode,'FENCE_STALE');
  // The database keeps the same rule when the application check is bypassed.
  const receipt=(fence) => [`INSERT INTO commerce.synthetic_fin_attempts(reference_id,attempt_key,order_id,revision_before,fence,intent_seq,amount_minor,binding_fingerprint,price_approval_id,price_approval_fingerprint,price_verified_at)
    SELECT $1,$1,$2,$3,$4,$4,400,'f',approval_id,claims_fingerprint,now() FROM commerce.synthetic_price_approvals WHERE order_id=$2`,[id(`watermark-bypass-${fence}`),first.orderId,first.revision,fence]];
  for (const fence of [1,2]) await assert.rejects(attack(commercePools[0],receipt(fence)),{constraint:'receipt_requires_newest_fence'});
  await release(second.ids); assert.equal(await deliverUntil(first),'DELIVERED'); assert.equal(await deliverUntil(second),'DELIVERED');
  const third=await payment('watermark-next',{order:false,orderId:first.orderId,revision:first.revision});
  assert.equal((await flow.execute(third)).fence,3); assert.equal(await deliverUntil(third),'DELIVERED');
});

test('the watermark also holds when the newer request came before the order existed, and under a race', async () => {
  const early=await payment('watermark-early',{order:false});
  assert.equal((await commerce.recordMatchedPayment({...early.commerceCommand,fence:2,intentSeq:2})).reasonCode,'ORDER_NOT_FOUND');
  await commerce.createPaymentState({orderId:early.orderId,paymentRevision:early.revision,currencyCode:'TND',...approvedPrice(early.orderId,1000),syntheticOnly:true});
  const late={...early.commerceCommand,paymentReferenceId:id('watermark-late-ref'),idempotencyKey:id('watermark-late-key')};
  assert.equal((await commerce.recordMatchedPayment({...late,fence:1,intentSeq:1})).reasonCode,'FENCE_STALE');
  const second=new PostgresCommerceStore(commercePools[1],{priceVerifier});
  for (let n=0;n<10;n++) {
    const p=await payment(`watermark-race-${n}`), newer={...p.commerceCommand,paymentReferenceId:id(`watermark-race-${n}-new`),idempotencyKey:id(`watermark-race-${n}-new-key`),amountDueMinor:999,fence:2,intentSeq:2};
    const calls=[() => commerce.recordMatchedPayment({...p.commerceCommand,fence:1,intentSeq:1}),() => second.recordMatchedPayment(newer)];
    const [older,rejected]=n % 2 ? await Promise.all(calls.map(call => call())) : (await Promise.all([...calls].reverse().map(call => call()))).reverse();
    assert.equal(rejected.reasonCode,'PAYMENT_STATE_MISMATCH');
    // Decided first: a receipt. Decided second: stale. Never anything else.
    assert.ok(older.status === 'RECEIPT' || older.reasonCode === 'FENCE_STALE',JSON.stringify(older));
  }
});

test('an exhausted fence refuses the reservation and leaves no hold', async () => {
  const p=await payment('exhausted'), max=Number.MAX_SAFE_INTEGER;
  await finAdmin.query('INSERT INTO fin_ledger.order_fences(order_id,fence_counter) VALUES($1,$2)',[p.orderId,max]);
  assert.equal((await fin.reservePayment(p.reservation)).reasonCode,'FIN_FENCE_EXHAUSTED');
  assert.deepEqual(await snapshot(p),{...HELD,...UNPAID,status:'OPEN',state:null,fence:null,reserved:0});
});
