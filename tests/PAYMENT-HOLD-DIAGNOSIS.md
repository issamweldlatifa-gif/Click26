# Payment HOLD: verification report

**HOLD stays in force.** This is a report on synthetic tests, not acceptance. No merge, deployment, provider or real money is authorized.

Tested commit: `8afb0d17b950248221d1d0fff538a0190a278fcc`. Later commits that change only this file do not change the result. Reports on earlier commits, `e327dd7` included, do not describe this code.

## Results

| Check | At `57fdc9b` | At `8afb0d1` |
| --- | --- | --- |
| `pnpm test` | 38 of 41 | 61 of 61 |
| `pnpm test:commerce-orders` | 57 of 59 | 60 of 60 |
| `pnpm test:fin-ledger` | 17 of 20 | 20 of 20 |
| `pnpm test:e2e-rejeu` | 15 of 24 | 24 of 24 |
| `pnpm test:postgres-stores` | 28 of 39 | 100 of 100 |

No test is skipped. `pnpm test` includes the FIN suite, so the rows overlap. PostgreSQL was 17.12 locally (three new clusters and one repeated run on a used one) and `postgres:17` in CI; Node was 22. Both remote workflows passed on the tested commit: Foundation CI `51201315641` and Financial PostgreSQL tests `51201315584`.

## Checking the date and the CI evidence

One review environment showed 17 December 2026 while these commits and runs are dated 22 December 2026. The clock of the machine that wrote this report cannot settle that. These sources do not depend on it:

- `curl -sI https://api.github.com | grep -i ^date` shows GitHub's clock.
- `gh run view 51201315584 --json headSha,createdAt,conclusion` shows the commit and the time that GitHub recorded for the run.
- The log of that run prints its commit, clock, Node and PostgreSQL versions before the tests. The author of this report could read the step results but not download the log.

If a reviewer's clock is behind GitHub's, the evidence is not from the future; if GitHub's own answer differs from the records above, reject the evidence.

## Findings of the review of `083befa`

| Finding | Result |
| --- | --- |
| The delivery role could record a false acknowledgement | Reproduced, then closed. `DELIVERED` needs Commerce's seal over the fingerprint of that exact event, and the database checks it for every role. |
| A newer request that was rejected did not raise the fence | Reproduced, then closed. The append-only decision row is the watermark, also for an order that did not exist yet. A database trigger keeps the same rule. |
| A hijacked inbox role could store a false event | Closed for the connection alone: the inbox needs the seal of FIN's signer. The FIN outbox needs it too. **Limit:** a stolen seal key together with the connection still defeats it. |
| Trusted authority and identity | **Open.** Signatures and seals prove a key, not its holder. The caller of the receipt operation is still not authenticated. |
| "One counter" was two numbers | Closed. `order_fences` has one counter and both message fields carry its number. The older reservations keep the numbers they were given. |
| F424 was still named by the F022 answer | Closed. The field was not in the contract and is removed. The name remains in migrations `006` and `009`, in architecture documents and in the policy that forbids cash-out and transfer. |
| Old data | The proposed plan now covers the new refusals. How to carry sealed evidence over an upgrade is not designed. Nothing is approved. |

## Why the old tests failed, and what changed

- **In-memory suites.** Every failure started at the final-price hold. The hold is unchanged by default. A test can now compose a separate price authority that verifies an Ed25519 signature for the exact order snapshot; a boolean, a flag or a look-alike object is refused. New tests check that a bad signature, a changed total, another order context, a missing approval and a withdrawn approval are all refused without an effect.
- **PostgreSQL suite.** Old success tests expected Commerce to answer `MATCHED`, and old release tests expected a Commerce rejection to release the hold. They now expect a `RECEIPT` followed by FIN's signed result, and a release only after an explicit FIN no-effect decision.
- **F424.** Three FIN tests of voucher issuance, activation, cash-out and transfer were removed together with those operations and contracts. They are out of scope and remain in `57fdc9b`. One new test checks that no port, operation or contract exposes F424. The policy still forbids cash-out and transfer.

## What is covered

The full path is described in `tests/postgres/README.md`. Tests kill the process before and after each commit for a success, a no-effect result and a no-effect result without a receipt. They check replay, concurrency, reordering, lease takeover, upgrades from older schemas and direct SQL attacks from every service role. The new safeguards of this round were broken on purpose, one at a time in 16 ways. Fifteen failed a test at once; the sixteenth, a duplicate protection, was missed until its test was made stricter.

## Still open

- No real pricing or no-effect authority exists, nor key custody, rotation or revocation. Test keys prove the protocol only. This now includes the two seal keys.
- The caller of Commerce's receipt operation is not authenticated and can raise an order's watermark.
- The PostgreSQL path is not connected to the Sprint 2 services. The in-memory reference still answers `MATCHED` after FIN's synthetic effect; it has no receipt, outbox or inbox and loses its state on restart.
- A reservation that stays `RESERVED` is reconciled by manual replay. `BLOCKED` deliveries have no alert or operator screen.
- Reference expiry and cancellation, voucher issuance and proof of funds are not implemented.
- J42 and the accountant's and lawyer's review remain open.
