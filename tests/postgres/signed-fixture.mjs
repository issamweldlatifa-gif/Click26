// Ephemeral, test-only signing identities. Production composition never imports
// this file, and no key is committed. A test key proves only that the code checks
// signatures; it says nothing about who may approve a price or a FIN result.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { SealPurpose, createDatabaseSealer, databaseSealKey } from '../../packages/shared-utils/database-seal.mjs';
import { priceApprovalFingerprint } from '../../packages/shared-utils/price-approval.mjs';
import { canonicalPriceApprovalClaims, createSignedPriceApprovalVerifier } from '../../packages/shared-utils/signed-price-approval.mjs';
import { createFinResultSigner, createFinResultVerifier } from '../../packages/shared-utils/fin-result-event.mjs';
import { createNoEffectDecisionSigner, createNoEffectDecisionVerifier } from '../../packages/shared-utils/fin-no-effect-decision.mjs';

const PRICE_KEY_ID='test-price-key';
export const FIN_KEY_ID='test-fin-result-key';
const DECISION_KEY_ID='test-fin-no-effect-key';
const pem = (key, type) => key.export({format:'pem',type}).toString();
const HOUR=3600000;
const resultSeal=(secret) => ({purpose:SealPurpose.FinResult,keyId:'test-fin-result-seal',secret}), acknowledgementSeal=(secret) => ({purpose:SealPurpose.CommerceAcknowledgement,keyId:'test-commerce-ack-seal',secret});

// Child processes rebuild the same verifiers and signer from their environment.
export const priceVerifierFromEnv = (now=()=>new Date()) => createSignedPriceApprovalVerifier({publicKeyPem:process.env.C26_TEST_PRICE_PUBLIC_KEY,keyId:PRICE_KEY_ID,now});
export const finSignerFromEnv = () => createFinResultSigner({privateKeyPem:process.env.C26_TEST_FIN_RESULT_PRIVATE_KEY,keyId:FIN_KEY_ID,
  databaseSealer:createDatabaseSealer(resultSeal(Buffer.from(process.env.C26_TEST_FIN_RESULT_SEAL_SECRET,'hex')))});
// Processes get the verifying key only; the decision itself arrives signed.
export const noEffectVerifierFromEnv = () => createNoEffectDecisionVerifier({publicKeyPem:process.env.C26_TEST_NO_EFFECT_PUBLIC_KEY,keyId:DECISION_KEY_ID});

export function createSignedFixture() {
  const price=generateKeyPairSync('ed25519'), fin=generateKeyPairSync('ed25519'), decider=generateKeyPairSync('ed25519');
  process.env.C26_TEST_NO_EFFECT_PUBLIC_KEY=pem(decider.publicKey,'spki');
  process.env.C26_TEST_PRICE_PUBLIC_KEY=pem(price.publicKey,'spki');
  process.env.C26_TEST_FIN_RESULT_PRIVATE_KEY=pem(fin.privateKey,'pkcs8');
  process.env.C26_TEST_FIN_RESULT_PUBLIC_KEY=pem(fin.publicKey,'spki');
  const resultSecret=randomBytes(32), acknowledgementSecret=randomBytes(32);
  process.env.C26_TEST_FIN_RESULT_SEAL_SECRET=resultSecret.toString('hex');
  const approvals=new Map();

  // Done by the database owner: no service role can read or write these keys.
  async function installSealKeys({commerce,fin}) {
    for (const [pool,schema,...keys] of [[commerce,'commerce',resultSeal(resultSecret)],[fin,'fin_ledger',resultSeal(resultSecret),acknowledgementSeal(acknowledgementSecret)]]) if (pool) for (const key of keys) {
      const {purpose,keyId,innerKey,outerKey}=databaseSealKey(key);
      await pool.query(`INSERT INTO ${schema}.seal_keys(purpose,key_id,inner_key,outer_key) VALUES($1,$2,$3,$4) ON CONFLICT (purpose,key_id) DO UPDATE SET inner_key=EXCLUDED.inner_key,outer_key=EXCLUDED.outer_key`,[purpose,keyId,innerKey,outerKey]);
    }
  }

  function signPrice({orderId,total,approvalId=`approval-${orderId}`,issuedAt=new Date(Date.now()-HOUR),expiresAt=new Date(Date.now()+HOUR),privateKey=price.privateKey}) {
    const orderContext={orderId,orderRevision:`order-revision-${orderId}`,planRevision:'test-plan',currency:'TND',
      parcels:[{parcelId:'test-parcel',packageRevision:'test-package',lines:[{offerId:'test-offer',offerVersion:'v1',quantity:1}]}]};
    const claims={approvalId,keyId:PRICE_KEY_ID,orderId,approvedOrderRevision:orderContext.orderRevision,
      approvedParcelsFingerprint:priceApprovalFingerprint({...orderContext,parcels:orderContext.parcels.map(p=>({...p,allocationMinor:total}))}),
      parcelAllocationsMinor:[{parcelId:'test-parcel',amountMinor:total}],finalTotalMinor:total,currency:'TND',
      issuedAt:issuedAt.toISOString(),expiresAt:expiresAt.toISOString()};
    return {claims,signature:sign(null,canonicalPriceApprovalClaims(claims),privateKey).toString('base64'),orderContext};
  }
  // One approval per order, shared by Commerce and FIN as in the real sequence.
  function priceFor(orderId,total) {
    if (!approvals.has(orderId)) approvals.set(orderId,signPrice({orderId,total}));
    const approval=approvals.get(orderId);
    if (approval.claims.finalTotalMinor !== total) throw new Error(`fixture total conflict for ${orderId}`);
    return approval;
  }
  // Stands for FIN's separate no-effect authority: it reads the attempt it decides.
  const decisionSigner=(privateKey) => createNoEffectDecisionSigner({privateKeyPem:pem(privateKey,'pkcs8'),keyId:DECISION_KEY_ID});
  const authority=decisionSigner(decider.privateKey);
  async function decideNoEffect(pool,{referenceId,attemptKey},status='NO_EFFECT',{signer=authority,...changes}={}) {
    const r=(await pool.query('SELECT r.*,p.fence,p.intent_seq FROM fin_ledger.payment_references r JOIN fin_ledger.payment_reservations p USING(reference_id) WHERE r.reference_id=$1',[referenceId])).rows[0];
    return signer.seal({decisionVersion:1,decisionId:`decision-${referenceId}`,referenceId,attemptKey,orderId:r.order_id,paymentRevision:r.payment_revision,fence:Number(r.fence),intentSeq:Number(r.intent_seq),
      amountMinor:Number(r.amount_minor),currencyCode:r.currency_code,status,decidedAt:new Date().toISOString(),syntheticOnly:true,...changes});
  }
  return {
    signPrice, priceFor, decideNoEffect, installSealKeys,
    acknowledgementSealer:createDatabaseSealer(acknowledgementSeal(acknowledgementSecret)),
    foreignAcknowledgementSealer:createDatabaseSealer(acknowledgementSeal(randomBytes(32))),
    noEffectVerifier:noEffectVerifierFromEnv(),
    foreignDecisionSigner:decisionSigner(generateKeyPairSync('ed25519').privateKey),
    approvedPrice:(orderId,total)=>({priceStatus:'FINAL_APPROVED',estimatedTotalMinor:total,priceApproval:priceFor(orderId,total)}),
    // `orderTotal` is needed only when the reference pays part of the order.
    withPrice:({orderTotal,...reference})=>({...reference,priceApproval:priceFor(reference.orderId,orderTotal ?? reference.amountMinor)}),
    priceVerifier:priceVerifierFromEnv(),
    resultSigner:finSignerFromEnv(),
    finResultVerifier:createFinResultVerifier({publicKeyPem:pem(fin.publicKey,'spki'),keyId:FIN_KEY_ID}),
    foreignResultSigner:createFinResultSigner({privateKeyPem:pem(generateKeyPairSync('ed25519').privateKey,'pkcs8'),keyId:FIN_KEY_ID,databaseSealer:createDatabaseSealer(resultSeal(randomBytes(32)))}),
    foreignPriceKey:generateKeyPairSync('ed25519').privateKey,
  };
}
