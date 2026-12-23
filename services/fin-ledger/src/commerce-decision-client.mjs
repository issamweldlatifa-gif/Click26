import https from 'node:https';
import { createSecureContext } from 'node:tls';
import { fingerprint, requireId } from '../../../packages/pg-store/index.mjs';
import { PostgresFinLedgerStore } from './postgres-store.mjs';

const trustedClients = new WeakSet();
const syntheticRuntimes = new WeakSet();
// mTLS with Node's built-in CA and hostname verification; no insecure override.
export function createCommerceDecisionClient({ url, key, cert, ca, timeoutMs = 3000 }) {
  if (!url || !key || !cert || !ca || !Number.isInteger(timeoutMs) || timeoutMs < 1) throw new TypeError('Commerce mTLS configuration required');
  // Fail at composition time for malformed TLS material, not at first payment.
  createSecureContext({key,cert,ca,minVersion:'TLSv1.2'});
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.username || target.password || target.pathname !== '/' || target.search || target.hash) throw new TypeError('Commerce URL must be an HTTPS origin');
  function post(path, message) {
    const body=JSON.stringify(message);
    return new Promise((resolve,reject) => {
      const request=https.request({protocol:'https:',hostname:target.hostname,port:target.port || 443,path,method:'POST',key,cert,ca,
        rejectUnauthorized:true,minVersion:'TLSv1.2',headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)},timeout:timeoutMs}, response => {
        const chunks=[]; let size=0;
        response.on('data',chunk=>{size+=chunk.length;if(size>16384) response.destroy(new Error('Commerce response too large')); else chunks.push(chunk);});
        response.on('error',reject);
        response.on('end',()=>{try {if(response.statusCode!==200) throw new Error(`Commerce service answered ${response.statusCode}`); resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));} catch(error) {reject(error);}});
      });
      request.on('timeout',()=>request.destroy(new Error('Commerce service timeout')));
      request.on('error',reject); request.end(body);
    });
  }
  async function readCommerceDecision({ referenceId, attemptKey }) {
    requireId(referenceId,'referenceId'); requireId(attemptKey,'attemptKey');
    return post('/internal/payment-decision', {paymentReferenceId:referenceId,idempotencyKey:attemptKey});
  }
  async function verifyCommerceReceipt({referenceId,attemptKey,commerceReceipt}) {
    const decision=await readCommerceDecision({referenceId,attemptKey});
    return decision?.status === 'RECEIPT' && decision.paymentReferenceId === referenceId && decision.idempotencyKey === attemptKey &&
      decision.syntheticOnly === true && fingerprint(decision.result) === fingerprint(commerceReceipt);
  }
  const recordReceipt = (envelope) => post('/internal/payment-receipt', envelope);
  const deliverFinResult = (envelope) => post('/internal/fin-result', envelope);
  const client=Object.freeze({recordReceipt,readCommerceDecision,verifyCommerceReceipt,deliverFinResult}); trustedClients.add(client); return client;
}

// Opt-in sandbox composition only. Refuse missing/arbitrary fake verifier at
// startup. Without a result signer and the decision role's pool it cannot finalize,
// without a hold signer it cannot ask for a receipt, and without a price verifier it
// cannot create references. It has no no-effect verifier, so it can never release a hold, even when handed a signed decision.
export function createSyntheticFinRuntime({ pool, decisionPool, commerceClient, holdSigner, resultSigner, priceVerifier }) {
  if (!pool || !trustedClients.has(commerceClient)) throw new TypeError('A configured authenticated Commerce client is required');
  const runtime = new PostgresFinLedgerStore(pool, {decisionPool,commerceClient,holdSigner,resultSigner,priceVerifier});
  syntheticRuntimes.add(runtime);
  return runtime;
}

export function isSyntheticFinRuntime(runtime) { return syntheticRuntimes.has(runtime); }
export function isCommerceDecisionClient(client) { return trustedClients.has(client); }
