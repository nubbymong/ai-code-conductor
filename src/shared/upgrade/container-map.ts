/**
 * Where every container field an older build saved goes (2.1.3-beta.39,
 * containers under machines): the field map. It takes the old-data reader's
 * output (never a second reader of the same files) and says, for each SSH
 * config that names a container, the entry on its machine it reads, and the
 * entries the update writes to the machines' records.
 *
 * The map, field by field (old configs are never rewritten, and every field
 * is still read after the old code is gone):
 * - sshConfig.runtime.type "container" says the config runs in a container;
 *   .container is the entry's name (a name the name rule refuses is refused
 *   here: the config keeps its reason, Runtime not valid, with Edit config);
 *   .engine the entry's engine (absent reads docker); .mode "exec" becomes
 *   join and "start" becomes start (start now means: start it when it is
 *   stopped, then join, which the session helper can hold); .sudo the
 *   entry's sudo; .shell the entry's shell (bash when absent).
 * - sshConfig.runtime.containerDir stays the config's: the folder inside the
 *   container where the config starts. The entry holds no folder.
 * - a docker or podman exec line in sshConfig.postCommand (2.1.2's way, read
 *   by parseDockerPostCommand) is read as an entry: its engine, its name, sudo
 *   from a leading sudo, mode join, the shell the line names.
 * - any other sshConfig.postCommand stays the config's post-connect command.
 * - sshConfig.dockerContainer is the sidebar's badge only: never an entry by
 *   itself.
 * - sshConfig.hasSudoPassword and the saved sudo password stay the config's:
 *   the entry holds no secret and the map never reads one.
 *
 * Two configs naming one container on one machine give ONE entry, and the
 * pass runs once and never writes over an entry, so the entry must be one every
 * config can run on: the engine is the first config's by id (two engines cannot
 * be merged), and sudo, start and sh are kept where ANY config has them (sudo
 * kept on is harmless only where the launch tries the engine without sudo
 * first, which PR 2's launch must do (its prerequisite is in the lane's
 * running log); sudo needed and left off is a refusal;
 * start-if-stopped-then-join covers join; sh runs wherever bash does). The others read through to it, and each one whose
 * settings differ from it is one log line (never a name, a host or an id).
 *
 * Pure. It imports only what old-data.ts may (pinned by
 * tests/unit/architecture/old-data-imports.test.ts), because it outlives the
 * old session code as old-data.ts does.
 */
import { CONTAINER_ENTRIES_MAX, CONTAINER_NAME_MAX, type ContainerEntry } from '../container-entries'
import type { OldConfig, OldContainer } from './old-data'

export interface ContainerMapMachine {
  /** `user@host:port`, as the Machines page names a target. */
  target: string
  /** Its entries, in the order their first configs (by id) name them. */
  entries: ContainerEntry[]
}

export interface ContainerMapConfig {
  configId: string
  /** The machine it reaches, and the entry of that machine it reads. */
  target: string
  name: string
}

export interface ContainerMap {
  machines: ContainerMapMachine[]
  /** Each config that names a container, by id: where it reads. */
  configs: ContainerMapConfig[]
  /** Configs whose container name does not read: no entry, a reason of their own. */
  refused: string[]
  /** One line for each config whose settings differ from its entry's. */
  log: string[]
}

/** The entry an old container makes, `at` ms since the epoch. */
export function entryOf(c: OldContainer, at: number): ContainerEntry {
  return { name: c.name, engine: c.engine, sudo: c.sudo, mode: c.mode === 'start' ? 'start' : 'join', shell: c.shell, addedAt: at }
}

const sameSettings = (a: ContainerEntry, b: ContainerEntry): boolean => a.engine === b.engine && a.sudo === b.sudo && a.mode === b.mode && a.shell === b.shell

/** The entry every config naming one container can run on: `first`'s engine and name, the rest kept where any has them. */
function mergedEntry(first: ContainerEntry, all: readonly ContainerEntry[]): ContainerEntry {
  return {
    ...first,
    sudo: all.some((e) => e.sudo),
    mode: all.some((e) => e.mode === 'start') ? 'start' : 'join',
    shell: all.some((e) => e.shell === 'sh') ? 'sh' : 'bash',
  }
}

/** The map, over the configs the old-data reader gave. `at`: the time the entries are added. */
export function containerMap(configs: readonly OldConfig[], at: number): ContainerMap {
  /** Each machine's containers, by name in the order their first configs (by id) name them: the first's entry and every config's own. */
  const machines = new Map<string, Array<{ first: ContainerEntry; all: ContainerEntry[] }>>()
  const named: Array<{ config: ContainerMapConfig; own: ContainerEntry }> = []
  const out: ContainerMap = { machines: [], configs: [], refused: [], log: [] }
  let over = 0
  // The order is the ids', whatever order the file kept: the first config by id gives an entry its
  // name and engine, and sudo, start and sh are merged over every config that names it (mergedEntry).
  const byId = configs.filter((c) => c.ssh !== null).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const c of byId) {
    const ssh = c.ssh!
    if (ssh.containerUnread) { out.refused.push(c.id); continue }
    if (ssh.container === null) continue
    // The old-data reader keeps a name by the name rule alone; an entry holds none over the longest.
    if (ssh.container.name.length > CONTAINER_NAME_MAX) { out.refused.push(c.id); continue }
    const target = `${ssh.user}@${ssh.host}:${ssh.port}`
    const entry = entryOf(ssh.container, at)
    const have = machines.get(target) ?? []
    const held = have.find((e) => e.first.name === entry.name)
    if (held) held.all.push(entry)
    else if (have.length >= CONTAINER_ENTRIES_MAX) {
      over++
      continue
    } else {
      have.push({ first: entry, all: [entry] })
      machines.set(target, have)
    }
    const config = { configId: c.id, target, name: entry.name }
    out.configs.push(config)
    named.push({ config, own: entry })
  }
  for (const [target, held] of machines) out.machines.push({ target, entries: held.map((h) => mergedEntry(h.first, h.all)) })
  // A config whose own settings differ from the entry it reads is one log line.
  for (const { config, own } of named) {
    const entry = out.machines.find((m) => m.target === config.target)?.entries.find((e) => e.name === config.name)
    if (entry && !sameSettings(entry, own)) out.log.push("[upgrade] containers: a config's settings for a container differ from the entry its machine keeps for it (sudo, start and sh are kept where any config has them); it reads that entry")
  }
  if (over > 0) out.log.push(`[upgrade] containers: ${over} configs name containers over the ${CONTAINER_ENTRIES_MAX} a machine keeps; they are left without an entry`)
  return out
}
