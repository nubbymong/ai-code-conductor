// One question about the app, answered where it was asked (2.1.3-beta.45,
// GUIDE45). One text-only analysis run through the answering assistant's review
// contract (ProviderReviewOperations.run, purpose 'analysis'), on its reviewer
// account, in an empty folder of its own: the question and the parts of the
// app's guide that match it go on the program's standard input
// (shared/ask-material.ts); it has no tool and keeps nothing.
//
// One question at a time. A run ends at ASK_RUN_MS, or at once on Cancel, with
// everything it started. The account's launch and the folder are given back
// only once that has ended; a launch that arrives after the run was stopped is
// given back then. While ASK_UNFINISHED_MAX runs are not over yet, no other is
// started. Nothing of a question or an answer is written to
// the log or to a file.
//
// Which assistant runs it is Ask Conductor's own rule (`assistant`); nothing
// here names one.
import { mkdtemp, rm } from 'node:fs/promises'
import * as path from 'node:path'
import type { ProviderId } from '../../shared/providers'
import type { AccountsService, ProviderReviewOperations, ReviewRunResult, UsageReading } from '../providers/core'
import { isModelBucket, usedNow } from '../../shared/usage-labels'
import { askMaterial, askPrompt, askQuestionOf } from '../../shared/ask-material'
import { ASK_ANSWER_MAX, ASK_NOT_FOUND, ASK_RUN_MS, type AskAnswer, type AskFail } from '../../shared/ask-answer'
import { removeSpoofableText } from '../../shared/safe-text'
import { envelopeError } from '../sentinel/sentinel-analysis'
import { logInfo } from '../debug-logger'

export interface AskAnswerDeps {
  /** The assistant that answers, or null with none switched on. */
  assistant(): ProviderId | null
  /** The names of the assistants switched on. */
  assistantsOn(): readonly string[]
  /** The assistant's review operations, or null when it claims none. */
  review(providerId: ProviderId): ProviderReviewOperations | null
  accounts(): Pick<AccountsService, 'prepareLaunch' | 'snapshot' | 'heldUsage'> | null
  /** The app's version and the system it runs on, as the run is told them. */
  version: string
  system: string
  /** Where each run's empty folder is made. */
  tmp: string
  /** ASK_RUN_MS, or shorter for a test. */
  timeoutMs?: number
}

export interface AskAnswers {
  answer(question: unknown): Promise<AskAnswer>
  /** Ends the question being answered, with everything it started. */
  cancel(): void
}

const FOLDER_PREFIX = 'ccc-ask-'
/** How many runs may be unfinished (the one being answered and those Cancel
 *  is still ending) before another is turned away. */
export const ASK_UNFINISHED_MAX = 4

/** The refusal of a launch, in the words the box has. */
const LAUNCH_REASON: Readonly<Record<string, AskFail>> = {
  'not-found': 'not-signed-in',
  lifecycle: 'not-signed-in',
  'provider-not-set-up': 'not-signed-in',
  'realm-unavailable': 'not-signed-in',
  'sign-in-changed': 'not-signed-in',
  'acknowledgement-required': 'unverified',
  'provider-disabled': 'no-assistant',
}

/** Why the assistant's program cannot be run, from what the service found of
 *  it: absent, too old, or neither (moved, changed or not checked). */
function programReason(accounts: Pick<AccountsService, 'snapshot'>, providerId: ProviderId): AskFail {
  const found = accounts.snapshot().providers.find((p) => p.providerId === providerId)
  if (found?.discoveryState === 'missing') return 'not-installed'
  if (found?.compatibility === 'too-old' || found?.compatibility === 'unsupported') return 'update-needed'
  return 'program-unavailable'
}

/** Why a run that started came to nothing, from what its program said. */
function runReason(message: string): AskFail {
  const said = envelopeError(JSON.stringify({ is_error: true, result: message }))
  if (said?.rateLimited) return 'limit-reached'
  if (said?.signIn) return 'not-signed-in'
  return 'no-answer'
}

/** When the account's limit is over: the latest reset still ahead of its
 *  windows that are used up, each as it was last read. A limit of one model
 *  is not the account's. Undefined where the readings held do not say. */
function limitEnds(readings: readonly UsageReading[], now: number): string | undefined {
  const byAge = [...readings].sort((a, b) => (a.readingAt ?? 0) - (b.readingAt ?? 0))
  const windows = new Map(byAge.flatMap((r) => r.buckets.map((w) => [w.key, w] as const)))
  const ends = [...windows.values()].filter((w) => !isModelBucket(w) && (usedNow(w, now) ?? 0) >= 100).map((w) => Date.parse(w.resetsAt)).filter((at) => at > now)
  return ends.length ? new Date(Math.max(...ends)).toISOString() : undefined
}

/** Settles with null when `signal` aborts, or at once when it already has. */
function stopped(signal: AbortSignal): Promise<null> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve(null)
    else signal.addEventListener('abort', () => resolve(null), { once: true })
  })
}

/** The answer as plain characters, or null when there is none. */
function answerText(text: string): string | null {
  const clean = removeSpoofableText(text.slice(0, ASK_ANSWER_MAX * 2)).trim().slice(0, ASK_ANSWER_MAX)
  return clean || null
}

export function createAskAnswers(deps: AskAnswerDeps): AskAnswers {
  let current: AbortController | null = null
  let count = 0
  /** Runs whose launch and folder are not given back yet. */
  let unfinished = 0

  async function run(question: string, material: string, stop: AbortController): Promise<AskAnswer> {
    let late = false
    const deadline = setTimeout(() => { late = true; stop.abort() }, deps.timeoutMs ?? ASK_RUN_MS)
    const failed = (reason: AskFail): AskAnswer => ({ ok: false, reason: late ? 'no-answer' : stop.signal.aborted ? 'cancelled' : reason })
    let release: (() => void) | null = null
    let folder: string | null = null
    /** What the run is not over until: what the program left, or a launch still on its way. */
    let pending: Promise<void> | undefined
    try {
      const providerId = deps.assistant()
      const review = providerId ? deps.review(providerId) : null
      if (!providerId || !review) return failed('no-assistant')
      const accounts = deps.accounts()
      if (!accounts) return failed('no-answer')
      const launch = accounts.prepareLaunch({ kind: 'review', providerId, ownerId: `ask:${++count}`, remote: false })
      // A launch takes no signal, so the run does not wait for it once it is stopped.
      const prepared = await Promise.race([launch, stopped(stop.signal)])
      if (prepared === null) {
        // One that arrives later is given back; the run is not over until then.
        pending = launch.then((arrived) => { if (arrived.ok) release = () => arrived.lease.release() }, () => {})
        return failed('cancelled')
      }
      if (!prepared.ok) return failed(prepared.code === 'cli-unavailable' ? programReason(accounts, providerId) : LAUNCH_REASON[prepared.code] ?? 'no-answer')
      release = () => prepared.lease.release()
      if (stop.signal.aborted) return failed('cancelled')
      folder = await mkdtemp(path.join(deps.tmp, FOLDER_PREFIX))
      if (stop.signal.aborted) return failed('cancelled')
      const out: ReviewRunResult = await review.run({
        executable: prepared.executable,
        // No git walks up out of the folder, and none stops to ask for anything.
        env: { ...prepared.env, GIT_CEILING_DIRECTORIES: deps.tmp, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
        cwd: folder,
        prompt: askPrompt(question, { version: deps.version, system: deps.system, assistants: deps.assistantsOn() }, material),
        timeoutMs: deps.timeoutMs ?? ASK_RUN_MS,
        signal: stop.signal,
        realm: { authRealmId: prepared.binding.authRealmId },
        purpose: 'analysis',
      })
      if (out.killSettled instanceof Promise) pending = out.killSettled
      if (!out.ok) {
        const result = failed(out.code === 'timed-out' ? 'no-answer' : out.code === 'cancelled' ? 'cancelled' : runReason(out.message))
        if (result.ok || result.reason !== 'limit-reached') return result
        const resetsAt = limitEnds(await accounts.heldUsage(prepared.binding.providerAccountId).catch(() => []), Date.now())
        return resetsAt ? { ...result, resetsAt } : result
      }
      if (stop.signal.aborted) return failed('cancelled')
      const answer = answerText(out.text)
      return answer ? { ok: true, answer } : failed('no-answer')
    } catch {
      return failed('no-answer')
    } finally {
      clearTimeout(deadline)
      const letGo = async (): Promise<void> => {
        try {
          try { release?.() } catch { /* a release never replaces the result */ }
          // One that cannot be removed is left in the system's temp folder.
          if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
        } finally {
          unfinished -= 1
        }
      }
      if (pending) void pending.then(letGo, letGo)
      else await letGo()
    }
  }

  return {
    async answer(value: unknown): Promise<AskAnswer> {
      const question = askQuestionOf(value)
      if (!question) return { ok: false, reason: 'no-answer' }
      const material = askMaterial(question)
      if (material === null) return { ok: true, answer: ASK_NOT_FOUND }
      if (current || unfinished >= ASK_UNFINISHED_MAX) return { ok: false, reason: 'busy' }
      const stop = new AbortController()
      current = stop
      unfinished += 1
      try {
        const out = await run(question, material, stop)
        logInfo(`[ask] a question ended: ${out.ok ? 'answered' : out.reason}`)
        return out
      } finally {
        if (current === stop) current = null
      }
    },
    cancel(): void {
      current?.abort()
      // The next question is taken at once; the stopped one is still being ended.
      current = null
    },
  }
}
