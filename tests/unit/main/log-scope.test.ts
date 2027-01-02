/**
 * The work a line is written in says what the line is about (#849): a handler,
 * a hook event or a tool call for a tab, a start of a tab, and a run's end.
 * Driven through the real doors: pty:spawn and pty:kill on a fake ipcMain that
 * is tracked as index.ts tracks the real one, pty-manager, the hook events and
 * the Conductor tool server, which listens on a loopback port of this file's
 * own range. node-pty records, nothing is started. This file names no provider
 * by its word.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { format } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { mcpTestPorts, startOnNextPort } from './mcp-test-port'

interface StandIn {
  exit(code?: number): void
  /** Called when the process is killed, as its kill runs. */
  onKill: (() => void) | null
  handle: Record<string, unknown>
}
const h = vi.hoisted(() => {
  const state = {
    root: '',
    runs: [] as StandIn[],
    nextPid: 8_000_001,
    /** Set: the next start of a process throws, with this system code when one is named. */
    spawnThrows: false,
    spawnCode: undefined as string | undefined,
    /** Set: the next start is refused with this message. */
    refusal: null as string | null,
    /** Set: a start waits for this before its process. */
    refresh: null as Promise<void> | null,
    /** Called with that wait by the start that takes it, from inside that start. */
    onWait: null as ((wait: Promise<void>) => void) | null,
    /** Set: the accounts service a start asks. */
    accounts: null as object | null,
    make(): StandIn {
      if (state.spawnThrows) { state.spawnThrows = false; throw Object.assign(new Error('the program would not start'), state.spawnCode ? { code: state.spawnCode } : {}) }
      const exitCbs: Array<(e: { exitCode: number }) => void> = []
      const rec: StandIn = { exit: (code = 0) => { for (const cb of [...exitCbs]) cb({ exitCode: code }) }, onKill: null, handle: {} }
      rec.handle = {
        pid: state.nextPid++, cols: 80, rows: 24, process: 'shell',
        onData: () => ({ dispose() {} }),
        onExit: (cb: (e: { exitCode: number }) => void) => { exitCbs.push(cb); return { dispose() {} } },
        write() {}, resize() {}, pause() {}, resume() {}, clear() {}, on() {},
        kill: () => { rec.onKill?.() },
        _agent: { inSocket: { on() {} } },
      }
      state.runs.push(rec)
      return rec
    },
  }
  return state
})

vi.unmock('../../../src/main/debug-logger')
vi.mock('../../../src/main/process-alive', () => ({ processGone: () => false }))
const handlers = new Map<string, (...a: unknown[]) => unknown>()
const ipc = {
  handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) },
  on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) },
  removeHandler() {},
}
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], fromWebContents: () => null }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {}, isPackaged: false },
  ipcMain: ipc,
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openExternal: async () => {} },
  clipboard: { read: async () => [], readText: async () => '' },
  nativeImage: { createFromBuffer: () => ({}) },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  screen: { getAllDisplays: () => [] },
  session: { fromPartition: () => ({}) },
  WebContentsView: class {},
}))
vi.mock('node-pty', () => ({ spawn: () => h.make().handle }))
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const refuse = (): never => { throw new Error('no program is started in this test') }
  return {
    ...real,
    execFile: ((_f: string, _a: string[], _o: unknown, cb?: (err: Error | null, stdout: string) => void) => {
      queueMicrotask(() => cb?.(new Error('no program is started in this test'), ''))
      return { on() {}, kill() {}, unref() {} }
    }) as unknown as typeof real.execFile,
    spawn: refuse as unknown as typeof real.spawn, spawnSync: refuse as unknown as typeof real.spawnSync,
    execFileSync: refuse as unknown as typeof real.execFileSync, execSync: refuse as unknown as typeof real.execSync,
    exec: refuse as unknown as typeof real.exec, fork: refuse as unknown as typeof real.fork,
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.root, getDataDirectory: () => h.root, registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/console-host-end', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/console-host-end')>()),
  spawnEndingConsoleHost: (_opts: unknown, start: () => unknown) => start(),
}))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => null,
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {},
  startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null,
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? { loggingEnabled: false } : null),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
vi.mock('../../../src/main/providers/account-start', () => ({ withAccountHome: (env: Record<string, string>) => ({ ...env }) }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  getProfileConfigDir: (id: string) => `${h.root}/profiles/${id}`,
  assertAccountActive: () => {},
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
  checkProfileCredentialFolders: () => Promise.resolve(),
}))
vi.mock('../../../src/main/profile-consumers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/profile-consumers')>()),
  acquireProfileConsumer: () => () => {},
  pendingProfileRefresh: () => {
    if (h.refresh) h.onWait?.(h.refresh)
    return h.refresh
  },
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => h.accounts }))
vi.mock('../../../src/main/provider-launch-gate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/provider-launch-gate')>()),
  providerLaunchRefusal: (providerId: string) => (h.refusal === null ? null : { code: 'provider-off', providerId, message: h.refusal }),
}))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: async () => ({ ok: true }) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
// What a tool call's handler reads, given a line of its own that names no tab.
vi.mock('../../../src/main/ask-conductor/app-state-store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/ask-conductor/app-state-store')>()
  const { logInfo } = await import('../../../src/main/debug-logger')
  return { ...real, askAppStateNow: () => { logInfo('[probe] the state was read'); return real.askAppStateNow() } }
})

// The lines the logger printed: the record's own cleaned text, fields and all.
const printed: string[] = []
const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { printed.push(format(...a)) }))

const { logInfo } = await import('../../../src/main/debug-logger')
const facts = await import('../../../src/main/log-facts')
const { trackIpcCalls } = await import('../../../src/main/ipc-call-tracking')
trackIpcCalls(ipc as never)
const pm = await import('../../../src/main/pty-manager')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { hookEvent, onHookEvent } = await import('../../../src/main/session-signals/hooks')
const { session: record } = await import('../../../src/main/sessions/session-directory')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers/ids')
const { _resetProviderRegistryForTest, listProviderPackages } = await import('../../../src/main/providers/core')
const toolServer = await import('../../../src/main/conductor-mcp-server')
const { markAskLaunch, _resetAskLaunchesForTest } = await import('../../../src/main/ask-conductor/ask-sessions')
const nextPort = mcpTestPorts('log-scope')

const win = { webContents: { send: () => {}, mainFrame: {} }, isDestroyed: () => false } as never
const PROFILE_A = 'profile-made-aaa1'
const PROFILE_B = 'profile-made-bbb2'
let project = ''
let n = 0
const newTab = (): string => `${(++n).toString(16).padStart(8, '0')}${'cd'.repeat(8)}`

/** The fields of the printed lines that say `what`, one object a line. */
function about(what: string): Array<Record<string, string>> {
  return printed.filter((l) => l.includes(what)).map((l) => {
    const at = l.indexOf(' | ')
    const fields: Record<string, string> = {}
    if (at >= 0) for (const [, k, v] of l.slice(at + 3).matchAll(/([a-z]+)=("[^"]*"|[^\s"]+)/g)) fields[k] = v.replace(/^"|"$/g, '')
    // Which feature wrote the line is its tag's, not the work's (log-writers.test.ts).
    delete fields.feature
    return fields
  })
}
const one = (what: string): Record<string, string> => {
  const found = about(what)
  expect(found, `one line saying "${what}" among:\n${printed.join('\n')}`).toHaveLength(1)
  return found[0]
}

/** A start that checks its project's settings first says "Spawning PTY" before and after: each says the same. */
function spawning(id: string): Record<string, string> {
  const found = about(`Spawning PTY for session ${id}`)
  expect(found.length, printed.join('\n')).toBeGreaterThan(0)
  for (const line of found) expect(line).toEqual(found[0])
  return found[0]
}

const shell = (profileId?: string, config = 'Shop site'): Record<string, unknown> => ({ cwd: project, shellOnly: true, plainTerminal: true, configLabel: config, ...(profileId ? { profileId } : {}) })
const spawnDoor = (id: string, options: Record<string, unknown>): Promise<unknown> => Promise.resolve(handlers.get('pty:spawn')!({}, id, options))
const killDoor = (id: string, reason?: string): void => { handlers.get('pty:kill')!({}, id, reason) }
/** A start through pty:spawn, waited for until its process is there (a project's settings are checked first). */
async function start(id: string, options: Record<string, unknown>): Promise<StandIn> {
  const before = h.runs.length
  await spawnDoor(id, options)
  await vi.waitFor(() => { expect(h.runs.length).toBeGreaterThan(before) }, { interval: 1, timeout: 3000 })
  return h.runs[h.runs.length - 1]
}
const fieldsOf = (id: string, start: string, account: string | undefined, config = 'Shop site'): Record<string, string> =>
  ({ machine: 'this-computer', config, start, session: id.slice(0, 8), ...(account ? { account } : {}) })

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'log-scope-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  for (const id of [PROFILE_A, PROFILE_B]) fs.mkdirSync(path.join(h.root, 'profiles', id), { recursive: true })
  composeProviders()
  registerPtyHandlers(() => win)
  logInfo('[t] opened')
})
afterAll(() => {
  _resetProviderRegistryForTest()
  for (const s of spies) s.mockRestore()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (path.basename(h.root).startsWith('log-scope-') && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(h.root, { recursive: true, force: true })
})
beforeEach(() => {
  printed.length = 0
  facts.forgetLogFacts()
  facts.setLogNames({ machines: () => [], accounts: () => [{ id: PROFILE_A, name: 'Work' }, { id: PROFILE_B, name: 'Home' }] })
})
afterEach(() => {
  vi.useRealTimers()
  h.spawnThrows = false
  h.spawnCode = undefined
  h.refusal = null
  h.refresh = null
  h.onWait = null
  h.accounts = null
  pm.killAllPty()
  for (const r of h.runs) r.exit(0)
  h.runs.length = 0
})

describe('a start', () => {
  it('that works says its config, machine, start and account', async () => {
    const id = newTab()
    await start(id, shell(PROFILE_A))
    expect(spawning(id)).toEqual(fieldsOf(id, '1', 'Work'))
  })

  it('that fails before a process exists still says which tab, config and start', async () => {
    const id = newTab()
    h.spawnThrows = true
    await spawnDoor(id, shell(PROFILE_A)).catch(() => {})
    const lines = about(id)
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(line).toEqual(fieldsOf(id, '1', 'Work'))
  })

  it('that is refused: a line after it names that start', async () => {
    const id = newTab()
    h.refusal = 'this assistant is switched off'
    expect(await spawnDoor(id, { cwd: project, configLabel: 'Shop site', profileId: PROFILE_A })).toMatchObject({ started: false })
    // The refusal's own line is the door's (the cases below). A later line naming the tab is still about that start.
    logInfo(`[t] ${id} is still refused`)
    expect(one('is still refused')).toEqual(fieldsOf(id, '1', 'Work'))
  })

  it('that names no account says none: the start itself decides which it runs on', async () => {
    const id = newTab()
    h.refusal = 'this assistant is switched off'
    expect(await spawnDoor(id, { cwd: project, configLabel: 'Shop site' })).toMatchObject({ started: false })
    logInfo(`[t] ${id} is still refused`)
    expect(one('is still refused')).toEqual(fieldsOf(id, '1', undefined))
  })

  it('of a terminal on an account with no folder, the first of its tab, has no account once the start has decided', async () => {
    facts.setLogNames({ machines: () => [], accounts: () => [{ id: 'profile-made-gone', name: 'Gone' }] })
    const id = newTab()
    await start(id, shell('profile-made-gone'))
    expect(about('the terminal opens without an account')).toHaveLength(1)
    printed.length = 0
    logInfo(`[t] ${id} goes on`)
    expect(one('goes on')).toEqual(fieldsOf(id, '1', undefined))
    killDoor(id)
    expect(one(`Killing PTY for session ${id}`)).toEqual(fieldsOf(id, '1', undefined))
  })

  it('that waits for its account and fails after the wait is still named', async () => {
    const id = newTab()
    let release: () => void = () => {}
    h.refresh = new Promise<void>((resolve) => { release = resolve })
    await spawnDoor(id, shell(PROFILE_A))
    h.refresh = null
    h.spawnThrows = true
    release()
    await vi.waitFor(() => { expect(about(`Spawn for ${id}`).length + about('the spawn after the wait failed').length).toBeGreaterThan(0) }, { interval: 1 })
    for (const line of [...about(`Spawn for ${id}`), ...about('the spawn after the wait failed')]) expect(line).toEqual(fieldsOf(id, '1', 'Work'))
  })

  it('of a tab whose last is still waiting is its second: the first says 1 until then, the second says 2', async () => {
    const id = newTab()
    let release: () => void = () => {}
    h.refresh = new Promise<void>((resolve) => { release = resolve })
    // A line from inside the first start's work, written when its wait ends.
    h.onWait = (wait) => { h.onWait = null; void wait.then(() => logInfo(`[t] the first wait of ${id} ends`)) }
    await spawnDoor(id, shell(PROFILE_A))
    expect(one('holding the spawn until it settles')).toEqual(fieldsOf(id, '1', 'Work'))
    h.refresh = null
    printed.length = 0
    await start(id, shell(PROFILE_B))
    expect(spawning(id)).toEqual(fieldsOf(id, '2', 'Home'))
    release()
    await vi.waitFor(() => { expect(about('the first wait of')).toHaveLength(1) }, { interval: 1 })
    // The older wait's work is over once a newer start is asked for (log-scope.ts): the line reads by the tab.
    expect(one('the first wait of')).toEqual(fieldsOf(id, '2', 'Home'))
  })
})

// #849: a failed start is found in the log by one search. Said once, at pty:spawn, by its kind and code alone:
// the error's own words may hold a path or a text of the user.
describe('a start that did not start says so at the door', () => {
  const NOT = 'the session did not start'
  const said = (): string[] => printed.filter((l) => l.includes(NOT))
  /** The same lines as they went to the console's error (a throw) or warn (a refusal). */
  const at = (level: 'warn' | 'error', id: string): string[] => spies[level === 'warn' ? 1 : 2].mock.calls.map((a) => format(...a)).filter((l) => l.includes(NOT) && l.includes(id))

  it('one that throws: that it failed, and the system\'s code, never the error\'s words', async () => {
    const id = newTab()
    h.spawnThrows = true
    h.spawnCode = 'ENOENT'
    // A terminal on no account: nothing is checked first, so the start fails within pty:spawn itself.
    await expect(spawnDoor(id, shell())).rejects.toThrow('the program would not start')
    expect(said(), printed.join('\n')).toHaveLength(1)
    expect(said()[0]).toContain(`[spawn] ${id}: the session did not start: the start failed (ENOENT) |`)
    expect(at('error', id)).toHaveLength(1)
    expect(one(NOT)).toEqual(fieldsOf(id, '1', undefined))
  })

  it('one that is refused: the refusal\'s code', async () => {
    const id = newTab()
    h.refusal = 'this assistant is switched off'
    expect(await spawnDoor(id, { cwd: project, configLabel: 'Shop site', profileId: PROFILE_A })).toMatchObject({ started: false })
    expect(said(), printed.join('\n')).toHaveLength(1)
    expect(said()[0]).toContain(`[spawn] ${id}: the session did not start: refused (provider-off) |`)
    expect(at('warn', id)).toHaveLength(1)
    expect(said()[0]).not.toContain('switched off')
    expect(one(NOT)).toEqual(fieldsOf(id, '1', 'Work'))
  })

  it('one with invalid parameters: said so, with no word of the request', async () => {
    const id = newTab()
    await expect(spawnDoor(id, { cwd: project, configLabel: 'Shop site', cols: -1 })).rejects.toThrow(/Invalid parameters/)
    expect(said(), printed.join('\n')).toHaveLength(1)
    expect(said()[0]).toContain(`[spawn] ${id}: the session did not start: invalid parameters |`)
    expect(at('error', id)).toHaveLength(1)
    printed.length = 0
    // A tab id that is not one is not written into the text.
    await expect(spawnDoor('../../someone/notes', { cwd: project })).rejects.toThrow(/Invalid parameters/)
    expect(said()).toHaveLength(1)
    expect(said()[0]).toContain('[spawn] (not a tab id): the session did not start: invalid parameters')
    expect(said()[0]).not.toContain('notes')
  })

  // The reasons of the closed list that the steps of a start give, each driven through the step that gives it.
  const box = { host: 'render.example', port: 22, username: 'dev', remotePath: '~' }
  const saidOnce = (id: string, why: string): void => {
    expect(said(), printed.join('\n')).toHaveLength(1)
    expect(said()[0]).toContain(`[spawn] ${id}: the session did not start: ${why} |`)
    expect(said()[0]).not.toContain('words of the refusal')
    expect(at('error', id)).toHaveLength(1)
  }

  it('one refused for a session on another machine: said so, with no word of the refusal', async () => {
    const id = newTab()
    h.accounts = { remoteLaunchRefusal: () => ({ message: 'words of the refusal' }) }
    await expect(spawnDoor(id, { cwd: project, configLabel: 'Shop site', ssh: box })).rejects.toThrow('words of the refusal')
    saidOnce(id, 'refused for a session on another machine')
  })

  it('one whose connection does not match a saved config: said so', async () => {
    const id = newTab()
    await expect(spawnDoor(id, { cwd: project, configLabel: 'Shop site', configId: 'config-made-1', ssh: box })).rejects.toThrow(/does not match a saved config/)
    saidOnce(id, 'its connection does not match a saved config')
  })

  it('one whose account was refused: said so, with the refusal\'s code and none of its words', async () => {
    const id = newTab()
    h.accounts = { prepareLaunch: async () => ({ ok: false, code: 'sign-in-needed', message: 'words of the refusal' }) }
    const other = listProviderPackages().find((p) => p.id !== DEFAULT_PROVIDER_ID)!
    await expect(spawnDoor(id, { cwd: project, configLabel: 'Shop site', provider: other.id })).rejects.toThrow('words of the refusal')
    saidOnce(id, 'its account was refused (sign-in-needed)')
  })

  it('one of an assistant this version does not have: said so, with no word of the assistant', async () => {
    const id = newTab()
    await expect(spawnDoor(id, { cwd: project, configLabel: 'Shop site', provider: 'gemini' })).rejects.toThrow(/does not have gemini/)
    saidOnce(id, 'its assistant is not in this version')
    expect(said()[0]).not.toContain('gemini')
  })

  it('one whose failure comes after its wait is said by the wait, and not a second time', async () => {
    const id = newTab()
    let release: () => void = () => {}
    h.refresh = new Promise<void>((resolve) => { release = resolve })
    await spawnDoor(id, shell(PROFILE_A))
    h.refresh = null
    h.spawnThrows = true
    release()
    await vi.waitFor(() => { expect(about('the spawn after the wait failed')).toHaveLength(1) }, { interval: 1 })
    expect(said()).toEqual([])
  })

  /** The one printed line that says `what`. */
  const lineSaying = async (what: string): Promise<string> => {
    await vi.waitFor(() => { expect(printed.filter((l) => l.includes(what))).toHaveLength(1) }, { interval: 1 })
    return printed.find((l) => l.includes(what))!
  }

  it('the line of a start that fails after its wait carries the error\'s code, and never its message', async () => {
    const id = newTab()
    let release: () => void = () => {}
    h.refresh = new Promise<void>((resolve) => { release = resolve })
    await spawnDoor(id, shell(PROFILE_A))
    h.refresh = null
    h.spawnThrows = true
    h.spawnCode = 'EPERM'
    release()
    const line = await lineSaying('the spawn after the wait failed')
    expect(line).toContain('the spawn after the wait failed (EPERM)')
    expect(line).not.toContain('would not start')
  })

  it('the line of a wait that fails carries the error\'s kind, and never its message', async () => {
    const id = newTab()
    let fail: (err: Error) => void = () => {}
    h.refresh = new Promise<void>((_resolve, reject) => { fail = reject })
    await spawnDoor(id, shell(PROFILE_A))
    h.refresh = null
    fail(new TypeError('words of the error, with a folder in them'))
    const line = await lineSaying('the wait before the spawn failed')
    expect(line).toContain('the wait before the spawn failed (TypeError)')
    expect(line).not.toContain('words of the error')
  })
})

describe('an account switch is a start that was made', () => {
  it('a refused start on another account marks nothing, and the start made there later does', async () => {
    const id = newTab()
    await start(id, shell(PROFILE_A))
    h.refusal = 'this assistant is switched off'
    expect(await spawnDoor(id, { cwd: project, configLabel: 'Shop site', profileId: PROFILE_B })).toMatchObject({ started: false })
    expect(about('a start on another account')).toEqual([])
    h.refusal = null
    await start(id, shell(PROFILE_B))
    expect(about('a start on another account')).toHaveLength(1)
  })
})

describe('a Restart on another account', () => {
  it('says the new start of the new process, and the old start and account of every line of the old one', async () => {
    const id = newTab()
    const old = await start(id, shell(PROFILE_A))
    printed.length = 0
    await start(id, shell(PROFILE_B))
    expect(spawning(id)).toEqual(fieldsOf(id, '2', 'Home'))
    expect(one(`Killing PTY for session ${id}`)).toEqual(fieldsOf(id, '1', 'Work'))

    // A hook event while both are there names the tab, not the run.
    const off = onHookEvent(() => logInfo('[t] heard a hook event'))
    hookEvent({ sessionId: id } as never, 'helper')
    off()
    expect(one('heard a hook event')).toEqual({ machine: 'this-computer', config: 'Shop site', session: id.slice(0, 8) })

    // The old process ends minutes later.
    vi.useFakeTimers()
    vi.advanceTimersByTime(3 * 60_000)
    old.exit(0)
    expect(one(`PTY exited for session ${id}`)).toEqual(fieldsOf(id, '1', 'Work'))
    expect(one(`Stale exit for ${id}`)).toEqual(fieldsOf(id, '1', 'Work'))

    logInfo(`[t] ${id} goes on`)
    expect(one('goes on')).toEqual(fieldsOf(id, '2', 'Home'))
  })

  it('that the window asks for first ends the old run under its own start and account', async () => {
    const id = newTab()
    await start(id, shell(PROFILE_A))
    printed.length = 0
    killDoor(id, 'restart')
    expect(one(`Killing PTY for session ${id}`)).toEqual(fieldsOf(id, '1', 'Work'))
  })
})

describe('after the end', () => {
  it('says the last start, counts on from it, and forgets at the tab\'s close; a late exit still says its own', async () => {
    const id = newTab()
    ;(await start(id, shell(PROFILE_A))).exit(0)
    expect(record(id)?.run ?? null).toBeNull()
    logInfo(`[t] ${id} after its end`)
    expect(one('after its end')).toEqual(fieldsOf(id, '1', 'Work'))

    printed.length = 0
    const late = await start(id, shell(PROFILE_A))
    expect(spawning(id)).toEqual(fieldsOf(id, '2', 'Work'))
    printed.length = 0
    killDoor(id)
    expect(one(`Killing PTY for session ${id}`)).toEqual(fieldsOf(id, '2', 'Work'))
    // Its process is still ending: a line naming the tab is about that run.
    logInfo(`[t] ${id} is closing`)
    expect(one('is closing')).toEqual(fieldsOf(id, '2', 'Work'))
    printed.length = 0
    late.exit(0)
    expect(one(`PTY exited for session ${id}`)).toEqual(fieldsOf(id, '2', 'Work'))
    // Nothing of the tab is kept after that.
    expect(facts.lastStartOf(id)).toBeUndefined()
    logInfo(`[t] ${id} is gone`)
    expect(one('is gone')).toEqual({})
  })
})

describe('the work of a handler, a hook event and a tool call', () => {
  it('names the tab of a handler given its id, or an object with it, and nothing for another id', async () => {
    const id = newTab()
    await start(id, shell(PROFILE_A))
    ;(ipc.handle as (c: string, f: (...a: unknown[]) => unknown) => void)('test:say', () => { logInfo('[t] in a handler'); return 7 })
    printed.length = 0
    expect(await handlers.get('test:say')!({}, id)).toBe(7)
    expect(one('in a handler')).toEqual(fieldsOf(id, '1', 'Work'))
    printed.length = 0
    await handlers.get('test:say')!({}, { sessionId: id })
    expect(one('in a handler')).toEqual(fieldsOf(id, '1', 'Work'))
    printed.length = 0
    await handlers.get('test:say')!({}, 'something-else-entirely')
    expect(one('in a handler')).toEqual({})
  })

  it('keeps two handlers at once apart, and is over when its answer is given', async () => {
    const a = newTab()
    const b = newTab()
    await start(a, shell(PROFILE_A))
    await start(b, shell(PROFILE_B, 'Nightly'))
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    let later: () => void = () => {}
    ;(ipc.handle as (c: string, f: (...a: unknown[]) => unknown) => void)('test:wait', async (_e: unknown, tag: unknown) => {
      logInfo(`[t] handler ${tag === a ? 'one' : 'two'} begins`)
      await held
      logInfo(`[t] handler ${tag === a ? 'one' : 'two'} ends`)
      if (tag === a) setTimeout(() => logInfo('[t] the timer of handler one'), 60_000)
      later = () => logInfo('[t] said after handler two')
      return 'done'
    })
    vi.useFakeTimers()
    printed.length = 0
    const both = [handlers.get('test:wait')!({}, a), handlers.get('test:wait')!({}, b)]
    release()
    expect(await Promise.all(both)).toEqual(['done', 'done'])
    for (const word of ['begins', 'ends']) {
      expect(one(`handler one ${word}`)).toEqual(fieldsOf(a, '1', 'Work'))
      expect(one(`handler two ${word}`)).toEqual(fieldsOf(b, '1', 'Home', 'Nightly'))
    }
    vi.advanceTimersByTime(60_000)
    expect(one('the timer of handler one')).toEqual({})
    later()
    expect(one('said after handler two')).toEqual({})
  })

  it('names the tab of a hook event', async () => {
    const id = newTab()
    await start(id, shell(PROFILE_A))
    const off = onHookEvent(() => logInfo('[t] heard a hook event'))
    printed.length = 0
    hookEvent({ sessionId: id } as never, 'gateway')
    off()
    expect(one('heard a hook event')).toEqual(fieldsOf(id, '1', 'Work'))
  })

  it('names the session that called a tool', async () => {
    const id = newTab()
    await start(id, shell(PROFILE_A))
    markAskLaunch(id, null)
    toolServer.setToolSessionWhere(() => 'local')
    const port = await startOnNextPort(nextPort, (p) => toolServer.startMcpServer(p, () => null))
    const client = new Client({ name: 'log-scope', version: '0.0.0' })
    try {
      const token = toolServer.issueMcpSessionToken(id, listProviderPackages()[0].id as never)
      await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${id}&token=${token}`)))
      printed.length = 0
      await client.callTool({ name: 'app_state', arguments: {} })
      expect(one('[probe] the state was read')).toEqual(fieldsOf(id, '1', 'Work'))
    } finally {
      await client.close()
      toolServer.stopMcpServer()
      _resetAskLaunchesForTest()
    }
  })

  it('leaves an answer to a kill that comes after it with no start of its own, and never the newer one', async () => {
    const id = newTab()
    const old = await start(id, shell(PROFILE_A))
    let answer: () => void = () => {}
    let answered: Promise<void> = Promise.resolve()
    old.onKill = () => { answered = new Promise<void>((resolve) => { answer = resolve }).then(() => logInfo('[t] the kill answered')) }
    await start(id, shell(PROFILE_B))
    printed.length = 0
    answer()
    await answered
    expect(one('the kill answered')).toEqual({})
  })
})
