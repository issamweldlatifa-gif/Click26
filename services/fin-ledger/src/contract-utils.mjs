import { createHash } from "node:crypto";
import {
  CONTRACT_VERSION,
  OutcomeStatus,
  makeOutcome,
  validateCommandEnvelope,
} from "../../../packages/api-contracts/index.mjs";

export const clone = (value) => structuredClone(value);

export function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function hasOnlyKeys(value, allowedKeys) {
  if (!isRecord(value)) return false;
  const allowed = new Set(allowedKeys);
  return Object.keys(value).every((key) => allowed.has(key));
}

export function isOpaqueId(value) {
  return typeof value === "string" && value.length > 0 && value.trim() === value && !/\s/.test(value);
}

export function isText(value) {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

export function isMinor(value, { allowZero = true } = {}) {
  return Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1);
}

export function parseDateTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

function canonicalValue(value) {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("idempotency payload must contain finite JSON numbers only");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalValue).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalValue(value[key])}`).join(",")}}`;
  }
  throw new TypeError("idempotency payload must be plain JSON data");
}

export function stablePayloadHash(command) {
  const canonical = canonicalValue({
    operation: command.operation,
    refs: command.refs,
    payload: command.payload,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export function commandInputError(command, operation, requiredKeys, optionalKeys = []) {
  validateCommandEnvelope(command);
  if (command.operation !== operation) {
    throw new TypeError(`Expected operation ${operation}; received ${command.operation}`);
  }
  const allowedKeys = [...requiredKeys, ...optionalKeys];
  if (!hasOnlyKeys(command.payload, allowedKeys)) return "INVALID_REQUEST";
  if (requiredKeys.some((key) => !Object.hasOwn(command.payload, key))) return "INVALID_REQUEST";
  return null;
}

export function rejected(command, reasonCode, result = {}, refs = command.refs) {
  return makeOutcome(command, OutcomeStatus.Rejected, { reasonCode, result, refs });
}

export function pending(command, reasonCode, result = {}, refs = command.refs) {
  return makeOutcome(command, OutcomeStatus.Pending, { reasonCode, result, refs });
}

export function unknown(command, reasonCode, result = {}, refs = command.refs) {
  return makeOutcome(command, OutcomeStatus.Unknown, { reasonCode, result, refs });
}

export function succeeded(command, result = {}, refs = command.refs) {
  return makeOutcome(command, OutcomeStatus.Success, { result, refs });
}

export function makeInternalCommand(parent, operation, suffix, payload, idempotencyKey) {
  const command = {
    contractVersion: CONTRACT_VERSION,
    messageId: `${parent.messageId}.${suffix}`,
    correlationId: parent.correlationId,
    causationId: parent.messageId,
    idempotencyKey: idempotencyKey ?? `${parent.idempotencyKey}.${suffix}`,
    operation,
    refs: clone(parent.refs),
    payload: clone(payload),
  };
  validateCommandEnvelope(command);
  return command;
}

export function isSuccess(outcome) {
  return outcome?.status === OutcomeStatus.Success;
}
