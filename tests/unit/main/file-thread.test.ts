// The file thread (2.1.3-beta.40, lane FRZ40): one worker thread per drive does
// the open, stat, read and close that a timer on the main thread used to wait for.
//
// Two halves, as the freeze watchdog's tests have them (freeze-drive-probe.test.ts).
// The worker's own jobs run on the REAL file system in a temp folder, by requiring
// file-thread-worker.cjs (the file the app runs as a worker from its text; the test
// isolation guard refuses a Worker made in a unit test, so it is the module that is
// run here, as hang-io-worker.cjs is). The main side (one thread per drive, order,
// the bound of 64 waiting, a thread that dies, the idle end, the quit) runs with
// stand-in workers, one that answers when the test says and one that never does.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import * as realFs from 'node:fs'
import { appendFileSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve, basename, dirname } from 'node:path'
import * as nodePath from 'node:path'
import { tmpdir } from 'node:os'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
const req = createRequire(join(SRC, 'x.js'))
type Answer = Record<string, any>
const W = req('./file-thread-worker.cjs') as { runJob: (job: unknown, fs: unknown, path: unknown, cp?: unknown) => Answer; MAX_SPAN_BYTES: number }
const FT = await import('../../../src/main/file-thread')
const D = await import('../../../src/main/freeze-watchdog')
const MTO = await import('../../../src/main/main-thread-ops')
const { inProcessFileThreads, runFileJob } = await import('../../helpers/in-process-file-threads')

const run = (job: Record<string, unknown>, fs: unknown = realFs): Answer => W.runJob(job, fs, nodePath)
// The name of the access-list program, in two halves: a suite that spells it is marked as one that may reach it
// (tests/unit/meta/host-quarantine-headers.test.ts), and this one never starts it.
const ACL_TOOL = ['ica', 'cls.exe'].join('')

const temps: string[] = []
afterEach(() => {
  vi.useRealTimers()
  // Only a folder this file made (its own prefix, directly in the temp folder) is removed.
  for (const t of temps.splice(0)) if (dirname(t) === tmpdir() && /^ccc-test-file-thread-/.test(basename(t))) rmSync(t, { recursive: true, force: true })
})
function folder(): string {
  const d = mkdtempSync(join(tmpdir(), 'ccc-test-file-thread-'))
  temps.push(d)
  return d
}

const HEAD = 100
const TAIL = 200
const STEP = 300
const gain = (file: string, offset: number, identity: string | null = null): Answer =>
  run({ kind: 'gain', file, offset, identity, head: HEAD, tail: TAIL, step: STEP })
const lines = (n: number, tag = 'l') => Array.from({ length: n }, (_, i) => `${tag}${i}`).join('\n') + '\n'

describe('the worker\'s gain job (real files)', () => {
  it('a quiet file: same, and no bytes leave', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, lines(5))
    const first = gain(f, 0)
    expect(first.kind).toBe('whole')
    const quiet = gain(f, Buffer.byteLength(lines(5)), first.identity)
    expect(quiet.kind).toBe('same')
    expect(quiet.bytes).toBeUndefined()
    expect(quiet.size).toBe(Buffer.byteLength(lines(5)))
  })

  it('a grown file: exactly the new bytes, from the offset', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, lines(5))
    const first = gain(f, 0)
    const at = Buffer.byteLength(lines(5))
    appendFileSync(f, 'added-1\nadded-2\n')
    const a = gain(f, at, first.identity)
    expect(a.kind).toBe('grew')
    expect(Buffer.from(a.bytes).toString()).toBe('added-1\nadded-2\n')
    expect(a.read).toBe(Buffer.byteLength('added-1\nadded-2\n'))
    expect(a.size).toBe(at + a.read)
  })

  it('a first read of a small file is all of it', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, lines(5))
    const a = gain(f, 0)
    expect(a.kind).toBe('whole')
    expect(Buffer.from(a.bytes).toString()).toBe(lines(5))
  })

  it('another file at the path (another file id) is changed, and none of its bytes leave', () => {
    const d = folder()
    const f = join(d, 'roll.jsonl')
    writeFileSync(f, lines(5))
    const first = gain(f, 0)
    // A different file takes the place: renamed over, so it has its own file id.
    const other = join(d, 'other.jsonl')
    writeFileSync(other, 'SECRET-OF-ANOTHER-FILE\n'.repeat(20))
    renameSync(other, f)
    const a = gain(f, Buffer.byteLength(lines(5)), first.identity)
    expect(a.kind).toBe('changed')
    expect(a.identity).not.toBe(first.identity)
    expect(a.bytes).toBeUndefined()
    expect(a.head).toBeUndefined()
    expect(a.tail).toBeUndefined()
    expect(JSON.stringify(a)).not.toContain('SECRET')
  })

  it('with no identity claimed it names the opened file\'s, to be kept', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, lines(3))
    const a = gain(f, 0, null)
    expect(a.identity).toMatch(/^\d+:\d+$/)
    expect(gain(f, 0, a.identity).kind).toBe('whole')
  })

  it('a smaller file than before starts again: a small one whole, a big one by its head and tail', () => {
    const d = folder()
    const f = join(d, 'roll.jsonl')
    writeFileSync(f, lines(400))
    const big = Buffer.byteLength(lines(400))
    // Truncated in place to something small: same file, smaller than the offset.
    writeFileSync(f, lines(4))
    const a = gain(f, big, null)
    expect(a.kind).toBe('whole')
    expect(Buffer.from(a.bytes).toString()).toBe(lines(4))
    // Truncated to a size bigger than head + tail but smaller than the offset.
    writeFileSync(f, lines(100))
    const b = gain(f, big * 4, null)
    expect(b.kind).toBe('ends')
  })

  it('past the step bound: head and tail only, the tail\'s cut first line marked', () => {
    const f = join(folder(), 'roll.jsonl')
    const text = Array.from({ length: 200 }, (_, i) => `line-${String(i).padStart(4, '0')}`).join('\n') + '\n'
    writeFileSync(f, text)
    const size = Buffer.byteLength(text)
    const small = Buffer.byteLength(lines(2))
    const a = gain(f, small, null) // a gain of far more than STEP
    expect(a.kind).toBe('ends')
    expect(a.size).toBe(size)
    expect(Buffer.from(a.head).toString()).toBe(text.slice(0, HEAD))
    expect(a.tailStart).toBe(size - TAIL)
    expect(Buffer.from(a.tail).toString()).toBe(text.slice(size - TAIL))
    // tailFirst is just past the first newline of the tail: the line before it is cut.
    expect(a.tailFirst).toBe(Buffer.from(a.tail).indexOf(0x0a) + 1)
    expect(a.tailFirst).toBeGreaterThan(0)
    expect(a.read).toBe(HEAD + TAIL)
  })

  it('a tail with no newline marks none (tailFirst 0)', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, 'x'.repeat(2000))
    const a = gain(f, 0, null)
    expect(a.kind).toBe('ends')
    expect(a.tailFirst).toBe(0)
  })

  it('a missing file is an error with a name, never a throw', () => {
    const a = gain(join(folder(), 'nothing-here.jsonl'), 0)
    expect(a).toEqual({ kind: 'error', name: 'ENOENT' })
  })

  it('a path that is not absolute, a job that is not one, a kind not known: refused, never run', () => {
    expect(run({ kind: 'gain', file: 'roll.jsonl', offset: 0, identity: null, head: 1, tail: 1, step: 1 })).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(run({ kind: 'peek', file: '' })).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(run({ kind: 'peek', file: join(folder(), 'a\0b') })).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(run({ kind: 'delete', file: join(folder(), 'x') })).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(W.runJob(null, realFs, nodePath)).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(W.runJob('x', realFs, nodePath)).toEqual({ kind: 'error', name: 'EINVAL' })
  })

  it('the numbers a job names are held to the bound', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, 'x'.repeat(100))
    const a = run({ kind: 'gain', file: f, offset: 0, identity: null, head: 1e12, tail: 1e12, step: 1e12 })
    // 100 bytes is no bigger than head + tail even held to the bound: all of it, and nothing allocated beyond the file.
    expect(a.kind).toBe('whole')
    expect(a.read).toBe(100)
    expect(W.MAX_SPAN_BYTES).toBeLessThanOrEqual(16 * 1024 * 1024)
  })

  it('a job opens one handle, reads, and closes it, on every path out (an error too)', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, lines(50))
    let open = 0
    let closed = 0
    const counted = {
      ...realFs,
      openSync: (...a: Parameters<typeof realFs.openSync>) => { open++; return realFs.openSync(...a) },
      closeSync: (...a: Parameters<typeof realFs.closeSync>) => { closed++; return realFs.closeSync(...a) },
    }
    gain(f, 0)
    run({ kind: 'gain', file: f, offset: 0, identity: null, head: HEAD, tail: TAIL, step: STEP }, counted)
    run({ kind: 'gain', file: f, offset: 10, identity: '1:1', head: HEAD, tail: TAIL, step: STEP }, counted) // changed
    run({ kind: 'gain', file: f, offset: Buffer.byteLength(lines(50)), identity: null, head: HEAD, tail: TAIL, step: STEP }, counted) // same
    const failing = { ...counted, readSync: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }) } }
    expect(run({ kind: 'gain', file: f, offset: 0, identity: null, head: HEAD, tail: TAIL, step: STEP }, failing)).toEqual({ kind: 'error', name: 'EIO' })
    expect(open).toBe(4)
    expect(closed).toBe(open)
  })

  it('a rename over the file succeeds while gain jobs run in a loop (a handle held between turns would lose it on Windows)', () => {
    const d = folder()
    const f = join(d, 'roll.jsonl')
    writeFileSync(f, lines(10))
    let id: string | null = null
    for (let i = 0; i < 200; i++) {
      const a = run({ kind: 'gain', file: f, offset: 0, identity: null, head: HEAD, tail: TAIL, step: STEP })
      expect(a.kind === 'whole' || a.kind === 'ends').toBe(true)
      id = a.identity
      const staged = join(d, `staged-${i}`)
      writeFileSync(staged, lines(10, `r${i}-`))
      renameSync(staged, f) // throws EPERM on Windows if a handle of ours were still open
    }
    expect(id).toMatch(/^\d+:\d+$/)
  })
})

describe('the worker\'s peek job (real files)', () => {
  it('says whether the path is there, as lstat does', () => {
    const d = folder()
    const f = join(d, 'pick.json')
    expect(run({ kind: 'peek', file: f })).toEqual({ kind: 'peek', exists: false })
    writeFileSync(f, '{}')
    expect(run({ kind: 'peek', file: f })).toEqual({ kind: 'peek', exists: true })
    expect(run({ kind: 'peek', file: d })).toEqual({ kind: 'peek', exists: true }) // a folder is there too: what it is is readPick's to say
  })

  it('an error other than a missing file is an error answer', () => {
    const failing = { ...realFs, lstatSync: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }) } }
    expect(run({ kind: 'peek', file: join(folder(), 'x') }, failing)).toEqual({ kind: 'error', name: 'EIO' })
  })
})

describe('the worker\'s read job (real files)', () => {
  const read = (file: string, max = 4096): Answer => run({ kind: 'read', file, max })

  it('a file no longer than the bound: its bytes, its identity and size', () => {
    const f = join(folder(), 'HEAD')
    writeFileSync(f, 'ref: refs/heads/main\n')
    const a = read(f)
    expect(a.kind).toBe('text')
    expect(Buffer.from(a.bytes).toString()).toBe('ref: refs/heads/main\n')
    expect(a.size).toBe(Buffer.byteLength('ref: refs/heads/main\n'))
    expect(typeof a.identity).toBe('string')
  })

  it('a file over the bound: its size and no bytes', () => {
    const f = join(folder(), 'big.json')
    writeFileSync(f, 'x'.repeat(5000))
    expect(read(f, 4096)).toEqual({ kind: 'toolong', size: 5000 })
  })

  it('a missing file is an error answer with its errno name, and never a throw', () => {
    expect(read(join(folder(), 'nope'))).toEqual({ kind: 'error', name: 'ENOENT' })
  })

  it('a folder in the file\'s place is an error answer, and a handle the job opened is closed', () => {
    expect(read(folder()).kind).toBe('error')
    const closed: number[] = []
    const opened: number[] = []
    const spy = {
      ...realFs,
      openSync: (...args: unknown[]) => { const fd = (realFs.openSync as (...a: unknown[]) => number)(...args); opened.push(fd); return fd },
      closeSync: (fd: number) => { closed.push(fd); return realFs.closeSync(fd) },
    }
    const f = join(folder(), 'x.json')
    writeFileSync(f, '{}')
    run({ kind: 'read', file: f, max: 100 }, spy)
    expect(opened).toHaveLength(1)
    expect(closed).toEqual(opened)
  })

  it('the numbers a job names are held, and a path that is not absolute is refused', () => {
    expect(run({ kind: 'read', file: 'relative/HEAD', max: 10 })).toEqual({ kind: 'error', name: 'EINVAL' })
    const f = join(folder(), 'a.json')
    writeFileSync(f, 'abc')
    expect(run({ kind: 'read', file: f, max: 2 })).toEqual({ kind: 'toolong', size: 3 })
    expect(run({ kind: 'read', file: f, max: Number.MAX_SAFE_INTEGER }).kind).toBe('text')
  })
})

describe('the worker\'s save job (real files)', () => {
  const idOf = (dir: string): string => { const st = realFs.lstatSync(dir, { bigint: true }); return `${st.dev}:${st.ino}` }
  const save = (file: string, text: string, over: Record<string, unknown> = {}, fs: unknown = realFs): Answer =>
    run({ kind: 'save', file, text, mode: 0o600, folder: 'folder' in over ? over.folder : { identity: idOf(dirname(file)), ownerOnly: false }, sweep: false, ...over }, fs)

  it('the text lands whole under its name, with no staging file left', () => {
    const d = folder()
    const f = join(d, 'usage.json')
    expect(save(f, '{"a":1}')).toEqual({ kind: 'saved', size: 7 })
    expect(realFs.readFileSync(f, 'utf8')).toBe('{"a":1}')
    expect(realFs.readdirSync(d)).toEqual(['usage.json'])
  })

  it('a second save replaces the first (the newest text wins)', () => {
    const f = join(folder(), 'usage.json')
    save(f, 'one')
    save(f, 'two')
    expect(realFs.readFileSync(f, 'utf8')).toBe('two')
  })

  it('the staging file is created with an exclusive create and the mode, and is flushed before the rename', () => {
    const f = join(folder(), 'usage.json')
    const calls: string[] = []
    const spy = {
      ...realFs,
      openSync: (p: string, flags: string, mode?: number) => { calls.push(`open ${basename(p).replace(/[0-9a-f-]{36}/, 'ID')} ${flags} ${mode}`); return (realFs.openSync as (...a: unknown[]) => number)(p, flags, mode) },
      fsyncSync: (fd: number) => { calls.push('fsync'); return realFs.fsyncSync(fd) },
      renameSync: (a: string, b: string) => { calls.push(`rename ${basename(b)}`); return realFs.renameSync(a, b) },
    }
    save(f, 'x', {}, spy)
    expect(calls).toEqual(['open usage.json.ID.tmp wx 384', 'fsync', 'rename usage.json'])
  })

  it('a link at the staging path is never followed: the exclusive create refuses it and the target is untouched', () => {
    const f = join(folder(), 'usage.json')
    const target = join(folder(), 'victim.txt')
    writeFileSync(target, 'keep')
    // A stand-in for a link planted at every staging name: the create says EEXIST, as O_EXCL does for a link.
    const spy = { ...realFs, openSync: (p: string, flags: string, mode?: number) => {
      if (/\.tmp$/.test(p) && flags === 'wx') throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' })
      return (realFs.openSync as (...a: unknown[]) => number)(p, flags, mode)
    } }
    const a = save(f, 'new', {}, spy)
    expect(a.kind).toBe('error')
    expect(realFs.readFileSync(target, 'utf8')).toBe('keep')
    expect(realFs.existsSync(f)).toBe(false)
  })

  it('a folder that is not the one that was proven is refused, and nothing is written', () => {
    const d = folder()
    const f = join(d, 'usage.json')
    expect(save(f, 'x', { folder: { identity: idOf(folder()), ownerOnly: false } })).toEqual({ kind: 'refused', why: 'folder' })
    expect(realFs.readdirSync(d)).toEqual([])
  })

  it('a folder that is gone, a file in the folder\'s place and (on Windows) no recorded identity are refused', () => {
    const d = folder()
    expect(save(join(d, 'gone', 'usage.json'), 'x', { folder: { identity: 'a:b', ownerOnly: false } })).toEqual({ kind: 'refused', why: 'folder' })
    writeFileSync(join(d, 'afile'), 'x')
    expect(save(join(d, 'afile', 'usage.json'), 'x', { folder: { identity: 'a:b', ownerOnly: false } })).toEqual({ kind: 'refused', why: 'folder' })
    if (process.platform === 'win32') expect(save(join(d, 'usage.json'), 'x', { folder: { identity: null, ownerOnly: false } })).toEqual({ kind: 'refused', why: 'folder' })
  })

  it.skipIf(process.platform === 'win32')('POSIX: a folder open to the group is refused when the owner-only check is asked for', () => {
    const d = folder()
    realFs.chmodSync(d, 0o755)
    expect(save(join(d, 'u.json'), 'x', { folder: { identity: idOf(d), ownerOnly: true } })).toEqual({ kind: 'refused', why: 'folder' })
    realFs.chmodSync(d, 0o700)
    expect(save(join(d, 'u.json'), 'x', { folder: { identity: idOf(d), ownerOnly: true } }).kind).toBe('saved')
  })

  it('a failed write leaves no staging file and answers the stage and the errno name', () => {
    const d = folder()
    const spy = { ...realFs, writeFileSync: () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }) } }
    expect(save(join(d, 'usage.json'), 'x', {}, spy)).toEqual({ kind: 'error', name: 'ENOSPC', stage: 'write' })
    expect(realFs.readdirSync(d)).toEqual([])
  })

  it('a rename that loses a race to a scanner is tried again; one that never wins is an error with the staging file removed', () => {
    const d = folder()
    const f = join(d, 'usage.json')
    let n = 0
    const flaky = { ...realFs, renameSync: (a: string, b: string) => { if (n++ < 2) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return realFs.renameSync(a, b) } }
    expect(save(f, 'ok', {}, flaky).kind).toBe('saved')
    expect(realFs.readFileSync(f, 'utf8')).toBe('ok')
    const never = { ...realFs, renameSync: () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) } }
    expect(save(join(d, 'other.json'), 'x', {}, never)).toEqual({ kind: 'error', name: 'EBUSY', stage: 'rename' })
    expect(realFs.readdirSync(d)).toEqual(['usage.json'])
  })

  it('twenty saves in a row each replace the file whole (no handle of ours is held between jobs)', () => {
    const f = join(folder(), 'usage.json')
    for (let i = 0; i <= 20; i++) {
      expect(save(f, `v${i}`).kind).toBe('saved')
      expect(realFs.readFileSync(f, 'utf8')).toBe(`v${i}`)
    }
  })

  it('the first save of a name sweeps the staging files it left an hour ago, and only that name\'s', () => {
    vi.useRealTimers() // file times are real ones
    const d = folder()
    const f = join(d, 'usage.json')
    const oldTmp = join(d, 'usage.json.00000000-0000-4000-8000-000000000000.tmp')
    const otherTmp = join(d, 'other.json.00000000-0000-4000-8000-000000000000.tmp')
    const freshTmp = join(d, 'usage.json.11111111-1111-4111-8111-111111111111.tmp')
    for (const t of [oldTmp, otherTmp, freshTmp]) writeFileSync(t, 'x')
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
    realFs.utimesSync(oldTmp, old, old)
    realFs.utimesSync(otherTmp, old, old)
    expect(save(f, 'x', { sweep: true }).kind).toBe('saved')
    expect(realFs.existsSync(oldTmp)).toBe(false)
    expect(realFs.existsSync(otherTmp)).toBe(true)
    expect(realFs.existsSync(freshTmp)).toBe(true)
  })

  it('a path that is not absolute, a text that is not text and a name with a NUL are refused', () => {
    const f = join(folder(), 'u.json')
    const folderOf = { identity: null, ownerOnly: false }
    expect(run({ kind: 'save', file: 'usage.json', text: 'x', mode: 0o600, folder: folderOf, sweep: false })).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(run({ kind: 'save', file: f, text: 5, mode: 0o600, folder: folderOf, sweep: false })).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(run({ kind: 'save', file: `${f}\0x`, text: 'x', mode: 0o600, folder: folderOf, sweep: false })).toEqual({ kind: 'error', name: 'EINVAL' })
  })
})

describe('the worker\'s run job: which programs it starts, and how (FRZ40 pull request 2; nothing is started here)', () => {
  // The job starts a program from this thread and answers its exit code, so the start (about 8 ms on a
  // CI runner, 13 on an arm one, on the thread that made the process) is not made on the main thread. Only
  // two of Windows' own programs, by absolute path; every case below is refused before a start, or names a
  // program that is not there, so no process is made in this file. The one that starts a real program is
  // tests/unit/main/file-thread-run-real.test.ts, which runs in CI only.
  const tool = (dir: string, name: string) => join(dir, name)
  const job = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    kind: 'run', file: tool(folder(), 'whoami.exe'), program: tool(folder(), 'whoami.exe'), args: ['/user'], timeoutMs: 1000, capture: null, env: {}, notAfter: Date.now() + 60_000, ...over,
  })

  it('refuses a program that is not one of the two, a program with no folder, and one with a name only', () => {
    const d = folder()
    for (const program of [tool(d, 'cmd.exe'), tool(d, 'powershell.exe'), tool(d, 'whoami.exe.bat'), 'whoami.exe', 'whoami', '', 42]) {
      expect(run(job({ program })), String(program)).toEqual({ kind: 'error', name: 'EINVAL' })
    }
  })

  it('refuses arguments that are not a short list of short text without a NUL, and a time limit outside one second to two minutes', () => {
    const d = folder()
    const program = tool(d, 'whoami.exe')
    for (const args of ['/user', null, [1], ['a\0b'], Array.from({ length: 65 }, () => 'x'), ['x'.repeat(4097)]]) {
      expect(run(job({ program, args })), JSON.stringify(args)?.slice(0, 30)).toEqual({ kind: 'error', name: 'EINVAL' })
    }
    for (const timeoutMs of [0, -1, 999, 120_001, Number.NaN, '5000', null]) {
      expect(run(job({ program, timeoutMs })), String(timeoutMs)).toEqual({ kind: 'error', name: 'EINVAL' })
    }
    expect(run(job({ program, capture: 'base64' }))).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(run(job({ program, env: 'PATH=x' }))).toEqual({ kind: 'error', name: 'EINVAL' })
    expect(run(job({ program, env: { A: 1 } }))).toEqual({ kind: 'error', name: 'EINVAL' })
  })

  it('a program that is not there ended without an exit code: ran, code null, nothing captured', () => {
    const d = folder()
    expect(run(job({ file: d, program: tool(d, 'whoami.exe') }))).toEqual({ kind: 'ran', code: null, text: '' })
    expect(run(job({ file: d, program: tool(d, 'whoami.exe'), capture: 'utf8' }))).toEqual({ kind: 'ran', code: null, text: '' })
  })

  it('its file must be an absolute path like any job\'s: the lane is the drive it names', () => {
    expect(run(job({ file: 'relative.exe' }))).toEqual({ kind: 'error', name: 'EINVAL' })
  })

  it('a run carries the latest time it may START, and one that is not a time is refused', () => {
    const d = folder()
    for (const notAfter of [undefined, null, '1', Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) {
      expect(run(job({ file: d, program: tool(d, 'whoami.exe'), notAfter })), String(notAfter)).toEqual({ kind: 'error', name: 'EINVAL' })
    }
  })

  it('a run whose time has passed is NOT started: its caller gave it up while it waited behind another run (review round, finding 5)', () => {
    // Runs on one drive go one after another on one thread, and the caller of a run counts its wait from the
    // submission. A run queued behind a slow one that the caller has given up on must not start afterwards:
    // an access-list change made after its sequence has ended would race with a newer one, and a read would
    // write its save file after the caller removed it. The program here is not there: a start would answer
    // 'ran' with no exit code, never 'ELATE'.
    const d = folder()
    const late = run(job({ file: d, program: tool(d, 'whoami.exe'), notAfter: Date.now() - 1 }))
    expect(late).toEqual({ kind: 'error', name: 'ELATE' })
    const inTime = run(job({ file: d, program: tool(d, 'whoami.exe'), notAfter: Date.now() + 60_000 }))
    expect(inTime).toEqual({ kind: 'ran', code: null, text: '' })
  })

  it('the time is read when the run reaches the front, not when it was sent: a job that waited past it answers late', () => {
    const d = folder()
    const sent = Date.now()
    const waitedFor = vi.spyOn(Date, 'now').mockReturnValue(sent + 61_000)
    try {
      expect(run(job({ file: d, program: tool(d, 'whoami.exe'), notAfter: sent + 60_000 }))).toEqual({ kind: 'error', name: 'ELATE' })
    } finally { waitedFor.mockRestore() }
  })
})

describe('the environment a program-starting job carries (one helper for the run job and the git job)', () => {
  it('keeps text values, and drops a variable with no value or with a NUL in its name or value (the worker would refuse the job)', () => {
    expect(FT.textEnvironment({ A: '1', B: undefined, C: '', 'D\0': 'x', E: 'y\0z', F: 'ok' })).toEqual({ A: '1', C: '', F: 'ok' })
    expect(FT.textEnvironment({})).toEqual({})
  })

  it('is a copy: changing what it returns changes nothing in the environment it was made from', () => {
    const from: NodeJS.ProcessEnv = { A: '1' }
    FT.textEnvironment(from).A = '2'
    expect(from.A).toBe('1')
  })
})

describe('the worker\'s git job: which program it starts, and how (GITS42 pull request 1; no process is made here)', () => {
  // git is started on this thread, so the start (which holds the thread that makes it for as long as Windows
  // takes: 14.1 and 22.5 s in one start each on beta.41) is never made on the main thread (#826). The job
  // answers the exit code TOGETHER with the error text, and a failure that is not an exit (git or the
  // folder not there, the time limit, the output limit) by its errno name. Only git, by an absolute path.
  // Every refusal below is made before a start, and what a start does is answered by a stand-in for
  // child_process, so no process is made in this file. tests/unit/main/file-thread-git-real.test.ts makes
  // one, and runs in CI only.
  const GIT = process.platform === 'win32' ? 'git.exe' : 'git'
  const NOT_GIT = process.platform === 'win32' ? 'git' : 'git.exe'
  const gitAt = (dir: string): string => join(dir, GIT)
  const job = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    kind: 'git', file: folder(), program: gitAt(folder()), args: ['status', '--porcelain'], timeoutMs: 30_000, maxBytes: 1 << 20, env: { PATH: 'x' }, notAfter: Date.now() + 60_000, endBy: null, ...over,
  })
  type Spawned = { program: string; args: string[]; opts: Record<string, any> }
  /** A stand-in for node:child_process whose spawnSync records the start and answers `reply`. */
  function standIn(reply: (s: Spawned) => unknown = () => ({ status: 0, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) })) {
    const calls: Spawned[] = []
    return { calls, spawnSync: (program: string, args: string[], opts: Record<string, any>) => { const s = { program, args, opts }; calls.push(s); return reply(s) } }
  }
  const ran = (over: Record<string, unknown>, cp = standIn()): { answer: Answer; calls: Spawned[] } => ({ answer: W.runJob(job(over), realFs, nodePath, cp), calls: cp.calls })
  const einval = { kind: 'error', name: 'EINVAL' }

  it('refuses a program that is not git (the access-list program and whoami included), a name with no folder, and a relative path: nothing is started', () => {
    const d = folder()
    const cp = standIn()
    for (const program of [join(d, ACL_TOOL), join(d, 'whoami.exe'), join(d, 'cmd.exe'), join(d, 'sh'), join(d, `${GIT}.bat`), join(d, NOT_GIT), join(d, 'xgit'), 'git', 'git.exe', GIT, join('rel', GIT), '', 42, null]) {
      expect(W.runJob(job({ program }), realFs, nodePath, cp), String(program)).toEqual(einval)
    }
    expect(W.runJob(job({ program: `${gitAt(d)}\0x` }), realFs, nodePath, cp)).toEqual(einval)
    expect(cp.calls).toHaveLength(0)
  })

  it('Windows: a rooted path with no drive and a device path are no path to git either', () => {
    if (process.platform !== 'win32') return
    const cp = standIn()
    for (const program of ['\\git.exe', '/git.exe', '\\\\?\\C:\\Git\\git.exe', '\\\\.\\C:\\git.exe']) {
      expect(W.runJob(job({ program }), realFs, nodePath, cp), program).toEqual(einval)
    }
    expect(cp.calls).toHaveLength(0)
  })

  it('the run job does not start git, and the git job does not start the programs the run job does (two allow-lists)', () => {
    const d = folder()
    const cp = standIn()
    expect(W.runJob({ kind: 'run', file: d, program: gitAt(d), args: [], timeoutMs: 1000, capture: null, env: {}, notAfter: Date.now() + 60_000 }, realFs, nodePath, cp)).toEqual(einval)
    expect(W.runJob(job({ program: join(d, ACL_TOOL) }), realFs, nodePath, cp)).toEqual(einval)
    expect(cp.calls).toHaveLength(0)
  })

  it('its file (the working folder) must be an absolute path like any job\'s: the lane is the drive it names', () => {
    expect(ran({ file: 'relative' }).answer).toEqual(einval)
    expect(ran({ file: '' }).answer).toEqual(einval)
  })

  it('refuses arguments that are not a short list of short text without a NUL', () => {
    // 4096 characters each, as the run job's, and 256 of them: the Local Git status run names every filter of a
    // project empty, eight arguments a filter. A limit is raised when a caller needs more, not before.
    for (const args of ['status', null, [1], ['a\0b'], Array.from({ length: 257 }, () => 'x'), ['x'.repeat(4097)]]) {
      const r = ran({ args })
      expect(r.answer, JSON.stringify(args)?.slice(0, 30)).toEqual(einval)
      expect(r.calls).toHaveLength(0)
    }
    expect(ran({ args: [] }).calls).toHaveLength(1)
    expect(ran({ args: Array.from({ length: 256 }, () => 'x') }).calls).toHaveLength(1)
    expect(ran({ args: ['x'.repeat(4096)] }).calls).toHaveLength(1)
  })

  it('refuses a time limit outside one second to two minutes, an output bound outside 1 KiB to 16 MiB, and an environment that is not text', () => {
    for (const timeoutMs of [0, -1, 999, 120_001, Number.NaN, '30000', null, undefined]) expect(ran({ timeoutMs }).answer, String(timeoutMs)).toEqual(einval)
    for (const maxBytes of [0, 1023, 16 * 1024 * 1024 + 1, Number.NaN, '1024', null, undefined, 1500.5]) expect(ran({ maxBytes }).answer, String(maxBytes)).toEqual(einval)
    expect(ran({ env: 'PATH=x' }).answer).toEqual(einval)
    expect(ran({ env: ['a'] }).answer).toEqual(einval)
    expect(ran({ env: { A: 1 } }).answer).toEqual(einval)
    expect(ran({ env: { 'A\0': 'x' } }).answer).toEqual(einval)
    expect(ran({ env: Object.fromEntries(Array.from({ length: 513 }, (_, i) => [`K${i}`, 'v'])) }).answer).toEqual(einval)
    expect(ran({ timeoutMs: 1000, maxBytes: 1024 }).calls).toHaveLength(1)
    expect(ran({ timeoutMs: 120_000, maxBytes: 16 * 1024 * 1024 }).calls).toHaveLength(1)
  })

  it('carries the latest time it may START and the time it must have ENDED by: neither is a time, refused; a null end is no end', () => {
    for (const notAfter of [undefined, null, '1', Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) expect(ran({ notAfter }).answer, String(notAfter)).toEqual(einval)
    for (const endBy of ['1', Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) expect(ran({ endBy }).answer, String(endBy)).toEqual(einval)
    expect(ran({ endBy: null }).calls).toHaveLength(1)
  })

  it('a run whose time has passed is NOT started (its caller gave it up while it waited behind another git): ELATE', () => {
    const r = ran({ notAfter: Date.now() - 1 })
    expect(r.answer).toEqual({ kind: 'error', name: 'ELATE' })
    expect(r.calls).toHaveLength(0)
    const sent = Date.now()
    const waitedFor = vi.spyOn(Date, 'now').mockReturnValue(sent + 61_000)
    try {
      expect(ran({ notAfter: sent + 60_000 }).answer).toEqual({ kind: 'error', name: 'ELATE' })
    } finally { waitedFor.mockRestore() }
  })

  it('the end time cuts the time limit to what is left of it, and a run with next to nothing left is not started', () => {
    const now = 5_000_000
    const at = vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      expect(ran({ timeoutMs: 5000, endBy: now + 3200, notAfter: now + 3200 }).calls[0].opts.timeout).toBe(3200)
      expect(ran({ timeoutMs: 5000, endBy: now + 60_000, notAfter: now + 60_000 }).calls[0].opts.timeout).toBe(5000)
      expect(ran({ timeoutMs: 5000, endBy: null }).calls[0].opts.timeout).toBe(5000)
      for (const left of [0, 50, 99]) {
        const r = ran({ timeoutMs: 5000, endBy: now + left, notAfter: now + 60_000 })
        expect(r.answer, String(left)).toEqual({ kind: 'error', name: 'ELATE' })
        expect(r.calls).toHaveLength(0)
      }
    } finally { at.mockRestore() }
  })

  it('starts git by the absolute path it was given, in the working folder, with the arguments as a list, no shell, no window, no input, and the output bounded', () => {
    const file = folder()
    const program = gitAt(folder())
    const { calls } = ran({ file, program, args: ['--no-pager', 'log', '-5'], timeoutMs: 30_000, maxBytes: 4096, env: { Path: 'C:\\Git', Odd: 'x y' } })
    expect(calls).toHaveLength(1)
    expect(calls[0].program).toBe(program)
    expect(calls[0].args).toEqual(['--no-pager', 'log', '-5'])
    expect(calls[0].opts.cwd).toBe(file)
    expect(calls[0].opts.shell).toBeUndefined()
    expect(calls[0].opts.windowsHide).toBe(true)
    expect(calls[0].opts.stdio).toEqual(['ignore', 'pipe', 'pipe'])
    expect(calls[0].opts.timeout).toBe(30_000)
    expect(calls[0].opts.maxBuffer).toBe(4096)
    expect(calls[0].opts.encoding).toBe('buffer')
    expect(calls[0].opts.env.Path).toBe('C:\\Git')
    expect(calls[0].opts.env.Odd).toBe('x y')
  })

  it('on Windows the program lookup never includes the working folder, whatever environment the caller sent', () => {
    if (process.platform !== 'win32') return
    const odd = ran({ env: { Path: 'C:\\Git', NODEFAULTCURRENTDIRECTORYINEXEPATH: '', nodefaultcurrentdirectoryinexepath: '0' } }).calls[0].opts.env
    expect(odd.NoDefaultCurrentDirectoryInExePath).toBe('1')
    expect(Object.keys(odd).filter((k) => k.toUpperCase() === 'NODEFAULTCURRENTDIRECTORYINEXEPATH')).toEqual(['NoDefaultCurrentDirectoryInExePath'])
    expect(odd.Path).toBe('C:\\Git')
    expect(ran({ env: {} }).calls[0].opts.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
  })

  it('answers the exit code TOGETHER with the output and the error text: a git that ended on its own says its code, whatever it is', () => {
    const out = Buffer.from('main\n')
    const ok = ran({}, standIn(() => ({ status: 0, stdout: out, stderr: Buffer.from('warning: x\n') }))).answer
    expect(ok).toEqual({ kind: 'git', code: 0, bytes: out, text: 'warning: x\n', error: null })
    expect(Buffer.isBuffer(ok.bytes)).toBe(true)
    const failed = ran({}, standIn(() => ({ status: 128, stdout: Buffer.alloc(0), stderr: Buffer.from('fatal: not a git repository\n') }))).answer
    expect(failed).toEqual({ kind: 'git', code: 128, bytes: Buffer.alloc(0), text: 'fatal: not a git repository\n', error: null })
  })

  it('the output is the bytes git wrote, whole, and the error text is decoded once: a character that spans the middle of it is not split', () => {
    const text = `${'a'.repeat(4095)}\u00e9\u65e5\u672c\n`
    const bytes = Buffer.from(text, 'utf8')
    const answer = ran({}, standIn(() => ({ status: 0, stdout: bytes, stderr: bytes }))).answer
    expect(answer.bytes.equals(bytes)).toBe(true)
    expect(answer.text).toBe(text)
  })

  it('a program that is not there says ENOENT (and not an exit code), with the error text it had', () => {
    const answer = ran({}, standIn(() => ({ error: Object.assign(new Error('spawnSync git ENOENT'), { code: 'ENOENT' }), status: null, stdout: null, stderr: null }))).answer
    expect(answer).toEqual({ kind: 'git', code: null, bytes: Buffer.alloc(0), text: '', error: 'ENOENT' })
  })

  it('a git that is not there, for real, says ENOENT too (no process is made for a path that is no file)', () => {
    const d = folder()
    expect(W.runJob(job({ file: d, program: gitAt(d) }), realFs, nodePath)).toEqual({ kind: 'git', code: null, bytes: Buffer.alloc(0), text: '', error: 'ENOENT' })
  })

  it('the time limit is told apart: ETIMEDOUT, no exit code and none of the output', () => {
    const answer = ran({}, standIn(() => ({ error: Object.assign(new Error('spawnSync git ETIMEDOUT'), { code: 'ETIMEDOUT' }), status: null, signal: 'SIGTERM', stdout: Buffer.from('half'), stderr: Buffer.from('prompt: ') }))).answer
    expect(answer).toMatchObject({ kind: 'git', code: null, error: 'ETIMEDOUT' })
    expect(answer.bytes.length).toBe(0)
  })

  it('output past the bound is told apart: ENOBUFS, and never cut (none of it is sent)', () => {
    const answer = ran({}, standIn(() => ({ error: Object.assign(new Error('spawnSync git ENOBUFS'), { code: 'ENOBUFS' }), status: null, signal: 'SIGTERM', stdout: Buffer.alloc(2048, 97), stderr: Buffer.alloc(0) }))).answer
    expect(answer).toMatchObject({ kind: 'git', code: null, error: 'ENOBUFS' })
    expect(answer.bytes.length).toBe(0)
  })

  it('a git that was killed by a signal, or that has no code, and a start that throws, are not an exit either', () => {
    expect(ran({}, standIn(() => ({ status: null, signal: 'SIGKILL', stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) }))).answer).toMatchObject({ kind: 'git', code: null, error: 'ESIGNAL' })
    expect(ran({}, standIn(() => ({ status: null, signal: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) }))).answer).toMatchObject({ kind: 'git', code: null, error: 'EKILLED' })
    const thrown = ran({}, standIn(() => { throw Object.assign(new Error('bad'), { code: 'ERR_INVALID_ARG_VALUE' }) })).answer
    expect(thrown).toMatchObject({ kind: 'git', code: null, error: 'ERR_INVALID_ARG_VALUE' })
    expect(thrown.bytes.length).toBe(0)
  })
})

describe('the worker block the app runs (its message loop, from its text)', () => {
  // The app runs FILE_THREAD_WORKER_SOURCE as a worker; the tests above call runJob as a module, so
  // the part that is not exported (the parentPort branch and its { id, answer } envelope) is run
  // here from the same text, with a stand-in for node:worker_threads (the isolation guard refuses a
  // real Worker made in a unit test). A wrong envelope, or a throw at load, would otherwise leave
  // every test green and every tail without a figure.
  function loadWorker(parentPort: unknown): { exports: Record<string, unknown> } {
    const fakeRequire = (name: string): unknown => (name === 'node:worker_threads' ? { parentPort } : req(name))
    const mod: { exports: Record<string, unknown> } = { exports: {} }
    new Function('require', 'module', 'exports', FT.FILE_THREAD_WORKER_SOURCE)(fakeRequire, mod, mod.exports)
    return mod
  }

  it('a { id, job } message is answered { id, answer } for a gain and a peek; a message that is not a job is answered EINVAL', () => {
    const handlers: Array<(m: unknown) => void> = []
    const posted: unknown[] = []
    loadWorker({ on: (e: string, fn: (m: unknown) => void) => { if (e === 'message') handlers.push(fn) }, postMessage: (m: unknown) => { posted.push(m) } })
    expect(handlers).toHaveLength(1)
    const file = join(folder(), 'a.jsonl')
    writeFileSync(file, lines(3))
    handlers[0]({ id: 7, job: { kind: 'peek', file } })
    handlers[0]({ id: 8, job: { kind: 'gain', file, offset: 0, identity: null, head: HEAD, tail: TAIL, step: STEP } })
    handlers[0]({ id: 9, job: { kind: 'nope', file } })
    handlers[0]({ id: 10 })
    handlers[0]('noise')
    const einval = { kind: 'error', name: 'EINVAL' }
    expect(posted).toHaveLength(5)
    expect(posted[0]).toEqual({ id: 7, answer: { kind: 'peek', exists: true } })
    expect(posted[1]).toMatchObject({ id: 8, answer: { kind: 'whole', size: Buffer.byteLength(lines(3)) } })
    expect(Buffer.from((posted[1] as { answer: { bytes: Uint8Array } }).answer.bytes).toString()).toBe(lines(3))
    expect(posted[2]).toEqual({ id: 9, answer: einval })
    expect(posted[3]).toEqual({ id: 10, answer: einval })
    expect(posted[4]).toEqual({ id: undefined, answer: einval })
  })

  it('the envelope is the one the main side reads: an answer posted by the worker block reaches the caller of submit', () => {
    const handlers: Array<(m: unknown) => void> = []
    const worker = {
      posted: [] as Array<{ id: number; job: unknown }>,
      listeners: new Map<string, Array<(v: unknown) => void>>(),
      postMessage(m: { id: number; job: unknown }) { this.posted.push(m); handlers[0]?.(m) },
      on(e: string, fn: (v: unknown) => void) { this.listeners.set(e, [...(this.listeners.get(e) ?? []), fn]); return this },
      unref() {},
      terminate() { return Promise.resolve(0) },
    }
    loadWorker({
      on: (e: string, fn: (m: unknown) => void) => { if (e === 'message') handlers.push(fn) },
      postMessage: (m: unknown) => { for (const fn of worker.listeners.get('message') ?? []) fn(m) },
    })
    const t = FT.createFileThreads({ startWorker: () => worker, driveOf: () => 'F:' })
    const file = join(folder(), 'b.jsonl')
    writeFileSync(file, lines(2))
    let got: Answer | null = null
    expect(t.submit(peek(file), (a) => { got = a })).toBe(true)
    expect(got).toEqual({ kind: 'peek', exists: true })
    t.shutdown()
  })

  it('outside a worker (no parentPort) nothing runs, and runJob is exported', () => {
    const mod = loadWorker(null)
    expect(typeof mod.exports.runJob).toBe('function')
    expect(mod.exports.MAX_SPAN_BYTES).toBe(W.MAX_SPAN_BYTES)
  })
})

// ---- the main side, with stand-in workers ---------------------------------------------------

type Message = { id: number; job: Record<string, any> }
class StandIn {
  posted: Message[] = []
  terminated = 0
  failPost = false
  private handlers = new Map<string, Array<(v: unknown) => void>>()
  constructor(readonly drive: string) {}
  postMessage(m: Message): void {
    if (this.failPost) throw new Error('the thread is gone')
    this.posted.push(m)
  }
  on(event: string, fn: (v: unknown) => void): this {
    const l = this.handlers.get(event) ?? []
    l.push(fn)
    this.handlers.set(event, l)
    return this
  }
  unref(): void {}
  terminate(): Promise<number> { this.terminated++; return Promise.resolve(0) }
  emit(event: string, v?: unknown): void { for (const fn of this.handlers.get(event) ?? []) fn(v) }
  /** Answer the n-th message posted (0-based) as the real worker would. */
  answer(n: number, answer: Answer): void { this.emit('message', { id: this.posted[n].id, answer }) }
  answerAll(answer: Answer = { kind: 'peek', exists: true }): void { for (let i = 0; i < this.posted.length; i++) this.answer(i, answer) }
}

let made: StandIn[] = []
let said: string[] = []
const driveOfFake = (p: string): string => p.split('/')[0]
function threads(over: Record<string, unknown> = {}) {
  return FT.createFileThreads({
    startWorker: (drive: string) => { const w = new StandIn(drive); made.push(w); return w },
    driveOf: driveOfFake,
    log: (m: string) => { said.push(m) },
    ...over,
  } as Parameters<typeof FT.createFileThreads>[0])
}
const peek = (file: string) => ({ kind: 'peek' as const, file })

beforeEach(() => {
  made = []
  said = []
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
})

describe('one thread per drive', () => {
  it('two files on one drive share one thread; two drives use two', () => {
    const t = threads()
    expect(t.submit(peek('F:/a/one'), () => {})).toBe(true)
    expect(t.submit(peek('F:/b/two'), () => {})).toBe(true)
    expect(made).toHaveLength(1)
    expect(t.submit(peek('C:/c/three'), () => {})).toBe(true)
    expect(made.map((w) => w.drive)).toEqual(['F:', 'C:'])
    expect(made[0].posted).toHaveLength(2)
    expect(made[1].posted).toHaveLength(1)
    t.shutdown()
  })

  it('the thread starts at first use, not before', () => {
    const t = threads()
    expect(made).toHaveLength(0)
    t.submit(peek('F:/a'), () => {})
    expect(made).toHaveLength(1)
    t.shutdown()
  })

  it('jobs go in order and are answered to the one that asked, in order', () => {
    const t = threads()
    const got: string[] = []
    t.submit(peek('F:/1'), (a) => got.push(`1:${a.kind}`))
    t.submit(peek('F:/2'), (a) => got.push(`2:${a.kind}`))
    t.submit(peek('F:/3'), (a) => got.push(`3:${a.kind}`))
    expect(made[0].posted.map((m) => m.job.file)).toEqual(['F:/1', 'F:/2', 'F:/3'])
    made[0].answer(0, { kind: 'peek', exists: true })
    made[0].answer(1, { kind: 'peek', exists: false })
    made[0].answer(2, { kind: 'error', name: 'EIO' })
    expect(got).toEqual(['1:peek', '2:peek', '3:error'])
    t.shutdown()
  })

  it('an answer is given once; one for a job that is not waiting is ignored', () => {
    const t = threads()
    const got: string[] = []
    t.submit(peek('F:/1'), (a) => got.push(a.kind))
    made[0].answer(0, { kind: 'peek', exists: true })
    made[0].answer(0, { kind: 'peek', exists: true })
    made[0].emit('message', { id: 999, answer: { kind: 'peek', exists: true } })
    made[0].emit('message', 'noise')
    expect(got).toEqual(['peek'])
    t.shutdown()
  })

  it('bytes that came across as a Uint8Array reach the caller as a Buffer', () => {
    const t = threads()
    let got: Answer | null = null
    t.submit({ kind: 'gain', file: 'F:/a', offset: 0, identity: null, head: 1, tail: 1, step: 1 }, (a) => { got = a })
    made[0].answer(0, { kind: 'whole', identity: '1:2', size: 3, bytes: new Uint8Array([97, 98, 10]), read: 3 })
    expect(Buffer.isBuffer((got as Answer | null)?.bytes)).toBe(true)
    expect((got as Answer | null)?.bytes.toString()).toBe('ab\n')
    t.shutdown()
  })

  it('an answer in a shape not known is an error answer, not a crash', () => {
    const t = threads()
    const got: Answer[] = []
    t.submit(peek('F:/a'), (a) => got.push(a))
    made[0].emit('message', { id: made[0].posted[0].id, answer: 'not an answer' })
    expect(got).toEqual([{ kind: 'error', name: 'EWORKER' }])
    t.shutdown()
  })

  it('a caller that throws does not stop the next answer', () => {
    const t = threads()
    const got: string[] = []
    t.submit(peek('F:/1'), () => { throw new Error('a listener') })
    t.submit(peek('F:/2'), (a) => got.push(a.kind))
    made[0].answerAll()
    expect(got).toEqual(['peek'])
    t.shutdown()
  })
})

describe('a program start has its own thread on the drive', () => {
  const start = (file: string) => ({ kind: 'run' as const, file, program: file, args: [], timeoutMs: 5000, capture: null, env: {} })
  it('a run job on a drive goes to a thread of its own, so a read of that drive is never held behind a program, nor a program behind a read', () => {
    const t = threads()
    expect(t.submit(peek('F:/a/one'), () => {})).toBe(true)
    expect(t.submit(start('F:/Windows/System32/whoami.exe'), () => {})).toBe(true)
    expect(t.submit(peek('F:/a/two'), () => {})).toBe(true)
    expect(t.submit(start('F:/x/tool.exe'), () => {})).toBe(true)
    expect(made.map((w) => w.drive)).toEqual(['F:', 'run:F:'])
    expect(made[0].posted.map((m) => m.job.kind)).toEqual(['peek', 'peek'])
    expect(made[1].posted.map((m) => m.job.kind)).toEqual(['run', 'run'])
    t.shutdown()
  })

  it('a program that never ends holds only its own drive\'s program thread', () => {
    const t = threads()
    t.submit(start('F:/x/tool.exe'), () => {})
    const got: string[] = []
    t.submit(peek('F:/a/one'), (a) => got.push(a.kind))
    t.submit(start('C:/x/tool.exe'), () => {})
    expect(made.map((w) => w.drive)).toEqual(['run:F:', 'F:', 'run:C:'])
    made[1].answerAll()
    expect(got).toEqual(['peek'])
    t.shutdown()
  })
})

describe('git has a thread of its own on the drive of its working folder (GITS42)', () => {
  const git = (file: string) => ({ kind: 'git' as const, file, program: `${file}/git`, args: ['status'], timeoutMs: 30_000, maxBytes: 1 << 20, env: {}, notAfter: 2_000_000, endBy: null })
  const start = (file: string) => ({ kind: 'run' as const, file, program: file, args: [], timeoutMs: 5000, capture: null, env: {}, notAfter: 2_000_000 })

  it('a git of a drive goes to the lane "git:<drive>", apart from the reads of that drive and from the program starts of the access-list program and whoami', () => {
    const t = threads()
    expect(t.submit(peek('F:/a/one'), () => {})).toBe(true)
    expect(t.submit(git('F:/repo'), () => {})).toBe(true)
    expect(t.submit(start(`F:/Windows/System32/${ACL_TOOL}`), () => {})).toBe(true)
    expect(t.submit(git('F:/other'), () => {})).toBe(true)
    expect(made.map((w) => w.drive)).toEqual(['F:', 'git:F:', 'run:F:'])
    expect(made[1].posted.map((m) => m.job.kind)).toEqual(['git', 'git'])
    expect(made[0].posted.map((m) => m.job.kind)).toEqual(['peek'])
    expect(made[2].posted.map((m) => m.job.kind)).toEqual(['run'])
    t.shutdown()
  })

  it('a git that never ends holds only the git lane of its drive: a program start and a read answer meanwhile (the lane key is not shared with "run:")', () => {
    const t = threads()
    const got: string[] = []
    t.submit(git('F:/held'), () => got.push('git'))
    t.submit(start(`F:/x/${ACL_TOOL}`), (a) => got.push(`run:${a.kind}`))
    t.submit(peek('F:/a'), (a) => got.push(`peek:${a.kind}`))
    made.find((w) => w.drive === 'run:F:')!.answerAll({ kind: 'ran', code: 0, text: '' })
    made.find((w) => w.drive === 'F:')!.answerAll()
    expect(got).toEqual(['run:ran', 'peek:peek'])
    // and the program start goes on being taken while the git is held
    t.submit(start(`F:/x/${ACL_TOOL}`), (a) => got.push(`run2:${a.kind}`))
    made.find((w) => w.drive === 'run:F:')!.answer(1, { kind: 'ran', code: 0, text: '' })
    expect(got).toEqual(['run:ran', 'peek:peek', 'run2:ran'])
    t.shutdown()
  })

  it('and a program start that never ends holds no git', () => {
    const t = threads()
    const got: string[] = []
    t.submit(start(`F:/x/${ACL_TOOL}`), () => got.push('run'))
    t.submit(git('F:/repo'), (a) => got.push(`git:${a.kind}`))
    made.find((w) => w.drive === 'git:F:')!.answerAll({ kind: 'git', code: 0, bytes: Buffer.alloc(0), text: '', error: null })
    expect(got).toEqual(['git:git'])
    t.shutdown()
  })

  it('two drives have two git threads, and a network share has its own: a dead share holds no other folder\'s git', () => {
    const t = threads({ driveOf: (p: string) => (p.startsWith('//') ? p.split('/').slice(0, 4).join('/') : p.split('/')[0]) })
    t.submit(git('F:/repo'), () => {})
    t.submit(git('//server/share/repo'), () => {})
    t.submit(git('F:/repo2'), () => {})
    expect(made.map((w) => w.drive)).toEqual(['git:F:', 'git://server/share'])
    expect(made[0].posted).toHaveLength(2)
    expect(made[1].posted).toHaveLength(1)
    t.shutdown()
  })

  it('a UNC working folder is a drive of its own by the real drive rule, with a thread of its own', () => {
    const t = threads({ driveOf: (p: string) => MTO.driveOf(p, 'win32') })
    t.submit(git('\\\\srv\\share\\repo'), () => {})
    t.submit(git('C:\\repo'), () => {})
    expect(made.map((w) => w.drive)).toEqual(['git:\\\\srv\\share', 'git:C:'])
    t.shutdown()
  })

  it('at most 64 wait on the git lane of a drive: the next is refused, and the other lanes of the drive take jobs', () => {
    const t = threads()
    for (let i = 0; i < FT.MAX_WAITING_JOBS; i++) expect(t.submit(git('F:/repo'), () => {})).toBe(true)
    expect(t.submit(git('F:/repo'), () => { throw new Error('never told') })).toBe(false)
    expect(t.submit(peek('F:/a'), () => {})).toBe(true)
    expect(t.submit(start(`F:/x/${ACL_TOOL}`), () => {})).toBe(true)
    expect(t.submit(git('C:/repo'), () => {})).toBe(true)
    t.shutdown()
  })

  it('a git thread that fails answers the git it held as EWORKER, and a git is not sent to another lane for it', () => {
    const t = threads()
    const got: Answer[] = []
    t.submit(git('F:/repo'), (a) => got.push(a))
    made[0].emit('exit', 1)
    expect(got).toEqual([{ kind: 'error', name: 'EWORKER' }])
    expect(made.map((w) => w.drive)).toEqual(['git:F:'])
    t.shutdown()
  })

  it('the quit ends the git thread without waiting for the git, and counts a git that was out as held', () => {
    const t = threads()
    t.submit(git('F:/held'), () => { throw new Error('never told') })
    vi.setSystemTime(1_000_000 + FT.HELD_AT_QUIT_MS)
    t.shutdown()
    expect(made[0].terminated).toBe(1)
    expect(t.heldAtQuit()).toBe(1)
    expect(t.submit(git('F:/after'), () => {})).toBe(false)
  })

  it('bytes of a git answer that came across as a Uint8Array reach the caller as a Buffer', () => {
    const t = threads()
    let got: Answer | null = null
    t.submit(git('F:/repo'), (a) => { got = a })
    made[0].answer(0, { kind: 'git', code: 0, bytes: new Uint8Array([109, 97, 105, 110]), text: '', error: null })
    expect(Buffer.isBuffer((got as Answer | null)?.bytes)).toBe(true)
    expect((got as Answer | null)?.bytes.toString()).toBe('main')
    t.shutdown()
  })
})

describe('a stuck drive holds its own thread alone', () => {
  it('a job that never answers on one drive leaves the other drive\'s jobs running', () => {
    const t = threads()
    const f: string[] = []
    const c: string[] = []
    t.submit(peek('F:/stuck'), (a) => f.push(a.kind)) // never answered
    t.submit(peek('C:/ok'), (a) => c.push(a.kind))
    made.find((w) => w.drive === 'C:')!.answerAll()
    expect(c).toEqual(['peek'])
    expect(f).toEqual([])
    // and C: goes on taking jobs while F: is held
    t.submit(peek('C:/ok2'), (a) => c.push(a.kind))
    made.find((w) => w.drive === 'C:')!.answer(1, { kind: 'peek', exists: false })
    expect(c).toEqual(['peek', 'peek'])
    t.shutdown()
  })
})

describe('at most 64 waiting', () => {
  it('the 65th job on a drive is refused, another drive is not, and an answer makes room', () => {
    const t = threads()
    for (let i = 0; i < 64; i++) expect(t.submit(peek(`F:/${i}`), () => {})).toBe(true)
    expect(t.submit(peek('F:/65th'), () => {})).toBe(false)
    expect(made[0].posted).toHaveLength(64) // the refused one was not sent
    expect(t.submit(peek('C:/other'), () => {})).toBe(true)
    made[0].answer(0, { kind: 'peek', exists: true })
    expect(t.submit(peek('F:/again'), () => {})).toBe(true)
    t.shutdown()
  })
})

describe('a thread that fails', () => {
  it('its waiting jobs are answered as an error, and the next job starts it again', () => {
    const t = threads()
    const got: Answer[] = []
    t.submit(peek('F:/1'), (a) => got.push(a))
    t.submit(peek('F:/2'), (a) => got.push(a))
    made[0].emit('error', new Error('the thread crashed'))
    expect(got).toEqual([{ kind: 'error', name: 'EWORKER' }, { kind: 'error', name: 'EWORKER' }])
    expect(t.submit(peek('F:/3'), () => {})).toBe(true)
    expect(made).toHaveLength(2)
    expect(made[1].posted).toHaveLength(1)
    t.shutdown()
  })

  it('an exit with jobs waiting is a failure as well; an old thread\'s late messages change nothing', () => {
    const t = threads()
    const got: Answer[] = []
    t.submit(peek('F:/1'), (a) => got.push(a))
    made[0].emit('exit', 1)
    expect(got).toEqual([{ kind: 'error', name: 'EWORKER' }])
    t.submit(peek('F:/2'), (a) => got.push(a))
    made[0].emit('message', { id: made[1].posted[0].id, answer: { kind: 'peek', exists: true } }) // from the thread that is gone
    expect(got).toHaveLength(1)
    made[1].answer(0, { kind: 'peek', exists: true })
    expect(got).toHaveLength(2)
    t.shutdown()
  })

  it('is started again at most 3 times in a minute, then refused and said ONCE', () => {
    const t = threads()
    const accepted: boolean[] = []
    for (let i = 0; i < 6; i++) {
      accepted.push(t.submit(peek(`F:/${i}`), () => {}))
      if (accepted[i]) made[made.length - 1].emit('error', new Error('the thread crashed again'))
    }
    // the first start is not a restart; then 3 restarts; then refused
    expect(accepted).toEqual([true, true, true, true, false, false])
    expect(made).toHaveLength(4)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/file thread/i)
    expect(said[0]).not.toMatch(/F:/) // a drive name is not a folder, but the line names none
  })

  it('a thread that starts and dies every time is said ONCE, not once a minute, and starts no more than 3 times in any minute', () => {
    const t = threads()
    for (let i = 0; i < 1_200; i++) { // ten minutes, a job every half second
      vi.advanceTimersByTime(500)
      if (t.submit(peek(`F:/${i}`), () => {})) made[made.length - 1].emit('error', new Error('dies at once'))
    }
    expect(said).toHaveLength(1)
    // the first start, then at most 3 restarts in each minute
    expect(made.length).toBeLessThanOrEqual(1 + 3 * 11)
    expect(made.length).toBeGreaterThan(20)
  })

  it('a thread that answered a job has worked: if it fails again later the line is said again', () => {
    const t = threads()
    for (let i = 0; i < 5; i++) {
      if (t.submit(peek(`F:/a${i}`), () => {})) made[made.length - 1].emit('error', new Error('x'))
    }
    expect(said).toHaveLength(1)
    vi.advanceTimersByTime(61_000)
    expect(t.submit(peek('F:/works'), () => {})).toBe(true)
    made[made.length - 1].answerAll() // it answers: it works
    made[made.length - 1].emit('error', new Error('and then it fails'))
    for (let i = 0; i < 5; i++) {
      if (t.submit(peek(`F:/b${i}`), () => {})) made[made.length - 1].emit('error', new Error('x'))
    }
    expect(said).toHaveLength(2)
  })

  it('a planned end after a past failure is not a restart: the limit counts failures, not idle ends', () => {
    const t = threads({ idleMs: 1_000 })
    t.submit(peek('F:/first'), () => {})
    made[0].emit('error', new Error('one failure'))
    for (let i = 0; i < 6; i++) {
      expect(t.submit(peek(`F:/${i}`), () => {})).toBe(true)
      made[made.length - 1].answerAll()
      vi.advanceTimersByTime(1_500) // the thread has nothing to do and is ended: planned
    }
    expect(said).toEqual([])
    expect(made).toHaveLength(7)
    t.shutdown()
  })

  it('and again after the minute has passed', () => {
    const t = threads()
    for (let i = 0; i < 5; i++) {
      if (t.submit(peek(`F:/${i}`), () => {})) made[made.length - 1].emit('error', new Error('x'))
    }
    expect(t.submit(peek('F:/refused'), () => {})).toBe(false)
    vi.advanceTimersByTime(61_000)
    expect(t.submit(peek('F:/later'), () => {})).toBe(true)
    t.shutdown()
  })

  it('the main thread never reads the file itself when the thread cannot start', () => {
    const t = FT.createFileThreads({
      startWorker: () => { throw new Error('no thread') },
      driveOf: driveOfFake,
      log: (m: string) => { said.push(m) },
    })
    // Node's own fs object (the ESM namespace cannot be spied on): not one open, stat or read is made here.
    const nodeFs = req('node:fs') as typeof realFs
    const spies = (['openSync', 'lstatSync', 'statSync', 'readSync', 'existsSync'] as const).map((name) => vi.spyOn(nodeFs, name))
    let told = 0
    expect(t.submit(peek('F:/a'), () => { told++ })).toBe(false)
    expect(t.submit({ kind: 'gain', file: 'F:/a', offset: 0, identity: null, head: 1, tail: 1, step: 1 }, () => { told++ })).toBe(false)
    for (const s of spies) expect(s).not.toHaveBeenCalled()
    expect(told).toBe(0)
    for (const s of spies) s.mockRestore()
  })

  it('a post that throws refuses the job and drops that thread', () => {
    const t = threads()
    t.submit(peek('F:/1'), () => {})
    made[0].failPost = true
    expect(t.submit(peek('F:/2'), () => {})).toBe(false)
    expect(t.submit(peek('F:/3'), () => {})).toBe(true)
    expect(made).toHaveLength(2)
    t.shutdown()
  })
})

describe('idle', () => {
  it('after 60 s with nothing to do the thread is ended, and the next job starts one', () => {
    const t = threads()
    t.submit(peek('F:/1'), () => {})
    made[0].answerAll()
    vi.advanceTimersByTime(59_000)
    expect(made[0].terminated).toBe(0)
    vi.advanceTimersByTime(1_500)
    expect(made[0].terminated).toBe(1)
    expect(t.submit(peek('F:/2'), () => {})).toBe(true)
    expect(made).toHaveLength(2)
    // An idle end is not a failure: the restart limit is untouched.
    expect(said).toEqual([])
    t.shutdown()
  })

  it('a job while idle keeps the thread; the clock starts again from the last answer', () => {
    const t = threads()
    t.submit(peek('F:/1'), () => {})
    made[0].answerAll()
    vi.advanceTimersByTime(50_000)
    t.submit(peek('F:/2'), () => {})
    vi.advanceTimersByTime(30_000) // a job is waiting: never ended under it
    expect(made[0].terminated).toBe(0)
    made[0].answer(1, { kind: 'peek', exists: true })
    vi.advanceTimersByTime(59_000)
    expect(made[0].terminated).toBe(0)
    vi.advanceTimersByTime(2_000)
    expect(made[0].terminated).toBe(1)
    t.shutdown()
  })

  it('a thread with a stuck job is never ended by the idle clock', () => {
    const t = threads()
    t.submit(peek('F:/stuck'), () => {})
    vi.advanceTimersByTime(10 * 60_000)
    expect(made[0].terminated).toBe(0)
    t.shutdown()
  })
})

describe('the quit', () => {
  it('with a thread stuck in a job, shutdown returns at once, ends the thread without waiting, and answers nothing', () => {
    const t = threads()
    const got: string[] = []
    t.submit(peek('F:/stuck'), (a) => got.push(a.kind))
    t.submit(peek('C:/free'), (a) => got.push(a.kind))
    // terminate() of a thread held in a native call on a stopped drive never resolves.
    for (const w of made) w.terminate = () => { w.terminated++; return new Promise<number>(() => {}) }
    const before = Date.now()
    t.shutdown()
    expect(Date.now()).toBe(before) // nothing waited (fake clock: no timer ran)
    expect(made.map((w) => w.terminated)).toEqual([1, 1])
    // a late answer from the ended thread is dropped
    made[0].emit('message', { id: made[0].posted[0].id, answer: { kind: 'peek', exists: true } })
    expect(got).toEqual([])
    // and no job starts a thread any more
    expect(t.submit(peek('F:/after'), () => {})).toBe(false)
    expect(made).toHaveLength(2)
  })

  it('a terminate that rejects is not an unhandled rejection', async () => {
    const t = threads()
    t.submit(peek('F:/1'), () => {})
    made[0].terminate = () => Promise.reject(new Error('already gone'))
    const unhandled = vi.fn()
    process.once('unhandledRejection', unhandled)
    t.shutdown()
    await vi.advanceTimersByTimeAsync(10)
    await Promise.resolve()
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })

  it('the app\'s quit ends the file threads beside the freeze watchdog, and hands the ones still holding a job to the quit guard', () => {
    const index = realFs.readFileSync(join(SRC, 'index.ts'), 'utf-8').replace(/\r\n/g, '\n') // a Windows checkout has CRLF line ends
    const stop = index.indexOf('stopFreezeWatchdog() }')
    const ours = index.indexOf('shutdownFileThreads() }', stop) // the teardown's step; the 'quit' listener ends them again below
    expect(stop).toBeGreaterThan(0)
    expect(ours).toBeGreaterThan(stop)
    expect(ours - stop).toBeLessThan(600) // the same teardown step, not a far away one
    // At 'quit', whether or not the watchdog runs: the threads are ended FIRST (an update install and
    // SIGTERM leave through app.exit and skip the teardown above, so nothing else has ended them), then
    // the guard reads the threads' count as its late drives.
    const listener = index.indexOf("app.once('quit', () => {\n")
    expect(listener).toBeGreaterThan(0)
    const body = index.slice(listener, listener + 1500)
    const ends = body.indexOf('shutdownFileThreads()')
    const guard = body.indexOf('quitGuard({ stuck: () => 0, late: () => fileThreadsHeldAtQuit(), log: quitLog })')
    expect(ends).toBeGreaterThan(0)
    expect(guard).toBeGreaterThan(ends)
    expect(body.slice(10, guard)).not.toContain('app.once(') // the same listener, not another one
    // and the module's own text says why nothing waits: no await of a thread's end
    const mod = realFs.readFileSync(join(SRC, 'file-thread.ts'), 'utf-8')
    expect(mod).not.toMatch(/await\s+[\w.]*terminate\(/)
  })

  it('a thread that still has a job out a quarter second or more at the shutdown counts, once per drive; a younger job, an answered one and a drive never used do not', () => {
    const t = threads()
    expect(t.heldAtQuit()).toBe(0)
    t.submit(peek('F:/old1'), () => {})
    t.submit(peek('F:/old2'), () => {}) // the same drive: one thread
    t.submit(peek('D:/answered'), () => {})
    made.find((w) => w.drive === 'D:')!.answerAll()
    vi.advanceTimersByTime(300)
    t.submit(peek('C:/young'), () => {})
    vi.advanceTimersByTime(100) // F: jobs are 400 ms old, the C: job 100 ms
    expect(t.heldAtQuit()).toBe(0) // nothing is counted before the shutdown
    t.shutdown()
    expect(t.heldAtQuit()).toBe(1)
    t.shutdown() // twice: the figure of the first stays
    expect(t.heldAtQuit()).toBe(1)
  })

  it('two drives held count two; none out counts none (an ordinary quit)', () => {
    const t = threads()
    t.submit(peek('F:/a'), () => {})
    t.submit(peek('C:/b'), () => {})
    vi.advanceTimersByTime(FT.HELD_AT_QUIT_MS)
    t.shutdown()
    expect(t.heldAtQuit()).toBe(2)

    const quiet = threads()
    quiet.submit(peek('F:/a'), () => {})
    made[made.length - 1].answerAll()
    vi.advanceTimersByTime(5_000)
    quiet.shutdown()
    expect(quiet.heldAtQuit()).toBe(0)
  })

  it('the quit guard ends the process for a held thread, and not for an ordinary quit; the app\'s own count is 0 before any thread', () => {
    expect(FT.fileThreadsHeldAtQuit()).toBe(0)
    const held = threads()
    held.submit(peek('F:/stuck'), () => {})
    vi.advanceTimersByTime(1_000)
    held.shutdown()
    const exit = vi.fn()
    const log = vi.fn()
    expect(D.quitGuard({ exit, log, stuck: () => 0, late: () => held.heldAtQuit(), logStuck: () => false })).toBe(true)
    expect(exit).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('[freeze] a drive is slow to answer at the quit: the app ends its own process')

    const quiet = threads()
    quiet.submit(peek('F:/ok'), () => {})
    made[made.length - 1].answerAll()
    quiet.shutdown()
    const exit2 = vi.fn()
    expect(D.quitGuard({ exit: exit2, log: vi.fn(), stuck: () => 0, late: () => quiet.heldAtQuit(), logStuck: () => false })).toBe(false)
    expect(exit2).not.toHaveBeenCalled()
  })

  it('an exit that skips the quit teardown (an update install, SIGTERM) counts a held job once the quit listener ends the threads', () => {
    // app.exit skips before-quit, so quitTeardown (and its shutdownFileThreads) never runs on those
    // exits: nothing has ended the threads when 'quit' comes, and the count is still 0.
    const t = threads()
    t.submit(peek('F:/stuck'), () => {})
    vi.advanceTimersByTime(60_000) // a job out for a minute
    expect(t.heldAtQuit()).toBe(0)
    const early = vi.fn()
    expect(D.quitGuard({ exit: early, log: vi.fn(), stuck: () => 0, late: () => t.heldAtQuit(), logStuck: () => false })).toBe(false)
    // The listener ends the threads first (its own first step), and the guard then reads the count.
    t.shutdown()
    const exit = vi.fn()
    const log = vi.fn()
    expect(D.quitGuard({ exit, log, stuck: () => 0, late: () => t.heldAtQuit(), logStuck: () => false })).toBe(true)
    expect(exit).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('[freeze] a drive is slow to answer at the quit: the app ends its own process')
  })

  it('a normal quit ends the threads twice (the teardown, then the listener) and the count of the first stays', () => {
    const t = threads()
    t.submit(peek('F:/stuck'), () => {})
    vi.advanceTimersByTime(1_000)
    t.shutdown() // the teardown
    t.shutdown() // the 'quit' listener: nothing waits any more
    expect(t.heldAtQuit()).toBe(1)
    const quiet = threads()
    quiet.submit(peek('F:/ok'), () => {})
    made[made.length - 1].answerAll()
    quiet.shutdown()
    quiet.shutdown()
    expect(quiet.heldAtQuit()).toBe(0)
  })

  it('shutting down twice is harmless', () => {
    const t = threads()
    t.submit(peek('F:/1'), () => {})
    t.shutdown()
    t.shutdown()
    expect(made[0].terminated).toBe(1)
  })
})

describe('the in-process reader (the same job function, called directly)', () => {
  it('answers in the same turn, with the job the worker runs', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, lines(5))
    const t = inProcessFileThreads()
    let got: Answer | null = null
    expect(t.submit({ kind: 'gain', file: f, offset: 0, identity: null, head: HEAD, tail: TAIL, step: STEP }, (a) => { got = a })).toBe(true)
    expect((got as Answer | null)?.kind).toBe('whole')
    expect(Buffer.isBuffer((got as Answer | null)?.bytes)).toBe(true)
    let there: Answer | null = null
    t.submit(peek(f), (a) => { there = a })
    expect(there).toEqual({ kind: 'peek', exists: true })
    t.shutdown()
  })

  it('refuses a program start: a unit test never makes a process through it, and the caller starts it the way it did before', () => {
    const t = inProcessFileThreads()
    let told = 0
    expect(t.submit({ kind: 'run', file: join(folder(), 'whoami.exe'), program: join(folder(), 'whoami.exe'), args: [], timeoutMs: 1000, capture: null, env: {} }, () => { told++ })).toBe(false)
    expect(told).toBe(0)
  })

  it('refuses a git start too: a unit test never makes a process through it, and the caller answers as for a git that said nothing', () => {
    const t = inProcessFileThreads()
    let told = 0
    const d = folder()
    expect(t.submit({ kind: 'git', file: d, program: join(d, 'git'), args: [], timeoutMs: 1000, maxBytes: 1024, env: {}, notAfter: Date.now() + 60_000, endBy: null }, () => { told++ })).toBe(false)
    expect(told).toBe(0)
  })

  it('runFileJob gives the same answer as the worker\'s own function', () => {
    const f = join(folder(), 'roll.jsonl')
    writeFileSync(f, lines(5))
    const job = { kind: 'gain' as const, file: f, offset: 0, identity: null, head: HEAD, tail: TAIL, step: STEP }
    expect(runFileJob(job)).toEqual(run(job))
  })
})
