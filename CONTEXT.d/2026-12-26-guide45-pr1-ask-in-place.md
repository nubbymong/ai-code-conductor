## 2026-12-26 -- GUIDE45: Ask Conductor answers where you ask

**What landed.**

- One press on the sidebar's Ask Conductor card opens a field under it with
  the cursor in it. Enter asks, the answer shows underneath, Escape closes and
  gives the focus back. "Open as a session" does what the card did before. The
  collapsed sidebar's button still opens a session.
- The box is one component (`components/ask/AskBox.tsx`) with a `place` prop.
  This change puts it on the sidebar.
- The answer is one text-only run through the provider review contract
  (purpose `analysis`), on the assistant Ask Conductor already uses and that
  assistant's reviewer account. Claude Code now claims that purpose too.
- What goes with a question: the question, the paragraphs of the app's guide
  that match its words (`shared/ask-material.ts`, at most 24,000 characters),
  the app's version, the system and the names of the assistants switched on. A
  question that matches nothing is answered in the box with no run; a question
  made of small words alone ("What is this?") gets the guide's opening topic.
- One question at a time. A run ends at 60 seconds, or at once on Cancel, with
  everything it started, also while its launch is still being prepared. No
  further run is started while four are unfinished.
- A run that cannot start says why in the box: Not signed in, Limit reached,
  Not installed, Update needed, that the assistant could not be started, or
  that the sign-in needs your confirmation each time (with Open as a session to
  confirm it, and no Try again).
- In the sidebar's card the three questions to try stand until the first
  question of that opening is sent; then they are not drawn and the answer has
  their room. Closing the card and opening it again brings them back. The
  setup's and the guide's pages keep them.
- Where the app already holds the reading of the account that was asked, a
  limit reached reads "This account's limit is reached." and then when it
  resets, with the day and time of the Accounts page ("It resets today at
  16:00.", "tomorrow at 08:42", "on 10 Dec at 08:00"). The readings are the
  ones in memory; nothing is read or started for it, and with none, or once
  that time has passed, the box says "Limit reached".
- A launch on an account, the question's own included, stops a read under way
  and keeps the readings held, each with its own time: it does not change
  whose account it is. So the Accounts page, after a session, can show the
  last background reading with its time where the session history holds no
  newer one, and the background check counts three hours from it. After a run
  of the app's own, the question included, the account is due instead once 10
  minutes have passed since its last reading. A sign-in, a sign-out, an
  inactivate or archive and "This is still my account" drop them. Sentinel's
  automatic choice of a Codex account, and the strip of a tab on another
  machine for the first 90 seconds, read the same view and so see the kept
  reading too.
- From Codex 0.179.0 the text-only command line also switches off what put
  this computer's folder paths into the request. This applies to Sentinel's
  Codex check too. Older releases keep their command line. The three settings
  are on the closed list of `-c` keys (ADR-049), and the Codex conformance case
  runs a control without them.

**What each program adds or still lists**, read by the conformance cases:

- Claude Code offers the model no tool and sends no user or project
  instruction file. It adds its own short description of the environment (the
  run's empty folder, the system, the model, the date).
- Codex still lists a few tools to the model and has no switch for that. A
  call to one fails: no command runs, no file is written or read. It sends no
  project instruction file, and it does send the instruction file of the
  account's own folder, for which it has no switch.
- Before Codex 0.179.0 the request also carries the list of the account folder's skills with where they are kept.

**Proof.** `tests/unit/shared/ask-material.test.ts` (with `ask-truths.ts`: the
questions of a new person and what the picked text must say),
`tests/unit/main/ask-answer.test.ts`, `ask-answer-process.test.ts` (a real
process tree, on GitHub's runners), `ask-handlers.test.ts`,
`tests/unit/providers/claude/analysis-run.test.ts`, the Codex
`analysis-features.test.ts`, `tests/unit/renderer/ask-box.test.tsx`,
`tests/e2e/ask-in-place.spec.ts` (the built app) and one case in each real-CLI
conformance job (`tests/integration/*-ask-in-place.test.ts`).

### Other surfaces

- What is new: the two changelog lines are in the 2.1.3-beta.45 entry. For the
  entry's summary at the cut: "Ask about the app from the sidebar and read the
  answer there."
- Changed here already: the Ask Conductor paragraph of the app's knowledge
  that the new press made untrue, its two tips, its tour card and the README
  line; PRIVACY.md (a row for the answer in place) and the line in the tip that
  lists network requests. The closed card looks as it did.

**ADR-009 note.** New: two channels, `ask:answer` and `ask:cancel`, answered
only for the app window's own main frame; the question is a string of at most
2,000 characters. The run takes a reviewer launch of the chosen account, a
constant command line, the prompt on standard input and an empty folder of its
own. An attacker should try: the channels from a page, a webview or a frame;
a question of control and format characters, or at its bound; a question that
tells the model to run, read, write or browse; an answer holding markup,
escape sequences or direction marks (it is shown as plain text with spoofable
characters removed); ask and cancel in a loop; ending a run at each step and
looking for a process, a folder or a launch left behind; a program of the
assistant's name in the run's folder; account settings that add to the run's
environment.

**Left for later changes.** The box on the setup's page (SET45) and on the
Feature Guide's page (GUIDE45 PR 7); the cut of the app's knowledge to what
this line does (GUIDE45 PR 2); the walk that records asking. No walk file
needed a new name.
