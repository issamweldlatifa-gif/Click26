import { readFileSync } from "node:fs";

export const CONTRACT_VERSION = "1";

export const OutcomeStatus = Object.freeze({
  Success: "Success",
  Rejected: "Rejected",
  Pending: "Pending",
  Unknown: "Unknown",
});

export const NextAction = Object.freeze({
  None: "None",
  Poll: "Poll",
  Reconcile: "Reconcile",
});

export const FLOW_REFERENCE_FIELDS = Object.freeze([
  "orderId",
  "unitIds",
  "containerIds",
  "parcelPassportId",
  "shipmentId",
  "financialFileId",
]);

export const ASSISTANT_LOCALES = Object.freeze(["ar-TN", "aeb-TN", "fr-TN"]);
export const ASSISTANT_RESPONSE_STATUSES = Object.freeze([
  "results",
  "no-match",
  "clarification-required",
  "unsupported",
]);
export const ASSISTANT_ACTION_TYPES = Object.freeze([
  "compare",
  "add-to-cart",
  "track-parcel",
  "start-return-cli08",
]);

export const schemas = Object.freeze({
  contracts: JSON.parse(
    readFileSync(new URL("./schemas/contracts.schema.json", import.meta.url), "utf8"),
  ),
});

const referenceSet = new Set(FLOW_REFERENCE_FIELDS);
const arrayReferenceFields = new Set(["unitIds", "containerIds"]);
const outcomeActions = Object.freeze({
  [OutcomeStatus.Success]: NextAction.None,
  [OutcomeStatus.Rejected]: NextAction.None,
  [OutcomeStatus.Pending]: NextAction.Poll,
  [OutcomeStatus.Unknown]: NextAction.Reconcile,
});

function assertRecord(value, path) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${path} must be a plain JSON object`);
  }
}

function assertOpaqueId(value, path) {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value || /\s/.test(value)) {
    throw new TypeError(`${path} must be a non-empty opaque string without whitespace`);
  }
}

function assertOnlyKeys(value, allowedKeys, path) {
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      throw new TypeError(`${path}.${key} is not part of contract version ${CONTRACT_VERSION}`);
    }
  }
}

export function validateFlowReferences(refs) {
  assertRecord(refs, "refs");
  assertOnlyKeys(refs, referenceSet, "refs");

  for (const [key, value] of Object.entries(refs)) {
    if (arrayReferenceFields.has(key)) {
      if (!Array.isArray(value) || value.length === 0) {
        throw new TypeError(`refs.${key} must be a non-empty array of opaque IDs`);
      }
      const seen = new Set();
      for (let index = 0; index < value.length; index += 1) {
        assertOpaqueId(value[index], `refs.${key}[${index}]`);
        if (seen.has(value[index])) {
          throw new TypeError(`refs.${key} must not contain duplicate IDs`);
        }
        seen.add(value[index]);
      }
    } else {
      assertOpaqueId(value, `refs.${key}`);
    }
  }

  return refs;
}

export function validateCommandEnvelope(command) {
  assertRecord(command, "command");
  const allowed = new Set([
    "contractVersion",
    "messageId",
    "correlationId",
    "causationId",
    "idempotencyKey",
    "operation",
    "refs",
    "payload",
  ]);
  assertOnlyKeys(command, allowed, "command");

  if (command.contractVersion !== CONTRACT_VERSION) {
    throw new TypeError(`command.contractVersion must be ${CONTRACT_VERSION}`);
  }
  for (const field of ["messageId", "correlationId", "idempotencyKey", "operation"]) {
    assertOpaqueId(command[field], `command.${field}`);
  }
  if (command.causationId !== undefined) {
    assertOpaqueId(command.causationId, "command.causationId");
  }
  validateFlowReferences(command.refs);
  assertRecord(command.payload, "command.payload");

  return command;
}

export function validateOutcome(outcome) {
  assertRecord(outcome, "outcome");
  const allowed = new Set([
    "contractVersion",
    "commandMessageId",
    "correlationId",
    "idempotencyKey",
    "status",
    "nextAction",
    "reasonCode",
    "refs",
    "result",
  ]);
  assertOnlyKeys(outcome, allowed, "outcome");

  if (outcome.contractVersion !== CONTRACT_VERSION) {
    throw new TypeError(`outcome.contractVersion must be ${CONTRACT_VERSION}`);
  }
  for (const field of ["commandMessageId", "correlationId", "idempotencyKey"]) {
    assertOpaqueId(outcome[field], `outcome.${field}`);
  }
  if (!Object.hasOwn(outcomeActions, outcome.status)) {
    throw new TypeError("outcome.status must be Success, Rejected, Pending, or Unknown");
  }
  if (outcome.nextAction !== outcomeActions[outcome.status]) {
    throw new TypeError(`outcome.nextAction must be ${outcomeActions[outcome.status]} for ${outcome.status}`);
  }
  if (outcome.status === OutcomeStatus.Rejected) {
    assertOpaqueId(outcome.reasonCode, "outcome.reasonCode");
  } else if (outcome.reasonCode !== undefined) {
    assertOpaqueId(outcome.reasonCode, "outcome.reasonCode");
  }
  validateFlowReferences(outcome.refs);
  if (outcome.result !== undefined) {
    assertRecord(outcome.result, "outcome.result");
  }

  return outcome;
}

export function makeOutcome(command, status, options = {}) {
  validateCommandEnvelope(command);
  assertRecord(options, "options");
  assertOnlyKeys(options, new Set(["reasonCode", "refs", "result"]), "options");

  if (!Object.hasOwn(outcomeActions, status)) {
    throw new TypeError("status must be Success, Rejected, Pending, or Unknown");
  }

  const outcome = {
    contractVersion: CONTRACT_VERSION,
    commandMessageId: command.messageId,
    correlationId: command.correlationId,
    idempotencyKey: command.idempotencyKey,
    status,
    nextAction: outcomeActions[status],
    refs: options.refs ?? command.refs,
  };
  if (options.reasonCode !== undefined) outcome.reasonCode = options.reasonCode;
  if (options.result !== undefined) outcome.result = options.result;

  return validateOutcome(outcome);
}

const assistantLocaleSet = new Set(ASSISTANT_LOCALES);
const assistantActorTypes = new Set(["customer", "seller", "operations"]);
const assistantIntentHints = new Set([
  "shopping",
  "visual-search",
  "seller-insights",
  "operations-assist",
  "order-support",
]);
const assistantPageTypes = new Set([
  "home",
  "search-results",
  "product-detail",
  "cart",
  "orders",
  "support",
  "seller-dashboard",
  "seller-product",
  "seller-analytics",
  "operations-worklist",
]);
const assistantContextGrants = new Set([
  "preferences",
  "fit-history",
  "order-status",
  "seller-analytics",
  "logistics-forecast",
]);
const assistantResponseStatuses = new Set(ASSISTANT_RESPONSE_STATUSES);
const assistantActionTypes = new Set(ASSISTANT_ACTION_TYPES);
const assistantEvidenceOwners = new Set([
  "catalog",
  "size-fit",
  "order-service",
  "returns-service",
  "seller-analytics",
  "logistics",
  "risk-assessment",
]);

function assertAssistantEnum(value, allowedValues, path) {
  if (!allowedValues.has(value)) {
    throw new TypeError(`${path} must be one of: ${[...allowedValues].join(", ")}`);
  }
}

function assertAssistantText(value, path, maxLength) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    throw new TypeError(`${path} must be non-empty text of at most ${maxLength} characters`);
  }
}

function assertUniqueTextArray(value, path, { minItems = 0, maxItems = 100, maxLength = 200 } = {}) {
  if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) {
    throw new TypeError(`${path} must be an array with ${minItems} to ${maxItems} items`);
  }
  const seen = new Set();
  for (let index = 0; index < value.length; index += 1) {
    assertAssistantText(value[index], `${path}[${index}]`, maxLength);
    if (seen.has(value[index])) throw new TypeError(`${path} must not contain duplicate values`);
    seen.add(value[index]);
  }
  return value;
}

function assertOpaqueIdArray(value, path, { minItems = 0, maxItems = 100 } = {}) {
  if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) {
    throw new TypeError(`${path} must be an array with ${minItems} to ${maxItems} opaque IDs`);
  }
  const seen = new Set();
  for (let index = 0; index < value.length; index += 1) {
    assertOpaqueId(value[index], `${path}[${index}]`);
    if (seen.has(value[index])) throw new TypeError(`${path} must not contain duplicate IDs`);
    seen.add(value[index]);
  }
  return value;
}

function assertAssistantDateTime(value, path) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new TypeError(`${path} must be an ISO date-time with an explicit timezone`);
  }
}

function compareDecimalStrings(left, right) {
  const [leftWhole, leftFraction = ""] = left.split(".");
  const [rightWhole, rightFraction = ""] = right.split(".");
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const leftInteger = BigInt(`${leftWhole}${leftFraction.padEnd(scale, "0")}`);
  const rightInteger = BigInt(`${rightWhole}${rightFraction.padEnd(scale, "0")}`);
  return leftInteger < rightInteger ? -1 : leftInteger > rightInteger ? 1 : 0;
}

function validateAssistantEvidenceRefs(value, path, requiredOwner) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) {
    throw new TypeError(`${path} must contain 1 to 20 evidence references`);
  }
  let hasRequiredOwner = requiredOwner === undefined;
  for (let index = 0; index < value.length; index += 1) {
    const evidence = value[index];
    const evidencePath = `${path}[${index}]`;
    assertRecord(evidence, evidencePath);
    assertOnlyKeys(evidence, new Set(["owner", "recordRef", "revisionRef"]), evidencePath);
    assertAssistantEnum(evidence.owner, assistantEvidenceOwners, `${evidencePath}.owner`);
    assertOpaqueId(evidence.recordRef, `${evidencePath}.recordRef`);
    if (evidence.revisionRef !== undefined) {
      assertOpaqueId(evidence.revisionRef, `${evidencePath}.revisionRef`);
    }
    if (evidence.owner === requiredOwner) hasRequiredOwner = true;
  }
  if (!hasRequiredOwner) {
    throw new TypeError(`${path} must include evidence from ${requiredOwner}`);
  }
  return value;
}

function validateAssistantActorContext(actorContext) {
  assertRecord(actorContext, "query.actorContext");
  assertOnlyKeys(actorContext, new Set(["actorType", "principalRef", "tenantScopeRef"]), "query.actorContext");
  assertAssistantEnum(actorContext.actorType, assistantActorTypes, "query.actorContext.actorType");
  assertOpaqueId(actorContext.principalRef, "query.actorContext.principalRef");
  assertOpaqueId(actorContext.tenantScopeRef, "query.actorContext.tenantScopeRef");
}

function validateAssistantPageContext(pageContext) {
  assertRecord(pageContext, "query.pageContext");
  assertOnlyKeys(
    pageContext,
    new Set(["pageType", "productRef", "categoryRef", "orderRef", "shipmentRef", "searchSessionRef"]),
    "query.pageContext",
  );
  assertAssistantEnum(pageContext.pageType, assistantPageTypes, "query.pageContext.pageType");
  for (const field of ["productRef", "categoryRef", "orderRef", "shipmentRef", "searchSessionRef"]) {
    if (pageContext[field] !== undefined) assertOpaqueId(pageContext[field], `query.pageContext.${field}`);
  }
}

function validateAssistantPriceRange(priceRange) {
  assertRecord(priceRange, "query.constraints.priceRange");
  assertOnlyKeys(priceRange, new Set(["minAmount", "maxAmount", "currency"]), "query.constraints.priceRange");
  if (!/^[A-Z]{3}$/.test(priceRange.currency ?? "")) {
    throw new TypeError("query.constraints.priceRange.currency must be a three-letter uppercase code");
  }
  const decimalPattern = /^(0|[1-9][0-9]*)(\.[0-9]+)?$/;
  for (const field of ["minAmount", "maxAmount"]) {
    if (priceRange[field] !== undefined) {
      if (typeof priceRange[field] !== "string" || priceRange[field].length > 32 || !decimalPattern.test(priceRange[field])) {
        throw new TypeError(`query.constraints.priceRange.${field} must be a decimal string`);
      }
    }
  }
  if (priceRange.minAmount === undefined && priceRange.maxAmount === undefined) {
    throw new TypeError("query.constraints.priceRange requires minAmount or maxAmount");
  }
  if (
    priceRange.minAmount !== undefined &&
    priceRange.maxAmount !== undefined &&
    compareDecimalStrings(priceRange.minAmount, priceRange.maxAmount) > 0
  ) {
    throw new TypeError("query.constraints.priceRange.minAmount must not exceed maxAmount");
  }
}

function validateAssistantSearchConstraints(constraints) {
  assertRecord(constraints, "query.constraints");
  const allowedFields = new Set([
    "priceRange",
    "excludedPriceRanges",
    "includedColors",
    "excludedColors",
    "includedSizes",
    "excludedSizes",
    "excludedProductRefs",
    "excludeSourceProduct",
    "availability",
  ]);
  assertOnlyKeys(constraints, allowedFields, "query.constraints");
  if (constraints.priceRange !== undefined) validateAssistantPriceRange(constraints.priceRange);
  if (constraints.excludedPriceRanges !== undefined) {
    if (!Array.isArray(constraints.excludedPriceRanges) || constraints.excludedPriceRanges.length > 10) {
      throw new TypeError("query.constraints.excludedPriceRanges must contain at most 10 price ranges");
    }
    constraints.excludedPriceRanges.forEach((range) => validateAssistantPriceRange(range));
  }
  for (const field of ["includedColors", "excludedColors", "includedSizes", "excludedSizes"]) {
    if (constraints[field] !== undefined) {
      assertUniqueTextArray(constraints[field], `query.constraints.${field}`, { maxItems: 30, maxLength: 100 });
    }
  }
  if (constraints.excludedProductRefs !== undefined) {
    assertOpaqueIdArray(constraints.excludedProductRefs, "query.constraints.excludedProductRefs", { maxItems: 100 });
  }
  if (
    constraints.excludeSourceProduct !== undefined &&
    typeof constraints.excludeSourceProduct !== "boolean"
  ) {
    throw new TypeError("query.constraints.excludeSourceProduct must be a boolean");
  }
  if (constraints.availability !== undefined) {
    assertAssistantEnum(constraints.availability, new Set(["any", "in-stock", "available"]), "query.constraints.availability");
  }
}

export function validateContextualAssistantQuery(query) {
  assertRecord(query, "query");
  const allowed = new Set([
    "contractVersion",
    "messageId",
    "correlationId",
    "actorContext",
    "locale",
    "intentHint",
    "queryText",
    "visualInput",
    "pageContext",
    "contextGrants",
    "constraints",
  ]);
  assertOnlyKeys(query, allowed, "query");
  if (query.contractVersion !== CONTRACT_VERSION) {
    throw new TypeError(`query.contractVersion must be ${CONTRACT_VERSION}`);
  }
  for (const field of ["messageId", "correlationId"]) assertOpaqueId(query[field], `query.${field}`);
  validateAssistantActorContext(query.actorContext);
  assertAssistantEnum(query.locale, assistantLocaleSet, "query.locale");

  if (query.intentHint !== undefined) {
    assertAssistantEnum(query.intentHint, assistantIntentHints, "query.intentHint");
  }
  if (query.queryText !== undefined) assertAssistantText(query.queryText, "query.queryText", 4000);
  if (query.visualInput !== undefined) {
    assertRecord(query.visualInput, "query.visualInput");
    assertOnlyKeys(query.visualInput, new Set(["permissionStatus", "mediaRef"]), "query.visualInput");
    assertAssistantEnum(query.visualInput.permissionStatus, new Set(["granted", "denied"]), "query.visualInput.permissionStatus");
    if (query.visualInput.permissionStatus === "granted") {
      assertOpaqueId(query.visualInput.mediaRef, "query.visualInput.mediaRef");
    } else if (query.visualInput.mediaRef !== undefined) {
      throw new TypeError("query.visualInput.mediaRef must be omitted when image permission is denied");
    }
  }
  if (query.queryText === undefined && query.visualInput === undefined) {
    throw new TypeError("query requires queryText or visualInput");
  }
  if (query.pageContext !== undefined) validateAssistantPageContext(query.pageContext);
  if (query.contextGrants !== undefined) {
    assertUniqueTextArray(query.contextGrants, "query.contextGrants", { maxItems: 5, maxLength: 40 });
    for (let index = 0; index < query.contextGrants.length; index += 1) {
      assertAssistantEnum(query.contextGrants[index], assistantContextGrants, `query.contextGrants[${index}]`);
    }
  }
  if (query.constraints !== undefined) validateAssistantSearchConstraints(query.constraints);

  return query;
}

function validateAssistantProductRecommendation(recommendation, path) {
  assertRecord(recommendation, path);
  assertOnlyKeys(
    recommendation,
    new Set(["productRef", "offerRef", "catalogRevisionRef", "relation", "evidenceRefs"]),
    path,
  );
  for (const field of ["productRef", "offerRef", "catalogRevisionRef"]) {
    assertOpaqueId(recommendation[field], `${path}.${field}`);
  }
  assertAssistantEnum(
    recommendation.relation,
    new Set(["similar", "complete-the-look", "lower-priced-alternative", "visual-match"]),
    `${path}.relation`,
  );
  validateAssistantEvidenceRefs(recommendation.evidenceRefs, `${path}.evidenceRefs`, "catalog");
}

function validateAssistantComparisonCard(card, path) {
  assertRecord(card, path);
  assertOnlyKeys(card, new Set(["comparisonRef", "items", "evidenceRefs"]), path);
  assertOpaqueId(card.comparisonRef, `${path}.comparisonRef`);
  if (!Array.isArray(card.items) || card.items.length < 2 || card.items.length > 20) {
    throw new TypeError(`${path}.items must contain 2 to 20 catalog items`);
  }
  const seenProducts = new Set();
  for (let index = 0; index < card.items.length; index += 1) {
    const item = card.items[index];
    const itemPath = `${path}.items[${index}]`;
    assertRecord(item, itemPath);
    assertOnlyKeys(item, new Set(["productRef", "offerRef", "catalogRevisionRef"]), itemPath);
    for (const field of ["productRef", "offerRef", "catalogRevisionRef"]) {
      assertOpaqueId(item[field], `${itemPath}.${field}`);
    }
    if (seenProducts.has(item.productRef)) throw new TypeError(`${path}.items must not repeat a productRef`);
    seenProducts.add(item.productRef);
  }
  validateAssistantEvidenceRefs(card.evidenceRefs, `${path}.evidenceRefs`, "catalog");
}

function validateAssistantSizeAdvice(advice, path) {
  assertRecord(advice, path);
  assertOnlyKeys(
    advice,
    new Set(["productRef", "sizeOptionRef", "displayLabel", "confidence", "basis", "caveat", "evidenceRefs"]),
    path,
  );
  for (const field of ["productRef", "sizeOptionRef"]) assertOpaqueId(advice[field], `${path}.${field}`);
  assertAssistantText(advice.displayLabel, `${path}.displayLabel`, 80);
  assertAssistantEnum(advice.confidence, new Set(["low", "medium", "high"]), `${path}.confidence`);
  assertAssistantEnum(
    advice.basis,
    new Set(["catalog-size-chart", "consented-fit-history", "approved-fit-tool"]),
    `${path}.basis`,
  );
  if (advice.caveat !== undefined) assertAssistantText(advice.caveat, `${path}.caveat`, 500);
  validateAssistantEvidenceRefs(advice.evidenceRefs, `${path}.evidenceRefs`, "size-fit");
}

function validateAssistantActionCard(card, path) {
  assertRecord(card, path);
  assertOnlyKeys(
    card,
    new Set(["actionId", "actionType", "label", "targets", "requiresExplicitConfirmation", "executionState"]),
    path,
  );
  assertOpaqueId(card.actionId, `${path}.actionId`);
  assertAssistantEnum(card.actionType, assistantActionTypes, `${path}.actionType`);
  assertAssistantText(card.label, `${path}.label`, 160);
  if (card.requiresExplicitConfirmation !== true) {
    throw new TypeError(`${path}.requiresExplicitConfirmation must be true`);
  }
  if (card.executionState !== "suggested") {
    throw new TypeError(`${path}.executionState must be suggested; action cards never execute commands`);
  }

  assertRecord(card.targets, `${path}.targets`);
  assertOnlyKeys(card.targets, new Set(["productRefs", "offerRef", "orderRef", "shipmentRef"]), `${path}.targets`);
  if (card.targets.productRefs !== undefined) {
    assertOpaqueIdArray(card.targets.productRefs, `${path}.targets.productRefs`, { maxItems: 20 });
  }
  for (const field of ["offerRef", "orderRef", "shipmentRef"]) {
    if (card.targets[field] !== undefined) assertOpaqueId(card.targets[field], `${path}.targets.${field}`);
  }

  if (card.actionType === "compare" && (!card.targets.productRefs || card.targets.productRefs.length < 2)) {
    throw new TypeError(`${path}.targets.productRefs must contain at least two products for compare`);
  }
  if (card.actionType === "add-to-cart" && card.targets.offerRef === undefined) {
    throw new TypeError(`${path}.targets.offerRef is required for add-to-cart`);
  }
  if (card.actionType === "track-parcel" && card.targets.orderRef === undefined && card.targets.shipmentRef === undefined) {
    throw new TypeError(`${path}.targets requires orderRef or shipmentRef for track-parcel`);
  }
  if (card.actionType === "start-return-cli08" && card.targets.orderRef === undefined) {
    throw new TypeError(`${path}.targets.orderRef is required for start-return-cli08`);
  }
}

function validateAssistantSellerInsight(insight, path) {
  assertRecord(insight, path);
  assertOnlyKeys(
    insight,
    new Set([
      "kind",
      "subjectRefs",
      "summary",
      "simulationRef",
      "draftText",
      "evidenceRefs",
      "requiresSellerApproval",
      "publicationState",
    ]),
    path,
  );
  const kinds = new Set(["stagnation-analysis", "margin-simulation", "ad-copy-draft", "return-cause-analysis"]);
  assertAssistantEnum(insight.kind, kinds, `${path}.kind`);
  assertOpaqueIdArray(insight.subjectRefs, `${path}.subjectRefs`, { minItems: 1, maxItems: 100 });
  assertAssistantText(insight.summary, `${path}.summary`, 2000);
  if (insight.simulationRef !== undefined) assertOpaqueId(insight.simulationRef, `${path}.simulationRef`);
  if (insight.draftText !== undefined) assertAssistantText(insight.draftText, `${path}.draftText`, 4000);
  if (insight.kind === "margin-simulation" && insight.simulationRef === undefined) {
    throw new TypeError(`${path}.simulationRef is required for margin-simulation`);
  }
  if (insight.kind === "ad-copy-draft" && insight.draftText === undefined) {
    throw new TypeError(`${path}.draftText is required for ad-copy-draft`);
  }
  if (insight.requiresSellerApproval !== true) {
    throw new TypeError(`${path}.requiresSellerApproval must be true`);
  }
  if (insight.publicationState !== "draft") {
    throw new TypeError(`${path}.publicationState must remain draft`);
  }
  validateAssistantEvidenceRefs(insight.evidenceRefs, `${path}.evidenceRefs`, "seller-analytics");
}

function validateAssistantOperationsInsight(insight, path) {
  assertRecord(insight, path);
  assertOnlyKeys(
    insight,
    new Set(["kind", "forecastRef", "windowStart", "windowEnd", "readyUnits", "expectedUnits", "forecastOnly", "evidenceRefs"]),
    path,
  );
  if (insight.kind !== "parcel-volume-forecast") {
    throw new TypeError(`${path}.kind must be parcel-volume-forecast`);
  }
  assertOpaqueId(insight.forecastRef, `${path}.forecastRef`);
  assertAssistantDateTime(insight.windowStart, `${path}.windowStart`);
  assertAssistantDateTime(insight.windowEnd, `${path}.windowEnd`);
  if (Date.parse(insight.windowStart) >= Date.parse(insight.windowEnd)) {
    throw new TypeError(`${path}.windowStart must precede windowEnd`);
  }
  for (const field of ["readyUnits", "expectedUnits"]) {
    if (!Number.isInteger(insight[field]) || insight[field] < 0) {
      throw new TypeError(`${path}.${field} must be a non-negative integer`);
    }
  }
  if (insight.forecastOnly !== true) throw new TypeError(`${path}.forecastOnly must be true`);
  validateAssistantEvidenceRefs(insight.evidenceRefs, `${path}.evidenceRefs`, "logistics");
}

function validateAssistantRiskAdvisory(advisory, path) {
  assertRecord(advisory, path);
  assertOnlyKeys(
    advisory,
    new Set(["advisoryRef", "severity", "recommendedNextStep", "customerDecision", "automaticAction", "evidenceRefs"]),
    path,
  );
  assertOpaqueId(advisory.advisoryRef, `${path}.advisoryRef`);
  assertAssistantEnum(advisory.severity, new Set(["unknown", "low", "medium", "high"]), `${path}.severity`);
  assertAssistantEnum(advisory.recommendedNextStep, new Set(["no-action", "human-review"]), `${path}.recommendedNextStep`);
  if (advisory.customerDecision !== "not-made") {
    throw new TypeError(`${path}.customerDecision must be not-made; risk analysis is advisory only`);
  }
  if (advisory.automaticAction !== "none") {
    throw new TypeError(`${path}.automaticAction must be none`);
  }
  validateAssistantEvidenceRefs(advisory.evidenceRefs, `${path}.evidenceRefs`, "risk-assessment");
}

export function validateAssistantStructuredResponse(response) {
  assertRecord(response, "response");
  const fields = [
    "contractVersion",
    "messageId",
    "correlationId",
    "status",
    "locale",
    "message",
    "productRecommendations",
    "comparisonCards",
    "sizeAdvice",
    "actionCards",
    "sellerInsights",
    "operationsInsights",
    "riskAdvisories",
    "clarificationQuestions",
  ];
  assertOnlyKeys(response, new Set(fields), "response");
  for (const field of fields) {
    if (!Object.hasOwn(response, field)) throw new TypeError(`response.${field} is required`);
  }
  if (response.contractVersion !== CONTRACT_VERSION) {
    throw new TypeError(`response.contractVersion must be ${CONTRACT_VERSION}`);
  }
  for (const field of ["messageId", "correlationId"]) assertOpaqueId(response[field], `response.${field}`);
  assertAssistantEnum(response.status, assistantResponseStatuses, "response.status");
  assertAssistantEnum(response.locale, assistantLocaleSet, "response.locale");
  assertAssistantText(response.message, "response.message", 4000);

  const arrayLimits = new Map([
    ["productRecommendations", 100],
    ["comparisonCards", 30],
    ["sizeAdvice", 30],
    ["actionCards", 50],
    ["sellerInsights", 50],
    ["operationsInsights", 50],
    ["riskAdvisories", 50],
    ["clarificationQuestions", 10],
  ]);
  for (const [field, maxItems] of arrayLimits) {
    if (!Array.isArray(response[field]) || response[field].length > maxItems) {
      throw new TypeError(`response.${field} must be an array with at most ${maxItems} items`);
    }
  }

  response.productRecommendations.forEach((item, index) => {
    validateAssistantProductRecommendation(item, `response.productRecommendations[${index}]`);
  });
  response.comparisonCards.forEach((item, index) => {
    validateAssistantComparisonCard(item, `response.comparisonCards[${index}]`);
  });
  response.sizeAdvice.forEach((item, index) => validateAssistantSizeAdvice(item, `response.sizeAdvice[${index}]`));
  response.actionCards.forEach((item, index) => validateAssistantActionCard(item, `response.actionCards[${index}]`));
  response.sellerInsights.forEach((item, index) => validateAssistantSellerInsight(item, `response.sellerInsights[${index}]`));
  response.operationsInsights.forEach((item, index) => validateAssistantOperationsInsight(item, `response.operationsInsights[${index}]`));
  response.riskAdvisories.forEach((item, index) => validateAssistantRiskAdvisory(item, `response.riskAdvisories[${index}]`));
  assertUniqueTextArray(response.clarificationQuestions, "response.clarificationQuestions", { maxItems: 10, maxLength: 500 });

  if (response.status === "no-match" && (
    response.productRecommendations.length > 0 ||
    response.comparisonCards.length > 0 ||
    response.sizeAdvice.length > 0
  )) {
    throw new TypeError("response.status no-match must not contain product, comparison, or size results");
  }
  if (response.status === "clarification-required" && response.clarificationQuestions.length === 0) {
    throw new TypeError("response.clarificationQuestions must contain at least one question when clarification is required");
  }

  return response;
}

export function validateEventEnvelope(event) {
  assertRecord(event, "event");
  const allowed = new Set([
    "contractVersion",
    "eventId",
    "correlationId",
    "causationId",
    "eventType",
    "occurredAt",
    "refs",
    "payload",
  ]);
  assertOnlyKeys(event, allowed, "event");

  if (event.contractVersion !== CONTRACT_VERSION) {
    throw new TypeError(`event.contractVersion must be ${CONTRACT_VERSION}`);
  }
  for (const field of ["eventId", "correlationId", "eventType"]) {
    assertOpaqueId(event[field], `event.${field}`);
  }
  if (event.causationId !== undefined) {
    assertOpaqueId(event.causationId, "event.causationId");
  }
  if (
    typeof event.occurredAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(event.occurredAt) ||
    Number.isNaN(Date.parse(event.occurredAt))
  ) {
    throw new TypeError("event.occurredAt must be an ISO date-time with an explicit timezone");
  }
  validateFlowReferences(event.refs);
  assertRecord(event.payload, "event.payload");

  return event;
}
