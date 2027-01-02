## 2026-12-09 -- beta.33 lane V1, second recheck: a start that started nothing gives the tab back

An independent Opus recheck of lane V1's recheck round (tip 9e28de8e4) found one MINOR and one
NIT. Both fixed, new commits on top, base fb8685b05 unchanged. Premise: the MINOR is the stuck
state the first recheck fixed, left open on the branch where the start ended with nothing; it was
reproduced with a probe at transform time (right after the answer, the tab's link still read
restarting, and spawn had been called once). The cause is older than this lane (33369d265 had
the same torn-down branch); the lane edited those lines and wrote the test that covered them.

- MINOR, a start that ended with nothing left Restarting when its issuing view was gone. When
  the issuing view is still mounted, a start that started nothing clears the tab's link
  (settleOwnStart; the then-branch's own clear). When that view has been torn down and another
  view adopted the start (a partner-terminal restart re-keys the main view), the torn-down
  branch only answered the start (noteStartAnswered) and reported its end
  (endSpawnElsewhere): the adopting view wrote the line and ended the session, and nothing
  cleared the link. No process started, so no output could ever end Restarting: the pane stayed
  at the restarting opacity with the refusal line dimmed behind it, and the strip's Restart and
  the remote trigger stayed inert. endSpawnElsewhere now clears the link after its
  isCurrentSpawn guard, so it covers a refused, cancelled and thrown start, with a view
  listening and with none (a hidden pane's kept report). The guard still comes first: the answer
  of a start a Restart replaced gives nothing back for the new start.
- The test at the old line 1871 pinned the wrong thing: it fired "a frame after" a start that
  started nothing, a frame that cannot come, and so hid the stuck link. It now asserts the link
  is gone right after the answer, before any output, and is renamed.
- NIT, the lane's first fragment said "all fixed" for the review round while its MINOR 1 entry
  said "in part" and "NOT handled". Its heading now says MINOR 2 and the four NITs are fixed
  and MINOR 1 in part.

Proof (local, this tip's code): typecheck exit 0 (tsbuildinfo deleted first); the repo guards
and the lane's touched tests green; the WP1 legacy gate green first and last. New tests, all
red on the previous code: a started-nothing start answered to a gone view; a thrown start
answered to a gone view; each of the two with no view left to say it. One more green-on-both
test pins the guard: the answer of a replaced start gives nothing back. Each rule red under its
mutant (scripted, one at a time, the file restored after each), 4 mutants, all red: the clear
deleted (4 tests), the clear before the guard (the replaced-start test), the clear only when no
view heard the report (the two with-listener tests), the clear only when a view heard it (the
two no-listener tests).

No IPC, preload, main or other ADR-009 path is touched: no ADR-009 note for #320. No change to
the SSH statusline blast radius. CI: one dispatch on the final tip, windows_tests and snap_e2e
both true, reported with the lane; no job re-run.

Open points:

- A first frame after the start landed still ends Restarting before the CLI has drawn (open
  point (a) in the lane's first fragment): L15's decision, unchanged.
