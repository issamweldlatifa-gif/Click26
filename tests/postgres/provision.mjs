// ONLY for an isolated local PostgreSQL used by CI/test; creates test roles/databases.
import pg from 'pg';
const url = process.env.PG_TEST_ADMIN_URL;
if (!url || process.env.C26_ALLOW_DISPOSABLE_POSTGRES_SETUP !== '1') throw new Error('Explicit disposable PostgreSQL setup opt-in required');
const parsed = new URL(url);
if (!['127.0.0.1','localhost','::1','[::1]'].includes(parsed.hostname)) throw new Error('Test provisioner only accepts a local database');
const admin = new pg.Client({connectionString:url});
await admin.connect();
try {
  for (const [role,db] of [['c26_commerce_app','c26_ci_commerce'],['c26_fin_app','c26_ci_fin']]) {
    if (!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role])).rowCount)
      await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD 'local_test_only'`);
    if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[db])).rowCount)
      await admin.query(`CREATE DATABASE ${db}`);
    await admin.query(`REVOKE CONNECT ON DATABASE ${db} FROM PUBLIC`);
    await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${role}`);
  }
} finally { await admin.end(); }
