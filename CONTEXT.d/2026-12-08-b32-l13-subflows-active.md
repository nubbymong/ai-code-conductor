## 2026-12-08 -- beta.32 lane L13: a session whose sub-flows run counts as active (aicc_planning #562, D52)

Plan 2.1.3-beta.32, lane L13 (D52, section 3.9). The owner, 2026-12-08: a session
whose main turn has ended while its background workflows or agents run read as asleep
(the moon), and lost its working mark. Sleep came from the Watchdog's `silent` alone,
with `hasMonitors` the only exemption; the working mark needs output in the last 2.5 s,
and a sub-flow's time past the hour ("2h17m") changes once a minute.

### The rule (D52)

Claude Code lists each background agent and workflow under its input box, below the
status line and the mode footer: an indented row opening with a large circle (U+25EF;
a filled circle, U+25CF, for the row being viewed, which is "main" when none is), with
an elapsed time that counts up ("0s", "2m 30s", "2m10s", "2h17m").

- At every Watchdog scan, silent or not, the rows of each Claude Code session are read
  and their time texts kept, with the moment one last changed. Rows that appear count
  as a change.
- The flag (`hasSubflows`, beside `hasMonitors`) is true while rows are on screen and
  that moment is no more than 120 s old: a minute (a row past the hour), plus 30 s (the
  Watchdog's longest scan), plus 30 s for a scan that runs late.
- A flip of the flag fires one health push for the pass, as a flip of `silent` does
  (one push when both flip).
- Sleep skips a flagged session; the card's working mark holds for it.
- Remote tabs (SSH, and tabs through the session helper) feed the same Watchdog, so the
  rule serves them too. `ui-detection.ts` is not touched.

Which rows are read (the task block). The recorded layout under the box's bottom rule is
the status line, the mode footer, a blank row, then the block: "main" (when it is drawn)
and one row per task. The block is the run of blank rows and circle rows at the pane's
bottom; the first row that is neither (the footer) ends it, and only rows in it that
hold a time are read. So a status line of the user's own that opens with a circle and
holds a minute count (a circle, "feat/login", "last commit 12m ago") is not read as a
task row. A run that starts right under the rule, with nothing between the box and the
block, is the status line's place and is not read either. The block opens with a blank
row, as every recorded screen draws it (footer, blank row, block): a run that opens
with a circle row right under any other row is the last line of a status line of two
lines or more with no footer under it, and is not read (lane L9cn; before, the probe of
the rule, a line "repo main", a line that opens with a circle and holds "12m ago", and
nothing under it, read one row with the time "12m"). A row's key keeps the digits
of its name and masks its time, its progress count, its token count and its bar; rows
that read the same share a key and are told apart by their times, each time at the last
scan used once.

### What changed

- `src/main/watchdog/patterns.ts`: `readSubflowRows` (the task block under the input
  box's bottom rule, in the pane's last 30 rows; at most 16 kept, a row read to 1000
  characters, a time text kept to 32) and `nextSubflowTrack` (one scan's step), pure.
- `src/main/watchdog/watchdog-manager.ts`: `evaluateSubflows` at every scan, guarded on
  its own, reading the screen's rows plus the 30 rows the reader looks at (not the whole
  200-row window); one push per pass; `claudePane` holds the one provider check the
  monitors read had, so both reads share it (no new name check for the ratchet).
- `src/shared/service-health.ts`: `hasSubflows` on the session's monitor row.
- `src/renderer/stores/sleepStore.ts`: the moon skips a flagged session.
- `src/renderer/stores/activeStore.ts`: `subflowIds` from the health push, seeded once
  from the current snapshot, cleared at teardown.
- `src/renderer/components/sidebar/SessionRow.tsx`: one line, the working mark shows
  for either set.

No new text on any screen.

### What the flag changes at the default silence window

Be exact about this, because the first handover lines claimed more. A row whose time
changes is PTY output, and the Watchdog resets its idle clock on any output outside the
activation grace (`feedData`). At the default window (120 s):

- A session whose rows are redrawn (every second under the hour, once a minute past it)
  is never silent, so it gets no moon with the flag or without it.
- A session whose rows stop being redrawn loses the flag 120 s after the last change,
  which is when silence sets; the moon comes then, as before.
- So the visible gain at the default window is the card's working mark, held between
  once-a-minute redraws (its own rule needs output in the last 2.5 s).
- The sleep skip decides the outcome only when the silence window is set shorter than
  the rows' redraw gap (tested: a 30 s window with a row that changes once a minute), or
  when a redraw lands inside the activation grace (a click or a resize repaint).

The moons the owner reported in #562 (a session at 29m, one at 3h) are therefore not
explained by this rule. If the rows were redrawn on that machine, the sessions could not
have gone silent at the default window. Either the silence window there is shorter, or
Claude Code did not redraw the rows while the main turn was idle, or those sessions
showed no rows. Plan 3.9 names this contradiction ("should keep a session inside the
120-second silence window, yet the owner saw moons"); F14 shows the rows are redrawn
every second under the hour in the recorded run, and this lane cannot settle the rest.
Owner check after the update, with the Watchdog on: one session with a sub-flow running
under the hour and one past it, the main turn ended. The card should keep its working
mark, and show no moon. If a moon still comes, the rows are not redrawn there; the
fallback is the sub-flows' hook events (plan 3.9), which this lane does not build.

### Fact F14, as this lane uses it

From the capture run's frames (`tests/fixtures/b32-capture/linux-x64/f13-claude-120.json`,
run 48072645785, Claude Code 2.1.332): the rows are redrawn every second while their
time is under the hour, while the main turn is idle; the spinner rows (opening with
U+2736 or U+273B, or a plain "*") sit above the box. Replayed through the Watchdog at
their recorded times on a fake clock, the flag is set at the first scan after a row
appears, holds while the agent and the workflow run, drops at the first scan after the
agent's row goes at the 5 s scan (at the 30 s scan the 16 s gap between the agent's row
and the workflow's falls between two scans and is not seen), and drops within one scan
of 120 s after the finished workflow's row stopped changing.

F14's fourth question, what one read of the rows costs: one timing line in the unit run,
`B32 F14 one read of the rows: <n> ms per session per scan`, printed by
`tests/unit/main/watchdog/watchdog-subflows.test.ts`. The first build read the whole
200-row window and measured 0.479 ms on the lane's PC (CI: 0.555 and 0.740 ms); the scan
now reads the screen's rows plus 30, and the same line reads 0.22 to 0.27 ms on the PC
(200 scans of one session). The CI figures of the narrower read are in the log of the
lane's final CI run, not recorded here.

Not measured: the per-minute format past the hour. No recorded row passed 2m 31s, so
how often such a row redraws is inferred. The tests draw the owner's row ("1/2 - 2h17m -
657.1k tokens") into a captured screen once a minute, for ten minutes, at the 5 s and the
30 s scan: the flag never drops. v1's rule (a change between two scans) drops it on about
half the 30 s scans and most of the 5 s ones.

### Tests

- `tests/unit/main/watchdog/subflow-rows.test.ts`: the captured screens, spinner chrome
  and look-alikes, a status line shaped as a task row, the task block's ends, time
  shapes, the bounds, the row key (digits kept, moving fields masked), the chrome walk
  and the reader agreeing on what a task row is, the flag's steps, rows that share a key,
  the owner's row at both scan intervals and three phases.
- `tests/unit/main/watchdog/watchdog-subflows.test.ts`: the captured frames at both scan
  intervals, the owner's row for ten minutes with one push, rows that stop or go, the
  read while not silent, one push per flip, the sleep store skipping a flagged session
  with a 30 s silence window, spinner chrome, a status line shaped as a task row for an
  hour (no flag, no push) and beside a frozen task row (the flag drops 120 s after its
  last change), a Claude Code tab over SSH and one through the session helper, what a
  scan reads of the pane, the timing line.
- The remote-tab test of the other CLI under `tests/unit/main/watchdog/` (the file that
  already covers that CLI's tab through the session helper): its tab carries no flag
  with the same pane that flags a Claude Code tab (the provider check).
- `tests/unit/renderer/subflows-awake.test.tsx`: the sleep store, the active store's
  push and seed, the card's working mark and what outranks it.

Red before, measured on the lane tip against the lane base's six source files
(`627cf4870`): the four test files above hold 107 tests and 90 fail (subflow-rows 64,
watchdog-subflows 16, subflows-awake 8, the provider-check case 1); the 17 that pass are
the "no flag" controls. The first round's figure (56 of 60) counted only the three files
as they stood before the chrome fix's tests. The review round's new tests, against the
first round's source: 13 fail of the 95 in the three Watchdog files (the provider-check
case and the pin of a narrow window's lower bound pass there, and are red under their
own mutants). Each of 19 mutants of the first round turned at least one test red (the v1
rule, the read only while silent, an appearing row not a change, no push on a flip, a
push at every scan, sleep not skipping, the card line reverted, any glyph opening a row,
no bottom-rule anchor, each bound removed, a strict window, rows gone keeping the flag,
the store taking no push, the read skipped, and three chrome mutants). Each of 11 more
turns one or more red: every row under the rule read, a block right under the rule read,
the block running only through rows with a time, the key masking every number, times
compared as a set, a row compared with the first time of its key only, a scan reading
the whole window, the provider check removed, the chrome entry consuming the first
character, a Claude Code tab over SSH not watched, a scan reading only 30 raw rows.

### A pre-existing bug, fixed: the task list hid a live limit banner

F14 also found the Watchdog kept these rows as content. The usage-limit check reads the
last 12 rows of content, after the chrome walk drops the furniture under the last
content row, and the task list sits under the box. With three task rows and a status
line (four without one) a live session-limit banner right above the box fell out of the
window, and the retry never fired. The main row and the task rows are now chrome
(`patterns.ts`, `TASK_LIST_MAIN_ROW` and `TASK_LIST_ROW`), anchored to the indent, the
circle glyph and, for a task, its time. The chrome entry and the reader share one row
shape (`SUBFLOW_ROW`, which looks at the row's text and does not consume it), so a row
whose time opens its text (a circle, then "5s task") is furniture too. A flush-left
"Agent ... finished" row stays content, and a stale banner behind later work stays out.
Tested on the captured screen with 0 to 16 task rows, with and without a status line;
red with either entry out.

### ADR-009 note for #320

- A13 (plan section 7): screen text decides "active". A program that prints look-alike
  rows below a rule keeps a card awake and holds its working mark. Cosmetic only: the
  flag types nothing and starts no retry. The read is bounded (30 rows looked at, 16
  kept, 1000 characters a row, 32 a time text, one key of 160).
- The chrome fix touches what the usage-limit retry reads. Look-alike task rows at the
  bottom of a pane let the 12-row window reach the rows above them, as any furniture
  does; a program that can print rows there can already print a banner there, so it
  gains nothing it did not have.
- No IPC channel, preload member, PTY argument, credential path, updater or
  `webPreferences` is touched. Nothing in the SSH statusline blast radius is touched.

### Known limits

- The flag rides the Watchdog, as the moon does: with the Watchdog off (its default)
  neither changes, and the working mark is the 2.5 s output rule alone.
- A row of an unrecorded shape (a glyph other than the two circles, a time written
  another way) is not read, and the session reads as before. So is a layout of an
  unrecorded shape: the block is read only when something (the mode footer, or the
  status line) sits between the box's bottom rule and it, and only when it opens with a
  blank row; a task row straight under the footer, with no blank row between, is not
  read (it reads fewer rows, as the session did before the flag). A row between task
  rows that is not a circle row (a "+3 more" line, say) ends the block there, and only
  the rows under that row are read. Best effort, not a proof: a layout nobody recorded
  that draws a blank row before a circle row that holds a time can still read a row that
  is not a task's, and only for the card's working mark (cosmetic, A13).
- Rows already on screen when the Watchdog starts count as appearing, so a session can
  read as active for up to 120 s after an app restart (a finished workflow's frozen row
  included). Cosmetic.
- The read of the rows is Claude Code's alone (`claudePane`); the other CLI's sessions
  get no flag.
