// PostgreSQL test for the catalog read store, against a disposable local database.
//
// It exists because the catalog store was only proven by hand: the domain tests
// cover the pure functions and the API was once checked against a live project.
// Everything the SQL itself decides — which rows are visible, the keyset order,
// the search, the number type of a price — is asserted here instead.
//
// A local host is mandatory: this test creates rows, and a remote URL would mean
// writing into a real project.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool, migrate } from '@c26/pg-store';
import { catalogMigrations } from '../../apps/api/src/modules/catalog/migrations.mjs';
import { createCatalogPostgresStore } from '../../apps/api/src/modules/catalog/catalog-postgres-store.js';

const url = process.env.CATALOG_MIGRATION_DATABASE_URL || process.env.CATALOG_DATABASE_URL;
if (!url) throw new Error('CATALOG_MIGRATION_DATABASE_URL is required; use a disposable test database');
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(url).hostname)) {
  throw new Error('Catalog tests only run against a local disposable database');
}

const pool = createPool(url);
const store = createCatalogPostgresStore(pool);
// One run owns one prefix, so a shared disposable database stays repeatable.
const prefix = `ci-${randomUUID().slice(0, 8)}`;

async function addProduct({ slug, status = 'ACTIVE', createdAt, priceMinor = 1000, imageUrl = null, nameAr = 'منتج', nameFr = 'Produit' }) {
  const id = `prd_${prefix}_${slug}`;
  await pool.query(
    `INSERT INTO catalog.products
       (id, slug, name_ar, name_fr, description_ar, description_fr, price_minor, currency_code, image_url, status, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'TND',$8,$9,$10,$10)`,
    [id, `${prefix}-${slug}`, nameAr, nameFr, 'وصف', 'Description', priceMinor, imageUrl, status, createdAt],
  );
  return id;
}

before(async () => {
  await migrate(pool, 'catalog', catalogMigrations);
});

after(async () => {
  await pool.query('DELETE FROM catalog.products WHERE id LIKE $1', [`prd_${prefix}_%`]);
  await pool.end();
});

test('only ACTIVE products are readable, and a DRAFT slug does not resolve', async () => {
  await addProduct({ slug: 'active', status: 'ACTIVE', createdAt: '2026-01-01T00:00:00Z' });
  await addProduct({ slug: 'draft', status: 'DRAFT', createdAt: '2026-01-02T00:00:00Z' });
  await addProduct({ slug: 'archived', status: 'ARCHIVED', createdAt: '2026-01-03T00:00:00Z' });

  const rows = await store.list({ limit: 50, after: null, query: prefix });
  assert.deepEqual(
    rows.map((r) => r.slug),
    [`${prefix}-active`],
  );
  assert.equal(await store.findBySlug(`${prefix}-draft`), null);
  assert.deepEqual(await store.findBySlug(`${prefix}-active`), rows[0]);
});

test('keyset pagination walks every active row once, newest first', async () => {
  const expected = [];
  for (let i = 1; i <= 5; i += 1) {
    const createdAt = `2026-02-0${i}T00:00:00Z`;
    await addProduct({ slug: `page-${i}`, createdAt });
    expected.unshift(`${prefix}-page-${i}`);
  }

  const seen = [];
  let after = null;
  for (let page = 0; page < 10; page += 1) {
    const rows = await store.list({ limit: 2, after, query: prefix });
    if (!rows.length) break;
    seen.push(...rows.map((r) => r.slug));
    const last = rows[rows.length - 1];
    after = { createdAt: last.createdAt, id: last.id };
  }

  const paged = seen.filter((slug) => slug.includes('-page-'));
  assert.deepEqual(paged, expected, 'newest first, no repeats, no gaps');
});

test('search matches Arabic name, French name and slug', async () => {
  await addProduct({ slug: 'olive', createdAt: '2026-03-01T00:00:00Z', nameAr: 'زيت زيتون', nameFr: 'Huile olive' });

  const byArabic = await store.list({ limit: 10, after: null, query: 'زيت زيتون' });
  assert.ok(byArabic.some((r) => r.slug === `${prefix}-olive`));

  const byFrench = await store.list({ limit: 10, after: null, query: 'huile olive' });
  assert.ok(byFrench.some((r) => r.slug === `${prefix}-olive`));

  const bySlug = await store.list({ limit: 10, after: null, query: `${prefix}-olive` });
  assert.deepEqual(bySlug.map((r) => r.slug), [`${prefix}-olive`]);
});

test('a price comes back as a safe number and an image URL round-trips', async () => {
  const imageUrl = `https://example.test/storage/v1/object/public/product-media/${prefix}.webp`;
  await addProduct({ slug: 'priced', createdAt: '2026-04-01T00:00:00Z', priceMinor: 18500, imageUrl });

  const found = await store.findBySlug(`${prefix}-priced`);
  assert.equal(found.priceMinor, 18500);
  assert.equal(typeof found.priceMinor, 'number');
  assert.equal(found.currencyCode, 'TND');
  assert.equal(found.imageUrl, imageUrl);
  // Internal columns stay out of the read shape.
  assert.equal('seller_ref' in found, false);
  assert.equal('status' in found, false);
});
