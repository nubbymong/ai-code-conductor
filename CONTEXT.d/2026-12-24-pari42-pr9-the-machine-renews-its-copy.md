## 2026-12-24 -- A machine keeps its own saved limits up to date (PARI42 PR 9, issues 828 and 829)

**What changed.** A Claude Code session on a machine draws the limits of its
account from the copy the CLI there saves (PR 8). Nothing brought that copy up to
date while a session sat idle or worked without asking. From helper 0.6.0 the
holder offers `reading`: the launch declares one fixed line (the assistant's own
package builds it), and `reading.run` runs it once with no terminal, its output
discarded, ended after 60 seconds, with the session and with the holder, children
included. `machine-limits.ts` decides when, from one table: a copy 15 minutes old
and work since, or a reset passed (also when idle); one run at a time for a
machine and sign-in folder, two machines at once, 15 minutes between runs, then
15, 30 and 60 minutes after a run that renewed nothing, none in a session's first
30 seconds, while the machine's answer names no account,
while this computer's usage reads are paused, or before the session's status says
a version from 2.1.278 on. A tab whose connection is closed runs none: another tab
of the same machine and sign-in folder takes its turn. One run at a time is the rule of one app and of one
holder, not of the machine. Success is read from the copy's age, not the exit code.
Whether a run is offered is asked of the provider package; no name is tested.

**Choices.**
- The run starts in the launch's folder: with no setting source the project's
  settings are not read either way, and the holder needs no field for a folder.
- Only the Claude package has a run; the second assistant's figures come from its
  own session file.
- The proof is in the live device check (Linux, and a Mac leg with a throwaway
  Keychain that only a post-connect command unlocks, with its control) and in the
  Windows host check (command-file install), each with a stand-in CLI and made-up
  sign-ins. The Mac legs sit there rather than in `remote-keychain.live.ts`, so no
  workflow step was added.
- What the strip draws (Not read, then the figure, and Not read on the locked
  Keychain tab) is read in the device check. The Windows host check reads only the
  report a tab is given, not what is drawn from it. The end of a run at its 60
  second limit is held by the Rust test only.
- A holder of a released version is never asked: unit tests only.

**Limit, not tried.** The reading of a real CLI (Linux, 2.1.278 and 2.1.332) did
not try a run in the same instant as a working session of the same account
looking after its sign-in. Hence one run at a time for a machine and sign-in, none
in the first 30 seconds of a session and none while signed out.

**Adversarial review (ADR-009).** A helper request that starts a program is in
scope; betas run the pass once, before stable, so none was run here. To attack:
that only the launch's declared line can ever start; once at a time; ended with
the session, at its limit and at the holder's end; nothing of its output kept;
no hook, tool or conversation; no post-connect command run again and no word of
it in the declared line.

**Left for later.** This is the plan's last pull request, so nothing of a later one
is in it. The plan leaves for later, among others, transcripts and counts from a
machine (D25, D27) and the built site on the canvas (D43). The parity list
(`tests/wp1/remote-parity.json`) holds every item and where each stands.
No entry of the parity list is closed by this: the limits kind (K2) stays
different, as the two sides get their figures from different places.
