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
 * Two configs naming one container on one machine give ONE entry, from the
 * first config by id; the others read through to it, and each one whose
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
function entryOf(c: OldContainer, at: number): ContainerEntry {
  return { name: c.name, engine: c.engine, sudo: c.sudo, mode: c.mode === 'start' ? 'start' : 'join', shell: c.shell, addedAt: at }
}

const sameSettings = (a: ContainerEntry, b: ContainerEntry): boolean => a.engine === b.engine && a.sudo === b.sudo && a.mode === b.mode && a.shell === b.shell

/** The map, over the configs the old-data reader gave. `at`: the time the entries are added. */
export function containerMap(configs: readonly OldConfig[], at: number): ContainerMap {
  const machines = new Map<string, ContainerEntry[]>()
  const out: ContainerMap = { machines: [], configs: [], refused: [], log: [] }
  let over = 0
  // The first config by id wins: the order is the ids', whatever order the file kept.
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
    const first = have.find((e) => e.name === entry.name)
    if (first) {
      if (!sameSettings(first, entry)) out.log.push('[upgrade] containers: a config names a container with other settings than the entry its machine keeps for it; it reads that entry')
    } else if (have.length >= CONTAINER_ENTRIES_MAX) {
      over++
      continue
    } else {
      have.push(entry)
      machines.set(target, have)
    }
    out.configs.push({ configId: c.id, target, name: entry.name })
  }
  for (const [target, entries] of machines) out.machines.push({ target, entries })
  if (over > 0) out.log.push(`[upgrade] containers: ${over} configs name containers over the ${CONTAINER_ENTRIES_MAX} a machine keeps; they are left without an entry`)
  return out
}
