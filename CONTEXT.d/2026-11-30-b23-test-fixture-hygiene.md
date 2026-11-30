## 2026-11-30 -- 2.1.3-beta.23: personal values out of the public test fixtures (aicc_planning#470)

The repo is public, and its tests and a few source comments carried values
from the development PC: real account profile ids, the owner's Windows user
name (and other spellings of it), a machine name, and person-like fixture
names and e-mail addresses. They are now made-up values, on
`chore/b23-test-fixture-hygiene`. Tests and comments only; no behaviour
changes.

- **Profile ids.** Every real-looking id (`profile-` + a base-36 creation time
  + `-` + 6 hex, decoding to a 2026 date) in `src/` and `tests/` is now a
  made-up id of the same shape, such as `profile-abcd1234-0a1b2c`. The ticket
  named one id in four files; the sweep found five more (the account-web
  tests, the profile id path guard test, and a comment in
  `src/main/account-web/sign-in.ts`), each mapped to its own made-up id so
  ids that were different stay different.
- **The user name.** Windows paths, the 8.3 short form, Linux home folders,
  shell prompts and `DOMAIN\user` principals now use `dev` (and `developer`,
  `DEVELO~1`, `DEV_DESKTOP`). The publisher name in `package.json` and the
  signing checks is the real publisher and is unchanged.
- **Person-like names.** Fixture users and addresses are `dev` / `dev@`. In
  the five files that already use `dev` as another user, host or container,
  the name is `ops` instead, so two names stay two names. The README
  scanner's non-example address is `ops@corp.com`.
- **What the tests compare is kept.** A prefix sibling stays a prefix sibling
  (`/home/dev` against `/home/developer` and `/home/devx`, `PC\dev` against
  `PC\devname`), the same account on another machine stays the same account
  name (`DEV_DESKTOP\dev` against `EVILPC\dev`), and two accounts stay two
  (`dev@` against `home@` and `other@`).

Left as they are, on purpose:

- **The 13 WP1 `delete` rows that a `--phase gate0` check calls STALE.** They
  are every `delete` row in the ledger, and their files are gone because the
  retirement landed. A `delete` row has no "resolved" state: at the candidate
  phase a gone path is exactly what it must be, and the gate test
  (`tests/wp1/legacy-codex-gate.test.ts`) raises itself to the candidate phase
  as soon as one `delete` path is gone (`tests/wp1/phase.ts`). So the STALE
  lines only appear when the CLI is asked for gate0 by hand. Removing the
  rows was tried and turns the gate test red (WP1.33: four deleted baseline
  test files lose their only mapping), and it would quietly drop the gate test
  back to gate0. The ledger keeps them; the candidate check is clean.
- **The `system:` field in two machine fixtures.** It is still a required
  field of the machine view on beta; it goes with the beta.23 Machines change.
- **`docs/wp1/evidence/claude-settings-isolation-2026-09-21.md`.** A dated
  evidence record outside `src/` and `tests/`; it still holds a user name in
  a path and a real-looking profile id, for the owner to decide on.
