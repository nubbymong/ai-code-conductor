// 2.1.3-beta.43 (#870): what is kept and said of a start that did not connect (pty-start-failure.ts). The library is
// stood in for by its own EventEmitter2 and its shape; a last case reads the installed library, so a new version that
// moves the reason is found here and read again. The real library on Windows:
// tests/unit/native/pty-start-failure.native.test.ts. Nothing is started.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { IPty } from 'node-pty'

const h = vi.hoisted(() => ({ warns: [] as string[] }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: (message: string) => { h.warns.push(message) }, logError: () => {} }))

const { carryStartFailure, ptyStartFailure, sayStartFailure, startFailureWords, watchPtyStart } = await import('../../../src/main/pty-start-failure')

const require = createRequire(import.meta.url)
const { EventEmitter2 } = require('node-pty/lib/eventEmitter2') as { EventEmitter2: new () => { event: (l: (e: unknown) => void) => unknown; fire: (e: unknown) => void } }

/** A terminal as node-pty's Windows one is made: its agent's error event, with WindowsTerminal as the first listener. */
function libraryTerminal() {
  const errors = new EventEmitter2()
  const agent = { _onError: errors, exitCode: undefined as number | undefined }
  const exits: Array<{ code: number | undefined; keptThen: boolean }> = []
  const proc = { _agent: agent } as unknown as IPty
  errors.event(() => { exits.push({ code: agent.exitCode, keptThen: ptyStartFailure(proc) !== null }) })
  return { proc, exits, fail: (error: unknown, code = -1) => { agent.exitCode = code; agent._onError.fire(error) } }
}

/** A clock that reads each given time in turn. */
const clock = (...times: number[]) => { let i = 0; return () => times[Math.min(i++, times.length - 1)] }

beforeEach(() => { h.warns = [] })

describe('watchPtyStart', () => {
  it('keeps the reason before the library tells of the exit, with how long the start and its spawn call took', () => {
    const t = libraryTerminal()
    const got = watchPtyStart({ start: 'agent', id: 'tab1', assistant: 'codex', bundled: true }, () => t.proc, clock(1_000, 1_040, 6_048))
    expect(got).toBe(t.proc)
    expect(ptyStartFailure(got)).toBeNull()
    t.fail(new Error('Timed out waiting for ConPTY output worker'))
    expect(t.exits).toEqual([{ code: -1, keptThen: true }])
    expect(ptyStartFailure(got)).toEqual({ endedMs: 5048, callMs: 40, code: -1, kind: 'output-worker-timeout', system: null, reason: 'Timed out waiting for ConPTY output worker' })
    expect(h.warns).toEqual(['[pty] A terminal did not start: start=agent id=tab1 assistant=codex conpty=bundled kind=output-worker-timeout system=- code=-1 call=40ms ended=5048ms'])
  })

  it.each([
    ['Conout worker exited before connecting (code 1)', 'output-worker-exited', null],
    ['Cannot create process, error code: 267', 'create-process', 267],
    ['InitializeProcThreadAttributeList failed, error code: 8', 'process-setup', 8],
    ['Cannot find conpty.dll at C:\\x\\conpty.dll, error code: 126', 'conpty-library', 126],
    ['Something the library says later', 'other', null],
  ] as const)('%s is a %s', (message, kind, system) => {
    const t = libraryTerminal()
    watchPtyStart({ start: 'shell' }, () => t.proc)
    t.fail(new Error(message), system ?? -1)
    expect(ptyStartFailure(t.proc)).toMatchObject({ kind, system, code: system ?? -1 })
    expect(h.warns[0]).toContain(`start=shell id=- assistant=- conpty=system kind=${kind}`)
    expect(h.warns[0]).not.toContain(message)
  })

  it('takes control and spoofing characters out of the words, and a last full stop', () => {
    const t = libraryTerminal()
    watchPtyStart({ start: 'shell' }, () => t.proc)
    t.fail(new Error('bad\u001b[2J\u202e thing.'))
    expect(ptyStartFailure(t.proc)?.reason).toBe('bad [2J  thing')
  })

  it('with no words from the library says none were given', () => {
    const t = libraryTerminal()
    watchPtyStart({ start: 'shell' }, () => t.proc, clock(0, 0, 120))
    t.fail(undefined)
    const failure = ptyStartFailure(t.proc)!
    expect(failure).toMatchObject({ kind: 'none', reason: null })
    expect(startFailureWords(failure)).toBe('After 0.1 s Windows ended the start and gave no reason. Restart the tab to try again.')
  })

  it('leaves a terminal with no Windows agent (macOS, Linux) as it is', () => {
    const plain = { pid: 1 } as unknown as IPty
    const noEvent = { _agent: { inSocket: null } } as unknown as IPty
    expect(watchPtyStart({ start: 'shell' }, () => plain)).toBe(plain)
    expect(watchPtyStart({ start: 'shell' }, () => noEvent)).toBe(noEvent)
    expect(plain).toEqual({ pid: 1 })
    expect(noEvent).toEqual({ _agent: { inSocket: null } })
  })

  it('a start that node-pty refuses at once throws as before', () => {
    expect(() => watchPtyStart({ start: 'shell' }, () => { throw new Error('File not found: x') })).toThrow('File not found: x')
    expect(h.warns).toEqual([])
  })

  it('a failure in keeping it never stops the library ending the terminal', () => {
    const t = libraryTerminal()
    watchPtyStart({ start: 'shell' }, () => t.proc)
    const bad = { toString: () => { throw new Error('x') } }
    const error = new Error('y')
    Object.defineProperty(error, 'message', { get: () => bad.toString() })
    t.fail(error)
    expect(t.exits).toHaveLength(1)
  })
})

describe('what a terminal says', () => {
  it('is written once, in red, only for a terminal that did not start', () => {
    const t = libraryTerminal()
    watchPtyStart({ start: 'shell' }, () => t.proc, clock(0, 0, 5_000))
    const written: string[] = []
    sayStartFailure(t.proc, (chunk) => written.push(chunk))
    expect(written).toEqual([])
    t.fail(new Error('Timed out waiting for ConPTY output worker'))
    sayStartFailure(t.proc, (chunk) => written.push(chunk))
    sayStartFailure(undefined, (chunk) => written.push(chunk))
    expect(written).toEqual(['\r\n\x1b[31mAfter 5.0 s the terminal did not start: Timed out waiting for ConPTY output worker. Restart the tab to try again.\x1b[0m\r\n'])
  })

  it("is carried to the terminal that stands in for it, and a started one's absence is carried too", () => {
    const t = libraryTerminal()
    watchPtyStart({ start: 'usual' }, () => t.proc)
    const holder = {}
    carryStartFailure(t.proc, holder)
    expect(ptyStartFailure(holder)).toBeNull()
    t.fail(new Error('Cannot create process, error code: 2'), 2)
    carryStartFailure(t.proc, holder)
    expect(ptyStartFailure(holder)).toBe(ptyStartFailure(t.proc))
  })
})

describe('the installed node-pty still tells the reason where it is read', () => {
  const lib = dirname(require.resolve('node-pty'))
  const agent = readFileSync(join(lib, 'windowsPtyAgent.js'), 'utf8')
  const terminal = readFileSync(join(lib, 'windowsTerminal.js'), 'utf8')

  it("the agent tells a start that did not connect to its _onError, from both places, and WindowsTerminal drops it", () => {
    expect(agent).toContain('this._onError = new eventEmitter2_1.EventEmitter2()')
    expect(agent).toContain('this._onError.fire(err);')
    expect(agent).toContain('this._onError.fire(error);')
    // Both are inside the connection's own two paths, and nothing else fires it.
    expect(agent.split('_onError.fire(')).toHaveLength(3)
    expect(terminal).toContain("_this.emit('exit', _this._agent.exitCode);")
  })
})
