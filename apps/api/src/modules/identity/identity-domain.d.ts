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
  authMethod: "otp" | "passkey";
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  revokedAt: number | null;
}

export interface PasskeyCredential {
  id: string;
  accountId: string;
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  aaguid: string | null;
  createdAt: number;
  lastUsedAt: number | null;
}

export type PasskeyChallengePurpose = "registration" | "authentication";

export interface PasskeyChallenge {
  id: string;
  accountId: string | null;
  purpose: PasskeyChallengePurpose;
  challenge: string;
  expiresAt: number;
  consumedAt: number | null;
  createdAt: number;
}

export interface RecoveryCode {
  id: string;
  accountId: string;
  codeHash: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  invalidatedAt: number | null;
}

export type RecoveryRequestStatus = "pending_review" | "approved" | "rejected" | "completed";

export interface RecoveryRequest {
  id: string;
  accountId: string;
  recoveryCodeId: string;
  status: RecoveryRequestStatus;
  reviewerRef: string | null;
  reviewReason: string | null;
  createdAt: number;
  decidedAt: number | null;
  completedAt: number | null;
}

export interface RecoveryEnrollmentToken {
  id: string;
  requestId: string;
  accountId: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

export type RoleName = "customer" | "seller" | "staff" | "admin" | "finance";

export interface AccountRole {
  id: string;
  accountId: string;
  role: RoleName;
  grantedBy: string;
  grantedAt: number;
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
  insertPasskeyCredential(credential: PasskeyCredential): Promise<void>;
  listPasskeyCredentials(accountId: string): Promise<PasskeyCredential[]>;
  getPasskeyCredentialByCredentialId(credentialId: string): Promise<PasskeyCredential | null>;
  updatePasskeyCredentialCounter(id: string, counter: number, lastUsedAtMs: number): Promise<boolean>;
  markPasskeyEnrolled(accountId: string, atMs: number): Promise<void>;
  insertPasskeyChallenge(challenge: PasskeyChallenge): Promise<void>;
  getPasskeyChallenge(id: string): Promise<PasskeyChallenge | null>;
  consumePasskeyChallenge(id: string, atMs: number): Promise<boolean>;
  insertRecoveryCode(code: RecoveryCode): Promise<void>;
  getRecoveryCodeByHash(codeHash: string): Promise<RecoveryCode | null>;
  consumeRecoveryCode(id: string, atMs: number): Promise<boolean>;
  invalidateRecoveryCodesForAccount(accountId: string, atMs: number, exceptId?: string): Promise<number>;
  listActiveRecoveryCodes(accountId: string, atMs?: number): Promise<RecoveryCode[]>;
  insertRecoveryRequest(request: RecoveryRequest): Promise<void>;
  getRecoveryRequest(id: string): Promise<RecoveryRequest | null>;
  decideRecoveryRequest(id: string, status: "approved" | "rejected", reviewerRef: string, reason: string, atMs: number): Promise<boolean>;
  completeRecoveryRequest(id: string, atMs: number): Promise<boolean>;
  rejectPendingRecoveryRequests(accountId: string, exceptId: string, atMs: number, reason: string): Promise<number>;
  insertRecoveryEnrollmentToken(token: RecoveryEnrollmentToken): Promise<void>;
  getRecoveryEnrollmentTokenByHash(tokenHash: string): Promise<RecoveryEnrollmentToken | null>;
  consumeRecoveryEnrollmentToken(id: string, atMs: number): Promise<boolean>;
  insertRoleIfAbsent(role: AccountRole): Promise<AccountRole>;
  listActiveRoles(accountId: string): Promise<AccountRole[]>;
  findActiveRole(accountId: string, role: RoleName): Promise<AccountRole | null>;
  revokeRole(accountId: string, role: RoleName, atMs: number): Promise<boolean>;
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

export interface PasskeyConfig {
  rpID?: string;
  rpName?: string;
  origin?: string;
  challengeTtlMs?: number;
  maxCredentialsPerAccount?: number;
}

export interface RolesConfig {
  stepUpWindowMs?: number;
}

export interface RecoveryConfig {
  codeCount?: number;
  codeTtlMs?: number;
  enrollmentTokenTtlMs?: number;
}

export interface RecoveryReview {
  reviewerRef: string;
  reason: string;
}

export interface PasskeyOptions {
  challenge: string;
  [key: string]: unknown;
}

export interface PasskeyVerifiedRegistration {
  verified: boolean;
  credentialId?: string;
  publicKey?: Uint8Array;
  counter?: number;
  transports?: string[];
  aaguid?: string | null;
  userVerified?: boolean;
}

export interface PasskeyVerifiedAuthentication {
  verified: boolean;
  credentialId?: string;
  newCounter?: number;
  userVerified?: boolean;
}

export interface IdentityWebauthnAdapter {
  generateRegistrationOptions(input: {
    userName: string;
    userID: string;
    excludeCredentials?: { id: string; transports?: string[] }[];
  }): Promise<PasskeyOptions>;
  verifyRegistrationResponse(input: {
    response: unknown;
    expectedChallenge: string;
  }): Promise<PasskeyVerifiedRegistration>;
  generateAuthenticationOptions(input: {
    allowCredentials: { id: string; transports?: string[] }[];
  }): Promise<PasskeyOptions>;
  verifyAuthenticationResponse(input: {
    response: unknown;
    expectedChallenge: string;
    credential: {
      credentialId: string;
      publicKey: Uint8Array;
      counter: number;
      transports?: string[];
    };
  }): Promise<PasskeyVerifiedAuthentication>;
}

export interface IdentityAuditSink {
  append(event: { actorId: string; action: string; subjectId: string; reason?: string | null }): Promise<unknown>;
}

export interface IdentityServiceDeps {
  store: IdentityStore;
  clock?: IdentityClock;
  random?: IdentityRandom;
  delivery?: OtpDelivery;
  pepper?: string;
  config?: IdentityConfig;
  webauthn?: IdentityWebauthnAdapter;
  passkeyConfig?: PasskeyConfig;
  recoveryConfig?: RecoveryConfig;
  rolesConfig?: RolesConfig;
  audit?: IdentityAuditSink;
}

export interface IdentityService {
  requestOtp(phoneNumber: string): Promise<{ status: "OTP_REQUESTED" }>;
  verifyOtp(phoneNumber: string, code: string): Promise<{ token: string; accountId: string; sessionId: string; expiresAt: number }>;
  authenticate(token: string): Promise<{ accountId: string; sessionId: string; expiresAt: number; createdAt: number; authMethod: "otp" | "passkey" }>;
  revokeSession(token: string): Promise<{ revoked: true }>;
  revokeAllSessions(accountId: string): Promise<{ revoked: true }>;
  assertPasskeyEnrolled(accountId: string): Promise<{ accountId: string }>;
  startPasskeyRegistration(token: string): Promise<{ challengeId: string; options: PasskeyOptions }>;
  finishPasskeyRegistration(token: string, response: unknown, challengeId: string): Promise<{ accountId: string; credentialId: string; passkeyEnrolled: true; credentialCount: number; warning?: string }>;
  startPasskeyAuthentication(phoneNumber: string): Promise<{ challengeId: string; options: PasskeyOptions }>;
  finishPasskeyAuthentication(response: unknown, challengeId: string): Promise<{ token: string; accountId: string; sessionId: string; expiresAt: number }>;
  generateRecoveryCodes(token: string): Promise<{ codes: string[]; expiresAt: number }>;
  redeemRecoveryCode(code: unknown): Promise<{ recoveryRequestId: string; status: "pending_review" }>;
  approveRecoveryRequest(requestId: string, review: RecoveryReview): Promise<{ recoveryRequestId: string; status: "approved"; accountId: string; enrollmentToken: string; expiresAt: number }>;
  rejectRecoveryRequest(requestId: string, review: RecoveryReview): Promise<{ recoveryRequestId: string; status: "rejected" }>;
  startPasskeyRegistrationRecovery(token: string): Promise<{ challengeId: string; options: PasskeyOptions }>;
  finishPasskeyRegistrationRecovery(token: string, response: unknown, challengeId: string): Promise<{ credentialId: string; passkeyEnrolled: true; sessionsRevoked: true }>;
  getMyRoles(token: string): Promise<{ accountId: string; phoneNumber: string; passkeyEnrolled: boolean; roles: RoleName[] }>;
  grantRole(callerToken: string, input: { accountId: string; role: string }): Promise<{ accountId: string; role: RoleName; grantedBy: string; grantedAt: number }>;
  revokeRole(callerToken: string, input: { accountId: string; role: string }): Promise<{ accountId: string; role: RoleName; revoked: boolean }>;
  requireRole(token: string, ...roles: RoleName[]): Promise<{ accountId: string; sessionId: string; expiresAt: number; createdAt: number; authMethod: "otp" | "passkey" }>;
  requireStepUp(token: string): Promise<{ accountId: string; sessionId: string; expiresAt: number; createdAt: number; authMethod: "otp" | "passkey" }>;
  hasRole(accountId: string, role: string): Promise<boolean>;
}

export declare function normalizePhoneNumber(value: unknown): string;
export declare function createIdentityService(deps: IdentityServiceDeps): IdentityService;
