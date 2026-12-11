// beta.34 freeze tracking, item 1: every program start, a sync file call over
// its bound and a large JSON parse or stringify on the main thread is timed
// by one wrapper each, installed once over the module objects (stand-ins
// here: nothing is started, read or written), so the [jank] line and the
// freeze record can name it. A wrapped call answers exactly what the original
// answered, with the same `this` and arguments, its own properties kept
// (util.promisify's custom form, realpathSync.native), and an error it
// throws goes on to the caller. The clock is faked: a call "blocks" by moving it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { promisify } from 'node:util'

const logs = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { logs.push(m) }, logWarn: (m: string) => { logs.push(m) }, logError: (m: string) => { logs.push(m) },
}))

const ops = await import('../../../src/main/main-thread-ops')
const T = await import('../../../src/main/main-thread-timing')

let now = 1_000
beforeEach(() => {
  logs.length = 0
  now = 1_000
  ops._setMainThreadClockForTest(() => now)
})
afterEach(() => { ops._resetMainThreadOpsForTest() })

const named = (since: number) => ops.stallReport(since, now + 1).inFlight.map((o) => o.label)

describe('program starts', () => {
  function fakeChildProcess() {
    const calls: unknown[][] = []
    const execFile = function (this: unknown, ...args: unknown[]) { calls.push(['execFile', this, ...args]); now += 700; return { pid: 7 } }
    ;(execFile as unknown as Record<symbol, unknown>)[promisify.custom] = (...args: unknown[]) => { calls.push(['execFile.promise', ...args]); now += 900; return Promise.resolve({ stdout: 'v1', stderr: '' }) }
    const cp = {
      spawn: (...args: unknown[]) => { calls.push(['spawn', ...args]); now += 1_200; return { pid: 1 } },
      spawnSync: (...args: unknown[]) => { calls.push(['spawnSync', ...args]); now += 2_000; return { status: 0 } },
      exec: (...args: unknown[]) => { calls.push(['exec', ...args]); now += 600; return { pid: 2 } },
      execSync: (..._args: unknown[]) => { now += 800; throw Object.assign(new Error('exit 1'), { status: 1 }) },
      execFile,
      execFileSync: (...args: unknown[]) => { calls.push(['execFileSync', ...args]); now += 10; return 'out' },
      fork: (...args: unknown[]) => { calls.push(['fork', ...args]); now += 3; return { pid: 3 } },
    }
    return { cp, calls }
  }

  it('each start is timed and named by its program only; what it answers is unchanged', () => {
    const { cp, calls } = fakeChildProcess()
    T.installMainThreadTiming({ childProcess: cp })
    const since = now
    expect(cp.spawn('C:\\Users\\A\\bin\\git.exe', ['status', '--secret-arg'], { env: { TOKEN: 'x' } })).toEqual({ pid: 1 })
    expect(calls[0]).toEqual(['spawn', 'C:\\Users\\A\\bin\\git.exe', ['status', '--secret-arg'], { env: { TOKEN: 'x' } }])
    expect(named(since)).toContain('start of git.exe')
    expect(logs).toEqual(['[spawn] git.exe took 1200 ms to start'])
    expect(logs.join('\n')).not.toMatch(/secret-arg|TOKEN|Users/)
  })

  it('a run to the end (spawnSync) says it ran, and a throwing one ends its op and throws on', () => {
    const { cp } = fakeChildProcess()
    T.installMainThreadTiming({ childProcess: cp })
    const since = now
    expect(cp.spawnSync('/usr/bin/whoami', [])).toEqual({ status: 0 })
    expect(() => cp.execSync('powershell -NoProfile -Command "secret stuff"')).toThrow('exit 1')
    expect(named(since)).toEqual(['run of whoami'])
    expect(logs).toEqual(['[spawn] whoami ran 2000 ms on the main thread', '[spawn] powershell ran 800 ms on the main thread'])
    expect(logs.join('\n')).not.toContain('secret')
  })

  it('a shell command line is named by its first word only, quoted or not', () => {
    const { cp } = fakeChildProcess()
    T.installMainThreadTiming({ childProcess: cp })
    cp.exec('"C:\\Program Files\\Git\\bin\\git.exe" log --author=someone')
    expect(logs).toEqual(['[spawn] git.exe took 600 ms to start'])
    logs.length = 0
    cp.spawn('git log --author=someone', { shell: true })
    expect(logs).toEqual(['[spawn] git took 1200 ms to start'])
  })

  it('keeps this, the promisify form (timed too), and wraps once', async () => {
    const { cp, calls } = fakeChildProcess()
    T.installMainThreadTiming({ childProcess: cp })
    T.installMainThreadTiming({ childProcess: cp })
    const self = { me: 1 }
    cp.execFile.call(self, 'node.exe', ['--version'])
    expect(calls[0][1]).toBe(self)
    const r = await promisify(cp.execFile)('C:\\x\\claude.exe', ['--version'])
    expect(r).toEqual({ stdout: 'v1', stderr: '' })
    expect(logs).toEqual(['[spawn] node.exe took 700 ms to start', '[spawn] claude.exe took 900 ms to start'])
  })

  it('a start inside an app-timed start is timed once, by the outer one', () => {
    const { cp } = fakeChildProcess()
    T.installMainThreadTiming({ childProcess: cp })
    ops.timedStart('C:\\x\\claude.exe', () => cp.spawn('C:\\x\\claude.exe', []))
    expect(logs).toEqual(['[spawn] claude.exe took 1200 ms to start'])
  })
})

describe('sync file calls', () => {
  function fakeFs() {
    const realpathSync = Object.assign((p: string) => { now += 1; return p }, { native: (p: string) => `native:${p}` })
    return {
      readFileSync: (p: string, enc?: string) => { now += p.endsWith('big.json') ? 3_000 : 1; return `${p}|${enc}` },
      fsyncSync: (_fd: number) => { now += 900 },
      existsSync: (_p: string) => true,
      writeFileSync: (_p: string) => { now += 2; throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }) },
      realpathSync,
      createWriteStream: () => 'untouched',
    }
  }

  it('one over its bound is named by the call and the file\'s base name; a quick one is not kept', () => {
    const fs = fakeFs()
    T.installMainThreadTiming({ fs })
    const since = now
    expect(fs.readFileSync('C:\\Users\\A\\data\\big.json', 'utf8')).toBe('C:\\Users\\A\\data\\big.json|utf8')
    expect(fs.existsSync('C:\\x')).toBe(true)
    fs.fsyncSync(12)
    expect(ops.stallReport(since, now).slowest).toEqual({ label: 'fs.readFileSync of big.json', ms: 3_000, overlapMs: 3_000 })
    expect(ops.stallReport(since, now).inFlight.map((o) => o.label)).toEqual(['fs.readFileSync of big.json'])
    expect(logs).toEqual(['[fs] readFileSync of big.json held the main thread 3000 ms', '[fs] fsyncSync held the main thread 900 ms'])
    expect(logs.join('\n')).not.toContain('Users')
  })

  it('keeps own properties (realpathSync.native), passes errors on, and leaves other functions alone', () => {
    const fs = fakeFs()
    const stream = fs.createWriteStream
    T.installMainThreadTiming({ fs })
    expect(fs.realpathSync.native('a')).toBe('native:a')
    expect(fs.realpathSync('b')).toBe('b')
    expect(() => fs.writeFileSync('c')).toThrow('EBUSY')
    expect(fs.createWriteStream).toBe(stream)
  })
})

describe('JSON', () => {
  it('a large or slow parse and stringify are named by size; the answers are the same', () => {
    const real = { parse: JSON.parse, stringify: JSON.stringify }
    const json = {
      parse: (text: string, reviver?: (k: string, v: unknown) => unknown) => { now += text.length > 1_000_000 ? 1_500 : 0; return real.parse(text, reviver) },
      stringify: (v: unknown, replacer?: unknown, space?: number) => { now += 60; return real.stringify(v, replacer as never, space) },
    }
    T.installMainThreadTiming({ json: json as unknown as JSON })
    const since = now
    const big = real.stringify({ a: 'x'.repeat(1_200_000) })
    expect(json.parse(big).a).toHaveLength(1_200_000)
    expect(json.parse('{"n":1}', (k, v) => (k === 'n' ? 2 : v))).toEqual({ n: 2 })
    expect(json.stringify({ b: 1 }, null, 2)).toBe('{\n  "b": 1\n}')
    expect(ops.stallReport(since, now).slowest?.label).toBe('JSON.parse of 1172 KB')
    // The stringify held the thread 60 ms: over JSON_SLOW_MS, so it is kept.
    expect(ops.mainThreadOpSince(now - 61)).toBe('JSON.stringify of 0 KB')
  })
})

describe('the app\'s own atomic write', () => {
  it('is one main-thread operation, named by the file\'s base name', async () => {
    const { mkdtempSync, readFileSync, rmSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const { atomicWriteFileSync } = await import('../../../src/main/atomic-write')
    const dir = mkdtempSync(join(tmpdir(), 'frz-aw-'))
    try {
      // Each clock read moves it on: the write takes some time.
      ops._setMainThreadClockForTest(() => (now += 10))
      const since = now
      atomicWriteFileSync(join(dir, 'state.json'), '{"a":1}')
      expect(readFileSync(join(dir, 'state.json'), 'utf8')).toBe('{"a":1}')
      expect(ops.mainThreadOpSince(since)).toBe('write of state.json')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
