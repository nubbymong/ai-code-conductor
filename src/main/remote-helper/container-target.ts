/**
 * The container a saved SSH config runs in (2.1.3-beta.39, containers under
 * machines, PR 2): read from the config and its machine's entries, once, for
 * the route (route.ts) and the launch (index.ts). Pure: no file, no ssh, no
 * Electron.
 *
 * Three ways a config names its container, one answer:
 * - `containerRef`: the name of an entry the config's machine keeps
 *   (shared/container-entries.ts). A name the entry rule refuses reads as
 *   `unread`; a name the machine keeps no entry for reads as `notFound`.
 * - `runtime` of type container: read through the field map
 *   (shared/upgrade/container-map.ts): the machine's entry of that name when
 *   it keeps one (the one both configs naming it can run on), else the entry
 *   the runtime makes (engine, sudo, mode, shell as the map reads them). A
 *   name or folder the app does not accept, or a runtime of a kind it does
 *   not know, reads as `unread`.
 * - a 2.1.2 docker or podman exec line in the post-connect command, when the
 *   config's runtime is no container (none, or one saved as host: the update
 *   writes an entry for a host runtime beside such a line too, and one rule
 *   reads both, shared/upgrade/old-data.ts containerOf): read as an entry the
 *   same way, and consumed: it is the way in, not a post-connect command.
 *
 * What the answer holds is the entry's CHECKED fields and the config's own
 * folder and post-connect command; never a secret (the saved sudo password
 * stays the config's, read at the launch) and never an id (ids are read fresh
 * at each start).
 */
import { composeRuntimeCommand } from '../../shared/container-command'
import { CONTAINER_NAME_MAX, readContainerRef, type ContainerEntry } from '../../shared/container-entries'
import type { SshRuntime } from '../../shared/types'
import { entryOf } from '../../shared/upgrade/container-map'
import { containerOf } from '../../shared/upgrade/old-data'
import type { SSHOptions } from '../ssh-options'

export type ContainerTarget =
  | { kind: 'none' }
  /** The config names a container the app does not read: Runtime not valid. */
  | { kind: 'unread' }
  /** The config names a container its machine keeps no entry for: Not found. */
  | { kind: 'notFound' }
  | {
      kind: 'entry'
      entry: ContainerEntry
      /** Where it was read from. */
      from: 'ref' | 'runtime' | 'line'
      /** The folder inside the container the config starts in; absent: the container user's home. */
      folder?: string
      /** The config's own post-connect command; absent: none (or the docker line, which is the way in). Whichever way the config names its container (a `containerRef`, a Runtime), the command runs first ON THE MACHINE, as a step of its own, and the tab enters the container only when it ends with exit status 0 (route.ts `step`; 2.1.3-beta.39, lane CPC39). */
      postCommand?: string
    }

/** What the target reads of a config. */
export type ContainerConfig = Pick<SSHOptions, 'containerRef' | 'runtime' | 'postCommand' | 'remotePath'>

/** What the target reads of a machine. */
export interface ContainerMachine {
  readonly containers?: readonly ContainerEntry[]
}

/** Whether a runtime composes: the one check the way in has always made (a name or folder the app does not accept, an unknown kind, throw). */
function composes(rt: SshRuntime): boolean {
  try { composeRuntimeCommand(rt); return true } catch { return false }
}

const own = (c: string | undefined): string | undefined => (typeof c === 'string' && c.trim() !== '' ? c : undefined)

/** The container `ssh` runs in on `machine`, or none. */
export function containerTargetOf(ssh: ContainerConfig, machine: ContainerMachine | undefined): ContainerTarget {
  if (ssh.containerRef !== undefined) {
    const name = readContainerRef(ssh.containerRef)
    if (name === null) return { kind: 'unread' }
    const entry = machine?.containers?.find((e) => e.name === name)
    if (!entry) return { kind: 'notFound' }
    const folder = own(ssh.remotePath)
    const postCommand = own(ssh.postCommand)
    return { kind: 'entry', entry, from: 'ref', ...(folder !== undefined ? { folder } : {}), ...(postCommand !== undefined ? { postCommand } : {}) }
  }
  // A runtime of a kind the app does not know, or a container it cannot compose, is refused whole.
  if (ssh.runtime !== undefined && !composes(ssh.runtime)) return { kind: 'unread' }
  // One rule with the update (shared/upgrade/old-data.ts containerOf): the entry the route runs is the entry the update wrote.
  const { container, unread } = containerOf(ssh.runtime ?? null, typeof ssh.postCommand === 'string' ? ssh.postCommand : null, null)
  if (unread) return { kind: 'unread' }
  if (!container) return { kind: 'none' }
  if (container.name.length > CONTAINER_NAME_MAX) return { kind: 'unread' }
  // The line is a way in the app composes again: its own folder must compose too.
  if (container.from === 'line' && !composes({ type: 'container', engine: container.engine, container: container.name, mode: container.mode, sudo: container.sudo, shell: container.shell, ...(container.dir !== null ? { containerDir: container.dir } : {}) })) return { kind: 'unread' }
  const entry = machine?.containers?.find((e) => e.name === container.name) ?? entryOf(container, 0)
  const dir = container.dir !== null && container.dir.trim() !== '' ? container.dir.trim() : undefined
  if (container.from === 'line') return { kind: 'entry', entry, from: 'line', ...(dir !== undefined ? { folder: dir } : {}) }
  const postCommand = own(ssh.postCommand)
  return { kind: 'entry', entry, from: 'runtime', ...(dir !== undefined ? { folder: dir } : {}), ...(postCommand !== undefined ? { postCommand } : {}) }
}
