// In-memory AuditStore for tests and local development only. Append-only by
// construction: there is deliberately no update or delete method. Rows are
// returned as copies so callers can never rewrite stored history.
const GENESIS_HASH = '0'.repeat(64);

export function createAuditMemoryStore() {
  const events = [];
  const byOrder = (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  return {
    async appendEvent(event) {
      const last = events[events.length - 1];
      const expectedPrev = last ? last.hash : GENESIS_HASH;
      if (event.prevHash !== expectedPrev) {
        const error = new Error('AUDIT_CHAIN_CONFLICT');
        error.code = 'AUDIT_CHAIN_CONFLICT';
        throw error;
      }
      events.push({ ...event });
    },
    async listEvents({ actorId, action, subjectId, since, limit } = {}) {
      let rows = events.filter(
        (e) =>
          (actorId == null || e.actorId === actorId) &&
          (action == null || e.action === action) &&
          (subjectId == null || e.subjectId === subjectId) &&
          (since == null || e.createdAt >= since),
      );
      rows = [...rows].sort(byOrder);
      if (limit != null) rows = rows.slice(0, limit);
      return rows.map((e) => ({ ...e }));
    },
    async getLastHash() {
      const last = events[events.length - 1];
      return last ? last.hash : null;
    },
    async getAllEvents() {
      return [...events].sort(byOrder).map((e) => ({ ...e }));
    },
  };
}
