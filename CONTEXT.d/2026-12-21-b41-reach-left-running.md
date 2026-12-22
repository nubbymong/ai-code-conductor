## 2026-12-21 -- REACH41 PR 7: Left running, and Unreachable on every surface (2.1.3-beta.42, lane REACH41)

The group of sessions an SSH Persistent tab leaves running on a machine is now called Left running (it was Remote Resumable), and each card is a
session card as the owner-approved mockup draws it (Machine setup and Left running v1, sections 2, 5 and 6, every default of section 6 taken;
sections 3 and 4, the Machines page's Setup and the tab's notice, are other lanes'). The Machines page, its filter and the update notices say
Unreachable where they said Not reachable, as a tab and the title bar already did. Two things earlier PRs of this lane left owed are built here
(owed items 1 and 2 of the main session's rulings). No IPC channel, preload or main push changed, so ADR-009 does not apply to this PR (none was run).

### What was built (commits on feat/b41-left-running, from the aggregate tip c7ae02b29)

- The card (renderer/components/sidebar/LeftRunningSection.tsx, a rename of RemoteResumableSection.tsx): `.session-card .lr-card` with the `.cd-*`
  rows, the config's colour down the left edge, its name, ONE status (a dot and a word: Ready, Checking, Unreachable, Needs Check, Ended), the
  machine named as the Machines page names it (the record of that device id in `useHostAccountsStore.machines`, or no machine line until that list is
  read or when the machine is no longer on it; only a tmux card, which has no device id, says its recorded host, unless it is an IP address; never a
  user name, never an address), the assistant's mark from the harness table in Badges.tsx (`HarnessPill`, `harnessName(config.provider)`, read by
  the config's provider; none for a shell-only config, no test for a name), and a cap: Open on Ready, Continue on Ended, none on the others. The account dot and the age are gone (approved).
  Order: newest `detachedAt` first; a status never reorders. The setting key `remoteResumableCollapsed` and the dialogs' `rr-*` ids keep their names.
- The words are one table: `LEFT_RUNNING_WORDS` in shared/machine-reach.ts (Left running, Ready, Open, Continue, Try now, `nextTry(n)`); Checking,
  Unreachable and Needs Check are still the title bar's `MACHINE_STATE_WORDS`, Ended the tab's `TOAST_WORDS.ended`. `CardState` reads `'ready'` for
  what was `'resumable'`, and `RESUMABLE_WORD` is gone. REACH_WORDS' own words are unchanged.
- The press by state: Ready (and a tmux card) opens the attach-only start; Ended continues the conversation; Unreachable and Needs Check try the
  machine now (`reconnectHeld`); if main answers ended to that try the card starts nothing (its view says Ended next, and Continue is the user's own
  press then); Checking does nothing, because a try is open already (before PR 7 it tried now). The menu (`leftRunningMenu`, opened
  by right-click, Shift+F10 and the Menu key): Checking has Remove only; Unreachable and Needs Check Try now and Remove; Ready and a tmux card Open and
  Remove; Ended Continue and Remove. A card of a deleted or retargeted config has no cap and keeps its dialogs; the menu's press is refused with the why.
- Next try N min: whole minutes rounded up from main's `nextAt`, only on an Unreachable card with a time ahead. One redraw a minute
  (`useMinuteClock`, one `setInterval(60_000)`, only while such a card is on screen, not folded and the window is shown, back on `visibilitychange`),
  and the clock tries nothing.
- Checking's dot is the bottom bar's breathing dot (`.rr-host-check`, kept) and holds still under reduced motion; every other mark holds still.
- Owed item 1: the title bar's Statuses counts a machine only left-running cards wait on (lib/linkRetry.ts `machinePartsOf` takes the cards): one
  entry however many tabs and cards wait there, an Ended card makes none, and an entry of cards only has its session text switched off (the same button, aria-disabled, out of the tab
  order, drawn as a label) with Reconnect, which presses each card by its id through main's one door. The Machines page and Services read the same owner's view.
- Owed item 2: the Machines page reads Needs Check from the owner (`remoteState`, before the record's last Check), and the bar's reason is the owner's
  own word (`REACH_FINAL_WORDS`: Sign-in refused, Host key changed, SSH on this computer, Helper refused); a reading with no word leaves the record's.
- Unreachable on the Machines page: its filter, its cards and its bar, the update notices (helper and program), the upgrade-move words,
  `machine-reason-words.ts` and Ask Conductor's view (`'not-reachable': 'Unreachable'`). The key and the internal state name `not-reachable` keep
  their spelling, as the file the user saved may hold them.
- The surfaces, by file: the Feature Guide's remote-sessions and troubleshooting entries and the Machines entries, plus three known issues with a
  workaround (a card from before beta.19 shows no status; a machine whose sign-in asks each time is not tried by itself; a session whose program
  ended on its machine reads Ended); tips-library (the tip keeps its id `tip.remote-resumable`, title Left running); training-steps; the showcase page,
  its picture and the What's New item; the re-attach badge's hover; docs/USER_GUIDE.md; the README (line by line); the changelog (two new lines in
  the 2.1.3-beta.42 entry, and the two lines of that entry that named the old group), CHANGELOG.md from it. The README has had no sidebar screenshot
  since beta.38 (shot-sidebar.png stays in docs/screenshots and is on no page), so no picture of the old group name is left to replace.
- The guard: tests/unit/architecture/left-running-words.test.ts fails on Remote Resumable (any case) and on Not reachable as a machine's word in
  what a user reads (strings, template text and JSX text; not comments) under src (every file but src/renderer/changelog.ts, whose older entries
  keep the words they were written in), in docs/USER_GUIDE.md and in README.md, and pins what each surface says now.
- Counts: the feature map's NOT_YET count for LeftRunningSection.tsx goes 6 to 5. MachineOutPart.tsx stays at 3: the session text is ONE intrinsic
  button (`SessionName`) whether a tab or only cards wait, so the scanner counts what it always counted (a first version drew it with a dynamic tag the
  scanner cannot read, which lowered the count for an element that was still there; the review caught it and it was put back). Nothing was added to
  tests/wp1/provider-name-ceilings.json.

### What moved since the plan

The plan was written on 19 December; every line number was stale and the places were found by name. The plan's question 2 took its default (the
Machines page says Unreachable too). The mockup is the card's spec: it draws four states and the lane keeps Needs Check as a fifth (warning tone),
because the owner's reading has it and a tab and the Machines page say it; a tmux card (no status) shows the cap Open and a machine row from its
recorded host. Two known issues the plan said to remove (a dropped tab needs Reconnect pressed; a left-running card can disappear) are not in the
Feature Guide at this base, so nothing was removed. The PR 5 fragment says a machine that only cards wait on does not slide Statuses out; that was
true when it was written and is not true after this PR (owed item 1). The PR 6 fragment says `needs-check` is not taken from the owner on the
Machines page; also no longer true (owed item 2). Owed items 3 and 4 were built in the aggregate (689c2d30c, cbfb5c4e0, db29c0eb1).

### What is left

The pass of adversarial review is held for the release candidate; nothing here needs one. The Setup section of the Machines page and the tab's
notice are MACP41's and WAIT42's. The setting key `remoteResumableCollapsed` and the tip id keep their old names on purpose (a user's saved file and
the tips' seen-list hold them); a later change that renames them needs a reader of the old name first.

### The review round (after the first run)

An independent review of the tip found three minor and eight small things. Ten of the eleven were closed; the one left is the small one on older
commit subjects, because it needs a history rewrite. Each change of behaviour has a red test first, except `leftRunningOf`, a refactor held by
existing cases, with no red test of its own. The ten: the dynamic tag above; the Ask Conductor view now has a case that reads Unreachable, in red,
for a machine that does not answer; a try-now press that main answers ended no longer starts the program; a helper card's machine line says the
Machines page's name or none, never the ssh host; the config edit guard's sentence says N sessions left running, with no retired word; the machine
sentence of the tip, the tour step and the README says unreachable (and the README has the cards' clause); the guard now reads the 2.1.3-beta.42
entry of the changelog, which found and fixed its two lines with the old words; `leftRunningOf` is the app's live filter and helper-card test;
this fragment's source of the harness mark is corrected; and the group has a picture. For that, the last describe of
tests/e2e/sidebar-refresh.spec.ts is a second app of its own with five helper cards (Ready, Checking, Unreachable, Needs Check, Ended): main
holds no machine there (the list is a stand-in for its answer to machines:remote:state, the states are pushed on remote:reach), and the shots
(left-running-default, -light, -narrow, -compact, -window and -end) are read against the mockup. The list is cut on the runner's window, so the
side shots show its first cards only: the Ended card is in the left-running-end shot since the merge.
