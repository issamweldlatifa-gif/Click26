import { createPool, migrate } from '@c26/pg-store';
import { identityMigrations } from './migrations.mjs';
const pool = createPool(process.env.IDENTITY_DATABASE_URL || process.env.CORE_DATABASE_URL || process.env.IDENTITY_MIGRATION_DATABASE_URL);
try { await migrate(pool, 'identity', identityMigrations); }
finally { await pool.end(); }
