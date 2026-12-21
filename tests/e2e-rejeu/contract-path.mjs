import {
  CONTRACT_VERSION,
  OutcomeStatus,
  validateFlowReferences,
  validateOutcome,
} from "../../packages/api-contracts/index.mjs";
import { MockBoundaryHarness } from "./mocks/boundary-harness.mjs";

function mergeReferences(current, additions = {}) {
  validateFlowReferences(additions);
  const merged = { ...current };

  for (const [key, value] of Object.entries(additions)) {
    if (Array.isArray(value)) {
      const prior = merged[key] ?? [];
      merged[key] = [...new Set([...prior, ...value])];
    } else if (merged[key] !== undefined && merged[key] !== value) {
      throw new Error(`Reference ${key} cannot change inside one synthetic flow`);
    } else {
      merged[key] = value;
    }
  }

  return validateFlowReferences(merged);
}

export function runContractPath(fixture) {
  let refs = validateFlowReferences(structuredClone(fixture.initialRefs));
  const trace = [];

  for (const step of fixture.steps) {
    const boundary = new MockBoundaryHarness();
    const command = {
      contractVersion: CONTRACT_VERSION,
      messageId: step.messageId,
      correlationId: fixture.correlationId,
      idempotencyKey: step.idempotencyKey,
      operation: step.operation,
      refs: structuredClone(refs),
      payload: structuredClone(step.payload),
    };
    const responseRefs = mergeReferences(refs, step.addsRefs);
    const outcome = boundary.submit(command, {
      status: step.expectedStatus ?? OutcomeStatus.Success,
      refs: responseRefs,
    });
    validateOutcome(outcome);

    trace.push({ code: step.code, command, outcome, boundary });
    refs = structuredClone(outcome.refs);
  }

  return { correlationId: fixture.correlationId, refs, trace };
}
