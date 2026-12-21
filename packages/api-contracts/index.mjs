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
