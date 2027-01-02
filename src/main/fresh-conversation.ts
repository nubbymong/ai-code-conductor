/**
 * A spawn that starts a new conversation (2.1.3-beta.31, plan
 * D32; the main side of open PR #651, re-applied at today's resume picks).
 *
 * The spawn option `freshConversation: true` comes from a Switch Account's
 * "Start a new conversation" and a Restart that starts one. Every resume target main would otherwise use
 * at a local launch goes through here: the launch gate's view of the
 * Claude Code target (pty-manager.ts managedLaunchGateDirs), Claude Code's
 * own pick (a restored tab's persisted target, else the one a Restart kept),
 * and the other local CLI's pick (its local-launch.ts). So the option can
 * only ever REMOVE a resume, never add one: with it, the target is dropped;
 * without it, the target passes as it was, and no target is ever made up.
 * Only `true` counts; anything else keeps the target.
 *
 * Its second value, `'when-started'` (startsWhenStarted), is a config's New
 * conversation each time, for a start that may only attach to a session that
 * runs: nothing is let go of before the start is known to be real. On this
 * computer the spawn door turns it into `true` behind its last refusal, and
 * the kept conversation is let go of where the new process starts
 * (pty-manager.ts, at the adoption), which a held start may never reach; on
 * another machine the session helper's path leaves the conversation out of the
 * launch and lets go of it once a new session runs.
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

/** Whether the spawn options ask for a new conversation once the start really
 *  happens: `'when-started'` only. Not a fresh start yet (startsFresh). */
export function startsWhenStarted(options: object | null | undefined): boolean {
  return !!options && (options as { readonly freshConversation?: unknown }).freshConversation === 'when-started'
}

/** What a place that keeps a conversation the tab's next start would resume
 *  lets go of (`options`: the spawn that asked for a new conversation). */
type FreshStartDrop = (sessionId: string, options: object) => void

const drops = new Set<FreshStartDrop>()

/**
 * Registers what a place that keeps a conversation for a tab's next start
 * lets go of when the tab asks for a new one (dropResumeAtFreshStart). Each
 * keeper registers its own, so this module needs none of them (they import
 * it): the terminal manager's self-captured target, the target a Restart's
 * kill kept, and the session helper's kept conversation. A registration only
 * ever removes what its keeper holds.
 */
export function onFreshStart(drop: FreshStartDrop): void {
  drops.add(drop)
}

/**
 * The spawn door's first step for a start that asks for a new conversation
 * (pty:spawn, once the options passed their schema, BEFORE the provider rule
 * or any other refusal): the conversation the tab was on is let go of there
 * and then, so a start that main then refuses (its provider is off, another
 * copy of its config runs) leaves nothing for a later plain Restart to carry
 * on with: the user asked not to carry that conversation on. Only `true`
 * counts (startsFresh). It can only remove a resume, never add one.
 * Its other caller is the adoption in pty-manager.ts, once a process runs.
 */
export function dropResumeAtFreshStart(sessionId: string, options: object | null | undefined): void {
  if (!options || !startsFresh(options)) return
  for (const drop of drops) {
    try {
      drop(sessionId, options)
    } catch {
      // A drop that fails leaves its target where it was: the start itself still goes on, as it did.
    }
  }
}
