// Synthetic-only isolated process that kills itself around one database commit.
import { readFileSync } from 'node:fs';
import { createPool } from '../../packages/pg-store/index.mjs';
import { PostgresCommerceReceiptStore } from '../../services/commerce-orders/src/postgres-store.mjs';
import { SyntheticFinInbox } from '../../services/commerce-orders/src/synthetic-fin-inbox.mjs';
import { createFinResultVerifier } from '../../packages/shared-utils/fin-result-event.mjs';
import { PostgresFinLedgerStore } from '../../services/fin-ledger/src/postgres-store.mjs';
import { TerminalOutbox, createFinResultDeliveryWorker } from '../../services/fin-ledger/src/terminal-outbox.mjs';
import { createCommerceDecisionClient } from '../../services/fin-ledger/src/commerce-decision-client.mjs';
import { FIN_KEY_ID, finHoldVerifierFromEnv, finSignerFromEnv, noEffectVerifierFromEnv, priceVerifierFromEnv } from './signed-fixture.mjs';

const die = () => { process.kill(process.pid,'SIGKILL'); return new Promise(() => {}); };
// `at` is 'before' (statement never sent) or 'after' (its commit is durable).
function crashing(pool, {match,at}) {
  const wrap = (query) => async (text,...rest) => {
    const hit=match.test(typeof text === 'string' ? text : text.text);
    if (hit && at === 'before') return die();
    const result=await query(text,...rest);
    return hit ? die() : result;
  };
  return {query:wrap(pool.query.bind(pool)),connect:async () => {
    const client=await pool.connect();
    return {query:wrap(client.query.bind(client)),release:() => client.release()};
  }};
}
process.on('message', async ({step,at,input}) => {
  // Each step runs under the role that owns it.
  const url={reserve:'FIN_LEDGER_DATABASE_URL',receipt:'COMMERCE_RECEIPTS_DATABASE_URL',finalize:'FIN_DECIDER_DATABASE_URL',release:'FIN_DECIDER_DATABASE_URL',
    claim:'FIN_DELIVERY_DATABASE_URL',apply:'COMMERCE_INBOX_DATABASE_URL',settle:'FIN_DELIVERY_DATABASE_URL'}[step];
  const match={claim:/WITH due/,settle:/state='DELIVERED'/}[step] ?? /^COMMIT$/;
  const pool=crashing(createPool(process.env[url]),{match,at});
  const client=() => createCommerceDecisionClient({url:process.env.C26_TEST_COMMERCE_URL,key:readFileSync(process.env.C26_TEST_FIN_KEY),cert:readFileSync(process.env.C26_TEST_FIN_CERT),ca:readFileSync(process.env.C26_TEST_CA)});
  const fin=() => new PostgresFinLedgerStore(pool,{decisionPool:pool,commerceClient:client(),resultSigner:finSignerFromEnv(),priceVerifier:priceVerifierFromEnv(),noEffectVerifier:noEffectVerifierFromEnv()});
  const deliver=() => createFinResultDeliveryWorker({outbox:new TerminalOutbox(pool),commerceClient:client(),owner:`crash-${process.pid}`,leaseMs:150}).runOnce();
  const steps={reserve:() => fin().reservePayment(input),receipt:() => new PostgresCommerceReceiptStore(pool,{priceVerifier:priceVerifierFromEnv(),finHoldVerifier:finHoldVerifierFromEnv()}).recordReceipt(input),
    finalize:() => fin().finalizePayment(input),release:() => fin().releaseAfterConfirmedFailure(input),
    apply:() => new SyntheticFinInbox(pool,{priceVerifier:priceVerifierFromEnv(),finResultVerifier:createFinResultVerifier({publicKeyPem:process.env.C26_TEST_FIN_RESULT_PUBLIC_KEY,keyId:FIN_KEY_ID})}).applyResult(input),
    claim:deliver,settle:deliver};
  // Reaching the end means the crash point was never hit: report it as a failure.
  try { process.send({unexpected:await steps[step]()}); } catch (error) { process.send({error:error.message}); }
  process.exit(1);
});
process.send({ready:true});
