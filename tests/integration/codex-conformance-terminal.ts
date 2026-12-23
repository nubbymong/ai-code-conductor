// How the conformance suites start a terminal and say how it stands (2.1.3-beta.43, #870): through the app's own watch of
// the start (src/main/pty-start-failure.ts), so a failure's message begins with the time from the start to the exit and,
// for a start that did not connect, gives node-pty's own reason. Used by the CI-only suites, which hand in node-pty's
// spawn: this file loads no node-pty and starts nothing by itself.
import type { IPty, spawn } from 'node-pty'
import { ptyStartFailure, watchPtyStart } from '../../src/main/pty-start-failure'

interface Times { at: number; ended: { at: number; code: number } | null }
const starts = new WeakMap<IPty, Times>()

/** node-pty's spawn, with its start watched and its exit timed. */
export function startTerminal(spawnPty: typeof spawn, ...[file, args, options]: Parameters<typeof spawn>): IPty {
  const times: Times = { at: Date.now(), ended: null }
  const bundled = (options as { useConptyDll?: boolean }).useConptyDll === true
  const child = watchPtyStart({ start: 'agent', bundled }, () => spawnPty(file, args, options))
  starts.set(child, times)
  child.onExit(({ exitCode }) => { times.ended = { at: Date.now(), code: exitCode } })
  return child
}

/** The beginning of a failure's message: how long after its start the terminal ended, how, and why it did not start when node-pty said. */
export function howItStands(child: IPty | null | undefined): string {
  const times = child ? starts.get(child) : undefined
  if (!child || !times) return 'no terminal was started'
  const seconds = (to: number): string => `${((to - times.at) / 1000).toFixed(1)} s`
  if (!times.ended) return `after ${seconds(Date.now())} it was still running`
  const failure = ptyStartFailure(child)
  const why = failure
    ? `the start did not connect: ${failure.reason ?? 'no reason given'}; the spawn call took ${failure.callMs} ms`
    : 'node-pty told of no failed start'
  return `after ${seconds(times.ended.at)} it had ended with code ${times.ended.code} (${why})`
}
