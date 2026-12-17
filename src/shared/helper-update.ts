/**
 * 2.1.3-beta.32 (lane L15): a
 * tab's session helper update, as main tells the renderer (IPC
 * REMOTE_HELPER_UPDATE).
 *
 * The owner's words: "if the helper needs upgrading it should happen
 * seamlessly"; "clicking check to repair it doesnt make sense - this should
 * happen automatically". A tab whose machine has another helper file than
 * this build's waits while the app installs this build's there (the Check's
 * own install, no user step), then starts again by its own Restart, which
 * attaches a kept session again. The renderer shows a state, never a
 * sentence: `updating` (Updating helper), `failed` (Helper update failed,
 * one reason line by the D57 codes, Retry). 2.1.3-beta.38 (the remote
 * cutover): `usual-path` is gone; a tab that had the usual SSH path once
 * started there after a failed update, and now says the failure, with Retry,
 * as any tab does.
 *
 * 2.1.3-beta.39 (lane LEG39, PR 1): `again` is the same Restart for a reason
 * that is no update: the session helper attached a tab to its session under
 * tmux and found none (remote-helper/tmux-reattach.ts), so the tab starts
 * again by its own Restart, as a new tab does. Nothing is said and nothing is
 * read again.
 */
import { MACHINE_REASON_DATA_MAX, MACHINE_STATE_WORDS, isMachineReasonCode, machineReasonText, reasonDataText, type MachineReasonCode } from './machine-reason-words'

export const HELPER_UPDATE_STATES = Object.freeze(['updating', 'updated', 'failed', 'again'] as const)
export type HelperUpdateState = (typeof HELPER_UPDATE_STATES)[number]

export interface HelperUpdateNotice {
  /** The terminal's id: a tab's, or its partner's. */
  sessionId: string
  state: HelperUpdateState
  /** `failed`: the reason, as a D57 code. */
  code?: MachineReasonCode
  /** `failed`: the reason in the machine's own words, one line (reasonDataText), where no code names it. */
  data?: string
  /** `failed`: the machine could not be reached at all. */
  unreachable?: true
}

/** The longest terminal id the notice carries (the preload's bound). */
export const HELPER_UPDATE_ID_MAX = 200

/** A notice read strictly (the preload's check): null when anything is off. */
export function readHelperUpdateNotice(x: unknown): HelperUpdateNotice | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  if (typeof o.sessionId !== 'string' || o.sessionId.length === 0 || o.sessionId.length > HELPER_UPDATE_ID_MAX) return null
  if (typeof o.state !== 'string' || !(HELPER_UPDATE_STATES as readonly string[]).includes(o.state)) return null
  const n: HelperUpdateNotice = { sessionId: o.sessionId, state: o.state as HelperUpdateState }
  if (o.state !== 'failed') return n
  if (o.code !== undefined) {
    if (!isMachineReasonCode(o.code)) return null
    n.code = o.code
  }
  if (o.data !== undefined) {
    if (typeof o.data !== 'string' || o.data.length > MACHINE_REASON_DATA_MAX) return null
    n.data = o.data
  }
  if (o.unreachable === true) n.unreachable = true
  return n
}

/** The one reason line a failed update shows (D57): Not reachable; else the
 *  code's line; else the machine's own words, cut to one line. */
export function helperUpdateReason(n: Pick<HelperUpdateNotice, 'code' | 'data' | 'unreachable'>): string {
  if (n.unreachable) return MACHINE_STATE_WORDS.notReachable
  const coded = n.code ? machineReasonText(n.code) : null
  if (coded) return coded
  return n.data ? reasonDataText(n.data) : ''
}
