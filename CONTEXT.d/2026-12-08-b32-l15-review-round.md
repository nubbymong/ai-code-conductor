## 2026-12-08 -- beta.32 lane L15: the review round on the helper's own update (planning #566)

The independent review of lane L15 (the session helper updates itself; see the lane's first
fragment, 2026-12-08-b32-l15-helper-update.md) found one blocker. This round fixes it and the
other findings. Where this fragment and the first one differ, this one is current.

What changed:

- machines.ts (the blocker): a helper update that failed saved a failed Check on the record, so
  the route stopped at notChecked ("press Check") and neither Retry nor the next connection ran
  the update again. An update now runs the Check in its own mode (`checkNow(.., auto)`): when it
  fails (the machine cannot be reached, its probe or install fails, or its self-test fails) the
  record and its last Check stand as they were, and the log says so. A Check the user presses
  still records its failure. `updateHelper` waits for a sweep of earlier copies running there,
  as it waits for a Check, instead of answering machine-busy. `sweepEarlier` passes the record's
  own helper, with no cast.
- helper-update.ts: an update that failed is remembered for 10 minutes per machine
  (`updateFailedLately`). A tab with the usual path started then takes it at once, without
  another attempt of several ssh round trips. A kept tab still tries, and shows the failure with
  Retry. An update that passes forgets it. An update that installed this build's helper reads
  the machine's accounts again, once per update (`onInstalled`), as a passing Check does.
  HelperUpdateWait has no second copy of the event emitter.
- index.ts: a tab the user opens (not one restored at launch, unless it reconnects) opens the
  asking window before its update, so a key passphrase can be asked. Retry on the failure toast
  is the user's own press, as Check is: it calls the sign-in's `retry`, so a saved password the
  machine refused is tried again. An account sign-in tab on a machine with another helper waits
  for the update too, and never signs in through the earlier file.
- route.ts: the step a helper-only or kept tab shows for another helper reads Restart, not
  Check (`HELPER_ONLY_STEP.oldHelper`, `MARKED_STEP.restart`).
- KeepRunningDialog (the mockup's Update and restart and Close the app): 540 px; each chip is the
  harness logo, the session's name and the machine's own name (from its record, as every surface
  names it; never the config's name), with the kept mark, lit in the session's own colour, two
  abreast. A Terminal only tab's harness is Terminal (TerminalMark.tsx, new). Many tabs show
  counts as a logo and a number. The kept capsule is green, and the update's version sits on the
  title's right.
- The held-back screen: a start that attaches to a kept session (a helper tab restored or
  reconnecting) is `attaching` until its first output, and the app's own Restart of a lost
  terminal is `restarting` (tabLinkStore `linkAtStart`, TerminalView). The restarted note was
  already routed through the tab toast, so the `restarting` state is now used, not removed.
- After an update the renderer reloads the machines (`hostAccountsStore.load`). The re-attach
  toast drops the runs of tabs that have since closed.

Tests: tests/unit/remote-helper/helper-update.test.ts (the real RemoteMachines for an
unreachable update and a failed self-test, then the route and a second install; the asking
order for a user-opened and a restored tab; Retry; the failure memory; the sweep wait; the
accounts read), tests/unit/remote-helper/pty-manager-route.test.ts (the sign-in tab), and
tests/unit/renderer/helper-update-view.test.tsx (the chips, the Terminal harness, the counts,
`linkAtStart`, the TerminalView pins, the machines reload, the told runs). Each new test is red
under its mutant.

Not changed, with the reason:

- MACHINE_TEXT.earlierKept keeps its words: tests/live/remote-helper-device.live.ts pins them,
  and CI's remote helper legs run that test. Its wording ("a Check after that session ends")
  is for the lane that owns the live test and the Machines page.
- CloseDialog.tsx stays: the close-dialog tests, the onboarding focus-trap test, the beta.28
  release copy test, the shared knowledge test and a WP1 acceptance file still import it. Its
  removal is for the lane that owns those files.
- For the owning lanes: the ring lamps on the tab, header and row, the card pill's dots, and the
  one Restart button that reads Restarting (they read tabLinkStore); the Machines page line
  REMOTE_OTHER_HELPER, which still says to press Check; the Feature Guide line that says the app
  never connects to a machine just to remove earlier copies (sweepEarlier does, after a session
  there ends); and a live refresh of the Machines page itself.
- The first build commit of this lane does not build alone; history is not rewritten.

ADR-009 (for #320, the pre-stable round; betas skip it by the owner's rule): this round adds no
channel, no shared type and no script. It changes when the existing sign-in calls run: `asking`
for a tab the user opened before its helper update, `retry` only on the user's Retry press, and
the sign-in tab's wait for the update. A failed update no longer writes the record's Check.
