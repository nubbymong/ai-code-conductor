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

### What changed

- `src/main/watchdog/patterns.ts`: `readSubflowRows` (the rows below the input box's
  bottom rule, in the pane's last 30 rows; at most 16 kept, a row read to 1000
  characters, a time text kept to 32) and `nextSubflowTrack` (one scan's step), pure.
- `src/main/watchdog/watchdog-manager.ts`: `evaluateSubflows` at every scan, guarded on
  its own; one push per pass; `claudePane` holds the one provider check the monitors
  read had, so both reads share it (no new name check for the ratchet).
- `src/shared/service-health.ts`: `hasSubflows` on the session's monitor row.
- `src/renderer/stores/sleepStore.ts`: the moon skips a flagged session.
- `src/renderer/stores/activeStore.ts`: `subflowIds` from the health push, seeded once
  from the current snapshot, cleared at teardown.
- `src/renderer/components/sidebar/SessionRow.tsx`: one line, the working mark shows
  for either set.

No new text on any screen.

### Fact F14, as this lane uses it

From the capture run's frames (`tests/fixtures/b32-capture/linux-x64/f13-claude-120.json`,
run 48072645785, Claude Code 2.1.332): the rows are redrawn every second while their
time is under the hour, while the main turn is idle; the spinner rows (opening with
U+2736 or U+273B, or a plain "*") sit above the box. Replayed through the Watchdog at
their recorded times on a fake clock, the flag is set at the first scan after a row
appears, holds while the agent and the workflow run, drops at the first scan after the
agent's row goes, and drops within one scan of 120 s after the finished workflow's row
stopped changing.

F14's fourth question, what one read of the rows costs: one timing line in the unit run,
`B32 F14 one read of the rows: <n> ms per session per scan`, printed by
`tests/unit/main/watchdog/watchdog-subflows.test.ts`. On the lane's PC it read 0.479 ms
(200 scans of one session, the pane's last 200 rows read and its rows parsed).

Not measured: the per-minute format past the hour. No recorded row passed 2m 31s, so
how often such a row redraws is inferred. The tests draw the owner's row ("1/2 - 2h17m -
657.1k tokens") into a captured screen once a minute, for ten minutes, at the 5 s and the
30 s scan: the flag never drops. v1's rule (a change between two scans) drops it on about
half the 30 s scans and most of the 5 s ones.

### Tests

- `tests/unit/main/watchdog/subflow-rows.test.ts`: the captured screens, spinner chrome
  and look-alikes, time shapes, the bounds, the flag's steps, the owner's row at both
  scan intervals and three phases.
- `tests/unit/main/watchdog/watchdog-subflows.test.ts`: the captured frames at both scan
  intervals, the owner's row for ten minutes with one push, rows that stop or go, the
  read while not silent, one push per flip, the sleep store skipping a flagged session
  with a 30 s silence window, spinner chrome, the timing line.
- `tests/unit/renderer/subflows-awake.test.tsx`: the sleep store, the active store's
  push and seed, the card's working mark and what outranks it.

Red before: on the lane base the three files fail 56 of 60 (the 4 that pass are the
"no flag" controls). Each of 19 mutants turns at least one test red: the v1 rule, the
read only while silent, an appearing row not a change, no push on a flip, a push at
every scan, sleep not skipping, the card line reverted, any glyph opening a row, no
bottom-rule anchor, each bound removed, a strict window, rows gone keeping the flag, the
store taking no push, the read skipped, and the three chrome mutants below.

### A pre-existing bug, fixed: the task list hid a live limit banner

F14 also found the Watchdog kept these rows as content. The usage-limit check reads the
last 12 rows of content, after the chrome walk drops the furniture under the last
content row, and the task list sits under the box. With three task rows and a status
line (four without one) a live session-limit banner right above the box fell out of the
window, and the retry never fired. The main row and the task rows are now chrome
(`patterns.ts`, `TASK_LIST_MAIN_ROW` and `TASK_LIST_ROW`), anchored to the indent, the
circle glyph and, for a task, its time. A flush-left "Agent ... finished" row stays
content, and a stale banner behind later work stays out. Tested on the captured screen
with 0 to 16 task rows, with and without a status line; red with either entry out.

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
  another way) is not read, and the session reads as before.
