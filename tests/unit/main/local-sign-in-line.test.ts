// localSignInLine on its own (src/main/local-sign-in-tab.ts):
// the line a sign-in tab on this computer types.
//
// pty-manager's account checks refuse a sign-in tab with no account home
// before this is reached (signInTabAccountRefusal), so the tests that drive
// the real spawnPty never get here without one. This is the second guard, so
// it is tested here, directly. With no account home it builds no line, says
// why, and never looks Claude Code up: a Claude Code typed then would run on
// this computer's own Claude sign-in, and a /login in it would replace that
// sign-in. With a home it gives exactly the line the Claude tab's own builder
// (buildClaudeSignInLine) gives for this platform's shell, and looks Claude
// Code up once.
//
// Only the debug log is stood in, so its line can be read. The real line
// builder runs; nothing is started.
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'

const log = vi.hoisted(() => ({ warn: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: log.warn, logError: vi.fn() }))

import { localSignInLine, SIGN_IN_NO_ACCOUNT_REFUSAL } from '../../../src/main/local-sign-in-tab'
import { buildClaudeSignInLine } from '../../../src/main/providers/claude/launch-command'
import { composeProviders } from '../../../src/main/providers/compose'
import { LEFT_OUT_ENV } from '../../../src/main/terminal-launch-line'

// The same folder and Claude Code on every platform, so the only thing that
// differs between the lines below is the shell they are built for.
const CWD = '/work/sign in project'
const BIN = '/tools/claude-code/claude'
const HOME = '/accounts/profile-test'

beforeAll(() => { composeProviders() })
beforeEach(() => { log.warn.mockReset() })

describe('localSignInLine: no account home, no line', () => {
  for (const home of [null, ''] as const) {
    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      it(`home ${JSON.stringify(home)} on ${platform}: refuses with the no-account sentence and never looks Claude Code up`, () => {
        const claudeBin = vi.fn(() => BIN)
        let thrown: unknown = null
        try {
          localSignInLine({ sessionId: 'sess-no-home', home, platform, cwd: CWD, claudeBin, held: [], provider: 'claude' })
        } catch (e) {
          thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        expect((thrown as Error).message).toBe(SIGN_IN_NO_ACCOUNT_REFUSAL)
        expect(claudeBin).not.toHaveBeenCalled()
        // It says why in the log, naming the session.
        expect(log.warn).toHaveBeenCalledTimes(1)
        expect(String(log.warn.mock.calls[0][0])).toContain('session sess-no-home')
        expect(String(log.warn.mock.calls[0][0])).toContain('no account home')
      })
    }
  }
})

describe('localSignInLine: under the account home, the Claude tab builder line', () => {
  // A sign-in tab is on an account, so its line clears the names that decide who signs in.
  const winLine = buildClaudeSignInLine({ platform: 'win32', cwd: CWD, claudeBin: BIN, leftOutFromEnv: true })
  const posixLine = buildClaudeSignInLine({ platform: 'posix', cwd: CWD, claudeBin: BIN, leftOutFromEnv: true })

  it('the Windows and POSIX lines differ, so the cases below can tell which one was built', () => {
    expect(winLine).not.toBe(posixLine)
    expect(winLine).toContain(BIN)
    expect(posixLine).toContain(BIN)
  })

  const cases: Array<{ platform: NodeJS.Platform; want: () => string }> = [
    { platform: 'win32', want: () => winLine },
    { platform: 'linux', want: () => posixLine },
    { platform: 'darwin', want: () => posixLine },
  ]
  for (const c of cases) {
    it(`on ${c.platform}: exactly the ${c.platform === 'win32' ? 'Windows' : 'POSIX'} line, with Claude Code looked up once`, () => {
      const claudeBin = vi.fn(() => BIN)
      const { line, env } = localSignInLine({ sessionId: 'sess-home', home: HOME, platform: c.platform, cwd: CWD, claudeBin, held: ['HOME'], provider: 'claude' })
      expect(line).toBe(c.want())
      // The shell's environment also gets the names the line clears.
      expect(Object.keys(env)).toEqual([LEFT_OUT_ENV])
      expect(env[LEFT_OUT_ENV].split(' ')).toContain('ANTHROPIC_API_KEY')
      expect(claudeBin).toHaveBeenCalledTimes(1)
      expect(log.warn).not.toHaveBeenCalled()
    })
  }
})
