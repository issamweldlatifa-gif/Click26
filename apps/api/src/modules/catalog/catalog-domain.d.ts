export interface CatalogRow {
  id: string;
  slug: string;
  nameAr: string;
  nameFr: string;
  descriptionAr?: string | null;
  descriptionFr?: string | null;
  priceMinor: number;
  currencyCode: string;
  imageUrl?: string | null;
  createdAt: string;
}

export interface PublicProduct {
  id: string;
  slug: string;
  name: { ar: string; fr: string };
  description: { ar: string | null; fr: string | null };
  price: { amountMinor: number; currency: string };
  imageUrl: string | null;
}

export interface CatalogPage {
  items: PublicProduct[];
  nextCursor: string | null;
}

export interface CatalogListInput {
  limit?: string | number;
  cursor?: string;
  q?: string;
}

export interface CatalogStore {
  list(input: { limit: number; after: { createdAt: string; id: string } | null; query: string | null }): Promise<CatalogRow[]>;
  findBySlug(slug: string): Promise<CatalogRow | null>;
  ping?: () => Promise<void>;
  close?: () => Promise<void>;
}

export interface CatalogService {
  listProducts(input?: CatalogListInput): Promise<CatalogPage>;
  getProduct(slug: string): Promise<PublicProduct | null>;
  ping(): Promise<void>;
  onModuleDestroy(): Promise<void>;
}

export declare const DEFAULT_PAGE_SIZE: number;
export declare const MAX_PAGE_SIZE: number;
export declare function createCatalogService(options?: { store: CatalogStore; pageSize?: number }): CatalogService;
export declare function publicProduct(row: CatalogRow): PublicProduct;
export declare function requireSlug(value: string): string;
export declare function parseLimit(value: unknown): number;
export declare function encodeCursor(row: CatalogRow): string;
