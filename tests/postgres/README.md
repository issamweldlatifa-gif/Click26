# PostgreSQL payment sandbox — NOT production

This is a separately composed **synthetic test path**, not wired to Sprint 2's services. It has no PSP, real settlement or money movement. Voucher/reference/evidence creation helpers are fixtures, not proof of funds. All non-synthetic settlement is rejected, whether a price is estimated or approved. Even synthetic financial matching/finalization now requires FINAL_APPROVED with final amount, source, actor and time; ESTIMATE_ONLY is rejected before matching. Historical matched receipts without this metadata stay held for review. `FINAL_APPROVED` fields record a source, actor and time but do not implement a real approval workflow. No real data may be used.

## Boundary and limitations

**HOLD — incomplete and not ready for merge or deployment.** Commerce's experimental PostgreSQL store records a `RECEIPT` without changing the payment revision. FIN's old success path still expects `MATCHED`, and the coordinator does not deliver FIN results to the Commerce inbox. The success path therefore does not complete end to end. The existing mTLS client is a transport prototype, not proof of production identity or business authorization. The signed price verifier is not integrated into the financial path; `FINAL_APPROVED`, `approvedBy`, `finalSourceRef`, and synthetic fixture callbacks are not proof of a trusted price authority.

A Commerce rejection, timeout, or UNKNOWN is **not** a FIN terminal decision and does not authorize releasing a hold. The opt-in synthetic FIN no-effect prototype records its local decision, release, idempotency result and outbox in one transaction, but its injected authority is a test fixture, not an authenticated production authority. The isolated Commerce inbox also uses injected fixture verifiers. There is no publisher/worker or distributed transaction. FIN's success path does not yet emit a terminal outbox event.

Migration 008 allocates synthetic fence and intent counters in the FIN reservation transaction, under the idempotency and reference locks; retries of the same committed attempt reuse the stored result. Rollback leaves no committed counter increment. Existing fenced rows are preserved, and unfenced legacy attempts are not silently assigned a fence. This fixes the pre-transaction `issueFence` retry problem only; it does not prove the full integration, a real authority, or every crash/recovery scenario. Migration 009 removes the added PostgreSQL F424 activation methods and columns and rejects new F424 movements in this sandbox, while keeping migrations 006/007 intact. It fails closed on existing F424 metadata or movements instead of discarding data. Existing in-memory F424 contracts and paths are not removed; full separation remains unfinished.

## Reproducible local tests

Use PostgreSQL 17, Node 22 and `openssl` with two disposable databases. The setup creates separate restricted runtime roles and tests cross-database denial, DDL denial, and append-only movement/match/decision permissions. `SELECT FOR UPDATE` needs update permission on at least one evidence column; the test role gets only `UPDATE(synthetic_only)`, constrained to true. The test role has column-level UPDATE on reference status and the two counters only; it cannot update reference binding fields. This does not protect counters or status against a compromised runtime role: that role can still set them arbitrarily and insert references. Counter scope is per reference, not voucher or order; a new reference does not fence an old one. The original factory used by the flow does not pass a FIN authority, so it does not enable the fenced reservation path. A separate `createFencedFinTestRuntime` factory exercises the coordinator with transactional fences and an embedded UNKNOWN-only decision fixture; it can never authorize a no-effect release. It is not a production authority or a completed receipt-to-FIN path. These grants are examples, not a production authorization design.

Set `PG_TEST_ADMIN_URL`, `COMMERCE_MIGRATION_DATABASE_URL`, `FIN_LEDGER_MIGRATION_DATABASE_URL` to privileged **local disposable** database connections. Set `COMMERCE_DATABASE_URL`, `FIN_LEDGER_DATABASE_URL`, `COMMERCE_CROSS_DATABASE_URL`, `FIN_CROSS_DATABASE_URL` to the restricted test roles' URLs. See `.github/workflows/finance-postgres.yml` for test-only names and values; replace the port/privileged account as appropriate. The provisioner creates fixed `c26_ci_*` databases and roles and modifies their permissions; never point it at an existing environment. It rejects non-local hosts and requires `C26_ALLOW_DISPOSABLE_POSTGRES_SETUP=1`.

```sh
corepack pnpm install --frozen-lockfile
node tests/postgres/provision.mjs
COMMERCE_DATABASE_URL="$COMMERCE_MIGRATION_DATABASE_URL" corepack pnpm migrate:commerce
FIN_LEDGER_DATABASE_URL="$FIN_LEDGER_MIGRATION_DATABASE_URL" corepack pnpm migrate:fin-ledger
node tests/postgres/grant-runtime.mjs
corepack pnpm test:postgres-stores
```

The tests create ephemeral certificates in an OS temporary directory and delete them afterwards. They write synthetic database records without cleanup; use disposable databases. Migrations run in transactions with per-service advisory locks and immutable checksums; add ordered migrations rather than editing applied ones. Migration and runtime credentials must be separate. The push/PR workflows run remotely when GitHub receives a push; local test results do not establish their status.

The suite includes concurrent attempts, rollback injection, process death after selected commits, same-key replay, UNKNOWN holds, forged match and certificate rejection, and role-privilege checks. Several legacy success tests currently fail because the receipt-to-FIN success path is incomplete. These tests do not constitute deployment, financial or legal acceptance.

The general CI invokes the journey check on push/PR; an additional manual journey workflow also exists. Do not manually dispatch or run journey checks under the standing restriction.

## Open design blockers — not implemented or approved

- `OPEN` reference expiry/cancellation is not implemented. No expiry duration is selected. A future policy must be explicitly authorized and versioned; `OPEN` expiry or cancellation must serialize with reserve and must never release `RESERVED` or `UNKNOWN` by timeout. A verified FIN terminal no-effect decision is required to release reserved resources; a Commerce rejection alone is insufficient. Because a direct Match endpoint could race reference cancellation, that endpoint and its authorization must be specified before cancellation can be enabled.
- Reconciliation is currently manual same-input replay, not a worker or operational queue. A future worker must durably find pending attempts, use bounded leases/retries and the original reference and key, and treat unavailable or absent Commerce decisions as Unknown, never as failure.
- F419 snapshot/expiry validation, F424 issuance/activation evidence, explicit supplement selection and proof provenance, and authority for final-price approval are not complete. Synthetic fixture `approvedBy` and `finalSourceRef` establish shape, not actual authority.
- The mTLS decision-read prototype is not an authenticated Match API or deployment security design. CA issuance, identity, authorization, certificate rotation/revocation, secrets, and service-to-service isolation require independent review before any connection to Sprint 2. No production deploy or real money is authorized.
