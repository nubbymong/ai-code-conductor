// 2.1.3-beta.42 (lane REACH41, PR 4): sessions whose next spawn can only attach. A one-shot mark, as the fresh conversation's
// is (utils/freshConversation.ts): a start that brings back a session its machine keeps (a Re-attach on the Machines page, a
// press on a left-running card, and the start that follows a helper update the app's own try ran) sets it, a Restart the user
// presses lets go of it, and the terminal view's launch spends it, sending the spawn option `attachOnly` (a strict true: the
// door, ipc/pty-handlers.ts spawnOptionsSchema, takes it only with ssh and the kept mark). Main then attaches to the session
// its machine keeps for the tab, or says there is none, and never holds or launches (remote-helper/index.ts, session.ts).
// The mark can only take a start's rights away, never add one.
//
// Its own module, not a hook's: the terminal view reads it, and the view's tests replace the hooks with stubs.

const attachNext = new Set<string>()

/** The session's next spawn can only attach. */
export function markAttachOnly(sessionId: string): void {
  attachNext.add(sessionId)
}

/** Lets go of a mark no spawn spent (a Restart the user pressed: their own start, which launches). */
export function forgetAttachOnly(sessionId: string): void {
  attachNext.delete(sessionId)
}

/** Whether the session's spawn can only attach, spending the mark. */
export function takeAttachOnly(sessionId: string): boolean {
  return attachNext.delete(sessionId)
}

/**
 * The spawn option a start sends for its mark: `{ attachOnly: true }` only where the door takes it (ipc/pty-handlers.ts
 * spawnOptionsSchema.attachOnly refuses the whole spawn otherwise): a tab on another machine that carries the kept mark, and is
 * neither a Terminal only tab nor a sign-in tab of either kind. Anything else sends nothing, and the start is the user's own.
 */
export function attachOnlyOption(marked: boolean, tab: { keptOnMachine: boolean; shellOnly: boolean; signIn: boolean }): { attachOnly?: true } {
  return marked && tab.keptOnMachine && !tab.shellOnly && !tab.signIn ? { attachOnly: true } : {}
}
