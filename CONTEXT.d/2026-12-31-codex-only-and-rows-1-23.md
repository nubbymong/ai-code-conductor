## 2026-12-31 -- Codex without Claude Code, and rows 1, 21, 23 and 48, on the runners

- New end-to-end file tests/e2e/codex-setup-rows.spec.ts, run by screen-tests.yml
  on Windows, macOS and Linux with the real Codex CLI at the minimum and the
  pinned version: an app with Claude Code switched off and no claude program, a
  Codex that was never asked about, Codex switched off, the last assistant on,
  and a config on this computer's own Codex sign-in asking at each start.
- The starts on that sign-in are presses of the saved config (set to New
  conversation each time), Restart on a cancelled tab, and the tab restored
  after a quit and a start. The app reads Codex's newest release 30 seconds
  after its start. Where the Restart warning then names an update, its install
  step fails where no npm stands beside Codex, and the toast's Restart without
  update is taken, as a user would; else the plain Restart. The log says which
  way was taken.
- Before the restored tab is resumed, every Codex program is read until the
  app's own checks are over: one that is no such check is a fault, and so is
  one still running at the press.
- A Codex never asked about is watched for 45 seconds from the app's start:
  the processes read about every second, and a recording wrapper in front of
  the real Codex on the app's PATH that must not be called.
- A Codex given any folder but its account's own is a fault, as is a new Codex
  after a cancelled start, whatever folder it has.
- The tool search is asked twice in one turn (canvas tools, then browser ones),
  and the footer's pills are read for their one Codex group each.
- codex-mode-restart.spec.ts and codex-mode-enable-disable.spec.ts run on
  macOS and Linux too, in the job of the rows.
- codex-rows.spec.ts also reads the footer with two accounts live (row 21): the
  stand-in model sends each account its own limit figures.
- What is judged is pure and unit tested
  (tests/unit/e2e-codex-setup-judges.test.ts); the words looked for are read
  from the app's source at test time.
