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

### Open points

- For L10 (the orchestrator's surfaces), a known-issues sentence for beta.31: "On 2.1.3-beta.31,
  a Claude Code tab whose name is longer than 80 characters refuses every command bar prompt
  button and Announce, and the command bar says a question is on the screen. Workaround: give
  the session a name under 80 characters with /rename, or type the prompt." And a changelog
  line: "A command bar prompt button and Announce work again on a Claude Code tab with a long
  name, and a prompt that is not sent says why in a few words."
- Not in this lane's files: src/renderer/lib/askConductor.ts:223 keeps the long sentence for
  Ask Conductor (there the reason is a question read on the screen, so the cause is right; the
  sentence is #565's). commandBroadcast.ts counts a `prompt-on-screen` session as "busy or
  ended" in Announce's note. tests/unit/renderer/paste-hint-tone.test.tsx:33 keeps the bar's
  old session-gone sentence as a sample note (it still warns).
- Not measured: what Claude Code draws when a name is too long for the row. A name cut with an
  ellipsis reads as any other name; a border with fewer than eight rules before the name does
  not read, as before.
