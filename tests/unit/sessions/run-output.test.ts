/**
 * beta.34 S2.3 (planning #307 phase 3, plan section 2.6): the output pipeline
 * reads the run. emitRunOutput sends a run's chunk to the run's own window
 * under its session's id, only while the run is its record's run, and is
 * otherwise emitSessionOutput step for step (the same count, feeds and send,
 * in the same order). What each tab kind's site sends through it is in
 * tests/unit/main/session-output-by-kind.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { emitRunOutput, emitSessionOutput, setSessionOutputWatchdog, type SessionOutputWindow } from '../../../src/main/session-output'
import { setPtyIntegrityMonitor } from '../../../src/main/services/pty-integrity-monitor'
import { ptyDataChannel } from '../../../src/shared/ipc-channels'
import * as dir from '../../../src/main/sessions/session-directory'

type Call = [string, ...unknown[]]
let calls: Call[] = []
let n = 0

function windowOf(destroyed = false): SessionOutputWindow {
  return { isDestroyed: () => destroyed, webContents: { send: (channel: string, data: unknown) => { calls.push(['send', channel, data]) } } }
}
const screen = { feed: (sessionId: string, data: string) => { calls.push(['screen', sessionId, data]) } }
const adopt = (id: string, window: SessionOutputWindow) => dir.adoptRun(id, { ptyProcess: { pid: ++n } as never, window: window as never, agent: null, appStartedCli: false })

beforeEach(() => {
  calls = []
  setPtyIntegrityMonitor({ recordPtyData: (sessionId: string, bytes: number) => { calls.push(['count', sessionId, bytes]) } } as never)
  setSessionOutputWatchdog((sessionId, data) => { calls.push(['watchdog', sessionId, data]) })
})
afterEach(() => {
  setPtyIntegrityMonitor(null as never)
  setSessionOutputWatchdog(null)
})

describe('emitRunOutput', () => {
  it('a current run: the same calls, in the same order, as emitSessionOutput with its window and id', () => {
    const id = `run-out-${++n}`
    const window = windowOf()
    const run = adopt(id, window)
    const route = { prepare: (raw: string) => raw.toUpperCase(), screen }
    expect(emitRunOutput(run, 'abc', route)).toBe('ABC')
    const viaRun = calls
    calls = []
    expect(emitSessionOutput(window, id, 'abc', route)).toBe('ABC')
    expect(viaRun).toEqual(calls)
    expect(viaRun.at(-1)).toEqual(['send', ptyDataChannel(id), 'ABC'])
    dir.dropRun(id, 'ended')
  })

  it('a run replaced, killed, dropped after a write error or not adopted yet sends nothing and calls nothing', () => {
    const id = `run-out-${++n}`
    const window = windowOf()
    const old = adopt(id, window)
    const prepare = (raw: string) => { calls.push(['prepare', raw]); return raw }
    adopt(id, window)
    expect(emitRunOutput(old, 'late', { prepare, screen }), 'replaced').toBeNull()
    for (const phase of ['ending', 'detached', 'ended'] as const) {
      const run = adopt(id, window)
      dir.dropRun(id, phase)
      expect(emitRunOutput(run, 'late', { prepare, screen }), phase).toBeNull()
    }
    expect(emitRunOutput(null, 'early', { prepare, screen }), 'not adopted yet').toBeNull()
    expect(calls).toEqual([])
  })

  it('the run\'s own window: a destroyed one gets nothing, and a run sends to its window, not the newest spawn\'s', () => {
    const id = `run-out-${++n}`
    const gone = adopt(id, windowOf(true))
    expect(emitRunOutput(gone, 'x', { screen })).toBeNull()
    expect(calls).toEqual([])
    const sentTo: string[] = []
    const named = (name: string): SessionOutputWindow => ({ isDestroyed: () => false, webContents: { send: () => { sentTo.push(name) } } })
    const run = adopt(id, named('first'))
    expect(emitRunOutput(run, 'y')).toBe('y')
    adopt(id, named('second'))
    expect(emitRunOutput(dir.currentRun(id), 'z')).toBe('z')
    expect(sentTo).toEqual(['first', 'second'])
    dir.dropRun(id, 'ended')
  })

  // emitRunOutput writes isCurrent's rule out (session-output.ts may only import the directory's types). Mutation to
  // prove this can fail: widen isCurrent alone, for one of the states below.
  it('sends exactly when the directory calls the run current, in every state a run can be in', () => {
    const id = `run-out-${++n}`
    const window = windowOf()
    const states: Array<[string, () => dir.Run | null]> = [
      ['not adopted yet', () => null],
      ['adopted', () => adopt(id, window)],
      ['replaced in place', () => { const old = adopt(id, window); adopt(id, window); return old }],
      ...(['ending', 'detached', 'ended'] as const).map((phase): [string, () => dir.Run | null] => [`dropped, ${phase}`, () => { const run = adopt(id, window); dir.dropRun(id, phase); return run }]),
      ['of a record that went, its id open again', () => { const old = adopt(id, window); dir.dropRun(id, 'ended'); adopt(id, window); return old }],
    ]
    const current: string[] = []
    for (const [state, make] of states) {
      const run = make()
      if (dir.isCurrent(run)) current.push(state)
      expect(emitRunOutput(run, 'x', { screen }) !== null, state).toBe(dir.isCurrent(run))
      dir.dropRun(id, 'ended')
    }
    expect(current, 'the states the directory calls current').toEqual(['adopted'])
  })
})
