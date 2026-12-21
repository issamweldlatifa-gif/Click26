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
