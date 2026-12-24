-- F424 PostgreSQL implementation is outside this sandbox's agreed scope.
-- Never discard data or guess how to migrate a previously used activation.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_ledger.vouchers
             WHERE face_value_minor IS NOT NULL OR activation_reference_id IS NOT NULL OR activation_evidence_ref IS NOT NULL)
     OR EXISTS (SELECT 1 FROM fin_ledger.synthetic_movements WHERE operation = 'F424') THEN
    RAISE EXCEPTION 'F424 data requires separate reconciliation before removing PostgreSQL activation';
  END IF;
END $$;
ALTER TABLE fin_ledger.vouchers
  DROP COLUMN face_value_minor,
  DROP COLUMN activation_reference_id,
  DROP COLUMN activation_evidence_ref;
-- Keep migrations 006/007 and their F420/F424 classification constraints intact;
-- this sandbox adds a narrower scope until F424 has its own approved storage.
ALTER TABLE fin_ledger.synthetic_movements
  ADD CONSTRAINT synthetic_postgres_f420_only CHECK (operation = 'F420');
