// Ending a process a test started never ends another process that has its pid
// by then (tests/helpers/started-processes.ts), and no test in the vitest suite
// ends a process by a bare pid. Pure: no process is started or ended; every
// process here is a stand-in object, and the stop script runs in a sandbox.
//
// The case it guards: installer-nsis-behaviour.test.ts ended each pid it had
// started if the pid still answered. The probes end most of those processes
// themselves, Windows gives the freed pids to new processes within seconds
// (diag run 45140445533: 3 to 21 s, to node.exe, conhost.exe, powershell.exe),
// and an ended vitest worker is "Worker exited unexpectedly" (Windows part 2,
// runs 45046712982 and 45123495761).
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  askToStop, endIfImage, endSpawned, groupAnswers, imageOf, parseTasklistImage, pidAnswers, pidIn, runs, runsImage, stopWhen, wholeText, writtenPid,
  type EndDeps, type ProgramRun, type RunProgram, type SpawnedProcess,
} from '../../helpers/started-processes'

/** A spawned process as a ChildProcess shows it; `kill` ends it at once. */
function spawned(running: boolean, pid = 4242): SpawnedProcess & { kills: number } {
  const p = {
    pid,
    exitCode: running ? null : 0,
    signalCode: null as NodeJS.Signals | null,
    kills: 0,
    kill() {
      p.kills++
      if (p.exitCode !== null || p.signalCode !== null) return false
      p.signalCode = 'SIGTERM'
      return true
    },
  }
  return p
}

/** The system as these cases see it: which pid runs which image, every pid ended by number, every stop file made. */
function system(table: Record<number, string>) {
  const ended: number[] = []
  const touched: string[] = []
  const deps: Partial<EndDeps> = {
    pidAnswers: (pid) => pid in table,
    imageOf: (pid) => table[pid],
    killPid: (pid) => {
      ended.push(pid)
      delete table[pid]
    },
    touch: (file) => touched.push(file),
    pause: async () => {},
  }
  return { ended, touched, deps, table }
}

describe('the process number a program wrote to a file', () => {
  let folder = ''
  beforeAll(() => { folder = mkdtempSync(join(tmpdir(), 'written-pid-')) })
  afterAll(() => { rmSync(folder, { recursive: true, force: true }) })
  const later = () => new Promise<void>((r) => setTimeout(r, 150))

  it('is taken only with the line end after it', () => {
    expect(pidIn('1234\n')).toBe(1234)
    expect(pidIn('1234\r\n')).toBe(1234)
    for (const text of ['', '1', '1234', '1234\r', '0\n', '-1\n', ' 12\n', '12 \n', '12\n13\n', 'x\n']) expect(pidIn(text), JSON.stringify(text)).toBeUndefined()
  })

  it('is waited for from a slow writer: the file there and empty, then half a number, then all of it', async () => {
    const file = join(folder, 'slow.pid')
    writeFileSync(file, '')
    let got: number | undefined
    const read = writtenPid(file).then((pid) => { got = pid })
    await later()
    writeFileSync(file, '43')
    await later()
    expect(got, 'nothing is taken before the line end').toBeUndefined()
    writeFileSync(file, '4321\n')
    await read
    expect(got).toBe(4321)
  })

  it('throws when the time is over, saying what the file held', async () => {
    const file = join(folder, 'half.pid')
    writeFileSync(file, '43')
    await expect(writtenPid(file, { ms: 100 })).rejects.toThrow('after 100 ms: the file holds "43"')
    await expect(writtenPid(join(folder, 'none.pid'), { ms: 100 })).rejects.toThrow('the file is not there')
  })

  it('does not wait for a writer that has ended, and takes what it wrote before it ended', async () => {
    const file = join(folder, 'ended.pid')
    writeFileSync(file, '')
    await expect(writtenPid(file, { ms: 60_000, ended: () => true })).rejects.toThrow('its writer has ended: the file holds ""')
    writeFileSync(file, '77\n')
    await expect(writtenPid(file, { ended: () => true })).resolves.toBe(77)
  })

  it('the text of any file is waited for in the same way: not there, empty, half, then all of it', async () => {
    const file = join(folder, 'slow.json')
    let got: string | null | undefined
    const read = wholeText(file, 10_000).then((text) => { got = text })
    await later()
    writeFileSync(file, '')
    await later()
    writeFileSync(file, '{"a":')
    await later()
    expect(got, 'nothing is taken before the line end').toBeUndefined()
    writeFileSync(file, '{"a":1}\n')
    await read
    expect(got).toBe('{"a":1}\n')
  })

  it('the text of any file is null for a file that never comes, and throws for one that is never written to its end', async () => {
    await expect(wholeText(join(folder, 'none.json'), 100)).resolves.toBeNull()
    const file = join(folder, 'half.json')
    writeFileSync(file, '{"a":')
    await expect(wholeText(file, 100)).rejects.toThrow('was not written to its end after 100 ms: it holds "{\\"a\\":"')
  })

  it('a file that is there and cannot be read is an error, not a file that never came', async () => {
    await expect(wholeText(folder, 100)).rejects.toThrow(/EISDIR|EPERM|EACCES/)
  })
})

describe('asking whether a process number answers (process.kill is stubbed: nothing is ever signalled)', () => {
  it('asks nothing for a number that names no one process: it throws, and never answers "there"', () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true)
    try {
      for (const pid of [0, -1, -4242, 1.5, Number.NaN, 2 ** 32 + 5]) expect(() => pidAnswers(pid), String(pid)).toThrow('no process has the number')
      for (const leader of [1, 0, -4242, Number.NaN]) expect(() => groupAnswers(leader), String(leader)).toThrow('no process group')
      expect(kill).not.toHaveBeenCalled()
      expect(pidAnswers(4242)).toBe(true)
      expect(groupAnswers(4242)).toBe(true)
      expect(kill.mock.calls).toEqual([[4242, 0], [-4242, 0]])
    } finally {
      kill.mockRestore()
    }
  })
})

describe('a process the test spawned', () => {
  it('is ended through its own handle while it runs', async () => {
    const p = spawned(true)
    const { ended, deps } = system({ 4242: 'ccc-probe-helper.exe' })
    expect(await endSpawned(p, 5000, deps)).toBe(true)
    expect(p.kills).toBe(1)
    expect(p.signalCode).toBe('SIGTERM')
    expect(ended, 'no pid is ended by number').toEqual([])
  })

  it('once Node has seen it exit, nothing is sent, and it does not run, whatever has its pid now', async () => {
    const p = spawned(false)
    // Its old pid answers for a vitest worker now.
    const { ended, deps } = system({ 4242: 'node.exe' })
    expect(await endSpawned(p, 5000, deps)).toBe(true)
    expect(p.kills).toBe(0)
    expect(ended).toEqual([])
    expect(runs(p, deps)).toBe(false)
  })

  it('runs while Node has not seen it exit and its pid answers (Node holds its handle, so the pid is its own)', () => {
    const { deps } = system({ 4242: 'ccc-probe-helper.exe' })
    expect(runs(spawned(true), deps)).toBe(true)
  })

  it('does not run once its pid stops answering, before Node has seen the exit', () => {
    const { deps } = system({})
    expect(runs(spawned(true), deps)).toBe(false)
  })

  it('with no pid never started, so it does not run', () => {
    const p = { exitCode: null, signalCode: null, kill: () => false }
    expect(runs(p, system({ 4242: 'node.exe' }).deps)).toBe(false)
  })

  it('a kill that throws (it had just exited) is not an error', async () => {
    const p = { pid: 4242, exitCode: null as number | null, signalCode: null, kill: () => { p.exitCode = 1; throw new Error('ESRCH') } }
    expect(await endSpawned(p, 5000, system({}).deps)).toBe(true)
  })
})

describe('a process the test wrote and knows only by a pid read from a file', () => {
  const child = { pid: 4242, stopFile: 'C:\\work\\child-3.stop', image: 'OpenConsole.exe' }

  it('is asked to stop through its stop file, and nothing is ended by number', async () => {
    const s = system({ 4242: 'OpenConsole.exe' })
    // It ends itself once the file is there.
    const deps = { ...s.deps, touch: (f: string) => { s.touched.push(f); delete s.table[4242] } }
    expect(await askToStop(child, 5000, deps)).toBe(true)
    expect(s.touched).toEqual(['C:\\work\\child-3.stop'])
    expect(s.ended).toEqual([])
  })

  it('has gone once its pid runs another program, and that program is left alone', async () => {
    const s = system({ 4242: 'node.exe' })
    expect(await askToStop(child, 5000, s.deps)).toBe(true)
    expect(s.ended).toEqual([])
    expect(s.table[4242]).toBe('node.exe')
  })

  it('says so when it is still running when the wait ends', async () => {
    const s = system({ 4242: 'openconsole.exe' })
    expect(await askToStop(child, 30, { ...s.deps, pause: (ms) => new Promise((r) => setTimeout(r, ms / 10)) })).toBe(false)
    expect(s.ended).toEqual([])
  })

  it('a stop file that cannot be made (its folder is gone) is not an error, and nothing is ended by number', async () => {
    const s = system({ 4242: 'node.exe' })
    const deps = { ...s.deps, touch: () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) } }
    expect(await askToStop(child, 5000, deps)).toBe(true)
    expect(s.ended).toEqual([])
  })

  it('runs only while its pid runs its program, in any case', () => {
    expect(runsImage(4242, 'OpenConsole.exe', system({ 4242: 'OPENCONSOLE.EXE' }).deps)).toBe(true)
    expect(runsImage(4242, 'OpenConsole.exe', system({ 4242: 'node.exe' }).deps)).toBe(false)
    expect(runsImage(4242, 'OpenConsole.exe', system({}).deps)).toBe(false)
  })
})

describe('the stop script a program the test writes runs', () => {
  /** Runs stopWhen(i)'s line with `argv` and the files that exist, through one tick of its timer. */
  function tick(i: number, argv: string[], files: string[]) {
    let exitCode: number | undefined
    let timer: (() => void) | undefined
    runInNewContext(stopWhen(i), {
      process: { argv, exit: (c: number) => { exitCode = c } },
      require: (m: string) => {
        if (m !== 'fs') throw new Error(`no ${m}`)
        return { existsSync: (f: string) => files.includes(f) }
      },
      setInterval: (fn: () => void) => { timer = fn },
    })
    timer?.()
    return exitCode
  }

  it('exits once the file its argument names exists, and not before', () => {
    expect(tick(1, ['node', 'C:\\work\\a.stop'], [])).toBeUndefined()
    expect(tick(1, ['node', 'C:\\work\\a.stop'], ['C:\\work\\a.stop'])).toBe(0)
    expect(tick(3, ['node', 'x', 'y', 'C:\\work\\b.stop'], ['C:\\work\\b.stop'])).toBe(0)
    expect(tick(3, ['node', 'C:\\work\\b.stop', 'y', 'z'], ['C:\\work\\b.stop'])).toBeUndefined()
  })

  it('refuses an argument that is not one', () => {
    expect(() => stopWhen(0)).toThrow()
    expect(() => stopWhen(1.5)).toThrow()
  })
})

describe('a process the test did not write and knows only by number', () => {
  it('is ended while its pid runs that program', async () => {
    const s = system({ 4242: 'PING.EXE' })
    expect(await endIfImage(4242, 'ping.exe', 5000, s.deps)).toBe(true)
    expect(s.ended).toEqual([4242])
  })

  it('is left alone once its pid runs another program (a vitest worker, say), or none', async () => {
    const s = system({ 4242: 'node.exe' })
    expect(await endIfImage(4242, 'PING.EXE', 5000, s.deps)).toBe(false)
    expect(await endIfImage(4343, 'PING.EXE', 5000, s.deps)).toBe(false)
    expect(s.ended).toEqual([])
  })

  it('is never node.exe: a vitest worker is one too', async () => {
    const s = system({ 4242: 'node.exe' })
    await expect(endIfImage(4242, 'node.exe', 5000, s.deps)).rejects.toThrow(/stop file/)
    await expect(endIfImage(4242, 'NODE', 5000, s.deps)).rejects.toThrow(/stop file/)
    expect(s.ended).toEqual([])
  })
})

describe('reading the image name tasklist gives', () => {
  it('takes the image of the line for that pid', () => {
    expect(parseTasklistImage('"PING.EXE","4242","Console","1","4,512 K"\r\n', 4242)).toBe('PING.EXE')
  })

  it('has none when tasklist found no such process, or printed another pid', () => {
    expect(parseTasklistImage('INFO: No tasks are running which match the specified criteria.\r\n', 4242)).toBeUndefined()
    expect(parseTasklistImage('"PING.EXE","42420","Console","1","4,512 K"\r\n', 4242)).toBeUndefined()
    expect(parseTasklistImage('', 4242)).toBeUndefined()
  })
})

// Over a non-interactive sign-in (SSH to the VM, a scheduled task) tasklist
// answers "Access denied" (build/installer.nsh), and these files run on the VM
// over SSH. A read that fails must never be taken for "no such process".
describe('reading the image of a pid', () => {
  /** Answers each program by its file name; records what ran. */
  function programs(answers: Record<string, ProgramRun>) {
    const ran: string[] = []
    const run: RunProgram = (file) => {
      const name = file.split(/[\\/]/).pop()!.toLowerCase()
      ran.push(name)
      const a = answers[name]
      if (!a) throw new Error(`unexpected program ${name}`)
      return a
    }
    return { run, ran }
  }
  const denied: ProgramRun = { status: 1, stdout: '' }

  it('on Windows reads tasklist, and asks nothing else when tasklist answers', () => {
    const p = programs({ 'tasklist.exe': { status: 0, stdout: '"PING.EXE","4242","Console","1","4,512 K"\r\n' } })
    expect(imageOf(4242, p.run, 'win32')).toBe('PING.EXE')
    const q = programs({ 'tasklist.exe': { status: 0, stdout: 'INFO: No tasks are running which match the specified criteria.\r\n' } })
    expect(imageOf(4242, q.run, 'win32')).toBeUndefined()
    expect([...p.ran, ...q.ran]).toEqual(['tasklist.exe', 'tasklist.exe'])
  })

  it('reads through Get-Process when tasklist is denied or cannot start', () => {
    const p = programs({ 'tasklist.exe': denied, 'powershell.exe': { status: 0, stdout: 'image:PING.exe\r\n' } })
    expect(imageOf(4242, p.run, 'win32')).toBe('PING.exe')
    expect(p.ran).toEqual(['tasklist.exe', 'powershell.exe'])
    const q = programs({ 'tasklist.exe': { status: null, error: new Error('spawn ENOENT') }, 'powershell.exe': { status: 0, stdout: 'image:\r\n' } })
    expect(imageOf(4242, q.run, 'win32')).toBeUndefined()
  })

  it('throws when neither can read, so a failed read is never "gone"', () => {
    const p = programs({ 'tasklist.exe': denied, 'powershell.exe': { status: 1, stdout: '' } })
    expect(() => imageOf(4242, p.run, 'win32')).toThrow(/could not read the image of pid 4242/)
    const q = programs({ 'tasklist.exe': denied, 'powershell.exe': { status: 0, stdout: 'WARNING: something else\r\n' } })
    expect(() => imageOf(4242, q.run, 'win32')).toThrow(/printed no answer/)
  })

  it('elsewhere reads ps: a name, none when ps finds no such pid, and throws when ps cannot run', () => {
    expect(imageOf(4242, programs({ ps: { status: 0, stdout: '/bin/sleep\n' } }).run, 'linux')).toBe('sleep')
    expect(imageOf(4242, programs({ ps: { status: 1, stdout: '' } }).run, 'linux')).toBeUndefined()
    expect(() => imageOf(4242, programs({ ps: { status: null, error: new Error('spawn ENOENT') } }).run, 'linux')).toThrow(/could not read the image of pid 4242/)
  })

  it('a stop request whose read fails says so, and does not report the process gone', async () => {
    const s = system({ 4242: 'node.exe' })
    const deps: Partial<EndDeps> = { ...s.deps, imageOf: () => { throw new Error('could not read the image of pid 4242') } }
    await expect(askToStop({ pid: 4242, stopFile: 'C:/t/stop', image: 'node.exe' }, 5000, deps)).rejects.toThrow(/could not read/)
  })
})

// Every process a test ends goes through the helper: a bare process.kill(pid)
// (any signal but 0, which only asks whether the pid answers) can end whatever
// has that pid by then.
describe('no test in the vitest suite ends a process by a bare pid', () => {
  const ROOT = join(__dirname, '..', '..', '..')
  const FOLDERS = ['tests/unit', 'tests/wp1', 'tests/integration', 'tests/helpers']
  const ALLOWED = new Set(['tests/helpers/started-processes.ts'])
  const SELF = relative(ROOT, __filename).split(sep).join('/')

  /** The text of each argument of the call whose '(' is at `open`, split at its own top-level commas. */
  function argsAt(text: string, open: number): string[] {
    const args: string[] = []
    let depth = 0
    let start = open + 1
    for (let i = open; i < text.length; i++) {
      const c = text[i]
      if (c === '(' || c === '[' || c === '{') depth++
      else if (c === ')' || c === ']' || c === '}') {
        depth--
        if (depth === 0) {
          args.push(text.slice(start, i))
          return args.map((a) => a.trim()).filter((a) => a !== '')
        }
      } else if (c === ',' && depth === 1) {
        args.push(text.slice(start, i))
        start = i + 1
      }
    }
    return args
  }

  /** Every `process.kill(` call in `text` that is not `process.kill(x, 0)`, outside comment lines. */
  function bareKills(text: string): string[] {
    const found: string[] = []
    const lines = text.split('\n')
    for (const m of text.matchAll(/process\.kill\(/g)) {
      const line = text.slice(0, m.index).split('\n').length
      const src = lines[line - 1].trim()
      if (src.startsWith('//') || src.startsWith('*')) continue
      const args = argsAt(text, m.index + 'process.kill'.length)
      if (args.length >= 2 && args[1] === '0') continue
      found.push(`${line}: ${src}`)
    }
    return found
  }

  it('finds the bare kills it is looking for', () => {
    expect(bareKills('process.kill(pid)\nprocess.kill(pid, "SIGKILL")\nprocess.kill(Number(x), 0)\n// process.kill(pid)\nprocess.kill(a(b, c), 0)\nprocess.kill(a(b, 0))')).toEqual([
      '1: process.kill(pid)',
      '2: process.kill(pid, "SIGKILL")',
      '6: process.kill(a(b, 0))',
    ])
  })

  it('none outside the helper', () => {
    const offenders: string[] = []
    for (const folder of FOLDERS) {
      for (const entry of readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.(c|m)?[jt]sx?$/.test(entry.name)) continue
        const path = relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/')
        if (ALLOWED.has(path) || path === SELF) continue
        for (const k of bareKills(readFileSync(join(ROOT, path), 'utf-8'))) offenders.push(`${path}:${k}`)
      }
    }
    expect(offenders, 'end it through tests/helpers/started-processes.ts').toEqual([])
  })
})
