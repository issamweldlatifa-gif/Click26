import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { requireId } from '../../../packages/pg-store/index.mjs';

// Synthetic internal service boundary. It never accepts a caller-supplied result.
// Both client certificate trust and a pinned client identity are mandatory.
export function createCommerceDecisionServer({ store, key, cert, ca, expectedClientCertificate }) {
  if (!store || typeof store.readPaymentDecision !== 'function' || !key || !cert || !ca || !expectedClientCertificate)
    throw new TypeError('Commerce decision server requires store, mTLS configuration and pinned client identity');
  const expectedFingerprint = new X509Certificate(expectedClientCertificate).fingerprint256;
  return https.createServer({ key, cert, ca, requestCert:true, rejectUnauthorized:true, minVersion:'TLSv1.2' }, async (req, res) => {
    const respond = (status, body) => { res.writeHead(status, {'content-type':'application/json','cache-control':'no-store'}); res.end(JSON.stringify(body)); };
    if (!req.socket.authorized || req.socket.getPeerCertificate().fingerprint256 !== expectedFingerprint) return respond(403,{error:'FORBIDDEN'});
    if (req.method !== 'POST' || req.url !== '/internal/payment-decision') return respond(404,{error:'NOT_FOUND'});
    let size=0; const chunks=[];
    try {
      for await (const chunk of req) { size+=chunk.length; if(size>16384) return respond(413,{error:'TOO_LARGE'}); chunks.push(chunk); }
      const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!input || Object.keys(input).sort().join(',') !== 'idempotencyKey,paymentReferenceId') throw new TypeError('Invalid request');
      requireId(input.paymentReferenceId,'paymentReferenceId'); requireId(input.idempotencyKey,'idempotencyKey');
      const decision=await store.readPaymentDecision(input);
      return respond(200,decision);
    } catch { return respond(400,{error:'DECISION_UNAVAILABLE'}); }
  });
}
