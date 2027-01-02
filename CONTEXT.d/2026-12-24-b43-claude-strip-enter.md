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

After an independent review of those commits, the same day:

- An Ask Conductor question for a tab already running on Claude Code went as
  question and Enter in one write, so one of about 63 characters or more could
  stay typed and unsent, with nothing said. The window now hands every question
  to main, whichever assistant the tab runs, and main sends it through the run
  screen's prompt member (the text, then Enter as its own write, only at a
  prompt with nothing typed there), whatever "Type it only" says. A question
  not sent is kept in the dock with Send again and Copy, and the dock's
  sentences now hold for either assistant. One name check fewer.
- The strip's three controls type over auto mode's "Run anyway?" box, as a
  prompt button does: each is the user's own press, and only a canvas note,
  which the app types by itself, waits. Claude Code keeps a model or effort
  picked this way as its default for new sessions of the account (its own
  answer says so). Both are now in the guide.
- A picker value is at most 64 characters, as before. Only a `/model` or
  `/effort` line typed into a live session is held under 64 with its Enter, by
  the line's own length.
- The case in claude-question-attention.test.ts also picks a model, picks a
  level while a turn runs, and sends a long line through the prompt member. It
  does not reach Ask Conductor's own door, which needs the PTY manager: the
  unit tests hold that part.
- A level picked during a turn is answered at once, with the turn still
  running (read on GitHub's Windows machines, screen by screen): 2.1.358 sets
  it and says so for a few seconds above the composer, 2.1.278 asks "Change
  effort level?" first. The test now looks there and not after the turn. While
  such a question waits, the status line already shows the picked level.
- The three lists of network calls also say that a machine is asked where
  there is no figure for the account yet.
- The page that saves a store is held until it is done. The save's log line
  now says why each store was left, and a failed run of the sign-in update
  check prints the app log's lines on that save.

After a second check, the same day:

- A press that was refused with nothing typed is forgotten at once, so the same
  text pressed again straight after is answered on its own, not dropped.
- An Ask question that finds no prompt yet (Claude Code still starting) is
  pressed again once a second for up to 20 seconds; the same question asked
  meanwhile joins it.
- With the Ask card hidden or the sidebar collapsed, a question not sent is
  told in the Ask tab's own notice, with Send again.
