// Codex's mode control (2.1.3-beta.42, #847; ADR-053's mode part): what the
// strip's pill reads and what a pick does.
//
// What the session may do is what Codex wrote in the conversation's record
// (session.rights: main's Codex package reads it here, the session helper on
// another machine), never what the app asked for. A
// pick on a live run of Codex 0.164.0 or later types Codex's own
// /permissions line; on an older or unknown version it opens Codex's menu; a
// mode with no command (Default, Auto) and any pick with no live run are saved
// for the next start. A pick is kept for the tab, never written to a config.
//
// The latest pick is on the session's record (modePick), written and read here
// alone: an answer to an older pick changes nothing. Once Codex's latest
// setting is read, the next start gets no wider sandbox than the last choice,
// on the pill or in Codex, save a kept Default and a pick that waits for the
// next start (observed).
import type { PermissionChoice } from '../core'
import type { Session, SessionModeControl } from '../../stores/sessionStore'
import { CODEX_PERMISSION_PRESETS, type CodexPermissionsPreset, type CliBarCommand, type RunRights } from '../../../shared/types'
import type { ModePick, ModeReading } from '../../../shared/providers/mode-control'
import type { ModelSent } from '../../../shared/providers/model-control'
import { NOT_OFFERED } from '../../../shared/providers/model-control'
import { codexModeOf, liveRun, resumeKeepsFullAccess, takesLine, type CodexMode } from './run'
import { sendCodexCommand, SENDING_ALREADY } from '../../lib/codexComposer'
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

/** A mode with rights of its own (Default has none). */
type Named = Exclude<CodexPermissionsPreset, 'default'>

/** Which of two modes may do less, for a pick, a mode read in the record and the pill's words: the sandbox first (the
 *  tens), then who may let a step out of it. Standard asks the user, Auto asks nobody, Approve for me has Codex's
 *  reviewer decide. */
const REACH: Record<Named, number> = { 'read-only': 0, plan: 0, standard: 10, auto: 11, 'approve-for-me': 12, unrestricted: 20 }
const mayDoLess = (a: Named, b: Named): boolean => REACH[a] < REACH[b]
/** A wider sandbox, whoever may let a step out of it. */
const widerSandbox = (a: Named, b: Named): boolean => Math.floor(REACH[a] / 10) > Math.floor(REACH[b] / 10)
/** The mode a reading that may do less than `kept` gives. A Custom one says so by its sandbox alone, where that is known. */
const narrower = (r: RunRights, mode: CodexMode, kept: Named): Named | undefined => {
  if (mode !== 'custom') return mayDoLess(mode, kept) ? mode : undefined
  const by = r.sandbox === 'read-only' ? 'read-only' : r.sandbox === 'workspace' ? 'standard' : undefined
  return by && widerSandbox(kept, by) ? by : undefined
}

const SANDBOX_WORDS: Record<RunRights['sandbox'], string> = { 'read-only': 'read-only', workspace: 'workspace', none: 'none', other: 'not known' }
const ASKS_WORDS: Record<RunRights['asks'], string> = { 'on-request': 'on request', never: 'never', other: 'not known' }

const savedPreset = (s: Session): CodexPermissionsPreset => s.codexOptions?.permissionsPreset ?? 'standard'
const keep = (s: Session, preset: CodexPermissionsPreset): Partial<Session> => ({ codexOptions: { ...s.codexOptions, permissionsPreset: preset } })

/** A pick is named by its turn in this window: an answer that names an older one is over. */
let picks = 0
/** A line of the pick is still to be typed. */
const onItsWay = (p: ModePick): boolean => p.goes === 'typing' || p.goes === 'turnEnd'
/** A pick the running session may still take: not one saved for the next start, and not one whose line was refused. */
const standing = (p: ModePick | undefined): ModePick | undefined => (p && p.goes !== 'nextStart' && p.goes !== 'refused' ? p : undefined)
/** What a kept choice may give a next start: Default may give back a conversation's full access. */
const givenBy = (p: CodexPermissionsPreset): Named => (p === 'default' ? 'unrestricted' : p)
/** The conversation's setting already says `mode`: nothing more is written to say it. A running turn's rights are the
 *  ones it began with and say nothing of that. */
const says = (s: Session, mode: string): boolean => s.rights?.conv !== undefined && codexModeOf(s.rights.conv) === mode

/** A choice for the next start gets to a live run at a restart. So do Default and Auto kept by a run not started on them:
 *  they are set at a start alone. */
function waitsForRestart(s: Session, saved: CodexPermissionsPreset): boolean {
  if (s.modePick?.goes === 'nextStart') return s.modePick.mode !== s.launchedCodexPreset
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
    if (!liveRun(s)) return { id: saved, label: label(saved), title: 'Applies at the next start', from: 'saved', ...(s.modePick?.goes === 'nextStart' ? { restart: true as const } : {}), ...(rows[saved].tone ? { tone: rows[saved].tone } : {}) }
    const restart = waitsForRestart(s, saved)
    const rights = s.rights
    // Where the record is not known the conversation's setting beside it is not what may be running (RunRightsReport).
    const shown = rights?.unknown ? undefined : rights?.turn ?? rights?.conv
    const pick = standing(s.modePick)
    const asked = CODEX_PERMISSION_PRESETS.find((p) => p === pick?.mode)
    const refused = s.modePick?.goes === 'refused' ? s.modePick : undefined
    const missed = CODEX_PERMISSION_PRESETS.find((p) => p === refused?.mode)
    const more: string[] = []
    if (saved === 'default' && s.fullAccessGiven === true) more.push('This conversation restarts as Standard')
    let read: Pick<ModeReading, 'id' | 'label' | 'tone' | 'from'>
    if (shown) {
      // The footer decides on Plan mode where it was read; a running turn keeps the plan it began with.
      const planOn = rights?.turn?.plan === true || (s.codexFooter ? s.codexFooter.planMode : shown.plan === true)
      const as = shownAs(shown, planOn)
      read = { id: as.id, label: as.label, from: 'session', ...(as.tone ? { tone: as.tone } : {}) }
      if (as.mode === 'custom') more.unshift(customTitle(shown))
      if (planOn && as.mode !== 'plan') more.push('Shift+Tab leaves Plan mode')
      // On Default a resume takes its sandbox from config.toml, except full access, which it keeps (M1).
      const keepsFull = (rights?.conv ?? shown).sandbox === 'none' && resumeKeepsFullAccess(s)
      if (saved === 'default') { if (s.fullAccessGiven !== true) more.push(keepsFull ? 'A restart keeps full access' : "A restart takes config.toml's sandbox") }
    } else if (rights?.unknown) {
      read = { id: null, label: 'Not known', from: 'session' }
      more.unshift('Not known yet. A restart shows it')
    } else {
      // Nothing written by this run yet: the mode it was started with.
      const id = s.launchedCodexPreset ?? saved
      const planOff = id === 'plan' && s.codexFooter !== undefined && s.codexFooter !== null && !s.codexFooter.planMode
      read = { id: planOff ? 'read-only' : id, label: planOff ? label('read-only') : label(id), from: 'launch', ...(rows[id].tone ? { tone: rows[id].tone } : {}) }
      more.unshift(planOff ? 'As started. Codex is not in Plan mode: type /plan' : 'As started')
    }
    // What a restart gives, wherever it is not what the pill shows (on Default the words above say it).
    const gives = saved !== 'default' && saved !== read.id
    if (gives) more.push(`A restart gives ${label(saved)}`)
    // Asked for and not yet in the record: the pill keeps what the record says.
    if (asked !== undefined && label(asked) !== read.label) more.unshift(`Asked for ${label(asked)}${pick?.goes === 'turnEnd' ? '. Waiting for Codex' : ''}`)
    // Refused while no pill was there to say so: said until the pill reads what was picked, or another pick.
    const notSent = missed !== undefined && label(missed) !== read.label ? refused?.why : undefined
    if (notSent) more.unshift(`${label(missed!)} not set: ${notSent}`)
    // Said once: a title that says what a restart gives does not go on to ask for one.
    if (restart && !gives) more.push(RESTART_TO_APPLY)
    return { ...read, title: more.join('. ') || 'As Codex says', ...(restart ? { restart: true as const } : {}), ...(notSent ? { notSent } : {}) }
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
      // Default picked while the turn or the conversation runs with no sandbox, or while the mode is not known: a resume keeps
      // what the conversation had (#852), so the tab is marked as one that restarts as Standard.
      const leavesFull = preset === 'default' && (s.rights?.unknown === true || s.rights?.turn?.sandbox === 'none' || s.rights?.conv?.sandbox === 'none')
      if (preset === 'default' || !liveRun(s) || !line) {
        return { kind: 'nextStart', save: { ...keep(s, preset), modePick: { n: ++picks, mode: preset, goes: 'nextStart' }, ...(leavesFull ? { fullAccessGiven: true } : {}) } }
      }
      // Codex's own menu is where the mode is chosen: an earlier choice for the next start is over.
      if (!takesLine(s)) return { kind: 'picker', ...(s.modePick ? { before: { modePick: undefined } } : {}) }
      if (s.modePick?.mode === preset && onItsWay(s.modePick)) return { kind: 'refused', why: SENDING_ALREADY }
      const n = ++picks
      const modePick: ModePick = { n, mode: preset, goes: 'typing' }
      // Unrestricted: Codex asks first and the app never answers, so it is kept only once the record shows it
      // (observed); the tab is marked as one the app gave full access before the line goes (conversationRights).
      if (preset === 'unrestricted') return { kind: 'line', line, pick: n, before: { modePick, fullAccessGiven: true }, note: 'Confirm in Codex' }
      // A pick that may do less than the kept one is kept at once, whatever becomes of its line; any other once typed.
      const keptNow = mayDoLess(preset, givenBy(savedPreset(s))) ? keep(s, preset) : {}
      return { kind: 'line', line, pick: n, before: { modePick, ...keptNow }, ...(preset === 'plan' ? { then: '/plan' } : {}), note: `${label(preset)} from the next message` }
    },
    waiting: (s, n) => (s.modePick?.n === n ? { modePick: { ...s.modePick, goes: 'turnEnd' } } : null),
    answered: (s, n, typed, more, unseen) => {
      const p = s.modePick
      if (p?.n !== n) return null
      // A refused pick stays on the record: nothing of its sandbox then stands over the kept choice (observed).
      if (!typed) return { modePick: { ...p, goes: 'refused', ...(unseen ? { why: unseen } : {}) } }
      const preset = CODEX_PERMISSION_PRESETS.find((m) => m === p.mode)
      // Codex asks before Unrestricted and writes nothing on a No: the answer here never keeps it, and its pick stands
      // until a report says it or a turn begins (observed).
      const asks = preset === 'unrestricted'
      const kept = preset && !asks ? keep(s, preset) : {}
      return { ...kept, modePick: more ? { ...p, goes: 'typing' } : !asks && says(s, p.mode) ? undefined : { ...p, goes: 'typed' } }
    },
    send: (s, what, waiting) => sendCodexCommand(s.id, what.kind === 'picker' ? '/permissions' : what.line as CliBarCommand, undefined, waiting)
      .then((n): ModelSent => (n === null ? { typed: true } : { typed: false, reason: n })),
    // The rule (#847). The next start gets a wider sandbox from the standing pick alone: its own answer, or a report
    // that says it once its line is typed. Any other report that may do less is kept; one with the same sandbox only
    // where it is new, an earlier one was read and no pick is on record. A kept Default stays, and so does a pick that
    // waits for the next start. Known limit: a turn's report that comes late, from a turn begun just before the pick,
    // can end it early; the next start then gets the narrower of the two, and the title says so.
    observed: (s, before) => {
      const pick = standing(s.modePick)
      const conv = s.rights?.conv
      const mode = conv && codexModeOf(conv)
      // A setting that is new in this report.
      const read = conv && JSON.stringify(conv) !== JSON.stringify(before.rights?.conv) ? mode : undefined
      const saved = savedPreset(s)
      // A typed pick, as a new setting says it; Unrestricted from any report, as its answer keeps nothing.
      const said = pick?.goes === 'typed' && !!mode && mode === pick.mode && (read !== undefined || mode === 'unrestricted')
      let kept: CodexPermissionsPreset | undefined
      if (said) kept = mode as Named
      else if (conv && mode && saved !== 'default' && s.modePick?.goes !== 'nextStart') {
        // Less is kept from any report: one that reads two changes as one can say the setting it said before.
        kept = narrower(conv, mode, saved) ?? (read && read !== 'custom' && !s.modePick && before.rights?.conv && !widerSandbox(read, saved) ? read : undefined)
      }
      // A typed pick is over once a reading says it, or a turn begins (Codex's No to Unrestricted writes nothing).
      const over = pick?.goes === 'typed' && (said || (!before.rights?.turn && !!s.rights?.turn))
      return kept === undefined && !over ? null : { ...(kept ? keep(s, kept) : {}), ...(over ? { modePick: undefined } : {}) }
    },
  }
}
