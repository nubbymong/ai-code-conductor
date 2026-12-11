// What Ask Conductor may read of the app's live state (2.1.3-beta.34, the
// approved "Ask Conductor with mods" v2, canvas 5811407c): the machines and
// their helpers, the sessions on each, and the accounts by their weekly band.
// The same figures the Machines page, the Services overlay and the Accounts
// page already show, and nothing more: names as those pages write them, the
// share used and the hours to its reset, states as words. Never a path, an
// address, an e-mail, a token, a device id or a profile id.
//
// One shape for three readers: the window builds it from what it holds
// (renderer/lib/askAppState.ts), main keeps the newest one it was handed
// (main/ask-conductor/app-state-store.ts), and the Conductor MCP server's
// read-only `app_state` tool answers it to an Ask Conductor session, where
// the session's mod draws the band and the /machines and /accounts panes
// from it.
//
// readAskAppState is the boundary: it rebuilds the value field by field from
// the allowlist below, so a field the window did not mean to send (or one a
// later change adds by mistake) never reaches the session.

/** The shape's version: a reader refuses any other. */
export const ASK_APP_STATE_VERSION = 1

/** Bounds, so one value stays small and drawable. */
export const ASK_APP_STATE_MAX_MACHINES = 32
export const ASK_APP_STATE_MAX_SESSIONS = 64
export const ASK_APP_STATE_MAX_ACCOUNTS = 64
export const ASK_APP_STATE_MAX_TEXT = 80

/** A share's band: the app's one rule (renderer usage-dots ragFor); `none`
 *  with no share read. */
export type AskBand = 'green' | 'amber' | 'red' | 'none'

/** A machine's own state, as the Machines page words it. */
export type AskMachineState = 'ready' | 'reachable' | 'needs-check' | 'not-reachable'

/** Its session helper, as the Services overlay words it: healthy, needs a
 *  check (or is reconnecting, unreachable, failed), or none there. */
export type AskHelperState = 'healthy' | 'needs-check' | 'none'

/** A session's state: working, waiting on the person, or idle. */
export type AskSessionState = 'working' | 'needs-you' | 'idle'

export interface AskSession {
  /** The tab's name. */
  name: string
  state: AskSessionState
}

export interface AskMachine {
  /** "This computer", or the machine's name on the Machines page. */
  name: string
  /** This computer. */
  here: boolean
  state: AskMachineState
  helper: AskHelperState
  /** The helper's version ("0.1.0"); null when none was read. */
  helperVersion: string | null
  /** Claude Code's version there ("2.1.337"); null when none was read. */
  claudeCode: string | null
  sessions: AskSession[]
}

export interface AskAccount {
  /** The account's name on the Accounts page. */
  name: string
  /** The share of its weekly window used (0..100); null with none read. */
  weekly: number | null
  band: AskBand
  /** Hours to that window's reset, rounded up; null with none to come. */
  resetsInHours: number | null
  /** A session runs on it (the Accounts page's In use). */
  inUse: boolean
  /** The first such session's tab name; null with none. */
  session: string | null
}

export interface AskAppState {
  v: typeof ASK_APP_STATE_VERSION
  /** The app's version ("2.1.3-beta.34"). */
  app: string
  /** When the window built it (ms since 1970, this computer's clock). */
  at: number
  machines: AskMachine[]
  accounts: AskAccount[]
}

const MACHINE_STATES: ReadonlySet<string> = new Set<AskMachineState>(['ready', 'reachable', 'needs-check', 'not-reachable'])
const HELPER_STATES: ReadonlySet<string> = new Set<AskHelperState>(['healthy', 'needs-check', 'none'])
const SESSION_STATES: ReadonlySet<string> = new Set<AskSessionState>(['working', 'needs-you', 'idle'])
const BANDS: ReadonlySet<string> = new Set<AskBand>(['green', 'amber', 'red', 'none'])

/** One line of plain text: control and format characters (bidi marks, zero
 *  widths) and line breaks go, runs of space close up, cut to the bound. Not
 *  a string: null. */
function text(v: unknown, max = ASK_APP_STATE_MAX_TEXT): string | null {
  if (typeof v !== 'string') return null
  const clean = v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim()
  return clean.length === 0 ? null : clean.slice(0, max)
}

/** A version as three or four dot-separated parts of digits (an optional
 *  pre-release word after a hyphen); anything else is null. */
function version(v: unknown): string | null {
  const t = text(v, 40)
  return t !== null && /^\d{1,6}(\.\d{1,6}){1,3}(-[0-9A-Za-z.]{1,24})?$/.test(t) ? t : null
}

function oneOf<T extends string>(v: unknown, set: ReadonlySet<string>, fallback: T): T {
  return typeof v === 'string' && set.has(v) ? (v as T) : fallback
}

function share(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null
}

function hours(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(9999, Math.ceil(v)) : null
}

function list(v: unknown, max: number): unknown[] {
  return Array.isArray(v) ? v.slice(0, max) : []
}

function field(o: unknown, k: string): unknown {
  return o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined
}

function readSession(s: unknown): AskSession | null {
  const name = text(field(s, 'name'))
  if (name === null) return null
  return { name, state: oneOf<AskSessionState>(field(s, 'state'), SESSION_STATES, 'idle') }
}

function readMachine(m: unknown): AskMachine | null {
  const name = text(field(m, 'name'))
  if (name === null) return null
  return {
    name,
    here: field(m, 'here') === true,
    state: oneOf<AskMachineState>(field(m, 'state'), MACHINE_STATES, 'needs-check'),
    helper: oneOf<AskHelperState>(field(m, 'helper'), HELPER_STATES, 'none'),
    helperVersion: version(field(m, 'helperVersion')),
    claudeCode: version(field(m, 'claudeCode')),
    sessions: list(field(m, 'sessions'), ASK_APP_STATE_MAX_SESSIONS).map(readSession).filter((s): s is AskSession => s !== null),
  }
}

/** The band of a share: the app's one rule (renderer usage-dots ragFor:
 *  red from 90, amber from 50). */
export function askBandOf(weekly: number | null): AskBand {
  if (weekly === null) return 'none'
  if (weekly >= 90) return 'red'
  if (weekly >= 50) return 'amber'
  return 'green'
}

function readAccount(a: unknown): AskAccount | null {
  const name = text(field(a, 'name'))
  if (name === null) return null
  const weekly = share(field(a, 'weekly'))
  const band = oneOf<AskBand>(field(a, 'band'), BANDS, askBandOf(weekly))
  return {
    name,
    weekly,
    // A band with no share is none; a share's band is its own.
    band: weekly === null ? 'none' : band === 'none' ? askBandOf(weekly) : band,
    resetsInHours: hours(field(a, 'resetsInHours')),
    inUse: field(a, 'inUse') === true,
    session: text(field(a, 'session')),
  }
}

/**
 * The value as an Ask Conductor session may read it, rebuilt from the
 * allowlist above, or null when it is not one (no object, another version,
 * no machine and no account list). Only the fields named here are copied:
 * anything else the input carries is left behind.
 */
export function readAskAppState(raw: unknown): AskAppState | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (field(raw, 'v') !== ASK_APP_STATE_VERSION) return null
  const machines = field(raw, 'machines')
  const accounts = field(raw, 'accounts')
  if (!Array.isArray(machines) || !Array.isArray(accounts)) return null
  const at = field(raw, 'at')
  return {
    v: ASK_APP_STATE_VERSION,
    app: version(field(raw, 'app')) ?? '',
    at: typeof at === 'number' && Number.isFinite(at) && at > 0 ? Math.floor(at) : 0,
    machines: list(machines, ASK_APP_STATE_MAX_MACHINES).map(readMachine).filter((m): m is AskMachine => m !== null),
    accounts: list(accounts, ASK_APP_STATE_MAX_ACCOUNTS).map(readAccount).filter((a): a is AskAccount => a !== null),
  }
}
