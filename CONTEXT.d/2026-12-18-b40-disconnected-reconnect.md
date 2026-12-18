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
| Gave up, session kept | main's "...: Restart attaches to it again, and the Machines page lists it, with End." line, `[Process exited with code -1]`, no toast; both pills, Restart refused | Disconnected toast with Reconnect; link off; Reconnect raised and live, Restart held; main's line "...: Reconnect attaches to it again, and the Machines page lists it, with End." and nothing after it |
| Gave up, holder gone (machine answered) | "Restart starts a new session" line, exit line; Restart refused | same lines (no link lost, `back` not `gaveup`); Restart now starts the tab again |
| Not kept (away or clock) tab | exit line; Restart refused | exit line; Restart now starts the tab again |
| Reconnect while the machine is still down | main said `gaveup`, then "[This tab could not start through the session helper on <host>: <why>. Press Check on the Machines page, then Restart; a session it keeps there is listed on that page, with End.]", then `[Process exited with code 1]`; no toast | Disconnected again, Reconnect live; the same note ending "then Reconnect; a session it keeps there is listed on that page, with End.]" and no exit line |
| Disconnected, its partner terminal restarted | (toast raised on the whole run) the toast went, the tab stayed off | the toast stays; only a restart of the tab's own session, or a press, ends it |
| Tab on this computer held by the helper | already Disconnected | unchanged, but its toast also stays through a partner's restart |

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
- F4 `TerminalView.tsx`: the exit of a tab that is Disconnected from F2 writes no `[Process exited with
  code N]`, whatever N is: -1 after a lost link, 1 after a notice that a Reconnect's start could not start
  (round 2). Main's line is the terminal's only words. An exit with no word before it keeps its line. The
  exit held until the view's own start settles (`settleOwnStart`) is quiet in the same case.
- F5 `lib/remoteProgramRestart.ts`: a far tab whose terminal is not running (`ptyExited` or `neverStarted`)
  has no CLI for main to end, so its Restart is the plain restart keeping its partner, not an ask main must
  refuse. A tab that runs still asks main first.

Round 2 (an independent check of the first fix; each finding verified against the code before acting):

- MAJOR 1, a Reconnect pressed while the machine is still down. Main sends `gaveup` (the new terminal's
  number), then the notice of `RemoteDriver.direct()`, then exit 1: not a second `gaveup` and -1, which the
  first TerminalView test sent. The note said "then Restart", while Restart is held back, and the exit
  line was written. Now the note says "then Reconnect" (`remote-helper/session.ts`), and the exit of the
  terminal that gave up is quiet whatever its code (`keptLinkEndsExit(tabId)` takes no code: the entry
  is set by that terminal's `gaveup` and goes at a press or a word that the link is back, so no other
  exit can meet it). The TerminalView test sends the path as main does; kept-sessions.test.ts pins the
  sentence from main's own writer.
- MINOR 2, a Reconnect whose session is no longer kept starts a new CLI and says nothing. No word in
  `tab-toast-words.ts` fits (the toast words are an approved table, and "Conversation not carried" would be
  false), so none was invented: issue 807. The check named `keptAtStart` in the start's answer as the
  signal; it is this computer's own helper's take-over (`pty-handlers.ts`, `kept-launches.ts`), never
  true for a far tab, so it cannot tell a Reconnect that attached from one that launched. The signal
  needs an attach-only start in main (the same flag a retry by itself would need), which is in 807.
- MINOR 3, Restart on an ended far tab whose session is still kept attaches to the old CLI. The comment in
  `remoteProgramRestart.ts` now says there is a CLI that main cannot reach from the tab. Restart to Update
  installs the update, restarts plainly and no longer says Updated (the plain restart's answer is flagged,
  `restartRun.ts` reads it): the same `keptAtStart` word would never have been true there, and the plain flag
  is the exact condition under which the start may attach. When the start launches (nothing kept) Updated is
  not said either, which errs to silence. Ending the kept CLI and launching it again is issue 806, with the
  pick-a-conversation variant (it attaches instead of opening the list).
- NIT 4: `settleOwnStart` asks `keptLinkEndsExit` too, for an exit held until the start settled.
- NIT 5: the Disconnected toast of a far tab (`keptLink.ts`) and of a tab this computer's helper holds
  (`heldLink.ts`) is raised on the session's run alone (`sessionRunStamp`: created at, session generation),
  and `TabToast` reads a two-part run as held while the tab's whole run begins with it (`runHolds`), so a
  restart of a partner terminal no longer ends it while the tab is still off. Every other notice keeps
  its whole-run stamp. Not changed: `TerminalView.raiseDisconnected` (a terminal lost again within a
  minute, on this computer) still stamps the whole run, so a partner restart ends that toast too while the
  tab's own terminal is still lost. The same one-line change applies there; it is outside what the check
  named, so it is left for the next pass.
- NIT 6: `gaveup` is also said when another connection took the terminal while a retry was open, so such a
  tab also says Disconnected, with the hover "The link to its machine stayed down."; its Reconnect takes the
  session back. Main does not say the two apart and the IPC is not widened for it in beta.40.

Tests, red first (kept-link.test.ts, session-status-strip-kept-reconnect.test.tsx, the new block of
terminalview-held-terminal-lost.test.tsx, the new block of remote-restart-control.test.tsx, and the line in
kept-sessions.test.ts), committed alone; the round-2 tests are one more red commit, each red by assertion on the code
at 6924984bc (the notice text, the exit line of the terminal that gave up and of a held exit, the toast's run of
a far and a held tab, Restart to Update's Updated). Against a no-op stub of keptLink.ts 16 of their tests failed, and
the line and ended-tab Restart tests failed on the old code; all passed after the fix. 26 mutants, one guard each (the kept
predicate and its two halves, the link set, the action, the time, `back`, the link ownership, the earlier
terminal, the partner keep, the second press, a refused Restart, a stale entry, the exit code and the entry
of the quiet exit, the listener, Reconnect live and its look and its hold mark and its press, F4, the
listener's wiring, both F5 flags, the wording): every one turned a test red. Round 2 added 16 more, each
restored (the notice's wording, the exit quiet never, always, or only for -1, settleOwnStart's check, the
kept and the held toast on the whole run, a session run that never holds, one matched by a prefix with no
slash, the dismiss and the drawn comparisons, the plain flag dropped, always set or never set, Updated after
a plain restart): all red.

Not in this fix: retrying by itself after the 8 tries. It would need polling (one ssh a minute for each
machine) or an event nothing fires when the machine itself comes back, and an unattended restart could
launch a CLI if the kept session had ended meanwhile. Doing it safely needs an attach-only start flag in
main, so it is for the owner to decide. Today the title bar's one Reconnect already re-attaches every lost
tab on that machine.

Surfaces: changelog (one line in the 2.1.3-beta.40 entry, widened in round 2 to say the exit line is gone
after a Reconnect that finds the machine down and that Restart to Update says no Updated on an ended tab;
`CHANGELOG.md` regenerated), `app-knowledge.ts`
(the far-tab Reconnect sentence), the tip "Restart to Update" (one sentence). The tour and the Feature Guide
cards name no new page or panel; the README shows no superseded screen. Known issues: none added, nothing
ships with a live workaround.

SSH statusline gate: not touched. The files changed are `remote-helper/session.ts` (two sentences and
comments), `remote-helper/signals.ts` and `session-signals/helper-status.ts` (comments), and renderer files.
None is `pty-manager.ts`, `ssh-shim.ts`, `ui-detection.ts`, `ssh-tmux*.ts`, `ansi-strip.ts` or
`statusline-watcher.ts`, so no live SSH matrix is needed. No IPC, preload, argv, credential, updater or
webPreferences change, so ADR-009's path table is not triggered.
