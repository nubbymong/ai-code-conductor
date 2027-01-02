// 2.1.3-beta.40, lane QSTALL40 (issue 808, round 3): whether node-pty's own exit call has run for a terminal (src/main/node-pty-exit-call.ts), and that the
// node-pty the app ships still keeps the code where it is read, in the order the will-quit hold counts on. Reads node-pty's files; nothing is started.
// The real terminals, on both console hosts, are in tests/unit/native/node-pty-exit-call.native.test.ts (CI only).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { exitCallRan } from '../../../src/main/node-pty-exit-call'

const PTY = resolve(__dirname, '../../../node_modules/node-pty')
const read = (f: string): string => readFileSync(resolve(PTY, f), 'utf8').replace(/\r\n/g, '\n')
/** The text from `from` to the next line that closes it at the same depth ("    };"). */
const body = (text: string, from: string): string => { const at = text.indexOf(from); expect(at, from).toBeGreaterThanOrEqual(0); return text.slice(at, text.indexOf('\n    };', at)) }

describe('exitCallRan', () => {
  it('false while node-pty has no code, true once it has one, 0 included', () => {
    expect(exitCallRan({ _agent: { exitCode: undefined } })).toBe(false)
    expect(exitCallRan({ _agent: { exitCode: 1 } })).toBe(true)
    expect(exitCallRan({ _agent: { exitCode: 0 } })).toBe(true)
  })

  it('reads an accessor of the agent\'s class, as node-pty\'s is', () => {
    class Agent { code: number | undefined; get exitCode(): number | undefined { return this.code } }
    const agent = new Agent()
    expect(exitCallRan({ _agent: agent })).toBe(false)
    agent.code = 3
    expect(exitCallRan({ _agent: agent })).toBe(true)
  })

  it('null when it cannot be told: no agent (macOS, Linux, a helper tab), an agent with no code of its own, nothing at all', () => {
    for (const proc of [{}, { _agent: {} }, { _agent: null }, { _agent: 'x' }, null, undefined]) expect(exitCallRan(proc)).toBeNull()
  })

  it('a helper tab that fell back to a terminal of the app\'s own: that terminal\'s', () => {
    expect(exitCallRan({ usualPty: { _agent: { exitCode: undefined } } })).toBe(false)
    expect(exitCallRan({ usualPty: { _agent: { exitCode: 1 } } })).toBe(true)
    expect(exitCallRan({ usualPty: undefined }), 'a helper tab that did not').toBeNull()
  })
})

describe('the node-pty the app ships (a new version that changes any of this is read again before it ships)', () => {
  const agent = read('lib/windowsPtyAgent.js')
  const terminal = read('lib/windowsTerminal.js')

  it('the exit call keeps the code, and that is the whole of it on the bundled console host: only Windows\' own host goes on to close the output', () => {
    expect(agent).toMatch(/_this\._\$onProcessExit\(c\)/)
    const call = body(agent, 'WindowsPtyAgent.prototype._$onProcessExit = function')
    expect(call.indexOf('this._exitCode = exitCode;')).toBeGreaterThan(0)
    expect(call.indexOf('this._exitCode = exitCode;')).toBeLessThan(call.indexOf('if (!this._useConptyDll) {'))
    expect(call.slice(0, call.indexOf('if (!this._useConptyDll) {'))).not.toMatch(/emit|fire|_flushDataAndCleanUp|destroy/)
    expect(body(agent, 'WindowsPtyAgent.prototype._flushDataAndCleanUp = function')).toContain('FLUSH_DATA_INTERVAL')
    expect(agent, 'the flush that puts the exit event up to a second after the call').toContain('var FLUSH_DATA_INTERVAL = 1000;')
  })

  it('the exit event is the output socket\'s close, with the code as it is then: undefined when the call has not run', () => {
    expect(terminal).toMatch(/_this\._socket\.on\('close', function \(\) \{\n\s+_this\.emit\('exit', _this\._agent\.exitCode\);/)
    expect(terminal).toMatch(/_this\._agent = new windowsPtyAgent_1\.WindowsPtyAgent\(/)
    expect(agent).toMatch(/defineProperty\(WindowsPtyAgent\.prototype, "exitCode", \{\n\s+get: function \(\) \{\n\s+return this\._exitCode;/)
  })

  it('the native side calls it once the process has ended, from a thread of its own, on both hosts', () => {
    const cc = read('src/win/conpty.cc')
    const setup = cc.slice(cc.indexOf('void SetupExitCallback('), cc.indexOf('Napi::Error errorWithCode('))
    const order = ['std::thread(', 'WaitForSingleObject(baton->hShell, INFINITE)', 'tsfn.BlockingCall(exit_event, callback)'].map((x) => setup.indexOf(x))
    expect(order.every((i) => i >= 0), String(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(cc.slice(cc.indexOf('static Napi::Value PtyConnect('), cc.indexOf('static Napi::Value PtyResize(')), 'no host is left out').toMatch(/\n  SetupExitCallback\(env, exitCallback, handle\);/)
  })

  it('on macOS and Linux the exit event is the exit call\'s own, after it: no code is read there, the event is enough', () => {
    const unix = read('lib/unixTerminal.js')
    const onexit = unix.slice(unix.indexOf('var onexit = function (code, signal) {'), unix.indexOf('// fork\n'))
    expect(onexit.match(/_this\.emit\('exit', code, signal\)/g)).toHaveLength(2)
    expect(unix.match(/emit\('exit'/g), 'emitted nowhere else').toHaveLength(2)
  })
})
