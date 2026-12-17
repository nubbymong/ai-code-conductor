/**
 * THE READER of old data (2.1.3-beta.38, the upgrade migration and its ADR):
 * the one module that turns the files an older build left into data, so the
 * update flow can move every old config onto the session helper once. It
 * outlives the old session code: beta.39 deletes the old SSH path, and a
 * user arriving later from 2.1.2 is still read here.
 *
 * It reads, as 2.1.2 and every beta since wrote them:
 * - configs.json: each config, local or SSH. An SSH config's address, user,
 *   port and folder; its Connection (SSH, or SSH Persistent: `detachable`
 *   absent reads SSH Persistent, as 2.1.2 defaulted it); a saved password
 *   and a saved sudo password (flags only, never a secret); its post-connect
 *   command; its container, as the structured runtime or as 2.1.2's docker
 *   post-connect line with its badge field (`dockerContainer`); its remote
 *   system (auto, unix, windows); the two fields the config load drops
 *   (startClaudeAfter, connectionFlow); and its assistant (Claude Code, the
 *   other one) or Terminal only, and the account it is tied to.
 * - session-state.json: the tabs (their config, kind, account, conversation
 *   and their mark of the helper, absent on every tab saved before
 *   2.1.3-beta.19), the left-running sessions (only tmux is old; a session
 *   the helper keeps is not), the conversations, and the update's own mark.
 * - settings.json: the remote sessions switch an earlier beta saved (on,
 *   off, never saved). It is for the log and the tables: it changes no
 *   route (ADR-046).
 *
 * It never writes, never throws on a malformed entry (it skips and counts
 * it), and holds its own frozen types, so a change to the app's own types
 * cannot change what an old file reads as. Its imports are a closed list,
 * pinned by tests/unit/architecture/old-data-imports.test.ts: src/shared
 * modules the session helper's path keeps, nothing of the old session code.
 *
 * Pure: no Node module, no store, no IPC.
 */
import { parseDockerPostCommand } from '../container-command'
import { REMOTE_SESSIONS_SETTING } from '../remote-machines'

/** The fields an older build's config load drops (config-manager.ts stripLegacySshFields). */
export type OldDroppedField = 'startClaudeAfter' | 'connectionFlow'

/** A container runtime as a config or a left-running entry kept it (2.1.2's SshRuntime). */
export interface OldRuntime {
  readonly type: 'host' | 'container'
  readonly engine?: 'docker' | 'podman'
  readonly container?: string
  readonly mode?: 'exec' | 'start'
  readonly sudo?: boolean
  readonly containerDir?: string
  readonly shell?: 'bash' | 'sh'
}

/** A config's container: the structured runtime, else 2.1.2's docker line. */
export interface OldContainer {
  readonly from: 'runtime' | 'line'
  readonly engine: 'docker' | 'podman'
  readonly name: string
  readonly sudo: boolean
  readonly mode: 'exec' | 'start'
  readonly dir: string | null
  readonly shell: 'bash' | 'sh'
  /** The badge field (`dockerContainer`) as saved; null when absent or empty. */
  readonly badge: string | null
}

/** An SSH config's block, or a tab's. */
export interface OldSsh {
  readonly host: string
  readonly port: number
  readonly user: string
  readonly folder: string
  /** SSH ends with its tab; SSH Persistent runs until it is ended. */
  readonly connection: 'ssh' | 'persistent'
  /** Whether a Connection was saved; false: 2.1.2's default (SSH Persistent). */
  readonly connectionSaved: boolean
  readonly password: boolean
  readonly postCommand: string | null
  readonly sudoPassword: boolean
  readonly container: OldContainer | null
  /** A runtime saved as a container whose name the app does not compose. */
  readonly containerUnread: boolean
  /** The structured runtime as saved (its identity, for a destination); null when none. */
  readonly runtime: OldRuntime | null
  readonly system: 'auto' | 'unix' | 'windows'
  readonly droppedAtLoad: readonly OldDroppedField[]
}

export interface OldConfig {
  readonly id: string
  readonly label: string
  readonly where: 'local' | 'ssh'
  /** The assistant's provider id as saved; never saved: the default one. */
  readonly provider: string
  readonly terminalOnly: boolean
  /** The account it is tied to (providerAccountId, else profileId); null: none. */
  readonly account: string | null
  readonly ssh: OldSsh | null
}

export interface OldTab {
  readonly id: string
  readonly configId: string | null
  readonly where: 'local' | 'ssh'
  readonly provider: string
  readonly terminalOnly: boolean
  readonly account: string | null
  /** 'helper' where the session helper keeps its session; null: no mark. */
  readonly mark: 'helper' | null
  /** The machine that keeps it, with the mark. */
  readonly markDid: string | null
  /** The conversation it was saved on; null: none. */
  readonly conversation: string | null
  readonly ssh: OldSsh | null
}

/** A session left running on a machine (the resume registry). */
export interface OldLeftRunning {
  readonly sessionId: string
  readonly configId: string | null
  readonly host: string
  readonly user: string
  /** Null: recorded before ports were (it then compares on host, user and folder). */
  readonly port: number | null
  readonly folder: string
  /** Null: recorded before runtimes were. */
  readonly runtime: OldRuntime | null
  readonly mux: 'tmux' | 'psmux' | 'helper'
  /** A tmux session: the old path's. */
  readonly old: boolean
  readonly did: string | null
  readonly label: string
  readonly detachedAt: number
}

/** The remote sessions switch an earlier beta saved. */
export type OldSwitch = 'on' | 'off' | 'never'

export interface OldData {
  readonly configs: readonly OldConfig[]
  readonly tabs: readonly OldTab[]
  readonly leftRunning: readonly OldLeftRunning[]
  readonly switch: OldSwitch
  /** The version that saved the tabs for an update; null: none. */
  readonly savedForUpdate: string | null
  /** Every conversation id the files name: each tab's, each running time's. */
  readonly conversations: readonly string[]
  /** Malformed entries skipped, by file part. */
  readonly skipped: { readonly configs: number; readonly tabs: number; readonly leftRunning: number }
}

/** The provider a config that never saved one runs (the config load back-fills it). */
const DEFAULT_PROVIDER = 'claude'
const MAX_TEXT = 4096

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string | null => (typeof v === 'string' && v.length <= MAX_TEXT ? v : null)
const nonEmpty = (v: unknown): string | null => { const t = text(v); return t && t.trim() ? t : null }

/** A TCP port, from a number or the text of one; null for anything else. */
function portOf(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() ? Number(v.trim()) : typeof v === 'number' ? v : NaN
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null
}

function runtimeOf(v: unknown): OldRuntime | null {
  if (!isObject(v) || (v.type !== 'host' && v.type !== 'container')) return null
  return {
    type: v.type,
    ...(v.engine === 'docker' || v.engine === 'podman' ? { engine: v.engine } : {}),
    ...(text(v.container) !== null ? { container: v.container as string } : {}),
    ...(v.mode === 'exec' || v.mode === 'start' ? { mode: v.mode } : {}),
    ...(typeof v.sudo === 'boolean' ? { sudo: v.sudo } : {}),
    ...(text(v.containerDir) !== null ? { containerDir: v.containerDir as string } : {}),
    ...(v.shell === 'bash' || v.shell === 'sh' ? { shell: v.shell } : {}),
  }
}

/** The container name rule the app composes a command with (container-command.ts). */
const CONTAINER_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

/**
 * The container a config's runtime and post-connect command name, by the one rule: a runtime of type container wins; else a
 * 2.1.2 docker or podman exec line in the post-connect command (beside a runtime saved as host too). Exported so the route
 * (remote-helper/container-target.ts) reads the entry the update writes: one rule, not two.
 */
export function containerOf(runtime: OldRuntime | null, postCommand: string | null, badge: string | null): { container: OldContainer | null; unread: boolean } {
  if (runtime?.type === 'container') {
    const name = (runtime.container ?? '').trim()
    if (!CONTAINER_NAME.test(name)) return { container: null, unread: true }
    return {
      container: { from: 'runtime', engine: runtime.engine === 'podman' ? 'podman' : 'docker', name, sudo: runtime.sudo === true, mode: runtime.mode === 'start' ? 'start' : 'exec', dir: runtime.containerDir ?? null, shell: runtime.shell === 'sh' ? 'sh' : 'bash', badge },
      unread: false,
    }
  }
  const line = postCommand ? parseDockerPostCommand(postCommand) : null
  if (!line || line.type !== 'container' || typeof line.container !== 'string') return { container: null, unread: false }
  return {
    container: { from: 'line', engine: line.engine === 'podman' ? 'podman' : 'docker', name: line.container, sudo: line.sudo === true, mode: line.mode === 'start' ? 'start' : 'exec', dir: line.containerDir ?? null, shell: line.shell === 'sh' ? 'sh' : 'bash', badge },
    unread: false,
  }
}

/** An SSH block; null when it names no host or user. */
function sshOf(v: unknown): OldSsh | null {
  if (!isObject(v)) return null
  const host = nonEmpty(v.host)
  const user = nonEmpty(v.username)
  if (host === null || user === null) return null
  const postCommand = nonEmpty(v.postCommand)
  const runtime = runtimeOf(v.runtime)
  const { container, unread } = containerOf(runtime, postCommand, nonEmpty(v.dockerContainer))
  const droppedAtLoad: OldDroppedField[] = []
  if ('startClaudeAfter' in v) droppedAtLoad.push('startClaudeAfter')
  if ('connectionFlow' in v) droppedAtLoad.push('connectionFlow')
  return {
    host,
    port: portOf(v.port) ?? 22,
    user,
    folder: text(v.remotePath) ?? '',
    connection: v.detachable === false ? 'ssh' : 'persistent',
    connectionSaved: typeof v.detachable === 'boolean',
    password: v.hasPassword === true,
    postCommand,
    sudoPassword: v.hasSudoPassword === true,
    container,
    containerUnread: unread,
    runtime,
    system: v.remoteOs === 'unix' || v.remoteOs === 'windows' ? v.remoteOs : 'auto',
    droppedAtLoad,
  }
}

/** What a config and a tab share: where, which assistant, Terminal only, the account. */
function commonOf(v: Record<string, unknown>): { where: 'local' | 'ssh'; provider: string; terminalOnly: boolean; account: string | null; ssh: OldSsh | null } | null {
  const where = v.sessionType === 'ssh' ? 'ssh' : v.sessionType === 'local' || v.sessionType === undefined ? 'local' : null
  if (where === null) return null
  const ssh = where === 'ssh' ? sshOf(v.sshConfig) : null
  if (where === 'ssh' && ssh === null) return null
  return {
    where,
    provider: nonEmpty(v.provider) ?? DEFAULT_PROVIDER,
    terminalOnly: v.shellOnly === true,
    account: nonEmpty(v.providerAccountId) ?? nonEmpty(v.profileId),
    ssh,
  }
}

function configOf(v: unknown): OldConfig | null {
  if (!isObject(v)) return null
  const id = nonEmpty(v.id)
  if (id === null) return null
  const c = commonOf(v)
  if (!c) return null
  return { id, label: text(v.label) ?? '', ...c }
}

function tabOf(v: unknown): OldTab | null {
  if (!isObject(v)) return null
  const id = nonEmpty(v.id)
  if (id === null) return null
  const c = commonOf(v)
  if (!c) return null
  const mark = v.remoteVia === 'helper' ? 'helper' : null
  return {
    id,
    configId: nonEmpty(v.configId),
    where: c.where, provider: c.provider, terminalOnly: c.terminalOnly, account: c.account,
    mark,
    markDid: mark ? nonEmpty(v.remoteDid) : null,
    conversation: nonEmpty(v.resumeUuid),
    ssh: c.ssh,
  }
}

function leftRunningOf(v: unknown): OldLeftRunning | null {
  if (!isObject(v)) return null
  const sessionId = nonEmpty(v.sessionId)
  const host = nonEmpty(v.host)
  const user = nonEmpty(v.username)
  const mux = v.mux === 'tmux' || v.mux === 'psmux' || v.mux === 'helper' ? v.mux : null
  if (sessionId === null || host === null || user === null || mux === null) return null
  return {
    sessionId,
    configId: nonEmpty(v.configId),
    host,
    user,
    port: v.port === undefined ? null : portOf(v.port) ?? 22,
    folder: text(v.remotePath) ?? '',
    runtime: v.runtime === undefined ? null : runtimeOf(v.runtime) ?? { type: 'host' },
    mux,
    old: mux === 'tmux',
    did: nonEmpty(v.did),
    label: text(v.label) ?? '',
    detachedAt: typeof v.detachedAt === 'number' && Number.isFinite(v.detachedAt) ? v.detachedAt : 0,
  }
}

/** Each entry read, or skipped and counted. */
function readAll<T>(list: unknown, read: (v: unknown) => T | null): { items: T[]; skipped: number } {
  if (!Array.isArray(list)) return { items: [], skipped: 0 }
  const items: T[] = []
  let skipped = 0
  for (const v of list) {
    let got: T | null = null
    try { got = read(v) } catch { got = null }
    if (got === null) skipped++
    else items.push(got)
  }
  return { items, skipped }
}

/**
 * The files an older build left, as data. `configs` is configs.json's
 * contents, `sessionState` session-state.json's, `settings` settings.json's,
 * each as parsed (null or anything else for a file that is not there or
 * does not read: it then reads as nothing).
 */
export function readOldData(files: { configs: unknown; sessionState: unknown; settings: unknown }): OldData {
  const configs = readAll(files.configs, configOf)
  const state = isObject(files.sessionState) ? files.sessionState : {}
  const tabs = readAll(state.sessions, tabOf)
  const left = readAll(state.detachedRemotes, leftRunningOf)
  const settings = isObject(files.settings) ? files.settings : {}
  const saved = settings[REMOTE_SESSIONS_SETTING]
  const conversations = new Set<string>()
  for (const t of tabs.items) if (t.conversation) conversations.add(t.conversation)
  if (Array.isArray(state.conversationRunningTimes)) {
    for (const r of state.conversationRunningTimes) if (isObject(r) && nonEmpty(r.id)) conversations.add(r.id as string)
  }
  const savedFor = isObject(state.savedForUpdate) ? nonEmpty(state.savedForUpdate.fromVersion) : null
  return {
    configs: configs.items,
    tabs: tabs.items,
    leftRunning: left.items,
    switch: saved === undefined ? 'never' : saved === true ? 'on' : 'off',
    savedForUpdate: savedFor,
    conversations: [...conversations],
    skipped: { configs: configs.skipped, tabs: tabs.skipped, leftRunning: left.skipped },
  }
}
