# Payment HOLD: verification report

**HOLD stays in force.** This is a report on synthetic tests, not acceptance. No merge, deployment, provider or real money is authorized.

Tested commit: `e327dd7fea1f69e64d0b66ad589dc24c0b51360b`, 2026-12-22 UTC. Later commits that change only this file do not change the result. Reports on `a43d376`, `4ca49e1`, `57fdc9b` or `8fa58d9` do not describe this code.

The date was checked against the clocks of GitHub, npm and PyPI on the day of the run, and GitHub's own run records carry it. A reader whose clock shows an earlier day should compare it with those sources.

## Results

| Check | At `57fdc9b` | At `e327dd7` |
| --- | --- | --- |
| `pnpm test` | 38 of 41 | 60 of 60 |
| `pnpm test:commerce-orders` | 57 of 59 | 60 of 60 |
| `pnpm test:fin-ledger` | 17 of 20 | 20 of 20 |
| `pnpm test:e2e-rejeu` | 15 of 24 | 24 of 24 |
| `pnpm test:postgres-stores` | 28 of 39 | 93 of 93 |

No test is skipped. `pnpm test` includes the FIN suite, so the rows overlap. PostgreSQL was 17.12 locally (three new clusters and one repeated run on a used one) and `postgres:17` in CI; Node was 22. Both remote workflows passed on the tested commit: [Foundation CI](https://github.com/issamweldlatifa-gif/Click26/actions/runs/51192782507) and [Financial PostgreSQL tests](https://github.com/issamweldlatifa-gif/Click26/actions/runs/51192782554).

## Findings of the review of `a43d376`

| Finding | Result |
| --- | --- |
| A no-effect result without a receipt left no inbox row | Closed. Every accepted result stores its complete signed event once, also after a Commerce rejection. Replay returns the same answer and a different event is refused. |
| The no-effect decision was a callback | Closed in the protocol: the release needs a decision signed with a separate key for the exact attempt, and the signed envelope is kept. **Open:** who holds the price and no-effect keys is an owner decision that code cannot prove. |
| A service role could change counters and states | Closed for the reservation, delivery and receipt roles, by grants and by triggers that apply to every role. **Limit:** the database cannot check a signature. A hijacked deciding role can still commit a false but consistent FIN row, which Commerce then refuses; a hijacked Commerce inbox role can store a false payment undetected. |
| The path is not integrated | Unchanged on purpose. It is declared a separate experiment, and a test fails if a service or application composes it. |
| The fence covered one reference only | Closed. The counter is per order, and Commerce refuses a late request below a fence it has seen. |
| Old data | A proposed plan with tested read-only queries is in `tests/postgres/RECONCILIATION.md`. It needs owner approval before any use. |

## Why the old tests failed, and what changed

- **In-memory suites.** Every failure started at the final-price hold. The hold is unchanged by default. A test can now compose a separate price authority that verifies an Ed25519 signature for the exact order snapshot; a boolean, a flag or a look-alike object is refused. New tests check that a bad signature, a changed total, another order context, a missing approval and a withdrawn approval are all refused without an effect.
- **PostgreSQL suite.** Old success tests expected Commerce to answer `MATCHED`, and old release tests expected a Commerce rejection to release the hold. They now expect a `RECEIPT` followed by FIN's signed result, and a release only after an explicit FIN no-effect decision.
- **F424.** Three FIN tests of voucher issuance, activation, cash-out and transfer were removed together with those operations and contracts. They are out of scope and remain in `57fdc9b`. One new test checks that no port, operation or contract exposes F424. The policy still forbids cash-out and transfer.

## What is covered

The full path is described in `tests/postgres/README.md`. Tests kill the process before and after each commit for a success, a no-effect result and a no-effect result without a receipt. They check replay, concurrency, reordering, lease takeover, upgrades from older schemas and direct SQL attacks from every service role. Twenty of the new safeguards were broken on purpose, one at a time; each break failed at least one test.

## Still open

- No real pricing or no-effect authority exists, nor key custody, rotation or revocation. Test keys prove the protocol only.
- The PostgreSQL path is not connected to the Sprint 2 services. The in-memory reference still answers `MATCHED` after FIN's synthetic effect; it has no receipt, outbox or inbox and loses its state on restart.
- A reservation that stays `RESERVED` is reconciled by manual replay. `BLOCKED` deliveries have no alert or operator screen.
- Reference expiry and cancellation, voucher issuance and proof of funds are not implemented.
- J42 and the accountant's and lawyer's review remain open.
