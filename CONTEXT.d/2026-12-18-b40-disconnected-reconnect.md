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
| Reconnect while the machine is still down | main said `gaveup`, then "[This tab could not start through the session helper on <host>: <why>. Press Check on the Machines page, then Restart; a session it keeps there is listed on that page, with End.]", then `[Process exited with code 1]`; no toast | Disconnected again, Reconnect live; the same note ending "then Reconnect; a session it keeps there is listed on that page, with End.]" and no exit line. A tab tied to an account ends on its account's note instead, which names Reconnect too (it still said Restart when this lane was merged: After the merge check, below) |
| Reconnect, and the machine answers but refuses the start | the generic note said "then Restart" | no link is lost (`back`), so Restart and Reconnect both take a press; a note that names a control says Restart |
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
  is set by that terminal's `gaveup` and goes at a press or a word that the link is back, and holds only in
  the session run it was said in, see Carries below). The TerminalView test sends the path as main does; kept-sessions.test.ts pins the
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
  its whole-run stamp. `TerminalView.raiseDisconnected` (a terminal lost again within a minute, on this
  computer) stamped the whole run too; it is changed in the carries below.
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
cards name no new page or panel; the README shows no superseded screen. Known issues: two, see Carries (Restart to Update on a
far tab that had ended, and the Mac paste notice, which stood already).

Carries (after the lane was merged into the beta.40 aggregate; the independent review's notes, and the owner's
reports 811 and 813):

- NIT 1, a stale quiet exit. `keptLink.ts` kept `{ terminal, ownsLink }` for a tab that gave up, and
  `keptLinkEndsExit` answered "is this tab off at all". A later exit of another run (a Restart that ended
  the tab on its own, a close) met the entry and wrote no line. `KeptOff` now carries the session run the
  loss was said in (`sessionRunStamp`: created at, session generation), and `keptLinkEndsExit` answers
  true only while the tab is still in that run. A partner terminal's restart does not move it, a restart of
  the tab or of its session's view does. Red first (kept-link.test.ts, terminalview-held-terminal-lost.test.tsx).
- NIT 3, `TerminalView.raiseDisconnected` (a terminal lost again within a minute, on this computer): the
  tab's own terminal's Disconnected is said on the session run alone, as `heldLink.ts` and `keptLink.ts`
  say theirs, so a restart of its partner terminal no longer ends it while the tab's terminal is still lost;
  a partner terminal's own is said on the whole run (its own restart ends it). Red first, with the held-reconnect
  test's shape. Main side, the optional test: a link that stays down past every try says `gaveup` once, before
  the note the tab writes and before its exit (kept-sessions.test.ts); the case of a tab restarted while the
  machine is down stays helper-pty-link-retry.test.ts's.
- Issue 806, the release sweep: a known-issues entry in `src/shared/app-knowledge.ts` (pinned in
  app-knowledge.test.ts and disconnected-reconnect-copy.test.ts): Restart to Update on a far tab that had
  ended, while the session helper on its machine still keeps its session, installs the update and then
  attaches to the program still running there, so it keeps the old version and the app does not say Updated;
  press Restart once the tab runs again. The surface sweep: the changelog line stands, the Feature Guide and
  what Ask Conductor knows carry the entry (one source), the tips library has no tip for it (a tip would
  teach the gap), the tour and the Feature Guide cards name no new page, the README shows no superseded screen.
- Issue 811, "Not restarted" never left a far tab that had started again. `lib/restartRun.ts` raised the
  refusal of a far tab's Restart with no time and no run, so only the user's Dismiss ended it. (a) It now
  carries the tab's run (`d.runStamp`), as the Updating and Update failed notices of the same file do, so a
  tab that starts again (its session's view, a partner's restart, the tab itself) takes it; the toast's own end
  of a notice whose run moved on is tab-toast.test.tsx's, with a case for this notice. (b) A Restart that goes
  through resolves RESTART_ORIGIN, with no new run needed (the CLI restarted on its machine); not where an
  update installed first, whose Updating notice (same giver, same run) replaced the refusal already and stays
  until the tab's restart or the Updated word. A refusal resolves nothing, and another giver's notice stays.
  (c) The audit of every notice with no time (`ms: null`) in `src/renderer`, and what ends each:
  - CommandBar, `prompt` (not sent): the run (a restart of the tab), a later send of the same giver, Send
    again, or Dismiss through Copy.
  - CommandBar, `broadcast` (Not delivered, with the text on its Copy line): a newer broadcast of the same
    giver, Send again, or the user's Copy and Dismiss. No run, by design: the text is the user's own, kept to
    be copied, and nothing about the tab makes it untrue.
  - TabToast, the canvas decision notice: main's record read again when it is delivered, or Dismiss.
  - TerminalView, Disconnected of a terminal lost again: its run (session run for the tab's own terminal,
    whole run for a partner terminal), the Reconnect press, or Dismiss.
  - heldLink.ts and keptLink.ts: the session run, the words `up`, `none`, `back`, `retrying`, or a press.
  - routeStateToast.ts, a tab that started nothing (Needs helper, Update ssh and the rest; written
    `ms: started ? LAUNCH_NOTE_MS : null`, so a search for `ms: null` missed it): the tab's whole run, a newer
    start note of the same terminal, or its action's press. Nothing to fix.
  - useSandboxNotice.ts: its effect's cleanup resolves it when the state changes or the tab unmounts; a
    restart clears the state.
  - restartRun.ts, Updating and Update failed: the run, replaced by the same giver; Update failed has Retry,
    Copy and Dismiss.
  - helperUpdate.ts, Update failed: the run, Retry or the resolve of the same giver.
  - helperUpdate.ts, Updating helper: nothing ended it except main's `updated` or `failed` word, and main
    sends neither once a Restart or a close ended the wait (`helper-update.ts`: "if (wait.ended) return"),
    so after a hand Restart in that window it stayed up for good, with no time, no run and no Dismiss. The one
    notice nothing ended: it is now said on the run it was raised in (the session run for a session
    terminal's wait, the whole run for a partner terminal's), the same rule as the notices above. Red first
    (helper-update-view.test.tsx), a changelog clause on the same line.
- Issue 813 (the route itself is beta.42's; beta.41 went out without it): a picture pasted into a tab on a Mac you added is refused, as
  it was, but the refusal has its reason now, the way a Windows tab's old helper does:
  `HOST_CLIPBOARD_MAC` ("the session helper does not paste pictures into a Mac yet") is the tab's
  `notAvailable` when nothing serves it, no socket reason was read and the machine record is Darwin
  (`RemoteHelperPty.pasteNotAvailable`, read by `helper-route.ts` as `tab.notAvailable`). The toast keeps
  its approved words, Image paste not available here, and shows Not on Macs yet under them without a hover
  (`tab-toast-words.ts`, the same rule that gives update helper and restart tab). The reason names no
  socket, no clipboard, no Check or Restart: nothing there helps. A container tab on a Mac host is a Darwin
  record too, so it reads the same; the sentence is true there. Linux (served, and a launch that asks for no
  stand-in), a tab no helper holds and a Windows machine's old helper are unchanged (mac-paste-tab.test.ts,
  windows-paste-tab.test.ts). The known issue already stood in the Feature Guide (copy the picture another way
  and type its path) and in beta.33's warnings; beta.40's warnings carry it now, and the Feature Guide names
  the notice. A change line says the reason.

Surfaces, for the carries: `src/renderer/changelog.ts` (the Not restarted line, widened for Updating helper;
the Mac paste line and warning; `CHANGELOG.md` regenerated), `src/shared/app-knowledge.ts` (the 806 entry; the
Mac paste entry names the notice), no tip, no tour or card change, no README change.

After the merge check (its MAJOR): a kept tab tied to an account still said "then Restart" while Restart was held.

- `RemoteDriver.direct()` returns the account's own note before it reaches the sentence round 2 corrected. With no answer
  from the machine `gaveup` is said, so Restart is held back, and the note said Restart in three texts: the machine's
  accounts could not be read; the account needs attention on this computer (stopped or archived); and this computer's own
  accounts could not be read either.
- One rule now: `RemoteDriver.press(answered)` is Reconnect for a tab its machine keeps whose start got no answer, else
  Restart. `answered` is the value the start's error carries to `HelperPty.fallBack`, which says `back` or `gaveup` with it
  and hands it to `direct(answered)`. The account refusals take the word (`NotePress`) and name none of their own. So a kept
  tab whose machine answered reads Restart in the generic note too, where it read Reconnect; both take a press there.
- Red first (link-retry-start-words.test.ts reads the word and the note together; host-accounts-codex.test.ts, the archived
  account): 5 failed and 43 passed, then 48 passed. A tab that is not kept, and an answered account refusal, read as they did.
  Five mutants (the rule without `answered`, the rule without the keeping, each account note with its own word, `answered` not
  handed on) each turned a test red.

Every text that can reach a kept tab between `gaveup` and its next attach, read in the code. Held means Restart is held back
and Reconnect is the one live control; live means both take a press.

| Text | Names | Why it is right |
|---|---|---|
| The link stayed down, or another connection took the tab (`session.ts` onExit) | Reconnect | `gaveup`: held |
| No helper holds the session any more (the same place) | Restart | the machine answered, `back`: live |
| A start that failed, the generic note (`direct()`) | by `press` | Reconnect while held, Restart once the machine answered |
| The three account notes above | by `press` | the same value, the same rule |
| The other account refusals (not signed in there, another account, another install's folder, an account not held here) | neither | they name their own steps; the machine answered them |
| A route refusal of a kept tab (`route.ts` MARKED_STEP: Check, then Restart; End it on the Machines page; close this tab) | Restart or neither | it is a start that says no link word, and its note ends the tab's re-attaching: live |
| A start refused or not confirmed in the window (a provider that is off, a copy of a running config, a launch not confirmed) | Restart | nothing started, so the link is cleared: live |
| Disconnected, its toast, and the title bar's Unreachable | Reconnect | the live control |
| Update failed, the helper update's toast | neither | its action is Retry; nothing is written in the terminal |
| Not restarted, its hover "Use Restart." | Restart | only for a press on a tab that runs; Disconnected takes its place, as a tab holds one such notice |
| After Adopt: "Restart the tab to start it there" | Restart | follows a refusal the machine answered: live |
| The paste refusals that say "then Restart this tab" (an older helper there) | Restart | only while the tab is attached; a Disconnected tab has no open terminal to paste into |

Not on a kept tab: an anchored tab's "Restart starts it again", a container's notes, a sign-in tab's, the notes of a terminal
this computer's helper lost, and the toasts of `routeStateToast.ts` (a kept tab says its step instead). The plain shell a
failed command leaves ("or Restart it to try again") is the tab's own output while it is attached.

SSH statusline gate: not touched. The files changed are `remote-helper/session.ts` (the sentences and comments of the lane;
for issue 813 the reason `HOST_CLIPBOARD_MAC` and a condition in the `pasteNotAvailable` getter; after the merge check the rule
`press`), `remote-helper/host-accounts.ts` and `session-helper/helper-pty.ts` (that rule's word and value handed on),
`remote-helper/signals.ts` and `session-signals/helper-status.ts` (comments), `src/shared/app-knowledge.ts` (the far-tab
Reconnect sentence, the 806 entry, the Mac paste entry), and renderer files.
None is `pty-manager.ts`, `ssh-shim.ts`, `ui-detection.ts`, `ssh-tmux*.ts`, `ansi-strip.ts` or
`statusline-watcher.ts`, so no live SSH matrix is needed. No IPC, preload, argv, credential or updater change and no
webPreferences change. One file is account-profile code, which ADR-009's path table lists: `remote-helper/host-accounts.ts`
changes only the wording of a note (which account is bound is unchanged), and it is in the scope of the adversarial pass owed
on the aggregate, with `remote-helper/session.ts` and `session-helper/helper-pty.ts`.
