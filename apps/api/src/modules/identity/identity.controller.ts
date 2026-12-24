import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import type { IdentityService } from "./identity-domain";

// Passkey endpoints only (E1-02b): registration requires a 4a session,
// authentication starts from a phone number. Domain failures collapse to one
// generic 401 (no account-existence or verification detail leaks); only
// malformed input is a 400. The IDENTITY_SERVICE token is declared in
// ../identity.module (string literal here avoids a circular import).
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bearerToken(authorization: string | undefined): string {
  if (!authorization || !authorization.startsWith("Bearer ")) {
    throw new UnauthorizedException();
  }
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) throw new UnauthorizedException();
  return token;
}

@Controller("api/identity/passkeys")
export class IdentityController {
  constructor(
    @Inject("IDENTITY_SERVICE") private readonly identity: IdentityService,
  ) {}

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof UnauthorizedException) {
        throw error;
      }
      const code = (error as { code?: unknown } | null)?.code;
      if (code === "INVALID_PHONE_NUMBER") throw new BadRequestException();
      throw new UnauthorizedException();
    }
  }

  @Post("register/options")
  async registerOptions(@Headers("authorization") authorization: string | undefined) {
    return this.guard(async () => {
      const { options, challengeId } = await this.identity.startPasskeyRegistration(
        bearerToken(authorization),
      );
      return { ...options, challengeId };
    });
  }

  @Post("register/verify")
  async registerVerify(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    if (
      !isRecord(body) ||
      typeof body.challengeId !== "string" ||
      !body.challengeId ||
      !isRecord(body.response)
    ) {
      throw new BadRequestException();
    }
    return this.guard(async () => {
      const result = await this.identity.finishPasskeyRegistration(
        bearerToken(authorization),
        body.response,
        body.challengeId as string,
      );
      return {
        credentialId: result.credentialId,
        passkeyEnrolled: result.passkeyEnrolled,
        credentialCount: result.credentialCount,
        ...(result.warning ? { warning: result.warning } : {}),
      };
    });
  }

  @Post("authenticate/options")
  async authenticateOptions(@Body() body: unknown) {
    if (!isRecord(body) || typeof body.phoneNumber !== "string") {
      throw new BadRequestException();
    }
    return this.guard(async () => {
      const { options, challengeId } = await this.identity.startPasskeyAuthentication(
        body.phoneNumber as string,
      );
      return { ...options, challengeId };
    });
  }

  @Post("authenticate/verify")
  async authenticateVerify(@Body() body: unknown) {
    if (
      !isRecord(body) ||
      typeof body.challengeId !== "string" ||
      !body.challengeId ||
      !isRecord(body.response)
    ) {
      throw new BadRequestException();
    }
    return this.guard(async () =>
      this.identity.finishPasskeyAuthentication(body.response, body.challengeId as string),
    );
  }

  @Post("recovery-codes/generate")
  async generateRecoveryCodes(@Headers("authorization") authorization: string | undefined) {
    return this.guard(async () => this.identity.generateRecoveryCodes(bearerToken(authorization)));
  }

  @Post("recovery-codes/redeem")
  async redeemRecoveryCode(@Body() body: unknown) {
    if (!isRecord(body) || typeof body.code !== "string" || !body.code) {
      throw new BadRequestException();
    }
    return this.guard(async () => this.identity.redeemRecoveryCode(body.code));
  }

  @Post("register/recovery/options")
  async registerRecoveryOptions(@Headers("authorization") authorization: string | undefined) {
    return this.guard(async () => {
      const { options, challengeId } = await this.identity.startPasskeyRegistrationRecovery(
        bearerToken(authorization),
      );
      return { ...options, challengeId };
    });
  }

  @Post("register/recovery/verify")
  async registerRecoveryVerify(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    if (
      !isRecord(body) ||
      typeof body.challengeId !== "string" ||
      !body.challengeId ||
      !isRecord(body.response)
    ) {
      throw new BadRequestException();
    }
    return this.guard(async () =>
      this.identity.finishPasskeyRegistrationRecovery(
        bearerToken(authorization),
        body.response,
        body.challengeId as string,
      ),
    );
  }
}

// Account-level surface (E1-03): identity introspection, admin role
// management, HTTP binding of the human recovery review, and self-only
// session revocation. Error mapping: 400 for malformed input and unknown
// roles, 403 only for ROLE_REQUIRED / STEP_UP_REQUIRED, generic 401 else.
function mapIdentityError(error: unknown): never {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ROLE_REQUIRED" || code === "STEP_UP_REQUIRED") {
    throw new ForbiddenException();
  }
  if (code === "ROLE_INVALID" || code === "INVALID_PHONE_NUMBER") {
    throw new BadRequestException();
  }
  throw new UnauthorizedException();
}

function requireStringField(body: unknown, field: string): string {
  if (!isRecord(body) || typeof body[field] !== "string" || !(body[field] as string)) {
    throw new BadRequestException();
  }
  return body[field] as string;
}

@Controller("api/identity")
export class IdentityAccountController {
  constructor(
    @Inject("IDENTITY_SERVICE") private readonly identity: IdentityService,
  ) {}

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ForbiddenException || error instanceof UnauthorizedException) {
        throw error;
      }
      return mapIdentityError(error);
    }
  }

  @Get("me")
  async me(@Headers("authorization") authorization: string | undefined) {
    return this.guard(async () => this.identity.getMyRoles(bearerToken(authorization)));
  }

  @Post("admin/roles/grant")
  async grantRole(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const accountId = requireStringField(body, "accountId");
    const role = requireStringField(body, "role");
    return this.guard(async () =>
      this.identity.grantRole(bearerToken(authorization), { accountId, role }),
    );
  }

  @Post("admin/roles/revoke")
  async revokeRole(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const accountId = requireStringField(body, "accountId");
    const role = requireStringField(body, "role");
    return this.guard(async () =>
      this.identity.revokeRole(bearerToken(authorization), { accountId, role }),
    );
  }

  @Post("recovery/approve")
  async approveRecovery(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const requestId = requireStringField(body, "requestId");
    const reason = requireStringField(body, "reason");
    return this.guard(async () => {
      const token = bearerToken(authorization);
      const auth = await this.identity.requireRole(token, "admin", "staff");
      await this.identity.requireStepUp(token);
      // reviewerRef is derived from the authenticated account, never taken
      // from the request body.
      return this.identity.approveRecoveryRequest(requestId, { reviewerRef: auth.accountId, reason });
    });
  }

  @Post("recovery/reject")
  async rejectRecovery(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const requestId = requireStringField(body, "requestId");
    const reason = requireStringField(body, "reason");
    return this.guard(async () => {
      const token = bearerToken(authorization);
      const auth = await this.identity.requireRole(token, "admin", "staff");
      await this.identity.requireStepUp(token);
      return this.identity.rejectRecoveryRequest(requestId, { reviewerRef: auth.accountId, reason });
    });
  }

  @Post("sessions/revoke")
  async revokeSession(@Headers("authorization") authorization: string | undefined) {
    return this.guard(async () => this.identity.revokeSession(bearerToken(authorization)));
  }

  @Post("sessions/revoke-all")
  async revokeAllSessions(@Headers("authorization") authorization: string | undefined) {
    return this.guard(async () => {
      const token = bearerToken(authorization);
      const auth = await this.identity.authenticate(token);
      return this.identity.revokeAllSessions(auth.accountId);
    });
  }
}
