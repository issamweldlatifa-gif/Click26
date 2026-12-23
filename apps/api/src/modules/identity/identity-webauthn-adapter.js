import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';

// Thin wrapper over @simplewebauthn/server (pinned exactly, 14.2.1). RP
// configuration is injected by the module; no business logic lives here and
// no WebAuthn cryptography is implemented in this codebase. Verification
// failures (including library rejections) surface as { verified: false } so
// the domain can answer with one generic error.
export function createIdentityWebauthnAdapter({ rpID, rpName, origin } = {}) {
  if (!rpID || !rpName || !origin) {
    throw new Error('WebAuthn adapter requires rpID, rpName and origin');
  }
  return {
    async generateRegistrationOptions({ userName, userID, excludeCredentials } = {}) {
      return generateRegistrationOptions({
        rpName,
        rpID,
        userName,
        userID: userID ? Buffer.from(String(userID), 'utf8') : undefined,
        attestationType: 'none',
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        excludeCredentials: excludeCredentials || [],
      });
    },
    async verifyRegistrationResponse({ response, expectedChallenge }) {
      try {
        const result = await verifyRegistrationResponse({
          response,
          expectedChallenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
        });
        if (!result.verified || !result.registrationInfo) return { verified: false };
        const { credential, aaguid, userVerified } = result.registrationInfo;
        return {
          verified: true,
          credentialId: credential.id,
          publicKey: Buffer.from(credential.publicKey),
          counter: credential.counter ?? 0,
          transports: credential.transports || [],
          aaguid: aaguid || null,
          userVerified: Boolean(userVerified),
        };
      } catch {
        return { verified: false };
      }
    },
    async generateAuthenticationOptions({ allowCredentials } = {}) {
      return generateAuthenticationOptions({
        rpID,
        allowCredentials: allowCredentials || [],
        userVerification: 'required',
      });
    },
    async verifyAuthenticationResponse({ response, expectedChallenge, credential }) {
      try {
        const result = await verifyAuthenticationResponse({
          response,
          expectedChallenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          credential: {
            id: credential.credentialId,
            publicKey: Buffer.from(credential.publicKey),
            counter: credential.counter ?? 0,
            transports: credential.transports || [],
          },
          requireUserVerification: true,
        });
        if (!result.verified) return { verified: false };
        const info = result.authenticationInfo;
        return {
          verified: true,
          credentialId: info.credentialID,
          newCounter: info.newCounter ?? 0,
          userVerified: Boolean(info.userVerified),
        };
      } catch {
        return { verified: false };
      }
    },
  };
}
