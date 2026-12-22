import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { requireId } from '../../../packages/pg-store/index.mjs';
import { SealPurpose, isDatabaseSealer } from '../../../packages/shared-utils/database-seal.mjs';
import { SyntheticFinInbox } from './synthetic-fin-inbox.mjs';

// Synthetic internal service boundary: decision reads and FIN result delivery.
// Both client certificate trust and a pinned client identity are mandatory. The
// delivery route is absent unless an inbox, which checks FIN's signature itself,
// is configured. It seals each committed result for FIN's database, which records a
// delivery only with that seal. This is not a Match endpoint; that one is still undesigned.
export function createCommerceDecisionServer({ store, inbox, acknowledgementSealer, key, cert, ca, expectedClientCertificate }) {
  if (!store || typeof store.readPaymentDecision !== 'function' || !key || !cert || !ca || !expectedClientCertificate)
    throw new TypeError('Commerce decision server requires store, mTLS configuration and pinned client identity');
  if (inbox !== undefined && !(inbox instanceof SyntheticFinInbox)) throw new TypeError('FIN result delivery requires the signature-verifying inbox');
  if (inbox && !isDatabaseSealer(acknowledgementSealer, SealPurpose.CommerceAcknowledgement)) throw new TypeError('FIN result delivery requires a sealer for its acknowledgements');
  const expectedFingerprint = new X509Certificate(expectedClientCertificate).fingerprint256;
  const routes = new Map([['/internal/payment-decision', { failure: [400, 'DECISION_UNAVAILABLE'], handle: async (input) => {
    if (!input || Object.keys(input).sort().join(',') !== 'idempotencyKey,paymentReferenceId') throw new TypeError('Invalid request');
    requireId(input.paymentReferenceId,'paymentReferenceId'); requireId(input.idempotencyKey,'idempotencyKey');
    return store.readPaymentDecision(input);
  } }]]);
  // A failure here is transient for the sender: it must retry, never conclude.
  if (inbox) routes.set('/internal/fin-result', { failure: [503, 'RESULT_NOT_ACKNOWLEDGED'], handle: async (input) => {
    const answer = await inbox.applyResult(input);
    return answer.status === 'APPLIED' ? { ...answer, seal: acknowledgementSealer.seal(answer.eventFingerprint) } : answer;
  } });
  return https.createServer({ key, cert, ca, requestCert:true, rejectUnauthorized:true, minVersion:'TLSv1.2' }, async (req, res) => {
    const respond = (status, body) => { res.writeHead(status, {'content-type':'application/json','cache-control':'no-store'}); res.end(JSON.stringify(body)); };
    if (!req.socket.authorized || req.socket.getPeerCertificate().fingerprint256 !== expectedFingerprint) return respond(403,{error:'FORBIDDEN'});
    const route = req.method === 'POST' ? routes.get(req.url) : undefined;
    if (!route) return respond(404,{error:'NOT_FOUND'});
    let size=0; const chunks=[];
    try {
      for await (const chunk of req) { size+=chunk.length; if(size>16384) return respond(413,{error:'TOO_LARGE'}); chunks.push(chunk); }
      return respond(200, await route.handle(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
    } catch { return respond(route.failure[0],{error:route.failure[1]}); }
  });
}
