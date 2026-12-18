## 2026-12-18 -- A far tab that lost its link says Disconnected with Reconnect live (beta.40, issue 805)

A remote Claude Code tab, kept on its machine by the session helper, lost its link. The tab showed no toast.
The last lines of its terminal said "Restart attaches to it again" and then `[Process exited with code -1]`,
and the status line drew Reconnect and Restart as two identical grey pills. Reconnect was the press that
worked (it attached to the kept session, the conversation was intact); Restart would have been refused.

Cause (from the code and the installed app's own log, nothing run):

- A far tab's re-attach makes 8 tries over about 95 s (`remote-helper/session.ts` `connect`). When they all
  fail, `HelperPty.reconnect` takes the catch where `handReconnects` is false (it needs
  `driver.restartsWhenLost`, which only this computer's helper sets), so it never reaches
  `waitForReconnect`, the approved Disconnected path. It goes to `lost()`, which says `gaveup` on
  `pty:linkRetry` and ends the terminal with `LOST_EXIT_CODE` (-1). No `pty:heldLink` word is sent for it.
- Main then writes the bracketed line into the terminal (`RemoteHelperPty.onExit`). It said "Restart
  attaches to it again": true before the Restart session v2 design (beta.34), false since, when Restart
  became "end the CLI on the machine" and Reconnect became the re-attach.
- The renderer raised Disconnected only for a terminal lost again within a minute
  (`utils/heldTerminalLost.ts`), so a plain exit with code -1 ended with `markExited(processExitLine(-1))`
  and no toast. No link was set, so every strip control took a press.
- Restart was a dead end there: the exit lets go of the tab's transport (`remote-helper/index.ts`), so
  `restartRemoteProgram` refused with "Not restarted" and a hover that ends "Use Restart".

States of a kept far tab after a loss, before and after:

| State | Before | After |
|---|---|---|
| Retrying (0 to about 95 s) | no toast; both pills work | same |
| Gave up, session kept | main's "Restart attaches" line, exit line, no toast; both pills, Restart refused | Disconnected toast with Reconnect; link off; Reconnect raised and live, Restart held; main's line names Reconnect; no exit line |
| Gave up, holder gone (machine answered) | "Restart starts a new session" line, exit line; Restart refused | same lines (no link lost, `back` not `gaveup`); Restart now starts the tab again |
| Not kept (away or clock) tab | exit line; Restart refused | exit line; Restart now starts the tab again |
| Reconnect while the machine is still down | exit line again | Disconnected again, Reconnect live |
| Tab on this computer held by the helper | already Disconnected | unchanged |

The fix (renderer plus one sentence in main; no IPC, no preload change):

- F1 `remote-helper/session.ts`: the line says "Reconnect attaches to it again"; the comments that named
  Restart as the re-attach (`session.ts`, `signals.ts`, `session-signals/helper-status.ts`) say Reconnect.
- F2 new `src/renderer/utils/keptLink.ts`, modelled on `heldLink.ts`: one listener for the existing
  `pty:linkRetry` (set up by the first TerminalView next to `listenForHeldLinks`). On `gaveup` for a tab
  that draws Reconnect (`isHelperTab`, `remoteVia` helper, not `remoteNotKept`) it sets the tab's link off
  and raises the approved Disconnected toast (`TOAST_WORDS`, error tone, off mark, no time, the reason on
  its hover) with the one action Reconnect. `back` or `retrying` clears it, and the link only if this set
  it (a helper update's off is left alone). A word of an earlier terminal never overrides a later one's.
  `reconnectKeptTab` restarts the tab keeping its partner (today's Reconnect press), once; a Restart the tab
  refuses leaves it Disconnected.
- F3 `RemoteRestartControl.tsx` `RemoteReconnect`: while Disconnected from F2 and the link is still off it is
  the raised live button (`data-held-reconnect="live"`), so the strip's existing hold and `styles.css` rules
  let only it through and hold Restart at .4 with no pointer. Before any word it is the ghost it was.
- F4 `TerminalView.tsx`: the exit (-1) of a tab that is Disconnected from F2 writes no `[Process exited with
  code -1]`; main's line is the terminal's only words. An exit of -1 with no word before it keeps its line.
- F5 `lib/remoteProgramRestart.ts`: a far tab whose terminal is not running (`ptyExited` or `neverStarted`)
  has no CLI for main to end, so its Restart is the plain restart keeping its partner, not an ask main must
  refuse. A tab that runs still asks main first.

Tests, red first (kept-link.test.ts, session-status-strip-kept-reconnect.test.tsx, the new block of
terminalview-held-terminal-lost.test.tsx, the new block of remote-restart-control.test.tsx, and the line in
kept-sessions.test.ts), committed alone. Against a no-op stub of keptLink.ts 16 of their tests failed, and
the line and ended-tab Restart tests failed on the old code; all passed after the fix. 26 mutants, one guard each (the kept
predicate and its two halves, the link set, the action, the time, `back`, the link ownership, the earlier
terminal, the partner keep, the second press, a refused Restart, a stale entry, the exit code and the entry
of the quiet exit, the listener, Reconnect live and its look and its hold mark and its press, F4, the
listener's wiring, both F5 flags, the wording): every one turned a test red.

Not in this fix: retrying by itself after the 8 tries. It would need polling (one ssh a minute for each
machine) or an event nothing fires when the machine itself comes back, and an unattended restart could
launch a CLI if the kept session had ended meanwhile. Doing it safely needs an attach-only start flag in
main, so it is for the owner to decide. Today the title bar's one Reconnect already re-attaches every lost
tab on that machine.

Surfaces: changelog (one line in the 2.1.3-beta.40 entry, `CHANGELOG.md` regenerated), `app-knowledge.ts`
(the far-tab Reconnect sentence), the tip "Restart to Update" (one sentence). The tour and the Feature Guide
cards name no new page or panel; the README shows no superseded screen. Known issues: none added, nothing
ships with a live workaround.

SSH statusline gate: not touched. The files changed are `remote-helper/session.ts` (one sentence and
comments), `remote-helper/signals.ts` and `session-signals/helper-status.ts` (comments), and renderer files.
None is `pty-manager.ts`, `ssh-shim.ts`, `ui-detection.ts`, `ssh-tmux*.ts`, `ansi-strip.ts` or
`statusline-watcher.ts`, so no live SSH matrix is needed. No IPC, preload, argv, credential, updater or
webPreferences change, so ADR-009's path table is not triggered.
