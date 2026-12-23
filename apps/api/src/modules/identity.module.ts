import { Module } from "@nestjs/common";
import { createIdentityService } from "./identity/identity-domain";
import type { IdentityStore } from "./identity/identity-domain";
import { createIdentityMemoryStore } from "./identity/identity-memory-store";
import { createIdentityPostgresStore } from "./identity/identity-postgres-store";

// Core unit: الشخص/الحساب والدور والتفويض وسياق الجهاز
export const IDENTITY_STORE = "IDENTITY_STORE";
export const IDENTITY_SERVICE = "IDENTITY_SERVICE";

function createIdentityStore(): IdentityStore {
  const url = process.env.IDENTITY_DATABASE_URL;
  if (url) return createIdentityPostgresStore(url) as IdentityStore;
  if (process.env.NODE_ENV === "production") {
    throw new Error("IDENTITY_DATABASE_URL is required in production");
  }
  return createIdentityMemoryStore();
}

@Module({
  providers: [
    { provide: IDENTITY_STORE, useFactory: () => createIdentityStore() },
    {
      provide: IDENTITY_SERVICE,
      useFactory: (store: IdentityStore) => {
        if (process.env.NODE_ENV === "production" && !process.env.IDENTITY_OTP_PEPPER) {
          throw new Error("IDENTITY_OTP_PEPPER is required in production");
        }
        return createIdentityService({
          store,
          delivery: { deliverOtp: async () => undefined },
          pepper: process.env.IDENTITY_OTP_PEPPER,
        });
      },
      inject: [IDENTITY_STORE],
    },
  ],
})
export class IdentityModule {}
