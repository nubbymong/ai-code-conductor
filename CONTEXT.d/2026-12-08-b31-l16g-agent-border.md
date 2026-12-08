## 2026-12-08 -- beta.31 lane L16g: the agent-named top border in the input area and the Watchdog (planning #544 part 2)

Premise: the owner approved the beta.31 scope on 2026-12-07 ("Yes") and plan v4 the same day
(canvas review R1, 07:29Z, "Approved"). Lane L16 let a tab start with --agent and taught the
screen reading (src/shared/claude-screen.ts) the top border Claude Code 2.1.332 then draws: a
run of rules, the agent's name, one to three rules at the row's end. L16's fragment named two
other readers of the screen that still took only a plain rule as the prompt box's border. This
lane fixes both, and one more place in the second reader's file found on the way (the standing
rule of 2026-11-01: a pre-existing fault found on the way is fixed, not listed).

### What changed

- src/shared/claude-screen.ts:140 exports TOP_BORDER_ROW_RE. No rule changed: the line differs
  from the lane base only by the word export. Both readers now use that one pattern; there is
  no third copy of it.
- The right-click input area, src/renderer/utils/terminalInput.ts: isInputTopBorderRow (:188)
  takes a border row or the named top border; the search above the cursor uses it (:202), the
  search below keeps isInputBorderRow, so a name in the bottom border is no border. Before, on
  an --agent tab only the cursor's row was the input; and with a rule in an answer within 12
  rows above the box, the input area reached up over the answer, so a classic right-click on
  the answer pasted.
- The Watchdog, src/main/watchdog/patterns.ts: isTopRuleRow (:469) takes RULE_ROW or the named
  top border, at the three places that read the box's top rule: the current turn's draft check
  (:476), the live input box's top (:773) and the rule above a caret row (:777). The box's
  bottom rule (:772) stays RULE_ROW. Before, on an --agent tab a draft under the named border
  read as a message you sent, so an overload or safeguard error above it was dropped; and the
  live box was not found, so the message you sent above an empty prompt read as a draft (every
  retry deferred), while a draft at the ASCII prompt, or a draft wrapped onto a second row, was
  not read, and the retry would have been typed onto it.
- Found on the way, same file: the chrome walk. isChromeRow (:121) counts the named top border
  as furniture, as a plain rule is, but only right above the prompt row; contentTailRange
  (:138) and the /usage-credits backstop (:317) use it. Before, on an --agent tab every window
  ended at the box's top border, so a task list under a live limit banner, or under the
  working footer, pushed it out of the window (the shape CHROME_LINE was built for), and the
  backstop never fired. A row of that shape anywhere else, a name in the bottom border
  included, stays content.

### Tests and mutants

- The rows come from L16's fixtures, one source (tests/unit/shared/claude-screens.ts):
  READY_AGENT_NAME_IN_TOP_BORDER and TYPED_AGENT_NAME_IN_TOP_BORDER (the real screen of run
  47954513018), and the negatives AGENT_NAME_IN_BOTTOM_BORDER and TITLED_RULE_ABOVE_PICKER.
- tests/unit/renderer/terminal-input.test.ts, 7 tests: 3 red before the fix (the box pastes on
  both borders, an answer's rule above does not stretch the area, the terminal wiring).
- tests/unit/main/watchdog/patterns.test.ts, 9 tests for the top rule (4 red before the fix)
  and 6 for the chrome walk (4 red before the fix).
- Mutants, each file restored by byte check: each reader back to the plain rule (renderer 3
  red; Watchdog 4 red; chrome walk 4 red); the Watchdog sites one at a time (current turn 1,
  live box top 3, rule above a caret row 1, backstop 1); each reader taking a named bottom
  border (renderer 1 red; the box's bottom rule 1 red; the chrome walk taking the row anywhere
  2 red).
- Every unit test that imports a changed file, and those that reach them through
  claude-screen's readers, ran green here (20 files), with the typecheck, the repo guards and
  the legacy gate first and last. The lane's one CI dispatch is in its report.

### ADR-009 notes for #320

None of the three files is on ADR-009's path list. Both readers decide when the app acts on a
session's screen (where a blind paste may land; when the Watchdog types its retry), so the
pre-stable round may take these lines:

- Output drawn as a rule that ends in a name, right above a row that starts with a prompt
  glyph, within reach of the cursor: does it widen the right-click paste area, or make the
  Watchdog read a stale row as the live input box or as the current turn's start?
- The chrome walk: can such a row, drawn by a program above a prompt-like row, strip real
  output from the window so that a stale limit banner or a stale error reads as live?

### Open points

- For L11b (the orchestrator's surfaces): a changelog line such as "On a tab started with
  --agent, a right-click on the prompt box's border pastes again, and the Watchdog reads the
  prompt box there as it does on any other tab." No known-issues entry is needed: nothing
  ships with a workaround.
- The end-to-end and live specs that import the screen reading run in CI and on real hosts
  only; none of them was run here.
