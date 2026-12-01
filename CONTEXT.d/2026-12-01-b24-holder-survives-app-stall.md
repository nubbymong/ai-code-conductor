## 2026-12-01 -- a held session outlives a stalled app, and a lost one starts again (2.1.3-beta.24)

aicc_planning#473. The owner's app (2.1.3-beta.21) wrote nothing to its log
for seven minutes; every local holder dropped its silent connection after
60 s and then ended on its 120 s away clock, so the re-attach found no pipe
and every held tab exited with -1. The owner: "Yes they should have resumed
not crashed."

- **Cause, confirmed.** `helper/src/serve.rs` `due_to_end` counts a clock
  holder's away time from the last connection only; nothing told it the app
  process was still alive. The app's re-attach after a drop
  (`helper-pty.ts` reconnect) already works while the holder is there.
- **Helper.** A new hello capability `app` (offered last, never needed in an
  ack) says the holder takes `appPid` in `term.launch`. The holder reads that
  process's start stamp at the launch (`pids::running_stamp`: the creation
  time on Windows, opened for limited information and waiting only; the
  start time on macOS, zombies excluded; the start in clock ticks from
  `/proc/<pid>/stat` on Linux) and pins `AppProcess { pid, stamp }`. With
  nobody attached the clock looks once a second; the away time counts from
  the later of the last drop and the last look that found that same process
  (`counted_away`). A look that fails, another stamp (a reused id) or no
  `appPid` is today's clock. Remote holders get no `appPid`.
  Documented in docs/remote/helper-protocol.md (sections 10 and 15, and the
  change list).
- **App.** Every local launch names `process.pid` when the hello offers
  `app` (manager.ts `launchAppPid`). A holder gone at an attach again (the
  connect fails, or the attach is refused) tells the tab first
  (`pty:heldTerminalLost:<id>`, only for tabs: `restartsWhenLost`); the
  tab's exit then starts it again through its own Restart
  (`renderer/utils/heldTerminalLost.ts`; `restartSessionNow` and
  `restartPartnerNow` were lifted out of the hook unchanged). A provider's
  tab gets the conversation main knows it was on by its own id
  (`logsdb.getResumeTarget`, the durable record the restore uses) as the
  restored tab's `resume`; with none, its own Restart's default. At most once
  a minute per tab, never killing a partner that still runs, and one line in
  the new view.
- **Stall line.** The `[jank]` line of a stall over 5 s also names the last
  IPC call the main process began and when (`main-thread-ops.ts`
  `noteIpcCall`, fed by `ipc-call-tracking.ts`: `ipcMain.handle` wrapped
  once, and each web contents' `ipc-message`/`ipc-message-sync` heard). Names
  only.
- **Users.** The Feature Guide's Machines section says both the survival and
  the restart, for plain terminals and for Claude Code and Codex sessions. No
  tip described the two minutes; none changed.
- **Tests.** Rust: `helper/tests/app_process.rs` (outlives its away time
  while its app process runs, ends on time once it is gone, a process that
  cannot be read keeps nothing, the next version's hand-over), unit tests in
  `pids.rs`, `serve.rs`, `request.rs`; run in CI only (no toolchain on the
  build PC). TypeScript: the stall re-attach and the lost notice
  (`session-helper-flow.test.ts`), the `appPid` gate
  (`session-helper-manager.test.ts`), the restart
  (`held-terminal-lost.test.ts`), the stall line
  (`main-thread-ops.test.ts`); each new case red under its mutant.
- **WP1.** Two new files name Codex, so the ledger has two `added` rows and
  the manifest was rewritten.
