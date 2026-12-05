/**
 * Where the askpass server's socket goes off Windows (2.1.3-beta.26, planning
 * #487; src/main/remote-helper/askpass.ts, socketDir): at a path the askpass
 * and the system both take, whatever the temporary folder is. PR #770's macOS
 * CI failed 67 tests on one error: the temporary folder there (macOS's long
 * /var/folders/... one, with the test run's own folder in it) gave the socket
 * a 108-byte path, past the 103 bytes and a NUL macOS's sun_path holds, so
 * the server never listened (listen EINVAL) and no ssh was given a lease.
 *
 * The broker is told it runs on macOS, and the file system and the server are
 * this file's fakes, so it runs the same on every host, Windows included,
 * where the non-Windows branch never runs by itself (Node on Windows listens
 * on named pipes only): mkdtemp gives each folder a known name, chmod and rm
 * are recorded, and the server refuses a path past macOS's limit as macOS
 * did. The real thing (a real socket in /tmp, its folder's mode, the askpass
 * reaching it) is askpass.test.ts's, off Windows.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import * as path from 'path'
import { ASKPASS_ENDPOINT_ENV, ASKPASS_SOCKET_MAX, ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, type AskpassDeps, type SignInLease } from '../../../src/main/remote-helper/askpass'
import type { SshTarget } from '../../../src/main/remote-helper/ssh-exec'

const h = vi.hoisted(() => ({
  /** Every folder mkdtemp made, in order. */
  made: [] as string[],
  /** Each folder's mode as chmod last set it. */
  modes: new Map<string, number>(),
  /** Every folder rm removed, in order. */
  removed: [] as string[],
  /** Every path a server was asked to listen on, in order. */
  listened: [] as string[],
  /** Every server the broker made, in order: whether it listens, and whether it was closed. */
  servers: [] as Array<{ up: boolean; closed: boolean }>,
  /** How many of the next listens fail, and of the next chmods. */
  failListens: 0,
  failChmods: 0,
  /** macOS's limit on a socket's path: sun_path holds 103 bytes and a NUL. */
  MAC_SOCKET_MAX: 103,
  /** Called once a listen is up, just before the broker is told so (a test's own step in that gap). */
  onReady: null as null | (() => void),
}))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const fake = {
    // mkdtemp's six characters of plain ASCII, known: Q00000, Q00001, ...
    mkdtempSync: (prefix: string) => {
      const dir = `${prefix}Q${String(h.made.length).padStart(5, '0')}`
      h.made.push(dir)
      return dir
    },
    chmodSync: (file: string, mode: number) => {
      if (h.failChmods > 0) {
        h.failChmods--
        throw Object.assign(new Error(`EPERM: operation not permitted, chmod '${file}'`), { code: 'EPERM' })
      }
      h.modes.set(file, mode)
    },
    rmSync: (file: string) => { h.removed.push(file) },
  }
  return { ...real, ...fake, default: { ...real, ...fake } }
})

vi.mock('net', async (importOriginal) => {
  const real = await importOriginal<typeof import('net')>()
  const { EventEmitter } = await import('events')
  /** A server that takes a socket's path as macOS does: past its limit, EINVAL. A Windows pipe is taken as it is. */
  class FakeServer extends EventEmitter {
    up = false
    closed = false
    constructor() {
      super()
      h.servers.push(this)
    }
    listen(endpoint: string, ready: () => void): this {
      h.listened.push(endpoint)
      const refused = h.failListens > 0 || (!endpoint.startsWith('\\\\.\\pipe\\') && Buffer.byteLength(endpoint, 'utf8') > h.MAC_SOCKET_MAX)
      if (h.failListens > 0) h.failListens--
      setImmediate(() => {
        if (refused) this.emit('error', Object.assign(new Error(`listen EINVAL: invalid argument ${endpoint}`), { code: 'EINVAL' }))
        else {
          this.up = true
          h.onReady?.()
          ready()
        }
      })
      return this
    }
    unref(): this { return this }
    close(done?: () => void): this {
      this.closed = true
      setImmediate(() => done?.())
      return this
    }
  }
  const createServer = () => new FakeServer()
  return { ...real, createServer, default: { ...real, createServer } }
})

const T: SshTarget = { host: 'rocky.lan', port: 2222, user: 'dev' }
/** A temporary folder as long as PR #770's macOS CI one (a /var/folders/...
 *  folder with the test run's own folder in it). */
const MAC_TMP = `/var/folders/zz/${'z'.repeat(24)}0000gn/T/ccc-vitest-0123abcd-AbCdEf`

const brokers: AskpassBroker[] = []
afterEach(async () => {
  for (const b of brokers.splice(0)) await b.close()
  h.made.length = 0
  h.modes.clear()
  h.removed.length = 0
  h.listened.length = 0
  h.servers.length = 0
  h.failListens = 0
  h.failChmods = 0
  h.onReady = null
})

/** A broker on macOS for a config that keeps a saved password, so a lease needs only the server. */
function broker(over: Partial<AskpassDeps>): AskpassBroker {
  const b = new AskpassBroker({
    platform: 'darwin',
    program: () => '/opt/aicc/resources/helper/aicc-helper',
    exists: () => true,
    password: () => ({ password: 'correct horse battery staple' }),
    log: () => {},
    ...over,
  })
  brokers.push(b)
  return b
}

/** What a lease answered, as a lease (the test fails with the answer when it was none). */
function asLease(l: Awaited<ReturnType<AskpassBroker['lease']>>): SignInLease {
  if (l === null || 'keyOnly' in l) throw new Error(`no lease: ${JSON.stringify(l)}`)
  return l
}

async function leaseOf(b: AskpassBroker): Promise<SignInLease> {
  return asLease(await b.lease(T, [9, 5]))
}

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')
/** The folder mkdtemp makes n-th (from 0) in `base`, and the socket in a folder. */
const folder = (base: string, n: number) => path.posix.join(base, `aicc-askpass-Q${String(n).padStart(5, '0')}`)
const socket = (dir: string) => path.posix.join(dir, 'askpass.sock')
/** The folders the first two listens make off Windows, and the note a lease gets when the broker was closed under it. */
const dir1 = folder('/tmp', 0)
const dir2 = folder('/tmp', 1)
const closedNote = ASKPASS_TEXT.notSent(ASKPASS_TEXT.noEndpoint('the askpass server was closed while it started'))

describe('the askpass server\'s socket off Windows: a path the askpass and the system both take', () => {
  it('a temporary folder as long as macOS CI\'s: the folder is made in /tmp, 0700, its socket listens there at a path the askpass takes, and the folder goes at close', async () => {
    // The fault as macOS CI met it: a socket in that folder is past macOS's 103 bytes.
    expect(bytes(socket(folder(MAC_TMP, 0)))).toBe(108)
    const b = broker({ tmpdir: () => MAC_TMP })
    const l = await leaseOf(b)
    const dir = folder('/tmp', 0)
    expect(l.env[ASKPASS_ENDPOINT_ENV]).toBe(socket(dir))
    expect(bytes(l.env[ASKPASS_ENDPOINT_ENV])).toBeLessThanOrEqual(ASKPASS_SOCKET_MAX)
    // Nothing is made in the long folder, and only that one path is listened on.
    expect(h.made).toEqual([dir])
    expect(h.listened).toEqual([socket(dir)])
    expect(h.modes.get(dir)).toBe(0o700)
    // The next lease is given the same server; nothing is removed while it runs.
    expect((await leaseOf(b)).env[ASKPASS_ENDPOINT_ENV]).toBe(socket(dir))
    expect(h.made).toHaveLength(1)
    expect(h.removed).toEqual([])
    await b.close()
    expect(h.removed).toEqual([dir])
  })

  it('measured in bytes of UTF-8: a socket path of 99 bytes stays in the temporary folder; one of 100 goes to /tmp, and so does one of fewer characters but more bytes', async () => {
    const fits = `/${'a'.repeat(65)}`
    const over = `/${'a'.repeat(66)}`
    // 34 characters, 67 bytes: u with diaeresis is two bytes of UTF-8.
    const wide = `/${String.fromCodePoint(0xfc).repeat(33)}`
    expect(bytes(socket(folder(fits, 0)))).toBe(ASKPASS_SOCKET_MAX)
    expect(bytes(socket(folder(over, 0)))).toBe(ASKPASS_SOCKET_MAX + 1)
    expect(socket(folder(wide, 0)).length).toBeLessThan(ASKPASS_SOCKET_MAX)
    expect(bytes(socket(folder(wide, 0)))).toBe(ASKPASS_SOCKET_MAX + 1)
    const cases: Array<[string, string]> = [[fits, fits], [over, '/tmp'], [wide, '/tmp']]
    for (const [n, [tmp, base]] of cases.entries()) {
      const l = await leaseOf(broker({ tmpdir: () => tmp }))
      expect(l.env[ASKPASS_ENDPOINT_ENV], tmp).toBe(socket(folder(base, n)))
      expect(bytes(l.env[ASKPASS_ENDPOINT_ENV]), tmp).toBeLessThanOrEqual(ASKPASS_SOCKET_MAX)
      expect(h.modes.get(folder(base, n)), tmp).toBe(0o700)
    }
  })

  it('a temporary folder that is not a full path (TMPDIR can name one): the folder is made in /tmp, since the askpass takes only a full path', async () => {
    const l = await leaseOf(broker({ tmpdir: () => 'tmp' }))
    expect(l.env[ASKPASS_ENDPOINT_ENV]).toBe(socket(folder('/tmp', 0)))
    expect(path.posix.isAbsolute(l.env[ASKPASS_ENDPOINT_ENV])).toBe(true)
  })

  it('a folder whose server did not listen, or whose mode could not be set, is removed at once; the next lease makes its own, which goes at close', async () => {
    const b = broker({ tmpdir: () => MAC_TMP })
    h.failListens = 1
    expect(await b.lease(T, [9, 5])).toEqual({ keyOnly: ASKPASS_TEXT.notSent(ASKPASS_TEXT.noEndpoint(`listen EINVAL: invalid argument ${socket(folder('/tmp', 0))}`)) })
    expect(h.removed).toEqual([folder('/tmp', 0)])
    h.failChmods = 1
    expect(await b.lease(T, [9, 5])).toEqual({ keyOnly: ASKPASS_TEXT.notSent(ASKPASS_TEXT.noEndpoint(`EPERM: operation not permitted, chmod '${folder('/tmp', 1)}'`)) })
    expect(h.removed).toEqual([folder('/tmp', 0), folder('/tmp', 1)])
    const l = await leaseOf(b)
    expect(l.env[ASKPASS_ENDPOINT_ENV]).toBe(socket(folder('/tmp', 2)))
    expect(h.made).toEqual([0, 1, 2].map((n) => folder('/tmp', n)))
    expect(h.listened).toEqual([socket(folder('/tmp', 0)), socket(folder('/tmp', 2))])
    await b.close()
    expect(h.removed).toEqual([0, 1, 2].map((n) => folder('/tmp', n)))
  })

  it('on Windows the server keeps its named pipe whatever the temporary folder: no folder is made', async () => {
    const b = broker({ platform: 'win32', program: () => 'C:\\Program Files\\AI Code Conductor\\resources\\helper\\aicc-helper.exe', tmpdir: () => MAC_TMP })
    const l = await leaseOf(b)
    expect(l.env[ASKPASS_ENDPOINT_ENV]).toMatch(/^\\\\\.\\pipe\\aicc-askpass-[0-9a-f]{32}$/)
    expect(h.listened).toEqual([l.env[ASKPASS_ENDPOINT_ENV]])
    expect(h.made).toEqual([])
    await b.close()
    expect(h.removed).toEqual([])
  })

  // 2.1.3-beta.30 (planning #491, plan step L2, fix round 1): the plain-ASCII
  // rule for the askpass program is the Windows ssh client's (probe P2). An app
  // folder with a letter outside ASCII on macOS or Linux (an accent in a folder
  // under /Applications, in an AppImage's mount) gets password sign-in like any
  // other: ssh is given the program as it is, and no short name is looked up.
  it.each(['darwin', 'linux'] as const)('on %s a program in a folder whose name has a letter outside ASCII is given to ssh as it is, and no short name is looked up', async (platform) => {
    const PROGRAM = `/Applications/J${String.fromCodePoint(0xfc)}rgen's apps/AI Code Conductor.app/Contents/Resources/helper/aicc-helper`
    const shortPath = vi.fn(async () => null)
    const b = broker({ platform, tmpdir: () => MAC_TMP, program: () => PROGRAM, shortPath })
    expect(b.problem()).toBeNull()
    await b.warm()
    const l = await leaseOf(b)
    expect(l.env.SSH_ASKPASS).toBe(PROGRAM)
    expect(l.env.SSH_ASKPASS_REQUIRE).toBe('force')
    expect(shortPath).not.toHaveBeenCalled()
  })

  it('ASKPASS_SOCKET_MAX is the askpass\'s own bound on an endpoint (helper/src/askpass.rs), inside macOS\'s limit and so inside Linux\'s', () => {
    const rs = readFileSync(path.resolve(__dirname, '../../../helper/src/askpass.rs'), 'utf8')
    expect(/p\.file_name\(\)[^\n]*&& endpoint\.len\(\) < (\d+)/.exec(rs)?.[1]).toBe(String(ASKPASS_SOCKET_MAX + 1))
    expect(rs).toContain('pub const SOCKET_NAME: &str = "askpass.sock";')
    expect(ASKPASS_SOCKET_MAX).toBeLessThanOrEqual(h.MAC_SOCKET_MAX)
  })
})

/**
 * close() while a listen is still starting (the independent recheck of planning
 * #487, F1). The app never closes its broker, so this is the tests' and any later
 * caller's: close() finds no server to close, forgets and removes the folder on
 * record, and the listen that was under way then ends on its own, after it.
 */
describe('close() while the server is still starting: an older listen never undoes a newer lease\'s', () => {
  it('an older listen that fails after close() does not take the newer lease\'s folder off the record or forget its server: the folder goes at close, one server serves later leases', async () => {
    const b = broker({ tmpdir: () => MAC_TMP })
    h.failListens = 1
    // The first lease's listen is under way: its folder is made and its server asked to listen.
    const first = b.lease(T, [9, 5])
    expect(h.made).toEqual([dir1])
    await b.close()
    expect(h.removed).toEqual([dir1])
    // A second lease starts its own listen and folder before the first ends.
    const second = b.lease(T, [9, 5])
    expect(h.made).toEqual([dir1, dir2])
    // The first fails now: its lease is told so, and the newer folder is left alone.
    expect(await first).toEqual({ keyOnly: ASKPASS_TEXT.notSent(ASKPASS_TEXT.noEndpoint(`listen EINVAL: invalid argument ${socket(dir1)}`)) })
    expect(h.removed).not.toContain(dir2)
    expect(asLease(await second).env[ASKPASS_ENDPOINT_ENV]).toBe(socket(dir2))
    // A third lease is given the second's server: the first's failure did not forget it.
    expect((await leaseOf(b)).env[ASKPASS_ENDPOINT_ENV]).toBe(socket(dir2))
    expect(h.made).toEqual([dir1, dir2])
    expect(h.servers.map((s) => s.up)).toEqual([false, true])
    // Still on the record, so close removes it and closes the one server kept.
    await b.close()
    expect(h.removed.filter((d) => d === dir2)).toEqual([dir2])
    expect(h.servers.map((s) => s.closed)).toEqual([false, true])
    // And it is forgotten then: a second close removes nothing again.
    await b.close()
    expect(h.removed.filter((d) => d === dir2)).toEqual([dir2])
  })

  it.each(['darwin', 'win32'] as const)('%s: a listen that completes after close() is closed with its own folder, not kept; its lease gets no endpoint, and a later lease\'s server is the one kept', async (platform) => {
    const win = platform === 'win32'
    const b = broker({ platform, tmpdir: () => MAC_TMP, ...(win ? { program: () => 'C:\\Program Files\\AI Code Conductor\\resources\\helper\\aicc-helper.exe' } : {}) })
    // The first lease's listen is under way when close() runs.
    const waiting = b.lease(T, [9, 5])
    expect(h.listened).toHaveLength(1)
    await b.close()
    const later = b.lease(T, [9, 5])
    expect(h.listened).toHaveLength(2)
    // The first listen is up now, after close(): it is closed there (nothing else has), and its lease has no endpoint.
    expect(await waiting).toEqual({ keyOnly: closedNote })
    expect(h.servers).toHaveLength(2)
    expect(h.servers[0]).toMatchObject({ up: true, closed: true })
    // Its folder (off Windows) was removed by close() and is removed with it again; none on Windows.
    expect(h.removed).toEqual(win ? [] : [dir1, dir1])
    const l = asLease(await later)
    expect(l.env[ASKPASS_ENDPOINT_ENV]).toBe(win ? h.listened[1] : socket(dir2))
    expect(h.servers[1]).toMatchObject({ up: true, closed: false })
    await b.close()
    expect(h.servers.map((s) => s.closed)).toEqual([true, true])
    expect(h.removed).toEqual(win ? [] : [dir1, dir1, dir2])
  })
})

/**
 * close() while a lease is under way (the second independent recheck of planning
 * #487, F1 and F2, and the walk of every await in lease(), endpoint(), listen()
 * and close() after it). A lease that began before a close() is never handed out
 * after it, and no folder or server is left that the close() did not take: the
 * app never closes its broker, so these too are the tests' and any later caller's.
 */
describe('close() while a lease is under way: nothing it makes or hands out outlives it', () => {
  /** The leases a broker holds, as the length of each one's password. */
  const heldPasswords = (b: AskpassBroker): number[] =>
    [...(b as unknown as { leases: Map<string, { password: string }> }).leases.values()].map((l) => l.password.length)
  /** What a broker holds for the run, by the question each answer is for (never the answers). */
  const heldAnswers = (b: AskpassBroker): string[] => [...(b as unknown as { held: Map<string, string> }).held.keys()]

  it('a lease that starts while close() waits for the old server keeps its own folder: the old folder is removed, the new one stays and is removed once at the next close', async () => {
    const b = broker({ tmpdir: () => MAC_TMP })
    expect(asLease(await b.lease(T, [9, 5])).env[ASKPASS_ENDPOINT_ENV]).toBe(socket(dir1))
    const closing = b.close()
    const later = b.lease(T, [9, 5])
    // Both settle before anything is asserted, so a failure leaves nothing running into the next test.
    const [, answer] = await Promise.all([closing, later])
    // close() removed the folder of the server it closed, not the newer lease's.
    expect(h.removed).toEqual([dir1])
    expect(asLease(answer).env[ASKPASS_ENDPOINT_ENV]).toBe(socket(dir2))
    expect(h.servers.map((s) => [s.up, s.closed])).toEqual([[true, true], [true, false]])
    // The newer folder is still on the record: the next close removes it, and then it is forgotten.
    await b.close()
    expect(h.removed).toEqual([dir1, dir2])
    expect(h.servers.map((s) => s.closed)).toEqual([true, true])
    await b.close()
    expect(h.removed).toEqual([dir1, dir2])
  })

  it.each(['darwin', 'win32'] as const)('%s: close() runs after the listen is up and before the lease resumes: the lease gets no endpoint and none is kept, with no password in it', async (platform) => {
    const win = platform === 'win32'
    const b = broker({ platform, tmpdir: () => MAC_TMP, ...(win ? { program: () => 'C:\\Program Files\\AI Code Conductor\\resources\\helper\\aicc-helper.exe' } : {}) })
    // The step in that gap: a close() queued as the listen ends, ahead of the lease's own resuming.
    let closing: Promise<void> = Promise.resolve()
    h.onReady = () => {
      h.onReady = null
      queueMicrotask(() => { closing = b.close() })
    }
    const answer = await b.lease(T, [9, 5])
    await closing
    expect(answer).toEqual({ keyOnly: closedNote })
    // close() did its work on that server, and the lease kept nothing after it.
    expect(h.servers).toHaveLength(1)
    expect(h.servers[0]).toMatchObject({ up: true, closed: true })
    expect(h.removed).toEqual(win ? [] : [dir1])
    expect(heldPasswords(b)).toEqual([])
  })

  it('a lease that waits for its ssh configuration (a jump host check) when close() runs starts no server and makes no folder', async () => {
    let answer: (jump: boolean) => void = () => {}
    const b = broker({ tmpdir: () => MAC_TMP, jump: () => new Promise<boolean>((resolve) => { answer = resolve }) })
    const waiting = b.lease(T, [9, 5])
    await b.close()
    answer(false)
    expect(await waiting).toEqual({ keyOnly: closedNote })
    // Nothing was started for the lease that close() had ended, so nothing is left for a later close().
    expect(h.made).toEqual([])
    expect(h.listened).toEqual([])
    expect(h.servers).toEqual([])
    expect(heldPasswords(b)).toEqual([])
  })

  it('a lease that waits for the askpass program\'s short name when close() runs starts no server and makes no folder', async () => {
    const LONG = `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`
    const SHORT = 'C:\\Users\\JRGEN~1\\AppData\\Local\\Programs\\AICODE~1\\RESOUR~1\\helper\\AICC-H~1.EXE'
    let found: (s: string) => void = () => {}
    const b = broker({ tmpdir: () => MAC_TMP, program: () => LONG, needsAsciiProgram: true, shortPath: () => new Promise<string>((resolve) => { found = resolve }) })
    // The lookup the start-up began; the lease waits for it.
    expect(b.problem()).toBe(ASKPASS_TEXT.nonAscii)
    const waiting = b.lease(T, [9, 5])
    await b.close()
    found(SHORT)
    expect(await waiting).toEqual({ keyOnly: closedNote })
    expect(h.made).toEqual([])
    expect(h.listened).toEqual([])
    expect(h.servers).toEqual([])
    expect(heldPasswords(b)).toEqual([])
  })

  it('an answer the user types after close() is not kept for the run, though they ticked Keep: the dialog was open when close() cleared what was kept', async () => {
    let typed: (r: { answer: string; keep: boolean }) => void = () => {}
    const b = broker({ password: () => ({ none: true }), ask: () => new Promise((resolve) => { typed = resolve }) })
    // The user is at that machine (its asking window), so ssh's password prompt opens a dialog.
    b.asking(T)
    const l = asLease(await b.lease(T, [9, 5]))
    const prompt = Buffer.from(`${T.user}@${T.host}'s password: `, 'utf8').toString('hex')
    const reply = b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${prompt}`)
    await new Promise((resolve) => setImmediate(resolve))
    // close() runs while the dialog is open; they answer it after, with Keep ticked.
    await b.close()
    typed({ answer: 'typed after close', keep: true })
    expect(await reply).toBe('no\n')
    expect(heldAnswers(b)).toEqual([])
  })
})
