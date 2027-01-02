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

### Review round (independent review of the lane, same day)

One round, every finding fixed or answered:

- The other provider's composer door had the same fault as fix 1. A marker its write
  answered busy-timeout or prompt-on-screen, while its session lives, is written again at the
  session's next Stop and the record keeps the reason, but it was also raised on the canvas as
  not sent with "you can type it into the session yourself"; a hand-typed copy plus the Stop's
  write reached the agent twice. canvas-marker-delivery.ts (writeThrough) now tells those two
  answers only to the record (WAITS_FOR_NEXT_STOP). A line too tall for the prompt, text the
  prompt cannot take and a line that may still be in the prompt are not reasons that clear by
  waiting, or carry their own instruction, so they are told as before. Red first (it.fails,
  then on); mutants: an empty set turns 5 tests red, a set of every reason 8. One more
  changelog line.
- The reopen had no test of its production wiring or of the real store. A new test starts the
  conductor server on an ephemeral port and calls canvas_version_verdict through the SDK's
  client: the canvas comes back through the completion guard with the canvas id and the
  connection's session, then the version reopens; another session's connection is refused
  before the guard; a session id the model passes is ignored; with another canvas open nothing
  is brought back. Mutants, each red: the wiring line removed, its arguments swapped, its owner
  argument dropped. A second test runs the chain through the real canvas store, review store and
  completion guard (render, approve, complete, reopen by id). It is a real-store file, so it
  carries the host quarantine header and runs in CI only: it was NOT run on this PC, and not
  shown red here.
- canvas_snapshot with no canvas open and a completed canvas now also says "for new work,
  render a new canvas", so the agent is not left to read "pass the canvasId" as the only way on.
- Wording: two log lines in claude-marker-typing.ts, the CanvasMarkerUndelivered doc in
  shared/types.ts, the submitMarker doc in session-input, the undelivered wiring comment in
  main/index.ts and a describe title in the gate test still described the removed late report.
- An approval taken back in chat: the approval's own line may still be undelivered in the
  record and is typed later (the library's Reopen button has always left it so). The skill now
  says such a line is stale, that status shows the version open again, and that it is not a
  decision. Ending the line in the record on a reopen was not built: the line also sits in the
  marker queue and in the typing chain, so it would be three components at once, on an
  ADR-009 path, for a notice that does no harm once the agent has checked the version.

### Recheck round (independent recheck of the review round, 13 Dec)

The lane first took the beta.37 aggregate tip (a merge, no conflict but the changelog, where
both sides' lines were kept and CHANGELOG.md regenerated), so its CI no longer carries the
base's WP1 gate red. Then the recheck's three findings:

- MAJOR, a regression of the review round: the composer door's "not now" answers (busy,
  question on screen) were held for the session's next Stop in every session, but a session
  that has sent the app no turn event (its hooks not trusted for the account, or the Hooks
  gateway off) gets no Stop, so nothing wrote the decision again while three texts said it
  would. canvas-marker-delivery.ts now records which sessions the main agent's hook events have
  been heard from (the subscribe callback; not on SessionEnd; cleared when the session ends or
  restarts). Only such a session waits for the Stop. In any other the answer is told to its
  canvas (whose words say to type it in), it is not written again (so a hand-typed copy is the
  only one), and the record keeps it with a new reason, no-turn-events, whose words say nothing
  sends it again (a failure, with Send again; canvas_inbox lists it). The no-turn-events strip
  now says a review goes in only if the prompt is ready within two minutes; the known-issues
  entry names the exception; the beta.37 changelog line is scoped to a session that sends turn
  events, and a second line says what changed for one that sends none. Red first (6 tests red
  on the merge tip); mutants, each red: the heard check dropped (6), the clear on a session's
  end dropped (1), a subagent's event counted as heard (1).
- MINOR, exactly once: a composer answer of not-drawn (its notice: send it or clear it in the
  session) or too-tall (type it in yourself) was still written again at the next Stop, so a
  user who followed the notice got the decision to the agent twice. Neither is written again
  now (HANDED_TO_USER); the record keeps it with Send again. refused-text is still written
  again: that write fails the same way every time. Red first (2 tests); mutants: write every
  answer again (2 red), add refused-text to the set (1 red). One changelog line.
- NIT: the queue header's two comments said a marker held past its bound is dropped and told
  to its canvas; they now say it is told only to the record and waits.

### Round 4 (the recheck of round 3, 13 Dec)

- MINOR: in a Codex session that sends turn events, the composer door reads an input box
  holding the user's own draft as busy, so a decision can wait the whole two minutes at an idle
  prompt, and only the next turn's end writes it again. The record kept it under the shared
  busy-timeout and prompt-on-screen reasons, whose words (and the known-issues entry) promised
  it goes in as soon as the prompt reads ready. The record now keeps its own reason for each
  answer in such a session: busy-turn-end ("the session's input box was not free for two
  minutes. It goes in when the next turn ends, or clear the input box and press Send again")
  and question-turn-end ("the session was showing a question. Answer it there. It goes in when
  the next turn ends, or press Send again once it is answered"). Both are failures with Send
  again and a short toast label (input box busy, question on screen). busy-timeout keeps its
  words for Claude Code's typing chain, which does hold the line past two minutes and types it
  at the ready prompt. The known-issues entry now says that by assistant. Behaviour is
  unchanged: nothing polls the composer after the answer, so the draft case is still written
  again only at the next Stop (a behaviour fix, writing it when the box next reads empty, is
  the bigger alternative, not done). Red first (9 tests red in 4 files); mutants, each red: the
  answer mapped back to the shared reasons (6), the busy words given the as-soon-as-ready promise
  (2). The prompt-on-screen entry of the shared words is now unreachable from the delivery (the
  record never keeps it), and is left as it was.
- NIT: the heard set had no teardown ledger row. Part 2 now has "markers heard" (class run,
  seeded by the queue's UserPromptSubmit), and its two stale store labels for this module are
  refreshed. Mutant: drop the clear in forgetCanvasMarkers: 133 tests go red, across the
  ledger and two lane test files. Also the optional guard: the wiring takes a live check
  (index.ts passes the PTY manager's own writable-run answer, the one the Watchdog already
  uses), and a main-agent event adds the id only while a run is held, so a late event of an
  ended run does not make the tab's next run count as heard. A late event that arrives while
  the next run is already held cannot be told from that run's own (there is no run identity on
  the event). Red first (1 test); mutant: drop the check (1 red).
- NIT: the beta.37 line for a session that sends no turn events now names the decision within
  the line.

### Round 5 (the recheck of round 4, 13 Dec)

- MINOR (older than the lane, found in the round 4 sweep): the Codex composer door answered
  prompt-on-screen the same way for a question that was up before anything was written and for
  one that came up after the line was already in the input box (the re-read after the write, a
  poll before the text was confirmed, the read before the take-back). The delivery could not
  tell them apart: in a session whose turn events are heard both were held for the next Stop
  and the record's words promised the next turn's end. For the second the line stays in the
  box, so the next Stop found the box holding the first copy (waiting, busy again after two
  minutes), and a user who answered the question and submitted the leftover line got the
  decision to the agent once, while the record still had it waiting and wrote it again at the
  next Stop: twice, against the lane's exactly-once rule. The door now marks the three
  post-write answers typed (an optional flag on the not-delivered answer, true only there; the
  other callers read the reason and ignore it). writeThrough treats a prompt-on-screen answer
  with typed like not-drawn: kept under not-drawn ("If it is still there, send it or clear it
  in the session"), told to the canvas as not drawn, never written again at a Stop, in a
  session heard from or not. Send again and canvas_inbox remain. A question that was up before
  the write is unchanged (it carries no flag and still waits for the next Stop under
  question-turn-end). Red first (8 tests red in 4 files: the three post-write answers and the
  take-back one in the composer rule, the session screen's door, and 3 delivery tests); mutant,
  red: the typed check in writeThrough dropped (3 red). The pre-write answers are pinned as
  strictly equal with no flag. One changelog line (the not-drawn and too-tall line now names
  this case) and one sentence in the known-issues entry.
- NIT: the first beta.37 Codex line ended with the busy action only. It now ends "or to clear
  the input box or answer the question, then press Send again" (CHANGELOG.md regenerated).

### The merge of the Codex 0.177.1 lane (merge check, 13 Dec)

- NIT: one answer the door gives after the text is written, to a question on screen, still
  carried no typed: the take-back's own, when a question comes up while Ctrl+U is being sent
  (not-drawn, or too-tall). The question may take the key, and the text then stays in the box.
  The 0.177.1 lane makes that take-back more frequent (it now also runs after an Enter Codex
  took as a line break). The door now answers that exit with typed unless the composer was read
  empty first in that round. The canvas delivery already hands a not-drawn or too-tall answer
  to the user and never writes it again at a Stop (HANDED_TO_USER), so what the canvas does is
  unchanged; typed says what the answer means for any caller, as SubmitTextResult's comment now
  does. Red first: a question on the first read after the Ctrl+U, the key taken by it, answered
  not-drawn with no typed; now with typed. Control: the composer read empty, then the question,
  stays without typed (the mutant that sets typed always is red on it).

### Open points

- The trigger of the 6 Dec live report stays unknown; the record, canvas_inbox and the notices
  are what a user has if it recurs.
- A late main-agent event of an ended run that arrives while the next run of the same tab id is
  already held still counts as heard (see round 4). The result is the old one: a "not now"
  answer waits for a Stop that may not come; the record and canvas_inbox keep it.
- A session whose hook events stop mid-run (the gateway turned off while it runs) still counts
  as heard, so a "not now" answer there waits for a Stop that may not come; the record and
  canvas_inbox keep it, and Send again remains.
- A draft left in a heard Codex session's input box is only written around at the next turn's
  end; the words now say so and tell the user to clear the box and press Send again.
- A withdrawn approval's line (see the review round) is still shown on the tab as a decision the
  agent has not got until it is typed or pulled, and is typed later. Ending it in the record on
  a reopen is the follow-up, together with the queue and the typing chain.
- The chain test through the real stores is CI only; its first run is the final CI run of the
  lane.
- The record's gateway route is not reachable in production, and the record has no
  conversation identity, so a /clear in the session is not seen by it.
- A question that came up after the line was typed is kept and told as not drawn ("the app
  could not confirm it in the agent's prompt"), which is true but does not name the question. A
  reason of its own, with words that name it, is the follow-up; it would touch every table keyed
  by the not-delivered reasons.

### ADR-009 note (for the pre-stable round)

Two paths in this lane belong in the pre-stable round: the conductor MCP server's
canvas_version_verdict reopen, which now brings a completed canvas back from an agent call
(owner-checked by session, refused for another session's canvas, and reached only on the
user's word by the skill's rule; the owner argument is pinned by a test that goes red without
it), and the writes of a decision line into the session's terminal, by the typing chain and by
the composer door (this lane only removed a report from each; the recheck round only narrowed
when the composer door writes a line again: in a session heard from, and never a line its notice
handed to the user; round 4 changed only the record's words and reasons for a held decision and
added a read-only run check, the PTY manager's writable-run answer, to a hook-event guard;
round 5 added an optional flag to what the composer door tells its caller after it has written
(typed, set only on a question seen after the write) and made the delivery never write such a
line again, so it only removes a write). No attack pass was run now.
