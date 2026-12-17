// 2.1.3-beta.40 (lane FRZ40, PR 3): what update:check writes to app.log when the
// check could not ask GitHub.
//
// A check that could not ask (the updater's UpdateCheckFailedError, with one of a
// fixed set of reasons) is an expected outcome, not a fault: with no network, or
// the hourly limit reached, the app is working as built. It used to be an ERROR
// line per check, and the hourly limit was two (the updater said it too), which
// buried real errors under a state the user can do nothing about. Now:
//
//   - a known reason is ONE info line naming the reason, and no error line;
//   - the hourly limit is said once per reset time: the same reset says
//     nothing more, a new one says it again;
//   - any other error is still an ERROR line. A reason read from an error that
//     is not the updater's, or one that is not in the fixed set, is not trusted.
//
// The answer the Settings page gets is unchanged. Only log levels change.
import { describe, it, expect, beforeEach, vi } from 'vitest'

const handlers = new Map<string, (...args: unknown[]) => unknown>()
const h = vi.hoisted(() => ({
  next: null as unknown,
  info: [] as string[],
  error: [] as string[],
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  dialog: { showErrorBox: vi.fn(), showOpenDialog: vi.fn() },
  app: { exit: vi.fn(), getVersion: () => '2.1.3', getPath: () => '/mock/userData' },
  BrowserWindow: { getAllWindows: () => [] },
}))
vi.mock('child_process', () => ({ spawn: vi.fn(), execFile: vi.fn(), spawnSync: vi.fn() }))
vi.mock('../../../src/main/github-update', () => ({
  checkGitHubRelease: async () => { throw h.next },
  downloadGitHubRelease: async () => null,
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
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { h.info.push(a.map(String).join(' ')) },
  logError: (...a: unknown[]) => { h.error.push(a.map(String).join(' ')) },
}))
vi.mock('../../../src/main/pty-manager', () => ({ killAllPty: vi.fn() }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ noteUpdateHandOver: vi.fn() }))
vi.mock('../../../src/main/session-helper/app-wiring', () => ({ releaseHeldTerminalsForUpdate: vi.fn(), reclaimReleasedTerminals: vi.fn() }))
vi.mock('../../../src/main/hard-exit', () => ({ hardExitTeardown: vi.fn() }))

/** An error as the updater throws it (github-update's UpdateCheckFailedError), read by shape. */
function checkFailed(reason: string, resetAt?: number | null): Error {
  return Object.assign(new Error(`The update check could not ask GitHub (${reason})`), {
    name: 'UpdateCheckFailedError',
    reason,
    ...(resetAt === undefined ? {} : { resetAt }),
  })
}
const check = async (): Promise<unknown> => handlers.get('update:check')!()
/** The updater fails the next check with `err`; the handler answers. */
async function checkFailsWith(err: unknown): Promise<unknown> {
  h.next = err
  return check()
}

beforeEach(async () => {
  handlers.clear()
  h.info.length = 0
  h.error.length = 0
  // A fresh module each time: what the handler has said before is its state.
  vi.resetModules()
  const { registerUpdateHandlers } = await import('../../../src/main/ipc/update-handlers')
  registerUpdateHandlers()
})

describe('a check that could not ask GitHub is one info line, never an error', () => {
  it.each(['unreachable', 'not-found', 'moved', 'empty'] as const)('%s: one info line naming the reason, no error line, and the same answer as before', async (reason) => {
    expect(await checkFailsWith(checkFailed(reason))).toEqual({ state: 'failed', reason })
    expect(h.error, 'no error line').toEqual([])
    expect(h.info).toHaveLength(1)
    expect(h.info[0]).toContain(reason)
    expect(h.info[0]).toMatch(/^\[update\] /)
  })

  it('the hourly limit is one info line with the time it resets, and no error line (it used to be two error lines)', async () => {
    const resetAt = 1_800_000_000
    expect(await checkFailsWith(checkFailed('rate-limited', resetAt))).toEqual({ state: 'failed', reason: 'rate-limited' })
    expect(h.error).toEqual([])
    expect(h.info).toHaveLength(1)
    expect(h.info[0]).toContain('rate-limited')
    expect(h.info[0]).toContain(new Date(resetAt * 1000).toISOString())
  })
})

describe('the hourly limit is said once per reset time', () => {
  it('the same reset time again says nothing more; a new reset time says it again', async () => {
    const first = 1_800_000_000
    await checkFailsWith(checkFailed('rate-limited', first))
    expect(h.info).toHaveLength(1)

    await checkFailsWith(checkFailed('rate-limited', first))
    await checkFailsWith(checkFailed('rate-limited', first))
    expect(h.info, 'the same reset time: nothing more').toHaveLength(1)

    const second = first + 3_600
    expect(await checkFailsWith(checkFailed('rate-limited', second))).toEqual({ state: 'failed', reason: 'rate-limited' })
    expect(h.info, 'a new reset time').toHaveLength(2)
    expect(h.info[1]).toContain(new Date(second * 1000).toISOString())
    expect(h.error).toEqual([])
  })

  it('the answer is the same every time, said or not', async () => {
    for (let i = 0; i < 3; i++) {
      expect(await checkFailsWith(checkFailed('rate-limited', 1_800_000_000))).toEqual({ state: 'failed', reason: 'rate-limited' })
    }
  })

  it('a reset time it was not told is never taken as one already said: each check says it', async () => {
    await checkFailsWith(checkFailed('rate-limited', null))
    await checkFailsWith(checkFailed('rate-limited', null))
    await checkFailsWith(checkFailed('rate-limited'))
    expect(h.info).toHaveLength(3)
    expect(h.error).toEqual([])
  })

  it('another reason in between does not make the limit be said again', async () => {
    await checkFailsWith(checkFailed('rate-limited', 1_800_000_000))
    await checkFailsWith(checkFailed('unreachable'))
    await checkFailsWith(checkFailed('rate-limited', 1_800_000_000))
    expect(h.info.filter((l) => l.includes('rate-limited'))).toHaveLength(1)
    expect(h.info.filter((l) => l.includes('unreachable'))).toHaveLength(1)
  })
})

describe('anything else stays an error', () => {
  it('an error that is not the updater\'s: one error line, no info line, and the answer is an error', async () => {
    expect(await checkFailsWith(new Error('something broke in the check'))).toEqual({ state: 'failed', reason: 'error' })
    expect(h.error).toHaveLength(1)
    expect(h.error[0]).toContain('something broke in the check')
    expect(h.info).toEqual([])
  })

  it.each([
    ['the updater\'s error with a reason that is not in the set', checkFailed('a-reason-nobody-knows')],
    ['an error that merely carries a reason of the set', Object.assign(new Error('boom'), { reason: 'unreachable' })],
    ['a value that is not an error', 'unreachable'],
  ])('%s: an error line, not an info line', async (_what, err) => {
    await checkFailsWith(err)
    expect(h.error).toHaveLength(1)
    expect(h.info).toEqual([])
  })
})
