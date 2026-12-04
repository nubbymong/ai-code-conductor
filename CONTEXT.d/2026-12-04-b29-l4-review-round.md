## 2026-12-04 -- beta.29 lane L4: review round, the findings of the independent review fixed

Premise (aicc_planning#490, plan section 7.4): an independent review of lane L4 (steps L4.1 to L4.8)
found no defect in the steps themselves. Four minors and four nits remained; this round answers all
eight, one commit each, on top of the lane's commits.

- Minor 1: the machine card's no-CLI line (`noCliNote`, decision D7) said a 32-bit ARM machine's Terminal
  only tabs run through the session helper even when its last Check failed, it could not be reached
  or it held another helper file; the routing sends those tabs the usual way. The line now needs the
  last Check to have passed. Tests cover a failed Check (an unreachable machine is always one, and one
  test makes a Check that never started, one a machine ssh reached nothing of), another helper file,
  and a machine where only the partner CLI is found (the nit on the last part of the same condition,
  shown by a mutant that drops it). Round 2 adds the case of a build that carries no file for the
  machine's row at all (`bundledSha256` returns null): the routing sends its tabs the usual way
  ('noHelper'), so the line needs a file for the row as well, with a test and a mutant that drops it.
  The card's `checked` flag has the same gap for such a record and predates this lane; it is
  not changed here, and the case cannot arise in a build that carries every row.
- Minor 2: plan section 5.4, row "No getent", says a unit test pins the fallback. New
  `login-shell-fallback.test.ts` pins the read in the probe, Sign out and the CLI read: one line,
  `SHELL` then `/bin/sh` behind it, and no script that reads it ends on an empty answer.
- Minor 3: the F9 limits (plan section 5.9) are now stated in the L4 fragment and in the L4.8 test
  comment: a throwaway keychain on a CI runner is not a user's login keychain on a Mac, and FILE
  shows the read side only.
- Minor 4: NOT changed here. The Windows candidate sentence in `machines.ts` ("This preview adds
  Linux machines only.") is frozen by plan step L4.1 and by the brief, which also freezes the
  platform gate and the Windows-host gate. It now reads narrower than the routing text, which says
  "Linux and Mac machines". Whether it becomes "Linux and Mac machines" in L6 or L7.4, or stays
  until the Windows-host beta, is the orchestrator's decision.
- Nit 5: the Mac describe in `route-persistent.test.ts` now has Linux records with the system given:
  no logind read is unknown, an empty one unread, beside the same reads on a Mac reading off.
- Nit 7: `private-folder-sh.test.ts` (CI and VM only) now has its stand-in `ls` make a marker file for
  `-lde`, asserts the marker is absent for a bare mode, and shows it present for the `@` case. Not run
  on the owner's machine; the stand-in script was parse-checked only.
- Nit 8: the row name "Mac, Apple silicon" holds a comma, so two sentences built from it read as
  lists. "no session helper for this kind of machine (Mac, Apple silicon)" and "only a machine of that
  kind can be added" replace them. The names are unchanged.

Existing tests changed only for nit 8's two sentences (machines-arch and machines-system).
