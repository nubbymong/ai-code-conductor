# ADR-066: One owner tries a machine again, and a try the app makes by itself can only attach

- Status: Accepted (2.1.3-beta.42, lane REACH41, PR 2; amended by PR 3: items 3 and 4 and the last consequence below; by PR 4 and PR 5: the two amendments at the end)
- Date: 2026-12-20
- Related: CONTEXT.d/2026-12-20-b41-reach-owner.md (what was built, the measured cost, what is left);
  CONTEXT.d/2026-12-20-b41-reach-press.md (PR 3: the start that waits and the press that only attaches);
  CONTEXT.d/2026-12-21-b41-reach-cards.md (PR 5: the left-running cards join the owner);
  CONTEXT.d/2026-12-19-b41-reach-words.md (the reading of how far a connection got, PR 1);
  src/main/remote-helper/reach.ts; ADR-009 (the adversarial pass, asked for the remote helper's link path).

## Context

A tab on another machine whose link dropped used to try again by itself for about 95 seconds (seven waits, 1 to
32 seconds), and then ended. Every tab did this on its own. Ten tabs on one machine that had gone to sleep made
ten tries at once, each opening its own ssh; and a machine that was back after 96 seconds was never found, so a
session that still ran there was left, and the user had to find it and press something on each tab.

What the lane wants is the opposite: a kept session whose machine is out of reach is waited for, however long
that takes, and attached again when the machine answers. That is a promise about every tab and every machine,
kept for hours, with nobody looking, and it has two dangers. It can cost too much (every tab trying every few
seconds, all night), and it can do too much (a try that reaches the machine at the wrong moment starts a program
there, or attaches a tab to something it was not).

## Decision

1. **One owner for each machine, not one timer for each tab.** `src/main/remote-helper/reach.ts` keeps one
   entry for each machine and one timer for the whole app. A tab whose link dropped does not retry; it registers a
   waiter with its own attempt and waits. The first try is the first dropped tab's own attach. After it the
   owner looks at the machine (the helper's list mode, one ssh) and, when the machine answers, attaches each
   waiter by that waiter's own attempt, one at a time, the tab in front first. This is the rule of the owner, held
   in one place for each half: for a machine at most one look and one attach are open at a time, whatever asked for them
   (a first attach and a round for the tabs of a look are one run, which is not let go of while its attach is open, so a
   tab that leaves, a Restart or a removed machine end their wait at once and the next tab is attached after that
   attach, not beside it); and a tab that waits always has a try open, a look owed or a time on the clock, or its wait is
   over (`rearm` owes a look at once to one that has none).
2. **The schedule counts from the end of each try:** seven quick tries after 1, 2, 4, 8, 16, 32 and 32
   seconds, then 15 tries a minute apart, then every 5 minutes while anything waits. A machine whose connection
   ended for a reason ssh did not name (`lost`) has its 5 minutes grow to 15. Every kind of try has a
   cap or a growing wait. A change of this computer's addresses, a link that came up elsewhere, or a Check that
   passed adds one try (not before 10 seconds after the last); a wake of the PC starts the quick tries again.
3. **A try the owner makes can only look and attach.** It calls two things on a machine: the look the app
   plugged in (list mode, which only reads) and a waiter's own attempt, which for a tab is `connectOnce`, the
   attach to the holder the tab already has. The owner has no way to hold, launch, start or send a program,
   and a test (tests/unit/architecture/remote-starts.test.ts) holds that: every timer under src/main/remote-helper
   is named, only the owner's own clock makes a try, and reach.ts names nothing that can start. A tab whose
   session is not listed on a machine that answers is ended as it always was (the session is over there), but only
   by a look that began after the tab began waiting and after its last launch or attach; an older look looks again.
   PR 3 puts the same rule in the start itself: a start made with `attachOnly` (set in one place, `waitToAttach`, when a start's first try
   did not reach its machine; the press on a session another connection took makes no start, it takes the session back in place on the
   same terminal and holder) takes its place at the head of `startHolder`, which is the one caller of the exec that holds a
   session, and there it attaches to the session the machine keeps (`machineHolds`, one function that says whether a machine still holds a
   saved session with no start behind it) or says Ended (Launch not made for a tab that never ran): it never holds, launches, refreshes the
   account folder or ends anything. The first start of a tab the user opens, restores or restarts is the user's own and may start a program
   as before: a restored tab asks its machine for one look shared with the machine's other restored tabs, attaches from that look's own
   record where the session is kept (no hold exec), and starts its program where the machine answers and keeps none (as every earlier build
   did); a restored tab whose machine does not answer
   waits and only attaches. Only a start or a Restart the user made themselves can start a program, and an architecture test names every
   caller of a tab's Restart with one of three reasons (a press; it carries on the start the user made before any try failed; this computer
   only).
4. **A machine that answered and said no is not tried again by itself.** A refused sign-in, a changed host key,
   and a setting of ssh on this computer are final: the machine is marked Needs Check and no try is made by itself. A
   wait of a tab that is not kept, or of a start that has not waited, ends with the answer; a kept tab's wait, and a start that waited, STAY
   parked on the screen, reading Needs Check, and a press (or a passed Check, a link, a list that answered) goes on from there. A
   helper that did not run three times in a row are the same; a link that came up (a tab's start) lets a machine go
   as a passed Check does. An attach that fails on one tab's own account is that tab's alone, and the machine is never marked for it: a tab
   that is not kept ends when its own quick tries are spent (about 95 seconds). A kept tab (a wait that `stays`) is not ended there: at its
   third failure in a row it is parked ALONE: no more tries for it, its standing stays waiting (the tab is still the session's, which the
   machine may still list), and the window reads Needs Check for that tab only (the view's `check` list of tab ids). A press (it resets
   the tab's count), a passed Check or a link that came up lets it be tried again, with no press needed for the last two; a list that
   answered does not (tests in reach.test.ts and reach-stays.test.ts).
   PR 3 (the third refusal in a row): the count is the tab's own, whatever the machine's list answered between (a look that lists resets
   the machine's own count, never the tab's), so one tab the helper refuses cannot be retried for a night while a list of the machine
   keeps answering. And a list that succeeded lets go of a machine that needed a Check: the Check was asked of a machine that has since
   answered.
   What ends a wait that `stays`: the tab leaving (closed, restarted), a machine the user removed, and the machine's own word that the
   session is gone (Ended for a tab that ran, Launch not made for one that never did). The cap on the owner's entries makes room from
   machines nothing waits on, and a start that waited (or took a kept session over) whose attach fails for any other reason, or gets no
   answer, goes back to the owner.
   What the press answers. `started`, `linked` and `ended` start nothing. `restart` (the window then runs the tab's own Restart, the
   user's own start) is for a kept tab with no live terminal and no standing, so nothing the app can attach to. Two cases, each named on
   its own. The tab's start ended with nothing started on an answer of the machine's or the app's own: a tab that stands as Launch not
   made, or one that stands in no list after its start ended at its first step (the launcher's refusal or a failed hash, a holder of
   another kind or another refusal at the start's first step, a final answer of ssh at a start that had not waited). Or the tab's machine
   was removed by the user while the tab waited, whether or not the tab had run: it stands in no list, no machine is left to attach to,
   and nothing starts from the press (the Restart it leads to finds no machine). A kept tab's session that is over stands Ended and the
   press answers `ended`, whether the look or the tab's own attach found it so: no holder runs for it any more, or its holder answers the
   attach `not found` (the session is ending). Three attaches that used to leave the tab in no list now say it, each with a test in
   reach-stays.test.ts: a holder that is ending as a linked tab attaches it again ("a holder that is ending as a linked kept tab attaches
   it again"); a take-over's first attach (a restored tab's look record, or the kept session a start's hold found) whose holder is gone
   ("a restored tab whose look listed its session, and whose holder is gone by its first attach"); and the same first attach answered
   `not found` ("... and whose holder is ending at its first attach"); the hold's way has a test of each ("a start whose hold finds its
   session kept"). A partner terminal of a kept config does not wait on the owner and
   keeps PR 2's way for all three (no Ended, no words of a session that is over), with a test for each in the same file. The Restart a press runs is a plain one (no `replaceKept`: only Restart Claude Code or Codex on its machine sets it), so
   where the machine still holds the tab's session (its program launched, kept until it is ended) that Restart attaches to it, and it
   starts a program where the machine holds none.
5. **A tab that is not kept does what it did.** A plain or partner terminal, a container tab and its step, a tab
   under tmux and a machine whose logind ends the user's processes keep their 95 seconds and their words, count
   their own failed tries, and are never settled by the machine's list. They join their host machine's
   entry, so ten of them on one dead machine make one try at a time, and their giving up is told once to the Services
   card as before.
6. **Everyone who asks about a machine joins the same look:** the start-up list, the Machines page's list and
   the update notice's question take the look in flight, or an answer less than 10 seconds old, so an
   asker never adds an ssh while the owner's is out (a look made beside a round of attaches answers its asker and
   settles nobody, so the attaches stay one at a time). An End, a Check and a tab's first attach let go of the kept
   answer. A look that listed tells the machine's record that only failed to reach it that it answered. An asker is
   answered by the look it joined whatever became of it (one cut as the PC sleeps reads "not reached"), and null means
   only that the machine is not known: no asker makes an ssh of its own while an owner exists.

## Consequences

- A kept tab comes back by itself when its machine does, to the same program, with nothing pressed. Until the
  next part of the lane (PR 3) the tab reads Disconnected while it waits, and its Reconnect is still the restart
  it was. PR 3 gives the start that waits and the press that only attaches; Disconnected is then for a session another connection took.
- The cost is bounded and was measured on a fake clock for a night: 12 hours, two machines that never answer, ten
  tabs: 159 tries a machine (318 ssh in all), never more than two at once, one timer, six log lines, two entries.
  The plan's estimate was about 320 and six. The fragment has the numbers.
- A machine that never comes back is tried about 160 times a night and costs a log line three times; a tab on it
  waits for good, and ending it (End, closing the tab, removing the machine) stops the waiting at once.
- The owner depends on a tab's `connectOnce` attaching and never starting. That holds today because a try
  passes through the holder record the tab already has; PR 3 adds the guard in the start path itself (a start
  that can only attach), and the architecture test then holds both ends.
- The owner's own time never goes back (a clock set back counts as no time passed), a suspend makes no new try and the
  resume looks at once, and a tab's link that comes up tells the owner (`linked`): these keep the count above true.
- A kept tab is no longer let go of with a long sentence: its words are the toast's and the status line's (PR 3). A machine removed while the
  tab waited has a line of its own that says that and gives no advice.
- A look that is final for one tab (its session is gone) ends only that tab. A late answer settles nobody: every
  wait that is over settles nobody (an attach that returns after it is closed), a look that was left is marked dead, and a
  removed machine keeps an empty entry while its open attach runs and loses it at the next sweep after that attach has ended.
- What PR 2 alone did not do, and PR 3 does in the same beta: the tab says where it waits (Reconnecting, Checking, Unreachable, Needs Check,
  Ended, Launch not made), in one notice that changes in place, and the machine's card says the same; a start that cannot reach its machine
  waits instead of ending; the press on a waiting tab is a door that only attaches (`pty:reconnectHeld`, answers started, linked, ended,
  restart, gone). A start that failed before it connected gives a red dot where the machine was not reached and a ring where it answered
  and refused, never green; a tab that waits reads red for as long as it waits, and a tab already running reads main's view of it and of its
  machine (amber while it reconnects or checks, red unreachable, amber Needs Check, red taken, a ring Ended). The title bar's Statuses slides
  out for a waiting tab after 10 seconds, at once for Unreachable and Needs Check, never for a single try; its live region says an outage
  once. A program that exits by itself under a linked tab shows as on this computer (no Ended notice, no ring; the press answers ended).

## Amendment (2.1.3-beta.42, PR 4): the start that can only attach begins at the first step

PR 3 made a start attach-only from its first wait on. PR 4 lets the window ask for it from the first step, and gives the helper update the same
rule, so no automatic try, and no start the user did not watch, can launch a program.

- **The spawn flag `attachOnly`** (pty:spawn): a strict `true`, accepted by the door's schema only with ssh and the helper's kept mark, and refused with a
  Terminal only tab or a sign-in. The door hands main the raw options, so main takes it again only on a route of a tab its machine keeps (a
  holder that runs until it is ended, on the machine itself, not a container, not a step, not under tmux, not a partner terminal); any other route
  starts nothing and says why (Launch not made for a tab with no kept mark). Who sets it: a press on a card in Remote Resumable and Re-attach for a helper session (the window's one-shot mark, spent
  by the tab's spawn, never kept for a later start).
- **The helper update waits on the owner.** A tab that has run there (its kept mark, the same route rule; a new tab with no mark keeps the failure and
  its Retry, because the door takes the flag only with the mark) whose update did not REACH its machine does not say Helper
  update failed with Retry: it waits as a kept tab does (`ReachWaiter.byAnswer`: settled by ANY answer of the machine, a list or a helper that does
  not run, never by what the list holds, since the update is what mends a helper that does not run), the machine is updated once when it answers (one Check and
  install; each waiting tab's update after it, `updateHelperOnce` in its turn, finds this build's helper there), and the notice says `updated` with `attachOnly`: the window's start that follows only attaches. The first
  round (the machine reached at once) is the user's own start and carries none, unless the spawn was itself attach-only. An update the machine
  answered and failed keeps Retry. A tab that is not kept keeps the failure and its Retry. The strict reader takes `attachOnly` only as `true` on `updated`.
- **Conversation resumed** is one flow-state push of its own (`resumed: true`), at the first attach of a kept tab's start that launched on its
  conversation, never in the catch-up answer.
- **PR 5 (below) did what was left here:** the cards join the owner; the window's own ping, liveness and gone-session code goes.

## Amendment (2.1.3-beta.42, PR 5): a left-running card is one more wait of the owner, and Ended stays

A card (a session the app left running on a machine's helper) used to be looked after by the window: its own ping on a timer, its own verify at
open, at focus and at a click, a probe of each restored tab, and a prune of any card the machine did not list. That was a second owner of the same
question, with its own clock, and it made a card disappear when a machine restarted.

- **A card is a wait of the machine's one owner**, a `lookOnly` kept wait: the owner's look (list mode) settles it, Ready where the machine lists the
  session and Ended where a look that began after the wait and after the session's last launch does not. It has nothing to attach, so it never causes
  a try of its own beyond the look, is never told the quick tries are over and never counts for the Services card, and a final answer parks it with
  its machine (Needs Check) instead of ending it. Ten cards of one machine are the tries of one, and a card leaving (removed, opened, its machine
  removed) ends its wait in the same turn.
- **Main reads the cards from its own saved state**, never from a request: one function (`noteSavedCards`) called where each save already feeds the
  session helper and at the first load, 200 cards at most, each by session id and the device id of its machine, looked up in main's own records of
  machines the user added. Nothing the window sends names a machine, an address or a command.
- **Ended stays until Remove.** A later list that names the session does not bring the card back; only the card leaving the list ends it. A press on
  an Ended card is the user's own start on the card's conversation (reconnect, the kept mark, not attach-only: the one start of a card that may launch),
  the same start the Restart of an Ended tab makes, so it says Conversation resumed where that press says it and nowhere else.
- **The window asks nothing of any machine.** The two doors that reached the network at the window's word (a list read over ssh, a ping with a knock on
  the SSH port) are deleted from the channel list, the preload, the types and main; the press door (`pty:reconnectHeld`) takes a tab id or a card id,
  and main answers `gone` to an id it did not hand out. A window that comes to the front is main's own event: it looks once at each machine whose
  cards were last answered 5 minutes ago or more, and at nothing where no card waits.
- **The view gains the cards** (`cards: { ready, ended }`, by card id, on change only, strictly read), and a card has its own state word (Resumable,
  Checking, Unreachable, Needs Check, Ended) worked out from that view and nothing else.
- **A card joins the one look, and Ready is as of the machine's last look, whoever made it.** A card that joins takes Ready from an answer under 10 seconds
  old that lists its session and is otherwise owed a look no sooner than 10 seconds after the machine's last (a press on it still looks now), so a window
  that saves in a loop makes no look for each save. A list from any asker (the Machines page, the start-up list, the update notice) that no longer holds a
  Ready card's session makes the card Ended at once. A press on a card that does not wait itself waits it again and presses its machine, so a machine a tab
  keeps out, or at Needs Check, is tried now.

## Amendment (2.1.3-beta.42, PR 6): where a try stops, one ping, and this computer's address

The owner says how far its last try got, and asks two more things of the world, each once and never on a timer: ONE echo to the machine's host, after an outage's first silent try and
after this computer's network changes while it is out (a silent try whose echo came back reads Ping only; a later timed try does not undo it), and ONE read of this computer's address towards the machine at
the same two moments (a UDP socket connected to it, which sends nothing). Both are hooks the owner is given (it may not import the ping or the socket: it is held to its own folder), and the remote helper has them only as deps (`reachPing`, `reachAddress`) that the app's own wiring gives, so nothing that plugs the remote helper in without them, a unit test among it, can start a process or resolve a name. Both are cut
with the outage (or a sleep, a removed machine, the app quitting), and an answer that comes late settles nothing.

- **One reader of the ping, IPv4 and names only.** An answer counts only with a reply's TTL, by each system's measured text. IPv6 is not pinged: Windows prints a reply with no TTL and macOS's ping takes no
  IPv6 host, so an answer could not be told from a router's refusal. One rule on every system, so a machine reached by IPv6 reads No answer where an IPv4 one could read Ping only.
- **The remembered address is a hint, kept in this computer's record only.** `seenFrom` is written after a success and only when it differs (IPv6 by its first 64 bits), read strictly, kept by a
  Check, and never in the shared resources folder. Address changed shows only while the machine is out as silent, refused or ping, an address is remembered and this one differs; it says nothing
  of why, and its hover words a firewall rule on the machine as POSSIBLE.
- **The addresses reach the app's own window and nothing else.** The view gains `changed: { was, now }`, strictly read; no log line carries an address, and no address is sent to any machine.
- **A press on a card is never deferred.** A card that already waits waits again with the press, so the 10 seconds that follow a look never hold the user's own press.
