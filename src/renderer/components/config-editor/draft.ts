// The config editor's draft (2.1.3-beta.39): everything the editor holds of
// the config being made or edited, and the pure rules over it: how a saved
// config opens (openDraft), what a pick changes (pickMachine, pickHarness,
// ...), what holds Save and under which row (problems), and what a save
// writes (toConfig). No store and no bridge: the editor passes in what it
// read (the registry, the added machines' systems, this computer's platform).
//
// Every rule here is the old session dialog's, carried as it was: the
// spread-preserve of stored fields, the credential drops, the effort clamp,
// the tri-state Multi Spawn and the container entry's save door. A harness is
// never named: the rows of its own options are its descriptor's `configForm`
// member (providers/core/config-form.ts), looked up by id.
import type { TerminalConfig } from '../../stores/configStore'
import type { ProviderId, SshRuntime } from '../../../shared/types'
import type { ModelRegistry } from '../../../shared/model-registry'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../shared/providers'
import { getRendererProvider, readFormValues, takesAccount, tryGetRendererProvider, writtenOptions, type FormValues } from '../../providers/core'
import { readOptions, writeOptions } from '../../../shared/providers/options'
import { bucketLegacyColorToKey, resolveIdentityColor, type IdentityColorKey } from '../../../shared/identity-colors'
import { resolveAllowMultiSpawnOnSave, resolveMultiSpawnCount, MULTI_SPAWN_DEFAULT_COUNT } from '../../utils/multiSpawn'
import { secretValueProblem, secretPlacementProblem } from '../../../shared/command-secret'
import { CONTAINER_NAME_MAX } from '../../../shared/container-entries'
import { parseDockerPostCommand } from '../../../shared/container-command'
import { configFolderRefusal, resolveRemoteOs, type MachineSystem } from '../../../shared/remote-os'
import { SSH_HOST_RE, usualPathUserNameProblem } from '../../../shared/remote-names'
import { mirrorRuntime, type EntryFound, type RuntimeForm } from './container-entry'
import type { Harness, Where } from './places'

export type { Harness, Where }

export interface DraftRuntime {
  type: 'host' | 'container'
  engine: 'docker' | 'podman'
  container: string
  mode: 'exec' | 'start'
  sudo: boolean
  dir: string
  shell: 'bash' | 'sh'
}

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
  runtime: DraftRuntime
  /** The runtime a Convert read from the config's own docker line. */
  converted: SshRuntime | null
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
  /** New conversation each time (utils/freshConversation.ts); a plain terminal has none. */
  alwaysNew: boolean
  multi: boolean
  /** The remembered copy count; undefined = never set. */
  copies: number | undefined
  pinned: boolean
  groupId: string | undefined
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
  /** 2.1.3-beta.44: the registry as the account a harness's new config starts on reads it; absent: `registry`. */
  registryOf?: (harness: ProviderId) => ModelRegistry
  /** The harness a new config starts on: the first that can be chosen. */
  firstChoosable: Harness
  /** Settings' Default Working Directory: where a new config's Folder starts. */
  defaultFolder?: string
  /** The first harness is switched off (the Session behaviour group's Persistent rule). */
  firstHarnessOff?: boolean
}

/** The harness a saved config is: the Terminal tab is the stored shell-only shape. */
export const harnessOfConfig = (c: Partial<TerminalConfig>): Harness => (c.shellOnly ? 'terminal' : (c.provider ?? DEFAULT_PROVIDER_ID))

const providerOf = (h: Harness): ProviderId => (h === 'terminal' ? DEFAULT_PROVIDER_ID : h)

export function openDraft(initial: Partial<TerminalConfig> | undefined, o: OpenInput): Draft {
  const ssh = initial?.sshConfig
  const rt = ssh?.runtime
  const values: Record<string, FormValues> = {}
  for (const id of PROVIDER_IDS) {
    const harness = tryGetRendererProvider(id)
    const configForm = harness?.configForm
    if (configForm) values[id] = readFormValues({ id, options: harness.options, configForm }, initial, o.registryOf?.(id) ?? o.registry)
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
    runtime: {
      type: rt?.type ?? 'host',
      engine: rt?.engine ?? 'docker',
      container: rt?.container ?? '',
      mode: rt?.mode ?? 'exec',
      sudo: rt?.sudo ?? false,
      dir: rt?.containerDir ?? '',
      shell: rt?.shell === 'sh' ? 'sh' : 'bash',
    },
    converted: null,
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
    alwaysNew: initial?.alwaysNewConversation === true,
    multi: initial?.allowMultiSpawn === true,
    copies: initial?.multiSpawnCount,
    pinned: initial?.pinned === true,
    groupId: initial?.groupId,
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

/** A pick of the machine: its address goes to the SSH block. A new config takes the machine's name too; an edit keeps its stored one while it stays on the same machine. */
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
    accountPick: null,
    machineAccountPick: null,
  }
}

/** A pick of this computer. */
export const pickLocal = (d: Draft): Draft => ({ ...d, where: 'local', accountPick: null, machineAccountPick: null })

/** The machine a saved config is on, as it was stored: its address as the editor reads it (what the own row draws and what an added machine is compared with). Null for a new config and for one on this computer. */
export function storedTarget(initial: Partial<TerminalConfig> | undefined): { host: string; port: number; user: string } | null {
  const ssh = initial?.sshConfig
  if (initial?.sessionType !== 'ssh' || !ssh?.host?.trim()) return null
  return { host: ssh.host.trim(), port: ssh.port ?? 22, user: ssh.username?.trim() || 'root' }
}

/**
 * A pick of the config's own saved machine (a target that is not an added one): host, port, user and machine name go
 * back to what openDraft read from the stored config, and the two account picks clear. Nothing else moves: a runtime
 * the entry of a machine picked on the way moved (Engine, Mode, Needs sudo, Shell) stays as that pick left it, and
 * shows in the container rows.
 */
export function pickStored(d: Draft, initial: Partial<TerminalConfig>): Draft {
  const ssh = initial.sshConfig
  return {
    ...d,
    where: 'machine',
    host: ssh?.host ?? '',
    port: ssh?.port ?? 22,
    user: ssh?.username ?? '',
    machineName: initial.machineName ?? '',
    accountPick: null,
    machineAccountPick: null,
  }
}

/** A pick of a container under the machine: the runtime fills from its entry. */
export function pickContainer(d: Draft, name: string, form: RuntimeForm): Draft {
  return { ...d, runtime: { ...d.runtime, type: 'container', container: name, engine: form.engine, mode: form.mode, sudo: form.sudo, shell: form.shell } }
}

/** The machine's own host, as a pick of "Runs on host". */
export const pickHost = (d: Draft): Draft => ({ ...d, runtime: { ...d.runtime, type: 'host' } })

/** Convert: a docker-shaped "after connecting" line becomes the structured runtime, and the line goes. */
export function convertOffer(d: Draft): SshRuntime | null {
  return d.runtime.type === 'host' ? parseDockerPostCommand(d.postCommand) : null
}

export function convertNow(d: Draft): Draft {
  const parsed = convertOffer(d)
  if (!parsed) return d
  return {
    ...d,
    converted: {
      type: 'container',
      engine: parsed.engine ?? 'docker',
      container: parsed.container ?? '',
      mode: parsed.mode ?? 'exec',
      ...(parsed.sudo ? { sudo: true } : {}),
      ...(parsed.containerDir ? { containerDir: parsed.containerDir } : {}),
      ...(parsed.shell === 'sh' ? { shell: 'sh' as const } : {}),
    },
    runtime: {
      type: 'container',
      engine: parsed.engine ?? 'docker',
      container: parsed.container ?? '',
      mode: parsed.mode ?? 'exec',
      sudo: Boolean(parsed.sudo),
      dir: parsed.containerDir ?? '',
      shell: parsed.shell === 'sh' ? 'sh' : 'bash',
    },
    postCommand: '',
  }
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
  // The host and user name, checked when you save (the start's rules, shared/remote-names.ts). An empty user name is `root`.
  if (!local && d.host.trim() && !SSH_HOST_RE.test(d.host.trim())) {
    out.push({ row: 'field-machine', word: 'Host refused', title: 'A host name cannot start with a dash or hold a space.', tone: 'danger' })
  }
  if (!local) {
    const windows = resolveRemoteOs(sshFields(d, c.initial), c.systems ?? []) === 'windows'
    const why = usualPathUserNameProblem(d.user.trim() || 'root', windows)
    if (why) out.push({ row: 'field-machine', word: 'User name refused', title: `The user name is refused: ${why}.`, tone: 'danger' })
  }
  if (!local && d.remotePath.trim()) {
    const r = configFolderRefusal(d.remotePath.trim(), sshFields(d, c.initial), c.systems)
    if (r) out.push({ row: 'field-folder', word: c.systems === null ? 'Checking' : 'Folder refused', title: r })
  }
  if (!local && d.runtime.type === 'container') {
    const name = d.runtime.container.trim()
    if (!name) out.push({ row: 'container-name', word: 'Name needed', missing: true })
    else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name)) out.push({ row: 'container-name', word: 'Name refused', title: 'A container name can only use letters, numbers and _ . -' })
    else if (name.length > CONTAINER_NAME_MAX) out.push({ row: 'container-name', word: 'Name too long', title: `A container name is ${CONTAINER_NAME_MAX} characters at most` })
    if (d.runtime.dir.trim() && !/^[A-Za-z0-9_./~-]+$/.test(d.runtime.dir.trim())) {
      out.push({ row: 'container-directory', word: 'Directory refused', title: 'A container directory can only use letters, numbers and _ . / - ~' })
    }
  }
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
  /** The entry the config's machine keeps for the container named, and the machine's id where there is none. */
  entry: EntryFound | null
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

export const runtimeFormOf = (d: Draft): RuntimeForm => ({ engine: d.runtime.engine, mode: d.runtime.mode, sudo: d.runtime.sudo, shell: d.runtime.shell })

/** The runtime a save writes for a container config whose machine keeps an entry for it: the config's own runtime with what the form changed of the entry's four applied; null where there is none. */
function keptRuntime(d: Draft, c: Pick<SaveCtx, 'initial' | 'entry'>): SshRuntime | null {
  const own = d.converted ?? c.initial?.sshConfig?.runtime
  return c.entry && own?.type === 'container' && own.container === d.runtime.container.trim()
    ? mirrorRuntime({ ...own, containerDir: d.runtime.dir.trim() || undefined }, c.entry, runtimeFormOf(d))
    : null
}

/**
 * Whether this save writes a sudo password: the one place that says it. Sudo is warranted by a container runtime that
 * needs it (the form's, or the config's own runtime that the entry's four did not move) or by a prep command; a typed or
 * stored password is then kept while the machine is the one it was given for. The Sudo password row says Saved only
 * where this is true, and Not needed where a stored password is true to be dropped by it.
 */
export function savesSudo(d: Draft, c: Pick<SaveCtx, 'initial' | 'entry'>): boolean {
  const kept = keptRuntime(d, c)
  const warranted = (d.runtime.type === 'container' && (d.runtime.sudo || kept?.sudo === true)) || d.postCommand.trim().length > 0
  return d.where === 'machine' && warranted && d.saveSudo && (d.sudoPassword.length > 0 || keepsSudo(d))
}

/** A config off a Terminal config on This computer keeps what the Terminal config held, but not the flag of a secret whose entry the same save deletes. */
function withoutSecretFlag(o: TerminalConfig['terminalOptions']): TerminalConfig['terminalOptions'] {
  if (!o) return o
  const { hasSecretArg: _flag, ...rest } = o
  return Object.values(rest).some((v) => v !== undefined) ? rest : undefined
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

  // Each harness's options are written where it keeps them; the one that is not the tab keeps (or drops) what it had.
  const options: Record<string, unknown> = {}
  let slot: Pick<TerminalConfig, 'harnessOptions'> = { harnessOptions: initial?.harnessOptions }
  let slotWritten = false
  for (const id of PROVIDER_IDS) {
    const harness = tryGetRendererProvider(id)
    const form = harness?.configForm
    if (!form) continue
    const field = harness.options?.field
    const active = d.harness === id
    const v = d.values[id] ?? readFormValues({ id, options: harness.options, configForm: form }, undefined, c.registry)
    // The last clamp before a value is persisted: the load-time one may run before the registry hydrated.
    const clamped = form.effortRuns(c.registry, v.model, v.effort) ? v : { ...v, effort: '' }
    const held = readOptions<unknown>(initial, id, field)
    const next = active ? writtenOptions(form, clamped, held) : form.notSaved === 'keep' ? held : undefined
    if (field) options[field] = next
    else if (active || form.notSaved === 'drop') {
      const change = writeOptions(slot, id, undefined, next)
      if ('harnessOptions' in change) { slot = change; slotWritten = true }
    }
  }

  // A stored secret is endpoint-specific: a changed host, port or user does not carry it.
  const prev = initial?.sshConfig
  const keepPw = keepsPassword(d)
  const passwordSaved = isSsh && d.savePassword && (d.sshPassword.length > 0 || keepPw)
  const kept = keptRuntime(d, c)
  const sudoSaved = savesSudo(d, c)

  const form = tryGetRendererProvider(provider)?.configForm
  const hasAccount = !terminal && takesAccount(form)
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
    sshConfig: isSsh ? {
      // The spread keeps what the editor does not set (dockerContainer, containerRef, remoteOs).
      ...prev,
      host: d.host.trim(),
      port: d.port,
      username: d.user.trim() || 'root',
      remotePath: d.remotePath.trim() || '~',
      hasPassword: passwordSaved,
      postCommand: d.postCommand.trim() || undefined,
      hasSudoPassword: sudoSaved,
      runtime: d.runtime.type === 'container' ? kept ?? {
        type: 'container',
        engine: d.runtime.engine,
        container: d.runtime.container.trim(),
        mode: d.runtime.mode,
        sudo: d.runtime.sudo || undefined,
        containerDir: d.runtime.dir.trim() || undefined,
        shell: d.runtime.shell === 'sh' ? 'sh' : undefined,
      } : undefined,
      // Only the opt-out is stored.
      detachable: persistent(d).on ? undefined : false,
    } : undefined,
    ...options,
    ...(slotWritten ? slot : {}),
    providerAccountId,
    // Tri-state: turning it off on a config that had it on stores an explicit false.
    allowMultiSpawn: resolveAllowMultiSpawnOnSave(d.multi, initial?.allowMultiSpawn),
    // The copy count: set here while Multi spawn is on and a count was chosen; else as stored.
    multiSpawnCount: d.multi && d.copies !== undefined ? resolveMultiSpawnCount(d.copies) : initial?.multiSpawnCount,
    machineName: isSsh && d.machineName.trim() ? d.machineName.trim() : undefined,
    // The account a start last ran on is the start's to set; carried.
    profileId: initial?.profileId,
    pinned: d.pinned ? true : undefined,
    // Only true is stored; a plain terminal has no conversation.
    alwaysNewConversation: d.alwaysNew && d.harness !== 'terminal' ? true : undefined,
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
