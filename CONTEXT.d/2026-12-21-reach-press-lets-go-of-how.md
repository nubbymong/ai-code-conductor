## 2026-12-21 -- a press out of Needs Check lets go of how: two lines that arrived inside the PIC42S6 merge (2.1.3-beta.42, aggregate)

Two lines of product code in the aggregate are in no commit of their own. They sit inside the merge commit cbfb5c4e0 (the PIC42S6 lane, a
Linux machine takes pictures through its helper), and in neither of its parents. This entry says what they are, why they are right, and how
to take either piece out alone. The lane itself never touched src/main/remote-helper/reach.ts.

### What the two lines are

- src/main/remote-helper/reach.ts, press(), the Needs Check branch: after `if (e.mode === 'out') beginOutage(e)` comes
  `else { e.how = null; e.loggedHow = null }` and a one-line comment. A press that lets go of a machine at Needs Check with no tab waiting
  sets the mode to up; it now lets go of how as well, the word of the final answer that stopped the machine (sign-in, for one).
- Why: how is the sign that a machine is out. Before the lines, a kept tab that stays was refused its sign-in and closed, the machine stayed
  at Needs Check with how sign-in, and a new tab on it (the app presses, then waits) made the window show Checking with how sign-in, which
  the Machines page reads as Not reachable, on a machine that answers. releaseCheck (a link, a Check, a list) already clears how the same way.
- The test that asks for them is 689c2d30c, tests/unit/remote-helper/reach-press.test.ts, "a press out of Needs Check with nothing waiting
  lets go of how the machine was stopped" (two cases). It was committed red, and the merge is where the code that makes it green arrived.

### Checked at the tip (21 Dec, the fixer of the merge)

- tests/unit/remote-helper/reach-press.test.ts: 13 passed. With the `else` line removed (a local mutant, put back at once, nothing
  committed), 1 failed and 12 passed: the first new case, `how` stays "sign-in" while the attach is open where null is expected. The second
  new case (a tab still waiting, the machine goes out and its tries run again) passes with and without the lines, as it is meant to.

### Taking pieces out alone

- A plain `git revert -m 1 cbfb5c4e0` takes the PIC42S6 lane out AND these two lines, which turns the new press case red again. The
  lane alone: `git revert -m 1 --no-commit cbfb5c4e0`, then `git checkout HEAD -- src/main/remote-helper/reach.ts`, then commit. The
  ledger and the manifest will conflict with the rebind that follows the merge (c7ae02b29); resolve them and rebind WP1 once after.
- The lines alone: take the reach.ts hunk of cbfb5c4e0 out by hand (the `else` line and its comment, press()).

### Reviewed and settled

- The lines had a review of their own after the merge: the REACH41P6 merge recheck (Opus) found them right and red-first by its own
  probe on the old code (the press case reads how sign-in and files a machine that answers under Not reachable; at the tip how is null and
  the page counts it reachable). Every place that makes a machine up now lets go of how: recover, quiet, the two direct assignments,
  releaseCheck and press.
- History is not rewritten: the aggregate is pushed and other lanes are built on it, and it reaches beta as one squash merge. This entry
  and the take-out steps above are the record.
