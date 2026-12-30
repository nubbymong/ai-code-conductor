/**
 * git started from the file thread, never on the main thread (GITS42 pull request 1, 2.1.3-beta.42, #826).
 *
 * The measure behind it: the app's own freeze records of beta.41 hold 14.1 s and 22.5 s in ONE start of
 * git.exe each (a PC 80 to 97 % busy; the app's own processor time 141 and 31 ms), and 37.3 s in one start
 * on 13 Dec. A process is made on the thread that calls spawn, so an asynchronous spawn still holds the
 * main thread for as long as Windows takes to start the program. The file thread's job `git`
 * (src/main/file-thread-worker.cjs) starts it on a thread of its own, on a lane of its own per drive.
 *
 * runGitOnFileThread (src/main/git-on-file-thread.ts) is the main side of it. Unlike
 * startProgramOnFileThread (run-on-file-thread.ts, which answers null so its caller starts the access-list
 * program itself), it NEVER starts git when the thread refuses or does not answer: every caller of git has
 * an answer for "git said nothing". It also joins a question that is asked again while the first is out.
 *
 * The thread here is a stand-in the test holds, and child_process is a trap that fails a test that starts
 * any program: no process is made.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { join, resolve } from 'node:path'

const h = vi.hoisted(() => ({ started: [] as string[] }))
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const trap = (name: string) => (...a: unknown[]) => { h.started.push(`${name}(${String(a[0])})`); throw new Error(`${name} was called: no program is started in this file`) }
  const patched = { ...real, spawn: trap('spawn'), spawnSync: trap('spawnSync'), execFile: trap('execFile'), execFileSync: trap('execFileSync'), exec: trap('exec'), execSync: trap('execSync'), fork: trap('fork') }
  return { ...patched, default: patched }
})

import {
  runGitOnFileThread, GIT_QUEUE_WAIT_MS, GIT_RUN_LIMIT_MS, GIT_OUTPUT_MAX_BYTES, GIT_ANSWER_MARGIN_MS, gitNotAnswered,
  type GitRunRequest,
} from '../../../src/main/git-on-file-thread'
import type { FileAnswer, FileJob, FileThreads } from '../../../src/main/file-thread'

afterEach(() => { vi.useRealTimers(); h.started.length = 0 })

type GitJob = Extract<FileJob, { kind: 'git' }>
type Sent = { job: GitJob; done: (a: FileAnswer) => void }
function held(how: 'take' | 'refuse' | 'throw' = 'take'): FileThreads & { sent: Sent[] } {
  const t = {
    sent: [] as Sent[],
    submit(job: FileJob, done: (a: FileAnswer) => void): boolean {
      if (how === 'throw') throw new Error('the threads are gone')
      if (how === 'refuse') return false
      if (job.kind === 'git') t.sent.push({ job, done })
      return true
    },
    shutdown(): void { /* nothing runs */ },
  }
  return t
}
const GIT = resolve(join('tools', process.platform === 'win32' ? 'git.exe' : 'git'))
const REPO = resolve(join('work', 'repo'))
const base = { program: GIT, args: ['status', '--porcelain'], cwd: REPO, timeoutMs: GIT_RUN_LIMIT_MS, maxBytes: GIT_OUTPUT_MAX_BYTES, env: { PATH: '/bin', Odd: 'x y' } }
const ask = (t: FileThreads, over: Partial<GitRunRequest> = {}) => runGitOnFileThread({ ...base, ...over, threads: () => t })
const exited = (code: number, out = '', err = ''): FileAnswer => ({ kind: 'git', code, bytes: Buffer.from(out), text: err, error: null })
const failed = (error: string): FileAnswer => ({ kind: 'git', code: null, bytes: Buffer.alloc(0), text: '', error })

describe('runGitOnFileThread: what is sent', () => {
  it('sends one git job: the program by absolute path, its arguments, the working folder (which names the lane), the limits, the environment', async () => {
    const t = held()
    const before = Date.now()
    const p = ask(t)
    expect(t.sent).toHaveLength(1)
    const { notAfter, ...rest } = t.sent[0].job
    expect(rest).toEqual({ kind: 'git', file: REPO, program: GIT, args: ['status', '--porcelain'], timeoutMs: 30_000, maxBytes: 16 * 1024 * 1024, env: { PATH: '/bin', Odd: 'x y' }, endBy: null })
    expect(notAfter).toBeGreaterThanOrEqual(before + GIT_QUEUE_WAIT_MS)
    expect(notAfter).toBeLessThanOrEqual(Date.now() + GIT_QUEUE_WAIT_MS)
    t.sent[0].done(exited(0, 'ok\n'))
    await p
  })

  it('a git run has a time limit of 30 s from its START (defaultGitRun had none), and the output has a bound', () => {
    expect(GIT_RUN_LIMIT_MS).toBe(30_000)
    expect(GIT_QUEUE_WAIT_MS).toBe(30_000)
    expect(GIT_OUTPUT_MAX_BYTES).toBe(16 * 1024 * 1024)
    const t = held()
    void ask(t)
    expect(t.sent[0].job.timeoutMs).toBe(GIT_RUN_LIMIT_MS)
    expect(t.sent[0].job.maxBytes).toBeGreaterThan(0)
  })

  it('the arguments and the environment sent are copies: what the caller changes afterwards is not what git gets', () => {
    const t = held()
    const args = ['log', '-5']
    const env: Record<string, string> = { PATH: '/bin' }
    void ask(t, { args, env })
    args.push('--all')
    env.PATH = '/elsewhere'
    expect(t.sent[0].job.args).toEqual(['log', '-5'])
    expect(t.sent[0].job.env).toEqual({ PATH: '/bin' })
  })

  it('the whole wait of a caller that names one ("within") is the end of the run as well as its latest start, so the thread never keeps a git past it', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000_000)
    const t = held()
    void ask(t, { timeoutMs: 5000, maxBytes: 1 << 20, within: 5000 })
    expect(t.sent[0].job.notAfter).toBe(10_005_000)
    expect(t.sent[0].job.endBy).toBe(10_005_000)
    expect(t.sent[0].job.timeoutMs).toBe(5000)
  })
})

describe('runGitOnFileThread: what comes back', () => {
  it('a git that ended on its own answers its code, its output as bytes and its error text together, error null', async () => {
    const t = held()
    const p = ask(t)
    t.sent[0].done(exited(0, 'main\n', 'warning: x\n'))
    const a = await p
    expect(a).toEqual({ code: 0, stdout: Buffer.from('main\n'), stderr: 'warning: x\n', error: null })
    expect(Buffer.isBuffer(a.stdout)).toBe(true)
  })

  it('an exit code that is not 0 is an answer, with the error text git gave: not an error of the run', async () => {
    const t = held()
    const p = ask(t)
    t.sent[0].done(exited(128, '', 'fatal: not a git repository\n'))
    await expect(p).resolves.toMatchObject({ code: 128, stderr: 'fatal: not a git repository\n', error: null })
  })

  it('ENOENT, the time limit and the output limit are told apart from each other and from an exit', async () => {
    for (const name of ['ENOENT', 'ETIMEDOUT', 'ENOBUFS', 'EACCES', 'ESIGNAL']) {
      const t = held()
      const p = ask(t)
      t.sent[0].done(failed(name))
      await expect(p, name).resolves.toMatchObject({ code: null, error: name })
    }
  })

  it('a thread that failed with the git out (EWORKER) is a git that said nothing: error EWORKER, and git is NOT started here instead', async () => {
    const t = held()
    const p = ask(t)
    t.sent[0].done({ kind: 'error', name: 'EWORKER' })
    await expect(p).resolves.toMatchObject({ code: null, error: 'EWORKER' })
    expect(h.started).toEqual([])
  })

  it('an error the job itself answered (it was too late, the arguments were not accepted) names itself', async () => {
    for (const name of ['ELATE', 'EINVAL', 'EIO']) {
      const t = held()
      const p = ask(t)
      t.sent[0].done({ kind: 'error', name })
      await expect(p, name).resolves.toMatchObject({ code: null, error: name })
    }
  })

  it('an answer in a shape not known is a git that said nothing (EANSWER)', async () => {
    const t = held()
    const p = ask(t)
    t.sent[0].done({ kind: 'peek', exists: true })
    await expect(p).resolves.toMatchObject({ code: null, error: 'EANSWER' })
  })

  it('which errors are the thread not answering (the Local Git section keeps what it had) and which are git itself saying something', () => {
    for (const name of ['EREFUSED', 'EWORKER', 'ELATE', 'EGIVENUP', 'ETIMEDOUT']) expect(gitNotAnswered(name), name).toBe(true)
    for (const name of ['ENOENT', 'ENOBUFS', 'EACCES', 'EINVAL', 'ESIGNAL', 'EKILLED', null]) expect(gitNotAnswered(name), String(name)).toBe(false)
  })
})

describe('runGitOnFileThread: when the thread refuses or does not answer, git is NOT started on the main thread instead', () => {
  // Mutation to prove this can fail: start git here when the thread refuses (what run-on-file-thread.ts does for
  // the access-list program). child_process is a trap in this file, so the mutant throws, and the answer would not be EREFUSED.
  it('a thread that refuses (64 waiting, the quit, a thread that cannot start) answers EREFUSED, at once, and starts nothing', async () => {
    const t = held('refuse')
    await expect(ask(t)).resolves.toEqual({ code: null, stdout: Buffer.alloc(0), stderr: '', error: 'EREFUSED' })
    expect(t.sent).toEqual([])
    expect(h.started).toEqual([])
  })

  it('a threads object that throws answers EREFUSED too, and nothing is started', async () => {
    await expect(ask(held('throw'))).resolves.toMatchObject({ code: null, error: 'EREFUSED' })
    expect(h.started).toEqual([])
  })

  it('a program or a folder that is not an absolute path is never sent: EINVAL, nothing is started', async () => {
    const t = held()
    await expect(ask(t, { cwd: 'relative\\repo' })).resolves.toMatchObject({ error: 'EINVAL' })
    await expect(ask(t, { cwd: '' })).resolves.toMatchObject({ error: 'EINVAL' })
    await expect(ask(t, { program: 'git' })).resolves.toMatchObject({ error: 'EINVAL' })
    await expect(ask(t, { program: 'git.exe' })).resolves.toMatchObject({ error: 'EINVAL' })
    expect(t.sent).toEqual([])
    expect(h.started).toEqual([])
  })

  // Mutation to prove this can fail: drop the time limit, or let the wait go on past it.
  it('a thread that never answers (a git that never ends, a drive that does not) ends the wait at the queue wait, the time limit and a margin: EGIVENUP, and a late answer changes nothing', async () => {
    vi.useFakeTimers()
    const t = held()
    let result: unknown = 'pending'
    void ask(t).then((r) => { result = r })
    await vi.advanceTimersByTimeAsync(GIT_QUEUE_WAIT_MS + GIT_RUN_LIMIT_MS + GIT_ANSWER_MARGIN_MS - 1)
    expect(result).toBe('pending')
    await vi.advanceTimersByTimeAsync(2)
    expect(result).toMatchObject({ code: null, error: 'EGIVENUP' })
    expect(t.sent).toHaveLength(1) // not sent a second time
    t.sent[0].done(exited(0, 'late'))
    expect(result).toMatchObject({ error: 'EGIVENUP' })
    expect(h.started).toEqual([])
  })

  it('"within" holds for the WHOLE wait, queue included: the answer comes at that time and not a margin later', async () => {
    vi.useFakeTimers()
    const t = held()
    let result: unknown = 'pending'
    void ask(t, { timeoutMs: 5000, maxBytes: 1 << 20, within: 5000 }).then((r) => { result = r })
    await vi.advanceTimersByTimeAsync(4999)
    expect(result).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toMatchObject({ code: null, error: 'EGIVENUP' })
  })

  it('an answer in the same turn as the send (an in-process reader) is taken and leaves no timer running', async () => {
    vi.useFakeTimers()
    const t: FileThreads = { submit: (_job, done) => { done(exited(0, 'x')); return true }, shutdown: () => {} }
    await expect(ask(t)).resolves.toMatchObject({ code: 0 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('the wait ends with the answer: no timer is left running', async () => {
    vi.useFakeTimers()
    const t = held()
    const p = ask(t)
    t.sent[0].done(exited(0))
    await p
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('runGitOnFileThread: the same question asked while the first is out joins the first', () => {
  it('a second ask with the same folder, arguments, program, environment and limits sends no second git, and both are answered', async () => {
    const t = held()
    const first = ask(t)
    const second = ask(t)
    expect(t.sent).toHaveLength(1)
    t.sent[0].done(exited(0, 'main\n'))
    await expect(Promise.all([first, second])).resolves.toEqual([
      { code: 0, stdout: Buffer.from('main\n'), stderr: '', error: null },
      { code: 0, stdout: Buffer.from('main\n'), stderr: '', error: null },
    ])
  })

  it('each caller gets its own copy of the answer, a failure included: what one does with it changes nothing for the other', async () => {
    const t = held()
    const a = ask(t)
    const b = ask(t)
    t.sent[0].done(exited(128, 'out', 'fatal: x'))
    const [ra, rb] = await Promise.all([a, b])
    expect(ra).not.toBe(rb)
    expect(ra.stdout).not.toBe(rb.stdout)
    ra.stdout.fill(0x7a)
    ra.stderr = 'changed'
    expect(rb.stdout.toString()).toBe('out')
    expect(rb.stderr).toBe('fatal: x')
    const t2 = held()
    const c = ask(t2)
    const d = ask(t2)
    t2.sent[0].done({ kind: 'error', name: 'EWORKER' })
    const [rc, rd] = await Promise.all([c, d])
    expect(rc).toMatchObject({ error: 'EWORKER' })
    expect(rc).not.toBe(rd)
  })

  it('a question that differs in anything that changes the answer is NOT joined: another folder, other arguments, another program, another environment, another limit', async () => {
    const t = held()
    void ask(t)
    void ask(t, { cwd: resolve(join('work', 'other')) })
    void ask(t, { args: ['status'] })
    void ask(t, { args: ['status', '--porcelain', '-z'] })
    void ask(t, { program: resolve(join('tools2', process.platform === 'win32' ? 'git.exe' : 'git')) })
    void ask(t, { env: { PATH: '/bin', Odd: 'x y', GIT_DIR: 'a' } })
    void ask(t, { env: { PATH: '/bin', Odd: 'x z' } })
    void ask(t, { timeoutMs: 5000 })
    void ask(t, { maxBytes: 1 << 20 })
    void ask(t, { within: 5000, timeoutMs: 5000 })
    expect(t.sent).toHaveLength(10)
  })

  it('arguments that only look alike are not one question: the key is the argument list, not its text joined', () => {
    const t = held()
    void ask(t, { args: ['a b', 'c'] })
    void ask(t, { args: ['a', 'b c'] })
    void ask(t, { args: ['a', 'b', 'c'] })
    void ask(t, { args: ['a b c'] })
    expect(t.sent).toHaveLength(4)
  })

  it('the order of the environment is not part of the question', () => {
    const t = held()
    void ask(t, { env: { A: '1', B: '2' } })
    void ask(t, { env: { B: '2', A: '1' } })
    expect(t.sent).toHaveLength(1)
  })

  // Mutation to prove this can fail: never release the join.
  it('the join is released at the answer: the same question asked after it sends a new git', async () => {
    const t = held()
    const first = ask(t)
    t.sent[0].done(exited(0, 'one'))
    await first
    const second = ask(t)
    expect(t.sent).toHaveLength(2)
    t.sent[1].done(exited(0, 'two'))
    await expect(second).resolves.toMatchObject({ stdout: Buffer.from('two') })
  })

  it('the join is released when the wait is given up (a git that never ended), and when the thread failed', async () => {
    vi.useFakeTimers()
    const t = held()
    const first = ask(t)
    await vi.advanceTimersByTimeAsync(GIT_QUEUE_WAIT_MS + GIT_RUN_LIMIT_MS + GIT_ANSWER_MARGIN_MS + 1)
    await expect(first).resolves.toMatchObject({ error: 'EGIVENUP' })
    void ask(t)
    expect(t.sent).toHaveLength(2)
    t.sent[1].done({ kind: 'error', name: 'EWORKER' })
    await Promise.resolve()
    void ask(t)
    expect(t.sent).toHaveLength(3)
  })

  it('a refusal joins nothing: the next ask is sent when the thread takes it', async () => {
    let take = false
    const sent: GitJob[] = []
    const t: FileThreads = { submit: (job) => { if (!take) return false; if (job.kind === 'git') sent.push(job); return true }, shutdown: () => {} }
    await expect(ask(t)).resolves.toMatchObject({ error: 'EREFUSED' })
    take = true
    void ask(t)
    expect(sent).toHaveLength(1)
  })

  it('two sets of threads are two places: the same question on each is sent to each', () => {
    const a = held()
    const b = held()
    void ask(a)
    void ask(b)
    expect(a.sent).toHaveLength(1)
    expect(b.sent).toHaveLength(1)
  })

  it('the Local Git poll, while the first look is still in its FIRST run: the same six questions sent again send none of them (the whole look is joined in local-git-look.ts)', async () => {
    const t = held()
    const questions = [['rev-parse', '--abbrev-ref', 'HEAD'], ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'], ['config', '--name-only', '--get-regexp', '^filter\\.'], ['status', '--porcelain', '--ignore-submodules=dirty'], ['stash', 'list'], ['log', '-5', '--format=%H|%s|%ct']]
    const look = async (): Promise<number> => { let n = 0; for (const args of questions) { await ask(t, { args }); n++ } return n }
    const one = look()
    const two = look() // 15 s later, the first look is still out on its first git
    expect(t.sent).toHaveLength(1)
    for (let i = 0; i < questions.length; i++) {
      t.sent[i].done(exited(0, ''))
      for (let k = 0; k < 6; k++) await Promise.resolve()
    }
    await expect(Promise.all([one, two])).resolves.toEqual([6, 6])
    expect(t.sent).toHaveLength(6) // not twelve
  })
})
