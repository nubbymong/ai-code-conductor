// This computer's own Claude Code sign-in, before the app holds any account of it (account-web/claude-cli-auth.ts
// readComputerClaudeAuth and computerClaudeLoginCommand), on each system. Nothing is started: the CLI and the lookups
// are stand-ins.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const seen = vi.hoisted(() => ({
  windows: null as string | null,
  loginShell: null as { claude: string | null } | null,
  folder: 'claude',
  off: null as { message: string } | null,
  calls: [] as Array<{ file: string; args: string[] }>,
  answer: null as { stdout?: string; error?: Error & { stdout?: string } } | null,
  warmed: [] as string[],
  lookups: 0,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => seen.off }))
// Off Windows the lookup is a stand-in: the login shell's answer, else the installer's folder
// (claude-full-path-runs.test.ts holds the lookup itself).
const posixClaude = (): string | null => seen.loginShell?.claude ?? (seen.folder.startsWith('/') ? seen.folder : null)
vi.mock('../../../src/main/claude-cli-probe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-probe')>()),
  recentClaudeOnWindows: () => seen.windows,
  findClaudeOnWindowsAsync: async () => seen.windows,
  claudeProgramOffWindows: async () => { seen.lookups += 1; return posixClaude() },
}))
vi.mock('../../../src/main/first-start-warmup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/first-start-warmup')>()),
  warmFirstStart: async (file: string) => { seen.warmed.push(file) },
}))
vi.mock('node:child_process', () => ({
  execFile: (file: string, args: string[], _o: unknown, cb: (e: Error | null, r?: { stdout: string; stderr: string }) => void) => {
    seen.calls.push({ file, args })
    if (seen.answer?.error) cb(seen.answer.error)
    else cb(null, { stdout: seen.answer?.stdout ?? '', stderr: '' })
  },
}))

const { claudeAuthStatusCommand, readComputerClaudeAuth, computerClaudeLoginCommand } = await import('../../../src/main/account-web/claude-cli-auth')
const { beginQuitHold, _resetQuitHoldForTest } = await import('../../../src/main/quit-hold')

const ENV = { SystemRoot: 'C:\\Windows', PATH: 'C:\\Tools', HOME: '/home/u', SHELL: '/bin/bash' }
const SIGNED_IN = JSON.stringify({ loggedIn: true, email: 'someone@example.test' })

const NONE = 'Claude Code was not found in the folders your login shell names. Install it, or add its folder to PATH, then try again.'
beforeEach(() => { Object.assign(seen, { windows: null, loginShell: { claude: '/opt/tools/claude' }, folder: 'claude', off: null, calls: [], answer: null, warmed: [], lookups: 0 }) })

describe('the sign-in command for a terminal', () => {
  const LOGIN = ['auth', 'login', '--claudeai']

  it('Windows: claude.exe by its full path, its first start warmed up, PATH kept to full folders', async () => {
    seen.windows = 'C:\\Tools\\claude.exe'
    const got = await computerClaudeLoginCommand({ ...ENV }, 'win32')
    expect([got?.file, got?.args]).toEqual(['C:\\Tools\\claude.exe', LOGIN])
    expect(got?.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
    expect(seen.warmed).toEqual(['C:\\Tools\\claude.exe'])
  })

  it('Windows: an npm claude.cmd goes through the system cmd.exe as one command line', async () => {
    seen.windows = 'C:\\Tools\\claude.cmd'
    const got = await computerClaudeLoginCommand({ ...ENV }, 'win32')
    expect(got?.file).toBe('C:\\Windows\\System32\\cmd.exe')
    expect(got?.args).toBe('/d /v:off /s /c ""C:\\Tools\\claude.cmd" auth login --claudeai"')
    expect(seen.warmed).toEqual([])
  })

  it.each(['win32', 'darwin', 'linux'] as const)('%s: switched off, there is none, and nothing is warmed', async (platform) => {
    seen.windows = 'C:\\Tools\\claude.exe'
    seen.off = { message: 'Claude Code is switched off.' }
    expect(await computerClaudeLoginCommand({ ...ENV }, platform)).toBeNull()
    expect(seen.warmed).toEqual([])
  })

  it('Windows: with no Claude Code there is nothing to run', async () => {
    expect(await computerClaudeLoginCommand({ ...ENV }, 'win32')).toBeNull()
  })

  it.each(['darwin', 'linux'] as const)('%s: the program the sessions start, as the login shell or the installer\'s folder gives it', async (platform) => {
    seen.loginShell = { claude: '/opt/tools/claude' }
    expect((await computerClaudeLoginCommand({ ...ENV }, platform))?.file).toBe('/opt/tools/claude')
    seen.loginShell = null
    seen.folder = '/home/u/.local/bin/claude'
    const got = await computerClaudeLoginCommand({ ...ENV }, platform)
    expect([got?.file, got?.args]).toEqual(['/home/u/.local/bin/claude', LOGIN])
  })
})

describe('once the app is quitting', () => {
  afterEach(() => { _resetQuitHoldForTest() })

  it.each(['darwin', 'linux'] as const)('%s: neither the sign-in command nor the status read looks for Claude Code', async (platform) => {
    beginQuitHold()
    const asked = [computerClaudeLoginCommand({ ...ENV }, platform), readComputerClaudeAuth({ ...ENV }, platform)]
    expect(await Promise.race([...asked, new Promise((r) => setTimeout(() => r('no answer'), 20))])).toBe('no answer')
    expect([seen.lookups, seen.calls]).toEqual([0, []])
  })

  it.each(['win32', 'darwin', 'linux'] as const)('%s: a status read whose lookup was under way starts nothing', async (platform) => {
    seen.windows = 'C:\\Tools\\claude.exe'
    seen.answer = { stdout: SIGNED_IN }
    const asked = readComputerClaudeAuth({ ...ENV }, platform)
    beginQuitHold()
    expect(await Promise.race([asked, new Promise((r) => setTimeout(() => r('no answer'), 20))])).toBe('no answer')
    expect(seen.calls).toEqual([])
  })
})

describe('whether this computer is signed in', () => {
  it.each(['win32', 'darwin', 'linux'] as const)('%s: the CLI\'s own answer', async (platform) => {
    seen.windows = 'C:\\Tools\\claude.exe'
    seen.answer = { stdout: SIGNED_IN }
    expect(await readComputerClaudeAuth({ ...ENV }, platform)).toMatchObject({ authenticated: true, email: 'someone@example.test' })
    expect(seen.calls.map((c) => c.args)).toEqual([['auth', 'status']])
  })

  it('signed out: the CLI exits with an error and still answers, which is not a fault', async () => {
    seen.answer = { error: Object.assign(new Error('exit 1'), { stdout: JSON.stringify({ loggedIn: false }) }) }
    const got = await readComputerClaudeAuth({ ...ENV }, 'linux')
    expect(got.authenticated).toBe(false)
    expect(got.error).toBeUndefined()
  })

  it('a CLI that does not answer is signed out, and said', async () => {
    seen.answer = { error: new Error('not found') }
    expect(await readComputerClaudeAuth({ ...ENV }, 'linux')).toMatchObject({ authenticated: false, error: 'could not determine CLI auth state' })
  })

  it('switched off: nothing is run', async () => {
    seen.off = { message: 'Claude Code is switched off.' }
    expect(await readComputerClaudeAuth({ ...ENV }, 'linux')).toEqual({ authenticated: false, notChecked: 'Claude Code is switched off.' })
    expect(seen.calls).toEqual([])
  })
})

describe('an account\'s sign-in status, off Windows', () => {
  it.each(['darwin', 'linux'] as const)('%s: found only in its installer\'s folder, the full path is the program, with no shell to split it', async (platform) => {
    seen.loginShell = null
    seen.folder = '/home/u x/.local/bin/claude'
    const run = await claudeAuthStatusCommand({ ...ENV }, platform)
    expect(run).toMatchObject({ file: '/home/u x/.local/bin/claude', args: ['auth', 'status'] })
    expect(run.options).not.toHaveProperty('shell')
  })

  it.each(['darwin', 'linux'] as const)('%s: named by the login shell, the full path it named is the program, with no shell', async (platform) => {
    const run = await claudeAuthStatusCommand({ ...ENV }, platform)
    expect(run).toMatchObject({ file: '/opt/tools/claude', args: ['auth', 'status'] })
    expect(run.options).not.toHaveProperty('shell')
  })

  it.each(['darwin', 'linux'] as const)('%s: with none found, nothing runs, and each answer says so', async (platform) => {
    seen.loginShell = null
    await expect(claudeAuthStatusCommand({ ...ENV }, platform)).rejects.toThrow(NONE)
    expect(await computerClaudeLoginCommand({ ...ENV }, platform)).toBeNull()
    expect(await readComputerClaudeAuth({ ...ENV }, platform)).toEqual({ authenticated: false, error: NONE })
    expect(seen.calls).toEqual([])
  })
})
