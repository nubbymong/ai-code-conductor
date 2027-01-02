/**
 * 2.1.3-beta.40 (lane STAT40, the approved "Title bar statuses" v1): a tab's
 * own terminal says to the window when it starts to attach to its session
 * again, when its link is back, and when it has given up, so the title bar can
 * name the machine and the session that were lost (main/session-helper/
 * helper-pty.ts LinkRetryNotice, channel pty:linkRetry). These are the shape
 * both sides use, and the one check the preload makes of what main sends.
 *
 * It is a word of its own, not a widening of pty:heldLink: that channel's `off`
 * draws the status line's Reconnect, which a tab on another machine cannot use,
 * and its words are for a tab on this computer only (shared/held-link.ts).
 */

/** `retrying`: its connection dropped and it attaches again; `back`: attached
 *  again (or started again after a loss); `gaveup`: it could not be attached,
 *  and nothing tries on its own. */
export const LINK_RETRY_WORDS = ['retrying', 'back', 'gaveup'] as const
export type LinkRetryState = (typeof LINK_RETRY_WORDS)[number]

/** One word of a tab's retry: the tab's id, the number of the terminal that
 *  said it (larger for a later terminal of the same tab), and what it said.
 *  Nothing from the terminal itself goes with it. */
export interface LinkRetryWord {
  sessionId: string
  terminal: number
  word: LinkRetryState
}

/** A word main sent, as it is, or null for anything else. */
export function readLinkRetryWord(raw: unknown): LinkRetryWord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const w = raw as Record<string, unknown>
  if (typeof w.sessionId !== 'string' || w.sessionId.length === 0 || w.sessionId.length > 200) return null
  if (typeof w.terminal !== 'number' || !Number.isSafeInteger(w.terminal) || w.terminal < 0) return null
  if (typeof w.word !== 'string' || !(LINK_RETRY_WORDS as readonly string[]).includes(w.word)) return null
  return { sessionId: w.sessionId, terminal: w.terminal, word: w.word as LinkRetryState }
}
