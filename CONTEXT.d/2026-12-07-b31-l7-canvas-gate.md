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
  tab. The paste's "picture not seen" says why in plain words. A marker held on a holder's
  screen names the rule in its "held:" line.
- Marker lines name their canvas: the review line names the review, its note count and the
  canvas, and the approval line the version and the canvas (`shared/canvas-marker-line.ts`),
  short enough for one read of Claude Code's input. The record's key comes from the canvas's
  own fields; a line that names another canvas is refused.
- RC3, the tools by canvas id. `canvas_review`, `canvas_snapshot` and `canvas_version_verdict`
  take the id the line names and answer for a completed canvas the session owns (another
  session's id is refused); a review id another canvas also used is never mistaken for this
  one. `canvas_version_verdict` gains a `status` read; a write to a completed canvas is refused
  with its verdicts. `canvas_inbox` lists the session's decisions not yet with the agent, each
  claimed before it is listed, and names one being handed now as arriving; it is pre-allowed
  like the snapshot and review. The skills say a decision may come as a chat line or as
  end-of-turn feedback, the same key twice is one decision, and to check with these tools.
- RC2, the visible failure. A decision the record keeps with a failure reason, or ENDED, shows
  on the session's tab (a mark) and on the Agent Canvas (front page and open canvas) with why,
  Send again (ENDED ones too) and Copy; Dismiss, offered after Copy, removes it from the record.
  The busy-timeout words say the decision still waits and no longer tell the user to type it in
  as well. Resume warns, while the tab has a canvas in flight or a decision not reached, that
  the conversation there does not know the picked canvas's plan.

### Not shown by this lane

- RC1's trigger on 6 Dec is not named: the reproduction row (E15 in
  `tests/e2e/remote-app-machine.spec.ts`) shows which rule holds a decision on a helper tab
  whose program draws no prompt box, not which rule held the four on 6 Dec. The candidates are
  fixed with fixtures in the plan's order; the logs now name the rule if it happens again.
- The decision part of E15 is expected to fail until lane L13.3 (the session helper's inbox).

### ADR-009 note for #320 (the pre-stable pass), A10 and A15

What this lane gives the attack surface, for that pass to attack:

- A10, the canvas tools by id and the decision channels. `canvas_review`, `canvas_snapshot`,
  `canvas_version_verdict` and `canvas_inbox` act for the session bound to the MCP connection
  only: a canvas id is followed only to a canvas that session owns (`getOwnCanvasStateById`), a
  review read by id has no fallback to another canvas, and a verdict write is refused on a
  canvas that is not the one open in the session. `canvas_inbox` takes no argument; its listing
  delivers what it lists. The renderer channels `canvas:decisionNotices`,
  `canvas:decisionSendAgain` and `canvas:decisionDismiss` answer only the app window's main
  frame, validate the session id and the record's key, and act only on a decision the notice
  lists for that session; Send again types the record's own line, never one the renderer
  sends. A marker whose line names a canvas other than the one it is filed on is refused.
  Cases to attack: another session's canvas id at each tool, a review id shared by two
  canvases, a forged or look-alike decision line in chat (another tool's Stop hook can print
  one; the skills say the tools are the record and the line only the nudge), Send again or
  Dismiss on a key on its way or of another session, and a duplicate typed after Dismiss when a
  typing already holds its claim.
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
None is an SSH statusline file.
