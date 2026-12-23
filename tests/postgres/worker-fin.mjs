import { readFileSync } from 'node:fs';
import { createPool } from '../../packages/pg-store/index.mjs';
import { createCommerceDecisionClient, createSyntheticFinRuntime } from '../../services/fin-ledger/src/commerce-decision-client.mjs';
import { finHoldSignerFromEnv, finSignerFromEnv, priceVerifierFromEnv } from './signed-fixture.mjs';
const pool = createPool(process.env.FIN_LEDGER_DATABASE_URL);
const decisionPool = createPool(process.env.FIN_DECIDER_DATABASE_URL);
const commerceClient=createCommerceDecisionClient({url:process.env.C26_TEST_COMMERCE_URL,key:readFileSync(process.env.C26_TEST_FIN_KEY),cert:readFileSync(process.env.C26_TEST_FIN_CERT),ca:readFileSync(process.env.C26_TEST_CA)});
const store=createSyntheticFinRuntime({pool,decisionPool,commerceClient,holdSigner:finHoldSignerFromEnv(),resultSigner:finSignerFromEnv(),priceVerifier:priceVerifierFromEnv()});
process.send({ready:true,pid:process.pid});
process.on('message', async (message) => {
  try {
    const method = message.action ?? 'reservePayment';
    if (!['reservePayment','markReconciliationRequired','finalizePayment','releaseAfterConfirmedFailure'].includes(method)) throw new Error('Unsupported test operation');
    const result = await store[method](message.action ? message.input : message);
    if (message.crashAfterCommit) process.kill(process.pid,'SIGKILL');
    process.send({result});
  } catch (error) { process.send({error:error.message}); }
  finally { await pool.end(); await decisionPool.end(); process.disconnect(); }
});
