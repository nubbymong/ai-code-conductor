/**
 * 2.1.3-beta.34 (lane UH; planning #532, the approved update hand-over
 * mockup v1, frames b and c): what came of each tab after an app update the
 * user chose Keep running for, as main reports it to the restore notice.
 *
 * The renderer names the tabs the restore brought back (HandoverTab: where
 * each runs, whether it is a terminal, its saved config and whether its
 * session helper there keeps it), and main answers one outcome for each, by
 * what it holds now: the session helper's kept sessions on this computer, and
 * how each SSH tab's start would go (remote-helper/index.ts
 * restoredTabStanding). Both sides read the other's message through the
 * parsers here, so a malformed one reads as no tab. Main sends back no path,
 * no name and nothing of a config: an id, an outcome and, for an SSH tab that
 * waits, one reason key.
 *
 * - kept: its session ran on through the update in the session helper on
 *   this computer, and its tab takes it over when opened.
 * - reattach: an SSH tab whose machine kept its session (its session helper
 *   there, or tmux), which its tab goes back to when opened.
 * - sshWaits: an SSH tab whose session was not kept; it starts again when
 *   opened, and `reason` says why it was not kept. `sessionEnded`: its
 *   machine's session helper was asked and no longer holds the session its
 *   mark names (a holder that ended while the app was closed).
 * - terminal: a Terminal only tab that starts a new terminal when opened.
 * - resume: an agent session tab on this computer that starts again on its
 *   conversation when opened.
 * - stopped: an agent session the update kept running whose session helper
 *   ended while the app was closed; it starts again on its conversation when
 *   opened. 2.1.3-beta.38 (fix round 2): `reason` notKept, one this start
 *   ended by its own rule instead (agent sessions do not go through the
 *   session helper now, or the last run held it with no record of it).
 */

/** Why an SSH tab's session was not kept through the update. */
export const HANDOVER_REASONS = [
  'notPersistent',
  'notKeptThere',
  'notKept',
  'configGone',
  'helperOff',
  'notChecked',
  'container',
  'postConnect',
  'sudoPassword',
  'passwordSignIn',
  'windowsShell',
  'machineNotAdded',
  'noHelperBuild',
  'helperUpdateFailed',
  'sessionEnded',
] as const

export type HandoverReason = typeof HANDOVER_REASONS[number]

export const HANDOVER_OUTCOMES = ['kept', 'reattach', 'sshWaits', 'terminal', 'resume', 'stopped'] as const

export type HandoverOutcomeKind = typeof HANDOVER_OUTCOMES[number]

/** A tab the restore brought back, as the renderer names it to main. */
export interface HandoverTab {
  id: string
  where: 'local' | 'ssh'
  /** A Terminal only tab. */
  terminal: boolean
  /** Its saved config (an SSH tab's start is bound to it). */
  configId?: string
  /** The tab's provider id, for an agent session's tab. */
  provider?: string
  /** An SSH tab whose session the session helper on its machine keeps (its saved mark). */
  marked?: boolean
  /** 2.1.3-beta.38 (fix round 1): asked by the window at its load, before any
   *  restore, for the tabs to bring back at once (session-persistence.ts
   *  liveTabsAtStart): main answers a local tab kept only after a run that
   *  did not quit, never right after an update. */
  atStart?: boolean
}

/** 2.1.3-beta.38 (fix round 2): the one reason a stop carries: this start
 *  ended the session by its own rule (`stopped`, above). None: its session
 *  helper ended while the app was closed. */
export type StoppedReason = 'notKept'

/** What the session helper on this computer says of a local tab's session
 *  (main's update-handover.ts makes its outcome): kept; stopped, its holder
 *  ended; notKept, this start ended it by its own rule. */
export type LocalHandover = 'kept' | 'stopped' | StoppedReason

export type HandoverOutcome =
  | { id: string; outcome: Exclude<HandoverOutcomeKind, 'sshWaits' | 'stopped'> }
  | { id: string; outcome: 'sshWaits'; reason: HandoverReason }
  | { id: string; outcome: 'stopped'; reason?: StoppedReason }

/** At most this many tabs are read; more is not a real window. */
export const HANDOVER_MAX_TABS = 512

/** A tab id as the session helper carries it (protocol.ts APP_PTY_ID_RE). */
const TAB_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
/** A saved config id (pty-handlers.ts configIdSchema). */
const CONFIG_ID_RE = /^[A-Za-z0-9]{1,64}$/
/** A provider id's shape (the registry decides whether it is one). */
const PROVIDER_ID_RE = /^[a-z][a-z0-9-]{0,31}$/

const isReason = (v: unknown): v is HandoverReason => typeof v === 'string' && (HANDOVER_REASONS as readonly string[]).includes(v)
const isOutcome = (v: unknown): v is HandoverOutcomeKind => typeof v === 'string' && (HANDOVER_OUTCOMES as readonly string[]).includes(v)

/** Main's read of the renderer's list: each tab of the tab id shape once
 *  (the first naming wins), `where` local or ssh, `terminal` a boolean; a
 *  config id, a provider id, the mark and `atStart` only where they read
 *  (the mark and `atStart` only as true). Anything else is left out. */
export function handoverTabsFrom(raw: unknown): HandoverTab[] {
  if (!Array.isArray(raw)) return []
  const out: HandoverTab[] = []
  const seen = new Set<string>()
  for (const v of raw.slice(0, HANDOVER_MAX_TABS)) {
    if (!v || typeof v !== 'object') continue
    const t = v as Record<string, unknown>
    if (typeof t.id !== 'string' || !TAB_ID_RE.test(t.id) || seen.has(t.id)) continue
    if (t.where !== 'local' && t.where !== 'ssh') continue
    if (typeof t.terminal !== 'boolean') continue
    seen.add(t.id)
    out.push({
      id: t.id,
      where: t.where,
      terminal: t.terminal,
      ...(typeof t.configId === 'string' && CONFIG_ID_RE.test(t.configId) ? { configId: t.configId } : {}),
      ...(typeof t.provider === 'string' && PROVIDER_ID_RE.test(t.provider) ? { provider: t.provider } : {}),
      ...(t.marked === true ? { marked: true } : {}),
      ...(t.atStart === true ? { atStart: true } : {}),
    })
  }
  return out
}

/** The renderer's read of main's answer: one outcome for each tab it asked
 *  about (`asked`), the first answer for a tab winning; an answer for a tab
 *  it did not ask about, an outcome it does not know, or a wait with no
 *  reason it knows is left out. A stop keeps only its own reason (notKept). */
export function handoverOutcomesFrom(raw: unknown, asked: ReadonlySet<string>): HandoverOutcome[] {
  if (!Array.isArray(raw)) return []
  const out: HandoverOutcome[] = []
  const seen = new Set<string>()
  for (const v of raw.slice(0, HANDOVER_MAX_TABS)) {
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    if (typeof o.id !== 'string' || !asked.has(o.id) || seen.has(o.id) || !isOutcome(o.outcome)) continue
    if (o.outcome === 'sshWaits') {
      if (!isReason(o.reason)) continue
      out.push({ id: o.id, outcome: 'sshWaits', reason: o.reason })
    } else if (o.outcome === 'stopped') {
      out.push({ id: o.id, outcome: 'stopped', ...(o.reason === 'notKept' ? { reason: 'notKept' as const } : {}) })
    } else {
      out.push({ id: o.id, outcome: o.outcome })
    }
    seen.add(o.id)
  }
  return out
}
