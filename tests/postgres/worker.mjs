import { createPool } from '../../packages/pg-store/index.mjs';
import { PostgresCommerceStore } from '../../services/commerce-orders/src/postgres-store.mjs';
const pool = createPool(process.env.COMMERCE_DATABASE_URL);
const store = new PostgresCommerceStore(pool);
process.send({ready:true, pid:process.pid});
process.on('message', async (message) => {
  try {
    const command=message.action === 'crashAfterCommit' ? message.input : message;
    const result=await store.recordMatchedPayment(command);
    if (message.action === 'crashAfterCommit') process.kill(process.pid,'SIGKILL');
    process.send({result});
  } catch (error) { process.send({error:error.message}); }
  finally { await pool.end(); process.disconnect(); }
});
