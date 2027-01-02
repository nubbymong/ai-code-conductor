// @vitest-environment node
//
// A made-up assistant that keeps its accounts' homes itself (tests/fixtures/third-harness/own-homes.ts), registered
// beside Claude Code: a headless run in one of its homes is composed by its package, through the one door every caller
// asks (providers/account-start.ts), with nothing in the app that knows of it. What does not work for one yet is named
// in tests/wp1/third-harness-missing.json (third-harness.test.ts). The run's program is faked: no process starts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { kiteDescriptor } from '../../fixtures/third-harness/window'

// On Windows, programs are found in PATH's folders (windows-programs.ts); stubbed here, so no real PATH is read.
vi.mock('../../../src/main/windows-programs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/windows-programs')>()),
  findOnWindowsPath: (names: readonly string[]) => `C:\\Tools\\${names[0]}`,
  findOnWindowsPathAsync: async (names: readonly string[]) => `C:\\Tools\\${names[0]}`,
}))
// Off Windows the program the app starts is a stand-in full path.
vi.mock('../../../src/main/claude-cli-probe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-probe')>()),
  claudeProgramOffWindows: async () => '/opt/test/bin/claude',
}))
vi.mock('../../../src/main/first-start-warmup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/first-start-warmup')>()),
  warmFirstStart: async () => {},
}))
const child = vi.hoisted(() => ({ envs: [] as Array<Record<string, string | undefined>> }))
vi.mock('child_process', () => ({
  spawn: (_file: string, _args: string[], opts: { env: Record<string, string | undefined> }) => {
    child.envs.push(opts.env)
    let close: ((code: number) => void) | undefined
    queueMicrotask(() => close?.(0))
    return { pid: 4242, stdin: { write: vi.fn(), end: vi.fn() }, stdout: { on: vi.fn() }, stderr: { on: vi.fn() }, on: (ev: string, fn: (code: number) => void) => { if (ev === 'close') close = fn }, kill: vi.fn() }
  },
  spawnSync: vi.fn(),
  execSync: vi.fn(),
  execFile: vi.fn(),
  execFileSync: vi.fn(),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
// The app refuses Kite's id today; the list of ids is opened to it, as third-harness.test.ts opens it.
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  return { ...real, PROVIDER_IDS: [...real.PROVIDER_IDS, 'kite'], isProviderId: (v: unknown) => v === 'kite' || real.isProviderId(v) }
})

const core = await import('../../../src/main/providers/core')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { kiteKeepingHomes } = await import('../../fixtures/third-harness/own-homes')
const profiles = await import('../../../src/main/account-profiles')
const { spawnClaudeHeadless } = await import('../../../src/main/claude-headless')

let root = ''
let homes = ''
let kite: ReturnType<typeof kiteKeepingHomes>

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'third-harness-homes-'))
  homes = path.join(root, 'kite-homes')
  profiles._setRootsForTest({ resourcesDir: path.join(root, 'resources'), sharedRoot: path.join(root, 'shared') })
  kite = kiteKeepingHomes(homes)
  core._resetProviderRegistryForTest()
  core.registerProviderPackage(createClaudePackage())
  core.registerProviderPackage(kite)
})
afterAll(() => {
  core._resetProviderRegistryForTest()
  profiles._setRootsForTest(null)
  fs.rmSync(root, { recursive: true, force: true })
})
beforeEach(() => { child.envs = [] })

describe('an assistant that keeps its accounts\' homes itself', () => {
  it('is a whole assistant by the app\'s judge, and its accounts are not the registry\'s to manage', () => {
    expect(core.harnessProblems(kite, kiteDescriptor)).toEqual([])
    const service = new core.AccountsService({
      store: () => null, leases: new core.ConsumerLeaseRegistry(), secrets: new core.SecretHandleStore({ now: () => 0 }), packages: () => [kite],
      preference: () => 'on', experimentalEnabled: () => [], platform: 'win32', randomHex: () => 'a'.repeat(32), log: () => {},
    })
    expect(service.snapshot().providers.map((p) => p.managedAccounts)).toEqual([false])
  })

  // Mutation to prove this can fail: compose every home with Claude Code's package, whoever keeps it.
  it('a headless run in one of its homes is composed by its package, told the run\'s name, folder and probe mark, with nothing of Claude Code\'s', async () => {
    const composed = vi.spyOn(kite.accountHome as { startEnv: (env: Record<string, string>, home: string, context: unknown) => Record<string, string> }, 'startEnv')
    const home = path.join(homes, 'one')
    const cwd = path.join(root, 'project')
    const result = await spawnClaudeHeadless(['-p'], 1000, 'prompt', home, undefined, { cwd })
    expect(result.code).toBe(0)
    expect(composed).toHaveBeenCalledTimes(1)
    expect(composed.mock.calls[0][1]).toBe(home)
    // No verdict of the folder's settings check is read here: none is made for such a home
    // (own-home-headless in tests/wp1/third-harness-missing.json).
    expect(composed.mock.calls[0][2]).toMatchObject({ launchId: 'headless', cwd, probe: true })
    expect(child.envs).toHaveLength(1)
    // Single names are read: the run's environment holds this process's own, which no failure may print.
    expect(child.envs[0].KITE_HOME).toBe(home)
    expect(child.envs[0].USERPROFILE === home || child.envs[0].HOME === home).toBe(false)
    composed.mockRestore()
  })

  // Mutation to prove this can fail: start the run with the environment as it came when no package keeps the home.
  it('a headless run in a home no package keeps starts nothing, and says so', async () => {
    const result = await spawnClaudeHeadless(['-p'], 1000, 'prompt', path.join(root, 'elsewhere', 'one'))
    expect(result.code).toBe(1)
    expect(result.stderr).toBe('No assistant in this app keeps this account, so it did not start.')
    expect(child.envs).toHaveLength(0)
  })
})
