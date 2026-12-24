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
  return order;
}
