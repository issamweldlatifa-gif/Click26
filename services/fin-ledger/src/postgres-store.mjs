import { randomUUID } from 'node:crypto';
import { isCommerceDecisionClient } from './commerce-decision-client.mjs';
import { fingerprint, idempotent, requireId, requireMinor, transaction } from '../../../packages/pg-store/index.mjs';
import { FinTerminalStatus, isFinResultSigner } from '../../../packages/shared-utils/fin-result-event.mjs';
import { isSignedPriceApprovalVerifier } from '../../../packages/shared-utils/signed-price-approval.mjs';
const reject = (reasonCode) => ({ status: 'REJECTED', reasonCode });

const OPTIONS = new Set(['commerceClient', 'finAuthority', 'resultSigner', 'priceVerifier']);
const NO_EFFECT = [FinTerminalStatus.NoEffect, FinTerminalStatus.CancelledNoEffect];

// FIN never queries Commerce tables. These operations are synthetic-only.
export class PostgresFinLedgerStore {
  #verifyCommerceReceipt;
  #finAuthority;
  #resultSigner;
  #priceVerifier;
  constructor(pool, options = {}) {
    if (!options || Object.keys(options).some((key) => !OPTIONS.has(key))) throw new TypeError('Only an authenticated Commerce client, FIN authority, result signer or price verifier may be configured');
    const { commerceClient, finAuthority, resultSigner, priceVerifier } = options;
    if (finAuthority !== undefined && (!finAuthority || typeof finAuthority.decideNoEffect !== 'function')) throw new TypeError('FIN-owned terminal decision function required');
    if (commerceClient !== undefined && !isCommerceDecisionClient(commerceClient)) throw new TypeError('Authenticated Commerce client required');
    if (resultSigner !== undefined && !isFinResultSigner(resultSigner)) throw new TypeError('FIN result signer required');
    if (priceVerifier !== undefined && !isSignedPriceApprovalVerifier(priceVerifier)) throw new TypeError('Signed price approval verifier required');
    this.pool = pool;
    this.#finAuthority = finAuthority;
    this.#resultSigner = resultSigner;
    this.#priceVerifier = priceVerifier;
    this.#verifyCommerceReceipt = commerceClient?.verifyCommerceReceipt;
  }

  async createVoucher({ voucherId, balanceMinor }) {
    requireId(voucherId, 'voucherId'); requireMinor(balanceMinor, 'balanceMinor');
    // Test/fixture bootstrap, not voucher activation or proof of funds.
    await this.pool.query(`INSERT INTO fin_ledger.vouchers (voucher_id,status,balance_minor,currency_code) VALUES ($1,'ACTIVE',$2,'TND')`, [voucherId,balanceMinor]);
  }
  // Binds the reference to a signed final price that FIN verifies with its own
  // configured key. FIN does not own the order: Commerce checks the same
  // approval against its current order before it records a receipt.
  async createReference({ referenceId, orderId, paymentRevision, amountMinor, priceApproval }) {
    for (const [key, value] of Object.entries({ referenceId, orderId, paymentRevision })) requireId(value, key);
    requireMinor(amountMinor, 'amountMinor', false);
    if (!this.#priceVerifier) throw new TypeError('A configured signed price verifier is required to create a payment reference');
    const { claims, signature, orderContext } = structuredClone(priceApproval ?? {});
    const evidence = this.#priceVerifier.evaluate({ claims, signature, orderContext });
    if (!evidence || evidence.orderId !== orderId || evidence.currency !== 'TND' || amountMinor > evidence.finalTotalMinor) throw new TypeError('Final price approval is not verified for this reference');
    await this.pool.query(`INSERT INTO fin_ledger.payment_references (reference_id,order_id,payment_revision,amount_minor,currency_code,status,price_approval_id,price_approval_fingerprint)
      VALUES ($1,$2,$3,$4,'TND','OPEN',$5,$6)`, [referenceId,orderId,paymentRevision,amountMinor,evidence.approvalId,evidence.fingerprint]);
  }
  async createEvidence({ evidenceRef, amountMinor }) {
    requireId(evidenceRef, 'evidenceRef'); requireMinor(amountMinor, 'amountMinor', false);
    await this.pool.query(`INSERT INTO fin_ledger.supplement_evidence (evidence_ref,amount_minor,currency_code) VALUES ($1,$2,'TND')`, [evidenceRef,amountMinor]);
  }

  // This only records uncertainty. No timeout or Unknown releases a reservation.
  async markReconciliationRequired({ referenceId, attemptKey }) {
    requireId(referenceId, 'referenceId'); requireId(attemptKey, 'attemptKey');
    return transaction(this.pool, async (client) => {
      const ref = (await client.query('SELECT status FROM fin_ledger.payment_references WHERE reference_id=$1 FOR UPDATE', [referenceId])).rows[0];
      const reservation = (await client.query('SELECT * FROM fin_ledger.payment_reservations WHERE reference_id=$1 FOR UPDATE', [referenceId])).rows[0];
      if (!ref || !reservation || reservation.attempt_key !== attemptKey) return reject('RESERVATION_NOT_FOUND');
      if (reservation.state === 'FINALIZED') return reservation.finalized_result;
      if (reservation.state === 'RELEASED') return reservation.release_result;
      if (ref.status !== 'RESERVED' || reservation.state !== 'RESERVED') return reject('RESERVATION_NOT_PENDING');
      await client.query('UPDATE fin_ledger.payment_reservations SET reconciliation_required=true WHERE reference_id=$1', [referenceId]);
      return { status: 'UNKNOWN', referenceId, attemptKey, reconciliationRequired: true, syntheticOnly: true, realMoneyMoved: false };
    });
  }

  // Locks in reservePayment's order (key, reference, reservation) so that a
  // terminal transition and a replay of the same attempt cannot deadlock.
  async #lockAttempt(client, referenceId, attemptKey) {
    await client.query('SELECT key FROM fin_ledger.idempotency WHERE key=$1 FOR UPDATE', [attemptKey]);
    const ref = (await client.query('SELECT * FROM fin_ledger.payment_references WHERE reference_id=$1 FOR UPDATE', [referenceId])).rows[0];
    const reservation = (await client.query('SELECT * FROM fin_ledger.payment_reservations WHERE reference_id=$1 FOR UPDATE', [referenceId])).rows[0];
    return ref && reservation && reservation.attempt_key === attemptKey ? { ref, reservation } : null;
  }

  // Writes the signed terminal event and its delivery row in the caller's
  // transaction: the state change and its publication commit together or not at all.
  async #publishTerminal(client, ref, reservation, status) {
    const event = { eventVersion:1, referenceId:ref.reference_id, attemptKey:reservation.attempt_key, orderId:ref.order_id, paymentRevision:ref.payment_revision,
      fence:Number(reservation.fence), intentSeq:Number(reservation.intent_seq), resultVersion:1, amountMinor:Number(ref.amount_minor), currencyCode:ref.currency_code,
      status, priceApprovalId:ref.price_approval_id, priceApprovalFingerprint:ref.price_approval_fingerprint, syntheticOnly:true };
    const { keyId, signature } = this.#resultSigner.seal(event);
    await client.query(`INSERT INTO fin_ledger.synthetic_terminal_outbox(reference_id,result_version,attempt_key,fence,intent_seq,payload,key_id,signature)
      VALUES($1,1,$2,$3,$4,$5::jsonb,$6,$7)`, [event.referenceId,event.attemptKey,event.fence,event.intentSeq,JSON.stringify(event),keyId,signature]);
    await client.query('INSERT INTO fin_ledger.synthetic_outbox_deliveries(reference_id,result_version) VALUES($1,1)', [event.referenceId]);
  }

  // FIN's own success decision. Commerce's receipt is a precondition read over
  // the authenticated channel, not the decision itself. Missing configuration
  // or an unverified receipt keeps the hold.
  async finalizePayment({ referenceId, attemptKey, commerceReceipt }) {
    requireId(referenceId, 'referenceId'); requireId(attemptKey, 'attemptKey');
    if (!commerceReceipt || typeof commerceReceipt !== 'object' || Array.isArray(commerceReceipt)) return reject('COMMERCE_RECEIPT_INVALID');
    if (!this.#verifyCommerceReceipt) return { status: 'UNKNOWN', reasonCode: 'COMMERCE_VERIFIER_NOT_CONFIGURED', reconciliationRequired: true };
    if (!this.#resultSigner) return { status: 'UNKNOWN', reasonCode: 'FIN_RESULT_SIGNER_NOT_CONFIGURED', reconciliationRequired: true };
    const receipt = structuredClone(commerceReceipt);
    let trusted;
    try { trusted = await this.#verifyCommerceReceipt({ referenceId, attemptKey, commerceReceipt: structuredClone(receipt) }); }
    catch { trusted = false; }
    if (trusted !== true) return { status: 'UNKNOWN', reasonCode: 'COMMERCE_RECEIPT_UNVERIFIED', reconciliationRequired: true };
    return transaction(this.pool, async (client) => {
      const locked = await this.#lockAttempt(client, referenceId, attemptKey);
      if (!locked) return reject('RESERVATION_NOT_FOUND');
      const { ref, reservation } = locked;
      if (reservation.fence === null || receipt.fence !== Number(reservation.fence) || receipt.intentSeq !== Number(reservation.intent_seq)) return reject('FIN_FENCE_MISMATCH');
      if (ref.price_approval_id === null || receipt.priceApprovalId !== ref.price_approval_id || receipt.priceApprovalFingerprint !== ref.price_approval_fingerprint) return reject('PRICE_APPROVAL_MISMATCH');
      if (receipt.status !== 'RECEIPT' || receipt.orderId !== ref.order_id || receipt.paymentReferenceId !== referenceId ||
          receipt.paymentIdempotencyKey !== attemptKey || receipt.paymentRevisionBefore !== ref.payment_revision ||
          receipt.currencyCode !== ref.currency_code || receipt.amountMinor !== Number(ref.amount_minor) ||
          !Number.isSafeInteger(receipt.finalTotalMinor) || receipt.finalTotalMinor < receipt.amountMinor ||
          receipt.syntheticOnly !== true || receipt.realMoneyMoved !== false || receipt.accountingEntryCreated !== false) return reject('COMMERCE_RECEIPT_INVALID');
      const receiptHash = fingerprint(receipt);
      if (reservation.state === 'FINALIZED') return reservation.commerce_fingerprint === receiptHash ? reservation.finalized_result : reject('COMMERCE_RECEIPT_CONFLICT');
      if (ref.status !== 'RESERVED' || reservation.state !== 'RESERVED') return reject('RESERVATION_NOT_PENDING');
      const voucher = (await client.query('SELECT * FROM fin_ledger.vouchers WHERE voucher_id=$1 FOR UPDATE', [reservation.voucher_id])).rows[0];
      if (!voucher || voucher.status !== 'ACTIVE' || Number(voucher.reserved_minor) < Number(reservation.voucher_minor) || Number(voucher.balance_minor) < Number(reservation.voucher_minor)) throw new Error('FIN reservation invariant violated');
      if (Number(reservation.voucher_minor) > 0) {
        await client.query(`INSERT INTO fin_ledger.synthetic_movements (movement_id,reference_id,voucher_id,movement_kind,amount_minor,operation) VALUES ($1,$2,$3,'REDEMPTION',$4,'F420')`,
          [`movement-${randomUUID()}`,referenceId,reservation.voucher_id,reservation.voucher_minor]);
      }
      if (Number(reservation.supplement_minor) > 0) {
        await client.query('INSERT INTO fin_ledger.collection_matches (reference_id,evidence_ref,amount_minor) VALUES ($1,$2,$3)', [referenceId,reservation.evidence_ref,reservation.supplement_minor]);
      }
      await client.query('UPDATE fin_ledger.vouchers SET balance_minor=balance_minor-$1,reserved_minor=reserved_minor-$1 WHERE voucher_id=$2', [reservation.voucher_minor,reservation.voucher_id]);
      const result = { status:'FINALIZED', referenceId, attemptKey, voucherId:reservation.voucher_id,
        voucherMinor:Number(reservation.voucher_minor), supplementMinor:Number(reservation.supplement_minor),
        fence:Number(reservation.fence), intentSeq:Number(reservation.intent_seq), resultVersion:1, finStatus:FinTerminalStatus.Succeeded,
        syntheticOnly:true, realMoneyMoved:false, accountingEntryCreated:false };
      await client.query(`UPDATE fin_ledger.payment_reservations SET state='FINALIZED',reconciliation_required=false,commerce_fingerprint=$2,commerce_match=$3::jsonb,finalized_result=$4::jsonb WHERE reference_id=$1`,
        [referenceId,receiptHash,JSON.stringify(receipt),JSON.stringify(result)]);
      await client.query("UPDATE fin_ledger.payment_references SET status='MATCHED' WHERE reference_id=$1", [referenceId]);
      await this.#publishTerminal(client, ref, reservation, FinTerminalStatus.Succeeded);
      // Preserve the original reserve fingerprint, but return the durable final result on replay.
      await client.query('UPDATE fin_ledger.idempotency SET result=$2::jsonb WHERE key=$1', [attemptKey,JSON.stringify(result)]);
      return result;
    });
  }

  // Only a service-owned FIN authority may issue a terminal decision; Commerce
  // rejection, timeout and arbitrary caller fields are never that decision.
  // The authority functions must be local, trusted and non-reentrant. This is
  // not a production transport or an implementation of authority identity.
  async releaseAfterConfirmedFailure({ referenceId, attemptKey }) {
    requireId(referenceId, 'referenceId'); requireId(attemptKey, 'attemptKey');
    const unknown = { status:'UNKNOWN', reasonCode:'FIN_TERMINAL_NO_EFFECT_NOT_AVAILABLE', reconciliationRequired:true };
    if (!this.#finAuthority || !this.#resultSigner) return unknown;
    return transaction(this.pool, async (client) => {
      const locked = await this.#lockAttempt(client, referenceId, attemptKey);
      if (!locked) return reject('RESERVATION_NOT_FOUND');
      const { ref, reservation } = locked;
      if (reservation.state === 'RELEASED') return reservation.release_result;
      if (reservation.state === 'FINALIZED') return reject('FIN_ALREADY_FINALIZED');
      if (ref.status !== 'RESERVED' || reservation.state !== 'RESERVED' || reservation.fence === null || ref.price_approval_id === null) return unknown;
      const fence=Number(reservation.fence), intentSeq=Number(reservation.intent_seq);
      let decision;
      try { decision = await this.#finAuthority.decideNoEffect({ referenceId, attemptKey, fence, intentSeq }); }
      catch { return unknown; }
      if (!decision || !NO_EFFECT.includes(decision.status) ||
          decision.referenceId !== referenceId || decision.attemptKey !== attemptKey || decision.fence !== fence || decision.intentSeq !== intentSeq) return unknown;
      const effects = await client.query(`SELECT EXISTS(SELECT 1 FROM fin_ledger.synthetic_movements WHERE reference_id=$1 AND movement_kind='REDEMPTION')
        OR EXISTS(SELECT 1 FROM fin_ledger.collection_matches WHERE reference_id=$1) AS present`, [referenceId]);
      if (effects.rows[0].present) throw new Error('FIN terminal no-effect invariant violated');
      const voucher = (await client.query('SELECT * FROM fin_ledger.vouchers WHERE voucher_id=$1 FOR UPDATE', [reservation.voucher_id])).rows[0];
      if (!voucher || Number(voucher.reserved_minor) < Number(reservation.voucher_minor)) throw new Error('FIN reservation invariant violated');
      if (reservation.evidence_ref) {
        const evidence = await client.query('SELECT evidence_ref FROM fin_ledger.supplement_evidence WHERE evidence_ref=$1 FOR UPDATE', [reservation.evidence_ref]);
        if (!evidence.rowCount) throw new Error('FIN evidence invariant violated');
      }
      const result={status:'RELEASED',referenceId,attemptKey,fence,intentSeq,resultVersion:1,finStatus:decision.status,syntheticOnly:true,realMoneyMoved:false};
      await client.query('UPDATE fin_ledger.vouchers SET reserved_minor=reserved_minor-$1 WHERE voucher_id=$2', [reservation.voucher_minor,reservation.voucher_id]);
      await client.query("UPDATE fin_ledger.payment_references SET status='RELEASED' WHERE reference_id=$1", [referenceId]);
      await client.query(`UPDATE fin_ledger.payment_reservations SET state='RELEASED',reconciliation_required=false,release_decision=$2::jsonb,release_result=$3::jsonb WHERE reference_id=$1`,
        [referenceId,JSON.stringify(decision),JSON.stringify(result)]);
      await this.#publishTerminal(client, ref, reservation, decision.status);
      await client.query('UPDATE fin_ledger.idempotency SET result=$2::jsonb WHERE key=$1', [attemptKey,JSON.stringify(result)]);
      return result;
    });
  }

  async readReservedAttempt({ referenceId, attemptKey }) {
    requireId(referenceId, 'referenceId'); requireId(attemptKey, 'attemptKey');
    const {rows} = await this.pool.query(`SELECT r.order_id,r.payment_revision,r.amount_minor,r.currency_code,r.status,
      p.state,p.attempt_key FROM fin_ledger.payment_references r
      JOIN fin_ledger.payment_reservations p ON p.reference_id=r.reference_id
      WHERE r.reference_id=$1 AND p.attempt_key=$2`, [referenceId,attemptKey]);
    if (!rows.length) return null;
    const row=rows[0];
    return {referenceId,attemptKey,orderId:row.order_id,paymentRevision:row.payment_revision,
      amountMinor:Number(row.amount_minor),currencyCode:row.currency_code,referenceStatus:row.status,reservationState:row.state};
  }

  async reservePayment(input) {
    for (const field of ['idempotencyKey','referenceId','voucherId']) requireId(input[field], field);
    requireMinor(input.voucherMinor, 'voucherMinor'); requireMinor(input.supplementMinor, 'supplementMinor');
    if (input.supplementMinor > 0) requireId(input.evidenceRef, 'evidenceRef');
    else if (input.evidenceRef != null) throw new TypeError('Evidence is only valid with a supplement');
    if (input.syntheticOnly !== true) return reject('SYNTHETIC_ONLY');
    if (!Number.isSafeInteger(input.voucherMinor + input.supplementMinor)) throw new TypeError('Amount overflow');
    try {
      return await transaction(this.pool, (client) => idempotent(client, 'fin_ledger', input.idempotencyKey, { ...input, operation: 'fin.reserve' }, async () => {
        const ref = (await client.query('SELECT * FROM fin_ledger.payment_references WHERE reference_id = $1 FOR UPDATE', [input.referenceId])).rows[0];
        if (!ref || ref.status !== 'OPEN') return reject('REFERENCE_NOT_OPEN');
        if (ref.price_approval_id === null) return reject('PRICE_BINDING_REQUIRED');
        if (Number(ref.amount_minor) !== input.voucherMinor + input.supplementMinor) return reject('AMOUNT_MISMATCH');
        const voucher = (await client.query('SELECT * FROM fin_ledger.vouchers WHERE voucher_id = $1 FOR UPDATE', [input.voucherId])).rows[0];
        if (!voucher || voucher.status !== 'ACTIVE' || Number(voucher.balance_minor) - Number(voucher.reserved_minor) < input.voucherMinor) return reject('VOUCHER_UNAVAILABLE');
        if (input.supplementMinor) {
          const evidence = (await client.query('SELECT * FROM fin_ledger.supplement_evidence WHERE evidence_ref = $1 FOR UPDATE', [input.evidenceRef])).rows[0];
          if (!evidence || Number(evidence.amount_minor) !== input.supplementMinor) return reject('EVIDENCE_MISMATCH');
          const used = await client.query("SELECT 1 FROM fin_ledger.payment_reservations WHERE evidence_ref = $1 AND state IN ('RESERVED','FINALIZED')", [input.evidenceRef]);
          if (used.rowCount) return reject('EVIDENCE_ALREADY_USED');
        }
        // The idempotency row and reference are locked. The counter and the
        // reservation commit together; retries return the stored result and
        // never consult an external fence issuer or advance the counter.
        const updated = await client.query(`UPDATE fin_ledger.payment_references
          SET fence_counter=fence_counter+1,intent_counter=intent_counter+1
          WHERE reference_id=$1 AND fence_counter < 9007199254740991 AND intent_counter < 9007199254740991
          RETURNING fence_counter,intent_counter`, [input.referenceId]);
        if (!updated.rowCount) return reject('FIN_FENCE_EXHAUSTED');
        const issued = {fence:Number(updated.rows[0].fence_counter),intentSeq:Number(updated.rows[0].intent_counter)};
        await client.query('UPDATE fin_ledger.vouchers SET reserved_minor = reserved_minor + $1 WHERE voucher_id = $2', [input.voucherMinor,input.voucherId]);
        await client.query("UPDATE fin_ledger.payment_references SET status = 'RESERVED' WHERE reference_id = $1", [input.referenceId]);
        await client.query(`INSERT INTO fin_ledger.payment_reservations (reference_id,attempt_key,voucher_id,voucher_minor,evidence_ref,supplement_minor,state,fence,intent_seq)
          VALUES ($1,$2,$3,$4,$5,$6,'RESERVED',$7,$8)`, [input.referenceId,input.idempotencyKey,input.voucherId,input.voucherMinor,input.evidenceRef ?? null,input.supplementMinor,issued.fence,issued.intentSeq]);
        return { status: 'RESERVED', referenceId: input.referenceId, attemptKey: input.idempotencyKey,
          voucherMinor: input.voucherMinor, supplementMinor: input.supplementMinor,
          ...issued, syntheticOnly: true, realMoneyMoved: false };
      }));
    } catch (error) {
      if (error.code === '23505') return reject('RESERVATION_CONFLICT');
      throw error;
    }
  }
}
