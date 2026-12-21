import { isDeepStrictEqual } from "node:util";
import {
  makeOutcome,
  OutcomeStatus,
  validateCommandEnvelope,
  validateEventEnvelope,
} from "../../../packages/api-contracts/index.mjs";

function semanticCommand(command) {
  return {
    correlationId: command.correlationId,
    operation: command.operation,
    refs: command.refs,
    payload: command.payload,
  };
}

export class MockBoundaryHarness {
  #commands = new Map();
  #events = new Map();
  #commandExecutionCount = 0;
  #eventApplicationCount = 0;

  get commandExecutionCount() {
    return this.#commandExecutionCount;
  }

  get eventApplicationCount() {
    return this.#eventApplicationCount;
  }

  submit(command, plan = {}) {
    validateCommandEnvelope(command);
    const key = `${command.operation}\u0000${command.idempotencyKey}`;
    const semantic = semanticCommand(command);
    const existing = this.#commands.get(key);

    if (existing) {
      if (!isDeepStrictEqual(existing.semantic, semantic)) {
        return makeOutcome(command, OutcomeStatus.Rejected, {
          reasonCode: "IDEMPOTENCY_KEY_REUSE",
          refs: command.refs,
        });
      }
      return structuredClone(existing.outcome);
    }

    this.#commandExecutionCount += 1;
    const outcome = makeOutcome(command, plan.status ?? OutcomeStatus.Success, {
      reasonCode: plan.reasonCode,
      refs: plan.refs ?? command.refs,
      result: plan.result,
    });
    this.#commands.set(key, {
      semantic: structuredClone(semantic),
      outcome: structuredClone(outcome),
    });
    return structuredClone(outcome);
  }

  reconcile(command, status, options = {}) {
    validateCommandEnvelope(command);
    if (![OutcomeStatus.Success, OutcomeStatus.Rejected].includes(status)) {
      throw new TypeError("Reconciliation must resolve to Success or Rejected");
    }

    const key = `${command.operation}\u0000${command.idempotencyKey}`;
    const existing = this.#commands.get(key);
    if (!existing) throw new Error("Cannot reconcile an unknown idempotency key");
    if (!isDeepStrictEqual(existing.semantic, semanticCommand(command))) {
      throw new Error("Reconciliation request does not match the original command");
    }
    if (![OutcomeStatus.Pending, OutcomeStatus.Unknown].includes(existing.outcome.status)) {
      throw new Error("Only Pending or Unknown outcomes can be reconciled");
    }

    const outcome = makeOutcome(command, status, {
      reasonCode: options.reasonCode,
      refs: options.refs ?? existing.outcome.refs,
      result: options.result,
    });
    this.#commands.set(key, {
      semantic: existing.semantic,
      outcome: structuredClone(outcome),
    });
    return structuredClone(outcome);
  }

  applyEvent(event) {
    validateEventEnvelope(event);
    const existing = this.#events.get(event.eventId);
    if (existing) {
      if (!isDeepStrictEqual(existing, event)) {
        throw new Error("EVENT_ID_REUSE: eventId was redelivered with different content");
      }
      return { status: "Duplicate", applied: false };
    }

    this.#events.set(event.eventId, structuredClone(event));
    this.#eventApplicationCount += 1;
    return { status: "Applied", applied: true };
  }
}
