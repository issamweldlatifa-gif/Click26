import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Module,
  NotFoundException,
  Param,
  Query,
} from "@nestjs/common";
import { createCatalogService } from "./catalog/catalog-domain.js";
import type { CatalogListInput, CatalogService } from "./catalog/catalog-domain";
import { createCatalogMemoryStore } from "./catalog/catalog-memory-store.js";
import { createCatalogPostgresStore } from "./catalog/catalog-postgres-store.js";

// Core unit: ملف البائع والمنتج والعرض — read side only (CLI03 browsing).
// Browsing needs no account, so no route here authenticates. Prices stay in
// millimes and are never formatted or recomputed on the server. Writes
// (seller product creation, pricing approval) belong to the seller unit and are
// not part of this module.
export const CATALOG_SERVICE = "CATALOG_SERVICE";

function createStore() {
  const url = process.env.CATALOG_DATABASE_URL || process.env.COMMERCE_DATABASE_URL;
  // A configured database is the source of truth; otherwise the bundled demo
  // catalog keeps browsing available in local demos and on a DB-less deploy.
  return url ? createCatalogPostgresStore(url) : createCatalogMemoryStore();
}

@Controller("api/catalog")
export class CatalogController {
  constructor(@Inject(CATALOG_SERVICE) private readonly catalog: CatalogService) {}

  @Get("products")
  async list(@Query("limit") limit?: string, @Query("cursor") cursor?: string, @Query("q") q?: string) {
    const input: CatalogListInput = { limit, cursor, q };
    try {
      return await this.catalog.listProducts(input);
    } catch (error) {
      // Malformed paging is a client error; a store failure must stay a 500.
      if (error instanceof TypeError) throw new BadRequestException();
      throw error;
    }
  }

  @Get("products/:slug")
  async get(@Param("slug") slug: string) {
    const product = await this.catalog.getProduct(slug);
    if (!product) throw new NotFoundException();
    return product;
  }
}

@Module({
  controllers: [CatalogController],
  providers: [{ provide: CATALOG_SERVICE, useFactory: () => createCatalogService({ store: createStore() }) }],
})
export class CatalogModule {}
