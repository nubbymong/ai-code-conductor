## 2026-12-13 -- beta.37 lane CANVASFIX: canvas decisions reach the session, and an approval can be taken back

Lane CANVASFIX (branch fix/b37-canvas-decisions-reach-session, base eed218ba6). Owner, 12 Dec:
"We also have some outstanding UX and functionalty in canvas to sort"; scope left to this lane.
Four canvas tickets: submitted reviews that never reached the session (with a notice dropped
after a two-minute wait and a reopen refused as "no canvas for this session"), a decision filed
in the pane that never reached the session, a decision held while background agents run, and
three canvas key listeners that still acted from a hidden tab.

### Premise, re-checked at the base

Each claim was checked against the code at eed218ba6 and marked FIXED, OPEN or UNKNOWN.

- Key listeners in a hidden tab: FIXED (beta.26). The pane's two listeners, the evidence recall
  and the history menu each act only while their surface is on screen (useSurfaceOnScreen), and
  each has a pinned test of a hidden session hearing no keys. Nothing to do.
- A decision held while background agents run: FIXED (beta.17). The marker queue ignores hook
  events that carry an agent id unless the main agent is waiting on its own Agent, Task,
  Workflow or Skill call; pinned in canvas-marker-queue.test.ts. Its knock-on (the agent renders
  a new canvas meanwhile and the decision names the old one) is FIXED by the canvas-id tools of
  beta.31.
- A decision that never reaches the session: the delivery mechanics are FIXED (beta.31): every
  decision is kept in the app's record until delivered, the typing gate never drops a marker
  for being held long, canvas_inbox pulls what has not arrived, the notices read the record,
  each line names its canvas, and the tools read a completed canvas by its id. The trigger of
  the live report of 6 Dec is UNKNOWN: it cannot be watched on this PC.
- OPEN 1: a Claude Code marker still held past the two-minute bound was also reported through
  the "not sent" channel (claude-marker-typing.ts, the late hook). The open canvas then said the
  agent did not get the line and that the user could type it into the session; the held marker
  was still typed later, so a hand-typed copy reached the agent twice.
- OPEN 2: canvas_version_verdict reopen after an approval completed the canvas. With no
  canvasId the store answered "no canvas for this session" (the completion drops the session's
  pointer); with the canvasId the tool refused the write as to a completed canvas.
- OPEN 3: canvas_snapshot with no canvasId after a completion told the agent to render a canvas
  first, which starts a new canvas over the user's review.
- Not built: the "Approve with notes?" direction is a design item, for a design round.

### What changed

- Red first: seven expected-failure tests (canvas-marker-claude-gate.test.ts,
  canvas-tools-by-canvas-id.test.ts), shown red on the base, then turned on with each fix.
- Fix 1, src/main/canvas/claude-marker-typing.ts: past the bound the late hook tells only the
  decision record (busy-timeout, still waiting); it no longer calls the not-sent report. The
  tab's and the canvas's decision notices read the record and clear when it is typed;
  canvas_inbox still lists it once. Only a marker that really ended untyped (its run gone, its
  markers cleared, or refused) is reported. Comments in canvas-marker-delivery.ts and the old
  notice strip follow. Mutant (the report put back): 8 tests red.
- Fix 2, src/main/canvas-mcp-tool.ts and the conductor tool wiring: on the user's word, a reopen
  naming a canvas this session completed, with no other canvas of the session open, brings the
  canvas back through the same owner-checked call as the Canvas library's Reopen button
  (reopenCanvasGuarded), then reopens the version. Named while another canvas of the session is
  open, or named when not completed and not open, it refuses and says what the user clicks in
  the Canvas library. With no canvasId and no canvas open it says to pass the id the chat line
  names. Another session's canvas is refused as before, and a verdict write to a completed
  canvas stays refused. Against the base tool file: 6 reopen tests red.
- Fix 3, canvas_snapshot: with no canvas open and a canvas this session completed, it says to
  pass the canvasId the chat line names; otherwise the words are as before.
- Skill text (canvas-plugin.ts): the agent-canvas skill says how to reopen an approval the user
  takes back, by the canvas id, on their words only, and what the reply says when another
  canvas is open. Its test was red before the text.
- Changelog: two beta.37 fix lines (the notice, the reopen).

### Open points

- The trigger of the 6 Dec live report stays unknown; the record, canvas_inbox and the notices
  are what a user has if it recurs.
- The composer path of the other provider still reports a marker held past its bound as not
  sent, with the old strip's "type it yourself" words; its marker is written again at the next
  Stop. Not changed here.
- A comment in main/index.ts near the agent-marker undelivered wiring still describes the old
  late report; outside this lane's files.
- The record's gateway route is not reachable in production, and the record has no
  conversation identity, so a /clear in the session is not seen by it.

### ADR-009 note for #320

Two paths in this lane belong in the pre-stable round: the conductor MCP server's
canvas_version_verdict reopen, which now brings a completed canvas back from an agent call
(owner-checked by session, refused for another session's canvas, and reached only on the
user's word by the skill's rule), and the typing chain that writes a decision line into the
session's terminal (this lane only removed a report from it). No attack pass was run now.
