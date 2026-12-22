// Codex's mode control (2.1.3-beta.42, #847; ADR-053's mode part): what the
// strip's pill reads and what a pick does.
//
// What the session may do is what Codex wrote in the conversation's record
// (session.rights: shared/codex-rights.ts reads it, on this computer and, by
// the session helper, on another machine), never what the app asked for. A
// pick on a live run of Codex 0.164.0 or later types Codex's own
// /permissions line; on an older or unknown version it opens Codex's menu; a
// mode with no command (Default, Auto) and any pick with no live run are saved
// for the next start. A pick is kept for the tab, never written to a config.
import type { PermissionChoice } from '../core'
import type { Session, SessionModeControl } from '../../stores/sessionStore'
import { CODEX_PERMISSION_PRESETS, type CodexPermissionsPreset, type CliBarCommand, type RunRights } from '../../../shared/types'
import type { ModeReading } from '../../../shared/providers/mode-control'
import type { ModelSent } from '../../../shared/providers/model-control'
import { NOT_OFFERED } from '../../../shared/providers/model-control'
import { CODEX_MODE_LINE_MIN_VERSION, codexModeOf, type CodexMode } from '../../../shared/codex-rights'
import { compareVersions } from '../../../shared/version-order'
import { sendCodexCommand } from '../../lib/codexComposer'
import { RESTART_TO_APPLY } from '../../components/strip/stripParts'

type Rows = Readonly<Record<CodexPermissionsPreset, Omit<PermissionChoice, 'value'>>>

/** The line that sets each mode in a running session; a mode without one is for the next start. Plan mode sets the rights,
 *  then /plan. */
const LINES: Partial<Record<CodexPermissionsPreset, string>> = {
  'read-only': '/permissions :read-only',
  standard: '/permissions :workspace',
  plan: '/permissions :read-only',
  'approve-for-me': '/permissions :approve-for-me',
  unrestricted: '/permissions :danger-full-access',
}

/** How much a mode may do: a mode set in the tab is kept for the next start only when it may do no more than the kept one. */
const REACH: Record<CodexPermissionsPreset, number> = { 'read-only': 0, plan: 0, default: 1, standard: 1, 'approve-for-me': 1, auto: 1, unrestricted: 2 }

const SANDBOX_WORDS: Record<RunRights['sandbox'], string> = { 'read-only': 'read-only', workspace: 'workspace', none: 'none', other: 'not known' }
const ASKS_WORDS: Record<RunRights['asks'], string> = { 'on-request': 'on request', never: 'never', other: 'not known' }

const liveRun = (s: Session): boolean => !s.ptyExited && !s.neverStarted
const savedPreset = (s: Session): CodexPermissionsPreset => s.codexOptions?.permissionsPreset ?? 'standard'
const keep = (s: Session, preset: CodexPermissionsPreset): Partial<Session> => ({ codexOptions: { ...s.codexOptions, permissionsPreset: preset } })

/** A run that takes the `/permissions :<mode>` line: Codex 0.164.0 or later, the version it runs known. */
function takesLine(s: Session): boolean {
  const v = s.launchedCliVersion
  return typeof v === 'string' && compareVersions(v, CODEX_MODE_LINE_MIN_VERSION) >= 0
}

/** Default and Auto are set at a start alone: a live run that is not on the kept one gets it at a restart. */
function waitsForRestart(s: Session, saved: CodexPermissionsPreset): boolean {
  return (saved === 'default' || saved === 'auto') && s.launchedCodexPreset !== undefined && s.launchedCodexPreset !== saved
}

export function codexModeControl(rows: Rows): SessionModeControl {
  const label = (p: CodexPermissionsPreset): string => rows[p].label

  function customTitle(r: RunRights): string {
    return `Sandbox: ${SANDBOX_WORDS[r.sandbox]}. Approvals: ${ASKS_WORDS[r.asks]}${r.reviewer === 'assistant' ? ", Codex's reviewer" : ''}${r.wider ? '. Network or other folders' : ''}`
  }

  /** The label and tone of rights the record names. Plan mode never stands alone over more than a read-only sandbox. */
  function shownAs(r: RunRights, planOn: boolean): Pick<ModeReading, 'id' | 'label' | 'tone'> & { mode: CodexMode } {
    const read = codexModeOf(r)
    const mode: CodexMode = read === 'plan' && !planOn ? 'read-only' : read === 'read-only' && planOn ? 'plan' : read
    const name = mode === 'custom' ? 'Custom' : label(mode)
    const danger = r.sandbox === 'none' || mode === 'auto' || mode === 'unrestricted'
    return {
      mode,
      id: mode === 'custom' ? null : mode,
      label: planOn && mode !== 'plan' ? `${name}, Plan mode` : name,
      ...(danger ? { tone: 'danger' as const } : {}),
    }
  }

  function current(s: Session): ModeReading {
    const saved = savedPreset(s)
    if (!liveRun(s)) return { id: saved, label: label(saved), title: 'Applies at the next start', from: 'saved', ...(rows[saved].tone ? { tone: rows[saved].tone } : {}) }
    const restart = waitsForRestart(s, saved)
    const rights = s.rights
    // Where the record is not known the conversation's setting beside it is not what may be running (RunRightsReport).
    const shown = rights?.unknown ? undefined : rights?.turn ?? rights?.conv
    const asked = s.modeAsked !== undefined && CODEX_PERMISSION_PRESETS.includes(s.modeAsked as CodexPermissionsPreset) ? label(s.modeAsked as CodexPermissionsPreset) : undefined
    const more: string[] = []
    if (saved === 'default' && s.fullAccessGiven === true) more.push('This conversation restarts as Standard')
    let read: Pick<ModeReading, 'id' | 'label' | 'tone' | 'from'>
    if (shown) {
      const planOn = s.codexFooter?.planMode === true || shown.plan === true
      const as = shownAs(shown, planOn)
      read = { id: as.id, label: as.label, from: 'session', ...(as.tone ? { tone: as.tone } : {}) }
      if (as.mode === 'custom') more.unshift(customTitle(shown))
      if (planOn && as.mode !== 'plan') more.push('Shift+Tab leaves Plan mode')
      if (saved === 'default') { if (s.fullAccessGiven !== true) more.push("A restart takes config.toml's sandbox") }
      else if (as.mode !== 'custom' && REACH[as.mode] > REACH[saved]) more.push(`A restart goes back to ${label(saved)}`)
    } else if (rights?.unknown) {
      read = { id: null, label: 'Not known', from: 'session' }
      more.unshift('Not known until Codex writes it')
    } else {
      // Nothing written by this run yet: the mode it was started with.
      const id = s.launchedCodexPreset ?? saved
      const planOff = id === 'plan' && s.codexFooter !== undefined && s.codexFooter !== null && !s.codexFooter.planMode
      read = { id: planOff ? 'read-only' : id, label: planOff ? label('read-only') : label(id), from: 'launch', ...(rows[id].tone ? { tone: rows[id].tone } : {}) }
      more.unshift(planOff ? 'As started. Codex is not in Plan mode: type /plan' : 'As started')
    }
    // Asked for and not yet in the record: the pill keeps what the record says.
    const waiting = asked !== undefined && asked !== read.label
    if (waiting) more.unshift(`Asked for ${asked}`)
    if (restart) more.push(RESTART_TO_APPLY)
    return { ...read, title: more.join('. ') || 'As Codex says', ...(restart ? { restart: true as const } : {}), ...(waiting ? { asked } : {}) }
  }

  /** A row's hover; Auto's on a live run says why it waits for a restart. */
  const hintOf = (s: Session, id: CodexPermissionsPreset): string =>
    [rows[id].hint, id === 'auto' && liveRun(s) ? 'Needs a restart: Codex has no command for it in a session' : undefined].filter(Boolean).join('. ')

  return {
    // A record with none of Codex's options is not Codex's to say: no pill.
    modes: (s) => (s.codexOptions ? CODEX_PERMISSION_PRESETS.map((id) => ({ id, ...rows[id], hint: hintOf(s, id) })) : []),
    current,
    apply: (s, id) => {
      const preset = CODEX_PERMISSION_PRESETS.find((p) => p === id)
      if (!preset) return { kind: 'refused', why: NOT_OFFERED }
      const line = LINES[preset]
      // Default picked while the record shows no sandbox: the conversation keeps that (#852), so the tab is marked as
      // one that restarts as Standard.
      const leavesFull = preset === 'default' && (s.rights?.turn ?? s.rights?.conv)?.sandbox === 'none'
      if (!liveRun(s) || !line) return { kind: 'nextStart', save: { ...keep(s, preset), ...(leavesFull ? { fullAccessGiven: true } : {}) } }
      if (!takesLine(s)) return { kind: 'picker' }
      // Unrestricted: Codex asks first and the app never answers, so it is kept only once the record shows it
      // (observed); the tab is marked as one the app gave full access before the line goes (conversationRights).
      if (preset === 'unrestricted') return { kind: 'line', line, asked: preset, before: { fullAccessGiven: true }, note: 'Confirm in Codex' }
      return { kind: 'line', line, asked: preset, ...(preset === 'plan' ? { then: '/plan' } : {}), keep: keep(s, preset), note: `${label(preset)} from the next message` }
    },
    send: (s, what, waiting) => sendCodexCommand(s.id, what.kind === 'picker' ? '/permissions' : what.line as CliBarCommand, undefined, waiting)
      .then((n): ModelSent => (n === null ? { typed: true } : { typed: false, reason: n })),
    observed: (s, before) => {
      const conv = s.rights?.conv
      if (!conv || JSON.stringify(conv) === JSON.stringify(before.rights?.conv)) return null
      const mode = codexModeOf(conv)
      const asked = s.modeAsked
      // Plan mode sets the read-only rights first and /plan after: still on the way.
      if (asked === 'plan' && mode === 'read-only') return null
      const done = asked !== undefined ? { modeAsked: undefined } : {}
      if (asked === mode && mode !== 'custom') return { ...keep(s, mode), ...done }
      const saved = savedPreset(s)
      // A /permissions mode typed in the tab: kept when it may do no more than the kept one; on Default, Default stays.
      const kept = mode !== 'custom' && saved !== 'default' && mode !== saved && REACH[mode] <= REACH[saved] ? keep(s, mode) : {}
      const patch = { ...kept, ...done }
      return Object.keys(patch).length > 0 ? patch : null
    },
  }
}
