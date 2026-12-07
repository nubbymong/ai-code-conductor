// 2.1.3-beta.31, lane L1 (nubbymong/aicc_planning#534; plan section 3.1):
// This computer's held agent session names its account from the app's own
// record of the sessions it started (session-accounts.ts) when the saved
// tabs do not name one (manager.ts toHeld), so a held session whose tab
// names no account, or has closed, still says which account it runs on. A
// report the app runs on its own is never given one.
//
// Host-safe: the helper and its holders are the in-memory fakes of
// session-helper-fake-holder.ts; files go only to a temp folder of the
// test's own; no terminal is started (node-pty is stood in for).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))
// The settings writer's secure write as a plain write: no folder's
// permissions are changed.
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const fs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    mkdirSecure: (d: string) => { fs.mkdirSync(d, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (f: string, data: string) => { fs.writeFileSync(f, data) },
  }
})
vi.mock('../../../src/main/conductor-mcp-server', () => ({}))

import { SessionHelperManager, setSessionHelper, spawnAgentPty } from '../../../src/main/session-helper/manager'
import { heldAgentSessionId } from '../../../src/main/session-helper/protocol'
import { initSessionAccounts, noteSavedSessions, _resetSessionAccountsForTest } from '../../../src/main/session-accounts'
import { FakeHelper } from './session-helper-fake-holder'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

const [FIRST] = PROVIDER_IDS
const TAB = 'abcdef0123456789abcdef92'
const WORK = 'profile-work2'
const PRIMARY = 'profile-primary1'
const CWD = 'C:\\Users\\someone\\project'
const SHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const AGENT_ENV = { Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\someone\\.claude-profiles\\work', CLAUDE_MULTI_SESSION_ID: TAB, COLORFGBG: '15;0' }
const agentOpts = () => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { ...AGENT_ENV }, useConpty: true })

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}
function fakeDirect(): IPty {
  return { pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} } as unknown as IPty
}

let dir = ''
let bundled = ''
let root = ''
let helper: FakeHelper
const managers: SessionHelperManager[] = []
const starts: Promise<unknown>[] = []

function makeManager(): SessionHelperManager {
  const m = new SessionHelperManager({
    platform: 'win32', root, bundled,
    exec: async (file, args) => helper.exec(file, args),
    openStream: async (endpoint) => helper.openStream(endpoint),
    spawnDirect: (file, args, o) => ptySpawn(file, args, o), newTabId: () => 'newtab0123456789abcdef01', conptySource: () => null,
  })
  managers.push(m)
  return m
}
async function startedWithAgents(m: SessionHelperManager): Promise<SessionHelperManager> {
  const p = m.start({ atStartup: true, plain: false, agents: true })
  starts.push(p)
  await p
  await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
  return m
}

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => fakeDirect())
  dir = mkdtempSync(join(tmpdir(), 'aicc-helper-record-'))
  mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
  bundled = join(dir, 'install', 'helper', 'aicc-helper.exe')
  writeFileSync(bundled, 'MZ the installed helper')
  root = join(dir, 'user', 'helper')
  helper = new FakeHelper()
  initSessionAccounts({ file: () => join(dir, 'CONFIG', 'session-accounts.json'), primaryProfileId: () => PRIMARY, profileProviderId: () => FIRST })
})

afterEach(async () => {
  _resetSessionAccountsForTest()
  const quits = managers.splice(0).map((m) => { try { return m.shutdown() } catch { return null } })
  setSessionHelper(null)
  for (const h of helper.holders.values()) h.dropAll()
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.allSettled([...quits, ...starts.splice(0)]),
    new Promise<void>((r) => { timer = setTimeout(r, 3000) }),
  ]).finally(() => clearTimeout(timer))
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
})

describe("a held agent session's account, from the app's record", () => {
  async function heldClaudeTab(): Promise<{ m: SessionHelperManager; sid: string }> {
    const m = await startedWithAgents(makeManager())
    setSessionHelper(m)
    spawnAgentPty({ sessionId: TAB, kind: FIRST }, SHELL, [], agentOpts())
    const sid = heldAgentSessionId(TAB, FIRST)
    await until(() => !!helper.holders.get(sid)?.attached, 'attached')
    return { m, sid }
  }

  it('a tab whose save names no account: the account the record has for it (a Claude Code tab on This computer runs on the primary)', async () => {
    const { m, sid } = await heldClaudeTab()
    const save = { sessions: [{ id: TAB, label: 'Claude', sessionType: 'local', provider: FIRST }] }
    noteSavedSessions(save)
    m.noteSavedTabs(save.sessions)
    const held = (await m.status()).sessions.find((s) => s.id === sid)
    expect(held).toMatchObject({ kind: FIRST, tabId: TAB, accountId: PRIMARY })
  })

  it("a tab whose save names one: that one, not the record's", async () => {
    const { m, sid } = await heldClaudeTab()
    noteSavedSessions({ sessions: [{ id: TAB, label: 'Claude', sessionType: 'local', provider: FIRST }] })
    m.noteSavedTabs([{ id: TAB, label: 'Claude', profileId: WORK }])
    expect((await m.status()).sessions.find((s) => s.id === sid)).toMatchObject({ accountId: WORK })
  })

  it('its tab closed: the record still names its account', async () => {
    const { m, sid } = await heldClaudeTab()
    noteSavedSessions({ sessions: [{ id: TAB, label: 'Claude', sessionType: 'local', provider: FIRST, profileId: WORK }] })
    noteSavedSessions({ sessions: [] })
    m.noteSavedTabs([])
    expect((await m.status()).sessions.find((s) => s.id === sid)).toMatchObject({ accountId: WORK })
  })

  it('a session the record does not hold names none', async () => {
    const { m, sid } = await heldClaudeTab()
    m.noteSavedTabs([{ id: TAB, label: 'Claude' }])
    expect((await m.status()).sessions.find((s) => s.id === sid)).not.toHaveProperty('accountId')
  })
})
