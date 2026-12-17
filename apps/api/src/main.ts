import "reflect-metadata";
import { Module, Controller, Get } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
@Controller("api")
class Health {
  @Get("health") status() {
    return { service: "Click26", status: "ok", mode: "demo" };
  }
}
@Module({ controllers: [Health] })
class App {}
async function main() {
  const app = await NestFactory.create(App);
  await app.listen(Number(process.env.PORT || process.env.API_PORT || 3001));
}
void main();
