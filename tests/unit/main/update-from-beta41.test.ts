/**
 * #871: what beta.41 left on a machine, read by this build. The fixtures
 * (tests/fixtures/update-from-beta41/) are beta.41's own shapes, from its code
 * at the tag: a kept record of a Codex session in both of its shapes (its hooks
 * through its holder, as a launch of beta.41 sends them, and through a hook file,
 * as a session an earlier version started keeps them) and of a Claude Code
 * session, the hook file of a Codex launch (its token left out) and three status payloads of
 * helper 0.4.0. The saved tabs file is read by
 * tests/unit/renderer/update-from-beta41-saved-tabs.test.ts, and the words a
 * holder that takes no picture gets are held by
 * tests/unit/remote-helper/mac-paste-tab.test.ts and linux-picture-tab.test.ts.
 *
 * PURE: the real manager against the fake helper, in memory; no program is
 * started.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { IPty } from 'node-pty'

const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))

import { SessionHelperManager, keptHookFoldersIn, keptSessionIdsIn, setSessionHelper, spawnAgentPty, type HelperHookDeps, type HelperToolDeps } from '../../../src/main/session-helper/manager'
import { setKeptLaunchBindings, takeKeptSession } from '../../../src/main/sessions/kept-launches'
import { heldAgentSessionId } from '../../../src/main/session-helper/protocol'
import { keepFields } from '../../../src/main/remote-helper/session-files'
import { claudeRemoteStatusLine, CLAUDE_STATUS_KEEP } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteStatusLine, CODEX_REMOTE_STATUS_KEEP } from '../../../src/main/providers/codex/remote-status'
import { prepareCodexHookFolders, __resetCodexHookFoldersForTests, CODEX_HOOK_ROOT_NAME } from '../../../src/main/providers/codex/hooks'
import { rewriteKeptCodexHookFile } from '../../../src/main/providers/codex/kept-hooks'
import { FakeHelper } from './session-helper-fake-holder'

const FIXTURES = path.join(__dirname, '..', '..', 'fixtures', 'update-from-beta41')
const fixture = (name: string): string => fs.readFileSync(path.join(FIXTURES, name), 'utf8')
const CODEX_TAB = 'abcdef0123456789abcdee21'
const CLAUDE_TAB = 'abcdef0123456789abcdee22'
const codexSid = heldAgentSessionId(CODEX_TAB, 'codex')
const claudeSid = heldAgentSessionId(CLAUDE_TAB, 'claude')
const SHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const CWD = 'C:\\Users\\someone\\project'
const SIZE = { cols: 120, rows: 30 }
const ON_AGENTS = { atStartup: true, plain: false, agents: true }

const made: string[] = []
function tmp(prefix: string): string {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  made.push(d)
  return d
}
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

let root = ''
let bundled = ''
let helper: FakeHelper
const managers: SessionHelperManager[] = []
const starts: Array<Promise<unknown>> = []

const hooks: HelperHookDeps = { taking: () => true, useHelperHooks: () => 'switched', event: () => {}, ended: () => {} }
let served = 0
const tools: HelperToolDeps = { serve: () => { served++; return true }, serving: () => true, useRelayConfig: () => 'switched', relayLaunch: (_id, launch) => ({ args: typeof launch.args === 'string' ? launch.args : [...launch.args] }) }

function makeManager(): SessionHelperManager {
  const m = new SessionHelperManager({
    platform: 'win32', root, bundled,
    exec: (file, args) => helper.exec(file, args),
    openStream: (endpoint) => helper.openStream(endpoint),
    spawnDirect: (file, args, opts) => ptySpawn(file, args, opts),
    conptySource: () => null,
    log: () => {},
    hooks: { claude: hooks },
    tools: { claude: tools, codex: tools },
    takeOver: { claude: true, codex: true },
    savedTabs: () => new Set([CODEX_TAB, CLAUDE_TAB]),
  })
  managers.push(m)
  const start = m.start.bind(m)
  m.start = (opts) => { const p = start(opts); starts.push(p); return p }
  return m
}

beforeEach(() => {
  ptySpawn.mockReset()
  ptySpawn.mockImplementation(() => ({ pid: 1, cols: 80, rows: 24, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, write() {}, kill() {} }) as unknown as IPty)
  const dir = tmp('update-b41-helper-')
  fs.mkdirSync(path.join(dir, 'install', 'helper'), { recursive: true })
  bundled = path.join(dir, 'install', 'helper', 'aicc-helper.exe')
  fs.writeFileSync(bundled, 'MZ the installed helper')
  root = path.join(dir, 'user', 'helper')
  helper = new FakeHelper()
  setKeptLaunchBindings({ describe: () => ({ conversation: null, account: null, hookFolder: null }), remove: () => {} })
})

afterEach(async () => {
  const quits = managers.splice(0).map((m) => { try { return m.shutdown() } catch { return null } })
  setSessionHelper(null)
  setKeptLaunchBindings(null)
  __resetCodexHookFoldersForTests()
  for (const h of helper.holders.values()) h.dropAll()
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.allSettled([...quits, ...starts.splice(0)]),
    new Promise<void>((r) => { timer = setTimeout(r, 3000) }),
  ]).finally(() => clearTimeout(timer))
  // Only the folders this file made, each by its own name.
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
})

describe('beta.41\'s kept records', () => {
  it.each([
    ['kept-codex-holder.json', 'its holder', 'holder'],
    ['kept-codex.json', 'a hook file', undefined],
  ])('a Codex session (%s: hooks through %s) and a Claude Code one: each record reads, and its tab takes the running session over', async (codexRecord, _how, codexHooks) => {
    // Run 1 makes the two holders; its records are then replaced by beta.41's.
    const m1 = makeManager()
    await m1.start(ON_AGENTS)
    await until(() => m1.serviceState().state === 'ready', 'the helper to be ready')
    setSessionHelper(m1)
    const opts = { name: 'xterm-256color', cols: 120, rows: 30, cwd: CWD, env: { Path: 'C:\\Windows' }, useConpty: true }
    const claude = spawnAgentPty({ sessionId: CLAUDE_TAB, kind: 'claude' }, SHELL, [], opts)
    const codex = spawnAgentPty({ sessionId: CODEX_TAB, kind: 'codex' }, SHELL, [], opts)
    await until(() => !!helper.holders.get(claudeSid)?.attached && !!helper.holders.get(codexSid)?.attached, 'both sessions to attach')
    // Each CLI's tool calls go through its holder: what makes a session one an update keeps.
    served = 0
    for (const sid of [claudeSid, codexSid]) helper.holders.get(sid)!.openToolStream({ away: true })
    await until(() => served === 2, 'both tool streams to be served')
    const kept = (sid: string) => path.join(root, 'kept', `${sid}.json`)
    await until(() => fs.existsSync(kept(claudeSid)), 'the launch record to be in place')
    m1.noteSavedTabs([{ id: CODEX_TAB, label: 'Codex work' }, { id: CLAUDE_TAB, label: 'Claude work' }])
    expect(m1.releaseForUpdate(new Set([CODEX_TAB, CLAUDE_TAB]))).toBe(2)
    claude.kill()
    codex.kill()
    managers.splice(managers.indexOf(m1), 1)
    setSessionHelper(null)
    for (const h of helper.holders.values()) h.dropAll()
    await until(() => [...helper.holders.values()].every((h) => h.conns.size === 0), 'run 1 to let go')

    const hookFolder = path.join(tmp('update-b41-data-'), CODEX_HOOK_ROOT_NAME, 'ccc-codex-hook-XyZ789')
    fs.writeFileSync(kept(codexSid), fixture(codexRecord).replace('"__HOOK_FOLDER__"', JSON.stringify(hookFolder)))
    fs.writeFileSync(kept(claudeSid), fixture('kept-claude.json'))
    expect(keptSessionIdsIn(root)).toEqual(new Set([CODEX_TAB, CLAUDE_TAB]))
    // A session whose hooks go through its holder has no hook file of its own.
    const codexFolder = codexHooks === 'holder' ? null : hookFolder
    expect(keptHookFoldersIn(root)).toEqual(codexFolder === null ? [] : [codexFolder])

    const m2 = makeManager()
    void m2.start(ON_AGENTS)
    setSessionHelper(m2)
    const tookCodex = takeKeptSession(CODEX_TAB, 'codex', SIZE)
    const tookClaude = takeKeptSession(CLAUDE_TAB, 'claude', SIZE)
    expect(tookCodex?.kept).toMatchObject({ conversation: '019dd000-0001-7000-8000-00000000001a', account: 'acct-b1', hookFolder: codexFolder, folder: CWD })
    expect(tookCodex?.kept.hooks).toBe(codexHooks)
    expect(tookClaude?.kept.hooks).toBe('holder')
    expect(tookClaude?.kept).toMatchObject({ conversation: '019dd000-0002-7000-8000-00000000001b', account: 'profile-abcd1234-0a1b2c', hookFolder: null, folder: CWD })
    // beta.41 wrote no `run`: what this build knows such a session by.
    expect(tookCodex?.kept).not.toHaveProperty('run')
    expect(tookClaude?.kept).not.toHaveProperty('run')
    // No second launch and no usual start.
    for (const sid of [codexSid, claudeSid]) expect(helper.holders.get(sid)!.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a Codex launch\'s hook file is written again where it is, with the same fields', async () => {
    const data = tmp('update-b41-data-')
    fs.mkdirSync(path.join(data, 'scripts'))
    const secure = async (dirs: readonly string[]) => dirs.map((dir) => { if (!fs.existsSync(dir)) fs.mkdirSync(dir); return { dir, ok: true } })
    expect((await prepareCodexHookFolders({ dataDir: data, scriptsDir: path.join(data, 'scripts'), plainDir: null }, secure)).root).toBe(true)
    const dir = path.join(data, CODEX_HOOK_ROOT_NAME, 'ccc-codex-hook-XyZ789')
    fs.mkdirSync(dir)
    const before = JSON.parse(fixture('codex-hook/hook.json')) as Record<string, unknown>
    fs.writeFileSync(path.join(dir, 'hook.json'), JSON.stringify(before))
    const token = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f'
    const file = rewriteKeptCodexHookFile(dir, CODEX_TAB, 51999, token, data)
    expect(file).toBe(path.join(dir, 'hook.json'))
    expect(JSON.parse(fs.readFileSync(file!, 'utf8'))).toEqual({ ...before, port: 51999, token })
  })
})

describe('helper 0.4.0\'s status payloads, as the app maps them', () => {
  const payload = (name: string) => JSON.parse(fixture(name)) as Record<string, unknown>
  const NOW = Date.parse('2026-12-22T10:00:05.000Z')
  const codex = (name: string) => codexRemoteStatusLine(keepFields(payload(name), CODEX_REMOTE_STATUS_KEEP), NOW)

  it('Codex: model, effort and limits, and no rights', () => {
    const line = codex('status-codex.json')
    expect(line).toMatchObject({ model: 'gpt-5.5', reasoningEffort: 'high', contextWindowSize: 200000, rateLimitCurrent: 12, rateLimitWeekly: 41 })
    expect(line).not.toHaveProperty('machineRights')
  })

  it('Codex with the two limit windows only: the limits, and nothing made up', () => {
    const line = codex('status-windows-only.json')
    expect(line).toMatchObject({ rateLimitCurrent: 12, rateLimitWeekly: 41 })
    for (const absent of ['model', 'reasoningEffort', 'machineRights']) expect(line).not.toHaveProperty(absent)
  })

  it('Claude Code: model, effort and limits', () => {
    const line = claudeRemoteStatusLine(keepFields(payload('status-claude.json'), CLAUDE_STATUS_KEEP))
    expect(line).toMatchObject({ model: 'Opus 4.1', effortLevel: 'high', rateLimitCurrent: 12, rateLimitWeekly: 41 })
    expect(line).not.toHaveProperty('machineRights')
  })
})
