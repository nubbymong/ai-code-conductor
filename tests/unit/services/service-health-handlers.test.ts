// The diagnostics IPC is answered by the one service registry. What the
// registry puts in a snapshot, and where it sends a restart, is covered in
// service-registry.test.ts; here only that the two channels hand over to it.
// 2.1.3-beta.32 (lane L17 step L17.2, planning #552): and the third, the
// helpers' reports, hands over to the collector (helper-health.test.ts).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipcMain } from 'electron'
import { registerServiceHealthHandlers } from '../../../src/main/ipc/service-health-handlers'
import { IPC } from '../../../src/shared/ipc-channels'
import type { DiagnosticsSnapshot, HelperHealthSnapshot } from '../../../src/shared/service-health'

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

beforeEach(() => { handle.mockClear() })

describe('service-health-handlers', () => {
  it('registers the GET, RESTART and helpers channels, and nothing else', () => {
    registerServiceHealthHandlers({ snapshot: () => SNAP, restart: () => ({ ok: true }) }, helpersSource().source)
    expect([...registered().keys()].sort()).toEqual([IPC.SERVICE_HEALTH_GET, IPC.SERVICE_RESTART, IPC.HELPER_HEALTH_GET].sort())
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
