## 2026-12-20 -- a broadcast goes to all, local or remote sessions; the Resume session dialog has Not now and Launch (ASKS41 pull request 1, 2.1.3-beta.42, #819, #820)

**What was asked.** Two requests of the owner, renderer only. #819: a broadcast button and Announce go to all, local or
remote sessions, by a radio switch that can be changed on demand (in Announce, in its own box). #820: the Resume session
dialog had two buttons, Keep this session's account and Launch, that both started the session on the account shown.

**Broadcast side (#819).**
- `src/renderer/lib/commandBroadcast.ts` is the one place that says a session's side: remote when its agent runs on
  another machine (`sessionCapabilities(s).mainRunsOn`, the reading the chooser's machine badge already uses), local
  otherwise. `broadcastTargetsOn`, `broadcastCounts`, `choicesOnSide` and `liveBroadcastPick` take a side; nothing else
  decides local or remote for a broadcast. The press filters the pick again at the moment of sending, so a session that
  changed side or ended in between gets nothing.
- A saved button has an optional `broadcastTo` ("local" or "remote"; absent means all), read only through
  `savedBroadcastSide`, so any other value reads as all. It is written by the button dialog and cleared (written as
  undefined, because the store merges) when the switch goes back to All, when Broadcast is turned off, when the button
  becomes a page button, and when it moves to the Session band. It travels with a Duplicate and the load of a saved
  config; this build has no export or import of buttons, and a config copy does not carry buttons. An older app does
  not know the field: it ignores it and asks All or Choose sessions, as it did.
- The chooser has the switch (All, Local, Remote, each with its count now) above its buttons, opens on the button's saved
  side, changes for this press only, and never writes a button. Its primary button is Send (N) for the side shown;
  Choose sessions lists that side with every session ticked, and a change of side while the list is open keeps what was
  unticked. A side with no session is off; a press that asked for a side with none stays on it with Send off and is
  never widened to All. A row of the list names a machine by the name the user gave it (the address only for a machine
  not added), as the Memory page and the Transcripts button do, in place of the SSH host it showed before.
- The button dialog's More row that read Send to all is named Broadcast; with its switch on, the same segmented control
  stands beside it, without counts. The right-click item is Broadcast..., which opens the chooser on All. The pill on a
  button says all, local or remote.
- Announce's box has the switch above its buttons, with live counts. Send (Type, under Type it only) goes at once to the
  side shown, with no chooser after it; Choose sessions, a quiet button beside it, opens the chooser's list for that
  side, and its Cancel goes back to the box with the text kept. The side starts on All each time the box opens with an
  empty draft, stays where it was left while a draft is kept, and is held in memory only.
- Enter with the focus on a segment of the switch (where a click or an arrow key leaves it) answers the primary button,
  Send (Type) in Announce's box and Send (N) in the chooser, and keeps the browser from pressing the segment again; a
  held key answers once, and Space and the arrow keys still pick the side. In Announce's box only, Enter with Shift, Alt,
  Ctrl or Meta answers nothing (Shift+Enter is the box's new line, so it must not send half a line from a segment, as
  its field does not). The chooser has no text and no new line, and its window-level Enter handler never looked at a
  modifier: there Enter sends with or without one, as it did before this lane, and no test pins it either way.

**Resume dialog (#820).**
- The gate store has a third answer, not now, beside an account and cancelled. Cancelled keeps its meaning for a new tab
  (the tab closes). Not now marks the session in memory only, in the same step as the answer; nothing is written to the
  config or to the saved sessions.
- TerminalView's branch: no spawn, no last-used account saved, the not-started state through the one function that sets
  it (`settleOwnStart` and `markNeverStarted`), the tab saying Not started: not now. The conversation it will resume
  (`resumeUuid`, `resumeCwd`), the saved account and the place are not touched. A view torn down while the dialog was
  open, or no view at all when the answer comes, ends in the same state; a remounted view does not ask twice.
- A plain Restart (and the Start of a not-started tab) takes the mark off and asks the account again, and a second
  Restart before the view it mounts has reached its decision still asks (the store holds the wait, `askAgainIds`,
  until the view reads `consumePredetermined`); Not now itself takes off a chosen-account mark that a Restart set while the
  dialog was still up, so the next Restart asks too; a Restart that
  names the account (Switch account) has chosen it and does not ask; a Recover carries on with the account it has.
- The dialog for a reopened session has Not now and Launch whatever the state of its account (its own, removed,
  switched off, none saved). Escape is Not now from any control, except while the account menu is open (the menu closes
  first), and a held key answers one session, not the ones waiting behind it. With several sessions resuming, Not now on
  one goes on to the next one's dialog; a key held down answers one dialog (Escape on the dialog, Enter on the account
  control). A new session's dialog is as it was.
- A cancel of a restored session (nothing in the dialog sends one) is answered Not now by the store, so cancelled means
  only a new tab's Cancel and a restored session is never closed or started by it.
- The tab is saved with its conversation, account and place and with no not-now field, so the next start of the app
  restores it and asks again under the ask mode.

**Words.** The changelog has the two lines under 2.1.3-beta.42 (the plan named beta.41, which had shipped). The Feature
Guide text (broadcasts, Announce, the resume question), the four tips (Shift+click, the right-click item, Selected
configs, Announce), the training steps, README and the user guide
say the side and Not now; the What's New row for the right-click item says Broadcast. No surface gained a sentence; the visible words are All, Local, Remote, Send, Choose sessions,
Not now, Launch.

**Tests.** A1 side and targets, 33 new cases in `command-broadcast.test.ts` (14 on which side a session is on, 12 on a
button's saved side, 7 on what the press reaches), the store's saved field, the chooser, the button dialog, Announce, the gate
store, TerminalView's branch, the dialog's buttons and Escape, Restart asking again, and the next start; the copy is
pinned in `asks41-release-copy.test.ts`. Mutants run by hand: the side read inverted, the fallback to All on an empty
side, the filter at the press dropped, the side ignored in Announce, Not now spawning, Escape starting the session, and a
Restart that keeps or loses the mark.

**Left.** Nothing of this lane. Not looked at by eye in the running app (the lane runs no app): the switch's contrast and
focus ring in the light theme.
