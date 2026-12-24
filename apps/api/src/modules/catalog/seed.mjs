// Seeds the six demo products into a development catalog database. Idempotent:
// an existing slug is left untouched, so it is safe to re-run.
import { createPool } from '@c26/pg-store';
import { demoProducts } from './catalog-memory-store.js';

const pool = createPool(process.env.CATALOG_DATABASE_URL || process.env.COMMERCE_DATABASE_URL || process.env.CORE_DATABASE_URL);
try {
  for (const product of demoProducts) {
    await pool.query(
      `INSERT INTO catalog.products
         (id, slug, name_ar, name_fr, description_ar, description_fr,
          price_minor, currency_code, image_url, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',$10,$10)
       ON CONFLICT (slug) DO NOTHING`,
      [product.id, product.slug, product.nameAr, product.nameFr, product.descriptionAr,
       product.descriptionFr, product.priceMinor, product.currencyCode, product.imageUrl, product.createdAt],
    );
  }
  console.log(`catalog: ${demoProducts.length} demo products ensured`);
} finally {
  await pool.end();
}
