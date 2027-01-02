## 2026-12-23 -- Auto mode's "Run anyway?" box reads Needs you (#882)

- Claude Code (2.1.347 on, sub-agents from 2.1.349, a deny key from 2.1.353)
  ends its turn without a command auto mode blocked and draws a box above the
  prompt, which stays free. No hook event tells of the box or of its answer.
- A refused call (PermissionDenied) is now remembered on the session's screen
  watch until the user's next prompt. Each turn's end after it (Stop,
  StopFailure, SubagentStop) looks at the screen, and Claude Code's reading
  says whether the box stands. The card then reads Needs you until a look shows
  no box, the user sends a prompt, or the session ends; a sub-agent or a workflow
  that runs on under the prompt and ends does not take it down. No typing gate
  of a button or a broadcast reads it, so they type as before; a canvas note
  waits while it stands, as its Enter would end the question (#880).
- The box is one run of rows with no blank row in it, right above the prompt box:
  the question at the start of its first row (after an indent or a frame's mark),
  the reason's words with their colon, and the row of keys last, a row under the
  question's that begins with a key. A reply that speaks of it, or the same words
  in a draft or under the prompt, is no box.
- Its rows are the real box's, read from a picture of the one a 2.1.35x build
  drew on Windows inside the app (23 Dec 2026): "Run anyway?" and "Auto mode
  blocked it:" on one row, a mark of the frame in the first column of each row,
  and a link after the keys. The second wording, "Allow Claude to run this
  command?" and "Blocked by auto mode:", is read too. It has not been seen drawn:
  the builds hold it as words (2.1.353, 2.1.355, 2.1.357), and the public
  documentation calls the prompt the one that says "Blocked by auto mode".
- Known limit: a whole quote of the box with no mark of the conversation on its
  rows, right above the prompt box, reads as the box until the user's next
  prompt; so does a reply's paragraph that opens with the question, has the
  reason's words, puts a key at the start of a later row and names one in its
  last three rows (two separate things, not one row). Missed rather than raised: a key rebound from ctrl+x; a frame drawn
  with one of the conversation's own marks; no blank row between the reply and
  the box; a box taller than the screen or than 24 rows; more than two rows
  under the row that holds a key.
- A session the app did not start (after an update, or attached to on another
  machine) raises it from its screen alone, where the box is drawn at the first
  reading. After an update in the middle of a turn, between the refusal and the
  box, it is missed.
- A prompt Claude Code makes itself (a task or an agent reporting back) forgets
  nothing: Claude Code's package says which prompts are its own. On another
  machine a prompt comes without its text, so after a sub-agent's refusal no
  prompt forgets it there; the run's end does.
- Codex 0.179.0 and 0.180.0, from their public source: a refusal by its own
  reviewer leaves nothing waiting for the user, so Codex needs no change.
- Answering the box from the app is not part of this.
