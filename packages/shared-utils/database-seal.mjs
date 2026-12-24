import { createHmac } from 'node:crypto';

// PostgreSQL cannot check Ed25519, but it can recompute an HMAC-SHA256. A seal
// lets a database refuse a statement whose origin is not proved, whatever role
// sends it. It complements the signature and never replaces it. The key is
// symmetric: its holders are the sealing process and the database owner. No
// service role can read it. Key custody and rotation are not designed.
export const SealPurpose = Object.freeze({ FinHold: 'fin-hold', FinResult: 'fin-result', CommerceAcknowledgement: 'commerce-ack' });
const PURPOSES = new Set(Object.values(SealPurpose)), BLOCK = 64;
const sealers = new WeakMap();

function checked({ purpose, keyId, secret } = {}) {
  if (!PURPOSES.has(purpose) || typeof keyId !== 'string' || !/^\S+$/.test(keyId) || !Buffer.isBuffer(secret) || secret.length < 32 || secret.length > BLOCK)
    throw new TypeError('A seal requires a known purpose, a keyId and a 32 to 64 byte secret');
  return { purpose, keyId, secret };
}

export function createDatabaseSealer(options) {
  const { purpose, keyId, secret } = checked(options), key = Buffer.from(secret);
  const sealer = Object.freeze({ seal(fingerprint) {
    if (typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) throw new TypeError('A seal covers a SHA-256 fingerprint');
    return Object.freeze({ keyId, mac: createHmac('sha256', key).update(`click26.db-seal.v1\n${purpose}\n${fingerprint}`).digest('hex') });
  } });
  sealers.set(sealer, purpose);
  return sealer;
}
export const isDatabaseSealer = (value, purpose) => purpose !== undefined && sealers.get(value) === purpose;

// The two padded HMAC key blocks that the database owner installs in `seal_keys`.
export function databaseSealKey(options) {
  const { purpose, keyId, secret } = checked(options), block = Buffer.alloc(BLOCK);
  secret.copy(block);
  return { purpose, keyId, innerKey: Buffer.from(block.map(b => b ^ 0x36)), outerKey: Buffer.from(block.map(b => b ^ 0x5c)) };
}
