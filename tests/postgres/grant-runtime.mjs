// Apply least-privilege test grants after migrations; never use against real data.
// One role per responsibility: no role can both ask for a payment and decide it.
import pg from 'pg';
import { RUNTIME_ROLES } from './provision.mjs';

const DELIVERY='state, attempts, lease_owner, lease_token, lease_expires_at, next_attempt_at, last_error, acknowledgement, settled_at';
// SELECT FOR UPDATE needs UPDATE on at least one column; `synthetic_only` is CHECKed true.
const grants = {
  // Creates orders with their signed prices. It sees no request, decision or result.
  c26_commerce_orders: { payment_state:'SELECT,INSERT', synthetic_price_approvals:'INSERT' },
  // Records receipts, each with the FIN message it answers. It cannot create an order
  // or a price, change a balance, a revision or a receipt, or decide without FIN's seal.
  c26_commerce_receipts: { payment_state:'SELECT,UPDATE (synthetic_only)', synthetic_price_approvals:'SELECT', synthetic_fin_inbox:'SELECT', payment_decisions:'SELECT,INSERT',
    synthetic_fin_attempts:'SELECT,INSERT (reference_id, attempt_key, order_id, revision_before, fence, intent_seq, amount_minor, binding_fingerprint, price_approval_id, price_approval_fingerprint, price_verified_at)' },
  // Applies FIN results. It cannot create orders, prices or receipts.
  c26_commerce_inbox: { schema_migrations:'SELECT', synthetic_price_approvals:'SELECT', payment_decisions:'SELECT,INSERT',
    synthetic_fin_inbox:'SELECT,INSERT (reference_id, result_version, payload_fingerprint, payload, applied_result)',
    payment_state:'SELECT,UPDATE (payment_revision, paid_minor, due_minor)', synthetic_fin_attempts:'SELECT,UPDATE (result_version, terminal)' },
  // Creates references and holds. It has no terminal column, effect or event, and
  // cannot name a fence: the ledger issues it.
  c26_fin_app: { schema_migrations:'SELECT', order_fences:'SELECT', synthetic_movements:'SELECT', collection_matches:'SELECT', synthetic_terminal_outbox:'SELECT', synthetic_outbox_deliveries:'SELECT',
    idempotency:'SELECT,INSERT,UPDATE (result)', payment_references:'SELECT,INSERT,UPDATE (status)', vouchers:'SELECT,UPDATE (reserved_minor)', supplement_evidence:'SELECT,UPDATE (synthetic_only)',
    payment_reservations:'SELECT,INSERT (reference_id, attempt_key, voucher_id, voucher_minor, evidence_ref, supplement_minor, state),UPDATE (reconciliation_required)' },
  // Records FIN's decision and publishes it. It cannot open a reference or a hold.
  c26_fin_decider: { idempotency:'SELECT,UPDATE (result)', payment_references:'SELECT,UPDATE (status)', vouchers:'SELECT,UPDATE (balance_minor, reserved_minor)', supplement_evidence:'SELECT,UPDATE (synthetic_only)',
    payment_reservations:'SELECT,UPDATE (state, reconciliation_required, commerce_fingerprint, commerce_match, finalized_result, release_decision, release_result)',
    synthetic_movements:'SELECT,INSERT', collection_matches:'SELECT,INSERT', synthetic_terminal_outbox:'SELECT,INSERT (reference_id, result_version, attempt_key, fence, intent_seq, payload, key_id, signature, seal)',
    synthetic_outbox_deliveries:'SELECT,INSERT (reference_id, result_version)' },
  // Sends events. It sees no voucher or reservation.
  c26_fin_delivery: { synthetic_terminal_outbox:'SELECT', synthetic_outbox_deliveries:`SELECT,UPDATE (${DELIVERY})` },
  // Identity runtime: accounts and sessions surface only. No DELETE, no DDL.
  c26_identity_app: { schema_migrations:'SELECT', accounts:'SELECT,INSERT,UPDATE', otp_challenges:'SELECT,INSERT,UPDATE', sessions:'SELECT,INSERT,UPDATE', passkey_credentials:'SELECT,INSERT,UPDATE', passkey_challenges:'SELECT,INSERT,UPDATE', recovery_codes:'SELECT,INSERT,UPDATE', recovery_requests:'SELECT,INSERT,UPDATE', recovery_enrollment_tokens:'SELECT,INSERT,UPDATE', account_roles:'SELECT,INSERT,UPDATE' },
  // Audit runtime: append-only. SELECT+INSERT only — no UPDATE, no DELETE, no DDL.
  c26_audit_app: { schema_migrations:'SELECT', audit_events:'SELECT,INSERT' },
};
for (const [variable,schema] of [['COMMERCE_MIGRATION_DATABASE_URL','commerce'],['FIN_LEDGER_MIGRATION_DATABASE_URL','fin_ledger'],['IDENTITY_MIGRATION_DATABASE_URL','identity'],['AUDIT_MIGRATION_DATABASE_URL','audit']]) {
  const url=process.env[variable];
  if (!url || process.env.C26_ALLOW_DISPOSABLE_POSTGRES_SETUP !== '1') throw new Error('Explicit disposable PostgreSQL setup opt-in required');
  if (!['127.0.0.1','localhost','::1','[::1]'].includes(new URL(url).hostname)) throw new Error('Only local disposable databases are allowed');
  const client = new pg.Client({connectionString:url}); await client.connect();
  try {
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    for (const role of RUNTIME_ROLES[schema]) {
      await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA ${schema} FROM ${role}`);
      await client.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
      for (const [table,privileges] of Object.entries(grants[role])) await client.query(`GRANT ${privileges} ON ${schema}.${table} TO ${role}`);
    }
  } finally { await client.end(); }
}
