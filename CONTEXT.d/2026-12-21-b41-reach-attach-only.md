## 2026-12-21 -- REACH41 PR 4: a start that can only attach, from its first step (2.1.3-beta.42, lane REACH41)

PR 3 made a start attach-only from its first wait on. PR 4 lets the window ask for it from the first step, gives the helper update the
same rule, and makes a start that launched on a conversation say so. ADR-066 has the decision (an amendment note at its end).

### What was built (commits on feat/b41-reach-attach-only, after PR 3's merge in the aggregate)

- The spawn flag `attachOnly` (pty:spawn): a strict `true` in the door's schema (src/main/ipc/pty-handlers.ts), accepted only with ssh and the
  helper's kept mark (`remoteVia: 'helper'`), refused with a Terminal only tab or a sign-in. The door passes main the RAW options, so main
  (src/main/remote-helper/index.ts startThroughHelper) takes `=== true` again, and only on the route of a tab its machine keeps (a holder that runs
  until it is ended, on the machine itself: no container, no step, no tmux, not a partner terminal). Any other route makes nothing and says
  Launch not made (a sign-in route says its own refusal first). The driver (src/main/remote-helper/session.ts) sets `attachOnly` from the option and
  refuses to be built attach-only where it could not wait on the owner.
- The window's one-shot mark (src/renderer/utils/attachOnly.ts): set by a press on a card in Remote Resumable and by Re-attach for a helper
  session, and by the helper update's own restart (below); spent by TerminalView's spawn beside the fresh-conversation mark, so a later start never
  inherits it; forgotten by any Restart that does not ask for it.
- The helper update (src/main/remote-helper/helper-update.ts, `waitForHelperUpdate`): a tab its machine keeps whose update did not REACH its machine
  no longer says Helper update failed with Retry. It waits on the owner as a kept tab does (a new `ReachWaiter.byAnswer` in reach.ts: settled by
  ANY answer of the machine, a list or a helper that does not run, never by what the list holds), stands waiting for the window (the tab's reach
  words take over; the Updating helper word is let go of by a new `waiting` state), and when the machine answers the update runs once for the
  machine (`updateHelperOnce`) and the notice says `updated` with `attachOnly: true`: the window's start that follows only attaches. The first
  round, the machine reached at once, is the user's own start and carries none, unless the spawn itself was attach-only. An update the machine
  answered and failed stays with Retry, as does a tab that is not kept. Closing the tab, or a Restart, leaves the owner at once; a machine
  removed meanwhile ends in Helper update failed (Retry). A press on a waiting tab goes on with the update's machine (`pressRemoteTab`).
- The strict reader (src/shared/helper-update.ts): `attachOnly` is a `true` and only on `updated`; any other value, or any other state, makes the
  notice unreadable (null). `waiting` is a state of its own that carries nothing else.
- Conversation resumed: a kept tab's start that LAUNCHED its program on the tab's conversation (its session was over: a restored tab whose session
  ended meanwhile, or a Restart after Ended) sends one flow-state push `resumed: true` at its first attach (never in the catch-up answer; never for an
  attach to the session the machine kept, a new tab, a start made attach-only, a tab that is not kept or a partner terminal). The window says it in the
  tab's toast with the words `Conversation resumed` (TOAST_WORDS), a state, no sentence, a time of its own, resolved by a Restart.
- Words and surfaces: changelog line and CHANGELOG.md; the sessions paragraph of app-knowledge.ts; the stale known issue that Reconnect starts a
  program anew (beta.40) is deleted with its test pin, because PR 3 made it untrue; docs/USER_GUIDE.md ("After an app update"). No tip, tour card or
  README change: nothing here is something a user would not find alone.
- Tests: spawn-attach-only (the flag's strictness), attach-only (proof (d): four helper states times three session states, no hold exec and no
  term.launch with the flag, and the control), attach-only-route (the route gate and its five refusals, a mutant turned four red), attach-only-mark and
  helper-update-attach-only (the window), helper-update-owner (the owner's wait on a fake clock: waiting, updated with attachOnly, answered failure
  keeps Retry, leave on close, machine removed, a press, a helper that does not run, a machine that no longer lists the session; two mutants
  each turn tests red), conversation-resumed (main and the window; two mutants each turn one red), remote-starts (the update's `updated` is sent
  from one place and carries attachOnly after a wait).
- Remote-parity ledger (tests/wp1/remote-parity.json): one place added for the schema's `!opts.ssh` (K13). A later PR that touches the same file
  keeps it.

### ADR-009 note

Touches: the door's schema and options in pty-handlers.ts (a new field and its refinement), the preload and renderer types of `pty.spawn`, the
helper update notice (a new state, a new field, its strict reader in src/shared/helper-update.ts), main's `startThroughHelper` (the route gate and
the sign-in refusal), `RemoteDriver`'s constructor and start guard, the update owner (`waitForHelperUpdate`, `updateHelperOnce`, `ReachWaiter.byAnswer`),
`pressRemoteTab`, and the flow-state push's new field. What an attacker should try: a start made to lose `attachOnly` on its way (a value that is
not `true`, the flag sent on a non-kept route, a Re-attach or a card press that launches after a helper update, a restart that drops the mark);
`attachOnly` forged on a route that cannot attach (a container, a step, tmux, a partner terminal, a Terminal only tab); retries (the update's tries)
used to lock an account or to run the update more than once for a machine; an update run by an automatic try on a machine whose answer is not the
machine's own; a notice that carries `attachOnly` on another state, or twice; a window that sends the press for a tab it does not own. The pass
itself is held for the release candidate.

### What is left for PR 5

The cards join the owner: a left-running card of a machine that is out of reach waits too, Ended stays until Remove, and the window's own ping,
liveness and gone-session code goes. A card's press for an Ended card starts the conversation again and says Conversation resumed (it is that
start's, not this PR's).
