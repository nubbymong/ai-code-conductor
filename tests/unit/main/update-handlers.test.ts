/**
 * `update:installAndRestart` -- the handler that kills every PTY and hands a
 * verified installer to the OS with elevation.
 *
 * This file exists because the adversarial pass on #174 found it did not: the
 * change added a spawn handshake on two platforms, two error dialogs, a
 * reentrancy latch and a post-copy digest re-check, and NOTHING could have
 * caught their removal. That matters more here than almost anywhere else in the
 * app, because the renderer swallows this handler's rejection at every call site
 * -- so a regression is invisible by construction, not merely untested.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EventEmitter } from 'events'

// ── Captured handler + electron surface ────────────────────────────────
const handlers = new Map<string, (...args: unknown[]) => unknown>()
const shownErrorBoxes: Array<[string, string]> = []
const exitCalls: number[] = []
/** The install path's steps, in the order they ran (plan section B2). */
const steps = vi.hoisted(() => ({
  order: [] as string[], releaseThrows: false, releaseDelayMs: 0, choices: [] as unknown[], handOverNotedAt: [] as number[],
  /** What the cover was told (2.1.3-beta.42, WAIT42 PR 5), whole, in order; its names are in `order` as "say <step>". */
  said: [] as unknown[],
  /** What the progress of the download says, in order, as (done, total) pairs the stand-in hands to the update's hook. */
  progress: [] as Array<[number, number | null]>,
  /** The choice each count of what an update keeps was asked with, and the count it answers. */
  keptAsked: [] as unknown[], keptNow: 0,
  /** The sessions their machine keeps (SSH Persistent tabs, tabs attached to a kept session), as main counts them while they run. */
  keptRemote: 0,
}))
/** The update dialog's count, as the session helper's
 *  wiring answers it (what it was asked, and what it says or throws). */
const kept = vi.hoisted(() => ({ asked: [] as unknown[], answer: { agents: [], terminals: [] } as unknown, throws: false }))
/** 2.1.3-beta.34 (lane UH): the restore notice's question, as
 *  the session helper's wiring, the remote route and the credential store
 *  answer it (what each was asked). */
const handover = vi.hoisted(() => ({
  localAsked: [] as unknown[],
  local: new Map<string, 'kept' | 'stopped'>(),
  standingAsked: [] as Array<{ id: string; tab: unknown }>,
  standing: 'reattach' as string,
  credentialsAsked: [] as string[],
  /** How many times the credentials file was read, the configs were read and the machines added were read. */
  credentialReads: 0,
  configReads: 0,
  systemReads: 0,
  configsThrow: false,
  /** What list mode is asked (machine and session ids) and answers for it. */
  livenessAsked: [] as Array<{ target: unknown; ids: readonly string[] }>,
  liveness: { outcome: 'verified', liveSessionIds: [] as string[] } as { outcome: 'verified' | 'unverified'; liveSessionIds: string[] },
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  dialog: {
    showErrorBox: (title: string, body: string) => { steps.order.push('error box'); shownErrorBoxes.push([title, body]) },
    showOpenDialog: vi.fn(),
  },
  app: { exit: (code: number) => { steps.order.push('exit'); exitCalls.push(code) }, getVersion: () => '2.1.0', getPath: () => '/mock/userData' },
  BrowserWindow: { getAllWindows: () => [] },
}))

// ── spawn ──────────────────────────────────────────────────────────────
// 2.1.3-beta.42 (WAIT42 PR 5): the installer is started by a worker thread (detached-start.ts), which is a stand-in here that does what the
// script says: it takes the start (the program and its arguments are the ones main made it with), then answers started, an error, or nothing.
// 'worker' says what the thread itself does: answers as scripted, fails before it took the start, or dies after.
type SpawnScript = { emit: 'spawn' | 'error' | 'nothing'; error?: Error; throwSync?: Error; delayMs?: number }
const spawnState = vi.hoisted(() => ({
  calls: [] as Array<{ cmd: string; args: string[]; via: 'worker' | 'here' }>,
  script: { emit: 'spawn' } as SpawnScript,
  worker: 'answers' as 'answers' | 'fails-first' | 'dies-after-taken' | 'silent',
  unrefs: 0,
  /** Every worker made, so a case can answer for it later. */
  workers: [] as Array<{ emit: (ev: string, a?: unknown) => void }>,
  made: 0,
}))
vi.mock('node:worker_threads', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:worker_threads')>()
  const { EventEmitter: Emitter } = await import('node:events')
  class Worker extends Emitter {
    constructor(_source: string, options: { workerData?: { file: string; args: string[] } }) {
      super()
      spawnState.made++
      spawnState.workers.push({ emit: (ev, a) => { this.emit(ev, a) } })
      const data = options.workerData as { file: string; args: string[] }
      const script = spawnState.script
      queueMicrotask(() => {
        if (spawnState.worker === 'fails-first') { this.emit('error', new Error('the worker failed to load')); this.emit('exit', 1); return }
        // A thread that has said nothing, not even that it took the start (it may never have run at all).
        if (spawnState.worker === 'silent') return
        steps.order.push('launch')
        spawnState.calls.push({ cmd: data.file, args: [...data.args], via: 'worker' })
        this.emit('message', { at: 'taken' })
        if (spawnState.worker === 'dies-after-taken') { this.emit('error', new Error('the thread crashed in the call')); this.emit('exit', 1); return }
        const say = (): void => {
          if (script.throwSync) this.emit('message', { at: 'error', message: script.throwSync.message })
          else if (script.emit === 'spawn') this.emit('message', { at: 'started' })
          else if (script.emit === 'error') this.emit('message', { at: 'error', message: script.error?.message ?? 'failed' })
        }
        if (script.delayMs) setTimeout(say, script.delayMs)
        else say()
      })
    }
    unref(): void {}
    terminate(): Promise<number> { return Promise.resolve(0) }
  }
  return { ...real, Worker, default: { ...real, Worker } }
})

vi.mock('child_process', () => ({
  spawn: (cmd: string, args: string[]) => {
    steps.order.push('launch')
    spawnState.calls.push({ cmd, args, via: 'here' })
    if (spawnState.script.throwSync) throw spawnState.script.throwSync
    const child = new EventEmitter() as EventEmitter & { unref: () => void }
    child.unref = () => { spawnState.unrefs += 1 }
    if (spawnState.script.emit === 'spawn') setImmediate(() => child.emit('spawn'))
    if (spawnState.script.emit === 'error') setImmediate(() => child.emit('error', spawnState.script.error))
    return child
  },
  execFile: vi.fn(),
  spawnSync: vi.fn(),
}))

// ── github-update ──────────────────────────────────────────────────────
const gh = vi.hoisted(() => ({
  release: { version: '2.1.1', tagName: 'v2.1.1', installerName: 'CCC-2.1.1.exe', installerUrl: 'https://h/CCC-2.1.1.exe', channel: 'beta' } as unknown,
  verified: { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.exe', sha256: 'a'.repeat(64) } as { path: string; sha256: string } | null,
  downloadError: null as Error | null,
  stillMatches: [] as boolean[],
  stillMatchesCalls: [] as string[],
  appImageResult: null as string | null,
  noexec: false,
  appImageVerifiers: [] as Array<((c: string) => Promise<boolean>) | undefined>,
}))

// Hoisted with the mock factory, which vitest lifts above the imports.
const { FakeIntegrityError } = vi.hoisted(() => ({
  FakeIntegrityError: class extends Error {
    constructor(m: string) { super(m); this.name = 'InstallerIntegrityError' }
  },
}))

vi.mock('../../../src/main/github-update', () => ({
  checkGitHubRelease: async () => { steps.order.push('check release'); return gh.release },
  downloadGitHubRelease: async (_tag: string, _asset: string, _url: unknown, hooks?: { onProgress?: (done: number, total: number | null) => void; onDigest?: () => void }) => {
    steps.order.push('download')
    for (const [done, total] of steps.progress) hooks?.onProgress?.(done, total)
    if (gh.downloadError) throw gh.downloadError
    // The download's own check of its digest, which the update says before it starts.
    hooks?.onDigest?.()
    return gh.verified
  },
  // The digest check of the update records itself: the order of an update is held through it.
  stillMatchesDigest: async (p: string) => {
    steps.order.push('digest check')
    gh.stillMatchesCalls.push(p)
    return gh.stillMatches.length ? gh.stillMatches.shift()! : true
  },
  prepareLinuxAppImageUpdate: async (p: string, _cur: string | undefined, verify?: (c: string) => Promise<boolean>) => {
    steps.order.push('prepare the AppImage')
    gh.appImageVerifiers.push(verify)
    return gh.appImageResult ?? p
  },
  isPathOnNoexecMount: () => gh.noexec,
  createInstallerDir: () => '/mock/dataDir/updates/ccc-upd-DEV',
  InstallerIntegrityError: FakeIntegrityError,
}))

// ── everything else the module pulls in ────────────────────────────────
const fsState = vi.hoisted(() => ({ accessThrows: false }))
const storeState = vi.hoisted(() => ({ isStoreBuild: false }))
vi.mock('fs', () => ({
  existsSync: () => true,
  readFileSync: () => '{"version":"2.1.1"}',
  copyFileSync: vi.fn(),
  mkdirSync: vi.fn(),
  accessSync: () => {
    if (fsState.accessThrows) throw new Error('EACCES: permission denied')
  },
  constants: { X_OK: 1 },
}))
// update-watcher owns the "an update was installed" bookkeeping and reaches for
// app.getAppPath()/hashes. Not what this suite is about.
vi.mock('../../../src/main/update-watcher', () => ({
  checkForUpdatesOnDemand: vi.fn(),
  markUpdateInstalled: vi.fn(),
  getProjectRootPath: () => '/mock/project',
  setSourcePathInRegistry: vi.fn(),
  // Present so the "no installer" branch is REACHABLE. Omitting these made
  // vitest throw "No export is defined on the mock" the moment a test drove
  // `gh.verified = null`, which is why nothing covered that path.
  isPackagedApp: () => true,
  hasSourcePath: () => false,
  // Same reason as the two above: the handlers call this on every update path,
  // so omitting it fails every test in the file rather than just the Store one.
  // Defaults to the direct-download build; the Store gate has its own suite.
  isStoreBuild: () => storeState.isStoreBuild,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn() }))
// What Setup is told on Windows is installer-arguments.test.ts's; here it is a fixed answer, so the cases do not depend on where this test runs.
vi.mock('../../../src/main/installer-arguments', () => ({
  updaterInstallerArguments: vi.fn((platform: string) => (platform === 'win32' ? ['--ccc-update'] : [])),
}))
// 2.1.3-beta.42 (WAIT42 PR 5): what the cover is told, as steps of the order (main's own sender, app-steps.ts, is held on its own).
vi.mock('../../../src/main/app-steps', () => ({
  sayStep: vi.fn((step: { step: string }) => { steps.order.push(`say ${step.step}`); steps.said.push(step); return true }),
}))
// The sessions a machine keeps, which an update lets go of on every system (sessions/quit-count.ts has its own suite).
vi.mock('../../../src/main/sessions/quit-count', () => ({ keptRemoteSessions: vi.fn(() => steps.keptRemote) }))
vi.mock('../../../src/main/pty-manager', () => ({ killAllPty: vi.fn(() => { steps.order.push('kill every PTY') }) }))
/** QSTALL40 (issue 808, round 3): the wait for node-pty's exit calls of the killed terminals (sessions/process-gone.ts, its own suite). `wait` null: none is
 *  left to wait for, as in every case that does not set it; the step is written only when there is one. */
const killed = vi.hoisted(() => ({ wait: null as null | (() => Promise<void>) }))
vi.mock('../../../src/main/sessions/process-gone', () => ({ killedEndsWait: () => { if (!killed.wait) return null; steps.order.push('wait for the killed terminals'); return killed.wait() } }))
// vm:B1f: the MCP server's note of the sessions an update hands over, by
// where in the steps it ran (kept out of steps.order, which the cases list).
vi.mock('../../../src/main/conductor-mcp-server', () => ({ noteUpdateHandOver: vi.fn(() => { steps.handOverNotedAt.push(steps.order.length) }) }))
// The session helper's two update calls (plan section B2), as steps.
vi.mock('../../../src/main/session-helper/app-wiring', () => ({
  // Async, as the real one is (it waits briefly for the ends it sent): the
  // kill must come only once it has settled.
  releaseHeldTerminalsForUpdate: vi.fn(async (choice?: unknown) => {
    steps.order.push('release held terminals')
    steps.choices.push(choice)
    if (steps.releaseThrows) throw new Error('the release failed')
    if (steps.releaseDelayMs > 0) await new Promise((r) => setTimeout(r, steps.releaseDelayMs))
    steps.order.push('released')
    return 2
  }),
  reclaimReleasedTerminals: vi.fn(() => { steps.order.push('reclaim released terminals') }),
  // What the update keeps, read before the hand-over starts (the cover says it before the work).
  keptThroughThisUpdate: vi.fn((choice?: unknown) => { steps.keptAsked.push(choice); return steps.keptNow }),
  sessionsKeptThroughUpdate: vi.fn((tabs: unknown) => {
    kept.asked.push(tabs)
    if (kept.throws) throw new Error('the helper is not there')
    return kept.answer
  }),
  localHandoverOutcomes: vi.fn(async (tabs: unknown) => { handover.localAsked.push(tabs); return handover.local }),
}))
vi.mock('../../../src/main/remote-helper/index', () => ({
  machineSystems: () => { handover.systemReads++; return [{ target: 'dev@win.example:22', windows: true }] },
  remoteHelperLiveness: async (target: unknown, ids: readonly string[]) => { handover.livenessAsked.push({ target, ids: [...ids] }); return handover.liveness },
  restoredTabStanding: (id: string, tab: unknown) => { handover.standingAsked.push({ id, tab }); return handover.standing },
}))
vi.mock('../../../src/main/credential-store', () => ({
  // One read of the credentials file; each key then answers from it.
  credentialReader: () => {
    handover.credentialReads++
    return (key: string) => { handover.credentialsAsked.push(key); return key === 'cfgS1' || key === 'cfgS2' ? 'the saved secret' : null }
  },
}))
// 2.1.3-beta.34 (freeze tracking): CONFIG hardened ahead, off the main
// thread, before anything is let go of or killed: a step of its own.
vi.mock('../../../src/main/account-profiles', () => ({
  hardenDirsAheadOfExit: vi.fn(async (dirs: string[]) => { steps.order.push(`harden ${dirs.join(', ')} ahead`); return 'done' }),
}))
vi.mock('../../../src/main/config-manager', () => ({
  getConfigDir: () => '/mock/CONFIG',
  readConfig: (name: string) => {
    handover.configReads++
    if (handover.configsThrow) throw new Error('configs')
    return name === 'configs' ? [
      { id: 'cfgS1', sessionType: 'ssh', sshConfig: { host: 'win.example', port: 22, username: 'dev', remotePath: 'C:/w' } },
      { id: 'cfgS2', sessionType: 'ssh', sshConfig: { host: 'win.example', port: 22, username: 'dev', remotePath: 'C:/w2' } },
    ] : null
  },
}))
vi.mock('../../../src/main/registry', () => ({ readRegistry: () => null, writeRegistry: () => true }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => '/mock/dataDir' }))
// The vision browser's end (hard-exit.ts runs it before app.exit, plan
// section C2), as a step. hard-exit.ts itself is the real one.
vi.mock('../../../src/main/vision-manager', () => ({ killSpawnedBrowser: vi.fn(() => { steps.order.push('end the vision browser') }) }))

import { logInfo } from '../../../src/main/debug-logger'
import { registerUpdateHandlers } from '../../../src/main/ipc/update-handlers'

const INSTALLER = '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.exe'

/**
 * What an update does and says before it ends anything (2.1.3-beta.42, WAIT42 PR 5): each step is said BEFORE its work, so a main process that is
 * then held still has the right word on the cover; the digest check of the downloaded installer stays before the hand-over of the sessions.
 */
const UP_TO_THE_DIGEST = ['say checking-release', 'check release', 'say downloading', 'download', 'say checking-download', 'digest check']
/** The same, to the word that opens the end of the sessions. */
const AHEAD = [...UP_TO_THE_DIGEST, 'say keeping']

function invoke(): Promise<unknown> {
  const fn = handlers.get('update:installAndRestart')
  if (!fn) throw new Error('handler not registered')
  return Promise.resolve(fn())
}

beforeEach(() => {
  handlers.clear()
  shownErrorBoxes.length = 0
  exitCalls.length = 0
  spawnState.calls.length = 0
  spawnState.script = { emit: 'spawn' }
  spawnState.worker = 'answers'
  spawnState.workers = []
  spawnState.made = 0
  spawnState.unrefs = 0
  gh.verified = { path: INSTALLER, sha256: 'a'.repeat(64) }
  gh.downloadError = null
  gh.stillMatches = []
  gh.stillMatchesCalls = []
  gh.appImageResult = null
  gh.noexec = false
  gh.appImageVerifiers = []
  fsState.accessThrows = false
  storeState.isStoreBuild = false
  steps.order.length = 0
  steps.releaseThrows = false
  steps.releaseDelayMs = 0
  steps.choices.length = 0
  steps.handOverNotedAt.length = 0
  steps.said.length = 0
  steps.progress.length = 0
  steps.keptAsked.length = 0
  steps.keptNow = 0
  steps.keptRemote = 0
  kept.asked.length = 0
  kept.answer = { agents: [], terminals: [] }
  kept.throws = false
  handover.localAsked.length = 0
  handover.local = new Map()
  handover.standingAsked.length = 0
  handover.standing = 'reattach'
  handover.credentialsAsked.length = 0
  handover.credentialReads = 0
  handover.configReads = 0
  handover.systemReads = 0
  handover.livenessAsked.length = 0
  handover.liveness = { outcome: 'verified', liveSessionIds: [] }
  handover.configsThrow = false
  registerUpdateHandlers()
})

describe('update:restoreOutcomes: the restore notice asks main what came of each restored tab (2.1.3-beta.34)', () => {
  const ask = (...args: unknown[]) => Promise.resolve(handlers.get('update:restoreOutcomes')!({ sender: {} }, ...args))

  it('is registered on the typed channel', async () => {
    const { IPC } = await import('../../../src/shared/ipc-channels')
    expect(IPC.UPDATE_RESTORE_OUTCOMES).toBe('update:restoreOutcomes')
    expect(handlers.has(IPC.UPDATE_RESTORE_OUTCOMES)).toBe(true)
  })

  it('the list read through the parser; local tabs asked of the session helper, an SSH tab of the route with its saved config; ids, outcomes and reasons back, nothing more', async () => {
    handover.local = new Map([['L1', 'kept'], ['L2', 'stopped']])
    handover.standing = 'windowsShell'
    const answer = await ask([
      { id: 'L1', where: 'local', terminal: false, cwd: 'C:/somewhere' },
      { id: 'L2', where: 'local', terminal: false },
      { id: 'L3', where: 'local', terminal: true },
      { id: 'S1', where: 'ssh', terminal: false, configId: 'cfgS1', provider: 'claude', marked: true, ssh: { host: 'elsewhere' } },
      { id: 'S2', where: 'ssh', terminal: false, configId: 'gone1' },
      { id: '../x', where: 'local', terminal: false },
    ])
    expect(answer).toEqual([
      { id: 'L1', outcome: 'kept' },
      { id: 'L2', outcome: 'stopped' },
      { id: 'L3', outcome: 'terminal' },
      { id: 'S1', outcome: 'sshWaits', reason: 'windowsShell' },
      { id: 'S2', outcome: 'sshWaits', reason: 'configGone' },
    ])
    expect(handover.localAsked).toEqual([[{ id: 'L1', terminal: false }, { id: 'L2', terminal: false }, { id: 'L3', terminal: true }]])
    // The route is asked with the SAVED block (the list's own block is not
    // read), its remote OS resolved by the machines added, and whether a
    // password is saved, as a stand-in, never the secret itself.
    expect(handover.standingAsked).toEqual([{ id: 'S1', tab: { ssh: { host: 'win.example', port: 22, username: 'dev', remotePath: 'C:/w', remoteOs: 'windows', password: 'saved' }, configId: 'cfgS1', provider: 'claude', marked: true } }])
    expect(JSON.stringify(handover.standingAsked)).not.toContain('the saved secret')
    expect(JSON.stringify(answer)).not.toContain('the saved secret')
    expect(handover.credentialsAsked.sort()).toEqual(['cfgS1', 'cfgS1_sudo'])
    // Nothing runs: no release, no kill, no launch.
    expect(steps.order).toEqual([])
  })

  it('a malformed list names no tab, and nothing is asked', async () => {
    for (const raw of [undefined, 'tabs', { id: 'L1' }]) await expect(ask(raw)).resolves.toEqual([])
    expect(handover.standingAsked).toEqual([])
  })

  it('the configs, the credentials file and the machines added are each read once for the whole list, not once for each tab (and not at all with no SSH tab)', async () => {
    handover.standing = 'reattach'
    await ask([
      { id: 'S1', where: 'ssh', terminal: false, configId: 'cfgS1' },
      { id: 'S2', where: 'ssh', terminal: false, configId: 'cfgS2' },
      { id: 'S3', where: 'ssh', terminal: false, configId: 'cfgS1' },
    ])
    expect(handover.standingAsked.map((a) => a.id)).toEqual(['S1', 'S2', 'S3'])
    expect([handover.configReads, handover.credentialReads, handover.systemReads]).toEqual([1, 1, 1])
    // Each tab's two keys were still asked of the one read.
    expect(handover.credentialsAsked.sort()).toEqual(['cfgS1', 'cfgS1', 'cfgS1_sudo', 'cfgS1_sudo', 'cfgS2', 'cfgS2_sudo'])
    handover.configReads = handover.credentialReads = handover.systemReads = 0
    await ask([{ id: 'L1', where: 'local', terminal: false }, { id: 'S9', where: 'ssh', terminal: true, configId: 'cfgS1' }])
    expect([handover.configReads, handover.credentialReads, handover.systemReads]).toEqual([0, 0, 0])
  })

  it('a tab with the mark that would go back to its holder is asked of its machine once (the machine and tabs from the SAVED configs): a holder it no longer names reads as Session ended', async () => {
    handover.standing = 'reattach'
    handover.liveness = { outcome: 'verified', liveSessionIds: ['S1'] }
    const answer = await ask([
      { id: 'S1', where: 'ssh', terminal: false, configId: 'cfgS1', marked: true },
      { id: 'S2', where: 'ssh', terminal: false, configId: 'cfgS2', marked: true },
      { id: 'S3', where: 'ssh', terminal: false, configId: 'cfgS1' },
    ])
    expect(handover.livenessAsked).toEqual([{ target: { host: 'win.example', port: 22, username: 'dev' }, ids: ['S1', 'S2'] }])
    expect(answer).toEqual([
      { id: 'S1', outcome: 'reattach' },
      { id: 'S2', outcome: 'sshWaits', reason: 'sessionEnded' },
      { id: 'S3', outcome: 'reattach' },
    ])
    // A machine that did not answer: each reads as kept.
    handover.liveness = { outcome: 'unverified', liveSessionIds: [] }
    await expect(ask([{ id: 'S2', where: 'ssh', terminal: false, configId: 'cfgS2', marked: true }])).resolves.toEqual([{ id: 'S2', outcome: 'reattach' }])
    // No tab with the mark: nothing is asked of a machine.
    handover.livenessAsked.length = 0
    await ask([{ id: 'S3', where: 'ssh', terminal: false, configId: 'cfgS1' }])
    expect(handover.livenessAsked).toEqual([])
  })

  it('a read that fails gives what holds without it: an SSH tab reads as not kept', async () => {
    handover.configsThrow = true
    await expect(ask([{ id: 'S1', where: 'ssh', terminal: false, configId: 'cfgS1' }])).resolves.toEqual([{ id: 'S1', outcome: 'sshWaits', reason: 'notKept' }])
  })
})

describe('update:sessionsKept: the update dialog asks main which open tabs an update keeps', () => {
  const ask = (...args: unknown[]) => Promise.resolve(handlers.get('update:sessionsKept')!({ sender: {} }, ...args))
  async function on(platform: NodeJS.Platform, run: () => Promise<void>): Promise<void> {
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try {
      await run()
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  }

  it('is registered on the typed channel', async () => {
    const { IPC } = await import('../../../src/shared/ipc-channels')
    expect(IPC.UPDATE_SESSIONS_KEPT).toBe('update:sessionsKept')
    expect(handlers.has(IPC.UPDATE_SESSIONS_KEPT)).toBe(true)
  })

  it("on Windows: the session helper's ids for the tabs asked about, the question read through the parser (ids only, each once), ids back", async () => {
    await on('win32', async () => {
      kept.answer = { agents: ['a1'], terminals: ['t1'] }
      await expect(ask({ agents: ['a1', 'a2', 'a1', '../x', 7], terminals: ['t1', 'a2'], extra: 'ignored' })).resolves.toEqual({ agents: ['a1'], terminals: ['t1'] })
      expect(kept.asked).toEqual([{ agents: ['a1', 'a2'], terminals: ['t1'] }])
      // Nothing runs: no release, no kill, no launch.
      expect(steps.order).toEqual([])
    })
  })

  it('on Windows: a malformed question is a question about no tab', async () => {
    await on('win32', async () => {
      await ask('not a question')
      await ask()
      expect(kept.asked).toEqual([{ agents: [], terminals: [] }, { agents: [], terminals: [] }])
    })
  })

  it('on Windows: a question main cannot answer reads as nothing kept, and is logged', async () => {
    await on('win32', async () => {
      kept.throws = true
      await expect(ask({ agents: ['a1'], terminals: [] })).resolves.toEqual({ agents: [], terminals: [] })
    })
  })

  it('on macOS and Linux an update keeps no held session: nothing kept, and the helper is not asked', async () => {
    for (const platform of ['darwin', 'linux'] as const) {
      await on(platform, async () => {
        kept.answer = { agents: ['a1'], terminals: ['t1'] }
        await expect(ask({ agents: ['a1'], terminals: ['t1'] })).resolves.toEqual({ agents: [], terminals: [] })
      })
    }
    expect(kept.asked).toEqual([])
  })
})

describe('Microsoft Store builds do not self-update', () => {
  // The Store owns updates for an MSIX install. Offering one would download an
  // NSIS installer the package container cannot run, and shipping a
  // self-updater in a Store app fails certification.
  it('reports no update available, so the UI never offers one', async () => {
    storeState.isStoreBuild = true
    const check = handlers.get('update:check')!
    await expect(Promise.resolve(check())).resolves.toEqual({ state: 'none' })
  })

  it('refuses to install even when invoked directly, bypassing the UI', async () => {
    storeState.isStoreBuild = true
    await expect(invoke()).rejects.toThrow(/Microsoft Store/i)
    // Nothing was launched: the refusal happens before any spawn.
    expect(spawnState.calls).toHaveLength(0)
  })

  it('still updates normally in the direct-download build', async () => {
    storeState.isStoreBuild = false
    await expect(invoke()).resolves.toBe(true)
  })
})

describe('update:installAndRestart — launch handshake', () => {
  it('waits for the child to start before exiting the app', async () => {
    await expect(invoke()).resolves.toBe(true)
    expect(spawnState.calls).toHaveLength(1)
    expect(spawnState.calls[0].cmd).toBe(INSTALLER)
    expect(exitCalls).toEqual([0])
  })

  it('does NOT exit, and tells the user, when the launch fails asynchronously', async () => {
    // spawn reports EACCES/ENOENT only via an async 'error' event. Without the
    // handshake, app.exit(0) runs first and the user is left with every PTY
    // dead, no running app, and nothing on screen. Worse: with no 'error'
    // listener the event is an UNCAUGHT EXCEPTION in the main process.
    spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
    await expect(invoke()).rejects.toThrow(/EACCES/)
    expect(exitCalls).toEqual([])
    expect(shownErrorBoxes).toHaveLength(1)
    expect(shownErrorBoxes[0][0]).toMatch(/could not be launched/i)
  })

  it('names the staged installer path so the user can run it by hand', async () => {
    // #174 moved staging out of ~/Downloads into a deliberately unpredictable
    // directory. Without this the user has nothing to fall back on.
    spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
    await expect(invoke()).rejects.toThrow()
    expect(shownErrorBoxes[0][1]).toContain(INSTALLER)
  })

  it('surfaces a synchronous spawn throw the same way', async () => {
    spawnState.script = { emit: 'nothing', throwSync: new Error('spawn UNKNOWN') }
    await expect(invoke()).rejects.toThrow(/UNKNOWN/)
    expect(exitCalls).toEqual([])
    expect(shownErrorBoxes).toHaveLength(1)
  })

  it('uses `open` for a macOS .dmg, and waits for it too', async () => {
    gh.verified = { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1-mac.dmg', sha256: 'a'.repeat(64) }
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    try {
      spawnState.script = { emit: 'error', error: new Error('open failed') }
      await expect(invoke()).rejects.toThrow(/open failed/)
      expect(spawnState.calls[0].cmd).toBe('open')
      // The whole point: the darwin branch was the one left without a handshake
      // or an 'error' listener, so this failure used to crash the main process.
      expect(exitCalls).toEqual([])
      expect(shownErrorBoxes).toHaveLength(1)
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  })
})

describe('update:installAndRestart — verification', () => {
  it('re-hashes the installer immediately before launching it', async () => {
    await invoke()
    expect(gh.stillMatchesCalls).toContain(INSTALLER)
  })

  it('aborts without launching when the file changed after verification', async () => {
    gh.stillMatches = [false]
    await expect(invoke()).rejects.toThrow(/changed on disk/)
    expect(spawnState.calls).toHaveLength(0)
    expect(exitCalls).toEqual([])
  })

  it('re-hashes the AppImage COPY, not just the staged original', async () => {
    // prepareLinuxAppImageUpdate copies the AppImage somewhere else, so the file
    // that was verified is not the file that gets spawned. Checking only the
    // staged original leaves everything between the copy and the launch
    // unverified (#174 adversarial review).
    const staged = '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage'
    const parked = '/mock/dataDir/bin/CCC-2.1.1.AppImage'
    gh.verified = { path: staged, sha256: 'a'.repeat(64) }
    gh.appImageResult = parked
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    try {
      await invoke()
      expect(gh.stillMatchesCalls).toContain(parked)
      expect(spawnState.calls[0].cmd).toBe(parked)
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  })

  it('hands prepareLinuxAppImageUpdate a verifier so the copy is checked BEFORE it lands', async () => {
    // Without the passthrough the copy is only checked after it has already
    // overwritten the user's installed AppImage — detect, not prevent.
    const staged = '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage'
    gh.verified = { path: staged, sha256: 'a'.repeat(64) }
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    try {
      await invoke()
      expect(gh.appImageVerifiers).toHaveLength(1)
      expect(typeof gh.appImageVerifiers[0]).toBe('function')
      // And it really is the digest check, bound to the verified hash.
      gh.stillMatchesCalls = []
      await gh.appImageVerifiers[0]!('/some/candidate')
      expect(gh.stillMatchesCalls).toEqual(['/some/candidate'])
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  })

  it('aborts when the AppImage copy does not match the verified digest', async () => {
    const staged = '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage'
    gh.verified = { path: staged, sha256: 'a'.repeat(64) }
    gh.appImageResult = '/mock/dataDir/bin/CCC-2.1.1.AppImage'
    gh.stillMatches = [true, false] // staged ok, copy not
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    try {
      await expect(invoke()).rejects.toThrow(/does not match the verified installer/)
      expect(spawnState.calls).toHaveLength(0)
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  })

  it('tells the user when a local STORAGE failure stopped the download', async () => {
    // A disk-full mkdtemp or an unwritable data dir raises a plain Error, which
    // is not an InstallerIntegrityError -- so before this it reached the user
    // through NO channel at all: the overlay vanished and nothing was shown.
    // A wrong message became silence, which is worse.
    gh.downloadError = new Error('Could not prepare a private folder to download the update into: ENOSPC')
    await expect(invoke()).rejects.toThrow(/ENOSPC/)
    expect(shownErrorBoxes).toHaveLength(1)
    expect(shownErrorBoxes[0][0]).toMatch(/could not be downloaded/i)
    expect(shownErrorBoxes[0][1]).toContain('ENOSPC')
  })

  it('tells the user when no installer could be found at all', async () => {
    gh.verified = null
    await expect(invoke()).rejects.toThrow(/Installer not found/)
    expect(shownErrorBoxes).toHaveLength(1)
    expect(spawnState.calls).toHaveLength(0)
  })

  it('aborts before killing the PTYs when the AppImage is not executable', async () => {
    // The round-1 guard: spawn reports EACCES only asynchronously, and the
    // single-instance lock means we cannot test-launch first, so this has to fail
    // BEFORE the terminals are killed.
    gh.verified = { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage', sha256: 'a'.repeat(64) }
    fsState.accessThrows = true
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    try {
      await expect(invoke()).rejects.toThrow(/not executable/)
      expect(spawnState.calls).toHaveLength(0)
      expect(exitCalls).toEqual([])
      // This block sits OUTSIDE the launch try/catch, so without its own dialog
      // the abort reaches the user through nothing at all.
      expect(shownErrorBoxes).toHaveLength(1)
      expect(shownErrorBoxes[0][0]).toMatch(/could not be launched/i)
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  })

  it('aborts before killing the PTYs when the AppImage is on a noexec mount', async () => {
    // accessSync inspects permission BITS, not the mount, so a chmod'd AppImage
    // on a noexec filesystem passes that check and still fails execve.
    gh.verified = { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage', sha256: 'a'.repeat(64) }
    gh.noexec = true
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    try {
      await expect(invoke()).rejects.toThrow(/noexec/)
      expect(spawnState.calls).toHaveLength(0)
      expect(shownErrorBoxes).toHaveLength(1)
      expect(shownErrorBoxes[0][1]).toMatch(/noexec/)
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  })

  it('a start made here (the worker failed before it took it) unrefs the child so it outlives the app', async () => {
    spawnState.worker = 'fails-first'
    await invoke()
    expect(spawnState.calls.map((c) => c.via)).toEqual(['here'])
    expect(spawnState.unrefs).toBe(1)
  })

  it('shows the integrity dialog, and only that one, on an integrity failure', async () => {
    // The download-time integrity dialog fires before the launch try/catch, so
    // it must not be joined by a second "could not be launched" box.
    gh.downloadError = new FakeIntegrityError('CCC-2.1.1.exe has no verified SHA-256 in release v2.1.1')
    await expect(invoke()).rejects.toThrow(/no verified SHA-256/)
    expect(shownErrorBoxes).toHaveLength(1)
    expect(shownErrorBoxes[0][0]).toMatch(/integrity check failed/i)
    expect(spawnState.calls).toHaveLength(0)
  })
})

describe('update:installAndRestart — held terminals keep running through an update on Windows (plan section B2)', () => {
  async function on(platform: NodeJS.Platform, run: () => Promise<void>): Promise<void> {
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try {
      await run()
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  }

  it('on Windows: the held terminals are let go of before every PTY is killed, and the app exits after the launch', async () => {
    await on('win32', async () => {
      steps.releaseDelayMs = 20 // a release that takes a while: the kill still waits for it
      await expect(invoke()).resolves.toBe(true)
      expect(steps.order).toEqual([...AHEAD, 'harden /mock/CONFIG ahead', 'release held terminals', 'released', 'kill every PTY', 'say opening-setup', 'launch', 'end the vision browser', 'exit'])
    })
  })

  it('the MCP server notes the sessions it hands over once, after the let-go and just before every PTY is killed (vm:B1f)', async () => {
    await on('win32', async () => {
      await expect(invoke()).resolves.toBe(true)
      expect(steps.order.indexOf('kill every PTY')).toBe(AHEAD.length + 3)
      expect(steps.handOverNotedAt).toEqual([AHEAD.length + 3])
    })
  })

  it('on macOS and Linux: they are never let go of, and end with the kill as before', async () => {
    await on('darwin', async () => {
      gh.verified = { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1-mac.dmg', sha256: 'a'.repeat(64) }
      await expect(invoke()).resolves.toBe(true)
      expect(steps.order).toEqual([...AHEAD, 'harden /mock/CONFIG ahead', 'kill every PTY', 'say opening-setup', 'launch', 'end the vision browser', 'exit'])
    })
    steps.order.length = 0
    await on('linux', async () => {
      gh.verified = { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage', sha256: 'a'.repeat(64) }
      await expect(invoke()).resolves.toBe(true)
      // On Linux the AppImage is prepared (and its copy checked) after the digest check and before anything is ended.
      expect(steps.order).toEqual([...UP_TO_THE_DIGEST, 'prepare the AppImage', 'say keeping', 'harden /mock/CONFIG ahead', 'kill every PTY', 'say opening-setup', 'launch', 'end the vision browser', 'exit'])
    })
  })

  it('a launch that fails on Windows: what was let go of is kept for its tab, then the error box, and the app stays', async () => {
    await on('win32', async () => {
      steps.releaseDelayMs = 20 // a release that takes a while: the kill still waits for it
      spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
      await expect(invoke()).rejects.toThrow(/EACCES/)
      expect(steps.order).toEqual([...AHEAD, 'harden /mock/CONFIG ahead', 'release held terminals', 'released', 'kill every PTY', 'say opening-setup', 'launch', 'reclaim released terminals', 'error box'])
      expect(exitCalls).toEqual([])
      expect(shownErrorBoxes).toHaveLength(1)
      expect(shownErrorBoxes[0][0]).toMatch(/could not be launched/i)
    })
  })

  it('a launch that fails on macOS or Linux keeps nothing: nothing was let go of', async () => {
    for (const [platform, file] of [['darwin', 'CCC-2.1.1-mac.dmg'], ['linux', 'CCC-2.1.1.AppImage']] as const) {
      steps.order.length = 0
      shownErrorBoxes.length = 0
      await on(platform, async () => {
        gh.verified = { path: `/mock/dataDir/updates/ccc-upd-XYZ/${file}`, sha256: 'a'.repeat(64) }
        spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
        await expect(invoke()).rejects.toThrow(/EACCES/)
        const prepared = platform === 'linux' ? ['prepare the AppImage'] : []
        expect(steps.order).toEqual([...UP_TO_THE_DIGEST, ...prepared, 'say keeping', 'harden /mock/CONFIG ahead', 'kill every PTY', 'say opening-setup', 'launch', 'error box'])
      })
    }
  })

  it('a release that throws stops nothing: the update goes ahead, and what it did not let go of ends with the kill', async () => {
    await on('win32', async () => {
      steps.releaseThrows = true
      await expect(invoke()).resolves.toBe(true)
      expect(steps.order).toEqual([...AHEAD, 'harden /mock/CONFIG ahead', 'release held terminals', 'kill every PTY', 'say opening-setup', 'launch', 'end the vision browser', 'exit'])
      expect(shownErrorBoxes).toHaveLength(0)
    })
  })

  it('the choice made at the update dialog reaches the release: only "Close sessions" (discarded: true) is a discard; no choice, or anything else sent, is Save (section B3, PR review)', async () => {
    const invokeWith = (...args: unknown[]) => Promise.resolve(handlers.get('update:installAndRestart')!({ sender: {} }, ...args))
    await on('win32', async () => {
      const cases: Array<[unknown[], boolean]> = [
        [[{ discarded: true }], true],
        [[], false],
        [[{ discarded: false }], false],
        [[{ discarded: 'true' }], false],
        [[{ discarded: 1 }], false],
        [['discarded'], false],
        [[null], false],
      ]
      for (const [args, discarded] of cases) {
        steps.choices.length = 0
        await expect(invokeWith(...args)).resolves.toBe(true)
        expect(steps.choices, JSON.stringify(args)).toEqual([{ discarded }])
      }
    })
  })

  it('a download or verification that fails lets go of nothing: no PTY is touched', async () => {
    await on('win32', async () => {
      gh.stillMatches = [false]
      await expect(invoke()).rejects.toThrow(/changed on disk/)
      // The digest check stands BEFORE anything is ended: a file that is refused is refused with every session still running, so there is no
      // word of the sessions, no hardening, no release, no kill and no start after it.
      expect(steps.order).toEqual([...UP_TO_THE_DIGEST, 'error box'])
    })
  })
})

describe('update:installAndRestart — the vision browser ends with the app (plan section C2)', () => {
  async function on(platform: NodeJS.Platform, run: () => Promise<void>): Promise<void> {
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try {
      await run()
    } finally {
      Object.defineProperty(process, 'platform', { value: original, configurable: true })
    }
  }

  it('the browser is ended once the installer has started, just before app.exit, on every OS', async () => {
    const cases: Array<[NodeJS.Platform, string]> = [['win32', 'CCC-2.1.1.exe'], ['darwin', 'CCC-2.1.1-mac.dmg'], ['linux', 'CCC-2.1.1.AppImage']]
    for (const [platform, file] of cases) {
      steps.order.length = 0
      exitCalls.length = 0
      await on(platform, async () => {
        gh.verified = { path: `/mock/dataDir/updates/ccc-upd-XYZ/${file}`, sha256: 'a'.repeat(64) }
        await expect(invoke()).resolves.toBe(true)
      })
      const order = steps.order
      expect(order.filter((s) => s === 'end the vision browser'), platform).toHaveLength(1)
      expect(order.slice(-3), platform).toEqual(['launch', 'end the vision browser', 'exit'])
      expect(exitCalls, platform).toEqual([0])
    }
  })

  it('a launch that fails leaves the browser running: the app stays, and so does vision', async () => {
    await on('win32', async () => {
      spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
      await expect(invoke()).rejects.toThrow(/EACCES/)
    })
    expect(steps.order).not.toContain('end the vision browser')
    expect(exitCalls).toEqual([])
  })
})

// QSTALL40 (issue 808, round 3): app.exit skips will-quit, so the hold that lets node-pty's exit calls run before Node's teardown is not on this path. An abort
// there would leave the old process up under Windows Error Reporting while the installer runs. The wait is the hold's own, with its own bound (1 s).
// It comes before the new version is started: after it, the new AppImage on Linux started up to 1 s before the old
// process let go of the single-instance lock, could not take it, and ended, so the update was installed and nothing ran.
describe('update:installAndRestart — the new version starts once the terminals it killed have ended', () => {
  beforeEach(() => { steps.order.length = 0; exitCalls.length = 0 })
  afterEach(() => { killed.wait = null })
  const platformNow = process.platform

  it.each([
    ['win32', 'CCC-2.1.1-win.exe'],
    ['darwin', 'CCC-2.1.1-mac.dmg'],
    ['linux', 'CCC-2.1.1.AppImage'],
  ])('%s: after the kill and before the new version is started; nothing waits between its start and the exit', async (platform, file) => {
    const release = platform === 'win32' ? ['release held terminals', 'released'] : []
    const prepared = platform === 'linux' ? ['prepare the AppImage'] : []
    const upTo = [...UP_TO_THE_DIGEST, ...prepared, 'say keeping', 'harden /mock/CONFIG ahead', ...release, 'kill every PTY', 'wait for the killed terminals']
    let ended!: () => void
    killed.wait = () => new Promise<void>((resolve) => { ended = resolve })
    gh.verified = { path: `/mock/dataDir/updates/ccc-upd-XYZ/${file}`, sha256: 'a'.repeat(64) }
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try {
      const install = invoke()
      await vi.waitFor(() => expect(steps.order).toContain('wait for the killed terminals'))
      await new Promise((r) => setTimeout(r, 20))
      expect(steps.order, 'nothing after it while it waits').toEqual(upTo)
      expect(exitCalls).toEqual([])
      ended()
      await expect(install).resolves.toBe(true)
      expect(steps.order).toEqual([...upTo, 'say opening-setup', 'launch', 'end the vision browser', 'exit'])
      expect(exitCalls).toEqual([0])
    } finally {
      Object.defineProperty(process, 'platform', { value: platformNow, configurable: true })
    }
  })

  it('a wait that fails skips nothing of the install, and shows no error: the installer starts and the app exits', async () => {
    for (const wait of [() => Promise.reject(new Error('no')), () => { throw new Error('no') }]) {
      steps.order.length = 0
      exitCalls.length = 0
      shownErrorBoxes.length = 0
      killed.wait = wait
      await expect(invoke()).resolves.toBe(true)
      expect(steps.order.slice(-5)).toEqual(['wait for the killed terminals', 'say opening-setup', 'launch', 'end the vision browser', 'exit'])
      expect(exitCalls).toEqual([0])
      expect(shownErrorBoxes).toEqual([])
    }
  })

  it('an installer that does not start after the wait: the error is shown and the app stays, as without one', async () => {
    killed.wait = () => Promise.resolve()
    spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
    await expect(invoke()).rejects.toThrow(/EACCES/)
    const order = steps.order
    expect(order.indexOf('wait for the killed terminals')).toBeLessThan(order.indexOf('launch'))
    expect(order.at(-1)).toBe('error box')
    expect(exitCalls).toEqual([])
  })
})

describe('update:installAndRestart — the steps it tells the cover (2.1.3-beta.42, WAIT42 PR 5, #823)', () => {
  async function on(platform: NodeJS.Platform, run: () => Promise<void>): Promise<void> {
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try { await run() } finally { Object.defineProperty(process, 'platform', { value: original, configurable: true }) }
  }

  it('says the steps in their order, each BEFORE the work it names: the re-check, the download, the check of it, the sessions, the start', async () => {
    await on('win32', async () => {
      steps.keptNow = 5
      await expect(invoke()).resolves.toBe(true)
      expect(steps.said).toEqual([
        { step: 'checking-release' },
        { step: 'downloading', done: 0, total: null },
        { step: 'checking-download' },
        { step: 'keeping', kept: 5 },
        { step: 'opening-setup' },
      ])
      // Before, never after: the word of a step stands ahead of the marker of its own work.
      const at = (m: string): number => steps.order.indexOf(m)
      expect(at('say checking-release')).toBeLessThan(at('check release'))
      expect(at('say downloading')).toBeLessThan(at('download'))
      expect(at('say checking-download')).toBeLessThan(at('digest check'))
      expect(at('say keeping')).toBeLessThan(at('harden /mock/CONFIG ahead'))
      expect(at('say opening-setup')).toBeLessThan(at('launch'))
    })
  })

  it('what the download reads is said as it comes (the whole bytes, the length the server gave), and a length that cannot be right is no length', async () => {
    steps.progress = [[10_000_000, 152_000_000], [76_000_000, 152_000_000], [90_000_000, null], [200_000_000, 152_000_000], [5, 0]]
    await expect(invoke()).resolves.toBe(true)
    const down = steps.said.filter((x) => (x as { step: string }).step === 'downloading')
    expect(down).toEqual([
      { step: 'downloading', done: 0, total: null },
      { step: 'downloading', done: 10_000_000, total: 152_000_000 },
      { step: 'downloading', done: 76_000_000, total: 152_000_000 },
      { step: 'downloading', done: 90_000_000, total: null },
      // More read than the server said: no length, never a number the window would drop
      { step: 'downloading', done: 200_000_000, total: null },
      { step: 'downloading', done: 5, total: null },
    ])
  })

  it('the sessions step carries what the update keeps, read before the hand-over starts, and none on macOS and Linux', async () => {
    await on('win32', async () => {
      steps.keptNow = 3
      await expect(invoke()).resolves.toBe(true)
      expect(steps.said).toContainEqual({ step: 'keeping', kept: 3 })
      expect(steps.keptAsked).toEqual([{ discarded: false }])
      expect(steps.order.indexOf('say keeping')).toBeLessThan(steps.order.indexOf('release held terminals'))
    })
    for (const platform of ['darwin', 'linux'] as const) {
      steps.said.length = 0
      steps.keptAsked.length = 0
      await on(platform, async () => {
        gh.verified = { path: `/mock/dataDir/updates/ccc-upd-XYZ/${platform === 'darwin' ? 'CCC-2.1.1-mac.dmg' : 'CCC-2.1.1.AppImage'}`, sha256: 'a'.repeat(64) }
        steps.keptNow = 7
        await expect(invoke()).resolves.toBe(true)
        expect(steps.said, platform).toContainEqual({ step: 'keeping', kept: 0 })
        expect(steps.keptAsked, platform).toEqual([])
      })
    }
  })

  it('the count is asked with the choice made at the update dialog: "Close sessions" is asked as discarded, and the step says what the count answers', async () => {
    await on('win32', async () => {
      steps.keptNow = 4
      await expect(Promise.resolve(handlers.get('update:installAndRestart')!({ sender: {} }, { discarded: true }))).resolves.toBe(true)
      expect(steps.keptAsked).toEqual([{ discarded: true }])
      expect(steps.said).toContainEqual({ step: 'keeping', kept: 4 })
    })
  })

  // The count the cover says is the count the update dialog just showed (KeepRunningDialog's keptCount): the sessions their machine keeps, which
  // an update lets go of on every system and whichever way it is answered, plus the local ones this update hands to the session helper.
  it('the sessions step counts the sessions their machine keeps as well as the local ones held: the number the update dialog showed', async () => {
    await on('win32', async () => {
      steps.keptNow = 3 // here
      steps.keptRemote = 2 // SSH Persistent tabs
      await expect(invoke()).resolves.toBe(true)
      expect(steps.said).toContainEqual({ step: 'keeping', kept: 5 })
    })
  })

  it('on macOS and Linux nothing local is let go of, but a session its machine keeps still is: its count is said', async () => {
    for (const platform of ['darwin', 'linux'] as const) {
      steps.said.length = 0
      await on(platform, async () => {
        gh.verified = { path: `/mock/dataDir/updates/ccc-upd-XYZ/${platform === 'darwin' ? 'CCC-2.1.1-mac.dmg' : 'CCC-2.1.1.AppImage'}`, sha256: 'a'.repeat(64) }
        steps.keptNow = 7
        steps.keptRemote = 2
        await expect(invoke()).resolves.toBe(true)
        expect(steps.said, platform).toContainEqual({ step: 'keeping', kept: 2 })
      })
    }
  })

  it('with Close sessions the local ones are ended (none kept here) and the sessions their machine keeps still stand: they are said', async () => {
    await on('win32', async () => {
      steps.keptNow = 0 // what the real count answers for { discarded: true }
      steps.keptRemote = 2
      await expect(Promise.resolve(handlers.get('update:installAndRestart')!({ sender: {} }, { discarded: true }))).resolves.toBe(true)
      expect(steps.said).toContainEqual({ step: 'keeping', kept: 2 })
    })
  })

  it('a download that fails says no word of the sessions or of Setup, and ends nothing', async () => {
    gh.downloadError = new Error('network down')
    await expect(invoke()).rejects.toThrow(/network down/)
    expect(steps.said).toEqual([{ step: 'checking-release' }, { step: 'downloading', done: 0, total: null }])
    expect(steps.order).not.toContain('kill every PTY')
  })

  it('a launch that fails leaves the last word as it was said (Opening Setup) and the error box follows: the window drops the cover with the app staying', async () => {
    spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
    await expect(invoke()).rejects.toThrow(/EACCES/)
    expect(steps.said.at(-1)).toEqual({ step: 'opening-setup' })
    expect(exitCalls).toEqual([])
  })

  it('logs ONE line with the time of each step, so the next real update gives the numbers', async () => {
    vi.mocked(logInfo).mockClear()
    await expect(invoke()).resolves.toBe(true)
    const lines = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[update] step times'))
    expect(lines).toHaveLength(1)
    for (const name of ['check', 'download', 'digest', 'hand-over', 'start']) expect(lines[0], name).toMatch(new RegExp(`${name} \\d+ ms`))
  })

  it('an update that fails BEFORE the launch logs the same one line too (failed), with the steps it got through, and a launch that fails logs it once', async () => {
    gh.downloadError = new Error('network down')
    vi.mocked(logInfo).mockClear()
    await expect(invoke()).rejects.toThrow(/network down/)
    const early = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[update] step times'))
    expect(early).toHaveLength(1)
    expect(early[0]).toMatch(/step times \(failed\):/)
    for (const name of ['check', 'download', 'digest', 'hand-over', 'start']) expect(early[0], name).toMatch(new RegExp(`${name} \\d+ ms`))
    gh.downloadError = null
    spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
    vi.mocked(logInfo).mockClear()
    await expect(invoke()).rejects.toThrow(/EACCES/)
    const late = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[update] step times'))
    expect(late).toHaveLength(1)
    expect(late[0]).toMatch(/step times \(failed\):/)
  })
})

describe('update:installAndRestart — the start of the installer is made by a worker thread, never without its answer (2.1.3-beta.42, WAIT42 PR 5, #823)', () => {
  async function on(platform: NodeJS.Platform, run: () => Promise<void>): Promise<void> {
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    try { await run() } finally { Object.defineProperty(process, 'platform', { value: original, configurable: true }) }
  }
  afterEach(async () => {
    vi.useRealTimers()
    // A worker the case left without an answer holds the latch of the update (by design): end every thread, so the next case starts free.
    for (const w of spawnState.workers) w.emit('exit', 0)
    await new Promise((r) => setTimeout(r, 0))
  })

  it('the program and its arguments are main\'s alone: the installer\'s path on Windows, open and the image on macOS, the AppImage itself on Linux, each by the worker', async () => {
    await on('win32', async () => {
      await expect(invoke()).resolves.toBe(true)
      expect(spawnState.calls).toEqual([{ cmd: INSTALLER, args: ['--ccc-update'], via: 'worker' }])
    })
    spawnState.calls.length = 0
    await on('darwin', async () => {
      gh.verified = { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1-mac.dmg', sha256: 'a'.repeat(64) }
      await expect(invoke()).resolves.toBe(true)
      expect(spawnState.calls).toEqual([{ cmd: 'open', args: ['/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1-mac.dmg'], via: 'worker' }])
    })
    spawnState.calls.length = 0
    await on('linux', async () => {
      gh.verified = { path: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage', sha256: 'a'.repeat(64) }
      await expect(invoke()).resolves.toBe(true)
      expect(spawnState.calls).toEqual([{ cmd: '/mock/dataDir/updates/ccc-upd-XYZ/CCC-2.1.1.AppImage', args: [], via: 'worker' }])
    })
  })

  it('Setup is told it is an update on Windows only: macOS and Linux start as they always did, and the arguments are asked for by the platform alone', async () => {
    const { updaterInstallerArguments } = await import('../../../src/main/installer-arguments')
    const asked = vi.mocked(updaterInstallerArguments)
    asked.mockClear()
    await on('win32', async () => {
      await expect(invoke()).resolves.toBe(true)
      expect(asked).toHaveBeenCalledWith('win32')
      expect(spawnState.calls[0].args).toEqual(['--ccc-update'])
    })
    for (const [platform, file] of [['darwin', 'CCC-2.1.1-mac.dmg'], ['linux', 'CCC-2.1.1.AppImage']] as const) {
      spawnState.calls.length = 0
      await on(platform, async () => {
        gh.verified = { path: `/mock/dataDir/updates/ccc-upd-XYZ/${file}`, sha256: 'a'.repeat(64) }
        await expect(invoke()).resolves.toBe(true)
        expect(spawnState.calls[0].args).toEqual(platform === 'darwin' ? [`/mock/dataDir/updates/ccc-upd-XYZ/${file}`] : [])
      })
    }
  })

  it('A WORKER THAT NEVER ANSWERS NEVER LEADS TO app.exit: at 30 s the app still waits (the last word Opening Setup), at 2 minutes the error box names the installer\'s path, what was let go of is taken back, and the app stays', async () => {
    vi.useFakeTimers()
    await on('win32', async () => {
      spawnState.script = { emit: 'nothing' }
      let outcome = 'pending'
      const install = invoke()
      install.then(() => { outcome = 'resolved' }, () => { outcome = 'rejected' })
      await vi.advanceTimersByTimeAsync(30_000)
      expect(outcome).toBe('pending')
      expect(exitCalls).toEqual([])
      expect(shownErrorBoxes).toEqual([])
      expect(steps.order).not.toContain('reclaim released terminals')
      expect(steps.said.at(-1)).toEqual({ step: 'opening-setup' })
      await vi.advanceTimersByTimeAsync(89_999)
      expect(outcome).toBe('pending')
      await vi.advanceTimersByTimeAsync(1)
      await expect(install).rejects.toThrow(/did not answer/i)
      expect(exitCalls).toEqual([])
      expect(shownErrorBoxes).toHaveLength(1)
      expect(shownErrorBoxes[0][0]).toMatch(/could not be launched/i)
      expect(shownErrorBoxes[0][1]).toContain(INSTALLER)
      expect(steps.order.slice(-2)).toEqual(['reclaim released terminals', 'error box'])
      expect(steps.order).not.toContain('end the vision browser')
    })
  })

  it('a second press meanwhile is refused and nothing is started twice, not at 30 s and not after the box either, until the worker has answered or is gone', async () => {
    vi.useFakeTimers()
    await on('win32', async () => {
      spawnState.script = { emit: 'nothing' }
      const first = invoke()
      first.catch(() => {})
      await vi.advanceTimersByTimeAsync(30_000)
      await expect(invoke()).rejects.toThrow(/already in progress/)
      await vi.advanceTimersByTimeAsync(90_000)
      await expect(first).rejects.toThrow()
      // The box is shown and the first call is over, but its worker has not answered: a second start would be a second Setup.
      await expect(invoke()).rejects.toThrow(/already in progress/)
      expect(spawnState.made).toBe(1)
      expect(spawnState.calls).toHaveLength(1)
    })
  })

  it('a worker that never said it took the start and ends after the box frees the latch: nothing was started, so a later install runs and no start is made here', async () => {
    vi.useFakeTimers()
    await on('win32', async () => {
      spawnState.worker = 'silent'
      const first = invoke()
      first.catch(() => {})
      await vi.advanceTimersByTimeAsync(120_000)
      await expect(first).rejects.toThrow(/did not answer/i)
      expect(shownErrorBoxes).toHaveLength(1)
      // The thread is still there: a second start would be a second Setup.
      await expect(invoke()).rejects.toThrow(/already in progress/)
      spawnState.workers[0].emit('exit', 1)
      await vi.advanceTimersByTimeAsync(0)
      expect(spawnState.calls).toEqual([])
      expect(exitCalls).toEqual([])
      // The latch is free: a later install is not refused.
      spawnState.worker = 'answers'
      spawnState.script = { emit: 'spawn' }
      steps.order.length = 0
      await expect(invoke()).resolves.toBe(true)
    })
  })

  it('a started that comes after the box is ONE log line and frees the latch: a later install runs, and the app is not exited by it', async () => {
    vi.useFakeTimers()
    await on('win32', async () => {
      spawnState.script = { emit: 'nothing' }
      const first = invoke()
      first.catch(() => {})
      await vi.advanceTimersByTimeAsync(120_000)
      await expect(first).rejects.toThrow()
      vi.mocked(logInfo).mockClear()
      spawnState.workers[0].emit('message', { at: 'started' })
      await vi.advanceTimersByTimeAsync(0)
      const late = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => /after the error box/i.test(l))
      expect(late).toHaveLength(1)
      expect(exitCalls).toEqual([])
      // The latch is free: a later install is not refused (Setup then finds the app running and asks it to close).
      spawnState.script = { emit: 'spawn' }
      steps.order.length = 0
      await expect(invoke()).resolves.toBe(true)
    })
  })

  it('an error from the worker is a failed launch at once: the held sessions taken back, the error box, the app stays', async () => {
    await on('win32', async () => {
      spawnState.script = { emit: 'error', error: new Error('spawn EACCES') }
      await expect(invoke()).rejects.toThrow(/EACCES/)
      expect(steps.order.slice(-3)).toEqual(['launch', 'reclaim released terminals', 'error box'])
      expect(exitCalls).toEqual([])
    })
  })

  it('a worker that fails before it took the start: the start is made here, as it was, once, and the app exits only after it started', async () => {
    await on('win32', async () => {
      spawnState.worker = 'fails-first'
      await expect(invoke()).resolves.toBe(true)
      expect(spawnState.calls).toEqual([{ cmd: INSTALLER, args: ['--ccc-update'], via: 'here' }])
      expect(steps.order.slice(-3)).toEqual(['launch', 'end the vision browser', 'exit'])
    })
  })

  it('a worker that dies AFTER it took the start never has the start made again here: no second Setup; the app waits, and at 2 minutes it fails as with no answer', async () => {
    vi.useFakeTimers()
    await on('win32', async () => {
      spawnState.worker = 'dies-after-taken'
      const install = invoke()
      install.catch(() => {})
      await vi.advanceTimersByTimeAsync(60_000)
      expect(spawnState.calls.map((c) => c.via)).toEqual(['worker'])
      expect(exitCalls).toEqual([])
      await vi.advanceTimersByTimeAsync(60_000)
      await expect(install).rejects.toThrow(/did not answer/i)
      expect(spawnState.calls.map((c) => c.via)).toEqual(['worker'])
      expect(exitCalls).toEqual([])
      expect(shownErrorBoxes).toHaveLength(1)
    })
  })

  it('the update never starts a program itself: its file has no start of its own, so no call there can hold the main process', async () => {
    const { readFileSync: read } = await vi.importActual<typeof import('node:fs')>('node:fs')
    const { join: joined } = await vi.importActual<typeof import('node:path')>('node:path')
    const source = read(joined(__dirname, '../../../src/main/ipc/update-handlers.ts'), 'utf8')
    const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')
    expect(text).not.toMatch(/\bspawn\s*\(/)
    expect(text).not.toMatch(/from 'child_process'/)
    expect(text).toMatch(/startDetached\s*\(/)
  })
})

describe('update:installAndRestart — reentrancy', () => {
  it('refuses a second concurrent install', async () => {
    // Two concurrent runs each prune the staging root keeping only THEIR OWN
    // directory, so each deletes the other's in-flight installer.
    spawnState.script = { emit: 'spawn', delayMs: 50 } // the first start answers a moment later
    const first = invoke()
    await expect(invoke()).rejects.toThrow(/already in progress/)
    await first
    expect(spawnState.calls).toHaveLength(1)
  }, 10000)

  it('releases the latch so a later install can run', async () => {
    spawnState.script = { emit: 'error', error: new Error('boom') }
    await expect(invoke()).rejects.toThrow()
    spawnState.script = { emit: 'spawn' }
    await expect(invoke()).resolves.toBe(true)
  })
})

// Settings, General, Check for Updates showed a beta offer
// as "v2.1.3", because update:getVersion answered the base version. It answers
// the offered version with its prerelease part; the release the install path
// downloads (tagName, installerName) is unchanged.
describe('update:getVersion names the offered version with its prerelease part', () => {
  const offer = (tag: string, base: string) => ({
    version: base, displayVersion: tag.replace(/^v/, ''), tagName: tag,
    installerName: `AI-Code-Conductor-${tag.replace(/^v/, '')}.exe`, installerUrl: `https://h/${tag}.exe`, channel: tag.includes('-') ? 'beta' : 'stable',
  })
  const asked = async (release: unknown): Promise<unknown> => {
    const before = gh.release
    gh.release = release
    try {
      await expect(Promise.resolve(handlers.get('update:check')!())).resolves.toEqual({ state: 'available' })
      return await Promise.resolve(handlers.get('update:getVersion')!())
    } finally {
      gh.release = before
    }
  }

  it('a beta offer', async () => {
    expect(await asked(offer('v2.1.3-beta.11', '2.1.3'))).toBe('2.1.3-beta.11')
  })

  it('an rc offer', async () => {
    expect(await asked(offer('v2.1.3-rc.1', '2.1.3'))).toBe('2.1.3-rc.1')
  })

  it('a stable offer', async () => {
    expect(await asked(offer('v2.1.3', '2.1.3'))).toBe('2.1.3')
  })
})

// The install path's re-check logged the base version
// ("v2.1.3") for a beta. It names the display version, and the base version when
// the release has none; the download still reads tagName and installerName.
describe('update:installAndRestart logs the release it re-checked in full', () => {
  const recheckLine = async (release: unknown): Promise<string[]> => {
    const before = gh.release
    gh.release = release
    vi.mocked(logInfo).mockClear()
    try {
      await expect(invoke()).resolves.toBe(true)
    } finally {
      gh.release = before
    }
    return vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.includes('Latest GitHub release'))
  }
  const release = (tag: string, base: string, displayVersion?: string) => ({
    version: base, ...(displayVersion === undefined ? {} : { displayVersion }), tagName: tag,
    installerName: `AI-Code-Conductor-${tag.replace(/^v/, '')}.exe`, installerUrl: `https://h/${tag}.exe`, channel: tag.includes('-') ? 'beta' : 'stable',
  })

  it('a beta names its prerelease part', async () => {
    expect(await recheckLine(release('v2.1.3-beta.12', '2.1.3', '2.1.3-beta.12')))
      .toEqual(['[update] Latest GitHub release: v2.1.3-beta.12 (channel: beta)'])
  })

  it('an rc names its prerelease part', async () => {
    expect(await recheckLine(release('v2.1.3-rc.1', '2.1.3', '2.1.3-rc.1')))
      .toEqual(['[update] Latest GitHub release: v2.1.3-rc.1 (channel: beta)'])
  })

  it('a stable release names its version', async () => {
    expect(await recheckLine(release('v2.1.3', '2.1.3', '2.1.3')))
      .toEqual(['[update] Latest GitHub release: v2.1.3 (channel: stable)'])
  })

  it('a release with no display version names its base version', async () => {
    expect(await recheckLine(release('v2.1.3-beta.12', '2.1.3')))
      .toEqual(['[update] Latest GitHub release: v2.1.3 (channel: beta)'])
  })
})
