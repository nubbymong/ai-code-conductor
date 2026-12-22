// What a Codex conversation's own record says the session may do (2.1.3-beta.42,
// #847, #858). ONE reading for every reader: the tab's mode pill (the tail of
// the record here), Insights' count of read-only sessions, and the real-Codex
// cases. The session helper reads the same lines on another machine
// (helper/src/codex_status.rs), and both are held to one table of lines
// (tests/fixtures/codex/rights-lines.json).
//
// The record is Codex's rollout: each turn writes `turn_context`, each change of
// the settings writes `thread_settings_applied`; both carry the approval policy,
// the reviewer and the permission profile (older versions: `sandbox_policy`,
// beside it or in its place). Anything this reading does not know is `other`,
// which is never a named mode.

import type { CodexPermissionsPreset, RunRights, RunRightsReport } from './types'

/** From this version Codex takes `/permissions :<mode>` as a line. */
export const CODEX_MODE_LINE_MIN_VERSION = '0.164.0'

/** From this version a conversation resumed by a start that names no rights keeps its approval setting, its reviewer and full
 *  access (tui/src/resume_permissions.rs); its sandbox otherwise comes from config.toml again. */
export const CODEX_KEEPS_RIGHTS_ON_RESUME_VERSION = '0.160.0'

type Sandbox = RunRights['sandbox']

const object = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** The wider of two readings of one line. `other` (not known) stands over both. */
const WIDTH: Record<Sandbox, number> = { 'read-only': 0, workspace: 1, none: 2, other: 3 }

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
  const fs = object(p.file_system)
  if (!fs) return null
  if (fs.type === 'unrestricted') return { sandbox: 'none', wider: false }
  if (fs.type !== 'restricted' || !Array.isArray(fs.entries)) return { sandbox: 'other', wider: network }
  const writes = fs.entries.map(object).filter((e): e is Record<string, unknown> => e?.access === 'write')
  if (writes.some((e) => object(object(e.path)?.value)?.kind === 'root' && object(e.path)?.type === 'special')) return { sandbox: 'none', wider: false }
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

/** A mode the app names, or `custom` for anything else. */
export type CodexMode = Exclude<CodexPermissionsPreset, 'default'> | 'custom'

/** The mode these rights are. A name is given only to exactly its rights: a sandbox that reaches further, a policy not known
 *  or a mix the app has no name for is `custom`, never a safer name. Plan mode is named only over a read-only sandbox. */
export function codexModeOf(r: RunRights): CodexMode {
  if (r.sandbox === 'none') return r.asks === 'never' ? 'unrestricted' : 'custom'
  if (r.sandbox === 'other' || r.wider) return 'custom'
  if (r.sandbox === 'read-only') return r.asks === 'on-request' && r.reviewer === 'user' ? (r.plan ? 'plan' : 'read-only') : 'custom'
  if (r.asks === 'never') return 'auto'
  if (r.asks !== 'on-request') return 'custom'
  return r.reviewer === 'user' ? 'standard' : r.reviewer === 'assistant' ? 'approve-for-me' : 'custom'
}
