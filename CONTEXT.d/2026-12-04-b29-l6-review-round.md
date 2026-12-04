## 2026-12-04 -- beta.29 lane L6, review round 1: the inexact sentences fixed

An independent review of the ten L6 commits found no BLOCKER or MAJOR and ten smaller items. Nine
are fixed here, in new commits on top, and each fix is pinned in beta29-release-copy.test.ts (or in
the test that already pinned the sentence) so the inexact wording cannot return. The tenth, the
surfaces outside L6's files, was first taken in part and then taken back out in review round 2 (see
that fragment): it is not fixed in this lane.

- The row-state rule (detached). The Feature Guide, the tip and the tour said a row "adds detached
  when it is waiting for the app". utils/heldRows.ts heldState adds it only to an In a tab row;
  a terminal no tab shows that waits for the app reads plain No tab. The three surfaces now say:
  In a tab, detached; No tab, attached; plain No tab for one an earlier run left behind.
- A Mac and the account sign-in. README, the Switch Account paragraph and the guide's section on
  running another assistant on a machine said Linux only, although a Mac keeps the existing sign-in
  flow (plan D12, F9 is FILE). They now say a Linux machine or a Mac, and point a Mac reader at the
  Mac sign-in known issue (what no run showed). The tip and the tour sentence on Terminal only and
  Claude Code tabs to a machine name a Mac too.
- A saved password on a Mac. Every macOS leg signed in by key, and the app's askpass answers only
  the exact prompt no Mac run exercised, so the What's New line, the tip and the guide's Add
  sentence now say a saved password has not been tried on a Mac yet.
- Image paste known issue. Its workaround (a tab on the usual SSH path) was seen on a Linux
  machine only. It now reads "on a Linux machine", and a Mac gets "no workaround yet: no test has
  shown that the usual SSH path takes a picture to a Mac".
- The private-folder Check (step L4.10). The fragment for that step says a Linux ~/.aicc that is
  not mode 0700 was refused by the same launcher line and read as "did not pass its hash check"
  too, so released Linux machines were affected. There is now a fix line in What's New, said as
  fixed, true of a Linux machine and a Mac. The earlier reasoning ("Macs could not be added
  before") was wrong.
- ADR-030's Intel sentence. The shipped Intel file is cross-built on the Apple silicon runner and
  run there once under Rosetta; the macos-x64 end-to-end leg builds the same target natively on
  macos-15-intel and runs every check on that build. The ADR now says so (it had blurred them).
- Surfaces outside L6's files. Round 1 changed the Settings switch's label to "(Linux and Mac,
  preview)" and a Windows machine's Add refusal to "This preview adds Linux and Mac machines
  only."; round 2 took both back out (the label stays "(Linux, preview)", the refusal as built),
  because both are outside the plan's L6 file list and the orchestrator has not decided them.
  Not taken either: the tour screenshot step-machines.jpg still shows the pre-#518 cards. No
  screenshot may be made in this lane; it needs a recapture on a real build before the cut.
- Nits: the logind "no answer" sentences name a Linux machine (a Mac is read as off, not as no
  answer), and the user guide's "Where it does" names the machine's logind; the probes run on the
  macOS test VM are called a macOS test machine, not a real Mac; the tip says a CLI's own
  installer can put it in .local/bin without adding it to PATH.

Checks: changelog in sync, the touched tests, the readers of each touched file, the guards and the
WP1 gate (the gate's matched paths are unchanged: no line here widens it).
