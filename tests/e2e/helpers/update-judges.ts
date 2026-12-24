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

/** The question about saved sessions, among the texts of the dialogs that stand. A dialog says its title first:
 *  "Resume sessions" (the window, 2.1.3-beta.43 on) or "Resume previous sessions?" (the card of every version before
 *  it, which an update can start from). Only the start is read: What's new speaks of the window too. */
export function asksAboutSavedSessions(dialogs: readonly string[]): boolean {
  return dialogs.some((d) => /^\s*Resume (previous )?sessions/i.test(d))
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
export interface NoClickTab { label: string; before: CardRead | null; after: CardRead | null; inFront: boolean; rows: number; lastShown: boolean; questionOpen: boolean }

/** What stands last on a tab's screen after the update: the answer of a turn that was done, or given while no app
 *  ran; the question of one left open. A session the update ended is started again on its conversation, which
 *  holds its answer, or else only the message. */
export function lastOnScreen(first: { prompt: string; leave: 'done' | 'asked' | 'working'; answer?: string }, ended: boolean): string {
  if (first.leave === 'done' || (!ended && first.leave === 'working')) return first.answer ?? first.prompt
  return ended ? first.prompt : 'Would you like to run the following command?'
}

/** What the window shows 60 seconds after it is back with no click on a tab, judged for a version that promises
 *  it: each card its status (and the percentage it showed before the update), a question left open its Needs you,
 *  and the terminal of the tab in front its own last answer. A hidden tab's terminal does not paint while it is
 *  off screen: its rows are written down, and judged at its first show. */
export function noClickFaults(tabs: readonly NoClickTab[], promised: boolean): string[] {
  if (!promised) return []
  const faults: string[] = []
  for (const t of tabs) {
    if (!t.after || !(t.after.pill || t.after.percent)) faults.push(`update: the card of ${t.label} shows no status 60 s after the window is back, with no click`)
    if (t.before?.percent && !t.after?.percent) faults.push(`update: the card of ${t.label} showed ${t.before.percent} before the update and no percentage after it, with no click`)
    if (t.inFront && !t.lastShown) faults.push(`update: the terminal of ${t.label}, in front, does not show its last answer 60 s after the window is back, with no click`)
    if (t.questionOpen && !t.after?.needGlow) faults.push('R7: the question left open shows no Needs you 60 s after the update, with no click')
  }
  if (!tabs.some((t) => t.inFront)) faults.push('update: no session\'s terminal is in front 60 s after the window is back, so no screen was judged (not proven)')
  return faults
}

/** A first showing that tells a session a size has its screen drawn anew, which a version that promises the screen back does not do. */
export function firstShowFaults(label: string, sizesTold: number, promised: boolean): string[] {
  return promised && sizesTold > 0 ? [`update: showing ${label} for the first time told its session a size (${sizesTold} sizes), so its screen was drawn anew`] : []
}

export interface DialogRead { summary: string; sessions: Array<{ name: string; kept: boolean }> }
export interface Ending { label: string; ends: boolean }

/** The Keep running dialog before the update: its counts, every session named once, none that will end marked
 *  kept, and, where none will end, every one marked kept. (A kind with one that ends lights none of its chips,
 *  so a kept one unmarked beside it is no fault.) */
export function dialogFaults(dialog: DialogRead | null, tabs: readonly Ending[]): string[] {
  if (!dialog) return ['R5a: the Keep running dialog was not read (not proven)']
  const faults: string[] = []
  const running = Number(/(\d+)\s*running/.exec(dialog.summary)?.[1] ?? NaN)
  const kept = Number(/(\d+)\s*kept/.exec(dialog.summary)?.[1] ?? 0)
  const living = tabs.filter((t) => !t.ends).length
  if (running !== tabs.length) faults.push(`R5a: the dialog counts ${running} running of ${tabs.length} sessions`)
  if (kept !== living) faults.push(`R5a: the dialog says ${kept} kept, and ${living} of the sessions will not end with the update`)
  for (const t of tabs) {
    const named = dialog.sessions.filter((s) => s.name === t.label)
    if (named.length !== 1) faults.push(`R5a: the dialog names ${t.label} ${named.length} times`)
    else if (t.ends && named[0].kept) faults.push(`R5a: the dialog marks ${t.label} kept, and it ends with the update`)
    else if (living === tabs.length && !named[0].kept) faults.push(`R5a: the dialog does not mark ${t.label} kept, and it lives through the update`)
  }
  return faults
}

/** The notices read after the update name no session: the notice is silent about one that could not be kept, and a
 *  kept one is not lost. */
export function noticeFaults(notices: readonly string[], tabs: readonly Ending[]): string[] {
  return tabs.filter((t) => notices.some((n) => n.includes(t.label))).map((t) => t.ends
    ? `R5c: the notice after the update names ${t.label}, which the update ended: the notice says nothing of a session that could not be kept`
    : `R5c: the notice after the update names ${t.label}, which lived through it`)
}

/** A session the update ended comes back on its own conversation: the first message in one, and the message sent
 *  after the update in that one, once. */
export function backFaults(label: string, conversations: ReadonlyArray<{ id: string; said: readonly string[] }>, first: string, back: string): string[] {
  const holding = conversations.filter((c) => c.said.some((s) => s.includes(first)))
  if (holding.length !== 1) return [`R5b: the first message of ${label} is in ${holding.length} conversations`]
  const sent = holding[0].said.filter((s) => s.includes(back)).length
  return sent === 1 ? [] : [`R5b: the message sent to ${label} after the update is in its earlier conversation ${sent} times`]
}

export interface Release { at: number; by: string }

/** The turn at the model spanned the update only where the old app's end let it go, and Codex still waited for it. */
export function heldTurnFaults(released: Release | null, gaveUp: boolean): string[] {
  if (!released) return ['R10: not proven, the held turn was never let go']
  if (released.by !== 'the old app ended') return [`R10: not proven, the turn ended before the old app did (${released.by} let it go at ${released.at} s)`]
  return gaveUp ? ['R10: not proven, Codex gave the held turn up by itself before the model answered'] : []
}

export interface Rollout { file: string; mode: { approval?: unknown; sandbox?: unknown } | null; runs: readonly string[]; turns: number }

/** The turn sent after the update runs with the approval and sandbox of the conversation's turn before it: the
 *  reading taken before the update, and a later turn of the same conversation. A reading missing is not proven. */
export function restFaults(before: Rollout | undefined, after: readonly Rollout[], later: string): string[] {
  const read = (r: Rollout | undefined) => (r?.mode?.approval && r.mode.sandbox ? JSON.stringify([r.mode.approval, r.mode.sandbox]) : null)
  const then = read(before)
  if (!before || !then) return ['R6: not proven, the approval and sandbox before the update were not read']
  const same = after.find((r) => r.file === before.file)
  if (!same?.runs.includes(later)) return ['R6: the message sent after the update is not in the conversation it was before']
  const now = same.turns > before.turns ? read(same) : null
  if (!now) return ['R6: not proven, the turn after the update wrote no approval and sandbox of its own']
  return now === then ? [] : [`R6: the turn after the update has another approval or sandbox (${then} then, ${now} now)`]
}
