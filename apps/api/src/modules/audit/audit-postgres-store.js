import { createPool, transaction } from '@c26/pg-store';

// PostgreSQL AuditStore. Append-only: SELECT/INSERT surface only, every
// statement inside the audit schema, schema names never interpolated from
// configuration. Appends are serialized with an advisory transaction lock
// (same pattern as pg-store migrations) so parallel chains cannot fork.
// The factory accepts a connection string or an existing pool, so
// integration tests own the pool lifecycle — the identity pattern.
const GENESIS_HASH = '0'.repeat(64);

export function createAuditPostgresStore(connectionStringOrPool) {
  const pool =
    typeof connectionStringOrPool === 'string' ? createPool(connectionStringOrPool) : connectionStringOrPool;
  if (!pool) throw new Error('Audit postgres store requires a connection string or pool');
  const iso = (ms) => new Date(ms).toISOString();
  const msRequired = (value) => new Date(value).getTime();

  const eventRow = (r) =>
    r
      ? {
          id: r.id,
          actorId: r.actor_id,
          action: r.action,
          subjectId: r.subject_id,
          reason: r.reason,
          prevHash: r.prev_hash,
          hash: r.hash,
          createdAt: msRequired(r.created_at),
        }
      : null;

  const COLUMNS = 'id, actor_id, action, subject_id, reason, prev_hash, hash, created_at';

  return {
    async appendEvent(event) {
      await transaction(pool, async (client) => {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('click26:audit:append'))`);
        const { rows } = await client.query(
          `SELECT hash FROM audit.audit_events ORDER BY created_at DESC, id DESC LIMIT 1`,
        );
        const lastHash = rows[0] ? rows[0].hash : GENESIS_HASH;
        if (lastHash !== event.prevHash) {
          const error = new Error('AUDIT_CHAIN_CONFLICT');
          error.code = 'AUDIT_CHAIN_CONFLICT';
          throw error;
        }
        await client.query(
          'INSERT INTO audit.audit_events (id, actor_id, action, subject_id, reason, prev_hash, hash, created_at) '
            + 'VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [
            event.id,
            event.actorId,
            event.action,
            event.subjectId,
            event.reason ?? null,
            event.prevHash,
            event.hash,
            iso(event.createdAt),
          ],
        );
      });
    },
    async listEvents({ actorId, action, subjectId, since, limit } = {}) {
      const conditions = [];
      const params = [];
      if (actorId != null) { params.push(actorId); conditions.push(`actor_id = $${params.length}`); }
      if (action != null) { params.push(action); conditions.push(`action = $${params.length}`); }
      if (subjectId != null) { params.push(subjectId); conditions.push(`subject_id = $${params.length}`); }
      if (since != null) { params.push(iso(since)); conditions.push(`created_at >= $${params.length}`); }
      let limitClause = '';
      if (limit != null) { params.push(limit); limitClause = ` LIMIT $${params.length}`; }
      const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM audit.audit_events${where} ORDER BY created_at, id${limitClause}`,
        params,
      );
      return rows.map(eventRow);
    },
    async getLastHash() {
      const { rows } = await pool.query(
        'SELECT hash FROM audit.audit_events ORDER BY created_at DESC, id DESC LIMIT 1',
      );
      return rows[0] ? rows[0].hash : null;
    },
    async getAllEvents() {
      const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM audit.audit_events ORDER BY created_at, id`,
      );
      return rows.map(eventRow);
    },
  };
}
