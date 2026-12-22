## 2026-12-22 -- A question keeps Needs you until it is answered (#861)

- One rule for every assistant (`attention-source.ts`): what waits is kept per
  session and agent, and per call where an event names one
  (`attention-state.ts`, renamed from `codex-idle-attention.ts`). Another agent's
  event changes nothing. What only one CLI needs its package declares
  (`SessionProvider.attentionHooks`, `questionTools`); nothing tests a CLI by
  name.
- Events asked of Claude Code, added: PermissionRequest, PostToolUseFailure,
  Elicitation, ElicitationResult (all older than the app's minimum, 2.1.278), and
  Interrupt from 2.1.335 only, as an older one opens with a warning about a name
  it does not know. Left out: PermissionDenied (the agent's next event covers
  it), PreCompact, SessionEnd.
- Codex: none added. Its Interrupt (and SubagentStart and SubagentStop) would be
  a new hook for every account to trust, and the app answers no hook review
  (ADR-049). For the main session to decide.
- Helper: HELPER_HOOK_KINDS and HOOK_KINDS name 14. The version is raised to
  0.5.0 at the cut, not here. A Claude Code tab kept on an earlier holder passes
  on the nine until it is restarted: its questions come from the CLI's own
  notification.
- The gateway answers PermissionRequest, Elicitation and ElicitationResult with
  200 and no body. The helper's hook mode prints only for Stop and
  UserPromptSubmit. No hook entry asks a CLI to block on a failure.
- Window: the push says `question`. An open question is not cleared by opening
  its tab and never reads asleep; a finished turn is cleared by opening it, as
  before. Interrupt ends working as Stop does.
- Codex's questions about its folder (a new folder; 0.179.0 "Folder access")
  come before any hook: read on the screen from the run's start until its
  composer is first seen (`SessionRunScreen.onQuestion`).
- A question that ends with no event: an agent killed or a workflow stopped, the
  main Stop that lists no agent at work (a list long enough to have been cut
  never says that), else the next prompt; a call auto mode turns down, the
  agent's next event or its SubagentStop; a declined Codex approval and Esc on a
  Claude Code older than 2.1.335, the next prompt; a link lost, the holder's
  events replay; the app started again, only what is replayed; the run ends, the
  release table's row `idleMarks`.
- Known limits: a second call of the asking agent that starts while its question
  shows ends the mark (the rule is the agent's next event); a permission that
  auto mode turns down can show the mark for a moment.
- Requests with 20 agents: not measured. None of the added events is sent per
  tool call (a permission asked, a failed call, an MCP question, Esc), so the
  number a minute is close to what it was (about two per tool call).
- Only reported, not built: Stop's `background_tasks` could replace the screen
  count (`claudeBackgroundTasks`), but it is only as new as the last Stop, Codex
  sends none and another machine's list is cut at 16, so the screen stays the
  live source.
- CI: the real Claude Code (Windows legs of `claude-conformance`) and the real
  Codex approval cases in the conformance job.
- ADR-009 note: the hook events asked of Claude Code, the helper's list of kinds,
  the fields kept of another machine's event (tool_use_id, the types in
  background_tasks, Codex's agent_id), the gateway's answer to three events and
  one screen reading. No answer of the app allows, denies or delays a tool. No
  adversarial pass in this lane; held to the one round before stable.
- Left for later: the helper's version (0.5.0, at the cut); Codex's
  `request_user_input_async`, which does not wait, is not mapped.
