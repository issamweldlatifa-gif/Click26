import { randomUUID } from 'node:crypto';
import { fingerprint, requireId, requireMinor, transaction } from '../../../packages/pg-store/index.mjs';

const rejected = (reasonCode) => ({ status: 'REJECTED', reasonCode });
const positive = (value, name) => requireMinor(value, name, false);
const safeVerify = async (verifier, value) => {
  try { return await verifier(structuredClone(value)) === true; } catch { return false; }
};

// Synthetic-only, isolated building block. Neither callbacks nor this module
// establish a production identity, transport, pricing authority, or F419 flow.
// The caller must supply service-owned verifiers; raw claims are never enough.
export class SyntheticFinInbox {
  #verifyBinding;
  #verifyPrice;
  #verifyFinResult;
  constructor(pool, { verifyBinding, verifyPrice, verifyFinResult } = {}) {
    if (![verifyBinding, verifyPrice, verifyFinResult].every((v) => typeof v === 'function')) {
      throw new TypeError('Trusted binding, price and FIN result verifiers are required');
    }
    this.pool = pool;
    this.#verifyBinding = verifyBinding;
    this.#verifyPrice = verifyPrice;
    this.#verifyFinResult = verifyFinResult;
  }

  async bindAttempt(input) {
    const binding = structuredClone(input);
    for (const name of ['referenceId', 'attemptKey', 'orderId', 'paymentRevision']) requireId(binding?.[name], name);
    for (const name of ['fence', 'intentSeq', 'amountMinor']) positive(binding?.[name], name);
    if (binding.syntheticOnly !== true || binding.currencyCode !== 'TND') return rejected('SYNTHETIC_ONLY');
    if (!await safeVerify(this.#verifyBinding, binding) || !await safeVerify(this.#verifyPrice, binding)) return rejected('BINDING_OR_PRICE_UNVERIFIED');
    const hash = fingerprint(binding);
    return transaction(this.pool, async (client) => {
      // The advisory lock covers the absent-row race, including competing orders.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`synthetic-fin:${binding.referenceId}`]);
      const old = (await client.query('SELECT * FROM commerce.synthetic_fin_attempts WHERE reference_id=$1 FOR UPDATE', [binding.referenceId])).rows[0];
      if (old) return old.binding_fingerprint === hash ? { status: 'BOUND', referenceId: binding.referenceId } : rejected('REFERENCE_CONFLICT');
      const state = (await client.query('SELECT * FROM commerce.payment_state WHERE order_id=$1 FOR UPDATE', [binding.orderId])).rows[0];
      if (!state || state.payment_revision !== binding.paymentRevision || state.currency_code !== binding.currencyCode ||
          state.price_status !== 'FINAL_APPROVED' || Number(state.due_minor) < binding.amountMinor) return rejected('PAYMENT_STATE_MISMATCH');
      try {
        const inserted = await client.query(`INSERT INTO commerce.synthetic_fin_attempts
          (reference_id,attempt_key,order_id,revision_before,fence,intent_seq,amount_minor,binding_fingerprint)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING reference_id`,
        [binding.referenceId,binding.attemptKey,binding.orderId,binding.paymentRevision,binding.fence,binding.intentSeq,binding.amountMinor,hash]);
        if (!inserted.rowCount) return rejected('REVISION_ALREADY_BOUND');
      } catch (error) { throw error; }
      return { status: 'BOUND', referenceId: binding.referenceId };
    });
  }

  async applyResult(input) {
    const event = structuredClone(input);
    for (const name of ['referenceId', 'attemptKey', 'orderId']) requireId(event?.[name], name);
    for (const name of ['fence', 'intentSeq', 'resultVersion', 'amountMinor']) positive(event?.[name], name);
    if (event.syntheticOnly !== true || event.currencyCode !== 'TND' || !['SUCCEEDED', 'NO_EFFECT', 'CANCELLED_NO_EFFECT'].includes(event.status)) return rejected('FIN_RESULT_INVALID');
    if (!await safeVerify(this.#verifyFinResult, event)) return rejected('FIN_RESULT_UNVERIFIED');
    const hash = fingerprint(event);
    return transaction(this.pool, async (client) => {
      const binding = (await client.query('SELECT * FROM commerce.synthetic_fin_attempts WHERE reference_id=$1 FOR UPDATE', [event.referenceId])).rows[0];
      if (!binding || binding.attempt_key !== event.attemptKey || binding.order_id !== event.orderId ||
          Number(binding.fence) !== event.fence || Number(binding.intent_seq) !== event.intentSeq ||
          Number(binding.amount_minor) !== event.amountMinor) return rejected('FIN_RESULT_BINDING_MISMATCH');
      const previous = (await client.query('SELECT * FROM commerce.synthetic_fin_inbox WHERE reference_id=$1 AND result_version=$2', [event.referenceId,event.resultVersion])).rows[0];
      if (previous) return previous.payload_fingerprint === hash ? previous.applied_result : rejected('FIN_RESULT_VERSION_CONFLICT');
      if (event.resultVersion !== Number(binding.result_version) + 1) return rejected('FIN_RESULT_VERSION_GAP');
      if (binding.terminal) return rejected('FIN_RESULT_ALREADY_TERMINAL');
      const state = (await client.query('SELECT * FROM commerce.payment_state WHERE order_id=$1 FOR UPDATE', [event.orderId])).rows[0];
      if (!state || state.payment_revision !== binding.revision_before || state.currency_code !== event.currencyCode ||
          state.price_status !== 'FINAL_APPROVED' || (event.status === 'SUCCEEDED' && Number(state.due_minor) < event.amountMinor)) return rejected('PAYMENT_STATE_MISMATCH');
      const revision = `payment-revision-${randomUUID()}`;
      const amount = event.status === 'SUCCEEDED' ? event.amountMinor : 0;
      const updated = await client.query(`UPDATE commerce.payment_state SET paid_minor=paid_minor+$1,due_minor=due_minor-$1,payment_revision=$2
        WHERE order_id=$3 RETURNING paid_minor,due_minor`, [amount,revision,event.orderId]);
      const result = { status:'APPLIED', referenceId:event.referenceId, resultVersion:event.resultVersion,
        finStatus:event.status, paymentRevision:revision, paidToDateMinor:Number(updated.rows[0].paid_minor),
        amountDueMinor:Number(updated.rows[0].due_minor), syntheticOnly:true };
      await client.query(`INSERT INTO commerce.synthetic_fin_inbox(reference_id,result_version,payload_fingerprint,payload,applied_result)
        VALUES($1,$2,$3,$4::jsonb,$5::jsonb)`, [event.referenceId,event.resultVersion,hash,JSON.stringify(event),JSON.stringify(result)]);
      await client.query('UPDATE commerce.synthetic_fin_attempts SET result_version=$2,terminal=true WHERE reference_id=$1', [event.referenceId,event.resultVersion]);
      return result;
    });
  }
}
