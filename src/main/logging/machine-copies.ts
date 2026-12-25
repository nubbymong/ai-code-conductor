/**
 * The copies this computer keeps of conversations held on other machines
 * (2.1.3-beta.44): where they lie, what is beside each, how one is cut to its
 * numbers, and how a machine's copies and rows are let go of.
 * machine-conversations.ts writes them; the two workers read them as they read
 * any transcript file (what only they do is in machine-copies-worker.ts).
 * Nothing here waits for the drive: the main process calls it.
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
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'fs/promises'
import { join } from 'path'
import { atomicWriteFileDurable } from '../atomic-write'
import { USAGE_LINE_OF, type TranscriptFormat } from '../tokenomics/tk-parse'

export const COPIES_DIR = 'machine-conversations'
/** The most of one file of a machine that is taken: what a carry of a conversation on this computer stops at (carried-journals.ts
 *  CARRY_MAX_BYTES). */
export const COPY_MAX_BYTES = 512 * 1024 * 1024
/** The most all the copies of one machine may hold. */
export const MACHINE_MAX_BYTES = 4 * COPY_MAX_BYTES
/** A line longer than this is passed over: neither worker reads one (their MAX_TICK_BYTES). */
export const COPY_LINE_MAX_BYTES = 16 * 1024 * 1024
/** How many of the bytes taken last are read again before a file is read on, to know it is the file the copy is of. */
export const TAIL_BYTES = 1024

export const copiesRoot = (dataDir: string): string => join(dataDir, COPIES_DIR)

/** The id the Machines page gave a machine (remote-helper/scripts.ts DID_RE). */
export const DID_RE = /^[0-9a-f]{32}$/
const COPY_RE = /^(rollout-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/
export const META_END = '.copy.json'
/** Beside a copy that is still to be cut to its numbers. */
export const CUT_END = '.tocut'
export const KEEP_MODE = { file: 0o600, dir: 0o700 }

/** What is beside a copy. `taken`: how many bytes of the machine's file have been taken in; a copy cut to its numbers is shorter
 *  than that and is never fetched again for it. */
export interface CopyMeta {
  file: string
  format: TranscriptFormat
  /** Whose usage, from which byte of the copy on (tk-types TkAccountKey; '' not recorded), in order. */
  accounts: Array<[number, string]>
  /** The copy's own length. */
  len: number
  taken: number
  rev: number
  /** Passing over a line longer than COPY_LINE_MAX_BYTES. */
  skipping: boolean
  /** The digest of the last TAIL_BYTES taken (of all, if fewer); '' while nothing was taken. */
  tail: string
  /** The byte of the machine's file from which words may be kept: what lies before it is only ever numbers. */
  wordsFrom: number
  /** Last seen with indexing off for it: the next look with indexing on keeps words from the length the file has then. */
  seenOff: boolean
  /** On a conversation's note alone: its own id, and whose Index conversation logs switch its words go by. */
  conversation?: string
  provider?: string
  configId?: string
}

export const digestOf = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

const uuidOf = (text: string): string => {
  const h = createHash('sha256').update(text, 'utf8').digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}
/** The id a copy and its note are kept under. `of` names the file: a conversation by its own id, any other by its first line;
 *  `n` tells apart more than one file of the same name, in the order their copies were made. The machine is part of it, so no
 *  file of one machine is ever taken as a file of another, or of this computer. */
export function copyId(did: string, format: TranscriptFormat, of: string, n: number): string {
  return uuidOf(`${did}\n${format}\n${of}${n > 0 ? `\n${n}` : ''}`)
}
/** The copy's file name: a rollout's as the walk of rollouts takes it; `rev` for a file begun again. */
export function copyName(id: string, rev: number, format: TranscriptFormat): string {
  return `${format === 'codex-rollout' ? 'rollout-' : ''}${rev > 0 ? uuidOf(`${id}\n${rev}`) : id}.jsonl`
}

export function copyPath(root: string, did: string, file: string): string {
  if (!DID_RE.test(did) || !COPY_RE.test(file)) throw new Error('not a copy of a machine')
  return join(root, did, file)
}

/** The account the line that begins at byte `at` of a copy is filed under: the last noted from there or before. */
export function accountAt(accounts: ReadonlyArray<readonly [number, string]>, at: number): string {
  let key = ''
  for (const [from, account] of accounts) {
    if (from > at) break
    key = account
  }
  return key
}

/** What is beside a copy, from its text; null for anything else. */
export function metaOf(text: string): CopyMeta | null {
  try {
    const m = JSON.parse(text) as CopyMeta
    const whole = (n: unknown): boolean => Number.isSafeInteger(n) && (n as number) >= 0
    if (!m || !COPY_RE.test(m.file) || !(m.format in USAGE_LINE_OF) || !whole(m.len) || !whole(m.taken) || !whole(m.rev) || !whole(m.wordsFrom) || typeof m.tail !== 'string' || typeof m.seenOff !== 'boolean') return null
    if (!Array.isArray(m.accounts) || !m.accounts.every((a) => Array.isArray(a) && whole(a[0]) && typeof a[1] === 'string')) return null
    if (![m.conversation, m.provider, m.configId].every((v) => v === undefined || typeof v === 'string')) return null
    return m
  } catch { return null }
}

export async function readCopyMeta(root: string, did: string, id: string): Promise<CopyMeta | null> {
  if (!DID_RE.test(did)) return null
  try { return metaOf(await readFile(join(root, did, `${id}${META_END}`), 'utf8')) } catch { return null }
}

export async function writeCopyMeta(root: string, did: string, id: string, meta: CopyMeta): Promise<void> {
  await mkdir(join(root, did), { recursive: true, mode: KEEP_MODE.dir })
  await atomicWriteFileDurable(join(root, did, `${id}${META_END}`), JSON.stringify(meta))
}

/** The bytes one machine's copies hold now. */
export async function machineBytes(root: string, did: string): Promise<number> {
  if (!DID_RE.test(did)) return 0
  let total = 0
  for (const name of await readdir(join(root, did)).catch((): string[] => [])) {
    total += await stat(join(root, did, name)).then((s) => s.size, () => 0)
  }
  return total
}

/** Whether a copy of machine `did` is still to be cut. */
export async function hasCuts(root: string, did: string): Promise<boolean> {
  return DID_RE.test(did) && (await readdir(join(root, did)).catch((): string[] => [])).some((name) => name.endsWith(CUT_END))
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

/** The notes in folder `dir`, a machine's, by the id of each. */
export async function copyNotes(dir: string): Promise<Array<[string, CopyMeta]>> {
  const out: Array<[string, CopyMeta]> = []
  for (const name of await readdir(dir).catch((): string[] => [])) {
    const meta = name.endsWith(META_END) ? metaOf(await readFile(join(dir, name), 'utf8').catch(() => '')) : null
    if (meta) out.push([name.slice(0, -META_END.length), meta])
  }
  return out
}

/** In the folder of a machine that was left out: a conversation found there later with no note may hold words said meanwhile. */
const LEFT_OUT = 'left-out'
export const wasLeftOut = (root: string, did: string): Promise<boolean> => stat(join(root, did, LEFT_OUT)).then(() => true, () => false)

/** The two stores that hold rows of a machine; each takes its own note. */
export type MachineStore = 'transcripts' | 'usage'
export const forgetLead = (store: MachineStore): string => `${store}.forget-`

/** A machine's copies go now. With `rows` it is left out: each store is told to delete its rows of it the next time it looks, and
 *  the lengths noted of each conversation stay, in notes with no copy, so that ticked again nothing left out is taken as words.
 *  The folder is renamed before a store is told, so no copy is read again after; either name left by a stop is taken up. */
export async function forgetMachineCopies(root: string, did: string, rows: boolean): Promise<void> {
  if (!DID_RE.test(did)) return
  const folder = join(root, did)
  const gone = `${folder}.gone`
  const kept = new Map<string, CopyMeta>()
  /** Something was copied here, so there may be rows of it. */
  let held = false
  for (const dir of [gone, folder]) {
    const notes = new Map((await copyNotes(dir)).map(([id, meta]) => [`${id}${META_END}`, meta]))
    for (const name of await readdir(dir).catch((): string[] => [])) {
      const meta = notes.get(name)
      if (name !== LEFT_OUT && meta?.len !== 0) held = true
      if (!meta?.conversation) continue
      const id = name.slice(0, -META_END.length)
      kept.set(id, meta.taken ? { ...meta, file: copyName(id, meta.rev + 1, meta.format), rev: meta.rev + 1, accounts: [], len: 0, taken: 0, skipping: false, tail: '' } : meta)
    }
  }
  await rename(folder, gone).catch(() => {})
  if (rows && held) for (const store of ['transcripts', 'usage'] satisfies MachineStore[]) await writeFile(join(root, `${forgetLead(store)}${did}`), '', { mode: KEEP_MODE.file })
  for (const p of [folder, gone]) await rm(p, { recursive: true, force: true, maxRetries: 3 })
  if (!rows) return
  await mkdir(folder, { recursive: true, mode: KEEP_MODE.dir })
  await writeFile(join(folder, LEFT_OUT), '', { mode: KEEP_MODE.file })
  for (const [id, meta] of kept) await writeCopyMeta(root, did, id, meta)
}
