## 2026-12-20 -- REACH41 PR 3: a start that waits, and a press that only attaches (2.1.3-beta.42, lane REACH41)

PR 2 made a kept tab wait for its machine and attach by itself. PR 3 makes the rest of the story true on screen and at the
start: a tab that cannot reach its machine at its start waits instead of ending, the press on a waiting tab only attaches, the
tab says where it waits in one place that changes in place, a start that failed before it connected is never a green dot, and the
header of a tab that is already running says how its machine stands. ADR-066 has the decision (items 3 and 4 amended).
A review round followed the build: its fifteen findings are closed in the commits after the first nine (the list is in the PR). A
recheck and a second fix round followed: each of its findings is closed by a red test and its fix, in commits of their own. A third
round closed the last five: a holder that is ending as a linked kept tab attaches again, and a restored tab's look record whose holder
is gone by its first attach, each stand Ended (they used to stand in no list, so the press answered restart); a tab parked alone goes on
at a link that came up or a Check that passed with no press (a test now pins it); and the sentences on which press answers restart were
rewritten from the code. A fourth round closed the third race of that kind (a restored tab's look record whose holder is ending at
its first attach, which answers `not found`: it now stands Ended too), added a partner-terminal test beside each of the three, and took a
retry out of a live paste check (a paste the door answers busy is no longer made again; check 7 pastes once).

### What was built (commits on feat/b41-reach-press, after PR 2's tip)

- Start (src/main/remote-helper/session.ts): `attachOnly` on the driver, `attachKept(sid)`, and the guard as the first statement
  of `startHolder`; `refreshAccountFolder` skipped under it. `machineHolds` (kept.ts) is the one function that says, for a saved
  session, whether its machine still holds it with no start behind it (`held`, `not-held`, `not-reached` with how far ssh got); `attachKept`
  is built on it. `RemoteHelperPty.prepareOrWait` makes the first try of a start, and where the machine does not answer (at any step
  before the launch, an account folder's refresh included) it waits on the owner as a kept tab and only attaches; where the machine
  answers and the session is gone it says Ended (a tab that ran) or Launch not made (one that never ran). `noSession()` decides which.
  Leaving during a wait finishes in the same turn with no ssh started. A start that waited STAYS at a final answer (a refused sign-in,
  a changed host key): the tab reads Needs Check and a press goes on from there; a tab that was never waiting ends as it always did.
  A start that waited, or one that took over a session the machine kept, whose first attach fails for any reason but "the session is
  gone" goes back to the owner and waits (`connect`); a take-over attach that got no answer (its link fell before the holder spoke)
  does the same (helper-pty.ts), instead of ending the tab.
- A restored tab's FIRST start (never a later Restart) asks the owner for ONE look before its own try (`RemoteDriver.firstLook`,
  joined with the looks of the machine's other restored tabs, so ten make one). No memory of it outlives the look; there is no contact
  gate. A machine that does not answer: the tab waits as a kept tab. A machine that answers and lists the session (kept until it is
  ended, its program launched): the tab attaches to it from that look's own record, with no hold exec (`RemoteDriver.listed`, taken
  once by `startHolder` after its attach-only guard; not after a Restart of its CLI), so ten such tabs make one list and ten
  attaches. If no holder runs by that first attach, or its holder answers it `not found` (the record was a few seconds old, and the
  session ended or is ending), the tab stands Ended with the words of a session that is over, and starts nothing. A machine that answers and lists none: the tab starts its program as it did before (the user opened the app with that tab
  saved).
- The owner's third refusal: a tab the machine's helper turns away three times in a row stops there (per-tab counter in reach.ts);
  a list that succeeded lets go of a machine that needed a Check (`releaseCheck`); `extraAt` is cleared with the last wait that is not
  parked. A wait that `stays` (a kept tab, or a start that waited) is not ended by the owner for a final answer or its own failures: at a
  final answer of the machine it is parked with the machine (Needs Check), and a press, a passed Check, a link or a list that answered
  goes on; at its own third failure in a row (the machine answers and lists it) it is parked ALONE: no more tries for it, its
  standing stays waiting, the machine is not marked, and the window reads Needs Check for that tab only (the view's `check` list);
  only a press, a passed Check or a link that came up goes on (a list that answered does not). The owner's cap on the machines it
  keeps an entry for makes room only from machines nothing waits on.
- A program that exits by itself under a linked kept tab shows as on this computer: the tab shows the exit, the window is told
  nothing more of it (no Ended notice, no ring: the standing `exited` is main's alone), and the press answers ended. A session that
  ended while its tab was not linked is Ended, with Restart.
- The window hears it (new channel `remote:reach`, main to the app's window only, on change only, plus `remote:reachRead` for a window that
  reloads): src/shared/reach-view.ts (`ReachView`, a strict reader, `sameReachView`), src/main/remote-helper/reach-push.ts (a state
  `Checking` is held back at least 1 s so it can be read; it uses the owner's own clock and no timer of its own),
  `reach.machines()` for the machines, `TransportPart.standing` for the tabs (waiting, taken, ended, notMade), and
  src/renderer/stores/reachStore.ts. A tab that is not kept is never in these lists. `waitForReconnect` no longer says `gaveup` for a tab
  that waits on the owner.
- The press (`pty:reconnectHeld`, `pressRemoteTab` in index.ts): the local manager answers first, then the owner. Answers: started (the
  owner is trying now; or the attached tab's connection is closed and made again to the SAME holder; or a session another connection took
  is taken back in place), linked (an attached tab whose connection cannot be made again), ended (also for a program that exited while
  its tab was linked), restart (nothing is held to attach to
  and the start started nothing: the window runs the tab's own Restart, the user's own start), gone. A tab another connection took keeps
  its terminal, its link off; the press attaches the same holder again, or ends the tab as Ended when the holder is gone.
- The window's side: keptLink.ts and RemoteRestartControl call the door and nothing else; reconnectPart (the status line) keeps its Check
  and Restart only for tabs that are not kept; routeStateToast's Check on a kept tab runs the Check and then the press, never a Restart.
  `utils/reachToast.ts`: one notice for an outage, its word changing in place, gone when the link is back; a notice the user closed stays
  closed for that outage (back only for Needs Check, Ended, Launch not made, or a new outage); Ended and Launch not made with Restart. A tab
  main lists as taken reads Disconnected from that list (a hover of its own: another connection took the session), with Reconnect.
- The words (shared/machine-reach.ts REACH_WORDS and MACHINE_STATE_WORDS): tab, toast, status line, header, Statuses part and the Services
  card say one word each, as the plan's table has them. The card has no link, so a machine whose tabs are reconnecting reads Checking
  there (the plan's own line); Unreachable and Needs Check are the same on the card as everywhere.
- Statuses (lib/linkRetry.ts, lib/titleStatus.ts): a tab main lists as waiting is on the machine part after 10 s (`waited`, one timeout for
  each tab, gone with its wait), Unreachable and Needs Check at once (and they keep the tab on the part through the Checking of the try that
  follows), never for a single try; Reconnecting, Checking and Unreachable share one live-region key, so the outage is said once and no try
  says it again; Needs Check (and a new outage) is a line of its own, drawn amber. A tab main parked alone reads Needs Check in its notice,
  part and header while its machine is not marked. The tab's machine is found as the part finds it (`tabMachineKey`), never by remoteDid alone.
- The dot, two parts. (1) A start: `startedNothingAs` reads how it ENDED: red where the machine was not reached (name, silent, ping, lost,
  this computer), a ring where it answered and refused (refused, sign-in, host key, helper); never green. A tab that WAITS reads red for as
  long as it waits whatever word the last try had (a port with no listener too: nothing answered and the app is still trying). (2) A tab
  that is already running (stores/tabLinkStore.ts `reachDot`, SessionHeader's machine part and lamp): main's view of the tab and of its
  machine: Reconnecting and Checking amber, Unreachable red, Needs Check amber, taken red, Ended and Launch not made a ring; its lamp and line
  are held back as a link that is off holds them.
- The "again" notice (index.ts `tellStartAgain`) is not sent once that start's link dropped (`HelperPty.everLostLink`), nor for a kept tab.
- Account tabs: a kept tab whose account folder cannot be read or refreshed because the machine did not answer waits too (host-accounts.ts
  carries how far ssh got through `readMachineAccountsReach`, `prepareAccountFolder`); a machine's refusal there ends it as before.
- Deleted: `recover` in useRestartSession.ts and its test cases (nothing called it); the long exit sentence a kept tab wrote when it was let
  go of ("no longer attached ... another tab took it ..."): its words are now the toast's and the status line's. The two shorter lines stay
  (the machine was removed while the tab waited; the session is over there), because PR 2's tests, the live tests and the e2e legs read them
  and the Ended word shows beside them.
- Tests: one file for each part (reach-start, reach-restored, reach-press, reach-stays, reach-taken, reach-tab, reach-push, reach-machines,
  machine-holds, reach-press-door, reach-dot, link-retry-start-words in tests/unit/remote-helper; reach-words, reach-header-dot,
  reach-statuses-news, reach-toast-dismissed, services-card-reach-words, terminalview-start-nothing-dot in tests/unit/renderer;
  remote-starts in tests/unit/architecture, which holds proofs (a) and (c) of the plan's scope 3.6 beside PR 2's proof (b), and now shows
  a planted sender of the window's restart notice is found). Probed by mutants of the altered source, each red: push hold removed,
  `sameReachView` bypassed, toast dedupe removed, the press taken out of routeStateToast, the guard moved off the first line, an unlisted file
  that restarts a tab, the owner's word ignored on the card, the "again" guard taken out. e2e (CI only, never run on a developer PC): E3b reads
  the words, E3c ends the holder while the machine is out and expects Ended with no holder started by the app.

### Every path that ends in a CLI start, and the press or the app opening that caused it (ADR-009 note)

A CLI is started by a hold (`startHolder` -> `holdExec`, the one caller, with the guard `attachOnly` as its first statement) or by a
Restart that ends the program first. Under `attachOnly` neither can happen. `attachOnly` is set for good in one place, `waitToAttach`,
when a start's first try did not reach its machine; the press on a session another connection took makes no start at all: it takes
the session back in place, on the same terminal and holder (`retake`). The paths, each started by the user's own act:
1. A new tab opened by the user (a config, the sidebar): the first start of the tab (`startHolder` with no attachOnly). If its machine does
   not answer it waits and only attaches; when the machine is back with no session of it, it says Launch not made.
2. Opening the app with tabs restored: the first start of each restored tab asks the machine for one shared look. Where the machine answers
   and keeps the session, the tab attaches from that look's record, with no hold exec. Where it answers and keeps NONE, the
   tab starts its program, as every earlier build did (the saved tab is the user's own, and the app was opened by the user). Where it does not
   answer, the tab waits and only attaches: when the machine is back it attaches or says Ended or Launch not made, and starts nothing.
3. The user's Restart (the status line, the toast's Restart on Ended or Launch not made, the Restart control, a sign-in notice's retry, a
   switch of account, a helper update's own Restart, the sandbox notice): `restartSessionNow`, listed in remote-starts.test.ts with its reason.
   With `replaceKept` it ends the kept session first and then starts; an attach-only start ignores it.
4. The press (Reconnect) on a tab, when the door answers `restart` (pressRemoteTab): a kept tab with no live terminal and no standing, so
   nothing the app can attach to. Two cases, each named on its own. The tab's start ended with nothing started on an answer of the
   machine's or the app's own: a tab that stands as Launch not made (the machine answered and lists no session of a tab that never ran),
   or one that stands in no list after its start ended at its first step: the launcher's refusal or a failed hash, a holder of another
   kind or another refusal at the start's first step, a final answer of ssh at a start that had not waited (a refused sign-in, a changed
   host key, a setting of ssh here: the tab ends as it always did). Or the tab's machine was removed by the user while the tab waited,
   whether or not the tab had run (the machine is no longer the app's; the Restart it leads to finds no machine). A kept tab's session that is over stands Ended and the press answers `ended`, whether the machine's look or the
   tab's own attach found it so (no holder runs for it any more, or its holder answers the attach `not found`: the session is ending).
   Three attaches that used to leave the tab in no list stand Ended too, each with a test in reach-stays.test.ts: a holder that is ending
   as a linked tab attaches it again ("a holder that is ending as a linked kept tab attaches it again"); a take-over's first attach (a
   restored tab's look record, or the kept session a start's hold found) whose holder is gone ("a restored tab whose look listed its
   session, and whose holder is gone by its first attach"); and the same first attach answered `not found` ("... and whose holder is
   ending at its first attach"); the hold's way has a test of each ("a start whose hold finds its session kept"). So does a session gone from a machine that answers (reach-press-door.test.ts). A partner terminal of a
   kept config does not wait on the owner and keeps PR 2's way for all three, with a test for each in reach-stays.test.ts. A wait that `stays` is not ended by the owner for any other reason: a final answer parks it with the machine, its own
   third failure in a row parks it alone, the cap on the owner's entries lets go of no machine a tab waits on, and a lost link or an
   unanswered take-over attach sends it back to the owner. The window then runs the tab's own Restart, so the user's own press is what
   starts it, and that Restart is a plain one (no `replaceKept`, which only Restart Claude Code or Codex on its machine sets): where the
   machine still holds the tab's session (its program launched, kept until it is ended) it attaches to it, and it starts a program where
   the machine holds none. A press on a waiting tab (parked or not), an attached tab, a tab another connection took, or a tab whose
   program exited answers started, linked or ended and starts nothing.
5. The helper update's `updated` / `again` words (carries on the start the user made before any try failed). Main's one sender of that notice
   is held to two files by the architecture test.
6. This computer's held terminal that was lost (heldTerminalLost.ts: this computer only; no driver under src/main/remote-helper sets
   `restartsWhenLost`, tested).
Not starts, each with a test: the owner's timer, a try and a look (remote-starts.test.ts), a press on a waiting, parked, attached, taken or
ended tab (reach-press-door, reach-stays, reach-taken), a powerMonitor hook (reach-power.test.ts).

What it touches (the holder driver gained one optional call, `sessionOver`, which marks a tab's session as over and, for a tab not attached yet, stands it Ended with the words of a session that is over; IPC and preload: one push `remote:reach`, one read `remote:reachRead`, the door `pty:reconnectHeld` widened to five
answers with a strict reader; the push's view carries an optional `check` list of tab ids, read strictly (a bad list drops the push);
the remote helper's start path; the window's flow state gained `nothing`/`unreached`/`clear`).
What an attacker should try:
- A tab id the window sends to `pty:reconnectHeld` that is not a tab of this window, or one in the state of another (the answer is read from main's own lists).
- A press that makes a start: a waiting, parked, taken, attached, ended or notMade tab pressed over and over, and in the middle of an End,
  a Restart, a close, a takeover and a machine coming back; the answer `restart` coming for a tab that has a session on the machine.
- `remote:reachRead` / `remote:reach` reaching a window that is not the app's (a canvas or a browser page); the strict reader dropping a
  malformed push; a list that names a tab id the window does not have.
- An attach-only start that launches: a hold, a launch or an account-folder refresh under `attachOnly`, a `replaceKept` that is not ignored under it,
  a start that waited and then reaches the machine through a path that is not `attachKept`.
- A restored tab's first look: many restored tabs on one machine that does not answer, then answers with some of the sessions gone; a restored
  tab closed while the shared look is out; a Restart pressed on a restored tab during the look (it must not be read as the first start).
- The flow state carrying a machine name, an address or ssh output to the window (it carries only words and a boolean).
- A start that waited and then meets a final answer (a refused sign-in, a changed host key) ending the tab, starting a program, or being
  tried again by itself.
- A kept tab whose own attach keeps failing while its machine lists its session (a bridge that exits, an attach that is never answered,
  a link cut mid-attach): it must stay waiting and parked alone, not end, and its press must not answer `restart`.
- A holder that answers a linked tab's attach again with not-found (it is ending) while the machine still lists it, and a take-over's first
  attach (a restored tab's look record, or the kept session a hold found) whose holder is gone or answers not-found: each must stand Ended
  and the press must answer `ended`; try to get `restart`, a hold or a launch out of them, and out of any other refusal of an attach
  (again, or a take-over's first) that is not a session's end. `sessionOver` is the one new call: try to reach it for a tab that does not
  wait on the owner (a partner terminal), or after the tab attached, and make it stand a live session Ended.
- A restored tab's look record that is stale by the time it attaches (the session ended between the look and the attach).

### User-facing surface sweep

- `src/renderer/changelog.ts` + `CHANGELOG.md`: the beta.42 entry reads as ONE thing (PR 2 and PR 3): the waiting tab and its words, Statuses, the press
  that only attaches, Ended and Launch not made, the third refusal, the restored tab, a session another connection took, and the dot (red where
  the machine was not reached, a ring where it answered and refused, and what a running tab reads).
- `src/shared/app-knowledge.ts` (remote-sessions): the paragraph of what a tab says while it waits, the press, Ended, Launch not made, the
  restored tab, the dot. No known-issues entry: nothing here ships with a workaround.
- `src/renderer/tips-library.ts` (the Restart tip) and `docs/USER_GUIDE.md` (the Restart paragraph): the stale line "stays down, the tab says Disconnected"
  now names where it waits and what Reconnect does. Other tips that name the retry or the group are PR 7's sweep.
- Guided tour, Feature Guide cards, README and its screenshots: nothing new to discover (no page, panel or switch); no screenshot shows this surface.
- CI inputs for the finished tip: windows_tests, posix_tests, helper, remote_helper_e2e.
