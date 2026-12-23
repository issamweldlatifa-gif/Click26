export interface IdentityAccount {
  id: string;
  phoneNumber: string;
  passkeyEnrolled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface OtpChallenge {
  id: string;
  accountId: string;
  codeHash: string;
  purpose: "enrollment";
  attempts: number;
  expiresAt: number;
  consumedAt: number | null;
  createdAt: number;
}

export interface IdentitySession {
  id: string;
  accountId: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  revokedAt: number | null;
}

export interface IdentityStore {
  findAccountByPhone(phoneNumber: string): Promise<IdentityAccount | null>;
  findAccountById(id: string): Promise<IdentityAccount | null>;
  insertAccountIfAbsent(account: IdentityAccount): Promise<IdentityAccount>;
  findLatestOtpChallenge(accountId: string): Promise<OtpChallenge | null>;
  countOtpChallengesSince(accountId: string, sinceMs: number): Promise<number>;
  replaceOtpChallenge(accountId: string, consumedAtMs: number, challenge: OtpChallenge): Promise<void>;
  recordOtpFailure(challengeId: string, atMs: number, maxAttempts: number): Promise<{ attempts: number; consumed: boolean }>;
  consumeOtpChallenge(challengeId: string, atMs: number): Promise<boolean>;
  insertSession(session: IdentitySession): Promise<void>;
  findSessionByTokenHash(tokenHash: string): Promise<IdentitySession | null>;
  revokeSession(id: string, atMs: number): Promise<void>;
  revokeAllSessions(accountId: string, atMs: number): Promise<void>;
  touchSession(id: string, atMs: number): Promise<void>;
}

export interface IdentityClock {
  now(): number;
}

export interface IdentityRandom {
  int(maxExclusive: number): number;
  bytes(size: number): Uint8Array;
}

export interface OtpDelivery {
  deliverOtp(phoneNumber: string, code: string): Promise<void>;
}

export interface IdentityConfig {
  otpTtlMs?: number;
  maxAttempts?: number;
  resendIntervalMs?: number;
  maxChallengesPerHour?: number;
  sessionTtlMs?: number;
  tokenBytes?: number;
}

export interface IdentityServiceDeps {
  store: IdentityStore;
  clock?: IdentityClock;
  random?: IdentityRandom;
  delivery?: OtpDelivery;
  pepper?: string;
  config?: IdentityConfig;
}

export interface IdentityService {
  requestOtp(phoneNumber: string): Promise<{ status: "OTP_REQUESTED" }>;
  verifyOtp(phoneNumber: string, code: string): Promise<{ token: string; accountId: string; sessionId: string; expiresAt: number }>;
  authenticate(token: string): Promise<{ accountId: string; sessionId: string; expiresAt: number }>;
  revokeSession(token: string): Promise<{ revoked: true }>;
  revokeAllSessions(accountId: string): Promise<{ revoked: true }>;
  assertPasskeyEnrolled(accountId: string): Promise<{ accountId: string }>;
}

export declare function normalizePhoneNumber(value: unknown): string;
export declare function createIdentityService(deps: IdentityServiceDeps): IdentityService;
