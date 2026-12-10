## 2026-12-09 -- beta.33 lane S1, one output pipeline (part 1 of the unified session)

Lane S1 of beta.33, on branch refactor/b33-s1-output-pipeline, on top of d1579fffc (the beta.33
aggregate). The planning read (row 6, "Simplification item for beta.33") found 15 places in six
main-process files that each sent a session's terminal output to the window with their own copy of
the same steps, and the copies had drifted apart. This lane puts those steps in one function and
deletes the copies. No batching yet, and nothing a user can see changes: the same bytes, in the
same order, at the same time, on the same channel.

### What changed

- `src/main/session-output.ts`, `emitSessionOutput(win, sessionId, raw, route)`: once per chunk,
  the same for every tab kind: the window-alive check; the still-this-session's-process check
  (`route.current`); the route's own preparation (`route.prepare`: the usual SSH path's sentinel
  strip, the second provider's answered colour queries); the PTY integrity count; the Watchdog's
  feed; the run screen's feed (`route.screen`, the session's provider's `runScreen`, handed in
  through the provider seam, never picked by a provider's name); the send. A feed's throw is the
  feed's own; the chunk still goes.
- The Watchdog's feed is a port: `setSessionOutputWatchdog`, registered by `pty-manager.ts` as it
  loads (pty-manager.ts:6999), beside session-input's ports. The pipeline cannot load the Watchdog's module: that loads
  the config manager and, through it, the PTY manager and Electron, and the remote helper's
  modules send through the pipeline. The first build imported it and two architecture tests went
  red (`tests/unit/main/session-input-ownership.test.ts`, the session input module's closure
  reached the PTY manager; `tests/unit/remote-helper/no-electron-import.test.ts`, the remote
  modules no longer load without Electron). The integrity monitor's module loads nothing, so it is
  read directly.
- The remote helper's deps lose `onOutput` and `watchdog.feed` (the pipeline counts and feeds);
  `watchdog.arm` stays. `ipc/remote-machines-handlers.ts` and `watchdog/remote-helper-tab.ts`
  follow.
- `tests/unit/architecture/one-output-pipeline.test.ts` fails on any naming of the channel under
  `src/main` outside the pipeline (a template literal, a joined string literal, `ptyDataChannel(`,
  `IPC.PTY_DATA`), pins that the pipeline loads only the channel names and the monitor, and that
  the PTY manager registers the feed once at load. Proven red by a probe send appended to
  `src/main/ipc/setup-handlers.ts` (named at its line), then removed.

### The 15 sites (lane base d1579fffc, then now)

| Base | Tab kind | Now |
|---|---|---|
| pty-manager.ts:437 | main's line: a session ended for a failed input or output | pty-manager.ts:439, `MAIN_LINE` |
| pty-manager.ts:2097 | main's line: a launch that failed (writeDeferredSpawnFailureReason) | pty-manager.ts:2099, `MAIN_LINE` |
| pty-manager.ts:5172 | the usual SSH path | pty-manager.ts:5180, `sshOutput` |
| pty-manager.ts:6683 | a local tab: Claude Code, a terminal, a sign-in | pty-manager.ts:6682, `localOutput` |
| providers/claude/lifecycle.ts:192 | a kept Claude Code session taken over | lifecycle.ts:193 |
| the second provider's lifecycle.ts:239 | its kept session taken over | its lifecycle.ts:240 |
| the second provider's local-launch.ts:236 | its local launch | its local-launch.ts:237 |
| remote-helper/index.ts:799 | note: kept or helper-only tab that starts nothing | `noteOutput`, index.ts:1425 |
| remote-helper/index.ts:1039 | a tab through the session helper | index.ts:1033 |
| remote-helper/index.ts:1193 | a terminal tab through the helper | index.ts:1187 |
| remote-helper/index.ts:1432 | note: the usual path refuses the tab | `noteOutput` |
| remote-helper/index.ts:1445 | note: helper-only tab before the deps are in | `noteOutput` |
| remote-helper/index.ts:1494 | note: a sign-in tab that cannot start | `noteOutput` |
| remote-helper/index.ts:1577 | a sign-in tab through the helper | index.ts:1574 |
| ipc/setup-handlers.ts:441 | the setup terminal | setup-handlers.ts:446 |

Not a send but part of the copies: the count the remote deps carried
(ipc/remote-machines-handlers.ts:329) and the remote Watchdog feed (watchdog/remote-helper-tab.ts).

### Drift decisions (each difference, bug or deliberate)

1. Count, two notes (index.ts:1432, 1445) sent uncounted while the two others were: BUG, made
   uniform. Every note stands as its tab's process, so counting it keeps the byte gap honest.
   (1445 runs only with no deps, so it had nothing to count with.)
2. Count, main's own lines (pty-manager.ts:437, 2097): DELIBERATE, kept, option
   `observed: false` (`MAIN_LINE`). The count is of what a process gave (only a live process's
   bytes may take a session off the monitor's ended list, or a line after the end lists it
   again), and the Watchdog decides what to type from the CLI's screen, so it must never read
   main's words.
3. Count, the setup terminal (setup-handlers.ts:441): DELIBERATE, kept, `observed: false`. It is
   not a session: no view reports its count and nothing would ever end its row.
4. Watchdog feed, the remote terminal tab (1193), the remote sign-in tab (1577) and the four
   notes: never fed, while the local terminal and sign-in tabs were (pty-manager.ts:6683). BUG
   (remote = local), made uniform. No effect today: none of those tabs ever arms a Watchdog.
   A note is fed although main's own lines (decision 2) are not, and that is consistent: a note
   (NoticePty) is the tab's whole process, so its bytes are a process's; a main line is written
   beside a process, outside it. For a note the feed is safe because no Watchdog can be armed on
   it: arming happens only at a helper tab's first attach (remote-helper/index.ts:1041, in
   `onRunning`), and a new spawn first stops any Watchdog an earlier process of the session
   left (pty-manager.ts:7192, `cleanupSessionResources` through `killPty`).
5. A feed that throws: only the remote helper tab (1039) caught a Watchdog throw; everywhere else a
   throw lost the chunk (the send came after it), and no site caught a run screen's throw. BUG,
   made uniform: the pipeline catches each feed.
6. Run screen feed: only the second provider's two sites fed it. Made uniform through the seam:
   every tab that runs a provider's CLI feeds its provider's `runScreen` (local Claude Code, the
   take-over, the usual SSH path unless terminal-only, the tab through the helper). The package
   decides what a feed does: Claude Code's reads nothing; a remote run screen is opened as its
   holder's and parses nothing. No change a user sees; the provider-name ratchet did not move.
7. An emptied chunk: the second provider drops a chunk that held only an answered colour query;
   the usual SSH path sends a chunk that held only sentinels, empty. Both DELIBERATE, kept, option
   `dropEmpty` (set by the colour answer; unset for SSH because the renderer stamps a tab's
   activity from every chunk, activeStore, so dropping it would change when an SSH tab reads as
   active).
8. The process check: each caller gives its own (`ptySessions` identity for the PTY manager and
   the take-overs, `!over` for a tab through the helper). None for a note (it speaks once and
   ends), main's lines (main's own) and the setup terminal (none before; its exit has none
   either; adding one would change behaviour, so it is an open point).
9. Order: count, Watchdog, screen, send everywhere. The usual SSH path sent before feeding the
   Watchdog; inside one synchronous handler nothing can see the difference.
10. The window check: writeDeferredSpawnFailureReason returned early on a closed window before
    building its text; the pipeline checks now (the text is pure). The setup terminal's
    null-window check is the pipeline's too.

### The dead parse (src/renderer/components/TerminalView.tsx)

The data handler buffered every chunk of every tab for `scheduleParse`. For an agent session
(`shellOnly` false, fixed for the effect's life: its deps are the session id) that parse wrote
nothing anyone reads: the cost, 5h and 7d writes run only when `terminalTextIsStatusSource`
(true only for a terminal tab, terminal/contextPercent.ts), the attention timer is set only in
its `shellOnly` branch (its clear is then a no-op; the only other readers of the timer clear it,
useActiveTabEffect.ts and the unmount), and `contextBuffer`, `pendingParseData` and `parseTimer`
are the effect's own. Now only a terminal tab's chunks are buffered and parsed. The existing
reading tests (terminalview-context-reading) still hold for both kinds.

Inside the parse, the two guards that the gate made always true: the `shellOnly &&` in front of
the attention timer is gone (it had no rule behind it). `terminalTextIsStatusSource` stays, as
the one named reader of whose text may set cost, 5h and 7d: it is a documented rule (planning
#508) and the cheap defence if the gate is ever widened; its comment says so. The comment above
it is cut down to the terminal-tab case and points to the gate.

### Batching hook (not built here)

When batching lands it goes inside `emitSessionOutput` and nowhere else: step 7 becomes an append
to a per-session queue in this module, flushed on setImmediate for the tab on screen and on a
100-250 ms timer for a hidden one; steps 1-6 stay per chunk (main's readers see each chunk, and the
SSH flow reads the returned chunk at once). Since every send of the channel passes here, main's
lines keep their order in the queue. The queue must be flushed before a send on another
per-session channel the renderer orders against output: the exit, the replay-at-holder-size
notice (its chunk goes alone, the renderer matches it by length), the usual-path and plan-mode
notes, and the SSH flow state.

### beta.33 user-facing surfaces

None. Nothing a user sees changes: no changelog entry (the cut writes it), and nothing for
app-knowledge, the tips, the tour or Feature Guide cards, or the README.

### ADR-009 note for #320 (each security-sensitive touch)

- IPC: the main-to-renderer sends of the terminal output channel moved into one function. The
  channel name (the shared `ptyDataChannel`, the same string), its payload and its target window
  are unchanged; no channel added or removed; no preload or `webPreferences` change.
- PTY (`pty-manager.ts`): no argv change. The usual SSH path's sentinel extraction is the same
  function on the same raw chunk, still run only for the current process and before the send.
- The launch-failure line: its text still passes `refusalSentenceOrMessage` and
  `stripSpoofableText(..., 500)` before it is sent; only the window check moved.
- The remote helper's deps lost two callbacks (less surface).
- No new attack surface found; recorded for the pre-stable round (#320).

### How it was proved

- Each site's tab kind has a test that each chunk reaches the window once, is counted once and is
  fed once (and its run screen once where a CLI runs): local Claude Code, local terminal and the
  second provider's local tab (the colour-replies harness), the usual SSH path and a terminal-only
  SSH tab (ssh-sentinel-chunking), a Claude Code take-over (take-over-output), a tab of each
  provider through the helper (the two route tests), the remote terminal and sign-in tabs, and the
  notes. The replay fixtures (3 ConPTY replays, 32 capture recordings) go through the pipeline
  with the same chunks, order and screen.
- The setup terminal and the two MAIN_LINE sites have a test at the site (setup-terminal-output,
  and two cases in pty-ssh-io-guard for the input/output-failed line and the deferred spawn
  failure's reason): the chunk reaches the window and is neither counted nor fed. Each is red
  when its site loses `observed: false` (an empty route in its place), and red when the setup
  terminal's send is removed.
- Mutants, each red then put back: the notes not counted; the remote terminal tab and the remote
  sign-in tab not fed; a Watchdog throw and a run screen throw losing the chunk; no run screen for
  local Claude Code, the usual SSH path, the take-over and the helper tab; a run screen for a
  terminal-only SSH tab; no Watchdog feed registered; the SSH path dropping an emptied chunk; the
  second provider sending one; no window check; no process check; MAIN_LINE counted; a send
  outside the pipeline; the pipeline loading the Watchdog's module.

### Review round 1 (an independent review, one MINOR and three NITs, all fixed)

- MINOR, no test at the setup terminal or MAIN_LINE sites for `observed: false`: tests added at
  setup-handlers.ts (new file setup-terminal-output.test.ts, 4 cases), and at both pty-manager.ts
  MAIN_LINE sites (pty-ssh-io-guard.test.ts, one existing case extended, one new case). Each is
  red under a mutant at the SITE, not only in the pipeline.
- NIT, TerminalView: the `shellOnly &&` guard and the stale comment are cut (see the dead parse);
  the named rule stays with a note.
- NIT, an inert `feed` in the remote-helper typing test's deps stub: removed (the only one left).
- NIT, the stated reasons for MAIN_LINE and for feeding notes disagreed: decision 4, the
  `observed` comment (session-output.ts) and `noteOutput` (remote-helper/index.ts) now say that a
  note is the tab's whole process while a main line is written beside one, and why the Watchdog
  feed of a note is a no-op.

### Open points

- The setup terminal still has no process check (decision 8).
- `pty-manager.ts` is in the SSH statusline blast radius (its SSH data handler changed); the live
  SSH matrix was not run here (no live hosts or app runs on this PC).
- Host-quarantined test files are left to CI.
