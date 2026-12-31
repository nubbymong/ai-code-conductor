## 2026-12-31 -- The update with sessions open, checked on macOS and Linux (#959)

- `.github/workflows/update-mac-linux.yml` installs a published version on a hosted macOS or Ubuntu runner as a user does, opens Codex and Claude Code sessions against model stand-ins, and lets it update itself by its own button (`tests/e2e/update-mac-linux.spec.ts`). Its judges are in `tests/e2e/helpers/update-unix-judges.ts` and are run by `tests/unit/scripts/update-mac-linux.test.ts`.
- It can be started by hand once the file is on the default branch, with `from` (the old versions; 2.2.0-rc.1 and 2.1.2 unless named) and `channel` (beta or stable). A push to `probe/update-mac-linux` also runs it.
- One known fault (#965) is written as a KNOWN line and does not fail its leg: 2.1.2 on Linux can leave the Claude tab's `claude` process stopped after the old app ends. Only that exact shape is excused.
- Not covered: the Restoring cover; 2.1.2 on the stable channel updating to a final 2.2.0 (none is published yet); old versions other than 2.1.2 and 2.2.0-rc.1 (the seeds were run for these two only); other distributions and processor types.
