## 2026-12-10 -- beta.34 lane RS: Reconnect on a tab this computer's session helper holds, and an install run that always answers

The recheck of the recheck round on Restart session v2 (tip e28e48766) left
one MINOR and one NIT. Both are fixed here; the deviation that round
recorded is gone (fragments 2026-12-10-b34-restart-session-recheck-fixes.md
and -review-fixes.md now point here).

### Reconnect beside Restart on a tab this computer's session helper holds (MINOR, granted)

The approved mockup v2 (canvas 838cdcb5) draws Reconnect on a tab on this
computer that the session helper holds: shown beside Restart, held back while
the link is up, and the one live control once the link is off (Disconnected,
"The session helper did not answer."). A press makes the link to the held
session again; "the session itself is not touched". The recheck round read it
as "let go of a live program and take it over again"; it is not. Built so:

- main, session-helper/helper-pty.ts: a tab's own terminal on this computer
  (restartsWhenLost, not a partner terminal) says its link on pty:heldLink:
  `up` at each attach, `off` when it waits for a Reconnect, `none` at its
  end, with its own number in this run, so a tab started again never takes
  its earlier terminal's last word.
- When the attach-again budget is spent (REATTACH_TRIES, 3 within a minute),
  such a terminal no longer ends its holder: it keeps it (this process keeps
  it from its away clock, appPid), its link off (waitForReconnect), and says
  `off`. reconnectByHand runs the existing attach again (reconnect) from the
  last byte seen. Never a kill, never a new start.
- The cap, for a press: a press clears the attach-again times, so it gets the
  budget the first drop had. If those tries fail too, the link is off again
  and Reconnect takes another press. No loop: every round needs a press.
- A holder known gone by the press (its endpoint is not there: ENOENT or
  ECONNREFUSED, or it refuses the attach) is lost as at any attach again:
  the tab is told and starts again on its own, at most once a minute
  (aicc_planning#473), as before. A holder that does not answer (a hello
  that never came, a stream that failed for another reason) is not known
  gone: the link is off again, its holder kept, and Reconnect takes another
  press (the recheck round of 2026-12-11, fragment
  2026-12-11-b34-restart-session-held-reconnect-recheck.md).
- Behaviour change, deliberate: before, a tab's own terminal whose
  connection dropped four times in a minute was lost (its holder ended, the
  tab restarted, resuming its conversation). Now its program runs on and the
  tab says Disconnected with Reconnect; the session menu keeps its Restart.
  A partner terminal and a run of the app's own keep the old way.
- While its link is off: a close (or the app's quit) ends the holder over a
  connection of its own (kill, through sendEnd; before, kill ended a holder
  only over a live connection or through a step under way, and there is
  neither then, so the terminal would never have ended). What is typed is
  kept up to the 1 MiB cap the first attach has, and what is typed past it
  is dropped, since the wait lasts until a press.
- "While it is down": an automatic attach again on this computer takes
  milliseconds; nothing is said for it and Reconnect stays held, as the
  mockup's re-attaching holds every control. Only the off state is said. The
  mockup's own script lets Reconnect be pressed while linked; on this
  computer there is no link to make again then, so it is held, as granted.
- main entry: SessionHelperManager.reconnectTab(appPtyId) asks the tab's
  terminals by its id (the best answer of a tab started again while its
  earlier terminal still ends). pty:reconnectHeld takes the tab's id from
  the app's window only and imports the manager at the press, so the PTY
  handlers do not load it (and node-pty) by themselves.
- renderer: utils/heldLink.ts (each tab's last word, the Disconnected toast
  with the mockup's reason on its hover, the press: re-attaching until main's
  next word, Disconnected again on `off` or no answer);
  RemoteRestartControl.tsx HeldReconnect (the remote Reconnect's button,
  word and test id); RestartControl.tsx draws it on a tab on this computer
  main said a link for; SessionStatusStrip.tsx lets the live Reconnect
  through its hold while the link is off; styles.css raises it then;
  TerminalView.tsx listens once for the app.
- Feature Guide (shared/app-knowledge.ts): the status line's Restart line
  names Reconnect on such a tab.

### An install run that always answers (NIT)

The grace fallback ended only the direct child (cmd.exe). execFile answers on
'close', which waits for every output pipe, and npm's node.exe inherits them,
so a taskkill that ended nothing still left program-update:run unanswered and
the tab reading Updating. Now the run answers once (a settled flag): after
the grace kill it answers as timed out with stillRunning, and the step's line
says "Timed out; its programs may still be running" (STEP_MAY_STILL_RUN); the
tab leaves Updating for Update failed, Timed out. The same grace now follows
the plain end on macOS and Linux and with no taskkill. The file's claim, the
inventory's taskkill reason and the recheck fragment say so.

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. Two new IPC channels, in shared/ipc-channels.ts, the preload and the
   renderer's types: pty:heldLink (main to renderer, { sessionId, link,
   terminal }; the preload passes on only that shape, read by
   shared/held-link.ts readHeldLinkWord, other fields dropped) and
   pty:reconnectHeld (renderer to main, invoke: the tab's id alone, text of
   1 to 200 characters, from the app window's main frame only,
   appWindowSender; answers started, linked or gone). It carries no program,
   path, argument or credential, can only attach again a terminal this app
   holds whose link is off, and never ends or starts a process.
2. session-helper/helper-pty.ts: a holder whose connection kept dropping is
   kept instead of ended; the attach again opens the same checked connection
   as before (HolderConnection, its endpoint and hello checks); a close while
   off ends the holder through the existing sendEnd.
3. main/program-update.ts: no new start site and no new argument; the run
   answers after the grace. The inventory's reason says so.

### Proof

Tests, each red without its change: the budget's end keeping the holder and
saying off; the press attaching again from the last byte, typed input
delivered, the holder never ended; a press while linked doing nothing; a
press whose tries fail leaving the link off with a budget of its own; a
close while off ending the holder; a holder gone by the press lost as
before; the typed-input cap while off; a partner terminal and a run keeping
the old way; the manager asking only the tab's own terminal; the handler's
sender and id checks and the channel's shape; the preload's reading; the
renderer: Reconnect shown and held while linked, live when off, a press
calling main and never the kill, a failed reconnect (main's off again, or no
answer) leaving Disconnected with Reconnect live, stale words ignored, the
strip and its style sheet letting the live Reconnect through; the install
run answering after the grace on every path, with its line. 35 mutants, one
change out each: 34 red; the one not red (a second clear of the link at
attach, already cleared by the press) showed dead code, which was removed.
Journal kept with the lane's scratch.

### Open points

- A reload of the app's window (not a user path) forgets which tabs are
  held. A tab whose link is off at that moment shows no Reconnect until it
  says its link again, and nothing attaches it again until a press; its
  Restart and close still work. A catch-up ask at start would close it.
- A holder from before appPid (an older helper still running from before an
  update) may end by its away clock while the link is off; the press then
  finds it gone, and the tab starts again on its own (#473), as before.
- The held direct-start row of the recheck round's fragment still needs its
  own lane.
