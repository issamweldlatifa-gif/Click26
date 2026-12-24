// ONLY for an isolated local PostgreSQL used by CI/test; creates test roles/databases.
import { pathToFileURL } from 'node:url';
import pg from 'pg';

export const RUNTIME_ROLES = Object.freeze({
  commerce: ['c26_commerce_orders','c26_commerce_receipts','c26_commerce_inbox'],
  fin_ledger: ['c26_fin_app','c26_fin_decider','c26_fin_delivery'],
  identity: ['c26_identity_app'],
  audit: ['c26_audit_app'],
});

// Test-only credentials: each role has its own, so one role's cannot open another.
export const testPassword = (role) => `local_test_only_${role}`;

async function provision() {
  const url = process.env.PG_TEST_ADMIN_URL;
  if (!url || process.env.C26_ALLOW_DISPOSABLE_POSTGRES_SETUP !== '1') throw new Error('Explicit disposable PostgreSQL setup opt-in required');
  if (!['127.0.0.1','localhost','::1','[::1]'].includes(new URL(url).hostname)) throw new Error('Test provisioner only accepts a local database');
  const admin = new pg.Client({connectionString:url});
  await admin.connect();
  try {
    for (const [db,roles] of [['c26_ci_commerce',RUNTIME_ROLES.commerce],['c26_ci_fin',RUNTIME_ROLES.fin_ledger],['c26_ci_identity',RUNTIME_ROLES.identity],['c26_ci_audit',RUNTIME_ROLES.audit],['c26_ci_catalog',[]]]) {
      if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[db])).rowCount) await admin.query(`CREATE DATABASE ${db}`);
      await admin.query(`REVOKE CONNECT ON DATABASE ${db} FROM PUBLIC`);
      for (const role of roles) {
        // A local cluster can already hold this name from the development role
        // provisioning (packages/pg-store/provision-dev-roles.mjs creates c26_audit_app).
        // An existing role is therefore made login-capable with the test password
        // instead of being skipped, or every test connection would fail with 28P01.
        if (!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role])).rowCount)
          await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${testPassword(role)}'`);
        else
          await admin.query(`ALTER ROLE ${role} LOGIN PASSWORD '${testPassword(role)}'`);
        await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${role}`);
      }
    }
    // Replaced by the orders and receipts roles; it combined both.
    if ((await admin.query("SELECT 1 FROM pg_roles WHERE rolname='c26_commerce_app'")).rowCount) await admin.query('ALTER ROLE c26_commerce_app NOLOGIN PASSWORD NULL');
  } finally { await admin.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await provision();
