export type OpaqueId = string;

export interface FlowReferences {
  orderId?: OpaqueId;
  unitIds?: OpaqueId[];
  containerIds?: OpaqueId[];
  parcelPassportId?: OpaqueId;
  shipmentId?: OpaqueId;
  financialFileId?: OpaqueId;
}

export declare const CONTRACT_VERSION: "1";
export declare const OutcomeStatus: Readonly<{
  Success: "Success";
  Rejected: "Rejected";
  Pending: "Pending";
  Unknown: "Unknown";
}>;
export type OutcomeStatus = (typeof OutcomeStatus)[keyof typeof OutcomeStatus];

export declare const NextAction: Readonly<{
  None: "None";
  Poll: "Poll";
  Reconcile: "Reconcile";
}>;
export type NextAction = (typeof NextAction)[keyof typeof NextAction];

export declare const FLOW_REFERENCE_FIELDS: readonly (keyof FlowReferences)[];
export declare const ASSISTANT_LOCALES: readonly ["ar-TN", "aeb-TN", "fr-TN"];
export declare const ASSISTANT_RESPONSE_STATUSES: readonly [
  "results",
  "no-match",
  "clarification-required",
  "unsupported",
];
export declare const ASSISTANT_ACTION_TYPES: readonly [
  "compare",
  "add-to-cart",
  "track-parcel",
  "start-return-cli08",
];

export type AssistantLocale = (typeof ASSISTANT_LOCALES)[number];
export type ContextualAssistantStatus = (typeof ASSISTANT_RESPONSE_STATUSES)[number];
export type ContextualAssistantActionType = (typeof ASSISTANT_ACTION_TYPES)[number];
export type AssistantActorType = "customer" | "seller" | "operations";
export type AssistantContextGrant =
  | "preferences"
  | "fit-history"
  | "order-status"
  | "seller-analytics"
  | "logistics-forecast";
export type AssistantEvidenceOwner =
  | "catalog"
  | "size-fit"
  | "order-service"
  | "returns-service"
  | "seller-analytics"
  | "logistics"
  | "risk-assessment";

export interface AssistantActorContext {
  actorType: AssistantActorType;
  principalRef: OpaqueId;
  tenantScopeRef: OpaqueId;
}

export interface AssistantPageContext {
  pageType:
    | "home"
    | "search-results"
    | "product-detail"
    | "cart"
    | "orders"
    | "support"
    | "seller-dashboard"
    | "seller-product"
    | "seller-analytics"
    | "operations-worklist";
  productRef?: OpaqueId;
  categoryRef?: OpaqueId;
  orderRef?: OpaqueId;
  shipmentRef?: OpaqueId;
  searchSessionRef?: OpaqueId;
}

export interface AssistantPriceRange {
  minAmount?: string;
  maxAmount?: string;
  currency: string;
}

export interface AssistantSearchConstraints {
  priceRange?: AssistantPriceRange;
  excludedPriceRanges?: AssistantPriceRange[];
  includedColors?: string[];
  excludedColors?: string[];
  includedSizes?: string[];
  excludedSizes?: string[];
  excludedProductRefs?: OpaqueId[];
  excludeSourceProduct?: boolean;
  availability?: "any" | "in-stock" | "available";
}

export interface AssistantVisualInput {
  permissionStatus: "granted" | "denied";
  mediaRef?: OpaqueId;
}

export interface ContextualAssistantQuery {
  contractVersion: typeof CONTRACT_VERSION;
  messageId: OpaqueId;
  correlationId: OpaqueId;
  actorContext: AssistantActorContext;
  locale: AssistantLocale;
  intentHint?: "shopping" | "visual-search" | "seller-insights" | "operations-assist" | "order-support";
  queryText?: string;
  visualInput?: AssistantVisualInput;
  pageContext?: AssistantPageContext;
  contextGrants?: AssistantContextGrant[];
  constraints?: AssistantSearchConstraints;
}

export interface AssistantEvidenceRef {
  owner: AssistantEvidenceOwner;
  recordRef: OpaqueId;
  revisionRef?: OpaqueId;
}

export interface AssistantProductRecommendation {
  productRef: OpaqueId;
  offerRef: OpaqueId;
  catalogRevisionRef: OpaqueId;
  relation: "similar" | "complete-the-look" | "lower-priced-alternative" | "visual-match";
  evidenceRefs: AssistantEvidenceRef[];
}

export interface AssistantComparisonItem {
  productRef: OpaqueId;
  offerRef: OpaqueId;
  catalogRevisionRef: OpaqueId;
}

export interface AssistantComparisonCard {
  comparisonRef: OpaqueId;
  items: AssistantComparisonItem[];
  evidenceRefs: AssistantEvidenceRef[];
}

export interface AssistantSizeAdvice {
  productRef: OpaqueId;
  sizeOptionRef: OpaqueId;
  displayLabel: string;
  confidence: "low" | "medium" | "high";
  basis: "catalog-size-chart" | "consented-fit-history" | "approved-fit-tool";
  caveat?: string;
  evidenceRefs: AssistantEvidenceRef[];
}

export interface AssistantActionTargets {
  productRefs?: OpaqueId[];
  offerRef?: OpaqueId;
  orderRef?: OpaqueId;
  shipmentRef?: OpaqueId;
}

export interface AssistantActionCard {
  actionId: OpaqueId;
  actionType: ContextualAssistantActionType;
  label: string;
  targets: AssistantActionTargets;
  requiresExplicitConfirmation: true;
  executionState: "suggested";
}

export interface AssistantSellerInsight {
  kind: "stagnation-analysis" | "margin-simulation" | "ad-copy-draft" | "return-cause-analysis";
  subjectRefs: OpaqueId[];
  summary: string;
  simulationRef?: OpaqueId;
  draftText?: string;
  evidenceRefs: AssistantEvidenceRef[];
  requiresSellerApproval: true;
  publicationState: "draft";
}

export interface AssistantOperationsInsight {
  kind: "parcel-volume-forecast";
  forecastRef: OpaqueId;
  windowStart: string;
  windowEnd: string;
  readyUnits: number;
  expectedUnits: number;
  forecastOnly: true;
  evidenceRefs: AssistantEvidenceRef[];
}

export interface AssistantRiskAdvisory {
  advisoryRef: OpaqueId;
  severity: "unknown" | "low" | "medium" | "high";
  recommendedNextStep: "no-action" | "human-review";
  customerDecision: "not-made";
  automaticAction: "none";
  evidenceRefs: AssistantEvidenceRef[];
}

export interface AssistantStructuredResponse {
  contractVersion: typeof CONTRACT_VERSION;
  messageId: OpaqueId;
  correlationId: OpaqueId;
  status: ContextualAssistantStatus;
  locale: AssistantLocale;
  message: string;
  productRecommendations: AssistantProductRecommendation[];
  comparisonCards: AssistantComparisonCard[];
  sizeAdvice: AssistantSizeAdvice[];
  actionCards: AssistantActionCard[];
  sellerInsights: AssistantSellerInsight[];
  operationsInsights: AssistantOperationsInsight[];
  riskAdvisories: AssistantRiskAdvisory[];
  clarificationQuestions: string[];
}

export interface CommandEnvelope {
  contractVersion: typeof CONTRACT_VERSION;
  messageId: OpaqueId;
  correlationId: OpaqueId;
  causationId?: OpaqueId;
  idempotencyKey: OpaqueId;
  operation: OpaqueId;
  refs: FlowReferences;
  payload: Record<string, unknown>;
}

export interface Outcome {
  contractVersion: typeof CONTRACT_VERSION;
  commandMessageId: OpaqueId;
  correlationId: OpaqueId;
  idempotencyKey: OpaqueId;
  status: OutcomeStatus;
  nextAction: NextAction;
  reasonCode?: OpaqueId;
  refs: FlowReferences;
  result?: Record<string, unknown>;
}

export interface EventEnvelope {
  contractVersion: typeof CONTRACT_VERSION;
  eventId: OpaqueId;
  correlationId: OpaqueId;
  causationId?: OpaqueId;
  eventType: OpaqueId;
  occurredAt: string;
  refs: FlowReferences;
  payload: Record<string, unknown>;
}

export declare const schemas: Readonly<Record<string, unknown>>;

export declare function validateContextualAssistantQuery(query: unknown): ContextualAssistantQuery;
export declare function validateAssistantStructuredResponse(response: unknown): AssistantStructuredResponse;
export declare function validateFlowReferences(refs: unknown): FlowReferences;
export declare function validateCommandEnvelope(command: unknown): CommandEnvelope;
export declare function validateOutcome(outcome: unknown): Outcome;
export declare function makeOutcome(
  command: CommandEnvelope,
  status: OutcomeStatus,
  options?: {
    reasonCode?: OpaqueId;
    refs?: FlowReferences;
    result?: Record<string, unknown>;
  },
): Outcome;
export declare function validateEventEnvelope(event: unknown): EventEnvelope;
