// Codex renderer provider package: public entry point (WP1, design 7.1).
// Descriptor and copy only; every action is a provider-neutral request.
import type { ConfigForm, ConversationRights, PermissionChoice, RendererProviderDescriptor } from '../core'
import { defaultProviderActions } from '../core'
import type { Session, SessionModeControl, SessionModelControl } from '../../stores/sessionStore'
import type { TerminalConfig } from '../../stores/configStore'
import type { CliBarCommand } from '../../../shared/types'
import { codexEffortSupported, codexNewConfigModel } from '../../codex-models'
import { codexExtraArgsProblem } from '../../../shared/extra-args'
import { CODEX_PERMISSION_PRESETS, type CodexPermissionsPreset } from '../../../shared/types'
import { buildEffortRows, buildModelPickerRows, codexModelShown, type ModelRegistry } from '../../../shared/model-registry'
import { codexBackgroundTerminals, codexModelLine, codexTurnOnScreen, CODEX_MODEL_LINE_MIN_VERSION } from '../../../shared/codex-screen'
import { compareVersions } from '../../../shared/version-order'
import { DEFAULT_CHOICE, NOT_OFFERED, type LevelChoice, type ModelChoice, type ModelReading, type ModelSent } from '../../../shared/providers/model-control'
import {
  codexModelSources, codexNextStartPatch, codexOnAnotherMachine, sendCodexCommand,
} from '../../lib/codexComposer'

// 2.1.3-beta.38 (lane PICKM38; ADR-053): Codex's model and effort control,
// the member the status strip's Model and Effort read. The rows are the
// registry's Codex models (the installed Codex's own list, in its order, once
// main has read it), the older versions of each line folded under More
// versions (codexOlderModels below); the levels are those the model
// runs. On a live run of Codex 0.164.0 or later a pick types a /model line
// that applies at once (shared/codex-screen.ts codexModelLine, typed by main:
// lib/codexComposer.ts sendCodexCommand); on an older or unknown version,
// or on another machine, either control opens Codex's own picker (a bare
// /model); with no live run a pick is saved for the next start.

/** A run that is going: the strip's Permissions pill's rule. */
const liveRun = (s: Session): boolean => !s.ptyExited && !s.neverStarted

/** The number in a model id (6.3 in gpt-6.3-astra), as parts; null when it
 *  has none. */
function idNumber(id: string): number[] | null {
  const m = /\d+(?:\.\d+)*/.exec(id)
  return m ? m[0].split('.').map(Number) : null
}

/** a newer than b (a part it lacks counts as 0): > 0; the same: 0. */
function compareNumbers(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/**
 * 2.1.3-beta.38 (lane PICKM38; ADR-053): the Codex models that are older
 * versions, folded under the strip's Model menu's More versions. Codex's own
 * rule, in its package (the brief's placement), pure and pinned
 * (tests/unit/renderer/codex-models.test.ts). A model's line is its id's last
 * part when that part is letters only (astra in gpt-6.3-astra), else the
 * plain line (gpt-5.5). In each line the model with the highest number is the
 * newest, a tie of numbers going to the first in Codex's order (`ids`, the
 * installed Codex's own order); every other model of the line is older. A
 * model with no number in its id is the one this rule cannot place: it is
 * never older, and it makes no other model older (a deliberate reading of
 * "or where no number reads": Codex's order breaks a tie of numbers only, so
 * a model the rule cannot rank is never folded away on its place in a list).
 */
export function codexOlderModels(ids: readonly string[]): Set<string> {
  const newest = new Map<string, { id: string; n: number[] }>()
  const lineOf = (id: string): string => {
    const last = id.split('-').at(-1) ?? ''
    return /^[A-Za-z]+$/.test(last) && last !== id ? last.toLowerCase() : ''
  }
  for (const id of ids) {
    const n = idNumber(id)
    if (!n) continue
    const line = lineOf(id)
    const best = newest.get(line)
    if (!best || compareNumbers(n, best.n) > 0) newest.set(line, { id, n })
  }
  const older = new Set<string>()
  for (const id of ids) {
    if (!idNumber(id)) continue
    if (newest.get(lineOf(id))?.id !== id) older.add(id)
  }
  return older
}

/** The registry's Codex rows, each id once. */
const rowsOf = (registry: ModelRegistry) => buildModelPickerRows(registry, 'codex')

/** The levels `model` runs ('' or null: Codex's own default model, which the
 *  registry cannot place, runs every level). */
function levelsOf(registry: ModelRegistry, model: string | null): LevelChoice[] {
  return buildEffortRows(registry, model || null, 'codex').filter((e) => e.supported).map((e) => ({ id: e.value, label: e.label || e.value }))
}

/** The row a name (an id or a label, as the footer or a report names it) is,
 *  by the footer gate's match (either case, a space for a hyphen). */
function rowIdOf(registry: ModelRegistry, name: string | null): string | null {
  if (!name) return null
  const key = (v: string): string => v.toLowerCase().replace(/ /g, '-')
  const want = key(name)
  return rowsOf(registry).find((r) => key(r.value) === want || key(r.label) === want)?.value ?? null
}

/** The model the session's run or its next start is on, as a row id (or
 *  Default for a next start on Codex's own), and its name. */
function modelNow(registry: ModelRegistry, s: Session): { id: string | null; name: string | null; level: string | null } {
  const src = codexModelSources(s)
  if (!liveRun(s)) {
    const saved = src.configured ?? ''
    // A saved 'none' is the model's own default, as an absent level is.
    const level = src.configuredLevel && src.configuredLevel !== 'none' ? src.configuredLevel : DEFAULT_CHOICE
    return { id: saved || DEFAULT_CHOICE, name: saved ? codexModelShown(registry, { configured: saved }, { configuredLevel: false }).name : null, level }
  }
  const shown = codexModelShown(registry, src, { configuredLevel: true })
  return { id: rowIdOf(registry, shown.name), name: shown.name, level: shown.level }
}

/** True when the run takes the /model line (Codex 0.164.0 or later, on this
 *  computer, its version known: launchedCliVersion). */
function takesLine(s: Session): boolean {
  const v = s.launchedCliVersion
  return !codexOnAnotherMachine(s) && typeof v === 'string' && compareVersions(v, CODEX_MODEL_LINE_MIN_VERSION) >= 0
}

const codexModelControl: SessionModelControl = {
  models: (registry, s): ModelChoice[] => {
    const rows = rowsOf(registry)
    const older = codexOlderModels(rows.map((r) => r.value))
    const out: ModelChoice[] = rows.map((r) => ({ id: r.value, label: r.label, older: older.has(r.value) }))
    // A next start saved on a model the list no longer offers keeps its row,
    // marked, so the menu shows what is saved (the session dialog's rule).
    const saved = liveRun(s) ? null : codexModelSources(s).configured
    if (saved && !out.some((m) => m.id === saved)) out.push({ id: saved, label: `${saved} (not in the list)`, older: false })
    return out
  },
  levels: (registry, s) => levelsOf(registry, modelNow(registry, s).id),
  current: (registry, s): ModelReading => {
    const now = modelNow(registry, s)
    const live = liveRun(s)
    return { model: now.id, name: now.name, level: now.level, byDefault: !live, picker: live && !takesLine(s) }
  },
  applyModel: (registry, s, id) => {
    if (!liveRun(s)) {
      const offered = id === DEFAULT_CHOICE || codexModelControl.models(registry, s).some((m) => m.id === id)
      return offered ? { kind: 'nextStart', save: codexNextStartPatch(s, registry, { model: id }) } : { kind: 'refused', why: NOT_OFFERED }
    }
    if (!takesLine(s)) return { kind: 'picker' }
    const line = codexModelLine(id, modelNow(registry, s).level, { slugs: rowsOf(registry).map((r) => r.value), levels: levelsOf(registry, id).map((l) => l.id) })
    return line ? { kind: 'line', line } : { kind: 'refused', why: NOT_OFFERED }
  },
  applyLevel: (registry, s, id) => {
    const levels = codexModelControl.levels(registry, s).map((l) => l.id)
    if (!liveRun(s)) {
      return id === DEFAULT_CHOICE || levels.includes(id) ? { kind: 'nextStart', save: codexNextStartPatch(s, registry, { level: id }) } : { kind: 'refused', why: NOT_OFFERED }
    }
    if (!takesLine(s)) return { kind: 'picker' }
    const line = codexModelLine(null, id, { slugs: rowsOf(registry).map((r) => r.value), levels })
    return line ? { kind: 'line', line } : { kind: 'refused', why: NOT_OFFERED }
  },
  // 2.1.3-beta.42 (#847, #853): main types it, on this computer as on another
  // machine, by its rule for a running turn (pty:submitCommand); one that
  // waits for the turn says so. A tab on another machine takes the bare
  // /model only (takesLine).
  send: (s, what, waiting) => {
    if (codexOnAnotherMachine(s) && what.kind !== 'picker') return { typed: false, reason: NOT_OFFERED }
    const line = what.kind === 'picker' ? '/model' : what.line as CliBarCommand
    return sendCodexCommand(s.id, line, undefined, waiting)
      .then((n): ModelSent => (n === null ? { typed: true } : { typed: false, reason: n }))
  },
}

// 2.1.3-beta.39 (the config editor): Codex's own part of it (the member
// providers/core/config-form.ts describes): its options' values, its five
// permission presets, the rule its extra arguments are held to, the rows it
// adds (an account, the launch confirmation, logs on both places) and where each
// option field is set.
// 2.1.3-beta.42 (#852): a row for every name of the one list, in its order
// (src/shared/types.ts): the Record holds it to the list, a name without a row
// or a row without a name is a type error.
const CODEX_PRESET_ROWS: Record<CodexPermissionsPreset, Omit<PermissionChoice, 'value'>> = {
  default: { label: 'Default', hint: "Codex's own settings (config.toml)" },
  'read-only': { label: 'Read-only', hint: 'Safe browsing -- no file writes' },
  standard: { label: 'Standard', hint: 'Workspace writes, prompts on tool use' },
  // Codex has no launch flag for Plan mode: the session starts read-only and
  // Codex's own /plan is typed into its first ready prompt.
  plan: { label: 'Plan mode', hint: 'Starts read-only in Codex Plan mode -- plans first; /permissions lets it write' },
  'approve-for-me': { label: 'Approve for me', hint: "Workspace writes, Codex's own reviewer answers its questions" },
  // The two presets that never ask: a red state on the row and on the shut line (the editor's notes).
  auto: { label: 'Auto', hint: 'Workspace writes, no prompts', tone: 'danger' },
  unrestricted: { label: 'Unrestricted', hint: 'Full machine access -- rare', tone: 'danger' },
}
const CODEX_PRESETS: readonly PermissionChoice[] = CODEX_PERMISSION_PRESETS.map((value) => ({ value, ...CODEX_PRESET_ROWS[value] }))

type Opts = NonNullable<TerminalConfig['codexOptions']>

const codexSavedPreset = (s: Session): CodexPermissionsPreset => s.codexOptions?.permissionsPreset ?? 'standard'
const codexSavePreset = (s: Session, preset: CodexPermissionsPreset): Partial<Session> => ({ codexOptions: { ...s.codexOptions, permissionsPreset: preset } })

// 2.1.3-beta.42 (#847): the mode pill's member. This first form saves a pick
// for the next start and says where its reading is from.
const codexModeControl: SessionModeControl = {
  modes: () => CODEX_PERMISSION_PRESETS.map((id) => ({ id, ...CODEX_PRESET_ROWS[id], hint: CODEX_PRESET_ROWS[id].hint ?? '' })),
  current: (s) => {
    const live = liveRun(s)
    const id = (live ? s.launchedCodexPreset : undefined) ?? codexSavedPreset(s)
    return { id, label: CODEX_PRESET_ROWS[id].label, title: live ? 'As started' : 'Applies at the next start', from: live ? 'launch' : 'saved' }
  },
  apply: (s, id) => {
    const preset = CODEX_PERMISSION_PRESETS.find((p) => p === id)
    return preset ? { kind: 'nextStart', save: codexSavePreset(s, preset) } : { kind: 'refused', why: NOT_OFFERED }
  },
  send: () => ({ typed: false, reason: NOT_OFFERED }),
}

const codexConfigForm: ConfigForm<TerminalConfig> = {
  // 2.1.3-beta.42 (PARI42 PR 7, D19): Index transcripts is this computer's, as Claude Code's is: a session on a machine is never indexed
  // (main/logging/should-register-run.ts), so a switch for it would set nothing. It comes back with the transcripts of a machine (D25).
  rows: { 'field-account': 'both', 'account-confirm': 'local', 'session-logs': 'local' },
  optionPlaces: {
    model: 'field-model',
    reasoningEffort: 'field-effort',
    permissionsPreset: 'permissions-mode',
    extraArgs: 'startup-arguments',
    loggingEnabled: 'session-logs',
  } satisfies Record<keyof Omit<Opts, 'resumePermissions'>, string>,
  permissions: CODEX_PRESETS,
  // 2.1.3-beta.42 (#852): a new session leaves the permissions to Codex's own
  // settings; a config already saved keeps what it says (read below).
  defaultPermission: 'default',
  hasAccount: true,
  read: (config, registry) => {
    // An edit reopens what is stored ('' is Default), a new config starts on
    // the first model every supported version lists, at Default effort.
    const o = config?.codexOptions
    const model = config ? (o?.model ?? '') : codexNewConfigModel(registry)
    const saved = config ? (o?.reasoningEffort ?? '') : ''
    return {
      model,
      effort: codexEffortSupported(registry, model, saved) ? saved : '',
      // A saved config without the field still reads Standard.
      permission: o?.permissionsPreset ?? (config ? 'standard' : 'default'),
      extraArgs: o?.extraArgs ?? '',
      logging: o?.loggingEnabled !== false,
      autoMemory: true,
    }
  },
  effortRuns: (registry, model, effort) => effort === '' || codexEffortSupported(registry, model, effort),
  write: (active, v) => {
    if (!active) return { codexOptions: undefined }
    const options: Opts = {
      model: v.model || undefined,
      reasoningEffort: (v.effort || undefined) as Opts['reasoningEffort'],
      permissionsPreset: v.permission as Opts['permissionsPreset'],
      extraArgs: v.extraArgs.trim() || undefined,
      loggingEnabled: v.logging ? undefined : false,
    }
    return { codexOptions: options }
  },
  fromRecord: (record) => {
    const r = (record as { codexOptions?: Opts }).codexOptions
    return { model: r?.model ?? '', effort: r?.reasoningEffort ?? '' }
  },
  launchHost: () => undefined,
  extraArgsProblem: (value) => codexExtraArgsProblem(value),
  extraArgsWarnings: () => [],
}

// #852: the yes or no a record holds. A saved yes or no stands. A record with
// none (an earlier version wrote it) is a yes when it is on Unrestricted; any
// other value is a yes.
const codexFullAccess = (saved: unknown, preset: unknown): boolean =>
  typeof saved === 'boolean' ? saved : saved !== undefined || preset === 'unrestricted'

const codexRestoredRights = (record: object): object => {
  const { codexOptions, fullAccessGiven } = record as { codexOptions?: Opts; fullAccessGiven?: unknown }
  return codexOptions || fullAccessGiven !== undefined ? { fullAccessGiven: codexFullAccess(fullAccessGiven, codexOptions?.permissionsPreset) } : {}
}

// 2.1.3-beta.42 (#852): the app takes back only the full access it gave. A
// tab's record says whether it gave that tab any: yes from the start on
// Unrestricted on, and never back while the tab lives, so every later start on
// Default asks for Standard on the conversation it resumes. A start from the
// list asks too: the list says which conversations take it. On this computer
// its mark says which conversation picked may have had full access; on another
// machine every pick takes the words.
const codexConversationRights: ConversationRights = (record, list) => {
  const { codexOptions, fullAccessGiven, sessionType } = record as { codexOptions?: Opts; fullAccessGiven?: unknown; sessionType?: string }
  const preset = codexOptions?.permissionsPreset
  const given = codexFullAccess(fullAccessGiven, preset) || preset === 'unrestricted'
  const words = !!codexOptions && preset === 'default' && (given || list)
  return {
    request: words ? { codexOptions: { ...codexOptions, resumePermissions: 'standard' } } : {},
    keep: { fullAccessGiven: given || (words && sessionType === 'ssh') },
  }
}

export const codexDescriptor: RendererProviderDescriptor = {
  id: 'codex',
  displayName: 'Codex CLI',
  shortName: 'Codex',
  // P4.11 (row 54): stable from the release where parity lands; the field
  // stays and the Providers card reads it (WP1.21).
  maturity: 'stable',
  accentToken: '--provider-accent-codex',
  // The harness's mark as data (HarnessIcon): every mark the window draws for this harness is drawn from it.
  icon: {
    viewBox: '0 0 24 24',
    strokeWidth: 2,
    paths: [
      'M12 2C9 2 6.5 4 6 7c-2.5 1-4 3.5-4 6.5C2 17 5 20 8.5 20c1.5 0 3-.5 4-1.5 1 1 2.5 1.5 4 1.5 3.5 0 6.5-3 6.5-6.5 0-3-1.5-5.5-4-6.5C18.5 4 15.5 2 12 2z',
      'M12 8v8M8 12h8',
    ],
  },
  copy: {
    enableQuestion: 'Do you use Codex?',
    enabledSubtitle: 'OpenAI’s Codex CLI side by side with Claude: same workbench, sessions and status line, with its own isolated accounts.',
    cliMissing: 'We couldn’t find the Codex CLI',
    cliMissingHint: 'Install it with the official npm package, then re-check.',
    notSignedIn: 'Not signed in yet',
    signedInHint: 'Signed in through the Codex CLI itself; the Conductor never sees your password or key.',
  },
  setupSteps: [
    { id: 'detect', kind: 'detect', title: 'Find the Codex CLI', capability: 'cli.discovery' },
    { id: 'install', kind: 'install', title: 'Install or update the CLI', capability: 'install.recipes' },
    { id: 'auth', kind: 'auth', title: 'Sign in', capability: 'auth.browser' },
    { id: 'verify', kind: 'verify', title: 'Check the connection', capability: 'auth.status' },
  ],
  authMethods: [
    { method: 'browser', label: 'Sign in with ChatGPT', capability: 'auth.browser' },
    { method: 'device', label: 'Sign in with a device code (beta)', capability: 'auth.device' },
    { method: 'apiKey', label: 'Use an OpenAI API key', capability: 'auth.apiKey' },
  ],
  // 2.1.3-beta.25 phase 2: on another machine, through the session helper
  // only, as the main package's remote launch says (helperOnly).
  remoteHelperOnly: true,
  conversationRights: codexConversationRights,
  restoredRights: codexRestoredRights,
  // 2.1.3-beta.42 (PARI42 PR 4, D28 and D40): on another machine its launch opens its own list for a pick (main's package: resumeArgs).
  remoteConversationList: true,
  // 2.1.3-beta.25 plan phase 4: its accounts sign in on a machine, each a
  // registry account, as main's package says (RemoteAccounts.accountOption).
  remoteAccounts: 'registry',
  // Fix round 1: its sign-in there in its own words: Codex's device sign-in,
  // no Remote Control, and its sign-ins ended at ChatGPT (main's cliName, endItThere).
  remoteSignInWords: {
    cli: 'Codex',
    signIn: 'Codex\'s own device sign-in',
    approve: 'approve its code in a browser',
    home: '~/.codex',
    endItThere: 'in your ChatGPT account settings on chatgpt.com',
  },
  // QWARN40: a turn running on its screen or its title's spinner, which the close dialog lists and the Restart warning says.
  turnOnScreen: (lines, title) => codexTurnOnScreen(lines, title),
  // #857: and the commands it keeps running in the background, by Codex's own line.
  backgroundTasksOnScreen: codexBackgroundTerminals,
  // #854: Codex draws its own screen and keeps its own selection. A plain right
  // press on a selection copies it (0.156.0 on); with nothing selected it pastes
  // the clipboard into its prompt (0.158.0 on; on by default on Windows and
  // Linux, off on macOS, never where it sees an SSH session). Its own
  // right_click_paste setting can turn the paste off.
  rightPress: { copiesFrom: '0.156.0', pastes: { from: '0.158.0', platforms: ['win32', 'linux'] } },
  // 2.1.3-beta.38 (lane PICKM38): the status strip's Model and Effort.
  modelControl: codexModelControl,
  modeControl: codexModeControl,
  configForm: codexConfigForm,
  actions: (ctx) => defaultProviderActions(codexDescriptor, ctx),
}
