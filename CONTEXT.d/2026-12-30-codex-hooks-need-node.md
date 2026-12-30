## 2026-12-30 -- the Codex hooks need Node.js on every system, and the texts say so (#939)

- `scripts/ccc-codex-hook.cmd`, the hook Codex runs on Windows, looks for node on the PATH and ends when there is none; on macOS and Linux Codex runs `node '<script>'`. The reference, the README and the user guide now name the Codex hooks among what needs Node.js, with no system named. A test in `app-knowledge.test.ts` holds the three.

Lines for the 2.2.0-rc.2 entry: none (words only). Tips and Feature Guide: nothing to change.
