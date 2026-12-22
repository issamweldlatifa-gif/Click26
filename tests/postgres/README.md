# PostgreSQL payment sandbox — NOT production

This is a separately composed **synthetic test path**, not wired to Sprint 2's services. It has no PSP, real settlement or money movement. Voucher/reference/evidence creation helpers are fixtures, not proof of funds. All non-synthetic settlement is rejected, whether a price is estimated or approved. Even synthetic financial matching/finalization now requires FINAL_APPROVED with final amount, source, actor and time; ESTIMATE_ONLY is rejected before matching. Historical matched receipts without this metadata stay held for review. `FINAL_APPROVED` fields record a source, actor and time but do not implement a real approval workflow. No real data may be used.

## Boundary and limitations

Commerce owns an append-only terminal decision per reference/key, in the same local transaction as its payment revision. Earlier successful 001 matches are backfilled in migration 002; earlier rejected idempotency records cannot safely establish a terminal decision and remain Unknown. FIN uses a service-owned HTTPS client to fetch Commerce's stored decision, not client-supplied evidence. The sandbox channel requires mutual TLS, verifies the server's CA and hostname and pins the FIN client certificate on the Commerce server. The sandbox FIN runtime refuses missing or fake verifier objects. Tests use ephemeral certificates issued locally, not credentials in the repository.

FIN reserves voucher and supplement evidence in one local transaction; Unknown never releases them. It releases only after retrieving a bound terminal Commerce rejection. Finalization validates a stored match and commits voucher state and synthetic F106/F107 together. The isolated `synthetic-payment-flow.mjs` coordinates those operations and can replay the same input after an unknown response; it does not wire Sprint 2. FIN and Commerce use independent databases/transactions; no cross-service database query or distributed transaction is used.

**Not a production security architecture.** The demonstration boundary has no deployment identity/CA lifecycle, certificate rotation or revocation policy, network exposure review, authorization model for business operations, full F419/F424 validation, real accounting rules, or independently audited service integration. Do not expose or deploy it, and do not bind it to Sprint 2 before review. All actual settlement remains disabled; J42 and financial/legal gates remain open.

## Reproducible local tests

Use PostgreSQL 17, Node 22 and `openssl` with two disposable databases. The setup creates separate restricted runtime roles and tests cross-database denial, DDL denial, and append-only movement/match/decision permissions. `SELECT FOR UPDATE` needs update permission on at least one evidence column; the test role gets only `UPDATE(synthetic_only)`, constrained to true. These grants are examples, not a production authorization design.

Set `PG_TEST_ADMIN_URL`, `COMMERCE_MIGRATION_DATABASE_URL`, `FIN_LEDGER_MIGRATION_DATABASE_URL` to privileged **local disposable** database connections. Set `COMMERCE_DATABASE_URL`, `FIN_LEDGER_DATABASE_URL`, `COMMERCE_CROSS_DATABASE_URL`, `FIN_CROSS_DATABASE_URL` to the restricted test roles' URLs. See `.github/workflows/finance-postgres.yml` for test-only names and values; replace the port/privileged account as appropriate. The provisioner creates fixed `c26_ci_*` databases and roles and modifies their permissions; never point it at an existing environment. It rejects non-local hosts and requires `C26_ALLOW_DISPOSABLE_POSTGRES_SETUP=1`.

```sh
corepack pnpm install --frozen-lockfile
node tests/postgres/provision.mjs
COMMERCE_DATABASE_URL="$COMMERCE_MIGRATION_DATABASE_URL" corepack pnpm migrate:commerce
FIN_LEDGER_DATABASE_URL="$FIN_LEDGER_MIGRATION_DATABASE_URL" corepack pnpm migrate:fin-ledger
node tests/postgres/grant-runtime.mjs
corepack pnpm test:postgres-stores
```

The tests create ephemeral certificates in an OS temporary directory and delete them afterwards. They write synthetic database records without cleanup; use disposable databases. Migrations run in transactions with per-service advisory locks and immutable checksums; add ordered migrations rather than editing applied ones. Migration and runtime credentials must be separate. The remote GitHub workflow has not been run.

The suite includes two independent Node processes racing, a failure injected between F106/F107, `SIGKILL` after each committed phase and release, same-key replay, Unknown holds, forged match and wrong-client certificate rejection, actual role privilege checks, and confirmed-failure release. These tests do not constitute deployment, financial or legal acceptance.

The general CI does not invoke the journey check on push/PR; a separate manual workflow contains it. Do not dispatch that workflow while J43 is forbidden. No push has been performed.

## Open design blockers — not implemented or approved

- `OPEN` reference expiry/cancellation is not implemented. No expiry duration is selected. A future policy must be explicitly authorized and versioned; `OPEN` expiry or cancellation must serialize with reserve and must never release `RESERVED` or `UNKNOWN` by timeout. A verified terminal Commerce decision is still required to release reserved resources. Because a direct Match endpoint could race reference cancellation, that endpoint and its authorization must be specified before cancellation can be enabled.
- Reconciliation is currently manual same-input replay, not a worker or operational queue. A future worker must durably find pending attempts, use bounded leases/retries and the original reference and key, and treat unavailable or absent Commerce decisions as Unknown, never as failure.
- F419 snapshot/expiry validation, F424 issuance/activation evidence, explicit supplement selection and proof provenance, and authority for final-price approval are not complete. Synthetic fixture `approvedBy` and `finalSourceRef` establish shape, not actual authority.
- The mTLS decision-read prototype is not an authenticated Match API or deployment security design. CA issuance, identity, authorization, certificate rotation/revocation, secrets, and service-to-service isolation require independent review before any connection to Sprint 2. No production deploy or real money is authorized.
