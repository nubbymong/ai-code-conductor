/**
 * The two usage files are saved by the file thread (FRZ40 pull request 2, 2.1.3-beta.40):
 * usage-snapshots.json and usage-history.json, about 62 writes an hour from the 30 s timer, each a
 * stage, a flush and a rename (and a check of the CONFIG folder) on the main thread. One of them held
 * the window for 5.5 s on 12 Dec 2026, in the mkdir of CONFIG.
 *
 * What is held here (offthread-save.ts, config-manager.ts writeConfigOffThread, persist-latch.ts
 * `offThread`, usage-snapshots.ts, usage-history.ts):
 *  - a burst of ten saves writes the first and the newest, and an older text is never written last;
 *  - with a thread that never answers the main thread makes no file call, and a read answers the
 *    newest figures meanwhile;
 *  - a quit writes what waits, on the main thread, and later saves go that way too;
 *  - a folder that is not the one that was proved refuses the save (nothing written), it is said once,
 *    and the NEXT save takes today's path once;
 *  - a folder never proved in the run (the first save) is today's path itself;
 *  - a save that failed stays the newest text, is tried again at the next one, and is said once;
 *  - a file that could not be read is still never written over (persist-latch), and the save right
 *    after a recovery stays on the main thread;
 *  - a secret file is never staged on another thread.
 * The worker's own save job (exclusive create, mode 0600, a link at the staging name never followed,
 * flush, rename, the identity check) is held in file-thread.test.ts with real files.
 *
 * `fs` is wrapped as in kept-stores.test.ts: every synchronous call on the main thread is counted, and
 * while `h.stalled` is set each throws. The file thread here is a stand-in that answers when told to
 * (or never), running the worker's own job function on real files.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { join, basename } from 'path'
import { tmpdir } from 'os'
import { runFileJob } from '../../helpers/in-process-file-threads'
import type { FileAnswer, FileJob, FileThreads } from '../../../src/main/file-thread'

const h = vi.hoisted(() => ({
  stalled: false,
  watch: false,
  calls: [] as string[],
  failRead: new Set<string>(),
  /** What the main process "proved" of a folder: set per case; null means nothing proved. */
  proof: null as null | { identity: string | null; ownerOnly: boolean },
  forgotten: [] as string[],
  todays: [] as string[],
  logs: [] as string[],
}))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const wrapped: Record<string, unknown> = { ...real }
  for (const name of Object.keys(real)) {
    const fn = (real as Record<string, unknown>)[name]
    if (!name.endsWith('Sync') || typeof fn !== 'function') continue
    wrapped[name] = (...args: unknown[]) => {
      if (h.watch) h.calls.push(name)
      if (h.stalled) throw Object.assign(new Error(`the drive did not answer (${name})`), { code: 'EIO' })
      if (name === 'readFileSync' && typeof args[0] === 'string' && h.failRead.has(args[0])) {
        throw Object.assign(new Error('access denied'), { code: 'EACCES' })
      }
      return (fn as (...a: unknown[]) => unknown)(...args)
    }
  }
  return { ...wrapped, default: wrapped }
})

vi.mock('../../../src/main/config-read-offthread', () => ({ readTextOffThread: () => Promise.reject(new Error('not used here')) }))

vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: () => {},
  logError: () => {},
  logWarn: (m: string) => { h.logs.push(m) },
  logDebug: () => {},
}))

// Today's path of a config write and of the history's: stage, then rename, counted.
vi.mock('../../../src/main/atomic-write', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  const write = (file: string, data: string | Uint8Array) => {
    h.todays.push(basename(file))
    const staged = `${file}.stub.tmp`
    fs.writeFileSync(staged, data, { flag: 'w' })
    fs.renameSync(staged, file)
  }
  return { atomicWriteFileSync: write }
})

vi.mock('../../../src/main/account-profiles', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string) => {
      h.todays.push(basename(file))
      const staged = `${file}.stub.tmp`
      fs.writeFileSync(staged, data, { flag: 'w' })
      fs.renameSync(staged, file)
    },
    mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: () => {},
    getProfileConfigDir: () => '',
    provenFolderForOffThreadSave: () => h.proof,
    // As the real one: what was proved of the folder is gone, so provenFolderForOffThreadSave answers null.
    forgetHardenedDir: (dir: string) => { h.forgotten.push(dir); h.proof = null },
  }
})

import { getResourcesDirectory } from '../../../src/main/ipc/setup-handlers'
import { readConfig, readConfigChecked, writeConfigOffThread } from '../../../src/main/config-manager'
import { configSaves, flushConfigSavesAtQuit } from '../../../src/main/config-saves'
import { resetKeptConfig } from '../../../src/main/config-kept'
import { _resetSnapshotsLatchForTest, loadSnapshots, saveSnapshots, type UsageSnapshot } from '../../../src/main/usage/usage-snapshots'
import { UsageHistoryStore, _setUsageHistoryForTest } from '../../../src/main/usage/usage-history'

const realFs = await vi.importActual<typeof import('fs')>('fs')

/** A file thread that answers when told to: `mode` says how. */
const thread = {
  mode: 'now' as 'now' | 'hold' | 'never' | 'error',
  jobs: [] as FileJob[],
  held: [] as Array<{ job: FileJob; done: (a: FileAnswer) => void }>,
  submit(job: FileJob, done: (a: FileAnswer) => void): boolean {
    thread.jobs.push(job)
    if (thread.mode === 'never') return true
    if (thread.mode === 'hold') { thread.held.push({ job, done }); return true }
    if (thread.mode === 'error') { done({ kind: 'error', name: 'EIO', stage: 'write' }); return true }
    done(runFileJob(job))
    return true
  },
  /** Run what was held, in order (a job a landing sends is held too, and runs in its turn). */
  release(): void {
    while (thread.held.length > 0) {
      const next = thread.held.shift()!
      next.done(runFileJob(next.job))
    }
  },
  shutdown(): void { /* nothing is running */ },
}
const _asThreads: FileThreads = thread
void _asThreads

const KEY = '__cccFileThreads'
const g = globalThis as Record<string, unknown>
const original = g[KEY]

let roots: string[] = []
let root = ''
let config = ''

const idOf = (dir: string): string => { const st = realFs.lstatSync(dir, { bigint: true }); return `${st.dev}:${st.ino}` }
const snapshotsFile = (): string => join(config, 'usage-snapshots.json')
const historyFile = (): string => join(config, 'usage-history.json')
const disk = (file: string): unknown => JSON.parse(realFs.readFileSync(file, 'utf8'))
const jobsFor = (name: string): FileJob[] => thread.jobs.filter((j) => j.kind === 'save' && basename(j.file) === name)
const texts = (name: string): unknown[] => jobsFor(name).map((j) => JSON.parse((j as { text: string }).text))

beforeEach(() => {
  root = realFs.mkdtempSync(join(tmpdir(), 'usage-saves-'))
  roots.push(root)
  config = join(root, 'CONFIG')
  realFs.mkdirSync(config, { recursive: true })
  vi.mocked(getResourcesDirectory).mockReturnValue(root)
  h.stalled = false
  h.watch = false
  h.calls = []
  h.failRead.clear()
  h.proof = { identity: idOf(config), ownerOnly: false }
  h.forgotten = []
  h.todays = []
  h.logs = []
  thread.mode = 'now'
  thread.jobs = []
  thread.held = []
  g[KEY] = thread
  configSaves.reset()
  resetKeptConfig()
  _resetSnapshotsLatchForTest()
  _setUsageHistoryForTest(null)
})

afterEach(() => {
  g[KEY] = original
  configSaves.reset()
  _setUsageHistoryForTest(null)
  for (const r of roots) { try { realFs.rmSync(r, { recursive: true, force: true }) } catch { /* the temp root is swept */ } }
  roots = []
})

const n = (i: number): { n: number } => ({ n: i })

describe('a burst of saves', () => {
  it('ten saves write the first and the newest, and an older text is never written last', () => {
    thread.mode = 'hold'
    for (let i = 1; i <= 10; i++) expect(writeConfigOffThread('usageSnapshots', n(i))).toBe(true)
    // The first went at once; the other nine replaced one another while it was out.
    expect(texts('usage-snapshots.json')).toEqual([n(1)])
    expect(realFs.existsSync(snapshotsFile())).toBe(false)
    // A read meanwhile is the newest figures, not the file and not the first.
    expect(readConfig('usageSnapshots')).toEqual(n(10))
    expect(readConfigChecked('usageSnapshots')).toEqual({ value: n(10), outcome: 'ok' })
    thread.release()
    expect(texts('usage-snapshots.json')).toEqual([n(1), n(10)])
    expect(disk(snapshotsFile())).toEqual(n(10))
    // Nothing waits any more: a read is the file's.
    expect(configSaves.answer(snapshotsFile())).toBeNull()
    expect(readConfig('usageSnapshots')).toEqual(n(10))
    expect(h.todays).toEqual([])
  })

  it('a save made while one is out goes after it, and the thread never holds two of one file', () => {
    thread.mode = 'hold'
    writeConfigOffThread('usageSnapshots', n(1))
    writeConfigOffThread('usageSnapshots', n(2))
    expect(thread.held).toHaveLength(1)
    thread.held[0].done(runFileJob(thread.held.shift()!.job))
    expect(thread.held).toHaveLength(1) // the newest, sent when the first landed
    expect(disk(snapshotsFile())).toEqual(n(1))
    thread.release()
    expect(disk(snapshotsFile())).toEqual(n(2))
  })
})

describe('a thread that never answers', () => {
  it('the main thread makes no file call, a read answers the newest figures, and nothing is written meanwhile', () => {
    thread.mode = 'never'
    h.watch = true
    h.stalled = true
    for (let i = 1; i <= 10; i++) expect(writeConfigOffThread('usageSnapshots', n(i))).toBe(true)
    expect(readConfig('usageSnapshots')).toEqual(n(10))
    expect(readConfigChecked('usageSnapshots').value).toEqual(n(10))
    expect(h.calls).toEqual([])
    expect(h.todays).toEqual([])
    h.stalled = false
    h.watch = false
    expect(realFs.existsSync(snapshotsFile())).toBe(false)
    expect(thread.jobs).toHaveLength(1)
  })

  it('the history store answers its newest figures to a store started meanwhile', () => {
    thread.mode = 'never'
    const store = new UsageHistoryStore(() => historyFile(), () => Date.UTC(2026, 11, 10, 12), () => {}, configSaves)
    const reading = (percent: number) => [{ ref: { source: 'profile' as const, id: 'profile-a' }, reading: { at: Date.UTC(2026, 11, 10, 11), percent, resetsAt: Date.UTC(2026, 11, 17) } }]
    store.note(reading(20))
    const first = store.answer()
    expect(first).toHaveLength(1)
    const started = new UsageHistoryStore(() => historyFile(), () => Date.UTC(2026, 11, 10, 12), () => {}, configSaves)
    expect(started.answer()).toEqual(first)
    expect(realFs.existsSync(historyFile())).toBe(false)
  })
})

describe('the quit', () => {
  it('writes what waits, on this thread, and the saves after it go the same way', () => {
    thread.mode = 'never'
    for (let i = 1; i <= 3; i++) writeConfigOffThread('usageSnapshots', n(i))
    expect(realFs.existsSync(snapshotsFile())).toBe(false)
    expect(flushConfigSavesAtQuit()).toBe(1)
    expect(disk(snapshotsFile())).toEqual(n(3))
    expect(h.todays).toEqual(['usage-snapshots.json'])
    // A save the quit makes later (the usage checker's last) is written at once, not handed on.
    writeConfigOffThread('usageSnapshots', n(4))
    expect(disk(snapshotsFile())).toEqual(n(4))
    expect(thread.jobs).toHaveLength(1)
    expect(configSaves.answer(snapshotsFile())).toBeNull()
  })

  it('writes nothing when nothing waits', () => {
    writeConfigOffThread('usageSnapshots', n(1))
    expect(thread.jobs).toHaveLength(1)
    expect(flushConfigSavesAtQuit()).toBe(0)
    expect(h.todays).toEqual([])
  })
})

describe('the folder check', () => {
  it('another folder at the path refuses the save: nothing written, said once, and the next save takes today\'s path once', () => {
    const other = realFs.mkdtempSync(join(tmpdir(), 'usage-saves-other-'))
    roots.push(other)
    h.proof = { identity: idOf(other), ownerOnly: false } // a folder that is not CONFIG
    writeConfigOffThread('usageSnapshots', n(1))
    expect(realFs.existsSync(snapshotsFile())).toBe(false)
    expect(texts('usage-snapshots.json')).toEqual([n(1)])
    expect(h.logs.filter((l) => /not the one that was proved/.test(l))).toHaveLength(1)
    // The refused text is still the newest figures.
    expect(readConfig('usageSnapshots')).toEqual(n(1))

    writeConfigOffThread('usageSnapshots', n(2))
    expect(h.todays).toEqual(['usage-snapshots.json']) // today's path, once
    expect(disk(snapshotsFile())).toEqual(n(2))
    expect(thread.jobs).toHaveLength(1) // not handed on this time
    expect(configSaves.answer(snapshotsFile())).toBeNull()

    // The proof is the folder's again: the next save goes to the thread, and today's path stays at one.
    h.proof = { identity: idOf(config), ownerOnly: false }
    writeConfigOffThread('usageSnapshots', n(3))
    expect(texts('usage-snapshots.json')).toEqual([n(1), n(3)])
    expect(disk(snapshotsFile())).toEqual(n(3))
    expect(h.todays).toEqual(['usage-snapshots.json'])
  })

  it('a folder never proved in this run is today\'s path itself (the first save of a run)', () => {
    h.proof = null
    expect(writeConfigOffThread('usageSnapshots', n(1))).toBe(true)
    expect(thread.jobs).toEqual([])
    expect(h.todays).toEqual(['usage-snapshots.json'])
    expect(disk(snapshotsFile())).toEqual(n(1))
  })

  it('a folder gone since it was proved refuses the save, and the next one makes it again', () => {
    realFs.rmSync(config, { recursive: true, force: true })
    writeConfigOffThread('usageSnapshots', n(1))
    expect(realFs.existsSync(snapshotsFile())).toBe(false)
    writeConfigOffThread('usageSnapshots', n(2))
    expect(disk(snapshotsFile())).toEqual(n(2)) // today's path makes the folder (mkdirSecure) and writes
  })
})

describe('a save that failed', () => {
  it('stays the newest figures, is said once, keeps the folder\'s proof, and is tried again on the thread at the next save', () => {
    thread.mode = 'error'
    writeConfigOffThread('usageSnapshots', n(1))
    writeConfigOffThread('usageSnapshots', n(2))
    expect(realFs.existsSync(snapshotsFile())).toBe(false)
    expect(readConfig('usageSnapshots')).toEqual(n(2))
    expect(h.logs.filter((l) => /was not written/.test(l))).toHaveLength(1)
    // The drive said an error: that is no reason to put the next timer's save back on the main thread
    // (its folder check, its program start and its waits). The proof stays, the worker checks the
    // folder's identity again at every save, and both saves went to the thread.
    expect(h.forgotten).toEqual([])
    expect(h.todays).toEqual([])
    expect(texts('usage-snapshots.json')).toEqual([n(1), n(2)])
    thread.mode = 'now'
    h.watch = true
    writeConfigOffThread('usageSnapshots', n(3))
    h.watch = false
    expect(h.calls).toEqual([]) // no file call on this thread
    expect(h.todays).toEqual([])
    expect(texts('usage-snapshots.json')).toEqual([n(1), n(2), n(3)])
    expect(disk(snapshotsFile())).toEqual(n(3))
    expect(configSaves.answer(snapshotsFile())).toBeNull()
  })

  it('a save held on the thread that then fails hands its newest successor to the thread, not to the main thread', () => {
    thread.mode = 'hold'
    writeConfigOffThread('usageSnapshots', n(1))
    writeConfigOffThread('usageSnapshots', n(2)) // waits behind the first
    const first = thread.held.shift()!
    first.done({ kind: 'error', name: 'EIO', stage: 'rename' })
    // The landing of the error sent the newest at once, from inside the thread's answer: to the thread.
    expect(thread.held).toHaveLength(1)
    expect(h.todays).toEqual([])
    thread.release()
    expect(disk(snapshotsFile())).toEqual(n(2))
    expect(h.todays).toEqual([])
  })

  it('a thread that did not take the job leaves the text answered and the next save sends again', () => {
    const refusing = { ...thread, submit: () => false }
    g[KEY] = refusing
    writeConfigOffThread('usageSnapshots', n(1))
    expect(readConfig('usageSnapshots')).toEqual(n(1))
    expect(h.logs.filter((l) => /did not take a save/.test(l))).toHaveLength(1)
    g[KEY] = thread
    writeConfigOffThread('usageSnapshots', n(2))
    expect(disk(snapshotsFile())).toEqual(n(2))
  })
})

describe('a secret is never staged on another thread', () => {
  it('conductorSecret is written on this thread', () => {
    expect(writeConfigOffThread('conductorSecret', { secret: 'x' })).toBe(true)
    expect(thread.jobs).toEqual([])
    expect(h.todays).toEqual(['conductor-secret.json'])
  })
})

describe('persist-latch still refuses to write over a file it could not read', () => {
  const snap = (id: string): [string, UsageSnapshot] => [id, { buckets: [{ key: 'session:', label: 'Session', group: 'session', percent: 10, resetsAt: '2026-12-10T00:00:00Z', severity: 'normal' }], fetchedAt: Date.now() - 1000 }]

  it('the refused save hands nothing to the thread; the one after a recovery is written on this thread; later ones go off it', () => {
    realFs.writeFileSync(snapshotsFile(), JSON.stringify(Object.fromEntries([snap('profile-old')])))
    const before = realFs.readFileSync(snapshotsFile(), 'utf8')
    h.failRead.add(snapshotsFile())
    expect(loadSnapshots().size).toBe(0) // the read failed: latched
    const live = new Map([snap('profile-new')])
    expect(saveSnapshots(live)).toBe(false)
    expect(jobsFor('usage-snapshots.json')).toEqual([])
    expect(realFs.readFileSync(snapshotsFile(), 'utf8')).toBe(before)

    // Readable again: the recovery folds the old figures in, and that write stays on this thread.
    h.failRead.clear()
    expect(saveSnapshots(live)).toBe(true)
    expect(jobsFor('usage-snapshots.json')).toEqual([])
    expect(h.todays).toContain('usage-snapshots.json')
    expect(Object.keys(disk(snapshotsFile()) as object).sort()).toEqual(['profile-new', 'profile-old'])

    // From then on the saves go to the thread.
    live.set(...snap('profile-third'))
    expect(saveSnapshots(live)).toBe(true)
    expect(jobsFor('usage-snapshots.json')).toHaveLength(1)
    expect(Object.keys(disk(snapshotsFile()) as object).sort()).toEqual(['profile-new', 'profile-old', 'profile-third'])
  })

  it('saveSnapshots goes to the thread and the figures read back whole', () => {
    const live = new Map([snap('profile-a'), snap('profile-b')])
    expect(saveSnapshots(live)).toBe(true)
    expect(jobsFor('usage-snapshots.json')).toHaveLength(1)
    expect([...loadSnapshots().keys()].sort()).toEqual(['profile-a', 'profile-b'])
  })
})

describe('usage-history.json', () => {
  const at = Date.UTC(2026, 11, 10, 12)
  const reading = (id: string, percent: number, t: number) => [{ ref: { source: 'profile' as const, id }, reading: { at: t, percent, resetsAt: Date.UTC(2026, 11, 17) } }]

  it('a burst of readings writes the first and the newest, never an older text last', () => {
    thread.mode = 'hold'
    const store = new UsageHistoryStore(() => historyFile(), () => at, () => {}, configSaves)
    for (let i = 1; i <= 10; i++) store.note(reading('profile-a', 10 + i, at - (11 - i) * 60_000))
    const sent = texts('usage-history.json') as Array<{ accounts: Record<string, { weekly: Array<{ percent: number }> }> }>
    expect(sent).toHaveLength(1)
    thread.release()
    const all = texts('usage-history.json') as Array<{ accounts: Record<string, { weekly: Array<{ percent: number }> }> }>
    expect(all).toHaveLength(2)
    const lastOfEach = all.map((t) => Object.values(t.accounts)[0].weekly.at(-1)!.percent)
    expect(lastOfEach[1]).toBeGreaterThan(lastOfEach[0])
    const onDisk = disk(historyFile()) as { accounts: Record<string, { weekly: Array<{ percent: number }> }> }
    expect(Object.values(onDisk.accounts)[0].weekly.at(-1)!.percent).toBe(lastOfEach[1])
    // The next start reads what the thread wrote.
    const again = new UsageHistoryStore(() => historyFile(), () => at, () => {}, configSaves)
    expect(again.answer()[0].weekly.at(-1)!.percent).toBe(lastOfEach[1])
  })

  it('a store made without a saver writes on this thread, as it always did', () => {
    const store = new UsageHistoryStore(() => historyFile(), () => at)
    store.note(reading('profile-a', 20, at - 60_000))
    expect(thread.jobs).toEqual([])
    expect(h.todays).toEqual(['usage-history.json'])
    expect(realFs.existsSync(historyFile())).toBe(true)
  })

  it('today\'s path for the history makes the folder, and the first save of a run takes it when nothing is proved', () => {
    h.proof = null
    realFs.rmSync(config, { recursive: true, force: true })
    const store = new UsageHistoryStore(() => historyFile(), () => at, () => {}, configSaves)
    store.note(reading('profile-a', 20, at - 60_000))
    expect(thread.jobs).toEqual([])
    expect(realFs.existsSync(historyFile())).toBe(true)
  })
})

describe('where it is wired', () => {
  const read = (rel: string): string => realFs.readFileSync(join(__dirname, '..', '..', '..', rel), 'utf8').replace(/\r\n/g, '\n')

  it('the snapshots save asks for the thread, the app\'s history store has the saver, and the quit flushes after the checker stops', () => {
    expect(read('src/main/usage/usage-snapshots.ts')).toMatch(/offThread: true/)
    expect(read('src/main/usage/usage-history.ts')).toMatch(/new UsageHistoryStore\(\(\) => path\.join\(getConfigDir\(\), USAGE_HISTORY_FILE\), Date\.now, \(\) => \{\}, configSaves\)/)
    const index = read('src/main/index.ts')
    const stop = index.indexOf('stopAccountUsageChecker() }')
    // The flush of the normal quit (the one after the checker stops); the hard exits' own is in hard-exit.test.ts.
    const flush = index.indexOf('flushConfigSavesAtQuit() }', stop)
    expect(stop).toBeGreaterThan(0)
    expect(flush).toBeGreaterThan(stop)
  })

  it('the saver and its instance make no synchronous file call of their own', () => {
    for (const rel of ['src/main/offthread-save.ts', 'src/main/config-saves.ts']) {
      expect(read(rel).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\b\w+Sync\s*\(/)
    }
  })
})
