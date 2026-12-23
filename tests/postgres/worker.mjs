import { createPool } from '../../packages/pg-store/index.mjs';
import { PostgresCommerceReceiptStore } from '../../services/commerce-orders/src/postgres-store.mjs';
import { finHoldVerifierFromEnv, priceVerifierFromEnv } from './signed-fixture.mjs';
const pool = createPool(process.env.COMMERCE_RECEIPTS_DATABASE_URL);
const store = new PostgresCommerceReceiptStore(pool,{priceVerifier:priceVerifierFromEnv(),finHoldVerifier:finHoldVerifierFromEnv()});
process.send({ready:true, pid:process.pid});
process.on('message', async (message) => {
  try {
    const command=message.action === 'crashAfterCommit' ? message.input : message;
    const result=await store.recordReceipt(command);
    if (message.action === 'crashAfterCommit') process.kill(process.pid,'SIGKILL');
    process.send({result});
  } catch (error) { process.send({error:error.message}); }
  finally { await pool.end(); process.disconnect(); }
});
