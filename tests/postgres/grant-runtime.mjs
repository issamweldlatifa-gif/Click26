// Apply least-privilege test grants after migrations; never use against real data.
import pg from 'pg';
const configurations = [
  [process.env.COMMERCE_MIGRATION_DATABASE_URL,'commerce','c26_commerce_app', {
    idempotency:'SELECT,INSERT,UPDATE', payment_state:'SELECT,INSERT', payment_matches:'SELECT,INSERT', payment_decisions:'SELECT,INSERT', synthetic_fin_attempts:'SELECT,INSERT', synthetic_price_approvals:'SELECT,INSERT', synthetic_fin_inbox:'SELECT,INSERT', schema_migrations:'SELECT',
  }],
  [process.env.FIN_LEDGER_MIGRATION_DATABASE_URL,'fin_ledger','c26_fin_app', {
    idempotency:'SELECT,INSERT,UPDATE', vouchers:'SELECT,INSERT,UPDATE', payment_references:'SELECT,INSERT',
    supplement_evidence:'SELECT,INSERT', payment_reservations:'SELECT,INSERT,UPDATE', synthetic_movements:'SELECT,INSERT',
    collection_matches:'SELECT,INSERT', synthetic_terminal_outbox:'SELECT,INSERT', synthetic_outbox_deliveries:'SELECT,INSERT', schema_migrations:'SELECT',
  }],
];
for (const [url,schema,role,tables] of configurations) {
  if (!url || process.env.C26_ALLOW_DISPOSABLE_POSTGRES_SETUP !== '1') throw new Error('Explicit disposable PostgreSQL setup opt-in required');
  if (!['127.0.0.1','localhost','::1','[::1]'].includes(new URL(url).hostname)) throw new Error('Only local disposable databases are allowed');
  const client = new pg.Client({connectionString:url}); await client.connect();
  try {
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA ${schema} FROM ${role}`);
    await client.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    for (const [table,privileges] of Object.entries(tables)) await client.query(`GRANT ${privileges} ON ${schema}.${table} TO ${role}`);
    // SELECT FOR UPDATE requires UPDATE on at least one column. This flag is CHECKed true.
    if (schema === 'commerce') {
      // The signed price and the receipt binding cannot be changed at run time.
      await client.query(`GRANT UPDATE (payment_revision, paid_minor, due_minor) ON commerce.payment_state TO ${role}`);
      await client.query(`GRANT UPDATE (result_version, terminal) ON commerce.synthetic_fin_attempts TO ${role}`);
    }
    if (schema === 'fin_ledger') {
      await client.query(`GRANT UPDATE (state, attempts, lease_owner, lease_token, lease_expires_at, next_attempt_at, last_error, acknowledgement, settled_at) ON fin_ledger.synthetic_outbox_deliveries TO ${role}`);
      await client.query(`GRANT UPDATE (synthetic_only) ON fin_ledger.supplement_evidence TO ${role}`);
      await client.query(`GRANT UPDATE (status, fence_counter, intent_counter) ON fin_ledger.payment_references TO ${role}`);
    }
  } finally { await client.end(); }
}
