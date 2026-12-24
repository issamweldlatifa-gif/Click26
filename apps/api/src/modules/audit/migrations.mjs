export const auditMigrations = [
  { version: '001', url: new URL('./migrations/001_audit.sql', import.meta.url) },
  { version: '002', url: new URL('./migrations/002_audit_seq.sql', import.meta.url) },
];
