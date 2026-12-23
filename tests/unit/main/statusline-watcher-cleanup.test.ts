// tests/unit/main/statusline-watcher-cleanup.test.ts (the status file's cleanup and sweep, session-signals/status-file.ts)
// R-009 minor: per-session status files must be reapable (cleanupStatusFile) and
// the watcher must sweep stale status files at boot so the 5s poll fan-out can't
// grow unbounded for the life of the install.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// status-file.ts imports electron + several main-process modules at load.
// None are exercised by cleanupStatusFile / sweepStaleStatusFiles, so stub the
// heavy ones so the module resolves in a unit context.
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: unknown) => d }))
vi.mock('../../../src/main/providers/claude/telemetry', () => ({ notifyClaudeTelemetry: () => {} }))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))

let tmp: string
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => tmp,
}))

import { cleanupStatusFile, showKeptStatus, startStatuslineWatcher, sweepStaleStatusFiles } from '../../../src/main/session-signals/status-file'

function statusDir(): string { return path.join(tmp, 'status') }
function writeStatus(sessionId: string, ageMs: number): string {
  fs.mkdirSync(statusDir(), { recursive: true })
  const f = path.join(statusDir(), `${sessionId}.json`)
  fs.writeFileSync(f, JSON.stringify({ sessionId }))
  const t = (Date.now() - ageMs) / 1000
  fs.utimesSync(f, t, t)
  return f
}

// getStatusDir() caches the status dir on first call (module-level), so the whole
// file must share one `tmp`; reset only the status dir contents between tests.
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slw-')) })
beforeEach(() => { fs.rmSync(statusDir(), { recursive: true, force: true }); fs.mkdirSync(statusDir(), { recursive: true }) })
afterAll(() => { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ } })

describe('cleanupStatusFile', () => {
  it('removes the per-session status file', () => {
    const f = writeStatus('sess-a', 0)
    expect(fs.existsSync(f)).toBe(true)
    cleanupStatusFile('sess-a')
    expect(fs.existsSync(f)).toBe(false)
  })
  it('is a no-op when the file is absent', () => {
    expect(() => cleanupStatusFile('does-not-exist')).not.toThrow()
  })
})

describe('sweepStaleStatusFiles (boot-time reaper)', () => {
  it('deletes status files older than the cutoff but keeps fresh ones', () => {
    const old = writeStatus('old', 1000 * 60 * 60 * 24 * 10) // 10 days
    const fresh = writeStatus('fresh', 1000 * 60) // 1 minute
    const removed = sweepStaleStatusFiles(1000 * 60 * 60 * 24 * 3) // 3 day cutoff
    expect(fs.existsSync(old)).toBe(false)
    expect(fs.existsSync(fresh)).toBe(true)
    expect(removed).toBe(1)
  })
  it('does not throw when the status dir is missing', () => {
    fs.rmSync(statusDir(), { recursive: true, force: true })
    expect(() => sweepStaleStatusFiles(1)).not.toThrow()
  })
})

// #877: the take-over reads the file once. What the CLI writes while it does is a newer status, not part of what was read.
describe('a take-over reading its status file', () => {
  it('leaves a status the CLI writes meanwhile, and nothing else of its own', async () => {
    const file = path.join(statusDir(), 'kept-two.json')
    fs.writeFileSync(file, JSON.stringify({ sessionId: 'kept-two', contextUsedPercent: 5, forTakeOver: true }))
    const sent: Array<Record<string, unknown>> = []
    const win = { isDestroyed: () => false, webContents: { send: (_channel: string, data: Record<string, unknown>) => { sent.push(data) } } }
    const read = fs.promises.readFile.bind(fs.promises) as (...a: unknown[]) => Promise<string>
    const spy = vi.spyOn(fs.promises, 'readFile').mockImplementationOnce((async (...a: unknown[]) => {
      const text = await read(...a)
      fs.writeFileSync(file, JSON.stringify({ sessionId: 'kept-two', contextUsedPercent: 9 }))
      return text
    }) as never)
    try {
      await showKeptStatus('kept-two', win as never, () => true)
    } finally {
      spy.mockRestore()
    }
    expect(sent).toMatchObject([{ sessionId: 'kept-two', contextUsedPercent: 5 }])
    expect(fs.readdirSync(statusDir())).toEqual(['kept-two.json'])
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ contextUsedPercent: 9 })
  })
})

// #877: the file the app writes as an update lets go of a session is for that session's take-over alone.
describe('the watcher and a file written for a take-over', () => {
  it('delivers nothing from it, and delivers what the CLI writes over it', async () => {
    const sent: Array<Record<string, unknown>> = []
    const win = { isDestroyed: () => false, webContents: { send: (_channel: string, data: Record<string, unknown>) => { sent.push(data) } } }
    const stop = startStatuslineWatcher(() => win as never)
    try {
      const file = path.join(statusDir(), 'kept-one.json')
      fs.writeFileSync(file, JSON.stringify({ sessionId: 'kept-one', contextUsedPercent: 5, forTakeOver: true }))
      await new Promise((r) => setTimeout(r, 400))
      expect(sent).toHaveLength(0)
      fs.writeFileSync(file, JSON.stringify({ sessionId: 'kept-one', contextUsedPercent: 6 }))
      await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 8000 })
      expect(sent[0]).toMatchObject({ sessionId: 'kept-one', contextUsedPercent: 6 })
      expect(sent[0]).not.toHaveProperty('forTakeOver')
    } finally {
      stop()
    }
  }, 15_000)
})
