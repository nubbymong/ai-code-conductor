// The diagnostics IPC is answered by the one service registry. What the
// registry puts in a snapshot, and where it sends a restart, is covered in
// service-registry.test.ts; here only that the two channels hand over to it.
// 2.1.3-beta.32 (lane L17 step L17.2): and the third, the
// helpers' reports, hands over to the collector (helper-health.test.ts).
// 2.1.3-beta.36 (lane SVB): and the two usage channels hand over to their
// readers (app-usage.test.ts, helper-usage.test.ts); a machine's key is taken
// only as a string of 1 to USAGE_MACHINE_KEY_MAX characters.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { cpus } from 'os'
import { app, ipcMain } from 'electron'
import { registerServiceHealthHandlers } from '../../../src/main/ipc/service-health-handlers'
import { IPC } from '../../../src/shared/ipc-channels'
import { logWarn } from '../../../src/main/debug-logger'
import { HELPER_HEALTH_THIS_COMPUTER, USAGE_MACHINE_KEY_MAX, type AppUsage, type DiagnosticsSnapshot, type HelperHealthSnapshot, type MachineUsage } from '../../../src/shared/service-health'

const handle = ipcMain.handle as unknown as ReturnType<typeof vi.fn>

/** The handlers registered since the last clear, by channel. */
function registered(): Map<string, (...args: unknown[]) => Promise<unknown>> {
  return new Map(handle.mock.calls.map(([channel, fn]) => [channel as string, fn as (...args: unknown[]) => Promise<unknown>]))
}

const SNAP: DiagnosticsSnapshot = { capturedAt: 1, services: [], log: [] }
const HELPERS: HelperHealthSnapshot = { capturedAt: 2, since: 1, machines: [], events: [] }
/** A stand-in collector: what it was asked, and its one answer. */
function helpersSource() {
  const read = vi.fn(async (_watching: boolean, _wait?: boolean) => HELPERS)
  return { read, source: () => ({ read }) }
}

/** Stand-in usage readers: what they were asked, and their answers. */
const APP: AppUsage = { at: 3, main: { cpu: 100, mem: 1 }, window: { cpu: null, mem: 2 }, gpu: { cpu: 0, mem: 3 } }
function usageSource() {
  const app = vi.fn(async () => APP)
  const machine = vi.fn(async (key: string): Promise<MachineUsage> => ({ machine: key, at: 4, helper: { cpu: 1, mem: 2 }, sessions: [] }))
  return { app, machine, source: () => ({ app, machine }) }
}

beforeEach(() => { handle.mockClear() })

describe('service-health-handlers', () => {
  it('registers the GET, RESTART, helpers and two usage channels, and nothing else', () => {
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, helpersSource().source, usageSource().source)
    expect([...registered().keys()].sort()).toEqual([IPC.SERVICE_HEALTH_GET, IPC.SERVICE_RESTART, IPC.HELPER_HEALTH_GET, IPC.APP_USAGE_GET, IPC.MACHINE_USAGE_GET].sort())
  })

  it('this computer\'s row carries its logical processors, which main counts', async () => {
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, undefined, usageSource().source)
    const snap = await registered().get(IPC.HELPER_HEALTH_GET)!({}, false, false) as HelperHealthSnapshot
    expect(snap.machines[0]).toMatchObject({ id: HELPER_HEALTH_THIS_COMPUTER, cpus: cpus().length })
  })

  it('the app usage channel answers its reader, once per call; a read that throws answers every figure null', async () => {
    const u = usageSource()
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, helpersSource().source, u.source)
    const call = registered().get(IPC.APP_USAGE_GET)!
    await expect(call({})).resolves.toBe(APP)
    expect(u.app).toHaveBeenCalledTimes(1)
    u.app.mockRejectedValueOnce(new Error('no metrics'))
    const none = await call({}) as AppUsage
    expect([none.main, none.window, none.gpu]).toEqual([{ cpu: null, mem: null }, { cpu: null, mem: null }, { cpu: null, mem: null }])
    expect(none.started).toBeNull()
  })

  it('the machine usage channel takes only a string key of 1 to USAGE_MACHINE_KEY_MAX characters; any other answers empty and reads nothing', async () => {
    const u = usageSource()
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, helpersSource().source, u.source)
    const call = registered().get(IPC.MACHINE_USAGE_GET)!
    await expect(call({}, 'this-computer')).resolves.toMatchObject({ machine: 'this-computer' })
    await call({}, 'x'.repeat(USAGE_MACHINE_KEY_MAX))
    for (const bad of ['', 'x'.repeat(USAGE_MACHINE_KEY_MAX + 1), 7, null, undefined, { machine: 'a' }, ['a']]) {
      await expect(call({}, bad)).resolves.toMatchObject({ machine: '', sessions: [], helper: { cpu: null, mem: null } })
    }
    expect(u.machine.mock.calls.map((c) => c[0])).toEqual(['this-computer', 'x'.repeat(USAGE_MACHINE_KEY_MAX)])
  })

  it('the preload exposes exactly the two usage functions, each one invoke, the key cut to its longest', () => {
    const preload = readFileSync(resolve(__dirname, '../../../src/preload/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect(preload).toContain("    appUsage: (): Promise<import('../shared/service-health').AppUsage> =>\n      ipcRenderer.invoke(IPC.APP_USAGE_GET),")
    expect(preload).toContain("    machineUsage: (machine: string): Promise<import('../shared/service-health').MachineUsage> =>\n      ipcRenderer.invoke(IPC.MACHINE_USAGE_GET, typeof machine === 'string' ? machine.slice(0, USAGE_MACHINE_KEY_MAX) : ''),")
    expect(preload.match(/IPC\.(APP|MACHINE)_USAGE_GET/g)).toEqual(['IPC.APP_USAGE_GET', 'IPC.MACHINE_USAGE_GET'])
    expect(IPC.APP_USAGE_GET).toBe('serviceHealth:appUsage')
    expect(IPC.MACHINE_USAGE_GET).toBe('serviceHealth:machineUsage')
  })

  it("the app's reader is made with the main process's own start time (Up and Started)", async () => {
    vi.useFakeTimers()
    const had = (process as { getCreationTime?: () => number | null }).getCreationTime
    ;(process as { getCreationTime?: () => number | null }).getCreationTime = () => 1_700_000_000_000.4
    ;(app as unknown as { getAppMetrics: () => unknown[] }).getAppMetrics = () => []
    try {
      registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, helpersSource().source)
      const call = registered().get(IPC.APP_USAGE_GET)!
      const read = call({}) as Promise<AppUsage>
      await vi.advanceTimersByTimeAsync(1_000)
      expect((await read).started).toBe(1_700_000_000_000)
    } finally {
      vi.useRealTimers()
      ;(process as { getCreationTime?: () => number | null }).getCreationTime = had
      delete (app as unknown as { getAppMetrics?: unknown }).getAppMetrics
    }
  })

  it("the helpers channel answers the collector's read: watching only for a true, anything else reads as closed", async () => {
    const h = helpersSource()
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, h.source)
    const call = registered().get(IPC.HELPER_HEALTH_GET)!
    await expect(call({}, true)).resolves.toBe(HELPERS)
    await call({}, 'true')
    await call({}, 1)
    await call({})
    await call({}, { watching: true })
    expect(h.read.mock.calls.map((c) => c[0])).toEqual([true, false, false, false, false])
  })

  it('the helpers channel waits for the asks unless its second argument is exactly false (the held figures, at once)', async () => {
    const h = helpersSource()
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, h.source)
    const call = registered().get(IPC.HELPER_HEALTH_GET)!
    await call({}, true, false)
    await call({}, true, true)
    await call({}, true)
    await call({}, true, 'false')
    await call({}, true, 0)
    await call({}, true, null)
    expect(h.read.mock.calls.map((c) => c[1])).toEqual([false, true, true, true, true, true])
  })

  it('GET answers with the registry snapshot, read at the time of the call', async () => {
    const snapshot = vi.fn(() => SNAP)
    registerServiceHealthHandlers({ snapshot, restart: () => ({ ok: true }) }, helpersSource().source)
    expect(snapshot).not.toHaveBeenCalled()
    await expect(registered().get(IPC.SERVICE_HEALTH_GET)!({})).resolves.toBe(SNAP)
    expect(snapshot).toHaveBeenCalledTimes(1)
  })

  it('RESTART hands the service id to the registry and returns its answer', async () => {
    const restart = vi.fn((id: string) => ({ ok: id === 'logging', reason: `asked ${id}` }))
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart }, helpersSource().source)
    const call = registered().get(IPC.SERVICE_RESTART)!
    await expect(call({}, 'logging')).resolves.toEqual({ ok: true, reason: 'asked logging' })
    await expect(call({}, 'nope')).resolves.toEqual({ ok: false, reason: 'asked nope' })
    expect(restart.mock.calls).toEqual([['logging'], ['nope']])
  })
})

describe('a reading of the app that fails', () => {
  it('is said once when it begins, and again after one that reads', async () => {
    vi.mocked(logWarn).mockClear()
    const u = usageSource()
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, helpersSource().source, u.source)
    const call = registered().get(IPC.APP_USAGE_GET)!
    const fail = async () => { u.app.mockRejectedValueOnce(new Error('no metrics')); await call({}) }
    await fail()
    await fail()
    expect(logWarn).toHaveBeenCalledTimes(1)
    await call({})
    await fail()
    expect(logWarn).toHaveBeenCalledTimes(2)
  })
})
