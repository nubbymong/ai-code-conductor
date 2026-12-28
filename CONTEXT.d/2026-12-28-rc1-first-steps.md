## 2026-12-28 -- 2.2.0-rc.1, first steps: the update check from 2.1.3-beta.44, and which machines a remote session runs on

- The update check starts from the published 2.1.3-beta.44 too (`scripts/perf/builds.json`). Its old version now gets that version's own marks of a finished setup: the shared seed writes only today's, so the old version opened on What's new and the check stopped before the update.
- With that, the update from 2.1.3-beta.44 to the published 2.2.0-beta.1 ran on GitHub's Windows machine for the npm and the .exe build of Codex (run 52186236419): four sessions kept and gone on, no fault.
- README, Requirements: one row says which machines a remote session can run on. It is what `src/main/remote-helper/manifest.ts` has a row for, and `docs/USER_GUIDE.md` says for Windows.
- Read once with a release build: a Codex session file of 32 MiB is read whole in 0.8 s (Linux), 1.0 s (Windows) and 1.1 to 1.4 s (Mac), five times each (run 52186365215). It stays as it is.
