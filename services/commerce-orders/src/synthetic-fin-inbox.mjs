import { randomUUID } from 'node:crypto';
import { transaction } from '../../../packages/pg-store/index.mjs';
import { FinTerminalStatus, finResultFingerprint, isFinResultVerifier } from '../../../packages/shared-utils/fin-result-event.mjs';
import { isSignedPriceApprovalVerifier } from '../../../packages/shared-utils/signed-price-approval.mjs';
import { lockOrderFences, readVerifiedPrice } from './postgres-store.mjs';

const rejected = (reasonCode) => ({ status: 'REJECTED', reasonCode });
// Aborts the transaction, so a refusal never leaves a partial tombstone.
class Refusal extends Error { constructor(reasonCode) { super(reasonCode); this.reasonCode = reasonCode; } }

// Applies FIN's signed terminal result exactly once and always records the signed
// event itself, also when there is no receipt to apply it to. The binding and the price
// evidence come from the RECEIPT that Commerce itself recorded, and the source is
// proved by the FIN signature, not by a callback. Synthetic sandbox only.
export class SyntheticFinInbox {
  #finResultVerifier;
  #priceVerifier;
  constructor(pool, { finResultVerifier, priceVerifier } = {}) {
    if (!isFinResultVerifier(finResultVerifier) || !isSignedPriceApprovalVerifier(priceVerifier)) {
      throw new TypeError('Signed FIN result and price approval verifiers are required');
    }
    this.pool = pool;
    this.#finResultVerifier = finResultVerifier;
    this.#priceVerifier = priceVerifier;
  }

  async applyResult(envelope) {
    const event = this.#finResultVerifier.open(envelope);
    if (!event) return rejected('FIN_RESULT_UNVERIFIED');
    const { keyId, signature, seal } = envelope;
    try { return await transaction(this.pool, (client) => this.#apply(client, event, { keyId, event, signature, seal })); }
    catch (error) {
      if (error instanceof Refusal) return rejected(error.reasonCode);
      if (error.constraint === 'inbox_requires_fin_seal') return rejected('FIN_RESULT_SEAL_INVALID');
      throw error;
    }
  }

  async #apply(client, event, sealed) {
    const hash = finResultFingerprint(event);
    const succeeded = event.status === FinTerminalStatus.Succeeded;
    // Same lock order as recordMatchedPayment: idempotency key, then reference.
    // Claiming the key closes the race with a receipt request still in flight.
    const claimed = !succeeded && (await client.query(`INSERT INTO commerce.idempotency (key,fingerprint) VALUES ($1,$2)
      ON CONFLICT DO NOTHING RETURNING key`, [event.attemptKey,`fin-terminal:${hash}`])).rowCount > 0;
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`commerce:reference:${event.referenceId}`]);
    const previous = (await client.query('SELECT * FROM commerce.synthetic_fin_inbox WHERE reference_id=$1 AND result_version=$2', [event.referenceId,event.resultVersion])).rows[0];
    if (previous) { if (previous.payload_fingerprint === hash) return previous.applied_result; throw new Refusal('FIN_RESULT_VERSION_CONFLICT'); }
    const attempt = (await client.query('SELECT * FROM commerce.synthetic_fin_attempts WHERE reference_id=$1 FOR UPDATE', [event.referenceId])).rows[0];
    if (!attempt) return this.#recordWithoutReceipt(client, event, sealed, hash, claimed, succeeded);
    if (attempt.attempt_key !== event.attemptKey || attempt.order_id !== event.orderId || attempt.revision_before !== event.paymentRevision ||
        Number(attempt.fence) !== event.fence || Number(attempt.intent_seq) !== event.intentSeq || Number(attempt.amount_minor) !== event.amountMinor ||
        attempt.price_approval_id !== event.priceApprovalId || attempt.price_approval_fingerprint !== event.priceApprovalFingerprint) throw new Refusal('FIN_RESULT_BINDING_MISMATCH');
    if (attempt.terminal) throw new Refusal('FIN_RESULT_ALREADY_TERMINAL');
    if (event.resultVersion !== Number(attempt.result_version) + 1) throw new Refusal('FIN_RESULT_VERSION_GAP');
    const state = (await client.query('SELECT * FROM commerce.payment_state WHERE order_id=$1 FOR UPDATE', [event.orderId])).rows[0];
    if (!state || state.payment_revision !== attempt.revision_before || state.currency_code !== event.currencyCode ||
        state.price_approval_id !== attempt.price_approval_id || (succeeded && Number(state.due_minor) < event.amountMinor)) throw new Refusal('PAYMENT_STATE_MISMATCH');
    if (succeeded) {
      // Checked as of the receipt: a later expiry must not strand a final result.
      const evidence = await readVerifiedPrice(client, this.#priceVerifier, { orderId: event.orderId, approvalId: attempt.price_approval_id, at: attempt.price_verified_at });
      if (!evidence || evidence.fingerprint !== event.priceApprovalFingerprint || evidence.finalTotalMinor !== Number(state.total_minor)) throw new Refusal('FINAL_PRICE_UNVERIFIED');
    }
    const revision = `payment-revision-${randomUUID()}`;
    const updated = (await client.query(`UPDATE commerce.payment_state SET paid_minor=paid_minor+$1,due_minor=due_minor-$1,payment_revision=$2
      WHERE order_id=$3 RETURNING paid_minor,due_minor`, [succeeded ? event.amountMinor : 0,revision,event.orderId])).rows[0];
    const result = { status:'APPLIED', referenceId:event.referenceId, resultVersion:event.resultVersion, finStatus:event.status, eventFingerprint:hash,
      effect:succeeded ? 'PAID' : 'NONE', paymentRevision:revision, paidToDateMinor:Number(updated.paid_minor), amountDueMinor:Number(updated.due_minor), syntheticOnly:true };
    await this.#record(client, sealed, hash, result);
    await client.query('UPDATE commerce.synthetic_fin_attempts SET result_version=$2,terminal=true WHERE reference_id=$1', [event.referenceId,event.resultVersion]);
    return result;
  }

  #record(client, sealed, hash, result) {
    return client.query(`INSERT INTO commerce.synthetic_fin_inbox(reference_id,result_version,payload_fingerprint,payload,applied_result)
      VALUES($1,$2,$3,$4::jsonb,$5::jsonb)`, [result.referenceId,result.resultVersion,hash,JSON.stringify(sealed),JSON.stringify(result)]);
  }

  // A no-effect result can arrive when Commerce rejected the request, or never
  // received it. The payment state does not change, but the signed event is
  // recorded like any other result, and an unknown reference is closed so that a
  // delayed request cannot open a receipt for a reference FIN already released.
  async #recordWithoutReceipt(client, event, sealed, hash, claimed, succeeded) {
    if (succeeded) throw new Refusal('FIN_RESULT_BINDING_MISMATCH');
    if (event.resultVersion !== 1) throw new Refusal('FIN_RESULT_VERSION_GAP');
    // Serializes with a receipt request of another reference of the same order.
    await lockOrderFences(client, event.orderId);
    await client.query('SELECT 1 FROM commerce.payment_state WHERE order_id=$1 FOR UPDATE', [event.orderId]);
    const decision = (await client.query('SELECT * FROM commerce.payment_decisions WHERE payment_reference_id=$1', [event.referenceId])).rows[0];
    if (decision) {
      if (claimed || decision.result.status !== 'REJECTED' || decision.idempotency_key !== event.attemptKey || decision.order_id !== event.orderId ||
          decision.revision_before !== event.paymentRevision || Number(decision.amount_minor) !== event.amountMinor ||
          Number(decision.fence) !== event.fence || Number(decision.intent_seq) !== event.intentSeq ||
          (decision.result.eventFingerprint !== undefined && decision.result.eventFingerprint !== hash)) throw new Refusal('FIN_RESULT_BINDING_MISMATCH');
    } else {
      if (!claimed) throw new Refusal('FIN_RESULT_BINDING_MISMATCH');
      const closed = { status:'REJECTED', reasonCode:'FIN_ALREADY_TERMINAL', eventFingerprint:hash };
      await client.query('UPDATE commerce.idempotency SET result=$2::jsonb WHERE key=$1', [event.attemptKey,JSON.stringify(closed)]);
      await client.query(`INSERT INTO commerce.payment_decisions
        (payment_reference_id,idempotency_key,order_id,revision_before,amount_minor,currency_code,request_fingerprint,result,fence,intent_seq)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
      [event.referenceId,event.attemptKey,event.orderId,event.paymentRevision,event.amountMinor,event.currencyCode,`fin-terminal:${hash}`,JSON.stringify(closed),event.fence,event.intentSeq]);
    }
    const result = { status:'APPLIED', referenceId:event.referenceId, resultVersion:event.resultVersion, finStatus:event.status,
      eventFingerprint:hash, effect:'NONE', receiptRecorded:false, syntheticOnly:true };
    await this.#record(client, sealed, hash, result);
    return result;
  }
}
