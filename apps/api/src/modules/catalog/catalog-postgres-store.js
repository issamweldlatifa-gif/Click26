import { createPool } from '@c26/pg-store';

// PostgreSQL read store for the catalog. Every statement stays inside the
// `catalog` schema; the schema name is never interpolated from configuration.
export function createCatalogPostgresStore(connectionStringOrPool) {
  const pool = typeof connectionStringOrPool === 'string' ? createPool(connectionStringOrPool) : connectionStringOrPool;
  if (!pool) throw new Error('Catalog postgres store requires a connection string or pool');

  const row = (r) =>
    r
      ? {
          id: r.id,
          slug: r.slug,
          nameAr: r.name_ar,
          nameFr: r.name_fr,
          descriptionAr: r.description_ar,
          descriptionFr: r.description_fr,
          priceMinor: Number(r.price_minor),
          currencyCode: r.currency_code,
          imageUrl: r.image_url,
          createdAt: new Date(r.created_at).toISOString(),
        }
      : null;

  // Keyset pagination on (created_at, id) descending: stable while products are added.
  const listSql = `
    SELECT id, slug, name_ar, name_fr, description_ar, description_fr,
           price_minor, currency_code, image_url, created_at
      FROM catalog.products
     WHERE status = 'ACTIVE'
       AND ($1::text IS NULL OR name_ar ILIKE $1 ESCAPE '\\' OR name_fr ILIKE $1 ESCAPE '\\' OR slug ILIKE $1 ESCAPE '\\')
       AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::text))
     ORDER BY created_at DESC, id DESC
     LIMIT $4`;

  return {
    async list({ limit, after, query }) {
      const result = await pool.query(listSql, [
        // Escape LIKE wildcards so % / _ / \\ in the query stay literal.
        query ? `%${query.replace(/[\\%_]/g, '\\$&')}%` : null,
        after ? after.createdAt : null,
        after ? after.id : null,
        limit,
      ]);
      return result.rows.map(row);
    },
    async ping() {
      await pool.query('SELECT 1');
    },
    async close() {
      await pool.end();
    },
    async findBySlug(slug) {
      const result = await pool.query(
        `SELECT id, slug, name_ar, name_fr, description_ar, description_fr,
                price_minor, currency_code, image_url, created_at
           FROM catalog.products
          WHERE slug = $1 AND status = 'ACTIVE'`,
        [slug],
      );
      return row(result.rows[0]);
    },
  };
}
