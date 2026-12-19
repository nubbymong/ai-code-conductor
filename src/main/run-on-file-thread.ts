// A program started from the file thread, so its start is not made on the main thread (2.1.3-beta.40,
// lane FRZ40 pull request 2).
//
// Why: execFile returns at once, but the process is MADE on the thread that calls it. One start of the
// access-list program took 8.4 ms in the middle on a Windows 2025 CI runner (6.7 to 10.4, 21 runs) and
// 13.1 ms on an arm one (12.3 to 13.8), against the 2 ms the plan allowed a timer's work, and a start is
// as long as a stall when the drive does not answer. Every folder proof a timer asks for (the identity
// poll's, a config write's) is several such starts.
//
// What this does: the file thread (file-thread-worker.cjs, job `run`) starts the program, waits for it and
// answers its exit code (and, when asked, what it wrote). The thread is the file thread's, on a lane of its
// own per drive, so nothing new is a thread class and no read of the drive waits behind a program.
//
// What the caller gets:
//  - { code, stdout }: as execFile's callback gave them. `code` is null for a run that did not end on its
//    own (never started, killed on its time limit, printed past its limit).
//  - null: the thread could not take the run (it was refused, or the thread had failed). Nothing was
//    started. The caller starts the program the way it always did, so a file thread that is down is the
//    behaviour of every beta before this one, never worse.
//  - A run that was taken and has not answered within RUN_QUEUE_WAIT_MS, its time limit and
//    RUN_ANSWER_MARGIN_MS (a drive that does not answer holds the thread in the program) is answered as a
//    run that did not end. It is never started a second time, and it is never started AFTER that: the thread
//    does not start a run past its `notAfter`, and a run that does start by then has ended before the
//    caller's give-up (its limit counts from its start).
// The program, its arguments and its time limit are the caller's; the worker accepts only absolute paths
// of two Windows programs (whoami.exe, icacls.exe) and holds the sizes (file-thread-worker.cjs).
import { isAbsolute } from 'path'
import { defaultFileThreads, type FileThreads } from './file-thread'

/** How long past its time limit a run is waited for before it is given up as one that did not end. */
export const RUN_ANSWER_MARGIN_MS = 10_000
/**
 * How long a run may wait behind the runs ahead of it on its drive before it is not started at all. Runs on
 * one drive go one after another on one thread, and a run's own limit counts from its START (spawnSync's), not
 * from its send: a 5 s run behind a 30 s one used to be given up as a run that did not end although it had
 * not started, and then started anyway. The job carries its latest start (`notAfter`, checked by the thread),
 * and the caller waits that long, the run's own limit, and the margin.
 */
export const RUN_QUEUE_WAIT_MS = 60_000

export interface ProgramRunRequest {
  /** The program, by absolute path. */
  program: string
  args: readonly string[]
  /** The path the run concerns: its drive chooses the thread. The program's own path when it concerns none. */
  at: string
  timeoutMs: number
  /** Keep what the program wrote, in this encoding; null drops it. */
  capture: 'utf8' | 'latin1' | null
  /** The environment the program gets (the process's own when not given, as execFile would have). */
  env?: Readonly<Record<string, string>>
  threads?: () => FileThreads
}

export interface ProgramRun {
  code: number | null
  stdout: string
}

const DID_NOT_END: ProgramRun = { code: null, stdout: '' }

/** The process's own environment, text values only. */
function ownEnvironment(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string' && !k.includes('\0') && !v.includes('\0')) out[k] = v
  }
  return out
}

/**
 * One run on the file thread. Answers null AT ONCE (not a promise) when the thread did not take it:
 * nothing was started, and the caller goes on in the same turn with its own start, as it always did (a
 * caller that awaited here would delay its own start by a few turns, which its tests hold it to). Else a
 * promise of the run's answer, or of null when the thread failed with the run out (EWORKER; the program
 * may have been started, and the caller starts it again the way it always did, as a thread that failed
 * is a thread that did not run it). Never rejects.
 */
export function startProgramOnFileThread(request: ProgramRunRequest): Promise<ProgramRun | null> | null {
  // The thread takes absolute paths only (a job's file chooses its drive); anything else is the caller's own start.
  if (!isAbsolute(request.at) || !isAbsolute(request.program)) return null
  let settled = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let resolveRun: (r: ProgramRun | null) => void = () => {}
  const promise = new Promise<ProgramRun | null>((resolve) => { resolveRun = resolve })
  const finish = (r: ProgramRun | null): void => {
    if (settled) return
    settled = true
    if (timer) clearTimeout(timer)
    resolveRun(r)
  }
  let taken = false
  try {
    taken = (request.threads ?? defaultFileThreads)().submit({
      kind: 'run',
      file: request.at,
      program: request.program,
      args: [...request.args],
      timeoutMs: request.timeoutMs,
      capture: request.capture,
      env: request.env ?? ownEnvironment(),
      notAfter: Date.now() + RUN_QUEUE_WAIT_MS,
    }, (answer) => {
      if (answer.kind === 'ran') finish({ code: answer.code, stdout: answer.text })
      else if (answer.kind === 'error' && answer.name === 'EWORKER') finish(null)
      else finish(DID_NOT_END)
    })
  } catch {
    taken = false
  }
  if (!taken) return null
  if (!settled) {
    timer = setTimeout(() => finish(DID_NOT_END), RUN_QUEUE_WAIT_MS + request.timeoutMs + RUN_ANSWER_MARGIN_MS)
    ;(timer as { unref?: () => void }).unref?.()
  }
  return promise
}
