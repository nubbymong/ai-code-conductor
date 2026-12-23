// S2.9: the one register call (src/main/sessions/release-table.ts hold). A feature says "this tab holds this" where
// it takes it, under a row of the release table marked held, with ONE release per row that takes the tab's id; the
// table lets go of it at that row's own place in its walks, by the row's block: a cleanup row at every cleanup walk
// (each kill, the session's end, a failed start's walk), a session-end row at the session's end only, a tab-close row
// at the tab's close only. The rows are real (the table is a closed list: a hold of a row it does not have, or of a
// fixed row, does not compile); the releases here are stand-ins that record their calls.
import { afterEach, describe, expect, it, vi } from 'vitest'

const errors = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({ logError: (...a: unknown[]) => { errors.push(a.map(String).join(' ')) } }))

const table = await import('../../../src/main/sessions/release-table')
const { RELEASE_ROWS, SESSION_END_BLOCKS, hold, heldRows, walkCleanup, walkRunEnd, walkSessionEnd, walkTabClose } = table
const dir = await import('../../../src/main/sessions/session-directory')
type Calls = Record<string, (x: unknown) => void>

/** The rows marked held, in the table's order (each lands with its feature's registration). */
const HELD = ['pastes', 'backgroundContext', 'idleMarks', 'keptRead', 'effort', 'browserView', 'earlierOutput']
const heldNames = RELEASE_ROWS.filter((r) => 'held' in r && r.held).map((r) => r.row)
const blockOf = (row: string): string => RELEASE_ROWS.find((r) => r.row === row)!.block

/** Calls by id for every row, each recorded by name: a walk's journal. */
function recorder(journal: string[]): { cleanup: Calls; rows: Calls } {
  const make = (): Calls => Object.fromEntries(RELEASE_ROWS.map((r) => [r.row, () => { journal.push(r.row) }]))
  return { cleanup: make(), rows: make() }
}
const walks = (journal: string[]) => {
  const r = recorder(journal)
  return {
    cleanup: (id: string) => walkCleanup(r.cleanup as never, id),
    runEnd: (id: string) => walkRunEnd(r.rows as never, r.cleanup as never, { id }),
    sessionEnd: (id: string) => walkSessionEnd(r.rows as never, r.cleanup as never, { id }),
    tabClose: (id: string) => walkTabClose(r.rows as never, id),
  }
}
let n = 0
const tab = (): string => `hold-tab-${++n}`
/** One release per row, as a site writes it: one function, never a closure made per call (the row keeps the first it
 *  is given). Each test says what it does through `sink`. */
const released: string[] = []
const recordRelease = (row: string, id: string): void => { released.push(`${row} ${id}`) }
const sink = { on: recordRelease }
const RELEASES: Record<string, (id: string) => void> = Object.fromEntries(HELD.map((row) => [row, (id: string): void => sink.on(row, id)]))

afterEach(() => { released.length = 0; errors.length = 0; sink.on = recordRelease })

describe('the held rows: a closed list in the table', () => {
  it('the rows marked held are the ones whose feature registers, and each sits in a block walked by the tab\'s id', () => {
    expect(heldNames).toEqual(HELD)
    for (const row of heldNames) expect(['cleanup', 'session-end', 'session-end-tail', 'tab-close'], row).toContain(blockOf(row))
  })
  it('a walk never makes a held row\'s call by id: there is none (the calls records leave it out, so one does not compile)', () => {
    const journal: string[] = []
    const w = walks(journal)
    const id = tab()
    w.runEnd(id); w.sessionEnd(id); w.tabClose(id)
    for (const row of HELD) expect(journal, row).not.toContain(row)
  })
})

describe('point 2: one holding per row per tab', () => {
  it('a second hold changes nothing: the first release stays, and 10 000 holds of a held row add nothing', () => {
    const id = tab()
    for (const row of HELD) {
      const other = (x: string): void => { released.push(`other ${x}`) }
      hold(id, row as never, RELEASES[row])
      hold(id, row as never, other)
      for (let i = 0; i < 10_000; i++) hold(id, row as never, RELEASES[row])
      // Another tab's hold with a second function: held, and the row keeps its one release (the other is logged).
      hold(`${id}-other`, row as never, other)
      expect(errors.filter((x) => x.includes(`row ${row} was given a second release function`)), row).toHaveLength(1)
    }
    walks([]).sessionEnd(`${id}-other`)
    walks([]).tabClose(`${id}-other`)
    expect(released.sort(), 'the row\'s one release, for the other tab').toEqual(HELD.map((row) => `${row} ${id}-other`).sort())
    released.length = 0
    expect(heldRows(id)).toEqual(HELD)
    walks([]).sessionEnd(id)
    walks([]).tabClose(id)
    expect(released.sort()).toEqual(HELD.map((row) => `${row} ${id}`).sort())
    expect(heldRows(id)).toEqual([])
  })
})

describe('point 3: each row is let go of when its block says, at the row\'s own place', () => {
  const at = (row: string, w: ReturnType<typeof walks>, id: string, walk: 'cleanup' | 'runEnd' | 'sessionEnd' | 'tabClose'): boolean => {
    hold(id, row as never, RELEASES[row])
    released.length = 0
    w[walk](id)
    const let_ = released.includes(`${row} ${id}`)
    if (!let_) { walks([]).sessionEnd(id); walks([]).tabClose(id); released.length = 0 }
    return let_
  }
  it('a cleanup row: at every cleanup walk (a kill, the session\'s end, a failed start\'s walk), never at the tab\'s close', () => {
    for (const row of HELD.filter((r) => blockOf(r) === 'cleanup')) {
      const w = walks([])
      expect(at(row, w, tab(), 'cleanup'), `${row}: the cleanup walk`).toBe(true)
      expect(at(row, w, tab(), 'runEnd'), `${row}: a run's end (a kill)`).toBe(true)
      expect(at(row, w, tab(), 'sessionEnd'), `${row}: the session's end`).toBe(true)
      expect(at(row, w, tab(), 'tabClose'), `${row}: the tab's close`).toBe(false)
    }
  })
  it('a tab-close row: at the tab\'s close only, never at a cleanup walk, a run\'s end nor the session\'s end', () => {
    const rows = HELD.filter((r) => blockOf(r) === 'tab-close')
    for (const row of rows) {
      const w = walks([])
      expect(at(row, w, tab(), 'cleanup'), `${row}: a cleanup walk`).toBe(false)
      expect(at(row, w, tab(), 'runEnd'), `${row}: a run's end (a kill)`).toBe(false)
      expect(at(row, w, tab(), 'sessionEnd'), `${row}: the session's end`).toBe(false)
      expect(at(row, w, tab(), 'tabClose'), `${row}: the tab's close`).toBe(true)
    }
    expect(rows.length, 'the held tab-close rows').toBeGreaterThan(0)
  })
  it('a session-end row: at the session\'s end only, never at a cleanup walk of a kill nor at the tab\'s close', () => {
    const rows = HELD.filter((r) => blockOf(r) === 'session-end' || blockOf(r) === 'session-end-tail')
    for (const row of rows) {
      const w = walks([])
      expect(at(row, w, tab(), 'cleanup'), `${row}: a cleanup walk (a kill's, a failed start's)`).toBe(false)
      expect(at(row, w, tab(), 'runEnd'), `${row}: a run's end (a kill)`).toBe(false)
      expect(at(row, w, tab(), 'tabClose'), `${row}: the tab's close`).toBe(false)
      expect(at(row, w, tab(), 'sessionEnd'), `${row}: the session's end`).toBe(true)
    }
    expect(rows.length, 'the held session-end rows').toBeGreaterThan(0)
  })
  it('at its own place: between the rows the table puts it between, never in the order of registration', () => {
    for (const row of HELD) {
      const id = tab()
      const journal: string[] = []
      // Registered before everything: still let go of at its place.
      sink.on = (r) => { journal.push(`${r} (held)`) }
      hold(id, row as never, RELEASES[row])
      const w = walks(journal)
      if (blockOf(row) === 'cleanup') w.cleanup(id)
      else if (blockOf(row) === 'tab-close') w.tabClose(id)
      else w.sessionEnd(id)
      const names = RELEASE_ROWS.map((r) => r.row)
      const i = names.indexOf(row)
      const place = journal.indexOf(`${row} (held)`)
      expect(place, `${row} was let go of`).toBeGreaterThanOrEqual(0)
      const before = names.slice(0, i).filter((r) => journal.includes(r)).at(-1)
      const after = names.slice(i + 1).find((r) => journal.includes(r))
      if (before) expect(journal.indexOf(before), `${row} after ${before}`).toBeLessThan(place)
      if (after) expect(journal.indexOf(after), `${row} before ${after}`).toBeGreaterThan(place)
    }
  })
})

describe('point 4: a walk does nothing for a tab that holds nothing under the row', () => {
  it('another tab\'s walk, and a second walk with nothing taken again, let go of nothing', () => {
    const id = tab()
    for (const row of HELD) hold(id, row as never, RELEASES[row])
    walks([]).runEnd(tab())
    walks([]).tabClose(tab())
    expect(released).toEqual([])
    walks([]).sessionEnd(id)
    walks([]).tabClose(id)
    expect(released).toHaveLength(HELD.length)
    walks([]).sessionEnd(id)
    walks([]).tabClose(id)
    expect(released, 'walked again: nothing held, nothing let go of').toHaveLength(HELD.length)
  })
  it('a cleanup row let go of at the kill is let go of again at the session\'s end only when something took it again', () => {
    for (const row of HELD.filter((r) => blockOf(r) === 'cleanup')) {
      const id = tab()
      hold(id, row as never, RELEASES[row])
      walks([]).runEnd(id)
      expect(released).toEqual([`${row} ${id}`])
      walks([]).sessionEnd(id)
      expect(released, 'nothing refilled it: the end lets go of nothing').toEqual([`${row} ${id}`])
      hold(id, row as never, RELEASES[row])
      walks([]).sessionEnd(id)
      expect(released, 'a refill registered again: the end lets go of it').toEqual([`${row} ${id}`, `${row} ${id}`])
      released.length = 0
    }
  })
})

describe('point 5: hold never refuses, never lets go at once, and never makes, keeps or changes a record', () => {
  it('an id the directory never saw: held, no record made, let go of at its next walk', () => {
    const id = tab()
    for (const row of HELD) hold(id, row as never, RELEASES[row])
    expect(released, 'nothing let go of at once').toEqual([])
    expect(dir.session(id), 'no record made').toBeUndefined()
    expect(heldRows(id)).toEqual(HELD)
    walks([]).sessionEnd(id)
    walks([]).tabClose(id)
    expect(released).toHaveLength(HELD.length)
  })
  it('a closed tab whose record is still held (a run of it ending): no record changed, nothing let go of at once', () => {
    const id = tab()
    dir.openSession(id)
    dir.adoptRun(id, { ptyProcess: { pid: 1 } as never, window: {} as never, agent: null, appStartedCli: false })
    dir.dropRun(id, 'ending')
    dir.markTabClosed(id)
    const before = JSON.stringify(dir.session(id), (k, v) => (k === 'session' ? undefined : v instanceof Set ? [...v].length : v))
    for (const row of HELD) hold(id, row as never, RELEASES[row])
    expect(JSON.stringify(dir.session(id), (k, v) => (k === 'session' ? undefined : v instanceof Set ? [...v].length : v)), 'the record is as it was').toBe(before)
    expect(dir.accountOf(id), 'the closed rule: no account written').toBeNull()
    expect(released).toEqual([])
    walks([]).sessionEnd(id)
    walks([]).tabClose(id)
    dir.runGone(dir.endingRuns(id)[0])
    expect(dir.session(id), 'a holding never keeps a record').toBeUndefined()
  })
  it('a session served while its tab is not shown (no run, no record): held, and let go of by its take-over\'s own kill', () => {
    const id = tab()
    for (const row of HELD.filter((r) => blockOf(r) === 'cleanup')) hold(id, row as never, RELEASES[row])
    expect(released).toEqual([])
    walks([]).runEnd(id)
    expect(released.sort()).toEqual(HELD.filter((r) => blockOf(r) === 'cleanup').map((row) => `${row} ${id}`).sort())
  })
})

describe('point 6: each release is its own try, logged by the row\'s name', () => {
  it('a release that throws is logged by its row; the rows after it still run; it is not held any more', () => {
    for (const row of HELD) {
      const id = tab()
      const journal: string[] = []
      sink.on = (r) => { throw new Error(`${r} broke`) }
      hold(id, row as never, RELEASES[row])
      const w = walks(journal)
      w.runEnd(id); w.sessionEnd(id); w.tabClose(id)
      expect(errors.some((e) => e.includes(`row ${row}`) && e.includes(`${row} broke`)), `${row}: logged by name`).toBe(true)
      expect(journal, 'the rows after it ran').toEqual(expect.arrayContaining(['registrations', 'watchdog', 'exitNotice', 'closedMark']))
      expect(heldRows(id)).toEqual([])
      errors.length = 0
    }
  })
  it('a release that takes again while it is let go of: the new holding stays, let go of at the next walk', () => {
    for (const row of HELD.filter((r) => blockOf(r) === 'cleanup')) {
      const id = tab()
      let again = true
      sink.on = (r, x) => { recordRelease(r, x); if (again) { again = false; hold(x, r as never, RELEASES[r]) } }
      hold(id, row as never, RELEASES[row])
      walks([]).cleanup(id)
      expect(released).toEqual([`${row} ${id}`])
      expect(heldRows(id), 'taken again while it was let go of').toEqual([row])
      walks([]).cleanup(id)
      expect(released).toEqual([`${row} ${id}`, `${row} ${id}`])
      expect(heldRows(id)).toEqual([])
      released.length = 0
      sink.on = recordRelease
    }
  })
})

// S2.10: the scope object went; the session's keys are a mark of the directory's record (keysOpen), a take claims in
// its key table (session-directory.ts takeKey), and what the session's end will let go of is heldRows under the
// session end's blocks (the scope's held() before). A scope of no tab, or with no key table, no longer exists.
describe('the session\'s keys (S2.5, S2.10), and what its end will let go of', () => {
  it('take claims the key, then acquires, in one call, while the session\'s keys are open', () => {
    const id = tab()
    const seen: string[][] = []
    dir.openSession(id)
    dir.takeKey(id, 'launchFiles', () => seen.push(dir.heldKeys(id)), () => {})
    expect(seen, 'claimed before the acquisition').toEqual([['launchFiles']])
    dir.closeSessionKeys(id)
    dir.markTabClosed(id)
  })
  it('heldRows under the session end\'s blocks: the tab\'s holdings the session\'s end lets go of, in the table\'s order (the log of a process that never ends)', () => {
    const id = tab()
    expect(heldRows(id, SESSION_END_BLOCKS)).toEqual([])
    for (const row of HELD) hold(id, row as never, RELEASES[row])
    expect(heldRows(id, SESSION_END_BLOCKS)).toEqual(HELD.filter((row) => blockOf(row) !== 'tab-close'))
    walks([]).sessionEnd(id)
    walks([]).tabClose(id)
    expect(heldRows(id, SESSION_END_BLOCKS)).toEqual([])
  })
})
