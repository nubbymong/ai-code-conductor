// Codex renderer provider package: public entry point (WP1, design 7.1).
// Descriptor and copy only; every action is a provider-neutral request.
import type { ConfigForm, ConversationRights, FieldRow, PermissionChoice, RendererProviderDescriptor } from '../core'
import { defaultProviderActions, rowsOfFields } from '../core'
import { HINTS } from '../../components/config-editor/hints'
import type { Session, SessionModelControl } from '../../stores/sessionStore'
import { codexModeControl } from './mode'
import type { TerminalConfig } from '../../stores/configStore'
import type { CliBarCommand } from '../../../shared/types'
import { codexEffortSupported, codexNewConfigModel } from './models'
import { codexExtraArgsProblem } from '../../../shared/extra-args'
import { CODEX_PERMISSION_PRESETS, type CodexPermissionsPreset } from '../../../shared/types'
import { buildEffortRows, buildModelPickerRows, codexModelShown, resolveModelInfo, type ModelRegistry } from '../../../shared/model-registry'
import { CODEX_PERSISTENT_LEVEL, codexModelLine, codexRunningOnScreen, codexTurnOnScreen, type ScreenLine } from '../../../shared/codex-screen'
import { liveRun, takesLine } from './run'
import { codexOptionsPart } from './options'
import { SECOND_CLI_WRAP } from '../../lib/smartCopy'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { compareVersions } from '../../../shared/version-order'
import { DEFAULT_CHOICE, NOT_OFFERED, type LevelChoice, type ModelChoice, type ModelReading, type ModelSent } from '../../../shared/providers/model-control'
import {
  codexCommandNoteTitle, codexFooterPatch, codexModelSources, codexNextStartPatch, planModeNote, sendCodexCommand,
} from './composer'

// 2.1.3-beta.38 (lane PICKM38; ADR-053): Codex's model and effort control,
// the member the status strip's Model and Effort read. The rows are the
// registry's Codex models (the installed Codex's own list, in its order, once
// main has read it), the older versions of each line folded under More
// versions (codexOlderModels below); the levels are those the model
// runs. On a live run of Codex 0.164.0 or later a pick types a /model line
// that applies at once (shared/codex-screen.ts codexModelLine, typed by main:
// ./composer.ts sendCodexCommand); on an older or unknown version
// either control opens Codex's own picker (a bare /model); with no live run a
// pick is saved for the next start.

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

// #881: Persistent, Codex's own mode for working on until stopped. It keeps it
// as a level, so while it is on there is no other; /persistent turns it on and
// off, and picking a level turns it off.
const PERSISTENT_ROW: LevelChoice = { id: CODEX_PERSISTENT_LEVEL, label: 'Persistent', mode: true, tip: 'Codex keeps working until you stop it.' }

/** The mode's row where `model` lists it. */
function modeOf(registry: ModelRegistry, model: string | null): LevelChoice[] {
  const info = model ? resolveModelInfo(registry, model) : null
  return info?.known && info.efforts?.includes(CODEX_PERSISTENT_LEVEL) ? [PERSISTENT_ROW] : []
}

/** The level a tab in the mode goes back to, by the best the app holds: what
 *  its footer showed before the mode this run, else the conversation's last
 *  turn outside it (its record), else the level the tab was saved with; only
 *  one of `levels`. */
function levelBefore(s: Session, levels: readonly LevelChoice[]): string | null {
  const held = [s.codexFooter?.before, s.reasoningEffortBefore, codexModelSources(s).configuredLevel]
  return held.find((l): l is string => !!l && levels.some((x) => x.id === l && !x.mode)) ?? null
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
  levels: (registry, s) => {
    const now = modelNow(registry, s)
    const levels = levelsOf(registry, now.id)
    // A live run only: Codex has no launch setting for the mode.
    if (!liveRun(s)) return levels
    return [...levels, ...(now.level === CODEX_PERSISTENT_LEVEL ? [PERSISTENT_ROW] : modeOf(registry, now.id))]
  },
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
    const line = codexModelLine(id, modelNow(registry, s).level, { slugs: rowsOf(registry).map((r) => r.value), levels: [...levelsOf(registry, id), ...modeOf(registry, id)].map((l) => l.id) })
    return line ? { kind: 'line', line } : { kind: 'refused', why: NOT_OFFERED }
  },
  applyLevel: (registry, s, id) => {
    const levels = codexModelControl.levels(registry, s).map((l) => l.id)
    if (!liveRun(s)) {
      return id === DEFAULT_CHOICE || levels.includes(id) ? { kind: 'nextStart', save: codexNextStartPatch(s, registry, { level: id }) } : { kind: 'refused', why: NOT_OFFERED }
    }
    if (!takesLine(s)) return { kind: 'picker' }
    const slugs = rowsOf(registry).map((r) => r.value)
    if (id === CODEX_PERSISTENT_LEVEL && levels.includes(id)) {
      const back = modelNow(registry, s).level === id ? levelBefore(s, codexModelControl.levels(registry, s)) : null
      return { kind: 'line', line: (back ? codexModelLine(null, back, { slugs, levels }) : null) ?? '/persistent' }
    }
    const line = codexModelLine(null, id, { slugs, levels })
    return line ? { kind: 'line', line } : { kind: 'refused', why: NOT_OFFERED }
  },
  // 2.1.3-beta.42 (#847, #853): main types it, on this computer as on another
  // machine, by its rule for a running turn (pty:submitCommand); one that
  // waits for the turn says so.
  send: (s, what, waiting) => {
    const line = what.kind === 'picker' ? '/model' : what.line as CliBarCommand
    return sendCodexCommand(s.id, line, undefined, waiting)
      .then((n): ModelSent => (n === null ? { typed: true } : { typed: false, reason: n }))
  },
}

// 2.1.3-beta.39 (the config editor): Codex's own part of it (the member
// providers/core/config-form.ts describes): the rows of its options (with an
// account and the launch confirmation), its permission presets and the rule its
// extra arguments are held to.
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
  auto: { label: 'Auto', hint: "Workspace writes, no prompts. Most of the app's own tools are refused", tone: 'danger' },
  unrestricted: { label: 'Unrestricted', hint: 'Full machine access -- rare', tone: 'danger' },
}
const CODEX_PRESETS: readonly PermissionChoice[] = CODEX_PERMISSION_PRESETS.map((value) => ({ value, ...CODEX_PRESET_ROWS[value] }))

type Opts = NonNullable<TerminalConfig['codexOptions']>

/** The row of each field the editor sets, in the order a save writes them; the compiler holds the list to the options' fields. */
const CODEX_FIELD_ROWS: Record<keyof Omit<Opts, 'resumePermissions'>, FieldRow> = {
  // A new config starts on the first model every supported version lists, at Default effort.
  model: { control: 'model', row: 'field-model', where: 'both', newConfig: codexNewConfigModel },
  reasoningEffort: { control: 'effort', row: 'field-effort', where: 'both' },
  // 2.1.3-beta.42 (#852): a new session leaves the permissions to Codex's own
  // settings; a saved config without the field still reads Standard.
  permissionsPreset: { control: 'list', row: 'permissions-mode', where: 'both', group: 'permissions', label: 'Mode', testId: 'permissions-mode-select', choices: CODEX_PRESETS, absent: 'default', absentSaved: 'standard', holds: 'permission' },
  extraArgs: { control: 'arguments', row: 'startup-arguments', where: 'both' },
  // 2.1.3-beta.44: Index transcripts is on both, as Claude Code's is: the conversation of a tab on a machine is indexed here too.
  loggingEnabled: { control: 'switch', row: 'session-logs', where: 'both', group: 'session', label: 'Index transcripts', hint: HINTS.logs, testId: 'logging-enabled', holds: 'logging' },
}

const codexConfigForm: ConfigForm = {
  rows: [
    ...rowsOfFields(CODEX_FIELD_ROWS),
    { control: 'account', row: 'field-account', where: 'both' },
    { control: 'account-confirm', row: 'account-confirm', where: 'local' },
  ],
  carried: {},
  notSaved: 'drop',
  effortRuns: (registry, model, effort) => effort === '' || codexEffortSupported(registry, model, effort),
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

// 2.1.3-beta.42 (#852): the app takes back only the full access it gave. A yes
// on a tab's record means the app gave that tab full access, or its
// conversation may have had it: yes from the start on Unrestricted on, and
// never back while the tab lives, so every later start on Default asks for
// Standard on the conversation it resumes. A start from the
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
  // The app's pages say "Codex", as main's package does; the window's longer displayName is read where a sentence is
  // about the CLI (the status strip's usage notes, the config editor's account row).
  pageName: 'Codex',
  shortName: 'Codex',
  // P4.11 (row 54): stable from the release where parity lands; the field
  // stays and the Providers card reads it (WP1.21).
  maturity: 'stable',
  accentToken: 'mauve',
  // Main's package says the same (providers/codex/enablement.ts): not set up until the person has said.
  enablement: { settingsKey: 'codexEnabled', absent: 'undecided', answeredKey: 'codexAnswered' },
  // Off or not set up holds a terminal only config of it too.
  offHoldsTerminalConfigs: true,
  // P5.4: the status line's settings are said to apply to its sessions too.
  statusLineNote: true,
  // CXF38 (2.1.3-beta.38): a card names the model by its registry name (the rule the strip's Model pill reads: the
  // footer's, the reported, the config's), and shows its level only from a live reading, never from its config alone.
  cardModel: (registry, record) => {
    const shown = codexModelShown(registry, codexModelSources(record as Session), { configuredLevel: false })
    return { name: shown.name, level: shown.level }
  },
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
    enabledSubtitle: 'OpenAI’s Codex CLI side by side with Claude: same workbench, sessions and status line, with its own isolated accounts.',
    cliMissing: 'We couldn’t find the Codex CLI',
    cliMissingHint: 'Install it with the official npm package, then re-check.',
    notSignedIn: 'Not signed in yet',
    signedInHint: 'Signed in through the Codex CLI itself; the Conductor never sees your password or key.',
    // The Tokenomics KPI legend's tooltip (Q1.5, as the approved canvas words it).
    costNote: 'ChatGPT sign-in: API-equivalent estimate. API key: Estimate at API list prices.',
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
  // P3.8 round 3 (PB1): the preset this run launched with, as main reports it, for the strip's mode pill; none for a
  // launch that started nothing. #847: and the version of the CLI it started, for the strip's Model, Effort and mode:
  // main's answer says it for a launch here (none where none was read); a machine's tab is told by its connection.
  startedRecord: ({ launched, nothingStarted, onMachine }) => ({
    launchedCodexPreset: launched?.codexPreset as CodexPermissionsPreset | undefined,
    ...(nothingStarted || !onMachine ? { launchedCliVersion: launched?.cliVersion } : {}),
  }),
  restoredRights: codexRestoredRights,
  // 2.1.3-beta.42 (PARI42 PR 4, D28 and D40): on another machine its launch opens its own list for a pick (main's package: resumeArgs).
  remoteConversationList: true,
  // Fix round 1: its sign-in there in its own words: Codex's device sign-in,
  // no Remote Control, and its sign-ins ended at ChatGPT (main's cliName, endItThere).
  remoteSignInWords: {
    cli: 'Codex',
    signIn: 'Codex\'s own device sign-in',
    approve: 'approve its code in a browser',
    home: '~/.codex',
    endItThere: 'in your ChatGPT account settings on chatgpt.com',
  },
  // Its accounts are in the app's account list; its browser sign-in is ChatGPT's, and its own home signs in with
  // `codex login` in a terminal.
  browserSignInName: 'ChatGPT',
  homeSignInCommand: 'codex login',
  // Its status reports the account's own windows and credits (CXF38 part 2, 2.1.3-beta.38).
  accountUsageReport: true,
  // A tab on another machine has no extra usage (its credits are a count, not money), and the five-hour and weekly bars
  // beside the note are Codex's own on that machine (its status line), so its note is about the limits by model alone.
  remoteUsageWords: {
    'own-sign-in': {
      label: 'Model limits: not available',
      title: 'Not available: this computer holds no reading of the account this tab runs as on its machine. The 5-hour and weekly bars beside it are Codex\'s own, from that machine.',
    },
    'no-reading': {
      label: 'Model limits: not available',
      title: 'Not available: this computer has no current reading of the account this tab runs as (it has one, for example, while a Codex session on this computer uses that account). The 5-hour and weekly bars beside it are Codex\'s own, from that machine.',
    },
  },
  machineCliVersion: (machine) => (machine as Partial<RemoteMachineView>).codexVersion,
  // QWARN40: a turn running on its screen or its title's spinner, which the close dialog lists and the Restart warning says.
  turnOnScreen: (lines, title) => codexTurnOnScreen(lines, title),
  // #857: and the commands it keeps running in the background, by Codex's own line: its events list none, so this is the
  // count, and its footer is where it says its model, level and Plan mode (2.1.3-beta.44: every open tab is read).
  backgroundTasksOnScreen: codexRunningOnScreen,
  runningFromScreenOnly: true,
  shellCalled: 'background terminal',
  footerShown: (lines, sessionId, record) => codexFooterPatch(lines as ScreenLine[], sessionId, record as Session),
  // #854: Codex draws its own screen and keeps its own selection. A plain right
  // press on a selection copies it (0.156.0 on); with nothing selected it pastes
  // the clipboard into its prompt (0.158.0 on; on by default on Windows and
  // Linux, off on macOS, never where it sees an SSH session). Its own
  // right_click_paste setting can turn the paste off.
  rightPress: { copiesFrom: '0.156.0', pastes: { from: '0.158.0', platforms: ['win32', 'linux'] } },
  // #874: from 0.162.0 Codex moves its fullscreen conversation one row for a report, times its own
  // tui.mouse_scroll_speed, which the app neither reads nor writes. 0.157.1 to 0.161.0 draw that screen too but
  // move three rows for a report, about a notch already, so they are left to the terminal's one.
  wheelScroll: { rowsPerReport: 1, from: '0.162.0' },
  // #854: Ctrl+O is Codex's own copy key (the last answer).
  copyKeys: ['o'],
  // #875: none of the four Terminal switches reaches it: main's package reads none of them.
  terminalSettings: {
    classicTerminalCopyPaste: { instead: 'takes the mouse itself, unless its own /tui is set to Scrollback' },
    clickableQuestions: { instead: 'has no clickable answers' },
    disableBackgroundTasks: { instead: 'does not move a session into the background; background commands run as before' },
    startClaudeInPowerShell: { instead: 'starts directly' },
  },
  // 2.1.3-beta.38 (lane PICKM38): the status strip's Model and Effort.
  modelControl: codexModelControl,
  modeControl: codexModeControl(CODEX_PRESET_ROWS),
  options: codexOptionsPart,
  shipsOwnConsole: true,
  copyWrap: SECOND_CLI_WRAP,
  // Compact has main type Codex's own /compact, here and on another machine alike, and answers with what was in the
  // way when it was not sent. The strip's note is short: its hover says the whole of it.
  compact: (sessionId) => sendCodexCommand(sessionId, '/compact'),
  noteTitle: codexCommandNoteTitle,
  // Codex has no launch flag for Plan mode, so main types its /plan and says when it could not.
  planModeNote,
  configForm: codexConfigForm,
  actions: (ctx) => defaultProviderActions(codexDescriptor, ctx),
}
