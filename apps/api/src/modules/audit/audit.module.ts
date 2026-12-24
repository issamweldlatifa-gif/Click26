import { Module } from "@nestjs/common";
import { coreDatabaseUrl } from "../../core/core-database-url.js";
import { createAuditService } from "./audit-domain";
import type { AuditStore } from "./audit-domain";
import { createAuditMemoryStore } from "./audit-memory-store";
import { createAuditPostgresStore } from "./audit-postgres-store";

// Append-only audit unit (E1-04): separate schema and role from identity.
// Exports AUDIT_SERVICE only; no HTTP surface in this task.
export const AUDIT_STORE = "AUDIT_STORE";
export const AUDIT_SERVICE = "AUDIT_SERVICE";

function createAuditStore(): AuditStore {
  const url = coreDatabaseUrl("audit");
  if (url) return createAuditPostgresStore(url) as AuditStore;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CORE_DATABASE_URL (or AUDIT_DATABASE_URL) is required in production");
  }
  return createAuditMemoryStore();
}

@Module({
  exports: [AUDIT_SERVICE],
  providers: [
    { provide: AUDIT_STORE, useFactory: () => createAuditStore() },
    {
      provide: AUDIT_SERVICE,
      useFactory: (store: AuditStore) => {
        if (process.env.NODE_ENV === "production" && !process.env.AUDIT_PEPPER) {
          throw new Error("AUDIT_PEPPER is required in production");
        }
        return createAuditService({ store, pepper: process.env.AUDIT_PEPPER });
      },
      inject: [AUDIT_STORE],
    },
  ],
})
export class AuditModule {}
