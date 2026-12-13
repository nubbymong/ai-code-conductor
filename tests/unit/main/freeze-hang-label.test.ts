// 2.1.3-beta.37 (crash recovery phase 1, part 1): the main thread writes a
// label (call, file, drive) to shared memory before each sync file call and
// program run, and the operations around it, so the watchdog's worker can
// name what main is doing while main is held. Stand-in module objects (no
// file is read, no program started), the worker's own reader over the same
// shared memory, and the worker's coordinator with stand-in io workers: a
// stand-in call "holds" main by running the coordinator's looks from inside
// itself, with the beat still. Nothing but a base name and a drive ever
// leaves the main thread (G1).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const ops = await import('../../../src/main/main-thread-ops')
const T = await import('../../../src/main/main-thread-timing')
const C = await import('../../../src/main/sync-call-counts')

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
type Label = { call: string; file: string; drive: string; ops: Array<{ label: string; drive: string }>; depth: number }
type Io = { drive: string; jobs: Array<Record<string, unknown>>; terminated: boolean; onAnswer: (m: unknown) => void }
const W = createRequire(join(SRC, 'x.js'))('./freeze-watchdog-worker.cjs') as {
  readHangLabel: (i32: Int32Array, u16: Uint16Array, calls: string[]) => Label | null
  createCoordinator: (deps: Record<string, unknown>) => { start(): void; look(): void; onMessage(m: unknown): void; stop(): void }
  HANG_LABEL: Record<string, number>
}

let sab: SharedArrayBuffer
let i32: Int32Array
let u16: Uint16Array
const label = () => W.readHangLabel(i32, u16, [...T.FS_SYNC])

beforeEach(() => {
  ops._resetMainThreadOpsForTest()
  T._resetMainThreadTimingForTest()
  C._resetSyncCountsForTest()
  sab = new SharedArrayBuffer(ops.HANG_LABEL_BYTES)
  i32 = new Int32Array(sab, 0, ops.HANG_LABEL.ints)
  u16 = new Uint16Array(sab, ops.HANG_LABEL.ints * 4, ops.HANG_LABEL.units)
  ops.attachHangLabel(sab)
})
afterEach(() => {
  ops._resetMainThreadOpsForTest()
  T._resetMainThreadTimingForTest()
  C._resetSyncCountsForTest()
})

describe('the layout', () => {
  it('main and the worker read the same layout', () => {
    expect({ ...W.HANG_LABEL }).toEqual({ ...ops.HANG_LABEL })
    const L = ops.HANG_LABEL
    expect(L.callDriveAt).toBe(L.callFileAt + L.fileUnits)
    expect(L.opsAt).toBe(L.callDriveAt + L.driveUnits)
    expect(L.opStride).toBe(L.opUnits + L.driveUnits)
    expect(L.units).toBe(L.opsAt + L.opSlots * L.opStride)
    expect(L.opDriveLen).toBe(L.opLen + L.opSlots)
    expect(L.opDriveLen + L.opSlots).toBeLessThanOrEqual(L.ints)
    // The late count has a slot of its own, after the operations' slots.
    expect(L.late).toBeGreaterThanOrEqual(L.opDriveLen + L.opSlots)
    expect(L.late).toBeLessThan(L.ints)
    const slots = [L.beat, L.seq, L.depth, L.flags, L.stuck, L.logStuck, L.call, L.callFileLen, L.callDriveLen, L.late]
    expect(new Set(slots).size).toBe(slots.length)
  })
})

describe('the drive rule', () => {
  it('Windows: a drive letter, a share, the long-path forms, a relative path on the start folder\'s drive', () => {
    expect(ops.driveOf('F:\\data\\CONFIG\\settings.json', 'win32')).toBe('F:')
    expect(ops.driveOf('f:/data/x', 'win32')).toBe('F:')
    expect(ops.driveOf('\\\\server\\share\\a\\b.json', 'win32')).toBe('\\\\server\\share')
    expect(ops.driveOf('//server/share/a', 'win32')).toBe('\\\\server\\share')
    expect(ops.driveOf('\\\\?\\D:\\very\\long', 'win32')).toBe('D:')
    expect(ops.driveOf('\\\\?\\UNC\\nas\\backup\\x', 'win32')).toBe('\\\\nas\\backup')
    expect(ops.driveOf('/C:/Users/x/file.txt', 'win32')).toBe('C:')
    const start = ops.driveOf('relative\\file.json', 'win32')
    expect(ops.driveOf('other.json', 'win32')).toBe(start)
    expect(ops.driveOf('\\\\server\\' + 'z'.repeat(80), 'win32').length).toBeLessThanOrEqual(40)
  })

  it('macOS and Linux: a mounted volume, else /', () => {
    expect(ops.driveOf('/Volumes/Work Disk/project/a.json', 'darwin')).toBe('/Volumes/Work Disk')
    expect(ops.driveOf('/mnt/data/x', 'linux')).toBe('/mnt/data')
    expect(ops.driveOf('/media/ann/usb/x', 'linux')).toBe('/media/ann/usb')
    expect(ops.driveOf('/run/media/ann/usb/x', 'linux')).toBe('/run/media/ann/usb')
    expect(ops.driveOf('/net/host/x', 'darwin')).toBe('/net/host')
    expect(ops.driveOf('/home/ann/.config/x', 'linux')).toBe('/')
    expect(ops.driveOf('/Users/ann/Library/x', 'darwin')).toBe('/')
  })

  it('the base name is programBaseName\'s rule, without its default', () => {
    for (const p of ['C:\\a\\b\\settings.json', '/x/y/z.txt', 'plain.json', 'a/b\\c.json', 'C:\\dir\\']) {
      const expected = ops.programBaseName(p) === 'a program' ? '' : ops.programBaseName(p)
      expect(ops.baseNameOf(p)).toBe(expected)
    }
  })
})

describe('the label a sync file call writes', () => {
  it('is written before the call and gone after it; a name with a space, an accent and an apostrophe comes back whole', () => {
    const seen: Array<Label | null> = []
    const fs = { readFileSync: (_p: string) => { seen.push(label()); return 'x' } }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    const name = "Ann's café notes.json"
    expect(fs.readFileSync(`F:\\Users\\Ann\\${name}`)).toBe('x')
    expect(seen[0]).toMatchObject({ call: 'readFileSync', file: name, drive: 'F:' })
    expect(label()).toMatchObject({ call: '', file: '', drive: '' })
  })

  it('a call that throws clears it all the same, and the error goes on', () => {
    const fs = { writeFileSync: (_p: string) => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }) } }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    expect(() => fs.writeFileSync('D:\\x\\state.json')).toThrow('EBUSY')
    expect(label()?.call).toBe('')
  })

  it('a call on a descriptor names the file its openSync opened, until closeSync', () => {
    const seen: Array<Label | null> = []
    const fs = {
      openSync: (_p: string) => 7,
      fsyncSync: (_fd: number) => { seen.push(label()) },
      closeSync: (_fd: number) => { seen.push(label()) },
    }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    const fd = fs.openSync('F:\\data\\session-state.json')
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fs.fsyncSync(fd)
    expect(seen.map((l) => [l?.call, l?.file, l?.drive])).toEqual([
      ['fsyncSync', 'session-state.json', 'F:'],
      ['closeSync', 'session-state.json', 'F:'],
      ['fsyncSync', '', ''],
    ])
  })

  it('a call a call makes keeps the outer one\'s label', () => {
    const seen: Array<Label | null> = []
    const fs: Record<string, (...a: unknown[]) => unknown> = {}
    fs.openSync = () => 3
    fs.readSync = () => { seen.push(label()); return 0 }
    fs.closeSync = () => undefined
    fs.readFileSync = (p: unknown) => { const fd = fs.openSync(p) as number; fs.readSync(fd); fs.closeSync(fd); return '' }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    fs.readFileSync('E:\\cache\\big.json')
    expect(seen[0]).toMatchObject({ call: 'readFileSync', file: 'big.json', drive: 'E:' })
  })

  it('the operations around it, outermost first, and a program run with its drive', () => {
    const seen: Array<Label | null> = []
    const cp = { spawnSync: (..._a: unknown[]) => { seen.push(label()); return { status: 0 } } }
    T.installMainThreadTiming({ childProcess: cp, platform: 'win32' })
    const endA = ops.noteMainThreadOp('ipc config:save')
    const endB = ops.noteMainThreadOp('write of settings.json')
    cp.spawnSync('D:\\tools\\bin\\tool.exe', ['--x'])
    endB()
    endA()
    expect(seen[0]?.ops).toEqual([
      { label: 'ipc config:save', drive: '' },
      { label: 'write of settings.json', drive: '' },
      { label: 'run of tool.exe', drive: 'D:' },
    ])
    expect(label()?.ops).toEqual([])
  })

  it('a program run\'s drive: its own full path, else its working folder, else its first full-path argument', () => {
    expect(T.runDriveOf('spawn', ['C:\\bin\\git.exe', [], { cwd: 'E:\\repo' }], 'win32')).toBe('C:')
    expect(T.runDriveOf('spawn', ['git', ['status'], { cwd: 'E:\\repo' }], 'win32')).toBe('E:')
    expect(T.runDriveOf('spawn', ['git', ['-C', 'G:\\repo', 'status']], 'win32')).toBe('G:')
    expect(T.runDriveOf('spawn', ['git', ['status']], 'win32')).toBe('')
    expect(T.runDriveOf('exec', ['"C:\\Program Files\\x\\y.exe" --a', { cwd: 'D:\\w' }], 'win32')).toBe('C:')
  })

  it('more than four operations deep: the depth counts on, the slots keep the first four, and each end takes its own off', () => {
    const ends = ['a', 'b', 'c', 'd', 'e', 'f'].map((l) => ops.noteMainThreadOp(`op ${l}`))
    expect(label()?.depth).toBe(6)
    expect(label()?.ops.map((o) => o.label)).toEqual(['op a', 'op b', 'op c', 'op d'])
    for (const end of ends.reverse()) end()
    expect(label()?.depth).toBe(0)
  })

  it('an op that ends out of order takes the ones above it off and never brings one back', () => {
    const endA = ops.noteMainThreadOp('outer')
    const endB = ops.noteMainThreadOp('inner')
    endA()
    expect(label()?.depth).toBe(0)
    endB()
    expect(label()?.depth).toBe(0)
  })

  it('the call is read under its sequence counter: a read while a write is under way is not taken', () => {
    Atomics.add(i32, ops.HANG_LABEL.seq, 1)
    expect(label()).toBeNull()
    Atomics.add(i32, ops.HANG_LABEL.seq, 1)
    expect(label()).not.toBeNull()
  })
})

describe('G1: nothing but a base name and a drive leaves the main thread', () => {
  it('a folder named SECRET-FOLDER and an argument stay out of the shared memory, every line, the heartbeat and the counts', () => {
    C.setSyncCountsOn(true)
    let t = 1_000_000
    const appended: string[] = []
    const puts: string[] = []
    const co = W.createCoordinator({
      shared: i32, calls: [...T.FS_SYNC], now: () => t, post: () => {}, platform: 'win32',
      logDir: 'L:\\logs', logDrive: 'L:', heartbeatPath: 'H:\\run\\hang-heartbeat.json', heartbeatDrive: 'H:',
      watched: [{ drive: 'L:', folder: 'L:\\logs' }, { drive: 'H:', folder: 'H:\\run' }], app: '2.1.3', pid: 42, startedAt: t, stackOff: 'a stable build',
      makeIo: (_drive: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Record<string, unknown>) => {
          if (job.op === 'append') appended.push(String(job.line))
          if (job.op === 'put') puts.push(String(job.text))
          onAnswer({ id: job.id, ok: true })
        },
        terminate: () => {},
      }),
    })
    co.start()
    const buffers: string[] = []
    // "Main is held" inside each call: the worker looks 12 times, the beat still.
    const holdInside = () => {
      Atomics.add(i32, ops.HANG_LABEL.beat, 1)
      t += 250
      co.look()
      for (let i = 0; i < 12; i++) { t += 250; co.look() }
      buffers.push(String.fromCharCode(...new Uint16Array(sab, ops.HANG_LABEL.ints * 4)))
    }
    const fs = {
      readFileSync: (_p: string) => { holdInside(); return '' },
      openSync: (_p: string) => 9,
      fsyncSync: (_fd: number) => { holdInside() },
    }
    const cp = { spawnSync: (..._a: unknown[]) => { holdInside(); return { status: 0 } } }
    T.installMainThreadTiming({ fs, childProcess: cp, platform: 'win32' })
    const end = ops.noteMainThreadOp('write of settings.json')
    fs.readFileSync('F:\\Users\\Ann\\SECRET-FOLDER\\settings.json')
    fs.fsyncSync(fs.openSync('F:\\SECRET-FOLDER\\state.json'))
    cp.spawnSync('C:\\SECRET-FOLDER\\bin\\tool.exe', ['--token=SECRET-ARG'], { cwd: 'E:\\SECRET-FOLDER' })
    end()
    const counts = C.takeSyncCountsLine('2.1.3') ?? ''
    const all = [...buffers, ...appended, ...puts, counts].join('\n')
    const hangs = appended.filter((l) => l.includes('"kind":"hang"')).map((l) => JSON.parse(l))
    expect(hangs.map((h) => [h.call, h.file, h.drive, h.ops])).toEqual([
      ['readFileSync', 'settings.json', 'F:', ['write of settings.json']],
      ['fsyncSync', 'state.json', 'F:', ['write of settings.json']],
      ['', '', 'C:', ['write of settings.json', 'run of tool.exe']],
    ])
    expect(puts.some((p) => p.includes('"stall"'))).toBe(true)
    expect(counts).toContain('settings.json')
    expect(all).not.toContain('SECRET-FOLDER')
    expect(all).not.toContain('SECRET-ARG')
    expect(all).not.toContain('Users')
    co.stop()
  })
})

describe('G2: an error box waiting on the user flags the label', () => {
  it('the flag is up while showErrorBox runs, down after, even when it throws; the span is kept for the freeze record', () => {
    const seen: number[] = []
    const dialog = {
      showErrorBox: (title: string, _text: string) => {
        seen.push(Atomics.load(i32, ops.HANG_LABEL.flags) & ops.HANG_LABEL.userWait)
        if (title === 'throw') throw new Error('x')
      },
    }
    expect(T.installUserWaitFlag(dialog)).toBe(true)
    // Twice is once.
    expect(T.installUserWaitFlag(dialog)).toBe(true)
    const t0 = Date.now()
    dialog.showErrorBox('a', 'b')
    expect(() => dialog.showErrorBox('throw', 'b')).toThrow('x')
    expect(seen).toEqual([ops.HANG_LABEL.userWait, ops.HANG_LABEL.userWait])
    expect(Atomics.load(i32, ops.HANG_LABEL.flags) & ops.HANG_LABEL.userWait).toBe(0)
    expect(ops.userWaitedDuring(t0 - 1, Date.now() + 1)).toBe(true)
    expect(ops.userWaitedDuring(t0 - 10_000, t0 - 5_000)).toBe(false)
  })

  it('no dialog, or one whose showErrorBox cannot be replaced: false', () => {
    expect(T.installUserWaitFlag(null)).toBe(false)
    expect(T.installUserWaitFlag({})).toBe(false)
    const frozen = Object.freeze({ showErrorBox: () => {} })
    expect(T.installUserWaitFlag(frozen)).toBe(false)
    // An export that is only a getter cannot be replaced either.
    const getter = Object.defineProperty({}, 'showErrorBox', { get: () => () => {}, enumerable: true })
    expect(T.installUserWaitFlag(getter)).toBe(false)
  })

  it('a wrap that did not take says so once in the log; one that did, nothing', () => {
    const log = vi.fn()
    // Not installed at all.
    expect(T.reportUserWaitFlag(log)).toBe(false)
    expect(log).toHaveBeenCalledTimes(1)
    log.mockClear()
    // Did not take: an error box left open is still recorded as a freeze, and the line says so.
    T.installUserWaitFlag(Object.freeze({ showErrorBox: () => {} }))
    expect(T.reportUserWaitFlag(log)).toBe(false)
    expect(log).toHaveBeenCalledTimes(1)
    expect(String(log.mock.calls[0][0])).toBe('[freeze] the error box could not be wrapped: a wait on the user is recorded as a freeze')
    log.mockClear()
    // Took.
    T.installUserWaitFlag({ showErrorBox: () => {} })
    expect(T.reportUserWaitFlag(log)).toBe(true)
    expect(log).not.toHaveBeenCalled()
    // A later install that does not take is what it says: false again. A log that throws never stops the start.
    T.installUserWaitFlag(null)
    let said = 0
    expect(T.reportUserWaitFlag(() => { said++; throw new Error('log gone') })).toBe(false)
    expect(said).toBe(1)
  })
})
