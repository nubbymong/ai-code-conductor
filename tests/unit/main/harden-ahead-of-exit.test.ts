// beta.34 freeze tracking, item 7 (stall fix): the folder the last writes of
// an update's install and of a quit harden (CONFIG) is hardened ahead, off
// the main thread, so those writes find it proven and start nothing on the
// main thread while the app goes away. The step is bounded and never
// rejects; it waits at the install (before anything is let go of or killed:
// update-handlers.test.ts lists it as a step) and starts, unwaited, when the
// window is asked to close. The hardening here is a stand-in: nothing starts.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
const { hardenDirsAheadOfExit } = await import('../../../src/main/account-profiles')

afterEach(() => { vi.useRealTimers() })

describe('hardenDirsAheadOfExit', () => {
  it('hardens each folder with the read that proves it, and answers done once all have', async () => {
    const asked: Array<[string, unknown]> = []
    const got = await hardenDirsAheadOfExit(['C1', 'C2'], 1_000, async (d, o) => { asked.push([d, o]); return true })
    expect(got).toBe('done')
    expect(asked).toEqual([['C1', { readBackAfterWrite: true }], ['C2', { readBackAfterWrite: true }]])
  })

  it('bounded: a hardening still running at the bound answers late', async () => {
    vi.useFakeTimers()
    const p = hardenDirsAheadOfExit(['C'], 4_000, () => new Promise<boolean>(() => {}))
    await vi.advanceTimersByTimeAsync(4_000)
    expect(await p).toBe('late')
  })

  it('never rejects: a hardening that rejects or throws counts as done with it', async () => {
    expect(await hardenDirsAheadOfExit(['A'], 1_000, async () => { throw new Error('refused') })).toBe('done')
    expect(await hardenDirsAheadOfExit(['B'], 1_000, () => { throw new Error('thrown') })).toBe('done')
  })
})

describe('where it runs', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, '../../../src/main', p), 'utf8').replace(/\r\n/g, '\n')

  it('an update\'s install waits for it, bounded, before anything is let go of or killed', () => {
    const s = src('ipc/update-handlers.ts')
    const ahead = s.indexOf('await hardenDirsAheadOfExit([getConfigDir()], UPDATE_HARDEN_AHEAD_MS)')
    expect(ahead).toBeGreaterThan(0)
    expect(s.indexOf('killAllPty()', ahead)).toBeGreaterThan(ahead)
    expect(s.indexOf('releaseHeldTerminalsForUpdate({ discarded })', ahead)).toBeGreaterThan(ahead)
    expect(s).toMatch(/const UPDATE_HARDEN_AHEAD_MS = 4_000/)
  })

  it('the start proves CONFIG off the thread right after the daily snapshot, unwaited, before the window exists', () => {
    const s = src('index.ts')
    const snap = s.indexOf('try { snapshotConfig() }')
    const prove = s.indexOf('\n    proveConfigDirOffThread()\n', snap)
    const window = s.indexOf('createWindow()', snap)
    expect(snap).toBeGreaterThan(0)
    expect(prove).toBeGreaterThan(snap)
    expect(prove, 'before the window is made').toBeLessThan(window)
    expect(s.slice(snap, prove)).not.toMatch(/await /)
  })

  it('a close request starts it, unwaited, before the window is asked', () => {
    const s = src('index.ts')
    const ask = s.indexOf('askRenderer: () => {')
    const start = s.indexOf('void hardenDirsAheadOfExit([getConfigDir()], 10_000)', ask)
    const send = s.indexOf("mainWindow?.webContents.send('window:closeRequested')", ask)
    expect(ask).toBeGreaterThan(0)
    expect(start).toBeGreaterThan(ask)
    expect(send).toBeGreaterThan(start)
  })
})
