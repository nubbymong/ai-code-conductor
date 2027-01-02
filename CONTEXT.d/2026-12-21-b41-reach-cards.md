## 2026-12-21 -- REACH41 PR 5: the left-running cards join the owner, and Ended stays (2.1.3-beta.42, lane REACH41)

A left-running card (a session the app left running on a machine's helper, shown in the Remote Resumable section) used to be looked
after by the window: it pinged each card's host on a 90 second timer, verified the cards at open, at focus and at a click, probed each
restored tab's machine for a gone session, and PRUNED a card whose session the machine did not list. PR 5 makes a card one more wait of
the machine's one owner of the tries (reach.ts, ADR-066), so a card reads what main says and nothing else, and a card whose session
ended stays on screen as Ended until the user presses it or removes it (#815). ADR-066 has the decision (an amendment note at its end).

### What was built (commits on feat/b41-reach-cards, after PR 4's merge in the aggregate)

- Main reads the cards (src/main/remote-helper/reach-cards.ts `readCards`, cards-note.ts `noteSavedCards`): one function, called where the
  save already feeds the session helper and the record of sessions (session-helper/app-wiring.ts `noteSessionHelperTabs`, the place
  session-accounts.ts reads the same list) and at the first load of the saved state (main/index.ts wraps the app's load once, after the
  records wrap it, with `noteCardsOnLoad`, so the session:load handler is untouched). A card is a helper card (mux `helper`) with a session id
  of the app's own form and a device id of the machine's own form; at most 200 are read, a malformed one, a duplicate, one that is no helper
  card and one that is an open tab in the same state are skipped. A card names its machine by device id only, looked up in main's own
  records (`machineAdded`): nothing the window sends is an address to connect to, and a card of a machine the app has not added has no wait
  and no state.
- A card is a wait of the owner (`ReachWaiter.lookOnly`, reach.ts): kept, settled by the machine's list (a listed, attachable session: Ready;
  an answer that does not list it, from a look that began after the wait and after the session's last launch: Ended), with nothing to
  attach, no first try of its own, never told the quick tries are over and never counted for the Services card (those belong to a tab that
  had a link). It STAYS at a final answer: the machine reads Needs Check and a press goes on. Ten cards of one machine are the tries of one.
  Removed from the list, opened as a tab or its machine removed: its wait ends in the same turn, and the last wait leaving aborts the try and
  clears the timer. A card that joins takes Ready from an answer of the machine under 10 seconds old that lists its session (never Ended from
  an old one: only a look that began after the wait says that), else it is owed a look no sooner than 10 seconds after the machine's last
  look, one in flight or cut included (reach.ts `wait`, `Entry.lastLookAt`): a save that takes a card away and puts it back a hundred times in
  10 seconds makes at most two looks of the machine, never two at once. A press on a card still looks now (`wait`'s `pressed`).
- Ended stays Ended: a later list that names the session does not bring the card back; only Remove (or the press, which consumes the card)
  ends it. The record is main's, in memory; after a restart the card is looked at again and reads Ended again. A list from any asker (the
  Machines page, the start-up list, the update notice's question) that no longer holds a Ready card's session, or holds it with nothing
  launched or an away clock, makes the card Ended at once (reach-cards.ts `looked`, handed what the list held by the owner's `reached` hook),
  so Ready is as of the last look of the machine, whoever made it, and the amber counters follow.
- The view the window hears (shared/reach-view.ts, channel remote:reach) gains `cards: { ready, ended }` by card id, sent on change only, with
  a strict reader that takes the part or refuses the view. A view with no cards part reads as it always did.
- A window that comes to the front looks at the cards by main's own event (cards-note.ts `lookWhenFront`, handed the main window where it
  is made; the window sends nothing and there is no channel): each machine whose cards are Ready or not yet answered and was last answered 5
  minutes ago or more is looked at once; nothing where no card waits, and nothing for an Ended card or a machine the owner is trying
  already. It replaces the window's verifyOnWindowFocus.
- A card carries its conversation (src/main/session-resume-enrich.ts `carryTargetsToCards`): at the one save door main gives each helper card
  `resumeUuid` and `resumeCwd` (the tab of its id in this save, else the tab of that id in the state saved before, else the card's own), by the
  same checks as a tab's (a conversation id and a folder). Two optional fields on DetachedRemote; the window keeps them only on a helper card
  and only as a conversation id with a folder (detachedRemotesStore `withCleanResume`). An older build reads a newer file unchanged.
- The card by its state (src/renderer/utils/cardState.ts, components/sidebar/RemoteResumableSection.tsx): Resumable (the session was there at the
  last look, or no look has answered yet), Checking (a try is open or the quick tries run: a card has no link, so Reconnecting reads Checking),
  Unreachable, Needs Check, Ended. A card of a session kept under tmux (a 2.1.2 file, an early beta, one with no mux) has no state word and opens
  exactly as before, pinned by a test from a 2.1.2 file and one from a beta.31 file. The hover of a card whose machine is out says how far the last
  try got in the words of REACH_WORDS (No answer, Name not found, SSH refused, Ping only); the pill stays one word. The hover and the accessible name say
  "checking with" the host and "Click to check again": no inside word, and none of the words the mockup still decides (Try now is PR 7's). The card keeps no
  table of the machine words: Checking, Unreachable and Needs Check are the title bar's (lib/linkRetry.ts MACHINE_STATE_WORDS), Ended is the tab's
  (lib/tab-toast-words.ts TOAST_WORDS), and Resumable is the card's own until PR 7 names the group.
- The press, by state: Resumable opens the attach-only start (PR 4); Checking, Unreachable and Needs Check ask main to try the machine now through
  the press door (PTY_RECONNECT_HELD, which takes a tab id or a card id; main resolves a card id from its own saved state and answers `gone` to
  any id it did not hand out) and open no tab; Ended is the user's own start on the card's conversation: reconnect, the kept mark, the conversation,
  NOT attach-only (`mayLaunch`, the one new option of the launch hook, spent only by that press). A press on a card that does not wait itself (Ready,
  or not answered yet) waits it again and presses its machine, so a machine that a tab keeps out, or at Needs Check, is tried now as for a card that waits. It is the same start the Restart of an Ended tab
  makes, so it says Conversation resumed exactly where that press says it (main's one flow-state push at the first attach of a start that launched
  on the conversation, PR 4) and nowhere else: the card code never says it. The dead-session dialog and Start new are gone; the deleted-config and
  retargeted dialogs stay, and so does Remove's End, on an Ended card as on any other: a holder the machine lists with nothing launched in it, or with an away clock, reads
  Ended and is still there, and an End of a session that is gone ends nothing.
- The other readers read main's view: the amber counters (ConfigRow, the start page) count Ready cards; the account lists (useAccountSessions,
  useSwitchList) leave out Ended cards; Sidebar listens for the view. DELETED, with their tests: stores/hostReachability.ts, stores/livenessStore.ts
  (with probeGoneSessions), utils/detachedRemotesLiveness.ts, components/ReattachGoneToast.tsx; sshRemoteReattachGone and its three readers; pingHosts
  and the probe with their wiring in session-persistence.ts and App.tsx; the two doors ssh:checkDetachedLive and ssh:pingHost from the channel list,
  the preload, both type files and main (pty-handlers.ts, with what only they used); pingHost and the port-22 half of host-ping.ts. The six tests that
  go whole: host-ping-scheduler, detached-liveness-store, detached-remotes-liveness, ssh-ping-host-scope, check-detached-live-destination,
  check-detached-live-helper. remoteHelperLiveness STAYS (the update notice asks it, update-handlers.ts).
- Words and surfaces: the changelog line and CHANGELOG.md; the remote-sessions entry and the troubleshooting entry of app-knowledge.ts (the 90 second
  ping, "re-checks itself", the session that has ended and Start new); the tip for the section; the README paragraph; docs/USER_GUIDE.md (a bullet for
  the section). No tour or Feature Guide card change: no card said anything this changes. PR 7 renames the group and sweeps the rest of the words.
- Tests: reach-cards (the owner with cards: ten cards one try, Ready and Ended, final answers, removal, the press, the window coming to the front, the
  look-only waiter, a card joining the one look, what any list says of a Ready card), reach-cards-door (the same through the real owner on a fake clock the deps
  give it, and what main refuses), card-words-one-table (no table of the machine words in the card), reach-cards-note (the one reading function and its
  wrapper), reach-cards-view (the part the window hears and its strict reader), reach-cards-wiring (the call sites), reach-cards-doors-gone (each deleted
  door gone from the channel list, preload, types and main, and each deleted file gone), session-resume-enrich-cards, detached-remotes-resume,
  remote-resumable-cards (the card by its state and each press). The tests of the sixteen files the plan names follow the deletions; the cases of the
  gone-session probe at restore are already the start's own (conversation-resumed, PR 4).
- Remote-parity ledger (tests/wp1/remote-parity.json) and the legacy ledger follow the deleted places; the spawn-site inventory drops the ping.

### What moved since the plan

The plan was read at beta.40; the places were found again by name. `verifyOnWindowFocus` lived in stores/livenessStore.ts and was called from the cards'
section, so it goes with that store and the section keeps no focus handler; the press door already took a tab id (PR 3) and now also a card id, in the same handler; `host-ping.ts` keeps
only its argv boundary (`isValidPingHost`, `pingBinary`, `buildPingArgs`) for PR 6, which brings the reader and the one ping after a failed try; the
plan's `session:load` hunk is a wrapper in main/index.ts instead, so the handler is not edited. A machine that only cards wait on does not slide the
title bar's Statuses out (that part is worked out from tabs); the card itself and the owner's view carry its state.

### ADR-009 note

Touches (file and function): the channel list (src/shared/ipc-channels.ts: SSH_CHECK_DETACHED_LIVE and SSH_PING_HOST removed); the preload (src/preload/
index.ts, the ssh namespace: checkDetachedLive and pingHost removed; the pty namespace's onRemoteReach and readRemoteReach, whose strict reader
shared/reach-view.ts `readReachView` now takes the cards part) and its types (renderer/types/electron.d.ts); main's door registration
(src/main/ipc/pty-handlers.ts `registerPtyHandlers`: the two handlers and savedSshPingHosts, pingInFlightByHost, recordedDestinationMoved and their
schemas deleted; the PTY_RECONNECT_HELD handler now reaches a card); src/main/remote-helper/index.ts (`pressRemoteTab`'s card branch, `retryPressFor`,
`setRemoteHelperDeps` where the cards are made, the owner's `reached` hook); cards-note.ts (`noteSavedCards`, `noteCardsOnLoad`, `pressCard`,
`lookWhenFront`) and reach-cards.ts (`readCards`, `createReachCards`: `set`, `press`, `refresh`); reach.ts (the look-only waiter: `settleRound`, the
first-try branch of `wait`, `sayQuickEnded`); main/index.ts (the load wrapper, `createWindow`'s focus hook); session-helper/app-wiring.ts
(`noteSessionHelperTabs`, which every save of the session state reaches); session-resume-enrich.ts (`carryTargetsToCards`, `previousTabTargets`);
host-ping.ts (no process or socket is started there any more); the window's launch hook (`mayLaunch`) and the card's press (`activateCard`,
`continueEnded`). Also, found by the review of this PR: shared/reach-view.ts `readReachView` and main's reach-push.ts `work` (the cards part of the view, built from
main's own cards and read strictly); reach.ts `wait`'s look-only branch, its `pressed` option, `Entry.lastLookAt` and `holderAttachable`; reach-cards.ts `looked`
and `press`; the registry's readers of what a card carries, renderer/stores/detachedRemotesStore.ts `withCleanResume` and renderer/utils/detachedRemotes.ts
`buildDetachedRemote` (a card now carries its tab's conversation into the saved file, as a conversation id and a folder only); and `RemoteHelperDeps.reachClock`
(a clock a test gives the owner; nothing in the app sets it).

What an attacker should try: pty:reconnectHeld with a tab id of another machine, a card id main did not read, the owner's own waiter form of a
card's id (`card:` and the id), a card id of a machine that was removed, of a tmux card or of a card that is open as a tab, an id of 201 characters or
not a string; the deleted channels invoked by name (no handler may answer, and the preload must not expose them); a saved state with thousands of cards,
device ids of machines the app has not added, ids with odd characters, duplicates and cards that name an open tab's id (at most 200 are read, none
dials an address, and an id main did not read is `gone`); a window that sends saves in a loop, or takes a card away and puts it back (the owner's one look at a
time and its 10 second rule must hold for a new card as for an asker, and `readCards` must stay cheap); a list from any asker that makes a Ready card Ended (it must
come from the machine's own answer only, never from a window's word); retries or presses used to lock an account; a card whose
`resumeUuid` or `resumeCwd` is forged in the saved state (main's spawn door must check them again as it does a tab's); the Ended press made attach-only or
the Resumable press made to launch (`mayLaunch` is spent by the one press and never kept for a later start); a card Ended by a look that began before the
wait or before the session's launch (the owner's rule must hold for a card as for a tab); a list that names another card's session. The pass itself is
held for the release candidate.

### What is left

PR 6: the one ping after a failed try and after a network change, and this computer's remembered address and its hint (the ICMP half: PR 5 leaves only
the argv boundary in host-ping.ts). PR 7: the Left running group as approved (its name, Ready, Open, Continue, Try now, Next try), Not reachable becoming
Unreachable on the Machines page, and the rest of the surface sweep that names the group. WAIT42 PR 8 (the resume window) builds on this PR's seam: main's
read of the cards (`readCards`, `createReachCards().view()`), the view's `cards` part, the renderer's `cardStateOf`, and the Ended press (`continueEnded`).
