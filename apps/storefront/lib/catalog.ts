// Server-side reader for the public catalog API.
//
// The pages that use this module are server components, so the request leaves
// the storefront process and never the visitor's browser. That keeps the API
// origin private and avoids CORS entirely. The contract is fixed by
// `GET /api/catalog/products` (see apps/api/src/modules/catalog.module.ts);
// prices stay in minor units here and are only formatted for display.

export type Money = { amountMinor: number; currency: string };

export type CatalogProduct = {
  id: string;
  slug: string;
  name: { ar: string; fr: string };
  description: { ar: string | null; fr: string | null };
  price: Money;
  imageUrl: string | null;
};

export type ListResult =
  | { ok: true; items: CatalogProduct[]; nextCursor: string | null }
  | { ok: false; reason: "unreachable" | "http_error" | "bad_payload" };

export type OneResult =
  | { ok: true; product: CatalogProduct }
  | { ok: false; reason: "missing" | "unreachable" | "http_error" | "bad_payload" };

const DEFAULT_BASE_URL = "http://127.0.0.1:3001";
// A free Render instance spins down and needs ~50 s to wake. Failing after a few
// seconds would show an empty catalogue on the first visit of the day, so the
// server waits long enough for a cold start instead.
const TIMEOUT_MS = 55000;

function endpoint(path: string) {
  const base = (process.env.CATALOG_API_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return `${base}${path}`;
}

async function request(path: string): Promise<Response | null> {
  try {
    return await fetch(endpoint(path), {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json" },
    });
  } catch {
    return null;
  }
}

function isProduct(value: unknown): value is CatalogProduct {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  const name = candidate.name as Record<string, unknown> | undefined;
  const price = candidate.price as Record<string, unknown> | undefined;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.slug === "string" &&
    !!name &&
    typeof name.ar === "string" &&
    typeof name.fr === "string" &&
    !!price &&
    typeof price.amountMinor === "number" &&
    typeof price.currency === "string"
  );
}

export async function listProducts(limit = 24): Promise<ListResult> {
  const response = await request(`/api/catalog/products?limit=${limit}`);
  if (!response) return { ok: false, reason: "unreachable" };
  if (!response.ok) return { ok: false, reason: "http_error" };
  const body = (await response.json().catch(() => null)) as { items?: unknown; nextCursor?: unknown } | null;
  if (!body || !Array.isArray(body.items) || !body.items.every(isProduct)) return { ok: false, reason: "bad_payload" };
  return {
    ok: true,
    items: body.items,
    nextCursor: typeof body.nextCursor === "string" ? body.nextCursor : null,
  };
}

export async function getProduct(slug: string): Promise<OneResult> {
  const response = await request(`/api/catalog/products/${encodeURIComponent(slug)}`);
  if (!response) return { ok: false, reason: "unreachable" };
  if (response.status === 404) return { ok: false, reason: "missing" };
  if (!response.ok) return { ok: false, reason: "http_error" };
  const body = await response.json().catch(() => null);
  if (!isProduct(body)) return { ok: false, reason: "bad_payload" };
  return { ok: true, product: body };
}

// Minor units (millimes) to a readable price. Display only: no arithmetic here.
export function formatMinor(amountMinor: number, lang: "ar" | "fr" = "ar") {
  const amount = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(amountMinor / 1000);
  return `${amount} ${lang === "fr" ? "DT" : "د.ت"}`;
}

export function catalogHint() {
  return (process.env.CATALOG_API_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
}
