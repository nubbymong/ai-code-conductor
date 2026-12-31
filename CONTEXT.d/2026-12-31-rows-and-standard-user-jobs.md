## 2026-12-31 -- the Codex rows and the four not-elevated cases run on GitHub (#972)

Rows 9, 25 and 33 of the Codex qualification were taken by hand. They are now
`tests/e2e/codex-rows.spec.ts`, with the real Codex at the minimum and the
pinned version, a made-up key for each account and the loopback stand-in model:
in the codex part of `screen-tests.yml` on Windows, and in one job each on macOS
and Linux. The judges are pure (`tests/e2e/helpers/codex-row-judges.ts`) and
have unit tests that fail each way a row can be broken. Row 25 keeps the limit
of `docs/wp1/owner-decisions-2026-10-13.md` AM3 (an event that repeats the total
before it exactly is priced again) and prints the counts.

Four cases need a Windows user who is not an administrator, and the hosted user
is one. `standard-user-tests.yml` makes a standard user for the run and runs the
two files that hold them; it is red unless all four ran and passed.
