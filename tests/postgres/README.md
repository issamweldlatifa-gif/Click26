# PostgreSQL payment sandbox — NOT production

This is a separate **experiment**, not a product path. It is not wired to Sprint 2's services, which still use the in-memory simulation, and `services/fin-ledger/test/sandbox-isolation.test.mjs` fails if an application or service composes it. Success here proves the protocol, not an integrated payment. It has no PSP, real settlement or money movement. Voucher and evidence creation are fixtures that need the migration role, not proof of funds. No real data may be used.

## Boundary and limitations

**HOLD — not ready for merge, deployment or real money.** The synthetic path below completes end to end in tests, but only with keys and authorities that the tests create. No production composition installs a price verifier, a FIN result signer, a no-effect verifier or the deciding role, and without them every step refuses or keeps the hold.

1. FIN creates a reference only for a final price with a valid Ed25519 signature, and reserves the voucher and evidence. The database issues the fence and intent numbers in that same transaction from one counter per **order**, and they are part of the idempotent result. A new reference therefore fences every older reference of its order; Commerce answers `FENCE_STALE` to a late request below a fence it has already seen. Vouchers and evidence are shared between orders and are protected by row locks and unique constraints, not by the fence.
2. Commerce checks the same signed approval against its own order and records a `RECEIPT`. A receipt does not change the balance or the payment revision.
3. FIN decides. `SUCCEEDED`, `NO_EFFECT` or `CANCELLED_NO_EFFECT` is signed and written to the outbox in the same transaction as the reservation change. Success needs Commerce's receipt, read back over mTLS. No effect needs a decision signed by a separate no-effect authority for this exact attempt; the caller only carries it, and the signed envelope is stored with the release. Deferred triggers refuse a terminal reservation unless its status, effects, balance, decision and event agree.
4. A delivery worker sends events at least once over mTLS, in outbox order per order, with expiring leases, lease tokens and bounded backoff. An explicit refusal becomes `BLOCKED` for review; it also stops later events of the same order until `requeueBlocked` is called.
5. The Commerce inbox verifies FIN's signature and the full binding (reference, key, order, revision, fence, intent, amount, approval), then applies the result once. Every accepted result leaves one inbox row with the complete signed event, also when Commerce never recorded a receipt or had already rejected the request; the payment state does not change in that case.

A Commerce rejection, a timeout or an unknown answer never releases a hold. Only a signed FIN no-effect decision does. The payment flow cannot request one, and `createSyntheticFinRuntime` has no verifier for it, so it cannot release a hold even when it is handed a valid decision.

What these signatures do **not** prove: who holds the pricing, no-effect or FIN key, that a human approved the price, or that funds exist. Key custody, rotation and revocation are not designed. `FINAL_APPROVED` and `approvedBy` alone are not evidence and cannot be paid.

Migrations Commerce `005` and FIN `010` and `011` refuse to run when earlier attempts, terminal results or releases exist, because no signed evidence can be invented for them. `RECONCILIATION.md` lists the affected rows and the decisions they need. Unresolved older holds are kept, but they have no price binding and cannot be reserved again or finalized. Migrations 006, 007 and 008 are unchanged. Migration 009 removed F424 storage; the in-memory F424 operations and contracts are now removed as well, and wait for their own authorised task.

## Database roles

| Role | May do |
| --- | --- |
| `c26_fin_app` | Create references and holds. It has no write access to a fence, a terminal state, an effect, an event or a balance. |
| `c26_fin_decider` | Record FIN's decision, its effects and its event. It cannot create a reference, a hold or value. |
| `c26_fin_delivery` | Lease and settle deliveries. It cannot read vouchers or reservations. |
| `c26_commerce_app` | Record orders and receipts. It cannot change a balance or a revision, or close a receipt. |
| `c26_commerce_inbox` | Apply a FIN result. It cannot create orders, prices or receipts. |

Triggers apply to every role, including the table owner. A fence counter only advances by one, a terminal reservation is frozen, a reserved amount equals the sum of its open holds, a voucher balance equals its opening value minus its redemptions, and a Commerce balance changes only with the inbox row that explains it. Superusers and owners can still disable triggers.

**What the database cannot do:** PostgreSQL cannot verify an Ed25519 signature. A hijacked `c26_fin_decider` connection could commit a consistent decision with a false signature. Commerce refuses that event, the delivery becomes `BLOCKED` and the order stays unpaid, but FIN's own row is wrong and needs review. A hijacked `c26_commerce_inbox` connection could in the same way store a false event together with its payment change, and nothing detects that yet. Keep these two credentials, and the result key, away from the processes that take payment requests. These grants are examples, not a production authorization design.

## Reproducible local tests

Use PostgreSQL 17, Node 22 and `openssl` with two disposable databases. The setup creates separate restricted runtime roles and tests cross-database denial, DDL denial, and append-only movement/match/decision permissions. `SELECT FOR UPDATE` needs update permission on at least one evidence column; the test role gets only `UPDATE(synthetic_only)`, constrained to true. Runtime roles get column-level UPDATE only where a transition needs it: they cannot change a signed price, a receipt binding, a reference binding or an outbox event.

Set `PG_TEST_ADMIN_URL`, `COMMERCE_MIGRATION_DATABASE_URL`, `FIN_LEDGER_MIGRATION_DATABASE_URL` to privileged **local disposable** database connections. Set `COMMERCE_DATABASE_URL`, `FIN_LEDGER_DATABASE_URL`, `COMMERCE_INBOX_DATABASE_URL`, `FIN_DECIDER_DATABASE_URL`, `FIN_DELIVERY_DATABASE_URL`, `COMMERCE_CROSS_DATABASE_URL`, `FIN_CROSS_DATABASE_URL` to the restricted test roles' URLs. See `.github/workflows/finance-postgres.yml` for test-only names and values; replace the port/privileged account as appropriate. The provisioner creates fixed `c26_ci_*` databases and roles and modifies their permissions; never point it at an existing environment. It rejects non-local hosts and requires `C26_ALLOW_DISPOSABLE_POSTGRES_SETUP=1`.

```sh
corepack pnpm install --frozen-lockfile
node tests/postgres/provision.mjs
COMMERCE_DATABASE_URL="$COMMERCE_MIGRATION_DATABASE_URL" corepack pnpm migrate:commerce
FIN_LEDGER_DATABASE_URL="$FIN_LEDGER_MIGRATION_DATABASE_URL" corepack pnpm migrate:fin-ledger
node tests/postgres/grant-runtime.mjs
corepack pnpm test:postgres-stores
```

The tests create ephemeral certificates in an OS temporary directory and delete them afterwards. They write synthetic database records without cleanup; use disposable databases. Migrations run in transactions with per-service advisory locks and immutable checksums; add ordered migrations rather than editing applied ones. Migration and runtime credentials must be separate. The push/PR workflows run remotely when GitHub receives a push; local test results do not establish their status.

The suite covers concurrency, rollback injection, `SIGKILL` before and after each commit of the full path, replay, event reordering, lease takeover, forged receipts, events and certificates, upgrades from the previous schema, and direct SQL attacks from every service role. Test files run one at a time because they share the databases. Passing tests are not deployment, financial or legal acceptance.

`ci.yml` runs the journey check on push and PR; the duplicate manual workflow was removed. Do not run journey checks by hand under the standing restriction.

## Open design blockers — not implemented or approved

- `OPEN` reference expiry/cancellation is not implemented. No expiry duration is selected. A future policy must be explicitly authorized and versioned; `OPEN` expiry or cancellation must serialize with reserve and must never release `RESERVED` or `UNKNOWN` by timeout. A verified FIN terminal no-effect decision is required to release reserved resources; a Commerce rejection alone is insufficient. Because a direct Match endpoint could race reference cancellation, that endpoint and its authorization must be specified before cancellation can be enabled.
- Delivery of FIN's final results has a worker. Reconciliation of an attempt that is still `RESERVED` does not: it is a manual replay with the original reference and key. A future worker must treat unavailable or absent Commerce decisions as Unknown, never as failure.
- `BLOCKED` deliveries have no alert, screen or operator role yet.
- The caller of Commerce's receipt operation is not authenticated in this sandbox. FIN reads the receipt back over mTLS before it decides.
- F419 snapshot/expiry validation, F424 issuance/activation evidence, explicit supplement selection and proof provenance, and authority for final-price approval are not complete. A valid test signature proves the protocol, not actual authority.
- The mTLS prototype is not a deployment security design. CA issuance, identity, authorization, certificate rotation/revocation, secrets, and service-to-service isolation require independent review before any connection to Sprint 2. No production deploy or real money is authorized.
