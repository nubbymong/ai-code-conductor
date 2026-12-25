/**
 * 2.1.3-beta.36 (lane SVS; Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): each assistant's record on Sentinel's state.
 *
 *  - A state file written before the record existed loads, and every
 *    assistant reads "not checked yet" (no record).
 *  - A stored record keeps only its own fields, each in its own shape; it is
 *    never running after a load.
 *  - The end of a run stops every record's running.
 *  - Unmute ('open') returns a muted finding to the count and does nothing
 *    to any other; the handler refuses any other word.
 *  - A Re-run asked for one assistant checks that one alone; anything that
 *    is not an assistant runs nothing.
 *
 * The REAL state and handlers; Electron is faked. The only folder made is
 * this suite's own temp folder.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { SENTINEL_PROVIDERS } from '../../../src/shared/sentinel-types'

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...a: unknown[]) => unknown>() }))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { ipc.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  app: { getPath: () => os.tmpdir() },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
const reruns = vi.hoisted(() => ({ calls: [] as unknown[][] }))
vi.mock('../../../src/main/sentinel/index', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/sentinel/index')>()),
  sentinelRerun: async (...a: unknown[]) => { reruns.calls.push(a) },
}))

const [CC, OTHER] = SENTINEL_PROVIDERS
const PREFIX = 'ccc-sentinel-harness-record-'
let dir = ''

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
  ipc.handlers.clear()
  reruns.calls = []
})
afterEach(() => {
  // TEST CLEANUP GUARD: only this suite's own folder, by its prefix and parent.
  if (path.basename(dir).startsWith(PREFIX) && path.dirname(dir) === os.tmpdir()) fs.rmSync(dir, { recursive: true, force: true })
})

const stateFile = () => path.join(dir, 'sentinel', 'sentinel-state.json')
async function stateFrom(seed: Record<string, unknown> | null) {
  if (seed) {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify(seed))
  }
  const { SentinelState } = await import('../../../src/main/sentinel/sentinel-state')
  return new SentinelState(dir)
}
const OLDER = { lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [] }

describe('a state file written before the record existed', () => {
  it('loads; every assistant has no record, and the snapshot has no records field', async () => {
    const st = await stateFrom(OLDER)
    for (const h of SENTINEL_PROVIDERS) expect(st.harness(h), h).toBeNull()
    expect('harnesses' in st.snapshot()).toBe(false)
    expect(st.snapshot().lastSeenCcVersion).toBe('2.1.300')
  })
})

describe('a stored record keeps only its own fields', () => {
  it('each field in its own shape; anything else is none; never running after a load', async () => {
    const st = await stateFrom({
      ...OLDER,
      harnesses: {
        [CC]: {
          installed: '2.1.300', tested: '2.1.300', versionState: 'in range', modelsFound: 4, modelsKnown: 4,
          checkedAt: 1_700_000_000_000, running: true, failed: 'limit', account: { id: 'profile-a', auto: true },
          token: 'NOT-KEPT', home: 'C:/somewhere',
        },
        [OTHER]: { installed: 42, versionState: 'sideways', modelsFound: -1, failed: 'exploded', account: { id: 'x'.repeat(129), auto: 'yes' } },
        elsewhere: { installed: '1.0.0' },
      },
    })
    expect(st.harness(CC)).toEqual({
      installed: '2.1.300', tested: '2.1.300', versionState: 'in range', modelsFound: 4, modelsKnown: 4,
      checkedAt: 1_700_000_000_000, running: false, failed: 'limit', account: { id: 'profile-a', auto: true },
    })
    expect(st.harness(OTHER)).toEqual({
      installed: null, tested: null, versionState: null, modelsFound: null, modelsKnown: null,
      checkedAt: null, running: false, failed: null, account: null,
    })
    expect(Object.keys(st.snapshot().harnesses ?? {}).sort()).toEqual([...SENTINEL_PROVIDERS].sort())
    // Nothing the record does not name reaches the state push.
    expect(JSON.stringify(st.snapshot())).not.toMatch(/NOT-KEPT|somewhere/)
  })

  // #844: a record says its model list could not be read only as `true`.
  it('keeps that the model list could not be read, and only as true', async () => {
    const st = await stateFrom({ ...OLDER, harnesses: { [CC]: { modelsUnread: true }, [OTHER]: { modelsUnread: 'yes' } } })
    expect(st.harness(CC)!.modelsUnread).toBe(true)
    expect('modelsUnread' in st.harness(OTHER)!).toBe(false)
  })

  it('a record that is not an object is no record', async () => {
    const st = await stateFrom({ ...OLDER, harnesses: { [CC]: 'checked', [OTHER]: [1, 2] } })
    expect(st.harness(CC)).toBeNull()
    expect(st.harness(OTHER)).toBeNull()
  })
})

describe('setting a record', () => {
  it('merges with what it held, persists, and leaves the other assistant as it was', async () => {
    const st = await stateFrom(OLDER)
    st.setHarness(CC, { running: true })
    st.setHarness(CC, { installed: '2.1.301', checkedAt: 5, running: false })
    expect(st.harness(CC)).toMatchObject({ installed: '2.1.301', checkedAt: 5, running: false, failed: null })
    expect(st.harness(OTHER)).toBeNull()
    const again = await stateFrom(null)
    expect(again.harness(CC)).toMatchObject({ installed: '2.1.301', checkedAt: 5 })
  })

  it('the end of a run stops every record running', async () => {
    const st = await stateFrom(OLDER)
    st.setAnalyzing(true, null, CC)
    st.setHarness(CC, { running: true })
    st.setHarness(OTHER, { running: true })
    st.setAnalyzing(false)
    for (const h of SENTINEL_PROVIDERS) expect(st.harness(h)?.running, h).toBe(false)
  })
})

describe('Unmute and a Re-run of one assistant, through the real handlers', () => {
  async function wired() {
    const { _initRegistryForTest } = await import('../../../src/main/model-registry-service')
    _initRegistryForTest(dir)
    const mod = await import('../../../src/main/sentinel/index')
    const st = mod.initSentinel(dir)
    const { IPC } = await import('../../../src/shared/ipc-channels')
    const { registerSentinelHandlers } = await import('../../../src/main/ipc/sentinel-handlers')
    registerSentinelHandlers(true)
    const call = (ch: string, ...a: unknown[]) => ipc.handlers.get(ch)!({}, ...a)
    return { st, IPC, call }
  }
  const finding = (id: string, status: 'open' | 'muted' | 'dismissed') => ({ id, kind: 'compat' as const, severity: 'warn' as const, title: 'T', evidence: 'e', status, createdAt: 1 })

  it("'open' returns a muted finding to open; a dismissed one stays dismissed; any other word is refused", async () => {
    const { st, IPC, call } = await wired()
    st.upsertFinding(finding('f:muted', 'muted'))
    st.upsertFinding(finding('f:gone', 'dismissed'))
    st.upsertFinding(finding('f:live', 'open'))
    await call(IPC.SENTINEL_SET_STATUS, 'f:muted', 'open')
    await call(IPC.SENTINEL_SET_STATUS, 'f:gone', 'open')
    await call(IPC.SENTINEL_SET_STATUS, 'f:live', 'applied')
    const by = (id: string) => st.snapshot().findings.find((f) => f.id === id)?.status
    expect(by('f:muted')).toBe('open')
    expect(by('f:gone')).toBe('dismissed')
    expect(by('f:live')).toBe('open')
    await call(IPC.SENTINEL_SET_STATUS, 'f:live', 'muted')
    expect(by('f:live')).toBe('muted')
  })

  it('a Re-run of one assistant asks for that one; none named, every one; anything else runs nothing', async () => {
    const { IPC, call } = await wired()
    await call(IPC.SENTINEL_RERUN)
    await call(IPC.SENTINEL_RERUN, OTHER)
    await call(IPC.SENTINEL_RERUN, 'elsewhere')
    await call(IPC.SENTINEL_RERUN, { toString: () => CC })
    await call(IPC.SENTINEL_RERUN, 'constructor')
    expect(reruns.calls).toEqual([[], [OTHER]])
  })
})
