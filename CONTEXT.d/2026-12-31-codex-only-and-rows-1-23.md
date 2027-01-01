## 2026-12-31 -- Codex without Claude Code, and rows 1, 21, 23 and 48, on the runners

- New end-to-end file tests/e2e/codex-setup-rows.spec.ts, run by screen-tests.yml
  on Windows, macOS and Linux with the real Codex CLI at the minimum and the
  pinned version: an app with Claude Code switched off and no claude program, a
  Codex that was never asked about, Codex switched off, the last assistant on,
  and a config on this computer's own Codex sign-in asking at each start.
- The starts on that sign-in are presses of the saved config, set to New
  conversation each time. A tab's Restart is not used there: once the app has
  read a newer Codex release (from 30 seconds after its start), Restart
  installs that release before it starts again, which would make the case
  depend on time and on the network.
- codex-rows.spec.ts also reads the footer with two accounts live (row 21): the
  stand-in model sends each account its own limit figures.
- What is judged is pure and unit tested
  (tests/unit/e2e-codex-setup-judges.test.ts); the words looked for are read
  from the app's source at test time.
