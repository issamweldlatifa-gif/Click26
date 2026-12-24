import type { IdentityWebauthnAdapter } from "./identity-domain";

export interface IdentityWebauthnAdapterConfig {
  rpID: string;
  rpName: string;
  origin: string;
}

export declare function createIdentityWebauthnAdapter(
  config: IdentityWebauthnAdapterConfig,
): IdentityWebauthnAdapter;
