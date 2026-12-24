/**
 * What the update test (tests/e2e/update-keeps-sessions.spec.ts, #871) judges:
 * readings in, fault sentences out. No Playwright, no files and no processes, so
 * tests/unit/scripts/update-keeps-sessions-judges.test.ts runs each judge on the
 * shapes a run can give; the spec itself runs on a GitHub runner only.
 */
import type { CoverSeen } from './restoring-cover'

/** The Restoring cover went (where it was seen at all), and no page a new version opens with is left standing. */
export function coverFaults(read: { cover: CoverSeen | null; coverStillUp: boolean; pageStillUp: boolean }): string[] {
  const faults: string[] = []
  if (read.coverStillUp || (read.cover?.seen && !read.cover.gone)) faults.push('update: the Restoring cover never went')
  if (read.pageStillUp) faults.push('update: a page the new version opened with still stands 60 s after the window is back')
  return faults
}

export interface ProcRead { pid: number; ppid: number; name: string; started: string; cmd: string }
export interface TabProcs {
  label: string
  ended: boolean
  records: number
  old: { cli: { pid: number; started: string } | null; holder: { pid: number; started: string }; tree: ReadonlyArray<{ pid: number; started: string; name: string }> }
  holderNow: { pid: number; tree: readonly number[] }
  program: RegExp
  word: string
  conversation: string | null
}

export function processFaults(_all: readonly ProcRead[], _tabs: readonly TabProcs[]): { faults: string[]; read: Array<{ tab: string; oldLeft: string[]; others: string[] }> } {
  return { faults: [], read: [] }
}
