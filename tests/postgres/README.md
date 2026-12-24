# PostgreSQL payment sandbox — NOT production

This is a separate **experiment**, not a product path. It is not wired to Sprint 2's services, which still use the in-memory simulation, and `services/fin-ledger/test/sandbox-isolation.test.mjs` fails if an application or service composes it. Success here proves the protocol, not an integrated payment. It has no PSP, real settlement or money movement. Voucher and evidence creation are fixtures that need the migration role, not proof of funds. No real data may be used.

## Boundary and limitations

**HOLD — not ready for merge, deployment or real money.** The synthetic path below completes end to end in tests, but only with keys and authorities that the tests create. No production composition installs a price verifier, a FIN result signer, a no-effect verifier or the deciding role, and without them every step refuses or keeps the hold.

1. FIN creates a reference only for a final price with a valid Ed25519 signature, and reserves the voucher and evidence. The database issues one number per reservation in that same transaction, from one counter per **order**; it is part of the idempotent result. `fence` and `intentSeq` in the signed messages both carry that number for every new attempt. Reservations older than FIN `012` may hold two different numbers, and the counter continues above both. A new reference therefore fences every older reference of its order; Commerce answers `FENCE_STALE` to **every** new request at or below a fence it has already decided for that order, before it looks at the order's state and **also when that newer request was rejected**: the append-only decision row is the watermark. A repeated request gets its recorded answer. A request that Commerce refuses before it records any decision (no valid FIN statement, no verifier, a reference that already has a decision) does not raise the watermark. Vouchers and evidence are shared between orders and are protected by row locks and unique constraints, not by the fence.
2. FIN asks for the receipt with a signed and sealed **hold statement**. FIN builds it from its own committed reservation; the caller chooses only the reference and the attempt. Commerce accepts it at `POST /internal/payment-receipt`, over mTLS, from the one pinned FIN certificate. It checks the statement and the signed approval against its own order and records a `RECEIPT` or a rejection together with the complete statement. A receipt does not change the balance or the payment revision.
3. FIN decides. `SUCCEEDED`, `NO_EFFECT` or `CANCELLED_NO_EFFECT` is signed and written to the outbox in the same transaction as the reservation change. Success needs Commerce's receipt, read back over mTLS. No effect needs a decision signed by a separate no-effect authority for this exact attempt; the caller only carries it, and the signed envelope is stored with the release. Deferred triggers refuse a terminal reservation unless its status, effects, balance, decision and event agree.
4. A delivery worker sends events at least once over mTLS, in outbox order per order, with expiring leases, lease tokens and bounded backoff. An event becomes `DELIVERED` only with Commerce's sealed acknowledgement of that exact event. An answer without a valid seal is retried. An explicit refusal becomes `BLOCKED` for review; it also stops later events of the same order until `requeueBlocked` is called.
5. The Commerce inbox verifies FIN's signature and the full binding (reference, key, order, revision, fence, intent, amount, approval), then applies the result once. Every accepted result leaves one inbox row with the complete signed event, also when Commerce never recorded a receipt or had already rejected the request; the payment state does not change in that case.

A Commerce rejection, a timeout or an unknown answer never releases a hold. Only a signed FIN no-effect decision does. The payment flow cannot request one, and `createSyntheticFinRuntime` has no verifier for it, so it cannot release a hold even when it is handed a valid decision.

What these signatures do **not** prove: who holds the pricing, no-effect or FIN key, that a human approved the price, or that funds exist. Key custody, rotation and revocation are not designed; [Key-Ownership.md](../../docs/architecture/Key-Ownership.md) records the stated owners, which are not verified. `FINAL_APPROVED` and `approvedBy` alone are not evidence and cannot be paid.

Migrations Commerce `005`, `007` and `008` and FIN `010`, `011` and `012` refuse to run when earlier attempts, terminal results, releases, unsealed events or unproved decisions exist, because no evidence can be invented for them. `RECONCILIATION.md` lists the affected rows and the decisions they need. Unresolved older holds are kept, but they have no price binding and cannot be reserved again or finalized. Migrations 006, 007 and 008 are unchanged. Migration 009 removed F424 storage. The in-memory F424 operations and contracts are removed too, and no answer names F424 as its source. The name remains in migrations 006 and 009, in architecture documents and in the policy that forbids cash-out and transfer.

## Database roles

| Role | May do |
| --- | --- |
| `c26_fin_app` | Create references and holds. It has no write access to a fence, a terminal state, an effect, an event or a balance. |
| `c26_fin_decider` | Record FIN's decision, its effects and its event, but only an event sealed by FIN's result signer. It cannot create a reference, a hold or value. |
| `c26_fin_delivery` | Lease deliveries and store Commerce's sealed acknowledgement. It cannot make one, and cannot read vouchers or reservations. |
| `c26_commerce_orders` | Create orders and store their signed prices. It cannot read or write a decision, an attempt or a result, or change an order. |
| `c26_commerce_receipts` | Decide on a request that FIN sealed. It cannot create an order or a price, invent a request, a fence or an attempt, change a balance or a revision, or close a receipt. |
| `c26_commerce_inbox` | Apply a FIN result sealed by FIN's result signer. It cannot create orders, prices or receipts. |

Triggers apply to every role, including the table owner. A fence counter only advances by one, a terminal reservation is frozen, a reserved amount equals the sum of its open holds, a voucher balance equals its opening value minus its redemptions, and a Commerce balance changes only with the inbox row that explains it. Superusers and owners can still disable triggers.

**Seals.** PostgreSQL cannot verify an Ed25519 signature, but it can recompute an HMAC-SHA256. Three seals let the databases check the origin of a row for every role, and each covers the fingerprint that the database recomputes from the stored message:

| Seal | Made by | Checked by | Without it |
| --- | --- | --- | --- |
| `fin-hold` | FIN's hold signer | Commerce decisions | No decision, so no watermark and no attempt |
| `fin-result` | FIN's result signer | FIN outbox, Commerce inbox and Commerce decisions | No terminal FIN state; no Commerce result or balance change |
| `commerce-ack` | Commerce's mTLS server, after its commit | FIN deliveries | No `DELIVERED` |

The owner installs the keys in `seal_keys`. Today that is the migration identity; the required separation of seal-key management from migration is not implemented ([Key-Ownership.md](../../docs/architecture/Key-Ownership.md)). No service role can read that table or call the check, and a missing key refuses everything. The signature is still required and checked by the services.

**Limits.** A seal key is symmetric: whoever holds it, the owner of the checking database included, can make a seal. A stolen `fin-result` seal key together with the deciding connection can still commit a false FIN row; Commerce then refuses its signature and the delivery becomes `BLOCKED`. With the inbox connection instead, the same stolen key can store a false payment in Commerce, because only the Commerce service checks the signature. A hijacked delivery role can delay or block an event; that stays visible as `PENDING` or `BLOCKED` and holds back later events of the order, but nothing raises an alert yet.

Each role has its own password, and no role is a member of another. The former combined role `c26_commerce_app` is replaced; the provisioner disables its login if it exists. In code, `PostgresCommerceOrderStore` and `PostgresCommerceReceiptStore` each take one role's connection. A test compares every Commerce role's privileges in the catalog with an exact list.

**Trust boundary of the Commerce roles.** The receipts connection alone cannot raise a watermark, occupy an attempt or create a receipt: the database requires FIN's sealed statement for the same reference, attempt, order, revision, amount and fence, and an attempt requires its own `RECEIPT` decision. The attempt key is no longer stored in a table that a service role can write. These powers remain, and the roles are trusted for them:

- The receipts role decides. With a statement that FIN really made, it can record a false rejection; the separation from the orders role does not remove this. The inbox role can write the same decision row. The fence is still FIN's own, and FIN keeps the hold because a rejection is not a FIN decision.
- The orders role creates orders and stores approvals, so it can block an order that does not exist yet by taking its identifier, or its approval's identifier, first.
- Like any connection, it can hold locks and delay the service.
- With a stolen `fin-hold` or `fin-result` seal key, the receipts or the inbox role can store a decision with a false high fence, because only the service checks the signature. That stops payments of the order; it does not move value.

These grants are examples, not a production authorization design.

## Reproducible local tests

Use PostgreSQL 17, Node 22 and `openssl` with two disposable databases. The setup creates separate restricted runtime roles and tests cross-database denial, DDL denial, and append-only movement/match/decision permissions. `SELECT FOR UPDATE` needs update permission on at least one evidence column; the test role gets only `UPDATE(synthetic_only)`, constrained to true. Runtime roles get column-level UPDATE only where a transition needs it: they cannot change a signed price, a receipt binding, a reference binding or an outbox event.

Set `PG_TEST_ADMIN_URL`, `COMMERCE_MIGRATION_DATABASE_URL`, `FIN_LEDGER_MIGRATION_DATABASE_URL`, `CATALOG_MIGRATION_DATABASE_URL` to privileged **local disposable** database connections. `catalog-store.test.mjs` exercises the catalog read store (visibility, keyset order, search, price type) against `c26_ci_catalog`; it refuses a non-local host so a real project can never receive its rows. Set `COMMERCE_ORDERS_DATABASE_URL`, `COMMERCE_RECEIPTS_DATABASE_URL`, `COMMERCE_INBOX_DATABASE_URL`, `FIN_LEDGER_DATABASE_URL`, `FIN_DECIDER_DATABASE_URL`, `FIN_DELIVERY_DATABASE_URL` to the restricted test roles' URLs. See `.github/workflows/finance-postgres.yml` for test-only names and values; replace the port/privileged account as appropriate. The provisioner creates fixed `c26_ci_*` databases and roles and modifies their permissions; never point it at an existing environment. It rejects non-local hosts and requires `C26_ALLOW_DISPOSABLE_POSTGRES_SETUP=1`. When a role of the same name already exists — for example `c26_audit_app` created on the same local cluster by `pnpm provision:dev-roles` — it is made login-capable with its test password instead of being skipped, because otherwise every connection fails with `28P01`.

```sh
corepack pnpm install --frozen-lockfile
node tests/postgres/provision.mjs
COMMERCE_DATABASE_URL="$COMMERCE_MIGRATION_DATABASE_URL" corepack pnpm migrate:commerce
FIN_LEDGER_DATABASE_URL="$FIN_LEDGER_MIGRATION_DATABASE_URL" corepack pnpm migrate:fin-ledger
node tests/postgres/grant-runtime.mjs
corepack pnpm test:postgres-stores
```

The tests create ephemeral certificates in an OS temporary directory and delete them afterwards. They write synthetic database records without cleanup; use disposable databases. Migrations run in transactions with per-service advisory locks and immutable checksums; add ordered migrations rather than editing applied ones. Migration and runtime credentials must be separate. The push/PR workflows run remotely when GitHub receives a push; local test results do not establish their status.

The suite covers wrong and missing client certificates, forged fences, receipt timeouts, concurrency, rollback injection, `SIGKILL` before and after each commit of the full path, replay, event reordering, lease takeover, forged receipts, events and certificates, upgrades from the previous schema, and direct SQL attacks from every service role. Test files run one at a time because they share the databases. Passing tests are not deployment, financial or legal acceptance.

`ci.yml` runs the journey check on push and PR; the duplicate manual workflow was removed. Do not run journey checks by hand under the standing restriction.

## Open design blockers — not implemented or approved

- `OPEN` reference expiry/cancellation is not implemented. No expiry duration is selected. A future policy must be explicitly authorized and versioned; `OPEN` expiry or cancellation must serialize with reserve and must never release `RESERVED` or `UNKNOWN` by timeout. A verified FIN terminal no-effect decision is required to release reserved resources; a Commerce rejection alone is insufficient. A receipt request can race reference cancellation; that race must be specified before cancellation can be enabled.
- Delivery of FIN's final results has a worker. Reconciliation of an attempt that is still `RESERVED` does not: it is a manual replay with the original reference and key. A future worker must treat unavailable or absent Commerce decisions as Unknown, never as failure.
- `BLOCKED` deliveries have no alert, screen or operator role yet.
- The receipt route pins one FIN client certificate. Replacing that certificate needs a restart of the service with the new one; an overlap of two certificates, revocation and renewal are not designed. FIN still reads the receipt back before it decides.
- F419 snapshot/expiry validation, F424 issuance/activation evidence, explicit supplement selection and proof provenance, and authority for final-price approval are not complete. A valid test signature proves the protocol, not actual authority.
- The mTLS prototype is not a deployment security design. CA issuance, identity, authorization, certificate rotation/revocation, secrets, and service-to-service isolation require independent review before any connection to Sprint 2. No production deploy or real money is authorized.
