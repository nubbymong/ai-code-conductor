// tests/unit/main/watchdog/watchdog-settings-memory.test.ts
//
// FRZ39: on 17 Dec 2026 the watchdog's own timer held the main thread 11.5 s in
// fs.existsSync of settings.json (silenceWindowMs -> readWatchdogSettings ->
// readConfig), while drive F: did not answer. 29 of the 44 main-thread freezes since
// beta.34 are that call. Here the REAL config-manager runs under the REAL
// WatchdogManager, over a real folder and an fs whose synchronous calls THROW once
// "the drive" stops answering: the timer must go on, on what is in memory, and
// make not one synchronous file call. (SessionWatchdog is mocked: this is the
// manager's plumbing only, as watchdog-throttle-silence.test.ts has it.)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'os'

const h = vi.hoisted(() => ({ stalled: false, watch: false, calls: [] as string[] }))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const wrapped: Record<string, unknown> = { ...real }
  for (const name of Object.keys(real)) {
    const fn = (real as Record<string, unknown>)[name]
    if (!name.endsWith('Sync') || typeof fn !== 'function') continue
    wrapped[name] = (...args: unknown[]) => {
      if (h.watch) h.calls.push(name)
      if (h.stalled) throw Object.assign(new Error(`the drive did not answer (${name})`), { code: 'EIO' })
      return (fn as (...a: unknown[]) => unknown)(...args)
    }
  }
  return { ...wrapped, default: wrapped }
})

vi.mock('../../../../src/main/watchdog/session-watchdog', () => {
  class SessionWatchdog {
    feed = vi.fn()
    tick = vi.fn()
    handleHookEvent = vi.fn()
    dispose = vi.fn()
    setRetryMessages = vi.fn()
    getState = vi.fn(() => ({
      sessionId: 's', status: 'monitoring', attempts: 0, overloadAttempts: 0,
      safeguardAttempts: 0, waitUntil: null, gaveUp: false, lastAction: null, updatedAt: 0,
    }))
  }
  return { SessionWatchdog }
})
// account-profiles' write helpers stand in with what they do for these paths: stage, then
// rename (the real ones harden the folder's ACL, which a unit test must not).
vi.mock('../../../../src/main/account-profiles', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  return {
    atomicWriteSecure: (file: string, data: string) => {
      const staged = `${file}.stub.tmp`
      fs.writeFileSync(staged, data)
      fs.renameSync(staged, file)
    },
    mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: () => {},
  }
})
vi.mock('../../../../src/main/hooks/index', () => ({
  getGateway: () => ({ subscribe: () => vi.fn() }),
}))

import { getResourcesDirectory } from '../../../../src/main/ipc/setup-handlers'
const { WatchdogManager } = await import('../../../../src/main/watchdog/watchdog-manager')
const { writeConfig } = await import('../../../../src/main/config-manager')
const realFs = await vi.importActual<typeof import('fs')>('fs')

let root = ''

function makeHost() {
  const win = { isDestroyed: () => false, webContents: { send: vi.fn() } }
  return {
    getWindow: () => win as any,
    isSessionAlive: () => true,
    send: vi.fn(),
    getStalls: () => 0,
  }
}

beforeEach(() => {
  h.stalled = false
  h.watch = false
  h.calls = []
  root = realFs.mkdtempSync(join(tmpdir(), 'wd-kept-'))
  realFs.mkdirSync(join(root, 'CONFIG'), { recursive: true })
  realFs.writeFileSync(join(root, 'CONFIG', 'settings.json'), JSON.stringify({ watchdog: { enabled: true, silenceWindowMs: 7000 } }))
  vi.mocked(getResourcesDirectory).mockReturnValue(root)
  vi.useFakeTimers()
  vi.setSystemTime(0)
})

afterEach(() => {
  vi.useRealTimers()
  try { realFs.rmSync(root, { recursive: true, force: true }) } catch { /* the worker's temp root is swept */ }
})

describe('the watchdog timer, with the drive not answering', () => {
  it('goes on ticking and judging silence on what is in memory, with no synchronous file call', () => {
    const m = new WatchdogManager(makeHost())
    m.startWatchdog('s1') // the first read of the run: the drive is there
    m.feedData('s1', 'x') // lastDataAt = 0
    h.stalled = true
    h.watch = true
    // Five minutes of the shared 5 s tick: sixty passes, each reading the silence window.
    vi.advanceTimersByTime(5 * 60 * 1000)
    expect(h.calls).toEqual([])
    // And it judged by the saved window (7 s), not by a default: silent from the second pass on.
    expect(m.getMonitorSnapshot().sessions[0].silent).toBe(true)
  })

  it('a Settings save is seen by the next pass in the same step, with the drive gone and no file call', () => {
    const m = new WatchdogManager(makeHost())
    m.startWatchdog('s1')
    expect(writeConfig('settings', { watchdog: { enabled: true, silenceWindowMs: 1000 } })).toBe(true)
    h.stalled = true
    h.watch = true
    m.feedData('s1', 'x')
    vi.advanceTimersByTime(5000) // one pass: 5 s of silence against the new 1 s window
    expect(m.getMonitorSnapshot().sessions[0].silent).toBe(true)
    expect(h.calls).toEqual([])
  })
})
