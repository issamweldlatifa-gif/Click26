# Payment HOLD: verification report

**HOLD stays in force.** This is a report on synthetic tests, not acceptance. No merge, deployment, provider or real money is authorized.

Tested commit: `456ab42e4f1d8b44b7fab195b86e5573c9a6308a`. Later commits that change only documentation do not change the result. Reports on earlier commits, `3fb409a` included, do not describe this code.

## Results

| Check | At `57fdc9b` | At `456ab42` |
| --- | --- | --- |
| `pnpm test` | 38 of 41 | 64 of 64 |
| `pnpm test:commerce-orders` | 57 of 59 | 60 of 60 |
| `pnpm test:fin-ledger` | 17 of 20 | 20 of 20 |
| `pnpm test:e2e-rejeu` | 15 of 24 | 24 of 24 |
| `pnpm test:postgres-stores` | 28 of 39 | 114 of 114 |

No test is skipped. `pnpm test` includes the FIN suite, so the rows overlap. The commit was tested in a clean clone after `pnpm install --frozen-lockfile` with pnpm `10.34.10` and an empty package store. PostgreSQL was 17.12 locally and `postgres:17` in CI; Node was 22. Both remote workflows passed on the tested commit: Foundation CI `51215216876` and Financial PostgreSQL tests `51215216801`.

## Checking the date and the CI evidence

One review environment showed 17 December 2026 while these commits and runs are dated 22 and 23 December 2026 (UTC). The clock of the machine that wrote this report cannot settle that. These sources do not depend on it:

- `curl -sI https://api.github.com | grep -i ^date` shows GitHub's clock.
- `gh run view 51215216801 --json headSha,createdAt,conclusion` shows the commit and the time that GitHub recorded for the run.
- The log of that run prints its commit, clock, Node and PostgreSQL versions before the tests. The author of this report could read the step results but not download the log.

If a reviewer's clock is behind GitHub's, the evidence is not from the future; if GitHub's own answer differs from the records above, reject the evidence.

## Changes after `3fb409a`

- **pnpm.** `10.15.1` had published security advisories. Every pinned setting now names `10.34.10`, and CI fails if the installed version differs from `package.json`. The lockfile is unchanged.
- **Commerce role.** `c26_commerce_app` is replaced by `c26_commerce_orders` and `c26_commerce_receipts`, with separate credentials; `c26_commerce_inbox` stays separate. The orders role cannot write a decision or an attempt. The receipts role cannot create an order or a price, or change a balance or a revision. Tests compare the privileges with an exact list and attack each role. Nine wrong grants or shared credentials were introduced on purpose, one at a time, and all nine failed a test.
- **What the split does not do.** The receipts role can still falsely reject a request that FIN really made. The inbox role can too, because it also writes decisions; this is now tested. In both cases FIN keeps the hold and no value moves.
- **Key owners.** `docs/architecture/Key-Ownership.md` records the owners that the project owner stated. FIN holds its signing keys and the mTLS client key; Commerce holds only the server key and verifies. The PKI owner is TBD. Seal-key management must be separated from database migration, which is not implemented. The page is not proof of isolation, and lists what must be verified before HOLD can be lifted. None of it is verified.

## Findings of the review of `8afb0d1`

| Finding | Result |
| --- | --- |
| The receipt caller was not authenticated | Closed. `POST /internal/payment-receipt` accepts only the one pinned FIN client certificate over mTLS. A missing certificate, one from another authority, and another identity of the same authority are refused before the request is read. |
| A certificate alone does not prove the fence | Closed. The request is a statement that FIN signs and seals from its own committed reservation. The certificate without FIN's key cannot change the reference, attempt, order, revision, amount or fence. |
| `c26_commerce_app` could write `payment_decisions` and `synthetic_fin_attempts` directly | Reproduced: a direct write stopped a real payment. Closed for the connection alone by Commerce `008`: the database requires FIN's sealed statement for every decision, and a `RECEIPT` decision for every attempt. The role was split later, see above. **Limits:** a role that decides can still falsely reject a request that FIN really made; the orders role can take the identifier of an order that does not exist yet; any role can hold locks; a stolen seal key still allows a false fence. `tests/postgres/README.md` lists what the roles are trusted for. |
| An older request got `PAYMENT_REVISION_PENDING` instead of `FENCE_STALE` | Closed. The fence is checked first. Every new request at or below a decided fence gets `FENCE_STALE`, an equal fence included. A repeated request gets its recorded answer. |

Two behaviours changed with this. A different price approval is now refused by Commerce when it receives the request (`PRICE_APPROVAL_MISMATCH`), no longer at FIN's final step. Commerce `008` refuses to upgrade a database that holds earlier decisions, because they carry no FIN statement; the earlier path that completed an old acknowledged no-effect result by delivering it again is therefore refused too.

## Findings of the review of `083befa`

| Finding | Result |
| --- | --- |
| The delivery role could record a false acknowledgement | Reproduced, then closed. `DELIVERED` needs Commerce's seal over the fingerprint of that exact event, and the database checks it for every role. |
| A newer request that was rejected did not raise the fence | Reproduced, then closed. The append-only decision row is the watermark, also for an order that did not exist yet. A database trigger keeps the same rule. |
| A hijacked inbox role could store a false event | Closed for the connection alone: the inbox needs the seal of FIN's signer. The FIN outbox needs it too. **Limit:** a stolen seal key together with the connection still defeats it. |
| Trusted authority and identity | **Open.** Signatures and seals prove a key, not its holder. The caller of the receipt operation was authenticated later, see above. |
| "One counter" was two numbers | Closed. `order_fences` has one counter and both message fields carry its number. The older reservations keep the numbers they were given. |
| F424 was still named by the F022 answer | Closed. The field was not in the contract and is removed. The name remains in migrations `006` and `009`, in architecture documents and in the policy that forbids cash-out and transfer. |
| Old data | The proposed plan now covers the new refusals. How to carry sealed evidence over an upgrade is not designed. Nothing is approved. |

## Why the old tests failed, and what changed

- **In-memory suites.** Every failure started at the final-price hold. The hold is unchanged by default. A test can now compose a separate price authority that verifies an Ed25519 signature for the exact order snapshot; a boolean, a flag or a look-alike object is refused. New tests check that a bad signature, a changed total, another order context, a missing approval and a withdrawn approval are all refused without an effect.
- **PostgreSQL suite.** Old success tests expected Commerce to answer `MATCHED`, and old release tests expected a Commerce rejection to release the hold. They now expect a `RECEIPT` followed by FIN's signed result, and a release only after an explicit FIN no-effect decision.
- **F424.** Three FIN tests of voucher issuance, activation, cash-out and transfer were removed together with those operations and contracts. They are out of scope and remain in `57fdc9b`. One new test checks that no port, operation or contract exposes F424. The policy still forbids cash-out and transfer.

## What is covered

The full path is described in `tests/postgres/README.md`. Tests kill the process before and after each commit for a success, a no-effect result and a no-effect result without a receipt. They check replay, concurrency, reordering, lease takeover, upgrades from older schemas and direct SQL attacks from every service role. The safeguards added at `3fb409a` were broken on purpose, one at a time in 34 ways. Thirty-three failed a test at once. The change that stopped comparing the fence was missed, because the test always changed the fence and the intent together; the test now changes each field alone and catches it.

## Still open

- No real pricing or no-effect authority exists, nor key custody, rotation or revocation. The stated owners are not verified. Test keys prove the protocol only. This includes the hold key and the three seal keys.
- Renewal, overlap and revocation of the pinned FIN certificate are not designed.
- The PostgreSQL path is not connected to the Sprint 2 services. The in-memory reference still answers `MATCHED` after FIN's synthetic effect; it has no receipt, outbox or inbox and loses its state on restart.
- A reservation that stays `RESERVED` is reconciled by manual replay. `BLOCKED` deliveries have no alert or operator screen.
- Reference expiry and cancellation, voucher issuance and proof of funds are not implemented.
- J42 and the accountant's and lawyer's review remain open.
