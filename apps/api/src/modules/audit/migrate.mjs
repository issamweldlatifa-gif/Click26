import { createPool, migrate } from '@c26/pg-store';
import { auditMigrations } from './migrations.mjs';
const pool = createPool(process.env.AUDIT_DATABASE_URL || process.env.CORE_DATABASE_URL || process.env.AUDIT_MIGRATION_DATABASE_URL);
try { await migrate(pool, 'audit', auditMigrations); }
finally { await pool.end(); }
