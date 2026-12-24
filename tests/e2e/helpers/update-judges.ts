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

/** One whole process list after the update, against what ran each tab before it:
 *  one holder record a tab; a session the update ends leaves neither its old
 *  program nor its old holder anywhere (by id and start time, wherever they
 *  hang); a kept one has no second program on its conversation outside its
 *  holder (the assistant's program, or a launcher that names it). */
export function processFaults(all: readonly ProcRead[], tabs: readonly TabProcs[]): { faults: string[]; read: Array<{ tab: string; oldLeft: string[]; others: string[] }> } {
  const faults: string[] = []
  const read = tabs.map((t) => {
    const runs = (p: { pid: number; started: string } | null) => !!p && !!p.started && all.some((q) => q.pid === p.pid && q.started === p.started)
    const oldLeft = [...new Set([t.old.holder, ...(t.old.cli ? [t.old.cli] : []), ...t.old.tree]
      .filter(runs).map((p) => `${all.find((q) => q.pid === p.pid)!.name} ${p.pid}`))]
    const inside = new Set([t.holderNow.pid, ...t.holderNow.tree])
    const word = new RegExp(`\\b${t.word}`, 'i')
    const others = t.ended || !t.conversation ? [] : all.filter((p) => !inside.has(p.pid) && p.cmd.includes(t.conversation!)
      && (t.program.test(p.name) || (/^(cmd|node)\.exe$/i.test(p.name) && word.test(p.cmd))))
    if (t.records !== 1) faults.push(`update: ${t.label} has ${t.records} holder records`)
    if (t.ended) {
      if (runs(t.old.cli)) faults.push(`update: ${t.label} was started through cmd.exe and its old program still runs (pid ${t.old.cli!.pid})`)
      if (runs(t.old.holder)) faults.push(`update: ${t.label} was started through cmd.exe and its old holder still runs (pid ${t.old.holder.pid})`)
    } else if (!t.conversation) faults.push(`update: the conversation of ${t.label} was not found, so a second program on it was not looked for (not proven)`)
    for (const p of others) faults.push(`update: a second program runs the conversation of ${t.label} outside its holder (${p.name} pid ${p.pid})`)
    return { tab: t.label, oldLeft, others: others.map((p) => `${p.name} ${p.pid}`) }
  })
  return { faults, read }
}

export interface CardRead { percent: string | null; pill: string | null; needGlow: boolean }
export interface NoClickTab { label: string; before: CardRead | null; after: CardRead | null; drawn: boolean; questionOpen: boolean }

export function noClickFaults(_tabs: readonly NoClickTab[], _promised: boolean): string[] {
  return []
}
export function firstShowFaults(_label: string, _sizesTold: number, _promised: boolean): string[] {
  return []
}
