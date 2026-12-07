/**
 * A spawn that starts a new conversation (2.1.3-beta.31, planning #533, plan
 * D32; the main side of open PR #651, re-applied at today's resume picks).
 *
 * The spawn option `freshConversation: true` comes from a Switch Account's
 * "Start a new conversation". Every resume target main would otherwise use
 * at a local launch goes through here: the launch gate's view of the
 * Claude Code target (pty-manager.ts managedLaunchGateDirs), Claude Code's
 * own pick (a restored tab's persisted target, else the one a Restart kept),
 * and the other local CLI's pick (its local-launch.ts). So the option can
 * only ever REMOVE a resume, never add one: with it, the target is dropped;
 * without it, the target passes as it was, and no target is ever made up.
 * Only `true` counts; anything else keeps the target.
 *
 * `options` is any spawn options object: a provider's narrower view of the
 * same object (one that does not name the field) is read the same way.
 */
export function resumeUnlessFresh<T>(options: object | null | undefined, target: T | undefined): T | undefined {
  return startsFresh(options) ? undefined : target
}

/** Whether the spawn options ask for a new conversation: `true` only. */
export function startsFresh(options: object | null | undefined): boolean {
  return !!options && (options as { readonly freshConversation?: unknown }).freshConversation === true
}
