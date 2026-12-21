export type SimulatedPayResult = "MATCHED" | "UNKNOWN";
export type DemoRole = "warehouse_operator" | "transport_operator" | string | undefined;

export class SkeletonError extends Error {
  readonly code: string;
}

export interface DemoSnapshot {
  mode: "DEMO_ONLY";
  persistence: "IN_MEMORY";
  realMoneyMoved: false;
  replayed: boolean;
  order: {
    id: string;
    status: string;
    c26PayStatus: string;
    sku: string;
    quantity: number;
    createdAt: string;
    demoOnly: true;
  };
  c26Pay: { mode: "SIMULATION"; status: string; realMoneyMoved: false };
  inventory: Record<string, unknown> | null;
  warehouse: Record<string, unknown> | null;
  transport: Record<string, unknown> | null;
  eventTrail: Array<Record<string, unknown>>;
}

export interface DemoCore {
  createOrder(idempotencyKey: string | undefined, body: unknown): Promise<DemoSnapshot>;
  getOrder(orderId: string): DemoSnapshot;
  markWarehouseReady(
    orderId: string,
    options: { eventId: string | undefined; actorRole: DemoRole },
  ): DemoSnapshot;
  markInTransit(
    orderId: string,
    options: { eventId: string | undefined; actorRole: DemoRole },
  ): DemoSnapshot;
}

export function createDemoCore(options?: {
  simulateC26Pay?: (input: { orderId: string; sku: string; quantity: number }) => Promise<SimulatedPayResult> | SimulatedPayResult;
  now?: () => Date;
}): DemoCore;
