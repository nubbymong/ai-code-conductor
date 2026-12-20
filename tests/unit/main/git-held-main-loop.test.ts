/**
 * A git that is held delays only its own answer (GITS42 pull request 1, 2.1.3-beta.42, #826).
 *
 * The measure behind it: on beta.41 one start of git.exe held the whole window 14.1 s and 22.5 s, on a PC
 * 80 to 97 % busy. Here the file threads are the app's own (src/main/file-thread.ts, one thread per drive and
 * one more for git on each), with stand-ins for the worker threads: the git lane is held for 3 s of fake time
 * while the main loop goes on ticking, a read of the same drive and a program start on it answer meanwhile,
 * and what asked for git is told when git answers, or told that git said nothing. No process is started:
 * child_process is a trap, and no worker thread is made.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ started: [] as string[] }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const trap = (name: string) => (...a: unknown[]) => { h.started.push(`${name}(${String(a[0])})`); throw new Error(`${name} was called on the main thread`) }
  const patched = { ...real, spawn: trap('spawn'), spawnSync: trap('spawnSync'), execFile: trap('execFile'), execFileSync: trap('execFileSync'), exec: trap('exec'), execSync: trap('execSync') }
  return { ...patched, default: patched }
})

import { createFileThreads, MAX_WAITING_JOBS, type FileAnswer, type FileJob, type WorkerLike } from '../../../src/main/file-thread'
import { defaultGitRun } from '../../../src/main/github/session/repo-detector'
import { readLocalGitState } from '../../../src/main/github/session/local-git-reader'
import { isGitNotAnswered } from '../../../src/main/github/session/git-not-answered'
import { GIT_QUEUE_WAIT_MS, GIT_RUN_LIMIT_MS, GIT_ANSWER_MARGIN_MS } from '../../../src/main/git-on-file-thread'

afterEach(() => { vi.useRealTimers(); h.started.length = 0 })

/** A worker thread that answers a read and a program start at once, and holds every git until the test lets it go. */
class Lane implements WorkerLike {
  posted: Array<{ id: number; job: FileJob }> = []
  terminated = 0
  private handlers = new Map<string, Array<(v: unknown) => void>>()
  constructor(readonly drive: string, readonly holdsGit: boolean) {}
  postMessage(m: { id: number; job: FileJob }): void {
    this.posted.push(m)
    if (this.holdsGit) return
    const answer: FileAnswer = m.job.kind === 'run' ? { kind: 'ran', code: 0, text: '' } : { kind: 'peek', exists: true }
    queueMicrotask(() => this.emit('message', { id: m.id, answer }))
  }
  on(event: 'message' | 'error' | 'exit', fn: (value: unknown) => void): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn])
    return this
  }
  unref(): void {}
  terminate(): Promise<number> { this.terminated++; return Promise.resolve(0) }
  emit(event: string, v?: unknown): void { for (const fn of this.handlers.get(event) ?? []) fn(v) }
  answer(n: number, answer: FileAnswer): void { this.emit('message', { id: this.posted[n].id, answer }) }
}

function appThreads() {
  const lanes: Lane[] = []
  const threads = createFileThreads({
    startWorker: (drive) => { const l = new Lane(drive, drive.startsWith('git:')); lanes.push(l); return l },
    driveOf: (p) => p.split('/')[0],
    log: () => {},
  })
  return { threads, lanes, git: () => lanes.find((l) => l.drive.startsWith('git:')) }
}

const run = (threads: ReturnType<typeof appThreads>['threads']) => defaultGitRun({ platform: 'linux', env: { PATH: '/usr/bin' }, isFile: (p) => p === '/usr/bin/git', threads: () => threads })
const ACL_TOOL = ['ica', 'cls.exe'].join('')

describe('a git that is held for 3 s: the main loop goes on, and a read and a program start on the same drive answer meanwhile', () => {
  it('the loop ticks every 100 ms for the 3 s, a peek and a run answer in their own turns, and git answers when it ends', async () => {
    vi.useFakeTimers()
    const { threads, git } = appThreads()
    let ticks = 0
    const loop = setInterval(() => { ticks++ }, 100)
    let gitAnswer: unknown = 'pending'
    void run(threads)('F:/repo', ['status', '--porcelain']).then((v) => { gitAnswer = v }, (e: unknown) => { gitAnswer = e })
    await vi.advanceTimersByTimeAsync(0)
    expect(git()?.posted).toHaveLength(1) // the git is out, and held

    const meanwhile: string[] = []
    expect(threads.submit({ kind: 'peek', file: 'F:/a/settings.json' }, (a) => meanwhile.push(a.kind))).toBe(true)
    expect(threads.submit({ kind: 'run', file: `F:/Windows/${ACL_TOOL}`, program: `F:/Windows/${ACL_TOOL}`, args: [], timeoutMs: 5000, capture: null, env: {}, notAfter: Date.now() + 60_000 }, (a) => meanwhile.push(a.kind))).toBe(true)
    await vi.advanceTimersByTimeAsync(3000)
    expect(ticks).toBe(30)
    expect(meanwhile.sort()).toEqual(['peek', 'ran'])
    expect(gitAnswer).toBe('pending')

    git()!.answer(0, { kind: 'git', code: 0, bytes: Buffer.from('main\n'), text: '', error: null })
    await vi.advanceTimersByTimeAsync(0)
    expect(gitAnswer).toBe('main\n')
    clearInterval(loop)
    expect(h.started).toEqual([])
    threads.shutdown()
  })

  it('a git of another drive is not held by it', async () => {
    vi.useFakeTimers()
    const { threads, lanes } = appThreads()
    void run(threads)('F:/held', ['status'])
    let other: unknown = 'pending'
    void run(threads)('C:/other', ['status']).then((v) => { other = v })
    await vi.advanceTimersByTimeAsync(0)
    const c = lanes.find((l) => l.drive === 'git:C:')!
    c.answer(0, { kind: 'git', code: 0, bytes: Buffer.from('ok'), text: '', error: null })
    await vi.advanceTimersByTimeAsync(0)
    expect(other).toBe('ok')
    threads.shutdown()
  })

  it('a git that never ends is given up at the queue wait, its limit and a margin: the caller is told git said nothing, and nothing is started here', async () => {
    vi.useFakeTimers()
    const { threads } = appThreads()
    let told: unknown = 'pending'
    void run(threads)('F:/repo', ['status']).then(() => { told = 'answered' }, (e: unknown) => { told = e })
    await vi.advanceTimersByTimeAsync(GIT_QUEUE_WAIT_MS + GIT_RUN_LIMIT_MS + GIT_ANSWER_MARGIN_MS - 1)
    expect(told).toBe('pending')
    await vi.advanceTimersByTimeAsync(2)
    expect(isGitNotAnswered(told)).toBe(true)
    expect(h.started).toEqual([])
    threads.shutdown()
  })

  it('the queue full: the 65th git on a drive is refused and told as git saying nothing, and a read of that drive still goes', async () => {
    vi.useFakeTimers()
    const { threads } = appThreads()
    const out: unknown[] = []
    for (let i = 0; i < MAX_WAITING_JOBS; i++) void run(threads)('F:/repo', ['log', `-${i + 1}`]).then(() => {}, (e: unknown) => { out.push(e) })
    await vi.advanceTimersByTimeAsync(0)
    expect(out).toEqual([])
    let refused: unknown = 'pending'
    void run(threads)('F:/repo', ['status']).then(() => { refused = 'answered' }, (e: unknown) => { refused = e })
    await vi.advanceTimersByTimeAsync(0)
    expect(isGitNotAnswered(refused)).toBe(true)
    const got: string[] = []
    expect(threads.submit({ kind: 'peek', file: 'F:/a' }, (a) => got.push(a.kind))).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(got).toEqual(['peek'])
    expect(h.started).toEqual([])
    threads.shutdown()
  })

  it('a thread that dies with a git out: the caller is told git said nothing, and the next git starts a new thread', async () => {
    vi.useFakeTimers()
    const { threads, lanes } = appThreads()
    let told: unknown = 'pending'
    void run(threads)('F:/repo', ['status']).then(() => { told = 'answered' }, (e: unknown) => { told = e })
    await vi.advanceTimersByTimeAsync(0)
    lanes.find((l) => l.drive === 'git:F:')!.emit('exit', 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(isGitNotAnswered(told)).toBe(true)
    void run(threads)('F:/repo', ['status'])
    await vi.advanceTimersByTimeAsync(0)
    expect(lanes.filter((l) => l.drive === 'git:F:')).toHaveLength(2)
    expect(h.started).toEqual([])
    threads.shutdown()
  })

  it('the app quitting with a git out: the thread is ended without waiting for it, and what asks afterwards is told git said nothing', async () => {
    vi.useFakeTimers()
    const { threads, git } = appThreads()
    void run(threads)('F:/repo', ['status']).catch(() => {})
    await vi.advanceTimersByTimeAsync(300)
    threads.shutdown()
    expect(git()!.terminated).toBe(1)
    await expect(run(threads)('F:/repo', ['log'])).rejects.toSatisfy(isGitNotAnswered)
    expect(h.started).toEqual([])
  })
})

describe('the Local Git look: five gits a look, the same look asked again while the first is out joins it', () => {
  it('a look that is still out when the next poll (15 s later) comes sends no second set of five, and a look that git did not answer is told as git saying nothing', async () => {
    vi.useFakeTimers()
    const { threads, git } = appThreads()
    const look = () => readLocalGitState('F:/repo', run(threads)).then((v) => v, (e: unknown) => e)
    const first = look()
    await vi.advanceTimersByTimeAsync(15_000) // the next poll
    const second = look()
    await vi.advanceTimersByTimeAsync(0)
    expect(git()!.posted).toHaveLength(1) // one git for both looks: the second joined the first's rev-parse
    // Past the first look's wait for its first git, both are told git said nothing: the section keeps what it had.
    await vi.advanceTimersByTimeAsync(GIT_QUEUE_WAIT_MS + GIT_RUN_LIMIT_MS + GIT_ANSWER_MARGIN_MS)
    expect(isGitNotAnswered(await first)).toBe(true)
    expect(isGitNotAnswered(await second)).toBe(true)
    expect(git()!.posted).toHaveLength(1) // not two looks of five
    expect(h.started).toEqual([])
    threads.shutdown()
  })
})
