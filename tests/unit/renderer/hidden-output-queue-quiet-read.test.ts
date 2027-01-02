// 2.1.3-beta.31 lane L5r: a QUIET screen read (quietScreenRead), for a check
// that reads every tab's screen, hidden tabs too, on a timer (the account
// prompt, SwitchAccountChoice). An ordinary read writes what a hidden
// terminal queued and keeps it writing each chunk at once for
// SCREEN_READ_LIVE_MS (hidden-output-queue.test.ts), so a check reading every
// few seconds kept every hidden tab live. A quiet read leaves the queue, its
// timer and the live window as they are, and reads the screen as xterm has
// it; a batch xterm has not parsed yet still answers no screen. Its wiring
// with the mounted view and the check is pinned in
// account-prompt-hidden-tab.test.tsx.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createHiddenOutputQueue,
  quietScreenRead,
  HIDDEN_OUTPUT_FLUSH_MS,
  SCREEN_READ_LIVE_MS,
} from '../../../src/renderer/components/terminal/hiddenOutputQueue'

/** `parse()` stands for xterm finishing its parse of what was written. */
function harness(visible = false) {
  const writes: string[] = []
  let pending: Array<() => void> = []
  const state = { visible }
  const q = createHiddenOutputQueue({
    write: (c, parsed) => {
      writes.push(c)
      if (parsed) pending.push(parsed)
    },
    isVisible: () => state.visible,
  })
  const parse = () => { const p = pending; pending = []; p.forEach((cb) => cb()) }
  return { q, writes, state, parse }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] }) })
afterEach(() => { vi.useRealTimers() })

describe('a quiet screen read of a hidden terminal (L5r)', () => {
  it('writes nothing of what is queued, and the batch is written on time, as one', () => {
    const h = harness(false)
    h.q.push('a')
    vi.advanceTimersByTime(HIDDEN_OUTPUT_FLUSH_MS / 2)
    expect(quietScreenRead(() => h.q.prepareScreenRead())).toEqual({ behind: false })
    h.q.push('b')
    expect(h.writes).toEqual([])
    vi.advanceTimersByTime(HIDDEN_OUTPUT_FLUSH_MS / 2)
    expect(h.writes).toEqual(['ab'])
  })

  it('opens no live window: the output after it is still batched', () => {
    const h = harness(false)
    quietScreenRead(() => h.q.prepareScreenRead())
    h.q.push('a')
    h.q.push('b')
    expect(h.writes).toEqual([])
    vi.advanceTimersByTime(HIDDEN_OUTPUT_FLUSH_MS)
    expect(h.writes).toEqual(['ab'])
    // Read quietly every few hundred ms for longer than a live window: every
    // chunk still goes out in its interval's batch.
    for (let t = 0; t < SCREEN_READ_LIVE_MS * 2; t += 250) {
      quietScreenRead(() => h.q.prepareScreenRead())
      h.q.push('x')
      vi.advanceTimersByTime(250)
      h.parse()
    }
    expect(h.writes.slice(1).every((w) => w === 'xxxx')).toBe(true)
  })

  it('answers no screen while a batch is not yet parsed, as an ordinary read does, and the screen once it is', () => {
    const h = harness(false)
    h.q.push('a')
    vi.advanceTimersByTime(HIDDEN_OUTPUT_FLUSH_MS)
    expect(h.writes).toEqual(['a'])
    expect(quietScreenRead(() => h.q.prepareScreenRead().behind)).toBe(true)
    h.parse()
    expect(quietScreenRead(() => h.q.prepareScreenRead().behind)).toBe(false)
  })

  it('is quiet only inside the read it wraps: an ordinary read after it still writes the queue and goes live, also after a read that threw', () => {
    const h = harness(false)
    h.q.push('a')
    expect(() => quietScreenRead(() => { h.q.prepareScreenRead(); throw new Error('reader failed') })).toThrow('reader failed')
    expect(h.writes).toEqual([])
    expect(h.q.prepareScreenRead().behind).toBe(true)
    expect(h.writes).toEqual(['a'])
    h.parse()
    h.q.push('b')
    expect(h.writes).toEqual(['a', 'b'])
  })

  it('answers what the read returns', () => {
    const h = harness(false)
    expect(quietScreenRead(() => (h.q.prepareScreenRead().behind ? null : 'screen'))).toBe('screen')
  })

  it('the visible terminal: nothing queued, and the screen is current', () => {
    const h = harness(true)
    h.q.push('a')
    expect(quietScreenRead(() => h.q.prepareScreenRead())).toEqual({ behind: false })
    expect(h.writes).toEqual(['a'])
  })

  it('a disposed terminal: no screen held back', () => {
    const h = harness(false)
    h.q.push('a')
    h.q.dispose()
    expect(quietScreenRead(() => h.q.prepareScreenRead())).toEqual({ behind: false })
    expect(h.writes).toEqual([])
  })
})
