// A shell or PowerShell profile runs inside the session's shell, after the app has made the session's environment. On
// an added account (and in a sign-in tab), the names the assistant's package lists as deciding who signs in are
// therefore cleared by the launch line itself, before the program starts: the session's environment names them in one
// variable (LEFT_OUT_ENV, terminal-launch-line.ts leftOutValue), never one the app set for the session, and the line
// refers to that variable.
// A line for a session with no such variable is byte for byte what it was. Pure: no process is started
// (launch-line-left-out-shells.test.ts runs the statement in real shells, on CI only).
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const { LEFT_OUT_ENV, leftOutStatement, leftOutValue } = await import('../../../src/main/terminal-launch-line')
const { buildClaudeLaunchCommand, buildClaudeSignInLine } = await import('../../../src/main/providers/claude/launch-command')
const { claudeShellLine } = await import('../../../src/main/providers/claude/direct-launch')
const { claudeAuthorityEnvVariables } = await import('../../../src/main/providers/claude/managed-launch')
const { buildClaudeLocalSpawn: buildClaudeParts, CLAUDE_SPAWN_PART, claudeTerminalTabEnv, claudeSignInTabPath, elevatedKeptVariables } = await import('../../../src/main/providers/claude/spawn')
const { flatLaunch } = await import('../../helpers/flat-launch')
const buildClaudeLocalSpawn = flatLaunch(CLAUDE_SPAWN_PART, buildClaudeParts, { terminalTabEnv: claudeTerminalTabEnv, terminalTabKeeps: elevatedKeptVariables, signInTabPath: claudeSignInTabPath })
type Options = Parameters<typeof buildClaudeLaunchCommand>[0]

const UUID = '0123abcd-4567-89ab-cdef-0123456789ab'

describe('the names a launch line clears', () => {
  it('are the listed names the session\'s environment does not hold, and the variable itself', () => {
    expect(leftOutValue(['SIGN_IN_KEY', 'APP_SET', 'SIGN_IN_URL'], ['APP_SET', 'OTHER'], 'linux')).toBe(`SIGN_IN_KEY SIGN_IN_URL ${LEFT_OUT_ENV}`)
  })

  it('are compared in any spelling on Windows, and as written elsewhere', () => {
    expect(leftOutValue(['APP_SET', 'SIGN_IN_KEY'], ['App_Set'], 'win32')).toBe(`SIGN_IN_KEY ${LEFT_OUT_ENV}`)
    expect(leftOutValue(['APP_SET'], ['App_Set'], 'darwin')).toBe(`APP_SET ${LEFT_OUT_ENV}`)
  })

  it('hold only words a shell takes as names, and there is no value when there is none', () => {
    expect(leftOutValue(['A B', 'x;y', '$(z)', ''], [], 'linux')).toBeNull()
  })

  it('are all carried for the list the assistant\'s package gives', () => {
    const named = leftOutValue(claudeAuthorityEnvVariables(), ['ANTHROPIC_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR'], 'linux')!.split(' ')
    expect(named).toContain('ANTHROPIC_API_KEY')
    expect(named).not.toContain('ANTHROPIC_CONFIG_DIR')
    expect(named).not.toContain('CLAUDE_SECURESTORAGE_CONFIG_DIR')
    expect(named).not.toContain('HTTPS_PROXY')
    expect(named).not.toContain('NODE_EXTRA_CA_CERTS')
    expect(named.length).toBe(claudeAuthorityEnvVariables().length - 2 + 1)
  })
})

const posix = (over: Partial<Options> = {}): Options => ({
  platform: 'posix', cwd: "/home/a b/it's here", claudeBin: '/opt/my tools/claude', extraFlags: ' --effort high', agentsFlag: '',
  useResumePicker: false, pickerScript: null, ...over,
})
const windows = (over: Partial<Options> = {}): Options => ({
  platform: 'win32', cwd: "C:\\a b\\it's here", claudeBin: 'C:\\tools\\claude.exe', extraFlags: ' --effort high', agentsFlag: '',
  useResumePicker: false, pickerScript: null, ...over,
})

const ROUTES: ReadonlyArray<readonly [string, Partial<Options>]> = [
  ['a fresh start', {}],
  ['an opening question', { askPrompt: true }],
  ['an exact resume', { resumeUuid: UUID }],
  ['the resume list', { useResumePicker: true, pickerScript: '/res/resume-picker.js', pickerAnswer: { node: 'C:\\node\\node.exe', skipped: null } as never }],
  ['the resume list asked for and not there', { useResumePicker: true, pickerScript: null }],
]

describe('a value of the variable the app itself was started with reaches no session', () => {
  const source = { SystemRoot: 'C:\\Windows', PATH: 'C:\\Windows\\System32', SHELL: '/bin/bash', CCC_LEFT_OUT: 'A', ccc_left_out: 'B', KEEP: '1' }
  it.each([['a terminal tab', true], ['a Claude session', false]] as const)('%s', (_name, shellOnly) => {
    const { env } = buildClaudeLocalSpawn({ sessionId: 's1', shellOnly, cols: 80, rows: 24 }, source)
    expect(Object.keys(env).filter((k) => k.toUpperCase() === LEFT_OUT_ENV)).toEqual([])
    expect(env.KEEP).toBe('1')
  })
})

describe('the launch line', () => {
  for (const [name, over] of ROUTES) {
    it(`clears them before the program on macOS and Linux: ${name}`, () => {
      const plain = buildClaudeLaunchCommand(posix(over))
      const line = buildClaudeLaunchCommand(posix({ ...over, leftOutFromEnv: true }))
      expect(line).toBe(plain.replace("here' && ", `here' && ${leftOutStatement(false)}`))
      expect(line).not.toBe(plain)
      expect(line.indexOf(leftOutStatement(false))).toBeLessThan(line.indexOf('/opt/my tools/claude'))
      expect(buildClaudeLaunchCommand(posix({ ...over, leftOutFromEnv: false }))).toBe(plain)
    })

    it(`clears them before the program in PowerShell: ${name}`, () => {
      const plain = buildClaudeLaunchCommand(windows(over))
      const line = buildClaudeLaunchCommand(windows({ ...over, leftOutFromEnv: true }))
      expect(line).toBe(plain.replace("here'; ", `here'; ${leftOutStatement(true)}`))
      expect(line).not.toBe(plain)
      expect(line.indexOf(leftOutStatement(true))).toBeLessThan(line.indexOf('claude.exe'))
      expect(buildClaudeLaunchCommand(windows({ ...over, leftOutFromEnv: false }))).toBe(plain)
    })
  }

  it('names the variable, never the names themselves, so its length does not follow the list', () => {
    // The shell's parser splits the list into words, whatever the shell's own field separator is set to.
    expect(leftOutStatement(false)).toBe(`eval "unset ${LEFT_OUT_ENV} $${LEFT_OUT_ENV}" && `)
    expect(leftOutStatement(true)).toBe(`foreach ($n in -split $env:${LEFT_OUT_ENV}) { if ($n) { Microsoft.PowerShell.Management\\Remove-Item -LiteralPath "env:$n" -ErrorAction 0 } }; `)
  })

  it('keeps within what a macOS terminal holds on one line, with a long path to Claude Code', () => {
    const bin = `/Users/${'n'.repeat(32)}/.local/share/claude/versions/2.1.999/bin/claude`
    const line = buildClaudeLaunchCommand(posix({ claudeBin: bin, cwd: `/Users/${'n'.repeat(32)}/work/a-project`, useResumePicker: true, pickerScript: '/Users/n/res/scripts/resume-picker.js', leftOutFromEnv: true }))
    expect(line.length).toBeLessThan(1024)
  })

  it('is a sign-in tab\'s line too', () => {
    for (const platform of ['posix', 'win32'] as const) {
      const at = platform === 'posix' ? { platform, cwd: '/w', claudeBin: '/usr/bin/claude' } : { platform, cwd: 'C:\\w', claudeBin: 'C:\\tools\\claude.exe' }
      expect(buildClaudeSignInLine({ ...at, leftOutFromEnv: true })).toContain(leftOutStatement(platform === 'win32'))
      expect(buildClaudeSignInLine(at)).not.toContain(LEFT_OUT_ENV)
    }
  })

  it('is read off the environment the shell got: named there, the line clears', () => {
    const i = { platform: 'linux', cwd: '/w', claudeBin: '/usr/bin/claude', extraFlags: '', agentsFlag: '', agentsFromEnv: false, useResumePicker: false, pickerScript: null, sessionId: 'tab-1' }
    expect(claudeShellLine({ ...i, env: { [LEFT_OUT_ENV]: `SIGN_IN_KEY ${LEFT_OUT_ENV}` } })).toContain(leftOutStatement(false))
    expect(claudeShellLine({ ...i, env: {} })).not.toContain(LEFT_OUT_ENV)
  })
})
