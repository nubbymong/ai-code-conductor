## 2026-12-26 -- SET45 PR 5, first pass: a restarted session reads as running, and a take-over keeps what it waits on

Three faults, each with a test that was red before its mend. Nothing of the
update pages (steps 5.1 to 5.9 of the plan): they are the second pass, built
after SET45 PR 4 is in.

Public issue 908, a restarted session read as ended. The order of events:

1. Restart. The window kills the run (pty:kill) and mounts a new view.
2. The new view holds exits, then asks for its start (pty:spawn).
3. Main sends pty:exit for the replaced run while the tab has neither a run nor
   a pending start.
4. That event can reach the window after the answer to pty:spawn (the two
   travel on separate pipes), at a view mounted again after the tab counts as
   started, or at a view still waiting that finds the tab started. Each ended
   the tab: the old "Process exited" line above the new screen, and the tab
   marked exited while its program ran.

tests/unit/renderer/restart-replaced-exit.test.tsx plays each order. The mend:
a view names each start it makes (pty:spawn) and main sends that name back with
the pty:exit that ends it, so a view drops the end of a start a later one has
taken over. A start that came to nothing still ends its tab once, and a new run
that ends before its start is answered is now marked ended (it was not). The
restart walk waits for the idle card after Restart again.

Who sends pty:exit with which mark:

- a run that ends by itself, or a replaced one that ends before the next start
  is asked for: its own start's;
- a replaced run that ends while a start waits or once one runs: no exit;
- a start that came to nothing: its own, on the replaced run's end it was
  handed (a parked end), else on a -1 of its own; refused after a wait while
  the replaced process has still to end, it sends none and names that end;
- a start refused or failed in the answer to pty:spawn itself, with no end
  handed to it: no exit. The replaced run's end keeps its own mark, and the
  window ends the tab by the answer.

That last one had no name at first: the window had been told the start was
started, so a Restart refused after a wait left the tab reading as running.

Public issue 906, a take-over after an app update let go of what the session
waited on. Every spawn opens with a kill of what it replaces, and that walk let
go of the armed waiting mark, the questions and the open calls, also when the
spawn then took over the session the update had kept. Where the start goes on
with that session (kept for the tab's take-over, or on another machine whose
helper keeps it), the kill now leaves them (release table row idleMarks), and
letGoAtNewRun lets go of them once the take-over is decided and before a process
is started, where the start goes on with none. It must be before: a Codex opens
the watch of its run's start as it starts (it is how its question about its
folder, before its first hook, is heard), and letting go after the start took
that watch with it. A take-over that fails after it attached lets go too. A
Restart, a close and a new launch let go as before. No condition names an
assistant; a plain terminal waits on nothing of this kind.

What the remote half covers: a tab on another machine started again with no
kill or exit before it, which is a reload of the window. A Restart, a Reconnect
and an exit have let go of those marks by the time the next start is asked for,
and after an app update this computer holds nothing for such a tab: what it
missed comes from its holder, in the hook events the holder queued.

A Left running card whose saved config now points elsewhere. For a session the
session helper keeps, its dialog named a tmux command that ends nothing there,
and Remove only forgot the card. The dialog's Remove is now the menu's: it ends
the session on the machine it was left on. A card kept under tmux is as it was.

ADR-009: pty:exit now carries, after the exit code, the short mark the same
window put on its own pty:spawn (checked there: 1 to 40 letters, digits and
dots). Main keeps it with that start and sends it back on the tab's own exit
channel. Its one use is that the window ignores the end of a replaced start;
main decides nothing by it, and only main sends pty:exit. A start refused after a
wait may have its mark put on the replaced process's exit, still to come, for
the same window. The other two changes
add no channel and no input. For an attacker to try: a mark outside that shape
(the spawn's schema refuses it), and a mark dressed as a later start's (at most
the window that wrote it misses the end of its own tab).

src/main/pty-manager.ts (on the live SSH matrix's path list): changed are the
start's mark (spawn options, the pending start, the adopted run, the session's
end, the parked and cancelled ends and a refused start's outstanding one), the
exit senders moved to
sessions/exit-notice.ts, the spawn's own kill leaving one release row where the
start goes on with its session, the take-over asked for on its own line before
the branches that start a process, and the call that lets go of the row there.
The SSH branch's own lines, the sentinel parsers and the status line routing did
not change. The line cap came down.

### After the recheck

- A view that held another start's end and then starts the tab itself no longer
  counts it as its own start's (utils/spawnExitHold.ts, begin()).
- The conformance case that reads 900 ms late in a held turn ends the turn after
  45 s, so it and the send no longer wait for each other. Test only.
- The Windows PowerShell row of the machine step judges its four starts by their
  median against the same limit and prints each: one stalled start no longer
  fails it, a cost at every start still does. Test only.

### Lines for the beta.45 entry

- Fixed: a session you restart no longer reads as ended while it is running,
  with the old "Process exited" line above its new screen (#908).
- Fixed: after an app update, a session that finished its turn or asked you
  something while the app was updating still shows that it needs you (#906).
- Fixed: Remove on a Left running card whose saved config now points elsewhere
  ends the session on the machine it was left on, not only the card.

### What the app knows

The paragraph on sessions left running says the same of a retargeted card: for a
session the helper keeps, Remove ends it on the machine it was left on; for one
kept under tmux, Remove only forgets the card and the dialog names the command.

No known-issue entry for 906 or 908: both are mended here.

Tips and README: nothing of theirs is made untrue.

Left for the second pass of PR 5: the update pages (steps 5.1 to 5.9).
