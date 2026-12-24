import { createPool, migrate } from '@c26/pg-store';
import { commerceMigrations } from './migrations.mjs';
const pool = createPool(process.env.COMMERCE_DATABASE_URL || process.env.CORE_DATABASE_URL);
try { await migrate(pool, 'commerce', commerceMigrations); }
finally { await pool.end(); }
