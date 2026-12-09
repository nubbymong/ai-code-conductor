## 2026-12-08 -- beta.32 lane L18: a session name of any length in the prompt box border (planning #568)

Premise: the owner reported on beta.31, 2026-12-08: "Another bug cant send a command prompt
now". The screenshot shows a Claude Code tab with its prompt box drawn and taking keys, and the
bar saying the prompt was not sent because the assistant was showing a question of its own. No
question was on the screen. Claude Code draws the session's own name at the right end of the
prompt box's top border, and the reading took a name there of at most 80 characters. The tab's
name was 108 characters, so the screen read as no prompt box. Since beta.31 (#544 part 2, L16.4)
a prompt button and Announce type only while the prompt box is up, so every one of them was
refused on that tab. It joins beta.32 under the owner's standing rule for bugs (2026-11-01).

### What changed

- src/shared/claude-screen.ts:132, BORDER_NAME: the name is read at any length the row holds
  (no count; the row is the bound). TOP_BORDER_ROW_RE (:148) keeps its shape: a run of eight or
  more rules, a space, the name, a space, one to three rules. Every other reader uses that one
  rule and takes the fix with no change of its own: the Watchdog (patterns.ts isChromeRow and
  isTopRuleRow), the right-click input area (terminalInput.ts isInputTopBorderRow), the canvas
  marker typing and the clipboard paste (both through readClaudeScreenWhy), and the holder's
  readings (run-screen.ts). None takes a row it refused before for a reason: the rows newly
  read are top borders whose name is over 80 characters, in the same shape as before.
- claude-screen.ts:373, claudeNotReadyWhyOf: a why word handed over as a value, read back only
  as a word CLAUDE_NOT_READY_WHYS lists.
- src/main/providers/claude/run-screen.ts:123, promptNotUp, used by claudePromptRefusal (:156):
  a refusal for a reading that is not a question carries its why word beside the reason
  `prompt-on-screen` (no-prompt-box, footer-too-tall, not-footer-row, vim-mode, scrolled-back,
  and no-rows when nothing was read). A question or a picker (blocking-words, blocking-row)
  is the bare reason, which already says a question was on the screen. The shared answer type
  names no why word, so it rides beside it, as a sent answer's leftOut count does. Every refusal
  logs one line with the why word and the row counts (:128), never screen text.
- src/renderer/components/CommandBar.tsx:76 and :92: the bar's not-sent note is a state and one
  to three words (the owner's rule of #565): "Not sent: question on screen", "Not sent: prompt
  not found", "Not sent: vim mode", "Not sent: scrolled back", by the why word; the other
  reasons take the same form (session busy, text too tall, check the prompt, text refused,
  session not running). promptButtonNote (:114) reads a why word only beside
  `prompt-on-screen`.
- The canvas notices' words map (the other agent CLI's canvas notes) is unchanged: its words for
  `prompt-on-screen` are not the sentence the owner saw, and there that reason is only ever a
  question read on the screen.

### Tests and mutants

- The owner's screen is a fixture, tests/unit/shared/claude-screens.ts:663
  (OWNER_LONG_NAME_TYPED): the 108-character name in the top border, text at the prompt, the
  auto mode footer with two background tasks, a blank row, one background agent's row. The
  middle of the footer row, which the report leaves out, and the screen's width (160 columns)
  are filled in; the agent's row is drawn two columns in, as the other footer rows are.
- tests/unit/shared/claude-screen-border-name.test.ts, 25 tests: the owner's screen, names of
  79, 80, 81, 120 and the row's full width (and of one character), seven negative shapes at a
  long name, a long name in the bottom border, a 100,000-character row read at once, and each
  other reader of the rule (the Watchdog twice and its window, the input area, the clipboard
  paste's reading, the update notice).
- tests/unit/main/claude-prompt-border-name.test.ts, 23 tests, through the real session input
  module, run screen, marker chain and renderer half: prompt button Send and Type it only on
  the view and on the holder, Announce, canvas markers, the clipboard paste's reading, and the
  refusal's why word and log line for each reading.
- The 80-character bound put back (the base's line, byte for byte): 11 of 25 and 9 of 23 red,
  the doors answering `prompt-on-screen` with why no-prompt-box, the owner's beta.31 state.
  The refusal's why dropped: 11 red. A why carried for a question: 2 red. The bar ignoring the
  why word: 6 red. Each file restored by byte check.
- Updated: claude-dev-channels-gate.test.ts (three refusals that are not a question name their
  why word), commandbar-focus-handoff.test.tsx (the new words, and a note for each why word),
  app-knowledge.test.ts:2605 (it pinned the bar's old words for the not-drawn case).

### ADR-009 notes for #320

None of the files is on ADR-009's path list, and no IPC handler or preload line changed. Two
points the pre-stable round may take:

- The prompt button's answer from main to the renderer gains a `why` field on an existing
  channel. The renderer reads it only as a listed why word, and only beside
  `prompt-on-screen`; anything else is not read.
- The top border rule now takes a name of any length. The readers that decide when the app
  acts on a screen (where a right-click pastes; when the Watchdog types its retry) take the
  same shape as before at a longer name. The rule stays linear in the row's length (no nested
  quantifier), and a test reads a 100,000-character row at once.

### Review round (one Opus review of the lane, every finding answered)

- run-screen.ts promptNotUp: the log line for a reading that never came said "no answer from the
  session's view" also when a held tab's holder screen was the one that could not be read. It
  now says "no reading of its holder's screen" for a held tab, and keeps the view's words for
  the view. Test: a held tab whose holder's screen throws (red with the held flag forced off).
- Tests for the doors the hand-over names: the status strip's Compact, model and effort
  (typeAtClaudePrompt) at the owner's screen, typed at the empty prompt and held back, with
  their own words, at one holding text (red with the 80-character bound put back). Until
  now canvas markers, the paste's reading and the Watchdog were pinned; the strip was not.
- Mutants, each file restored by byte check: the held flag forced off, 1 of 25 red in
  claude-prompt-border-name.test.ts (the holder log); the 80-character bound put back, 10 of 25
  red (the 9 of before and the strip).
- The same reader is also behind the Switch account note's end check (SwitchAccountChoice.tsx,
  claudeWentOn): on a tab named past 80 characters it never saw Claude Code go on.

### Hand-over to L10 (the orchestrator's surfaces; not this lane's files)

- Known issues and workarounds (app-knowledge.ts), for beta.31: "On 2.1.3-beta.31, a Claude Code
  tab whose name is longer than 80 characters reads as having no prompt box. Every command bar
  prompt button and Announce is refused there (the command bar says a question is on the
  screen), canvas notes wait and are dropped after two minutes, the status strip's Compact,
  Model and Effort type nothing, and a pasted picture is reported as not shown. Workaround:
  give the session a name under 80 characters with /rename, or type the prompt yourself."
- Feature Guide, the paragraph on prompt buttons (app-knowledge.ts, "On Claude Code it goes in
  only while Claude Code's prompt box is on the screen"): it says the command bar speaks only
  when Claude Code shows a question. Since beta.32 it names what it read, in a few words: Not
  sent: question on screen; Not sent: prompt not found; Not sent: vim mode; Not sent: scrolled
  back.
- Changelog: "The command bar's prompt buttons and Announce work again on a Claude Code tab
  named past 80 characters. Canvas notes, the status strip's Compact, Model and Effort, and a
  pasted picture's check now work there too. A prompt that is not sent says why in a few words."
- One more sentence, in the same pass as the #565 words: the note on a sent prompt in
  CommandBar.tsx (promptButtonNote) is still "The prompt was sent without N characters the
  session could not take (an emoji, say)." app-knowledge.ts quotes it word for word and
  app-knowledge.test.ts:2566 and :2567 tie the two, so the bar, the quote and the test change in
  one commit (a state, for example "Sent without 1 character"); Announce's note in
  commandBroadcast.ts says the same thing in its own words.
- app-knowledge.test.ts:2605 is a one-line edit of this lane in a file L10 also works in (it
  pinned the bar's old not-drawn words): expect a merge conflict there.

### Not in this lane's files (routed, with the change)

- src/renderer/lib/commandBroadcast.ts:233 and :286: Announce's note counts every
  `prompt-on-screen` answer as "busy or ended". That covers a question on the screen and, since
  this lane, a prompt not found, vim mode and scrolled back, so it names a cause that was not
  read (the fault #568 fixes for the single press). Change: tally an answer with a why word
  (claudeNotReadyWhyOf on the answer's why) apart from busy and ended, in the same few words
  ("1 question on screen", "1 prompt not found"), and pin it in command-broadcast.test.ts.
- src/renderer/lib/askConductor.ts:222-223: the not-delivered map keeps the long sentences. The
  cause named there is right (the other agent CLI reads a question); the words are #565's, in
  the Ask Conductor pre-stable review (#548).

### Open points

- Not measured, and not measurable from this lane (it would need Claude Code run on a machine,
  and the live check that does it, tests/live/remote-extra-args.live.ts, is not this lane's
  file): the owner's screen is three guesses (the width, 160 columns; the middle of the
  footer row; the agent's row drawn two columns in), and what Claude Code draws when a name is
  too long for the row. A 108-character name keeps the border's eight-rule run only from 119
  columns on; below that, or with the agent's row at column 0, the owner's tab is still
  refused, and the bar now says "Not sent: prompt not found", not a question. To measure
  before the cut, on the remote helper e2e job (it already records agent-first-screen at 120
  columns, one trailing rule, the name after 103 rules): start the session with the owner's
  108-character name, record the top border at 120 and at 100 columns and a screen with one
  background agent's row, pin the rows in tests/unit/shared/claude-screens.ts, and if fewer
  than eight rules are drawn before a long or a cut name, take the measured shape into
  TOP_BORDER_ROW_RE.
- A name cut with an ellipsis reads as any other name; a border with fewer than eight rules
  before the name does not read, as before.
