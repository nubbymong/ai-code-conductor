/**
 * What the app.exit paths that skip the quit teardown run first
 * (src/main/hard-exit.ts, plan 2.1.3-beta.8 section C2). app.exit skips
 * before-quit, so the quit teardown does not run on an update install or on
 * SIGTERM: the GitHub sync's timers are stopped (2.1.3-beta.40, CLIC40: a
 * sync timer fired into the window the update exit was destroying) and the
 * vision browser the app started is ended here instead, once no start of one
 * can begin any more, and the SIGTERM
 * handler flushes the sessions, flushes the indexing gaps, stops the sync,
 * ends the browser and exits, in that order. (A step that deleted the old SSH
 * path's pending fetch pictures sat after the browser's end until
 * 2.1.3-beta.40.) Nothing here starts a program: the sync's stop and the
 * browser's end are fake steps.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const steps = vi.hoisted(() => ({ order: [] as string[], endThrows: false, refuseThrows: false, logThrows: false, syncThrows: false }))
const log = vi.hoisted(() => ({ error: [] as unknown[][] }))

vi.mock('../../../src/main/github/sync-lifecycle', () => ({
  stopGitHubSync: vi.fn(() => {
    steps.order.push('stop the GitHub sync')
    if (steps.syncThrows) throw new Error('the stop failed')
  }),
}))
vi.mock('../../../src/main/vision-manager', () => ({
  refuseVisionStartsAtQuit: vi.fn(() => {
    steps.order.push('refuse browser starts')
    if (steps.refuseThrows) throw new Error('the refusal failed')
  }),
  killSpawnedBrowser: vi.fn(() => {
    steps.order.push('end the vision browser')
    if (steps.endThrows) throw new Error('the end failed')
  }),
}))
vi.mock('../../../src/main/debug-logger', () => ({
  logError: vi.fn((...args: unknown[]) => {
    log.error.push(args)
    if (steps.logThrows) throw new Error('the log failed')
  }),
}))

const { hardExitTeardown, exitOnSigterm, onHardExit, _resetHardExitStepsForTest } = await import('../../../src/main/hard-exit')

function deps(throwing: string[] = []) {
  const step = (name: string) => () => {
    steps.order.push(name)
    if (throwing.includes(name)) throw new Error(`${name} failed`)
  }
  return {
    flushSessions: step('flush the sessions'),
    flushIndexingGaps: step('flush the indexing gaps'),
    exit: (code: number) => { steps.order.push(`exit ${code}`) },
  }
}

beforeEach(() => {
  steps.order.length = 0
  steps.endThrows = false
  steps.refuseThrows = false
  steps.logThrows = false
  steps.syncThrows = false
  log.error.length = 0
  _resetHardExitStepsForTest()
})

describe('hardExitTeardown', () => {
  it('stops the GitHub sync, refuses any later start of the vision browser, then ends the one the app started', () => {
    hardExitTeardown()
    expect(steps.order).toEqual(['stop the GitHub sync', 'refuse browser starts', 'end the vision browser'])
  })

  it('never throws, so it cannot stop the exit after it', () => {
    steps.endThrows = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'refuse browser starts', 'end the vision browser'])
  })

  // The sync's stop is guarded on its own (CLIC40): one that throws never
  // skips the browser's end. Mutant: the call unguarded.
  it("a sync stop that throws never throws out of the teardown and skips the browser's end", () => {
    steps.syncThrows = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'refuse browser starts', 'end the vision browser'])
  })

  // As the quit does it: a start that begins after the browser's end would leave one nothing ends.
  it("a refusal that throws never throws out of the teardown and skips the browser's end", () => {
    steps.refuseThrows = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'refuse browser starts', 'end the vision browser'])
  })

  it('every step failing still never throws', () => {
    steps.syncThrows = true
    steps.refuseThrows = true
    steps.endThrows = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'refuse browser starts', 'end the vision browser'])
  })
})

// An update install and SIGTERM leave through app.exit, which skips the quit teardown (FRZ40 review round):
// the file threads were not ended and a usage save still waiting for one, which the normal quit writes on
// this thread, was lost. index.ts registers the two steps; they run last, after the sync's stop and the
// browser's end (which matter more to the exit), each guarded on its own.
describe('the steps the app registers for an exit that skips the quit teardown', () => {
  it('run after the sync stop and the browser end, in the order they were registered', () => {
    onHardExit(() => { steps.order.push('end the file threads') })
    onHardExit(() => { steps.order.push('write the saves that wait') })
    hardExitTeardown()
    expect(steps.order).toEqual(['stop the GitHub sync', 'refuse browser starts', 'end the vision browser', 'end the file threads', 'write the saves that wait'])
  })

  it('one that throws skips none of the others and never throws out of the teardown', () => {
    onHardExit(() => { steps.order.push('first'); throw new Error('the first failed') })
    onHardExit(() => { steps.order.push('second') })
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'refuse browser starts', 'end the vision browser', 'first', 'second'])
  })

  it('run in the SIGTERM exit too, before the exit', () => {
    onHardExit(() => { steps.order.push('write the saves that wait') })
    exitOnSigterm(deps())
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'refuse browser starts', 'end the vision browser', 'write the saves that wait', 'exit 0'])
  })

  it('are registered by the app: the file threads end first, then the waiting usage saves are written, as the normal quit does', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/import \{ exitOnSigterm, onHardExit \} from '\.\/hard-exit'/)
    expect(src).toMatch(/onHardExit\(\(\) => \{\s*try \{ shutdownFileThreads\(\) \} catch \{[^}]*\}\s*try \{ flushConfigSavesAtQuit\(\) \} catch \{[^}]*\}\s*\}\)/)
  })
})

describe('the SIGTERM exit', () => {
  it('flushes the sessions, flushes the indexing gaps, ends the browser, then exits with 0, in that order', () => {
    exitOnSigterm(deps())
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'refuse browser starts', 'end the vision browser', 'exit 0'])
  })

  it('a step that throws skips none of the ones after it: the exit always comes', () => {
    exitOnSigterm(deps(['flush the sessions', 'flush the indexing gaps']))
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'refuse browser starts', 'end the vision browser', 'exit 0'])
    steps.order.length = 0
    steps.endThrows = true
    exitOnSigterm(deps())
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'refuse browser starts', 'end the vision browser', 'exit 0'])
  })

  it('a flush that throws is written to the debug log, one line each, and nothing else is', () => {
    exitOnSigterm(deps())
    expect(log.error).toEqual([])
    exitOnSigterm(deps(['flush the sessions', 'flush the indexing gaps']))
    expect(log.error).toHaveLength(2)
    expect(String(log.error[0][0])).toMatch(/session flush at SIGTERM failed/)
    expect(String(log.error[0][1])).toMatch(/flush the sessions failed/)
    expect(String(log.error[1][0])).toMatch(/indexing-gap flush at SIGTERM failed/)
    expect(String(log.error[1][1])).toMatch(/flush the indexing gaps failed/)
  })

  it('a log that throws as well still skips nothing: the exit comes', () => {
    steps.logThrows = true
    expect(() => exitOnSigterm(deps(['flush the sessions', 'flush the indexing gaps']))).not.toThrow()
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'refuse browser starts', 'end the vision browser', 'exit 0'])
  })

  it("is the app's SIGTERM handler, with the session flush, the indexing gaps and app.exit passed in", () => {
    const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const at = src.indexOf("process.on('SIGTERM'")
    expect(at).toBeGreaterThan(-1)
    expect(src.indexOf("process.on('SIGTERM'", at + 1), 'one SIGTERM handler').toBe(-1)
    const handler = src.slice(at, src.indexOf('\n    })\n', at))
    // The handler's whole body is the one call (logging-switch-wiring.test.ts
    // reads the same handler for its indexing-gaps flush).
    expect(handler).toMatch(/^process\.on\('SIGTERM', \(\) => \{\n\s*exitOnSigterm\(\{\n[^]*\n\s*\}\)$/)
    expect(handler).toContain("flushSessions: () => sessionDurability.flushOnExit('SIGTERM')")
    expect(handler).toContain('flushIndexingGaps: () => flushIndexingGaps()')
    expect(handler).toContain('exit: (code) => app.exit(code)')
    expect(src).toMatch(/^import \{ exitOnSigterm, onHardExit \} from '\.\/hard-exit'$/m)
  })
})
