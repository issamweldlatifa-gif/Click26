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
  async function readCommerceDecision({ referenceId, attemptKey }) {
    requireId(referenceId,'referenceId'); requireId(attemptKey,'attemptKey');
    const body=JSON.stringify({paymentReferenceId:referenceId,idempotencyKey:attemptKey});
    return new Promise((resolve,reject) => {
      const request=https.request({protocol:'https:',hostname:target.hostname,port:target.port || 443,path:'/internal/payment-decision',method:'POST',key,cert,ca,
        rejectUnauthorized:true,minVersion:'TLSv1.2',headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)},timeout:timeoutMs}, response => {
        const chunks=[]; let size=0;
        response.on('data',chunk=>{size+=chunk.length;if(size>16384) response.destroy(new Error('Decision response too large')); else chunks.push(chunk);});
        response.on('error',reject);
        response.on('end',()=>{try {if(response.statusCode!==200) throw new Error('Decision service rejected request'); resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));} catch(error) {reject(error);}});
      });
      request.on('timeout',()=>request.destroy(new Error('Decision service timeout')));
      request.on('error',reject); request.end(body);
    });
  }
  async function verifyCommerceMatch({referenceId,attemptKey,commerceMatch}) {
    const decision=await readCommerceDecision({referenceId,attemptKey});
    return decision?.status === 'MATCHED' && decision.paymentReferenceId === referenceId && decision.idempotencyKey === attemptKey &&
      decision.syntheticOnly === true && fingerprint(decision.result) === fingerprint(commerceMatch);
  }
  const client=Object.freeze({readCommerceDecision,verifyCommerceMatch}); trustedClients.add(client); return client;
}

// Opt-in sandbox composition only. Refuse missing/arbitrary fake verifier at startup.
export function createSyntheticFinRuntime({ pool, commerceClient }) {
  if (!pool || !trustedClients.has(commerceClient)) throw new TypeError('A configured authenticated Commerce client is required');
  const runtime = new PostgresFinLedgerStore(pool, {commerceClient});
  syntheticRuntimes.add(runtime);
  return runtime;
}

// Explicit sandbox-only composition: enables transactional fence allocation but
// cannot authorize a no-effect release. It is not a production FIN authority.
// Deliberately do not accept a callback from callers of this factory.
export function createFencedFinTestRuntime({ pool, commerceClient }) {
  if (!pool || !trustedClients.has(commerceClient)) throw new TypeError('A configured authenticated Commerce client is required');
  const finAuthority = Object.freeze({ decideNoEffect: async () => ({ status:'UNKNOWN' }) });
  const runtime = new PostgresFinLedgerStore(pool, {commerceClient,finAuthority});
  syntheticRuntimes.add(runtime);
  return runtime;
}

export function isSyntheticFinRuntime(runtime) { return syntheticRuntimes.has(runtime); }
export function isCommerceDecisionClient(client) { return trustedClients.has(client); }
