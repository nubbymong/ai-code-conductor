// 2.1.3-beta.25 plan phase 3: the session input module's
// door for a launch's command at its CLI's first ready prompt
// (submitFirstCommand: a Codex Plan mode launch's /plan on another machine).
// It types through the run screen of the provider that runs the session, by
// its submit primitive as one of the CLI's own commands, with the caller's
// wait and "still wanted"; a provider with no submit member takes nothing.
// The same door serves the status strip's Compact and the command bar's model
// pill on a Codex session on another machine (submitCliCommand, through
// pty:submitCommand), with its own short wait.
import { describe, it, expect, beforeAll, vi } from 'vitest'

const h = vi.hoisted(() => ({
  infos: [] as string[],
  submits: [] as Array<{ sessionId: string; text: string; opts: Record<string, unknown> }>,
  provider: 'codex' as string,
}))

vi.mock('../../../src/main/providers', () => ({
  getProvider: (id: string) => {
    if (id === 'codex') return { runScreen: {
      controlLine: (c: string) => (c === '/compact' ? 'idle' : c === '/model' ? 'take' : null),
      submit: (sessionId: string, text: string, opts: Record<string, unknown>) => { h.submits.push({ sessionId, text, opts }); return Promise.resolve({ delivered: true }) },
    } }
    if (id === 'claude') return { runScreen: { open: () => {}, close: () => {}, resize: () => {}, has: () => false } }
    throw new Error(`no provider ${id}`)
  },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.infos.push(m) }, logWarn: () => {}, logError: () => {} }))

const input = await import('../../../src/main/session-input')

beforeAll(() => {
  input.setSessionInputPorts({
    write: () => {},
    run: () => ({}) as never,
    tmuxWrapped: () => false,
    providerOf: () => h.provider as never,
    isAskSession: () => false,
  })
})

describe('a launch\'s command for the first prompt (submitFirstCommand)', () => {
  it('goes to the session\'s provider\'s submit primitive as a command, with the caller\'s wait and its still-wanted check', async () => {
    h.provider = 'codex'
    const stillWanted = () => true
    expect(await input.submitFirstCommand('remote-codex', '/plan', { readyWaitMs: 120_000, stillWanted })).toEqual({ delivered: true })
    expect(h.submits).toEqual([{ sessionId: 'remote-codex', text: '/plan', opts: { readyWaitMs: 120_000, stillWanted, command: true, explain: true, firstReady: { interrupted: expect.any(Function) } } }])
  })

  // Fix round 1: at the FIRST ready prompt only; the primitive's word that
  // the prompt was taken first reaches the caller.
  it("asks for the first ready prompt only, and the primitive's word that the prompt was taken first reaches the caller", async () => {
    h.provider = 'codex'
    h.submits.length = 0
    let taken = 0
    await input.submitFirstCommand('remote-codex', '/plan', { readyWaitMs: 120_000, stillWanted: () => true, interrupted: () => { taken++ } })
    const first = h.submits[0].opts.firstReady as { interrupted: () => void }
    expect(taken).toBe(0)
    first.interrupted()
    expect(taken).toBe(1)
    // A Compact or a model pill press is not a first-prompt command.
    h.submits.length = 0
    await input.submitCliCommand('remote-codex', '/compact')
    expect(h.submits[0].opts.firstReady).toBeUndefined()
  })

  it('a provider with no submit member takes nothing and says so', async () => {
    h.provider = 'claude'
    h.submits.length = 0
    expect(await input.submitFirstCommand('remote-claude', '/plan', { readyWaitMs: 1, stillWanted: () => true })).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.submits).toEqual([])
    expect(h.infos.some((m) => m.includes("remote-claude: a launch's command for the first prompt was not taken"))).toBe(true)
  })
})

describe('a command from the status strip or the command bar (submitCliCommand)', () => {
  it("goes to the session's provider's submit primitive as a command, with the short wait and nothing else", async () => {
    h.provider = 'codex'
    h.submits.length = 0
    expect(await input.submitCliCommand('remote-codex', '/compact')).toEqual({ delivered: true })
    expect(h.submits).toEqual([{ sessionId: 'remote-codex', text: '/compact', opts: { readyWaitMs: input.CLI_COMMAND_READY_WAIT_MS, explain: true, command: true } }])
    expect(input.CLI_COMMAND_READY_WAIT_MS).toBe(2_000)
  })

  // 2.1.3-beta.42 (#847, #853): the package's list says which lines it types
  // and when; a line it does not list reaches nothing.
  it('one that may run in a turn is handed with that rule and the word when it waits; one not listed is refused', async () => {
    h.provider = 'codex'
    h.submits.length = 0
    let told = 0
    expect(await input.submitCliCommand('remote-codex', '/model', () => { told++ })).toEqual({ delivered: true })
    expect(h.submits[0].opts).toEqual({ readyWaitMs: input.CLI_COMMAND_READY_WAIT_MS, explain: true, whileWorking: 'take', onWaiting: expect.any(Function), command: true })
    ;(h.submits[0].opts.onWaiting as () => void)()
    expect(told).toBe(1)
    h.submits.length = 0
    expect(await input.submitCliCommand('remote-codex', 'rm -rf ~')).toEqual({ delivered: false, reason: 'refused-text' })
    expect(h.submits).toEqual([])
  })

  it('a provider with no submit member takes nothing and says so', async () => {
    h.provider = 'claude'
    h.submits.length = 0
    expect(await input.submitCliCommand('remote-claude', '/model')).toEqual({ delivered: false, reason: 'session-gone' })
    expect(h.submits).toEqual([])
    expect(h.infos.some((m) => m.includes('remote-claude: a command from the status strip or the command bar was not taken'))).toBe(true)
  })
})
