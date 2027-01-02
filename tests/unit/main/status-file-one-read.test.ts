// 2.1.3-beta.43 (OPT40 PR 5): one write of a session's status file is one file call. A write raises two events that
// name the file, less than a millisecond apart; each used to be answered by a look at the file and the first by a read,
// three calls for each update. The events of one write are now answered by one read, and nothing is lost by it: an
// event that comes while a file is read reads it once more, and the 5 s poll still finds what no event told of.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'

const h = vi.hoisted(() => ({
  dir: (() => {
    const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path')
    return fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-status-one-read-')) as string
  })(),
  calls: [] as string[],
  /** File calls under way, and those of them a case holds. */
  open: 0,
  held: 0,
  event: null as null | ((type: string, name: string) => void),
  hold: null as null | Promise<void>,
  delivered: [] as number[],
}))

vi.mock('electron', () => ({ BrowserWindow: class {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/session-signals/status', () => ({
  deliverStatus: (d: { contextUsedPercent?: number }) => { h.delivered.push(d.contextUsedPercent ?? -1) },
  showStatusAgain: () => {}, takeLastStatus: () => undefined,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {}, logError: () => {} }))
vi.mock('fs', async (orig) => {
  const real = await orig<typeof import('fs')>()
  const named = (p: unknown): string => String(p).split(/[\\/]/).pop()!
  const underWay = async <T>(call: () => Promise<T>): Promise<T> => { h.open++; try { return await call() } finally { h.open-- } }
  const promises = {
    ...real.promises,
    stat: (async (p: string) => { h.calls.push(`stat ${named(p)}`); return underWay(() => real.promises.stat(p)) }) as typeof real.promises.stat,
    readFile: (async (p: string, enc: BufferEncoding) => {
      h.calls.push(`read ${named(p)}`)
      return underWay(async () => {
        const text = await real.promises.readFile(p, enc)
        if (h.hold) { h.held++; await h.hold; h.held-- }
        return text
      })
    }) as typeof real.promises.readFile,
  }
  const watch = ((_dir: string, listener: (type: string, name: string) => void) => {
    h.event = listener
    return { on: () => {}, close: () => { h.event = null } }
  }) as unknown as typeof real.watch
  return { ...real, default: { ...real, promises, watch }, promises, watch }
})

import * as fs from 'fs'
import * as path from 'path'
import { startStatuslineWatcher } from '../../../src/main/session-signals/status-file'

const SID = 'tab-1'
const file = path.join(h.dir, 'status', `${SID}.json`)
const win = { isDestroyed: () => false, webContents: { send: () => {} } }
let stop: () => void
let version = 0

const write = (percent: number, name = file): void => { fs.writeFileSync(name, JSON.stringify({ sessionId: SID, contextUsedPercent: percent, timestamp: ++version })) }
/** What one write raises: two events naming the file. */
const events = (): void => { h.event!('rename', `${SID}.json`); h.event!('change', `${SID}.json`) }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** The events' own turn, then the end of every file call they started (a busy disk takes longer than the turn), but for
 *  a read the case holds. */
const settle = async (): Promise<void> => { await wait(60); while (h.open > h.held) await wait(5); await wait(0) }
const poll = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(5000); await settle() }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  fs.rmSync(path.join(h.dir, 'status'), { recursive: true, force: true })
  h.calls.length = 0
  h.delivered.length = 0
  h.hold = null
  h.open = 0
  h.held = 0
  stop = startStatuslineWatcher(() => win as never)
})
afterEach(() => { stop(); vi.useRealTimers() })
afterAll(() => { fs.rmSync(h.dir, { recursive: true, force: true }) })

describe('one write of a status file, one file call', () => {
  it('the two events of a write are one read, with no look before it, delivered once', async () => {
    write(10)
    events()
    await settle()
    expect(h.calls).toEqual([`read ${SID}.json`])
    expect(h.delivered).toEqual([10])
  })

  it('writes apart are each read and delivered', async () => {
    for (const p of [10, 20, 30]) { write(p); events(); await settle() }
    expect(h.calls).toHaveLength(3)
    expect(h.delivered).toEqual([10, 20, 30])
  })

  it('a write that comes while the file is read is read after it: nothing is lost', async () => {
    let release!: () => void
    h.hold = new Promise<void>((r) => { release = r })
    write(10); events(); await settle()
    write(20); events(); await settle()
    expect(h.calls, 'one read of a file at a time').toHaveLength(1)
    h.hold = null
    release()
    await settle()
    expect(h.delivered).toEqual([10, 20])
    expect(h.calls).toHaveLength(2)
  })

  it('the poll does not deliver again what an event delivered', async () => {
    write(10); events(); await settle()
    await poll()
    await poll()
    expect(h.delivered).toEqual([10])
    // The first poll looks and reads once to learn the file's time; after it a look is all an unchanged file costs.
    expect(h.calls.filter((c) => c.startsWith('read'))).toHaveLength(2)
    expect(h.calls.filter((c) => c.startsWith('stat'))).toHaveLength(2)
  })

  it('the poll finds a write no event told of', async () => {
    write(40)
    await poll()
    expect(h.delivered).toEqual([40])
  })

  it('a file half written is not taken, and is read again', async () => {
    fs.writeFileSync(file, '{"sessionId":"tab-1","contextUs')
    events(); await settle()
    expect(h.delivered).toEqual([])
    await poll()
    write(50)
    await poll()
    expect(h.delivered).toEqual([50])
  })

  it('a half-written file completed under the same modified time is read by the next poll', async () => {
    const at = 1_700_000_000
    fs.writeFileSync(file, '{"sessionId":"tab-1","contextUs')
    fs.utimesSync(file, at, at)
    await poll()   // no event: the poll reads it and finds it half written
    expect(h.delivered).toEqual([])
    write(70)
    fs.utimesSync(file, at, at)
    await poll()
    expect(h.delivered).toEqual([70])
  })

  it('a file that went is forgotten: the same text written again is delivered again', async () => {
    const text = JSON.stringify({ sessionId: SID, contextUsedPercent: 60, timestamp: 1 })
    fs.writeFileSync(file, text); events(); await settle()
    fs.rmSync(file); events(); await settle()
    fs.writeFileSync(file, text); events(); await settle()
    expect(h.delivered).toEqual([60, 60])
  })

  it('a name that is no session\'s is never read', async () => {
    write(10, path.join(h.dir, 'status', `${SID}.taken.json`))
    h.event!('rename', `${SID}.taken.json`)
    await settle()
    expect(h.calls).toEqual([])
  })

  it('after it is stopped nothing is read', async () => {
    write(10); events(); stop()
    await settle()
    expect(h.calls).toEqual([])
    expect(h.delivered).toEqual([])
  })
})
