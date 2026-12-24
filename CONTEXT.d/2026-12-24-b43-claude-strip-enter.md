## 2026-12-24 -- The status line's Model, Effort and Compact run in a Claude Code tab

- A check of the two assistants side by side in the built app, with the real
  Claude Code, found that these three controls typed their command and ended it
  with a line feed. Claude Code (2.1.352 and 2.1.358) takes that as a new row of
  the composer, so the command stayed there unsent, while the status line already
  showed the new effort level. A carriage return in the same write sends it.
- `typeAtClaudePrompt` (src/renderer/lib/claudePrompt.ts) now adds the Enter
  itself, the one a canvas note is sent with, and the controls hand it the bare
  command, as Codex's do. The unit tests had pinned the line feed.
- A case in claude-question-attention.test.ts picks a level through that same
  function in the real Claude Code, on CI's Windows legs of the
  `claude-conformance` job, for the oldest version taken and the one asked for.
- The page after an update lists each section newest first for an upgrader. It
  was oldest first, so someone from the last beta met the new lines last.
