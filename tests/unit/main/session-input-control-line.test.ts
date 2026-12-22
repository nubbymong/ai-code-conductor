// 2.1.3-beta.42 (#847, #853): the command door (pty:submitCommand, session
// input submitCliCommand). Only the control lines the session's package lists
// are handed to its submit primitive; the Codex package's list is the real one
// here. A package with no list, or no submit member, takes nothing.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

const h = vi.hoisted(() => ({
  submits: [] as Array<{ text: string; opts: Record<string, unknown> }>,
  provider: 'codex' as string,
  controlLine: undefined as ((c: string) => 'take' | 'idle' | null) | undefined,
}))

vi.mock('../../../src/main/providers', () => ({
  getProvider: (id: string) => {
    const submit = (_id: string, text: string, opts: Record<string, unknown>) => { h.submits.push({ text, opts }); return Promise.resolve({ delivered: true }) }
    if (id === 'codex') return { runScreen: { controlLine: (c: string) => h.controlLine!(c), submit } }
    // Another assistant with a submit member and no list of its own.
    return { runScreen: { submit } }
  },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const input = await import('../../../src/main/session-input')
h.controlLine = (await import('../../../src/main/providers/codex/run-screen-doors')).codexControlLine

beforeAll(() => {
  input.setSessionInputPorts({ write: () => {}, run: () => ({}) as never, tmuxWrapped: () => false, providerOf: () => h.provider as never, isAskSession: () => false })
})
beforeEach(() => { h.submits = []; h.provider = 'codex' })

const CR = String.fromCharCode(13)
const LF = String.fromCharCode(10)

describe('the lines the command door types for a Codex session', () => {
  it.each([
    ['/compact', 'idle'],
    ['/plan', 'idle'],
    ['/model', 'take'],
    ['/model gpt-5.5', 'take'],
    ['/model gpt-5.1-codex_max:latest', 'take'],
    ['/model --reasoning=high', 'take'],
    ['/model gpt-5.5 --reasoning=xhigh', 'take'],
    ['/permissions', 'take'],
    ['/permissions :read-only', 'take'],
    ['/permissions :workspace', 'take'],
    ['/permissions :danger-full-access', 'take'],
    ['/permissions :approve-for-me', 'take'],
  ])('%s', async (line, when) => {
    expect(await input.submitCliCommand('s1', line)).toEqual({ delivered: true })
    expect(h.submits).toHaveLength(1)
    expect(h.submits[0]!.text).toBe(line)
    expect(h.submits[0]!.opts.whileWorking).toBe(when === 'take' ? 'take' : undefined)
    expect(h.submits[0]!.opts.command).toBe(true)
  })
})

describe('the lines it types for no one', () => {
  it.each([
    ['a text', 'rm -rf ~'],
    ['a line break after a command', `/model${LF}`],
    ['an Enter after a command', `/compact${CR}`],
    ['two commands', '/compact /model'],
    ['two commands on two lines', `/model${CR}/permissions`],
    ['a space before', ' /model'],
    ['a space after', '/model '],
    ['another command', '/clear'],
    ['another command with words', '/review x'],
    ['a model id with a space', '/model gpt 5.5'],
    ['a model id that starts with a dash', '/model -x'],
    ['a level that is not listed', '/model --reasoning=enormous'],
    ['a level as its own word', '/model --reasoning high'],
    ['a profile that is not Codex\'s', '/permissions :custom'],
    ['a permissions word without its colon', '/permissions workspace'],
    ['a longer command name', '/modelx'],
    ['a line of 201 characters', `/model ${'a'.repeat(194)}`],
  ])('%s', async (_name, line) => {
    expect(await input.submitCliCommand('s1', line)).toEqual({ delivered: false, reason: 'refused-text' })
    expect(h.submits).toEqual([])
  })

  it('a tab of an assistant with no list of its own', async () => {
    h.provider = 'other'
    expect(await input.submitCliCommand('s2', '/model')).toEqual({ delivered: false, reason: 'refused-text' })
    expect(h.submits).toEqual([])
  })
})
