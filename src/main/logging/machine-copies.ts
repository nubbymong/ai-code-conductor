/**
 * The copies this computer keeps of conversations held on other machines
 * (2.1.3-beta.44): where they lie, what is beside each, how one is cut to its
 * numbers, and how a machine's copies and rows are let go of.
 * machine-conversations.ts writes them; the two workers read them as they read
 * any transcript file.
 *
 *   <data>/machine-conversations/<machine id>/<id>.copy.json
 *   <data>/machine-conversations/<machine id>/[rollout-]<uuid>.jsonl
 *
 * No name from a machine is a part of a path here: the folder is the id this
 * computer gave the machine, and each file's name is a digest.
 *
 * No default export (project convention).
 */
import { createHash } from 'crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { atomicWriteFileSync } from '../atomic-write'
import { USAGE_LINE_OF, type TranscriptFormat } from '../tokenomics/tk-parse'
import { codexConversationKey } from '../../shared/codex-conversation-key'

export const COPIES_DIR = 'machine-conversations'
/** The most of one file of a machine that is taken: what a carry of a conversation on this computer stops at (carried-journals.ts
 *  CARRY_MAX_BYTES). */
export const COPY_MAX_BYTES = 512 * 1024 * 1024
/** The most all the copies of one machine may hold. */
export const MACHINE_MAX_BYTES = 4 * COPY_MAX_BYTES
/** A line longer than this is passed over: neither worker reads one (their MAX_TICK_BYTES). */
export const COPY_LINE_MAX_BYTES = 16 * 1024 * 1024

export const copiesRoot = (dataDir: string): string => join(dataDir, COPIES_DIR)

/** The id the Machines page gave a machine (remote-helper/scripts.ts DID_RE). */
const DID_RE = /^[0-9a-f]{32}$/
const COPY_RE = /^(rollout-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/
const META_END = '.copy.json'
const KEEP_MODE = { file: 0o600, dir: 0o700 }

/** What is beside a copy. `taken`: how many bytes of the machine's file have been taken in; a copy cut to its numbers is shorter
 *  than that and is never fetched again for it. */
export interface CopyMeta {
  file: string
  format: TranscriptFormat
  /** Whose usage (tk-types TkAccountKey); '' not recorded. */
  accountKey: string
  taken: number
  rev: number
  /** Passing over a line longer than COPY_LINE_MAX_BYTES. */
  skipping: boolean
}

const uuidOf = (text: string): string => {
  const h = createHash('sha256').update(text, 'utf8').digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}
/** A file of a machine by its first line (or its first bytes): the id its copy and its note are kept under. The machine is part of
 *  it, so no file of one machine is ever taken as a file of another, or of this computer. */
export function copyId(did: string, format: TranscriptFormat, head: Buffer): string {
  return uuidOf(`${did}\n${format}\n${createHash('sha256').update(head).digest('hex')}`)
}
/** The copy's file name: a rollout's as the walk of rollouts takes it; `rev` for a file begun again. */
export function copyName(id: string, rev: number, format: TranscriptFormat): string {
  return `${format === 'codex-rollout' ? 'rollout-' : ''}${rev > 0 ? uuidOf(`${id}\n${rev}`) : id}.jsonl`
}

export function copyPath(root: string, did: string, file: string): string {
  if (!DID_RE.test(did) || !COPY_RE.test(file)) throw new Error('not a copy of a machine')
  return join(root, did, file)
}

export function readCopyMeta(root: string, did: string, id: string): CopyMeta | null {
  if (!DID_RE.test(did)) return null
  try {
    const m = JSON.parse(readFileSync(join(root, did, `${id}${META_END}`), 'utf8')) as CopyMeta
    const whole = (n: unknown): boolean => Number.isSafeInteger(n) && (n as number) >= 0
    if (!m || !COPY_RE.test(m.file) || !(m.format in USAGE_LINE_OF) || typeof m.accountKey !== 'string' || !whole(m.taken) || !whole(m.rev)) return null
    return m
  } catch { return null }
}

export function writeCopyMeta(root: string, did: string, id: string, meta: CopyMeta): void {
  mkdirSync(join(root, did), { recursive: true, mode: KEEP_MODE.dir })
  atomicWriteFileSync(join(root, did, `${id}${META_END}`), JSON.stringify(meta))
}

const names = (dir: string): string[] => { try { return readdirSync(dir) } catch { return [] } }
const machineDirs = (root: string): string[] => names(root).filter((n) => DID_RE.test(n))

/** Every copy there is, with what is beside it. */
export function listCopies(root: string): Array<{ did: string; path: string; meta: CopyMeta }> {
  const out: Array<{ did: string; path: string; meta: CopyMeta }> = []
  for (const did of machineDirs(root)) {
    for (const name of names(join(root, did))) {
      if (!name.endsWith(META_END)) continue
      const meta = readCopyMeta(root, did, name.slice(0, -META_END.length))
      if (meta) out.push({ did, path: join(root, did, meta.file), meta })
    }
  }
  return out
}

/** The bytes one machine's copies hold now. */
export function machineBytes(root: string, did: string): number {
  if (!DID_RE.test(did)) return 0
  let total = 0
  for (const name of names(join(root, did))) {
    try { total += statSync(join(root, did, name)).size } catch { /* gone */ }
  }
  return total
}

/** The lines of `text` (whole lines) as their numbers alone; `keep` says which are kept as they are. */
export function numbersOf(text: string, format: TranscriptFormat, keep: (line: string) => boolean = () => false): string {
  const out: string[] = []
  for (const line of text.split('\n')) {
    if (!line) continue
    const kept = keep(line) ? line : USAGE_LINE_OF[format](line)
    if (kept !== null) out.push(kept)
  }
  return out.length ? `${out.join('\n')}\n` : ''
}

/** Cut the copies of the conversations `keys` (codexConversationKey of a copy's name), or every copy, to their numbers, in place.
 *  What is written beside one while it is read is read again. */
export function cutCopies(root: string, keys: ReadonlySet<string> | null): number {
  let cut = 0
  for (const { path, meta } of listCopies(root)) {
    if (keys && !keys.has(codexConversationKey(meta.file))) continue
    const next = `${path}.cut`
    try {
      for (let pass = 0; pass < 4; pass++) {
        const before = readFileSync(path)
        writeFileSync(next, numbersOf(before.toString('utf8'), meta.format), { mode: KEEP_MODE.file })
        if (statSync(path).size !== before.length) continue
        renameSync(next, path)
        cut++
        break
      }
    } catch { /* no file yet, or held: nothing of this one is cut */ }
    finally { try { unlinkSync(next) } catch { /* renamed, or never made */ } }
  }
  return cut
}

/** The two stores that hold rows of a machine; each takes its own note. */
export type MachineStore = 'transcripts' | 'usage'

/** A machine's copies go now; with `rows`, each store is told to delete its rows of it the next time it looks. */
export function forgetMachineCopies(root: string, did: string, rows: boolean): void {
  if (!DID_RE.test(did)) return
  rmSync(join(root, did), { recursive: true, force: true, maxRetries: 3 })
  if (!rows) return
  mkdirSync(root, { recursive: true, mode: KEEP_MODE.dir })
  for (const store of ['transcripts', 'usage'] satisfies MachineStore[]) writeFileSync(join(root, `${store}.forget-${did}`), '', { mode: KEEP_MODE.file })
}

/** The machines `store` has been told to forget: `drop` deletes its rows of one, and the note goes once it has. */
export function takeForgotten(root: string, store: MachineStore, drop: (did: string) => void): number {
  const lead = `${store}.forget-`
  let done = 0
  for (const name of names(root)) {
    const did = name.startsWith(lead) ? name.slice(lead.length) : ''
    if (!DID_RE.test(did)) continue
    drop(did)
    try { unlinkSync(join(root, name)) } catch { /* taken again: deleting nothing is nothing */ }
    done++
  }
  return done
}
