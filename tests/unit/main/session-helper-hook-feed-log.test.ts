/**
 * FRZ39: the hook feed's log line ("hook feed, largest spent # ms, largest held
 * # ms, # refused at its holder's door") was written once a minute for every
 * session that had an event, 10,502 of 15,364 lines of one owner's app.log in
 * three days. It is now written only when something was refused at the holder's
 * door or a spent or held time reached HOOK_FEED_NOTABLE_MS, plus one summary an
 * hour at most. The gap line (events missing) is untouched; the existing cases
 * for it are in session-helper-manager.test.ts. Nothing in the app, its scripts
 * or its tests reads the line (a search of src, scripts, helper, docs and tests).
 */
import { describe, it, expect } from 'vitest'
import { HOOK_FEED_NOTABLE_MS, HOOK_FEED_SUMMARY_EVERY_MS, HookFeedLog } from '../../../src/main/session-helper/manager'

const ev = (seq: number, extra: Record<string, number> = {}) => ({ seq, kind: 'Stop', payload: { hook_event_name: 'Stop' }, ...extra })

function feed() {
  const lines: string[] = []
  const clock = { t: 0 }
  const log = new HookFeedLog('tab1', (l) => lines.push(l), () => clock.t)
  let seq = 0
  /** One event with the three numbers, at time `t`. */
  const take = (t: number, extra: Record<string, number>) => {
    clock.t = t
    log.taken(ev(seq + 1, extra), seq)
    seq++
  }
  return { lines, take }
}

const MIN = 60_000

describe('the hook feed log writes only what matters', () => {
  it('a quiet feed writes nothing in a minute, however many events it carries', () => {
    const { lines, take } = feed()
    for (let i = 0; i < 600; i++) take(i * 1000, { spent: 120, held: 4, refused: 0 }) // ten minutes
    expect(lines).toEqual([])
  })

  it('writes the minute at once when a connection was refused at the holder\'s door', () => {
    const { lines, take } = feed()
    take(0, { spent: 120, held: 4, refused: 1 })
    expect(lines).toEqual(['[session-helper] tab1: hook feed, largest spent 120 ms, largest held 4 ms, 1 refused by its holder, at its pipe\'s door or its port\'s'])
  })

  it('writes the minute when a spent time reaches the limit, and not one below it', () => {
    const below = feed()
    below.take(0, { spent: HOOK_FEED_NOTABLE_MS - 1, held: 0, refused: 0 })
    expect(below.lines).toEqual([])
    const at = feed()
    at.take(0, { spent: HOOK_FEED_NOTABLE_MS, held: 3, refused: 0 })
    expect(at.lines).toEqual([`[session-helper] tab1: hook feed, largest spent ${HOOK_FEED_NOTABLE_MS} ms, largest held 3 ms, 0 refused by its holder, at its pipe's door or its port's`])
  })

  it('writes the minute when a held time reaches the limit', () => {
    const { lines, take } = feed()
    take(0, { spent: 5, held: HOOK_FEED_NOTABLE_MS, refused: 0 })
    expect(lines).toEqual([`[session-helper] tab1: hook feed, largest spent 5 ms, largest held ${HOOK_FEED_NOTABLE_MS} ms, 0 refused by its holder, at its pipe's door or its port's`])
  })

  it('judges each minute by its own numbers: a bad minute is not repeated in the quiet one after it', () => {
    const { lines, take } = feed()
    take(0, { spent: 1900, held: 40, refused: 2 }) // minute 1: written
    expect(lines).toHaveLength(1)
    take(1 * MIN, { spent: 10, held: 1, refused: 0 }) // minute 2: quiet
    take(2 * MIN, { spent: 10, held: 1, refused: 0 }) // minute 3: quiet
    expect(lines).toHaveLength(1)
  })

  it('writes at most once a minute even while it is bad', () => {
    const { lines, take } = feed()
    for (let i = 0; i < 59; i++) take(i * 1000, { spent: 1500, held: 0, refused: 1 })
    expect(lines).toHaveLength(1)
    take(60 * 1000, { spent: 1500, held: 0, refused: 1 })
    expect(lines).toHaveLength(2)
  })

  it('an older holder\'s events, with none of the three numbers, write nothing', () => {
    const { lines, take } = feed()
    for (let i = 0; i < 100; i++) take(i * 1000, {})
    expect(lines).toEqual([])
  })
})

describe('one summary an hour at most', () => {
  it('sums up a quiet hour once, with the hour\'s own largest numbers', () => {
    const { lines, take } = feed()
    take(0, { spent: 120, held: 4, refused: 0 })
    take(10 * MIN, { spent: 400, held: 9, refused: 0 })
    take(30 * MIN, { spent: 300, held: 50, refused: 0 })
    expect(lines).toEqual([])
    take(HOOK_FEED_SUMMARY_EVERY_MS, { spent: 20, held: 1, refused: 0 })
    expect(lines).toEqual(['[session-helper] tab1: hook feed over the last hour, largest spent 400 ms, largest held 50 ms, 0 refused by its holder, at its pipe\'s door or its port\'s'])
    // And not again before another hour has passed since the next event (the hour starts at it).
    take(HOOK_FEED_SUMMARY_EVERY_MS + 30 * MIN, { spent: 20, held: 1, refused: 0 })
    take(HOOK_FEED_SUMMARY_EVERY_MS + 89 * MIN, { spent: 22, held: 1, refused: 0 })
    expect(lines).toHaveLength(1)
    take(HOOK_FEED_SUMMARY_EVERY_MS + 90 * MIN, { spent: 25, held: 1, refused: 0 })
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe('[session-helper] tab1: hook feed over the last hour, largest spent 25 ms, largest held 1 ms, 0 refused by its holder, at its pipe\'s door or its port\'s')
  })

  it('counts what the notable minutes wrote as well, and is still only one line an hour', () => {
    const { lines, take } = feed()
    take(0, { spent: 1900, held: 40, refused: 2 }) // a notable minute: its own line
    take(5 * MIN, { spent: 100, held: 3, refused: 1 }) // another
    expect(lines).toHaveLength(2)
    take(HOOK_FEED_SUMMARY_EVERY_MS, { spent: 20, held: 1, refused: 0 })
    const summaries = lines.filter((l) => l.includes('over the last hour'))
    expect(summaries).toEqual(['[session-helper] tab1: hook feed over the last hour, largest spent 1900 ms, largest held 40 ms, 3 refused by its holder, at its pipe\'s door or its port\'s'])
  })

  it('a feed with no counted event writes no summary', () => {
    const { lines, take } = feed()
    take(0, {})
    take(2 * HOOK_FEED_SUMMARY_EVERY_MS, {})
    expect(lines).toEqual([])
  })
})
