/**
 * A saver that is not the only writer of its file (FRZ40 pull request 2, review round, 2.1.3-beta.40).
 *
 * The saver (offthread-save.ts) was built for the two usage files, which only it writes: it keeps the
 * newest text of a file until it is known to be on the disk, answers it to a read, and writes it at a
 * quit. The account identity files a rotation's backup saves are written by others too (the exit-time
 * backup, a capture, a sign-out's removal), and for them that design put an OLDER credential over a
 * newer one at the quit, and a signed-out account's tokens back on the disk. Such a save is a READING
 * (`keep: false`), and whoever else writes the file calls `forget`.
 *
 * Held here, with the saver itself (the thread is a stand-in that answers when told to; nothing is
 * written to a disk):
 *  - a reading is never answered to a read, never written at a quit, and never sent again after a
 *    failure: its owner is told (`lost`) and reads its source again;
 *  - a reading is not written once the quit began (lost), and is not taken through today's path
 *    after a refusal either;
 *  - `forget` drops what is held (waiting, unconfirmed, a text that failed), so a later quit writes
 *    nothing of it, and a job already out on the thread is followed by `after`, called with its answer;
 *  - a request that was forgotten is not reported lost when it lands, and sets no 'today' flag;
 *  - nothing changes for a kept file (the usage files): the text stays, is answered, and is written at a quit.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { createOffThreadSaver, type OffThreadSaver, type SaveRequest } from '../../../src/main/offthread-save'
import type { FileAnswer, FileJob, FileThreads } from '../../../src/main/file-thread'

interface Held { job: FileJob; done: (a: FileAnswer) => void }
let held: Held[] = []
let mode: 'hold' | 'refuse' | 'saved' | 'error' = 'hold'
let jobs: FileJob[] = []
let logs: string[] = []
let nowWrites: string[] = []

const thread: FileThreads = {
  submit(job, done) {
    jobs.push(job)
    if (mode === 'refuse') return false
    if (mode === 'saved') { done({ kind: 'saved', size: 1 }); return true }
    if (mode === 'error') { done({ kind: 'error', name: 'EPERM', stage: 'rename' }); return true }
    held.push({ job, done })
    return true
  },
  shutdown() { /* nothing is running */ },
}

let saver: OffThreadSaver
beforeEach(() => {
  held = []
  jobs = []
  logs = []
  nowWrites = []
  mode = 'hold'
  saver = createOffThreadSaver({ threads: () => thread, proof: () => ({ identity: '1:1', ownerOnly: false }), log: (m) => { logs.push(m) } })
})

const FILE = '/identity/.credentials.json'
const req = (text: string, extra: Partial<SaveRequest> = {}): SaveRequest => ({
  file: FILE,
  text,
  now: (t) => { nowWrites.push(t); return true },
  ...extra,
})
const land = (answer: FileAnswer): void => { held.shift()!.done(answer) }

describe('a reading is not kept', () => {
  it('after an error it is dropped, its owner is told once, and a quit writes nothing of it', () => {
    let lost = 0
    mode = 'error'
    saver.save(req('v1', { keep: false, lost: () => { lost++ } }))
    expect(lost).toBe(1)
    expect(saver.answer(FILE)).toBeNull()
    expect(saver.quit()).toBe(0)
    expect(nowWrites).toEqual([])
    expect(logs.filter((l) => /was not written/.test(l))).toHaveLength(1)
    expect(logs[0]).not.toMatch(/tried again at the next one/) // nobody sends it again
  })

  it('the same text of a KEPT file stays, is answered, and is written at the quit (the usage files)', () => {
    mode = 'error'
    saver.save(req('v1'))
    expect(saver.answer(FILE)).toBe('v1')
    expect(saver.quit()).toBe(1)
    expect(nowWrites).toEqual(['v1'])
  })

  it('a thread that does not take it drops it and tells the owner; a refusal of the folder does the same and sets no today flag', () => {
    let lost = 0
    mode = 'refuse'
    saver.save(req('v1', { keep: false, lost: () => { lost++ } }))
    expect(lost).toBe(1)
    expect(saver.answer(FILE)).toBeNull()
    mode = 'hold'
    saver.save(req('v2', { keep: false, lost: () => { lost++ } }))
    land({ kind: 'refused', why: 'folder' })
    expect(lost).toBe(2)
    // The next reading goes to the thread again, not to today's path on the main thread.
    saver.save(req('v3', { keep: false }))
    expect(held).toHaveLength(1)
    expect(nowWrites).toEqual([])
  })

  it('a reading made once the quit began is dropped, not written: the exit-time backups ran from the current files', () => {
    let lost = 0
    saver.quit()
    expect(saver.save(req('late', { keep: false, lost: () => { lost++ } }))).toBe(true)
    expect(nowWrites).toEqual([])
    expect(lost).toBe(1)
    // A kept file is written at once after the quit began, as before.
    saver.save({ ...req('kept'), file: '/config/usage.json' })
    expect(nowWrites).toEqual(['kept'])
  })

  it('a reading that waits behind a job out on the thread is dropped by the quit as well', () => {
    saver.save(req('v1', { keep: false }))
    saver.save(req('v2', { keep: false, lost: () => { /* superseded or dropped */ } }))
    expect(held).toHaveLength(1)
    saver.quit()
    land({ kind: 'saved', size: 1 }) // the first lands; the waiting one is not sent to a thread that is being ended
    expect(nowWrites).toEqual([])
  })
})

describe('forget: somebody else wrote the file', () => {
  it('drops the text of a save that failed, so the quit does not put it over the newer text', () => {
    mode = 'error'
    saver.save(req('older')) // kept: stays unconfirmed after the error
    expect(saver.answer(FILE)).toBe('older')
    saver.forget(FILE)
    expect(saver.answer(FILE)).toBeNull()
    expect(saver.quit()).toBe(0)
    expect(nowWrites).toEqual([])
  })

  it('drops the text that waits behind a job out on the thread: it is never sent', () => {
    saver.save(req('v1'))
    saver.save(req('v2'))
    expect(held).toHaveLength(1)
    saver.forget(FILE)
    land({ kind: 'saved', size: 1 })
    expect(held).toHaveLength(0)
    expect(jobs).toHaveLength(1)
  })

  it('a job already out on the thread is followed by `after`, with its answer, after it has landed and before anything after it is sent', () => {
    const order: string[] = []
    saver.save(req('v1', { keep: false }))
    saver.forget(FILE, (landed) => { order.push(`after:${landed.kind}`) })
    saver.save(req('v2', { keep: false }))
    expect(held).toHaveLength(1) // v2 waits behind the job out
    land({ kind: 'saved', size: 2 })
    order.push(`held:${held.length}`)
    expect(order).toEqual(['after:saved', 'held:1'])
  })

  it('with no job out nothing is called: the writer already made the file what it should be', () => {
    let called = 0
    saver.save(req('v1'))
    land({ kind: 'saved', size: 1 })
    saver.forget(FILE, () => { called++ })
    expect(called).toBe(0)
    saver.forget('/never/saved.json', () => { called++ })
    expect(called).toBe(0)
  })

  it('a forgotten request that lands as an error or a refusal is not reported lost and sets no today flag', () => {
    let lost = 0
    saver.save(req('v1', { keep: false, lost: () => { lost++ } }))
    saver.forget(FILE)
    land({ kind: 'error', name: 'EPERM', stage: 'rename' })
    expect(lost).toBe(0)
    saver.save(req('v2', { keep: false, lost: () => { lost++ } }))
    saver.forget(FILE)
    land({ kind: 'refused', why: 'folder' })
    expect(lost).toBe(0)
    saver.save(req('v3'))
    expect(held).toHaveLength(1) // the thread, not today's path
    expect(nowWrites).toEqual([])
  })

  it('several writers: the last one replaces the hooks of the earlier ones, so only the last one has a word', () => {
    const order: string[] = []
    saver.save(req('v1', { keep: false }))
    saver.forget(FILE, () => order.push('first writer'))
    saver.forget(FILE, () => order.push('second writer'))
    land({ kind: 'saved', size: 1 })
    expect(order).toEqual(['second writer'])
  })

  it('a writer that asks nothing of the landing (a removal) takes the earlier writers\' hooks away: nothing is rewritten after it', () => {
    const order: string[] = []
    saver.save(req('v1', { keep: false }))
    saver.forget(FILE, () => order.push('a writer that wants the file rewritten'))
    saver.forget(FILE) // the account was removed: the file must stay gone
    land({ kind: 'saved', size: 1 })
    expect(order).toEqual([])
  })

  it('a hook that throws does not stop the next save', () => {
    saver.save(req('v1', { keep: false }))
    saver.forget(FILE, () => { throw new Error('the writer failed') })
    saver.save(req('v2', { keep: false }))
    land({ kind: 'saved', size: 1 })
    expect(held).toHaveLength(1)
  })
})
