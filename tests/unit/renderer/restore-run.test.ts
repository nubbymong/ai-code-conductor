/**
 * The restore run (2.1.3-beta.42, WAIT42 PR 7, #825): the order, the limits and the end of a start that brings every saved session back behind
 * one cover. A plain object with its clock, its readings and its starter given to it, so every case here runs on a fake clock with a fake starter and
 * no React: nothing waits for real.
 *
 *   - the tab that was in front first and alone, until the one rule of terminal widths has its first measure (#848, terminal/terminalSize.ts); then
 *     the rest in tab order, three under way at a time in the run, none handed a size: each takes the rule's
 *   - 10 s for a session; for the cover a round of 10 s for every three of them, never under 30 s; a session that does not come in time is kept with
 *     a word and is never cancelled
 *   - a machine that is silent is asked once: its first tab settles it, and its other tabs are kept at once
 *   - a session whose first click would ask the user something is kept, and its start is not begun
 *   - not drawn for the first 300 ms; Still restoring after 5 s with nothing back; a wake gives the time that passed asleep back once
 *   - each run ends exactly once and leaves no timer; one run at a time (a run asked for while one is under way begins when it has ended)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  createRestoreRunner,
  coverHoldMs,
  coverMsFor,
  RESTORE_LIMITS,
  type Reading,
  type RestoreRunner,
  type RunDeps,
  type RunEnd,
} from '../../../src/renderer/lib/restore-run'

interface Env {
  runner: RestoreRunner
  readings: Map<string, Reading>
  starts: Array<{ id: string; at: number }>
  /** The rule has its first measure (a terminal on screen was fitted), told to the run as a store change is. */
  measure: () => void
  /** Make a reading and tell the run, as a store change does. */
  say: (id: string, r: Reading) => void
  machines: Record<string, string>
  asks: Record<string, string>
  inFlight: () => number
  maxInFlight: () => number
}

function env(): Env {
  const readings = new Map<string, Reading>()
  const starts: Env['starts'] = []
  const watchers = new Set<() => void>()
  const machines: Record<string, string> = {}
  const asks: Record<string, string> = {}
  let measured = false
  let max = 0
  let runner: RestoreRunner | null = null
  /** Tabs under way now, the front tab (which starts by itself) included: what the run itself says. */
  const inFlight = (): number => runner?.view()?.chips.filter((c) => c.state === 'starting').length ?? 0
  const sample = (): void => { max = Math.max(max, inFlight()) }
  const deps: RunDeps = {
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    read: (id) => readings.get(id) ?? 'pending',
    start: (id) => {
      starts.push({ id, at: Date.now() })
      // The run marks the tab as starting after this call returns: sample it on the next microtask-free turn of the caller (say / measure).
    },
    sized: () => measured,
    machineOf: (id) => machines[id] ?? null,
    wouldAsk: (id) => asks[id] ?? null,
    watch: (_ids, fn) => { watchers.add(fn); return () => { watchers.delete(fn) } },
  }
  runner = createRestoreRunner(deps)
  return {
    runner,
    readings,
    starts,
    measure: () => { measured = true; for (const w of [...watchers]) w(); sample() },
    say: (id, r) => { readings.set(id, r); for (const w of [...watchers]) w(); sample() },
    machines,
    asks,
    inFlight,
    maxInFlight: () => max,
  }
}

const ids = (n: number, prefix = 't'): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`)

/** Time passes with the tab in front under its machine's helper update, which counts against no session's own time, and the rest are begun only
 *  after it (the rule has its measure then): so some are still waiting when the cover's time ends. */
function heldByFront(e: Env, ms: number, reading: Reading = 'ready'): void {
  e.say('t1', 'updating')
  vi.advanceTimersByTime(ms)
  e.readings.set('t1', reading)
  e.measure()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_800_000_000_000)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the limits are the design\'s', () => {
  it('three under way, 10 s a session, 30 s for the cover, 300 ms before it is drawn, 5 s before it is late, 0.5 s whole and 2 s with one kept, 24 names', () => {
    expect(RESTORE_LIMITS).toMatchObject({ concurrency: 3, tabMs: 10_000, coverMs: 30_000, drawAfterMs: 300, lateAfterMs: 5_000, wholeHoldMs: 500, keptHoldMs: 2_000, namesMax: 24 })
  })
})

describe('the order: the front tab first and alone, then the rest in tab order, three at a time', () => {
  it('starts nothing but the front tab (which starts by itself) until the rule has its first measure; then two more, so that three are under way', () => {
    const e = env()
    void e.runner.run({ ids: ids(6), front: 't3' })
    expect(e.starts).toEqual([])
    vi.advanceTimersByTime(2_000)
    expect(e.starts, 'two seconds with no measure: still nothing but the front tab').toEqual([])
    e.measure()
    expect(e.starts.map((s) => s.id)).toEqual(['t1', 't2'])
  })

  it('starts the second and third as soon as the rule has its first measure, not when the front tab is back, nor after its 10 s', () => {
    const e = env()
    void e.runner.run({ ids: ids(6), front: 't1' })
    vi.advanceTimersByTime(1_500)
    e.measure()
    expect(e.starts).toEqual([{ id: 't2', at: Date.now() }, { id: 't3', at: Date.now() }])
    expect(e.runner.view()?.chips.find((c) => c.id === 't1')?.state, 'the front tab is not back yet').toBe('starting')
  })

  it('never more than three under way: a start follows each session that comes back, in tab order', () => {
    const e = env()
    void e.runner.run({ ids: ids(8), front: 't1' })
    e.measure()
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3'])
    e.say('t1', 'ready')
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3', 't4'])
    e.say('t2', 'ready')
    e.say('t3', 'ready')
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3', 't4', 't5', 't6'])
    for (const id of ['t4', 't5', 't6', 't7', 't8']) { e.say(id, 'ready'); vi.advanceTimersByTime(10) }
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3', 't4', 't5', 't6', 't7', 't8'])
    expect(e.maxInFlight(), 'with the front tab, which starts by itself, three at most, and three at some time').toBe(3)
  })

  it('a front tab that settles before the rule has its measure lets the rest go (the run is never held for good by one tab)', () => {
    const e = env()
    void e.runner.run({ ids: ids(4), front: 't2' })
    expect(e.starts).toEqual([])
    e.say('t2', 'ready')
    expect(e.starts.map((s) => s.id)).toEqual(['t1', 't3', 't4'])
  })

  it('a tab in front that is not one of the run\'s own (a tab already back, as in the second run after a crash): nothing waits for it, not even the measure: the run\'s tabs start at once, three at a time', () => {
    const e = env()
    void e.runner.run({ ids: ids(5, 'b'), front: 'live1' })
    expect(e.starts.map((s) => s.id)).toEqual(['b1', 'b2', 'b3'])
    e.say('b1', 'ready')
    expect(e.starts.map((s) => s.id)).toEqual(['b1', 'b2', 'b3', 'b4'])
  })

  it('and no tab of it is taken for the front one: none is kept before its own 10 s, and a machine is asked of its first tab, not marked silent unasked', () => {
    const e = env()
    e.machines.b1 = 'm1'; e.machines.b3 = 'm1'
    void e.runner.run({ ids: ids(3, 'b'), front: 'live1' })
    expect(e.starts.map((s) => s.id), 'b1 asks the machine, b3 waits for its answer').toEqual(['b1', 'b2'])
    expect(e.runner.view()?.kept).toBe(0)
    e.say('b1', 'ready')
    expect(e.starts.map((s) => s.id)).toEqual(['b1', 'b2', 'b3'])
  })

  it('a tab already ready by rule (its provider is off: Not started) counts at once and takes no place', () => {
    const e = env()
    e.readings.set('t2', 'ready')
    void e.runner.run({ ids: ids(5), front: 't1' })
    e.measure()
    expect(e.starts.map((s) => s.id)).toEqual(['t3', 't4'])
    expect(e.runner.view()?.back).toBe(1)
  })

  it('a tab closed meanwhile is dropped from the count', () => {
    const e = env()
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.say('t2', 'gone')
    expect(e.runner.view()?.total).toBe(2)
  })
})

describe('the limits: 10 s a session, a round for every three of them for the cover; a session that is late is kept, never cancelled', () => {
  it('a session that has not come back in 10 s is kept as No answer, and its place goes to the next', () => {
    const e = env()
    void e.runner.run({ ids: ids(4), front: 't1' })
    e.measure()
    e.say('t1', 'ready')
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs - 1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')?.state).toBe('starting')
    vi.advanceTimersByTime(1)
    const t2 = e.runner.view()?.chips.find((c) => c.id === 't2')
    expect(t2).toMatchObject({ state: 'kept' })
    expect(t2?.word).toBeTruthy()
    expect(e.runner.view()?.kept).toBeGreaterThanOrEqual(1)
  })

  it('the run counts a start from when that tab began, not from when the run did: a tab begun at 8 s is kept at 18 s', () => {
    const e = env()
    void e.runner.run({ ids: ids(4), front: 't1' })
    e.measure()
    vi.advanceTimersByTime(8_000)
    e.say('t2', 'ready')
    // t4 is begun in the place t2 leaves, at 8 s.
    expect(e.starts.at(-1)).toMatchObject({ id: 't4', at: 1_800_000_008_000 })
    vi.advanceTimersByTime(9_999)
    expect(e.runner.view()?.chips.find((c) => c.id === 't4')?.state).toBe('starting')
    vi.advanceTimersByTime(1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't4')?.state).toBe('kept')
  })

  // #877: the cover's own time follows the count, so that a long start of many slow sessions still has every one of them back.
  it('the cover\'s time is a round of 10 s for every three sessions, and never under 30 s', () => {
    expect([1, 3, 9, 10, 12, 24].map((n) => coverMsFor(n))).toEqual([30_000, 30_000, 30_000, 40_000, 40_000, 80_000])
  })

  it('twelve sessions that each take 9.5 s all come back: none is kept by the cover while the rounds still run', async () => {
    const e = env()
    const ended = vi.fn()
    void e.runner.run({ ids: ids(12), front: 't1' }).then(ended)
    e.measure()
    vi.advanceTimersByTime(500)
    e.say('t1', 'ready')
    const said = new Set<string>()
    for (let t = 0; t < 45_000; t += 100) {
      vi.advanceTimersByTime(100)
      for (const s of e.starts) if (!said.has(s.id) && Date.now() - s.at >= 9_500) { said.add(s.id); e.say(s.id, 'ready') }
    }
    await Promise.resolve()
    expect(ended).toHaveBeenCalledTimes(1)
    expect(ended.mock.calls[0][0]).toEqual({ total: 12, ready: 12, kept: 0, keptIds: [] })
  })

  it('the cover is never up longer than that: whatever is not back is kept then, and the run ends', async () => {
    const e = env()
    const ended = vi.fn()
    void e.runner.run({ ids: ids(12), front: 't1' }).then(ended)
    e.measure()
    e.say('t1', 'ready')
    // Every other session's machine is being updated: none of their own time counts, so only the cover's ends them.
    for (const id of ids(12).slice(1)) e.say(id, 'updating')
    vi.advanceTimersByTime(coverMsFor(12) - 1)
    expect(ended).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await Promise.resolve()
    expect(ended).toHaveBeenCalledTimes(1)
    const end = ended.mock.calls[0][0] as RunEnd
    expect(end).toMatchObject({ total: 12, ready: 1, kept: 11 })
    expect(e.runner.view()?.running).toBe(false)
  })

  it('what it let go of is not cancelled and not counted again: a kept session that comes back by itself leaves the counts as they were', () => {
    const e = env()
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs)
    const before = e.runner.view()!
    expect(before.chips.filter((c) => c.state === 'kept').length).toBeGreaterThan(0)
    e.say('t2', 'ready')
    expect(e.runner.view()).toMatchObject({ back: before.back, kept: before.kept })
  })
})

describe('a machine that does not answer is asked once, and its other tabs are kept at once', () => {
  it('the first tab of a machine is begun alone: its other tabs wait for its answer, while the other places go on', () => {
    const e = env()
    e.machines.t2 = 'm1'; e.machines.t3 = 'm1'; e.machines.t4 = 'm1'
    void e.runner.run({ ids: ids(5), front: 't1' })
    e.measure()
    expect(e.starts.map((s) => s.id), 't2 asks the machine; t3 and t4 wait; t5 is a tab of this computer').toEqual(['t2', 't5'])
    e.say('t2', 'ready')
    expect(e.starts.map((s) => s.id), 'its answer lets its other tabs go, three under way still the most').toEqual(['t2', 't5', 't3'])
    e.say('t1', 'ready')
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't5', 't3', 't4'])
  })

  it('a machine that does not answer in 10 s: its first tab is kept and the others at once, none of them begun; the rest goes on', () => {
    const e = env()
    e.machines.t2 = 'm1'; e.machines.t3 = 'm1'; e.machines.t4 = 'm1'
    void e.runner.run({ ids: ids(5), front: 't1' })
    e.measure()
    e.say('t1', 'ready')
    e.say('t5', 'ready')
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs)
    const chips = e.runner.view()?.chips ?? []
    expect(chips.filter((c) => c.state === 'kept').map((c) => c.id)).toEqual(['t2', 't3', 't4'])
    expect(chips.filter((c) => c.state === 'kept').every((c) => c.word === 'No answer')).toBe(true)
    expect(e.starts.map((s) => s.id), 'the silent machine was asked once').toEqual(['t2', 't5'])
  })

  it('a machine the app was told it could not reach: kept at once, without waiting 10 s', () => {
    const e = env()
    e.machines.t2 = 'm1'; e.machines.t3 = 'm1'
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    e.say('t2', 'unreached')
    expect(e.runner.view()?.chips.filter((c) => c.state === 'kept').map((c) => c.id)).toEqual(['t2', 't3'])
    expect(e.starts.map((s) => s.id)).toEqual(['t2'])
  })

  it('a machine that answered (its tab has printed nothing yet): its other tabs go on, and the silent tab says Not ready, never No answer', () => {
    const e = env()
    e.machines.t2 = 'm1'; e.machines.t3 = 'm1'; e.machines.t4 = 'm1'; e.machines.t5 = 'm1'
    void e.runner.run({ ids: ids(5), front: 't1' })
    e.measure()
    e.say('t1', 'ready')
    expect(e.starts.map((s) => s.id), 't2 asks the machine').toEqual(['t2'])
    e.say('t2', 'answered')
    expect(e.starts.map((s) => s.id), 'its machine answered: the others go, three under way').toEqual(['t2', 't3', 't4'])
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')).toMatchObject({ state: 'kept', word: 'Not ready' })
    expect(e.starts.map((s) => s.id), 'the machine is not marked silent: the last tab is begun too').toContain('t5')
  })

  it.each(['ready', 'answered'] as const)('at the cover\'s end a tab never begun says what its machine did: the first tab read %s, so Not ready, never No answer', (first) => {
    const e = env()
    for (const id of ids(9)) e.machines[id] = 'm1'
    void e.runner.run({ ids: ids(9), front: 't1' })
    heldByFront(e, 15_000, first)
    vi.advanceTimersByTime(coverMsFor(9) - 15_000 - 1)
    const waiting = (e.runner.view()?.chips ?? []).filter((c) => c.state === 'waiting').map((c) => c.id)
    expect(waiting, 'the others stayed silent, so some were never begun').toEqual(expect.arrayContaining(['t8', 't9']))
    vi.advanceTimersByTime(1)
    const chips = e.runner.view()?.chips ?? []
    for (const id of waiting) expect(chips.find((c) => c.id === id), id).toMatchObject({ state: 'kept', word: 'Not ready' })
  })

  it('a tab never begun on a machine that has answered nothing still says No answer at the cover\'s end', () => {
    const e = env()
    e.machines.t5 = 'm2'; e.machines.t9 = 'm2'
    void e.runner.run({ ids: ids(9), front: 't1' })
    // Tabs of this computer that stay silent hold the places, so the machine\'s first tab is begun at 25 s and is still being asked at 30 s.
    heldByFront(e, 15_000)
    vi.advanceTimersByTime(coverMsFor(9) - 15_000 - 1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't5')?.state).toBe('starting')
    expect(e.runner.view()?.chips.find((c) => c.id === 't9')?.state).toBe('waiting')
    vi.advanceTimersByTime(1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't9')).toMatchObject({ state: 'kept', word: 'No answer' })
  })

  it('at the cover\'s end a tab begun shortly before it, on a machine that has answered, says Not ready, never No answer', () => {
    const e = env()
    e.machines.t2 = 'm1'; e.machines.t5 = 'm1'
    void e.runner.run({ ids: ids(9), front: 't1' })
    heldByFront(e, 15_000)
    // t2 is the machine's first ask, and it answers; t5 gets its place at 25 s and has 5 s when the cover ends.
    e.say('t2', 'answered')
    vi.advanceTimersByTime(coverMsFor(9) - 15_000 - 1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't5')?.state).toBe('starting')
    vi.advanceTimersByTime(1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't5')).toMatchObject({ state: 'kept', word: 'Not ready' })
  })

  it('at the cover\'s end a waiting tab whose machine was never asked says Not ready, never No answer', () => {
    const e = env()
    e.machines.t9 = 'm3'
    void e.runner.run({ ids: ids(9), front: 't1' })
    // Tabs of this computer that stay silent hold the places for the whole 30 s, so the machine of t9 is never asked.
    heldByFront(e, 15_000)
    vi.advanceTimersByTime(coverMsFor(9) - 15_000 - 1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't9')?.state).toBe('waiting')
    vi.advanceTimersByTime(1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't9')).toMatchObject({ state: 'kept', word: 'Not ready' })
  })

  it('the front tab on a machine is that machine\'s first ask', () => {
    const e = env()
    e.machines.t1 = 'm1'; e.machines.t2 = 'm1'; e.machines.t3 = 'm2'
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    expect(e.starts.map((s) => s.id)).toEqual(['t3'])
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')).toMatchObject({ state: 'kept', word: 'No answer' })
  })
})

// 2.1.3-beta.43 (WAIT42 PR 8, #825): the Resume sessions window heard that a machine does not answer before Resume was pressed.
describe('a machine already known not to answer is not waited for', () => {
  it('its tabs are kept No answer at once and none is begun; the others come back, and the cover is drawn so the word is read', async () => {
    const e = env()
    e.machines.t1 = 'm1'; e.machines.t3 = 'm1'
    const end = e.runner.run({ ids: ids(3), front: 't2', silent: ['t3'] })
    expect(e.runner.view()?.drawn).toBe(true)
    expect(e.runner.view()?.chips.filter((c) => c.state === 'kept').map((c) => [c.id, c.word])).toEqual([['t1', 'No answer'], ['t3', 'No answer']])
    e.measure()
    expect(e.starts).toEqual([])
    e.say('t2', 'ready')
    expect(await end).toMatchObject({ total: 3, ready: 1, kept: 2, keptIds: ['t1', 't3'] })
  })

  it('a front tab on it is not the run\'s first ask: the rest start at once', () => {
    const e = env()
    e.machines.t1 = 'm1'
    e.measure()
    void e.runner.run({ ids: ids(3), front: 't1', silent: ['t1'] })
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3'])
  })

  it('a silent id of this computer, or of no tab of the run, changes nothing', () => {
    const e = env()
    e.measure()
    void e.runner.run({ ids: ids(2), front: null, silent: ['t1', 'gone'] })
    expect(e.starts.map((s) => s.id)).toEqual(['t1', 't2'])
  })
})

describe('a session whose first click would ask the user is kept, and its start is not begun', () => {
  it('an account to choose, a sign-in to confirm: kept with its word, never started; the others come back', () => {
    const e = env()
    e.asks.t2 = 'Choose account'
    e.asks.t3 = 'Confirm sign-in'
    void e.runner.run({ ids: ids(4), front: 't1' })
    e.measure()
    expect(e.starts.map((s) => s.id)).toEqual(['t4'])
    const chips = e.runner.view()?.chips ?? []
    expect(chips.find((c) => c.id === 't2')).toMatchObject({ state: 'kept', word: 'Choose account' })
    expect(chips.find((c) => c.id === 't3')).toMatchObject({ state: 'kept', word: 'Confirm sign-in' })
  })

  it('the front tab that would ask is kept too (its own view asks, held under the cover), and the rest are let go at once', () => {
    const e = env()
    e.asks.t1 = 'Choose account'
    void e.runner.run({ ids: ids(3), front: 't1' })
    expect(e.runner.view()?.chips.find((c) => c.id === 't1')).toMatchObject({ state: 'kept', word: 'Choose account' })
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3'])
  })

  it('a dialog a started tab opened is read as an ask: the run lets go and cancels nothing', () => {
    const e = env()
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    e.say('t2', { asks: 'Password sign-in' })
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')).toMatchObject({ state: 'kept', word: 'Password sign-in' })
  })
})

describe('what the cover says: drawn after 300 ms, late after 5 s with nothing back, the count, the names', () => {
  it('is not drawn inside 300 ms, and is drawn at 300 ms', () => {
    const e = env()
    void e.runner.run({ ids: ids(3), front: 't1' })
    expect(e.runner.view()?.drawn).toBe(false)
    vi.advanceTimersByTime(RESTORE_LIMITS.drawAfterMs - 1)
    expect(e.runner.view()?.drawn).toBe(false)
    vi.advanceTimersByTime(1)
    expect(e.runner.view()?.drawn).toBe(true)
  })

  it('a run that ends inside 300 ms is never drawn', () => {
    const e = env()
    void e.runner.run({ ids: ids(2), front: 't1' })
    e.measure()
    e.say('t1', 'ready')
    e.say('t2', 'ready')
    vi.advanceTimersByTime(1_000)
    expect(e.runner.view()?.drawn).toBe(false)
    expect(e.runner.view()?.running).toBe(false)
  })

  it('late after 5 s with nothing back, and not late once one is back', () => {
    const e = env()
    void e.runner.run({ ids: ids(3), front: 't1' })
    vi.advanceTimersByTime(RESTORE_LIMITS.lateAfterMs - 1)
    expect(e.runner.view()?.late).toBe(false)
    vi.advanceTimersByTime(1)
    expect(e.runner.view()?.late).toBe(true)
    e.say('t1', 'ready')
    expect(e.runner.view()?.late).toBe(false)
  })

  it('counts back and kept; at most 24 names, then and N more', () => {
    const e = env()
    void e.runner.run({ ids: ids(30), front: 't1' })
    const v = e.runner.view()!
    expect(v.total).toBe(30)
    expect(v.chips).toHaveLength(24)
    expect(v.more).toBe(6)
    e.say('t1', 'ready')
    expect(e.runner.view()?.back).toBe(1)
  })

  it('the green hold is 0.5 s, 2 s when one was kept, and under a splash at least 0.8 s (or less once the splash is gone sooner)', () => {
    expect(coverHoldMs({ kept: 0, splashUp: false })).toBe(500)
    expect(coverHoldMs({ kept: 1, splashUp: false })).toBe(2_000)
    expect(coverHoldMs({ kept: 0, splashUp: true })).toBe(800)
    expect(coverHoldMs({ kept: 1, splashUp: true })).toBe(2_000)
    expect(coverHoldMs({ kept: 0, splashUp: true, goneAfterMs: 100 })).toBe(500)
  })
})

describe('sleep: the time that passed asleep is given back once', () => {
  it('a wake does not make every session late: a clock that jumped an hour moves the limits by an hour, once', () => {
    const e = env()
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    vi.advanceTimersByTime(2_000)
    // The computer sleeps: the clock moves, no timer fires.
    vi.setSystemTime(Date.now() + 3_600_000)
    vi.advanceTimersByTime(1)
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs - 2_000 - 2)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')?.state, '9.999 s of the session\'s own time has passed, not an hour').toBe('starting')
    vi.advanceTimersByTime(2)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')?.state).toBe('kept')
  })

  it('a wake heard first through a store change, before any timer fires, is given back too, and once: the timer that follows adds nothing', () => {
    const e = env()
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    vi.advanceTimersByTime(2_000)
    vi.setSystemTime(Date.now() + 3_600_000)
    // The first thing heard after the wake is a tab that came back, not the run's own timer.
    e.say('t1', 'ready')
    expect(e.runner.view()?.running).toBe(true)
    expect(e.runner.view()?.chips.map((c) => c.state)).toEqual(['ready', 'starting', 'starting'])
    // The run cannot tell how much of the one tick it was waiting for passed awake, so up to that much may be counted.
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs - 2_000 - RESTORE_LIMITS.tickMs - 1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')?.state, 'its own 10 s are not over').toBe('starting')
    vi.advanceTimersByTime(RESTORE_LIMITS.tickMs + 1)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')?.state, 'and the sleep was given back once: the timer after it added nothing').toBe('kept')
  })

  it('a second sleep gives back its own time, again once', () => {
    const e = env()
    void e.runner.run({ ids: ids(2), front: 't1' })
    e.measure()
    for (let i = 0; i < 3; i++) {
      vi.setSystemTime(Date.now() + 600_000)
      vi.advanceTimersByTime(300)
    }
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')?.state).toBe('starting')
  })
})

describe('one run at a time, each ending once and leaving no timer', () => {
  it('a run ends exactly once, with its numbers, and leaves no timer behind', async () => {
    const e = env()
    const ended = vi.fn()
    void e.runner.run({ ids: ids(3), front: 't1' }).then(ended)
    e.measure()
    e.say('t1', 'ready'); e.say('t2', 'ready'); e.say('t3', { asks: 'Key passphrase' })
    await Promise.resolve()
    expect(ended).toHaveBeenCalledTimes(1)
    expect(ended).toHaveBeenCalledWith({ total: 3, ready: 2, kept: 1, keptIds: ['t3'] })
    // Later readings and a late tick change nothing.
    e.say('t3', 'ready')
    vi.advanceTimersByTime(60_000)
    expect(ended).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a run with nothing to start (every tab ready by rule) ends at once', async () => {
    const e = env()
    for (const id of ids(2)) e.readings.set(id, 'ready')
    const end = await e.runner.run({ ids: ids(2), front: 't1' })
    expect(end).toEqual({ total: 2, ready: 2, kept: 0, keptIds: [] })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('after a crash: the kept ones, then a second run after Resume with the same order and limits', async () => {
    const e = env()
    const first = e.runner.run({ ids: ['a1', 'a2'], front: 'a1' })
    e.measure()
    e.say('a1', 'ready'); e.say('a2', 'ready')
    await first
    const second = e.runner.run({ ids: ['b1', 'b2', 'b3', 'b4'], front: 'b2' })
    e.measure()
    expect(e.starts.map((s) => s.id).slice(1), 'the same order: the front tab alone first, then tab order').toEqual(['b1', 'b3'])
    vi.advanceTimersByTime(RESTORE_LIMITS.tabMs)
    expect(e.runner.view()?.chips.filter((c) => c.state === 'kept').length).toBeGreaterThan(0)
    for (const id of ['b1', 'b2', 'b3', 'b4']) e.say(id, 'ready')
    await second
  })

  it('a run asked for while one is under way begins when that one has ended, and never more than three are under way in all', async () => {
    const e = env()
    const first = e.runner.run({ ids: ids(5, 'a'), front: 'a1' })
    const second = e.runner.run({ ids: ids(5, 'b'), front: 'b1' })
    e.measure()
    expect(e.starts.map((s) => s.id), 'the first run starts its own; the second waits').toEqual(['a2', 'a3'])
    expect(e.runner.view()?.total).toBe(5)
    for (const id of ids(5, 'a')) e.say(id, 'ready')
    await first
    // The second run has begun when the first ended, and starts its own, three under way at most.
    expect(e.starts.filter((s) => s.id.startsWith('b')).map((s) => s.id)).toEqual(['b2', 'b3'])
    expect(e.maxInFlight()).toBeLessThanOrEqual(3)
    for (const id of ids(5, 'b')) e.say(id, 'ready')
    await second
    expect(vi.getTimerCount()).toBe(0)
  })
})

// #877: a tab whose machine's session helper is being updated is not late: the update is not the tab's own start.
describe('while a machine\'s helper is being updated, the tab\'s own time does not count', () => {
  it('it is not kept however long the update takes, and has its 10 s from the update\'s end', () => {
    const e = env()
    void e.runner.run({ ids: ids(2), front: 't1' })
    e.measure()
    e.say('t2', 'updating')
    vi.advanceTimersByTime(20_000)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')).toMatchObject({ state: 'starting' })
    e.say('t2', 'pending')
    vi.advanceTimersByTime(9_900)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')).toMatchObject({ state: 'starting' })
    vi.advanceTimersByTime(200)
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')).toMatchObject({ state: 'kept', word: 'Not ready' })
  })

  it('it holds none of the three places: the tabs behind it are begun', () => {
    const e = env()
    void e.runner.run({ ids: ids(5), front: 't1' })
    e.measure()
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3'])
    e.say('t2', 'updating')
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3', 't4'])
    e.say('t3', 'updating')
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3', 't4', 't5'])
  })

  it('the machine\'s other tabs are begun while it is updated: one update serves them all', () => {
    const e = env()
    e.machines.t2 = 'box'
    e.machines.t3 = 'box'
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    expect(e.starts.map((s) => s.id)).toEqual(['t2'])
    e.say('t2', 'updating')
    expect(e.starts.map((s) => s.id)).toEqual(['t2', 't3'])
  })

  it('an update is no word of the machine: one that turns out not to be reached reads No answer on every tab of it', () => {
    const e = env()
    e.machines.t2 = 'box'
    e.machines.t3 = 'box'
    void e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    e.say('t2', 'updating')
    e.say('t3', 'updating')
    e.say('t2', 'unreached')
    e.say('t3', 'unreached')
    expect(e.runner.view()?.chips.filter((c) => c.id !== 't1')).toMatchObject([{ state: 'kept', word: 'No answer' }, { state: 'kept', word: 'No answer' }])
  })

  it('and one still on at the cover\'s end, with nothing heard of the machine, reads No answer too', async () => {
    const e = env()
    e.machines.t2 = 'box'
    e.machines.t3 = 'box'
    const ended = e.runner.run({ ids: ids(3), front: 't1' })
    e.measure()
    e.say('t1', 'ready')
    e.say('t2', 'updating')
    e.say('t3', 'updating')
    vi.advanceTimersByTime(30_000)
    await expect(ended).resolves.toMatchObject({ kept: 2, keptIds: ['t2', 't3'] })
    expect(e.runner.view()?.chips.filter((c) => c.id !== 't1').map((c) => c.word)).toEqual(['No answer', 'No answer'])
  })

  it('the cover still ends at 30 s: an update longer than that leaves a tab of this computer kept as Not ready', async () => {
    const e = env()
    const ended = e.runner.run({ ids: ids(2), front: 't1' })
    e.measure()
    e.say('t1', 'ready')
    e.say('t2', 'updating')
    vi.advanceTimersByTime(30_000)
    await expect(ended).resolves.toMatchObject({ kept: 1, keptIds: ['t2'] })
    expect(e.runner.view()?.chips.find((c) => c.id === 't2')).toMatchObject({ word: 'Not ready' })
  })
})
