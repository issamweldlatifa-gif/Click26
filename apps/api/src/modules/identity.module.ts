import { Module } from "@nestjs/common";
import { coreDatabaseUrl } from "../core/core-database-url.js";
import { createIdentityService } from "./identity/identity-domain";
import type { IdentityStore, IdentityWebauthnAdapter } from "./identity/identity-domain";
import { createIdentityMemoryStore } from "./identity/identity-memory-store";
import { createIdentityPostgresStore } from "./identity/identity-postgres-store";
import { createIdentityWebauthnAdapter } from "./identity/identity-webauthn-adapter";
import { IdentityAccountController, IdentityController } from "./identity/identity.controller";
import { AUDIT_SERVICE, AuditModule } from "./audit/audit.module";
import type { AuditService } from "./audit/audit-domain";

// Core unit: الشخص/الحساب والدور والتفويض وسياق الجهاز
export const IDENTITY_STORE = "IDENTITY_STORE";
export const IDENTITY_SERVICE = "IDENTITY_SERVICE";
export const IDENTITY_WEBAUTHN = "IDENTITY_WEBAUTHN";

function createIdentityStore(): IdentityStore {
  const url = coreDatabaseUrl("identity");
  if (url) return createIdentityPostgresStore(url) as IdentityStore;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CORE_DATABASE_URL (or IDENTITY_DATABASE_URL) is required in production");
  }
  return createIdentityMemoryStore();
}

function resolvePasskeyConfig() {
  const rpID = process.env.IDENTITY_RP_ID;
  const origin = process.env.IDENTITY_RP_ORIGIN;
  if (process.env.NODE_ENV === "production") {
    if (!rpID) throw new Error("IDENTITY_RP_ID is required in production");
    if (!origin) throw new Error("IDENTITY_RP_ORIGIN is required in production");
  }
  return {
    rpID: rpID || "localhost",
    rpName: process.env.IDENTITY_RP_NAME || "Click26",
    origin: origin || "http://localhost:3001",
    challengeTtlMs: 5 * 60 * 1000,
    maxCredentialsPerAccount: 10,
  };
}

@Module({
  imports: [AuditModule],
  controllers: [IdentityController, IdentityAccountController],
  providers: [
    { provide: IDENTITY_STORE, useFactory: () => createIdentityStore() },
    {
      provide: IDENTITY_WEBAUTHN,
      useFactory: () => {
        const { rpID, rpName, origin } = resolvePasskeyConfig();
        return createIdentityWebauthnAdapter({ rpID, rpName, origin });
      },
    },
    {
      provide: IDENTITY_SERVICE,
      useFactory: (store: IdentityStore, webauthn: IdentityWebauthnAdapter, audit: AuditService) => {
        if (process.env.NODE_ENV === "production" && !process.env.IDENTITY_OTP_PEPPER) {
          throw new Error("IDENTITY_OTP_PEPPER is required in production");
        }
        return createIdentityService({
          store,
          webauthn,
          passkeyConfig: resolvePasskeyConfig(),
          recoveryConfig: { codeCount: 10, codeTtlMs: 90 * 24 * 60 * 1000, enrollmentTokenTtlMs: 30 * 60 * 1000 },
          rolesConfig: { stepUpWindowMs: 10 * 60 * 1000 },
          audit,
          delivery: { deliverOtp: async () => undefined },
          pepper: process.env.IDENTITY_OTP_PEPPER,
        });
      },
      inject: [IDENTITY_STORE, IDENTITY_WEBAUTHN, AUDIT_SERVICE],
    },
  ],
})
export class IdentityModule {}
