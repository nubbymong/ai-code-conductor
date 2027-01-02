## 2026-12-22 -- A question keeps Needs you until it is answered (#861)

- One rule for every assistant (`attention-source.ts`): what waits is kept per
  session and agent, and per call where an event names one
  (`attention-state.ts`, renamed from `codex-idle-attention.ts`). Another agent's
  event changes nothing. What only one CLI needs its package declares
  (`SessionProvider.attentionHooks`, `questionTools`); nothing tests a CLI by
  name.
- Events asked of Claude Code, added: PermissionRequest, PermissionDenied (in
  Claude Code since 2.1.89, by its changelog), PostToolUseFailure, Elicitation,
  ElicitationResult (all older than the app's minimum, 2.1.278), and Interrupt
  from 2.1.335 only, as an older one opens with a warning about a name it does
  not know. Left out: PreCompact, SessionEnd.
- Codex: none added. Its Interrupt (and SubagentStart and SubagentStop) would be
  a new hook for every account to trust, and the app answers no hook review
  (ADR-049). For the main session to decide.
- Helper: HELPER_HOOK_KINDS and HOOK_KINDS name 15. The version is raised to
  0.5.0 at the cut, not here. A Claude Code tab kept on an earlier holder passes
  on the nine until it is restarted: its questions come from the CLI's own
  notification.
- The gateway answers PermissionRequest, PermissionDenied, Elicitation and
  ElicitationResult with 200 and no body. The helper's hook mode prints only for Stop and
  UserPromptSubmit. No hook entry asks a CLI to block on a failure.
- Window: the push says `question`. An open question is not cleared by opening
  its tab and never reads asleep; a finished turn is cleared by opening it, as
  before. Interrupt ends working as Stop does.
- A permission given sends no event, on either CLI, and an approved command that
  runs on waits for nobody: the session's screen says it
  (`question-watch.ts`). It is read only while a question waits: when the
  question comes; after a key into the session or an event that names no answer,
  at the next output; and for 2 s after a key while it still shows. At most one
  read in 500 ms. A screen that says neither, or could not be read, is read
  again at the next output, ten times at most until the next key or event
  (counted with the reads of a question not seen yet); a run's start is watched
  until its composer is seen. What is drawn while a screen that shows the
  question is read brings one more read, once for each key or event, so a screen
  that keeps drawing is not read for as long as the question stands. A question
  ends this way once the screen has shown it. With
  more than one open, a screen with none is followed by one more reading 500 ms
  later, drawn or not. After a key, while a question has not been seen yet, the
  screen is read on its own for up to 3 s (six reads at most); if none shows it,
  it is over. With no question left the watch goes, so a key then reads nothing.
  A key never waits for a read.
- Each package gives the reading (`SessionRunScreen.readQuestion`): Claude Code
  from its holder's screen where a helper holds the run, else the tab's own
  terminal view; Codex from the screen it already reads for the run (main's pane
  or the holder's). Every kind of tab has one; no change to the helper's
  protocol.
- Codex's questions about its folder (a new folder; 0.179.0 "Folder access")
  come before any hook: the same reading and the same watch, from the run's
  start until its composer is first seen (`SessionRunScreen.onRun`).
- A permission request names no call. It is paired with the asking agent's open
  call of equal input (a command by its text), compared in memory and never
  logged; where the events carry no input (another machine) and more than one
  call fits, the end of one of them ends nothing. A call with another id does not
  end a question whose own call is known. Where there is no input and the CLI
  does not wait for its hooks (Codex on another machine), no call is certain:
  those open at the request, and each PreToolUse of that agent, turn and tool in
  the package's window, may be the one. The mark goes with the last of them;
  while the window lasts, a question the screen has shown is left to the screen.
- Taken out, as the screen says it: the guess that an interrupt at another
  agent's question dismisses the oldest approval.
- A question that ends with no event, Claude Code: Esc (an older one than
  2.1.335), an agent killed or a workflow stopped: the screen, once a key or an
  event follows. A call auto mode denies has its own event (PermissionDenied).
  A permission a hook of your own turns down sends none: the end of the asking
  agent's turn (for the main agent's question, also the next prompt), or the
  screen after a key.
- A question that ends with no event, Codex: a declined approval and Esc: the
  screen. An approval its own automatic review decides with no question shown:
  the command's end when it is allowed; when it is turned down, the end of the
  asking agent's turn or the next prompt; either way, the screen after a key.
- Both: a link lost, the holder replays only the events the app has not had; the
  app started again, only what is replayed; the run ends, the release table's row
  `idleMarks`.
- Known limits: a question the screen reader does not know as one (it then ends
  by its events alone); a permission decided with no question shown, above; with
  no input to tell calls apart, a call that ends between a request and its own
  PreToolUse, before any read has shown the question, takes the mark with it; an
  Esc that reaches the session before the app has heard of the question is not
  counted (no watch stands yet), so the question is never seen on the screen and
  the mark stays until the next key or event. It takes an answer faster than the
  CLI's hook. An answer the CLI draws more than 2 s after the key, behind other
  drawing, can leave the mark until the next key or event.
- Requests with 20 agents: not measured. None of the added events is sent per
  tool call (a permission asked or denied, a failed call, an MCP question, Esc),
  so the number a minute is close to what it was (about two per tool call).
- Only reported, not built: Stop's `background_tasks` could replace the screen
  count (`claudeBackgroundTasks`), but it is only as new as the last Stop, Codex
  sends none and another machine's list is cut at 16, so the screen stays the
  live source.
- CI: the real Claude Code (Windows legs of `claude-conformance`) and the real
  Codex approval cases in the conformance job; in each, also a call a hook of the
  user's own turns down with no question shown, and the known issue's way round
  it (a letter typed and deleted).
- ADR-009 note: the hook events asked of Claude Code, the helper's list of kinds,
  the fields kept of another machine's event (tool_use_id, the types in
  background_tasks, Codex's agent_id), the gateway's answer to four events, the
  reading of a session's screen for a question (a word of what it shows; no text
  of it kept or logged) and the comparison of a call's input in memory (a digest,
  kept no longer than the call, never logged). No answer of the app allows,
  denies or delays a tool. No adversarial pass in this lane; held to the one
  round before stable.
- Left for later: the helper's version (0.5.0, at the cut); Codex's
  `request_user_input_async`, which does not wait, is not mapped.
