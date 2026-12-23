// WP2: no probe runs the Claude CLI while Claude Code is switched off -- not
// the `claude --version` probe at start, and not the one a launch path starts
// on demand (ensureClaudeCliVersion, from the managed-launch preflight, which
// a shell pinned to an account also reaches). The condition lives in the
// probe itself (claude-cli-version.ts); main hands it its launch rule at
// start (setClaudeCliProbeAllowed, from index.ts). A skipped probe records
// nothing, so the first probe once Claude Code is back on runs at once.
//
// Host-safe: child_process and the CLI resolver are mocked (the sibling
// claude-cli-version.test.ts also drives a real cmd.exe, so it is not run on
// the host).
import { describe, it, expect, beforeEach, vi } from 'vitest'

type ExecCb = (err: Error | null, stdout?: string) => void
const execFile = vi.fn((_bin: string, _args: string[], _opts: unknown, cb: ExecCb) => { cb(null, '2.1.281 (Claude Code)\n') })
const probeClaudeCli = vi.fn(async () => ({ installed: true, path: '/usr/local/bin/claude', probe: 'test' }))
/** The rules handed to the Windows PowerShell profile lookup (claude-cli-probe.ts). */
const profileRules: Array<() => boolean> = []
vi.mock('node:child_process', () => ({ execFile: (b: string, a: string[], o: unknown, cb: ExecCb) => execFile(b, a, o, cb) }))
vi.mock('../../../src/main/claude-cli-probe', () => ({
  probeClaudeCli: () => probeClaudeCli(),
  setClaudeProfileLookupAllowed: (rule: () => boolean) => { profileRules.push(rule) },
}))

const {
  probeClaudeCliVersion, ensureClaudeCliVersion, peekClaudeCliVersion, setClaudeCliProbeAllowed, claudeCliProbeAllowed, _resetClaudeCliVersionForTest,
} = await import('../../../src/main/claude-cli-version')
const { keepLoginShellPath, _resetKeptLoginShellPathForTest } = await import('../../../src/main/login-shell')

const ORIGINAL_PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
let claudeOn = true

beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
  _resetClaudeCliVersionForTest()
  execFile.mockClear()
  probeClaudeCli.mockClear()
  claudeOn = true
  setClaudeCliProbeAllowed(() => claudeOn)
  return () => { Object.defineProperty(process, 'platform', ORIGINAL_PLATFORM) }
})

describe('the Claude CLI probe while Claude Code is off', () => {
  it('the probe at start runs nothing and answers null', async () => {
    claudeOn = false
    await expect(probeClaudeCliVersion()).resolves.toBeNull()
    expect(probeClaudeCli).not.toHaveBeenCalled()
    expect(execFile).not.toHaveBeenCalled()
    expect(peekClaudeCliVersion()).toBeNull()
  })

  it('the probe a launch path starts on demand runs nothing either', async () => {
    claudeOn = false
    ensureClaudeCliVersion()
    await new Promise<void>((r) => setTimeout(r, 0))
    expect(probeClaudeCli).not.toHaveBeenCalled()
    expect(execFile).not.toHaveBeenCalled()
  })

  it('once Claude Code is back on, the next probe runs at once (a skip is not a failure to back off from)', async () => {
    claudeOn = false
    ensureClaudeCliVersion()
    expect(execFile).not.toHaveBeenCalled()
    claudeOn = true
    ensureClaudeCliVersion()
    for (let i = 0; i < 5 && peekClaudeCliVersion() === null; i++) await new Promise<void>((r) => setTimeout(r, 0))
    expect(execFile).toHaveBeenCalledTimes(1)
    expect(peekClaudeCliVersion()).toBe('2.1.281')
  })

  it('with Claude Code on, the probe runs as before (the control)', async () => {
    await expect(probeClaudeCliVersion()).resolves.toBe('2.1.281')
    expect(execFile).toHaveBeenCalledTimes(1)
  })

  // A `claude` installed with npm is a node script: an app opened from the
  // Dock has no folder a node manager installs into.
  it('off Windows the version run gets the folders the login shell gave, behind the app\'s own', async () => {
    const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
    const saved = process.env[key]
    delete process.env[key]
    process.env.PATH = '/usr/bin'
    keepLoginShellPath('/opt/ccc-nodes/bin')
    try {
      await expect(probeClaudeCliVersion()).resolves.toBe('2.1.281')
    } finally {
      _resetKeptLoginShellPathForTest()
      delete process.env.PATH
      if (saved !== undefined) process.env[key] = saved
    }
    expect((execFile.mock.calls[0][2] as { env?: { PATH?: string } }).env?.PATH).toBe('/usr/bin:/opt/ccc-nodes/bin')
  })

  // 2.1.1-beta.3 (F26). Mutation to prove this can fail: drop the
  // setClaudeProfileLookupAllowed call from setClaudeCliProbeAllowed.
  it('main\'s rule also decides when Windows PowerShell may be asked, with the profile, where Claude Code is', () => {
    profileRules.length = 0
    const rule = (): boolean => claudeOn
    setClaudeCliProbeAllowed(rule)
    expect(profileRules).toEqual([rule])
  })

  it('a gate that cannot answer is a no; until one is set, probes run as they always have', () => {
    setClaudeCliProbeAllowed(() => { throw new Error('boom') })
    expect(claudeCliProbeAllowed()).toBe(false)
    _resetClaudeCliVersionForTest()
    expect(claudeCliProbeAllowed()).toBe(true)
  })
})
