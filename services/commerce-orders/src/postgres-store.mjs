import { fingerprint, idempotent, requireId, requireMinor, transaction } from '../../../packages/pg-store/index.mjs';

const reject = (reasonCode) => ({ status: 'REJECTED', reasonCode });
const opaqueId = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value && !/\s/.test(value);

// This store owns only the payment state of an already confirmed order.
// It is synthetic-only; it is not connected to the Sprint 2 service yet.
export class PostgresCommerceStore {
  constructor(pool) { this.pool = pool; }

  async createPaymentState(input) {
    for (const field of ['orderId', 'paymentRevision']) requireId(input[field], field);
    requireMinor(input.estimatedTotalMinor, 'estimatedTotalMinor');
    if (input.syntheticOnly !== true || input.currencyCode !== 'TND') throw new TypeError('Only synthetic TND is supported');
    if (!['ESTIMATE_ONLY', 'FINAL_APPROVED'].includes(input.priceStatus)) throw new TypeError('Invalid price status');
    if (input.priceStatus === 'FINAL_APPROVED') {
      requireMinor(input.finalTotalMinor, 'finalTotalMinor');
      requireId(input.finalSourceRef, 'finalSourceRef');
      requireId(input.approvedBy, 'approvedBy');
      if (typeof input.approvedAt !== 'string' || !Number.isFinite(Date.parse(input.approvedAt))) throw new TypeError('approvedAt is required');
    } else if (input.finalTotalMinor != null || input.finalSourceRef != null || input.approvedBy != null || input.approvedAt != null) {
      throw new TypeError('Estimate must not contain final approval');
    }
    const total = input.priceStatus === 'FINAL_APPROVED' ? input.finalTotalMinor : input.estimatedTotalMinor;
    await this.pool.query(`INSERT INTO commerce.payment_state
      (order_id, payment_revision, currency_code, price_status, estimated_total_minor, final_total_minor, final_source_ref, approved_by, approved_at, total_minor, paid_minor, due_minor, synthetic_only)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$10,true)`,
    [input.orderId, input.paymentRevision, input.currencyCode, input.priceStatus, input.estimatedTotalMinor,
      input.finalTotalMinor ?? null, input.finalSourceRef ?? null, input.approvedBy ?? null, input.approvedAt ?? null, total]);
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

  async recordMatchedPayment(input) {
    for (const field of ['orderId', 'paymentReferenceId', 'paymentRevision', 'idempotencyKey']) requireId(input[field], field);
    for (const field of ['paidToDateMinor', 'amountDueMinor']) requireMinor(input[field], field);
    requireMinor(input.amountMinor, 'amountMinor', false);
    if (input.syntheticOnly !== true || input.currencyCode !== 'TND') return reject('SYNTHETIC_ONLY');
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
        const { rows } = await client.query('SELECT * FROM commerce.payment_state WHERE order_id = $1 FOR UPDATE', [input.orderId]);
        const state = rows[0];
        let result;
        if (!state) result = reject('ORDER_NOT_FOUND');
        // A sandbox financial match must not turn an estimate into a settled
        // payment either. The approval below is synthetic, not production authority.
        else if (state.price_status !== 'FINAL_APPROVED' || state.final_total_minor === null ||
            !opaqueId(state.final_source_ref) || !opaqueId(state.approved_by) ||
            !(state.approved_at instanceof Date) || !Number.isFinite(state.approved_at.getTime()) ||
            Number(state.total_minor) !== Number(state.final_total_minor)) result = reject('FINAL_PRICE_REQUIRED');
        else if (state.payment_revision !== input.paymentRevision || Number(state.paid_minor) !== input.paidToDateMinor ||
            Number(state.due_minor) !== input.amountDueMinor || state.currency_code !== input.currencyCode ||
            input.amountMinor > input.amountDueMinor) result = reject('PAYMENT_STATE_MISMATCH');
        else {
          // Receipt records the request only. FIN owns the final outcome; no
          // balance, revision, or match is changed before a FIN inbox event.
          result = { status:'RECEIPT', orderId:input.orderId, paymentReferenceId:input.paymentReferenceId,
            paymentIdempotencyKey:input.idempotencyKey, paymentRevisionBefore:input.paymentRevision,
            currencyCode:input.currencyCode, amountMinor:input.amountMinor,
            syntheticOnly:true, realMoneyMoved:false, accountingEntryCreated:false };
        }
        await client.query(`INSERT INTO commerce.payment_decisions
          (payment_reference_id,idempotency_key,order_id,revision_before,amount_minor,currency_code,request_fingerprint,result)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
        [input.paymentReferenceId,input.idempotencyKey,input.orderId,input.paymentRevision,input.amountMinor,input.currencyCode,requestFingerprint,JSON.stringify(result)]);
        return result;
      }));
    } catch (error) {
      if (error.code === '23505') return reject('PAYMENT_MATCH_CONFLICT');
      throw error;
    }
  }

  // For a trusted service boundary only, not a client assertion or public API.
  // Absence or a different key is not proof of failure and must stay UNKNOWN.
  async readPaymentDecision({ paymentReferenceId, idempotencyKey }) {
    requireId(paymentReferenceId, 'paymentReferenceId'); requireId(idempotencyKey, 'idempotencyKey');
    const { rows } = await this.pool.query(`SELECT * FROM commerce.payment_decisions
      WHERE payment_reference_id=$1 AND idempotency_key=$2`, [paymentReferenceId,idempotencyKey]);
    if (!rows.length) return {status:'UNKNOWN'};
    const row=rows[0];
    return {status:row.result.status,paymentReferenceId:row.payment_reference_id,idempotencyKey:row.idempotency_key,
      orderId:row.order_id,paymentRevision:row.revision_before,amountMinor:Number(row.amount_minor),currencyCode:row.currency_code,
      syntheticOnly:true,result:row.result};
  }
}
