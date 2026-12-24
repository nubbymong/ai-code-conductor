## 2026-12-24 -- b43: the Resume sessions window (#825, the last part of the waiting work)

### What changed

- The corner card that asked about saved sessions at a start is gone, with its
  count pill, its refresh and the second read behind it. A window stands in its
  place: the Close dialog's twin, one chip for each saved session with its
  assistant's mark, its name, its machine and a tick.
- A choice of some is possible. The ticked sessions come back through the same
  restore run as the whole set. Each one left out goes by its own rule: a
  session its machine keeps stands under Left running, any other stays in the
  history, a session main held for it is closed. Don't open is the same
  function with none ticked.
- The window asks which saved sessions each machine still holds
  (`session:offerStanding`, no argument). Main takes the ids and the machines
  from its own saved file, looks once at each machine, joins the look the start
  makes anyway, and answers only held, ended or no-answer.
- Keep running and the Closing cover: a tick alone says kept, and no chip or
  row is lit. The chip, row, tray and capsule are shared (SessionChips.tsx).
  A session on this computer is named This computer.

### Decisions

- Checking and Unreachable are still words, as drawn. The window never waits
  for a machine; an unreachable one is marked No answer on the Restoring cover
  and is not asked again by the run.
- A machine is asked once per run of the app. Only one that was not reached is
  asked again, and not within a minute.
- A session that ended on its machine and is left out gets no Left running
  entry: there is nothing left to attach to.
- Close all while the window is still unanswered keeps the offered sessions in
  the saved file.
- Keys: after a crash a live terminal can be under the window. The window takes
  the focus when it is drawn, the app behind it is inert, the app's shortcuts
  are off, and a key held down from before presses nothing.

### For the changelog

When the app opens again, a Resume sessions window lists your saved sessions
with their machines. Untick any you do not want; nothing is ended or deleted.

### Security note (ADR-009: yes, deferred to the round before stable)

One new read and its preload entry. To attack: a window that asks for ids or
machines that were not offered; an answer that says more than the three words;
the read used to make ssh calls over and over.

### Left for later

The kept sessions' ids for the Keep running dialog, in place of its counts,
are a later change; the counts and ids are as they were.
