ALTER TABLE audit.audit_events ADD COLUMN seq bigserial NOT NULL;
-- The runtime role inserts without naming seq, so nextval needs USAGE on the
-- backing sequence; table-level INSERT alone does not grant it.
GRANT USAGE ON SEQUENCE audit.audit_events_seq_seq TO c26_audit_app;
