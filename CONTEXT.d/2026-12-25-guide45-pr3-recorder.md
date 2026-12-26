## 2026-12-25 -- GUIDE45: the Feature Guide's recorder comes in

**What landed.** The recordings the Feature Guide will show are made from the
built app on GitHub's Windows runners, never on a person's computer:

- each feature is a walk file (`src/shared/guide/walks/`), held by a test to 4
  to 12 steps, a text of at most 150 characters a step, and parts found on
  the feature map;
- a stand-in for Codex joins the stand-in for Claude Code, so a session of
  either can be typed into;
- a walk can press, right press, type, drag, scroll, and close and start the
  app again;
- every picture's text is read, a terminal's wrapped rows joined again by the
  terminal's width, and a walk that would show something private fails and
  keeps no picture; a picture is put into the run's files only after its
  step's text has passed;
- a step may ring several parts of the app as one, their common frame, where
  rings of their own would lie over one another: each part is checked like any
  other, and one more than 64 of the app's pixels from the rest fails the step;
- a step whose part is not there, not wholly inside its view, drawn outside the
  allowed sizes, cut short, standing on a picture that is nearly one colour or
  cutting an open list fails by its name;
- the last job packs each feature and theme into one file and makes a sheet of
  each feature to look at.

A recording is started by pushing to a branch named `guide-walks/<walk>` or
`guide-walks/all`. Its pictures are run artifacts and are never committed.

**Six walks** are recorded: `session-marks`, `first-config`, `canvas`,
`command-buttons`, `status-line`, `transcripts`. The status line walk leaves
cost, tokens, changed lines and duration off the strip, and hides the sidebar
until its Codex and plain terminal steps, so each limit shows when it resets.
It also asks the recorder for a time zone of its page in which it is early
afternoon: at ten, eleven or twelve o'clock the reset times are too long for
the strip. No other walk asks, so the page's days and times agree with those
the app's main process gives.

**ADR-009 note.** Touches a workflow that only reads, holds no secret and
publishes nothing but run artifacts; a recorder that refuses to run anywhere
but a hosted runner; `unpack.cjs`, which writes files named by a pack; and the
check that keeps private text out of public pictures. An attacker should try a
branch name outside the list of walks, a pack with a name that leaves its
folder or a length that lies, text drawn where the check cannot read it (an
image or a drawing surface: a run lists these as not read), and starting the
recorder on a person's own computer.

**Left for later pull requests.** The guide's page itself; accepting a run's
packs into the build (the committed list of pack names, sizes and hashes, the
release check, the two ignored picture folders); the walks of the other
features (GUIDE45 PR 5 brings six of them); the answers and the app's own
knowledge.

## Other surfaces

- No changelog line: no screen a user sees has changed yet.
- App knowledge, tips, README: nothing is made untrue by this change.
