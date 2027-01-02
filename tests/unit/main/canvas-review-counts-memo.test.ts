/**
 * The review counts of a canvas (getReviewCountsForCanvas, getReviewSnapshotForCanvas) read the
 * canvas's reviews.json through readRecordNoRebind, and that read answers from a small memo of the
 * file's TEXT (FRZ40 pull request 2, 2.1.3-beta.40).
 *
 * Why: the Library, the completion guard and the agent's "notes waiting" line ask for the counts of
 * every canvas on the machine, each time, and each ask was a stat and a read of the file on the main
 * thread (438 calls an hour in 17 of 53 hours of beta.38; they follow canvas work). The rule written
 * at readRecordNoRebind stays: a reporting read warms no cache that only a drop evicts. So the memo
 * is NOT the records map: it holds at most 64 canvases' file text (and at most 2 MB of it in all, none
 * of a file over 256 KB), nothing parsed, and it is dropped by persist (every write of the file),
 * rebind, the settle that persists, and the delete of the canvas. What the caller gets is parsed,
 * cleaned and healed afresh from the text each time.
 *
 * WHO ELSE MAY WRITE reviews.json: only persist() of this module. But a second running copy of the
 * app on the same resources folder, a hand edit or a restore may, so the text is kept the way the
 * three small stores are (config-kept.ts (d)): an asynchronous stat at most every 5 s, started by a
 * read, then a read on the file thread when the time or size moved. The bound is the one that file
 * says (an outside change shows from the first read after a check that began after it); the main
 * thread makes no file call for it. A text over the per-file cap, and a refusal (a file over
 * 8 MB), are not kept: the read is the one made before the memo existed.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'os'
import { KEPT_CHECK_EVERY_MS } from '../../../src/main/config-kept'

const h = vi.hoisted(() => ({
  watch: false,
  calls: [] as string[],
  dir: '' as string,
}))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const wrapped: Record<string, unknown> = { ...real }
  for (const name of Object.keys(real)) {
    const fn = (real as Record<string, unknown>)[name]
    if (!name.endsWith('Sync') || typeof fn !== 'function') continue
    wrapped[name] = (...args: unknown[]) => {
      if (h.watch) h.calls.push(name)
      return (fn as (...a: unknown[]) => unknown)(...args)
    }
  }
  return { ...wrapped, default: wrapped }
})

vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir }))

// The folder-hardening writers stand in with what they do for these paths (stage, then rename):
// the real ones change access lists, which a unit test must not.
vi.mock('../../../src/main/account-profiles', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string) => {
      const staged = `${file}.stub.tmp`
      fs.writeFileSync(staged, data, { flag: 'w' })
      fs.renameSync(staged, file)
    },
    mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => true,
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: () => {},
  }
})

// The canvas store is the owner of canvas records: here it knows one session and no dead versions.
vi.mock('../../../src/main/canvas/canvas-store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/canvas/canvas-store')>()
  return { ...real, getCanvasStateById: (id: string) => (id.startsWith('cv-') ? { canvasId: id, sessionId: 'sess-one', versions: [] } : null) }
})

const store = await import('../../../src/main/canvas/canvas-review-store')
const realFs = await vi.importActual<typeof import('fs')>('fs')

const MEMO_MAX = 64
const KEEP_MAX_BYTES = 256 * 1024
const MEMO_TOTAL_BYTES = 2 * 1024 * 1024
const idOf = (n: number): string => `cv-${n}`
const record = (canvasId: string, sessionId = 'sess-one') => ({ canvasId, sessionId, nextReview: 1, nextAnnotation: 1, reviews: [], annotations: [] })
const fileOf = (canvasId: string): string => join(h.dir, 'canvas', canvasId, 'reviews.json')

function writeReviews(canvasId: string, value: unknown): void {
  realFs.mkdirSync(join(h.dir, 'canvas', canvasId), { recursive: true })
  realFs.writeFileSync(fileOf(canvasId), typeof value === 'string' ? value : JSON.stringify(value))
}

const T0 = 5_000_000_000_000
let fileTime = 1_900_000_000
/** A change made by another program: new text, and a time and size the check will see move. */
function editOutside(canvasId: string, text: string): void {
  realFs.writeFileSync(fileOf(canvasId), text)
  fileTime += 60
  realFs.utimesSync(fileOf(canvasId), fileTime, fileTime)
}
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 4))
}
/** One check's time passes: the next read starts the asynchronous check. */
function oneCheckLater(): void {
  vi.setSystemTime(Date.now() + KEPT_CHECK_EVERY_MS)
}

beforeEach(() => {
  h.dir = realFs.mkdtempSync(join(tmpdir(), 'review-memo-'))
  h.watch = false
  h.calls = []
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  store._resetCanvasReviewStoreForTest()
})

afterEach(() => {
  vi.useRealTimers()
  try { realFs.rmSync(h.dir, { recursive: true, force: true }) } catch { /* the temp root is swept */ }
})

const count = (name: string): number => h.calls.filter((c) => c === name).length

describe('the counts read each reviews.json once', () => {
  it('asked 50 times for 10 canvases: 10 stats and 10 reads (today 500 and 500)', () => {
    for (let i = 0; i < 10; i++) writeReviews(idOf(i), record(idOf(i)))
    h.watch = true
    for (let round = 0; round < 50; round++) {
      for (let i = 0; i < 10; i++) expect(store.getReviewCountsForCanvas(idOf(i))).toMatchObject({ draftNotes: 0, openNotes: 0, liveRounds: 0 })
    }
    expect(count('statSync')).toBe(10)
    expect(count('readFileSync')).toBe(10)
  })

  it('the snapshot read shares the memo with the counts', () => {
    writeReviews(idOf(1), record(idOf(1)))
    h.watch = true
    expect(store.getReviewCountsForCanvas(idOf(1))).not.toBeNull()
    expect(store.getReviewSnapshotForCanvas(idOf(1))).toEqual({ reviews: [], annotations: [] })
    expect(count('readFileSync')).toBe(1)
  })

  it('the records map is not warmed: a reporting read holds only the text, and only for the canvas asked', () => {
    writeReviews(idOf(1), record(idOf(1)))
    store.getReviewCountsForCanvas(idOf(1))
    expect(store._reviewStoreHeldForTest()).toMatchObject({ records: 0, memo: [idOf(1)] })
  })

  it('what the caller gets is parsed afresh each time (changing it changes nothing else)', () => {
    writeReviews(idOf(1), record(idOf(1)))
    const a = store.getReviewSnapshotForCanvas(idOf(1))!
    a.reviews.push({} as never)
    expect(store.getReviewSnapshotForCanvas(idOf(1))).toEqual({ reviews: [], annotations: [] })
  })

  it('a file that is not there answers null as before, and is not kept', () => {
    expect(store.getReviewCountsForCanvas(idOf(7))).toBeNull()
    expect(store._reviewStoreHeldForTest().memo).toEqual([])
    writeReviews(idOf(7), record(idOf(7)))
    expect(store.getReviewCountsForCanvas(idOf(7))).not.toBeNull()
  })

  it('an over-long file is refused as today (no counts), is never read, and is not kept: a stat each time, as before the memo', () => {
    writeReviews(idOf(2), `{"canvasId":"${idOf(2)}","pad":"${'x'.repeat(8 * 1024 * 1024 + 16)}"}`)
    h.watch = true
    for (let i = 0; i < 5; i++) expect(store.getReviewCountsForCanvas(idOf(2))).toBeNull()
    expect(count('statSync')).toBe(5)
    expect(count('readFileSync')).toBe(0)
    expect(store._reviewStoreHeldForTest().memo).toEqual([])
  })

  it('a file that does not validate answers null (a broken store) and is not served from an older text', () => {
    writeReviews(idOf(3), record(idOf(3)))
    expect(store.getReviewCountsForCanvas(idOf(3))).not.toBeNull()
    store.dropReviewsForCanvas(idOf(3))
    writeReviews(idOf(3), { canvasId: idOf(3), nonsense: true })
    expect(store.getReviewCountsForCanvas(idOf(3))).toBeNull()
  })

  it('the 65th canvas drops the oldest: the first is read again, the others are not', () => {
    for (let i = 0; i <= MEMO_MAX; i++) writeReviews(idOf(i), record(idOf(i)))
    for (let i = 0; i < MEMO_MAX; i++) store.getReviewCountsForCanvas(idOf(i))
    expect(store._reviewStoreHeldForTest().memo).toHaveLength(MEMO_MAX)
    store.getReviewCountsForCanvas(idOf(MEMO_MAX)) // the 65th
    const held = store._reviewStoreHeldForTest().memo
    expect(held).toHaveLength(MEMO_MAX)
    expect(held).not.toContain(idOf(0))
    expect(held).toContain(idOf(MEMO_MAX))
    h.watch = true
    store.getReviewCountsForCanvas(idOf(5))
    expect(count('readFileSync')).toBe(0)
    store.getReviewCountsForCanvas(idOf(0))
    expect(count('readFileSync')).toBe(1)
  })
})

describe('what clears a canvas from the memo', () => {
  it('persist: a write of the file (here the owner re-stamp of a rebind) clears that canvas and no other', () => {
    writeReviews(idOf(1), record(idOf(1)))
    writeReviews(idOf(2), record(idOf(2)))
    store.getReviewCountsForCanvas(idOf(1))
    store.getReviewCountsForCanvas(idOf(2))
    expect(store._reviewStoreHeldForTest().memo).toEqual([idOf(1), idOf(2)])
    store.rebindReviewsToSession(idOf(1), 'sess-two')
    expect(store._reviewStoreHeldForTest().memo).toEqual([idOf(2)])
    // The file now says the new owner, and the counts answer from the record the rebind loaded.
    expect(JSON.parse(realFs.readFileSync(fileOf(idOf(1)), 'utf-8')).sessionId).toBe('sess-two')
    expect(store.getReviewCountsForCanvas(idOf(1))).not.toBeNull()
  })

  it('rebind: the memo is cleared before the record is loaded, even when the file is not valid', () => {
    writeReviews(idOf(1), record(idOf(1)))
    store.getReviewCountsForCanvas(idOf(1))
    writeReviews(idOf(1), { canvasId: idOf(1), nonsense: true })
    store.rebindReviewsToSession(idOf(1), 'sess-one')
    expect(store._reviewStoreHeldForTest().memo).toEqual([])
    expect(store.getReviewCountsForCanvas(idOf(1))).toBeNull() // broken now: the file was read again
  })

  it('settle: a settle of superseded versions clears the canvas (it loads and persists the record)', () => {
    writeReviews(idOf(1), record(idOf(1)))
    store.getReviewCountsForCanvas(idOf(1))
    expect(store._reviewStoreHeldForTest().memo).toEqual([idOf(1)])
    store.settleReviewsForSupersededVersions(idOf(1), ['v1'])
    expect(store._reviewStoreHeldForTest().memo).toEqual([])
  })

  it('drop: a canvas that was deleted is cleared at once, and a file written there since is read', () => {
    writeReviews(idOf(1), record(idOf(1)))
    store.getReviewCountsForCanvas(idOf(1))
    store.dropReviewsForCanvas(idOf(1))
    expect(store._reviewStoreHeldForTest().memo).toEqual([])
  })

  it('a changed resources folder never answers from the other folder\'s text', () => {
    writeReviews(idOf(1), record(idOf(1)))
    expect(store.getReviewCountsForCanvas(idOf(1))).not.toBeNull()
    const first = h.dir
    h.dir = realFs.mkdtempSync(join(tmpdir(), 'review-memo-'))
    try {
      expect(store.getReviewCountsForCanvas(idOf(1))).toBeNull() // no file in the new folder
    } finally {
      try { realFs.rmSync(h.dir, { recursive: true, force: true }) } catch { /* swept */ }
      h.dir = first
    }
  })
})

describe('an outside change, and how much the memo may hold (review round of FRZ40 pull request 2)', () => {
  it('a change made by another program is seen after one check, read off the main thread', async () => {
    writeReviews(idOf(1), record(idOf(1)))
    expect(store.getReviewCountsForCanvas(idOf(1))).not.toBeNull()
    await settle() // the stat that names the file's time and size
    editOutside(idOf(1), JSON.stringify({ canvasId: idOf(1), nonsense: true })) // another copy rewrote it
    oneCheckLater()
    h.watch = true
    expect(store.getReviewCountsForCanvas(idOf(1)), 'the read that starts the check is answered from the text before').not.toBeNull()
    await settle()
    expect(store.getReviewCountsForCanvas(idOf(1)), 'the next read answers the file as it is now').toBeNull()
    expect(h.calls, 'and none of it was a file call of the main thread').toEqual([])
  })

  it('a file that is gone is dropped: the next read looks for it and answers none', async () => {
    writeReviews(idOf(1), record(idOf(1)))
    store.getReviewCountsForCanvas(idOf(1))
    await settle()
    realFs.rmSync(fileOf(idOf(1)))
    oneCheckLater()
    store.getReviewCountsForCanvas(idOf(1))
    await settle()
    expect(store.getReviewCountsForCanvas(idOf(1))).toBeNull()
    expect(store._reviewStoreHeldForTest().memo).toEqual([])
  })

  it('a file over 256 KB is read and answered but not kept: it is read again at the next ask', () => {
    writeReviews(idOf(1), { ...record(idOf(1)), pad: 'x'.repeat(KEEP_MAX_BYTES + 1024) })
    h.watch = true
    expect(store.getReviewCountsForCanvas(idOf(1))).not.toBeNull()
    expect(store.getReviewCountsForCanvas(idOf(1))).not.toBeNull()
    expect(count('readFileSync')).toBe(2)
    expect(store._reviewStoreHeldForTest().memo).toEqual([])
  })

  it('a file just under 256 KB is kept', () => {
    writeReviews(idOf(1), { ...record(idOf(1)), pad: 'x'.repeat(KEEP_MAX_BYTES - 1024) })
    h.watch = true
    store.getReviewCountsForCanvas(idOf(1))
    store.getReviewCountsForCanvas(idOf(1))
    expect(count('readFileSync')).toBe(1)
    expect(store._reviewStoreHeldForTest().memo).toEqual([idOf(1)])
  })

  it('the texts kept never come to more than 2 MB: the oldest goes first', () => {
    const each = 200 * 1024
    for (let i = 0; i < 20; i++) writeReviews(idOf(i), { ...record(idOf(i)), pad: 'x'.repeat(each) })
    for (let i = 0; i < 20; i++) store.getReviewCountsForCanvas(idOf(i))
    const held = store._reviewStoreHeldForTest()
    expect(held.bytes).toBeLessThanOrEqual(MEMO_TOTAL_BYTES)
    expect(held.memo, 'ten texts of about 200 KB fit in 2 MB, the eleventh does not').toHaveLength(10)
    expect(held.memo).not.toContain(idOf(0))
    expect(held.memo).toContain(idOf(19))
    expect(held.bytes).toBeGreaterThan(MEMO_TOTAL_BYTES - 2 * each)
  })

  it('what is dropped is dropped from the bytes too: after a drop of every canvas none is held', () => {
    for (let i = 0; i < 5; i++) { writeReviews(idOf(i), record(idOf(i))); store.getReviewCountsForCanvas(idOf(i)) }
    expect(store._reviewStoreHeldForTest().bytes).toBeGreaterThan(0)
    for (let i = 0; i < 5; i++) store.dropReviewsForCanvas(idOf(i))
    expect(store._reviewStoreHeldForTest()).toEqual({ records: 0, memo: [], bytes: 0 })
  })
})
