import { createHmac, randomBytes } from 'node:crypto';

const GENESIS_HASH = '0'.repeat(64);
const VALID_ACTIONS = Object.freeze([
  'role.granted',
  'role.revoked',
  'recovery.approved',
  'recovery.rejected',
  'recovery.completed',
  'passkey.registered',
]);

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

// Append-only audit log (E1-04, ADR-009/F119/F120): every event links to its
// predecessor by HMAC hash chain, so tampering with history is detectable by
// verifyChain(). The store surface has no update or delete by design.
export function createAuditService({ store, pepper, clock } = {}) {
  if (!store) throw new Error('Audit store is required');
  const now = () => (clock && typeof clock.now === 'function' ? clock.now() : Date.now());
  const randBytes = (size) => randomBytes(size);
  // An injected pepper keys the chain. Without one (local development only;
  // the module refuses to boot in production without AUDIT_PEPPER) a
  // per-process random pepper is generated, so hashes never use a fixed secret.
  const pepperKey = pepper || Buffer.from(randBytes(32)).toString('hex');
  const computeHash = (event) =>
    createHmac('sha256', pepperKey)
      .update(`${event.prevHash}|${event.actorId}|${event.action}|${event.subjectId}|${event.reason ?? ''}|${event.createdAt}`)
      .digest('hex');

  // Timestamps are strictly increasing within this process so chain order
  // (created_at, id) always equals append order for a single writer.
  let lastTimestamp = 0;
  function nextTimestamp() {
    const at = Math.max(now(), lastTimestamp + 1);
    lastTimestamp = at;
    return at;
  }

  async function append({ actorId, action, subjectId, reason } = {}) {
    if (!VALID_ACTIONS.includes(action)) fail('AUDIT_ACTION_INVALID');
    if (typeof actorId !== 'string' || !actorId || typeof subjectId !== 'string' || !subjectId) {
      fail('AUDIT_EVENT_INVALID');
    }
    let lastConflict;
    for (let attempt = 0; attempt < 10; attempt++) {
      const prevHash = (await store.getLastHash()) || GENESIS_HASH;
      const event = {
        id: `aud_${Buffer.from(randBytes(16)).toString('hex')}`,
        actorId,
        action,
        subjectId,
        reason: reason ?? null,
        prevHash,
        hash: '',
        createdAt: nextTimestamp(),
      };
      event.hash = computeHash(event);
      try {
        await store.appendEvent(event);
        return event;
      } catch (error) {
        // A concurrent append won the tail between our read and insert:
        // recompute over the new tail and retry. Any other store failure
        // propagates unchanged (fail closed).
        if (error && error.code === 'AUDIT_CHAIN_CONFLICT') {
          lastConflict = error;
          continue;
        }
        throw error;
      }
    }
    throw lastConflict;
  }

  async function listEvents(filters = {}) {
    return store.listEvents({
      actorId: filters.actorId,
      action: filters.action,
      subjectId: filters.subjectId,
      since: filters.since,
      limit: filters.limit,
    });
  }

  async function verifyChain() {
    const events = await store.getAllEvents();
    let prevHash = GENESIS_HASH;
    for (const event of events) {
      if (event.prevHash !== prevHash) return false;
      if (computeHash(event) !== event.hash) return false;
      prevHash = event.hash;
    }
    return true;
  }

  return { append, listEvents, verifyChain };
}
