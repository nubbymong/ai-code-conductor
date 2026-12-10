## 2026-12-10 -- beta.34 lane FT, freeze tracking and the stall fixes

The owner approved freeze tracking for 2.1.3-beta.34 ("Yes ok" to the plan) together with the fix
for the 01:27 stall. Lane FT (branch feat/b34-freeze-tracking, on 73433be9d) builds it, one commit
per item, each with tests that were red before the change and are green after it.

### What a stall now says

- The jank line names what ran DURING the stall: the operations in flight (each covering at
  least half of it), else the slowest that overlapped it, never the first IPC call handled after
  it. A stall over 5 s also names the last IPC call begun before it.
- Timed on the main thread: the synchronous part of every IPC handler (invoke and send), every
  program start (one timedStart for every child_process call, the shell line's first word for
  exec), each sync file call of 50 ms or more and each JSON parse or stringify of 50 ms or
  more or of a million characters or more (any of them logged over 500 ms). The global timing is installed as the first import of index.ts
  (main-thread-timing-install.ts); a call keeps its own result, error and promisified form.
- Betas only, never in a test: a worker thread watches a beat the main thread moves every 250 ms
  and, once it has been still for 2 s, captures the main thread's stack through an inspector
  session to the main thread (pause, read the frames, resume at once), once per stall, at most
  ten an hour, a pause not seen in 30 s given up, and every path ends resumed, disabled and
  disconnected. A frame is its function and its script's base name and line. Verified in plain
  Node 24 (a JS hold and a native hold, Atomics.wait); not yet in an Electron 45 build.
- The window: Electron's unresponsive / responsive make a span, and the page sums its long tasks
  per minute (a PerformanceObserver; never per task) for main to read back, bounded at 1.5 s.
- One JSON line per freeze (2 s or more, and each window span) in freezes.jsonl beside app.log,
  same 10 MB bound and .1/.2/.3 rotation, written with fs.promises, at most 8 KB a line. On
  Windows with PoolWatch installed, PoolWatch's samples and findings for the same minutes are
  added, read only (the tail of each file, figures and kinds; a finding's title and details
  never). Where PoolWatch keeps no day samples (Detailed recording off), a record says
  detailed: false.
- Betas: Services, Advanced lists today's freezes; a freeze of 5 s or more is said once in the
  active tab's own toast, "Froze N s", with Copy report. The list rides the diagnostics
  snapshot's existing get and push (DiagnosticsSnapshot.freezes): no IPC channel was added.
  Stable records and shows nothing.
- scripts/perf counts each run's freezes from the staged app's freezes.jsonl and report.cjs
  prints them in the clean-up table.

### The stall fixes

- session:save flushes session-state.json off the main thread (atomicWriteFileDurable): written
  and fsynced on the threadpool, renamed in on the main thread only if nothing changed the file
  since it began (a generation every write, set-aside and clear bumps), and answered only once
  in place. The exit flush, the move of a tab's conversation and the clear stay synchronous.
- The remote machines file writes, flushes and renames off the main thread, one write at a time
  in order, a read answering the newest still on its way; rename and forget wait for theirs.
- CONFIG is hardened off the main thread ahead of an update's install (awaited, at most 4 s,
  before anything is let go of or killed) and when a close is requested (unwaited), so the last
  writes find it proven and start no icacls on the main thread.
- The token-usage scanner was dead (the dashboard imported, never rendered; the API never
  called) and is deleted with its three usage: channels, the preload API, its type, the store
  and the dashboard; git grep finds none of its names beyond the tests pinning it gone.

### For the ADR-009 pass before stable (planning #320)

Betas skip the adversarial pass; these touches are listed for the one round before stable:

- IPC: every ipcMain.handle and every send listener is wrapped for timing (ipc-call-tracking.ts);
  what a handler does and returns is unchanged. Three channels are REMOVED (usage:session,
  usage:total, usage:history) with the preload's usage API. No channel is added.
- Global wrappers of child_process (spawn, exec, execFile, fork and the sync forms), of the sync
  fs calls and of JSON.parse/stringify in the main process (main-thread-timing.ts): timing
  only, arguments and results untouched; a shell line is named by its first word.
- An inspector session to the main thread from a worker (freeze-watchdog-worker.cjs), betas
  only, never in a test, never left paused.
- webContents.executeJavaScript from main into the app's own window, a fixed expression with two
  numbers, its answer reduced to three checked figures (window-watch.ts).
- The credential-folder hardening (account-profiles.ts hardenDirsAheadOfExit) is started from
  the update install (update-handlers.ts) and the close request; the same off-thread sequence
  and memo as before, nothing new written.
- A read-only read of C:/ProgramData/PoolWatch (poolwatch-read.ts).
- node-pty's own start is not timed: pty-manager.ts is in the SSH statusline blast radius and is
  not this lane's.
