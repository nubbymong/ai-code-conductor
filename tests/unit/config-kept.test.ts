/**
 * Settings from memory (FRZ39): the rules of src/main/config-kept.ts, with the
 * file system stood in for by a fake whose calls are counted and held at will.
 * The same rules through config-manager.readConfig, on a real folder and an fs
 * stub whose synchronous calls throw, are in config-manager-memory.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  KEPT_CHECK_EVERY_MS,
  dropKept,
  keepText,
  keptText,
  resetKeptConfig,
  type KeptIo,
} from '../../src/main/config-kept'

const FILE = '/c/CONFIG/settings.json'
const OTHER = '/d/CONFIG/settings.json'

interface Held { resolve: (v: any) => void; reject: (e: unknown) => void }

/** A fake file system: one file with a time, a size and a text, calls counted,
 *  and a switch that holds the stat or the read until the test lets it go. */
function fake() {
  const f = {
    mtimeMs: 1000,
    text: '{"a":1}',
    statCalls: 0,
    readCalls: 0,
    inFlight: 0,
    maxInFlight: 0,
    notes: [] as string[],
    holdStat: null as null | Held[],
    failStat: false,
    /** The errno the failed stat carries. */
    statCode: 'EIO',
    failRead: false,
    /** Is the volume there (asked after an ENOENT)? */
    volumeUp: true,
    volumeCalls: 0,
  }
  const enter = () => { f.inFlight++; f.maxInFlight = Math.max(f.maxInFlight, f.inFlight) }
  const io: KeptIo = {
    stat: async () => {
      f.statCalls++
      enter()
      try {
        if (f.holdStat) await new Promise((resolve, reject) => f.holdStat!.push({ resolve, reject }))
        if (f.failStat) throw Object.assign(new Error('the stat failed'), { code: f.statCode })
        return { mtimeMs: f.mtimeMs, size: Buffer.byteLength(f.text) }
      } finally { f.inFlight-- }
    },
    readFile: async () => {
      f.readCalls++
      if (f.failRead) throw Object.assign(new Error('read failed'), { code: 'EIO' })
      return f.text
    },
    volumeThere: async () => { f.volumeCalls++; return f.volumeUp },
    note: (message, level) => { f.notes.push(`${level}: ${message}`) },
  }
  return { f, io }
}

/** Let the check that a read started finish (it awaits real promises only). */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve()
  await new Promise((r) => setImmediate(r))
}

beforeEach(() => {
  resetKeptConfig()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000_000)
})
afterEach(() => { vi.useRealTimers() })

describe('what is kept (a, e)', () => {
  it('has nothing before a first read has kept something', () => {
    const { io } = fake()
    expect(keptText('settings', FILE, io)).toBeNull()
  })

  it('answers with the text it was given, and makes no file call to do it', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    for (let i = 0; i < 1000; i++) expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    await settle()
    expect(f.statCalls).toBe(0) // under 5 s: not even a check
    expect(f.readCalls).toBe(0)
  })

  it('forgets a key on request (a file moved aside is not the file\'s any more)', () => {
    const { io } = fake()
    keepText('settings', FILE, '{"a":1}')
    dropKept('settings')
    expect(keptText('settings', FILE, io)).toBeNull()
  })
})

describe('a changed folder drops it (c)', () => {
  it('never answers a read for another folder\'s file, and does not bring the old one back', () => {
    const { io } = fake()
    keepText('settings', FILE, '{"a":1}')
    expect(keptText('settings', OTHER, io)).toBeNull()
    // The drop is for good: a read that goes back to the first folder finds nothing kept.
    expect(keptText('settings', FILE, io)).toBeNull()
  })
})

describe('an outside change is noticed, off the main thread (d)', () => {
  it('starts no check before the interval has passed', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS - 1)
    keptText('settings', FILE, io)
    await settle()
    expect(f.statCalls).toBe(0)
  })

  it('a text kept with no stamp is read once at its first check to set the baseline, and replaces nothing that is equal', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}') // no io: nothing named its time and size
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    await settle()
    expect(f.statCalls).toBe(1)
    expect(f.readCalls).toBe(1)
    expect(f.notes).toEqual([]) // same text: nothing to say
    // The next check, a later interval on, finds the time and size unmoved: a stat, no read.
    vi.setSystemTime(1_000_000 + 2 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(f.statCalls).toBe(2)
    expect(f.readCalls).toBe(1)
  })

  it('a text kept WITH io has its time and size named by one stat at once, so its first check reads nothing', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}', io) // the app\'s own write, or a first read
    await settle()
    expect(f.statCalls).toBe(1) // the adopting stat
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(f.statCalls).toBe(2) // the first check: a stat
    expect(f.readCalls).toBe(0) // and no read
    // A change after that is seen all the same.
    f.mtimeMs = 2000
    f.text = '{"a":2}'
    vi.setSystemTime(1_000_000 + 2 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":2}')
    expect(f.readCalls).toBe(1)
  })

  it('a stat whose size is not the text\'s own is not taken for the baseline: the first check reads the file', async () => {
    const { f, io } = fake()
    f.text = '{"a":1,"somebody":"else wrote this"}' // not what the app kept
    keepText('settings', FILE, '{"a":1}', io)
    await settle()
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(f.readCalls).toBe(1)
    expect(keptText('settings', FILE, io)).toBe('{"a":1,"somebody":"else wrote this"}')
  })

  it('an adopting stat that fails leaves no stamp: the first check settles it, and no second check starts while it runs', async () => {
    const { f, io } = fake()
    f.holdStat = []
    keepText('settings', FILE, '{"a":1}', io)
    await settle()
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io) // the adopting stat is still held: no check starts on top of it
    await settle()
    expect(f.statCalls).toBe(1)
    expect(f.maxInFlight).toBe(1)
    f.failStat = true
    f.holdStat.forEach((h) => h.resolve(undefined))
    f.holdStat = null
    await settle()
    f.failStat = false
    vi.setSystemTime(1_000_000 + 2 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(f.readCalls).toBe(1) // no stamp: read once
  })

  it('a moved time replaces the kept text with the read one, which a later read answers', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle() // baseline
    f.mtimeMs = 2000
    f.text = '{"a":2,"b":true}'
    vi.setSystemTime(1_000_000 + 2 * KEPT_CHECK_EVERY_MS)
    // This read still answers with what was kept: it never waits for the check.
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":2,"b":true}')
    expect(f.notes.some((n) => n.startsWith('info: settings changed outside this app'))).toBe(true)
  })

  it('a moved size alone is enough', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    f.text = '{"a":1,"pad":"xxxxxxxx"}' // same time, longer
    vi.setSystemTime(1_000_000 + 2 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":1,"pad":"xxxxxxxx"}')
  })

  it('keeps the old text when the new one does not parse, says so, and does not read it again until it moves', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    f.mtimeMs = 2000
    f.text = '{"a":' // a half-written file
    vi.setSystemTime(1_000_000 + 2 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    expect(f.notes.filter((n) => n.startsWith('warn: settings changed outside this app and does not parse')).length).toBe(1)
    const readsAfterBad = f.readCalls
    for (let i = 3; i < 8; i++) {
      vi.setSystemTime(1_000_000 + i * KEPT_CHECK_EVERY_MS)
      keptText('settings', FILE, io)
      await settle()
    }
    expect(f.readCalls).toBe(readsAfterBad) // the same bad file is not read, or logged, again
    expect(f.notes.filter((n) => n.startsWith('warn:')).length).toBe(1)
    // The file mended: read, parsed, kept.
    f.mtimeMs = 3000
    f.text = '{"a":3}'
    vi.setSystemTime(1_000_000 + 9 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":3}')
  })

  it('keeps the old text when the drive does not answer or the file is gone', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    f.failStat = true
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    // A read that fails after a good stat keeps it too.
    f.failStat = false
    f.failRead = true
    f.mtimeMs = 2000
    vi.setSystemTime(1_000_000 + 2 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    // And it asks again at the next interval: the drive is back.
    f.failRead = false
    f.text = '{"a":9}'
    vi.setSystemTime(1_000_000 + 3 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":9}')
  })

  it('a file that is GONE while its volume answers is dropped: the next read finds nothing kept, and it is said', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}', io)
    await settle()
    f.failStat = true
    f.statCode = 'ENOENT'
    f.volumeUp = true
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    expect(keptText('settings', FILE, io)).toBe('{"a":1}') // this read still answers from memory
    await settle()
    expect(f.volumeCalls).toBe(1)
    expect(keptText('settings', FILE, io)).toBeNull() // the next one has nothing: the caller asks the file
    expect(f.notes.some((n) => n.startsWith('info: settings is gone from its folder'))).toBe(true)
  })

  it('an ENOENT while the volume itself is not there keeps the last copy and says so once, however many checks', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}', io)
    await settle()
    f.failStat = true
    f.statCode = 'ENOENT'
    f.volumeUp = false // a mapped drive that has not reconnected answers ENOENT for every path
    for (let i = 1; i <= 6; i++) {
      vi.setSystemTime(1_000_000 + i * KEPT_CHECK_EVERY_MS)
      expect(keptText('settings', FILE, io)).toBe('{"a":1}')
      await settle()
    }
    expect(f.volumeCalls).toBe(6)
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    expect(f.notes.filter((n) => n.startsWith('warn: settings could not be checked')).length).toBe(1)
    expect(f.notes.some((n) => n.includes('(ENOENT)'))).toBe(true)
  })

  it('an error that is not ENOENT (a drive that blinked) keeps the last copy, asks no volume, says so once, and says it again after a good check in between', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}', io)
    await settle()
    f.failStat = true
    f.statCode = 'EIO'
    for (let i = 1; i <= 4; i++) {
      vi.setSystemTime(1_000_000 + i * KEPT_CHECK_EVERY_MS)
      keptText('settings', FILE, io)
      await settle()
    }
    expect(f.volumeCalls).toBe(0)
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    expect(f.notes.filter((n) => n.startsWith('warn: settings could not be checked')).length).toBe(1)
    // The drive answers: a stat with the stamp unmoved is a good check, and what failed before is over.
    f.failStat = false
    vi.setSystemTime(1_000_000 + 5 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    f.failStat = true
    vi.setSystemTime(1_000_000 + 6 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(f.notes.filter((n) => n.startsWith('warn: settings could not be checked')).length).toBe(2)
  })

  it('a read that fails after a good stat is said once too, and keeps the last copy', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}', io)
    await settle()
    f.failRead = true
    f.mtimeMs = 2000
    f.text = '{"a":2}'
    for (let i = 1; i <= 3; i++) {
      vi.setSystemTime(1_000_000 + i * KEPT_CHECK_EVERY_MS)
      keptText('settings', FILE, io)
      await settle()
    }
    expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    expect(f.readCalls).toBe(3) // asked at every check
    expect(f.notes.filter((n) => n.startsWith('warn: settings could not be checked')).length).toBe(1)
  })

  it('has one check in flight at most: a hung stat is not asked again while it hangs', async () => {
    const { f, io } = fake()
    f.holdStat = []
    keepText('settings', FILE, '{"a":1}')
    // A thousand reads over a minute of a hung drive.
    for (let i = 0; i < 1000; i++) {
      vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS + i * 60)
      expect(keptText('settings', FILE, io)).toBe('{"a":1}')
    }
    await settle()
    expect(f.statCalls).toBe(1)
    expect(f.maxInFlight).toBe(1)
    // The drive comes back: the held stat answers, and the next due check may start.
    f.holdStat.forEach((h) => h.resolve(undefined))
    f.holdStat = null
    await settle()
    vi.setSystemTime(1_000_000 + 3 * KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(f.statCalls).toBe(2)
    expect(f.maxInFlight).toBe(1)
  })

  it('starts one check every interval at most, however often it is asked', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    for (let i = 0; i < 100; i++) {
      vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS + i * 40) // 4 s of reads
      keptText('settings', FILE, io)
      await settle()
    }
    expect(f.statCalls).toBe(1)
  })

  it('an own write that lands while a check is held is not undone by that check', async () => {
    const { f, io } = fake()
    f.holdStat = []
    keepText('settings', FILE, '{"a":1}')
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io) // the check starts and hangs at its stat
    await settle()
    keepText('settings', FILE, '{"a":2}') // the app saves: the newest value, in the same step
    f.mtimeMs = 5000
    f.text = '{"a":"older, from the stat that was held"}'
    f.holdStat.forEach((h) => h.resolve(undefined))
    f.holdStat = null
    await settle()
    expect(keptText('settings', FILE, io)).toBe('{"a":2}')
    expect(f.readCalls).toBe(0) // it dropped out before the read
  })

  it('a folder change that lands while a check is held is not undone by that check', async () => {
    const { f, io } = fake()
    f.holdStat = []
    keepText('settings', FILE, '{"a":1}')
    vi.setSystemTime(1_000_000 + KEPT_CHECK_EVERY_MS)
    keptText('settings', FILE, io)
    await settle()
    expect(keptText('settings', OTHER, io)).toBeNull() // the resources folder changed: dropped
    keepText('settings', OTHER, '{"b":1}') // the new folder's own first read
    f.holdStat.forEach((h) => h.resolve(undefined))
    f.holdStat = null
    await settle()
    expect(keptText('settings', OTHER, io)).toBe('{"b":1}')
  })

  it('a clock set back makes the check due, not never', async () => {
    const { f, io } = fake()
    keepText('settings', FILE, '{"a":1}')
    vi.setSystemTime(1_000_000 - 60_000)
    keptText('settings', FILE, io)
    await settle()
    expect(f.statCalls).toBe(1)
  })
})
