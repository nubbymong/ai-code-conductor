## 2026-12-20 -- REACH41 PR 3: a start that waits, and a press that only attaches (2.1.3-beta.42, lane REACH41)

PR 2 made a kept tab wait for its machine and attach by itself. PR 3 makes the rest of the story true on screen and at the
start: a tab that cannot reach its machine at its start waits instead of ending, the press on a waiting tab only attaches, the
tab says where it waits in one place that changes in place, and a start that failed before it connected is never a green dot.
ADR-066 has the decision (items 3 and 4 amended).

### What was built (commits on feat/b41-reach-press, after PR 2's tip)

- Start (src/main/remote-helper/session.ts): `attachOnly` on the driver, `attachKept(sid)`, and the guard as the first statement
  of `startHolder`; `refreshAccountFolder` skipped under it; `RemoteDriver.heldBy(sid)` is the one reading of "does the machine still
  hold this saved session, no start behind it". `RemoteHelperPty.prepareOrWait` is the contact gate of a restored tab: it makes
  ONE try (the user's own start), and where the machine does not answer it waits on the owner as a kept tab and only attaches;
  where the machine answers and the session is gone it says Ended (a tab that ran) or Launch not made (one that never ran).
  `noSession()` is the one place that decides which. Leaving during a wait finishes in the same turn with no ssh started.
- The owner's third refusal: a tab the machine's helper turns away three times in a row stops there (per-tab counter in reach.ts);
  a list that succeeded lets go of a machine that needed a Check (`releaseCheck`); `extraAt` cleared.
- The window hears it (new channel `remote:reach`, main to the app's window only, on change only, plus `remote:reachRead` for a window that
  reloads): src/shared/reach-view.ts (`ReachView`, a strict reader, `sameReachView`), src/main/remote-helper/reach-push.ts (a state
  `Checking` is held back at least 1 s so it can be read; it uses the owner's own clock and no timer of its own),
  `reach.machines()` for the machines, `TransportPart.standing` for the tabs (waiting, taken, ended, notMade), and
  src/renderer/stores/reachStore.ts. A tab that is not kept is never in these lists. `waitForReconnect` no longer says `gaveup` for a tab
  that waits on the owner.
- The press (`pty:reconnectHeld`, `pressRemoteTab` in index.ts): the local manager answers first, then the owner. Answers: started
  (the owner is trying now), linked (it is attached), ended, restart (there is no session of this tab to go back to: the window runs the
  tab's own Restart, the user's own start), gone. A tab another connection took: the press sets a one-shot `attachNext` mark, then
  answers restart, and the next start of that tab is attach-only to the SAME holder. The press may ask for a sign-in; an automatic try
  may not.
- The window's side: keptLink.ts and RemoteRestartControl call the door and nothing else; reconnectPart (the status line) keeps its Check
  and Restart only for tabs that are not kept; routeStateToast's Check on a kept tab runs the Check and then the press, never a Restart.
  `stores/reachStore.ts`, `utils/reachToast.ts` (one notice for an outage, its word changing in place, gone when the link is back;
  Ended and Launch not made with Restart; none for a tab another connection took, where the old Disconnected stays).
- The words (shared/machine-reach.ts REACH_WORDS and MACHINE_STATE_WORDS): tab, toast, status line, header, Statuses part and the Services
  card (servicesModel.ts `reach`, `reachStatesOf`: Checking, Unreachable, Needs Check on a machine's card) say one word each.
- The dot (shared/machine-reach.ts `startedNothingAs`): a start that failed at its hold is red where the machine was not reached (name,
  silent, ping, lost, this computer) and a ring where it answered and refused (refused, sign-in, host key, helper); never green. Main says
  so in the flow state (`nothing:true, unreached?:true`, or `clear:true` when a later answer takes it back), TerminalView and `tabLinkStore`
  (`noteNothing`, `clearNothing`) draw it.
- The "again" notice (index.ts `tellStartAgain`) is not sent once that start's link dropped (`HelperPty.everLostLink`), nor for a kept tab.
- Deleted: `recover` in useRestartSession.ts and its test cases (nothing called it); the long exit sentence a kept tab wrote when it was let
  go of ("no longer attached ... another tab took it ..."): its words are now the toast's and the status line's. The two shorter lines stay
  (the machine was removed while the tab waited; the session is over there), because PR 2's tests, the live tests and the e2e legs read them
  and the Ended word shows beside them.
- Tests: reach-start.test.ts 8, reach-press.test.ts 11 (owner's refusal and release), reach-tab.test.ts 13, reach-push.test.ts 13,
  reach-machines.test.ts 6, reach-press-door.test.ts 15 (one test for each way a tab can stand), reach-dot.test.ts 6,
  reach-words.test.tsx 21, services-card-reach-words.test.ts 6, pty-handlers-held-link.test.ts 19, terminalview-start-nothing-dot.test.tsx 17,
  tmux-reattach-tab.test.ts (+1, the "again" notice), remote-starts.test.ts 10 (proofs (a) and (c) of the plan's scope 3.6 added to
  PR 2's proof (b)). Probed by mutants of the altered source: push hold removed, `sameReachView` bypassed, toast dedupe removed, the press
  taken out of routeStateToast, the guard moved off the first line, an unlisted file that restarts a tab, the owner's word ignored on the
  card, the "again" guard taken out: each is red. e2e (CI only, never run on a developer PC): E3b reads the words, E3c ends the holder while the
  machine is out and expects Ended with no holder started by the app.

### Every path that ends in a CLI start, and the press or the app opening that caused it (ADR-009 note)

A CLI is started by a hold (`startHolder` -> `holdExec`, the one caller, with the guard `attachOnly` as its first statement) or by a
Restart that ends the program first. Under `attachOnly` neither can happen. The paths, each started by the user's own act:
1. A new tab opened by the user (a config, the sidebar): the first start of the tab (`startHolder` with no attachOnly).
2. Opening the app with tabs restored: ONE first try per tab (the contact gate). Where the machine answers and holds the session it
   attaches; where it answers and holds none, the tab says Ended or Launch not made and starts nothing; where it does not answer it waits
   and only attaches. (Plan question default: a restored tab's first start may resume its conversation; that is the "Conversation resumed"
   toast of a later PR.)
3. The user's Restart (the status line, the toast's Restart on Ended or Launch not made, the Restart control, a sign-in notice's retry, a
   switch of account, a helper update's own Restart, the sandbox notice): `restartSessionNow`, listed in remote-starts.test.ts with its reason.
4. The press on a waiting tab when the answer is `restart` (no session of this tab to go back to): the window runs the tab's own Restart, so
   the user's own press is what starts it.
5. The helper update's `updated` / `again` words (carries on the start the user made before any try failed).
6. A Restart with `replaceKept` (the user's own Restart of a kept tab): ends the kept session and starts; an attach-only start ignores it.
7. This computer's held terminal that was lost (heldTerminalLost.ts: this computer only; no driver under src/main/remote-helper sets
   `restartsWhenLost`, tested).
Never: the owner's timer, a try, a look, a press on a waiting tab (answers started, linked, ended, restart, gone), `attachNext`, a powerMonitor hook.

What it touches (IPC and preload: one push `remote:reach`, one read `remote:reachRead`, the door `pty:reconnectHeld` widened to five
answers with a strict reader; the remote helper's start path; the window's flow state gained `nothing`/`unreached`/`clear`).
What an attacker should try:
- A tab id the window sends to `pty:reconnectHeld` that is not a tab of this window, or one in the state of another (the answer is read from main's own lists).
- A press that makes a start: a waiting, taken, ended or notMade tab pressed over and over; a taken tab's `attachNext` surviving a close or a
  Restart of another tab (it is per tab, one-shot, and cleared with the transport).
- `remote:reachRead` / `remote:reach` reaching a window that is not the app's (a canvas or a browser page); the strict reader dropping a
  malformed push; a list that names a tab id the window does not have.
- An attach-only start that launches: a hold, a launch or an account-folder refresh under `attachOnly`, a `replaceKept` that is not ignored under it.
- The flow state carrying a machine name, an address or ssh output to the window (it carries only words and a boolean).
- A restored tab on a machine that answers and holds no session starting a program by itself instead of saying Ended or Launch not made.

### User-facing surface sweep

- `src/renderer/changelog.ts` + `CHANGELOG.md`: the beta.42 entry reads as ONE thing: the waiting tab and its words, the press that only attaches,
  Ended and Launch not made, the third refusal, the restored tab, and the dot (red where the machine was not reached, a ring where it answered and refused).
- `src/shared/app-knowledge.ts` (remote-sessions): the paragraph of what a tab says while it waits, the press, Ended, Launch not made, the dot.
  No known-issues entry: nothing here ships with a workaround.
- `src/renderer/tips-library.ts` (the Restart tip) and `docs/USER_GUIDE.md` (the Restart paragraph): the stale line "stays down, the tab says Disconnected"
  now names where it waits and what Reconnect does. Other tips that name the retry or the group are PR 7's sweep.
- Guided tour, Feature Guide cards, README and its screenshots: nothing new to discover (no page, panel or switch); no screenshot shows this surface.
- CI inputs for the finished tip: windows_tests, posix_tests, helper, remote_helper_e2e.
