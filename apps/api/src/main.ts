import "reflect-metadata";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { isDemoSkeletonEnabled, isIdentityExperimentEnabled } from "./core/demo-gate";
import { apiBindHost, apiPort } from "./core/server-config";
import { createDemoCore, SkeletonError } from "./core/runtime";
import { CatalogModule, CATALOG_SERVICE } from "./modules/catalog.module";
import type { CatalogService } from "./modules/catalog/catalog-domain";
import { OrdersModule } from "./modules/orders.module";
import { InventoryModule } from "./modules/inventory.module";
import { WarehouseModule } from "./modules/warehouse.module";
import { TransportPointsModule } from "./modules/transport-points.module";
import { NotificationsModule } from "./modules/notifications.module";

const demoCore = createDemoCore();

@Controller("api")
class Health {
  constructor(@Inject(CATALOG_SERVICE) private readonly catalog: CatalogService) {}

  @Get("health") status() {
    // Liveness: the process is up. Payload unchanged for existing callers.
    return { service: "Click26", status: "ok", mode: "demo" };
  }

  @Get("ready")
  async ready() {
    // Readiness: the catalog database answers a real ping. A dead database
    // returns 503 instead of a healthy-looking lie.
    try {
      await this.catalog.ping();
    } catch {
      throw new ServiceUnavailableException({ status: "error", checks: { database: "down" } });
    }
    return { status: "ok", checks: { database: "up" } };
  }
}

function requireLocalDemoMode() {
  if (!isDemoSkeletonEnabled()) throw new NotFoundException();
}

function rethrowApiError(error: unknown): never {
  if (!(error instanceof SkeletonError)) throw error;
  const body = { code: error.code, mode: "DEMO_ONLY" };
  if (error.code.endsWith("_NOT_FOUND")) throw new NotFoundException(body);
  if (error.code === "FORBIDDEN_ROLE") throw new ForbiddenException(body);
  if (
    error.code === "STOCK_UNAVAILABLE" ||
    error.code === "IDEMPOTENCY_KEY_REUSED" ||
    error.code === "EVENT_KEY_REUSED" ||
    error.code === "INVALID_ORDER_TRANSITION" ||
    error.code === "ORDER_NOT_READY_FOR_WAREHOUSE" ||
    error.code === "WAREHOUSE_TASK_NOT_OPEN" ||
    error.code === "ORDER_NOT_READY_FOR_TRANSPORT" ||
    error.code === "INVALID_TRANSPORT_TRANSITION" ||
    error.code === "RESERVATION_CONFLICT"
  ) {
    throw new ConflictException(body);
  }
  throw new BadRequestException(body);
}

@Controller("api/skeleton")
class WalkingSkeletonController {
  @Post("orders")
  async createOrder(
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    requireLocalDemoMode();
    try {
      return await demoCore.createOrder(idempotencyKey, body);
    } catch (error) {
      rethrowApiError(error);
    }
  }

  @Get("orders/:orderId")
  getOrder(@Param("orderId") orderId: string) {
    requireLocalDemoMode();
    try {
      return demoCore.getOrder(orderId);
    } catch (error) {
      rethrowApiError(error);
    }
  }

  @Post("orders/:orderId/warehouse/ready")
  markWarehouseReady(
    @Param("orderId") orderId: string,
    @Headers("idempotency-key") eventId: string | undefined,
    @Headers("x-demo-role") actorRole: string | undefined,
  ) {
    requireLocalDemoMode();
    try {
      return demoCore.markWarehouseReady(orderId, { eventId, actorRole });
    } catch (error) {
      rethrowApiError(error);
    }
  }

  @Post("orders/:orderId/transport/in-transit")
  markInTransit(
    @Param("orderId") orderId: string,
    @Headers("idempotency-key") eventId: string | undefined,
    @Headers("x-demo-role") actorRole: string | undefined,
  ) {
    requireLocalDemoMode();
    try {
      return demoCore.markInTransit(orderId, { eventId, actorRole });
    } catch (error) {
      rethrowApiError(error);
    }
  }
}

function createAppModule(identityModule?: Type) {
  const appImports: Type[] = [
    CatalogModule,
    OrdersModule,
    InventoryModule,
    WarehouseModule,
    TransportPointsModule,
    NotificationsModule,
  ];
  if (identityModule) appImports.unshift(identityModule);

  @Module({ imports: appImports, controllers: [Health, WalkingSkeletonController] })
  class AppModule {}
  return AppModule;
}

async function main() {
  const identityModule = isIdentityExperimentEnabled()
    ? (await import("./modules/identity.module")).IdentityModule
    : undefined;
  const app = await NestFactory.create(createAppModule(identityModule));
  app.enableShutdownHooks();
  await app.listen(apiPort(), apiBindHost());
}

void main();
