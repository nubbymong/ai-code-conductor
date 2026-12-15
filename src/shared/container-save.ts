/**
 * The request that saves one container's entry (2.1.3-beta.39, containers
 * under machines): the machine's id, the container's name and its four
 * settings (engine, mode, sudo, shell), exactly those. A request with any
 * other field (a secret, a container id, a folder, a time, an image) or with
 * a value outside its set is refused whole: the reader never guesses.
 *
 * Pure: read by main at its door and again by the machine list that writes.
 */
import { readContainerEntry, type ContainerEntry } from './container-entries'
import { REMOTE_DID_RE } from './remote-machines'

/** What the door's refusal says, for every request outside its schema. */
export const CONTAINER_SAVE_REFUSED = 'That container was not saved: its details are not valid.'

export interface ContainerSave {
  did: string
  name: string
  engine: ContainerEntry['engine']
  mode: ContainerEntry['mode']
  sudo: boolean
  shell: ContainerEntry['shell']
}

const KEYS: readonly string[] = ['did', 'name', 'engine', 'mode', 'sudo', 'shell']

/** The request as it reads, or null (never partly). */
export function readContainerSave(v: unknown): ContainerSave | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const keys = Object.keys(o)
  if (keys.length !== KEYS.length || !KEYS.every((k) => keys.includes(k))) return null
  if (typeof o.did !== 'string' || !REMOTE_DID_RE.test(o.did)) return null
  // The entry reader holds the name, engine, mode, sudo and shell rules: one set of rules.
  const r = readContainerEntry({ name: o.name, engine: o.engine, sudo: o.sudo, mode: o.mode, shell: o.shell, addedAt: 0 })
  if (!r.ok) return null
  return { did: o.did, name: r.entry.name, engine: r.entry.engine, mode: r.entry.mode, sudo: r.entry.sudo, shell: r.entry.shell }
}
