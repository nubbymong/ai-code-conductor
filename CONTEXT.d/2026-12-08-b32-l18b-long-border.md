## 2026-12-08 -- beta.32 lane L18b: a session name near or past the row's width in the prompt box border (planning #568)

Premise: on 2026-12-08 (about 16:55) the owner sent a beta.31 screenshot of a Claude Code tab
whose prompt was refused and asked "Did you find the bug for this?". Its top border showed
four rules, then the session's name running to the screenshot's edge; under the prompt, the
auto mode row with seven background tasks, a blank row and three background agents' rows.
Lane L18 read a name in the border at any length, but only after a run of eight or more
rules, the shape measured for a short name. How Claude Code draws a name near or past the
row's width had never been measured. It joins beta.32 under the owner's standing rule for
bugs (2026-11-01).

### The measurement

scripts/ci/b32-capture.cjs (claude mode, the remote helper e2e job's linux-x64 leg, after
F13; :917-980) runs Claude Code at 80 and 120 columns with a session name set the ways a user
sets it: `--name` at the start (Claude Code's own option, "Set a display name for this session
(shown in the prompt box, /resume picker, and terminal title)") and `/rename` in the session.
Each run is marked at the empty prompt and with text typed. The wait for the prompt takes any
top border row (CLAUDE_READY_ANY_TOP, :185), so it assumes no shape. borderReading (:206)
and borderLine (:246) print one line per mark. The scrub is unchanged; the new recordings go
through it like every other recording.

Round 1, run 48125486280 (https://github.com/nubbymong/ai-code-conductor/actions/runs/48125486280),
ci.yml dispatched on 9d347d05b with b32_capture=true and remote_helper_e2e=true, every job
green at attempt 1 (linux-x64 job 147687227374). A name of 200 characters (LONG_NAME, :150:
words that name their own index, so any piece drawn says where it is), with `--name` and with
`/rename`. The same at both widths and both ways: a space, the name's first `cols - 4`
characters, an ellipsis (U+2026), a space, one rule. `/rename` keeps the whole name (its
answer row: "Session renamed to:" and all 200 characters); before it the top border is a plain
rule. That run's log line says "name drawn 77 of 200" (117 at 120 columns): its count took the
ellipsis in. 76 (116) of the name's own characters are drawn. borderLine now counts the name
alone and says the ellipsis apart (`nameDrawn`).

Round 2 (the review), run 48139820044
(https://github.com/nubbymong/ai-code-conductor/actions/runs/48139820044), dispatched on
311c6bf1d with the same inputs, every job green at attempt 1 (linux-x64 job 147738100869).
With `--name`, a name of `cols - k` characters for k = 2 to 11 (FIT_SHORTFALLS, :164;
fitName, :169: the start of LONG_NAME, then " L" and its own length) at both widths, twenty
recordings, every step reached. Each row is as wide as the screen, the same at both marks:

- k = 11 down to 4: `cols - length - 3` rules (eight down to one), a space, the whole
  name, a space, one rule; at k = 7 the four rules of the owner's screen:
  `"<4 rules> B32-HEAD n009 ... n104 L113 <rule>"` at 120 columns.
- k = 3: no rule. The row is a space, the whole name, a space, one rule, with no ellipsis:
  `" B32-HEAD n009 ... n064 n06 L077 <rule>"`, 80 characters, name drawn 77 of 77 (whole).
- k = 2: one cell too long, cut as the long name is: `" B32-HEAD ... n069 L0<ellipsis>
  <rule>"`, name drawn 76 of 78, then an ellipsis.

So Claude Code fills the row: the run before a name of n characters on w columns is w - n - 3,
and a name that does not fit (n > w - 3) is cut to w - 4 characters and an ellipsis. L16's
agent row (103 rules, 14 characters, 120 columns) fits the same count, and so do the four
rules on the owner's screen (a name of w - 7, recorded as border-fit-113-claude-120).

Both rounds' recordings are committed byte for byte: tests/fixtures/b32-capture/
linux-x64-border-name/ (four, and round 1's capture-claude.json) and linux-x64-border-fit/
(twenty, and round 2's capture-claude.json); the README names each run, job and artifact.
Each was read decoded before its commit: the stream with its escapes out and its rows joined,
and each screen joined. No user, host or account name, address, key or e-mail address was
found; scrubbed is {} in each recording.

### What changed

- src/shared/claude-screen.ts:163, TOP_BORDER_ROW_RE: the eight-or-more form is unchanged,
  and one form is added for the measured family and no wider: zero to seven rules at the row's
  start, one space, a name (BORDER_NAME, :133), one space, exactly one rule. A cut name is the
  same shape with the ellipsis as the name's last character, so round 1's CUT_NAME is gone.
  The bottom border stays plain. Every other reader of the rule takes the change with no edit
  of its own: the Watchdog (patterns.ts isChromeRow and isTopRuleRow), the right-click input
  area (terminalInput.ts), and through readClaudeScreenWhy the prompt buttons, Announce,
  canvas markers, the status strip and the clipboard paste's reading.
- Round 1 left a name of exactly `cols - 3` characters (drawn whole with no rule) refused on
  purpose, inferred as the shape of prose. Round 2 recorded it at both widths, so it is read.
- tests/integration/b32-capture-border.ts: replays a recording to a mark and reads it through
  readXtermScreen, the reader the app's terminal view gives Claude Code's readers, with each
  row's cells (screenAtMark :35, topBorderOf :83).
- tests/unit/shared/claude-screens.ts: cutTopBorder (:691), drawnTopBorder (:702, the row
  Claude Code draws for a name of any length), the owner's footer row and agent rows (:715,
  :717) and ownerFooterScreen (:721). The agent rows are drawn two columns in with a bar of 20
  cells, as 2.1.332 drew a workflow agent's row in capture run 48072645785 (F13, mark
  workflow-main-ended).

### Tests and mutants

tests/unit/shared/claude-screen-border-name.test.ts (126 tests, 25 before the lane):

- :210, round 1's four recordings at both marks: the replay equals the screen the driver kept;
  the top row is ` <first cols-4 of the name><ellipsis> <rule>`, cell for cell (cols cells,
  each one wide); it reads as the top border and the screen reads ready, empty or with the
  typed text. Also: /rename took the name whole; before it the border is plain.
- :252, round 2's twenty recordings at both marks, the same checks, each row pinned to
  `cols - length - 3` rules (or the cut shape at cols - 2) and to drawnTopBorder.
- :290, the owner's footer ("  <mode> auto mode on . 7 background tasks . <down> to manage", a
  blank row, three "  <ring> stage-3-2-task  <bar>  0/1 . 30m39s . <down> 89.7k tokens" rows)
  under the recorded rows (the cut name at 120 and 80, four rules, no rule before a whole
  name), the owner's name in the cut and no-rule shapes, and four rules before the owner's
  name, each empty and typed: ready, with 4 rows under the box.
- :101, synthetic names leaving seven, four (120 and 80 columns), one and no rule before them.
- :321, the two rows round 1 refused that the measurement shows drawn: a whole name of
  cols - 3 with no rule, and such a name holding an ellipsis of its own.
- :336, twenty-one rows that must still not read: a long rule with the cut name in its middle;
  a long rule followed by prose; a markdown table's border and row; a picker's frame with and
  without a title; a cut name with two rules after it, with no space before the rule, at the
  row's first column, or two columns in; a rule inside a cut name; four rules two columns in,
  or with two rules after the name; and (the review) at a short run and at none, prose with no
  rule after it, two spaces before the name, a rule inside the name, and no space before the
  rule. Also: the measured row as the bottom border, and three rows past any width read at once.
- :392, each other reader at the measured border: the Watchdog's draft, retry and window,
  the right-click input area, the clipboard paste's reading and the update notice.

Each rule below was put in place of the line, the file run, and the file restored by byte
check. L18's rule (the base line, byte for byte): 72 of 126 red, every recorded or synthetic
row with fewer than eight rules and every case built on one; the eight-rule recordings stay
green. Round 1's rule: 12 red, every row with no rule before a whole name. One step wider
than the new form: the rule after the name optional (3 red), two spaces before the name (3), a
rule inside the name (3), no space before the rule (3), the run drawn up to two columns in
(3), one to three rules after the name (2), no space before the name (1).

The 30 test files that name the rule or read a changed file (traceability among them): 1612
tests, all green on this PC; the WP1 legacy gate before and after them (8 of 8), the
typecheck and the CI guards: green.

### ADR-009 notes for #320

None of the files is on ADR-009's path list, and no IPC, preload or main-process handler
changed. One point for the pre-stable round: the readers that decide when the app types into a
session take a top border with a run of zero to seven rules before a name, as they took one of
eight or more. That covers prompt buttons, Announce, canvas markers, the status strip, the
Watchdog's retry and the right-click paste area. Each reader takes the row only over the
prompt row (and a bottom border under it), and a program that draws a prompt box's shape could
already draw a plain one, so nothing new is trusted. The rule stays linear in the row's length;
three 100,000-character rows are read at once in the tests.

### Hand-over to L10 (the orchestrator's surfaces; not this lane's files)

- The beta.31 known-issues entry L18 handed over ("a Claude Code tab whose name is longer than
  80 characters"): the workaround holds, but 80 is only half the length that breaks it. On
  beta.31 a Claude Code tab's prompt box is refused when its session name is longer than 80
  characters, or longer than the row less 11 characters, whichever is shorter: 69 at 80
  columns, 80 at 120 columns and at any width from 91 up. (Its rule, at 201610e8d:
  src/shared/claude-screen.ts:127 and :140, takes a name of at most 80 characters, BORDER_NAME's
  `{0,78}` between its two end characters, after a run of eight or more rules, and the run is
  the row less the name less 3, so the name is at most the row less 11.) So on a 120-column tab
  a name of 81 to 109 characters is refused, not fine: the owner's 108-character name on 160
  columns is under 149 = cols - 11, and beta.31 still refused it because of the 80 cap.
  Suggested words, unchanged: "On 2.1.3-beta.31, a Claude Code tab whose name is long reads as
  having no prompt box. ... Workaround: give the session a short name with /rename, or type
  the prompt yourself."
- The changelog line from L18 covers this lane too: a long name now also means a name near or
  past the row's width, as Claude Code draws it.

### Open points

- Recorded only at 80 and 120 columns, and only on a Linux x64 runner's terminal; no Windows
  or macOS frame. The rule held at every length recorded at both widths.
- Not recorded: a name with a character two cells wide, where its length in characters and in
  cells differ. The reading does not count cells, so the shape is read either way.
- The owner's agent rows start with U+25CB as the report gives them; 2.1.332 drew U+25EF in
  the F13 recording. The reading does not depend on it.
- Run 48139820044's artifact remote-helper-e2e-linux-x64 holds the whole capture folder and the
  leg's other readings, as round 1's did; the artifact is the orchestrator's call.
