import { requireId, requireMinor, transaction } from '../../../packages/pg-store/index.mjs';
import { finHoldFingerprint, isFinHoldVerifier } from '../../../packages/shared-utils/fin-hold-statement.mjs';
import { isSignedPriceApprovalVerifier } from '../../../packages/shared-utils/signed-price-approval.mjs';

const reject = (reasonCode) => ({ status: 'REJECTED', reasonCode });

// Reads the immutable approval and checks it against the row and the order that
// it was recorded for. Returns fresh evidence at `at`, or at the current clock.
export async function readVerifiedPrice(client, priceVerifier, { orderId, approvalId, at }) {
  if (!approvalId) return null;
  const row = (await client.query('SELECT * FROM commerce.synthetic_price_approvals WHERE approval_id=$1 AND order_id=$2', [approvalId,orderId])).rows[0];
  if (!row) return null;
  const input = { claims: row.claims, signature: row.signature, orderContext: row.order_context };
  const evidence = at === undefined ? priceVerifier.evaluate(input) : priceVerifier.evaluateAt(input, at);
  return evidence && evidence.approvalId === approvalId && evidence.orderId === orderId &&
    evidence.fingerprint === row.claims_fingerprint && evidence.finalTotalMinor === Number(row.final_total_minor) ? evidence : null;
}

// Serializes everything that records or compares a fence of one order, also while
// the order row does not exist yet. Always taken after the reference lock.
export const lockOrderFences = (client, orderId) => client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`commerce:order-fence:${orderId}`]);

const requirePriceVerifier = (verifier) => {
  if (verifier !== undefined && !isSignedPriceApprovalVerifier(verifier)) throw new TypeError('Signed price approval verifier required');
  return verifier;
};

// Creates the payment state of an already confirmed order. `pool` uses the orders
// role, which cannot write a payment decision or an attempt. Synthetic-only; it is
// not connected to the Sprint 2 service yet.
export class PostgresCommerceOrderStore {
  #priceVerifier;
  constructor(pool, { priceVerifier } = {}) {
    this.#priceVerifier = requirePriceVerifier(priceVerifier);
    this.pool = pool;
  }

  async createPaymentState(input) {
    for (const field of ['orderId', 'paymentRevision']) requireId(input[field], field);
    requireMinor(input.estimatedTotalMinor, 'estimatedTotalMinor');
    if (input.syntheticOnly !== true || input.currencyCode !== 'TND') throw new TypeError('Only synthetic TND is supported');
    if (!['ESTIMATE_ONLY', 'FINAL_APPROVED'].includes(input.priceStatus)) throw new TypeError('Invalid price status');
    // Approval fields come only from signed claims, never from the caller.
    for (const field of ['finalTotalMinor', 'finalSourceRef', 'approvedBy', 'approvedAt']) {
      if (input[field] != null) throw new TypeError(`${field} is derived from the signed price approval`);
    }
    if (input.priceStatus === 'ESTIMATE_ONLY') {
      if (input.priceApproval != null) throw new TypeError('Estimate must not contain final approval');
      await this.pool.query(`INSERT INTO commerce.payment_state
        (order_id,payment_revision,currency_code,price_status,estimated_total_minor,total_minor,paid_minor,due_minor,synthetic_only)
        VALUES ($1,$2,$3,'ESTIMATE_ONLY',$4,$4,0,$4,true)`, [input.orderId,input.paymentRevision,input.currencyCode,input.estimatedTotalMinor]);
      return;
    }
    if (!this.#priceVerifier) throw new TypeError('A configured signed price verifier is required for a final price');
    const { claims, signature, orderContext } = structuredClone(input.priceApproval ?? {});
    const evidence = this.#priceVerifier.evaluate({ claims, signature, orderContext });
    if (!evidence || evidence.orderId !== input.orderId || evidence.currency !== input.currencyCode) throw new TypeError('Final price approval is not verified for this order');
    await transaction(this.pool, async (client) => {
      await client.query(`INSERT INTO commerce.synthetic_price_approvals
        (approval_id,order_id,key_id,final_total_minor,claims_fingerprint,claims,signature,order_context)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::jsonb)`,
      [evidence.approvalId,input.orderId,evidence.keyId,evidence.finalTotalMinor,evidence.fingerprint,JSON.stringify(claims),signature,JSON.stringify(orderContext)]);
      await client.query(`INSERT INTO commerce.payment_state
        (order_id,payment_revision,currency_code,price_status,estimated_total_minor,final_total_minor,final_source_ref,approved_by,approved_at,total_minor,paid_minor,due_minor,synthetic_only,price_approval_id)
        VALUES ($1,$2,$3,'FINAL_APPROVED',$4,$5,$6,$7,$8,$5,0,$5,true,$6)`,
      [input.orderId,input.paymentRevision,input.currencyCode,input.estimatedTotalMinor,evidence.finalTotalMinor,evidence.approvalId,evidence.keyId,evidence.issuedAt]);
    });
  }

  async readPaymentState(orderId) {
    requireId(orderId, 'orderId');
    const { rows } = await this.pool.query('SELECT * FROM commerce.payment_state WHERE order_id = $1', [orderId]);
    if (!rows.length) return null;
    const row = rows[0];
    return { orderId: row.order_id, paymentRevision: row.payment_revision, currencyCode: row.currency_code,
      priceStatus: row.price_status, estimatedTotalMinor: Number(row.estimated_total_minor),
      finalTotalMinor: row.final_total_minor === null ? null : Number(row.final_total_minor),
      finalSourceRef: row.final_source_ref, approvedBy: row.approved_by, approvedAt: row.approved_at?.toISOString() ?? null,
      totalMinor: Number(row.total_minor), paidToDateMinor: Number(row.paid_minor), amountDueMinor: Number(row.due_minor), syntheticOnly: row.synthetic_only };
  }
}

// Records receipts. `pool` uses the receipts role, which cannot create an order or a
// price, or change a balance or a revision. Synthetic-only.
export class PostgresCommerceReceiptStore {
  #priceVerifier;
  #finHoldVerifier;
  constructor(pool, { priceVerifier, finHoldVerifier } = {}) {
    if (finHoldVerifier !== undefined && !isFinHoldVerifier(finHoldVerifier)) throw new TypeError('FIN hold statement verifier required');
    this.#priceVerifier = requirePriceVerifier(priceVerifier);
    this.#finHoldVerifier = finHoldVerifier;
    this.pool = pool;
  }

  // Records a RECEIPT, or a rejection, for FIN's signed hold statement. It never
  // changes the balance or the revision; only an authenticated FIN result does.
  // An unproved statement, or a missing verifier, is refused without a decision:
  // it can neither raise the order's fence nor use up the attempt.
  async recordReceipt(envelope) {
    if (!this.#finHoldVerifier) return reject('FIN_HOLD_VERIFIER_UNAVAILABLE');
    const hold = this.#finHoldVerifier.open(envelope);
    if (!hold) return reject('FIN_HOLD_UNVERIFIED');
    if (!this.#priceVerifier) return reject('FINAL_PRICE_AUTHORITY_UNAVAILABLE');
    const requestFingerprint = finHoldFingerprint(hold), { keyId, signature, seal } = envelope;
    try {
      return await transaction(this.pool, async (client) => {
        // This lock is local to Commerce and lasts only for this transaction.
        // It serializes references even when different order rows are requested.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`commerce:reference:${hold.referenceId}`]);
        const previous = (await client.query('SELECT * FROM commerce.payment_decisions WHERE payment_reference_id=$1 OR idempotency_key=$2 ORDER BY (idempotency_key=$2) DESC LIMIT 1', [hold.referenceId,hold.attemptKey])).rows[0];
        if (previous) {
          if (previous.request_fingerprint === requestFingerprint) return previous.result;
          return reject(previous.idempotency_key === hold.attemptKey ? 'IDEMPOTENCY_PAYLOAD_CONFLICT' : 'PAYMENT_REFERENCE_CONFLICT');
        }
        await lockOrderFences(client, hold.orderId);
        // FIN's fence is order-wide: a newer request that Commerce has decided,
        // also by rejecting it, closes the door to a delayed older one. This is
        // checked before the order's state, because no later state can revive it.
        const stale = (await client.query('SELECT 1 FROM commerce.payment_decisions WHERE order_id=$1 AND fence >= $2 LIMIT 1', [hold.orderId,hold.fence])).rowCount > 0;
        const state = (await client.query('SELECT * FROM commerce.payment_state WHERE order_id = $1 FOR UPDATE', [hold.orderId])).rows[0];
        let result, evidence = null;
        if (stale) result = reject('FENCE_STALE');
        else if (!state) result = reject('ORDER_NOT_FOUND');
        else if (state.price_status !== 'FINAL_APPROVED' || !state.price_approval_id) result = reject('FINAL_PRICE_REQUIRED');
        else {
          evidence = await readVerifiedPrice(client, this.#priceVerifier, { orderId: hold.orderId, approvalId: state.price_approval_id });
          if (!evidence || Number(state.total_minor) !== evidence.finalTotalMinor) result = reject('FINAL_PRICE_UNVERIFIED');
          else if (hold.priceApprovalId !== evidence.approvalId || hold.priceApprovalFingerprint !== evidence.fingerprint) result = reject('PRICE_APPROVAL_MISMATCH');
          // The revision stands for the balance: the two change only together.
          else if (state.payment_revision !== hold.paymentRevision || state.currency_code !== hold.currencyCode || hold.amountMinor > Number(state.due_minor)) result = reject('PAYMENT_STATE_MISMATCH');
          else if ((await client.query('SELECT 1 FROM commerce.synthetic_fin_attempts WHERE order_id=$1 AND revision_before=$2', [hold.orderId,hold.paymentRevision])).rowCount) result = reject('PAYMENT_REVISION_PENDING');
        }
        const accepted = !result;
        if (accepted) result = { status:'RECEIPT', orderId:hold.orderId, paymentReferenceId:hold.referenceId,
          paymentIdempotencyKey:hold.attemptKey, paymentRevisionBefore:hold.paymentRevision,
          currencyCode:hold.currencyCode, amountMinor:hold.amountMinor, fence:hold.fence, intentSeq:hold.intentSeq,
          finalTotalMinor:evidence.finalTotalMinor, priceApprovalId:evidence.approvalId, priceApprovalFingerprint:evidence.fingerprint,
          syntheticOnly:true, realMoneyMoved:false, accountingEntryCreated:false };
        await client.query(`INSERT INTO commerce.payment_decisions
          (payment_reference_id,idempotency_key,order_id,revision_before,amount_minor,currency_code,request_fingerprint,result,fence,intent_seq,evidence)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11::jsonb)`,
        [hold.referenceId,hold.attemptKey,hold.orderId,hold.paymentRevision,hold.amountMinor,hold.currencyCode,requestFingerprint,JSON.stringify(result),hold.fence,hold.intentSeq,
          JSON.stringify({ keyId, hold, signature, seal })]);
        if (accepted) await client.query(`INSERT INTO commerce.synthetic_fin_attempts
          (reference_id,attempt_key,order_id,revision_before,fence,intent_seq,amount_minor,binding_fingerprint,price_approval_id,price_approval_fingerprint,price_verified_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [hold.referenceId,hold.attemptKey,hold.orderId,hold.paymentRevision,hold.fence,hold.intentSeq,hold.amountMinor,
          requestFingerprint,evidence.approvalId,evidence.fingerprint,evidence.verifiedAt]);
        return result;
      });
    } catch (error) {
      if (error.code === '23505') return reject('PAYMENT_MATCH_CONFLICT');
      if (error.constraint === 'decision_requires_fin_evidence') return reject('FIN_HOLD_SEAL_INVALID');
      throw error;
    }
  }

  // For a trusted service boundary only, not a client assertion or public API.
  // Absence or a different key is not proof of failure and must stay UNKNOWN.
  // `finResult` is the applied FIN outcome for reconciliation, null until then.
  async readPaymentDecision({ paymentReferenceId, idempotencyKey }) {
    requireId(paymentReferenceId, 'paymentReferenceId'); requireId(idempotencyKey, 'idempotencyKey');
    const { rows } = await this.pool.query(`SELECT d.*, i.applied_result FROM commerce.payment_decisions d
      LEFT JOIN commerce.synthetic_fin_inbox i ON i.reference_id=d.payment_reference_id
      WHERE d.payment_reference_id=$1 AND d.idempotency_key=$2
      ORDER BY i.result_version DESC NULLS LAST LIMIT 1`, [paymentReferenceId,idempotencyKey]);
    if (!rows.length) return {status:'UNKNOWN'};
    const row=rows[0];
    return {status:row.result.status,paymentReferenceId:row.payment_reference_id,idempotencyKey:row.idempotency_key,
      orderId:row.order_id,paymentRevision:row.revision_before,amountMinor:Number(row.amount_minor),currencyCode:row.currency_code,
      syntheticOnly:true,result:row.result,finResult:row.applied_result ?? null};
  }
}
