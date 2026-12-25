/**
 * The conversations of tabs on other machines, copied to this computer as they
 * run (2.1.3-beta.44), through the two reads a session's helper connection has
 * (`conversation.list`, `conversation.read`; docs/remote/helper-protocol.md
 * section 15). The copies (machine-copies.ts) are read by the two workers as
 * any transcript is.
 *
 * A machine is asked at a turn's end, a sub-agent's end and a tab's start or
 * attach, and at no other time: no timer. One answer is waited for at a time
 * from a machine; a tab already waiting is not asked for twice.
 *
 * What is kept is decided as for a conversation here (should-register-run.ts):
 * with indexing on, the file byte for byte; with it off and Tokenomics on, the
 * lines the numbers come from; with both off, or the machine left out, nothing
 * is asked. An agent's file, or a file beside, is only ever numbers: nothing
 * reads words from one here.
 *
 * No default export (project convention).
 */
import { appendFile, mkdir, rm, stat } from 'fs/promises'
import { dirname } from 'path'
import type { ConversationEntry, ConversationFiles } from '../session-helper/protocol'
import { CONVERSATION_READ_MAX } from '../session-helper/protocol'
import type { RemoteSignalDeps } from '../remote-helper/signals'
import { USAGE_LINE_OF, type TranscriptFormat } from '../tokenomics/tk-parse'
import { shouldRegisterRun } from './should-register-run'
import {
  COPY_LINE_MAX_BYTES, COPY_MAX_BYTES, MACHINE_MAX_BYTES, TAIL_BYTES, copiesRoot, copyId, copyName, copyPath, digestOf, forgetMachineCopies,
  machineBytes, readCopyMeta, writeCopyMeta, type CopyMeta,
} from './machine-copies'
import type { RunStartMeta } from './log-supervisor'

/** A conversation listed with its own id: the one file words are read from. */
const holdsWords = (entry: ConversationEntry): boolean => entry.kind === 'conversation' && entry.id !== null

/** The hook events a conversation is asked for at: a turn ended, a sub-agent ended (and `started`, a start or an attach). */
const ASK_AT: ReadonlySet<string> = new Set(['Stop', 'StopFailure', 'SubagentStop'])
/** The most of a file read to tell which file it is: its first line, or this much of it. */
const HEAD_BYTES = 4096
const NOTHING = Buffer.alloc(0)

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
  usageOn(): boolean
  /** The transcripts worker's supervisor; null while logging is off for this run of the app. */
  transcripts(): {
    runStart(meta: RunStartMeta): void
    runEnd(sessionId: string, ts: number, status: string): void
    bindTranscript(sessionId: string, path: string, confidence: 'exact', sourceVersion: string | undefined, format: TranscriptFormat, identity: string): void
    query(kind: string, args: Record<string, unknown>): Promise<unknown[]>
  } | null
  /** indexing-gaps.ts: when a tab's words were not to be kept. */
  gaps: {
    keep(holder: string, key: string, since: number, now: number): void
    close(holder: string, now: number): void
    covered(key: string, ts: number | null): boolean
  }
  /** A tab's `full` changed: the window is told. */
  changed(appId: string): void
  log(line: string): void
  now(): number
  /** When this run of the app began. */
  startedAt: number
  copyMax?: number
  machineMax?: number
}

interface Tab extends MachineTab {
  /** Entry number to copy id, for the holder's session as last started. */
  ids: Map<number, string>
  queued: boolean
  over: boolean
  full: boolean
  run: boolean
  bound: string | null
}

export type MachineConversations = ReturnType<typeof createMachineConversations>

let app: MachineConversations | null = null
/** The app's one, made by src/main/index.ts once its services are there. */
export function setAppMachineConversations(made: MachineConversations): void { app = made }
export const appMachineConversations = (): MachineConversations | null => app

const stampOf = (line: string): number | null => {
  try {
    const at = Date.parse((JSON.parse(line) as { timestamp?: string }).timestamp ?? '')
    return Number.isFinite(at) ? at : null
  } catch { return null }
}

export function createMachineConversations(deps: MachineConversationsDeps) {
  const tabs = new Map<string, Tab>()
  /** One chain per machine, so one answer is waited for at a time. */
  const chains = new Map<string, Promise<void>>()
  /** Configs whose words are not being kept, by their window's key. */
  const off = new Map<string, { configId?: string; provider: string }>()
  /** The machines left out as last applied, so one newly left out is let go of once. */
  let applied: ReadonlySet<string> = new Set()
  const copyMax = deps.copyMax ?? COPY_MAX_BYTES
  const machineMax = deps.machineMax ?? MACHINE_MAX_BYTES

  const root = (): string => copiesRoot(deps.dataDir())
  const leftOut = (did: string): boolean => leftOutMachines(deps.settings()).includes(did)
  const keyOf = (t: Tab): string => `machine:${t.did}:${t.configId ?? t.appId}`

  const wordsOn = (of: { configId?: string; provider: string }): boolean => shouldRegisterRun(
    { provider: of.provider as 'claude' | 'codex', ...(deps.configOff(of.configId, of.provider) ? { loggingEnabled: false } : {}) },
    deps.settings(),
  )

  function endRun(t: Tab, status: string): void {
    if (t.run) deps.transcripts()?.runEnd(t.appId, deps.now(), status)
    t.run = false
    t.bound = null
  }

  /** The words switch as it stands now for a tab: off ends its run and opens a window; on closes it. */
  function follow(t: Tab, since = deps.now()): boolean {
    const key = keyOf(t)
    const on = wordsOn(t)
    if (!on) {
      if (!off.has(key)) deps.gaps.keep(key, key, since, deps.now())
      off.set(key, { ...(t.configId ? { configId: t.configId } : {}), provider: t.provider })
      endRun(t, 'exited')
    } else if (off.delete(key)) deps.gaps.close(key, deps.now())
    return on
  }

  function full(t: Tab): void {
    if (t.full) return
    t.full = true
    deps.changed(t.appId)
  }

  /** Append the whole lines a machine gave to the copy, as words or as numbers, and tell Transcripts of words. Says how many bytes
   *  the copy grew by. */
  async function keep(t: Tab, entry: ConversationEntry, path: string, lines: Buffer): Promise<number> {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    // The switches are read after that wait, so they are the ones in force as the bytes are handed over.
    const words = holdsWords(entry) && follow(t)
    const key = keyOf(t)
    let out: Buffer | string = lines
    let said = words
    if (!words || deps.gaps.covered(key, null)) {
      const numbers = deps.usageOn()
      const kept: string[] = []
      said = false
      for (const line of lines.toString('utf8').split('\n')) {
        if (!line) continue
        if (words && !deps.gaps.covered(key, stampOf(line))) { kept.push(line); said = true; continue }
        const cut = numbers ? USAGE_LINE_OF[t.format](line) : null
        if (cut !== null) kept.push(cut)
      }
      out = kept.length ? `${kept.join('\n')}\n` : ''
    }
    if (!out.length) return 0
    await appendFile(path, out, { mode: 0o600 })
    if (said) await tell(t, path)
    return Buffer.byteLength(out)
  }

  /** Transcripts is told of a tab's run and of the copy it now writes, as a spawn and a binder tell it of a local one. */
  async function tell(t: Tab, path: string): Promise<void> {
    const file = await stat(path, { bigint: true })
    // Asked after that wait: the tab may have ended, its machine been left out or its words switched off meanwhile.
    const transcripts = deps.transcripts()
    if (!transcripts || t.over || leftOut(t.did) || !wordsOn(t)) return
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
    if (entry.size < meta.taken) return false
    const want = Math.min(TAIL_BYTES, meta.taken)
    if (!want) return true
    const { bytes } = await files.read({ gen, n: entry.n, from: meta.taken - want, max: want })
    return bytes.length === want && digestOf(bytes) === meta.tail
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
    const used = new Set(t.ids.values())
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
      // One file and one copy: whether it is that file is seen as it is read on. With more, each copy goes to the file it matches.
      if (left.length === 1 && made.length === 1 && free.length === 1) give(left.pop()!, free[0].id)
      else for (const c of free) {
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

  /** Take what one listed file has that its copy has not; `held` is what the machine's copies hold, counted on as they grow. */
  async function take(t: Tab, files: ConversationFiles, gen: number, entry: ConversationEntry, held: { bytes: number }): Promise<void> {
    const base = root()
    const id = t.ids.get(entry.n)
    if (!id) return
    let meta: CopyMeta = (await readCopyMeta(base, t.did, id))
      ?? { file: copyName(id, 0, t.format), format: t.format, accountKey: t.accountKey, taken: 0, rev: 0, skipping: false, tail: '' }
    /** Shorter or replaced there: taken again from its start, under a new name. */
    const again = async (): Promise<void> => {
      await rm(copyPath(base, t.did, meta.file), { force: true })
      meta = { ...meta, file: copyName(id, meta.rev + 1, t.format), rev: meta.rev + 1, taken: 0, skipping: false, tail: '' }
      await writeCopyMeta(base, t.did, id, meta)
    }
    if (entry.size < meta.taken) await again()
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
        if (back && digestOf(bytes.subarray(0, back)) !== meta.tail) { await again(); continue }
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
      if (whole) held.bytes += await keep(t, entry, copyPath(base, t.did, meta.file), chunk.subarray(0, whole))
      took(chunk.subarray(0, whole))
      pending = chunk.subarray(whole)
      if (pending.length > COPY_LINE_MAX_BYTES) {
        took(pending)
        pending = NOTHING
        meta.skipping = true
      }
      await writeCopyMeta(base, t.did, id, meta)
      if (held.bytes >= machineMax) return full(t)
    }
    if (entry.size > copyMax && meta.taken + pending.length >= copyMax) {
      // Nothing more of this file is asked for: the line the bound falls in is let go.
      took(pending)
      await writeCopyMeta(base, t.did, id, meta)
      full(t)
    }
  }

  async function look(t: Tab): Promise<void> {
    t.queued = false
    if (t.over || leftOut(t.did)) return
    if (!follow(t) && !deps.usageOn()) return
    const held = { bytes: await machineBytes(root(), t.did) }
    if (held.bytes >= machineMax) return full(t)
    const files = deps.files(t.appId)
    if (!files) return
    const listing = await files.list()
    // Oldest first, so the conversation written last is the one Transcripts is on. A file that is only ever numbers is not
    // asked for without Tokenomics.
    const entries = listing.entries.filter((e) => holdsWords(e) || deps.usageOn()).sort((a, b) => a.time - b.time || a.n - b.n)
    if (t.over || leftOut(t.did)) return
    await place(t, files, listing.gen, entries)
    for (const entry of entries) {
      if (t.over || leftOut(t.did)) return
      if (held.bytes >= machineMax) return full(t)
      await take(t, files, listing.gen, entry, held)
    }
  }

  function ask(t: Tab): void {
    if (t.queued || t.over || leftOut(t.did)) return
    t.queued = true
    const next = (chains.get(t.did) ?? Promise.resolve()).then(() => look(t))
      // The error's kind only: a machine's own words are never logged.
      .catch((err: unknown) => { deps.log(`[machine-conversations] ${t.appId}: not read (${(err as { code?: string })?.code ?? (err as Error)?.name ?? 'error'})`) })
    chains.set(t.did, next)
  }

  const ofMachine = (did: string): Tab[] => [...tabs.values()].filter((t) => t.did === did)

  return {
    /** A tab's signals, watched: what starts, ends a turn or ends there is seen here too. */
    watch(signals: RemoteSignalDeps, facts: MachineTab): RemoteSignalDeps {
      const before = tabs.get(facts.appId)
      if (before) { before.over = true; endRun(before, 'exited') }
      const t: Tab = { ...facts, ids: new Map(), queued: false, over: false, full: false, run: false, bound: null }
      tabs.set(t.appId, t)
      follow(t, deps.startedAt)
      return {
        ...signals,
        started: (appId, kind, machineId) => {
          signals.started?.(appId, kind, machineId)
          if (appId !== t.appId) return
          // Another start of the tab: the holder numbers its files afresh, and Transcripts may have ended the run at its spawn.
          t.ids.clear()
          t.run = false
          t.bound = null
          ask(t)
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

    /** At the app's start and after Settings or the saved configs are saved: indexing switched off stops words at once, and a
     *  machine newly left out has nothing more asked of it, its copies and the rows of both stores going. */
    async settingsSaved(): Promise<void> {
      for (const t of tabs.values()) follow(t)
      for (const [key, of] of off) if (wordsOn(of)) { off.delete(key); deps.gaps.close(key, deps.now()) }
      const out = leftOutMachines(deps.settings())
      const was = applied
      const fresh = out.filter((did) => !was.has(did))
      applied = new Set(out)
      for (const t of tabs.values()) if (was.has(t.did) !== applied.has(t.did)) deps.changed(t.appId)
      for (const did of fresh) {
        for (const t of ofMachine(did)) { endRun(t, 'exited'); t.ids.clear() }
        await chains.get(did)
        await forgetMachineCopies(root(), did, true)
      }
      if (fresh.length) await deps.transcripts()?.query('delete-machine', {})
    },

    /** A machine removed from the Machines page: its copies go, and what Transcripts and Tokenomics hold stays. */
    async removed(did: string): Promise<void> {
      for (const t of ofMachine(did)) { t.over = true; endRun(t, 'exited'); tabs.delete(t.appId) }
      await chains.get(did)
      await forgetMachineCopies(root(), did, false)
    },

    /** The tab's copy, or its machine's copies, reached their bound. */
    full: (appId: string): boolean => tabs.get(appId)?.full === true,
    /** Whether tab `appId`'s machine is read: false while Settings leaves it out, undefined for a tab no start of this run watched. */
    reads: (appId: string): boolean | undefined => { const t = tabs.get(appId); return t ? !leftOut(t.did) : undefined },

    /** Once nothing is being asked for (tests). */
    async settle(): Promise<void> {
      await Promise.all(chains.values())
    },
  }
}
