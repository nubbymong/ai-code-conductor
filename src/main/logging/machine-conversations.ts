/**
 * The conversations of tabs on other machines, copied to this computer as they
 * run (2.1.3-beta.44), through the two reads a session's helper connection has
 * (`conversation.list`, `conversation.read`; docs/remote/helper-protocol.md
 * section 15). The copies (machine-copies.ts) are read by the two workers as
 * any transcript is.
 *
 * A machine is asked at a turn's end, a sub-agent's end and when a tab's
 * connection to its holder is there, at a launch or an attach, and at no other
 * time: no timer. One answer is waited for at a time
 * from a machine; a tab already waiting is not asked for twice.
 *
 * What is kept is decided as for a conversation here (should-register-run.ts):
 * with indexing on, the file byte for byte; with it off and Tokenomics on, the
 * lines the numbers come from; with both off, only the files' lengths are
 * noted, so that what was said then is never taken later; with the machine left
 * out, nothing is asked. Indexing switched off stops a tab's words at once, and
 * switched on counts for a tab started after it, as on this computer. An
 * agent's file, or a file beside, is only ever numbers: nothing reads words
 * from one here.
 *
 * No default export (project convention).
 */
import { appendFile, mkdir, rm, stat, truncate } from 'fs/promises'
import { dirname, join } from 'path'
import type { ConversationEntry, ConversationFiles } from '../session-helper/protocol'
import { CONVERSATION_READ_MAX } from '../session-helper/protocol'
import type { RemoteSignalDeps } from '../remote-helper/signals'
import { SESSION_LINE_OF, USAGE_LINE_OF, forkedFromOf, type TranscriptFormat } from '../tokenomics/tk-parse'
import { tkAccountKey, type TkProvider } from '../tokenomics/tk-types'
import { PROVIDER_IDS } from '../../shared/providers/ids'
import { shouldRegisterRun } from './should-register-run'
import {
  COPY_LINE_MAX_BYTES, COPY_MAX_BYTES, CUT_END, DID_RE, MACHINE_MAX_BYTES, TAIL_BYTES, copiesRoot, copyId, copyName, copyPath, digestOf,
  copyNotes, cutNoted, forgetMachineCopies, leftBehind, machineBytes, machineFolders, noteAllCuts, notedMachines, readCopyMeta, readWords, writeCopyMeta, writeWords, type CopyMeta, type WordsNote,
} from './machine-copies'
import type { RunStartMeta } from './log-supervisor'

/** A conversation listed with its own id: the one file words are read from. */
const holdsWords = (entry: ConversationEntry): boolean => entry.kind === 'conversation' && entry.id !== null

/** The hook events a conversation is asked for at: a turn ended, a sub-agent ended. */
const ASK_AT: ReadonlySet<string> = new Set(['Stop', 'StopFailure', 'SubagentStop'])
/** The most of a file read to tell which file it is: its first line, or this much of it. */
const HEAD_BYTES = 4096
/** The most a machine's clock is taken to be ahead of this computer's. */
const LEAD_MAX_MS = 24 * 60 * 60 * 1000
const NOTHING = Buffer.alloc(0)
/** When the record on a line was written (epoch ms); 0 where it names no time. */
function stampOf(line: string): number {
  try { return Date.parse((JSON.parse(line) as { timestamp: string }).timestamp) || 0 } catch { return 0 }
}
/** The first time any of these lines names; 0 with none. */
function firstStamp(lines: string): number {
  for (const line of lines.split('\n')) { const at = stampOf(line); if (at) return at }
  return 0
}
/** Whether the copy at `path` is noted as still to be cut: nothing is appended beside one. */
const toCut = (path: string): Promise<boolean> => stat(`${path}${CUT_END}`).then(() => true, () => false)

/** What this computer knows of a tab on another machine: nothing here comes from the machine. */
export interface MachineTab {
  appId: string
  /** The machine's id, as the Machines page gave it. */
  did: string
  provider: string
  /** Which of the two formats the tab's assistant writes (its package's word). */
  format: TranscriptFormat
  /** The folder it works in there. */
  cwd: string
  configId?: string
  configLabel: string
  profileId?: string
  /** Whose usage (tk-types TkAccountKey); '' not recorded. */
  accountKey: string
}

type Settings = { loggingEnabled?: boolean; loggingConsentSeen?: boolean; loggingConsentVersion?: number; loggingOffProviders?: unknown; loggingSubagents?: boolean; transcriptsMachinesOff?: unknown }

/** The machines Settings leaves out of Transcripts and Tokenomics. */
export function leftOutMachines(settings: Settings): string[] {
  const list = settings.transcriptsMachinesOff
  return Array.isArray(list) ? list.filter((did): did is string => typeof did === 'string') : []
}

export interface MachineConversationsDeps {
  dataDir(): string
  /** The reads of a tab's connection, while it is attached to a holder that gives conversations. */
  files(appId: string): ConversationFiles | undefined
  settings(): Settings
  /** The saved config's own Index conversation logs switch is off. */
  configOff(configId: string | undefined, provider: string): boolean
  /** Every saved config: a conversation on a machine goes by the switches of the config its tab was started from. */
  configIds(): string[]
  /** Every machine the Machines page's record names; null where it could not be read. */
  machines(): string[] | null
  usageOn(): boolean
  /** The transcripts worker's supervisor; null while logging is off for this run of the app. */
  transcripts(): {
    runStart(meta: RunStartMeta): void
    runEnd(sessionId: string, ts: number, status: string): void
    bindTranscript(sessionId: string, path: string, confidence: 'exact', sourceVersion: string | undefined, format: TranscriptFormat, identity: string): void
    query(kind: string, args: Record<string, unknown>): Promise<unknown[]>
  } | null
  /** The account a tab runs on, and when it was last said (sessions/session-directory.ts accountOf, accountWrittenAt). */
  account(appId: string): { at: number; id: string | null }
  /** A tab's `full` changed: the window is told. */
  changed(appId: string): void
  log(line: string): void
  now(): number
  copyMax?: number
  machineMax?: number
  lineMax?: number
}

interface Tab extends MachineTab {
  /** Entry number to copy id, for the holder's session as last started. */
  ids: Map<number, string>
  queued: boolean
  over: boolean
  full: boolean
  run: boolean
  bound: string | null
  /** Indexing was off for this tab at its start, or has been since: it keeps no word until it is started again. */
  quiet: boolean
  /** When the tab's account was last said as its watch began. */
  saidAt: number
  /** What the machine's copies held when an append no longer fitted: nothing more is asked while they hold that much. */
  capped?: number
  /** The size each listed file (by its number), or conversation noted with indexing off (by id), had when last seen to. */
  seen: Map<number | string, number>
}

export type MachineConversations = ReturnType<typeof createMachineConversations>

let app: MachineConversations | null = null
/** The app's one, made by src/main/index.ts once its services are there. */
export function setAppMachineConversations(made: MachineConversations): void { app = made }
export const appMachineConversations = (): MachineConversations | null => app

export function createMachineConversations(deps: MachineConversationsDeps) {
  const tabs = new Map<string, Tab>()
  /** One chain per machine, so one answer is waited for at a time. */
  const chains = new Map<string, Promise<void>>()
  /** The machines left out as last applied, so one newly left out is let go of once. */
  let applied: ReadonlySet<string> = new Set()
  const copyMax = deps.copyMax ?? COPY_MAX_BYTES
  const machineMax = deps.machineMax ?? MACHINE_MAX_BYTES
  const lineMax = deps.lineMax ?? COPY_LINE_MAX_BYTES
  /** What each machine's copies hold, read from the drive once and counted on; let go of where a file goes. */
  const totals = new Map<string, number>()
  /** When everything here was last deleted, in this run of the app. */
  let deletedAt = 0
  const saveWords = (did: string, note: WordsNote): Promise<void> => writeWords(root(), did, { ...note, deleted: Math.max(note.deleted, deletedAt) })

  const root = (): string => copiesRoot(deps.dataDir())
  const leftOut = (did: string): boolean => leftOutMachines(deps.settings()).includes(did)
  /** What the switches say of a conversation's words. */
  const switchedOn = (of: { configId?: string; provider: string }, settings: Settings): boolean => shouldRegisterRun(
    { provider: of.provider as 'claude' | 'codex', ...(deps.configOff(of.configId, of.provider) ? { loggingEnabled: false } : {}) },
    settings,
  )
  const wordsOn = (of: { configId?: string; provider: string }): boolean => deps.transcripts() !== null && switchedOn(of, deps.settings())

  /** What is off now that a conversation of machine `did` could go by: an assistant's switch, a saved config's own, this run having
   *  no log service, the machine left out. */
  function offFor(did: string): string[] {
    const settings = deps.settings()
    return [
      ...PROVIDER_IDS.filter((provider) => !switchedOn({ provider }, settings)),
      ...deps.configIds().flatMap((id) => PROVIDER_IDS.filter((provider) => deps.configOff(id, provider)).map((provider) => `${id} ${provider}`)),
      ...(leftOutMachines(settings).includes(did) ? ['left-out'] : []),
      ...(deps.transcripts() ? [] : ['run']),
    ]
  }
  /** Keep, at the app's start, at a save and at a tab's start: what is off now, and the time of the last one that no longer is. */
  function noteSwitches(did: string): void {
    const off = offFor(did)
    const now = deps.now()
    queueOn(did, 'switches', async () => {
      const had = await readWords(root(), did)
      await saveWords(did, { ...had, off, since: had.off.some((o) => !off.includes(o)) ? now : had.since })
    })
  }

  function endRun(t: Tab, status: string): void {
    if (t.run) deps.transcripts()?.runEnd(t.appId, deps.now(), status)
    t.run = false
    t.bound = null
  }

  /** Whether a tab's words are kept now. Off ends its run, and it stays off for that start of the tab. */
  function follow(t: Tab): boolean {
    if (!t.quiet && !wordsOn(t)) {
      t.quiet = true
      endRun(t, 'exited')
    }
    return !t.quiet
  }

  /** The note of a copy of which nothing was taken yet; on a conversation's, what its words go by. */
  const fresh = (t: Tab, id: string, conversation: string | null): CopyMeta => ({
    file: copyName(id, 0, t.format), format: t.format, accounts: [], len: 0, taken: 0, rev: 0, skipping: false, tail: '', wordsFrom: 0, seenOff: false,
    ...(conversation ? { conversation, provider: t.provider, ...(t.configId ? { configId: t.configId } : {}) } : {}),
  })

  /** The notes of a conversation's copies. */
  async function notesOf(t: Tab, conversation: string): Promise<CopyMeta[]> {
    const notes: CopyMeta[] = []
    for (let meta; (meta = await readCopyMeta(root(), t.did, copyId(t.did, t.format, `c:${conversation}`, notes.length))); ) notes.push(meta)
    return notes
  }
  /** Whether words of a conversation were left out of any file of it. */
  const partial = async (t: Tab, conversation: string): Promise<boolean> => (await notesOf(t, conversation)).some((m) => m.seenOff || m.wordsFrom > 0 || !!m.was || !!m.never)

  /** Whose usage what the tab says now is: its account as the app last said it since the tab began (a sign-in inside it moves it),
   *  or, until then, the one it was started on. */
  const accountNow = (t: Tab): string => {
    const said = deps.account(t.appId)
    return said.at > t.saidAt ? tkAccountKey(t.provider as TkProvider, said.id) : t.accountKey
  }

  /** While a tab's words are off, each listed conversation is noted as seen so, with its length: no byte of a file is read. Every
   *  copy of it is noted, and a first one is made for a conversation with none. */
  async function noteOff(t: Tab, entries: ConversationEntry[]): Promise<void> {
    const sizes = new Map<string, number>()
    for (const e of entries) if (holdsWords(e)) sizes.set(e.id!, Math.max(sizes.get(e.id!) ?? 0, e.size))
    for (const [conversation, size] of sizes) {
      const of = `c:${conversation}`
      if (t.seen.get(of) === size) continue
      t.seen.set(of, size)
      for (let n = 0; ; n++) {
        const id = copyId(t.did, t.format, of, n)
        const meta = await readCopyMeta(root(), t.did, id)
        if (!meta) {
          if (n === 0) await writeCopyMeta(root(), t.did, id, { ...fresh(t, id, conversation), seenOff: true, wordsFrom: size })
          break
        }
        if (!meta.seenOff || meta.wordsFrom !== size) await writeCopyMeta(root(), t.did, id, { ...meta, seenOff: true, wordsFrom: size })
      }
    }
  }

  /** Words switched off while a tab runs: what it has copies of is noted so at once, so that switching on again before its next
   *  turn counts the time between as off. */
  async function noteOffKnown(t: Tab): Promise<void> {
    for (const id of t.ids.values()) {
      const meta = await readCopyMeta(root(), t.did, id)
      if (meta && !meta.seenOff) await writeCopyMeta(root(), t.did, id, { ...meta, seenOff: true })
    }
  }

  /** Words switched off where no tab reads a conversation (closed, not connected, its machine left out) are noted on what is kept
   *  of it, by the switches its own words go by. */
  async function markOff(did: string, settings: Settings): Promise<void> {
    for (const [id, meta] of await copyNotes(join(root(), did))) {
      if (meta.conversation && !meta.seenOff && !switchedOn({ configId: meta.configId, provider: meta.provider ?? '' }, settings)) await writeCopyMeta(root(), did, id, { ...meta, seenOff: true })
    }
  }

  function full(t: Tab): void {
    if (t.full) return
    t.full = true
    deps.changed(t.appId)
  }

  /** Append the whole lines a machine gave to the copy, as words or as numbers, and tell Transcripts of words. A line that
   *  begins in the machine's file before `wordsFrom`, or was written before everything here was deleted (`deleted`, by the
   *  machine's clock), is numbers only. Says how many bytes the copy grew by; nothing was appended when that is more than `room`
   *  (null) or the copy was noted to be cut meanwhile (undefined). */
  async function keep(t: Tab, entry: ConversationEntry, path: string, lines: Buffer, meta: CopyMeta, room: number, deleted: () => number): Promise<number | null | undefined> {
    const at = meta.taken
    const { wordsFrom, never } = meta
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    // Longer than its note says: an append whose note was never written (the app stopped), taken again here.
    if (await stat(path).then((s) => s.size, () => 0) > meta.len) await truncate(path, meta.len)
    // The switches are read after that wait, so they are the ones in force as the bytes are handed over.
    const words = holdsWords(entry) && follow(t)
    let out: Buffer | string = lines
    let said = words
    const cut = deleted()
    if (!words || at < wordsFrom || lines.length > lineMax || cut || (never && at < never[1])) {
      const numbers = deps.usageOn()
      const kept: string[] = []
      said = false
      let stamp = meta.stamp ?? 0
      for (let start = 0, end = lines.indexOf(10); end >= 0; start = end + 1, end = lines.indexOf(10, start)) {
        // A line past the bound of one line is passed over: neither worker reads it.
        const line = end - start > lineMax ? '' : lines.toString('utf8', start, end)
        if (!line) continue
        // A line that names no time is as old as the one before it.
        if (cut) stamp = stampOf(line) || stamp
        if (words && at + start >= wordsFrom && stamp >= cut && !(never && at + start >= never[0] && at + start < never[1])) { kept.push(line); said = true; continue }
        const number = (numbers ? USAGE_LINE_OF : SESSION_LINE_OF)[t.format](line)
        if (number !== null) kept.push(number)
      }
      meta.stamp = stamp || undefined
      out = kept.length ? `${kept.join('\n')}\n` : ''
    }
    if (!out.length) return 0
    const size = Buffer.byteLength(out)
    if (size > room) return null
    if (await toCut(path)) return undefined
    await appendFile(path, out, { mode: 0o600 })
    if (said) await tell(t, path)
    return size
  }

  /** Transcripts is told of a tab's run and of the copy it now writes, as a spawn and a binder tell it of a local one. */
  async function tell(t: Tab, path: string): Promise<void> {
    const file = await stat(path, { bigint: true })
    // Asked after that wait: the tab may have ended, its machine been left out or its words switched off meanwhile.
    const transcripts = deps.transcripts()
    if (!transcripts || t.over || leftOut(t.did) || !follow(t)) return
    if (!t.run) {
      transcripts.runStart({
        sessionId: t.appId, configId: t.configId, configLabel: t.configLabel, projectCwd: t.cwd, profileId: t.profileId,
        provider: t.provider, startedAt: deps.now(), machine: t.did, ...(deps.settings().loggingSubagents === false ? { subagents: false } : {}),
      })
      t.run = true
    }
    if (t.bound === path) return
    transcripts.bindTranscript(t.appId, path, 'exact', undefined, t.format, `${file.dev}:${file.ino}`)
    t.bound = path
  }

  /** Whether a listed file is the one the copy with note `meta` is of: what was taken last is there as it was. */
  async function isOf(files: ConversationFiles, gen: number, entry: ConversationEntry, meta: CopyMeta): Promise<boolean> {
    const { taken, tail } = meta.was ?? meta
    if (entry.size < taken) return false
    const want = Math.min(TAIL_BYTES, taken)
    if (!want) return true
    const { bytes } = await files.read({ gen, n: entry.n, from: taken - want, max: want })
    return bytes.length === want && digestOf(bytes) === tail
  }

  /** The copy of each listed file that has none named yet: a conversation by its own id, any other file by its first line. */
  async function place(t: Tab, files: ConversationFiles, gen: number, entries: ConversationEntry[]): Promise<void> {
    const wanted = new Map<string, ConversationEntry[]>()
    for (const entry of entries) {
      if (t.ids.has(entry.n)) continue
      let of = `c:${entry.id}`
      if (!holdsWords(entry)) {
        const head = (await files.read({ gen, n: entry.n, from: 0, max: HEAD_BYTES })).bytes
        const line = head.indexOf(10)
        if (t.over || leftOut(t.did)) return
        // The first line is not finished yet: asked again at the next turn.
        if (!head.length || (line < 0 && entry.size < HEAD_BYTES)) continue
        of = `h:${digestOf(line < 0 ? head : head.subarray(0, line))}`
      }
      const same = wanted.get(of)
      if (same) same.push(entry)
      else wanted.set(of, [entry])
    }
    // A copy another tab of the machine is writing is this file's only where what was taken of it is there as it was: two tabs
    // on one file share one copy, two files of one conversation keep a copy each.
    const used = new Set(ofMachine(t.did).flatMap((other) => [...other.ids.values()]))
    const give = (entry: ConversationEntry, id: string): void => { used.add(id); t.ids.set(entry.n, id) }
    for (const [of, left] of wanted) {
      const made: Array<{ id: string; meta: CopyMeta }> = []
      for (;;) {
        const id = copyId(t.did, t.format, of, made.length)
        const meta = await readCopyMeta(root(), t.did, id)
        if (!meta) break
        made.push({ id, meta })
      }
      const free = made.filter((c) => !used.has(c.id))
      const mine = new Set(t.ids.values())
      // Each copy goes to the file it matches, the longest first (a file may have grown out of another); a file that matches
      // none takes a number of its own, so no copy is begun over with another file's bytes.
      for (const c of [...free, ...made.filter((c) => c.meta.taken && used.has(c.id) && !mine.has(c.id))].sort((a, b) => b.meta.taken - a.meta.taken)) {
        for (const entry of left) {
          if (!await isOf(files, gen, entry, c.meta)) continue
          give(entry, c.id)
          left.splice(left.indexOf(entry), 1)
          break
        }
      }
      // The others take the next numbers after the copies there are.
      let n = made.length
      for (const entry of left) {
        while (used.has(copyId(t.did, t.format, of, n))) n++
        give(entry, copyId(t.did, t.format, of, n++))
      }
    }
  }

  /** Take what one listed file has that its copy has not; `held` is what the machine's copies hold, counted on as they grow;
   *  `when` words were last switched on for the machine, and words last deleted here (everything, or `own`: this conversation's),
   *  by the machine's clock. */
  async function take(t: Tab, files: ConversationFiles, gen: number, entry: ConversationEntry, held: { bytes: number; max: number }, when: { since: number; deleted: (own: number) => number }): Promise<void> {
    const base = root()
    const id = t.ids.get(entry.n)
    if (!id) return
    const conversation = holdsWords(entry) ? entry.id : null
    const made = await readCopyMeta(base, t.did, id)
    let meta: CopyMeta = made ?? fresh(t, id, conversation)
    // A conversation goes by the switches of the config it is on now: noted also where nothing new is read.
    if (conversation && made && (made.configId !== t.configId || made.provider !== t.provider)) await writeCopyMeta(base, t.did, id, meta = { ...meta, provider: t.provider, configId: t.configId })
    // Kept over a leave-out, and given to its own file alone (place()): what had been taken is words again, and what is after
    // it, up to the length the file has now, numbers.
    if (meta.was) {
      const { was, ...rest } = meta
      meta = { ...rest, never: [Math.min(rest.never?.[0] ?? was.taken, was.taken), entry.size] }
      await writeCopyMeta(base, t.did, id, meta)
    }
    // A file with no note yet may hold words said while they were left out, where another file of the conversation has some
    // left out.
    if (conversation && !made && await partial(t, conversation)) meta.seenOff = true
    // A copy that holds nothing takes on the time the conversation's words were deleted, from any copy of it.
    if (conversation && !meta.len) meta.deleted = Math.max(0, ...(await notesOf(t, conversation)).map((m) => m.deleted ?? 0)) || undefined
    // The first look with words on after they were left out: what the file holds so far is only ever numbers.
    const fromHere = async (): Promise<void> => {
      if (!conversation || !meta.seenOff || !follow(t)) return
      meta = { ...meta, seenOff: false, wordsFrom: entry.size }
      await writeCopyMeta(base, t.did, id, meta)
    }
    await fromHere()
    /** Shorter or replaced there: taken again from its start, under a new name. Where another copy of the conversation is
     *  this file already, the file goes on into that one, and this one is left as it is. */
    const again = async (): Promise<boolean> => {
      for (let n = 0, other, m; conversation && (m = await readCopyMeta(base, t.did, other = copyId(t.did, t.format, `c:${conversation}`, n))); n++) {
        if (other !== id && m.taken && await isOf(files, gen, entry, m)) { t.ids.set(entry.n, other); await take(t, files, gen, entry, held, when); return false }
      }
      await rm(copyPath(base, t.did, meta.file), { force: true })
      totals.delete(t.did)
      const seenOff = meta.seenOff || (!!conversation && await partial(t, conversation))
      meta = { ...meta, file: copyName(id, meta.rev + 1, t.format), rev: meta.rev + 1, accounts: [], len: 0, taken: 0, skipping: false, tail: '', seenOff, never: undefined, stamp: undefined }
      await writeCopyMeta(base, t.did, id, meta)
      await fromHere()
      return true
    }
    if (entry.size < meta.taken && !await again()) return
    const end = Math.min(entry.size, copyMax)
    let pending: Buffer = NOTHING
    /** The bytes taken last; null until the first read has shown them again. */
    let last: Buffer | null = null
    const took = (bytes: Buffer): void => {
      if (!bytes.length) return
      meta.taken += bytes.length
      last = Buffer.from(Buffer.concat([last ?? NOTHING, bytes.subarray(-TAIL_BYTES)]).subarray(-TAIL_BYTES))
      meta.tail = digestOf(last)
    }
    while (meta.taken + pending.length < end) {
      const back: number = last === null ? Math.min(TAIL_BYTES, meta.taken) : 0
      const from = meta.taken + pending.length - back
      let { bytes } = await files.read({ gen, n: entry.n, from, max: Math.min(CONVERSATION_READ_MAX, end - from) })
      // The tab may have closed, or its machine been left out, while the machine answered.
      if (!bytes.length || t.over || leftOut(t.did)) break
      if (last === null) {
        if (back && digestOf(bytes.subarray(0, back)) !== meta.tail) { if (await again()) continue; return }
        last = Buffer.from(bytes.subarray(0, back))
        bytes = bytes.subarray(back)
      }
      let chunk = pending.length ? Buffer.concat([pending, bytes]) : bytes
      if (meta.skipping) {
        const line = chunk.indexOf(10)
        took(line < 0 ? chunk : chunk.subarray(0, line + 1))
        chunk = line < 0 ? NOTHING : chunk.subarray(line + 1)
        meta.skipping = line < 0
      }
      const whole = chunk.lastIndexOf(10) + 1
      // A file of which nothing is kept yet, begun before words were last switched on (or naming no time), or forked from a
      // conversation with words left out, starts its words where it now ends.
      if (conversation && whole && !meta.rev && !meta.len && !meta.wordsFrom) {
        const text = chunk.toString('utf8', 0, whole)
        const forked = forkedFromOf(text)
        if ((when.since && firstStamp(text) < when.since) || (forked && await partial(t, forked))) meta.wordsFrom = entry.size
      }
      // In a file new here or begun over, what was written before words were last switched on is numbers, wherever it lies.
      const cut = (): number => Math.max(when.deleted(meta.deleted ?? 0), !made || (meta.rev && !meta.never) ? when.since : 0)
      const added = whole ? await keep(t, entry, copyPath(base, t.did, meta.file), chunk.subarray(0, whole), meta, held.max - held.bytes, cut) : 0
      // Taken at the next look, after the cut.
      if (added === undefined) return
      if (added === null) {
        t.capped = held.max = held.bytes
        return full(t)
      }
      if (added) {
        const account = accountNow(t)
        if (meta.accounts[meta.accounts.length - 1]?.[1] !== account) meta.accounts = [...meta.accounts, [meta.len, account]]
        meta.len += added
        held.bytes += added
      }
      took(chunk.subarray(0, whole))
      pending = chunk.subarray(whole)
      if (pending.length > lineMax) {
        took(pending)
        pending = NOTHING
        meta.skipping = true
      }
      await writeCopyMeta(base, t.did, id, meta)
      if (held.bytes >= held.max) return full(t)
    }
    if (entry.size > copyMax && meta.taken + pending.length >= copyMax) {
      // Nothing more of this file is asked for: the line the bound falls in is let go.
      took(pending)
      await writeCopyMeta(base, t.did, id, meta)
      full(t)
    }
    t.seen.set(entry.n, entry.size)
  }

  async function look(t: Tab): Promise<void> {
    t.queued = false
    if (t.over || leftOut(t.did)) return
    // A copy a delete left to be cut is cut before anything is appended.
    if (await cutNoted(root(), t.did)) totals.delete(t.did)
    const bytes = totals.get(t.did) ?? await machineBytes(root(), t.did)
    // Room was made since an append did not fit.
    if (t.capped !== undefined && bytes < t.capped) t.capped = undefined
    const held = { bytes, max: t.capped ?? machineMax }
    totals.set(t.did, held.bytes)
    if (held.bytes >= held.max) {
      full(t)
      // With words off the lengths are still noted.
      if (follow(t)) return
    }
    const files = deps.files(t.appId)
    if (!files) return
    const listing = await files.list()
    if (t.over || leftOut(t.did)) return
    const words = follow(t)
    if (!words) await noteOff(t, listing.entries)
    if ((!words && !deps.usageOn()) || held.bytes >= held.max) return
    // Oldest first, so the conversation written last is the one Transcripts is on. A file that is only ever numbers is not
    // asked for without Tokenomics.
    const entries = listing.entries.filter((e) => (holdsWords(e) || deps.usageOn()) && t.seen.get(e.n) !== e.size).sort((a, b) => a.time - b.time || a.n - b.n)
    await place(t, files, listing.gen, entries)
    // A record's time is the machine's clock: how far that is ahead has shown in the times of its files.
    const note = await readWords(root(), t.did)
    const lead = Math.min(LEAD_MAX_MS, Math.max(note.lead, ...listing.entries.map((e) => e.time - deps.now())))
    if (lead > note.lead) await saveWords(t.did, { ...note, lead })
    const when = { since: note.since && note.since + lead, deleted: (own: number) => { const at = Math.max(note.deleted, deletedAt, own); return at && at + lead } }
    for (const entry of entries) {
      if (t.over || leftOut(t.did)) return
      if (held.bytes >= held.max) return full(t)
      await take(t, files, listing.gen, entry, held, when)
      // Counted on as the copies grew; a copy begun again let the count go.
      if (totals.has(t.did)) totals.set(t.did, held.bytes)
    }
    // Room, and everything listed taken to its end: the tab is too large to copy no longer.
    if (t.full && held.bytes < held.max && listing.entries.every((e) => e.size <= copyMax) && entries.every((e) => t.seen.get(e.n) === e.size)) {
      t.full = false
      deps.changed(t.appId)
    }
  }

  /** `work` in its turn on machine `did`, after what is already asked of it: the one writer of that machine's copies. */
  function queueOn(did: string, whose: string, work: () => Promise<unknown>): void {
    const next = (chains.get(did) ?? Promise.resolve()).then(work).then(() => {})
      // The error's kind only: a machine's own words are never logged.
      .catch((err: unknown) => { deps.log(`[machine-conversations] ${whose}: not read (${(err as { code?: string })?.code ?? (err as Error)?.name ?? 'error'})`) })
    chains.set(did, next)
  }
  const queue = (t: Tab, work: () => Promise<void>): void => queueOn(t.did, t.appId, work)

  function ask(t: Tab): void {
    if (t.queued || t.over || leftOut(t.did)) return
    t.queued = true
    queue(t, () => look(t))
  }

  const ofMachine = (did: string): Tab[] => [...tabs.values()].filter((t) => t.did === did)

  /** The noted copies of these machines are cut, each machine's in its own turn. */
  function cut(dids: string[]): void {
    for (const did of dids) if (DID_RE.test(did)) queueOn(did, 'cut', async () => { await cutNoted(root(), did); totals.delete(did) })
  }

  return {
    /** A tab's signals, watched: what starts, ends a turn or ends there is seen here too. */
    watch(signals: RemoteSignalDeps, facts: MachineTab): RemoteSignalDeps {
      const before = tabs.get(facts.appId)
      if (before) { before.over = true; endRun(before, 'exited') }
      const t: Tab = {
        ...facts, ids: new Map(), queued: false, over: false, full: false, run: false, bound: null, quiet: false, seen: new Map(),
        saidAt: deps.account(facts.appId).at,
      }
      tabs.set(t.appId, t)
      noteSwitches(t.did)
      follow(t)
      return {
        ...signals,
        started: (appId, kind, machineId) => {
          signals.started?.(appId, kind, machineId)
          if (appId !== t.appId) return
          // Another start of the tab: the holder numbers its files afresh, and Transcripts may have ended the run at its spawn.
          t.ids.clear()
          t.seen.clear()
          t.run = false
          t.bound = null
        },
        event: (appId, e) => {
          signals.event(appId, e)
          if (appId === t.appId && ASK_AT.has(e.kind)) ask(t)
        },
        ended: (appId, runsOn) => {
          signals.ended(appId, runsOn)
          if (appId !== t.appId) return
          t.over = true
          endRun(t, 'exited')
          if (tabs.get(appId) === t) tabs.delete(appId)
        },
      }
    },

    /** The tab's connection to its holder is there: what happened while none was is asked for. */
    attached(appId: string): void {
      const t = tabs.get(appId)
      if (t) ask(t)
    },

    /** At the app's start and after Settings or the saved configs are saved: indexing switched off stops words at once, and a
     *  machine newly left out has nothing more asked of it, its copies and the rows of both stores going. */
    async settingsSaved(): Promise<void> {
      for (const t of tabs.values()) {
        const was = t.quiet
        if (!follow(t) && !was) queue(t, () => noteOffKnown(t))
      }
      const out = leftOutMachines(deps.settings())
      const was = applied
      const fresh = out.filter((did) => !was.has(did))
      applied = new Set(out)
      for (const t of tabs.values()) if (was.has(t.did) !== applied.has(t.did)) deps.changed(t.appId)
      for (const did of fresh) {
        for (const t of ofMachine(did)) { endRun(t, 'exited'); t.ids.clear(); t.seen.clear(); t.capped = undefined }
        queueOn(did, 'left out', () => forgetMachineCopies(root(), did, true).finally(() => totals.delete(did)))
        await chains.get(did)
      }
      // As the switches stand at this save, whatever they are by the time the machine's turn comes.
      const settings = deps.settings()
      for (const did of new Set([...await notedMachines(root()), ...(deps.machines() ?? out), ...[...tabs.values()].map((t) => t.did)])) noteSwitches(did)
      const kept = await machineFolders(root())
      for (const did of kept) queueOn(did, 'noted', () => markOff(did, settings))
      // A cut a delete left standing: at the app's start at the latest, with or without a log service.
      cut(kept)
      if (fresh.length) await deps.transcripts()?.query('delete-machine', {})
    },

    /** At the app's start: the save's work, then what a removal that did not finish left behind goes. */
    async appStarted(): Promise<void> {
      await this.settingsSaved()
      for (const [did, path] of await leftBehind(root(), deps.machines())) queueOn(did, 'left behind', () => rm(path, { recursive: true, force: true, maxRetries: 3 }))
    },

    /** A machine removed from the Machines page: its copies go, and what Transcripts and Tokenomics hold stays. */
    async removed(did: string): Promise<void> {
      for (const t of ofMachine(did)) { t.over = true; endRun(t, 'exited'); tabs.delete(t.appId) }
      queueOn(did, 'removed', () => forgetMachineCopies(root(), did, false).finally(() => totals.delete(did)))
      await chains.get(did)
    },

    /** Conversations were deleted here: the copies the transcripts worker noted are cut. */
    cut,

    /** Everything here is deleted: what a machine's files hold from before now is never words. */
    async deletedAll(): Promise<void> {
      deletedAt = deps.now()
      // What a removal set aside and did not finish goes with the delete, and a failure here stops it.
      for (const [, path] of await leftBehind(root(), null)) await rm(path, { recursive: true, force: true, maxRetries: 3 })
      for (const did of await notedMachines(root())) {
        const note = async (): Promise<void> => saveWords(did, await readWords(root(), did))
        await note()
        // And again in the machine's own turn: a write that was under way may have ended after that one.
        queueOn(did, 'deleted', note)
      }
    },

    /** Delete all with no log service, so no transcripts worker: every copy is noted to be cut before `drop` takes the index
     *  away, then cut; what cannot be cut then is cut at the next start. */
    async deleteAll(drop: () => Promise<void>): Promise<void> {
      await this.deletedAll()
      const dids = await noteAllCuts(root())
      try { await drop() } finally { cut(dids) }
    },

    /** The tab's copy, or its machine's copies, reached their bound. */
    full: (appId: string): boolean => tabs.get(appId)?.full === true,
    /** Whether tab `appId`'s machine is read: false while Settings leaves it out, undefined for a tab no start of this run watched. */
    reads: (appId: string): boolean | undefined => { const t = tabs.get(appId); return t ? !leftOut(t.did) : undefined },

    /** Once nothing is being asked for, of machine `did` or of any (tests). */
    async settle(did?: string): Promise<void> {
      await (did ? chains.get(did) : Promise.all(chains.values()))
    },
  }
}
