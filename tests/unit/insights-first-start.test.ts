// [host] ADR-025: an Insights report starts Claude Code itself in a terminal
// (/insights is a slash command), which can be the first start of a Claude
// Code that updated itself. The run awaits the first-start warm-up of the
// Claude Code main resolved, with Claude's --version environment, before
// node-pty starts it. The harness is insights-project-gate-refusal's: the
// PTY, the KPI extraction and the profile roots are faked, and so is the
// warm-up; nothing is started.
//
// Before it resolves Claude Code, the run waits for the walk of PATH a
// session's launch waits for (providers/claude/launch-walk.ts; the last two cases). On
// Windows the resolution takes a walk under a minute old as the answer, found
// or not, and that walk is made off the event loop and waited for no longer
// than its deadline: so a Claude Code installed a moment ago is found, and
// PATH is not walked in place. Claude Code switched off during that wait
// starts nothing. The walk is a stand-in here; its own tests are
// tests/unit/main/claude-launch-walk.test.ts.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
// Claude Code on unless a case switches it off (h.refusal).
vi.mock('../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => h.refusal, providerProbeRefusal: () => h.refusal }))
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const RESOLVED = 'C:\\Users\\A\\.local\\bin\\claude.exe'
const h = vi.hoisted(() => ({
  resourcesDir: '',
  installPath: '',
  profileDir: {} as Record<string, string>,
  profiles: [] as Array<{ id: string; name?: string; accountEmail: string; isPrimary?: boolean }>,
  order: [] as string[],
  warm: [] as Array<{ program: string; env: () => unknown }>,
  gate: null as null | Promise<void>,
  refusal: null as null | { code: string; providerId: string; message: string },
  /** The walk of PATH and the resolution, in the order they happened. */
  steps: [] as string[],
  walkGate: null as null | Promise<void>,
  /** The programs whose start was timed on the main thread. */
  timed: [] as string[],
}))

vi.mock('../../src/main/main-thread-ops', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/main-thread-ops')>()),
  timedStart: <T,>(program: string, start: () => T): T => { h.timed.push(program); return start() },
}))

vi.mock('../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => h.resourcesDir,
  registerSetupHandlers: () => {},
}))
vi.mock('../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/account-profiles')>()),
  getProfileConfigDir: (id: string) => h.profileDir[id] ?? '',
  getPrimaryProfileId: () => h.profiles.find((p) => p.isPrimary)?.id ?? h.profiles[0]?.id ?? null,
  setupProfileLinks: () => {},
  listProfiles: () => h.profiles,
}))
vi.mock('../../src/main/update-watcher', () => ({ getInstallPath: () => h.installPath, getProjectRootPath: () => '' }))
vi.mock('../../src/main/providers/claude/launch-walk', () => ({
  awaitClaudeLaunchWalk: async (resumeList: boolean) => {
    h.steps.push(`walk asked (resume list: ${resumeList})`)
    if (h.walkGate) await h.walkGate
    h.steps.push('walk ended')
  },
}))
// The account's start is the real composition. The door in front of it asks which package keeps the home, and these
// cases' homes are stand-in folders outside the accounts' root, so it is passed over (account-start.test.ts).
vi.mock('../../src/main/providers/account-start', async () => ({
  withAccountHome: (await vi.importActual<typeof import('../../src/main/providers/claude/account-home')>('../../src/main/providers/claude/account-home')).withProfileHome,
}))
vi.mock('../../src/main/pty-manager', async () => ({
  resolveClaudeForPty: () => { h.steps.push('resolved'); return { cmd: RESOLVED, args: [] } },
}))
vi.mock('node-pty', () => ({
  spawn: (file: string) => {
    h.order.push(`pty ${file}`)
    return {
      onData: () => {},
      onExit: (cb: (e: { exitCode: number }) => void) => { cb({ exitCode: 0 }) },
      write: () => {},
      kill: () => {},
    }
  },
}))
vi.mock('../../src/main/claude-headless', () => ({
  spawnClaudeHeadless: async () => ({ code: 0, stdout: '{}', stderr: '' }),
}))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../src/main/first-start-warmup', () => ({
  warmFirstStart: async (program: string, env: () => unknown) => {
    h.warm.push({ program, env })
    h.order.push(`warm ${program}`)
    if (h.gate) await h.gate
    return { outcome: 'ran', exitCode: 0, timedOut: false }
  },
}))

import { runInsights, getCatalogue } from '../../src/main/insights-runner'
import { composeProviders } from '../../src/main/providers/compose'
import { getProvider } from '../../src/main/providers'
import type { SessionProvider } from '../../src/main/providers/types'
import { _resetProfileConsumersForTest } from '../../src/main/profile-consumers'
import { _resetProjectScanStateForTest } from '../../src/main/managed-launch-diagnostics'

let tmpRoot = ''
beforeAll(() => { composeProviders() })
beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'insights-first-start-'))
  h.resourcesDir = join(tmpRoot, 'resources')
  mkdirSync(h.resourcesDir, { recursive: true })
  h.installPath = join(tmpRoot, 'install')
  mkdirSync(h.installPath, { recursive: true })
  h.profileDir = {}
  h.profiles = []
  h.order.length = 0
  h.warm.length = 0
  h.gate = null
  h.refusal = null
  h.steps.length = 0
  h.timed.length = 0
  h.walkGate = null
  _resetProfileConsumersForTest()
  _resetProjectScanStateForTest()
  const dir = join(tmpRoot, 'profiles', 'a')
  mkdirSync(join(dir, '.claude', 'usage-data'), { recursive: true })
  writeFileSync(join(dir, '.claude', 'usage-data', 'report.html'), '<html><body>r</body></html>')
  h.profileDir.a = dir
  h.profiles.push({ id: 'a', name: 'Acct A', accountEmail: 'a@example.com', isPrimary: true })
})
afterEach(() => {
  _resetProjectScanStateForTest()
  delete process.env.CCC_FIRST_START_MARK
  try { rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* ignore */ }
})

// How long a run may take to reach a step. Before its warm-up a run scans the
// project for real (gateManagedLaunch); on a busy Windows runner that took
// longer than vi.waitFor's default of 1 s once (CI run 44747703272), and the
// run left behind then failed the next case. Waiting longer asserts nothing
// less: each wait still needs the exact step, and the checks after it are kept.
const REACH = { timeout: 10_000 }

describe('the /insights terminal (ADR-025)', () => {
  it('awaits the warm-up of the Claude Code main resolved, with Claude\'s --version environment, before node-pty starts it', async () => {
    process.env.CCC_FIRST_START_MARK = 'never reaches a CLI run'
    let release!: () => void
    h.gate = new Promise<void>((r) => { release = r })
    const run = runInsights(() => null, { profileId: 'a' })
    await vi.waitFor(() => expect(h.warm).toHaveLength(1), REACH)
    await new Promise((r) => setTimeout(r, 20))
    expect(h.order).toEqual([`warm ${RESOLVED}`])
    release()
    await run
    await vi.waitFor(() => expect(h.order).toEqual([`warm ${RESOLVED}`, `pty ${RESOLVED}`]), REACH)
    // The terminal's start is timed on the main thread (ADR-025, the [spawn] line).
    expect(h.timed).toContain(RESOLVED)
    const env = (await (h.warm[0].env as () => Promise<{ env: Record<string, string> }> | { env: Record<string, string> })()).env
    expect(Object.keys(env).some((k) => k.toUpperCase().startsWith('CCC_'))).toBe(false)
  })

  // #209 point 3: the warm-up can hold for seconds on a first start. Claude
  // Code switched off while it holds starts nothing; the run says why, as one
  // switched off before the step does.
  it('Claude Code switched off while the warm-up holds: no terminal starts, and the run fails with the reason', async () => {
    let release!: () => void
    h.gate = new Promise<void>((r) => { release = r })
    const run = runInsights(() => null, { profileId: 'a' })
    await vi.waitFor(() => expect(h.warm).toHaveLength(1), REACH)
    h.refusal = { code: 'provider-off', providerId: 'claude', message: 'Claude Code is off. Turn it on in Settings, Accounts.' }
    release()
    const id = await run as string
    await new Promise((r) => setTimeout(r, 20))
    expect(h.order).toEqual([`warm ${RESOLVED}`])
    const saved = getCatalogue().runs.find((r) => r.id === id)!
    expect(saved.status).toBe('failed')
    expect(saved.error).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
  })

  // Mutation to prove this can fail: resolve Claude Code before the walk.
  it('waits for the walk of PATH a launch waits for, then resolves Claude Code: nothing is resolved, warmed up or started before it ends', async () => {
    let release!: () => void
    h.walkGate = new Promise<void>((r) => { release = r })
    const run = runInsights(() => null, { profileId: 'a' })
    await vi.waitFor(() => expect(h.steps).toEqual(['walk asked (resume list: false)']), REACH)
    await new Promise((r) => setTimeout(r, 20))
    expect(h.steps).toEqual(['walk asked (resume list: false)'])
    expect(h.order).toEqual([])
    release()
    await run
    await vi.waitFor(() => expect(h.order).toEqual([`warm ${RESOLVED}`, `pty ${RESOLVED}`]), REACH)
    expect(h.steps).toEqual(['walk asked (resume list: false)', 'walk ended', 'resolved'])
  })

  // Mutation to prove this can fail: have the run wait for every assistant's package.
  it('waits for nothing of another assistant: a wait of Codex\'s that has not ended holds no run of Claude Code', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    const other = vi.spyOn(getProvider('codex') as Required<Pick<SessionProvider, 'startWaits'>>, 'startWaits')
      .mockReturnValue([{ hold: "another's look", pending: () => true, wait: () => held, beforeAnyLaunch: true }])
    try {
      const run = runInsights(() => null, { profileId: 'a' })
      await vi.waitFor(() => expect(h.steps).toEqual(['walk asked (resume list: false)', 'walk ended', 'resolved']), REACH)
      await run
      await vi.waitFor(() => expect(h.order).toEqual([`warm ${RESOLVED}`, `pty ${RESOLVED}`]), REACH)
    } finally {
      release()
      other.mockRestore()
    }
  })

  // That wait can take seconds (a PATH folder that does not answer), and the
  // warm-up after it starts Claude Code once. Mutation to prove this can
  // fail: go on to the warm-up after the walk without asking again.
  it('Claude Code switched off while PATH is walked: nothing of it is warmed up or started, and the run fails with the reason', async () => {
    let release!: () => void
    h.walkGate = new Promise<void>((r) => { release = r })
    const run = runInsights(() => null, { profileId: 'a' })
    await vi.waitFor(() => expect(h.steps).toEqual(['walk asked (resume list: false)']), REACH)
    h.refusal = { code: 'provider-off', providerId: 'claude', message: 'Claude Code is off. Turn it on in Settings, Accounts.' }
    release()
    const id = await run as string
    await new Promise((r) => setTimeout(r, 20))
    expect(h.warm, 'no warm-up: it would start Claude Code').toEqual([])
    expect(h.order).toEqual([])
    const saved = getCatalogue().runs.find((r) => r.id === id)!
    expect(saved.status).toBe('failed')
    expect(saved.error).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
  })
})
