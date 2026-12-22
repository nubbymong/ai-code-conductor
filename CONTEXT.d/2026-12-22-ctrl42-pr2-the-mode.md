## 2026-12-22 -- CTRL42 PR 2: the status line shows and sets the mode Codex really runs in (#847, #858)

Lane CTRL42 of 2.1.3-beta.42, branch feat/b42-session-mode. The harness checklist is one item longer (`mode`, 21).

**What a user sees.**

A Codex session's status line shows the mode its own record says, and a press
changes it in the running session (from Codex 0.164.0 by Codex's own
`/permissions` line). The Permissions list that only set the next start is
gone. Model and Effort type their line on another machine too. Insights counts
a read-only 0.179.0 session. On Windows, Codex starts in the folder's real
spelling where only the letter case differs (#867).

**How.**

- One reading of a record's rights (`src/main/providers/codex/rights.ts`), one in the
  session helper, both held to `tests/fixtures/codex/rights-lines.json`.
- `modeControl` on the harness's package (ADR-053, the added part); the
  checklist owes `mode` (ADR-045).
- The run's version comes from its start and is saved with the tab.

**ADR-009 note (the pass is held to the one round before stable).**

- The start's answer gains `launched.cliVersion` (a version string, left out
  where none was read);
  a tab's status gains `cliVersion`, main's own, never a payload's.
- The session helper's Codex status gains `rights`: labels from closed lists
  and booleans only; no path, no conversation text. Main reads it by the same
  closed lists.
- The mode lines go to the terminal through PR 1's one door
  (`pty:submitCommand`), which takes only Codex's own control lines.
- A saved tab gains `launchedCliVersion`, read back only in a version's shape.
- On Windows the folder a Codex process starts in (the tab's terminal and the
  agent's run), and a TMPDIR that is set, may be in their real spelling;
  nothing else of the start changes.

**After the review.**

- After a part of the record was passed over, the mode reads Not known until the
  running turn is read.
- One record of the latest pick (the tab's `modePick`) says what was asked and
  how it goes. Once Codex's latest setting is read, the next start gets no wider
  sandbox than the last choice, on the pill or in Codex (a kept Default and a
  pick that waits for the next start aside).
- The real-Codex cases on Windows gave the child the test runner's TMPDIR in its
  short spelling, which a usual session has not; they now give none.

**After the second review.**

- A mode set inside Codex that may do less than the kept one is kept from any
  report, the record's first too: the mode the run was started with takes no
  part. Standard picked over Approve for me or Auto is kept at once.
- Plan mode's second line is typed though the tab is left; a line refused then
  ends the pick and the pill says why when it is seen again.
- A machine's Stop posts the conversation's rights only.
- Codex compares a conversation's folder by real paths (0.153.4, 0.155.1 and
  0.179.0), so one kept under another letter case resumes without a question.

**After the third review.**

- What the tab keeps for its next start is one rule (ADR-053), no longer told
  case by case, and a test walks every sequence of up to three steps over every
  start (four with `CODEX_MODE_WALK_STEPS=4`, about twenty seconds).
- The walk found five places the rule as first written missed: the title
  before anything is written and during a turn, a refused pick dropped from the
  record, two changes read as one, an Unrestricted pick trusted on an old copy
  of the record, and a running turn's rights taken for the conversation's.
- Known limit: a turn's report that comes late, from a turn that began just
  before the pick was typed, can end the pick early; the next start then gets
  the narrower of the two, and the title says so.
- Windows only, by one function: a TMPDIR is respelled under its own name, so a
  user's own tmpdir on macOS or Linux stays. A late count of a long record no
  longer puts back the lines of a session that has left it.

**Left for later.**

- PR 4: Compact and Plan mode's /plan through main's one door (D66), and the
  window's own way of typing goes.
- beta.43: on another machine, a pick from Codex's own list on Default still
  starts as Standard (N8 of the remote list).
- Claude Code's mode set from the app (N10; the checklist's known gap).
- On a Windows machine you added, the helper starts Codex in the folder as
  configured; taking the real spelling there is helper work (#867).
- Not proved by any test: what Codex's own reviewer decides in Approve for me.
