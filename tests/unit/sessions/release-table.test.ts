// The release table (planning #307 phase 3; plan S2.5.1): src/main/sessions/release-table.ts.
//
// The table copies the order the teardown made its calls in before it existed
// (pty-manager.ts at c2aef4ea5: endLiveRun's head, the kill, cleanupSessionResources,
// endLiveRun's tail). The pin below is that order: a row moved, dropped or doubled
// fails it. The walks run each row once, in that order; a Scope lets go of what it
// holds in the same order, once.
import { describe, expect, it, vi } from 'vitest'
import { RELEASE_ROWS, createScope, walkCleanup, walkRunEnd, type CleanupCalls, type RunEndCalls } from '../../../src/main/sessions/release-table'

/** What a Scope wrote to the main log when a release threw (debug-logger's logError; vi.mock is hoisted above the imports). */
const errors = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({ logError: (...a: unknown[]) => { errors.push(a.map(String).join(' ')) } }))

/** The order of the base, row by row: [row, block]. */
const BASE_ORDER: Array<[string, string]> = [
  ['windDown', 'kill-head'], ['gatewayToken', 'kill-head'], ['hostFiles', 'kill-head'],
  ['kill', 'kill'],
  ['profileHold', 'cleanup'], ['launchProvider', 'cleanup'], ['integrityCount', 'cleanup'], ['statusTail', 'cleanup'],
  ['sentinelBuffers', 'cleanup'], ['nonce', 'cleanup'], ['entryNonce', 'cleanup'], ['pastes', 'cleanup'], ['statusFile', 'cleanup'],
  ['backgroundContext', 'cleanup'], ['resumeTarget', 'cleanup'], ['telemetry', 'cleanup'], ['idleMarks', 'cleanup'],
  ['sshFlow', 'cleanup'], ['registrations', 'cleanup'], ['watchdog', 'cleanup'],
  ['integrityEnd', 'kill-tail'], ['sshTargets', 'kill-tail'], ['tmuxFlag', 'kill-tail'], ['endMark', 'kill-tail'],
]
const ALL = BASE_ORDER.map(([row]) => row)
const CLEANUP = BASE_ORDER.filter(([, block]) => block === 'cleanup').map(([row]) => row)

/** Calls that record each row by name, and what it was handed. */
function recorder(): { journal: Array<[string, unknown]>; rows: RunEndCalls<{ id: string }>; cleanup: CleanupCalls } {
  const journal: Array<[string, unknown]> = []
  const make = (block: string): Record<string, (x: unknown) => void> => Object.fromEntries(RELEASE_ROWS.filter((r) => (block === 'cleanup') === (r.block === 'cleanup')).map((r) => [r.row, (x: unknown) => { journal.push([r.row, x]) }]))
  return { journal, rows: make('run') as unknown as RunEndCalls<{ id: string }>, cleanup: make('cleanup') as unknown as CleanupCalls }
}

describe('RELEASE_ROWS', () => {
  it('is the base\'s order, row by row: a row moved, dropped or doubled fails here', () => {
    expect(RELEASE_ROWS.map((r) => [r.row, r.block])).toEqual(BASE_ORDER)
  })

  it('names each row once, and its blocks come once each, in the order kill head, kill, cleanup, kill tail', () => {
    expect(new Set(ALL).size).toBe(ALL.length)
    const runs = RELEASE_ROWS.map((r) => r.block).filter((b, i, all) => i === 0 || all[i - 1] !== b)
    expect(runs).toEqual(['kill-head', 'kill', 'cleanup', 'kill-tail'])
  })

  it('the three hard pairs of the order file sit in this order (the token before the kill, the kill before the cleanup, the registrations before the Watchdog)', () => {
    const at = (row: string): number => ALL.indexOf(row)
    expect(at('gatewayToken')).toBeLessThan(at('kill'))
    expect(at('kill')).toBeLessThan(at('launchProvider'))
    expect(at('registrations')).toBeLessThan(at('watchdog'))
  })
})

describe('walkRunEnd: the end of a run', () => {
  it('runs every row once, in the table\'s order: a cleanup row with the session id, the others with what endRun read', () => {
    const r = recorder()
    const end = { id: 'walk-1' }
    walkRunEnd(r.rows, r.cleanup, end)
    expect(r.journal.map(([row]) => row)).toEqual(ALL)
    for (const [row, given] of r.journal) expect(given, row).toBe(CLEANUP.includes(row) ? 'walk-1' : end)
  })

  it('a throw reaches the caller and stops the rows after it, as the inline teardown did', () => {
    const r = recorder()
    const cleanup = { ...r.cleanup, pastes: () => { throw new Error('pastes broke') } } as CleanupCalls
    expect(() => walkRunEnd(r.rows, cleanup, { id: 'walk-2' })).toThrow('pastes broke')
    expect(r.journal.map(([row]) => row)).toEqual(ALL.slice(0, ALL.indexOf('pastes')))
  })
})

describe('walkCleanup: the cleanup block alone (the session\'s end walks it again)', () => {
  it('runs the cleanup rows once each, in order, with the session id, and nothing else', () => {
    const r = recorder()
    walkCleanup(r.cleanup, 'walk-3')
    expect(r.journal).toEqual(CLEANUP.map((row) => [row, 'walk-3']))
  })
})

describe('Scope', () => {
  it('holds by row and lets go in the table\'s order, a row\'s releases in the order they were added', () => {
    const scope = createScope()
    const out: string[] = []
    expect(scope.add('watchdog', () => out.push('watchdog'))).toBe(true)
    expect(scope.add('kill', () => out.push('kill'))).toBe(true)
    expect(scope.add('pastes', () => out.push('pastes 1'))).toBe(true)
    expect(scope.add('pastes', () => out.push('pastes 2'))).toBe(true)
    expect(scope.held()).toEqual(['kill', 'pastes', 'watchdog'])
    scope.release()
    expect(out).toEqual(['kill', 'pastes 1', 'pastes 2', 'watchdog'])
    expect(scope.held()).toEqual([])
  })

  it('lets go once: a second release runs nothing', () => {
    const scope = createScope()
    let n = 0
    scope.add('sshFlow', () => { n++ })
    scope.release()
    scope.release()
    expect(n).toBe(1)
  })

  it('a late acquisition is let go of at once and the add answers false', () => {
    const scope = createScope()
    scope.release()
    let n = 0
    expect(scope.add('telemetry', () => { n++ })).toBe(false)
    expect(n).toBe(1)
    expect(scope.held()).toEqual([])
  })

  it('a throw is its own try, logged by row name: every other release is made once, held() ends empty, and release does not throw (plan 2.3)', () => {
    errors.length = 0
    const scope = createScope()
    const out: string[] = []
    scope.add('windDown', () => { out.push('windDown') })
    scope.add('kill', () => { throw new Error('kill broke') })
    scope.add('pastes', () => { out.push('pastes 1') })
    scope.add('pastes', () => { throw new Error('pastes 2 broke') })
    scope.add('pastes', () => { out.push('pastes 3') })
    scope.add('watchdog', () => { out.push('watchdog') })
    expect(scope.held()).toEqual(['windDown', 'kill', 'pastes', 'watchdog'])
    expect(() => scope.release()).not.toThrow()
    expect(out).toEqual(['windDown', 'pastes 1', 'pastes 3', 'watchdog'])
    expect(scope.held()).toEqual([])
    expect(errors).toHaveLength(2)
    expect(errors[0]).toContain('row kill')
    expect(errors[0]).toContain('kill broke')
    expect(errors[1]).toContain('row pastes')
    expect(errors[1]).toContain('pastes 2 broke')
    // A second release still does nothing: the throw left nothing behind to let go of.
    scope.release()
    expect(out).toHaveLength(4)
    expect(errors).toHaveLength(2)
  })

  it('a late acquisition that throws is logged by row name too, and the add still answers false', () => {
    errors.length = 0
    const scope = createScope()
    scope.release()
    expect(scope.add('telemetry', () => { throw new Error('late broke') })).toBe(false)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('row telemetry')
    expect(errors[0]).toContain('late broke')
    expect(scope.held()).toEqual([])
  })
})
