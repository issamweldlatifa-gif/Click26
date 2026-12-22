import { createPool, migrate } from '../../../packages/pg-store/index.mjs';
import { commerceMigrations } from './migrations.mjs';
const pool = createPool(process.env.COMMERCE_DATABASE_URL);
try { await migrate(pool, 'commerce', commerceMigrations); }
finally { await pool.end(); }
