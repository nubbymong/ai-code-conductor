/**
 * A container is an entry under its machine (2.1.3-beta.39, containers under
 * machines): the machine's record keeps one entry for each container the user
 * runs sessions in, and a config names "machine > container" and holds no
 * container fields of its own.
 *
 * An entry holds exactly: the name (the key under its machine, the name rule
 * every container command is built from), the engine, whether the engine
 * needs sudo on that machine, the mode (join: run in the container when it is
 * running; start: start it when it is stopped, then join), the shell, the
 * image (shown only) and the time it was added. Nothing else: no container id
 * (ids change when a container is re-created; the id is read fresh at each
 * start), no folder (the folder belongs to the config), no secret.
 *
 * The reader is strict: an entry that does not read is dropped and logged,
 * never guessed, and a field the entry does not hold drops the whole entry.
 *
 * Pure: no Node module, no store, no IPC. Imports the name rule only.
 */
import { CONTAINER_NAME_RE } from './container-command'

export type ContainerEngine = 'docker' | 'podman'
export type ContainerMode = 'join' | 'start'
export type ContainerShell = 'bash' | 'sh'

export interface ContainerEntry {
  name: string
  engine: ContainerEngine
  /** The engine needs sudo on this machine. */
  sudo: boolean
  mode: ContainerMode
  shell: ContainerShell
  /** The image, shown only; never part of a command. */
  image?: string
  /** When it was added, in ms since the epoch. */
  addedAt: number
}

/** What the machines answer carries of an entry: no time, never an id or a secret. */
export type ContainerEntryView = Omit<ContainerEntry, 'addedAt'>

/** The longest container name the app keeps (the engines keep far shorter ones; a record file holds a bound, not a free length). */
export const CONTAINER_NAME_MAX = 255
/** The most entries one machine keeps. */
export const CONTAINER_ENTRIES_MAX = 100
/** The longest image text an entry keeps. */
export const CONTAINER_IMAGE_MAX = 200

/** An image as the engines print it: printable ASCII, no space. */
const IMAGE_RE = /^[\x21-\x7e]+$/
const KEYS: ReadonlySet<string> = new Set(['name', 'engine', 'sudo', 'mode', 'shell', 'image', 'addedAt'])

/** Whether `v` is a name the app keeps: the one name rule every container command is built from, at most CONTAINER_NAME_MAX. */
function isKeptName(v: unknown): v is string {
  return typeof v === 'string' && v.length <= CONTAINER_NAME_MAX && CONTAINER_NAME_RE.test(v)
}

/**
 * A config's `containerRef` as it reads: the name exactly as written (nothing is
 * trimmed or guessed), or null where it does not read (not text, outside the
 * name rule, over the longest). The route and the sidebar's badge both read it
 * here, so no surface reads one saved value two ways. A config that HAS the
 * field (any value but undefined) is a container config either way: the route
 * refuses it as Runtime not valid when this says null.
 */
export function readContainerRef(v: unknown): string | null {
  return isKeptName(v) ? v : null
}

/** Why an entry does not read, or the entry. */
export type ContainerEntryRead = { ok: true; entry: ContainerEntry } | { ok: false; why: string }

/** One entry, read strictly from a saved or sent value. */
export function readContainerEntry(v: unknown): ContainerEntryRead {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, why: 'it is not an object' }
  const o = v as Record<string, unknown>
  for (const k of Object.keys(o)) if (!KEYS.has(k)) return { ok: false, why: 'it holds a field an entry does not' }
  if (!isKeptName(o.name)) return { ok: false, why: 'its name does not read' }
  if (o.engine !== 'docker' && o.engine !== 'podman') return { ok: false, why: 'its engine is neither docker nor podman' }
  if (typeof o.sudo !== 'boolean') return { ok: false, why: 'its sudo is not true or false' }
  if (o.mode !== 'join' && o.mode !== 'start') return { ok: false, why: 'its mode is neither join nor start' }
  if (o.shell !== 'bash' && o.shell !== 'sh') return { ok: false, why: 'its shell is neither bash nor sh' }
  if (typeof o.addedAt !== 'number' || !Number.isFinite(o.addedAt) || o.addedAt < 0) return { ok: false, why: 'its time added does not read' }
  if (o.image !== undefined && (typeof o.image !== 'string' || o.image.length > CONTAINER_IMAGE_MAX || !IMAGE_RE.test(o.image))) return { ok: false, why: 'its image does not read' }
  return {
    ok: true,
    entry: { name: o.name, engine: o.engine, sudo: o.sudo, mode: o.mode, shell: o.shell, ...(o.image !== undefined ? { image: o.image } : {}), addedAt: o.addedAt },
  }
}

/**
 * A machine's entries, read strictly: the ones that read, in order, each name
 * once (the first stays), at most CONTAINER_ENTRIES_MAX. Each one dropped is
 * one log line by its position (never its name, which could be a person's),
 * and the entries over the cap are one line. A value that is not a list reads
 * as none.
 */
export function readContainerEntries(v: unknown, log?: (line: string) => void): ContainerEntry[] {
  if (!Array.isArray(v)) return []
  const out: ContainerEntry[] = []
  let over = 0
  v.forEach((item, i) => {
    const r = readContainerEntry(item)
    if (!r.ok) { log?.(`[remote-helper] container entry ${i + 1} was dropped: ${r.why}`); return }
    if (out.some((e) => e.name === r.entry.name)) { log?.(`[remote-helper] container entry ${i + 1} was dropped: its name is another entry's`); return }
    if (out.length >= CONTAINER_ENTRIES_MAX) { over++; return }
    out.push(r.entry)
  })
  if (over > 0) log?.(`[remote-helper] ${over} container entries over the ${CONTAINER_ENTRIES_MAX} a machine keeps were dropped`)
  return out
}

/** An entry as the machines answer carries it. */
export function containerEntryView(e: ContainerEntry): ContainerEntryView {
  return { name: e.name, engine: e.engine, sudo: e.sudo, mode: e.mode, shell: e.shell, ...(e.image !== undefined ? { image: e.image } : {}) }
}
