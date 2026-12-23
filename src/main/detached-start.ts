// The start of an update's installer, off the main thread (2.1.3-beta.42, WAIT42 PR 5, #823).
//
// The call that holds is the creation of the process itself: the system reads the whole new file before it lets it run, and that held the
// main process for 2.1 s, and for up to 5 s no timer ran, in both real updates measured. detached-start-worker.cjs does the same start,
// detached, with nothing of ours attached, on a one-shot worker thread; this module makes it, hears it and turns what it says into two
// promises. The worker is given the program and its arguments by main when it is made and takes nothing afterwards; the app's own
// environment is handed over with it (the workers that exist run with none: Setup would start without its temp folder).
//
// What the worker says, in the order it says it: `taken` right before the call, then `started` or `error`. From that:
//
//  - THE APP NEVER EXITS WITHOUT `started`. A worker thread ends with the app, so an exit before its answer could leave every session
//    ended and no Setup, with nobody told. With no answer the start waits: at 30 s too, with the cover still saying Opening Setup. At
//    DETACHED_START_LIMIT_MS (2 minutes) `result` fails, and the caller does what a failed launch does: it takes back what it let go of,
//    names the installer's path in the error box, and stays. (In beta.41 that call held the app with no limit at all.)
//  - A worker that failed before it took the start (it could not be made, or it ended with no word before `taken`) is no start at all:
//    the start is made here, as it was (startHereDefault), once. A worker that dies AFTER `taken` is treated as no answer and never
//    started again: the program may already exist, and a second start would be a second Setup.
//  - `over` settles when nothing more can come of the worker: it answered (started or error), or its thread is gone, or the start was made
//    here. The caller keeps its latch against a second update held until then, and a `started` that comes after the limit (after the error
//    box) is told there, so the caller can write one line and let the latch go.
//
// Nothing here starts a program but startHereDefault, the fallback, which is today's start made on this thread.
import { Worker } from 'node:worker_threads'
import { spawn } from 'child_process'
import workerSource from './detached-start-worker.cjs?raw'

/** The worker's text, run as an eval worker. */
export const DETACHED_START_WORKER_SOURCE: string = workerSource
/** How long a start may go without an answer before it is failed: 2 minutes. */
export const DETACHED_START_LIMIT_MS = 120_000
/** The start made here waited for the child's own word this long at most (what it was before the worker): it then went on. */
const START_HERE_CAP_MS = 3000

/** How what is over ended: the worker said started or an error; its thread is gone with no answer; or the start was made here. */
export type StartEnd = 'started' | 'error' | 'gone' | 'here'

export interface DetachedStart {
  /** Resolves when the program has started. Rejects with the start's own error (its text, its code), or with a no-answer error at the limit. */
  result: Promise<void>
  /** Settles (never rejects) once nothing more can come of the worker. */
  over: Promise<StartEnd>
  /** Whether `over` has settled. */
  isOver: () => boolean
}

export interface DetachedStartOptions {
  /** The limit with no answer (tests). */
  limitMs?: number
  /** The start made on this thread, for a worker that failed before it took the start (tests). */
  startHere?: (file: string, args: readonly string[]) => Promise<void>
}

/** The three words a worker may say, each exactly as its body writes it; anything else is no answer. */
type Said = { at: 'taken' } | { at: 'started' } | { at: 'error'; code?: string; message: string }

function saidFrom(raw: unknown): Said | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const m = raw as Record<string, unknown>
  const keys = Object.keys(m)
  if (m.at === 'taken' || m.at === 'started') return keys.length === 1 ? { at: m.at } : null
  if (m.at === 'error' && typeof m.message === 'string' && keys.every((k) => k === 'at' || k === 'code' || k === 'message')) {
    if (m.code !== undefined && typeof m.code !== 'string') return null
    return m.code === undefined ? { at: 'error', message: m.message } : { at: 'error', code: m.code, message: m.message }
  }
  return null
}

/** Today's start, made on this thread: it waits for the child to say it started (or failed), and goes on after START_HERE_CAP_MS. */
function startHereDefault(file: string, args: readonly string[]): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(file, [...args], { detached: true, stdio: 'ignore' })
    } catch (err) {
      reject(err)
      return
    }
    let done = false
    const settle = (fn: () => void): void => {
      if (done) return
      done = true
      child.unref()
      fn()
    }
    child.once('spawn', () => settle(resolve))
    child.once('error', (err) => settle(() => reject(err)))
    setTimeout(() => settle(resolve), START_HERE_CAP_MS)
  })
}

/**
 * Starts `file` with `args` detached, on a worker thread. Both come from the caller (main) and from nowhere else.
 * Never throws: a start that cannot be made fails `result`.
 */
export function startDetached(file: string, args: readonly string[], options: DetachedStartOptions = {}): DetachedStart {
  const limitMs = options.limitMs ?? DETACHED_START_LIMIT_MS
  const startHere = options.startHere ?? startHereDefault

  let resolveResult!: () => void
  let rejectResult!: (err: Error) => void
  const result = new Promise<void>((resolve, reject) => { resolveResult = resolve; rejectResult = reject })
  let resultDone = false
  const answer = (settle: () => void): void => {
    if (resultDone) return
    resultDone = true
    clearTimeout(limit)
    settle()
  }

  let resolveOver!: (end: StartEnd) => void
  const over = new Promise<StartEnd>((resolve) => { resolveOver = resolve })
  let overDone = false
  const end = (how: StartEnd): void => {
    if (overDone) return
    overDone = true
    resolveOver(how)
  }

  // The limit: with no answer by then the start is failed, never taken as made. What is over stays pending until the worker speaks or ends.
  const limit = setTimeout(() => {
    answer(() => rejectResult(new Error(`The installer did not answer within ${limitMs % 60_000 === 0 ? `${limitMs / 60_000} minutes` : `${Math.round(limitMs / 1000)} seconds`}, so it may not have started.`)))
  }, limitMs)

  let taken = false
  const here = (): void => {
    // The worker failed before it took the start: nothing was started, so the start is made here, once.
    if (taken || overDone) return
    // Unless the limit has already failed the start (the error box is shown): nothing was taken and nothing is started now, and the thread's end
    // is the last word, so what is over settles and the caller's latch is let go.
    if (resultDone) { end('gone'); return }
    startHere(file, args).then(
      () => { answer(resolveResult); end('here') },
      (err) => { answer(() => rejectResult(err instanceof Error ? err : new Error(String(err)))); end('here') },
    )
  }

  let worker: Worker
  try {
    worker = new Worker(DETACHED_START_WORKER_SOURCE, { eval: true, workerData: { file, args: [...args] }, env: process.env })
  } catch {
    here()
    return { result, over, isOver: () => overDone }
  }
  worker.unref()
  worker.on('message', (raw: unknown) => {
    const said = saidFrom(raw)
    if (said === null) return
    if (said.at === 'taken') { taken = true; return }
    if (said.at === 'started') {
      taken = true
      answer(resolveResult)
      end('started')
      return
    }
    const err = Object.assign(new Error(said.message), said.code !== undefined ? { code: said.code } : {})
    answer(() => rejectResult(err))
    end('error')
  })
  // A thread that failed has its own end next; both are heard, and the end decides.
  worker.on('error', () => { /* the end that follows decides */ })
  worker.on('exit', () => {
    if (overDone) return
    if (!taken) { here(); return }
    // It had taken the start and said nothing: no answer, never started again. The limit decides what the app does.
    end('gone')
  })
  return { result, over, isOver: () => overDone }
}
