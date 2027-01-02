/**
 * The copies this computer keeps of conversations held on other machines
 * (2.1.3-beta.44): where they lie, what is beside each, how one is cut to its
 * numbers, and how a machine's copies and rows are let go of.
 * machine-conversations.ts writes and cuts them; the two workers read them as
 * they read any transcript file (what only they do is in
 * machine-copies-worker.ts). Nothing here waits for the drive: the main
 * process calls it.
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
export const COPY_RE = /^(rollout-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/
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
  /** Kept over a leave-out: what had been taken of the file it was of, by which the file is known again. */
  was?: { taken: number; tail: string }
  /** The bytes of the machine's file from and up to which lines are only ever numbers: said while its machine was left out. */
  never?: [number, number]
  /** When words of its conversation were last deleted here, by hand or by Keep for (this computer's clock). */
  deleted?: number
  /** The time of the last line judged by its time: a line that names none belongs to the one before it. */
  stamp?: number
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
    if (!m || !COPY_RE.test(m.file) || !(m.format in USAGE_LINE_OF) || !whole(m.len) || !whole(m.taken) || !whole(m.rev) || !whole(m.wordsFrom) || !whole(m.deleted ?? 0) || typeof m.tail !== 'string' || typeof m.seenOff !== 'boolean') return null
    if (!Array.isArray(m.accounts) || !m.accounts.every((a) => Array.isArray(a) && whole(a[0]) && typeof a[1] === 'string')) return null
    if (![m.conversation, m.provider, m.configId].every((v) => v === undefined || typeof v === 'string')) return null
    if (m.was !== undefined && !(whole(m.was?.taken) && typeof m.was.tail === 'string')) return null
    if (m.never !== undefined && !(Array.isArray(m.never) && m.never.every(whole))) return null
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

/** What a removal that did not finish left behind, each with its machine: every folder set aside, and, where `known` is the
 *  machines the record names, all that is kept of one it does not name. */
export const leftBehind = async (root: string, known: string[] | null): Promise<Array<[string, string]>> => (await readdir(root).catch(noneIfGone))
  .map((name): [string, string] => [name.replace(/\.(gone|words\.json)$/, ''), join(root, name)])
  .filter(([did, path]) => DID_RE.test(did) && (path.endsWith('.gone') || (!!known && !known.includes(did))))

/** The machines something is kept of here: a folder of copies, or a note of the switches. */
export const notedMachines = async (root: string): Promise<string[]> =>
  [...new Set((await readdir(root).catch((): string[] => [])).map((name) => name.replace(/\.words\.json$/, '')).filter((did) => DID_RE.test(did)))]

/** The machines with a folder of copies here. */
export const machineFolders = async (root: string): Promise<string[]> => (await readdir(root).catch((): string[] => [])).filter((did) => DID_RE.test(did))

/** A folder that is not there holds nothing; one that cannot be listed is not an empty one, and stops what asked. */
export function noneIfGone(err: unknown): string[] {
  const { code } = err as NodeJS.ErrnoException
  if (code === 'ENOENT' || code === 'ENOTDIR') return []
  throw err
}

/** Note every copy there is as one to be cut to its numbers (a note already there is kept); the machines of those. */
export async function noteAllCuts(root: string): Promise<string[]> {
  const dids = new Set<string>()
  const listed = (folder: string): Promise<string[]> => readdir(folder).catch(noneIfGone)
  for (const did of (await listed(root)).filter((name) => DID_RE.test(name))) {
    for (const name of await listed(join(root, did))) {
      if (!COPY_RE.test(name)) continue
      await writeFile(join(root, did, `${name}${CUT_END}`), '', { mode: KEEP_MODE.file, flag: 'wx' }).catch((err: NodeJS.ErrnoException) => { if (err.code !== 'EEXIST') throw err })
      dids.add(did)
    }
  }
  return [...dids]
}

/** A copy's numbers, each account of its note moved to where its lines then lie. */
async function numbersAlone(bytes: Buffer, meta: CopyMeta): Promise<{ text: string; len: number; accounts: Array<[number, string]> }> {
  const marks: Array<[number, string]> = meta.accounts[0]?.[0] === 0 ? meta.accounts : [[0, ''], ...meta.accounts]
  const accounts: Array<[number, string]> = []
  const out: string[] = []
  let len = 0
  let mark = 0
  let given = 0
  for (let start = 0, lines = 1; start < bytes.length; lines++) {
    const found = bytes.indexOf(10, start)
    const end = found < 0 ? bytes.length : found
    while (mark < marks.length && marks[mark][0] <= start) accounts.push([len, marks[mark++][1]])
    const cut = USAGE_LINE_OF[meta.format](bytes.toString('utf8', start, end))
    if (cut !== null) { out.push(`${cut}\n`); len += Buffer.byteLength(cut) + 1 }
    start = end + 1
    // The main process: its event loop is given back as a long copy is gone through, by lines and, for long ones, by bytes.
    if (lines % 500 === 0 || start - given >= 1024 * 1024) { given = start; await new Promise<void>((r) => setImmediate(r)) }
  }
  while (mark < marks.length) accounts.push([len, marks[mark++][1]])
  return { text: out.join(''), len, accounts }
}

/** Cut the noted copies of machine `did` to their numbers, in place. Called in that machine's own turn alone, so nothing is
 *  appended meanwhile. A note goes once its cut is done and the note beside the copy says the new length; what it is to say is
 *  kept in the cut's note first, so a cut that stopped half way is finished. A copy with no note beside it goes. */
export async function cutNoted(root: string, did: string): Promise<number> {
  if (!DID_RE.test(did)) return 0
  const folder = join(root, did)
  const noted = (await readdir(folder).catch((): string[] => [])).filter((name) => name.endsWith(CUT_END))
  if (!noted.length) return 0
  const notes = new Map((await copyNotes(folder)).map(([id, meta]) => [meta.file, { id, meta }]))
  let cut = 0
  for (const name of noted) {
    const note = join(folder, name)
    const path = note.slice(0, -CUT_END.length)
    const of = notes.get(name.slice(0, -CUT_END.length))
    try {
      const size = of ? await stat(path).then((s) => s.size, () => null) : null
      if (!of || size === null) {
        await rm(path, { force: true })
        await rm(note, { force: true })
        continue
      }
      let next: (Pick<CopyMeta, 'len' | 'accounts'> & { at?: number }) | null = null
      try { next = JSON.parse(await readFile(note, 'utf8')) } catch { /* noted with no time, and not begun */ }
      if (!next || size !== next.len) {
        const { text, len, accounts } = await numbersAlone((await readFile(path)).subarray(0, of.meta.len), of.meta)
        next = { at: next?.at, len, accounts }
        await writeFile(`${path}.cut`, text, { mode: KEEP_MODE.file })
        await writeFile(note, JSON.stringify(next), { mode: KEEP_MODE.file })
        await rename(`${path}.cut`, path)
      }
      const { at = 0, ...shorter } = next
      await writeCopyMeta(root, did, of.id, { ...of.meta, ...shorter, ...(at ? { deleted: Math.max(at, of.meta.deleted ?? 0) } : {}) })
      await rm(note, { force: true })
      cut++
    } catch { /* held by another program: the note stands, and is taken up again */ }
    finally { await rm(`${path}.cut`, { force: true }).catch(() => {}) }
  }
  return cut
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

/** Kept beside a machine's folder: what was off at the last start or save that looked, when words were last switched on for it,
 *  when everything here was last deleted (this computer's clock), and how far the machine's clock has been seen to be ahead. */
export interface WordsNote { off: string[]; since: number; deleted: number; lead: number }
const wordsPath = (root: string, did: string): string => join(root, `${did}.words.json`)
/** As kept; with none, nothing was ever off. One that does not read counts everything until now as said before. */
export async function readWords(root: string, did: string): Promise<WordsNote> {
  try {
    const kept = JSON.parse(await readFile(wordsPath(root, did), 'utf8')) as Partial<WordsNote>
    return { off: Array.isArray(kept.off) ? kept.off : [], since: Number(kept.since) || 0, deleted: Number(kept.deleted) || 0, lead: Number(kept.lead) || 0 }
  } catch (err) { return { off: [], since: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 0 : Date.now(), deleted: 0, lead: 0 } }
}
export async function writeWords(root: string, did: string, note: WordsNote): Promise<void> {
  const [path, text] = [wordsPath(root, did), JSON.stringify(note)]
  // A note that would not change is not written again.
  if (await readFile(path, 'utf8').catch(() => '') === text) return
  await mkdir(root, { recursive: true, mode: KEEP_MODE.dir })
  await atomicWriteFileDurable(path, text)
}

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
      if (meta?.len !== 0) held = true
      if (!meta?.conversation) continue
      const id = name.slice(0, -META_END.length)
      kept.set(id, meta.taken ? { ...meta, file: copyName(id, meta.rev + 1, meta.format), rev: meta.rev + 1, accounts: [], len: 0, taken: 0, skipping: false, tail: '', stamp: undefined, was: { taken: meta.taken, tail: meta.tail } } : meta)
    }
  }
  await rename(folder, gone).catch(() => {})
  if (rows && held) for (const store of ['transcripts', 'usage'] satisfies MachineStore[]) await writeFile(join(root, `${forgetLead(store)}${did}`), '', { mode: KEEP_MODE.file })
  for (const p of [folder, gone]) await rm(p, { recursive: true, force: true, maxRetries: 3 })
  if (!rows) return rm(wordsPath(root, did), { force: true })
  for (const [id, meta] of kept) await writeCopyMeta(root, did, id, meta)
}
