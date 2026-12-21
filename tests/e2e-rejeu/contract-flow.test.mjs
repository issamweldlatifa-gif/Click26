import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CONTRACT_VERSION,
  NextAction,
  OutcomeStatus,
  makeOutcome,
  schemas,
  validateCommandEnvelope,
  validateEventEnvelope,
  validateFlowReferences,
  validateOutcome,
} from "../../packages/api-contracts/index.mjs";
import { MockBoundaryHarness } from "./mocks/boundary-harness.mjs";
import { runContractPath } from "./contract-path.mjs";

const fixture = (name) => JSON.parse(
  readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"),
);

const expectedRoute = ["CLI03", "CLI05", "CLI06", "SEL06", "WH03", "WH05", "TR01", "HQ03", "CLI08"];

function hasForbiddenFixtureKey(value) {
  const forbidden = new Set(["amount", "currency", "paymentProvider", "secret", "token"]);
  if (Array.isArray(value)) return value.some(hasForbiddenFixtureKey);
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value).some(([key, nested]) => forbidden.has(key) || hasForbiddenFixtureKey(nested));
}

test("versioned schemas and runtime contracts expose the requested flow references", () => {
  assert.equal(CONTRACT_VERSION, "1");
  assert.deepEqual(
    Object.keys(schemas.contracts.$defs.FlowReferences.properties),
    ["orderId", "unitIds", "containerIds", "parcelPassportId", "shipmentId", "financialFileId"],
  );
  assert.equal(schemas.contracts.$defs.Outcome.properties.status.enum.join(","), "Success,Rejected,Pending,Unknown");
  assert.doesNotThrow(() => validateFlowReferences({}));
  assert.throws(() => validateFlowReferences({ orderId: "  " }), /opaque string/);
  assert.throws(() => validateFlowReferences({ unitIds: ["unit-1", "unit-1"] }), /duplicate IDs/);
  assert.throws(() => validateFlowReferences({ unknownId: "not-allowed" }), /not part of contract/);
});

test("synthetic contract path carries one correlation ID and accumulates opaque references", () => {
  const pathFixture = fixture("contract-path");
  assert.equal(hasForbiddenFixtureKey(pathFixture), false, "fixtures must not include money, provider, secret, or token fields");

  const result = runContractPath(pathFixture);
  assert.deepEqual(result.trace.map((entry) => entry.code), expectedRoute);
  assert.ok(result.trace.every((entry) => entry.outcome.status === OutcomeStatus.Success));
  assert.ok(result.trace.every((entry) => entry.command.correlationId === pathFixture.correlationId));
  assert.ok(result.trace.every((entry) => entry.outcome.correlationId === pathFixture.correlationId));
  assert.ok(result.trace.every((entry) => entry.boundary.commandExecutionCount === 1));
  assert.deepEqual(result.refs, {
    orderId: "test-order-001",
    unitIds: ["test-unit-001"],
    containerIds: ["test-container-001"],
    parcelPassportId: "test-parcel-passport-001",
    shipmentId: "test-shipment-001",
    financialFileId: "test-financial-file-001",
  });

  const wh05 = result.trace.find((entry) => entry.code === "WH05");
  assert.equal(wh05.command.refs.parcelPassportId, undefined, "the parcel passport does not exist before WH05");
  assert.equal(wh05.outcome.refs.parcelPassportId, "test-parcel-passport-001");
  const tr01 = result.trace.find((entry) => entry.code === "TR01");
  assert.equal(tr01.command.refs.shipmentId, undefined, "the shipment reference does not exist before TR01");
  assert.equal(tr01.outcome.refs.shipmentId, "test-shipment-001");
  const hq03 = result.trace.find((entry) => entry.code === "HQ03");
  assert.equal(hq03.command.refs.financialFileId, undefined, "the financial-file reference does not exist before HQ03");
  assert.equal(hq03.outcome.refs.financialFileId, "test-financial-file-001");
});

test("Pending and Unknown have different safe next actions", () => {
  const command = {
    contractVersion: CONTRACT_VERSION,
    messageId: "test-message-state-001",
    correlationId: "test-correlation-state-001",
    idempotencyKey: "test-idempotency-state-001",
    operation: "test.outcome.state",
    refs: { orderId: "test-order-state-001" },
    payload: {},
  };
  validateCommandEnvelope(command);

  assert.equal(makeOutcome(command, OutcomeStatus.Pending).nextAction, NextAction.Poll);
  assert.equal(makeOutcome(command, OutcomeStatus.Unknown).nextAction, NextAction.Reconcile);
  assert.equal(makeOutcome(command, OutcomeStatus.Success).nextAction, NextAction.None);
  assert.throws(() => validateOutcome({
    ...makeOutcome(command, OutcomeStatus.Unknown),
    nextAction: NextAction.None,
  }), /nextAction must be Reconcile/);
  assert.throws(() => makeOutcome(command, OutcomeStatus.Rejected), /reasonCode/);
});

test("an Unknown result is reconciled with the same key without re-executing the side effect", () => {
  const unknownFixture = fixture("unknown-outcome");
  const command = unknownFixture.command;
  const boundary = new MockBoundaryHarness();

  const first = boundary.submit(command, {
    status: OutcomeStatus.Unknown,
    reasonCode: "RESULT_NOT_CONFIRMED",
  });
  assert.equal(first.status, OutcomeStatus.Unknown);
  assert.equal(first.nextAction, NextAction.Reconcile);
  assert.equal(boundary.commandExecutionCount, 1);

  const retry = boundary.submit({ ...command, messageId: "test-message-tr01-retry-001" });
  assert.equal(retry.status, OutcomeStatus.Unknown, "same idempotency key returns the stored unresolved result");
  assert.equal(retry.commandMessageId, command.messageId);
  assert.equal(boundary.commandExecutionCount, 1, "retry does not execute the side effect again");

  const reconciled = boundary.reconcile(command, OutcomeStatus.Success, {
    refs: { ...command.refs, shipmentId: unknownFixture.reconciledShipmentId },
  });
  assert.equal(reconciled.status, OutcomeStatus.Success);
  assert.equal(reconciled.refs.shipmentId, unknownFixture.reconciledShipmentId);
  assert.equal(boundary.commandExecutionCount, 1, "reconciliation is a lookup, not a new side effect");
});

test("reusing an idempotency key with a different payload is rejected without another execution", () => {
  const conflict = fixture("idempotency-conflict");
  const boundary = new MockBoundaryHarness();
  const first = boundary.submit(conflict.firstCommand);
  const rejected = boundary.submit(conflict.conflictingCommand);

  assert.equal(first.status, OutcomeStatus.Success);
  assert.equal(rejected.status, OutcomeStatus.Rejected);
  assert.equal(rejected.reasonCode, "IDEMPOTENCY_KEY_REUSE");
  assert.equal(boundary.commandExecutionCount, 1);
});

test("redelivering the same event ID and content applies it once", () => {
  const event = fixture("duplicate-event").event;
  const boundary = new MockBoundaryHarness();
  validateEventEnvelope(event);

  assert.deepEqual(boundary.applyEvent(event), { status: "Applied", applied: true });
  assert.deepEqual(boundary.applyEvent(structuredClone(event)), { status: "Duplicate", applied: false });
  assert.equal(boundary.eventApplicationCount, 1);
  assert.throws(() => boundary.applyEvent({ ...event, payload: { mode: "different" } }), /EVENT_ID_REUSE/);
});
