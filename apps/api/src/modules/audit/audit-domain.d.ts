export type AuditAction =
  | "role.granted"
  | "role.revoked"
  | "recovery.approved"
  | "recovery.rejected"
  | "recovery.completed"
  | "passkey.registered";

export interface AuditEvent {
  id: string;
  actorId: string;
  action: AuditAction;
  subjectId: string;
  reason: string | null;
  prevHash: string;
  hash: string;
  createdAt: number;
}

export interface AuditEventFilters {
  actorId?: string;
  action?: AuditAction;
  subjectId?: string;
  since?: number;
  limit?: number;
}

export interface AuditStore {
  appendEvent(event: AuditEvent): Promise<void>;
  listEvents(filters: AuditEventFilters): Promise<AuditEvent[]>;
  getLastHash(): Promise<string | null>;
  getAllEvents(): Promise<AuditEvent[]>;
}

export interface AuditClock {
  now(): number;
}

export interface AuditServiceDeps {
  store: AuditStore;
  pepper?: string;
  clock?: AuditClock;
}

export interface AuditAppendInput {
  actorId: string;
  action: AuditAction;
  subjectId: string;
  reason?: string | null;
}

export interface AuditService {
  append(input: AuditAppendInput): Promise<AuditEvent>;
  listEvents(filters?: AuditEventFilters): Promise<AuditEvent[]>;
  verifyChain(): Promise<boolean>;
}

export declare function createAuditService(deps: AuditServiceDeps): AuditService;
