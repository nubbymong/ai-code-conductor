/**
 * machine-conversations.ts against sequences of steps drawn from fixed seeds, rather than against cases named one by one.
 * The module is the real one; the drive is a tree in memory, and a made-up machine holds its conversation files as bytes: each
 * session lists only the files it named, and answers after a promise.
 *
 * After every step, once the machine's chain is empty:
 *   a. no word said while words were off (by any switch, indexing off for this run of the app, or its machine left out) is in
 *      any file of the data folder;
 *   b. every word said while words were on, in a conversation begun while they were on, in a tab started since they were last
 *      switched on, is in a copy, and in no more copies than the machine has had files holding it;
 *   c. with Tokenomics on, each usage record looked at is in a copy, and in no more copies than files held it;
 *   d. after Delete all, no word said before it is in any copy, and after one conversation is deleted, by hand or by Keep for,
 *      no word said in it before that is (and what is said in it after is held to b);
 *   e. after a machine is left out, nothing of its words is on the drive; after Remove and the next start, no folder of it.
 *
 * A machine whose clock is behind may lose what was said within that lag after the switches came on or everything was deleted,
 * and the sequences do not ask for that; one whose clock is ahead has had a turn read before the steps begin. Neither do they
 * ask for what is said in a conversation that tabs of two configs have had, one with its own switch off, or in its forks.
 * A file rewritten keeps a record without a time of its own with the record it followed.
 * Left out of the sequences after a Delete all, and of a conversation after it is deleted: any step that writes a file bringing
 * earlier words along (a second file written on going back, a fork, a file rewritten). The assistant writes such a file later,
 * and it is taken as on this computer. A conversation with a fork, or that is one, is not deleted alone: they hold each other's
 * words.
 *
 * MACHINE_MODEL_RUNS=3000 runs more seeds; MACHINE_MODEL_SEED=n runs that one alone.
 */
import { describe, it, expect, vi } from 'vitest'
import { createMachineConversations } from '../../../src/main/logging/machine-conversations'
import { noteCuts } from '../../../src/main/logging/machine-copies-worker'
import type { ConversationAsk } from '../../../src/main/session-helper/protocol'

/** The drive: a tree in memory, with what the module and the copies use of `fs`. `armCrash(n)` lets n changes through and
 *  fails every one after, as an app that stopped there. */
const mem = vi.hoisted(() => {
  interface Node { ino: number; dir?: Map<string, Node>; data?: Buffer }
  let nextIno = 1
  let root: Node = { ino: 0, dir: new Map() }
  let left: number | null = null
  const fail = (code: string): Error => Object.assign(new Error(code), { code })
  const parts = (p: unknown): string[] => String(p).split(/[\\/]+/).filter(Boolean)
  const find = (p: unknown): Node | undefined => {
    let n: Node | undefined = root
    for (const s of parts(p)) { n = n?.dir?.get(s); if (!n) return undefined }
    return n
  }
  const inDir = (p: unknown): { dir: Map<string, Node>; name: string } => {
    const s = parts(p)
    const name = s.pop()!
    const dir = find(s.join('/'))
    if (!dir?.dir) throw fail('ENOENT')
    return { dir: dir.dir, name }
  }
  const change = (): void => { if (left !== null && left-- <= 0) throw fail('ECRASH') }
  const bytesOf = (data: unknown): Buffer => Buffer.from(data as string)

  const readdirSync = (p: unknown): string[] => {
    const n = find(p)
    if (!n) throw fail('ENOENT')
    if (!n.dir) throw fail('ENOTDIR')
    return [...n.dir.keys()]
  }
  const readFileSync = (p: unknown, enc?: unknown): Buffer | string => {
    const n = find(p)
    if (!n?.data) throw fail('ENOENT')
    return enc ? n.data.toString('utf8') : Buffer.from(n.data)
  }
  const statSync = (p: unknown, opts?: { bigint?: boolean }): { size: number; dev: unknown; ino: unknown } => {
    const n = find(p)
    if (!n) throw fail('ENOENT')
    return opts?.bigint ? { size: n.data?.length ?? 0, dev: 1n, ino: BigInt(n.ino) } : { size: n.data?.length ?? 0, dev: 1, ino: n.ino }
  }
  const writeFileSync = (p: unknown, data: unknown, opts?: { flag?: string }): void => {
    const { dir, name } = inDir(p)
    const had = dir.get(name)
    if (had && opts?.flag === 'wx') throw fail('EEXIST')
    if (had?.dir) throw fail('EISDIR')
    change()
    if (had) had.data = bytesOf(data)
    else dir.set(name, { ino: nextIno++, data: bytesOf(data) })
  }
  const rmSync = (p: unknown, opts?: { recursive?: boolean; force?: boolean }): void => {
    const n = find(p)
    if (!n) { if (opts?.force) return; throw fail('ENOENT') }
    if (n.dir && !opts?.recursive) throw fail('EISDIR')
    change()
    const { dir, name } = inDir(p)
    dir.delete(name)
  }
  const unlinkSync = (p: unknown): void => rmSync(p)
  const later = async <T>(make: () => T): Promise<T> => { await null; return make() }
  const promises = {
    readdir: (p: unknown) => later(() => readdirSync(p)),
    readFile: (p: unknown, enc?: unknown) => later(() => readFileSync(p, enc)),
    stat: (p: unknown, opts?: { bigint?: boolean }) => later(() => statSync(p, opts)),
    writeFile: (p: unknown, data: unknown, opts?: { flag?: string }) => later(() => writeFileSync(p, data, opts)),
    rm: (p: unknown, opts?: { recursive?: boolean; force?: boolean }) => later(() => rmSync(p, opts)),
    unlink: (p: unknown) => later(() => unlinkSync(p)),
    appendFile: (p: unknown, data: unknown) => later(() => {
      const { dir, name } = inDir(p)
      const had = dir.get(name)
      change()
      if (had) had.data = Buffer.concat([had.data!, bytesOf(data)])
      else dir.set(name, { ino: nextIno++, data: bytesOf(data) })
    }),
    truncate: (p: unknown, len: number) => later(() => {
      const n = find(p)
      if (!n?.data) throw fail('ENOENT')
      change()
      n.data = Buffer.from(n.data.subarray(0, len))
    }),
    mkdir: (p: unknown, opts?: { recursive?: boolean }) => later(() => {
      let n = root
      const s = parts(p)
      for (let i = 0; i < s.length; i++) {
        let next = n.dir!.get(s[i])
        if (!next) {
          if (i < s.length - 1 && !opts?.recursive) throw fail('ENOENT')
          change()
          next = { ino: nextIno++, dir: new Map() }
          n.dir!.set(s[i], next)
        } else if (i === s.length - 1 && !opts?.recursive) throw fail('EEXIST')
        if (!next.dir) throw fail('ENOTDIR')
        n = next
      }
    }),
    rename: (from: unknown, to: unknown) => later(() => {
      const n = find(from)
      if (!n) throw fail('ENOENT')
      const target = inDir(to)
      if (target.dir.get(target.name)?.dir) throw fail('EPERM')
      change()
      const source = inDir(from)
      source.dir.delete(source.name)
      target.dir.set(target.name, n)
    }),
  }
  /** Every file under `p`, by its path from there. */
  const filesUnder = (p: string): Array<[string, Buffer]> => {
    const out: Array<[string, Buffer]> = []
    const walk = (n: Node | undefined, at: string): void => {
      for (const [name, child] of n?.dir ?? []) {
        if (child.dir) walk(child, `${at}${name}/`)
        else out.push([`${at}${name}`, child.data!])
      }
    }
    walk(find(p), '')
    return out
  }
  return {
    promises,
    sync: { readdirSync, readFileSync, statSync, writeFileSync, unlinkSync, rmSync },
    filesUnder,
    names: (p: string): string[] => [...(find(p)?.dir?.keys() ?? [])],
    reset: (): void => { root = { ino: 0, dir: new Map() }; left = null; nextIno = 1 },
    armCrash: (changes: number): void => { left = changes },
    disarm: (): void => { left = null },
  }
})
vi.mock('fs', () => mem.sync)
vi.mock('fs/promises', () => mem.promises)
vi.mock('../../../src/main/atomic-write', () => ({ atomicWriteFileDurable: mem.promises.writeFile }))

const DID = 'a'.repeat(32)
const DATA = '/model-data'
const COPIES = `${DATA}/machine-conversations`
const START = Date.parse('2026-03-01T09:00:00.000Z')
const CONFIGS = ['cfg-a', 'cfg-b'] as const

/** Numbers from a seed (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Word { text: string; status: 'never' | 'may' | 'must'; decided: boolean; fresh: boolean; lastOn: number; at: number; holders: Set<number>; conv: string; byConfig: boolean }
interface Usage { id: string; status: 'may' | 'must'; decided: boolean; holders: Set<number> }
interface Line { text: string; words: Word[]; usage?: Usage }
/** A file on the machine. `begin`: when its conversation's first record was written, by this computer's clock. */
interface MFile { key: number; conv: string; lines: Line[]; time: number; begin: number; lookedBy?: string }
/** A tab on the machine and its holder session, which lists the files it named. */
interface Session {
  appId: string
  cfg: string
  files: MFile[]
  conv: MFile | null
  connected: boolean
  attached: boolean
  pending: boolean
  startedAt: number
  quiet: boolean
  signals: any
}
interface Settings { loggingEnabled?: boolean; loggingOffProviders?: string[]; transcriptsMachinesOff?: string[] }

const sizeOf = (f: MFile): number => f.lines.reduce((n, l) => n + Buffer.byteLength(l.text), 0)

class World {
  rand: () => number
  clock = START
  /** How far the machine's clock is ahead of this computer's; below zero, behind. */
  lead: number
  usageOn: boolean
  settings: Settings = {}
  configOff = new Set<string>()
  serviceUp = true
  mc: any
  sessions: Session[] = []
  /** Every tab there has been. */
  everyone: Session[] = []
  mixed = new Set<string>()
  forks: Array<[string, string]> = []
  files: MFile[] = []
  words: Word[] = []
  usage: Usage[] = []
  tainted = new Set<string>()
  prevOff = new Set<string>()
  lastOn = 0
  deletedAt = 0
  removed = false
  deletedOnce = false
  /** When each conversation deleted alone was deleted. */
  gone = new Map<string, number>()
  steps: string[] = []
  private made = 0

  constructor(private readonly seed: number, private readonly deletes: boolean) {
    this.rand = seeded(seed)
    const clocks = this.rand()
    this.lead = clocks < 0.2 ? 120_000 : clocks < 0.3 ? -120_000 : 0
    this.usageOn = this.rand() >= 0.15
    mem.reset()
    mem.disarm()
  }

  private int(n: number): number { return Math.floor(this.rand() * n) }
  private pick<T>(list: readonly T[]): T { return list[this.int(list.length)] }
  private chance(p: number): boolean { return this.rand() < p }

  private get left(): boolean { return this.settings.transcriptsMachinesOff?.includes(DID) === true }
  private switchesOn(cfg: string): boolean {
    return this.settings.loggingEnabled !== false && !this.settings.loggingOffProviders?.includes('claude') && !this.configOff.has(cfg)
  }
  private wordsOn(cfg: string): boolean { return this.switchesOn(cfg) && this.serviceUp && !this.left }
  private switchesBesidesConfig(): boolean { return this.settings.loggingEnabled !== false && !this.settings.loggingOffProviders?.includes('claude') }
  /** A conversation that tabs of two configs have had, one with its own switch off: what is said in it goes by the one switch
   *  or the other, and the sequences ask for neither. */
  private twoConfigs(): void {
    const had = new Map<string, Set<string>>()
    for (const s of this.everyone) for (const f of s.files) had.set(f.conv, (had.get(f.conv) ?? new Set<string>()).add(s.cfg))
    for (const [conv, cfgs] of had) if (cfgs.size > 1 && [...cfgs].some((c) => this.configOff.has(c))) this.mixed.add(conv)
    for (const [from, to] of this.forks) if (this.mixed.has(from)) this.mixed.add(to)
    for (const w of this.words) if (this.mixed.has(w.conv) && (w.status === 'must' || w.byConfig)) w.status = 'may'
  }
  private offSet(): Set<string> {
    const off = new Set<string>([...this.configOff])
    if (this.settings.loggingEnabled === false) off.add('all')
    if (this.settings.loggingOffProviders?.includes('claude')) off.add('provider')
    if (this.left) off.add('left')
    if (!this.serviceUp) off.add('run')
    return off
  }
  /** What the app sees of the switches at a save or a start. */
  private noteSwitches(): void {
    const off = this.offSet()
    if ([...this.prevOff].some((o) => !off.has(o))) this.lastOn = this.clock
    this.prevOff = off
    for (const s of this.sessions) if (!this.switchesOn(s.cfg) || !this.serviceUp) s.quiet = true
    for (const f of this.files) if (f.lookedBy && !this.switchesOn(f.lookedBy)) this.tainted.add(f.conv)
  }

  private deps(): any {
    return {
      dataDir: () => DATA,
      files: (appId: string) => this.holder(appId),
      settings: () => ({ ...this.settings }),
      configOff: (id: string) => this.configOff.has(id),
      configIds: () => [...CONFIGS],
      machines: () => (this.removed ? [] : [DID]),
      usageOn: () => this.usageOn,
      transcripts: () => (this.serviceUp ? { runStart: () => {}, runEnd: () => {}, bindTranscript: () => {}, query: async () => [] } : null),
      account: () => ({ at: 0, id: null }),
      changed: () => {},
      log: () => {},
      now: () => this.clock,
    }
  }

  private holder(appId: string): any {
    const s = this.sessions.find((x) => x.appId === appId)
    if (!s || !s.connected || !s.attached) return undefined
    const named = (): MFile[] => s.files.filter((f) => f.lines.length)
    return {
      list: async () => { await null; return { gen: 1, cut: false, entries: named().map((f) => ({ n: f.key, kind: 'conversation', size: sizeOf(f), time: f.time, id: f.conv })) } },
      read: async (ask: ConversationAsk) => {
        await null
        const f = named().find((x) => x.key === ask.n)
        if (!f) throw new Error('no such entry')
        const bytes = Buffer.from(f.lines.map((l) => l.text).join(''))
        return { bytes: bytes.subarray(ask.from, ask.from + ask.max), size: bytes.length }
      },
    }
  }

  private async settle(): Promise<void> { await this.mc.settle() }

  /** A look by tab `s` has run: what it decided of the words and the usage it lists. */
  private decide(s: Session): void {
    if (!s.connected || !s.attached || this.left || this.removed) return
    const on = !s.quiet && this.wordsOn(s.cfg)
    for (const f of s.files) {
      if (!f.lines.length) continue
      if (!on) this.tainted.add(f.conv)
      f.lookedBy = s.cfg
      for (const line of f.lines) {
        for (const w of line.words) {
          if (w.decided) continue
          w.decided = true
          const lag = Math.max(0, -this.lead)
          if (w.status !== 'never' && on && w.fresh && w.lastOn === this.lastOn && f.begin > this.lastOn + lag && w.at > Math.max(this.deletedAt, this.gone.get(w.conv) ?? 0) + lag && !this.tainted.has(f.conv)) w.status = 'must'
        }
        const u = line.usage
        if (u && !u.decided) { u.decided = true; if (this.usageOn) u.status = 'must' }
      }
    }
  }

  private newWord(s: Session, f: MFile): Word {
    const on = this.wordsOn(s.cfg)
    const w: Word = { text: `zq${this.seed}w${this.made++}qz`, status: on ? 'may' : 'never', decided: false, fresh: !s.quiet && s.startedAt >= this.lastOn, lastOn: this.lastOn, at: this.clock, holders: new Set([f.key]), conv: f.conv, byConfig: !on && this.serviceUp && !this.left && this.switchesBesidesConfig() }
    if (!on) this.tainted.add(f.conv)
    this.words.push(w)
    return w
  }

  private record(body: Record<string, unknown>, words: Word[], usage?: Usage): Line {
    return { text: `${JSON.stringify(body)}\n`, words, ...(usage ? { usage } : {}) }
  }
  private stamp(): string { return new Date(this.clock + this.lead).toISOString() }

  private newFile(conv: string, begin = this.clock): MFile {
    const f: MFile = { key: this.files.length + 1, conv, lines: [], time: 0, begin }
    this.files.push(f)
    return f
  }
  private newConv(): string { return `00000000-0000-4000-8000-${String(++this.made).padStart(12, '0')}` }

  /** A turn in the conversation the tab is on. */
  private write(s: Session): void {
    if (!s.conv) { s.conv = this.newFile(this.newConv()); s.files.push(s.conv) }
    const f = s.conv
    if (!f.lines.length && this.chance(0.2)) f.lines.push(this.record({ type: 'mode', mode: 'default' }, []))
    const said = this.newWord(s, f)
    const answer = this.newWord(s, f)
    const usage: Usage = { id: `zqm${this.seed}n${this.made++}qz`, status: 'may', decided: false, holders: new Set([f.key]) }
    this.usage.push(usage)
    f.lines.push(this.record({ type: 'user', timestamp: this.stamp(), sessionId: f.conv, message: { role: 'user', content: said.text } }, [said]))
    f.lines.push(this.record({
      type: 'assistant', timestamp: this.stamp(), sessionId: f.conv, requestId: `r${usage.id}`, cwd: '/home/pat/garden',
      message: { id: usage.id, model: 'claude-sonnet-4-5', content: [{ type: 'text', text: answer.text }], usage: { input_tokens: 10, output_tokens: 5 } },
    }, [answer], usage))
    if (this.chance(0.25)) {
      const last = this.newWord(s, f)
      f.lines.push(this.record({ type: 'last-prompt', lastPrompt: last.text, sessionId: f.conv }, [last]))
    }
    f.time = this.clock + this.lead
  }

  private ask(s: Session): void { s.signals.event(s.appId, { seq: ++this.made, kind: 'Stop', payload: {}, lost: 0 }) }

  private attach(s: Session): void {
    s.attached = true
    this.mc.attached?.(s.appId)
  }

  private watch(s: Session, kind: 'launch' | 'attach'): void {
    s.attached = false
    s.startedAt = this.clock
    s.quiet = !this.switchesOn(s.cfg) || !this.serviceUp
    s.signals = this.mc.watch(
      { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} },
      { appId: s.appId, did: DID, provider: 'claude', format: 'claude-jsonl', cwd: '/home/pat/garden', configId: s.cfg, configLabel: 'Garden', accountKey: '' },
    )
    s.signals.started(s.appId, kind, DID)
    if (s.connected) this.attach(s)
  }

  async boot(): Promise<void> {
    this.serviceUp = this.settings.loggingEnabled !== false
    this.mc = createMachineConversations(this.deps())
    this.noteSwitches()
    await (this.mc.appStarted?.() ?? this.mc.settingsSaved())
    await this.settle()
  }

  /** The app closed and started again: its tabs are restored, or some closed. */
  private async restart(): Promise<void> {
    mem.disarm()
    await this.boot()
    for (const s of [...this.sessions]) {
      if (this.chance(0.15)) { this.sessions.splice(this.sessions.indexOf(s), 1); continue }
      this.watch(s, 'attach')
      await this.settle()
      s.pending = false
      this.decide(s)
    }
  }

  private async save(): Promise<void> {
    const wasLeft = this.prevOff.has('left')
    this.noteSwitches()
    await this.mc.settingsSaved()
    await this.settle()
    if (this.left && !wasLeft) this.lostWithTheMachine()
  }

  /** Left out: its copies went, so nothing said before is owed; what is taken once it is ticked again is taken afresh. */
  private lostWithTheMachine(): void {
    for (const w of this.words) { if (w.status === 'must') w.status = 'may'; w.decided = true }
    for (const u of this.usage) { u.status = 'may'; u.decided = false }
  }

  private async deleteAll(crashAt?: number): Promise<void> {
    let dropped = false
    await this.mc.deletedAll?.()
    await this.settle()
    if (this.serviceUp) {
      noteCuts(COPIES, () => true)
      if (crashAt !== undefined) mem.armCrash(crashAt)
      this.mc.cut([DID])
      dropped = true
    } else {
      if (crashAt !== undefined) mem.armCrash(crashAt)
      await this.mc.deleteAll(async () => { dropped = true }).catch(() => {})
    }
    await this.settle()
    if (dropped) {
      this.deletedOnce = true
      this.deletedAt = this.clock
      for (const w of this.words) { w.status = 'never'; w.decided = true }
    } else {
      for (const w of this.words) if (w.status === 'must') w.status = 'may'
    }
  }

  /** Words may be brought along by a new file of the conversation the tab is on. */
  private bringsAlong(s: Session): boolean { return !!s.conv?.lines.length && !this.deletedOnce && !this.gone.has(s.conv.conv) }

  /** One conversation Transcripts lists, deleted by hand or by Keep for: the worker notes its copies, main cuts them. */
  private async deleteOne(crashAt?: number): Promise<string> {
    if (!this.serviceUp || !this.files.length) return 'nothing'
    const conv = this.pick(this.files).conv
    const all = mem.filesUnder(COPIES)
    const files = new Set(all.filter(([name]) => name.endsWith('.copy.json')).map(([, data]) => JSON.parse(data.toString())).filter((m) => m.conversation === conv).map((m) => m.file))
    const listed = this.words.some((w) => w.conv === conv && all.some(([name, data]) => files.has(name.slice(name.lastIndexOf('/') + 1)) && data.includes(w.text)))
    if (!listed || this.forks.some((pair) => pair.includes(conv))) return 'nothing'
    this.clock += 500
    const dids = noteCuts(COPIES, (file) => files.has(file))
    if (crashAt !== undefined) mem.armCrash(crashAt)
    this.mc.cut(dids)
    await this.settle()
    this.gone.set(conv, this.clock)
    for (const w of this.words) if (w.conv === conv) { w.status = 'never'; w.decided = true; w.byConfig = false }
    return `conversation ${conv.slice(-3)} deleted`
  }

  private async remove(crashAt?: number): Promise<void> {
    this.removed = true
    if (crashAt !== undefined) mem.armCrash(crashAt)
    await this.mc.removed(DID).catch(() => {})
    await this.settle()
    for (const w of this.words) { if (w.status === 'must') w.status = 'may'; w.decided = true }
    for (const u of this.usage) { u.status = 'may'; u.decided = true }
    this.sessions = []
    await this.restart()
  }

  private launch(): Session {
    const s: Session = { appId: `tab${this.sessions.length + 1}-${this.made++}`, cfg: this.pick(CONFIGS), files: [], conv: null, connected: true, attached: false, pending: false, startedAt: this.clock, quiet: false, signals: null }
    if (this.files.length && this.chance(0.3)) { s.conv = this.pick(this.files); s.files.push(s.conv) }
    this.sessions.push(s)
    this.everyone.push(s)
    this.watch(s, 'launch')
    return s
  }

  private copyLines(lines: Line[], file: MFile, restamp: boolean, extra: Record<string, unknown> = {}): Line[] {
    return lines.map((l) => {
      for (const w of l.words) w.holders.add(file.key)
      l.usage?.holders.add(file.key)
      const body = JSON.parse(l.text)
      return { ...l, text: `${JSON.stringify({ ...body, ...extra, ...(restamp && body.timestamp ? { timestamp: this.stamp() } : {}) })}\n` }
    })
  }

  /** A fork: a new conversation with the history copied, each record saying which conversation it came from. */
  private fork(s: Session): void {
    const from = s.conv!
    const f = this.newFile(this.newConv(), from.begin)
    f.lines = this.copyLines(from.lines, f, this.chance(0.5), { forkedFrom: { sessionId: from.conv } })
    f.time = this.clock + this.lead
    if (this.tainted.has(from.conv)) this.tainted.add(f.conv)
    this.forks.push([from.conv, f.conv])
    s.conv = f
    s.files.push(f)
  }

  /** Going back: a second file of the same conversation, with the history up to there. */
  private goBack(s: Session): void {
    const from = s.conv!
    const f = this.newFile(from.conv, from.begin)
    f.lines = this.copyLines(from.lines.slice(0, 1 + this.int(from.lines.length)), f, this.chance(0.5))
    f.time = this.clock + this.lead
    s.conv = f
    s.files.push(f)
  }

  /** The file rewritten, longer or shorter: a new head said now, and what is left of the old records. */
  private replace(s: Session): void {
    const f = s.conv!
    const had = sizeOf(f)
    const longer = this.chance(0.5)
    // What it held is now in another file: a copy of the one it replaced may stand until the tab that has it looks again.
    const version = f.key + 1000 * ++this.made
    for (const l of f.lines) for (const w of l.words) { if (w.status === 'must') w.status = 'may'; w.decided = true; w.holders.add(version) }
    for (const l of f.lines) if (l.usage) { l.usage.status = 'may'; l.usage.decided = false; l.usage.holders.add(version) }
    this.tainted.add(f.conv)
    const head = this.newWord(s, f)
    const line = this.record({ type: 'user', timestamp: this.stamp(), sessionId: f.conv, message: { role: 'user', content: head.text } }, [head])
    const tail = longer ? [...f.lines] : f.lines.slice(f.lines.length - this.int(Math.ceil(f.lines.length / 2)))
    // A record without a time of its own stays with the one it followed.
    while (tail.length && !JSON.parse(tail[0].text).timestamp) tail.shift()
    f.lines = [line, ...tail]
    if (longer) while (sizeOf(f) <= had) f.lines.splice(1, 0, this.record({ type: 'mode', mode: 'x'.repeat(200) }, []))
    else while (sizeOf(f) >= had && f.lines.length > 1) f.lines.pop()
    f.time = this.clock + this.lead
  }

  private async toggle(): Promise<string> {
    const which = this.pick(['all', 'all', 'provider', 'config', 'config'] as const)
    if (which === 'all') this.settings = { ...this.settings, loggingEnabled: this.settings.loggingEnabled === false }
    else if (which === 'provider') this.settings = { ...this.settings, loggingOffProviders: this.settings.loggingOffProviders?.length ? [] : ['claude'] }
    else {
      const cfg = this.pick(CONFIGS)
      if (!this.configOff.delete(cfg)) this.configOff.add(cfg)
    }
    await this.save()
    return `switch ${which} (off: ${[...this.offSet()].join(' ') || 'nothing'})`
  }

  private async leaveOrTick(): Promise<string> {
    this.settings = { ...this.settings, transcriptsMachinesOff: this.left ? [] : [DID] }
    await this.save()
    return this.left ? 'machine left out' : 'machine ticked'
  }

  /** A turn read as it ends, which shows how far the machine's clock is ahead. */
  async firstTurn(): Promise<void> {
    this.clock += 1000
    const s = this.launch()
    await this.settle()
    this.write(s)
    this.ask(s)
    await this.settle()
    this.decide(s)
  }

  /** One step; says what it did. */
  async step(): Promise<string> {
    this.clock += 1000 + this.int(5000)
    const live = this.sessions.length ? this.pick(this.sessions) : null
    if (this.deletes && live && this.chance(0.05)) return this.deleteOne()
    const roll = this.int(100)
    if (!live || roll < 8) {
      if (this.sessions.length >= 4) return 'nothing'
      const s = this.launch()
      await this.settle()
      this.decide(s)
      return `start ${s.appId} on ${s.cfg}${s.conv ? ` resuming file ${s.conv.key}` : ''}`
    }
    if (roll < 40) {
      this.write(live)
      if (!live.connected) { live.pending = true; return `turn in ${live.appId}, dropped, file ${live.conv!.key}` }
      this.ask(live)
      await this.settle()
      this.decide(live)
      return `turn in ${live.appId}, file ${live.conv!.key}`
    }
    if (roll < 43) {
      live.signals.ended(live.appId, false)
      this.sessions.splice(this.sessions.indexOf(live), 1)
      await this.settle()
      return `close ${live.appId}`
    }
    if (roll < 51) {
      if (live.connected) { live.connected = false; return `drop ${live.appId}` }
      live.connected = true
      const asked = !live.attached || live.pending
      if (!live.attached) this.attach(live)
      else if (live.pending) this.ask(live)
      live.pending = false
      await this.settle()
      if (asked) this.decide(live)
      return `back ${live.appId}`
    }
    if (roll < 54) { live.conv = null; return `/clear in ${live.appId}` }
    if (roll < 61 && this.files.length) {
      const others = this.sessions.filter((s) => s !== live && s.conv)
      const f = roll < 58 || !others.length ? this.pick(this.files) : this.pick(others).conv!
      live.conv = f
      if (!live.files.includes(f)) live.files.push(f)
      return `/resume file ${f.key} in ${live.appId}`
    }
    if (roll < 64 && this.bringsAlong(live)) { this.fork(live); return `fork to file ${live.conv!.key} in ${live.appId}` }
    if (roll < 67 && this.bringsAlong(live)) { this.goBack(live); return `going back to file ${live.conv!.key} in ${live.appId}` }
    if (roll < 71 && this.bringsAlong(live)) {
      this.replace(live)
      if (live.connected) { this.ask(live); await this.settle(); this.decide(live) } else live.pending = true
      return `file ${live.conv!.key} rewritten in ${live.appId}`
    }
    if (roll < 81) return this.toggle()
    if (roll < 87) return this.leaveOrTick()
    if (roll < 89) { await this.deleteAll(); return 'Delete all' }
    if (roll < 90) { await this.remove(); return 'Remove of the machine, then a start' }
    if (roll < 94) { await this.restart(); return 'app closed and started' }
    if (roll < 97) {
      const at = this.int(12)
      const what = this.pick(['delete all', 'left out', 'remove', 'a turn', ...(this.deletes ? ['delete one' as const] : [])] as const)
      if (what === 'delete all') await this.deleteAll(at)
      else if (what === 'delete one') await this.deleteOne(at)
      else if (what === 'remove') { await this.remove(at); return `app stopped after ${at} changes of a Remove, then a start` }
      else if (what === 'left out') {
        if (this.left) return 'nothing'
        mem.armCrash(at)
        this.settings = { ...this.settings, transcriptsMachinesOff: [DID] }
        this.noteSwitches()
        await this.mc.settingsSaved().catch(() => {})
        await this.settle()
        this.lostWithTheMachine()
      } else {
        this.write(live)
        mem.armCrash(at)
        if (live.connected) this.ask(live)
        await this.settle()
        for (const w of this.words) w.decided = true
        for (const u of this.usage) if (!u.decided) u.decided = true
      }
      await this.restart()
      return `app stopped after ${at} changes of ${what}, then a start`
    }
    // Something else happens while a turn is being taken.
    if (!live.connected) return 'nothing'
    this.write(live)
    this.ask(live)
    const then = this.pick(['switch', 'left out', 'close', ...(this.deletes ? ['delete one' as const] : [])] as const)
    for (const w of this.words) if (!w.decided) { w.decided = true }
    for (const u of this.usage) if (!u.decided) u.decided = true
    if (then === 'switch') await this.toggle()
    else if (then === 'delete one') await this.deleteOne()
    else if (then === 'left out' && !this.left) await this.leaveOrTick()
    else {
      live.signals.ended(live.appId, false)
      this.sessions.splice(this.sessions.indexOf(live), 1)
    }
    await this.settle()
    return `turn in ${live.appId}, ${then} while it is taken`
  }

  /** What does not hold now, each with its rule. */
  check(): string[] {
    this.twoConfigs()
    const all = mem.filesUnder(DATA)
    const holding = (text: string): number => all.filter(([, data]) => data.includes(text)).length
    const copies = all.filter(([name]) => name.startsWith('machine-conversations/') && name.endsWith('.jsonl'))
    const inCopies = (text: string): number => copies.filter(([, data]) => data.includes(text)).length
    const out: string[] = []
    for (const w of this.words) {
      if (w.status === 'never' && holding(w.text)) out.push(`a: a word said while off, or deleted, is kept (${w.text})`)
      if (w.status === 'must') {
        const n = inCopies(w.text)
        if (!n) out.push(`b: a word said with words on is in no copy (${w.text})`)
        if (n > w.holders.size) out.push(`b: a word is in ${n} copies of ${w.holders.size} file(s) (${w.text})`)
      }
      if (this.left && holding(w.text)) out.push(`e: a word of a machine left out is kept (${w.text})`)
    }
    for (const u of this.usage) {
      if (u.status !== 'must') continue
      const n = inCopies(u.id)
      if (!n) out.push(`c: usage looked at is in no copy (${u.id})`)
      if (n > u.holders.size) out.push(`c: usage is in ${n} copies of ${u.holders.size} file(s) (${u.id})`)
    }
    if (this.removed && mem.names(COPIES).some((n) => n === DID || n === `${DID}.gone`)) out.push('e: a folder of a removed machine stands after the next start')
    return out
  }

  get over(): boolean { return this.removed }
}

interface Failure { seed: number; at: number; fault: string; steps: string[] }

/** The sequence of `seed`, up to the first step after which a rule does not hold. */
async function run(seed: number): Promise<Failure | null> {
  const w = new World(seed, !KEPT.includes(seed))
  // The workers' clock, where a delete is noted, is this computer's: the sequence's own.
  vi.spyOn(Date, 'now').mockImplementation(() => w.clock)
  await w.boot()
  if (w.lead > 0) await w.firstTurn()
  const steps: string[] = []
  for (let i = 0; i < 30 && !w.over; i++) {
    steps.push(await w.step())
    const faults = w.check()
    if (faults.length) return { seed, at: i + 1, fault: faults[0], steps }
  }
  return null
}

const one = Number(process.env.MACHINE_MODEL_SEED) || 0
const runs = one ? 1 : Number(process.env.MACHINE_MODEL_RUNS) || 1500
/** Seeds that once broke a rule: run with the steps there were then, none deleting one conversation. */
const KEPT = [8, 10, 15, 67, 816, 1321, 1460, 4392, 139489]
const SEEDS = one ? [one] : [...new Set([...Array.from({ length: runs }, (_, i) => i + 1), ...KEPT])]

describe('conversations of other machines: the rules over sequences of steps', () => {
  it(`holds rules a to e over ${runs} sequences of fixed seeds`, async () => {
    const failed: Failure[] = []
    for (const seed of SEEDS) {
      const f = await run(seed)
      if (f) failed.push(f)
    }
    vi.restoreAllMocks()
    if (failed.length) {
      // The shortest failing prefix of each rule, and every seed that failed it.
      const byRule = new Map<string, Failure[]>()
      for (const f of failed) byRule.set(f.fault[0], [...(byRule.get(f.fault[0]) ?? []), f])
      const said = [...byRule].map(([rule, list]) => {
        const least = [...list].sort((a, b) => a.at - b.at)[0]
        return `rule ${rule}: ${list.length} seed(s): ${list.slice(0, 40).map((f) => f.seed).join(' ')}\n  seed ${least.seed}, after step ${least.at}: ${least.fault}\n${least.steps.map((s, i) => `    ${i + 1}. ${s}`).join('\n')}`
      })
      expect.fail(`${failed.length} of ${SEEDS.length} sequences broke a rule\n${said.join('\n')}`)
    }
  }, one ? 30_000 : Math.max(60_000, SEEDS.length * 100))
})
