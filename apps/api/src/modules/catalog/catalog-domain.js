// Catalog read side (Core unit: ملف البائع والمنتج والعرض).
// Only ACTIVE products are public: browsing needs no account, and nothing here
// writes. Money stays in minor units (TND millimes); formatting is the client's job.
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function requireSlug(value) {
  if (typeof value !== 'string' || value.length > 120 || !SLUG_PATTERN.test(value)) {
    throw new TypeError('slug must be lowercase words separated by single dashes');
  }
  return value;
}

export function parseLimit(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_PAGE_SIZE;
  if (!/^\d+$/.test(String(value))) throw new TypeError('limit must be a positive integer');
  const limit = Number(value);
  if (limit < 1 || limit > MAX_PAGE_SIZE) throw new TypeError(`limit must be between 1 and ${MAX_PAGE_SIZE}`);
  return limit;
}

function parseCursor(value) {
  if (value === undefined || value === null || value === '') return null;
  let decoded;
  try {
    decoded = Buffer.from(String(value), 'base64url').toString('utf8');
  } catch {
    throw new TypeError('cursor is not valid');
  }
  const separator = decoded.lastIndexOf('|');
  if (separator < 1) throw new TypeError('cursor is not valid');
  const createdAt = decoded.slice(0, separator);
  const id = decoded.slice(separator + 1);
  if (Number.isNaN(new Date(createdAt).getTime()) || !id) throw new TypeError('cursor is not valid');
  return { createdAt, id };
}

export function encodeCursor(row) {
  return Buffer.from(`${new Date(row.createdAt).toISOString()}|${row.id}`, 'utf8').toString('base64url');
}

function parseQuery(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > 80) throw new TypeError('q is too long');
  return text;
}

// The public shape: no seller_ref, no status, no internal timestamps of edits.
export function publicProduct(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: { ar: row.nameAr, fr: row.nameFr },
    description: { ar: row.descriptionAr ?? null, fr: row.descriptionFr ?? null },
    price: { amountMinor: row.priceMinor, currency: row.currencyCode },
    imageUrl: row.imageUrl ?? null,
  };
}

export function createCatalogService({ store, pageSize = DEFAULT_PAGE_SIZE } = {}) {
  if (!store) throw new TypeError('catalog service requires a store');

  async function listProducts({ limit, cursor, q } = {}) {
    const size = limit === undefined ? pageSize : parseLimit(limit);
    const after = parseCursor(cursor);
    const query = parseQuery(q);
    const rows = await store.list({ limit: size + 1, after, query });
    const page = rows.slice(0, size);
    return {
      items: page.map(publicProduct),
      nextCursor: rows.length > size ? encodeCursor(page[page.length - 1]) : null,
    };
  }

  async function getProduct(slug) {
    const row = await store.findBySlug(requireSlug(slug));
    return row ? publicProduct(row) : null;
  }

  // Readiness probe + pool shutdown (Nest lifecycle calls onModuleDestroy
  // on factory instances; the memory store simply has nothing to close).
  async function ping() {
    if (typeof store.ping === 'function') await store.ping();
  }

  async function onModuleDestroy() {
    if (typeof store.close === 'function') await store.close();
  }

  return { listProducts, getProduct, ping, onModuleDestroy };
}
