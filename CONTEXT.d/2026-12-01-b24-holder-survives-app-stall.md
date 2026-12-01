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
  ack) says the holder takes `appPid` in `term.launch` and in `term.attach`.
  The holder reads that process's start stamp at the launch or the attach
  (`pids::running_stamp`: the creation time on Windows, opened for limited
  information and waiting only; the start time on macOS, zombies excluded;
  the start in clock ticks from `/proc/<pid>/stat` on Linux) and pins
  `AppProcess { pid, stamp }` (a `Mutex<Option<_>>`). Each attach taken that
  names a process pins that one instead (`pinned_after_attach`), so a session
  the running app took over after an update or a crash is kept as one it
  launched; an attach naming none leaves the pin. With nobody attached the
  clock looks once a second; the away time counts from the later of the last
  drop and the last look that found that same process (`counted_away`). A
  look that fails, another stamp (a reused id) or no `appPid` is today's
  clock. Remote holders get no `appPid`. Documented in
  docs/remote/helper-protocol.md (sections 10 and 15, and the change list),
  the threat model (3.13) and ADR-030 (protocol change 17). One consequence,
  documented there and in `manager.ts` `endUntilGone`: a pinned holder the
  app cannot reach but that runs on ends only once the app quits, so the
  wait for an agent session's earlier holder gives up after its cap.
- **App, `appPid`.** Every launch and every attach (a tab's, an attach again,
  a take-over, the crash or update keeper) names `process.pid` when the hello
  offers `app` (`manager.ts` `appPidFor`, `HelperPtyDriver.appPid`).
- **App, restart fallback.** A tab's terminal that cannot be attached again
  (the connect fails, the attach is refused, or it was attached again three
  times in a minute) tells the renderer first, unless its tab is ending it
  (a close or a Restart pressed meanwhile): one channel
  `pty:heldTerminalLost` with the terminal's id, heard by one listener
  (`renderer/utils/heldTerminalLost.ts` `listenForLostTerminals`, set up by
  the first terminal view) whether or not a view of that terminal listens.
  It decides at once and starts the tab again through its own Restart
  (`restartSessionNow`, `restartPartnerNow`): a provider's tab with the
  conversation main knows for its own id (`logsdb.getResumeTarget`) as the
  restored tab's `resume`, else its Restart's default. The view reads the
  decision at the exit (`takeLostExit`): quiet, and its spawn tracker kept
  for the Restart's own kill. A partner terminal lost alone starts by its own
  view (`partnerGeneration` in its key; the session's view and scrollback
  stay); a session and partner lost together start with one Restart; a
  partner that runs is left running, and so is its view: the session's own
  view is mounted again alone (`sessionGeneration` in its key,
  `utils/tabViewKeys.ts`; the record changed in place, `remountSession`
  `ownViewOnly`), so the tab keeps its `createdAt` and the tab in front stays
  in front. At most once a minute per terminal; the
  new start shows one note above the terminal (never in it: a new PTY's
  first frame on Windows clears it), and only `resumed` claims a resume.
- **Stall line.** The `[jank]` line of a stall over 5 s also names the last
  IPC call the main process began and when (`main-thread-ops.ts`
  `noteIpcCall`, fed by `ipc-call-tracking.ts`: `ipcMain.handle` wrapped
  once, and each web contents' `ipc-message`/`ipc-message-sync` heard),
  installed at the top of `index.ts`. Names only.
- **Users.** The Feature Guide's Machines section says the survival (taken
  over sessions included, not terminals or sessions a version before
  2.1.3-beta.24 started, which get only the restart), the restart, and the
  partner's own restart. No tip described the two minutes; none changed.
- **Tests.** Rust: `helper/tests/app_process.rs` (outlives its away time
  while its app process runs, ends on time once it is gone, a process that
  cannot be read keeps nothing, the next version's hand-over with and
  without naming its own process), unit tests in `pids.rs`, `serve.rs`
  (`pinned_after_attach` included), `request.rs` (`appPid` on an attach);
  run in CI only (no toolchain on the build PC), and none has a mutant
  proof. The first helper CI run (46650113120) built on all four runners
  and passed every new Rust test there, and went red in an existing test:
  `helper/tests/hooks.rs` compared the hello's capabilities with the nine
  written out by hand. It and `probe_transport.rs`, which held the same
  list, now compare with `HOLDER_CAPS`. The second helper run (46656246466,
  at 567fc5c0) was green on all four runners, with all 22 test binaries
  run, including the nine the first run never reached. TypeScript: the stall
  re-attach, the lost notice, the drop-four-times case and a kill during a
  failing attach again (`session-helper-flow.test.ts`), `appPid` on every
  attach (flow and `session-helper-manager.test.ts`), which terminals tell
  their tab, through each path main builds one by (a new plain tab, one
  taken over after a crash, an agent tab, an update's take-over), and that
  a run of the app's own never does (`session-helper-manager.test.ts`,
  `session-helper-take-over.test.ts`), the restart and both orders of a
  double loss (`held-terminal-lost.test.ts`), the session's own view
  mounted again alone (`held-terminal-lost-tab-views.test.tsx`), the
  preload's id check (`preload-on-channel.test.ts`), the wiring
  (`pty-handlers-held-terminal-lost.test.ts`,
  `terminalview-held-terminal-lost.test.tsx`,
  `ipc-call-tracking-wiring.test.ts`, `partner-terminal-pane.test.tsx`), the
  stall line (`main-thread-ops.test.ts`); each new TypeScript case red under
  its mutant.
- **WP1.** Two new files name Codex, so the ledger has two `added` rows and
  the manifest was rewritten.
