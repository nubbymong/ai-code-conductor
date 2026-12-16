// The config editor's draft (2.1.3-beta.39): everything the editor holds of
// the config being made or edited, and the pure rules over it: how a saved
// config opens (openDraft), what a pick changes (pickMachine, pickHarness,
// ...), what holds Save and under which row (problems), and what a save
// writes (toConfig). No store and no bridge: the editor passes in what it
// read (the registry, the added machines' systems, this computer's platform).
//
// Every rule here is the old session dialog's, carried as it was: the
// spread-preserve of stored fields, the credential drops, the effort clamp
// and the tri-state Multi Spawn. A container is the machine record's: a config
// names it under its machine and holds none of its settings (ADR-054). A
// harness is never named: its own options go through its descriptor's
// `configForm` member (providers/core/config-form.ts), looked up by id.
import type { TerminalConfig } from '../../stores/configStore'
import type { ProviderId, SshRuntime } from '../../../shared/types'
import type { ModelRegistry } from '../../../shared/model-registry'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../shared/providers'
import { getRendererProvider, tryGetRendererProvider, type FormValues } from '../../providers/core'
import { bucketLegacyColorToKey, resolveIdentityColor, type IdentityColorKey } from '../../../shared/identity-colors'
import { resolveAllowMultiSpawnOnSave, resolveMultiSpawnCount, MULTI_SPAWN_DEFAULT_COUNT } from '../../utils/multiSpawn'
import { secretValueProblem, secretPlacementProblem } from '../../../shared/command-secret'
import { parseDockerPostCommand } from '../../../shared/container-command'
import { readContainerRef, type ContainerEntryView } from '../../../shared/container-entries'
import { remoteFolderRefusal } from '../../../shared/remote-names'
import { REMOTE_ROUTE_REASONS } from '../../../shared/remote-machines'
import { configFolderRefusal, type MachineSystem } from '../../../shared/remote-os'
import type { Harness, Where } from './places'

export type { Harness, Where }

/**
 * The container a config runs in, as the draft holds it. `ref`: it names the
 * container under its machine (`sshConfig.containerRef`), the machine record's
 * model: the name and nothing else. `runtime`: a Runtime a config saved before
 * that move stores; only its folder inside the container is set here (Folder),
 * the rest is carried as stored until another row is picked. `unread`: a
 * `containerRef` that does not read as a name (the route says Runtime not
 * valid): carried exactly as stored until another row is picked.
 */
export type DraftContainer =
  | { kind: 'ref'; name: string }
  | { kind: 'runtime'; name: string }
  | { kind: 'unread'; name: string; stored: unknown }

/** The directory rule of a Runtime's folder in the container (shared/container-command.ts CONTAINER_DIR_RE). */
const CONTAINER_DIR_RE = /^[A-Za-z0-9_./~-]+$/

/** One machine a config can run on: what a pick writes. */
export interface MachineTarget {
  host: string
  port: number
  user: string
  /** The name the user gave the machine (its label). */
  name: string
}

export interface Draft {
  harness: Harness
  label: string
  colorKey: IdentityColorKey
  where: Where
  /** Folder on this computer. */
  folder: string
  /** Folder on the machine. */
  remotePath: string
  host: string
  port: number
  user: string
  machineName: string
  postCommand: string
  /** SSH Persistent: only an explicit false turns it off. */
  detachable: boolean
  /** The container the config runs in (a machine only), or none: the machine itself. */
  container: DraftContainer | null
  /** The folder inside the container of a Runtime a config stored: what Folder shows and sets while that Runtime is the container. */
  containerDir: string
  /** Each harness's own option values, by provider id. */
  values: Record<string, FormValues>
  termCommand: string
  termArgs: string
  termElevated: boolean
  secretArg: string
  storedSecret: boolean
  sshPassword: string
  savePassword: boolean
  storedPassword: boolean
  sudoPassword: string
  saveSudo: boolean
  storedSudo: boolean
  /** The account picked on this computer; null = not touched. */
  accountPick: string | null
  /** The account picked on the machine; null = not touched. */
  machineAccountPick: string | null
  /** The account the per-launch confirmation was ticked for. */
  ackFor: string | null
  multi: boolean
  /** The remembered copy count; undefined = never set. */
  copies: number | undefined
  pinned: boolean
  groupId: string | undefined
  sectionId: string | undefined
  /** The first harness is switched off when the editor opened (a Terminal config cannot choose Persistent then). */
  firstHarnessOff: boolean
  /** The config opened as a Terminal config on a machine that was already Persistent: it may keep that and leave it. */
  persistStored: boolean
  /** The machine the config was saved on (host, port, user), null for a new config or one on this computer: what its stored passwords belong to. */
  was: { host: string; port: number; user: string } | null
}

/** What opening a draft reads from outside. */
export interface OpenInput {
  registry: ModelRegistry
  /** The harness a new config starts on: the one asked for up front (the guided first config) while it can be chosen, else the first that can. */
  firstChoosable: Harness
  /** Settings' Default Working Directory: where a new config's Folder starts. */
  defaultFolder?: string
  /** The first harness is switched off (the Session behaviour group's Persistent rule). */
  firstHarnessOff?: boolean
}

/** The harness a saved config is: the Terminal tab is the stored shell-only shape. */
export const harnessOfConfig = (c: Partial<TerminalConfig>): Harness => (c.shellOnly ? 'terminal' : (c.provider ?? DEFAULT_PROVIDER_ID))

const providerOf = (h: Harness): ProviderId => (h === 'terminal' ? DEFAULT_PROVIDER_ID : h)

/** The container a saved SSH block names, read as the route reads it: a name exactly as written, else the stored value as it is. */
function openContainer(ssh: TerminalConfig['sshConfig']): DraftContainer | null {
  const ref: unknown = ssh?.containerRef
  if (ref !== undefined) {
    const name = readContainerRef(ref)
    return name !== null ? { kind: 'ref', name } : { kind: 'unread', name: typeof ref === 'string' ? ref : '', stored: ref }
  }
  const rt = ssh?.runtime
  return rt?.type === 'container' ? { kind: 'runtime', name: rt.container ?? '' } : null
}

export function openDraft(initial: Partial<TerminalConfig> | undefined, o: OpenInput): Draft {
  const ssh = initial?.sshConfig
  const rt = ssh?.runtime
  const values: Record<string, FormValues> = {}
  for (const id of PROVIDER_IDS) {
    const form = tryGetRendererProvider(id)?.configForm
    if (form) values[id] = form.read(initial, o.registry)
  }
  return {
    harness: initial ? harnessOfConfig(initial) : o.firstChoosable,
    label: initial?.label ?? '',
    colorKey: (initial?.identityColorKey as IdentityColorKey | undefined) ?? bucketLegacyColorToKey(initial?.color ?? ''),
    where: initial ? (initial.sessionType === 'ssh' ? 'machine' : 'local') : 'local',
    // A new config's Folder starts on Settings' default; an edit keeps its own, blank or not.
    folder: initial ? initial.workingDirectory ?? '' : o.defaultFolder ?? '',
    remotePath: ssh?.remotePath ?? '~',
    host: ssh?.host ?? '',
    port: ssh?.port ?? 22,
    user: ssh?.username ?? '',
    machineName: initial?.machineName ?? '',
    postCommand: ssh?.postCommand ?? '',
    detachable: ssh?.detachable !== false,
    container: openContainer(ssh),
    containerDir: rt?.containerDir ?? '',
    values,
    termCommand: initial?.terminalOptions?.command ?? '',
    termArgs: initial?.terminalOptions?.args ?? '',
    termElevated: initial?.terminalOptions?.elevated ?? false,
    secretArg: '',
    storedSecret: initial?.terminalOptions?.hasSecretArg ?? false,
    sshPassword: '',
    savePassword: true,
    storedPassword: ssh?.hasPassword ?? false,
    sudoPassword: '',
    saveSudo: true,
    storedSudo: ssh?.hasSudoPassword ?? false,
    accountPick: null,
    machineAccountPick: null,
    ackFor: null,
    multi: initial?.allowMultiSpawn === true,
    copies: initial?.multiSpawnCount,
    pinned: initial?.pinned === true,
    groupId: initial?.groupId,
    sectionId: initial?.sectionId,
    firstHarnessOff: o.firstHarnessOff === true,
    persistStored: !!initial && initial.shellOnly === true && initial.sessionType === 'ssh' && ssh?.detachable !== false,
    was: initial?.sessionType === 'ssh' && ssh ? { host: (ssh.host ?? '').trim(), port: ssh.port, user: (ssh.username ?? '').trim() } : null,
  }
}

/** A stored secret belongs to the machine it was typed for: a changed host, port or user does not carry it (rule 5.7). */
export function endpointChanged(d: Draft): boolean {
  return d.where === 'machine' && !!d.was && (d.was.host !== d.host.trim() || d.was.port !== d.port || d.was.user !== (d.user.trim() || 'root'))
}

/** The stored SSH and sudo passwords this save keeps: the row and the Secrets line say Saved only for these. */
export const keepsPassword = (d: Draft): boolean => d.storedPassword && !endpointChanged(d)
export const keepsSudo = (d: Draft): boolean => d.storedSudo && !endpointChanged(d)

/**
 * Persistent as the Session behaviour switch shows and a save writes it. A
 * Terminal config on a machine cannot choose it while the first harness is off
 * (SSH Persistent keeps a remote Claude Code session running): it opens off and
 * held; one that already had it keeps it and may leave it, and once left it
 * cannot be chosen again.
 */
export function persistent(d: Draft): { on: boolean; held: boolean; blocked: boolean } {
  const blocked = d.harness === 'terminal' && d.firstHarnessOff
  return { on: blocked && !d.persistStored ? false : d.detachable, held: blocked && (!d.persistStored || !d.detachable), blocked }
}

/** The values of the harness the draft is on, or none for Terminal. */
export const valuesOf = (d: Draft): FormValues | undefined => (d.harness === 'terminal' ? undefined : d.values[d.harness])

/** A change to the harness's values, by the harness's own clamp: a model its effort cannot run drops the effort. */
export function setValues(d: Draft, registry: ModelRegistry, patch: Partial<FormValues>): Draft {
  if (d.harness === 'terminal') return d
  const form = getRendererProvider(d.harness).configForm
  const cur = d.values[d.harness]
  if (!form || !cur) return d
  const next = { ...cur, ...patch }
  if (!form.effortRuns(registry, next.model, next.effort)) next.effort = ''
  return { ...d, values: { ...d.values, [d.harness]: next } }
}

/** A pick of the machine: its address goes to the SSH block, and no container comes along (a container is a machine's own). A new config takes the machine's name too; an edit keeps its stored one while it stays on the same machine. */
export function pickMachine(d: Draft, m: MachineTarget, isNew: boolean, initial?: Partial<TerminalConfig>): Draft {
  const was = initial?.sshConfig
  const same = !!was && was.host === m.host && was.port === m.port && (was.username || 'root') === m.user
  return {
    ...d,
    where: 'machine',
    host: m.host,
    port: m.port,
    user: m.user,
    machineName: isNew || !same ? m.name : (initial?.machineName ?? d.machineName),
    container: null,
    accountPick: null,
    machineAccountPick: null,
  }
}

/** A pick of this computer. */
export const pickLocal = (d: Draft): Draft => ({ ...d, where: 'local', container: null, accountPick: null, machineAccountPick: null })

/**
 * A pick of a container under the machine: the config names it and holds nothing of its own. The row it
 * already shows is no change: a Runtime stored before the move stays as stored. A Runtime that is replaced
 * hands its folder in the container to Folder (which showed it), so the named container starts where it did.
 */
export function pickContainer(d: Draft, name: string): Draft {
  const was = d.container
  if (was && was.kind !== 'unread' && was.name === name) return d
  return { ...d, container: { kind: 'ref', name }, remotePath: was?.kind === 'runtime' ? d.containerDir.trim() || '~' : d.remotePath, containerDir: '' }
}

/** The value Folder shows: this computer's folder, the machine's, or the folder inside the container a stored Runtime names. */
export const folderValue = (d: Draft): string => (d.where === 'local' ? d.folder : d.container?.kind === 'runtime' ? d.containerDir : d.remotePath)

/** A change of Folder, written where the draft keeps that folder. */
export const withFolder = (d: Draft, v: string): Draft => (d.where === 'local' ? { ...d, folder: v } : d.container?.kind === 'runtime' ? { ...d, containerDir: v } : { ...d, remotePath: v })

/** The entry the machine keeps for the container the draft names (its name exactly as written), or none. */
export function entryNamed(machine: { containers?: readonly ContainerEntryView[] } | undefined, d: Pick<Draft, 'container'>): ContainerEntryView | undefined {
  const c = d.container
  return c && c.kind !== 'unread' && c.name ? machine?.containers?.find((e) => e.name === c.name) : undefined
}

/**
 * Whether the container the draft names needs sudo: its entry says (the machine's record is what a start
 * reads); a Runtime stored before the move with no entry for it says it itself. With no entry to read for a
 * name the machine keeps nothing for, or on a machine the editor has not read (not added, still loading), it
 * cannot tell: what is saved stays, and is never asked for. The saved sudo password is the config's own, kept
 * under its own key, and only while this or an After connecting command wants it.
 */
export function containerNeedsSudo(d: Draft, entry: Pick<ContainerEntryView, 'sudo'> | undefined, stored: SshRuntime | undefined, machineRead: boolean): boolean {
  const c = d.container
  if (!c) return false
  if (entry) return entry.sudo
  if (c.kind === 'runtime' && stored?.sudo === true) return true
  return (c.kind !== 'runtime' || !machineRead) && keepsSudo(d)
}

/** A docker exec line in After connecting, for a container the machine keeps: Convert turns it into a pick of that container. */
export function convertOffer(d: Draft, keeps: (name: string) => boolean): SshRuntime | null {
  if (d.container) return null
  const parsed = parseDockerPostCommand(d.postCommand)
  return parsed?.container && keeps(parsed.container) ? parsed : null
}

/** Convert: the config names the container, its folder is the line's -w folder (the container's home without one: the machine's folder was never the container's), and the line goes. */
export function convertNow(d: Draft, keeps: (name: string) => boolean): Draft {
  const parsed = convertOffer(d, keeps)
  if (!parsed?.container) return d
  return { ...d, container: { kind: 'ref', name: parsed.container }, remotePath: parsed.containerDir ?? '~', postCommand: '' }
}

// ── What holds Save ────────────────────────────────────────────────────────

/** A state under a row: one to four words, and the rule's whole sentence for the hover. */
export interface Problem {
  /** The row it stands under (its ux id). */
  row: string
  word: string
  title?: string
  /** A value not given yet (not a refusal): said only once the user has started. */
  missing?: true
  /** The tone the state is said in, wherever it is said (its row, its group's line, the More line): a refusal of a value that is unsafe or unknown asks for danger; a missing value is always the warning tone. */
  tone?: 'warn' | 'danger'
}

export interface RulesCtx {
  registry: ModelRegistry
  isEdit: boolean
  initial?: Partial<TerminalConfig>
  /** This computer's platform (process.platform's words). */
  platform: string | undefined
  /** The added machines' systems, or null while they are not read. */
  systems: readonly MachineSystem[] | null
  /** What the account row holds Save for (a harness's own new-config checks), or null. */
  account: Problem | null
}

const looksAbsolute = (raw: string, platform: string | undefined): boolean => {
  const p = raw.trim()
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) return true
  if (platform === 'win32') return /^([a-zA-Z]:[\\/]|\\\\|\/\/)/.test(p)
  return p.startsWith('/')
}

/** The ssh block's fields as the folder and arguments rules read them. */
const sshFields = (d: Draft, initial: Partial<TerminalConfig> | undefined) => ({
  remoteOs: initial?.sshConfig?.remoteOs,
  username: d.user.trim() || 'root',
  host: d.host.trim(),
  port: d.port,
})

/** The kind of machine the arguments are read on (the harness's own rule). */
export function hostOf(d: Draft, c: Pick<RulesCtx, 'initial' | 'platform' | 'systems'>): unknown {
  if (d.harness === 'terminal') return undefined
  const form = getRendererProvider(d.harness).configForm
  if (!form) return undefined
  return form.launchHost({
    ssh: d.where === 'machine' ? sshFields(d, c.initial) : null,
    platform: d.where === 'local' ? c.platform : undefined,
    systems: c.systems,
  })
}

/** The refusal of the harness's extra arguments, or null. */
export function argsProblem(d: Draft, c: Pick<RulesCtx, 'initial' | 'platform' | 'systems'>): string | null {
  const v = valuesOf(d)
  if (!v || !v.extraArgs.trim() || d.harness === 'terminal') return null
  return getRendererProvider(d.harness).configForm?.extraArgsProblem(v.extraArgs.trim(), hostOf(d, c)) ?? null
}

/**
 * A command of its own beside a container runs on the machine first, then in the container, on the path a stored
 * Runtime takes. A container named under its machine has no such step yet: its command would run inside the
 * container instead, a move of the command with no word. Until the step exists (the route's own
 * `containerPostCommand` hold is the sign, and goes with it) the editor does not write that move.
 * The coupling is deliberate and has one rule for whoever removes that reason: first make the route run a
 * `containerRef` config's command on the machine before the container step; this hold lifts with the reason
 * and would otherwise let a command run inside the container with no word.
 */
const COMMAND_FIRST_MISSING = 'containerPostCommand' in REMOTE_ROUTE_REASONS
const CONTAINER_COMMAND_HELD: Problem = {
  row: 'startup-after-connecting',
  word: 'Not with a container',
  title: 'This command would run inside the container, not on the machine first. Remove the command, or pick the machine itself.',
  tone: 'warn',
}

/** The move is the user's: the container or the command is not the one the config was saved with (a config saved as it is stays savable). */
const commandOrContainerChanged = (d: Draft, initial: Partial<TerminalConfig> | undefined): boolean =>
  initial?.sshConfig?.containerRef !== d.container?.name || (initial?.sshConfig?.postCommand ?? '').trim() !== d.postCommand.trim()

/** Every state that holds Save, Name first (the first field drawn), then in the order the old dialog said them: the first is the one Save's hover names. */
export function problems(d: Draft, c: RulesCtx): Problem[] {
  const out: Problem[] = []
  const local = d.where === 'local'
  if (!d.label.trim()) out.push({ row: 'field-name', word: 'Name needed', missing: true })
  if (d.harness === 'terminal' && local && d.secretArg) {
    const p = secretValueProblem(d.secretArg, c.platform === 'win32')
    if (p) out.push({ row: 'secret-arg', word: 'Secret refused', title: p, tone: 'danger' })
  }
  if (d.harness === 'terminal' && local) {
    const p = secretPlacementProblem(d.termCommand, { isCommandLine: true }) ?? secretPlacementProblem(d.termArgs)
    if (p) out.push({ row: 'startup-command', word: 'Secret misplaced', title: p, tone: 'danger' })
  }
  if (local && d.harness !== 'terminal' && !d.folder.trim()) out.push({ row: 'field-folder', word: 'Folder needed', missing: true })
  if (local && d.folder.trim() !== (c.initial?.workingDirectory ?? '').trim() && !looksAbsolute(d.folder, c.platform)) {
    out.push({ row: 'field-folder', word: 'Full path needed', title: 'A working directory must be a full path, such as C:\\projects\\app' })
  }
  if (!local && !d.host.trim()) out.push({ row: 'field-machine', word: 'Machine needed', tone: 'danger' })
  if (!local && d.container?.kind === 'runtime') {
    // A Runtime a config stored starts in its own folder in the container (Folder shows it); the machine's folder is not read.
    const dir = d.containerDir.trim()
    if (d.containerDir !== (c.initial?.sshConfig?.runtime?.containerDir ?? '') && dir && !CONTAINER_DIR_RE.test(dir)) {
      out.push({ row: 'field-folder', word: 'Folder refused', title: 'A container folder can only use letters, numbers and _ . / - ~' })
    }
  } else if (!local && d.remotePath.trim()) {
    // A container named under its machine starts in a folder inside the container, a Linux one on every machine.
    const inBox = d.container !== null
    const r = inBox ? remoteFolderRefusal(d.remotePath.trim(), false) : configFolderRefusal(d.remotePath.trim(), sshFields(d, c.initial), c.systems)
    if (r) out.push({ row: 'field-folder', word: !inBox && c.systems === null ? 'Checking' : 'Folder refused', title: r })
  }
  if (!local && d.container?.kind === 'ref' && d.postCommand.trim() && COMMAND_FIRST_MISSING && commandOrContainerChanged(d, c.initial)) out.push(CONTAINER_COMMAND_HELD)
  if (c.account) out.push(c.account)
  const ap = argsProblem(d, c)
  if (ap) out.push({ row: 'startup-arguments', word: 'Argument refused', title: ap, tone: 'danger' })
  return out
}

// ── What a save writes ─────────────────────────────────────────────────────

export interface SaveCtx extends RulesCtx {
  /** The account the row shows on this computer, and on the machine. */
  accountId: string
  machineAccountId: string
  /** The container the draft names needs sudo (containerNeedsSudo). */
  containerSudo: boolean
  /** The per-launch confirmation covers this launch. */
  ackAccountId: string | undefined
}

export interface SaveOut {
  config: Omit<TerminalConfig, 'id'>
  password: string | undefined
  sudoPassword: string | undefined
  argSecret: string | undefined
  /** The keychain entries to remove at a save of an existing config (a value not saved). */
  drop: { password: boolean; sudo: boolean; argSecret: boolean }
}

/** A config off a Terminal config on This computer keeps what the Terminal config held, but not the flag of a secret whose entry the same save deletes. */
function withoutSecretFlag(o: TerminalConfig['terminalOptions']): TerminalConfig['terminalOptions'] {
  if (!o) return o
  const { hasSecretArg: _flag, ...rest } = o
  return Object.values(rest).some((v) => v !== undefined) ? rest : undefined
}

/** The Runtime a config stored, carried exactly as stored; only its folder in the container is the editor's (Folder), and an emptied one is the container's home. */
function runtimeOut(stored: SshRuntime | undefined, dir: string): SshRuntime | undefined {
  if (!stored || dir === (stored.containerDir ?? '')) return stored
  const { containerDir: _was, ...rest } = stored
  return dir.trim() ? { ...rest, containerDir: dir.trim() } : rest
}

export function toConfig(d: Draft, c: SaveCtx): SaveOut {
  const initial = c.initial
  const isSsh = d.where === 'machine'
  const terminal = d.harness === 'terminal'
  const provider = providerOf(d.harness)

  const dir = isSsh ? (d.remotePath.trim() || '~') : d.folder.trim()

  // Terminal-only options, this computer only: over SSH the startup command is the post-connect one.
  const terminalLocal = terminal && !isSsh
  const secretSaved = terminalLocal && (d.secretArg.length > 0 || d.storedSecret)
  const terminalOptions = terminalLocal
    ? (d.termCommand.trim() || d.termArgs.trim() || secretSaved || d.termElevated
        ? {
            command: d.termCommand.trim() || undefined,
            args: d.termArgs.trim() || undefined,
            hasSecretArg: secretSaved || undefined,
            elevated: d.termElevated || undefined,
          }
        : undefined)
    : withoutSecretFlag(initial?.terminalOptions)

  // Each harness writes its own options; the one that is not the tab keeps (or drops) what it had.
  let options: Partial<TerminalConfig> = {}
  for (const id of PROVIDER_IDS) {
    const form = tryGetRendererProvider(id)?.configForm
    if (!form) continue
    const v = d.values[id]
    // The last clamp before a value is persisted: the load-time one may run before the registry hydrated.
    const clamped = v && !form.effortRuns(c.registry, v.model, v.effort) ? { ...v, effort: '' } : v
    options = { ...options, ...form.write(d.harness === id, clamped ?? form.read(undefined, c.registry), initial) }
  }

  // A stored secret is endpoint-specific: a changed host, port or user does not carry it.
  const prev = initial?.sshConfig
  const keepPw = keepsPassword(d)
  const keepSudo = keepsSudo(d)
  const passwordSaved = isSsh && d.savePassword && (d.sshPassword.length > 0 || keepPw)
  // Sudo is warranted by a container that needs it, or a prep command.
  const container = isSsh ? d.container : null
  const sudoWarranted = (container !== null && c.containerSudo) || d.postCommand.trim().length > 0
  const sudoSaved = isSsh && sudoWarranted && d.saveSudo && (d.sudoPassword.length > 0 || keepSudo)

  const form = tryGetRendererProvider(provider)?.configForm
  const hasAccount = !terminal && !!form?.hasAccount
  // An edit not re-pointed keeps what is stored; on a machine the account there.
  const providerAccountId = hasAccount
    ? (!isSsh
        ? (c.isEdit && d.accountPick === null ? initial?.providerAccountId : (c.accountId || undefined))
        : (c.machineAccountId || undefined))
    : undefined

  const config: Omit<TerminalConfig, 'id'> = {
    provider,
    label: d.label.trim(),
    workingDirectory: dir,
    identityColorKey: d.colorKey,
    // The hex shadow of the colour key is the dark theme's, as the old dialog wrote it (the key is what a screen reads).
    color: resolveIdentityColor(d.colorKey, 'dark'),
    sessionType: isSsh ? 'ssh' : 'local',
    shellOnly: terminal,
    terminalOptions,
    groupId: d.groupId,
    sectionId: d.groupId ? undefined : d.sectionId,
    sshConfig: isSsh ? {
      // The spread keeps what the editor does not set (dockerContainer, remoteOs).
      ...prev,
      host: d.host.trim(),
      port: d.port,
      username: d.user.trim() || 'root',
      remotePath: d.remotePath.trim() || '~',
      hasPassword: passwordSaved,
      postCommand: d.postCommand.trim() || undefined,
      hasSudoPassword: sudoSaved,
      // A container is named, or what a config stored is carried as stored (a name that does not read; a Runtime, whose folder Folder sets); no other row writes either.
      containerRef: container?.kind === 'ref' ? container.name : container?.kind === 'unread' ? (container.stored as string) : undefined,
      runtime: container?.kind === 'runtime' ? runtimeOut(prev?.runtime, d.containerDir) : undefined,
      // Only the opt-out is stored.
      detachable: persistent(d).on ? undefined : false,
    } : undefined,
    ...options,
    providerAccountId,
    // Tri-state: turning it off on a config that had it on stores an explicit false.
    allowMultiSpawn: resolveAllowMultiSpawnOnSave(d.multi, initial?.allowMultiSpawn),
    // The copy count: set here while Multi spawn is on and a count was chosen; else as stored.
    multiSpawnCount: d.multi && d.copies !== undefined ? resolveMultiSpawnCount(d.copies) : initial?.multiSpawnCount,
    machineName: isSsh && d.machineName.trim() ? d.machineName.trim() : undefined,
    // The account a start last ran on is the start's to set; carried.
    profileId: initial?.profileId,
    pinned: d.pinned ? true : undefined,
  }

  return {
    config,
    password: passwordSaved && d.sshPassword.length > 0 ? d.sshPassword : undefined,
    sudoPassword: sudoSaved && d.sudoPassword.length > 0 ? d.sudoPassword : undefined,
    argSecret: secretSaved && d.secretArg.length > 0 ? d.secretArg : undefined,
    drop: { password: !passwordSaved, sudo: !sudoSaved, argSecret: !secretSaved },
  }
}

/** The copies a Copies step shows: the stored count while one is set, else the default. */
export const copiesShown = (d: Draft): number => resolveMultiSpawnCount(d.copies ?? MULTI_SPAWN_DEFAULT_COUNT)
