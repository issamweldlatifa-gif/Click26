import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogService, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, publicProduct } from './catalog-domain.js';
import { createCatalogMemoryStore, demoProducts } from './catalog-memory-store.js';

const service = () => createCatalogService({ store: createCatalogMemoryStore() });

test('public product exposes only the browsing contract, without seller or status fields', () => {
  const product = publicProduct({
    id: 'prd_1',
    slug: 'test-product',
    nameAr: 'منتج',
    nameFr: 'Produit',
    descriptionAr: null,
    descriptionFr: 'Description',
    priceMinor: 18500,
    currencyCode: 'TND',
    imageUrl: null,
    sellerRef: 'sel_secret',
    status: 'ACTIVE',
  });
  assert.deepEqual(product, {
    id: 'prd_1',
    slug: 'test-product',
    name: { ar: 'منتج', fr: 'Produit' },
    description: { ar: null, fr: 'Description' },
    price: { amountMinor: 18500, currency: 'TND' },
    imageUrl: null,
  });
});

test('listing is newest first and paginates with an opaque cursor that ends the page', async () => {
  const first = await service().listProducts({ limit: 2 });
  assert.equal(first.items.length, 2);
  assert.equal(first.nextCursor, null === first.nextCursor ? first.nextCursor : first.nextCursor);
  assert.ok(first.nextCursor, 'a second page must be announced');
  assert.deepEqual(first.items.map((item) => item.id), ['prd_demo_oliveoil', 'prd_demo_dates']);

  const second = await service().listProducts({ limit: 2, cursor: first.nextCursor });
  assert.deepEqual(second.items.map((item) => item.id), ['prd_demo_harissa', 'prd_demo_ceramic']);
  assert.notDeepEqual(second.items[0].id, first.items[0].id);
});

test('the last page returns no cursor and never repeats a product', async () => {
  const seen = [];
  let cursor;
  for (let page = 0; page < 10; page += 1) {
    const result = await service().listProducts({ limit: 2, cursor });
    seen.push(...result.items.map((item) => item.id));
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  assert.equal(seen.length, demoProducts.length);
  assert.equal(new Set(seen).size, demoProducts.length);
});

test('search matches Arabic, French and the slug', async () => {
  const byArabic = await service().listProducts({ q: 'زيتون' });
  assert.deepEqual(byArabic.items.map((item) => item.slug), ['huile-olive-extra-vierge-1l']);

  const byFrench = await service().listProducts({ q: 'harissa' });
  assert.deepEqual(byFrench.items.map((item) => item.slug), ['harissa-artisanale-200g']);

  const bySlug = await service().listProducts({ q: 'ceramique' });
  assert.deepEqual(bySlug.items.map((item) => item.slug), ['bol-ceramique-nabeul']);

  const missing = await service().listProducts({ q: 'nothing-matches-this' });
  assert.deepEqual(missing.items, []);
  assert.equal(missing.nextCursor, null);
});

test('fetching by slug returns the product or null, and rejects malformed slugs', async () => {
  const found = await service().getProduct('harissa-artisanale-200g');
  assert.equal(found.id, 'prd_demo_harissa');
  assert.equal(await service().getProduct('does-not-exist'), null);
  await assert.rejects(() => service().getProduct('Not A Slug'), /lowercase words/);
  await assert.rejects(() => service().getProduct('a'.repeat(200)), /lowercase words/);
});

test('limits and cursors are validated instead of trusted', async () => {
  assert.equal(await service().listProducts({}).then((page) => page.items.length), Math.min(DEFAULT_PAGE_SIZE, demoProducts.length));
  for (const limit of ['0', String(MAX_PAGE_SIZE + 1), '2.5', 'ten', ' ']) {
    await assert.rejects(() => service().listProducts({ limit }), /limit must be/, `limit ${JSON.stringify(limit)}`);
  }
  for (const cursor of ['not-a-cursor', Buffer.from('no-separator').toString('base64url'), Buffer.from('|id').toString('base64url')]) {
    await assert.rejects(() => service().listProducts({ cursor }), /cursor is not valid/, `cursor ${cursor}`);
  }
  await assert.rejects(() => service().listProducts({ q: 'x'.repeat(81) }), /too long/);
});

test('a service without a store fails loudly instead of serving an empty catalog', () => {
  assert.throws(() => createCatalogService({}), /requires a store/);
});
