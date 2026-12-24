// The verifier is shared by Commerce and FIN, so it lives in packages/. Each
// service must still be configured with its own copy of the public key.
export {
  canonicalPriceApprovalClaims,
  createSignedPriceApprovalVerifier,
  isSignedPriceApprovalVerifier,
  priceApprovalClaimsFingerprint,
} from '../../../packages/shared-utils/signed-price-approval.mjs';
