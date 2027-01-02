/**
 * 2.1.3-beta.42 (#847): the mode of a Codex tab on another machine. The
 * helper (0.5.0) posts what the session's record says it may do (`rights`,
 * helper/src/codex_status.rs); the app takes the words of its closed lists
 * alone, makes them the tab's `rights` (session-signals/helper-status.ts) and
 * tells the screen's door, which reads the turn's Plan mode from them. A
 * payload cannot set them, or the CLI's version, any other way. Red on
 * ce273439d (the keep list drops `rights`, and `cliVersion` passes the shape
 * filter).
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'

const h = vi.hoisted(() => ({
  dir: (() => {
    const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path')
    return fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-codex-rights-')) as string
  })(),
}))

vi.mock('electron', () => ({ BrowserWindow: class {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.dir, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: Record<string, unknown>) => d }))
vi.mock('../../../src/main/background-context', () => ({ isBackgroundContext: () => false }))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
vi.mock('../../../src/main/providers/core', async (original) => {
  const provider = { deliverStatusline: () => {}, healGlobalStatusline: () => {} }
  return { ...(await original<Record<string, unknown>>()), getProvider: () => provider, tryGetProvider: () => provider }
})
vi.mock('../../../src/main/sessions/session-directory', async (original) => ({ ...(await original<Record<string, unknown>>()), launchProviderOf: () => 'codex' }))
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {}, logError: () => {} }))

const { dispatchHelperStatus, noteHelperRunFacts } = await import('../../../src/main/session-signals/helper-status')
const { codexRemoteLaunch } = await import('../../../src/main/providers/codex/remote-launch')
const { startStatuslineWatcher } = await import('../../../src/main/session-signals/status-file')
const { sanitiseStatusPayload } = await import('../../../src/main/session-signals/status-post')
const { codexRemoteStatusLine, CODEX_REMOTE_STATUS_KEEP } = await import('../../../src/main/providers/codex/remote-status')
const { keepFields } = await import('../../../src/main/remote-helper/session-files')

let sent: Array<Record<string, unknown>> = []
const fakeWin = { isDestroyed: () => false, webContents: { send: (_ch: string, payload: Record<string, unknown>) => { sent.push(payload) } } }
let stopWatcher: (() => void) | null = null

beforeEach(() => { sent = []; stopWatcher = startStatuslineWatcher(() => fakeWin as never) })
afterEach(() => { stopWatcher?.(); stopWatcher = null })
afterAll(() => { try { require('node:fs').rmSync(h.dir, { recursive: true, force: true }) } catch { /* best effort */ } })

const full = { sandbox: 'none', asks: 'never', reviewer: 'user' }
const plan = { sandbox: 'read-only', asks: 'on-request', reviewer: 'assistant', wider: true, plan: true }
const line = (rights: unknown) => codexRemoteStatusLine(keepFields({ model: 'gpt-5.5', rights }, CODEX_REMOTE_STATUS_KEEP), 0)!

describe('what a machine says a Codex session may do (#847)', () => {
  it('the words of the closed lists alone become the rights: a set with any other word is none', () => {
    expect(line({ turn: plan, conv: full }).machineRights).toEqual({ turn: plan, conv: full })
    expect(line({ conv: { ...full, extra: '/home/dev/x' } }).machineRights).toEqual({ conv: full })
    expect(line({ turn: { ...full, sandbox: 'everything' }, conv: full }).machineRights).toEqual({ conv: full })
    for (const bad of [{ turn: { ...full, asks: 7 } }, { conv: { sandbox: 'none' } }, 'full', null, {}]) expect(line(bad).machineRights, JSON.stringify(bad)).toBeUndefined()
    expect(line({ conv: { ...full, wider: 'yes', plan: 1 } }).machineRights).toEqual({ conv: full })
  })

  it("they reach the strip as the tab's rights", () => {
    dispatchHelperStatus('tab-remote', line({ turn: plan, conv: full }) as Record<string, unknown>)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ sessionId: 'tab-remote', rights: { turn: plan, conv: full } })
    expect(sent[0].machineRights).toBeUndefined()
  })

  it('a status that says nothing of them leaves them as they were', () => {
    dispatchHelperStatus('tab-remote', line(undefined) as Record<string, unknown>)
    expect(sent[0].rights).toBeUndefined()
  })

  // The version is the one the machine's last Check read, told at a launch;
  // a session kept there and joined says its mode itself.
  it("a launch there tells the tab the machine's version; a kept session joined, that its mode is not known until it says", () => {
    const m = { home: '/home/dev', user: 'dev', claudePath: null, codex: { path: '/usr/bin/codex', version: '0.179.0' } }
    noteHelperRunFacts('tab-remote', codexRemoteLaunch.runFacts!(m, 'launch'))
    noteHelperRunFacts('tab-remote', codexRemoteLaunch.runFacts!({ ...m, codex: { path: '/usr/bin/codex', version: null } }, 'launch'))
    noteHelperRunFacts('tab-remote', codexRemoteLaunch.runFacts!(m, 'attach'))
    expect(sent).toEqual([
      { sessionId: 'tab-remote', cliVersion: '0.179.0' },
      { sessionId: 'tab-remote', cliVersion: null },
      { sessionId: 'tab-remote', rights: { unknown: true } },
    ])
  })

  it("no payload sets a tab's rights or the CLI's version by its own name", () => {
    expect(sanitiseStatusPayload({ sessionId: 't', rights: { conv: full }, cliVersion: '9.9.9', model: 'x' })).toEqual({ sessionId: 't', model: 'x' })
    dispatchHelperStatus('tab-remote', { rights: { conv: full }, cliVersion: '9.9.9' } as Record<string, unknown>)
    expect(sent).toEqual([{ sessionId: 'tab-remote' }])
  })
})

// 2.1.3-beta.44: the word that a session is on a setup token is main's own: a status from the other machine never gives it.
it('a status from another machine never says a session is on a setup token', () => {
  expect(sanitiseStatusPayload({ sessionId: 't', remoteTokenSignIn: true, model: 'x' })).toEqual({ sessionId: 't', model: 'x' })
})
