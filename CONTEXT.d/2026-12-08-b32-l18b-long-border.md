## 2026-12-08 -- beta.32 lane L18b: a session name longer than the row in the prompt box border (planning #568)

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
F13; :891-934) runs Claude Code with a session name of 200 characters (LONG_NAME, :147: words
that name their own index, so any piece drawn says where it is) at 80 and 120 columns, set the
two ways a user sets it: `--name` at the start (Claude Code's own option, "Set a display name
for this session (shown in the prompt box, /resume picker, and terminal title)") and
`/rename` in the session. Each is marked at the empty prompt and with text typed. The wait for
the prompt takes any top border row (CLAUDE_READY_ANY_TOP, :162), so it assumes no shape.
borderReading (:181) prints one line per mark. The scrub is unchanged; the new recordings go
through it like every other recording.

Run 48125486280 (https://github.com/nubbymong/ai-code-conductor/actions/runs/48125486280),
ci.yml dispatched on 9d347d05b with b32_capture=true and remote_helper_e2e=true. Every job
green at attempt 1. Job "Remote helper e2e (linux-x64)" (147687227374), step "Record the
beta.32 capture run (plan 2.1.3-beta.32, lane L11.1: facts F11, F13, F14, F15)". The same at
both widths and both ways (four recordings, every step reached):

- 80 columns: `b32 capture: border border-name-claude-80 (80 columns) ready-empty: top border
  row " B32-HEAD n009 ... n064 n069 n0<ellipsis> <rule>"; 80 characters (80 code points),
  indent 1, leading rules 0, spaces before the name 0, name drawn 77 of 200 characters (cut at
  its end), ellipsis yes, spaces after 1, trailing rules 1, trailing spaces 0`.
- 120 columns: the same with 120 characters and 117 of the name drawn.
- `/rename` keeps the whole name (its answer row: "Session renamed to:" and all 200
  characters); the border draws it cut, as `--name` does. Before `/rename` the top border is a
  plain rule.

So Claude Code fills the row. The run before the name is the row's width less the name and
three cells, so a name longer than the row is drawn with no rule before it: a space, the
name's first `width - 4` characters, an ellipsis (U+2026), a space, one rule. The agent name
L16 measured (103 rules, 14 characters, 120 columns) fits the same count, and so do the four
rules on the owner's screen (a name of `width - 7`).

The four recordings and the run's capture-claude.json are committed byte for byte in
tests/fixtures/b32-capture/linux-x64-border-name/ (README updated). They were read decoded
before the commit: the stream with its escapes out and its rows joined, and each screen
joined. No user, host or account name, address, key or e-mail address was found.

### What changed

- src/shared/claude-screen.ts:168, TOP_BORDER_ROW_RE: also takes the two shapes as drawn,
  and no wider. At the row's start, a run of one to seven rules before a name (BORDER_NAME), or
  no rule before a cut name (CUT_NAME, :141, its ellipsis last); then a space and exactly one
  rule. The eight-or-more form is unchanged. The bottom border stays plain. Every other reader
  of the rule takes the change with no edit of its own: the Watchdog (patterns.ts isChromeRow
  and isTopRuleRow), the right-click input area (terminalInput.ts), and through
  readClaudeScreenWhy the prompt buttons, Announce, canvas markers, the status strip and the
  clipboard paste's reading.
- tests/integration/b32-capture-border.ts (new): replays a recording to a mark and reads it
  through readXtermScreen, the reader the app's terminal view gives Claude Code's readers, with
  each row's cells (screenAtMark :33, topBorderOf :81).
- tests/unit/shared/claude-screens.ts:691: cutTopBorder (the measured row), the owner's footer
  row and agent rows (:704, :706) and ownerFooterScreen (:710). The agent rows are drawn two
  columns in with a bar of 20 cells, as 2.1.332 drew a workflow agent's row in capture run
  48072645785 (F13, mark workflow-main-ended). That settles L18's guess of where those rows sit.

### Tests and mutants

tests/unit/shared/claude-screen-border-name.test.ts (69 tests, 25 before):

- :196, the four recordings, both marks each: the replay equals the screen the driver kept,
  and the top border row is ` <first width-4 of the name><ellipsis> <rule>`, cell for cell
  (width cells, each one wide). It reads as the top border, and the screen reads ready, empty
  or with the typed text. Also: /rename took the name whole; before it the border is plain.
- :238, the owner's footer: "  <mode> auto mode on . 7 background tasks . <down> to manage", a
  blank row, three "  <ring> stage-3-2-task  <bar>  0/1 . 30m39s . <down> 89.7k tokens" rows.
  It sits under the measured border (the 120- and 80-column rows as recorded, and the owner's
  name in that shape) and under four rules before the owner's name, empty and typed. Ready,
  with 4 rows under the box.
- :97, runs of seven, four (120 and 80 columns) and one rule before a name. L18's negative
  "a name one past the row's full width: seven rules before it" became one of them: Claude
  Code draws exactly that.
- :266, fifteen rows that must still not read at the long name: a long rule with the cut name
  in its middle; a long rule followed by prose; a markdown table's border and row; a picker's
  frame with and without a title; no rule before a name that is not cut (the shape of prose
  ending in a rule); the ellipsis inside the name; a cut name with two rules after it, with no
  space before the rule, with no space at the row's start, or two columns in; a rule inside a
  cut name; four rules two columns in, or with two rules after the name. Also: the measured row
  as the bottom border, and three rows past any width read at once.
- :308, each other reader at the measured border: the Watchdog's draft, retry and window,
  the right-click input area, the clipboard paste's reading and the update notice.

L18's rule put back (the base line, byte for byte): 26 of 69 red. That is every recording at
its border assertion, every owner's footer case, the runs of one to seven, and every other
reader. Each of six rules one step wider turns a pinned negative red: the ellipsis not
required (2 red), the short run drawn up to two columns in (1), one to three rules after the
short forms (2), the cut name drawn further in (1), text after the ellipsis (2, one of them the
backtracking bound), no space at the row's start (1). The file was restored by byte check each
time.

Other files that name the rule or import a changed file (31 files, 1555 tests), the WP1 gate
before and after them (8 of 8), the typecheck and the CI guards: green on this PC.

### ADR-009 notes for #320

None of the files is on ADR-009's path list, and no IPC, preload or main-process handler
changed. One point for the pre-stable round: the readers that decide when the app types into a
session take a top border with a short run, or none before a cut name, as they took one of
eight or more. That covers prompt buttons, Announce, canvas markers, the status strip, the
Watchdog's retry and the right-click paste area. A program that draws a prompt box's shape
could already draw a plain one, so nothing new is trusted. The rule stays linear in the row's
length; three 100,000-character rows are read at once in the tests.

### Hand-over to L10 (the orchestrator's surfaces; not this lane's files)

- The beta.31 known-issues entry L18 handed over ("a Claude Code tab whose name is longer than
  80 characters"): the workaround holds, but the name to stay under is shorter than the row
  less eleven characters, not 80. Suggested words: "On 2.1.3-beta.31, a Claude Code tab whose
  name is long reads as having no prompt box. ... Workaround: give the session a short name
  with /rename, or type the prompt yourself."
- The changelog line from L18 covers this lane too: a long name now also means a name near or
  past the row's width, as Claude Code draws it.

### Open points

- Not recorded: a name that fits the row with fewer than eight rules before it (from
  `width - 10` to `width - 3` characters). The one-to-seven runs are read from the drawing rule
  the two recordings and the owner's screen share. With no rule at all and no ellipsis (a name
  of exactly `width - 3` characters, if Claude Code draws it whole), the row has the shape of
  prose ending in a rule, and is not read. So at exactly one width per name the prompt is
  refused ("Not sent: prompt not found"). To settle it: one capture with names of `width - 3`,
  `width - 4` and `width - 7` characters at 80 and 120 columns.
- Only a Linux x64 runner's terminal was recorded; no Windows or macOS frame.
- The owner's agent rows start with U+25CB as the report gives them; 2.1.332 drew U+25EF in
  the F13 recording. The reading does not depend on it.
