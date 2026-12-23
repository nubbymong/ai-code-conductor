## 2026-12-20 -- REACH41 PR 2: one owner of trying a machine again, and a running tab that waits (2.1.3-beta.42, lane REACH41)

A kept session whose machine is out of reach is now waited for and attached again by itself, by ONE owner for each
machine instead of one retry loop in each tab. This PR builds the owner, puts the kept tab on it, puts every other
kind of tab on it with its own old quick times, and makes the other askers join it. ADR-066 has the decision.

### What was built (commits on feat/b41-reach-owner, oldest first)

- `src/main/remote-helper/reach.ts` (new, with its tests on a fake clock: reach.test.ts, 88 tests; reach-not-kept.test.ts, 17; reach-tab.test.ts, 13;
  reach-asks.test.ts, 17; and reach-property.test.ts, one seeded run of 5000 random steps): one entry for each
  machine, one timer for the app, `createReach(deps)` with `wait`, `leave`, `forget`, `ask`, `stale`, `linked`, `checked`,
  `press`, `suspend`, `resume`, `stop`, `snapshot`, `stateOf`. Schedule counted from the end of each try: the first try is
  the first dropped tab's own attach, then 1, 2, 4, 8, 16, 32, 32 s, then 15 tries a minute apart, then every 5
  minutes while something waits; a `lost` reading grows the 5 minutes to 15. One timer (at most 60 s, or the earliest
  due). A change of the PC's addresses is one extra try, not before 10 s after the last, the schedule not moved. A
  late firing (more than 60 s) is a wake; a suspend aborts the tries in flight, makes no new one as the PC goes to
  sleep and keeps the timer a minute off, and the resume looks at once; the owner's own time is never set back (a clock
  set back counts as no time passed and drops the kept answers), so it makes no loop of looks. Leaving settles at once; the last waiter leaving aborts the look
  in flight (unless an asker shares it) and clears the timer; a late answer settles nobody (a wait that is over, a look marked dead).
  ONE RULE holds all of it, in one place for each half. For a machine at most one look and one attach are open at a time, whatever asked
  for them (a drop, the timer, an asker, a link, a sleep): a tab's first attach and a round for the tabs of a look are one run
  (`attaching`), and a run is never let go of while its attach is open, so a tab that leaves, a Restart or a removed machine end their
  wait at once and the next tab is attached after that attach, never beside it. And a tab that waits always has something coming for
  it (a try open, a look owed, a time on the clock) or its wait is over: `rearm` owes a look at once to a tab with none (a look cut as
  the PC slept, a drop as a run of attaches ended). reach-property.test.ts plays the rule from a fixed seed and checks it after every step.
- Final answers (a refused sign-in, a changed host key, an ssh setting on this PC) mark the machine Needs Check and end
  its waiters (PR 3, the same beta, amends this for a kept tab: its wait is parked, not ended, at a final answer and at its own third
  failure in a row; see 2026-12-20-b41-reach-press.md and ADR-066 item 4); a helper that did not run three times in a row, as the owner's own look found it, does the same.
  A passed Check, a press and a link that came up (a tab a restore brought back makes no press, and its start links) release it. An attach that fails on one tab's own account (its container stopped, its holder's
  endpoint) counts for THAT tab and never for the machine: a kept tab ends alone at its third failure in a row while the machine
  answers (a try that did not reach the machine starts the count again), a tab that is not kept at its 95 s, and the other tabs of the
  machine attach meanwhile, after it. A look that does not list a tab's session settles
  that tab (the session is over there) only when the look began after the tab began waiting and after its last launch or
  attach, else it looks again, at once the first time and 10 s later after that; a look made beside a round of attaches
  answers its asker and settles nobody, so attaches stay one at a time. An End, a Check (passed or failed) and a tab's
  first attach let go of the machine's kept answer, so the list asked for right after is a new look. A tab's link that
  comes up tells the owner (`linked`), so a machine that is out is tried once more and one that needed a Check is let go of.
- `fix(ssh)`: "Received disconnect ... Too many authentication failures" is a refused sign-in (it was read as lost).
- The kept tab (session.ts `waitOnOwner`, helper-pty.ts `ownerSlowed`, index.ts wiring): when its link drops it waits
  on its machine's owner. After the quick tries it says Disconnected once (as for a tab that gave up before; a drop soon after a long outage is
  told like the first one), its writes queue (up to 1 MB: reach-tab.test.ts 'reach-cap'), and the owner's attach says it is back. An over-budget re-attach (3 in a minute) is handed to the
  owner, not to the tab's old give-up.
- Every other tab (plain, partner, container tab and its step, tmux, logind machine) waits on its HOST machine's entry
  with its own budget: an attach of its own at once, then 1, 2, 4, 8, 16, 32, 32 s (95 s in all), then it ends with
  its old exit and words. The machine's list never settles it. `RECONNECT_DELAYS_MS`, `reconnectDelaysMs` and the old
  loop are gone.
- Other askers (index.ts): the start-up list, the Machines page's list and `remoteHelperLiveness` go through the owner's
  `ask` (the look in flight, or an answer less than 10 s old), and are answered by it whatever became of it: a look cut as the PC slept
  reads "not reached", null is only a machine this app does not know, and none of them lists the machine itself while an owner exists; each look tells the machine's session list once; a look
  that listed tells a machine record that only failed to reach it that it answered (`noteLookAnswered`); a passed Check
  tells the owner (`checked`); a removed machine ends the waits on it (`forget`); a user opening a tab at a machine, and
  a helper update's Retry, press the owner (a tab a restore brought back does not).
- main/index.ts: two powerMonitor hooks of the owner's own (suspend, resume), after the freeze record's try, each in
  its own guard; reach-power.test.ts reads the source for the order and the guards.
- tests/unit/architecture/remote-starts.test.ts: every timer under src/main/remote-helper is named with its number; only
  the owner's own clock makes a try; reach.ts names nothing that can hold, launch, start or send a program.
- tests/e2e/remote-app-machine.spec.ts E3b (Linux entry, CI only; it ran once green on linux-x64 in run 50603759278, and the
  arm64 job does not run it): the job's own key sshd is
  stopped under the kept tab and the tab's link cut, the app's log says its quick tries are over, the sshd is started
  again, and the tab is attached with nothing pressed (one banner, the earlier lines still its own).
  `REMOTE_APP_SSHD_DIR` in the Linux job's run step gives it the sshd's folder.

### The measured cost of a night (fake clock, 12 h, two machines that never answer, ten tabs, one kept first try)

Reading: tests/unit/remote-helper/reach.test.ts "a night", run with REACH_NIGHT=1 (and node --expose-gc for the heap).

| | plan's estimate | measured |
|---|---|---|
| tries a machine | about 160 | 159 each (1 first attach, 158 looks) |
| ssh processes | about 320 | 318 |
| at once | at most 2 | 2 |
| timers | one | 1 |
| log lines | about 6 | 6 (not reached, quick tries over, every 5 minutes, for each machine) |
| entries / waiters | 2 / 10 | 2 / 10 |
| heap growth over the night | none asked | 210 KB, the test's own counters included; the owner keeps one answer a machine and nothing a try |

The nine tabs that waited for their machine's result made no attach of their own. With four of the ten tabs not kept,
those four add nothing after their own 95 s (reach.test.ts, the second night). A list of addresses that changes every
3 s for an hour made at most 70 tries.

The numbers were counted again after each fix round (same test, same machines and tabs): they are the same except the heap
(192 KB, then 203 KB, 210 KB now).

### What a try can reach, and why none starts a program without a press (ADR-009 note)

Every path of the owner ends in `listKept` (list mode: it reads, it never writes) or a waiter's `attempt()`, which is
the tab's `connectOnce`: it connects to the holder record the tab already has. Nothing in reach.ts imports or names a
hold, a launch, a start or a send, and the architecture test holds it. The places that start a program are the tab's own
start (opening a tab, Restart, Reconnect while it is still the restart, a helper update's start) and each begins with the
user's own press; none of them is called by the owner, by the powerMonitor hooks, by a timer, or by an ask. The only
doors from the app into the owner are: a tab's wait and leave, a tab's link (`linked`) and its first attach (`stale`), the two presses
(askingOn, retryPressOn: a tab the user opened, a Retry), a Check (`stale`, and `checked` when it passed), an End (`stale`), the two sleep
hooks, a removed machine (`forget`) and the askers (`ask`, which is a look). None starts a program: what they do is move the owner's schedule,
let go of its kept answer, or look.

What an attacker should try (this touches the remote helper's link path, no IPC, no preload, no argument):
- A machine record whose last Check failed for another reason reading as unreachable: `noteLookAnswered` only changes a
  record whose Check failed with `unreachable`, never any other.
- A tab that is not kept being settled by the machine's list, or a kept tab ended by a look that began before it
  waited (the two rules above, tests in reach.test.ts and reach-not-kept.test.ts).
- A late answer settling a closed, removed or left waiter (a wait that is over settles nobody, a dead look, tests in reach.test.ts).
- A sign-in that is refused being tried again by itself and locking the account out: a refused sign-in is final, and the
  attempts that are not final (lost, silent) have a cap or a growing wait; a machine that answered and refused every
  sign-in is never tried again by itself.
- A clock set back or a clock that jumps stretching or collapsing a wait; an address list that changes every few
  seconds multiplying tries (at most one more a minute).
- Another tab's session answering for this one (the list is matched by the tab's own session id).
- A tab that cannot attach for its own reasons stopping a machine for the tabs that can (it counts for that tab only).
- A suspend or a clock that goes back making a try or a loop at the wrong moment (the owner's time never goes back).
- A second attach beside the one that is open: a tab that leaves, a Restart or a removed machine with an attach open, then another
  tab that drops (the run is not let go of while its attach is open); a tab that drops as a run ends and is left with nothing coming
  (the end of a run owes it a look); an asker left to look for itself because the owner's look was cut (it is answered "not reached").
- The guard that a start can only attach arrives in PR 3 (attachOnly); until then the owner relies on `connectOnce`
  being an attach, which the architecture test and reach-tab.test.ts (no hold, no launch on the wire) hold.

### What the tab says meanwhile, and what is left for PR 3 and after

PR 2 alone leaves a kept tab that comes back by itself but reads Disconnected while it waits, with a Reconnect that is
still the restart it was. The changelog claims no more. PR 3 (in the same beta) gives the start that waits and the press
that only attaches; PR 4 the attach-only start for a card, Re-attach and the helper update's wait; PR 5 the cards; PR 6
the address and the ping; PR 7 Left running. Not done here and known: the attach timeout in the re-attach path for a tab
on the owner closes the connection and re-attaches (no unit proves it: the request timeout is real time).

The line a kept tab leaves when it is let go of changed: it now says "(another tab took it, or ssh stopped it: a refused
sign-in, a changed host key or this computer's ssh settings, or its session helper there did not run)", true of every
end it can have except one (it named another tab, a refused sign-in or a helper only). A machine removed while the tab waited has a line of its
own, "[host was removed while this tab waited for it.]": that, and no advice, because there is no Reconnect and no Machines page to list a
session on a machine this app no longer has.

### User-facing surface sweep

- `src/renderer/changelog.ts` + `CHANGELOG.md`: one line, claiming only what PR 2 does.
- `src/shared/app-knowledge.ts`: the remote sessions entry (what the app does when a link drops, and what stops it) and
  the Machines entry (a record that only failed to reach reads reachable again).
- tips library, README, the guided tour and the Feature Guide cards: nothing new to discover (no page, panel or switch);
  a tab that comes back by itself needs no tip. No known-issues entry: nothing here ships with a workaround.
- CI inputs for the finished tip: windows_tests, posix_tests, helper, remote_helper_e2e.
