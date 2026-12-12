// The release table (plans S2.5.1 and S2.5.2): src/main/sessions/release-table.ts.
//
// The table copies the order the teardown made its calls in before it existed
// (pty-manager.ts at c2aef4ea5: endLiveRun's head, the kill, cleanupSessionResources,
// endLiveRun's tail; and at 2fe2c4b14: the order the listeners on a process's exit
// were added in, and the session's end, finishSession). The pin below is that order:
// a row moved, dropped or doubled fails it. The walks run each row once, in that
// order; a Scope lets go of what it holds in the same order, once.
import { describe, expect, it, vi } from 'vitest'
import {
  RELEASE_ROWS, RUN_KEYS, createScope, walkCleanup, walkGrace, walkKeys, walkProcessGone, walkRunEnd, walkSessionEnd, walkTabClose,
  type CleanupCalls, type ProcessGoneCalls, type RunEndCalls, type SessionEndCalls, type TabCloseCalls,
} from '../../../src/main/sessions/release-table'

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
/** S2.5.2's rows, in the order the base made these calls (2fe2c4b14): the listeners on a process's exit in the
 *  order they were added, around the session's end, whose own calls are finishSession's, in its order. */
const GONE_ORDER: Array<[string, string]> = [
  ['earlyExit', 'gone-head'], ['runFolder', 'gone-head'], ['windowCloser', 'gone-head'],
  ['flowExit', 'session-end'], ['sessionRun', 'session-end'], ['sessionMeta', 'session-end'], ['liveMark', 'session-end'],
  ['loggingRun', 'session-end'], ['indexedRun', 'session-end'], ['transcriptBinder', 'session-end'], ['logBinder', 'session-end'],
  ['sessionName', 'session-end'], ['servicesRecord', 'session-end'], ['launchFiles', 'session-end'], ['reviewSession', 'session-end'],
  ['reviewUsage', 'session-end'],
  ['accountCapture', 'session-end-tail'], ['accountWatch', 'session-end-tail'], ['profileBackup', 'session-end-tail'],
  ['credentialSync', 'session-end-tail'], ['vision', 'session-end-tail'], ['canvasLink', 'session-end-tail'], ['effort', 'session-end-tail'],
  ['captureTime', 'session-end-tail'],
  ['sessionScope', 'session-end-tail'], ['exitNotice', 'session-end-tail'],
  ['lease', 'gone-tail'], ['runEnded', 'gone-tail'], ['quitWait', 'gone-tail'],
  ['closeRun', 'tab-close'], ['tabScope', 'tab-close'],
]
const ALL = BASE_ORDER.map(([row]) => row)
const CLEANUP = BASE_ORDER.filter(([, block]) => block === 'cleanup').map(([row]) => row)
const rowsIn = (...blocks: string[]): string[] => GONE_ORDER.filter(([, b]) => blocks.includes(b)).map(([row]) => row)

/** Calls that record each row by name, and what it was handed (a process-gone row, with its grace too). */
function recorder(): {
  journal: Array<[string, unknown]>; rows: RunEndCalls<{ id: string }>; cleanup: CleanupCalls
  gone: ProcessGoneCalls<{ id: string }>; session: SessionEndCalls<{ id: string }>; tab: TabCloseCalls
} {
  const journal: Array<[string, unknown]> = []
  const make = (block: string): Record<string, (x: unknown, grace?: unknown) => void> => Object.fromEntries(RELEASE_ROWS.filter((r) => (block === 'cleanup') === (r.block === 'cleanup')).map((r) => [r.row, (x: unknown, ...grace: unknown[]) => { journal.push(grace.length ? [r.row, [x, grace[0]]] : [r.row, x]) }]))
  const rows = make('run')
  return {
    journal, cleanup: make('cleanup') as unknown as CleanupCalls,
    rows: rows as unknown as RunEndCalls<{ id: string }>, gone: rows as unknown as ProcessGoneCalls<{ id: string }>,
    session: rows as unknown as SessionEndCalls<{ id: string }>, tab: rows as unknown as TabCloseCalls,
  }
}

describe('RELEASE_ROWS', () => {
  it('is the base\'s order, row by row: a row moved, dropped or doubled fails here', () => {
    expect(RELEASE_ROWS.map((r) => [r.row, r.block])).toEqual([...BASE_ORDER, ...GONE_ORDER])
  })

  it('names each row once, and its blocks come once each, in the order kill head, kill, cleanup, kill tail, process gone (head), session end, session end (tail), process gone (tail), tab close', () => {
    const names = RELEASE_ROWS.map((r) => r.row)
    expect(new Set(names).size).toBe(names.length)
    const runs = RELEASE_ROWS.map((r) => r.block).filter((b, i, all) => i === 0 || all[i - 1] !== b)
    expect(runs).toEqual(['kill-head', 'kill', 'cleanup', 'kill-tail', 'gone-head', 'session-end', 'session-end-tail', 'gone-tail', 'tab-close'])
  })

  it('a grace is the window closer\'s, the lease\'s and the run-ended settle\'s, and no other row\'s', () => {
    expect(RELEASE_ROWS.filter((r) => 'grace' in r && r.grace).map((r) => r.row)).toEqual(['windowCloser', 'lease', 'runEnded'])
  })

  it('the session\'s end keeps finishSession\'s order: the logging run before the binder, the launch files before the cleanup, the canvas link after vision, the tab told last', () => {
    const at = (row: string): number => GONE_ORDER.findIndex(([r]) => r === row)
    expect(at('loggingRun')).toBeLessThan(at('transcriptBinder'))
    expect(at('launchFiles')).toBeLessThan(at('reviewUsage'))
    expect(at('reviewUsage')).toBeLessThan(at('accountCapture'))
    expect(at('vision')).toBeLessThan(at('canvasLink'))
    expect(rowsIn('session-end', 'session-end-tail').at(-1)).toBe('exitNotice')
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

  it('R1 (plan 2.3): a row that throws is its own try, logged by its name; the rows after it still run, the registrations and the Watchdog among them', () => {
    errors.length = 0
    const r = recorder()
    const cleanup = { ...r.cleanup, pastes: () => { throw new Error('pastes broke') } } as CleanupCalls
    const rows = { ...r.rows, gatewayToken: () => { throw new Error('token broke') } } as RunEndCalls<{ id: string }>
    expect(() => walkRunEnd(rows, cleanup, { id: 'walk-2' })).not.toThrow()
    expect(r.journal.map(([row]) => row)).toEqual(ALL.filter((row) => row !== 'pastes' && row !== 'gatewayToken'))
    expect(r.journal.map(([row]) => row)).toEqual(expect.arrayContaining(['kill', 'registrations', 'watchdog', 'endMark']))
    expect(errors).toHaveLength(2)
    expect(errors[0]).toContain('row gatewayToken')
    expect(errors[0]).toContain('token broke')
    expect(errors[1]).toContain('row pastes')
    expect(errors[1]).toContain('pastes broke')
  })
})

describe('walkRunEnd runs its four blocks and no row of S2.5.2\'s', () => {
  it('no process-gone, session-end or tab-close row', () => {
    const r = recorder()
    walkRunEnd(r.rows, r.cleanup, { id: 'walk-0' })
    expect(r.journal.map(([row]) => row)).toEqual(ALL)
  })
})

describe('walkProcessGone: a process\'s reported exit', () => {
  it('the head rows, then the session\'s end point, then the tail rows, each once, with no grace', () => {
    const r = recorder()
    const gone = { id: 'gone-1' }
    walkProcessGone(r.gone, (g) => { r.journal.push(['sessionEnd', g]) }, gone)
    expect(r.journal.map(([row]) => row)).toEqual([...rowsIn('gone-head'), 'sessionEnd', ...rowsIn('gone-tail')])
    for (const [row, given] of r.journal) expect(given, row).toEqual(row === 'sessionEnd' ? gone : [gone, false])
  })

  it('R1: a head row and the session\'s end that throw are each their own try, logged by name; the tail rows still run', () => {
    errors.length = 0
    const r = recorder()
    const gone = { ...r.gone, earlyExit: () => { throw new Error('early broke') } } as ProcessGoneCalls<{ id: string }>
    expect(() => walkProcessGone(gone, () => { throw new Error('the end broke') }, { id: 'gone-2' })).not.toThrow()
    expect(r.journal.map(([row]) => row)).toEqual([...rowsIn('gone-head').filter((row) => row !== 'earlyExit'), ...rowsIn('gone-tail')])
    expect(errors).toHaveLength(2)
    expect(errors[0]).toContain('row earlyExit')
    expect(errors[1]).toContain('the session\'s end')
    expect(errors[1]).toContain('the end broke')
  })
})

describe('walkGrace: a killed process\'s grace with no exit reported', () => {
  it('the rows with a grace, in the table\'s order, once, each told it is the grace', () => {
    const r = recorder()
    const gone = { id: 'grace-1' }
    walkGrace(r.gone, gone)
    expect(r.journal).toEqual([['windowCloser', [gone, true]], ['lease', [gone, true]], ['runEnded', [gone, true]]])
  })

  it('R1: a graced row that throws is logged by its name, and the graced rows after it still run', () => {
    errors.length = 0
    const r = recorder()
    const gone = { ...r.gone, windowCloser: () => { throw new Error('closer broke') } } as ProcessGoneCalls<{ id: string }>
    expect(() => walkGrace(gone, { id: 'grace-2' })).not.toThrow()
    expect(r.journal.map(([row]) => row)).toEqual(['lease', 'runEnded'])
    expect(errors).toEqual([expect.stringContaining('row windowCloser')])
  })
})

describe('walkSessionEnd: the session\'s end (T5)', () => {
  it('its rows in order, the cleanup block walked again at T3\'s place, the tab told last and once', () => {
    const r = recorder()
    const end = { id: 'end-1' }
    walkSessionEnd(r.session, r.cleanup, end)
    expect(r.journal.map(([row]) => row)).toEqual([...rowsIn('session-end'), ...CLEANUP, ...rowsIn('session-end-tail')])
    for (const [row, given] of r.journal) expect(given, row).toBe(CLEANUP.includes(row) ? 'end-1' : end)
    expect(r.journal.filter(([row]) => row === 'exitNotice')).toHaveLength(1)
  })

  it('R1: a row that throws is logged by its name; the cleanup walked again, the registrations, the Watchdog and the session-end rows after it still run, the tab told last', () => {
    errors.length = 0
    const r = recorder()
    const session = { ...r.session, sessionMeta: () => { throw new Error('meta broke') } } as SessionEndCalls<{ id: string }>
    const cleanup = { ...r.cleanup, profileHold: () => { throw new Error('hold broke') } } as CleanupCalls
    expect(() => walkSessionEnd(session, cleanup, { id: 'end-2' })).not.toThrow()
    const ran = r.journal.map(([row]) => row)
    expect(ran).toEqual([...rowsIn('session-end'), ...CLEANUP, ...rowsIn('session-end-tail')].filter((row) => row !== 'sessionMeta' && row !== 'profileHold'))
    expect(ran.at(-1)).toBe('exitNotice')
    expect(errors).toEqual([expect.stringContaining('row sessionMeta'), expect.stringContaining('row profileHold')])
  })
})

describe('walkTabClose: the tab\'s close', () => {
  it('its run ends as a close, then its scope lets go, once each', () => {
    const r = recorder()
    walkTabClose(r.tab, 'tab-1')
    expect(r.journal).toEqual([['closeRun', 'tab-1'], ['tabScope', 'tab-1']])
  })

  it('R1: a close of the run that throws is logged by its name, and the tab scope still lets go', () => {
    errors.length = 0
    const r = recorder()
    const tab = { ...r.tab, closeRun: () => { throw new Error('close broke') } } as TabCloseCalls
    expect(() => walkTabClose(tab, 'tab-2')).not.toThrow()
    expect(r.journal).toEqual([['tabScope', 'tab-2']])
    expect(errors).toEqual([expect.stringContaining('row closeRun')])
  })
})

describe('walkCleanup: the cleanup block alone (the session\'s end walks it again)', () => {
  it('runs the cleanup rows once each, in order, with the session id, and nothing else', () => {
    const r = recorder()
    walkCleanup(r.cleanup, 'walk-3')
    expect(r.journal).toEqual(CLEANUP.map((row) => [row, 'walk-3']))
  })

  it('R1: a cleanup row that throws does not stop the registrations or the Watchdog after it', () => {
    errors.length = 0
    const r = recorder()
    walkCleanup({ ...r.cleanup, sshFlow: () => { throw new Error('flow broke') } } as CleanupCalls, 'walk-4')
    expect(r.journal.map(([row]) => row)).toEqual(CLEANUP.filter((row) => row !== 'sshFlow'))
    expect(r.journal.slice(-2).map(([row]) => row)).toEqual(['registrations', 'watchdog'])
    expect(errors).toEqual([expect.stringContaining('row sshFlow')])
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

describe('keys (S2.6 H1): six session-end rows are keyed, claimed before the acquisition, let go of by their claim', () => {
  it('the keyed rows and their keys, in the table\'s order; every key has a row, and the keys list in that order', () => {
    const keyedRows = RELEASE_ROWS.filter((r) => 'keys' in r).map((r) => [r.row, r.block, [...(r as { keys: readonly string[] }).keys]])
    expect(keyedRows).toEqual([
      ['transcriptBinder', 'session-end', ['binderRun']],
      ['launchFiles', 'session-end', ['gatewayToken', 'launchFiles']],
      ['accountCapture', 'session-end-tail', ['accountCapture']],
      ['accountWatch', 'session-end-tail', ['accountWatch']],
      ['profileBackup', 'session-end-tail', ['accountWatch']],
      ['credentialSync', 'session-end-tail', ['accountWatch']],
    ])
    expect([...new Set(keyedRows.flatMap(([, , keys]) => keys as string[]))], 'the keys, in the rows\' order').toEqual([...RUN_KEYS])
    // Nothing else is keyed: vision, the canvas link, a pending name, the Services record and review usage stay at the session's end.
    for (const row of ['vision', 'canvasLink', 'sessionName', 'servicesRecord', 'reviewUsage', 'reviewSession']) {
      expect(RELEASE_ROWS.find((r) => r.row === row) && 'keys' in RELEASE_ROWS.find((r) => r.row === row)!, `${row} is not keyed`).toBe(false)
    }
  })

  it('take claims the key, then acquires, in one call; a scope let go of claims nothing and lets go at once; a scope with no key table refuses', () => {
    const log: string[] = []
    const scope = createScope({ claim: (key) => log.push(`claim ${key}`) })
    expect(scope.take('launchFiles', () => log.push('write'), () => log.push('remove'))).toBe(true)
    expect(log).toEqual(['claim launchFiles', 'write'])
    scope.release()
    log.length = 0
    expect(scope.take('binderRun', () => log.push('register'), () => log.push('end'))).toBe(false)
    expect(log, 'acquired and let go of at once, never claimed').toEqual(['register', 'end'])
    expect(() => createScope().take('binderRun', () => {}, () => {})).toThrow(/no key table/)
  })

  it('walkKeys lets go in the table\'s order whatever order they were held in, each its own try', () => {
    errors.length = 0
    const log: string[] = []
    walkKeys([
      ['accountWatch', () => log.push('watch')],
      ['launchFiles', () => { throw new Error('files broke') }],
      ['binderRun', () => log.push('binder')],
      ['gatewayToken', () => log.push('token')],
    ])
    expect(log).toEqual(['binder', 'token', 'watch'])
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('key launchFiles')
  })
})
