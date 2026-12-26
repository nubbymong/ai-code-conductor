// 2.1.3-beta.42 (#853): a prompt button's presses while one of them waits for
// a turn to end (src/main/session-input, submitPrompt). The same text pressed
// again does not queue a second copy; another press goes after the waiting
// one, and is told it waits.
import { describe, it, expect, beforeAll, vi } from 'vitest'

const h = vi.hoisted(() => ({
  prompts: [] as Array<{ text: string; onWaiting?: () => void; stillWanted?: () => boolean; answer: (r: unknown) => void }>,
}))

vi.mock('../../../src/main/providers', () => ({
  getProvider: () => ({
    runScreen: {
      prompt: (_id: string, text: string, opts: { onWaiting?: () => void; stillWanted?: () => boolean }) =>
        new Promise((answer) => { h.prompts.push({ text, onWaiting: opts.onWaiting, stillWanted: opts.stillWanted, answer }) }),
    },
  }),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const input = await import('../../../src/main/session-input')
const run = {} as never

beforeAll(() => {
  input.setSessionInputPorts({ write: () => {}, run: () => run, tmuxWrapped: () => false, providerOf: () => 'codex' as never, isAskSession: () => false })
})

const after = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('a press while one waits for the turn', () => {
  it('the same text is dropped for as long as it waits; another waits with it and is told', async () => {
    let first = 0
    const one = input.submitPrompt('s-wait', 'carry on', 'send', () => { first++ })
    await after(0)
    h.prompts[0]!.onWaiting!()
    expect(first).toBe(1)
    await after(input.PROMPT_REPEAT_WINDOW_MS + 100)
    expect(await input.submitPrompt('s-wait', 'carry on', 'send')).toEqual({ outcome: 'dropped' })
    let second = 0
    const two = input.submitPrompt('s-wait', 'and then this', 'send', () => { second++ })
    expect(second).toBe(1)
    expect(h.prompts.map((p) => p.text)).toEqual(['carry on'])
    h.prompts[0]!.answer({ outcome: 'sent' })
    expect(await one).toEqual({ outcome: 'sent' })
    await after(0)
    expect(h.prompts.map((p) => p.text)).toEqual(['carry on', 'and then this'])
    h.prompts[1]!.onWaiting!()
    expect(second).toBe(1)
    h.prompts[1]!.answer({ outcome: 'sent' })
    expect(await two).toEqual({ outcome: 'sent' })
  })

  it('the same text is dropped too while the first is still being typed, however long that takes; another text is not', async () => {
    h.prompts.length = 0
    let told = 0
    const one = input.submitPrompt('s-typing', 'carry on', 'send', () => { told++ })
    await after(input.PROMPT_REPEAT_WINDOW_MS + 100)
    expect(await input.submitPrompt('s-typing', 'carry on', 'send')).toEqual({ outcome: 'dropped' })
    const two = input.submitPrompt('s-typing', 'and then this', 'send')
    h.prompts[0]!.answer({ outcome: 'sent' })
    expect(await one).toEqual({ outcome: 'sent' })
    await after(0)
    expect(h.prompts.map((p) => p.text)).toEqual(['carry on', 'and then this'])
    h.prompts[1]!.answer({ outcome: 'sent' })
    expect(await two).toEqual({ outcome: 'sent' })
    expect(told).toBe(0)
    const again = input.submitPrompt('s-typing', 'carry on', 'send')
    await after(0)
    expect(h.prompts.length).toBe(3)
    h.prompts[2]!.answer({ outcome: 'sent' })
    expect(await again).toEqual({ outcome: 'sent' })
  })

  it('once it has gone, the same text is a new press', async () => {
    h.prompts.length = 0
    const one = input.submitPrompt('s-again', 'carry on', 'send')
    await after(0)
    h.prompts[0]!.onWaiting!()
    await after(input.PROMPT_REPEAT_WINDOW_MS + 100)
    h.prompts[0]!.answer({ outcome: 'sent' })
    await one
    const two = input.submitPrompt('s-again', 'carry on', 'send')
    await after(0)
    expect(h.prompts.length).toBe(2)
    h.prompts[1]!.answer({ outcome: 'sent' })
    expect(await two).toEqual({ outcome: 'sent' })
  })
})

describe('a text its caller takes back while it waits', () => {
  it('the run screen is told, the same text is a new press, and one not yet typed is never typed', async () => {
    h.prompts.length = 0
    let wanted = true
    const one = input.submitPrompt('s-back', 'closing soon', 'send', () => {}, () => wanted)
    await after(0)
    h.prompts[0]!.onWaiting!()
    expect(h.prompts[0]!.stillWanted!()).toBe(true)
    let queued = true
    const behind = input.submitPrompt('s-back', 'and this', 'send', () => {}, () => queued)
    queued = false
    wanted = false
    expect(h.prompts[0]!.stillWanted!()).toBe(false)
    const again = input.submitPrompt('s-back', 'closing soon', 'send')
    h.prompts[0]!.answer({ outcome: 'not-sent', reason: 'session-gone' })
    await one
    expect(await behind).toEqual({ outcome: 'not-sent', reason: 'session-gone' })
    await after(0)
    expect(h.prompts.map((p) => p.text)).toEqual(['closing soon', 'closing soon'])
    h.prompts[1]!.answer({ outcome: 'sent' })
    expect(await again).toEqual({ outcome: 'sent' })
  })
})
