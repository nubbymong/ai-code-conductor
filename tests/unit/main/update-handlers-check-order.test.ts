/**
 * aicc_planning#461: the release main keeps from the last update check.
 *
 * It used to be written only when a check found a release and never cleared, so
 * after a switch to the stable channel (where nothing is newer) it still held
 * the beta offer: update:getVersion kept naming the beta, and an install started
 * from a surface still showing that offer downloaded and installed the beta on a
 * stable-channel copy. Two checks out at once (the channel-change check, #455,
 * and a scheduled or Check now one) each wrote it when they answered, so the
 * check asked on the earlier channel, answering last, put its offer back.
 *
 * Here GitHub answers only when a test says so, in the order the test picks.
 * Nothing is downloaded, launched or killed: the download answers "nothing",
 * so every install stops at "Installer not found" before any terminal is touched.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const handlers = new Map<string, (...args: unknown[]) => unknown>()

const gh = vi.hoisted(() => ({
  /** Each question the handlers asked GitHub, in order, for the test to answer. */
  questions: [] as Array<{ answer: (release: unknown) => void; fail: (err: Error) => void }>,
  /** The tag of each release the install path asked to download. */
  downloads: [] as string[],
  errorBoxes: [] as string[],
  launches: [] as string[],
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  dialog: { showErrorBox: (title: string) => { gh.errorBoxes.push(title) }, showOpenDialog: vi.fn() },
  app: { exit: vi.fn(), getVersion: () => '2.1.3', getPath: () => '/mock/userData' },
  BrowserWindow: { getAllWindows: () => [] },
}))
vi.mock('child_process', () => ({
  spawn: (cmd: string) => { gh.launches.push(cmd); throw new Error('nothing is launched in this suite') },
  execFile: vi.fn(),
  spawnSync: vi.fn(),
}))
vi.mock('../../../src/main/github-update', () => ({
  checkGitHubRelease: () => new Promise((answer, fail) => { gh.questions.push({ answer, fail }) }),
  downloadGitHubRelease: async (tagName: string) => { gh.downloads.push(tagName); return null },
  stillMatchesDigest: async () => true,
  prepareLinuxAppImageUpdate: async (p: string) => p,
  isPathOnNoexecMount: () => false,
  createInstallerDir: () => '/stage',
  InstallerIntegrityError: class extends Error {},
}))
vi.mock('fs', () => ({
  existsSync: () => false,
  readFileSync: () => '{"version":"2.1.3"}',
  copyFileSync: vi.fn(),
  mkdirSync: vi.fn(),
  accessSync: vi.fn(),
  constants: { X_OK: 1 },
}))
vi.mock('../../../src/main/update-watcher', () => ({
  checkForUpdatesOnDemand: vi.fn(),
  markUpdateInstalled: vi.fn(),
  getProjectRootPath: () => '/proj',
  setSourcePathInRegistry: vi.fn(),
  isPackagedApp: () => true,
  hasSourcePath: () => false,
  isStoreBuild: () => false,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/pty-manager', () => ({ killAllPty: vi.fn() }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ noteUpdateHandOver: vi.fn() }))
vi.mock('../../../src/main/session-helper/app-wiring', () => ({ releaseHeldTerminalsForUpdate: vi.fn(), reclaimReleasedTerminals: vi.fn() }))
vi.mock('../../../src/main/hard-exit', () => ({ hardExitTeardown: vi.fn() }))

const offer = (tag: string) => ({
  version: tag.replace(/^v/, '').replace(/-.*$/, ''),
  displayVersion: tag.replace(/^v/, ''),
  tagName: tag,
  channel: tag.includes('-') ? 'beta' : 'stable',
  installerName: `AI-Code-Conductor-${tag.replace(/^v/, '')}.exe`,
  installerUrl: `https://h/${tag}.exe`,
})
const BETA = offer('v2.1.3-beta.23')
const OLDER_BETA = offer('v2.1.3-beta.22')
const STABLE = offer('v2.1.4')

/** What update:check answers (shared/update-check, 2.1.3-beta.36). */
const AVAILABLE = { state: 'available' }
const NONE = { state: 'none' }

const call = (channel: string): Promise<unknown> => Promise.resolve(handlers.get(channel)!())
const check = (): Promise<unknown> => call('update:check')
const offeredVersion = (): Promise<unknown> => call('update:getVersion')
/** Starts an install, and settles to what became of it, never rejecting. */
const install = (): Promise<string> => call('update:installAndRestart').then(() => 'installed', (err: Error) => err.message)

/** The n-th question the handlers asked GitHub, once they have asked it. */
async function question(n: number): Promise<(typeof gh.questions)[number]> {
  for (let i = 0; i < 50 && gh.questions.length < n; i++) await new Promise((r) => setImmediate(r))
  if (gh.questions.length < n) throw new Error(`GitHub was asked ${gh.questions.length} times, not ${n}`)
  return gh.questions[n - 1]
}

/** A check on the beta channel that found BETA: the offer the user is looking at. */
async function anOfferIsShowing(): Promise<void> {
  const shown = check()
  ;(await question(1)).answer(BETA)
  expect(await shown).toEqual(AVAILABLE)
  expect(await offeredVersion()).toBe('2.1.3-beta.23')
}

beforeEach(async () => {
  handlers.clear()
  gh.questions.length = 0
  gh.downloads.length = 0
  gh.errorBoxes.length = 0
  gh.launches.length = 0
  // A fresh module each time, so no test starts with an offer another left.
  vi.resetModules()
  const { registerUpdateHandlers } = await import('../../../src/main/ipc/update-handlers')
  registerUpdateHandlers()
})

describe('a check that finds nothing clears the offer (aicc_planning#461)', () => {
  it('after a switch to the stable channel, where nothing is newer, no version is offered any more', async () => {
    await anOfferIsShowing()
    const onStable = check()
    ;(await question(2)).answer(null)
    expect(await onStable).toEqual(NONE)
    expect(await offeredVersion()).toBeNull()
  })
})

describe('checks that answer out of order keep the newer answer (aicc_planning#461)', () => {
  it('the check asked on the beta channel, answering after the stable one, does not bring the beta offer back', async () => {
    const onBeta = check()
    const askedOnBeta = await question(1)
    const onStable = check()
    const askedOnStable = await question(2)
    askedOnStable.answer(null)
    expect(await onStable).toEqual(NONE)
    askedOnBeta.answer(BETA)
    const lateAnswer = await onBeta
    expect(await offeredVersion()).toBeNull()
    // Its caller is told what the newer check found, not of an offer that is gone.
    expect(lateAnswer).toEqual(NONE)
  })

  it('a late beta answer does not replace the stable release the newer check found', async () => {
    const onBeta = check()
    const askedOnBeta = await question(1)
    const onStable = check()
    const askedOnStable = await question(2)
    askedOnStable.answer(STABLE)
    expect(await onStable).toEqual(AVAILABLE)
    askedOnBeta.answer(BETA)
    await onBeta
    expect(await offeredVersion()).toBe('2.1.4')
  })

  it('an older check that fails after a newer one started is told what the newer one found', async () => {
    const first = check()
    const askedFirst = await question(1)
    const second = check()
    const askedSecond = await question(2)
    askedSecond.answer(STABLE)
    expect(await second).toEqual(AVAILABLE)
    askedFirst.fail(new Error('GitHub could not be reached'))
    expect(await first).toEqual(AVAILABLE)
    expect(await offeredVersion()).toBe('2.1.4')
  })

  it('a newer check that answers last is the one kept', async () => {
    const first = check()
    const askedFirst = await question(1)
    const second = check()
    const askedSecond = await question(2)
    askedFirst.answer(OLDER_BETA)
    askedSecond.answer(BETA)
    expect(await first).toEqual(AVAILABLE)
    expect(await second).toEqual(AVAILABLE)
    expect(await offeredVersion()).toBe('2.1.3-beta.23')
  })
})

describe('a check that could not ask GitHub is never Up to date (2.1.3-beta.36)', () => {
  it('answers failed with the reason the updater gave, and the offer shown stays as it was', async () => {
    await anOfferIsShowing()
    const failed = check()
    ;(await question(2)).fail(Object.assign(new Error('The update check could not ask GitHub (rate-limited)'), { name: 'UpdateCheckFailedError', reason: 'rate-limited' }))
    expect(await failed).toEqual({ state: 'failed', reason: 'rate-limited' })
    expect(await offeredVersion()).toBe('2.1.3-beta.23')
  })

  it('a check that throws anything else answers failed, reason error', async () => {
    const failed = check()
    ;(await question(1)).fail(new Error('something unexpected'))
    expect(await failed).toEqual({ state: 'failed', reason: 'error' })
  })

  it('a reason outside the known set is read as error, so nothing from an error reaches the screen', async () => {
    const failed = check()
    ;(await question(1)).fail(Object.assign(new Error('x'), { reason: '<b>not a reason</b>' }))
    expect(await failed).toEqual({ state: 'failed', reason: 'error' })
  })
})

describe('the install path installs only what its own re-check found (aicc_planning#461)', () => {
  it('a re-check that finds nothing installs nothing, even with an offer still showing', async () => {
    await anOfferIsShowing()
    const outcome = install()
    ;(await question(2)).answer(null)
    const result = await outcome
    expect(gh.downloads).toEqual([])
    expect(result).toMatch(/Installer not found/)
    expect(gh.launches).toEqual([])
    expect(await offeredVersion()).toBeNull()
  })

  it('a re-check that fails installs nothing from the earlier offer', async () => {
    await anOfferIsShowing()
    const outcome = install()
    ;(await question(2)).fail(new Error('GitHub could not be reached'))
    const result = await outcome
    expect(gh.downloads).toEqual([])
    expect(result).toMatch(/Installer not found/)
    expect(gh.launches).toEqual([])
    // A check that fails says nothing about what is newest, so the offered
    // version stays as it was: only a check that answers changes it.
    expect(await offeredVersion()).toBe('2.1.3-beta.23')
  })

  it('a re-check that finds a release downloads that release, not the earlier offer', async () => {
    const shown = check()
    ;(await question(1)).answer(OLDER_BETA)
    expect(await shown).toEqual(AVAILABLE)
    const outcome = install()
    ;(await question(2)).answer(BETA)
    await outcome
    expect(gh.downloads).toEqual(['v2.1.3-beta.23'])
  })

  it('a re-check overtaken by a newer check that finds nothing installs nothing', async () => {
    const outcome = install()
    const askedForInstall = await question(1)
    const onStable = check()
    const askedOnStable = await question(2)
    askedForInstall.answer(BETA)
    askedOnStable.answer(null)
    expect(await onStable).toEqual(NONE)
    const result = await outcome
    expect(gh.downloads).toEqual([])
    expect(result).toMatch(/Installer not found/)
    expect(await offeredVersion()).toBeNull()
  })
})
