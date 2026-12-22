# Payment HOLD: verification report

**HOLD stays in force.** This is a report on synthetic tests, not acceptance. No merge, deployment, provider or real money is authorized.

Tested commit: `4ca49e1d052e0681db0092797f7470ab265b7ee0`, 2026-12-22. Later commits that change only this file do not change the result. Earlier reports refer to `8fa58d9` or `57fdc9b` and do not describe this code.

## Results

| Check | At `57fdc9b` | At `4ca49e1` |
| --- | --- | --- |
| `pnpm test` | 38 of 41 | 57 of 57 |
| `pnpm test:commerce-orders` | 57 of 59 | 60 of 60 |
| `pnpm test:fin-ledger` | 17 of 20 | 19 of 19 |
| `pnpm test:e2e-rejeu` | 15 of 24 | 24 of 24 |
| `pnpm test:postgres-stores` | 28 of 39 | 82 of 82 |

No test is skipped. `pnpm test` includes the FIN suite, so the rows overlap. PostgreSQL was 17.12 locally on throwaway clusters and `postgres:17` in CI; Node was 22. Both remote workflows passed on the tested commit: [Foundation CI](https://github.com/issamweldlatifa-gif/Click26/actions/runs/51185696083) and [Financial PostgreSQL tests](https://github.com/issamweldlatifa-gif/Click26/actions/runs/51185696020).

## Why the old tests failed, and what changed

- **In-memory suites.** Every failure started at the final-price hold. The hold is unchanged by default. A test can now compose a separate price authority that verifies an Ed25519 signature for the exact order snapshot; a boolean, a flag or a look-alike object is refused. New tests check that a bad signature, a changed total, another order context, a missing approval and a withdrawn approval are all refused without an effect.
- **PostgreSQL suite.** Old success tests expected Commerce to answer `MATCHED`, and old release tests expected a Commerce rejection to release the hold. They now expect a `RECEIPT` followed by FIN's signed result, and a release only after an explicit FIN no-effect decision.
- **F424.** Three FIN tests of voucher issuance, activation, cash-out and transfer were removed together with those operations and contracts. They are out of scope and remain in `57fdc9b`. One new test checks that no port, operation or contract exposes F424. The policy still forbids cash-out and transfer.

## What is covered

The full path is described in `tests/postgres/README.md`. Tests kill the process before and after each commit for a success and a no-effect result, and check replay, concurrency, reordering, lease takeover, and upgrades from the previous schema. Ten safeguards of the PostgreSQL path were also broken on purpose, one at a time, before the final commit; each break failed at least one test.

## Still open

- No real pricing authority, FIN no-effect authority, key custody, rotation or revocation exists. Test keys prove the protocol only.
- The PostgreSQL path is not connected to the Sprint 2 services. The in-memory reference still answers `MATCHED` after FIN's synthetic effect; it has no receipt, outbox or inbox and loses its state on restart.
- A reservation that stays `RESERVED` is reconciled by manual replay. `BLOCKED` deliveries have no alert or operator screen.
- Reference expiry and cancellation, voucher issuance and proof of funds are not implemented.
- J42 and the accountant's and lawyer's review remain open.
