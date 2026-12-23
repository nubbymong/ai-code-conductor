/**
 * What the work under way is for (#849): a tab, and for a start of it or a
 * run's end which one. A line written inside that work says it (log-facts.ts),
 * whatever its text names.
 *
 * Opened at five doors and nowhere else: the one wrap of every IPC handler
 * (ipc-call-tracking.ts), a hook event (session-signals/hooks.ts), a tool call
 * (conductor-mcp-server.ts), a start (pty:spawn), and a run's end
 * (sessions/process-gone.ts, pty-manager.ts).
 *
 * Work is over when what it returns has settled, and then it says nothing and
 * hides what stood around it: a timer or a connection first made inside a
 * handler does not name that tab for ever after. One case goes on: a start its
 * handler left waiting stays open until its run is there, a newer start of the
 * tab is asked for or the tab is closed, and five minutes at most.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { factsForEnd, lastStartOf, noteRunStart, noteRunsAccount, noteStart, noteTabClosed, startOfRun, type LineScope, type LogRunFacts, type StartAsked } from './log-facts'
import { currentRun, pendingStart, session } from './sessions/session-directory'
import type { Run } from './sessions/session-directory'

/** How long a start that waits stays open at most. */
export const START_WAIT_MS = 5 * 60_000

interface Scope extends LineScope { open(): boolean }

const work = new AsyncLocalStorage<Scope>()

/** The work this line is written in, while it is under way. */
export function currentLineScope(): LineScope | undefined {
  const scope = work.getStore()
  return scope?.open() ? scope : undefined
}

/** Run `body` as work for `tab`. `waits`, asked when it ends, says whether it goes on. */
function within<T>(tab: string, run: LogRunFacts | undefined, body: () => T, waits?: () => (() => boolean) | null): T {
  let done = false
  let still: (() => boolean) | null = null
  const end = (): void => { done = true; still = waits?.() ?? null }
  return work.run({ tab, run, open: () => !done || (still?.() ?? false) }, () => {
    let result: T
    try {
      result = body()
    } catch (err) {
      end()
      throw err
    }
    const promise = result as unknown as PromiseLike<unknown> | null | undefined
    if (typeof promise?.then !== 'function') {
      end()
      return result
    }
    return promise.then((value) => { end(); return value }, (err) => { end(); throw err }) as T
  })
}

/** A handler's, a hook event's or a tool call's work for `tab`, when that is a tab's id. */
export function forTab<T>(tab: unknown, body: () => T): T {
  if (typeof tab !== 'string' || (session(tab) === undefined && lastStartOf(tab) === undefined)) return body()
  // Work already open for this tab says more than the tab alone.
  if (currentLineScope()?.tab === tab) return body()
  return within(tab, undefined, body)
}

/** A start of `tab` that was asked for: counted, and the work of it says its number and what it was asked with. */
export function forStart<T>(tab: unknown, asked: StartAsked, body: () => T): T {
  if (typeof tab !== 'string') return body()
  // The run the tab has now keeps the account it has now, whatever this start changes.
  noteRunsAccount(tab)
  const facts = noteStart(tab, asked)
  return within(tab, facts, body, () => {
    if (!pendingStart(tab)) return null
    const until = Date.now() + START_WAIT_MS
    return () => {
      const run = currentRun(tab)
      return lastStartOf(tab) === facts.start && Date.now() <= until && !(run && startOfRun(run) === facts.start)
    }
  })
}

/** A run just adopted, inside the work of the start it came from: the run is told which start that was. */
export function noteRunOfStart(run: Run): void {
  const scope = work.getStore()
  if (scope?.tab === run.session.id && scope.run?.start !== undefined) noteRunStart(run, scope.run)
}

/** The work of ending `run`: its lines say that run's start and account. With no run, the body as it stands. */
export function forRun<T>(run: Run | null | undefined, body: () => T): T {
  if (!run) return body()
  const tab = run.session.id
  return within(tab, factsForEnd(tab, run), body)
}

/** The tab's close: each run of it keeps the account it is on, then nothing more is kept of the tab. With `tabStays`
 *  (the run is stopped and the tab stays on screen, where it may start again) what is kept of the tab stays. */
export function forTabClose<T>(tab: unknown, body: () => T, tabStays = false): T {
  if (typeof tab !== 'string') return body()
  noteRunsAccount(tab)
  try {
    return body()
  } finally {
    if (!tabStays) noteTabClosed(tab)
  }
}
