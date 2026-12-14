import React, { useId, useState } from 'react'
import { useOccludesNativePanes, useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import { useCommandBarStore } from '../stores/commandBarStore'
import { CustomCommand, CommandSection, CommandReviewReason, useCommandStore } from '../stores/commandStore'
import { generateId } from '../utils/id'
import { buildCommandLine, commandSecretEnvName, commandSecretIds, commandSecretRef, COMMAND_SECRET_TOKEN, NAMED_SECRETS_MAX, namedSecretToken, namedSecretsOf, SECRET_NAME_PATTERN, secretRefCore, secretTokensIn, secretValueProblem, secretPlacementProblem, type SecretResolver, type SecretTokenFilter } from '../../shared/command-secret'
import { normaliseBrowserInput } from '../../shared/browser-url'
import { sessionCapabilities, type SessionCapabilities, type CommandTarget } from '../lib/session-capabilities'
import { swatchesFor, COMMAND_SWATCHES, DEFAULT_COMMAND_COLOR } from '../lib/command-swatches'
import { describeReviewReason, planSecretMove, REVIEW_WORDS } from '../lib/command-upgrade'
import { machineWord, placeOf, tabIsFar, tabPlaceWord, PLACE_WORDS, type CommandPlace } from '../lib/command-place'
import { CommandChip } from './command-bar/chips'
import { effectiveKind } from './command-bar/layout'
import { IconColourPicker, PlaceMark } from './command-bar/menus'
import { CommandIcon } from './command-icons'
import { NdButton, NdChoices, NdFooter, NdTitle, type NdChoice } from './ui/NoticeDialogParts'
import { broadcastBlocker, BROADCAST_WHY, BROADCAST_OPTION_LABEL } from '../lib/commandBroadcast'
import { SHOWS_IN_WORDS } from '../lib/shows-in-words'
import { secretsRideWords, widenedSecretReach, type SecretReach } from '../lib/command-secret-save'
import { configListOf } from '../../shared/command-shows-in'
import type { CardConn } from './sidebar/Badges'

/**
 * The command button dialog, as Command buttons v1 draws it (approved
 * 2026-12-11, canvas b02fbd20; ADR-040, PR 2): short. What the button does
 * (one switch, Prompt / Command / Page), its label, its text, and where it
 * runs; the rest (icon, colour, section, where it shows, arguments, a
 * secret, send to all, a page watch) folded under More, closed when it
 * opens. No sentence: a field is named once, a state is a word, and a
 * refusal is one short line.
 *
 * What a command button DOES is stored (`CustomCommand.kind`, ADR-018 D6);
 * old records without it are read by `effectiveKind` (layout.ts). Where a
 * command runs is its place (`CustomCommand.place`, lib/command-place.ts):
 * the session's machine (absent) or this computer ('here').
 */
export type CommandKind = 'prompt' | 'shell' | 'page'

interface Props {
  /** `argSecret` is a NEW secret value to store for this command, handed to
   *  the caller so it can be written to the OS keychain under the command's
   *  id. It is never part of the command record. Undefined on edit means
   *  "keep whatever is stored"; `command.hasSecretArg` false means delete it.
   *  `namedValues` (2.1.3-beta.38): NEW values of its named secrets, by
   *  secret id, handed apart from the record the same way; absent when none
   *  was typed. A secret the record no longer holds has its key deleted by
   *  the caller, on Save. */
  onConfirm: (command: Omit<CustomCommand, 'id'>, argSecret?: string, namedValues?: Readonly<Record<string, string>>) => void
  onCancel: () => void
  initial?: CustomCommand
  configId?: string
  /** What THIS session can do (ADR-018 D2, D12): which agent, where each pane
   *  runs, whether a secret can reach the destination, the machine's name.
   *  The dialog reads this and nothing else about the session. */
  capabilities?: SessionCapabilities
  /** Legacy: true when the session's MAIN pane is a plain shell. Used only when
   *  `capabilities` is not given (older callers and tests). */
  mainPaneIsShell?: boolean
  /** A NEW command opened from a band / section: start in that scope and section. */
  presetScope?: 'global' | 'config'
  presetSectionId?: string
  /** The config's name, for the This config only half's hover. */
  configName?: string
  /** How the session reaches its machine (the sidebar's connection mark,
   *  sidebar/cardState cardConnOf), drawn on the machine's row. */
  machineConn?: CardConn
  /** The saved configs, in their order, for Selected configs (2.1.3-beta.38):
   *  each its id and its label. Fewer than two: that half of Shows in is off. */
  configs?: readonly SavedConfigRef[]
}

/** A saved config as the dialog lists it: its id and its label. */
export interface SavedConfigRef { id: string; label: string }

/** Shows in, as the switch holds it (2.1.3-beta.38): All configs (scope
 *  'global'), This config only (scope 'config', this tab's config) or
 *  Selected configs (scope 'config' with the configs ticked). */
export type ShowsIn = 'global' | 'config' | 'selected'

/** Where a save says the button shows. Selected configs: the configs ticked,
 *  in the saved configs' order, configId the first; two or more are the
 *  list, one is This config only for it. `configIds` is always there,
 *  undefined included: the store merges a save into the record, so a button
 *  saved as All configs or This config only loses a list it held. */
export function storedShowsIn(
  showsIn: ShowsIn,
  configId: string | undefined,
  ticked: readonly string[],
): { scope: 'global' | 'config'; configId: string | undefined; configIds: string[] | undefined } {
  if (showsIn === 'global') return { scope: 'global', configId: undefined, configIds: undefined }
  if (showsIn === 'config') return { scope: 'config', configId, configIds: undefined }
  return { scope: 'config', configId: ticked[0], configIds: ticked.length > 1 ? [...ticked] : undefined }
}

/** Where a shell command runs: the main pane (when it IS a shell) or the partner shell. */
type ShellWhere = 'main' | 'partner'

/** The kind a stored command has, for THIS session (legacy records inferred -- D6). */
export function kindOf(cmd: Pick<CustomCommand, 'target' | 'kind' | 'scope' | 'hasSecretArg'> | undefined, caps: SessionCapabilities): CommandKind {
  if (!cmd) return 'prompt'
  return effectiveKind({ kind: cmd.kind, target: cmd.target, scope: cmd.scope ?? 'global', hasSecretArg: cmd.hasSecretArg }, caps)
}

/** The kind a NEW button opens on (2.1.3-beta.38): the one picked last in a
 *  new button's switch, Prompt the first time. On a tab with no agent a
 *  Prompt cannot be made, so it opens on Command, and that is not kept. */
export function firstKind(remembered: CommandKind | undefined, caps: Pick<SessionCapabilities, 'agent'>): CommandKind {
  const kind = remembered ?? 'prompt'
  return kind === 'prompt' && !caps.agent ? 'shell' : kind
}

/** The target a (kind, where) pair resolves to. A page button runs in the
 *  browser, not a terminal; it is FILED with the main pane's buttons. */
export function targetFor(kind: CommandKind, caps: SessionCapabilities, shellWhere: ShellWhere): CommandTarget {
  if (kind === 'prompt' || kind === 'page') return 'claude'
  if (!caps.mainPaneIsShell) return 'partner'
  return shellWhere === 'partner' ? 'partner' : 'claude'
}

/**
 * The exact text the button will type, built by the SAME rule the command bar
 * uses (`prompt + ' ' + args.join(' ')`). Exported so a caller that shows it
 * and the bar cannot drift.
 */
export function previewLine(prompt: string, args: readonly string[], resolve?: SecretResolver | null): string {
  return buildCommandLine(prompt, args, resolve)
}

/** The reference a press types for this button's secret, as the dialog's
 *  line shows it (2.1.3-beta.38): the button's own variable, or, for a new
 *  button that has no id yet, the same name with <id> in its place. A
 *  reference, never a value. */
export function shownSecretRef(id: string | undefined, isWin: boolean): string {
  const own = id ? commandSecretRef(id, isWin) : null
  if (own) return own
  const name = commandSecretEnvName('0') ?? ''
  return secretRefCore(`${name.slice(0, -1)}<id>`, isWin)
}

/** Where a page button opens: the place word its line ends in. */
const BROWSER_PANE = 'Browser pane'

/** A row of Where it runs: the agent (a prompt), a terminal-only tab's own
 *  terminal, the session's machine's partner, or this computer's. */
export type WhereKey = 'agent' | 'terminal' | 'session' | 'here'

export interface WhereRow {
  key: WhereKey
  name: string
  /** The note beside the machine's row of a Global button on a far tab. */
  note?: string
  /** The mark at the row's end: this computer's, or the machine's connection. */
  mark?: 'here' | 'machine'
  /** Folded away: the session's machine of a Session button on a tab on
   *  this computer (there it is this computer). */
  folded?: boolean
}

/**
 * The rows of Where it runs, per kind and tab (Command buttons v1). A prompt:
 * Agent. A page: none. A command: on a tab whose session runs on another
 * machine, that machine by its name (with "session's machine" beside it
 * when the button is Global, so it follows the tab it is pressed on), then
 * This computer; on a tab on this computer, This computer, and the
 * session's machine row only when the button is Global. A terminal-only
 * tab's own terminal comes first (question 4), and so does it for a button
 * that holds one, edited anywhere (`keepsTerminal`), so the edit does not
 * move it.
 */
export function whereRows(kind: CommandKind, caps: SessionCapabilities, scope: 'global' | 'config', keepsTerminal = false): WhereRow[] {
  if (kind === 'page') return []
  if (kind === 'prompt') return [{ key: 'agent', name: PLACE_WORDS.agent }]
  const rows: WhereRow[] = []
  if (caps.mainPaneIsShell || keepsTerminal) rows.push({ key: 'terminal', name: PLACE_WORDS.thisTerminal })
  if (tabIsFar(caps)) rows.push({ key: 'session', name: machineWord(caps), note: scope === 'global' ? PLACE_WORDS.sessionMachineNote : undefined, mark: 'machine' })
  else rows.push({ key: 'session', name: PLACE_WORDS.sessionMachine, folded: scope !== 'global' })
  rows.push({ key: 'here', name: PLACE_WORDS.thisComputer, mark: 'here' })
  return rows
}

/** The row that shows as chosen. On a tab on this computer a Session
 *  command's one place is this computer, whichever it holds. */
export function checkedWhere(kind: CommandKind, where: WhereKey | null, caps: SessionCapabilities, scope: 'global' | 'config'): WhereKey | null {
  if (kind === 'page') return null
  if (kind === 'prompt') return 'agent'
  if (where === null || where === 'terminal') return where
  if (!tabIsFar(caps) && scope !== 'global') return 'here'
  return where === 'agent' ? 'session' : where
}

/** Whether Where it runs is drawn (2.1.3-beta.38): only when there is a
 *  choice, that is when more than one row shows (a folded row does not
 *  count), or when a Command has no row chosen (a place this build does not
 *  know: Save waits for a pick, so the rows must be there). So never for a
 *  Prompt (its one row is Agent) or a Page (none), nor for a This config
 *  only Command on an agent tab on this computer (its one row is This
 *  computer). What is stored does not change. */
export function whereIsDrawn(kind: CommandKind, rows: readonly WhereRow[], checked: WhereKey | null): boolean {
  if (kind === 'page') return false
  if (kind === 'shell' && checked === null) return true
  return rows.filter((r) => !r.folded).length > 1
}

/** What a choice stores (Command buttons v1): a prompt, kind prompt and
 *  target claude; a terminal-only tab's own terminal, kind shell and target
 *  claude; a partner, kind shell, target partner, and its place: absent for
 *  the session's machine, 'here' for this computer. */
export function storedWhere(kind: CommandKind, where: WhereKey | null): { target: CommandTarget; place: CommandPlace | undefined } {
  if (kind !== 'shell' || where === 'terminal' || where === 'agent') return { target: 'claude', place: undefined }
  // No row chosen yet (a place this build does not know): nothing is saved
  // until one is (canSubmit).
  if (where === null) return { target: 'partner', place: undefined }
  return { target: 'partner', place: where === 'here' ? 'here' : undefined }
}

/** Shows in's own states (2.1.3-beta.38): nothing ticked under Selected
 *  configs, and why that half is off. */
export const SHOWS_IN_STATES = Object.freeze({
  pickOne: 'Pick a config',
  needsTwo: 'Needs two configs',
})

/** Shows in's state for a save that widens where a button's secrets ride
 *  (widenedSecretReach, beta.38 merge gate): its secret, or its secrets,
 *  then in every shell on this computer, or in N more configs. The words
 *  of the scope card, or the configs, are its hover. */
export function secretReachState(secrets: number, reach: SecretReach): string {
  const whose = secrets > 1 ? 'Secrets:' : 'Secret:'
  if (reach.every) return `${whose} every shell`
  const n = reach.configIds.length
  return `${whose} +${n} ${n === 1 ? 'config' : 'configs'}`
}

/** The kind's own words, icon and colour (a new button's icon and colour
 *  follow its kind until one is picked). */
const KIND_FACE: Readonly<Record<CommandKind, { word: string; field: string; placeholder: string; icon: string; colour: string; seg: string }>> = {
  prompt: { word: 'Prompt', field: 'Prompt', placeholder: 'Review the diff', icon: 'chat', colour: '#89B4FA', seg: 'chat' },
  shell: { word: 'Command', field: 'Command', placeholder: 'npm test', icon: 'play', colour: '#A6E3A1', seg: 'terminal' },
  page: { word: 'Page', field: 'Page', placeholder: 'https://', icon: 'globe', colour: '#94E2D5', seg: 'globe' },
}
const KINDS: readonly CommandKind[] = ['prompt', 'shell', 'page']

/** The colours' names, in COMMAND_SWATCHES order. */
const SWATCH_NAMES = ['Blue', 'Green', 'Yellow', 'Red', 'Mauve', 'Teal', 'Peach', 'Sapphire', 'Pink', 'Lavender', 'Grey'] as const
const swatchName = (hex: string): string => {
  const at = COMMAND_SWATCHES.findIndex((s) => s.toUpperCase() === hex.toUpperCase())
  return at === -1 ? 'Kept colour' : SWATCH_NAMES[at]
}

/** A list row's remove mark, as an argument chip's. */
const REMOVE_X = <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><line x1="1" y1="1" x2="7" y2="7" /><line x1="7" y1="1" x2="1" y2="7" /></svg>

/** The short words of a refusal the dialog itself makes. */
const WATCH_WHY = { none: 'Address needed', bad: 'Not an address', scheme: 'http(s) only' } as const
/** The Secret row's states (2.1.3-beta.38): why it is off on a Prompt or a
 *  Page, when a new value arrives, and the shell that expands the reference
 *  (PowerShell 5.1 on Windows, the sh family elsewhere: shared/command-secret). */
export const SECRET_WORDS = Object.freeze({
  commandOnly: 'Command only',
  nextShell: 'Next shell start',
  shellWin: 'PowerShell',
  shellElsewhere: 'bash, zsh',
  // A named secret's states (2.1.3-beta.38): no name yet, a name the name
  // rule refuses, a name another secret of the button has, a name whose
  // token is not in the text.
  nameNeeded: 'Name needed',
  nameRefused: 'Letters, digits, _',
  nameTaken: 'Name taken',
  noToken: 'No token',
  // A {secret} in the text that no secret fills (beta.38 merge gate): it is
  // typed as written until Add fills it.
  noSecret: 'No secret',
})
/** The states that stand where the old dialog's paragraphs were
 *  (2.1.3-beta.38): arguments are joined with single spaces and never
 *  quoted, a Ctrl+click changes them for one run, and a Shift+click on a
 *  Send to all button asks where too. */
export const MORE_WORDS = Object.freeze({
  notQuoted: 'Not quoted',
  ctrlClick: 'Ctrl+click',
  forOneRun: 'For one run',
  shiftClick: 'Shift+click',
})

/** What More holds beyond the defaults, in row order, for the More line
 *  while More is closed: names only, never a value. */
export function moreHolds(held: { section: boolean; args: boolean; secret: boolean; sendToAll: boolean; pageWatch: boolean }): string[] {
  const names: string[] = []
  if (held.section) names.push('Section')
  if (held.args) names.push('Arguments')
  if (held.secret) names.push('Secret')
  if (held.sendToAll) names.push('Send to all')
  if (held.pageWatch) names.push('Page watch')
  return names
}
/** Send to all's refusal in words: lib/commandBroadcast.ts holds them once
 *  (the right-click menu says the same). */
export { BROADCAST_WHY }

const noop = () => {}

/** A row of More: its name, then what it holds; `under`, a control too wide
 *  to sit beside the name, on the row's line under it. */
function MoreRow({ name, uxId, testId, disabled, children, under, after }: { name: string; uxId: string; testId?: string; disabled?: boolean; children: React.ReactNode; under?: React.ReactNode; after?: React.ReactNode }) {
  return (
    <>
      <div className={under ? 'cb-mrow cb-mrow--under' : 'cb-mrow'} aria-disabled={disabled || undefined} data-ux-id={uxId} data-testid={testId}>
        <span className="cb-mrow-n">{name}</span>
        <span className="cb-mrow-e">{children}</span>
        {under && <span className="cb-mrow-u">{under}</span>}
      </div>
      {after}
    </>
  )
}

/** An on/off switch: a checkbox drawn as the app's switch (styles.css .cb-sw). */
function Switch({ label, checked, disabled, onChange, testId, uxId }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; testId: string; uxId?: string }) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="cb-sw"
      aria-label={label}
      aria-checked={checked}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      data-testid={testId}
      data-ux-id={uxId}
    />
  )
}

const Caret = () => (
  <svg className="cb-caret" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
)

const NO_CONFIGS: readonly SavedConfigRef[] = []

export default function CommandDialog({ onConfirm, onCancel, initial, configId, capabilities, mainPaneIsShell = false, presetScope, presetSectionId, configName, machineConn = 'ssh', configs = NO_CONFIGS }: Props) {
  // Window-covering modal with its own backdrop (not DialogOverlay): hold the
  // native panes hidden while mounted, or the browser pane paints over it.
  useOccludesNativePanes()
  const isEdit = !!initial
  const caps = capabilities ?? sessionCapabilities({ provider: 'claude', sessionType: 'local', shellOnly: mainPaneIsShell, configId } as never)
  const far = tabIsFar(caps)
  const ids = useId()
  const titleId = `${ids}-title`
  const moreId = `${ids}-more`

  // A new button opens on the kind picked last (Prompt the first time; on a
  // tab with no agent, Command), kept in the bar's preferences; an edit on
  // the stored (or inferred) kind.
  const rememberedKind = useCommandBarStore((s) => s.state.lastButtonKind)
  const rememberKind = useCommandBarStore((s) => s.setLastButtonKind)
  const [kind, setKind] = useState<CommandKind>(() => (initial ? kindOf(initial, caps) : firstKind(rememberedKind, caps)))
  /** A stored line for a terminal-only tab's own shell (kind shell, target
   *  the main pane). Edited from Settings or an agent tab it keeps that row,
   *  This terminal, so a save does not move it to a partner (question 4). */
  const keepsTerminal = !!initial && kindOf(initial, caps) === 'shell' && initial.target !== 'partner'
  /** Where a command goes when Command is chosen with no place yet. */
  const shellDefault: WhereKey = caps.mainPaneIsShell || keepsTerminal ? 'terminal' : 'session'
  // Where a command runs. An edit reads its place; a place this build does
  // not know is no row (null) until one is picked.
  const initialWhere = (): WhereKey | null => {
    if (!initial) return kind === 'prompt' ? 'agent' : shellDefault
    const k = kindOf(initial, caps)
    if (k === 'prompt') return 'agent'
    if (k !== 'shell' || initial.target !== 'partner') return shellDefault
    const place = placeOf(initial)
    return place === null ? null : place === 'here' ? 'here' : 'session'
  }
  const [where, setWhere] = useState<WhereKey | null>(initialWhere)
  /** The partner place a Session button holds, kept through an edit on a tab
   *  on this computer (where it shows as This computer). */
  const keptPartner: WhereKey = initial && placeOf(initial) === 'here' ? 'here' : 'session'

  const [label, setLabel] = useState(initial?.label || '')
  const [prompt, setPrompt] = useState(initial?.prompt || '')
  // Shows in. A button with a list (Selected configs) opens on it, its
  // configs ticked; otherwise the stored or preset scope, All configs on a
  // tab with no config. The list keeps its ticks while another half is
  // chosen; a new pick starts from this tab's own config.
  const initialList = initial?.scope === 'config' ? configListOf(initial) : null
  const [showsIn, setShowsIn] = useState<ShowsIn>(() => initialList ? 'selected' : configId ? (initial?.scope || presetScope || 'config') : 'global')
  const [picked, setPicked] = useState<readonly string[]>(() => initialList ?? (configId ? [configId] : []))
  /** The scope stored: a Selected configs button is a 'config' button. */
  const scope: 'global' | 'config' = showsIn === 'global' ? 'global' : 'config'
  /** Where it runs reads a Selected configs button as an All configs one:
   *  its configs can be on different machines, so its place follows the tab. */
  const whereScope: 'global' | 'config' = showsIn === 'config' ? 'config' : 'global'
  /** Selected configs needs two saved configs to pick from. */
  const canSelect = configs.length >= 2
  /** The configs ticked, in the saved configs' order (a deleted config's id
   *  is not among them, so a save drops it). */
  const ticked = configs.filter((c) => picked.includes(c.id)).map((c) => c.id)
  const [color, setColor] = useState(initial?.color || (initial ? DEFAULT_COMMAND_COLOR : KIND_FACE[kind].colour))
  const [icon, setIcon] = useState<string | undefined>(initial ? initial.icon : KIND_FACE[kind].icon)
  /** A new button's icon and colour follow its kind until one is picked. */
  const [faceTouched, setFaceTouched] = useState(isEdit)
  const [defaultArgs, setDefaultArgs] = useState<string[]>(initial?.defaultArgs || [])
  const [argOpen, setArgOpen] = useState(false)
  const [argInput, setArgInput] = useState('')
  const [sectionId, setSectionId] = useState<string | undefined>(initial?.sectionId ?? presetSectionId)
  const [newSectionName, setNewSectionName] = useState('')
  const [showNewSection, setShowNewSection] = useState(false)
  const [iconOpen, setIconOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [webViewEnabled, setWebViewEnabled] = useState<boolean>(!!initial?.webView?.enabled)
  const [webViewUrl, setWebViewUrl] = useState(initial?.webView?.url || '')
  const [webViewUrlError, setWebViewUrlError] = useState<string | null>(null)
  // The page a Page button goes to. Normalised on save by the same rule as
  // the address bar (scheme-less localhost:5173 becomes http://...).
  const [pageUrl, setPageUrl] = useState(initial?.pageUrl || '')
  const [pageUrlError, setPageUrlError] = useState<string | null>(null)
  // Secret argument (command kind only). `storedSecret` is whether the
  // keychain holds one already; `secretValue` is a NEW value typed now. On
  // edit with a stored secret and nothing typed, the stored one is kept.
  const storedSecret = !!initial?.hasSecretArg
  /** The named secrets the button holds (2.1.3-beta.38), by the one reader. */
  const storedNamed = React.useMemo(() => namedSecretsOf(initial), [initial])
  /** Whether it holds any secret: "Saving drops secret" covers every one. */
  const storedAny = storedSecret || storedNamed.length > 0
  const [hasSecret, setHasSecret] = useState<boolean>(storedSecret)
  const [secretValue, setSecretValue] = useState('')
  /** The named secrets as listed: each its id (the app's generator, kept
   *  across a rename so its stored value stays its), its name, a NEW value
   *  typed now, and whether the keychain holds one already. */
  const [named, setNamed] = useState<Array<{ id: string; name: string; value: string; stored: boolean }>>(
    () => namedSecretsOf(initial).map((s) => ({ ...s, value: '', stored: true })),
  )
  // #399: a plain press goes to every open session, or the sessions picked
  // (it asks, #413); a simple prompt only.
  const [broadcast, setBroadcast] = useState<boolean>(!!initial?.broadcast)
  // The upgrade review line (D13): reasons fixed here, or the whole thing dismissed.
  const [fixedReasons, setFixedReasons] = useState<CommandReviewReason[]>([])
  const [reviewDismissed, setReviewDismissed] = useState(false)
  /** The value the one-click fix moved to the keychain (so remembered args holding it are forgotten on save). */
  const [movedValue, setMovedValue] = useState<string | null>(null)
  const isWin = typeof window !== 'undefined' && (window as unknown as { electronPlatform?: string }).electronPlatform === 'win32'

  const store = useCommandStore()
  const { sections, addSection } = store
  // The sections a button can join are those of the band it will sit in (D9):
  // Global sections for a Global button, this config's for a Session button.
  const sectionsFor = (s: 'global' | 'config'): CommandSection[] =>
    sections.filter((x) => (s === 'global' ? x.scope === 'global' : (x.scope === 'config' && x.configId === configId)))
  const visibleSections = sectionsFor(scope)
  /** A section is made in the band the button sits in: none can be made for
   *  a config's band on a tab with no config. */
  const canMakeSection = scope === 'global' || !!configId

  const { target, place } = storedWhere(kind, where)
  const rows = whereRows(kind, caps, whereScope, keepsTerminal)
  const checked = checkedWhere(kind, where, caps, whereScope)
  /** The place the secret rule reads: this computer's partner, or the session's. */
  const secretPlace: CommandPlace = where === 'here' ? 'here' : 'session'

  const pickKind = (next: CommandKind) => {
    if (next === 'prompt' && !caps.agent) return
    // A pick in a NEW button's switch is the last choice, kept at the pick (a
    // cancelled dialog too); a pick inside an edit is not.
    if (!isEdit) rememberKind(next)
    if (next === kind) return
    setKind(next)
    if (!faceTouched && !isEdit) { setIcon(KIND_FACE[next].icon); setColor(KIND_FACE[next].colour) }
    if (next === 'prompt') setWhere('agent')
    else if (next === 'shell' && (where === 'agent' || where === null)) setWhere(shellDefault)
  }

  const pickWhere = (key: string) => {
    const k = key as WhereKey
    // A Session command on a tab on this computer keeps its place: its one
    // row is this computer, whichever it holds.
    if (kind === 'shell' && k !== 'terminal' && !far && whereScope !== 'global') { setWhere(keptPartner); return }
    setWhere(k)
    // A secret reaches a shell on this computer only: choosing the machine
    // turns it off (Command buttons v1).
    if (kind === 'shell' && k === 'session' && far) { setHasSecret(false); setNamed([]) }
  }

  const handleAddArg = () => {
    const arg = argInput.trim()
    if (arg && !defaultArgs.includes(arg)) {
      setDefaultArgs([...defaultArgs, arg])
      setArgInput('')
    }
  }
  const handleRemoveArg = (idx: number) => setDefaultArgs(defaultArgs.filter((_, i) => i !== idx))

  /** Pick a half of Shows in: the chosen section must exist in the NEW band,
   *  or it goes. */
  const changeShowsIn = (next: ShowsIn) => {
    if (next === 'config' && !configId) return
    if (next === 'selected' && !canSelect) return
    const band: 'global' | 'config' = next === 'global' ? 'global' : 'config'
    setShowsIn(next)
    if (sectionId && !sectionsFor(band).some((s) => s.id === sectionId)) setSectionId(undefined)
    if (showNewSection) { setShowNewSection(false); setNewSectionName('') }
  }
  const tickConfig = (id: string, on: boolean) => setPicked((p) => (on ? (p.includes(id) ? p : [...p, id]) : p.filter((x) => x !== id)))

  const handleCreateSection = () => {
    const name = newSectionName.trim()
    if (!name) return
    // Created in the band the button will sit in (D9).
    const newSection: CommandSection = { id: generateId(), name, scope, configId: scope === 'config' ? configId : undefined }
    addSection(newSection)
    setSectionId(newSection.id)
    setNewSectionName('')
    setShowNewSection(false)
  }

  // Mirror the main-process webview IPC's allowlist (see webview-handlers.ts
  // urlSchema): a typo, file:// or a missing scheme is refused here, not
  // saved and then failed at runtime.
  const validateWebviewUrl = (raw: string): string | null => {
    const trimmed = raw.trim()
    if (!trimmed) return WATCH_WHY.none
    let parsed: URL
    try { parsed = new URL(trimmed) } catch { return WATCH_WHY.bad }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return WATCH_WHY.scheme
    return null
  }

  // A secret can only be OFFERED where its value can arrive: a shell on this
  // computer (ADR-018 D12; Command buttons v1: this computer's partner of a
  // session on another machine too). Main sets the env var when such a shell
  // starts; the SSH branch never does, and a reference typed into an agent's
  // TUI is just text.
  const secretAllowed = kind === 'shell' && where !== null && caps.canDeliverSecret(target, target === 'partner' ? secretPlace : undefined)
  // A stored secret where it cannot arrive stays until it is switched off
  // (nothing is deleted unasked); it says why.
  // `secretOn` is the unnamed secret's; the named ones are listed by the
  // same rule (2.1.3-beta.38).
  const secretOn = kind === 'shell' && hasSecret && (secretAllowed || storedSecret)
  const liveNamed = kind === 'shell' && (secretAllowed || storedAny) ? named : []
  /** Whether the button will hold any secret: the switch, the More line,
   *  the shell word, the forgotten Ctrl+click arguments. */
  const anySecretOn = secretOn || liveNamed.length > 0
  // A value PowerShell 5.1 cannot pass to a command intact is refused here,
  // because the app cannot rewrite a secret (shared/command-secret).
  const secretProblem = secretOn && secretValue.length > 0 ? secretValueProblem(secretValue, isWin) : null
  /** The tokens the text holds, in order: null for {secret}, else a name. */
  const textTokens = new Set([prompt, ...defaultArgs].flatMap((t) => secretTokensIn(t)))
  const nameUses = new Map<string, number>()
  for (const s of liveNamed) nameUses.set(s.name, (nameUses.get(s.name) ?? 0) + 1)
  const nameProblemOf = (name: string): string | null =>
    name === '' ? SECRET_WORDS.nameNeeded : !SECRET_NAME_PATTERN.test(name) ? SECRET_WORDS.nameRefused : (nameUses.get(name) ?? 0) > 1 ? SECRET_WORDS.nameTaken : null
  /** Each named secret a press resolves: a good name, used once, with a
   *  reference the id rule allows. One with none is left out, so its token
   *  stays as written and Save waits: an empty reference would type nothing. */
  const namedRefs = new Map<string, string>()
  for (const s of liveNamed) {
    if (!SECRET_NAME_PATTERN.test(s.name) || nameUses.get(s.name) !== 1) continue
    const ref = commandSecretRef(s.id, isWin)
    if (ref) namedRefs.set(s.name, ref)
  }
  // Where a token SITS matters as much as what the value is (#371): one
  // rule for every token a secret will fill, the unnamed one and each name.
  const counts: SecretTokenFilter = (name) => (name === null ? secretOn : namedRefs.has(name))
  const placementProblem = anySecretOn
    ? secretPlacementProblem(prompt, { isCommandLine: true, counts }) ?? defaultArgs.map((a) => secretPlacementProblem(a, { counts })).find(Boolean) ?? null
    : null
  const typedSecret = secretValue.trim().length > 0
  const namedReady = liveNamed.every((s) => namedRefs.has(s.name) && (s.stored || s.value.trim().length > 0) && !secretValueProblem(s.value, isWin))
  const secretReady = (!secretOn || ((storedSecret || typedSecret) && !secretProblem)) && namedReady && !placementProblem
  const holdsToken = textTokens.has(null)
  const tokenMissing = secretOn && !holdsToken
  // More opens by itself the first time a Command's text or an argument
  // comes to hold {secret} or {secret:NAME}, so the Secret row it needs is
  // in view. Once: a More closed after that stays closed, and an edit that
  // already holds it opens with More closed.
  const commandHoldsToken = kind === 'shell' && textTokens.size > 0
  const heldToken = React.useRef(commandHoldsToken)
  const openedForToken = React.useRef(false)
  React.useEffect(() => {
    if (commandHoldsToken && !heldToken.current && !openedForToken.current) {
      openedForToken.current = true
      setMoreOpen(true)
    }
    heldToken.current = commandHoldsToken
  }, [commandHoldsToken])
  // "Send to every open session", for a simple Global prompt only. Its
  // remembered Ctrl+click arguments are forgotten on a save with it on.
  const broadcastWhyNot = broadcastBlocker({ kind, target, scope, defaultArgs, hasSecretArg: anySecretOn || undefined })
  const broadcastOn = kind === 'prompt' && broadcast && broadcastWhyNot === null
  const pickNeeded = showsIn === 'selected' && ticked.length === 0
  /** The named secrets a save writes: ids and names, by the one reader. */
  const savedNamed = namedSecretsOf({ id: initial?.id, secrets: liveNamed.map(({ id, name }) => ({ id, name })) })
  const canSubmit = !!label.trim() && secretReady && !pickNeeded && (kind === 'page' ? !!pageUrl.trim() : !!prompt.trim() && (kind !== 'shell' || where !== null))

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    const base = {
      label: label.trim(),
      ...storedShowsIn(showsIn, configId, ticked),
      color,
      icon,
      sectionId,
    }
    if (kind === 'page') {
      // The one kind that types nothing. The typing-kind fields are cleared
      // EXPLICITLY: the store merges, so a shell button turned into a page
      // would otherwise keep `hasSecretArg: true` while the caller deletes
      // its keychain value (ADR-009 pass on #386).
      const result = normaliseBrowserInput(pageUrl)
      if (!result.ok) { setPageUrlError(result.error); return }
      setPageUrlError(null)
      onConfirm({ ...base, prompt: '', target: 'claude', place: undefined, kind: 'page', pageUrl: result.url, defaultArgs: undefined, lastCustomArgs: undefined, hasSecretArg: undefined, secrets: undefined, webView: undefined, broadcast: undefined })
      return
    }
    if (webViewEnabled) {
      const urlError = validateWebviewUrl(webViewUrl)
      if (urlError) { setWebViewUrlError(urlError); setMoreOpen(true); return }
    }
    setWebViewUrlError(null)
    // Each NEW named value, by secret id, apart from the record.
    const namedValues: Record<string, string> = {}
    for (const s of liveNamed) if (s.value.trim()) namedValues[s.id] = s.value
    const record: Omit<CustomCommand, 'id'> = {
      ...base,
      prompt: prompt.trim(),
      target,
      // Written either way: the store merges, so a button moved to the
      // session's machine must lose a 'here' it held.
      place,
      kind,
      defaultArgs: defaultArgs.length > 0 ? defaultArgs : undefined,
      // The REMEMBERED (Ctrl+click) arguments are typed too. Once a secret is
      // on, or a value was just moved to the keychain, they may hold that value
      // in plain text -- they are forgotten rather than re-typed. A button that
      // goes to every open session has no arguments at all.
      lastCustomArgs: anySecretOn || movedValue !== null || broadcastOn ? undefined : initial?.lastCustomArgs,
      hasSecretArg: secretOn ? true : undefined,
      // Written either way, as the store merges: a save that drops them (a
      // kind change, the switch off, each removed) writes them without, and
      // the caller deletes their keys. Ids and names only, never a value.
      secrets: savedNamed.length > 0 ? savedNamed : undefined,
      webView: webViewEnabled ? { enabled: true, url: webViewUrl.trim() } : undefined,
      broadcast: broadcastOn ? true : undefined,
    }
    const own = secretOn && typedSecret ? secretValue : undefined
    if (Object.keys(namedValues).length > 0) onConfirm(record, own, namedValues)
    else onConfirm(record, own)
  }

  // The preview draws the REAL chip (D12): the same component the bar uses,
  // fed a draft record, so the first time you see your icon is not after Create.
  const pageNormalised = kind === 'page' ? normaliseBrowserInput(pageUrl) : null
  const draft: CustomCommand = {
    id: initial?.id ?? '__preview',
    label: label.trim() || 'Button',
    prompt,
    ...storedShowsIn(showsIn, configId, ticked),
    color,
    icon,
    target,
    place,
    kind,
    pageUrl: pageNormalised?.ok ? pageNormalised.url : undefined,
    defaultArgs: defaultArgs.length ? defaultArgs : undefined,
    hasSecretArg: secretOn || undefined,
    secrets: savedNamed.length > 0 ? savedNamed : undefined,
    webView: webViewEnabled && webViewUrl.trim() ? { enabled: true, url: webViewUrl.trim() } : undefined,
    pinned: initial?.pinned,
    sectionId,
    broadcast: broadcastOn || undefined,
  }

  // A save that widens where the secrets ride says so beside Shows in (the
  // third consent point, beside the scope card and the section-band card):
  // an edit only, read off the stored record by the show rule main reads.
  const reach = widenedSecretReach(initial, draft)
  const configLabel = (id: string): string => configs.find((c) => c.id === id)?.label ?? (id === configId ? configName : undefined) ?? id
  const reachHover = reach === null ? undefined : reach.every ? secretsRideWords(draft).trim() : `Also ${reach.configIds.map(configLabel).join(', ')}`

  // The line the button types, by the bar's own rule (previewLine), drawn
  // only where it is not the field as written: arguments joined, a secret's
  // reference in its token's place, a page's address as it opens. It ends
  // in where it runs.
  const typedLine = kind === 'page'
    ? (pageNormalised?.ok ? pageNormalised.url : '')
    : previewLine(prompt, defaultArgs, anySecretOn ? (name) => (name === null ? (secretOn ? shownSecretRef(initial?.id, isWin) : null) : namedRefs.get(name) ?? null) : undefined)
  const lineShown = typedLine && typedLine !== (kind === 'page' ? pageUrl : prompt).trim() ? typedLine : null
  // The word follows the row ticked: This terminal for a terminal-only tab's
  // own terminal, on a far tab too (tabPlaceWord says the machine there, as a
  // chip's hover does, which is also the machine's partner row's word).
  const lineAt = kind === 'page'
    ? BROWSER_PANE
    : kind === 'shell' && where === null
      ? PLACE_WORDS.unknown
      : kind === 'shell' && where === 'terminal'
        ? PLACE_WORDS.thisTerminal
        : tabPlaceWord(draft, caps, kind)

  // The More line names what More holds beyond the defaults while it is
  // closed, so nothing set is hidden behind it.
  const held = moreHolds({
    section: !!sectionId,
    args: kind !== 'page' && defaultArgs.length > 0,
    secret: anySecretOn,
    sendToAll: broadcastOn,
    pageWatch: kind !== 'page' && webViewEnabled,
  })

  // ---- the upgrade review line (D13) ----------------------------------------
  const pendingReasons = (initial?.needsReview ?? []).filter((r) => !fixedReasons.includes(r))
  const showReview = isEdit && !reviewDismissed && pendingReasons.length > 0
  // What the one-click fix WOULD move (null = nothing movable, button withheld).
  const secretMove = planSecretMove(defaultArgs)
  const markFixed = (r: CommandReviewReason) => setFixedReasons((f) => (f.includes(r) ? f : [...f, r]))
  /** One click: the value leaves the argument for the keychain and `{secret}`
   *  takes its place in the line (planSecretMove decides which). Saving writes both. */
  const makeArgSecret = () => {
    if (!secretMove) return
    setDefaultArgs(secretMove.args)
    setHasSecret(true)
    setSecretValue(secretMove.value)
    setMovedValue(secretMove.value)
    markFixed('secret-like-arg')
  }
  /** The first {secret:NAME} of the text that no listed secret has yet. */
  const freeTokenName = (): string | undefined => {
    const taken = new Set(named.map((s) => s.name))
    return [...textTokens].find((n): n is string => typeof n === 'string' && SECRET_NAME_PATTERN.test(n) && !taken.has(n))
  }
  /** Add: a named secret, its id from the app's generator (checked against
   *  the id rule before use), named after the first token of the text no
   *  secret has yet (no name when every one has). Whether it was listed. */
  const addNamed = (name: string = freeTokenName() ?? ''): boolean => {
    if (!secretAllowed || liveNamed.length >= NAMED_SECRETS_MAX) return false
    const id = generateId()
    if (!commandSecretEnvName(id) || id === initial?.id) return false
    setNamed([...named, { id, name, value: '', stored: false }])
    return true
  }
  /** A {secret} in the text that no secret fills: the unnamed secret is off
   *  (named ones may be listed). It is not counted until it is filled (the
   *  line shows it as written, and a press would type it so), and the
   *  Secret row says No secret; Add offers the unnamed secret for it first,
   *  keeping every named one: the switch, whose off drops them all, is never
   *  the only way to it. */
  const ownTokenFree = secretAllowed && !secretOn && holdsToken
  /** Add: the unnamed secret for a {secret} no secret fills; else a named
   *  secret, as before. The cap of 8 is the named ones'. */
  const addSecret = () => {
    if (ownTokenFree) { setHasSecret(true); return }
    addNamed()
  }
  const changeNamed = (id: string, change: { name?: string; value?: string }) =>
    setNamed((list) => list.map((s) => (s.id === id ? { ...s, ...change } : s)))
  const removeNamed = (id: string) => setNamed((list) => list.filter((s) => s.id !== id))
  /** The switch. On: a text that holds a {secret:NAME} and no {secret}
   *  starts on that named secret, named after its token, with no unnamed
   *  row to remove first; any other text turns the unnamed secret on, as it
   *  always has. Off drops every secret of the button. */
  const switchSecrets = (on: boolean) => {
    if (!on) { setHasSecret(false); setNamed([]); return }
    const free = textTokens.has(null) ? undefined : freeTokenName()
    if (free !== undefined && addNamed(free)) return
    setHasSecret(true)
  }

  const dismissReview = () => {
    if (initial) store.clearReview?.(initial.id)
    setReviewDismissed(true)
  }

  // Escape closes wherever focus is -- a one-click fix in the review line
  // unmounts the button that had focus, and a dialog that only listens on
  // itself goes deaf the moment focus falls to the body (VM proof 2026-08-22).
  // An open in-place control closes first.
  const escapeRef = React.useRef<() => void>(() => {})
  escapeRef.current = () => {
    if (showNewSection) { setShowNewSection(false); setNewSectionName('') }
    else if (argOpen) { setArgOpen(false); setArgInput('') }
    else if (iconOpen) setIconOpen(false)
    else onCancel()
  }
  // Only while it can be seen (TabOnScreen): left open behind another tab it
  // hears no Escape, so the half-made button is not thrown away unseen.
  const onScreen = useSurfaceOnScreen()
  React.useEffect(() => {
    if (!onScreen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); escapeRef.current() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onScreen])

  const onKindKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const open = KINDS.filter((k) => k !== 'prompt' || caps.agent)
    const at = Math.max(0, open.indexOf(kind))
    const next = open[(at + (e.key === 'ArrowRight' ? 1 : open.length - 1)) % open.length]
    pickKind(next)
    e.currentTarget.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus()
  }

  const choices: Array<NdChoice<WhereKey>> = rows.map((r) => ({
    key: r.key,
    name: r.name,
    sub: r.note ?? '',
    folded: r.folded,
    subUxId: r.note ? 'cb-where-session-machine-note' : undefined,
    testId: `command-where-${r.key}`,
    uxId: r.key === 'agent' ? 'cb-where-agent' : r.key === 'terminal' ? 'cb-where-this-terminal' : r.key === 'here' ? 'cb-where-this-computer' : 'cb-where-session-machine',
    // Each place ends in the sidebar card's own connection mark, as the
    // Partner menu's rows do: this computer's, or the machine's.
    mark: r.mark === 'here' ? <PlaceMark conn="local" /> : r.mark === 'machine' ? <PlaceMark conn={machineConn} /> : undefined,
  }))

  const typing = kind !== 'page'
  // Secret is drawn for every kind (2.1.3-beta.38): off on a Prompt and a
  // Page, which type nothing a shell expands.
  const secretWhy = kind !== 'shell' ? SECRET_WORDS.commandOnly : !secretAllowed ? PLACE_WORDS.secretHereOnly : null
  const swatches = swatchesFor(initial?.color)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="command-dialog">
      <div
        className="nd-dlg cb-dlg border flex flex-col"
        style={{ background: 'var(--surface-raised)', borderColor: 'var(--border-subtle)' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-ux-id="cb-dialog"
      >
        <NdTitle
          id={titleId}
          title={isEdit ? 'Edit button' : 'New button'}
          testId="command-dialog-title"
          uxId="cb-dialog-title"
          where={(
            <span className="cb-preview-at" data-testid="command-preview" aria-live="polite">
              <CommandChip cmd={draft} caps={caps} onClick={noop} onContextMenu={noop} tabIndex={-1} preview={{ className: 'cb-preview', uxId: 'cb-dialog-preview', emptyLabel: !label.trim() }} />
            </span>
          )}
        />

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
          <div className="cb-form">
            {/* The upgrade review (D13): one short line, its reasons in words
                (each says itself in full on a rest of the pointer), a fix where
                one click makes it, and Keep. Saving clears it. */}
            {showReview && (
              <div className="cb-review" data-testid="command-review-banner" role="status">
                <span className="cb-review-n">Review</span>
                {pendingReasons.map((r) => (
                  <span key={r} className="cb-review-r" title={describeReviewReason(r)} data-testid={`command-review-reason-${r}`}>
                    {REVIEW_WORDS[r]}
                    {r === 'secret-like-arg' && kind === 'shell' && secretAllowed && secretMove && (
                      <button type="button" onClick={makeArgSecret} className="cb-pick" title={defaultArgs[secretMove.index]} data-testid="command-review-fix-secret">Make secret</button>
                    )}
                    {r === 'prompt-inert-on-shell-configs' && configId && scope === 'global' && (
                      <button type="button" onClick={() => { changeShowsIn('config'); markFixed('prompt-inert-on-shell-configs') }} className="cb-pick" data-testid="command-review-fix-session">{SHOWS_IN_WORDS.config}</button>
                    )}
                  </span>
                ))}
                <button type="button" onClick={dismissReview} className="cb-pick cb-review-keep" data-testid="command-review-dismiss">Keep</button>
              </div>
            )}

            <div className="cb-kind" role="radiogroup" aria-label="What it does" data-kind={kind} onKeyDown={onKindKey} data-testid="command-field-kind" data-ux-id="cb-dialog-kind">
              {KINDS.map((k) => {
                const off = k === 'prompt' && !caps.agent
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    aria-disabled={off || undefined}
                    disabled={off}
                    tabIndex={kind === k ? 0 : -1}
                    title={off ? 'No agent' : undefined}
                    className="cb-seg focus-ring"
                    onClick={() => pickKind(k)}
                    data-kind={k}
                    data-testid={`command-kind-${k}`}
                    data-ux-id={`cb-dialog-kind-${k === 'shell' ? 'command' : k}`}
                  >
                    <CommandIcon icon={KIND_FACE[k].seg} color="currentColor" label={KIND_FACE[k].word} size={12} />
                    <span>{KIND_FACE[k].word}</span>
                  </button>
                )
              })}
            </div>

            {storedAny && kind !== 'shell' && (
              <p className="cb-why-line" data-testid="command-secret-dropped">Saving drops secret</p>
            )}

            <label className="cb-field" data-ux-id="cb-dialog-label-field">
              <span className="cb-lab">Label</span>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="cb-input"
                maxLength={20}
                autoFocus
                spellCheck={false}
                autoComplete="off"
                data-testid="command-label"
                data-ux-id="cb-dialog-label"
              />
            </label>

            {kind === 'page' ? (
              <label className="cb-field" data-ux-id="cb-dialog-page-field">
                <span className="cb-lab">{KIND_FACE.page.field}</span>
                <input
                  type="text"
                  value={pageUrl}
                  onChange={(e) => { setPageUrl(e.target.value); if (pageUrlError) setPageUrlError(null) }}
                  className="cb-input cb-input--mono"
                  placeholder={KIND_FACE.page.placeholder}
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={!!pageUrlError}
                  aria-describedby={pageUrlError ? `${ids}-page-error` : undefined}
                  data-testid="command-page-url"
                  data-ux-id="cb-dialog-page"
                />
                {pageUrlError && <span id={`${ids}-page-error`} className="cb-err" role="alert" data-testid="command-page-error">{pageUrlError}</span>}
              </label>
            ) : (
              <label className="cb-field" data-ux-id="cb-dialog-command-field">
                <span className="cb-lab" data-testid="command-text-name">{KIND_FACE[kind].field}</span>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className={`cb-input cb-text ${kind === 'shell' ? 'cb-input--mono' : ''}`}
                  rows={1}
                  placeholder={KIND_FACE[kind].placeholder}
                  spellCheck={kind === 'prompt'}
                  data-testid="command-text"
                  data-ux-id="cb-dialog-command"
                />
              </label>
            )}

            {lineShown && (
              <p className="cb-line" title={lineShown} data-testid="command-preview-line" data-ux-id="cb-dialog-line">
                <span className="cb-line-t" data-testid="command-preview-line-text">{lineShown}</span>
                <span className="cb-line-at" data-testid="command-preview-line-at">{lineAt}</span>
              </p>
            )}

            {whereIsDrawn(kind, rows, checked) && (
              <div className="cb-field" data-testid="command-field-runs" data-ux-id="cb-where">
                <span className="cb-lab">Where it runs</span>
                <NdChoices<WhereKey> label="Where it runs" choices={choices} value={(checked ?? '') as WhereKey} onPick={pickWhere} testId="command-runs-in" />
              </div>
            )}

            <button type="button" className="cb-more-line focus-ring" aria-expanded={moreOpen} aria-controls={moreId} onClick={() => setMoreOpen((o) => !o)} data-testid="command-more" data-ux-id="cb-dialog-more">
              <span className="cb-lab">More</span>
              <span className="cb-exp" aria-hidden="true"><svg viewBox="0 0 12 12" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg></span>
              {!moreOpen && held.length > 0 && (
                <span className="cb-holds" data-testid="command-more-holds" data-ux-id="cb-dialog-more-holds">
                  {held.map((name) => <span key={name}>{name}</span>)}
                </span>
              )}
            </button>
            <div className="cb-fold" id={moreId} data-open={moreOpen ? '' : undefined} data-testid="command-more-fold">
              <div>
                <div className="cb-tray" data-ux-id="cb-more-rows">
                  <MoreRow
                    name="Icon"
                    uxId="cb-more-icon"
                    testId="command-field-icon"
                    after={(
                      <div className="cb-inset" hidden={!iconOpen} data-testid="command-icon-picks">
                        <IconColourPicker icon={icon} color={color} label={label || 'Button'} onIcon={(k) => { setIcon(k); setFaceTouched(true) }} onColor={noop} compact showColours={false} />
                      </div>
                    )}
                  >
                    <button type="button" className="cb-pick" aria-label="Icon" aria-expanded={iconOpen} onClick={() => setIconOpen((o) => !o)} data-testid="command-icon-pick" data-ux-id="cb-more-icon-pick">
                      <CommandIcon icon={icon} color={color} label={label || 'Button'} size={11} />
                      <Caret />
                    </button>
                  </MoreRow>

                  <MoreRow name="Colour" uxId="cb-more-colour" testId="command-field-colour">
                    <span className="cb-dots" role="radiogroup" aria-label="Colour" data-testid="command-colours" data-ux-id="cb-more-colour-dots">
                      {swatches.map((c) => {
                        const on = c.toUpperCase() === color.toUpperCase()
                        const name = swatchName(c)
                        return (
                          <button
                            key={c}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            aria-label={name}
                            title={name}
                            className="cb-dot focus-ring"
                            style={{ ['--c' as string]: c }}
                            onClick={() => { setColor(c); setFaceTouched(true) }}
                            data-colour={c}
                            data-ux-id={`cb-more-colour-${name.toLowerCase().replace(/\s+/g, '-')}`}
                          />
                        )
                      })}
                    </span>
                  </MoreRow>

                  <MoreRow
                    name="Section"
                    uxId="cb-more-section"
                    testId="command-field-section"
                    after={showNewSection ? (
                      <div className="cb-mrow cb-mrow--in">
                        <input
                          type="text"
                          value={newSectionName}
                          onChange={(e) => setNewSectionName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleCreateSection() } }}
                          className="cb-input"
                          placeholder="Name"
                          autoFocus
                          aria-label="New section"
                          data-testid="command-new-section-name"
                        />
                        <button type="button" onClick={handleCreateSection} disabled={!newSectionName.trim()} className="cb-pick" data-testid="command-new-section-create">Create</button>
                      </div>
                    ) : undefined}
                  >
                    <span className="cb-select-at">
                      <select
                        value={showNewSection ? '__new__' : (sectionId || '')}
                        onChange={(e) => {
                          const val = e.target.value
                          if (val === '__new__') setShowNewSection(true)
                          else { setShowNewSection(false); setNewSectionName(''); setSectionId(val || undefined) }
                        }}
                        className="cb-pick cb-select"
                        aria-label="Section"
                        data-testid="command-section"
                        data-ux-id="cb-more-section-pick"
                      >
                        <option value="">None</option>
                        {visibleSections.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
                        {canMakeSection && <option value="__new__">New section…</option>}
                      </select>
                      <Caret />
                    </span>
                  </MoreRow>

                  {/* Shows in (2.1.3-beta.38): three halves do not fit beside
                      the name in the 440 px dialog, so the switch takes the
                      line under it; Selected configs opens the tick list of
                      the saved configs under the row. */}
                  <MoreRow
                    name="Shows in"
                    uxId="cb-more-shows-in"
                    testId="command-field-scope"
                    under={(
                      <span className="cb-sw2" role="radiogroup" aria-label="Shows in" data-v={showsIn === 'config' ? 'session' : showsIn} data-testid="command-scope">
                        <button type="button" role="radio" aria-checked={showsIn === 'global'} onClick={() => changeShowsIn('global')} data-testid="command-scope-global" data-ux-id="cb-more-shows-in-global">{SHOWS_IN_WORDS.global}</button>
                        <button type="button" role="radio" aria-checked={showsIn === 'config'} aria-disabled={!configId || undefined} disabled={!configId} onClick={() => changeShowsIn('config')} title={configId ? configName : 'No saved config'} data-testid="command-scope-config" data-ux-id="cb-more-shows-in-session">{SHOWS_IN_WORDS.config}</button>
                        <button type="button" role="radio" aria-checked={showsIn === 'selected'} aria-disabled={!canSelect || undefined} disabled={!canSelect} onClick={() => changeShowsIn('selected')} title={canSelect ? undefined : SHOWS_IN_STATES.needsTwo} data-testid="command-scope-selected" data-ux-id="cb-more-shows-in-selected">{SHOWS_IN_WORDS.selected}</button>
                      </span>
                    )}
                    after={showsIn === 'selected' ? (
                      <div className="cb-cfgs" role="group" aria-label={SHOWS_IN_WORDS.selected} data-testid="command-configs" data-ux-id="cb-more-shows-in-configs">
                        {configs.map((c) => (
                          <label key={c.id} className="cb-cfg" data-testid="command-config" data-config-id={c.id}>
                            <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => tickConfig(c.id, e.target.checked)} />
                            <span className="cb-cfg-n" title={c.label}>{c.label}</span>
                          </label>
                        ))}
                      </div>
                    ) : undefined}
                  >
                    {pickNeeded && <span className="cb-why" data-testid="command-configs-none" data-ux-id="cb-more-shows-in-pick">{SHOWS_IN_STATES.pickOne}</span>}
                    {reach && <span className="cb-why" title={reachHover} data-testid="command-scope-secret" data-ux-id="cb-more-shows-in-secret">{secretReachState(commandSecretIds(draft).length, reach)}</span>}
                  </MoreRow>

                  {typing && (
                    <MoreRow
                      name="Arguments"
                      uxId="cb-more-arguments"
                      testId="command-field-args"
                      after={argOpen ? (
                        <div className="cb-mrow cb-mrow--in">
                          <input
                            type="text"
                            value={argInput}
                            onChange={(e) => setArgInput(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddArg() } }}
                            className="cb-input cb-input--mono"
                            placeholder={kind === 'shell' ? '--watch' : '--verbose'}
                            autoFocus
                            aria-label="Argument"
                            data-testid="command-arg-input"
                          />
                          <button type="button" onClick={handleAddArg} disabled={!argInput.trim()} className="cb-pick" data-testid="command-arg-confirm">Add</button>
                        </div>
                      ) : undefined}
                    >
                      {defaultArgs.some((a) => /\s/.test(a)) && <span className="cb-why" data-testid="command-args-not-quoted" data-ux-id="cb-more-arguments-not-quoted">{MORE_WORDS.notQuoted}</span>}
                      {defaultArgs.length > 0 && <kbd className="cb-key" title={MORE_WORDS.forOneRun} data-testid="command-args-key" data-ux-id="cb-more-arguments-key">{MORE_WORDS.ctrlClick}</kbd>}
                      {defaultArgs.map((arg, idx) => (
                        <span key={`${idx}-${arg}`} className="cb-arg">
                          {arg}
                          <button type="button" onClick={() => handleRemoveArg(idx)} aria-label={`Remove argument ${arg}`}>
                            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><line x1="1" y1="1" x2="7" y2="7" /><line x1="7" y1="1" x2="1" y2="7" /></svg>
                          </button>
                        </span>
                      ))}
                      <button type="button" className="cb-pick" aria-expanded={argOpen} onClick={() => { setArgOpen((o) => !o); setArgInput('') }} data-testid="command-arg-add" data-ux-id="cb-more-arguments-add">
                        <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M6 2.5v7M2.5 6h7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
                        <span>Add</span>
                      </button>
                    </MoreRow>
                  )}

                  <MoreRow
                    name="Secret"
                    uxId="cb-more-secret"
                    testId="command-field-secret"
                    disabled={!secretAllowed && !anySecretOn}
                    after={anySecretOn ? (
                      <div className="cb-mrow cb-mrow--in cb-mrow--stack" data-testid="command-secret-list" data-ux-id="cb-more-secret-list">
                        {secretOn && (
                          <div className="cb-sec">
                            <span className="cb-sec-n">{COMMAND_SECRET_TOKEN}</span>
                            <input
                              type="password"
                              value={secretValue}
                              onChange={(e) => setSecretValue(e.target.value)}
                              className="cb-input cb-input--mono"
                              placeholder={storedSecret ? 'Stored' : `Value of ${COMMAND_SECRET_TOKEN}`}
                              autoComplete="off"
                              aria-label="Secret value"
                              aria-invalid={!!secretProblem}
                              data-testid="command-secret-value"
                            />
                            <button type="button" className="cb-sec-x" onClick={() => setHasSecret(false)} aria-label={`Remove ${COMMAND_SECRET_TOKEN}`} data-testid="command-secret-remove">{REMOVE_X}</button>
                          </div>
                        )}
                        {secretProblem && <span className="cb-err" role="alert" data-testid="command-secret-problem">{secretProblem}</span>}
                        {!placementProblem && tokenMissing && <span className="cb-why" data-testid="command-secret-token-missing">No {COMMAND_SECRET_TOKEN} token</span>}
                        {liveNamed.map((s) => {
                          const nameProblem = nameProblemOf(s.name)
                          const valueProblem = s.value.length > 0 ? secretValueProblem(s.value, isWin) : null
                          const token = SECRET_NAME_PATTERN.test(s.name) ? namedSecretToken(s.name) : null
                          return (
                            <div key={s.id} className="cb-sec-w" data-testid="command-secret-row" data-secret-id={s.id}>
                              <div className="cb-sec">
                                <input
                                  type="text"
                                  value={s.name}
                                  onChange={(e) => changeNamed(s.id, { name: e.target.value })}
                                  className="cb-input cb-input--mono cb-sec-name"
                                  placeholder="Name"
                                  maxLength={32}
                                  spellCheck={false}
                                  autoComplete="off"
                                  aria-label="Secret name"
                                  aria-invalid={!!nameProblem}
                                  data-testid="command-secret-name"
                                />
                                <input
                                  type="password"
                                  value={s.value}
                                  onChange={(e) => changeNamed(s.id, { value: e.target.value })}
                                  className="cb-input cb-input--mono"
                                  placeholder={s.stored ? 'Stored' : token ? `Value of ${token}` : 'Value'}
                                  autoComplete="off"
                                  aria-label={`Value of ${token ?? 'secret'}`}
                                  aria-invalid={!!valueProblem}
                                  data-testid="command-secret-named-value"
                                />
                                <button type="button" className="cb-sec-x" onClick={() => removeNamed(s.id)} aria-label={`Remove ${token ?? 'secret'}`} data-testid="command-secret-named-remove">{REMOVE_X}</button>
                              </div>
                              {nameProblem && <span className="cb-why" data-testid="command-secret-name-problem">{nameProblem}</span>}
                              {!nameProblem && token && !textTokens.has(s.name) && <span className="cb-why" data-testid="command-secret-named-token-missing">{SECRET_WORDS.noToken}</span>}
                              {valueProblem && <span className="cb-err" role="alert" data-testid="command-secret-named-problem">{valueProblem}</span>}
                              {!valueProblem && s.value.trim().length > 0 && <span className="cb-why" data-testid="command-secret-named-next">{SECRET_WORDS.nextShell}</span>}
                            </div>
                          )
                        })}
                        {placementProblem && <span className="cb-err" role="alert" data-testid="command-secret-placement-problem">{placementProblem}</span>}
                        <button type="button" className="cb-pick" disabled={!secretAllowed || (liveNamed.length >= NAMED_SECRETS_MAX && !ownTokenFree)} onClick={addSecret} data-testid="command-secret-add" data-ux-id="cb-more-secret-add">
                          <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M6 2.5v7M2.5 6h7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
                          <span>Add</span>
                        </button>
                      </div>
                    ) : undefined}
                  >
                    {secretWhy && <span className="cb-why" data-testid="command-secret-unavailable" data-ux-id="cb-more-secret-why">{secretWhy}</span>}
                    {ownTokenFree && <span className="cb-why" title={`${COMMAND_SECRET_TOKEN} is typed as written`} data-testid="command-secret-unfilled" data-ux-id="cb-more-secret-unfilled">{SECRET_WORDS.noSecret}</span>}
                    {secretOn && typedSecret && !secretProblem && <span className="cb-why" data-testid="command-secret-next" data-ux-id="cb-more-secret-next">{SECRET_WORDS.nextShell}</span>}
                    {anySecretOn && <span className="cb-why" data-testid="command-secret-shell" data-ux-id="cb-more-secret-shell">{isWin ? SECRET_WORDS.shellWin : SECRET_WORDS.shellElsewhere}</span>}
                    <Switch label="Secret" checked={anySecretOn} disabled={!secretAllowed && !anySecretOn} onChange={switchSecrets} testId="command-secret-toggle" uxId="cb-more-secret-switch" />
                  </MoreRow>

                  <MoreRow name="Send to all" uxId="cb-more-send-to-all" testId="command-field-broadcast" disabled={broadcastWhyNot !== null}>
                    {broadcastWhyNot && <span className="cb-why" title={broadcastWhyNot} data-testid="command-broadcast-hint" data-ux-id="cb-more-send-to-all-why">{BROADCAST_WHY[broadcastWhyNot]}</span>}
                    {broadcastOn && <kbd className="cb-key" data-testid="command-broadcast-key" data-ux-id="cb-more-send-to-all-key">{MORE_WORDS.shiftClick}</kbd>}
                    <Switch label={BROADCAST_OPTION_LABEL} checked={broadcastOn} disabled={broadcastWhyNot !== null} onChange={setBroadcast} testId="command-broadcast-toggle" uxId="cb-more-send-to-all-switch" />
                  </MoreRow>

                  {typing && (
                    <MoreRow
                      name="Page watch"
                      uxId="cb-more-page-watch"
                      testId="command-field-watch"
                      after={webViewEnabled ? (
                        <div className="cb-mrow cb-mrow--in cb-mrow--stack">
                          <input
                            type="url"
                            value={webViewUrl}
                            onChange={(e) => { setWebViewUrl(e.target.value); if (webViewUrlError) setWebViewUrlError(null) }}
                            className="cb-input cb-input--mono"
                            placeholder="http://localhost:3000"
                            aria-label="Page watch address"
                            aria-invalid={!!webViewUrlError}
                            data-testid="command-watch-url"
                          />
                          {webViewUrlError && <span className="cb-err" role="alert" data-testid="command-watch-error">{webViewUrlError}</span>}
                        </div>
                      ) : undefined}
                    >
                      <Switch label="Page watch" checked={webViewEnabled} onChange={setWebViewEnabled} testId="command-watch-toggle" uxId="cb-more-page-watch-switch" />
                    </MoreRow>
                  )}
                </div>
              </div>
            </div>
          </div>

          <NdFooter>
            <NdButton onClick={onCancel} testId="command-cancel" data-ux-id="cb-dialog-cancel">Cancel</NdButton>
            <NdButton go type="submit" disabled={!canSubmit} testId="command-submit" data-ux-id="cb-dialog-save">{isEdit ? 'Save' : 'Create'}</NdButton>
          </NdFooter>
        </form>
      </div>
    </div>
  )
}
