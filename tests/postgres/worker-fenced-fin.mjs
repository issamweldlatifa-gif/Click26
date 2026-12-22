// Synthetic-only isolated-process fixture. No production authority is configured.
import { createPool } from '../../packages/pg-store/index.mjs';
import { PostgresFinLedgerStore } from '../../services/fin-ledger/src/postgres-store.mjs';
const pool = createPool(process.env.FIN_LEDGER_DATABASE_URL);
const store = new PostgresFinLedgerStore(pool, {finAuthority:{decideNoEffect:async () => ({status:'UNKNOWN'})}});
process.send({ready:true,pid:process.pid});
process.on('message', async (message) => {
  try {
    const result=await store.reservePayment(message.input);
    if (message.crashAfterCommit) process.kill(process.pid,'SIGKILL');
    process.send({result});
  } catch (error) { process.send({error:error.message}); }
  finally { await pool.end(); process.disconnect(); }
});
