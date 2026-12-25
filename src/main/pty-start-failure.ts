/**
 * A terminal that does not start says why (2.1.3-beta.43, #870).
 *
 * On Windows node-pty connects a new terminal after its spawn() has returned.
 * When that does not work, its agent gives the terminal exit code -1 (or the
 * system's error number) and tells the error to an event of its own
 * (windowsPtyAgent.js, _onError). WindowsTerminal is the first to hear that
 * event and drops the error (windowsTerminal.js: it closes and emits 'exit'
 * with the code), so a tab ended with code -1 and nothing anywhere said why.
 * The library is not patched: on this one terminal, the function the agent
 * tells that event with is wrapped, so the error is kept before any listener
 * hears of the exit.
 *
 * Only a start that did not connect tells that event. A program that ran and
 * ended, with whatever code, does not, so it is never called a failed start:
 * nothing here guesses from an exit code or from a terminal that wrote nothing.
 */
import type { IPty } from 'node-pty'
import { stripSpoofableText } from '../shared/safe-text'
import { logWarn } from './debug-logger'

/** Which of the app's starts it was. 'usual' is a session helper terminal started the usual way. */
export type PtyStartKind = 'shell' | 'agent' | 'run' | 'setup' | 'usual'

export interface PtyStartAbout {
  start: PtyStartKind
  /** The tab's or the run's id. */
  id?: string
  /** The assistant's id as its package names it. */
  assistant?: string
  /** node-pty's bundled ConPTY was asked for. */
  bundled?: boolean
}

export type PtyStartFailureKind =
  | 'output-worker-timeout'
  | 'output-worker-exited'
  | 'create-process'
  | 'process-setup'
  | 'conpty-library'
  | 'other'
  | 'none'

export interface PtyStartFailure {
  /** From the call of node-pty's spawn to the error it told, in ms. */
  endedMs: number
  /** How long the call of spawn itself took, in ms. */
  callMs: number
  /** The exit code node-pty gives the terminal, or null when it has none. */
  code: number | null
  kind: PtyStartFailureKind
  /** The system's error number, when the library's words carry one. */
  system: number | null
  /** The library's own words, control and spoofing characters taken out; null when it gave none. */
  reason: string | null
}

/** node-pty's own messages (windowsPtyAgent.js, windowsConoutConnection.js, conpty.cc), by kind. */
const KINDS: ReadonlyArray<readonly [PtyStartFailureKind, RegExp]> = [
  ['output-worker-timeout', /Timed out waiting for ConPTY output worker/],
  ['output-worker-exited', /Conout worker exited/],
  ['create-process', /Cannot create process/],
  ['process-setup', /ProcThreadAttribute/],
  ['conpty-library', /conpty\.dll/i],
]

/** What the error event of node-pty's Windows agent is told through, and the code it gives the exit. */
interface LibraryAgent {
  exitCode?: unknown
  _onError?: { fire?: (error: unknown) => void }
}

const failures = new WeakMap<object, PtyStartFailure>()

function failureOf(error: unknown, code: unknown, callMs: number, endedMs: number): PtyStartFailure {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const words = stripSpoofableText(raw, 300).trim().replace(/[\s.]+$/, '')
  const system = /error code: (\d+)/.exec(raw)
  return {
    endedMs,
    callMs,
    code: typeof code === 'number' && Number.isFinite(code) ? code : null,
    kind: words ? KINDS.find(([, is]) => is.test(raw))?.[0] ?? 'other' : 'none',
    system: system ? Number(system[1]) : null,
    reason: words || null,
  }
}

/** The app log's record of a failed start: kinds, numbers and ids, never the library's words (they can hold a path). */
export function startFailureRecord(about: PtyStartAbout, f: PtyStartFailure): string {
  return `[pty] A terminal did not start: start=${about.start} id=${about.id ?? '-'} assistant=${about.assistant ?? '-'} conpty=${about.bundled ? 'bundled' : 'system'} kind=${f.kind} system=${f.system ?? '-'} code=${f.code ?? '-'} call=${f.callMs}ms ended=${f.endedMs}ms`
}

/**
 * node-pty's spawn (`start`), watched: a start that does not connect is kept
 * for ptyStartFailure and written in the app log. The terminal is node-pty's
 * own, unchanged; where there is no Windows agent (macOS, Linux) nothing is
 * done to it.
 */
export function watchPtyStart(about: PtyStartAbout, start: () => IPty, now: () => number = Date.now): IPty {
  const from = now()
  const proc = start()
  const callMs = now() - from
  const agent = (proc as unknown as { _agent?: LibraryAgent } | null | undefined)?._agent
  const events = agent?._onError
  const tell = events?.fire
  if (!agent || !events || typeof tell !== 'function') return proc
  events.fire = (error) => {
    try {
      const failure = failureOf(error, agent.exitCode, callMs, now() - from)
      failures.set(proc, failure)
      logWarn(startFailureRecord(about, failure))
    } catch { /* the library ends the terminal as it would have */ }
    tell.call(events, error)
  }
  return proc
}

/** Why `proc` did not start, or null for one that started (or is not yet known not to have). */
export function ptyStartFailure(proc: unknown): PtyStartFailure | null {
  return (proc && typeof proc === 'object' ? failures.get(proc) : undefined) ?? null
}

/** A terminal that stands in for another (a session helper's terminal started the usual way) says what that one's start said. */
export function carryStartFailure(from: unknown, to: object): void {
  const failure = ptyStartFailure(from)
  if (failure) failures.set(to, failure)
}

/** What a terminal says of it: how long it took first, then the library's words, or that there were none, then what to do. */
export function startFailureWords(f: PtyStartFailure, next = 'Restart the tab to try again.'): string {
  const after = `After ${(f.endedMs / 1000).toFixed(1)} s`
  return f.reason
    ? `${after} the terminal did not start: ${f.reason}. ${next}`
    : `${after} Windows ended the start and gave no reason. ${next}`
}

/** Writes a failed start into the terminal that asked for it, in red, before its exit is told. Nothing for a terminal that started. */
export function sayStartFailure(proc: unknown, write: (chunk: string) => void, next?: string): void {
  const failure = ptyStartFailure(proc)
  if (failure) write(`\r\n\x1b[31m${startFailureWords(failure, next)}\x1b[0m\r\n`)
}
