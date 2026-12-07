## 2026-12-07 -- beta.31 lane L7: the canvas gate, the tools by canvas id, and the visible failure (#536)

Premise: aicc_planning#536. Four canvas decisions filed on 6 Dec never reached the agent. Lane
L6 built the app's decision record; this lane is the rest of the app side of plan section 3.4:
why the screen reading held a decision (RC1), saying so to the user with a way out (RC2), and
tools that answer for a completed canvas (RC3). The owner approved the beta.31 scope on
2026-12-07 ("Yes") and plan v4 on the Agent Canvas the same day ("Approved"); item 2 moved to
beta.32, and no new mockups were made.

### What it builds

- RC1, the screen reading says why. `src/shared/claude-screen.ts` reads Claude Code's screen
  with the rule that held it: no rows, scrolled back, blocking words, no prompt box, a blocking
  row, a footer too tall, a row under the box that is not footer, vim mode, busy, or text at the
  prompt; logged as that word and two row counts, never a row's text. Two candidate rules are
  fixed with fixtures: blocking words are read from the prompt box down when there is a box
  (candidate a), and the footer allows 32 rows (candidate b, was 12). A hidden tab's batch that
  never reports parsed now holds reads back for 5 s at most (candidate c). A held tab on this
  computer reads its holder's screen, not the renderer's view (candidate d, D14): Claude Code is
  on the session helper's screen-read list, and `typingFor` hands `heldScreen` for a local held
  tab (read inline in `typingFor`, the one function this lane may change there). The paste's
  "picture not seen" says why in plain words. A marker held on a holder's screen names the
  rule in its "held:" line; one marker attempt reads the screen once (the refusal, its why and
  the type mode's write all come from one reading).
- Marker lines name their canvas: the review line names the review, its note count and the
  canvas, and the approval line the version and the canvas (`shared/canvas-marker-line.ts`),
  short enough for one read of Claude Code's input. The record's key comes from the canvas's
  own fields; a line that names another canvas is refused, and so is a ref that names another
  review or version than its line names (`ref-mismatch`). With no ref, the record keys a line of
  the new shapes by what it names (`decisionKeyOf` reads `markerRefOf` first, then the older
  words), so one review is one item.
- RC3, the tools by canvas id. `canvas_review`, `canvas_snapshot` and `canvas_version_verdict`
  take the id the line names and answer for a completed canvas the session owns (another
  session's id is refused); a review id another canvas also used is never mistaken for this
  one. `canvas_version_verdict` gains a `status` read; a write to a completed canvas is refused
  with its verdicts. `canvas_inbox` lists the session's decisions not yet with the agent, each
  claimed before it is listed, and names one being handed now as arriving; a line is listed
  only when it reads as the canvas's own shape and names exactly its item's key, any other by
  the key alone. It is pre-allowed like the snapshot and review. The skills say a decision may come as a chat line or as
  end-of-turn feedback, the same key twice is one decision, and to check with these tools.
- RC2, the visible failure. Every decision the record has not delivered shows on the session's
  tab (a mark: the warning colour while every one is on its way, the danger colour once one has
  failed or ENDED) and on the Agent Canvas (front page and open canvas) with why: waiting items
  with the route's words (S21 and S25: the usual SSH path, the gateway off, no reply, an older
  helper to restart once, a helper with no inbox, the input box) or the holder's (unconfirmed,
  the put failed), an offered one as on its way (no Send again: a reply carrying it is open),
  and failed and ENDED ones with Send again; Copy on each, and Dismiss, offered after Copy,
  claims it first (one on its way is kept, and the row says so) and then removes it from the
  record. A closed tab's ENDED decision shows on the project's canvas front page (only a
  session not live, only a canvas the Library shows the asking tab) with Copy and Dismiss. The
  owed words say "N notes not yet with the agent" for a round whose decision the record holds
  undelivered. The busy-timeout words say the decision still waits and no longer tell the user
  to type it in as well. Resume warns, on the front page and in the Agent Canvas button's
  queue, while the tab has a canvas in flight or a decision not reached, that the conversation
  there does not know the picked canvas's plan; Resume anyway is behind the double-click guard.

### Not shown by this lane

- RC1's trigger on 6 Dec is not yet known. The plan's reproduction row (a local tab the session
  helper holds, restarted 8 times, an image paste, then a canvas decision at Claude Code's own
  prompt) is NOT built: it needs a fake CLI that draws Claude Code's prompt box and runs its
  Stop hook, and the fake CLI (`helper/src/bin/aicc-fake-cli.rs`) does neither. The fake CLI
  is in no beta.31 lane's file list (plan section 4 gives lane L13 only the helper's inbox,
  serve, holder, hook and request files, their tests and the helper protocol doc), so the
  orchestrator assigns its prompt-box and Stop-hook mode and the local held-tab row.
  E15 in `tests/e2e/remote-app-machine.spec.ts` is a smaller row on the added machine:
  it shows that a decision on a helper tab whose program draws no prompt box is held and that
  the "held:" line names the rule as a word and row counts; it cannot show which rule held the
  four on 6 Dec. The candidates are fixed with fixtures in the plan's order; the app now logs
  the rule that held a decision and tells the user why.
- E15 has no delivery part (the builder's `test.fail` part could never pass, with no Stop hook
  and no prompt box on the fake CLI; removed in the fix round). Building the planned row needs a
  Claude Code prompt-box and Stop-hook mode in the fake CLI and a local held tab row; neither
  is in any lane's file list, so the orchestrator assigns both.
- Image paste on a held tab is changed, not fixed: the placeholder is read on the holder's
  screen and the hint says why, but the paste's known issue stays.

### ADR-009 note for #320 (the pre-stable pass), A10 and A15

What this lane gives the attack surface, for that pass to attack:

- A10, the canvas tools by id and the decision channels. `canvas_review`, `canvas_snapshot`,
  `canvas_version_verdict` and `canvas_inbox` act for the session bound to the MCP connection
  only: a canvas id is followed only to a canvas that session owns (`getOwnCanvasStateById`), a
  review read by id has no fallback to another canvas, and a verdict write is refused on a
  canvas that is not the one open in the session. `canvas_inbox` takes no argument; its listing
  delivers what it lists, and it lists a stored line only when the line reads as the canvas's
  own shape and names exactly its item's key (any other is listed by its key alone, so no line
  the app cannot check reaches the agent). The renderer channels `canvas:decisionNotices`,
  `canvas:decisionSendAgain`, `canvas:decisionDismiss` and `canvas:closedDecisionNotices`
  answer only the app window's main frame and validate the session id (and the record's key);
  the first three act only on a decision the notice lists for that session, Send again refuses
  one on its way and types the record's own line, never one the renderer sends, and Dismiss
  claims before it removes. `canvas:closedDecisionNotices` lists only ENDED decisions of a
  session that is not live, on a canvas the Library shows the asking session (its privacy rule
  and project scope). A marker whose line names a canvas other than the one it is filed on is
  refused, and so is a ref that names another decision than its line.
  Cases to attack: another session's canvas id at each tool, a review id shared by two
  canvases, a forged or look-alike decision line in chat (another tool's Stop hook can print
  one; the skills say the tools are the record and the line only the nudge), Send again or
  Dismiss on a key on its way or of another session, Dismiss with a closed tab's session id on
  a decision of a canvas the asking tab cannot see, a closed-tab listing that reaches another
  project's canvas, and a duplicate typed after Dismiss when a typing already holds its claim.
- A15, the screen reads of a held tab. A local held tab's prompt is read from its holder's
  screen through the helper connection that acked screen reads; the rows are read in memory and
  only the rule's word and two row counts are logged or returned to the renderer (the why tag is
  read back only as a known word). Cases to attack: rows that make a log line carry screen text,
  a holder screen that disagrees with the renderer's view (the holder's is the one typed at),
  and a screen read on a tab the session helper does not hold.

### Outside the lane's file list (minimal edits, each for a scoped behaviour)

`src/main/providers/types.ts`, `src/shared/clipboard-paste.ts`, `src/main/paste/door-result.ts`,
`src/main/paste/helper-route.ts` (the paste's why); `src/renderer/components/CanvasNotesPanel.tsx`
(the lines name their canvas); `src/main/ipc/canvas-handlers.ts`, `src/preload/index.ts`,
`src/renderer/types/electron.d.ts`, `src/shared/ipc-channels.ts` (the marker's ref and the notice's
channels); `src/main/conductor-mcp-server.ts`, the other CLI's tool list and session flags
(`conductor-tools.ts` and `session-flags.ts` in its provider folder), and
`src/main/hooks/per-session-settings.ts` (the tools by id and `canvas_inbox`); and in
`src/main/providers/claude/run-screen.ts`, beyond the paste, the held marker reader's reason.
Fix round 1 adds: `src/renderer/components/CanvasQueuePopover.tsx` (Resume's warning there);
`src/renderer/lib/resumeWarning.ts` (new: the in-flight rule both Resume surfaces read);
`src/main/canvas/decision-inbox.ts`, lane L6's file (only `decisionKeyOf`'s fallback to the
shared `markerRefOf`); and the closed-tab channel in the four channel files above. None is an
SSH statusline file.

Two review NITs are left by design: `src/main/canvas/canvas-marker-queue.ts` and
`src/main/sessions/launch-bindings.ts` (its comment at about line 752) still quote the old
marker lines in comments; neither file is this lane's (the handler's comment is fixed).

### Fix round 2 (the independent recheck of e8f3b460c)

- CI red, Paste e2e on macOS (readings run 47843649536): the first copied-file row read an
  osascript copy that exited 0 and then an empty `clipboard info`, so the key met a clipboard
  with no file, the app said "no picture", and the row failed on the app's placeholder; the
  serial spec then skipped Claude Code's rows. Not the app: from 3c87a95d7 (the green builder
  tip) to e8f3b460c, the only new clipboard write is the Copy buttons'
  `navigator.clipboard.writeText` in `src/renderer/components/CanvasDecisionNotices.tsx`
  (lines 65 and 159), run only from their clicks (lines 111 and 184) on the Agent Canvas front
  page, which the paste spec never opens. The spec, `ci.yml`, `src/main/paste/`, the app's start
  and the terminal's keys are unchanged in that range, and the one change near the paste door
  (`typingFor` in `src/main/session-input/index.ts`) inlines the same `screenRead` read. The
  spec now confirms its own copy before the key: osascript exited 0 (its reading is the exit
  status, "0" in the green run too) and `clipboard info` names a file URL (class furl). It
  copies again up to 3 times, 1 s apart, and a copy that never takes fails the row as SETUP,
  with no key pressed. The same check covers Claude Code's copied-file row. No check on the
  app changed, and the press is never retried.
- A closed tab's decision now also shows on a front page that read before the run was gone.
  Main lists it only once `isSessionLive` says the run is gone. A close pushes before that:
  pty:kill runs the close's cleanups, `DecisionInbox.sessionEnded` and the push synchronously,
  and the run's exit (over the helper connection, for a held tab) marks the session gone later,
  with nothing new to push. The front page now reads on every mount, and a push for a session
  with no tab here reads once more 2 s later (`CLOSED_REREAD_MS`). No blast-radius file and no
  channel changed.
- The words for a decision with the app and no reason (the gateway route, the default) say it
  goes in at the turn's end, or when the session's prompt is ready.
- The fake CLI's lane and the launch-bindings path are corrected above.
- ADR-009 note for #320: this round adds no channel and changes no check.
  `canvas:closedDecisionNotices` is read more often (each front-page mount, and 2 s after a
  push for a session with no tab here), with the same main-frame-only answer, session-id
  validation and listing rule (ENDED, session not live, canvas the asking tab's Library shows).
  A case to attack: whether the extra read lets a front page list a decision it could not list
  before (it should not: the listing rule is main's and unchanged).

### For lane L11 (the user-facing surfaces), sentences that are true for this lane

- Known issue (RC1): the trigger that held four canvas decisions on 6 Dec is not yet known. The
  app now logs the rule that held a decision and tells the user why on the tab and the Agent
  Canvas, with Send again and Copy.
- Known issue: image paste on a tab the session helper holds is changed, not fixed; the hint
  says why a picture was not seen. Keep the existing known-issues entry.
- Why a decision waits (S21, S25): on the usual SSH path, with the hooks gateway off when the
  tab started (turn it on and restart the tab), when the gateway cannot reply, on an older
  session helper (restart the session once), on a helper with no inbox, or through the input
  box, a decision goes in at the session's idle prompt instead of at the turn's end.
- Feature Guide: the Agent Canvas lists decisions not yet with the agent, waiting or failed,
  and a closed tab's on the project's canvas front page; `canvas_inbox` lets the agent pull
  them.
