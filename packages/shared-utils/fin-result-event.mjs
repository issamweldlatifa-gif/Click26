import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

// Versioned FIN terminal-result message. FIN signs it inside its own database
// transaction; Commerce verifies the signature before reading any field. mTLS
// protects the transport, this signature protects the message at rest and on
// replay. Synthetic sandbox only: key custody and rotation are not designed.
export const FinTerminalStatus = Object.freeze({
  Succeeded: 'SUCCEEDED',
  NoEffect: 'NO_EFFECT',
  CancelledNoEffect: 'CANCELLED_NO_EFFECT',
});
const STATUSES = new Set(Object.values(FinTerminalStatus));
const DOMAIN = 'click26.fin-terminal-result.v1';
const FIELDS = ['eventVersion', 'referenceId', 'attemptKey', 'orderId', 'paymentRevision', 'fence', 'intentSeq', 'resultVersion',
  'amountMinor', 'currencyCode', 'status', 'priceApprovalId', 'priceApprovalFingerprint', 'syntheticOnly'];
const signers = new WeakSet();
const verifiers = new WeakSet();
const opaque = x => typeof x === 'string' && x.length > 0 && !/\s/.test(x);
const positive = x => Number.isSafeInteger(x) && x > 0;
const exactKeys = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));

export function canonicalFinResult(event) {
  if (!exactKeys(event, FIELDS) || event.eventVersion !== 1 ||
      !['referenceId', 'attemptKey', 'orderId', 'paymentRevision', 'priceApprovalId'].every(k => opaque(event[k])) ||
      !['fence', 'intentSeq', 'resultVersion', 'amountMinor'].every(k => positive(event[k])) ||
      event.currencyCode !== 'TND' || !STATUSES.has(event.status) || event.syntheticOnly !== true ||
      !/^[a-f0-9]{64}$/.test(event.priceApprovalFingerprint)) throw new TypeError('invalid FIN terminal result');
  return Buffer.from(JSON.stringify([DOMAIN, ...FIELDS.map(k => event[k])]), 'utf8');
}

export function finResultFingerprint(event) {
  return createHash('sha256').update(canonicalFinResult(event)).digest('hex');
}

export function createFinResultSigner({ privateKeyPem, keyId } = {}) {
  if (!opaque(keyId) || (typeof privateKeyPem !== 'string' && !Buffer.isBuffer(privateKeyPem))) throw new TypeError('FIN result private key and keyId are required');
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('Ed25519 private key is required');
  const signer = Object.freeze({
    seal: event => Object.freeze({ keyId, event: structuredClone(event), signature: sign(null, canonicalFinResult(event), key).toString('base64') }),
  });
  signers.add(signer);
  return signer;
}

export function createFinResultVerifier({ publicKeyPem, keyId } = {}) {
  if (!opaque(keyId) || typeof publicKeyPem !== 'string') throw new TypeError('FIN result public key and keyId are required');
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('Ed25519 public key is required');
  const verifier = Object.freeze({
    // Returns a private copy of the authenticated event, or null.
    open(envelope) {
      try {
        if (!exactKeys(envelope, ['keyId', 'event', 'signature']) || envelope.keyId !== keyId ||
            typeof envelope.signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature)) return null;
        const event = structuredClone(envelope.event);
        return verify(null, canonicalFinResult(event), key, Buffer.from(envelope.signature, 'base64')) ? event : null;
      } catch { return null; }
    },
  });
  verifiers.add(verifier);
  return verifier;
}

export const isFinResultSigner = value => signers.has(value);
export const isFinResultVerifier = value => verifiers.has(value);
