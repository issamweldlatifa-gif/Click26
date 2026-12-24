// In-memory catalog used when no catalogue database is configured (local demo,
// Render without a database). Read-only, deterministic, and never persisted:
// it exists so the storefront can be developed before the catalog is provisioned.
export const demoProducts = [
  {
    id: 'prd_demo_oliveoil',
    slug: 'huile-olive-extra-vierge-1l',
    nameAr: 'زيت زيتون بكر ممتاز ١ لتر',
    nameFr: "Huile d'olive extra vierge 1 L",
    descriptionAr: 'زيت زيتون تونسي معصور على البارد من صفاقس.',
    descriptionFr: "Huile d'olive tunisienne pressée à froid, Sfax.",
    priceMinor: 18500,
    currencyCode: 'TND',
    imageUrl: null,
    createdAt: '2026-12-20T09:00:00.000Z',
  },
  {
    id: 'prd_demo_dates',
    slug: 'dattes-degas-nour-500g',
    nameAr: 'تمر دقلة نور ٥٠٠ غ',
    nameFr: 'Dattes Deglet Nour 500 g',
    descriptionAr: 'تمر دقلة نور من قبلي، معبّأ في علبة محكمة.',
    descriptionFr: 'Deglet Nour de Kébili, boîte hermétique.',
    priceMinor: 9200,
    currencyCode: 'TND',
    imageUrl: null,
    createdAt: '2026-12-19T09:00:00.000Z',
  },
  {
    id: 'prd_demo_harissa',
    slug: 'harissa-artisanale-200g',
    nameAr: 'هريسة تقليدية ٢٠٠ غ',
    nameFr: 'Harissa artisanale 200 g',
    descriptionAr: 'هريسة بالفلفل الأحمر والثوم، بلا مواد حافظة.',
    descriptionFr: 'Harissa au piment rouge et ail, sans conservateurs.',
    priceMinor: 4800,
    currencyCode: 'TND',
    imageUrl: null,
    createdAt: '2026-12-18T09:00:00.000Z',
  },
  {
    id: 'prd_demo_ceramic',
    slug: 'bol-ceramique-nabeul',
    nameAr: 'قصعة فخار نابل',
    nameFr: 'Bol en céramique de Nabeul',
    descriptionAr: 'فخار مرسوم باليد من نابل.',
    descriptionFr: 'Céramique peinte à la main, Nabeul.',
    priceMinor: 32000,
    currencyCode: 'TND',
    imageUrl: null,
    createdAt: '2026-12-17T09:00:00.000Z',
  },
  {
    id: 'prd_demo_soap',
    slug: 'savon-aleppo-tunisien-200g',
    nameAr: 'صابون حلبي تونسي ٢٠٠ غ',
    nameFr: 'Savon d’Alep tunisien 200 g',
    descriptionAr: 'صابون زيت الزيتون والغار.',
    descriptionFr: "Savon à l'huile d'olive et au laurier.",
    priceMinor: 6500,
    currencyCode: 'TND',
    imageUrl: null,
    createdAt: '2026-12-16T09:00:00.000Z',
  },
];

export function createCatalogMemoryStore(seed = demoProducts) {
  const products = seed
    .map((product) => ({ ...product, createdAt: new Date(product.createdAt).toISOString() }))
    .sort((left, right) =>
      left.createdAt === right.createdAt ? right.id.localeCompare(left.id) : right.createdAt.localeCompare(left.createdAt),
    );

  function matchesQuery(product, query) {
    if (!query) return true;
    const needle = query.toLowerCase();
    return [product.slug, product.nameAr, product.nameFr].some((value) => String(value).toLowerCase().includes(needle));
  }

  function isAfter(product, after) {
    if (!after) return true;
    if (product.createdAt === after.createdAt) return product.id < after.id;
    return product.createdAt < after.createdAt;
  }

  return {
    async list({ limit, after, query }) {
      return products.filter((product) => matchesQuery(product, query) && isAfter(product, after)).slice(0, limit);
    },
    async findBySlug(slug) {
      return products.find((product) => product.slug === slug) ?? null;
    },
  };
}
