import { createPool, migrate } from '@c26/pg-store';
import { finMigrations } from './migrations.mjs';
const pool = createPool(process.env.FIN_LEDGER_DATABASE_URL);
try { await migrate(pool, 'fin_ledger', finMigrations); }
finally { await pool.end(); }
