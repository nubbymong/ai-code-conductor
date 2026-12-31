## 2026-12-31 -- Ready for the evidence record of 2.2.0 (WP1)

- The record of 2.2.0 has a home of its own, `docs/wp1/evidence/2.2.0/`; the eight files beside it stay as the record of 2.1.1. The 17 items of `tests/wp1/traceability.json` that carry records point there and read `planned` until those files are written after the final commit, so the candidate check refuses them until then.
- `tests/wp1/carry-forward.json` (2.1.2 only) is deleted, as ADR-027 says for the next full release. The rule and its tests stay.
- The Test jobs keep vitest's JSON report of each system for 90 days, and `scripts/wp1/skip-ledger.mjs <folder>` tables every skipped, todo and expected-to-fail test by file and name, per system, and those that differ.
- The `codex-conformance` jobs check the system password store with two account folders and two made-up keys on Windows, macOS and Linux (`tests/live/codex-sign-in-file.live.mjs`, `scripts/ci/with-password-store.sh`).
- `update-mac-linux.yml` also takes `build_run`, the number of a release.yml run of this repository: its two packages are installed as a new install, a session of each assistant is started, the app is quit and both are to come back to their conversations. A run by hand works from a branch that has the file.
