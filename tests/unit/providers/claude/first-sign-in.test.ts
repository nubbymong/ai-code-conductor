// Claude Code's own first sign-in on this computer (src/main/providers/claude/first-sign-in.ts), with stand-in ports
// and a stand-in terminal: already signed in, signs in, given up, failed, and what the sign-in is run with.
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))

const { claudeFirstSignIn } = await import('../../../../src/main/providers/claude/first-sign-in')
type Ports = import('../../../../src/main/providers/claude/first-sign-in').ClaudeFirstSignInPorts
type Run = import('../../../../src/main/providers/core').FirstSignInRun
type Command = import('../../../../src/main/providers/core').FirstSignInCommand

const AMBIENT = ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']
const COMMAND: Command = { file: '/usr/bin/claude', args: ['auth', 'login', '--claudeai'], env: {} }

/** Stand-ins: what the status answers each time it is asked, how the terminal ends, and what was asked of them. */
function world(o: { signedIn?: boolean[]; emails?: Array<string | undefined>; ended?: 'ended' | 'stopped' | 'not-started'; command?: Command | null; account?: { email: string } | null } = {}) {
  const answers = [...(o.signedIn ?? [false, true])]
  const emails = [...(o.emails ?? [undefined])]
  const seen = { envs: [] as Array<Record<string, string>>, runs: [] as Command[], captures: 0 }
  const ports: Ports = {
    env: () => ({ PATH: '/bin', ANTHROPIC_API_KEY: 'k', Anthropic_Base_Url: 'https://example.test' }),
    status: async (env) => {
      seen.envs.push(env)
      const email = emails.length > 1 ? emails.shift() : emails[0]
      return { authenticated: (answers.length > 1 ? answers.shift() : answers[0]) === true, ...(email ? { email } : {}) }
    },
    loginCommand: async (env) => { seen.envs.push(env); return o.command === undefined ? COMMAND : o.command },
    capture: () => { seen.captures++; return o.account === undefined ? { email: 'someone@example.test' } : o.account },
  }
  const run: Run = { terminal: async (command) => { seen.runs.push(command); return o.ended ?? 'ended' } }
  return { ports, run, seen, signIn: () => claudeFirstSignIn(ports, AMBIENT)(run) }
}

describe('signed in already', () => {
  it('is taken as the first account without a terminal', async () => {
    const w = world({ signedIn: [true] })
    expect(await w.signIn()).toEqual({ outcome: 'signed-in' })
    expect([w.seen.runs.length, w.seen.captures]).toEqual([0, 1])
  })
})

describe('a capture that makes no account', () => {
  it.each([['signed in already', { signedIn: [true] }], ['signed in just now', {}]])('%s: the first sign-in failed, since the app has no account', async (_what, o) => {
    const w = world({ ...o, account: null })
    expect(await w.signIn()).toEqual({ outcome: 'failed' })
    expect(w.seen.captures).toBe(1)
  })
})

describe('signed out', () => {
  it('runs the CLI\'s own sign-in in the app\'s terminal, asks the CLI again and takes the account', async () => {
    const w = world()
    expect(await w.signIn()).toEqual({ outcome: 'signed-in' })
    expect(w.seen.runs).toEqual([COMMAND])
    expect(w.seen.captures).toBe(1)
  })

  it('a person who gives up gets "given up", and no account is taken', async () => {
    const w = world({ signedIn: [false], ended: 'stopped' })
    expect(await w.signIn()).toEqual({ outcome: 'given-up' })
    expect(w.seen.captures).toBe(0)
  })

  it('a sign-in finished as the person gave up counts as signed in', async () => {
    const w = world({ signedIn: [false, true], ended: 'stopped' })
    expect(await w.signIn()).toEqual({ outcome: 'signed-in' })
  })

  it.each([['ends signed out', { signedIn: [false] }], ['never starts', { ended: 'not-started' as const }], ['has no program to run', { command: null }]])('a sign-in that %s failed', async (_what, o) => {
    const w = world(o)
    expect(await w.signIn()).toEqual({ outcome: 'failed' })
    expect(w.seen.captures).toBe(0)
  })

  it('a check, or a capture, that throws is a failure, never an account', async () => {
    const w = world()
    w.ports.status = async () => { throw new Error('no answer') }
    expect(await w.signIn()).toEqual({ outcome: 'failed' })
    const c = world({ signedIn: [true] })
    c.ports.capture = () => { throw new Error('not written') }
    expect(await c.signIn()).toEqual({ outcome: 'failed' })
  })
})

describe('who signed in', () => {
  it('is the account the CLI names after the sign-in, not the one before it and not the app\'s first account', async () => {
    const w = world({ signedIn: [false, true], emails: [undefined, 'after@example.test'], account: { email: 'first@example.test' } })
    expect(await w.signIn()).toEqual({ outcome: 'signed-in', account: 'after@example.test' })
  })

  it('is named for a computer that was signed in already', async () => {
    const w = world({ signedIn: [true], emails: ['held@example.test'] })
    expect(await w.signIn()).toEqual({ outcome: 'signed-in', account: 'held@example.test' })
  })
})

describe('what it runs with', () => {
  it('leaves out what would decide who signs in, in any spelling, for the checks and the sign-in alike', async () => {
    const w = world()
    await w.signIn()
    expect(w.seen.envs.length).toBeGreaterThan(1)
    for (const env of w.seen.envs) expect(Object.keys(env)).toEqual(['PATH'])
  })
})
