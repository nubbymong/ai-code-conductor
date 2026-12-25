/**
 * machine-conversations.ts (2.1.3-beta.44): the conversations of tabs on other
 * machines, copied to this computer as they run. A stand-in answers the two
 * calls a connection has (`conversation.list`, `conversation.read`) from files
 * held in memory; the copies are real files in a data folder of the test's own.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createMachineConversations, type MachineConversationsDeps, type MachineTab } from '../../../src/main/logging/machine-conversations'
import { codexConversationKey } from '../../../src/shared/codex-conversation-key'
import { LOGGING_CONSENT_VERSION } from '../../../src/shared/logging-consent-version'
import { noteCuts } from '../../../src/main/logging/machine-copies-worker'
import { cutNoted, metaOf } from '../../../src/main/logging/machine-copies'
import type { ConversationAsk, ConversationKind } from '../../../src/main/session-helper/protocol'
import type { RemoteSignalDeps } from '../../../src/main/remote-helper/signals'
import { RemoteMachines } from '../../../src/main/remote-helper/machines'

/** The notes beside copies read, by path. */
let notesRead: string[] = []
/** A folder that may not be listed. */
let refused = ''
vi.mock('fs/promises', async (original) => {
  const real = await original<typeof import('fs/promises')>()
  return { ...real, readdir: (folder: string, ...rest: unknown[]) => (folder === refused ? Promise.reject(Object.assign(new Error('EPERM'), { code: 'EPERM' })) : (real.readdir as (...a: unknown[]) => Promise<unknown>)(folder, ...rest)), readFile: (file: string, ...rest: unknown[]) => { if (String(file).endsWith('.copy.json')) notesRead.push(String(file)); return (real.readFile as (...a: unknown[]) => Promise<unknown>)(file, ...rest) } }
})

/** How many times a note of the switches was written; `holdWrite` holds the next one back until it is let go. */
let wordsWrites = 0
let holdWrite: (() => Promise<void>) | null = null
vi.mock('../../../src/main/atomic-write', async (original) => {
  const real = await original<typeof import('../../../src/main/atomic-write')>()
  return { ...real, atomicWriteFileDurable: async (file: string, data: string) => {
    if (file.endsWith('.words.json')) {
      wordsWrites++
      const hold = holdWrite
      holdWrite = null
      await hold?.()
    }
    return real.atomicWriteFileDurable(file, data)
  } }
})

/** A folder the transcripts worker may not list: its reads are the ones that wait for the drive. */
let refusedSync = ''
vi.mock('fs', async (original) => {
  const real = await original<typeof import('fs')>()
  return { ...real, default: real, readdirSync: (folder: unknown, ...rest: unknown[]) => {
    if (folder === refusedSync) throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
    return (real.readdirSync as (...a: unknown[]) => unknown)(folder, ...rest)
  } }
})

const DID_A = 'a'.repeat(32)
const DID_B = 'b'.repeat(32)
const SENTENCE = 'the heron counts fourteen lanterns'

/** A record's time after the tests' clock: said after whatever was switched on by then. */
const LATER = '2026-03-01T11:30:00.000Z'
const said = (text: string, ts = '2026-03-01T10:00:00.000Z'): string =>
  JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content: text } }) + '\n'
const answered = (n: number, ts = '2026-03-01T10:00:01.000Z', text = SENTENCE): string =>
  JSON.stringify({ type: 'assistant', timestamp: ts, sessionId: 's1', requestId: `r${n}`, cwd: '/home/pat/garden', message: { id: `m${n}`, model: 'claude-sonnet-4-5', content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } } }) + '\n'

interface Held { n: number; kind: ConversationKind; time: number; bytes: Buffer; id: string | null }
/** A conversation's own id, as an event of a session gives it. */
const sid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** One machine's holder: the files of one session, and what was asked of it. */
function machine() {
  const files: Held[] = []
  const asked: string[] = []
  let gate: Promise<void> | null = null
  let began: (() => void) | null = null
  let readBegan: (() => void) | null = null
  let readGate: Promise<void> | null = null
  let open = 0
  let most = 0
  const answer = async <T>(what: string, make: () => T): Promise<T> => {
    asked.push(what)
    began?.()
    if (what.startsWith('read')) readBegan?.()
    open++
    most = Math.max(most, open)
    try {
      if (gate) await gate
      if (readGate && what.startsWith('read')) await readGate
      await Promise.resolve()
      return make()
    } finally { open-- }
  }
  return {
    asked,
    mostAtOnce: () => most,
    put(n: number, text: string | Buffer, kind: ConversationKind = 'conversation', time = n, id: string | null = kind === 'conversation' ? sid(n) : null) {
      const bytes = Buffer.from(text)
      const had = files.find((f) => f.n === n)
      if (had) had.bytes = bytes
      else files.push({ n, kind, time, bytes, id })
    },
    /** The file changes its place in the listing, which is sorted by the time of the last change. */
    touch(n: number, time: number) { files.find((f) => f.n === n)!.time = time },
    more(n: number, text: string) {
      const f = files.find((x) => x.n === n)!
      f.bytes = Buffer.concat([f.bytes, Buffer.from(text)])
    },
    /** Every answer waits until the release is called; `asked` settles when the first is asked for. */
    hold(): (() => void) & { asked: Promise<void> } {
      let go!: () => void
      let first!: () => void
      gate = new Promise<void>((r) => { go = r })
      const asked = new Promise<void>((r) => { first = r })
      began = first
      return Object.assign(() => { gate = null; go() }, { asked })
    },
    /** The reads alone wait; a list is answered. `asked` settles when the first read is asked for. */
    holdReads(): (() => void) & { asked: Promise<void> } {
      let go!: () => void
      let first!: () => void
      readGate = new Promise<void>((r) => { go = r })
      const asked = new Promise<void>((r) => { first = r })
      readBegan = first
      return Object.assign(() => { readGate = null; go() }, { asked })
    },
    calls: {
      list: () => answer('list', () => ({ gen: 1, cut: false, entries: files.map((f) => ({ n: f.n, kind: f.kind, size: f.bytes.length, time: f.time, id: f.id })) })),
      read: (ask: ConversationAsk) => answer(`read ${ask.n} ${ask.from}`, () => {
        const f = files.find((x) => x.n === ask.n)!
        return { bytes: f.bytes.subarray(ask.from, ask.from + ask.max), size: f.bytes.length }
      }),
    },
  }
}

let dir: string
let machines: Map<string, ReturnType<typeof machine>>
let tabMachine: Map<string, string>
let settings: { loggingEnabled?: boolean; loggingSubagents?: boolean; loggingOffProviders?: string[]; transcriptsMachinesOff?: string[]; loggingConsentSeen?: boolean; loggingConsentVersion?: number }
let configOff: boolean
let usageOn: boolean
let runs: Array<Record<string, unknown>>
let ended: string[]
let bound: Array<{ appId: string; path: string; format: string }>
let queries: string[]
let changed: string[]
let service: boolean
/** The account each tab is on, and when it was last said (session-directory.ts accountOf, accountWrittenAt). */
let accounts: Map<string, { at: number; id: string | null }>
let clock: number

/** The tabs a start of which has no connection yet: the app has no reads for them until the attach. */
let connecting: Set<string>

function deps(extra: Partial<MachineConversationsDeps> = {}): MachineConversationsDeps {
  return {
    dataDir: () => dir,
    files: (appId) => (connecting.has(appId) ? undefined : machines.get(tabMachine.get(appId) ?? '')?.calls),
    settings: () => settings,
    configOff: () => configOff,
    configIds: () => ['cfg-tab1'],
    machines: () => [DID_A, DID_B],
    usageOn: () => usageOn,
    transcripts: () => (!service ? null : {
      runStart: (meta) => { runs.push(meta as unknown as Record<string, unknown>) },
      runEnd: (sessionId) => { ended.push(sessionId) },
      bindTranscript: (appId, p, _c, _v, format) => { bound.push({ appId, path: p, format: String(format) }) },
      query: async (kind) => { queries.push(kind); return [] },
    }),
    changed: (appId) => { changed.push(appId) },
    account: (appId) => accounts.get(appId) ?? { at: 0, id: null },
    log: () => {},
    now: () => clock,
    ...extra,
  }
}

const quiet = (): RemoteSignalDeps => ({ toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }) as unknown as RemoteSignalDeps

const tab = (appId: string, did: string, extra: Partial<MachineTab> = {}): MachineTab =>
  ({ appId, did, provider: 'claude', format: 'claude-jsonl', cwd: '/home/pat/garden', configId: `cfg-${appId}`, configLabel: 'Garden', accountKey: '', ...extra })

/** Every copy noted as the transcripts worker notes those of conversations deleted here, at the tests' time. */
function noteDeleted(): string[] {
  const now = vi.spyOn(Date, 'now').mockReturnValue(clock)
  try { return noteCuts(path.join(dir, 'machine-conversations'), () => true) } finally { now.mockRestore() }
}

/** A tab of machine `did` as the app watches it: its signals, and a turn's end. */
function watch(mc: ReturnType<typeof createMachineConversations>, appId: string, did = DID_A, extra: Partial<MachineTab> = {}) {
  tabMachine.set(appId, did)
  if (!machines.has(did)) machines.set(did, machine())
  const signals = mc.watch(quiet(), tab(appId, did, extra))
  let seq = 0
  return {
    machine: machines.get(did)!,
    signals,
    /** A start of the tab as the app sees it: no reads until `attach`. */
    start: (kind: 'launch' | 'attach') => { connecting.add(appId); signals.started!(appId, kind, did) },
    attach: async () => { connecting.delete(appId); mc.attached(appId); await mc.settle() },
    event: (kind: string) => signals.event(appId, { seq: ++seq, kind, payload: {}, lost: 0 } as never),
    turn: async () => { signals.event(appId, { seq: ++seq, kind: 'Stop', payload: {}, lost: 0 } as never); await mc.settle() },
  }
}

const allFiles = (root: string): string[] => fs.existsSync(root)
  ? fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name))
  : []
/** The files of the whole data folder that hold `text`. */
const holding = (text: string): string[] => allFiles(dir).filter((f) => fs.readFileSync(f, 'utf8').includes(text))
const copies = (did = DID_A): string[] => allFiles(path.join(dir, 'machine-conversations', did)).filter((f) => f.endsWith('.jsonl')).sort()
const copyText = (did = DID_A): string => copies(did).map((f) => fs.readFileSync(f, 'utf8')).join('')

beforeEach(() => {
  refused = ''
  refusedSync = ''
  connecting = new Set()
  dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'mc-'))
  machines = new Map()
  tabMachine = new Map()
  settings = {}
  configOff = false
  usageOn = true
  runs = []
  ended = []
  bound = []
  queries = []
  changed = []
  service = true
  accounts = new Map()
  clock = Date.parse('2026-03-01T11:00:00.000Z')
})
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

describe('when a machine is asked', () => {
  it('asks at a turn ending, a sub-agent ending and when a start or an attach has its connection, and at no other time', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('hello') + answered(1))
    for (const kind of ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SessionStart', 'Notification']) t.event(kind)
    t.signals.status('tab1', {} as never)
    await mc.settle()
    expect(t.machine.asked).toEqual([])
    // A start says nothing yet: there is no connection to ask over.
    for (const kind of ['launch', 'attach'] as const) t.start(kind)
    await mc.settle()
    expect(t.machine.asked).toEqual([])
    for (const ask of [() => { void t.attach() }, () => t.event('Stop'), () => t.event('StopFailure'), () => t.event('SubagentStop')]) {
      const before = t.machine.asked.filter((a) => a === 'list').length
      ask()
      await mc.settle()
      expect(t.machine.asked.filter((a) => a === 'list').length).toBe(before + 1)
    }
  })

  it('asks from a little before the byte it has: one list and one read for a turn', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    const first = said('one'.repeat(500)) + answered(1)
    t.machine.put(1, first)
    await t.turn()
    t.machine.asked.length = 0
    t.machine.more(1, said('two') + answered(2))
    await t.turn()
    // The last 1,024 bytes it took are read again in the same read, to know the file is the one it had.
    expect(t.machine.asked).toEqual(['list', `read 1 ${Buffer.byteLength(first) - 1024}`])
    expect(copyText()).toBe(t.machine.calls && first + said('two') + answered(2))
    t.machine.asked.length = 0
    await t.turn()
    expect(t.machine.asked).toEqual(['list'])
  })

  it('takes a line only when it is whole', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    const whole = said('one')
    t.machine.put(1, whole + '{"type":"user","mess')
    await t.turn()
    expect(copyText()).toBe(whole)
    t.machine.put(1, whole + said('two'))
    await t.turn()
    expect(copyText()).toBe(whole + said('two'))
  })

  it('takes a file that became shorter again, from its start', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    const head = said('one')
    t.machine.put(1, head + said('two') + said('three'))
    await t.turn()
    const before = copies()
    t.machine.put(1, head + said('again'))
    await t.turn()
    expect(copyText()).toBe(head + said('again'))
    expect(copies()).not.toEqual(before)
  })

  it('has one answer at a time from a machine, and other machines do not wait', async () => {
    const mc = createMachineConversations(deps())
    const one = watch(mc, 'tab1')
    const two = watch(mc, 'tab2')
    const other = watch(mc, 'tab3', DID_B)
    one.machine.put(1, said('one'))
    other.machine.put(1, said('other'))
    const go = one.machine.hold()
    one.event('Stop')
    one.event('Stop')
    two.event('Stop')
    other.event('Stop')
    await mc.settle(DID_B)
    expect(copyText(DID_B)).toBe(said('other'))
    expect(copies(DID_A)).toEqual([])
    go()
    await mc.settle()
    expect(one.machine.mostAtOnce()).toBe(1)
  })

  it('stops when the tab is closed in the middle, and asks nothing for it after', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('one'))
    const go = t.machine.hold()
    t.event('Stop')
    await go.asked
    t.signals.ended!('tab1')
    go()
    await mc.settle()
    expect(t.machine.asked).toEqual(['list'])
    t.event('Stop')
    await mc.settle()
    expect(t.machine.asked).toEqual(['list'])
    expect(copies()).toEqual([])
  })
})

describe('which file is which', () => {
  const start = said('one start')

  it('takes a file put in the place of the one it had, no shorter, from its start', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, start + said('two'))
    await t.turn()
    const before = copies()
    t.machine.put(1, start + said('uno') + said('dos'))
    await t.turn()
    expect(copyText()).toBe(start + said('uno') + said('dos'))
    expect(copies()).not.toEqual(before)
  })

  it('keeps two conversations of one listing apart though their first lines are the same', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, start + said('of the first'))
    t.machine.put(2, start + said('of the second'))
    await t.turn()
    expect(copies().map((f) => fs.readFileSync(f, 'utf8')).sort()).toEqual([start + said('of the first'), start + said('of the second')].sort())
  })

  it('goes on with the copy of the file it matches when two files carry one conversation id, over a restart too', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    const first = start + said('of the first')
    t.machine.put(1, first, 'conversation', 1, sid(9))
    await t.turn()
    const one = copies()[0]
    t.machine.put(2, start + said('of the second'), 'conversation', 2, sid(9))
    t.machine.more(1, said('the first goes on'))
    await t.turn()
    expect(copies()).toHaveLength(2)
    expect(fs.readFileSync(one, 'utf8')).toBe(first + said('the first goes on'))
    const was = copies().map((f) => [f, fs.readFileSync(f, 'utf8')])
    // The app starts again and the newer file is listed first: each copy still goes with its own file.
    t.machine.touch(1, 5)
    const again = createMachineConversations(deps())
    const after = watch(again, 'tab1')
    await after.turn()
    expect(copies().map((f) => [f, fs.readFileSync(f, 'utf8')])).toEqual(was)
  })

  it('takes a second file of a conversation noted with indexing off from where it is first seen', async () => {
    settings = { loggingEnabled: false }
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    const first = said(SENTENCE) + answered(1)
    t.machine.put(1, first, 'conversation', 1, sid(9))
    await t.turn()
    settings = {}
    const again = watch(createMachineConversations(deps()), 'tab1')
    again.machine.put(2, first + said('another way'), 'conversation', 2, sid(9))
    await again.turn()
    expect(holding('heron')).toEqual([])
    again.machine.more(2, said('after it'))
    await again.turn()
    expect(holding('heron')).toEqual([])
    expect(copyText()).toContain('after it')
  })

  it('keeps what it has of a conversation when a new tab lists only another file of it', async () => {
    const mc = createMachineConversations(deps())
    const one = watch(mc, 'tab1')
    const start = said('the start of both')
    one.machine.put(1, start + said('only in the first'), 'conversation', 1, sid(9))
    await one.turn()
    one.signals.ended!('tab1')
    const again = watch(createMachineConversations(deps()), 'tab2')
    again.machine.put(1, start + said('another way'), 'conversation', 2, sid(9))
    await again.turn()
    expect(holding('only in the first')).toHaveLength(1)
    expect(holding('another way')).toHaveLength(1)
  })

  it('rewritten with a new head, a file keeps what was said before words were switched on out of its new copy', async () => {
    const mc = createMachineConversations(deps())
    settings = { loggingEnabled: false }
    await mc.settingsSaved(); await mc.settle()
    const t = watch(mc, 'tab1')
    settings = {}
    await mc.settingsSaved(); await mc.settle()
    // Its first record is new, the records after it are the old ones.
    t.machine.put(1, said('a new head', LATER) + said('the otter counts pebbles'), 'conversation', 1, sid(9))
    const u = watch(mc, 'tab2')
    await u.turn()
    expect(holding('the otter counts pebbles')).toEqual([])
    expect(holding('a new head')).toHaveLength(1)
  })

  it('gives a file that grew out of another its own copy when it is listed alone', async () => {
    const t = watch(createMachineConversations(deps()), 'tab1')
    const both = said('the first turn') + said('the second turn')
    t.machine.put(1, said('the first turn'), 'conversation', 1, sid(9))
    t.machine.put(2, both, 'conversation', 2, sid(9))
    await t.turn()
    // The next start's holder names the longer of the two alone.
    machines.set(DID_A, machine())
    const u = watch(createMachineConversations(deps()), 'tab1')
    u.machine.put(7, both + said('the third turn'), 'conversation', 3, sid(9))
    await u.turn()
    expect(holding('the second turn')).toHaveLength(1)
    expect(holding('the third turn')).toHaveLength(1)
  })

  it('takes a file rewritten while its tab was away into the copy another tab made of it since', async () => {
    const mc = createMachineConversations(deps())
    const own = (appId: string) => {
      const t = watch(mc, appId)
      const held = machine()
      machines.set(appId, held)
      tabMachine.set(appId, appId)
      return { ...t, machine: held }
    }
    const one = own('tab1')
    one.machine.put(1, said('before the rewrite'), 'conversation', 1, sid(9))
    await one.turn()
    const after = said('a new head') + said('after the rewrite')
    const two = own('tab2')
    two.machine.put(1, after, 'conversation', 2, sid(9))
    await two.turn()
    one.machine.put(1, after, 'conversation', 2, sid(9))
    await one.turn()
    one.machine.more(1, said('one more'))
    await one.turn()
    expect(holding('after the rewrite')).toHaveLength(1)
    expect(holding('one more')).toHaveLength(1)
    // What the first copy held is still there.
    expect(holding('before the rewrite')).toHaveLength(1)
  })

  it('keeps one copy for two tabs that list one file, as when one takes up a conversation the other had', async () => {
    const mc = createMachineConversations(deps())
    const one = watch(mc, 'tab1')
    const two = watch(mc, 'tab2')
    const own = machine()
    machines.set('tab2', own)
    tabMachine.set('tab2', 'tab2')
    const first = said('said once') + answered(1)
    one.machine.put(1, first, 'conversation', 1, sid(9))
    await one.turn()
    one.machine.put(2, said('after clear'), 'conversation', 2, sid(10))
    await one.turn()
    own.put(1, first, 'conversation', 1, sid(9))
    await two.turn()
    own.more(1, said('said on in the second tab'))
    await two.turn()
    expect(copies()).toHaveLength(2)
    expect(holding('said once')).toHaveLength(1)
    expect(holding('said on in the second tab')).toHaveLength(1)
  })

  it('keeps a copy each for two tabs that list different files of one conversation id', async () => {
    const mc = createMachineConversations(deps())
    const one = watch(mc, 'tab1')
    const two = watch(mc, 'tab2')
    const theirs = machine()
    machines.set('tab2', theirs)
    tabMachine.set('tab2', 'tab2')
    one.machine.put(1, said('the first of one'.repeat(100)) + said('and more of one'), 'conversation', 1, sid(9))
    theirs.put(1, said('the first of two'.repeat(100)), 'conversation', 1, sid(9))
    for (let i = 0; i < 3; i++) {
      await one.turn()
      await two.turn()
      one.machine.more(1, said(`one, turn ${i}`))
      theirs.more(1, said(`two, turn ${i}`))
    }
    expect(copies()).toHaveLength(2)
    for (const text of ['and more of one', 'the first of two', 'one, turn 1', 'two, turn 1']) expect(copyText()).toContain(text)
    // Each file was read from its first byte once, and on from where it was after that.
    for (const holder of [one.machine, theirs]) expect(holder.asked.filter((a) => a === 'read 1 0')).toHaveLength(1)
  })

  it('takes a conversation it has no id for, for its numbers only', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(SENTENCE) + answered(1), 'conversation', 1, null)
    await t.turn()
    expect(holding('heron')).toEqual([])
    expect(copyText()).toContain('"m1"')
    expect(runs).toEqual([])
  })
})

describe('words and numbers', () => {
  it('keeps the file byte for byte and tells Transcripts, once, under the machine', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(SENTENCE) + answered(1))
    await t.turn()
    t.machine.more(1, said('more'))
    await t.turn()
    expect(copyText()).toBe(said(SENTENCE) + answered(1) + said('more'))
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ sessionId: 'tab1', machine: DID_A, provider: 'claude', projectCwd: '/home/pat/garden', configId: 'cfg-tab1' })
    expect(bound).toEqual([{ appId: 'tab1', path: copies()[0], format: 'claude-jsonl' }])
  })

  it('keeps numbers only with indexing off: no word in any file of the data folder', async () => {
    settings = { loggingEnabled: false }
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(SENTENCE) + answered(1))
    await t.turn()
    expect(holding('heron')).toEqual([])
    const lines = copyText().trim().split('\n').map((l) => JSON.parse(l))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toEqual({ type: 'assistant', timestamp: '2026-03-01T10:00:01.000Z', sessionId: 's1', requestId: 'r1', cwd: '/home/pat/garden', message: { id: 'm1', model: 'claude-sonnet-4-5', usage: { input_tokens: 10, output_tokens: 5 } } })
    expect(runs).toEqual([])
    expect(bound).toEqual([])
  })

  it.each([
    ['the config\'s own switch', () => { configOff = true }],
    ['the switch for Claude', () => { settings = { loggingOffProviders: ['claude'] } as never }],
  ])('keeps no word with %s off', async (_name, off) => {
    off()
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(SENTENCE) + answered(1))
    await t.turn()
    expect(holding('heron')).toEqual([])
    expect(copies()).toHaveLength(1)
  })

  it('reads no byte and copies nothing with indexing and Tokenomics both off', async () => {
    settings = { loggingEnabled: false }
    usageOn = false
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(SENTENCE))
    await t.turn()
    expect(t.machine.asked).toEqual(['list'])
    expect(copies()).toEqual([])
    expect(holding('heron')).toEqual([])
  })

  it('takes an agent\'s file for its numbers only, and not at all without Tokenomics', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('main'))
    t.machine.put(2, said(SENTENCE) + answered(7), 'agent')
    await t.turn()
    expect(holding('heron')).toEqual([])
    expect(copyText()).toContain('"m7"')
    usageOn = false
    t.machine.asked.length = 0
    t.machine.more(2, answered(8))
    await t.turn()
    expect(t.machine.asked).toEqual(['list'])
  })

  it('stops keeping words as soon as indexing is switched off, and a running tab keeps none after it is on again', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('before'))
    await t.turn()
    settings = { loggingEnabled: false }
    void mc.settingsSaved()
    expect(ended).toEqual(['tab1'])
    t.machine.more(1, said(SENTENCE) + answered(1))
    settings = {}
    await mc.settingsSaved(); await mc.settle()
    t.machine.more(1, said('after the switch'))
    await t.turn()
    // A later turn is kept no more than the first: the tab keeps none until it is started again.
    t.machine.more(1, said('a turn later'))
    await t.turn()
    expect(holding('heron')).toEqual([])
    expect(holding('after the switch')).toEqual([])
    expect(holding('a turn later')).toEqual([])
    expect(copyText()).toContain('before')
    expect(copyText()).toContain('"m1"')
    expect(runs).toHaveLength(1)
    // Started again: what is said from then on is kept.
    const again = watch(mc, 'tab1')
    await again.turn()
    again.machine.more(1, said('after a new start'))
    await again.turn()
    expect(holding('heron')).toEqual([])
    expect(holding('after the switch')).toEqual([])
    expect(copyText()).toContain('after a new start')
    expect(runs).toHaveLength(2)
  })
})

describe('what was said while indexing was off is never words later', () => {
  const offWords = 'the walrus keeps the ledger'
  /** A tab with indexing on for its config only, and the same conversation resumed by another tab. */
  const resume = (mc: ReturnType<typeof createMachineConversations>, appId: string, did = DID_A) => watch(mc, appId, did, { configId: `cfg-${appId}` })

  it('when the tab is closed and the conversation is resumed under another config, whatever the times in it say', async () => {
    const off = new Set(['cfg-tab1'])
    usageOn = false
    const mc = createMachineConversations(deps({ configOff: (id) => off.has(String(id)) }))
    const one = resume(mc, 'tab1')
    one.machine.put(1, said(offWords, '1999-01-01T00:00:00.000Z') + answered(1), 'conversation', 1, sid(7))
    await one.turn()
    one.signals.ended!('tab1')
    usageOn = true
    const two = resume(mc, 'tab2')
    two.machine.more(1, said('said again while on', '1999-01-01T00:00:00.000Z'))
    await two.turn()
    two.machine.more(1, said('and more'))
    await two.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('and more')
    expect(copyText()).toContain('"m1"')
  })

  it('with indexing and Tokenomics both off: only the lengths are noted, and nothing of it is taken later', async () => {
    settings = { loggingEnabled: false }
    usageOn = false
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(offWords) + answered(1))
    await t.turn()
    expect(t.machine.asked).toEqual(['list'])
    expect(holding(offWords)).toEqual([])
    settings = {}
    usageOn = true
    const again = watch(createMachineConversations(deps()), 'tab1')
    again.machine.more(1, said('before the first look'))
    await again.turn()
    again.machine.more(1, said('after it'))
    await again.turn()
    expect(holding(offWords)).toEqual([])
    expect(holding('before the first look')).toEqual([])
    expect(copyText()).toContain('after it')
    expect(copyText()).toContain('"m1"')
  })

  it('a switch off and on between two looks counts as off', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('before'))
    await t.turn()
    settings = { loggingEnabled: false }
    await mc.settingsSaved(); await mc.settle()
    t.machine.more(1, said(offWords))
    settings = {}
    await mc.settingsSaved(); await mc.settle()
    await mc.settle()
    const again = watch(createMachineConversations(deps()), 'tab1')
    await again.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('before')
  })

  it('in an app started with indexing off, the switch turned on counts from the next start of the app', async () => {
    service = false
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(offWords) + answered(1))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    service = true
    const again = watch(createMachineConversations(deps()), 'tab1')
    again.machine.more(1, said('then'))
    await again.turn()
    again.machine.more(1, said('after it'))
    await again.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('after it')
  })
})

describe('a conversation whose words were left out stays so in every file of it', () => {
  const offWords = 'the walrus keeps the ledger'
  const first = said(offWords) + answered(1)

  /** A conversation said with indexing off and seen so, then a look with it on again. */
  async function leftOutOnce() {
    settings = { loggingEnabled: false }
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, first, 'conversation', 1, sid(9))
    await t.turn()
    settings = {}
    const again = createMachineConversations(deps())
    const u = watch(again, 'tab1')
    await u.turn()
    expect(holding(offWords)).toEqual([])
    return { mc: again, t: u }
  }

  /** A tab whose holder lists its own files only. */
  function own(mc: ReturnType<typeof createMachineConversations>) {
    const t = watch(mc, 'tab1')
    const held = machine()
    machines.set('tab1', held)
    tabMachine.set('tab1', 'tab1')
    return { ...t, machine: held }
  }
  const save = async (mc: ReturnType<typeof createMachineConversations>, next: typeof settings) => { settings = next; await mc.settingsSaved(); await mc.settle() }

  it('words added to a second file while off, listed with the first, stay out when a later start lists one file that has them', async () => {
    let mc = createMachineConversations(deps())
    const t = own(mc)
    t.machine.put(1, said('one one one'), 'conversation', 1, sid(9))
    t.machine.put(2, said('two'), 'conversation', 2, sid(9))
    await t.turn()
    await save(mc, { loggingEnabled: false })
    t.machine.more(2, said(offWords))
    await t.turn()
    t.signals.ended!('tab1')
    await save(mc, {})
    mc = createMachineConversations(deps())
    const u = own(mc)
    u.machine.put(1, said('two') + said(offWords), 'conversation', 2, sid(9))
    await u.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('partly left out in an earlier start, listed unchanged, then a second file of it: the words stay out', async () => {
    settings = { loggingEnabled: false }
    let t = own(createMachineConversations(deps()))
    t.machine.put(1, said(offWords), 'conversation', 1, sid(9))
    await t.turn()
    settings = {}
    for (let start = 0; start < 2; start++) {
      t = own(createMachineConversations(deps()))
      t.machine.put(1, said(offWords), 'conversation', 1, sid(9))
      await t.turn()
    }
    t.machine.put(2, said(offWords) + said('back'), 'conversation', 2, sid(9))
    await t.turn()
    expect(holding(offWords)).toEqual([])
  })

  /** Indexing is off for the config of `tab2` alone, and stays off. */
  const oneConfigOff = () => createMachineConversations(deps({ configOff: (configId) => configId === 'cfg-tab2' }))

  it('left out by a tab of an off config, a second file of it in another tab keeps those words out', async () => {
    const mc = oneConfigOff()
    const off = watch(mc, 'tab2')
    off.machine.put(1, said(offWords), 'conversation', 1, sid(9))
    await off.turn()
    off.signals.ended!('tab2')
    // The first of its files listed gets the copy noted then; the second has no note of its own.
    const on = own(mc)
    on.machine.put(1, said(offWords), 'conversation', 1, sid(9))
    on.machine.put(2, said(offWords) + said('another way'), 'conversation', 2, sid(9))
    await on.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('left out by a tab of an off config, every copy of it is noted so, not only its first', async () => {
    const mc = oneConfigOff()
    let t = own(mc)
    t.machine.put(1, said('one one one'), 'conversation', 1, sid(9))
    t.machine.put(2, said('two'), 'conversation', 2, sid(9))
    await t.turn()
    t.signals.ended!('tab1')
    // With Tokenomics off, the note is all a look with words off leaves: no byte is read.
    usageOn = false
    const off = watch(mc, 'tab2')
    off.machine.put(1, said('two') + said(offWords), 'conversation', 2, sid(9))
    await off.turn()
    off.signals.ended!('tab2')
    t = own(mc)
    t.machine.put(1, said('two') + said(offWords), 'conversation', 2, sid(9))
    await t.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('goes by the config a conversation is on now, also where its resume brought nothing new', async () => {
    let isOff = false
    const mc = createMachineConversations(deps({ configOff: (configId) => isOff && configId === 'cfg-tab2' }))
    const before = watch(mc, 'tab2')
    before.machine.put(1, said('begun on one config'), 'conversation', 1, sid(9))
    await before.turn()
    before.signals.ended!('tab2')
    const now = watch(mc, 'tab1')
    await now.turn()
    isOff = true
    await mc.settingsSaved(); await mc.settle()
    now.machine.more(1, said('said on the other', LATER))
    await now.turn()
    expect(holding('said on the other')).toHaveLength(1)
  })

  it('a second file of it that turns up later starts its words where it then ends', async () => {
    const { t } = await leftOutOnce()
    t.machine.put(2, first + said('another way'), 'conversation', 2, sid(9))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    t.machine.more(2, said('after going back'))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('after going back')
  })

  it('a file put in its place starts its words where it then ends', async () => {
    const { t } = await leftOutOnce()
    t.machine.put(1, said('written over '.repeat(40)) + said(offWords) + answered(1), 'conversation', 1, sid(9))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    t.machine.more(1, said('after the change', LATER))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('after the change')
  })

  const tick = async (mc: ReturnType<typeof createMachineConversations>, more: typeof settings = {}) => { settings = { ...more, transcriptsMachinesOff: [] }; await mc.settingsSaved(); await mc.settle() }
  const leave = async (mc: ReturnType<typeof createMachineConversations>, more: typeof settings = {}) => { settings = { ...more, transcriptsMachinesOff: [DID_A] }; await mc.settingsSaved(); await mc.settle() }

  it('its machine left out and ticked again: what was left out stays out, and what was said with indexing on is taken again', async () => {
    const { mc, t } = await leftOutOnce()
    t.machine.more(1, said('said with it on'))
    await t.turn()
    await leave(mc)
    expect(copies()).toEqual([])
    expect(holding('said with it on')).toEqual([])
    t.machine.more(1, said('said while left out'))
    await tick(mc)
    await t.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('said with it on')
    expect(holding('said while left out')).toEqual([])
    expect(copyText()).toContain('"m1"')
    t.machine.more(1, said('said after the tick'))
    await t.turn()
    expect(copyText()).toContain('said after the tick')
  })

  /** A conversation taken, then its machine left out. */
  async function takenThenLeft() {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('taken before') + answered(1), 'conversation', 1, sid(9))
    await t.turn()
    await leave(mc)
    return { mc, t }
  }
  const newWords = 'the ibis folds seven maps'

  it('rewritten after its machine was ticked again, a file is numbers to where it then ends, and what is said after is kept', async () => {
    const { mc, t } = await takenThenLeft()
    t.machine.more(1, said(`said while left out ${'z'.repeat(800)}`))
    await tick(mc)
    await t.turn()
    t.machine.put(1, said('old history') + said('y'.repeat(200), LATER))
    await t.turn()
    expect(holding('old history')).toEqual([])
    t.machine.more(1, said('said after the rewrite', LATER))
    await t.turn()
    expect(copyText()).toContain('said after the rewrite')
  })

  it('left out a second time: what was left out the first time still stays out', async () => {
    const { mc, t } = await takenThenLeft()
    t.machine.more(1, said('said while left out'))
    await tick(mc)
    await t.turn()
    await leave(mc)
    await tick(mc)
    await t.turn()
    expect(holding('said while left out')).toEqual([])
    expect(copyText()).toContain('taken before')
  })

  it('a longer file put in the place of one kept over a leave-out is taken as one with no note', async () => {
    const { mc, t } = await takenThenLeft()
    t.machine.put(1, said(newWords) + said('x'.repeat(2000)))
    await tick(mc)
    await t.turn()
    expect(holding(newWords)).toEqual([])
    expect(holding('x'.repeat(100))).toEqual([])
  })

  it('another file of a conversation kept over a leave-out, listed alone by a new tab, is taken as one with no note', async () => {
    const { mc } = await takenThenLeft()
    await tick(mc)
    const u = watch(mc, 'tab3')
    const own = machine()
    machines.set('tab3', own)
    tabMachine.set('tab3', 'tab3')
    own.put(1, said('taken before') + said(newWords), 'conversation', 1, sid(9))
    await u.turn()
    expect(holding(newWords)).toEqual([])
    own.more(1, said('said on in it', LATER))
    await u.turn()
    expect(copyText()).toContain('said on in it')
  })

  it('indexing switched off while its machine was left out: none of it is words once ticked again', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('said with it on'), 'conversation', 1, sid(9))
    await t.turn()
    await leave(mc)
    await leave(mc, { loggingEnabled: false })
    t.machine.more(1, said(offWords))
    await leave(mc)
    await tick(mc)
    const u = watch(mc, 'tab1')
    await u.turn()
    expect(holding(offWords)).toEqual([])
    u.machine.more(1, said('after it'))
    await u.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('after it')
  })

  it('indexing switched off while no tab of the conversation is connected: none of what was said then is words later', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('said with it on'), 'conversation', 1, sid(9))
    await t.turn()
    t.signals.ended!('tab1')
    settings = { loggingEnabled: false }
    await mc.settingsSaved(); await mc.settle()
    t.machine.more(1, said(offWords))
    settings = {}
    await mc.settingsSaved(); await mc.settle()
    const u = watch(mc, 'tab1')
    await u.turn()
    expect(holding(offWords)).toEqual([])
    u.machine.more(1, said('after it'))
    await u.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('after it')
  })

  it('a start whose transcript service is not there, with indexing on, takes nothing from what a conversation may keep', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('said with it on'), 'conversation', 1, sid(9))
    await t.turn()
    t.signals.ended!('tab1')
    t.machine.more(1, said('said while the app was closed'))
    service = false
    await mc.settingsSaved(); await mc.settle()
    await mc.settle()
    service = true
    const u = watch(mc, 'tab1')
    u.machine.put(1, said('said with it on') + said('said while the app was closed'), 'conversation', 1, sid(9))
    await u.turn()
    expect(copyText()).toContain('said while the app was closed')
  })

  it('left out from the start with indexing off: after the app starts again, a tab takes its words from where the file then ends', async () => {
    const mc = createMachineConversations(deps())
    await leave(mc, { loggingEnabled: false })
    const t = watch(mc, 'tab1')
    t.machine.put(1, first, 'conversation', 1, sid(9))
    await t.turn()
    await tick(mc)
    t.signals.ended!('tab1')
    const again = createMachineConversations(deps())
    await again.settingsSaved(); await again.settle()
    const u = watch(again, 'tab2')
    u.start('launch')
    await u.attach()
    expect(holding(offWords)).toEqual([])
    u.machine.more(1, said('after it'))
    await u.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('after it')
  })

  it('a conversation begun after the machine is ticked again keeps all its words', async () => {
    const mc = createMachineConversations(deps())
    await leave(mc)
    await tick(mc)
    const t = watch(mc, 'tab1')
    t.start('launch')
    await t.attach()
    const after = said(offWords, LATER) + answered(1, LATER)
    t.machine.put(1, after, 'conversation', 1, sid(9))
    await t.turn()
    expect(copyText()).toBe(after)
  })

  it('with the note of its length gone, its words start where the file ends when its machine is ticked again', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('said before'), 'conversation', 1, sid(9))
    await t.turn()
    await leave(mc)
    for (const f of allFiles(path.join(dir, 'machine-conversations', DID_A)).filter((x) => x.endsWith('.copy.json'))) fs.rmSync(f)
    await tick(mc)
    await t.turn()
    expect(holding('said before')).toEqual([])
    t.machine.more(1, said('after it'))
    await t.turn()
    expect(copyText()).toContain('after it')
  })
})

describe('a conversation with no note is as old as its first record', () => {
  const offWords = 'the otter counts pebbles'
  const save = async (mc: ReturnType<typeof createMachineConversations>, next: typeof settings) => { settings = next; await mc.settingsSaved(); await mc.settle(); clock += 1000 }
  /** A second tab of the machine with a holder of its own, which lists only its own files. */
  function second(mc: ReturnType<typeof createMachineConversations>) {
    const t = watch(mc, 'tab2')
    const own = machine()
    machines.set('tab2', own)
    tabMachine.set('tab2', 'tab2')
    return { ...t, machine: own }
  }

  it.each([
    ['one begun in a tab while its machine was left out and indexing was off, that had a turn', { transcriptsMachinesOff: [DID_A], loggingEnabled: false }, true],
    ['one in a tab that only attached while indexing was off, with no turn', { loggingEnabled: false }, false],
  ])('keeps no word of %s, when a tab that has looked turns to it', async (_, off, turns) => {
    const mc = createMachineConversations(deps())
    await save(mc, off)
    const one = watch(mc, 'tab1')
    one.machine.put(1, said(offWords) + answered(1), 'conversation', 1, sid(1))
    if (turns) await one.turn()
    await save(mc, {})
    const two = second(mc)
    two.machine.put(1, said('first of the second', LATER), 'conversation', 1, sid(2))
    await two.turn()
    // /resume: its holder lists the earlier conversation too.
    two.machine.put(2, said(offWords) + answered(1), 'conversation', 2, sid(1))
    await two.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('first of the second')
  })

  it.each([
    ['names no time', JSON.stringify({ type: 'user', message: { role: 'user', content: offWords } }) + '\n', false],
    ['is older than the switch-on', said(offWords), false],
    ['is newer than the switch-on', said(offWords, LATER), true],
  ])('takes a conversation whose first record %s for what it is, from the switch-on of the config on', async (_, text, kept) => {
    let off = true
    const mc = createMachineConversations(deps({ configOff: () => off }))
    await save(mc, {})
    off = false
    await save(mc, {})
    const t = watch(mc, 'tab1')
    t.machine.put(1, text, 'conversation', 1, sid(1))
    await t.turn()
    expect(holding(offWords).length).toBe(kept ? 1 : 0)
  })

  it('written afresh after a switch-on, keeps what was said before it as numbers, though none of it was ever left out', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('said first', '2026-03-01T10:00:00.000Z') + said('said second'))
    await t.turn()
    // Another assistant's switch, off and on again: no word of this conversation was left out, and words count from then.
    const both = { loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION }
    for (const next of [both, { ...both, loggingOffProviders: ['codex'] }, both]) await save(mc, next)
    t.machine.put(1, said('said first') + said('said since', LATER))
    await t.turn()
    expect(holding('said first')).toEqual([])
    expect(copyText()).toContain('said since')
  })

  it('rewritten after its conversation moved to a config that is on, a file keeps no word said while its config was off', async () => {
    let off = false
    const mc = createMachineConversations(deps({ configOff: (id) => off && id === 'cfg-tab1' }))
    await save(mc, {})
    const one = watch(mc, 'tab1')
    one.machine.put(1, said('taken before'), 'conversation', 1, sid(1))
    await one.turn()
    off = true
    await save(mc, {})
    one.machine.more(1, said(offWords))
    await one.turn()
    // /resume in a tab of a config that is on: no switch of the machine's was turned on again, so no time says what is old.
    const two = second(mc)
    two.machine.put(1, said('taken before') + said(offWords), 'conversation', 1, sid(1))
    await two.turn()
    expect(holding(offWords)).toEqual([])
    // Written afresh there, longer than before: the words now lie beyond where they lay.
    two.machine.put(1, said('x'.repeat(300)) + said(offWords))
    await two.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('counts a saved config\'s own switch turned on again as a switch-on', async () => {
    let off = true
    const mc = createMachineConversations(deps({ configOff: (id) => off && id === 'cfg-tab1' }))
    await save(mc, {})
    off = false
    await save(mc, {})
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(offWords), 'conversation', 1, sid(1))
    await t.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('counts an app started with no log service, and then one with it, as a switch-on', async () => {
    service = false
    const none = createMachineConversations(deps())
    await none.appStarted()
    await none.settle()
    clock += 1000
    service = true
    const mc = createMachineConversations(deps())
    await save(mc, {})
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(offWords), 'conversation', 1, sid(1))
    await t.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('counts everything until now as said before, where the note of the switches does not read', async () => {
    fs.mkdirSync(path.join(dir, 'machine-conversations'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'machine-conversations', `${DID_A}.words.json`), '{"off":')
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(offWords), 'conversation', 1, sid(1))
    await t.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('keeps out of a copy what a look already under way is given after everything was deleted', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('taken before'), 'conversation', 1, sid(1))
    await t.turn()
    t.machine.more(1, said(offWords))
    const release = t.machine.holdReads()
    t.event('Stop')
    await release.asked
    await mc.deletedAll()
    release()
    await mc.settle()
    expect(holding(offWords)).toEqual([])
  })

  /** The note of the switches kept for a machine. */
  const wordsNote = (did: string) => path.join(dir, 'machine-conversations', `${did}.words.json`)

  it('keeps the time of Delete all over a note of the switches that was being written when it was asked', async () => {
    const mc = createMachineConversations(deps())
    await save(mc, {})
    let release = (): void => {}
    const began = new Promise<void>((resolve) => { holdWrite = () => new Promise<void>((let_) => { release = let_; resolve() }) })
    settings = { loggingEnabled: false }
    await mc.settingsSaved()
    await began
    await mc.deletedAll()
    release()
    await mc.settle()
    for (const did of [DID_A, DID_B]) expect(JSON.parse(fs.readFileSync(wordsNote(did), 'utf8')).deleted, did).toBe(clock)
  })

  it('writes the note of the switches only where it would change', async () => {
    const mc = createMachineConversations(deps())
    await save(mc, {})
    const before = wordsWrites
    await save(mc, {})
    expect(wordsWrites).toBe(before)
    await save(mc, { loggingEnabled: false })
    expect(wordsWrites).toBeGreaterThan(before)
  })

  it('writes no note of the switches for a machine that was removed, though the left-out list still names it', async () => {
    const gone = 'c'.repeat(32)
    const mc = createMachineConversations(deps())
    await save(mc, { transcriptsMachinesOff: [gone] })
    expect(fs.existsSync(wordsNote(gone))).toBe(false)
    expect(fs.existsSync(wordsNote(DID_A))).toBe(true)
  })

  it('reads a line with no time as said when the one before it was, though that one was taken at an earlier look', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('taken before'), 'conversation', 1, sid(1))
    await t.turn()
    await mc.deletedAll()
    t.machine.more(1, said('said after', LATER))
    await t.turn()
    t.machine.more(1, JSON.stringify({ type: 'user', message: { role: 'user', content: 'a line with no time' } }) + '\n')
    await t.turn()
    expect(copyText()).toContain('a line with no time')
  })

  it('takes the lead of the machine\'s clock off the time of a record', async () => {
    const mc = createMachineConversations(deps())
    await save(mc, { loggingEnabled: false })
    await save(mc, {})
    const t = watch(mc, 'tab1')
    // An hour ahead: the record was written before the switch-on, though its time there is after it.
    t.machine.put(1, said(offWords, LATER), 'conversation', clock + 60 * 60_000, sid(1))
    await t.turn()
    expect(holding(offWords)).toEqual([])
  })

  it('keeps what was said before everything was deleted as numbers only, in a copy and in none', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('taken before'), 'conversation', 1, sid(1))
    await t.turn()
    t.machine.more(1, said(offWords) + answered(1))
    t.machine.put(2, said('never looked at'), 'conversation', 2, sid(2))
    await mc.deletedAll()
    t.machine.more(1, said('said after', LATER))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    expect(holding('never looked at')).toEqual([])
    expect(copyText()).toContain('said after')
    expect(copyText()).toContain('"m1"')
  })
})

describe('a conversation forked on a machine from one with words left out of it', () => {
  const offWords = 'the walrus keeps the ledger'
  const rolled = (type: string, payload: unknown): string => JSON.stringify({ type, timestamp: '2026-03-01T10:00:00.000Z', payload }) + '\n'
  /** A tab of the same machine and folder with a holder of its own, which lists only its own files. */
  function alone(mc: ReturnType<typeof createMachineConversations>, appId: string, extra: Partial<MachineTab> = {}) {
    const t = watch(mc, appId, DID_A, extra)
    const own = machine()
    machines.set(appId, own)
    tabMachine.set(appId, appId)
    return { ...t, machine: own }
  }
  /** A Codex tab's words need its notice seen; a Claude tab's do not. */
  const seen = { loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION }
  /** Conversation 9 said with indexing off and seen so; then the app with indexing on. */
  async function leftOutSource(extra: Partial<MachineTab> = {}) {
    settings = { ...seen, loggingEnabled: false }
    const off = alone(createMachineConversations(deps()), 'tab1', extra)
    off.machine.put(1, said(offWords) + answered(1), 'conversation', 1, sid(9))
    await off.turn()
    settings = { ...seen }
    return createMachineConversations(deps())
  }

  it('by the tab, without a new start of it: the new one counts from where it is first seen, and another tab loses nothing', async () => {
    const mc = await leftOutSource()
    const t = alone(mc, 'tab1')
    const other = alone(mc, 'tab2')
    t.machine.put(1, said(offWords) + answered(1), 'conversation', 1, sid(9))
    await t.turn()
    await other.turn()
    t.machine.put(2, said(offWords) + said('the fork'), 'conversation', 2, sid(10))
    other.machine.put(1, said('all of the other', LATER), 'conversation', 3, sid(11))
    await t.turn()
    await other.turn()
    expect(holding(offWords)).toEqual([])
    expect(holding('the fork')).toEqual([])
    expect(copyText()).toContain('all of the other')
    t.machine.more(2, said('said in the fork'))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('said in the fork')
  })

  it.each([
    ['a record of each line', {}, (from: string) => JSON.stringify({ type: 'user', timestamp: '2026-03-01T10:00:00.000Z', forkedFrom: { sessionId: from }, message: { role: 'user', content: offWords } }) + '\n' + said('the fork')],
    ['the record that names the session', { provider: 'codex', format: 'codex-rollout' as const }, (from: string) => rolled('session_meta', { id: sid(10), forked_from_id: from }) + rolled('event_msg', { type: 'user_message', message: offWords })],
  ])('named by %s: the new one counts from where it is first seen', async (_name, extra: Partial<MachineTab>, forked) => {
    const mc = await leftOutSource(extra)
    const t = alone(mc, 'tab2', extra)
    await t.turn()
    t.machine.put(1, forked(sid(9)), 'conversation', 1, sid(10))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    t.machine.more(1, said('said in the fork'))
    await t.turn()
    expect(holding(offWords)).toEqual([])
    expect(copyText()).toContain('said in the fork')
  })

  it('a record naming a conversation with nothing left out takes no word away', async () => {
    const mc = createMachineConversations(deps())
    const t = alone(mc, 'tab1')
    t.machine.put(1, said('the first one') + answered(1), 'conversation', 1, sid(9))
    await t.turn()
    const u = alone(mc, 'tab2')
    const forked = JSON.stringify({ type: 'user', forkedFrom: { sessionId: sid(9) }, message: { role: 'user', content: 'carried along' } }) + '\n'
    u.machine.put(1, forked, 'conversation', 1, sid(10))
    await u.turn()
    expect(copyText()).toContain('carried along')
  })
})

describe('whose usage it is', () => {
  const noted = (): Array<[number, string]> => JSON.parse(fs.readFileSync(allFiles(path.join(dir, 'machine-conversations', DID_A)).find((f) => f.endsWith('.copy.json'))!, 'utf8')).accounts

  it('notes from which byte of the copy each account\'s lines are, as the tab moves to another', async () => {
    const mc = createMachineConversations(deps())
    accounts.set('tab1', { at: 3, id: 'acct-before' })
    const t = watch(mc, 'tab1', DID_A, { accountKey: 'claude:acct-a' })
    t.machine.put(1, said('one') + answered(1))
    await t.turn()
    const first = Buffer.byteLength(copyText())
    // A sign-in inside the tab, as the app learns of it.
    accounts.set('tab1', { at: 4, id: 'acct-b' })
    t.machine.more(1, said('two') + answered(2))
    await t.turn()
    const second = Buffer.byteLength(copyText())
    // An account this computer does not hold.
    accounts.set('tab1', { at: 5, id: null })
    t.machine.more(1, answered(3))
    await t.turn()
    expect(noted()).toEqual([[0, 'claude:acct-a'], [first, 'claude:acct-b'], [second, '']])
  })
})

describe('one machine never touches another', () => {
  it('keeps the same file of two machines as two conversations', async () => {
    const mc = createMachineConversations(deps())
    const one = watch(mc, 'tab1')
    const two = watch(mc, 'tab2', DID_B)
    one.machine.put(1, said('same start'))
    two.machine.put(1, said('same start'))
    await one.turn()
    await two.turn()
    const keys = [...copies(DID_A), ...copies(DID_B)].map(codexConversationKey)
    expect(new Set(keys).size).toBe(2)
  })

  it('names no path after anything a machine said', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, JSON.stringify({ type: 'user', sessionId: '../../../escape', uuid: '..\\..\\escape' }) + '\n')
    await t.turn()
    for (const f of allFiles(dir)) {
      const at = path.relative(dir, f).split(path.sep)
      expect(at).toEqual(at.length === 2 ? ['machine-conversations', `${DID_A}.words.json`] : ['machine-conversations', DID_A, expect.stringMatching(/^[0-9a-f-]{36}(\.jsonl|\.copy\.json)$/)])
    }
  })
})

describe('bounds', () => {
  it('takes no more of a file than one copy may hold, says so, and asks no more of it', async () => {
    const mc = createMachineConversations(deps({ copyMax: 200 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('x'.repeat(40)).repeat(10))
    await t.turn()
    expect(Buffer.byteLength(copyText())).toBeLessThanOrEqual(200)
    expect(mc.full('tab1')).toBe(true)
    expect(changed).toEqual(['tab1'])
    t.machine.asked.length = 0
    await t.turn()
    expect(t.machine.asked).toEqual(['list'])
  })

  it('asks a machine nothing once its copies are full', async () => {
    const mc = createMachineConversations(deps({ machineMax: 100 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('x'.repeat(120)))
    await t.turn()
    t.machine.asked.length = 0
    t.machine.more(1, said('y'))
    await t.turn()
    expect(t.machine.asked).toEqual([])
    expect(mc.full('tab1')).toBe(true)
    // The bound is looked at before the append, not after it.
    expect(copyText()).toBe('')
  })
})

describe('what one event costs, and what a tab that is gone takes', () => {
  it('reads no note again for a conversation that has not changed', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('one'))
    t.machine.put(2, said('two'))
    await t.turn()
    notesRead = []
    await t.turn()
    expect(notesRead).toEqual([])
    t.machine.more(2, said('three'))
    await t.turn()
    expect(new Set(notesRead).size).toBe(1)
  })

  it('takes a conversation again once the machine is ticked again, though nothing of it changed', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('one'))
    await t.turn()
    settings = { transcriptsMachinesOff: [DID_A] }
    await mc.settingsSaved(); await mc.settle()
    settings = {}
    await mc.settingsSaved(); await mc.settle()
    await t.turn()
    expect(copyText()).toBe(said('one'))
  })

  it('passes over a line longer than the bound of one line, and keeps those after it', async () => {
    const mc = createMachineConversations(deps({ lineMax: 200 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('short') + said('x'.repeat(400)) + said('after'))
    await t.turn()
    expect(copyText()).toBe(said('short') + said('after'))
  })

  for (const [what, gone] of [
    ['the tab closed', (mc: ReturnType<typeof createMachineConversations>, t: ReturnType<typeof watch>) => { t.signals.ended('tab1', false) }],
    ['its machine left out', (mc: ReturnType<typeof createMachineConversations>) => { settings = { transcriptsMachinesOff: [DID_A] }; void mc.settingsSaved() }],
  ] as const) {
    it(`keeps nothing of a read answered after ${what}`, async () => {
      const mc = createMachineConversations(deps())
      const t = watch(mc, 'tab1')
      t.machine.put(1, said('one'))
      await t.turn()
      t.machine.more(1, said('two'))
      const release = t.machine.holdReads()
      t.machine.asked.length = 0
      t.event('Stop')
      // Gone while the read is out: asked for, and not yet answered.
      await release.asked
      gone(mc, t)
      release()
      await mc.settle()
      expect(holding('two')).toEqual([])
    })
  }
})

describe('a copy is cut by one writer at a time', () => {
  const note = (file: string): string => `${file}.tocut`
  const metaOfCopy = (file: string): { len: number; accounts: Array<[number, string]> } =>
    JSON.parse(fs.readFileSync(allFiles(dir).find((f) => f.endsWith('.copy.json') && fs.readFileSync(f, 'utf8').includes(path.basename(file)))!, 'utf8'))
  const root = (): string => path.join(dir, 'machine-conversations')

  /** A copy of two answers, the second under another account. */
  async function twoAccounts() {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1', DID_A, { accountKey: 'claude:a' })
    t.machine.put(1, answered(1))
    await t.turn()
    accounts.set('tab1', { at: 5, id: 'b' })
    t.machine.more(1, answered(2))
    await t.turn()
    return { mc, t, file: copies()[0] }
  }

  it('keeps the note until the cut is done, and moves each account to where its lines then lie', async () => {
    const { file } = await twoAccounts()
    expect(noteCuts(root(), () => true)).toEqual([DID_A])
    // The cut cannot be written: the note stands.
    fs.mkdirSync(`${file}.cut`)
    expect(await cutNoted(root(), DID_A)).toBe(0)
    expect(fs.existsSync(note(file))).toBe(true)
    expect(holding(SENTENCE)).toEqual([file])
    fs.rmdirSync(`${file}.cut`)
    expect(await cutNoted(root(), DID_A)).toBe(1)
    expect(holding(SENTENCE)).toEqual([])
    expect(fs.existsSync(note(file))).toBe(false)
    const [first] = copyText().split('\n')
    expect(metaOfCopy(file)).toMatchObject({ len: Buffer.byteLength(copyText()), accounts: [[0, 'claude:a'], [Buffer.byteLength(first) + 1, 'claude:b']] })
  })

  it('gives the event loop back by the bytes it goes through, however few the lines', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    // Six lines, a few megabytes in all.
    t.machine.put(1, said('long '.repeat(120_000)).repeat(6))
    await t.turn()
    noteCuts(root(), () => true)
    const given = vi.spyOn(globalThis, 'setImmediate')
    try {
      await cutNoted(root(), DID_A)
      expect(given.mock.calls.length).toBeGreaterThanOrEqual(3)
    } finally { given.mockRestore() }
  })

  it('finishes a cut that stopped half way', async () => {
    const { file } = await twoAccounts()
    const meta = metaOfCopy(file)
    // The copy was renamed into place; its note beside was not written yet.
    const cut = 'numbers\n'
    fs.writeFileSync(note(file), JSON.stringify({ len: cut.length, accounts: [[0, 'claude:a'], [3, 'claude:b']] }))
    fs.writeFileSync(file, cut)
    expect(await cutNoted(root(), DID_A)).toBe(1)
    expect(metaOfCopy(file)).toEqual({ ...meta, len: cut.length, accounts: [[0, 'claude:a'], [3, 'claude:b']] })
    expect(fs.existsSync(note(file))).toBe(false)
  })

  it('cuts a standing note before anything is appended, and leaves that copy alone while it cannot be cut', async () => {
    const { t, file } = await twoAccounts()
    const had = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(note(file), '')
    fs.mkdirSync(`${file}.cut`)
    t.machine.more(1, answered(3))
    await t.turn()
    expect(fs.readFileSync(file, 'utf8')).toBe(had)
    fs.rmdirSync(`${file}.cut`)
    await t.turn()
    expect(fs.existsSync(note(file))).toBe(false)
    expect(copyText()).not.toContain(had)
    expect(copyText().endsWith(answered(3))).toBe(true)
    expect(holding(SENTENCE)).toEqual([file])
  })

  it('cuts what the transcripts worker asks for, each machine in its own turn', async () => {
    const { mc } = await twoAccounts()
    expect(noteCuts(root(), () => true)).toEqual([DID_A])
    mc.cut([DID_A, DID_B, '../x'])
    await mc.settle()
    expect(holding(SENTENCE)).toEqual([])
    expect(queries).toEqual([])
  })

  it('cuts a copy longer than its note back before adding to it, so no line is there twice', async () => {
    const { t, file } = await twoAccounts()
    // Appended, and the app stopped before the note beside was written.
    fs.appendFileSync(file, answered(3))
    t.machine.more(1, answered(3))
    await t.turn()
    expect(fs.readFileSync(file, 'utf8')).toBe(answered(1) + answered(2) + answered(3))
  })

  it('leaves no note to forget a machine it holds nothing of', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('one'))
    await t.turn()
    settings = { transcriptsMachinesOff: [DID_B] }
    await mc.settingsSaved(); await mc.settle()
    expect(allFiles(dir).filter((f) => path.basename(f).includes('.forget-'))).toEqual([])
    expect(copyText()).toBe(said('one'))
  })
})

describe('Delete all with no log service', () => {
  /** Copies of two machines holding words, then the app started with indexing off. */
  async function twoMachines() {
    const mc = createMachineConversations(deps())
    const one = watch(mc, 'tab1')
    const two = watch(mc, 'tab2', DID_B)
    one.machine.put(1, said('the heron word') + answered(1))
    two.machine.put(1, said('another heron word') + answered(2))
    await one.turn()
    await two.turn()
    expect(holding('heron').length).toBeGreaterThan(1)
    service = false
  }

  it('cuts every copy to its numbers, noted before the index goes, and no word comes back at a later start', async () => {
    await twoMachines()
    const mc = createMachineConversations(deps())
    let noted = 0
    await mc.deleteAll(async () => { noted = allFiles(dir).filter((f) => f.endsWith('.tocut')).length })
    await mc.settle()
    expect(noted).toBe(2)
    expect(holding('heron')).toEqual([])
    expect(copyText()).toContain('"m1"')
    expect(copyText(DID_B)).toContain('"m2"')
    service = true
    const t = watch(createMachineConversations(deps()), 'tab1')
    t.machine.more(1, said('said later', LATER))
    await t.turn()
    expect(holding('the heron word')).toEqual([])
    expect(copyText()).toContain('said later')
  })

  it('cuts at the next start what could not be cut at once, also when the index could not be deleted', async () => {
    await twoMachines()
    const [file] = copies()
    fs.mkdirSync(`${file}.cut`)
    const mc = createMachineConversations(deps())
    await expect(mc.deleteAll(async () => { throw new Error('held') })).rejects.toThrow('held')
    await mc.settle()
    expect(holding('another heron word')).toEqual([])
    expect(holding('the heron word')).toEqual([file])
    fs.rmdirSync(`${file}.cut`)
    const again = createMachineConversations(deps())
    await again.settingsSaved(); await again.settle()
    await again.settle()
    expect(holding('the heron word')).toEqual([])
    expect(allFiles(dir).filter((f) => f.endsWith('.tocut'))).toEqual([])
  })

  it('takes away a copy that has no note beside it', async () => {
    await twoMachines()
    for (const f of allFiles(dir).filter((x) => x.endsWith('.copy.json'))) fs.rmSync(f)
    const mc = createMachineConversations(deps())
    await mc.deleteAll(async () => {})
    await mc.settle()
    expect(holding('heron')).toEqual([])
  })
})

describe('a cut noted while a read is out', () => {
  /** A tab whose next read is held back until `release`. */
  async function reading() {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('the heron before'))
    await t.turn()
    t.machine.more(1, said('said after it'))
    const release = t.machine.holdReads()
    t.machine.asked.length = 0
    t.event('Stop')
    await release.asked
    return { mc, t, release }
  }

  it('stops what is being taken before its next append, and takes those lines after the cut', async () => {
    const { mc, t, release } = await reading()
    expect(noteDeleted()).toEqual([DID_A])
    release()
    await mc.settle()
    expect(copyText()).toBe(said('the heron before'))
    t.machine.more(1, said('said since the delete', LATER))
    await t.turn()
    // What was said before the delete is taken after the cut as numbers only, what was said since with its words.
    expect(holding('the heron before')).toEqual([])
    expect(holding('said after it')).toEqual([])
    expect(copyText()).toContain('said since the delete')
  })

  it('so a copy being written while Delete all is pressed does not come out whole', async () => {
    const { mc, release } = await reading()
    await mc.deleteAll(async () => {})
    release()
    await mc.settle()
    expect(holding('the heron before')).toEqual([])
    expect(holding('said after it')).toEqual([])
  })
})

describe('words of one deleted conversation do not come back', () => {
  async function takenThenDeleted() {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('the heron word') + answered(1))
    await t.turn()
    mc.cut(noteDeleted())
    await mc.settle()
    return { mc, t }
  }

  it('not in a copy taken again once its machine is left out and ticked, and a turn said after it is kept', async () => {
    const { mc, t } = await takenThenDeleted()
    t.machine.more(1, said('said after the delete', LATER))
    await t.turn()
    for (const out of [[DID_A], []]) { settings = { transcriptsMachinesOff: out }; await mc.settingsSaved(); await mc.settle() }
    await t.turn()
    expect(holding('the heron word')).toEqual([])
    expect(holding('said after the delete')).toHaveLength(1)
  })

  it('not through a second file of it that nothing had looked at when it was deleted', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('the heron word') + answered(1))
    await t.turn()
    // Written before the delete: the history, and one more turn of it.
    t.machine.put(2, said('the heron word') + said('said on going back'), 'conversation', 2, sid(1))
    mc.cut(noteDeleted())
    await mc.settle()
    t.machine.more(2, said('said after the delete', LATER))
    await t.turn()
    expect(holding('the heron word')).toEqual([])
    expect(holding('said on going back')).toEqual([])
    expect(holding('said after the delete')).toHaveLength(1)
  })

  it('counts from when it was deleted, though the cut is made at a later start', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('the heron word') + answered(1))
    await t.turn()
    noteDeleted()
    t.machine.more(1, said('said after the delete', LATER))
    clock = Date.parse('2026-03-01T12:00:00.000Z')
    const again = createMachineConversations(deps())
    await again.settingsSaved(); await again.settle()
    await watch(again, 'tab1').turn()
    expect(holding('the heron word')).toEqual([])
    expect(holding('said after the delete')).toHaveLength(1)
  })
})

// The time of the last line that named one is kept on a copy's note. It is let go wherever the copy is begun again, so a line
// that names no time never takes the time of a later line.
describe('a line that names no time, after a delete, in a copy taken from its start', () => {
  const untimed = (text: string): string => JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n'

  it('is not words where the file there was rewritten shorter', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said(`taken before ${'z'.repeat(600)}`), 'conversation', 1, sid(1))
    await t.turn()
    await mc.deletedAll()
    t.machine.more(1, said('said after the delete', LATER))
    await t.turn()
    t.machine.put(1, untimed('the heron word') + said('said in the new file', LATER))
    await t.turn()
    expect(holding('the heron word')).toEqual([])
    expect(holding('said in the new file')).toHaveLength(1)
  })

  it('is not words where the machine was left out and ticked again', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, untimed('the heron word') + said('said with a time'), 'conversation', 1, sid(1))
    await t.turn()
    await mc.deletedAll()
    t.machine.more(1, said('said after the delete', LATER))
    await t.turn()
    for (const out of [[DID_A], []]) { settings = { transcriptsMachinesOff: out }; await mc.settingsSaved(); await mc.settle() }
    // The first look after the tick: what the file holds by then is all that was there while the machine was left out.
    await t.turn()
    t.machine.more(1, said('said after the tick', LATER))
    await t.turn()
    expect(holding('the heron word')).toEqual([])
    expect(holding('said after the delete')).toHaveLength(1)
    expect(holding('said after the tick')).toHaveLength(1)
  })
})

describe('the bound of one machine, with more than one file', () => {
  it('counts what a machine holds afresh once a file is taken again from its start', async () => {
    const mc = createMachineConversations(deps({ machineMax: 4000 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('x'.repeat(2500)))
    await t.turn()
    t.machine.put(1, said('y'))
    await t.turn()
    t.machine.more(1, said('z'.repeat(1500)))
    await t.turn()
    expect(copyText()).toBe(said('y') + said('z'.repeat(1500)))
    expect(mc.full('tab1')).toBe(false)
  })

  it('notes the lengths of files while a machine is full and indexing is off, so nothing of that is taken later', async () => {
    const mc = createMachineConversations(deps({ machineMax: 100 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('x'.repeat(120)))
    await t.turn()
    expect(mc.full('tab1')).toBe(true)
    settings = { loggingEnabled: false }
    await mc.settingsSaved(); await mc.settle()
    t.machine.put(2, said(SENTENCE))
    await t.turn()
    // Room again (a larger bound), indexing on again, and the tab started anew.
    settings = {}
    const again = watch(createMachineConversations(deps()), 'tab1')
    await again.turn()
    again.machine.more(2, said('after it'))
    await again.turn()
    expect(holding('heron')).toEqual([])
    expect(copyText()).toContain('after it')
  })

  it('stops saying a tab is too large to copy once a cut has made room and its files are taken to their end', async () => {
    const mc = createMachineConversations(deps({ machineMax: 2500 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('x'.repeat(1000)) + answered(1))
    await t.turn()
    t.machine.more(1, said('y'.repeat(1500), LATER))
    await t.turn()
    expect(mc.full('tab1')).toBe(true)
    expect(noteDeleted()).toEqual([DID_A])
    mc.cut([DID_A])
    await mc.settle()
    changed = []
    await t.turn()
    expect(copyText()).toContain('y'.repeat(1500))
    expect(mc.full('tab1')).toBe(false)
    expect(changed).toEqual(['tab1'])
  })

  it('goes on saying so for a tab with a file larger than one copy may hold', async () => {
    const mc = createMachineConversations(deps({ copyMax: 300 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('x'.repeat(1000)))
    await t.turn()
    t.machine.put(2, said('small'), 'conversation', 2)
    await t.turn()
    expect(copyText()).toContain('small')
    expect(mc.full('tab1')).toBe(true)
  })

  it('reads no further file of a machine once its copies are full', async () => {
    const mc = createMachineConversations(deps({ machineMax: 100 }))
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('x'.repeat(120)))
    t.machine.put(2, said('y'))
    await t.turn()
    expect(t.machine.asked.filter((a) => a.startsWith('read 2'))).toEqual([])
    expect(copies()).toEqual([])
    expect(mc.full('tab1')).toBe(true)
  })
})

describe('what a removal that did not finish left behind', () => {
  it('stops the clearing up where the folder cannot be listed, rather than take it for an empty one', async () => {
    const mc = createMachineConversations(deps())
    refused = path.join(dir, 'machine-conversations')
    await expect(mc.deletedAll()).rejects.toMatchObject({ code: 'EPERM' })
  })

  it('takes no machine to be unknown where the machines\' record could not be read', () => {
    const named = (read: () => unknown) => new RemoteMachines({ runner: undefined as never, store: { read, write: () => {} }, bundled: async () => ({ ok: true, helpers: [] }), inUse: () => 0, log: () => {} }).recordedDids()
    expect(named(() => { throw new Error('held') })).toBeNull()
    expect(named(() => ({ v: 1 }))).toBeNull()
    expect(named(() => null)).toBeNull()
    expect(named(() => ({ v: 1, installId: 'f'.repeat(32), machines: [{ did: DID_A }, { did: 'x' }] }))).toEqual([DID_A])
  })

  const DID_C = 'c'.repeat(32)
  const under = (name: string): string => path.join(dir, 'machine-conversations', name)
  /** A folder set aside, a folder of a machine gone since, and one of a machine that is still there. */
  function left(): void {
    for (const name of [`${DID_A}.gone`, DID_C, DID_B]) {
      fs.mkdirSync(under(name), { recursive: true })
      fs.writeFileSync(path.join(under(name), 'left.jsonl'), said(`held by ${name.slice(0, 1)}${name.slice(32)}`))
    }
    fs.writeFileSync(under(`${DID_C}.words.json`), '{"off":[],"since":0}')
  }

  it('goes at the app\'s start: a folder set aside, and all of a machine the record no longer names', async () => {
    left()
    const mc = createMachineConversations(deps())
    await mc.appStarted(); await mc.settle()
    expect(fs.readdirSync(under('')).filter((n) => !n.startsWith(DID_A))).toEqual([DID_B, `${DID_B}.words.json`])
    expect(fs.existsSync(under(`${DID_A}.gone`))).toBe(false)
  })

  it('keeps every machine\'s folder where the machines\' record could not be read', async () => {
    left()
    const mc = createMachineConversations(deps({ machines: () => null }))
    await mc.appStarted(); await mc.settle()
    expect(holding('held by c')).toHaveLength(1)
    expect(holding('held by b')).toHaveLength(1)
    expect(fs.existsSync(under(`${DID_A}.gone`))).toBe(false)
  })

  it('goes with Delete all where a removal set it aside in this run', async () => {
    left()
    const mc = createMachineConversations(deps())
    await mc.deletedAll(); await mc.settle()
    expect(holding('held by a')).toEqual([])
  })

  it('stops Delete all before the index goes where a machine\'s folder cannot be listed', async () => {
    const mc = createMachineConversations(deps())
    fs.mkdirSync(under(DID_B), { recursive: true })
    refused = under(DID_B)
    let dropped = false
    await expect(mc.deleteAll(async () => { dropped = true })).rejects.toThrow('EPERM')
    expect(dropped).toBe(false)
  })
})

describe('what is beside a copy', () => {
  const note = { file: `${sid(1)}.jsonl`, format: 'claude-jsonl', accounts: [], len: 0, taken: 0, rev: 0, skipping: false, tail: '', wordsFrom: 0, seenOff: false }

  it.each([
    ['not a whole number', 1.5],
    ['before the clock began', -1],
    ['a text', 'yesterday'],
  ])('is no note where the time of a delete is %s', (_, deleted) => {
    expect(metaOf(JSON.stringify(note))).toEqual(note)
    expect(metaOf(JSON.stringify({ ...note, deleted: 1_772_362_800_000 }))).toMatchObject({ deleted: 1_772_362_800_000 })
    expect(metaOf(JSON.stringify({ ...note, deleted }))).toBeNull()
  })
})

describe('the transcripts worker notes copies to be cut', () => {
  it('stops where a machine\'s folder cannot be listed, rather than take it for an empty one', () => {
    const root = path.join(dir, 'machine-conversations')
    fs.mkdirSync(path.join(root, DID_B), { recursive: true })
    fs.writeFileSync(path.join(root, DID_B, `${sid(1)}.jsonl`), said('kept there'))
    expect(noteCuts(root, () => true)).toEqual([DID_B])
    refusedSync = path.join(root, DID_B)
    expect(() => noteCuts(root, () => true)).toThrow('EPERM')
  })
})

describe('a machine left out, ticked again, removed', () => {
  it('stops asking and leaves no file and no window of it, and touches no other machine', async () => {
    const mc = createMachineConversations(deps())
    const one = watch(mc, 'tab1')
    const two = watch(mc, 'tab2', DID_B)
    one.machine.put(1, said(SENTENCE))
    two.machine.put(1, said('the other one'))
    await one.turn()
    await two.turn()
    const otherBefore = copyText(DID_B)
    settings = { transcriptsMachinesOff: [DID_A] }
    await mc.settingsSaved(); await mc.settle()
    await mc.settingsSaved(); await mc.settle()
    expect(copies(DID_A)).toEqual([])
    expect(holding('heron')).toEqual([])
    expect(copyText(DID_B)).toBe(otherBefore)
    expect(queries).toEqual(['delete-machine'])
    expect(ended).toEqual(['tab1'])
    expect(fs.readdirSync(path.join(dir, 'machine-conversations')).sort()).toEqual([DID_A, `${DID_A}.words.json`, DID_B, `${DID_B}.words.json`, `transcripts.forget-${DID_A}`, `usage.forget-${DID_A}`])
    // What stays of the machine left out: the lengths noted of its conversation.
    expect(allFiles(path.join(dir, 'machine-conversations', DID_A)).map((f) => path.basename(f).replace(/^[0-9a-f-]{36}/, ''))).toEqual(['.copy.json'])
    one.machine.asked.length = 0
    await one.turn()
    expect(one.machine.asked).toEqual([])
  })

  it('says of each tab whether its machine is read, and tells a tab when that changes', async () => {
    const mc = createMachineConversations(deps())
    watch(mc, 'tab1')
    watch(mc, 'tab2', DID_B)
    expect(mc.reads('tab1')).toBe(true)
    expect(mc.reads('no such tab')).toBeUndefined()
    changed.length = 0
    settings = { transcriptsMachinesOff: [DID_A] }
    await mc.settingsSaved(); await mc.settle()
    expect(mc.reads('tab1')).toBe(false)
    expect(mc.reads('tab2')).toBe(true)
    expect(changed).toEqual(['tab1'])
    changed.length = 0
    settings = {}
    await mc.settingsSaved(); await mc.settle()
    expect(mc.reads('tab1')).toBe(true)
    expect(changed).toEqual(['tab1'])
  })

  it('takes it again from the files there once ticked again', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('kept there'))
    await t.turn()
    settings = { transcriptsMachinesOff: [DID_A] }
    await mc.settingsSaved(); await mc.settle()
    settings = {}
    await mc.settingsSaved(); await mc.settle()
    await t.turn()
    expect(copyText()).toBe(said('kept there'))
  })

  it('removing a machine removes its copies and tells neither store to delete rows', async () => {
    const mc = createMachineConversations(deps())
    const t = watch(mc, 'tab1')
    t.machine.put(1, said('one'))
    await t.turn()
    await mc.removed(DID_A)
    expect(allFiles(dir)).toEqual([])
    expect(queries).toEqual([])
  })
})
