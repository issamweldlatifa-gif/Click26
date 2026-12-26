"use client";

// Orders recorded in this browser only.
//
// The core has no order endpoint yet (apps/api/src/modules/orders.module.ts is a
// skeleton), so a checkout here must not pretend to reach a server. The order is
// stored locally with an honest state and can be sent once the order API exists.

export type LocalOrderLine = { slug: string; name: string; priceMinor: number; qty: number };

export type LocalOrder = {
  ref: string;
  createdAt: string;
  status: "recorded";
  lines: LocalOrderLine[];
  subtotalMinor: number;
  customer: { name: string; phone: string; governorate: string; address: string; note: string };
  payment: "cod";
};

const KEY = "c26.orders";

function read(): LocalOrder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as LocalOrder[]) : [];
  } catch {
    return [];
  }
}

export function listOrders(): LocalOrder[] {
  return read().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---- External-store hooks (useSyncExternalStore) ---------------------------
// localStorage is an external store: subscribe to cross-tab `storage` events
// and to our own change event, and hand React a cached snapshot so renders
// stay stable between changes. The server snapshot keeps SSR markup in the
// loading state, exactly like the previous mount-effect version.

const CHANGE_EVENT = "c26:orders-changed";
const EMPTY_ORDERS: LocalOrder[] = [];

let cachedRaw: string | null = null;
let cachedOrders: LocalOrder[] = EMPTY_ORDERS;

function ordersSnapshot(): LocalOrder[] {
  if (typeof window === "undefined") return EMPTY_ORDERS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return EMPTY_ORDERS;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedOrders = read().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return cachedOrders;
}

export function subscribeOrders(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(CHANGE_EVENT, onStoreChange);
  };
}

export function getOrdersSnapshot(): LocalOrder[] {
  return ordersSnapshot();
}

export function getOrdersServerSnapshot(): LocalOrder[] | null {
  return null;
}

let cachedOrderRaw: string | null = null;
let cachedOrderRef = "";
let cachedOrder: LocalOrder | null = null;

export function getOrderSnapshot(reference: string): LocalOrder | null {
  if (typeof window === "undefined") return null;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (raw !== cachedOrderRaw || reference !== cachedOrderRef) {
    cachedOrderRaw = raw;
    cachedOrderRef = reference;
    cachedOrder = read().find((order) => order.ref === reference) ?? null;
  }
  return cachedOrder;
}

export function getOrderServerSnapshot(): LocalOrder | null | undefined {
  return undefined;
}

export function getOrder(ref: string): LocalOrder | null {
  return read().find((order) => order.ref === ref) ?? null;
}

function makeRef(now: Date) {
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const tail = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `C26-${stamp}-${tail}`;
}

export function recordOrder(draft: Omit<LocalOrder, "ref" | "createdAt" | "status">): LocalOrder {
  const now = new Date();
  const order: LocalOrder = { ...draft, ref: makeRef(now), createdAt: now.toISOString(), status: "recorded" };
  const all = read();
  window.localStorage.setItem(KEY, JSON.stringify([...all, order]));
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* storage events still cover other tabs */
  }
  return order;
}
