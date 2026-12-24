import { createPool, migrate } from '@c26/pg-store';
import { catalogMigrations } from './migrations.mjs';
const pool = createPool(process.env.CATALOG_DATABASE_URL || process.env.COMMERCE_DATABASE_URL || process.env.CORE_DATABASE_URL);
try { await migrate(pool, 'catalog', catalogMigrations); }
finally { await pool.end(); }
