import { fingerprint, idempotent, requireId, requireMinor, transaction } from '../../../packages/pg-store/index.mjs';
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

// This store owns only the payment state of an already confirmed order.
// It is synthetic-only; it is not connected to the Sprint 2 service yet.
export class PostgresCommerceStore {
  #priceVerifier;
  constructor(pool, { priceVerifier } = {}) {
    if (priceVerifier !== undefined && !isSignedPriceApprovalVerifier(priceVerifier)) throw new TypeError('Signed price approval verifier required');
    this.pool = pool;
    this.#priceVerifier = priceVerifier;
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

  // Records a RECEIPT bound to FIN's fence and to the signed price. It never
  // changes the balance or the revision; only an authenticated FIN result does.
  // The caller of this method is not authenticated here (see tests/postgres).
  async recordMatchedPayment(input) {
    for (const field of ['orderId', 'paymentReferenceId', 'paymentRevision', 'idempotencyKey']) requireId(input[field], field);
    for (const field of ['paidToDateMinor', 'amountDueMinor']) requireMinor(input[field], field);
    for (const field of ['amountMinor', 'fence', 'intentSeq']) requireMinor(input[field], field, false);
    if (input.syntheticOnly !== true || input.currencyCode !== 'TND') return reject('SYNTHETIC_ONLY');
    // A missing verifier is a configuration fault: refuse without recording a
    // decision, so that the same attempt can still be reconciled later.
    if (!this.#priceVerifier) return reject('FINAL_PRICE_AUTHORITY_UNAVAILABLE');
    const request = { ...input, operation: 'commerce.match' };
    const requestFingerprint = fingerprint(request);
    try {
      return await transaction(this.pool, (client) => idempotent(client, 'commerce', input.idempotencyKey, request, async () => {
        // This lock is local to Commerce and lasts only for this transaction.
        // It serializes references even when different order rows are requested.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`commerce:reference:${input.paymentReferenceId}`]);
        const previous = (await client.query('SELECT * FROM commerce.payment_decisions WHERE payment_reference_id=$1', [input.paymentReferenceId])).rows[0];
        if (previous) {
          if (previous.idempotency_key === input.idempotencyKey && previous.request_fingerprint === requestFingerprint) return previous.result;
          return reject('PAYMENT_REFERENCE_CONFLICT');
        }
        await lockOrderFences(client, input.orderId);
        const { rows } = await client.query('SELECT * FROM commerce.payment_state WHERE order_id = $1 FOR UPDATE', [input.orderId]);
        const state = rows[0];
        let result, evidence = null;
        if (!state) result = reject('ORDER_NOT_FOUND');
        else if (state.price_status !== 'FINAL_APPROVED' || !state.price_approval_id) result = reject('FINAL_PRICE_REQUIRED');
        else {
          evidence = await readVerifiedPrice(client, this.#priceVerifier, { orderId: input.orderId, approvalId: state.price_approval_id });
          if (!evidence || Number(state.total_minor) !== evidence.finalTotalMinor) result = reject('FINAL_PRICE_UNVERIFIED');
          else if (state.payment_revision !== input.paymentRevision || Number(state.paid_minor) !== input.paidToDateMinor ||
              Number(state.due_minor) !== input.amountDueMinor || state.currency_code !== input.currencyCode ||
              input.amountMinor > input.amountDueMinor) result = reject('PAYMENT_STATE_MISMATCH');
          else if ((await client.query('SELECT 1 FROM commerce.synthetic_fin_attempts WHERE order_id=$1 AND revision_before=$2', [input.orderId,input.paymentRevision])).rowCount) result = reject('PAYMENT_REVISION_PENDING');
          // FIN's fence is order-wide: a newer request that Commerce has decided,
          // also by rejecting it, closes the door to a delayed older one. Every
          // receipt, rejection and FIN result has its decision row.
          else if ((await client.query('SELECT 1 FROM commerce.payment_decisions WHERE order_id=$1 AND fence >= $2 LIMIT 1', [input.orderId,input.fence])).rowCount) result = reject('FENCE_STALE');
        }
        if (!result) {
          result = { status:'RECEIPT', orderId:input.orderId, paymentReferenceId:input.paymentReferenceId,
            paymentIdempotencyKey:input.idempotencyKey, paymentRevisionBefore:input.paymentRevision,
            currencyCode:input.currencyCode, amountMinor:input.amountMinor, fence:input.fence, intentSeq:input.intentSeq,
            finalTotalMinor:evidence.finalTotalMinor, priceApprovalId:evidence.approvalId, priceApprovalFingerprint:evidence.fingerprint,
            syntheticOnly:true, realMoneyMoved:false, accountingEntryCreated:false };
          await client.query(`INSERT INTO commerce.synthetic_fin_attempts
            (reference_id,attempt_key,order_id,revision_before,fence,intent_seq,amount_minor,binding_fingerprint,price_approval_id,price_approval_fingerprint,price_verified_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [input.paymentReferenceId,input.idempotencyKey,input.orderId,input.paymentRevision,input.fence,input.intentSeq,input.amountMinor,
            requestFingerprint,evidence.approvalId,evidence.fingerprint,evidence.verifiedAt]);
        }
        await client.query(`INSERT INTO commerce.payment_decisions
          (payment_reference_id,idempotency_key,order_id,revision_before,amount_minor,currency_code,request_fingerprint,result,fence,intent_seq)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
        [input.paymentReferenceId,input.idempotencyKey,input.orderId,input.paymentRevision,input.amountMinor,input.currencyCode,requestFingerprint,JSON.stringify(result),input.fence,input.intentSeq]);
        return result;
      }));
    } catch (error) {
      if (error.code === '23505') return reject('PAYMENT_MATCH_CONFLICT');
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
