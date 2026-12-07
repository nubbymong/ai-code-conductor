// 2.1.3-beta.31 (planning #536, RC1 candidate c; plan section 3.4, lane L7):
// a hidden tab's batch that xterm never reports parsed. A screen read of a
// hidden terminal answers "no screen" while a batch it was handed is not
// parsed (aicc_planning#303); a report that never came held every read back
// for good, so a marker was never typed and a paste's placeholder never seen
// while the tab sat idle. The batch now holds reads back for at most
// PARSE_WAIT_MAX_MS.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createHiddenOutputQueue,
  HIDDEN_OUTPUT_FLUSH_MS,
  PARSE_WAIT_MAX_MS,
} from '../../../src/renderer/components/terminal/hiddenOutputQueue'

/** A hidden terminal: the parsed callbacks its writes take run only when a
 *  test calls them (`pending`). */
function harness() {
  const pending: Array<() => void> = []
  const q = createHiddenOutputQueue({
    write: (_c, parsed) => { if (parsed) pending.push(parsed) },
    isVisible: () => false,
  })
  return { q, pending }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] }) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('a hidden batch never reported parsed (RC1 candidate c)', () => {
  it('holds reads back only until PARSE_WAIT_MAX_MS, then the screen is read as it is', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const h = harness()
    h.q.push('output the terminal never reports parsed')
    expect(h.q.prepareScreenRead().behind).toBe(true)
    vi.advanceTimersByTime(PARSE_WAIT_MAX_MS - 1)
    expect(h.q.prepareScreenRead().behind).toBe(true)
    vi.advanceTimersByTime(1)
    expect(h.q.prepareScreenRead().behind).toBe(false)
    // One line, with no output text in it.
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0][0])).not.toContain('never reports parsed')
    expect(h.q.prepareScreenRead().behind).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('a newer batch still holds reads back until it is parsed, though an older one was lost', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const h = harness()
    h.q.push('lost')
    h.q.flush()
    vi.advanceTimersByTime(PARSE_WAIT_MAX_MS)
    h.q.push('fresh')
    vi.advanceTimersByTime(HIDDEN_OUTPUT_FLUSH_MS)
    expect(h.pending).toHaveLength(2)
    expect(h.q.prepareScreenRead().behind).toBe(true)
    h.pending[1]()
    expect(h.q.prepareScreenRead().behind).toBe(false)
  })

  it('the bound is longer than a batch takes to be written, so a batch on its way is still waited for', () => {
    expect(PARSE_WAIT_MAX_MS).toBeGreaterThan(HIDDEN_OUTPUT_FLUSH_MS)
  })
})
