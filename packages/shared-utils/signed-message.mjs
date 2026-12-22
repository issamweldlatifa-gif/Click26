import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { isDatabaseSealer } from './database-seal.mjs';

// Shared Ed25519 envelope for versioned service messages. Each message type has
// its own domain and exact field list, so a signature for one type is never
// valid for another. A signature proves the use of a configured key; it does not
// prove who holds that key. Key custody and rotation are not designed.
export const opaque = x => typeof x === 'string' && x.length > 0 && !/\s/.test(x);
export const positive = x => Number.isSafeInteger(x) && x > 0;
const exactKeys = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));

// Compares keys, not their names: two roles must not share one key.
export const publicKeyFingerprint = key => createHash('sha256').update((key.type === 'private' ? createPublicKey(key) : key).export({ format: 'der', type: 'spki' })).digest('hex');

// `sealPurpose` marks a message that a database must also recognise. Its envelope
// carries a seal over the fingerprint. The signature does not cover that seal and
// `open` does not judge it: only the receiving database can.
export function defineSignedMessage({ name, domain, bodyKey, fields, valid, sealPurpose }) {
  const signers = new WeakSet(), verifiers = new WeakSet(), envelopeKeys = ['keyId', bodyKey, 'signature', ...(sealPurpose ? ['seal'] : [])];
  function canonical(body) {
    if (!exactKeys(body, fields) || !valid(body)) throw new TypeError(`invalid ${name}`);
    return Buffer.from(JSON.stringify([domain, ...fields.map(k => body[k])]), 'utf8');
  }
  const fingerprint = body => createHash('sha256').update(canonical(body)).digest('hex');
  function createSigner({ privateKeyPem, keyId, databaseSealer } = {}) {
    if (!opaque(keyId) || (typeof privateKeyPem !== 'string' && !Buffer.isBuffer(privateKeyPem))) throw new TypeError(`${name} private key and keyId are required`);
    const key = createPrivateKey(privateKeyPem);
    if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('Ed25519 private key is required');
    if (sealPurpose && !isDatabaseSealer(databaseSealer, sealPurpose)) throw new TypeError(`${name} needs a database sealer for ${sealPurpose}`);
    const signer = Object.freeze({ keyFingerprint: publicKeyFingerprint(key),
      seal: body => Object.freeze({ keyId, [bodyKey]: structuredClone(body), signature: sign(null, canonical(body), key).toString('base64'),
        ...(sealPurpose ? { seal: databaseSealer.seal(fingerprint(body)) } : {}) }) });
    signers.add(signer);
    return signer;
  }
  function createVerifier({ publicKeyPem, keyId } = {}) {
    if (!opaque(keyId) || typeof publicKeyPem !== 'string') throw new TypeError(`${name} public key and keyId are required`);
    const key = createPublicKey(publicKeyPem);
    if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('Ed25519 public key is required');
    const verifier = Object.freeze({ keyFingerprint: publicKeyFingerprint(key),
      // Returns a private copy of the authenticated body, or null.
      open(envelope) {
        try {
          if (!exactKeys(envelope, envelopeKeys) || envelope.keyId !== keyId ||
              typeof envelope.signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature)) return null;
          const body = structuredClone(envelope[bodyKey]);
          return verify(null, canonical(body), key, Buffer.from(envelope.signature, 'base64')) ? body : null;
        } catch { return null; }
      } });
    verifiers.add(verifier);
    return verifier;
  }
  return Object.freeze({ canonical, createSigner, createVerifier, isSigner: x => signers.has(x), isVerifier: x => verifiers.has(x), fingerprint });
}
