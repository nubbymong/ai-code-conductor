/**
 * 2.1.3-beta.38 (lane PICKM38; ADR-053, review fix): a start made while the
 * session helper kept a session for the tab may have taken that session over
 * instead of launching a CLI, so the CLI it runs is not the one this start
 * resolved. Main's answer says so (`keptAtStart`, one boolean in the existing
 * object), for the window to record no CLI version for the run: its Model
 * and Effort then answer the picker until the next start that launches one.
 *
 * Driven through the real pty:spawn handler on a fake ipcMain, with the
 * helper's own question (kept-launches.ts keptForItsTab) answered by a stub
 * and pty-manager, the configs file and the keychain mocked.
 *
 * Mutations to prove this can fail: the claim not read before the spawn (the
 * answer never says it); the claim read after the spawn (the take-over has
 * cleared it by then); the answer carrying it on a start that started nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
const spawnPty = vi.fn()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  endSshRemoteDetailed: vi.fn(), probeTmuxLive: vi.fn(),
  isSessionLiveOrStarting: () => false,
  isSessionWritable: () => false,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => [] }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ remoteLaunchRefusal: () => null }) }))

const { registerPtyHandlers, withKeptAtStart } = await import('../../../src/main/ipc/pty-handlers')
const { setKeptTabSignals } = await import('../../../src/main/sessions/kept-launches')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!

const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
let kept = new Set<string>()
/** The tabs a held plain terminal waits for. */
let held = new Set<string>()
const signals = () => setKeptTabSignals({ restored: vi.fn(), shown: vi.fn(), closed: vi.fn(), waits: (id) => kept.has(id), holdsTerminal: (id) => held.has(id) })

beforeEach(() => {
  spawnPty.mockReset()
  kept = new Set()
  held = new Set()
  signals()
})
afterEach(() => { setKeptTabSignals(null) })

describe('withKeptAtStart: only an answer that started something carries it', () => {
  it('nothing kept: the answer as it is', () => {
    expect(withKeptAtStart(undefined, false)).toBeUndefined()
    const a = { started: true as const, launched: { x: 1 } }
    expect(withKeptAtStart(a, false)).toBe(a)
  })
  it('a start with no answer of its own: started, and kept', () => {
    expect(withKeptAtStart(undefined, true)).toEqual({ started: true, keptAtStart: true })
  })
  it('a start with an answer: the flag beside what it says', () => {
    expect(withKeptAtStart({ started: true as const, carry: { code: 'c' } }, true)).toEqual({ started: true, carry: { code: 'c' }, keptAtStart: true })
  })
  it('an answer that started nothing keeps its own refusal, and no flag', () => {
    const refused = { started: false as const, refused: { code: 'already-running' } }
    expect(withKeptAtStart(refused, true)).toBe(refused)
  })
})

describe('pty:spawn says when a session the helper kept was waiting for the tab', () => {
  it('a kept session waits for the tab at the start: the answer says so, and the spawn ran', async () => {
    kept.add(SID)
    const result = await spawn({}, SID, { cwd: 'C:/w' })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ started: true, keptAtStart: true })
  })
  it('read before the spawn: a take-over that clears the helper\'s wait during the spawn is still said', async () => {
    kept.add(SID)
    spawnPty.mockImplementation(() => { kept.delete(SID) })
    const result = await spawn({}, SID, { cwd: 'C:/w' })
    expect(result).toEqual({ started: true, keptAtStart: true })
  })
  it('no session kept for the tab: nothing said', async () => {
    const result = await spawn({}, SID, { cwd: 'C:/w' })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(result).toBeUndefined()
  })
  it('another tab\'s kept session is not this tab\'s', async () => {
    kept.add('ffffffffffffffffffffffff')
    expect(await spawn({}, SID, { cwd: 'C:/w' })).toBeUndefined()
  })
  // #877: a plain terminal the helper holds is taken over by the same start, and its tab waits for its own screen as any kept one does.
  it('a held plain terminal waits for the Terminal only tab: the answer says so', async () => {
    held.add(SID)
    const result = await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, plainTerminal: true })
    expect(result).toEqual({ started: true, keptAtStart: true })
  })
  it('none held for it: nothing said', async () => {
    expect(await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, plainTerminal: true })).toBeUndefined()
  })
  it('a held terminal is no agent tab\'s: a start that is not a plain terminal says nothing', async () => {
    held.add(SID)
    expect(await spawn({}, SID, { cwd: 'C:/w' })).toBeUndefined()
  })
  it('the helper not answering (no signals): nothing said, the start goes on', async () => {
    setKeptTabSignals(null)
    expect(await spawn({}, SID, { cwd: 'C:/w' })).toBeUndefined()
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })
})
