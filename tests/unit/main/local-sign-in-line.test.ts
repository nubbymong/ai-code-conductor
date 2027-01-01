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
// The program and the line are both the tab's own package's (resolveBinary,
// signInTabLine), shown with Kite, the made-up assistant of
// tests/fixtures/third-harness, for which the app's list of ids
// (src/shared/providers/ids.ts) is opened.
//
// The debug log is stood in, so its line can be read, and so is the answer
// about the installed program. The real line builder runs; nothing is started.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, type MockInstance } from 'vitest'

const log = vi.hoisted(() => ({ warn: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: log.warn, logError: vi.fn() }))

const h = vi.hoisted(() => ({
  /** Ids the app's id list is opened to, beside its own. */
  opened: [] as string[],
  /** The app's id list as the mock hands it out: one array, added to in place. */
  ids: [] as string[],
}))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  h.ids.push(...real.PROVIDER_IDS)
  const opened = (v: unknown): boolean => h.opened.includes(v as string)
  return {
    ...real,
    PROVIDER_IDS: h.ids,
    isProviderId: (v: unknown) => opened(v) || real.isProviderId(v),
  }
})

import { localSignInLine, SIGN_IN_NO_ACCOUNT_REFUSAL } from '../../../src/main/local-sign-in-tab'
import { buildClaudeSignInLine } from '../../../src/main/providers/claude/launch-command'
import { composeProviders } from '../../../src/main/providers/compose'
import { getProvider } from '../../../src/main/providers'
import { registerProviderPackage } from '../../../src/main/providers/core'
import type { ProviderSignInTab } from '../../../src/main/providers/types'
import { LEFT_OUT_ENV } from '../../../src/main/terminal-launch-line'
import { KITE_ID, kitePackage } from '../../fixtures/third-harness/main'

// The same folder and Claude Code on every platform, so the only thing that
// differs between the lines below is the shell they are built for.
const CWD = '/work/sign in project'
const BIN = '/tools/claude-code/claude'
const HOME = '/accounts/profile-test'

/** What Claude Code's package answers when asked for its program. */
let claudeProgram: MockInstance

beforeAll(() => { composeProviders() })
beforeEach(() => {
  log.warn.mockReset()
  claudeProgram = vi.spyOn(getProvider('claude'), 'resolveBinary').mockReturnValue({ cmd: BIN, args: [] })
})
afterEach(() => { claudeProgram.mockRestore() })

describe('localSignInLine: no account home, no line', () => {
  for (const home of [null, ''] as const) {
    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      it(`home ${JSON.stringify(home)} on ${platform}: refuses with the no-account sentence and never looks Claude Code up`, () => {
        let thrown: unknown = null
        try {
          localSignInLine({ sessionId: 'sess-no-home', home, platform, cwd: CWD, held: [], provider: 'claude' })
        } catch (e) {
          thrown = e
        }
        expect(thrown).toBeInstanceOf(Error)
        expect((thrown as Error).message).toBe(SIGN_IN_NO_ACCOUNT_REFUSAL)
        expect(claudeProgram).not.toHaveBeenCalled()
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
      const { line, env } = localSignInLine({ sessionId: 'sess-home', home: HOME, platform: c.platform, cwd: CWD, held: ['HOME'], provider: 'claude' })
      expect(line).toBe(c.want())
      // The shell's environment also gets the names the line clears.
      expect(Object.keys(env)).toEqual([LEFT_OUT_ENV])
      expect(env[LEFT_OUT_ENV].split(' ')).toContain('ANTHROPIC_API_KEY')
      expect(claudeProgram).toHaveBeenCalledTimes(1)
      expect(log.warn).not.toHaveBeenCalled()
    })
  }
})

describe('localSignInLine: the program is the tab\'s own assistant\'s', () => {
  const KITE_BIN = '/opt/kite/bin/kite'
  const kiteProgram = vi.fn((): { cmd: string; args: string[] } | null => ({ cmd: KITE_BIN, args: [] }))
  const kiteLine = vi.fn((tab: ProviderSignInTab) => `run ${tab.program} in ${tab.cwd}`)
  beforeAll(() => {
    h.opened.push(KITE_ID)
    h.ids.push(KITE_ID)
    registerProviderPackage({ ...kitePackage, session: { ...kitePackage.session, localSignInTab: true, resolveBinary: kiteProgram, signInTabLine: kiteLine } })
  })
  beforeEach(() => { kiteProgram.mockClear(); kiteLine.mockClear() })

  const kiteTab = (): { line: string } => localSignInLine({ sessionId: 'sess-kite', home: HOME, platform: 'linux', cwd: CWD, held: [], provider: KITE_ID })

  // Mutation to prove this can fail: ask Claude Code's package for the program of every tab.
  it('builds Kite\'s line with Kite\'s program, and never asks Claude Code for its own', () => {
    expect(kiteTab().line).toBe(`run ${KITE_BIN} in ${CWD}`)
    expect(kiteProgram).toHaveBeenCalledTimes(1)
    expect(claudeProgram).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: build the line without a program.
  it('an assistant that names no program gets no line, and the tab says so', () => {
    kiteProgram.mockReturnValueOnce(null)
    expect(kiteTab).toThrow('the Kite provider resolved no executable')
    expect(kiteLine).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: hand on whatever the package answers.
  it.each([[undefined], [null], [''], ['  '], [7]])('an assistant whose line is %j starts nothing, and the tab says so', (answer) => {
    kiteLine.mockReturnValueOnce(answer as never)
    expect(kiteTab).toThrow('the Kite provider gave no line for its sign-in tab')
  })
})
