import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";

const requiredDirectories = [
  "apps/client-web",
  "apps/client-mobile",
  "apps/seller-portal",
  "apps/wms-app",
  "apps/point-transport",
  "apps/hq-admin",
  "services/iam-auth",
  "services/commerce-orders",
  "services/fin-ledger",
  "services/fin-ledger/policies",
  "services/wms-core",
  "services/tms-point",
  "services/media-ai",
  "services/notify-audit",
  "packages/api-contracts",
  "packages/ui-kit",
  "packages/shared-utils",
  "infra/kubernetes",
  "tests/e2e-rejeu",
  "docs/archive/walking-skeleton",
];

const intentionallyAbsentDirectories = ["infra/terraform", "infra/helm", "infra/istio"];

const requiredReadmes = [
  "apps/README.md",
  ...requiredDirectories.map((directory) => `${directory}/README.md`),
  "services/README.md",
  "packages/README.md",
  "infra/README.md",
  "tests/README.md",
];

for (const directory of requiredDirectories) {
  assert.ok(existsSync(directory) && statSync(directory).isDirectory(), `Missing scaffold directory: ${directory}`);
}
for (const directory of intentionallyAbsentDirectories) {
  assert.equal(existsSync(directory), false, `Unselected infrastructure scaffold must stay absent: ${directory}`);
}
for (const readme of requiredReadmes) {
  assert.ok(existsSync(readme), `Missing scaffold README: ${readme}`);
}
assert.ok(existsSync("infra/PLAN.md"), "The provider-neutral infrastructure plan must exist");
assert.ok(existsSync("docker-compose.yml"), "The local development Compose file must exist");
assert.ok(existsSync("render.yaml"), "The explicitly selected Render development Blueprint must exist");

const owners = readFileSync(".github/CODEOWNERS", "utf8");
for (const rule of [
  "/.github/workflows/ @issamweldlatifa-gif",
  "/apps/api/src/modules/identity/ @issamweldlatifa-gif",
  "/apps/api/src/modules/audit/ @issamweldlatifa-gif",
  "/services/commerce-orders/ @issamweldlatifa-gif",
  "/services/fin-ledger/ @issamweldlatifa-gif",
  "/tests/postgres/ @issamweldlatifa-gif",
  "/infra/ @issamweldlatifa-gif",
  "/packages/api-contracts/ @issamweldlatifa-gif",
  "/packages/shared-utils/ @issamweldlatifa-gif",
  "/pnpm-lock.yaml @issamweldlatifa-gif",
]) {
  assert.ok(owners.split(/\r?\n/).some((line) => line.trim() === rule), `Missing CODEOWNERS rule: ${rule}`);
}
assert.match(owners, /branch\s+protection\s+explicitly\s+requires\s+CODEOWNER\s+reviews/i, "CODEOWNERS enforcement caveat must remain documented");

const workspace = readFileSync("pnpm-workspace.yaml", "utf8");
assert.match(workspace, /^\s*-\s*services\/\*\s*$/m, "pnpm workspace must include services/*");
assert.match(workspace, /^\s*-\s*packages\/\*\s*$/m, "pnpm workspace must include packages/*");

const rootPackage = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(rootPackage.packageManager, "pnpm@10.34.10", "The tested pnpm version must stay exact and documented");
assert.equal(rootPackage.engines?.node, ">=22 <23", "The repository Node line must match .nvmrc and CI");
assert.equal(rootPackage.scripts["check:platform"], "node scripts/check-platform-scaffold.mjs");
assert.equal(rootPackage.scripts["check:docs"], "node scripts/check-docs.mjs");
assert.equal(rootPackage.scripts["test:e2e-rejeu"], "node --test tests/e2e-rejeu/*.test.mjs");
assert.equal(rootPackage.scripts["test:commerce-orders"], "node --test services/commerce-orders/test/*.test.mjs");
assert.equal(rootPackage.scripts["test:fin-ledger"], "node --test services/fin-ledger/test/*.test.mjs");
assert.match(rootPackage.scripts.test, /services\/fin-ledger\/test\/\*\.test\.mjs/, "pnpm test must include the Sprint 2 unit suite");
const lockfile = readFileSync("pnpm-lock.yaml", "utf8");
assert.match(lockfile, /^  packages\/api-contracts:\s*\{\}\s*$/m, "Lockfile must include the dependency-free contracts importer");

const pgStorePackage = JSON.parse(readFileSync("packages/pg-store/package.json", "utf8"));
assert.equal(pgStorePackage.name, "@c26/pg-store");
assert.equal(pgStorePackage.type, "module");
assert.equal(pgStorePackage.exports["."], "./index.mjs");
const commercePackage = JSON.parse(readFileSync("services/commerce-orders/package.json", "utf8"));
assert.equal(commercePackage.name, "@c26/commerce-orders");
const finPackage = JSON.parse(readFileSync("services/fin-ledger/package.json", "utf8"));
assert.equal(finPackage.name, "@c26/fin-ledger");
for (const importer of ["packages/pg-store", "services/commerce-orders", "services/fin-ledger"]) {
  assert.match(lockfile, new RegExp(`^  ${importer}:\\s*$`, "m"), `Lockfile must include importer: ${importer}`);
}
assert.match(rootPackage.scripts.test, /packages\/pg-store\/\*\.test\.mjs/, "pnpm test must include the pg-store unit suite");

const contractsPackage = JSON.parse(readFileSync("packages/api-contracts/package.json", "utf8"));
assert.equal(contractsPackage.name, "@c26/api-contracts");
assert.ok(contractsPackage.exports["./schema"], "Contracts package must expose its schema");
const schema = JSON.parse(readFileSync("packages/api-contracts/schemas/contracts.schema.json", "utf8"));
for (const definition of [
  "FlowReferences",
  "CommandEnvelope",
  "Outcome",
  "ContextualAssistantQuery",
  "AssistantStructuredResponse",
  "EventEnvelope",
]) {
  assert.ok(schema.$defs[definition], `Missing API contract schema: ${definition}`);
}
for (const path of [
  "packages/api-contracts/index.mjs",
  "packages/api-contracts/index.d.mts",
  "tests/e2e-rejeu/contract-path.mjs",
  "tests/e2e-rejeu/contract-flow.test.mjs",
  "tests/e2e-rejeu/contextual-assistant-contract.test.mjs",
  "tests/e2e-rejeu/mocks/boundary-harness.mjs",
  "tests/e2e-rejeu/fixtures/contract-path.json",
  "tests/e2e-rejeu/fixtures/unknown-outcome.json",
  "tests/e2e-rejeu/fixtures/idempotency-conflict.json",
  "tests/e2e-rejeu/fixtures/duplicate-event.json",
]) {
  assert.ok(existsSync(path), `Missing Sprint 0 contract/rejeu artifact: ${path}`);
}

const commerceSchema = JSON.parse(readFileSync("services/commerce-orders/contracts/commerce-orders.schema.json", "utf8"));
assert.equal(commerceSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
assert.equal(commerceSchema.$id, "urn:c26:commerce-orders:cli03-cli05:v1");
assert.equal(commerceSchema.$defs.NonNegativeMinor.maximum, Number.MAX_SAFE_INTEGER);
assert.ok(commerceSchema.$defs.OrderPaymentSnapshot, "Commerce must own the current payment-due snapshot contract");
assert.ok(commerceSchema.$defs.OrderPaymentMatchInput, "Commerce must define the idempotent payment-match input");
assert.ok(commerceSchema.$defs.OrderPaymentMatchRecord, "Commerce must define the payment-match record");
for (const path of [
  "services/commerce-orders/src/operations.mjs",
  "services/commerce-orders/src/service.mjs",
  "services/commerce-orders/test/fakes.mjs",
  "services/commerce-orders/test/service.test.mjs",
]) {
  assert.ok(existsSync(path), `Missing Sprint 1 commerce-orders artifact: ${path}`);
}

const finLedgerSchema = JSON.parse(readFileSync("services/fin-ledger/contracts/cli06-pay-fin-ledger.schema.json", "utf8"));
assert.equal(finLedgerSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
assert.equal(finLedgerSchema.$defs.Minor.maximum, Number.MAX_SAFE_INTEGER, "FIN Ledger amounts must match runtime safe-integer bounds");
assert.ok(finLedgerSchema.$defs.OrderPaymentSnapshot, "FIN Ledger must define the Commerce-owned payment snapshot");
assert.ok(finLedgerSchema.$defs.CommandF022BalanceRead, "FIN Ledger contract must include CLI06/F022");
assert.ok(finLedgerSchema.$defs.CommandF420PaymentExecute, "FIN Ledger contract must include PAY/F420");
for (const path of [
  "services/fin-ledger/src/cli06-service.mjs",
  "services/fin-ledger/src/c26-pay-service.mjs",
  "services/fin-ledger/src/synthetic-adapter.mjs",
  "services/fin-ledger/policies/cli06-sandbox-policy.json",
  "services/fin-ledger/test/cli06-service.test.mjs",
  "services/fin-ledger/test/c26-pay-service.test.mjs",
  "services/fin-ledger/test/service.test.mjs",
]) {
  assert.ok(existsSync(path), `Missing Sprint 2 fin-ledger artifact: ${path}`);
}

const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
assert.ok(workflow.includes("pnpm check:platform"), "CI must run the platform scaffold check");
assert.ok(workflow.includes("pnpm check:docs"), "CI must run local Markdown/link validation");
assert.ok(workflow.includes("pnpm test:commerce-orders"), "CI must run the Sprint 1 commerce-orders suite");
assert.ok(!workflow.includes("pnpm test:fin-ledger"), "CI must not run the FIN unit suite twice; pnpm test already includes it");
assert.ok(workflow.includes("pnpm test:e2e-rejeu"), "CI must run the contract Rejeu suite");
assert.doesNotMatch(workflow, /^\s*-\s*run:.*(?:terraform apply|kubectl apply|pnpm deploy)\b/im, "Foundation CI must not deploy infrastructure or production");

const renderBlueprint = readFileSync("render.yaml", "utf8");
assert.match(renderBlueprint, /name:\s*click26-dev-api/, "Render must be explicitly scoped to the dev API");
assert.match(renderBlueprint, /region:\s*frankfurt/, "Render dev resources must use the selected Frankfurt region");
assert.match(renderBlueprint, /autoDeployTrigger:\s*off/, "Render dev deploys must remain manual");
assert.match(renderBlueprint, /healthCheckPath:\s*\/api\/ready/, "Render API must use the readiness route (database ping before traffic)");
assert.match(renderBlueprint, /preDeployCommand: .*migrate:catalog/, "Migrations must run in the deploy environment before traffic");
// Owner decision 2026-12-24: Render is compute only; PostgreSQL is hosted by
// Supabase and the connection strings are entered in the dashboard.
assert.ok(!/^databases:/m.test(renderBlueprint), "Render must not provision databases; PostgreSQL is hosted by Supabase");
assert.ok(!/fromDatabase:/.test(renderBlueprint), "Render must not reference provider-managed databases");
assert.match(renderBlueprint, /plan:\s*starter/, "The dev API must stay on a plan that does not sleep");
assert.match(renderBlueprint, /C26_ENABLE_DEMO_SKELETON[\s\S]*?value:\s*["']?0/, "Cloud dev must keep the in-memory demo routes disabled");
assert.match(renderBlueprint, /C26_ENABLE_IDENTITY_EXPERIMENT[\s\S]*?value:\s*["']?0/, "Cloud dev must keep the identity experiment disabled by default");
// One Supabase project serves the four core schemas, so the Blueprint asks for a
// single pooled connection string. Committing a value would leak a credential.
assert.match(renderBlueprint, /- key: CORE_DATABASE_URL\s+sync: false/, "Render must take the core connection string from the dashboard");
for (const key of ["COMMERCE_DATABASE_URL", "CATALOG_DATABASE_URL", "IDENTITY_DATABASE_URL", "AUDIT_DATABASE_URL"]) {
  assert.ok(!renderBlueprint.includes(`- key: ${key}`), `Render should not ask for ${key}; CORE_DATABASE_URL covers it`);
}
assert.ok(!/S3_SECRET_ACCESS_KEY/.test(renderBlueprint), "Media variables arrive with the upload task, not before");

const localCompose = readFileSync("docker-compose.yml", "utf8");
for (const fragment of [
  "rustfs:",
  "docker.io/rustfs/rustfs:1.0.7",
  "RUSTFS_VOLUMES: /data",
  "RUSTFS_ACCESS_KEY:",
  "RUSTFS_SECRET_KEY:",
  "/health/ready",
  "127.0.0.1:9000:9000",
  "127.0.0.1:9001:9001",
  "click26_rustfs_data",
  "S3_ENDPOINT:",
  "S3_REGION:",
  "S3_BUCKET:",
  "S3_ACCESS_KEY_ID:",
  "S3_SECRET_ACCESS_KEY:",
  "S3_PUBLIC_URL:",
  "core-postgres:",
  "fin-postgres:",
  "127.0.0.1:5433:5432",
  "127.0.0.1:5434:5432",
  "click26_core",
  "click26_fin",
  "127.0.0.1:3001:3001",
  "API_BIND_HOST: 0.0.0.0",
  "--filter @c26/api...",
  "--filter @c26/commerce-orders...",
  "--filter @c26/fin-ledger...",
  "click26_commerce_orders_node_modules",
  "click26_fin_ledger_node_modules",
]) {
  assert.ok(localCompose.includes(fragment), `Local Compose must include ${fragment}`);
}
assert.doesNotMatch(localCompose, /silo|pgsty/i, "Local Compose must use the user-selected RustFS, not Silo");
assert.match(localCompose, /C26_ENABLE_IDENTITY_EXPERIMENT:\s*\$\{C26_ENABLE_IDENTITY_EXPERIMENT:-0\}/, "Local identity experiment must remain opt-in");
for (const key of ["COMMERCE_DATABASE_URL", "IDENTITY_DATABASE_URL", "AUDIT_DATABASE_URL"]) {
  assert.match(localCompose, new RegExp(`${key}:.*@core-postgres:5432/click26_core`), `${key} must point to the local Core database`);
}
assert.match(localCompose, /FIN_LEDGER_DATABASE_URL:.*@fin-postgres:5432\/click26_fin/, "FIN ledger must point to the separate local FIN database");

const envExample = readFileSync(".env.example", "utf8");
for (const key of ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_PUBLIC_URL"]) {
  assert.match(envExample, new RegExp(`^${key}=`, "m"), `.env.example must document ${key}`);
}
assert.match(envExample, /^S3_ENDPOINT=http:\/\/rustfs:9000$/m, "Local S3 must use the private RustFS Compose endpoint");
assert.match(envExample, /^S3_SECRET_ACCESS_KEY=replace-/m, "The checked-in S3 secret must remain a placeholder");
assert.match(envExample, /^C26_ENABLE_IDENTITY_EXPERIMENT=0$/m, "The local identity experiment must be opt-in by default");

const gitignore = readFileSync(".gitignore", "utf8");
assert.match(gitignore, /^\.env$/m, ".env must stay untracked");
assert.match(gitignore, /^\.env\.\*$/m, "Environment-specific .env files must stay untracked");
assert.match(gitignore, /^!\.env\.example$/m, "The safe environment template must remain committable");

assert.ok(existsSync(".github/dependabot.yml"), "Dependency update automation must remain configured");
assert.ok(existsSync(".github/SECURITY.md"), "Public vulnerability reporting instructions must remain available");

for (const workflowPath of [".github/workflows/ci.yml", ".github/workflows/finance-postgres.yml"]) {
  const contents = readFileSync(workflowPath, "utf8");
  for (const action of ["actions/checkout", "pnpm/action-setup", "actions/setup-node"]) {
    assert.match(contents, new RegExp(`uses: ${action}@[0-9a-f]{40}`), `${workflowPath} must pin ${action} to a full commit SHA`);
  }
  assert.match(contents, /persist-credentials:\s*false/, `${workflowPath} must not persist the checkout token`);
}

const apiMain = readFileSync("apps/api/src/main.ts", "utf8");
assert.match(apiMain, /isIdentityExperimentEnabled\(\)\s*\?\s*\(await import\("\.\/modules\/identity\.module"\)\)\.IdentityModule\s*:\s*undefined/, "IdentityModule must be dynamically imported only behind the local experiment flag");
assert.doesNotMatch(apiMain, /import\s*\{\s*IdentityModule\s*\}\s*from/, "IdentityModule must not be evaluated by a static import when its experiment is disabled");
for (const path of [
  "apps/api/src/core/server-config.js",
  "apps/api/src/core/server-config.test.js",
]) {
  assert.ok(existsSync(path), `Missing API server configuration guard: ${path}`);
}

const skeletonIndex = readFileSync("docs/archive/walking-skeleton/README.md", "utf8");
assert.ok(skeletonIndex.includes("apps/api/src/core/"), "Walking Skeleton index must point to the original source");
assert.ok(existsSync("apps/api/src/core/runtime.js"), "Walking Skeleton source must stay in its current path");
const e2eReadme = readFileSync("tests/e2e-rejeu/README.md", "utf8");
assert.match(e2eReadme, /مرشحاً غير مختبر/, "The critical path must remain explicitly untested");

console.log(`Platform/Sprint 2 check passed: ${requiredDirectories.length} scaffold directories, ${requiredReadmes.length} README files, provider-neutral infrastructure plan, contracts, fixtures, mocks, CODEOWNERS, workspace, and CI.`);
