// What a Codex conversation's own record says the session may do (2.1.3-beta.42,
// #847, #858). ONE reading for every reader on this computer: the tab's mode
// pill (the record's tail) and Insights' count of read-only sessions. The
// session helper reads the same lines on another machine
// (helper/src/codex_status.rs), and both are held to one table of lines
// (tests/fixtures/codex/rights-lines.json). The window's words for what is read
// here are its own package's (src/renderer/providers/codex/run.ts).
//
// The record is Codex's rollout: each turn writes `turn_context`, each change of
// the settings writes `thread_settings_applied`; both carry the approval policy,
// the reviewer and the permission profile (older versions: `sandbox_policy`,
// beside it or in its place). Anything this reading does not know is `other`,
// which is never a named mode.

import type { RunRights, RunRightsReport } from '../../../shared/types'

type Sandbox = RunRights['sandbox']

const object = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** The wider of two readings of one line. `other` (not known) stands over both. */
const WIDTH: Record<Sandbox, number> = { 'read-only': 0, workspace: 1, none: 2, other: 3 }

/** What an entry of a permission profile gives, in Codex's words (`none` is its other word for `deny`). */
const ACCESS_WORDS = new Set<unknown>(['read', 'write', 'deny', 'none'])

const LEGACY_SANDBOX: Record<string, Sandbox> = { 'read-only': 'read-only', 'workspace-write': 'workspace', 'danger-full-access': 'none' }

/** A path as compared: one separator, no end one, and no case on a Windows drive path. */
function plainPath(p: string): string {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[A-Za-z]:/.test(s) ? s.toLowerCase() : s
}

const under = (p: unknown, cwd: unknown): boolean => {
  if (typeof p !== 'string' || typeof cwd !== 'string' || cwd === '') return false
  const a = plainPath(p)
  const b = plainPath(cwd)
  return !a.split('/').includes('..') && (a === b || a.startsWith(`${b}/`))
}

/** Whether a write entry of a permission profile is inside the project folder or a temporary folder. */
function inside(entry: Record<string, unknown>, cwd: unknown): boolean {
  const path = object(entry.path)
  if (path?.type === 'special') {
    const kind = object(path.value)?.kind
    return kind === 'project_roots' || kind === 'current_working_directory' || kind === 'tmpdir' || kind === 'slash_tmp'
  }
  return path?.type === 'path' && under(path.path, cwd)
}

/** The sandbox a permission profile gives, and whether it reaches further than the project; null when it says nothing of
 *  the file system (an older record's, which the `sandbox_policy` beside it says). */
function fromProfile(profile: unknown, cwd: unknown): { sandbox: Sandbox; wider: boolean } | null {
  const p = object(profile)
  if (!p) return null
  const network = p.network === 'enabled'
  if (p.type === 'disabled') return { sandbox: 'none', wider: false }
  if (p.type !== 'managed') return { sandbox: 'other', wider: network }
  // A word of network or access this reading does not know may give more than any it does.
  const strangeNetwork = p.network !== undefined && !network && p.network !== 'restricted'
  const fs = object(p.file_system)
  if (!fs) return strangeNetwork ? { sandbox: 'other', wider: false } : null
  if (fs.type === 'unrestricted') return { sandbox: 'none', wider: false }
  if (fs.type !== 'restricted' || !Array.isArray(fs.entries)) return { sandbox: 'other', wider: network }
  const entries = fs.entries.map(object).filter((e): e is Record<string, unknown> => e !== null)
  const writes = entries.filter((e) => e.access === 'write')
  if (writes.some((e) => object(object(e.path)?.value)?.kind === 'root' && object(e.path)?.type === 'special')) return { sandbox: 'none', wider: false }
  if (strangeNetwork || entries.some((e) => !ACCESS_WORDS.has(e.access))) return { sandbox: 'other', wider: network }
  return { sandbox: writes.length > 0 ? 'workspace' : 'read-only', wider: network || writes.some((e) => !inside(e, cwd)) }
}

function fromPolicy(policy: unknown, cwd: unknown): { sandbox: Sandbox; wider: boolean } | null {
  const p = object(policy)
  if (!p) return null
  const sandbox = typeof p.type === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_SANDBOX, p.type) ? LEGACY_SANDBOX[p.type] : 'other'
  const roots = Array.isArray(p.writable_roots) ? p.writable_roots : []
  return { sandbox, wider: sandbox !== 'none' && (p.network_access === true || roots.some((r) => !under(r, cwd))) }
}

/** The rights one record's settings name (a turn_context's payload, or a settings line's `thread_settings`); null when they
 *  name none at all. */
export function codexRightsOf(settings: unknown): RunRights | null {
  const s = object(settings)
  if (!s || (s.approval_policy === undefined && s.permission_profile === undefined && s.sandbox_policy === undefined)) return null
  const read = [fromProfile(s.permission_profile, s.cwd), fromPolicy(s.sandbox_policy, s.cwd)].filter((r): r is { sandbox: Sandbox; wider: boolean } => r !== null)
  const sandbox = read.reduce<Sandbox | null>((widest, r) => (widest === null || WIDTH[r.sandbox] > WIDTH[widest] ? r.sandbox : widest), null) ?? 'other'
  const wider = sandbox !== 'none' && read.some((r) => r.wider)
  const approval = s.approval_policy
  const reviewer = s.approvals_reviewer
  return {
    sandbox,
    asks: approval === 'on-request' || approval === 'never' ? approval : 'other',
    reviewer: reviewer === undefined || reviewer === null || reviewer === 'user' ? 'user' : reviewer === 'auto_review' || reviewer === 'guardian_subagent' ? 'assistant' : 'other',
    ...(wider ? { wider: true as const } : {}),
    ...(object(s.collaboration_mode)?.mode === 'plan' ? { plan: true as const } : {}),
  }
}

/** A line of the record that bears on the rights: a turn begun or ended, a turn's own settings (`turn`), or a change of the
 *  conversation's (`set`). `at`: when it was written (NaN when it does not say). */
export type CodexRightsEvent =
  | { at: number; kind: 'start' | 'end' }
  | { at: number; kind: 'turn' | 'set'; rights: RunRights }

/** The line's part in the rights, or null. `line` is one parsed line of the record. */
export function codexRightsEvent(line: unknown): CodexRightsEvent | null {
  const l = object(line)
  const p = object(l?.payload)
  if (!l || !p) return null
  const at = typeof l.timestamp === 'string' ? Date.parse(l.timestamp) : Number.NaN
  if (l.type === 'turn_context') {
    const rights = codexRightsOf(p)
    return rights ? { at, kind: 'turn', rights } : null
  }
  if (l.type !== 'event_msg') return null
  if (p.type === 'task_started') return { at, kind: 'start' }
  if (p.type === 'task_complete' || p.type === 'turn_aborted') return { at, kind: 'end' }
  if (p.type !== 'thread_settings_applied') return null
  const rights = codexRightsOf(p.thread_settings)
  return rights ? { at, kind: 'set', rights } : null
}

/** The rights of the running turn and of the conversation, as the lines read so far say them. `settled`: the running turn's
 *  settings are not the conversation's (it was changed while the turn ran, or the turn's start was not read), so a line of
 *  the turn written again does not undo the change. */
export interface CodexRightsTrack {
  turn: RunRights | null
  conv: RunRights | null
  settled: boolean
  /** A start, an end or a turn line was read: whether a turn runs, and on what, is known. */
  turnRead: boolean
}

export const newCodexRightsTrack = (afterGap = false): CodexRightsTrack => ({ turn: null, conv: null, settled: afterGap, turnRead: false })

export function applyCodexRights(track: CodexRightsTrack, event: CodexRightsEvent): void {
  if (event.kind !== 'set') track.turnRead = true
  if (!('rights' in event)) {
    track.turn = null
    if (event.kind === 'start') track.settled = false
  } else if (event.kind === 'set') { track.conv = event.rights; track.settled = true }
  else {
    track.turn = event.rights
    if (!track.settled) track.conv = event.rights
  }
}

/** One watched run's reading of its record: the lines of this run (`run`), and those older than it (`older`), which count
 *  for one thing only, the full access a resume that names no rights gives back. `unknown`: a part of the record was passed
 *  over, or when the run began is not known; the report says so until the running turn has been read since. */
export interface CodexRunRights {
  run: CodexRightsTrack
  older: CodexRightsTrack
  /** Lines written before this are older than the run. */
  since: number
  keepsFullAccess: boolean
  unknown: boolean
}

export function newCodexRunRights(since = 0, o: { keepsFullAccess?: boolean; afterGap?: boolean; unknown?: boolean } = {}): CodexRunRights {
  return { run: newCodexRightsTrack(o.afterGap), older: newCodexRightsTrack(o.afterGap), since, keepsFullAccess: o.keepsFullAccess === true, unknown: o.afterGap === true || o.unknown === true }
}

export function applyCodexRunRights(state: CodexRunRights, event: CodexRightsEvent): void {
  applyCodexRights(event.at >= state.since ? state.run : state.older, event)
}

/** What the session's record says now (RunRightsReport). */
export function codexRightsReport(state: CodexRunRights): RunRightsReport {
  const { turn } = state.run
  const kept = state.keepsFullAccess && !turn && state.older.conv?.sandbox === 'none' ? state.older.conv : null
  const conv = state.run.conv ?? kept
  return { ...(turn ? { turn } : {}), ...(conv ? { conv } : {}), ...(state.unknown && (!state.run.turnRead || (!turn && !conv)) ? { unknown: true as const } : {}) }
}

/** The sandbox a turn ran in, from its turn_context, for Insights' count: a word the record itself spells (the oldest
 *  records), else this reading's; null when the record does not say. */
export function codexTurnSandbox(turnContext: Record<string, unknown>): string | null {
  const sp = turnContext.sandbox_policy
  if (typeof sp === 'string') return sp
  const old = object(sp)
  if (old && typeof old.type !== 'string' && typeof old.mode === 'string') return old.mode
  if (sp === undefined && turnContext.permission_profile === undefined) return null
  return codexRightsOf(turnContext)?.sandbox ?? null
}
