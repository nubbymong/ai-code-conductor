// One question about the app, answered in place (src/main/ask-conductor/answer.ts):
// which assistant runs it and on what, what it is given, how it ends, what is
// left behind. Every provider port is a fake and no program is started (the real
// stand-in program is in ask-answer-process.test.ts).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const logged: string[] = []
vi.mock('../../../src/main/debug-logger', () => {
  const take = (...args: unknown[]) => { logged.push(args.map(String).join(' ')) }
  return { logInfo: take, logWarn: take, logError: take, logDebug: take }
})

/** The removal of a run's folder: held while `hold` is set, and counted once done. */
const removal = vi.hoisted(() => ({ hold: null as Promise<void> | null, done: 0 }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  return { ...real, rm: async (...args: Parameters<typeof real.rm>) => { await removal.hold; await real.rm(...args); removal.done += 1 } }
})

import { createAskAnswers, ASK_UNFINISHED_MAX, type AskAnswerDeps } from '../../../src/main/ask-conductor/answer'
import { ASK_NOT_FOUND, ASK_RUN_MS } from '../../../src/shared/ask-answer'
import { askMaterial } from '../../../src/shared/ask-material'
import type { ReviewRunInput, ReviewRunResult } from '../../../src/main/providers/core'
import { harness, claudeSnapshot } from '../../wp1/accounts-harness'

const QUESTION = 'How do I start another session?'
let tmp: string
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-answer-test-')); logged.length = 0; removal.hold = null; removal.done = 0 })
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

/** A run that the test ends itself. */
function held() {
  let end!: (r: ReviewRunResult) => void
  const promise = new Promise<ReviewRunResult>((r) => { end = r })
  return { promise, end }
}

function setup(over: Partial<AskAnswerDeps> & { run?: (input: ReviewRunInput) => Promise<ReviewRunResult>; refuse?: { code: string; message: string }; installation?: { discoveryState: string; compatibility: string }; held?: () => Promise<unknown[]> } = {}) {
  const runs: ReviewRunInput[] = []
  const folders: Array<{ cwd: string; emptyAtStart: boolean }> = []
  const release = vi.fn()
  const prepared: Array<Record<string, unknown>> = []
  const heldFor = vi.fn(async (_accountId: string) => (await (over.held?.() ?? Promise.resolve([]))) as never)
  const run = over.run ?? (async () => ({ ok: true as const, text: 'Press the New button.' }))
  const deps: AskAnswerDeps = {
    assistant: () => 'codex',
    assistantsOn: () => ['Claude Code', 'Codex'],
    review: () => ({
      run: async (input) => {
        runs.push(input)
        folders.push({ cwd: input.cwd, emptyAtStart: fs.readdirSync(input.cwd).length === 0 })
        return run(input)
      },
    }),
    accounts: () => ({
      heldUsage: heldFor,
      snapshot: () => ({ providers: over.installation ? [{ providerId: 'codex', ...over.installation }] : [] }) as never,
      prepareLaunch: async (req: Record<string, unknown>) => {
        prepared.push(req)
        if (over.refuse) return { ok: false, ...over.refuse } as never
        return { ok: true, lease: { release }, binding: { authRealmId: 'realm-1', providerAccountId: 'acct-1' }, executable: '/x/assistant', env: { PATH: '/usr/bin' }, home: '/x', sessionsDir: '/x/s', realmOnly: false } as never
      },
    }),
    version: '9.8.7',
    system: 'Linux',
    tmp,
    ...over,
  }
  return { ask: createAskAnswers(deps), runs, folders, release, prepared, heldFor }
}

describe('what a question runs on and with', () => {
  it('runs one text-only analysis through the assistant\'s review contract, on its reviewer launch', async () => {
    const h = setup()
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: true, answer: 'Press the New button.' })
    expect(h.prepared).toEqual([{ kind: 'review', providerId: 'codex', ownerId: 'ask:1', remote: false }])
    expect(h.runs).toHaveLength(1)
    const input = h.runs[0]
    expect(input.purpose).toBe('analysis')
    expect(input.model).toBeUndefined()
    expect(input.effort).toBeUndefined()
    expect(input.executable).toBe('/x/assistant')
    expect(input.realm).toEqual({ authRealmId: 'realm-1' })
    expect(input.timeoutMs).toBe(ASK_RUN_MS)
    expect(ASK_RUN_MS).toBe(60_000)
    expect(input.env).toEqual({ PATH: '/usr/bin', GIT_CEILING_DIRECTORIES: tmp, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' })
  })

  it('gives the run the question, the guide text picked for it, the version, the system and the assistants, and nothing else', async () => {
    const h = setup()
    await h.ask.answer(QUESTION)
    const prompt = h.runs[0].prompt
    const material = askMaterial(QUESTION)!
    expect(prompt).toContain(material)
    const rest = prompt.replace(material, '<guide>')
    expect(rest.split('\n')).toEqual([
      expect.stringMatching(/^You answer one question about the app /),
      expect.stringMatching(/^Answer only from the guide text below\./),
      expect.stringMatching(/^Answer in plain text/),
      '',
      'Version of the app: 9.8.7',
      'System: Linux',
      'Assistants switched on: Claude Code, Codex',
      '',
      'Guide text:',
      '<guide>',
      '',
      'Question:',
      QUESTION,
      '',
    ])
  })

  it('runs in an empty folder of its own, taken away after', async () => {
    const h = setup()
    await h.ask.answer(QUESTION)
    expect(h.folders[0].emptyAtStart).toBe(true)
    expect(path.dirname(h.folders[0].cwd)).toBe(tmp)
    expect(fs.existsSync(h.folders[0].cwd)).toBe(false)
    expect(fs.readdirSync(tmp)).toEqual([])
  })

  it('takes the launch back once the run has ended, and only after what it left has', async () => {
    let done!: () => void
    const killSettled = new Promise<void>((r) => { done = r })
    const h = setup({ run: async () => ({ ok: false, code: 'timed-out', message: 'x', killSettled }) })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-answer' })
    expect(h.release).not.toHaveBeenCalled()
    expect(fs.readdirSync(tmp)).toHaveLength(1)
    done()
    await vi.waitFor(() => expect(h.release).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(fs.readdirSync(tmp)).toEqual([]))
  })

  it('answers a question nothing in the guide matches itself, with no launch and no run', async () => {
    const h = setup()
    expect(await h.ask.answer('zzqx vvorp')).toEqual({ ok: true, answer: ASK_NOT_FOUND })
    expect(h.prepared).toEqual([])
    expect(h.runs).toEqual([])
  })

  it('takes nothing that is not a question', async () => {
    const h = setup()
    for (const bad of [undefined, null, 7, '', '  ', {}]) expect(await h.ask.answer(bad)).toEqual({ ok: false, reason: 'no-answer' })
    expect(h.prepared).toEqual([])
  })

  it('shows the answer as plain characters, cut at its bound', async () => {
    const h = setup({ run: async () => ({ ok: true, text: `  one\u001b[31m\u202e\ntwo\u0007  ${'x'.repeat(10_000)}` }) })
    const out = await h.ask.answer(QUESTION)
    expect(out.ok).toBe(true)
    if (out.ok) {
      expect(out.answer.startsWith('one[31m\ntwo')).toBe(true)
      expect(out.answer).toHaveLength(6000)
    }
  })
})

describe('one question at a time, and Cancel', () => {
  it('turns a second question away while one is being answered', async () => {
    const h1 = held()
    const h = setup({ run: () => h1.promise })
    const first = h.ask.answer(QUESTION)
    await vi.waitFor(() => expect(h.runs).toHaveLength(1))
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'busy' })
    expect(h.runs).toHaveLength(1)
    h1.end({ ok: true, text: 'done' })
    expect(await first).toEqual({ ok: true, answer: 'done' })
  })

  it('Cancel stops the run at once, and the next question is taken straight away', async () => {
    const h1 = held()
    let n = 0
    const h = setup({ run: () => (++n === 1 ? h1.promise : Promise.resolve({ ok: true, text: 'second' })) })
    const first = h.ask.answer(QUESTION)
    await vi.waitFor(() => expect(h.runs).toHaveLength(1))
    h.ask.cancel()
    expect(h.runs[0].signal!.aborted).toBe(true)
    expect(await h.ask.answer('What is effort?')).toEqual({ ok: true, answer: 'second' })
    h1.end({ ok: false, code: 'cancelled', message: 'The review was cancelled.' })
    expect(await first).toEqual({ ok: false, reason: 'cancelled' })
    expect(h.release).toHaveBeenCalledTimes(2)
  })

  it('takes no more once several stopped questions are still being ended, and takes them again as they end', async () => {
    const ends: Array<() => void> = []
    const h = setup({
      run: (input) => new Promise((resolve) => input.signal!.addEventListener('abort', () => {
        const killSettled = new Promise<void>((done) => { ends.push(done) })
        resolve({ ok: false, code: 'cancelled', message: 'x', killSettled })
      })),
    })
    for (let i = 0; i < ASK_UNFINISHED_MAX; i++) {
      const out = h.ask.answer(QUESTION)
      await vi.waitFor(() => expect(h.runs).toHaveLength(i + 1))
      h.ask.cancel()
      expect(await out).toEqual({ ok: false, reason: 'cancelled' })
    }
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'busy' })
    expect(h.runs).toHaveLength(ASK_UNFINISHED_MAX)
    expect(h.release).not.toHaveBeenCalled()
    ends[0]()
    await vi.waitFor(() => expect(removal.done).toBe(1))
    await new Promise((r) => setImmediate(r))
    expect(h.release).toHaveBeenCalledTimes(1)
    const next = h.ask.answer(QUESTION)
    await vi.waitFor(() => expect(h.runs).toHaveLength(ASK_UNFINISHED_MAX + 1))
    h.ask.cancel()
    await next
    for (const end of ends) end()
    await vi.waitFor(() => expect(fs.readdirSync(tmp)).toEqual([]))
  })

  it('counts a run among the unfinished until its launch is given back and its folder is gone', async () => {
    const ends: Array<() => void> = []
    const h = setup({
      run: (input) => new Promise((resolve) => input.signal!.addEventListener('abort', () => {
        const killSettled = new Promise<void>((done) => { ends.push(done) })
        resolve({ ok: false, code: 'cancelled', message: 'x', killSettled })
      })),
    })
    for (let i = 0; i < ASK_UNFINISHED_MAX; i++) {
      const out = h.ask.answer(QUESTION)
      await vi.waitFor(() => expect(h.runs).toHaveLength(i + 1))
      h.ask.cancel()
      await out
    }
    let remove!: () => void
    removal.hold = new Promise<void>((r) => { remove = r })
    ends[0]()
    await vi.waitFor(() => expect(h.release).toHaveBeenCalledTimes(1))
    // The launch is back and the folder is still there: no room yet.
    const early = h.ask.answer(QUESTION)
    h.ask.cancel()
    expect(await early).toEqual({ ok: false, reason: 'busy' })
    remove()
    removal.hold = null
    await vi.waitFor(() => expect(removal.done).toBe(1))
    await new Promise((r) => setImmediate(r))
    const next = h.ask.answer(QUESTION)
    await vi.waitFor(() => expect(h.runs).toHaveLength(ASK_UNFINISHED_MAX + 1))
    h.ask.cancel()
    await next
    for (const end of ends) end()
    await vi.waitFor(() => expect(fs.readdirSync(tmp)).toEqual([]))
  })

  it('Cancel before the launch is ready runs nothing and gives the launch back', async () => {
    let ready!: () => void
    const wait = new Promise<void>((r) => { ready = r })
    const release = vi.fn()
    const h = setup({
      accounts: () => ({
        prepareLaunch: async () => { await wait; return { ok: true, lease: { release }, binding: { authRealmId: 'r' }, executable: '/x', env: {} } as never },
      }),
    })
    const first = h.ask.answer(QUESTION)
    h.ask.cancel()
    ready()
    expect(await first).toEqual({ ok: false, reason: 'cancelled' })
    expect(h.runs).toEqual([])
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    expect(fs.readdirSync(tmp)).toEqual([])
  })

  it('ends a run that takes longer than its time, and says no answer came', async () => {
    const h = setup({ timeoutMs: 20, run: (input) => new Promise((resolve) => input.signal!.addEventListener('abort', () => resolve({ ok: false, code: 'cancelled', message: 'x' }))) })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-answer' })
    expect(h.release).toHaveBeenCalledTimes(1)
  })

  /** An accounts port whose launch arrives only when the test says so. */
  function slowLaunch() {
    const arrive: Array<() => void> = []
    const release = vi.fn()
    const accounts: AskAnswerDeps['accounts'] = () => ({
      prepareLaunch: () => new Promise((resolve) => { arrive.push(() => resolve({ ok: true, lease: { release }, binding: { authRealmId: 'r' }, executable: '/x', env: {} } as never)) }),
    })
    return { accounts, arrive, release }
  }

  it('ends at its time while the launch is still being prepared, and gives back a launch that arrives later', async () => {
    const slow = slowLaunch()
    const h = setup({ timeoutMs: 20, accounts: slow.accounts })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-answer' })
    expect(slow.release).not.toHaveBeenCalled()
    slow.arrive[0]()
    await vi.waitFor(() => expect(slow.release).toHaveBeenCalledTimes(1))
    expect(h.runs).toEqual([])
    expect(fs.readdirSync(tmp)).toEqual([])
  })

  it('counts a launch still being prepared among the unfinished until it arrives, after Cancel too', async () => {
    const slow = slowLaunch()
    const h = setup({ accounts: slow.accounts })
    for (let i = 0; i < ASK_UNFINISHED_MAX; i++) {
      const out = h.ask.answer(QUESTION)
      h.ask.cancel()
      expect(await out).toEqual({ ok: false, reason: 'cancelled' })
    }
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'busy' })
    slow.arrive[0]()
    await vi.waitFor(() => expect(slow.release).toHaveBeenCalledTimes(1))
    const next = h.ask.answer(QUESTION)
    expect(slow.arrive).toHaveLength(ASK_UNFINISHED_MAX + 1)
    h.ask.cancel()
    expect(await next).toEqual({ ok: false, reason: 'cancelled' })
    for (const arrive of slow.arrive.slice(1)) arrive()
    await vi.waitFor(() => expect(slow.release).toHaveBeenCalledTimes(ASK_UNFINISHED_MAX + 1))
  })

  it('Cancel with nothing running does nothing', () => {
    expect(() => setup().ask.cancel()).not.toThrow()
  })
})

describe('a run that cannot start, or ends without an answer', () => {
  it.each([
    ['not-found', 'x', 'not-signed-in'],
    ['lifecycle', 'x', 'not-signed-in'],
    ['provider-not-set-up', 'x', 'not-signed-in'],
    ['realm-unavailable', 'x', 'not-signed-in'],
    ['sign-in-changed', 'x', 'not-signed-in'],
    ['acknowledgement-required', 'This sign-in is unverified: confirm that this launch may use it.', 'unverified'],
    ['provider-disabled', 'x', 'no-assistant'],
    ['busy', 'x', 'no-answer'],
    ['internal', 'x', 'no-answer'],
  ])('a launch refused as %s says %s -> %s', async (code, message, reason) => {
    const h = setup({ refuse: { code, message } })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason })
    expect(h.runs).toEqual([])
    expect(fs.readdirSync(tmp)).toEqual([])
  })

  // A program that cannot be run is named by what the service found of it: absent, too old, or neither.
  it.each([
    ['missing', 'unknown', 'not-installed'],
    ['found', 'too-old', 'update-needed'],
    ['found', 'unsupported', 'update-needed'],
    ['found', 'supported', 'program-unavailable'],
    ['error', 'unknown', 'program-unavailable'],
    ['invalid', 'unknown', 'program-unavailable'],
  ])('a program that cannot be run, discovery %s and compatibility %s, says %s', async (discoveryState, compatibility, reason) => {
    const h = setup({ refuse: { code: 'cli-unavailable', message: 'x' }, installation: { discoveryState, compatibility } })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason })
    expect(h.runs).toEqual([])
    expect(fs.readdirSync(tmp)).toEqual([])
  })

  it('a program that cannot be run, with nothing found of it, is not called missing', async () => {
    const h = setup({ refuse: { code: 'cli-unavailable', message: 'x' } })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'program-unavailable' })
  })

  it.each([
    ['failed', 'Claude Code could not review: You\'ve hit your limit \u00b7 resets 4am.', 'limit-reached'],
    ['failed', 'Codex exited with code 1: 429 rate limit reached', 'limit-reached'],
    ['failed', 'Claude Code could not review: Invalid API key \u00b7 Please run /login.', 'not-signed-in'],
    ['failed', 'Codex could not review: 401 Unauthorized', 'not-signed-in'],
    ['failed', 'something else went wrong', 'no-answer'],
    ['timed-out', 'The review timed out.', 'no-answer'],
    ['no-output', 'Claude Code returned no review.', 'no-answer'],
    ['not-started', 'Claude Code could not be started: ENOENT.', 'no-answer'],
  ] as const)('a run that ends %s (%s) says %s', async (code, message, reason) => {
    const h = setup({ run: async () => ({ ok: false, code, message }) })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason })
    expect(h.release).toHaveBeenCalledTimes(1)
  })

  it('an answer with nothing in it is no answer', async () => {
    const h = setup({ run: async () => ({ ok: true, text: '  \n ' }) })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-answer' })
  })

  it('no assistant on, no reviewer of it, or no accounts service: nothing is prepared', async () => {
    for (const over of [{ assistant: () => null }, { review: () => null }] as Array<Partial<AskAnswerDeps>>) {
      const h = setup(over)
      expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-assistant' })
      expect(h.prepared).toEqual([])
    }
    const h = setup({ accounts: () => null })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-answer' })
  })

  it('a port that throws is no answer, and the launch and folder are still given back', async () => {
    const h = setup({ run: async () => { throw new Error('boom') } })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-answer' })
    expect(h.release).toHaveBeenCalledTimes(1)
    expect(fs.readdirSync(tmp)).toEqual([])
  })
})

describe('what is written down', () => {
  it('holds nothing of the question, the guide text or the answer in the log, whatever happens', async () => {
    const question = 'How do I start another session with a secret-word-of-mine?'
    const answer = 'ANSWER-WORDS-OF-THE-MODEL'
    const outcomes: Array<Partial<Parameters<typeof setup>[0]>> = [
      { run: async () => ({ ok: true, text: answer }) },
      { run: async () => ({ ok: false, code: 'failed', message: `the CLI printed ${question} and ${answer}` }) },
      { run: async () => { throw new Error(`${question} ${answer}`) } },
      { refuse: { code: 'internal', message: question } },
    ]
    for (const over of outcomes) await setup(over as never).ask.answer(question)
    const all = logged.join('\n')
    for (const word of ['secret-word-of-mine', answer, 'Guide text']) expect(all).not.toContain(word)
    expect(fs.readdirSync(tmp)).toEqual([])
  })
})

// 2.1.3-beta.45: Claude Code's reading of an account with no session open is in memory too (its `lastSeen`).
describe('a limit reached on an assistant whose last reading is held in memory, with no session open', () => {
  it('carries the time the account is back, from the real service and package', async () => {
    const PROFILE = 'profile-a1b2-ff'
    const resetsAt = new Date(Date.now() + 3 * 3_600_000).toISOString()
    let h!: Awaited<ReturnType<typeof harness>>
    h = await harness({
      claude: [claudeSnapshot(PROFILE, { isDefault: true })],
      claudeUsage: {
        lookupRealm: async (ref) => {
          const realm = h.doc().realms.find((r) => r.id === ref.authRealmId)
          return realm ? { ok: true, realm } : { ok: false }
        },
        liveFigure: () => undefined,
        lastSeenFigure: (id) => (id === PROFILE ? { fetchedAt: Date.now() - 1_000, buckets: [{ key: 'five_hour', label: '5h', group: 'session', percent: 100, resetsAt, severity: 'critical' }] } : undefined),
      },
    })
    const account = h.doc().legacyLinks.find((l) => l.legacyId === PROFILE)!.accountId
    expect(await h.service.heldUsage(account)).toHaveLength(1)
    const q = setup({
      assistant: () => 'claude',
      run: async () => ({ ok: false, code: 'failed', message: 'Claude Code could not review: You\'ve hit your limit \u00b7 resets 4am.' }),
      held: () => h.service.heldUsage(account),
    })
    expect(await q.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'limit-reached', resetsAt })
  })
})

describe('a limit reached, with the time it is over where the app already holds it', () => {
  const limit = async (): Promise<ReviewRunResult> => ({ ok: false, code: 'failed', message: 'Codex exited with code 1: 429 rate limit reached' })
  const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()
  const used = (key: string, percent: number, resetsAt: string) => ({ key, label: key, group: key.split(':')[0], percent, resetsAt, severity: 'normal' })
  const reading = (readingAt: number, ...buckets: unknown[]) => ({ buckets, readingAt, planLabel: null })
  const plain = { ok: false, reason: 'limit-reached' }

  it('says when, from the readings of the account that was asked', async () => {
    const ends = inHours(2)
    const h = setup({ run: limit, held: async () => [reading(1, used('session', 100, ends), used('weekly', 40, inHours(50)))] })
    expect(await h.ask.answer(QUESTION)).toEqual({ ...plain, resetsAt: ends })
    expect(h.heldFor.mock.calls).toEqual([['acct-1']])
  })

  it('takes the latest reset of the windows used up, each window as it was last read', async () => {
    const week = inHours(70)
    const both = setup({ run: limit, held: async () => [reading(1, used('session', 100, inHours(2)), used('weekly', 100, week))] })
    expect(await both.ask.answer(QUESTION)).toEqual({ ...plain, resetsAt: week })
    const session = inHours(3)
    const newer = setup({ run: limit, held: async () => [reading(2, used('weekly', 10, week), used('session', 100, session)), reading(1, used('weekly', 100, week))] })
    expect(await newer.ask.answer(QUESTION)).toEqual({ ...plain, resetsAt: session })
  })

  it.each([
    ['nothing is held', () => []],
    ['no window is used up', () => [reading(1, used('session', 99.4, inHours(2)))]],
    ['the used-up window is past its reset', () => [reading(1, used('session', 100, inHours(-1)))]],
    ['only the limit of one model is used up', () => [reading(1, used('weekly:Opus', 100, inHours(5)))]],
    ['its reset is not known', () => [reading(1, used('session', 100, ''))]],
  ])('keeps the two words where %s', async (_, held) => {
    const h = setup({ run: limit, held: async () => held() })
    expect(await h.ask.answer(QUESTION)).toEqual(plain)
  })

  it('keeps the two words where the readings cannot be had', async () => {
    const h = setup({ run: limit, held: async () => { throw new Error('gone') } })
    expect(await h.ask.answer(QUESTION)).toEqual(plain)
  })

  it('asks for no reading for any other ending', async () => {
    const h = setup({ run: async () => ({ ok: false, code: 'failed', message: 'something else went wrong' }) })
    expect(await h.ask.answer(QUESTION)).toEqual({ ok: false, reason: 'no-answer' })
    expect(h.heldFor).not.toHaveBeenCalled()
  })
})
