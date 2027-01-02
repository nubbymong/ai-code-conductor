// What a tab the session helper holds on this computer is given, by the
// assistant that runs in it, as a record: the launch its holder runs (its
// arguments, its environment beside the spawn's own, the hook kinds it
// declares), what its connections ask of the holder, whether its screen is
// read, how its settings file and its tool file are changed, whether a hook
// event and a tool stream of its holder reach the app, what an app update
// keeps of it, and whether the next start takes the session over or ends it.
// For Claude Code, Codex, an assistant the app has not, and a plain terminal.
// The record is tests/fixtures/held-tab-record.json. Made-up names, folders,
// ids and tokens only. Windows only: the paths, the launch forms and the hook
// commands are the Windows ones.
//
// The REAL helper wiring (app-wiring.ts), session manager, packages, writers,
// hook intake and kept-launch seam run, against the fake helper, in memory;
// the tool host's server, the saved tabs and the launch's bindings are stood
// in.
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const h = vi.hoisted(() => ({
  base: '',
  helper: null as null | import('./session-helper-fake-holder').FakeHelper,
  logs: [] as string[],
  served: [] as Array<{ id: string; opts: unknown }>,
  saved: [] as string[],
  managers: [] as any[],
  gone: new WeakSet<object>(),
}))

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => h.base, getAppPath: () => h.base, getVersion: () => '0.0.0-test', on: () => {}, quit: () => {}, exit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({ spawn: () => ({ pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} }) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => path.join(h.base, 'resources'),
  getDataDirectory: () => path.join(h.base, 'data'),
  registerSetupHandlers: () => {},
}))
vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: () => {} }))
vi.mock('../../../src/main/ipc/machines-handlers', () => ({ setMachinesSource: () => {} }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const nodeFs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    mkdirSecure: (d: string) => { nodeFs.mkdirSync(d, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (f: string, data: string) => { nodeFs.writeFileSync(f, data); return true },
  }
})
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()),
  getConductorMcpPort: () => 19333,
  issueMcpSessionToken: () => 'made-up-tool-token',
  serveToolStream: (id: string, link: { take?: () => void }, opts?: unknown) => { link.take?.(); h.served.push({ id, opts: opts ?? null }); return true },
}))
vi.mock('../../../src/main/session-state', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-state')>()),
  peekSessionState: () => ({ sessions: h.saved.map((id) => ({ id })), activeSessionId: h.saved[0], savedAt: 0 }),
}))
// The real manager, its helper stood in by the fake one.
vi.mock('../../../src/main/session-helper/manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-helper/manager')>()
  const nodePath = await import('node:path')
  class Manager extends real.SessionHelperManager {
    constructor(deps: ConstructorParameters<typeof real.SessionHelperManager>[0]) {
      let self: object | undefined
      const alive = (): void => { if (self && h.gone.has(self)) throw new Error('this app is gone') }
      super({
        ...deps,
        platform: 'win32',
        root: nodePath.join(h.base, 'user', 'helper'),
        bundled: nodePath.join(h.base, 'install', 'aicc-helper.exe'),
        exec: async (file, args) => { alive(); return h.helper!.exec(file, args) },
        openStream: async (endpoint) => { alive(); return h.helper!.openStream(endpoint) },
        spawnDirect: () => ({ pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} }) as never,
        conptySource: () => null,
        log: (l) => h.logs.push(l),
        tray: undefined,
      })
      self = this
      h.managers.push(this)
    }
  }
  return { ...real, SessionHelperManager: Manager }
})

import { composeProviders } from '../../../src/main/providers/compose'
import { initSessionHelper, setClaudeVersionSource } from '../../../src/main/session-helper/app-wiring'
import { getSessionHelper, setSessionHelper, spawnAgentPty, spawnPlainPty } from '../../../src/main/session-helper/manager'
import { heldAgentSessionId } from '../../../src/main/session-helper/protocol'
import { getLocalSessionMcpConfigPath, getLocalSessionSettingsPath, writeLocalSessionMcpConfig, writeLocalSessionSettings } from '../../../src/main/hooks/per-session-settings'
import { injectHooks } from '../../../src/main/hooks/session-hooks-writer'
import { setGateway } from '../../../src/main/hooks'
import { onHookEvent, startHookSignals, _resetHookSignalsForTest } from '../../../src/main/session-signals/hooks'
import { setKeptLaunchBindings, takeKeptSession } from '../../../src/main/sessions/kept-launches'
import { CODEX_LOOPBACK_URL_HEAD, CODEX_TOOL_ENABLED_ENTRY, CODEX_TOOL_TOKEN_VAR_ENTRY, codexLoopbackUrlTail } from '../../../src/main/providers/codex/session-flags'
import { FakeHelper, type FakeHolder } from './session-helper-fake-holder'
import type { ProviderId } from '../../../src/shared/providers/ids'

composeProviders()

const RECORD = path.join(__dirname, '..', '..', 'fixtures', 'held-tab-record.json')
const recording = process.env.CCC_RECORD_HELD_TAB === '1'
const recorded = recording ? null : (JSON.parse(fs.readFileSync(RECORD, 'utf8')) as Record<string, unknown>)
const produced: Record<string, unknown> = {}

const TAB = 'abcdef0123456789abcdee31'
const CONVERSATION = '00000000-0000-4000-8000-00000000c0de'
const EXE = 'C:\\made-up\\bin\\assistant.exe'
const SIZE = { cols: 120, rows: 30 }
const tick = (ms = 0): Promise<unknown> => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}\n${h.logs.join('\n')}`)
    await tick(5)
  }
}
/** Until nothing new has been logged, asked or served for a while. */
async function settle(holder?: FakeHolder): Promise<void> {
  let seen = ''
  let quiet = 0
  while (quiet < 20) {
    const now = [h.logs.length, h.served.length, holder?.acks.length, holder?.screenReads, holder?.requests.length, events.length].join()
    quiet = now === seen ? quiet + 1 : 0
    seen = now
    await tick(5)
  }
}

const events: Array<{ id: string; event: string }> = []
const bindings: string[] = []
const roots: string[] = []

const CAPS = ['core', 'local', 'hooks', 'mcp', 'screen', 'title', 'status', 'hook-http', 'inbox']

/** The test's own folder read as one word, and what changes from run to run. */
function plain(value: unknown): unknown {
  const forms = [h.base.replace(/\\/g, '\\\\'), h.base, h.base.replace(/\\/g, '/')]
  const text = (s: string): string => forms.reduce((out, form) => out.split(form).join('<base>'), s)
    .replace(/\\\\\.\\pipe\\aicc-helper-[a-z0-9-]+/g, '<pipe>')
  if (typeof value === 'string') return text(value)
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [text(k), ['at', 'pid', 'started', 'nonce', 'endpoint'].includes(k) ? '<x>' : plain(v)]))
  return value
}

const fileText = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)
/** A file as it was beside how it is: 'unchanged', or its new content. */
const changed = (file: string, before: string | null): unknown => {
  const now = fileText(file)
  if (now === before) return before === null ? 'no file' : 'unchanged'
  return now === null ? 'removed' : plain(JSON.parse(now))
}

const keptRecords = (): unknown => {
  const dir = path.join(h.base, 'user', 'helper', 'kept')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => [f, plain(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))])
}

/** What the log said since the last call, each line once, in a steady order;
 *  without the helper's own start lines, which come when its self-test does. */
const said = (): string[] => [...new Set(h.logs.splice(0).map((l) => String(plain(l)).replace(/\d+ ?ms\b/g, '<n> ms')))]
  .filter((l) => !/ self-test: | helper \S+ ready in /.test(l))
  .sort()

function fresh(): void {
  h.base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'held-record-')))
  roots.push(h.base)
  for (const d of ['.claude', path.join('resources', 'scripts'), 'data', 'project', 'install', 'pf', 'pd']) fs.mkdirSync(path.join(h.base, d), { recursive: true })
  fs.writeFileSync(path.join(h.base, 'install', 'aicc-helper.exe'), 'MZ a made-up helper')
  h.helper = new FakeHelper()
  h.helper.holderCaps = [...CAPS]
  h.logs.length = 0
  h.served.length = 0
  h.saved = [TAB]
  events.length = 0
  bindings.length = 0
}

async function helperUp(): Promise<ReturnType<typeof getSessionHelper> & object> {
  initSessionHelper(() => {})
  const m = getSessionHelper()!
  await until(() => m.serviceState().state === 'ready', 'the helper to be ready')
  return m
}

/** The app exits for the installer: nothing more reaches a holder from it. */
function exit(m: object): void {
  h.gone.add(m)
  const dead = m as unknown as Record<string, unknown>
  dead.removeKeptRecord = () => {}
  dead.writeLaunchRecord = () => {}
  setSessionHelper(null)
  for (const holder of h.helper!.holders.values()) holder.dropAll()
}

const spawnOpts = (): never => ({ name: 'xterm-256color', cols: SIZE.cols, rows: SIZE.rows, cwd: path.join(h.base, 'project'), env: { Path: 'C:\\Windows', HOME: h.base, USERPROFILE: h.base, CONDUCTOR_MCP_TOKEN: 'made-up-tool-token' }, useConpty: true }) as never

/** The launch a tab of this kind is given, as its assistant's own launch writes its arguments. */
const argsOf = (kind: string | null): string[] => {
  if (kind === null) return []
  if (kind === 'claude') return ['--settings', getLocalSessionSettingsPath(TAB), '--mcp-config', getLocalSessionMcpConfigPath(TAB)]
  return ['-c', `${CODEX_LOOPBACK_URL_HEAD}19333${codexLoopbackUrlTail(TAB)}`, '-c', CODEX_TOOL_ENABLED_ENTRY, '-c', CODEX_TOOL_TOKEN_VAR_ENTRY, '-c', 'mcp_servers.conductor.tool_timeout_sec=600']
}

const holderOf = (sid: string | null): FakeHolder | undefined => (sid ? h.helper!.holders.get(sid) : [...h.helper!.holders.values()][0])

function launchOf(holder: FakeHolder): unknown {
  const launch = { ...(holder.launch as Record<string, unknown>) }
  const env = launch.env as Record<string, string> | undefined
  if (env) {
    const own = (spawnOpts() as unknown as { env: Record<string, string> }).env
    launch.env = Object.fromEntries(Object.entries(env).filter(([k, v]) => own[k] !== v))
  }
  return plain(launch)
}

const run = process.platform === 'win32'

describe.skipIf(!run)('what a tab the session helper holds is given, by its assistant: as recorded', () => {
  const env = { ProgramFiles: process.env.ProgramFiles, ProgramData: process.env.ProgramData }
  let homedir: ReturnType<typeof vi.spyOn>
  beforeAll(() => {
    homedir = vi.spyOn(os, 'homedir').mockImplementation(() => h.base)
    setClaudeVersionSource(() => '2.1.335')
    setGateway({
      registerSession: () => 'made-up-token', unregisterSession: () => {}, hasSecret: () => true, setSessionEndedSink: () => {},
      status: () => ({ enabled: true, listening: true, port: 19334 }),
      start: async () => ({ enabled: true, listening: true, port: 19334 }), stop: async () => {}, subscribe: () => () => {},
    })
    _resetHookSignalsForTest()
    startHookSignals()
    onHookEvent((e) => { events.push({ id: e.sessionId, event: e.event }) })
    setKeptLaunchBindings({
      describe: () => ({ conversation: CONVERSATION, account: 'made-up-account', hookFolder: null }),
      remove: (k) => { bindings.push(`removed ${JSON.stringify(plain(k))}`) },
    })
  })
  afterEach(async () => {
    const quits = h.managers.splice(0).filter((m) => !h.gone.has(m)).map((m) => { try { return m.shutdown() } catch { return null } })
    setSessionHelper(null)
    for (const holder of h.helper!.holders.values()) holder.dropAll()
    await Promise.race([Promise.allSettled(quits), tick(3000)])
    await tick(50)
  })
  afterAll(() => {
    homedir.mockRestore()
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    setKeptLaunchBindings(null)
    // TEST CLEANUP GUARD: only this test's own folders directly under the temp folder.
    for (const root of roots) {
      if (path.basename(root).startsWith('held-record-') && path.dirname(root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
    }
    if (recording) fs.writeFileSync(RECORD, JSON.stringify(produced, null, 1) + '\n')
  })

  /** A let-go the exiting run was not answered is logged a second later, wherever
   *  the clock has got to by then: its line is left out of both sides. */
  const steady = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (k, v) => (k === 'log' && Array.isArray(v) ? v.filter((l) => !/did not answer the update's let-go/.test(String(l))) : v)))

  const record = (key: string, value: unknown): void => {
    produced[key] = value
    if (!recording) expect(steady(value)).toEqual(steady(recorded![key]))
  }

  const KINDS: ReadonlyArray<readonly [name: string, kind: string | null]> = [
    ['Claude Code', 'claude'], ['Codex', 'codex'], ['an assistant the app has not', 'made-up'], ['a plain terminal', null],
  ]

  for (const [name, kind] of KINDS) {
    it(name, async () => {
      fresh()
      process.env.ProgramFiles = path.join(h.base, 'pf')
      process.env.ProgramData = path.join(h.base, 'pd')
      const out: Record<string, unknown> = {}
      const sid = kind === null ? null : heldAgentSessionId(TAB, kind)
      const first = await helperUp()
      said()

      const pty = kind === null
        ? spawnPlainPty({ sessionId: TAB, plain: true }, EXE, argsOf(kind), spawnOpts())
        : spawnAgentPty({ sessionId: TAB, kind: kind as ProviderId }, EXE, argsOf(kind), spawnOpts())
      // The session's own files, written just after the spawn call, as the PTY manager does.
      const settings = writeLocalSessionSettings(TAB, {})
      injectHooks({ sessionId: TAB, settingsPath: settings, port: 19334, secret: 'made-up-hook-secret-0001', cwd: path.join(h.base, 'project'), claudeVersion: '2.1.335' })
      writeLocalSessionMcpConfig(TAB, true)
      const mcp = getLocalSessionMcpConfigPath(TAB)
      const before = { settings: fileText(settings), mcp: fileText(mcp) }

      await until(() => !!holderOf(sid)?.attached && holderOf(sid)!.child === 'running', 'the session to attach')
      const holder = holderOf(sid)!
      await settle(holder)
      out.spawned = {
        provider: (pty as unknown as { provider?: string }).provider ?? null,
        launch: launchOf(holder),
        acked: holder.acks,
        listenAsked: holder.listenAsked,
        screenReads: holder.screenReads > 0,
        settingsFile: changed(settings, before.settings),
        toolFile: changed(mcp, before.mcp),
        log: said(),
      }

      holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONVERSATION })
      const stream = holder.openToolStream({ away: true })
      await settle(holder)
      out.running = { hookEvents: events.splice(0), toolStream: stream === null ? 'not opened' : 'opened', served: h.served.splice(0), log: said() }

      first.noteSavedTabs([{ id: TAB, label: 'made up' }])
      out.update = {
        counted: [...first.tabsKeptThroughUpdate(new Set([TAB]))],
        released: first.releaseForUpdate(new Set([TAB])),
        records: keptRecords(),
        log: said(),
      }
      pty.kill()
      exit(first)
      await until(() => holder.conns.size === 0, 'the first run to let go')
      holder.hookEvent('PreToolUse', { hook_event_name: 'PreToolUse', session_id: CONVERSATION, tool_name: 'Bash' })

      const second = await helperUp()
      await settle(holder)
      const taken = kind === null ? null : takeKeptSession(TAB, kind as ProviderId, SIZE)
      const shown = kind === null ? spawnPlainPty({ sessionId: TAB, plain: true }, EXE, argsOf(kind), spawnOpts()) : taken?.pty
      if (shown) await until(() => !!holder.attached || holder.ended, 'the next start to attach')
      await settle(holder)
      out['next start'] = {
        takenOver: taken ? { kept: plain(taken.kept), afterCrash: taken.afterCrash ?? false } : null,
        holderAsked: { ended: holder.ended || holder.endsAsked > 0, attached: !!holder.attached, holdersStarted: h.helper!.made.length },
        acked: holder.acks,
        screenReads: holder.screenReads > 0,
        hookEvents: events.splice(0),
        served: h.served.splice(0),
        settingsFile: changed(settings, before.settings),
        toolFile: changed(mcp, before.mcp),
        bindings: bindings.splice(0),
        records: keptRecords(),
        log: said(),
      }
      expect(second).not.toBe(first)
      record(name, out)
    })
  }

  // Not part of the record: the way back of a switch, through the same wiring.
  it('a launch its holder refuses: a Claude Code tab\'s tool file is as it was before', async () => {
    // MUTATION: claudeUseHelperTools hands no way back (onSwitched) to the switch.
    fresh()
    process.env.ProgramFiles = path.join(h.base, 'pf')
    process.env.ProgramData = path.join(h.base, 'pd')
    // The holder refuses the launch (it has launched already): the usual start runs.
    h.helper!.holdBusy = true
    await helperUp()
    said()
    const pty = spawnAgentPty({ sessionId: TAB, kind: 'claude' }, EXE, argsOf('claude'), spawnOpts())
    writeLocalSessionMcpConfig(TAB, true)
    const mcp = getLocalSessionMcpConfigPath(TAB)
    const before = fileText(mcp)
    // The line says the switch was made and what became of it.
    await until(() => h.logs.some((l) => /its Conductor tools (are back|could not be put back) on the loopback route/.test(l)), 'the refused launch')
    expect(h.logs.filter((l) => l.includes('on the loopback route'))).toEqual([`[session-helper] ${TAB}: its Conductor tools are back on the loopback route, because its holder did not take its launch`])
    expect(before).not.toBeNull()
    expect(fileText(mcp)).toBe(before)
    pty.kill()
  })
})
