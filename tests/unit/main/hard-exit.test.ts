/**
 * What the app.exit paths that skip the quit teardown run first
 * (src/main/hard-exit.ts, plan 2.1.3-beta.8 section C2). app.exit skips
 * before-quit, so the quit teardown does not run on an update install or on
 * SIGTERM: the GitHub sync's timers are stopped (2.1.3-beta.40, CLIC40: a
 * sync timer fired into the window the update exit was destroying) and the
 * vision browser the app started is ended here instead, and the SIGTERM
 * handler flushes the sessions, flushes the indexing gaps, stops the sync,
 * ends the browser, deletes the fetch pictures still waiting (2.1.3-beta.32,
 * #554: the fetch tool's connection ends with the app) and exits, in that
 * order. Nothing here starts a program: the sync's stop, the browser's end
 * and the pictures' removal are fake steps.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const steps = vi.hoisted(() => ({ order: [] as string[], endThrows: false, picturesThrow: false, logThrows: false, syncThrows: false }))
const log = vi.hoisted(() => ({ error: [] as unknown[][] }))

vi.mock('../../../src/main/github/sync-lifecycle', () => ({
  stopGitHubSync: vi.fn(() => {
    steps.order.push('stop the GitHub sync')
    if (steps.syncThrows) throw new Error('the stop failed')
  }),
}))
vi.mock('../../../src/main/vision-manager', () => ({
  killSpawnedBrowser: vi.fn(() => {
    steps.order.push('end the vision browser')
    if (steps.endThrows) throw new Error('the end failed')
  }),
}))
vi.mock('../../../src/main/pictures-sweep', () => ({
  removePendingFetchPictures: vi.fn(() => {
    steps.order.push('remove the fetch pictures')
    if (steps.picturesThrow) throw new Error('the removal failed')
    return 0
  }),
}))
vi.mock('../../../src/main/debug-logger', () => ({
  logError: vi.fn((...args: unknown[]) => {
    log.error.push(args)
    if (steps.logThrows) throw new Error('the log failed')
  }),
}))

const { hardExitTeardown, exitOnSigterm } = await import('../../../src/main/hard-exit')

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
  steps.picturesThrow = false
  steps.logThrows = false
  steps.syncThrows = false
  log.error.length = 0
})

describe('hardExitTeardown', () => {
  it('stops the GitHub sync, ends the vision browser the app started, then deletes the fetch pictures still waiting', () => {
    hardExitTeardown()
    expect(steps.order).toEqual(['stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures'])
  })

  it('never throws, so it cannot stop the exit after it', () => {
    steps.endThrows = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures'])
  })

  // The removal is guarded on its own: a failure there never blocks the exit,
  // and the browser's end before it is not undone. Mutants: the call dropped
  // (the first test fails); the call unguarded (this one fails).
  it('a removal that throws never throws out of the teardown, and the browser was already ended', () => {
    steps.picturesThrow = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures'])
  })

  // The sync's stop is guarded on its own (CLIC40): one that throws never
  // skips the browser's end or the pictures' removal. Mutant: the call unguarded.
  it('a sync stop that throws never throws out of the teardown and skips neither of the other two', () => {
    steps.syncThrows = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures'])
  })

  it('both steps failing still never throws', () => {
    steps.endThrows = true
    steps.picturesThrow = true
    expect(() => hardExitTeardown()).not.toThrow()
    expect(steps.order).toEqual(['stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures'])
  })
})

describe('the SIGTERM exit', () => {
  it('flushes the sessions, flushes the indexing gaps, ends the browser, deletes the fetch pictures, then exits with 0, in that order', () => {
    exitOnSigterm(deps())
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures', 'exit 0'])
  })

  it('a step that throws skips none of the ones after it: the exit always comes', () => {
    exitOnSigterm(deps(['flush the sessions', 'flush the indexing gaps']))
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures', 'exit 0'])
    steps.order.length = 0
    steps.endThrows = true
    exitOnSigterm(deps())
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures', 'exit 0'])
  })

  it('a fetch-picture removal that throws still lets the exit come', () => {
    steps.picturesThrow = true
    expect(() => exitOnSigterm(deps())).not.toThrow()
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures', 'exit 0'])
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
    expect(steps.order).toEqual(['flush the sessions', 'flush the indexing gaps', 'stop the GitHub sync', 'end the vision browser', 'remove the fetch pictures', 'exit 0'])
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
    expect(src).toMatch(/^import \{ exitOnSigterm \} from '\.\/hard-exit'$/m)
  })
})
