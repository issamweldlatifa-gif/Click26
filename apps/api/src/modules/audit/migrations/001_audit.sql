CREATE TABLE audit.audit_events (
  id text PRIMARY KEY,
  actor_id text NOT NULL,
  action text NOT NULL CHECK (action IN ('role.granted','role.revoked','recovery.approved','recovery.rejected','recovery.completed','passkey.registered')),
  subject_id text NOT NULL,
  reason text,
  prev_hash text NOT NULL,
  hash text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX audit_events_actor_id_idx ON audit.audit_events (actor_id);
CREATE INDEX audit_events_action_idx ON audit.audit_events (action);
CREATE INDEX audit_events_subject_id_idx ON audit.audit_events (subject_id);
