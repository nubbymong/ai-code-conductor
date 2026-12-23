## 2026-12-23 -- Auto mode's "Run anyway?" box reads Needs you (#882)

- Claude Code (2.1.347 on, sub-agents from 2.1.349, a deny key from 2.1.353)
  ends its turn without a command auto mode blocked and draws a box above the
  prompt, which stays free. No hook event tells of the box or of its answer.
- A refused call (PermissionDenied) is now remembered on the session's screen
  watch until the user's next prompt. Each turn's end after it (Stop,
  StopFailure, SubagentStop) looks at the screen, and Claude Code's reading
  says whether the box stands: its words and its row of keys, in the block that
  ends right above the prompt box. The card then reads Needs you until a look
  shows no box, the user sends a prompt, or the session ends. No typing gate
  reads it, so buttons and broadcasts type as before.
- A session the app did not start (after an update, or attached to on another
  machine) raises it from its screen alone, where the box is drawn at the first
  reading. After an update in the middle of a turn, between the refusal and the
  box, it is missed.
- A prompt Claude Code makes itself (a task reporting back) forgets nothing.
  On another machine a prompt comes without its text, so after a sub-agent's
  refusal no prompt forgets it there; the run's end does.
- Codex 0.179.0 and 0.180.0, from their public source: a refusal by its own
  reviewer leaves nothing waiting for the user, so Codex needs no change.
- The rows of the box come from Claude Code's changelog and documentation and
  the report's description of it, not from a live auto mode run. A key bound to
  something other than ctrl+x, or a different layout in a later release, would
  be missed. Answering the box from the app is not part of this.
