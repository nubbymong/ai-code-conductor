// Every field of a saved config and where the config editor sets it
// (2.1.3-beta.39). THE closed table: a Record over every leaf of
// TerminalConfig (its SSH block, its runtime, its terminal options and, by the
// harness's own member, each harness's options), so a field added to the type
// with no entry fails the typecheck, and tests/unit/renderer/config-editor-fields.test.tsx
// holds it again at run time. A field is set by one row of the editor (its ux
// id), or is carried: stored, round-tripped on every save and set by no row,
// with where it is written said beside it.
//
// The rows themselves, and which of them a harness draws on this computer and
// on a machine, are the second table (ROWS, rowsFor): the editor draws exactly
// the rows it says apply and no other. What a harness adds to the shared rows
// is its own member's (providers/core/config-form.ts), read here by the
// harness's id, so this file names no harness.
import type { TerminalConfig } from '../../stores/configStore'
import type { ProviderId, SshRuntime, TerminalOptions } from '../../../shared/types'
import { tryGetRendererProvider, type RowWhere } from '../../providers/core'
import { PROVIDER_IDS } from '../../../shared/providers'

/** The harness a tab stands for: a provider's, or the plain Terminal. */
export type Harness = ProviderId | 'terminal'
/** Where the config runs. */
export type Where = 'local' | 'machine'

/** The five groups under More. */
export type GroupId = 'permissions' | 'secrets' | 'startup' | 'session' | 'organise'
export const GROUP_IDS: readonly GroupId[] = ['permissions', 'secrets', 'startup', 'session', 'organise']
export const GROUP_NAMES: Readonly<Record<GroupId, string>> = {
  permissions: 'Permissions',
  secrets: 'Secrets',
  startup: 'Startup',
  session: 'Session behaviour',
  organise: 'Organise',
}

export type Place = { readonly row: string } | { readonly carried: string }
const at = (row: string): Place => ({ row })
const carried = (where: string): Place => ({ carried: where })

/** The key of a harness's options on the config (`<provider>Options`), as a type. */
export type OptionsKey = `${ProviderId}Options`
export const optionsKeyOf = (p: ProviderId): OptionsKey => `${p}Options`

type SshBlock = NonNullable<TerminalConfig['sshConfig']>

// A container is a row of the Machine tray (a pick names it: sshConfig.containerRef); its engine, mode, sudo and
// shell are its entry's under the machine. A Runtime a config stored before that move is carried as stored, but for
// its folder in the container, which Folder shows and sets (the start reads no other).
const STORED_RUNTIME = carried('a container saved before containers moved under machines: kept as stored; its entry under the machine holds these now')
const RUNTIME_PLACES: Record<keyof SshRuntime, Place> = {
  type: STORED_RUNTIME,
  engine: STORED_RUNTIME,
  container: STORED_RUNTIME,
  mode: STORED_RUNTIME,
  sudo: STORED_RUNTIME,
  containerDir: at('field-folder'),
  shell: STORED_RUNTIME,
}

const SSH_PLACES: Record<Exclude<keyof SshBlock, 'runtime'>, Place> = {
  host: at('field-machine'),
  port: at('field-machine'),
  username: at('field-machine'),
  remotePath: at('field-folder'),
  hasPassword: at('secret-ssh'),
  postCommand: at('startup-after-connecting'),
  hasSudoPassword: at('secret-sudo'),
  dockerContainer: carried('read by the sidebar and the screenshot copy; no screen sets it'),
  containerRef: at('field-machine'),
  remoteOs: carried('worked out from the machine added on the Machines page'),
  detachable: at('session-persistent'),
}

const TERMINAL_PLACES: Record<keyof TerminalOptions, Place> = {
  command: at('startup-command'),
  args: at('startup-arguments'),
  hasSecretArg: at('secret-arg'),
  elevated: at('permissions-elevated'),
  noCommandSecrets: carried('set by the transient install tab only'),
}

const TOP_PLACES: Record<Exclude<keyof TerminalConfig, 'sshConfig' | 'terminalOptions' | OptionsKey>, Place> = {
  id: carried('the config\'s own id, made when it is created'),
  label: at('field-name'),
  workingDirectory: at('field-folder'),
  color: carried('the colour key\'s hex shadow, written with it'),
  identityColorKey: at('field-colour'),
  legacyColor: carried('kept when a stored record was migrated'),
  sessionType: at('field-machine'),
  shellOnly: at('harness'),
  groupId: at('organise-group'),
  sectionId: at('organise-section'),
  partnerTerminalPath: carried('retired; round-trips'),
  partnerElevated: carried('retired; round-trips'),
  pinned: at('session-quick-start'),
  allowMultiSpawn: at('session-multi-spawn'),
  multiSpawnCount: at('session-copies'),
  machineName: at('field-machine'),
  profileId: carried('the account a start last ran on; the account row sets it in a later step'),
  githubIntegration: carried('the session\'s GitHub panel writes it'),
  provider: at('harness'),
  providerAccountId: at('field-account'),
  model: carried('migration leftover; read by the harness\'s own options'),
  legacyVersion: carried('migration leftover; ignored at launch'),
  agentIds: carried('migration leftover; no screen sets it'),
  effortLevel: carried('migration leftover; read by the harness\'s own options'),
  disableAutoMemory: carried('migration leftover; read by the harness\'s own options'),
}

/** The place a stored option field of a harness has, by its member's table. */
const placeOfOption = (where: string): Place => (where.startsWith('carried:') ? carried(where.slice('carried:'.length).trim()) : at(where))

/** Every field of the config, by its dotted path: `sshConfig.host`, `sshConfig.runtime.type`, `<provider>Options.model`. */
export function placeTable(): ReadonlyMap<string, Place> {
  const out = new Map<string, Place>()
  for (const [k, p] of Object.entries(TOP_PLACES)) out.set(k, p)
  for (const [k, p] of Object.entries(TERMINAL_PLACES)) out.set(`terminalOptions.${k}`, p)
  for (const [k, p] of Object.entries(SSH_PLACES)) out.set(`sshConfig.${k}`, p)
  for (const [k, p] of Object.entries(RUNTIME_PLACES)) out.set(`sshConfig.runtime.${k}`, p)
  for (const id of PROVIDER_IDS) {
    const form = tryGetRendererProvider(id)?.configForm
    if (!form) continue
    for (const [k, w] of Object.entries(form.optionPlaces)) out.set(`${optionsKeyOf(id)}.${k}`, placeOfOption(w))
  }
  return out
}

// ── The rows ────────────────────────────────────────────────────────────────

export interface RowSpec {
  /** The group it is drawn in; none for the top section. */
  group?: GroupId
  /** Where an agent tab (a harness with a member) draws it; absent: not unless its member says so. */
  agent?: RowWhere
  /** Where the Terminal tab draws it. */
  terminal?: RowWhere
}

/** The rows of the editor by their ux id (the approved mockup's), the shared answer for an agent tab and for Terminal. */
export const ROWS: Readonly<Record<string, RowSpec>> = {
  harness: { agent: 'both', terminal: 'both' },
  'field-name': { agent: 'both', terminal: 'both' },
  'field-colour': { agent: 'both', terminal: 'both' },
  'field-machine': { agent: 'both', terminal: 'both' },
  'field-folder': { agent: 'both', terminal: 'both' },
  'field-account': {},
  'account-confirm': {},
  'field-model': { agent: 'both' },
  'field-effort': { agent: 'both' },
  'permissions-mode': { group: 'permissions', agent: 'both' },
  'permissions-elevated': { group: 'permissions', terminal: 'local' },
  'secret-arg': { group: 'secrets', terminal: 'local' },
  'secret-ssh': { group: 'secrets', agent: 'machine', terminal: 'machine' },
  'secret-sudo': { group: 'secrets', agent: 'machine', terminal: 'machine' },
  'secret-machine': { group: 'secrets', agent: 'machine', terminal: 'machine' },
  'startup-arguments': { group: 'startup', agent: 'both', terminal: 'local' },
  'startup-after-connecting': { group: 'startup', agent: 'machine', terminal: 'machine' },
  'startup-command': { group: 'startup', terminal: 'local' },
  'session-persistent': { group: 'session', agent: 'machine', terminal: 'machine' },
  'session-multi-spawn': { group: 'session', agent: 'both', terminal: 'both' },
  'session-copies': { group: 'session', agent: 'both', terminal: 'both' },
  'session-logs': { group: 'session' },
  'session-auto-memory': { group: 'session' },
  'session-quick-start': { group: 'session', agent: 'both', terminal: 'both' },
  'organise-group': { group: 'organise', agent: 'both', terminal: 'both' },
  'organise-section': { group: 'organise', agent: 'both', terminal: 'both' },
}

const applies = (w: RowWhere | undefined, where: Where): boolean => w === 'both' || w === where

/** The rows a harness draws on this computer or on a machine: the shared answer, replaced for a row the harness's own member names. */
export function rowsFor(harness: Harness, where: Where): ReadonlySet<string> {
  const form = harness === 'terminal' ? undefined : tryGetRendererProvider(harness)?.configForm
  const out = new Set<string>()
  for (const [id, spec] of Object.entries(ROWS)) {
    const own = form?.rows[id]
    const w = own ?? (harness === 'terminal' ? spec.terminal : spec.agent)
    if (applies(w, where)) out.add(id)
  }
  return out
}

/** The group a row is drawn in, or null for a row of the top section. */
export const groupOf = (row: string): GroupId | null => ROWS[row]?.group ?? null

/** The groups a harness draws on this computer or on a machine: those with at least one row. */
export function groupsFor(harness: Harness, where: Where): GroupId[] {
  const rows = rowsFor(harness, where)
  return GROUP_IDS.filter((g) => [...rows].some((r) => groupOf(r) === g))
}

// ── The 42 fields of the editor before it was redrawn ──────────────────────

/** A field of the editor before it was redrawn (the keep-list), by its name
 *  and the row that now sets it. `each` is a field every harness has (counted
 *  once for each harness with an editor part); `account` one only a harness
 *  that takes an account has. Buttons, links and notes are not counted. Nothing
 *  is dropped. */
export interface FieldSpec {
  name: string
  /** The row that sets it; none for `entry`. */
  row: string | null
  each?: true
  account?: true
  /** A container's own setting: it is its entry's under the machine (the Machines page keeps it), and no row of this editor sets it. */
  entry?: true
}

export const FIELDS: readonly FieldSpec[] = [
  { name: 'Harness', row: 'harness' },
  { name: 'Name', row: 'field-name' },
  { name: 'Colour', row: 'field-colour' },
  { name: 'Connection kind', row: 'field-machine' },
  { name: 'Host', row: 'field-machine' },
  { name: 'Port', row: 'field-machine' },
  { name: 'User', row: 'field-machine' },
  { name: 'Machine name', row: 'field-machine' },
  { name: 'Working directory', row: 'field-folder' },
  { name: 'Remote directory', row: 'field-folder' },
  { name: 'Terminal elevated', row: 'permissions-elevated' },
  { name: 'SSH password', row: 'secret-ssh' },
  { name: 'SSH password save', row: 'secret-ssh' },
  { name: 'Sudo password', row: 'secret-sudo' },
  { name: 'Sudo password save', row: 'secret-sudo' },
  { name: 'Secret argument', row: 'secret-arg' },
  // The seven container fields of the old editor: choosing a container row is Runtime (a machine's own row is Host) and
  // names it; Folder is its folder inside; its engine, mode, shell and sudo are its entry's under the machine.
  { name: 'Runtime', row: 'field-machine' },
  { name: 'Engine', row: null, entry: true },
  { name: 'Container name', row: 'field-machine' },
  { name: 'Container mode', row: null, entry: true },
  { name: 'Container directory', row: 'field-folder' },
  { name: 'Container shell', row: null, entry: true },
  { name: 'Container needs sudo', row: null, entry: true },
  { name: 'After connecting, run', row: 'startup-after-connecting' },
  { name: 'First-run command', row: 'startup-command' },
  { name: 'Terminal arguments', row: 'startup-arguments' },
  { name: 'Allow Multi Spawn', row: 'session-multi-spawn' },
  { name: 'Group', row: 'organise-group' },
  { name: 'Section', row: 'organise-section' },
  { name: 'Model', row: 'field-model', each: true },
  { name: 'Effort', row: 'field-effort', each: true },
  { name: 'Permissions', row: 'permissions-mode', each: true },
  { name: 'Extra arguments', row: 'startup-arguments', each: true },
  { name: 'Index logs', row: 'session-logs', each: true },
  { name: 'Account on this computer', row: 'field-account', account: true },
  { name: 'Account on that machine', row: 'field-account', account: true },
  { name: 'Launch confirmation', row: 'account-confirm', account: true },
]

/** The values only another surface, or no screen, set before this editor, and the row each now has. */
export const NEW_ROWS: ReadonlyArray<{ name: string; row: string }> = [
  { name: 'Copies', row: 'session-copies' },
  { name: 'Auto memory', row: 'session-auto-memory' },
  { name: 'Quick Start', row: 'session-quick-start' },
]
