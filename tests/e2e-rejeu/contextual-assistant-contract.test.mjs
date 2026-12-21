import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSISTANT_ACTION_TYPES,
  ASSISTANT_LOCALES,
  ASSISTANT_RESPONSE_STATUSES,
  CONTRACT_VERSION,
  schemas,
  validateContextualAssistantQuery,
  validateAssistantStructuredResponse,
} from "../../packages/api-contracts/index.mjs";

const catalogEvidence = { owner: "catalog", recordRef: "catalog-match-01", revisionRef: "catalog-rev-17" };
const sizeEvidence = { owner: "size-fit", recordRef: "size-fit-result-01", revisionRef: "fit-rev-02" };

function makeResponse(overrides = {}) {
  return {
    contractVersion: CONTRACT_VERSION,
    messageId: "assistant-response-01",
    correlationId: "assistant-flow-01",
    status: "results",
    locale: "fr-TN",
    message: "Voici des résultats confirmés dans le catalogue.",
    productRecommendations: [],
    comparisonCards: [],
    sizeAdvice: [],
    actionCards: [],
    sellerInsights: [],
    operationsInsights: [],
    riskAdvisories: [],
    clarificationQuestions: [],
    ...overrides,
  };
}

function makeQuery(overrides = {}) {
  return {
    contractVersion: CONTRACT_VERSION,
    messageId: "assistant-query-01",
    correlationId: "assistant-flow-01",
    actorContext: {
      actorType: "customer",
      principalRef: "principal-customer-01",
      tenantScopeRef: "scope-catalog-read-01",
    },
    locale: "aeb-TN",
    intentHint: "visual-search",
    queryText: "Nheb haja kifha ama moch k7la w ar5as men 80 dinar.",
    visualInput: { permissionStatus: "granted", mediaRef: "private-media-ref-01" },
    pageContext: { pageType: "product-detail", productRef: "catalog-product-source-01" },
    contextGrants: ["preferences"],
    constraints: {
      priceRange: { maxAmount: "80.000", currency: "TND" },
      excludedPriceRanges: [{ minAmount: "100.000", maxAmount: "140.000", currency: "TND" }],
      excludedColors: ["black"],
      excludedSizes: ["42"],
      excludedProductRefs: ["catalog-product-source-01"],
      excludeSourceProduct: true,
      availability: "in-stock",
    },
    ...overrides,
  };
}

test("the schema exports the two contextual assistant contracts and required safety enums", () => {
  assert.ok(schemas.contracts.$defs.ContextualAssistantQuery);
  assert.ok(schemas.contracts.$defs.AssistantStructuredResponse);
  assert.equal(schemas.contracts.$defs.ContextualAssistantQuery.additionalProperties, false);
  assert.equal(schemas.contracts.$defs.AssistantStructuredResponse.additionalProperties, false);
  assert.deepEqual(ASSISTANT_LOCALES, ["ar-TN", "aeb-TN", "fr-TN"]);
  assert.deepEqual(ASSISTANT_ACTION_TYPES, ["compare", "add-to-cart", "track-parcel", "start-return-cli08"]);
  assert.deepEqual(ASSISTANT_RESPONSE_STATUSES, ["results", "no-match", "clarification-required", "unsupported"]);
});

test("ContextualAssistantQuery accepts Arabic/Tunisian Arabic/French context, explicit exclusions, and opaque image refs", () => {
  const query = makeQuery();
  assert.equal(validateContextualAssistantQuery(query), query);

  const arabicQuery = makeQuery({
    locale: "ar-TN",
    queryText: "نحب حاجة تشبهلها أما موش كحلة وأرخص من 80 دينار",
    visualInput: { permissionStatus: "denied" },
  });
  assert.doesNotThrow(() => validateContextualAssistantQuery(arabicQuery));

  const frenchQuery = makeQuery({
    locale: "fr-TN",
    queryText: "Je cherche un modèle similaire, pas en noir, sous 80 TND.",
    visualInput: undefined,
  });
  assert.doesNotThrow(() => validateContextualAssistantQuery(frenchQuery));
});

test("ContextualAssistantQuery rejects missing content, invalid consent refs, unknown fields, and inverted price ranges", () => {
  assert.throws(() => validateContextualAssistantQuery(makeQuery({ queryText: undefined, visualInput: undefined })), /queryText or visualInput/);
  assert.throws(() => validateContextualAssistantQuery(makeQuery({ visualInput: { permissionStatus: "granted" } })), /mediaRef/);
  assert.throws(() => validateContextualAssistantQuery(makeQuery({ visualInput: { permissionStatus: "denied", mediaRef: "must-not-be-sent" } })), /must be omitted/);
  assert.throws(() => validateContextualAssistantQuery(makeQuery({ constraints: { priceRange: { minAmount: "100", maxAmount: "80", currency: "TND" } } })), /must not exceed/);
  assert.throws(() => validateContextualAssistantQuery(makeQuery({ constraints: { excludedPriceRanges: [{ currency: "TND" }] } })), /requires minAmount or maxAmount/);
  assert.throws(() => validateContextualAssistantQuery(makeQuery({ customerHistory: { orders: ["raw-order"] } })), /not part of contract/);
  assert.throws(() => validateContextualAssistantQuery(makeQuery({ locale: "en-US" })), /query.locale/);
});

test("structured recommendations and action cards require catalog evidence and explicit activation", () => {
  const response = makeResponse({
    productRecommendations: [{
      productRef: "catalog-product-02",
      offerRef: "catalog-offer-02",
      catalogRevisionRef: "catalog-rev-17",
      relation: "lower-priced-alternative",
      evidenceRefs: [catalogEvidence],
    }],
    comparisonCards: [{
      comparisonRef: "comparison-01",
      items: [
        { productRef: "catalog-product-02", offerRef: "catalog-offer-02", catalogRevisionRef: "catalog-rev-17" },
        { productRef: "catalog-product-03", offerRef: "catalog-offer-03", catalogRevisionRef: "catalog-rev-17" },
      ],
      evidenceRefs: [catalogEvidence],
    }],
    sizeAdvice: [{
      productRef: "catalog-product-02",
      sizeOptionRef: "size-option-m",
      displayLabel: "M",
      confidence: "medium",
      basis: "catalog-size-chart",
      evidenceRefs: [sizeEvidence],
    }],
    actionCards: [
      {
        actionId: "action-compare-01",
        actionType: "compare",
        label: "Compare these products",
        targets: { productRefs: ["catalog-product-02", "catalog-product-03"] },
        requiresExplicitConfirmation: true,
        executionState: "suggested",
      },
      {
        actionId: "action-cart-01",
        actionType: "add-to-cart",
        label: "Add selected offer to cart",
        targets: { offerRef: "catalog-offer-02" },
        requiresExplicitConfirmation: true,
        executionState: "suggested",
      },
      {
        actionId: "action-track-01",
        actionType: "track-parcel",
        label: "Track this parcel",
        targets: { orderRef: "order-owned-01" },
        requiresExplicitConfirmation: true,
        executionState: "suggested",
      },
      {
        actionId: "action-return-01",
        actionType: "start-return-cli08",
        label: "Start the return journey",
        targets: { orderRef: "order-owned-01" },
        requiresExplicitConfirmation: true,
        executionState: "suggested",
      },
    ],
  });

  assert.equal(validateAssistantStructuredResponse(response), response);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    actionCards: [{ ...response.actionCards[0], requiresExplicitConfirmation: false }],
  }), /requiresExplicitConfirmation must be true/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    actionCards: [{ ...response.actionCards[0], executionState: "executed" }],
  }), /never execute commands/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    productRecommendations: [{ ...response.productRecommendations[0], evidenceRefs: [{ owner: "seller-analytics", recordRef: "private-seller-record" }] }],
  }), /include evidence from catalog/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    sizeAdvice: [{ ...response.sizeAdvice[0], evidenceRefs: [catalogEvidence] }],
  }), /include evidence from size-fit/);
});

test("no-match and clarification states cannot manufacture results or hide missing information", () => {
  const noMatch = makeResponse({ status: "no-match", message: "لم نجد تطابقاً موثقاً." });
  assert.doesNotThrow(() => validateAssistantStructuredResponse(noMatch));
  assert.throws(() => validateAssistantStructuredResponse({
    ...noMatch,
    productRecommendations: [{
      productRef: "invented-product",
      offerRef: "invented-offer",
      catalogRevisionRef: "invented-revision",
      relation: "similar",
      evidenceRefs: [catalogEvidence],
    }],
  }), /no-match must not contain/);

  assert.doesNotThrow(() => validateAssistantStructuredResponse(makeResponse({
    status: "clarification-required",
    message: "Which color do you mean?",
    clarificationQuestions: ["Do you mean navy or black?"],
  })));
  assert.throws(() => validateAssistantStructuredResponse(makeResponse({
    status: "clarification-required",
    clarificationQuestions: [],
  })), /at least one question/);
});

test("seller, operations, and risk payloads remain advisory and evidence-backed", () => {
  const response = makeResponse({
    sellerInsights: [{
      kind: "ad-copy-draft",
      subjectRefs: ["seller-owned-product-01"],
      summary: "Draft prepared for seller review.",
      draftText: "Découvrez notre nouvelle collection.",
      evidenceRefs: [{ owner: "seller-analytics", recordRef: "seller-metrics-01" }],
      requiresSellerApproval: true,
      publicationState: "draft",
    }, {
      kind: "return-cause-analysis",
      subjectRefs: ["seller-owned-return-cohort-01"],
      summary: "Analysis is scoped to this seller's own return records.",
      evidenceRefs: [{ owner: "seller-analytics", recordRef: "seller-return-analysis-01" }],
      requiresSellerApproval: true,
      publicationState: "draft",
    }],
    operationsInsights: [{
      kind: "parcel-volume-forecast",
      forecastRef: "forecast-01",
      windowStart: "2026-12-17T00:00:00Z",
      windowEnd: "2026-12-18T00:00:00Z",
      readyUnits: 4,
      expectedUnits: 11,
      forecastOnly: true,
      evidenceRefs: [{ owner: "logistics", recordRef: "forecast-source-01" }],
    }],
    riskAdvisories: [{
      advisoryRef: "risk-advisory-01",
      severity: "medium",
      recommendedNextStep: "human-review",
      customerDecision: "not-made",
      automaticAction: "none",
      evidenceRefs: [{ owner: "risk-assessment", recordRef: "risk-signal-01" }],
    }],
  });
  assert.doesNotThrow(() => validateAssistantStructuredResponse(response));

  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    sellerInsights: [{ ...response.sellerInsights[0], publicationState: "published" }],
  }), /publicationState must remain draft/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    sellerInsights: [{ ...response.sellerInsights[0], requiresSellerApproval: false }],
  }), /requiresSellerApproval must be true/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    sellerInsights: [{ ...response.sellerInsights[0], competitorMetrics: { rivalStore: 123 } }],
  }), /not part of contract/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    operationsInsights: [{ ...response.operationsInsights[0], forecastOnly: false }],
  }), /forecastOnly must be true/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    riskAdvisories: [{ ...response.riskAdvisories[0], customerDecision: "rejected" }],
  }), /customerDecision must be not-made/);
  assert.throws(() => validateAssistantStructuredResponse({
    ...response,
    riskAdvisories: [{ ...response.riskAdvisories[0], automaticAction: "deny-order" }],
  }), /automaticAction must be none/);
});
