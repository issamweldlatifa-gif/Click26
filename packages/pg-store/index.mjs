import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

export function createPool(connectionString) {
  if (!connectionString) throw new Error('A service-owned PostgreSQL connection string is required');
  // Bounded pool with timeouts: a dead database must fail queries fast
  // instead of hanging requests forever (works behind Supabase pgbouncer).
  return new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

export async function transaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Schema names are a closed set, never interpolated from configuration.
export const ALLOWED_SCHEMAS = Object.freeze(['commerce', 'fin_ledger', 'identity', 'audit', 'catalog']);

export async function migrate(pool, schema, migrations) {
  if (!ALLOWED_SCHEMAS.includes(schema)) throw new Error('Unknown service schema');
  if (!Array.isArray(migrations)) migrations = [{ version: '001', url: migrations }];
  let last = '';
  for (const item of migrations) {
    if (!/^\d{3}$/.test(item.version) || item.version <= last) throw new Error('Migration versions must be unique and ordered');
    last = item.version;
  }
  await transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`click26:migration:${schema}`]);
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await client.query(`CREATE TABLE IF NOT EXISTS ${schema}.schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const existing = await client.query(`SELECT version, checksum FROM ${schema}.schema_migrations ORDER BY version`);
    const known = new Set(migrations.map((m) => m.version));
    if (existing.rows.some((row) => !known.has(row.version))) throw new Error(`${schema} contains an unknown migration`);
    const prior = new Map(existing.rows.map((row) => [row.version, row.checksum]));
    let missing = false;
    for (const {version, url} of migrations) {
      const sql = await readFile(url, 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      if (prior.has(version)) {
        if (missing || prior.get(version) !== checksum) throw new Error(`${schema} migration ${version} checksum or order mismatch`);
      } else {
        missing = true;
        await client.query(sql);
        await client.query(`INSERT INTO ${schema}.schema_migrations (version, checksum) VALUES ($1, $2)`, [version, checksum]);
      }
    }
  });
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function fingerprint(value) {
  return createHash('sha256').update(canonical(value)).digest('hex');
}

export function requireId(value, name) {
  if (typeof value !== 'string' || !value.length || value.trim() !== value || /\s/.test(value)) throw new TypeError(`${name} must be an opaque ID`);
}

export function requireMinor(value, name, allowZero = true) {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) throw new TypeError(`${name} must be safe minor units`);
}

// The insert serializes same-key callers, including separate service processes.
export async function idempotent(client, schema, key, request, action) {
  requireId(key, 'idempotencyKey');
  const hash = fingerprint(request);
  const inserted = await client.query(`INSERT INTO ${schema}.idempotency (key, fingerprint) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING key`, [key, hash]);
  if (!inserted.rowCount) {
    const prior = await client.query(`SELECT fingerprint, result FROM ${schema}.idempotency WHERE key = $1 FOR UPDATE`, [key]);
    if (prior.rows[0].fingerprint !== hash) return { status: 'REJECTED', reasonCode: 'IDEMPOTENCY_PAYLOAD_CONFLICT' };
    if (prior.rows[0].result === null) throw new Error('Incomplete committed idempotency record');
    return prior.rows[0].result;
  }
  const result = await action();
  await client.query(`UPDATE ${schema}.idempotency SET result = $2::jsonb WHERE key = $1`, [key, JSON.stringify(result)]);
  return result;
}
