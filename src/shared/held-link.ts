/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5):
 * a tab on this computer that the session helper holds says its link to its
 * holder to the renderer (main/session-helper/helper-pty.ts HeldLinkNotice,
 * channel pty:heldLink), so the status line draws Reconnect beside Restart,
 * held back while the link is up and live once it is off; the press goes back
 * on pty:reconnectHeld. These are the shapes both sides use, and the one
 * check the preload makes of what main sends.
 */

/** `up`: attached to its holder; `off`: its connection kept dropping, and it
 *  waits, its holder kept, for the tab's Reconnect; `none`: it is over. */
export type HeldLinkState = 'up' | 'off' | 'none'

/** One word of a tab's link: the tab's id, its link, and the number of the
 *  terminal that said it (larger for a later terminal of the same tab). */
export interface HeldLinkWord {
  sessionId: string
  link: HeldLinkState
  terminal: number
}

/** What a Reconnect pressed on a tab did: `started`, its terminal attaches
 *  again (or, for a tab that waits for its machine, the machine is tried now); `linked`, its link was not off, so nothing
 *  was needed; `ended`, its session is over there (the tab says Ended, and its Restart is live); `restart`, nothing
 *  of it is held to attach to and the tab's own Restart is what starts it (a launch that was not made, a start that was
 *  refused, a session another connection took, which then attaches only); `gone`, it is over, ending, let go of, or not
 *  held at all. */
export type HeldReconnectAnswer = 'started' | 'linked' | 'ended' | 'restart' | 'gone'

const LINKS: readonly string[] = ['up', 'off', 'none']

/** A word main sent, as it is, or null for anything else. */
export function readHeldLinkWord(raw: unknown): HeldLinkWord | null {
  if (!raw || typeof raw !== 'object') return null
  const w = raw as Record<string, unknown>
  if (typeof w.sessionId !== 'string' || w.sessionId.length === 0 || w.sessionId.length > 200) return null
  if (typeof w.link !== 'string' || !LINKS.includes(w.link)) return null
  if (typeof w.terminal !== 'number' || !Number.isSafeInteger(w.terminal) || w.terminal < 1) return null
  return { sessionId: w.sessionId, link: w.link as HeldLinkState, terminal: w.terminal }
}

/** An answer main gave, as it is; anything else reads as `gone`. */
export function readHeldReconnectAnswer(raw: unknown): HeldReconnectAnswer {
  return raw === 'started' || raw === 'linked' || raw === 'ended' || raw === 'restart' ? raw : 'gone'
}
