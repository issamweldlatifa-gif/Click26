export const identityMigrations = [
  { version: '001', url: new URL('./migrations/001_identity.sql', import.meta.url) },
  { version: '002', url: new URL('./migrations/002_passkeys.sql', import.meta.url) },
  { version: '003', url: new URL('./migrations/003_recovery.sql', import.meta.url) },
  { version: '004', url: new URL('./migrations/004_roles.sql', import.meta.url) },
];
