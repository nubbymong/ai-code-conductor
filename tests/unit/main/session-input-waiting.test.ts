// 2.1.3-beta.42 (#853): a prompt button's presses while one of them waits for
// a turn to end (src/main/session-input, submitPrompt). The same text pressed
// again does not queue a second copy; another press goes after the waiting
// one, and is told it waits.
import { describe, it, expect, beforeAll, vi } from 'vitest'

const h = vi.hoisted(() => ({
  prompts: [] as Array<{ text: string; onWaiting?: () => void; stillWanted?: (writing?: boolean) => boolean; answer: (r: unknown) => void }>,
}))

vi.mock('../../../src/main/providers', () => ({
  getProvider: () => ({
    runScreen: {
      prompt: (_id: string, text: string, opts: { onWaiting?: () => void; stillWanted?: (writing?: boolean) => boolean }) =>
        new Promise((answer) => { h.prompts.push({ text, onWaiting: opts.onWaiting, stillWanted: opts.stillWanted, answer }) }),
    },
  }),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const input = await import('../../../src/main/session-input')
const logger = await import('../../../src/main/debug-logger')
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

  it('the log says why a press was dropped: the repeat window, or the first still in hand past it', async () => {
    h.prompts.length = 0
    vi.mocked(logger.logInfo).mockClear()
    const one = input.submitPrompt('s-word', 'carry on', 'send')
    expect(await input.submitPrompt('s-word', 'carry on', 'send')).toEqual({ outcome: 'dropped' })
    await after(input.PROMPT_REPEAT_WINDOW_MS + 100)
    expect(await input.submitPrompt('s-word', 'carry on', 'send')).toEqual({ outcome: 'dropped' })
    const words = vi.mocked(logger.logInfo).mock.calls.map((c) => c[0])
    expect(words).toEqual([
      '[prompt-button] s-word: a prompt of 8 characters pressed again within the repeat window, so dropped',
      '[prompt-button] s-word: a prompt of 8 characters pressed again before the first had its answer, so dropped',
    ])
    h.prompts[0]!.answer({ outcome: 'sent' })
    await one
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

// 2.1.3-beta.45 (#904): a press under way for PROMPT_SLOW_SAID_MS with no
// answer says it waits, whatever it waits for, and says whether it can still
// be taken back.
describe('a press that takes long', () => {
  const said = () => {
    const words: boolean[] = []
    return { words, tell: (canTakeBack: boolean) => { words.push(canTakeBack) } }
  }

  it('says it waits once, after 3 seconds and not before; a quick answer says nothing', async () => {
    h.prompts.length = 0
    vi.useFakeTimers()
    try {
      expect(input.PROMPT_SLOW_SAID_MS).toBe(3_000)
      const slow = said()
      const one = input.submitPrompt('s-slow', 'carry on', 'send', slow.tell, () => true)
      await vi.advanceTimersByTimeAsync(2_999)
      expect(slow.words).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(slow.words).toEqual([true])
      await vi.advanceTimersByTimeAsync(60_000)
      expect(slow.words).toEqual([true])
      h.prompts[0]!.answer({ outcome: 'sent' })
      expect(await one).toEqual({ outcome: 'sent' })
      const quick = said()
      const two = input.submitPrompt('s-quick', 'carry on', 'send', quick.tell, () => true)
      await vi.advanceTimersByTimeAsync(10)
      h.prompts[1]!.answer({ outcome: 'sent' })
      await two
      await vi.advanceTimersByTimeAsync(60_000)
      expect(quick.words).toEqual([])
    } finally { vi.useRealTimers() }
  })

  it('being typed, it says it can no longer be taken back; held for a turn again, that it can', async () => {
    h.prompts.length = 0
    vi.useFakeTimers()
    try {
      const typing = said()
      const one = input.submitPrompt('s-long', 'carry on', 'send', typing.tell, () => true)
      await vi.advanceTimersByTimeAsync(0)
      h.prompts[0]!.stillWanted!(true)
      await vi.advanceTimersByTimeAsync(input.PROMPT_SLOW_SAID_MS)
      expect(typing.words).toEqual([false])
      // The text stands at the prompt while a turn runs: it can be taken back.
      h.prompts[0]!.onWaiting!()
      expect(typing.words).toEqual([false, true])
      h.prompts[0]!.answer({ outcome: 'sent' })
      await one
      // Told it waits for a turn first, then typed.
      const waited = said()
      const two = input.submitPrompt('s-turn', 'carry on', 'send', waited.tell, () => true)
      await vi.advanceTimersByTimeAsync(0)
      h.prompts[1]!.onWaiting!()
      h.prompts[1]!.stillWanted!(true)
      expect(waited.words).toEqual([true, false])
      // Taken out again for something else's keys: not written while it waits.
      h.prompts[1]!.stillWanted!(false)
      expect(waited.words).toEqual([true, false, true])
      h.prompts[1]!.answer({ outcome: 'sent' })
      await two
    } finally { vi.useRealTimers() }
  })

  it('Type it only says it too, and cannot be taken back once typed', async () => {
    vi.useFakeTimers()
    try {
      const typed = said()
      const one = input.submitPrompt('s-only', 'a'.repeat(80_000), 'type', typed.tell, () => true)
      await vi.advanceTimersByTimeAsync(input.PROMPT_SLOW_SAID_MS)
      expect(typed.words).toEqual([false])
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await one).toEqual({ outcome: 'typed' })
    } finally { vi.useRealTimers() }
  })
})
