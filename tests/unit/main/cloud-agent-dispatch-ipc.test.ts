/**
 * [host] Cloud agents is retired in 2.1.3 and replaced in a later version. Main starts no
 * cloud agent: a request that would start one (dispatch, retry) is answered
 * with the retirement words, and so is a request that would change the saved
 * list (remove, clear finished). No request reaches the cloud agent manager
 * or starts a process. Registering the channels at start runs none of the
 * manager's start-up (its load, its sweep of the agents a quit left running,
 * its reload when the settings folder moves) and arms no timer, so the saved
 * list stays byte for byte as it was, for that version to take over.
 *
 * What the app does read of it is Earlier agents (2.1.3-beta.39, nothing
 * lost): the two read channels answer the saved agents, as rows and as one
 * agent's saved output, to the app's own window only (src/main/earlier-agents.ts
 * has its own test). They read the saved list and nothing more: no request
 * reaches the manager, nothing is written and no process starts.
 *
 * The saved list is a fixture held in memory (config-manager is replaced
 * below), so no real settings folder is read or written.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve, relative, sep } from 'node:path'

/** The owner's words (12 Dec 2026), exactly. */
const WORDS = 'Cloud agents is being replaced in a later version with new features.'

/** The saved list as a user's disk holds it: one agent a quit left running,
 *  one finished. CRLF and an indent JSON.stringify never writes, so any
 *  rewrite of the file shows. */
const SAVED = [
  '[',
  '    {"id": "ca-running", "name": "Nightly tidy", "description": "Tidy the imports", "status": "running", "createdAt": 1, "updatedAt": 2, "projectPath": "C:\\\\dev\\\\p", "output": "half way"},',
  '    {"id": "ca-done", "name": "Docs", "description": "Write the docs", "status": "completed", "createdAt": 3, "updatedAt": 4, "projectPath": "C:\\\\dev\\\\p", "output": "done"}',
  ']',
  '',
].join('\r\n')

// The settings folder, in memory: the bytes of each file, and every write.
const disk = vi.hoisted(() => ({ files: new Map<string, string>(), writes: [] as string[] }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/config-manager')>()
  const read = (key: string): unknown => {
    const raw = disk.files.get(key)
    return raw == null ? null : JSON.parse(raw)
  }
  const write = (key: string, data: unknown): boolean => {
    disk.writes.push(key)
    disk.files.set(key, JSON.stringify(data, null, 2))
    return true
  }
  return {
    ...real,
    readConfig: read,
    readConfigChecked: (key: string) => {
      const value = read(key)
      return value == null ? { value: null, outcome: 'absent' } : { value, outcome: 'ok' }
    },
    writeConfig: write,
    saveConfig: write,
    getConfigDir: () => 'Z:/fixture/CONFIG',
    ensureConfigDir: () => {},
  }
})

// Every way a process starts, watched.
const proc = vi.hoisted(() => ({
  spawn: vi.fn(), spawnSync: vi.fn(), exec: vi.fn(), execSync: vi.fn(), execFile: vi.fn(), execFileSync: vi.fn(), fork: vi.fn(),
}))
vi.mock('child_process', async (importOriginal) => ({ ...(await importOriginal<typeof import('child_process')>()), ...proc }))
vi.mock('node:child_process', async (importOriginal) => ({ ...(await importOriginal<typeof import('node:child_process')>()), ...proc }))

// The manager, watched. Its start-up (load, sweep, reload) and its reads run
// as they are; the calls that start or change an agent only record, so a
// request that reaches one is seen and nothing is started on the host.
const manager = vi.hoisted(() => ({} as Record<string, ReturnType<typeof vi.fn>>))
vi.mock('../../../src/main/cloud-agent-manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/cloud-agent-manager')>() as unknown as Record<string, (...a: unknown[]) => unknown>
  const recordOnly: Record<string, unknown> = {
    dispatchAgent: { id: 'ca-started' },
    retryAgent: { id: 'ca-retried' },
    cancelAgent: true,
    removeAgent: { ok: true, removed: true },
    clearCompletedAgents: { ok: true, removed: 1 },
  }
  const runAsIs = ['initCloudAgentManager', 'cleanupStuckAgents', 'reloadCloudAgentsFromConfig', 'listAgents', 'getAgentOutput']
  const watched: Record<string, unknown> = { ...real }
  for (const [name, answer] of Object.entries(recordOnly)) watched[name] = manager[name] = vi.fn(async () => answer)
  for (const name of runAsIs) watched[name] = manager[name] = vi.fn((...a: unknown[]) => real[name](...a))
  return watched
})

const { ipcMain } = await import('electron')
// Loaded here, whether or not the channels load it, so every watch exists.
await import('../../../src/main/cloud-agent-manager')
const { registerCloudAgentHandlers } = await import('../../../src/main/ipc/cloud-agent-handlers')

const CHANNELS = ['cloudAgent:dispatch', 'cloudAgent:cancel', 'cloudAgent:remove', 'cloudAgent:retry', 'cloudAgent:list', 'cloudAgent:getOutput', 'cloudAgent:clearCompleted']
const handlers = new Map<string, (...a: unknown[]) => unknown>()
const mainFrame = { id: 'main' }
const APP_WINDOW = { sender: { mainFrame }, senderFrame: mainFrame }
// The app's window, as main's getter hands it out; null once it is gone.
let appWindow: unknown = null
const getWindow = () => appWindow as never
const call = (ch: string, ...args: unknown[]) => handlers.get(ch)!(APP_WINDOW, ...args)

const BASE = { name: 'Tidy', description: 'Tidy the imports', projectPath: 'C:\\dev\\p' }
const ACCT = 'acct-' + '0123456789abcdef'.repeat(2)
/** Requests that started an agent before the retirement. */
const STARTS: Array<[string, unknown]> = [
  ['a Claude Code agent', { ...BASE, configId: 'cfg-1', profileId: 'profile-abc', skipPermissions: true }],
  ['a Claude Code agent naming its provider', { ...BASE, provider: 'claude' }],
  ['a Codex agent on a named account, with the config model and effort', { ...BASE, provider: 'codex', providerAccountId: ACCT, acknowledgeRealmOnly: true, codexOptions: { model: 'gpt-5.5', reasoningEffort: 'high' } }],
  ['a request that was never valid', 'run everything'],
]

let timersAtStart = -1
beforeAll(() => {
  disk.files.set('cloudAgents', SAVED)
  vi.useFakeTimers()
  appWindow = { isDestroyed: () => false, webContents: APP_WINDOW.sender }
  registerCloudAgentHandlers(getWindow)
  timersAtStart = vi.getTimerCount()
  vi.useRealTimers()
  for (const [ch, fn] of vi.mocked(ipcMain.handle).mock.calls) handlers.set(ch, fn as (...a: unknown[]) => unknown)
})

const STARTS_OR_CHANGES = ['dispatchAgent', 'retryAgent', 'cancelAgent', 'removeAgent', 'clearCompletedAgents'] as const
const START_UP = ['initCloudAgentManager', 'cleanupStuckAgents', 'reloadCloudAgentsFromConfig'] as const
const noProcessStarted = () => { for (const [name, f] of Object.entries(proc)) expect(f, name).not.toHaveBeenCalled() }

describe('at start', () => {
  it('every channel the page and its store used is still answered', () => {
    expect([...handlers.keys()].sort()).toEqual([...CHANNELS].sort())
  })

  it('runs none of the manager\'s start-up and starts no process', () => {
    for (const name of START_UP) expect(manager[name], name).not.toHaveBeenCalled()
    // A forward guard, not a check that was red before the retirement: the
    // manager's start-up armed no timer then either. What was red is the
    // start-up call above (initCloudAgentManager, called once).
    expect(timersAtStart).toBe(0)
    noProcessStarted()
  })

  it('leaves the saved list byte for byte as it was, an agent a quit left running included', () => {
    expect(disk.files.get('cloudAgents')).toBe(SAVED)
    expect(disk.writes).toEqual([])
  })
})

describe('a request to start an agent', () => {
  beforeEach(() => { for (const f of Object.values(manager)) f.mockClear() })
  afterEach(() => {
    for (const name of [...STARTS_OR_CHANGES, ...START_UP]) expect(manager[name], name).not.toHaveBeenCalled()
    noProcessStarted()
    expect(disk.files.get('cloudAgents')).toBe(SAVED)
    expect(disk.writes).toEqual([])
  })

  for (const [what, params] of STARTS) {
    it(`dispatch, ${what}: refused with the words`, async () => {
      expect(await call('cloudAgent:dispatch', params)).toEqual({ rejected: WORDS })
    })
  }

  it('retry, of a saved agent, with and without the sign-in confirmation: refused with the words', async () => {
    expect(await call('cloudAgent:retry', 'ca-running')).toEqual({ rejected: WORDS })
    expect(await call('cloudAgent:retry', 'ca-done', { acknowledgeRealmOnly: true })).toEqual({ rejected: WORDS })
  })

  it('from anywhere but the app window: the same answer, and nothing more', async () => {
    for (const ev of [{ sender: { mainFrame: {} }, senderFrame: {} }, {}]) {
      expect(await handlers.get('cloudAgent:dispatch')!(ev, BASE)).toEqual({ rejected: WORDS })
      expect(await handlers.get('cloudAgent:retry')!(ev, 'ca-done')).toEqual({ rejected: WORDS })
    }
  })
})

describe('the other requests', () => {
  beforeEach(() => { for (const f of Object.values(manager)) f.mockClear() })
  afterEach(() => {
    for (const name of [...STARTS_OR_CHANGES, ...START_UP]) expect(manager[name], name).not.toHaveBeenCalled()
    noProcessStarted()
    expect(disk.files.get('cloudAgents')).toBe(SAVED)
    expect(disk.writes).toEqual([])
  })

  it('remove and clear finished change nothing, and say why', async () => {
    expect(await call('cloudAgent:remove', 'ca-done')).toEqual({ ok: false, removed: false, error: WORDS })
    expect(await call('cloudAgent:clearCompleted')).toEqual({ ok: false, removed: 0, error: WORDS })
  })

  it('stop has nothing to stop', async () => {
    expect(await call('cloudAgent:cancel', 'ca-running')).toBe(false)
  })
})

describe('the saved agents are read, and only read', () => {
  beforeEach(() => { for (const f of Object.values(manager)) f.mockClear(); appWindow = { isDestroyed: () => false, webContents: APP_WINDOW.sender } })
  afterEach(() => {
    for (const name of [...STARTS_OR_CHANGES, ...START_UP, 'listAgents', 'getAgentOutput']) expect(manager[name], name).not.toHaveBeenCalled()
    noProcessStarted()
    expect(disk.files.get('cloudAgents')).toBe(SAVED)
    expect(disk.writes).toEqual([])
  })

  /** The two saved agents as rows, newest first: the one a quit left running reads stopped. */
  const ROWS = [
    { id: 'ca-done', name: 'Docs', prompt: 'Write the docs', status: 'completed', at: 4, hasOutput: true },
    { id: 'ca-running', name: 'Nightly tidy', prompt: 'Tidy the imports', status: 'stopped', at: 2, hasOutput: true },
  ]
  /** Everything but the app window's own top frame. */
  const NOT_THE_APP: Array<[string, () => unknown]> = [
    ['another window\'s page', () => ({ sender: { mainFrame: {} }, senderFrame: {} })],
    ['no sender at all', () => ({})],
    ['a frame inside the app window', () => ({ sender: APP_WINDOW.sender, senderFrame: { id: 'sub' } })],
    ['the app window once it is gone', () => { appWindow = null; return APP_WINDOW }],
  ]

  it('the list answers the saved agents as rows, newest first', async () => {
    expect(await call('cloudAgent:list')).toEqual(ROWS)
  })

  it('a row carries no folder, config or profile id, account, cost or token figure', async () => {
    const said = JSON.stringify(await call('cloudAgent:list'))
    expect(said).not.toMatch(/projectPath|dev\\|configId|profileId|accountEmail|cost|tokenUsage/)
  })

  it('an output is the one saved for that agent, and empty for anything else', async () => {
    expect(await call('cloudAgent:getOutput', 'ca-running')).toBe('half way')
    expect(await call('cloudAgent:getOutput', 'ca-done')).toBe('done')
    expect(await call('cloudAgent:getOutput', 'ca-unknown')).toBe('')
    for (const id of [undefined, null, 7, {}, ['ca-done']]) expect(await call('cloudAgent:getOutput', id)).toBe('')
  })

  for (const [what, event] of NOT_THE_APP) {
    it(`from ${what}: the list is empty and an output is an empty string`, async () => {
      const ev = event()
      expect(await handlers.get('cloudAgent:list')!(ev)).toEqual([])
      expect(await handlers.get('cloudAgent:getOutput')!(ev, 'ca-done')).toBe('')
    })
  }
})

describe('the words and the wiring', () => {
  it('the words live in one place, shared by main and the page', async () => {
    const { CLOUD_AGENTS_RETIRED } = await import('../../../src/shared/cloud-agents-retired')
    expect(CLOUD_AGENTS_RETIRED).toBe(WORDS)
  })

  // A source read: no file of main's but the manager's own calls the
  // manager's start-up or a call that starts or changes an agent, so a later
  // edit cannot wire one back in by another way than these channels.
  it('nothing in main calls the manager\'s start-up, or a call that starts or changes an agent', () => {
    const root = resolve(__dirname, '..', '..', '..')
    const mainDir = join(root, 'src', 'main')
    const files = (readdirSync(mainDir, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.ts'))
      .map((f) => relative(root, join(mainDir, f)).split(sep).join('/'))
      .filter((f) => f !== 'src/main/cloud-agent-manager.ts')
    expect(files).toContain('src/main/index.ts')
    expect(files).toContain('src/main/ipc/cloud-agent-handlers.ts')
    const names = new RegExp(`\\b(${[...START_UP, ...STARTS_OR_CHANGES].join('|')})\\b`)
    const callers = files.filter((f) => names.test(readFileSync(join(root, f), 'utf8')))
    expect(callers).toEqual([])
  })
})
