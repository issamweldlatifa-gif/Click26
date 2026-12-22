import { requireId, requireMinor } from '../../../packages/pg-store/index.mjs';
import { finResultFingerprint } from '../../../packages/shared-utils/fin-result-event.mjs';
import { isCommerceDecisionClient } from './commerce-decision-client.mjs';

// At-least-once delivery of FIN's signed terminal events. Commerce's inbox is
// idempotent, so a repeat after a lost answer is safe. Events of one order go in
// outbox order: a later one waits until the earlier one is delivered.
// Synthetic sandbox only.

const positive = (value, name) => { requireMinor(value, name, false); return value; };

export class TerminalOutbox {
  constructor(pool) { this.pool = pool; }

  // Leases one due event. SKIP LOCKED keeps two workers off the same row, and an
  // expired lease is taken over under a new token.
  async claim({ owner, leaseMs }) {
    requireId(owner, 'owner'); positive(leaseMs, 'leaseMs');
    const { rows } = await this.pool.query(`WITH due AS MATERIALIZED (
        SELECT d.reference_id,d.result_version FROM fin_ledger.synthetic_outbox_deliveries d
        JOIN fin_ledger.synthetic_terminal_outbox o USING (reference_id,result_version)
        WHERE d.state='PENDING' AND d.next_attempt_at <= clock_timestamp() AND (d.lease_expires_at IS NULL OR d.lease_expires_at <= clock_timestamp())
          AND NOT EXISTS (SELECT 1 FROM fin_ledger.synthetic_terminal_outbox eo
            JOIN fin_ledger.synthetic_outbox_deliveries ed USING (reference_id,result_version)
            WHERE eo.payload->>'orderId'=o.payload->>'orderId' AND eo.outbox_seq < o.outbox_seq AND ed.state <> 'DELIVERED')
        ORDER BY o.outbox_seq FOR UPDATE OF d SKIP LOCKED LIMIT 1)
      UPDATE fin_ledger.synthetic_outbox_deliveries d
      SET lease_owner=$1,lease_token=d.lease_token+1,lease_expires_at=clock_timestamp()+$2*interval '1 millisecond',attempts=d.attempts+1
      FROM due JOIN fin_ledger.synthetic_terminal_outbox o USING (reference_id,result_version)
      WHERE d.reference_id=due.reference_id AND d.result_version=due.result_version
      RETURNING d.reference_id,d.result_version,d.lease_token,d.attempts,o.payload,o.key_id,o.signature,o.seal`, [owner,leaseMs]);
    if (!rows.length) return null;
    const row = rows[0];
    return { referenceId:row.reference_id, resultVersion:Number(row.result_version), leaseToken:Number(row.lease_token), attempts:row.attempts,
      envelope:{ keyId:row.key_id, event:row.payload, signature:row.signature, seal:row.seal } };
  }

  // Each transition requires the current token, so a worker that lost its lease
  // cannot overwrite the outcome recorded by its successor.
  async #settle(lease, assignments, values) {
    const { rowCount } = await this.pool.query(`UPDATE fin_ledger.synthetic_outbox_deliveries
      SET lease_owner=NULL,lease_expires_at=NULL,${assignments}
      WHERE reference_id=$1 AND result_version=$2 AND lease_token=$3 AND lease_owner IS NOT NULL AND state='PENDING'`,
    [lease.referenceId,lease.resultVersion,lease.leaseToken,...values]);
    return rowCount === 1;
  }
  // The database accepts this only with Commerce's seal for this exact event, so
  // the delivery role cannot invent it. UNPROVEN leaves the event leased.
  async markDelivered(lease, acknowledgement) {
    try { return await this.#settle(lease, "state='DELIVERED',settled_at=clock_timestamp(),last_error=NULL,acknowledgement=$4::jsonb", [JSON.stringify(acknowledgement)]); }
    catch (error) { if (error.constraint === 'delivery_requires_commerce_ack') return 'UNPROVEN'; throw error; }
  }
  markBlocked(lease, reasonCode) {
    return this.#settle(lease, "state='BLOCKED',settled_at=clock_timestamp(),last_error=$4", [String(reasonCode).slice(0, 200)]);
  }
  scheduleRetry(lease, delayMs, reason) {
    return this.#settle(lease, "next_attempt_at=clock_timestamp()+$4*interval '1 millisecond',last_error=$5", [positive(delayMs, 'delayMs'),String(reason).slice(0, 200)]);
  }

  // Explicit operator action after the cause of a refusal has been reviewed.
  async requeueBlocked({ referenceId, resultVersion }) {
    requireId(referenceId, 'referenceId'); positive(resultVersion, 'resultVersion');
    const { rowCount } = await this.pool.query(`UPDATE fin_ledger.synthetic_outbox_deliveries SET state='PENDING',settled_at=NULL,next_attempt_at=clock_timestamp()
      WHERE reference_id=$1 AND result_version=$2 AND state='BLOCKED'`, [referenceId,resultVersion]);
    return rowCount === 1;
  }
}

// A transport failure or an unusable answer is always retried, without limit but
// with bounded backoff. An explicit refusal is BLOCKED for review, never dropped.
// Neither outcome changes a reservation or FIN's decision.
export function createFinResultDeliveryWorker({ outbox, commerceClient, owner, leaseMs = 30000, baseDelayMs = 1000, maxDelayMs = 300000 } = {}) {
  if (!(outbox instanceof TerminalOutbox) || !isCommerceDecisionClient(commerceClient)) throw new TypeError('Delivery requires the FIN outbox and an authenticated Commerce client');
  requireId(owner, 'owner');
  for (const [name, value] of Object.entries({ leaseMs, baseDelayMs, maxDelayMs })) positive(value, name);

  // Delivers at most one event. Returns null when nothing is due.
  async function runOnce() {
    const lease = await outbox.claim({ owner, leaseMs });
    if (!lease) return null;
    const { referenceId, resultVersion } = lease;
    const report = (outcome, recorded) => ({ outcome: recorded ? outcome : 'LEASE_LOST', referenceId, resultVersion });
    let answer, failure = 'UNRECOGNIZED_ANSWER';
    try { answer = await commerceClient.deliverFinResult(lease.envelope); }
    catch (error) { failure = error.message; }
    if (answer?.status === 'APPLIED' && answer.referenceId === referenceId && answer.resultVersion === resultVersion &&
        answer.eventFingerprint === finResultFingerprint(lease.envelope.event)) {
      const recorded = await outbox.markDelivered(lease, answer);
      if (recorded !== 'UNPROVEN') return report('DELIVERED', recorded);
      failure = 'COMMERCE_ACKNOWLEDGEMENT_UNPROVEN';
    }
    if (answer?.status === 'REJECTED' && typeof answer.reasonCode === 'string') {
      if (answer.reasonCode !== 'FIN_RESULT_VERSION_GAP') return report('BLOCKED', await outbox.markBlocked(lease, answer.reasonCode));
      failure = answer.reasonCode;
    }
    const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.min(lease.attempts - 1, 30));
    return report('RETRY', await outbox.scheduleRetry(lease, delay, failure));
  }

  // Polls until aborted. A database error is reported and retried: an event that
  // was leased at that moment becomes due again when its lease expires.
  async function run({ signal, idleMs = 1000, onError = () => {} }) {
    if (!(signal instanceof AbortSignal)) throw new TypeError('An AbortSignal is required');
    while (!signal.aborted) {
      let outcome = null;
      try { outcome = await runOnce(); } catch (error) { onError(error); }
      if (!outcome && !signal.aborted) await new Promise((resolve) => {
        const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
        const timer = setTimeout(done, idleMs);
        signal.addEventListener('abort', done);
      });
    }
  }
  return Object.freeze({ runOnce, run });
}
