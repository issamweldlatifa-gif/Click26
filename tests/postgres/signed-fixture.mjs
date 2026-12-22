// Ephemeral, test-only signing identities. Production composition never imports
// this file, and no key is committed. A test key proves only that the code checks
// signatures; it says nothing about who may approve a price or a FIN result.
import { generateKeyPairSync, sign } from 'node:crypto';
import { priceApprovalFingerprint } from '../../packages/shared-utils/price-approval.mjs';
import { canonicalPriceApprovalClaims, createSignedPriceApprovalVerifier } from '../../packages/shared-utils/signed-price-approval.mjs';
import { createFinResultSigner, createFinResultVerifier } from '../../packages/shared-utils/fin-result-event.mjs';

const PRICE_KEY_ID='test-price-key';
export const FIN_KEY_ID='test-fin-result-key';
const pem = (key, type) => key.export({format:'pem',type}).toString();
const HOUR=3600000;

// Child processes rebuild the same verifiers and signer from their environment.
export const priceVerifierFromEnv = (now=()=>new Date()) => createSignedPriceApprovalVerifier({publicKeyPem:process.env.C26_TEST_PRICE_PUBLIC_KEY,keyId:PRICE_KEY_ID,now});
export const finSignerFromEnv = () => createFinResultSigner({privateKeyPem:process.env.C26_TEST_FIN_RESULT_PRIVATE_KEY,keyId:FIN_KEY_ID});

export function createSignedFixture() {
  const price=generateKeyPairSync('ed25519'), fin=generateKeyPairSync('ed25519');
  process.env.C26_TEST_PRICE_PUBLIC_KEY=pem(price.publicKey,'spki');
  process.env.C26_TEST_FIN_RESULT_PRIVATE_KEY=pem(fin.privateKey,'pkcs8');
  process.env.C26_TEST_FIN_RESULT_PUBLIC_KEY=pem(fin.publicKey,'spki');
  const approvals=new Map();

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
  return {
    signPrice, priceFor,
    approvedPrice:(orderId,total)=>({priceStatus:'FINAL_APPROVED',estimatedTotalMinor:total,priceApproval:priceFor(orderId,total)}),
    // `orderTotal` is needed only when the reference pays part of the order.
    withPrice:({orderTotal,...reference})=>({...reference,priceApproval:priceFor(reference.orderId,orderTotal ?? reference.amountMinor)}),
    priceVerifier:priceVerifierFromEnv(),
    resultSigner:finSignerFromEnv(),
    finResultVerifier:createFinResultVerifier({publicKeyPem:pem(fin.publicKey,'spki'),keyId:FIN_KEY_ID}),
    foreignResultSigner:createFinResultSigner({privateKeyPem:pem(generateKeyPairSync('ed25519').privateKey,'pkcs8'),keyId:FIN_KEY_ID}),
    foreignPriceKey:generateKeyPairSync('ed25519').privateKey,
  };
}
