## 2026-12-23 -- Each terminal setting says which assistants it reaches (#875, lane WHEL43 PR 2)

Why: four switches in Settings, General, Terminal reach Claude Code sessions
only, and the page did not say so for each. The one that mattered most was
"Classic terminal copy/paste", whose name did not say what it does: with it on a
Claude Code session leaves the mouse and the history to the terminal, and a
Codex session starts as if the switch were not there.

What changed:

- One list of the Terminal settings in `src/renderer/providers/core`: four that
  act on a session's start or screen, and those the app acts on itself for every
  tab (cursor, GPU rendering, font, the two session helper switches).
- Each renderer package answers for each of the four (`terminalSettings`):
  reached, or what it does instead. Claude Code: all four. Codex: none.
- The page writes one line under each of the four from those answers
  (`terminalSettingReach`), in the same look, and only where an assistant in use
  is not reached (`harnessesInUse`): with Claude Code alone in use, nothing.
- "Classic terminal copy/paste" now reads "Select and right-click to copy,
  instead of the assistant taking the mouse". The stored key, the order of the
  switches and their defaults are unchanged. The long help under it and under
  the two switches below it is cut to one sentence each, without version
  numbers; that clicking to expand is off with the copy switch on is now said in
  the guide.
- ADR-045 amended; `tests/unit/architecture/terminal-feel.test.ts` holds the
  list, the answers (against the names in each main package's code) and the page.

Nothing in a launch changed.

Known limits: the line for Codex describes a Codex that draws its own screen and
takes the mouse. An older one that does not, or one set to Scrollback in its own
/tui, is given the app's own right click, which follows the copy switch as in any
other tab; the line says the second. The label of the session
helper switch still names the two assistants itself.
