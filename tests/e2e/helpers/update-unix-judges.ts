/**
 * What tests/e2e/update-mac-linux.spec.ts judges beyond update-judges.ts:
 * readings in, fault sentences out. No Playwright, no files and no processes,
 * so tests/unit/scripts/update-mac-linux.test.ts runs each judge on the shapes
 * a run can give. A reading that was not taken is a fault ("not proven"), never
 * a pass.
 */

export interface ProcessSeen { pid: number; started: string; name: string }

/** None of a tab's processes is left once the old app has ended (told apart by id and start time). */
export function leftoverFaults(before: ReadonlyArray<{ label: string; processes: readonly ProcessSeen[] }>, now: ReadonlyArray<{ pid: number; started: string }>): string[] {
  const faults: string[] = []
  for (const t of before) {
    if (!t.processes.length) {
      faults.push(`update: no process of ${t.label} was read before the update, so a left-over one was not looked for (not proven)`)
      continue
    }
    const left = t.processes.filter((p) => now.some((q) => q.pid === p.pid && q.started === p.started))
    if (left.length) faults.push(`update: processes of ${t.label} are left over after the old app ended (${left.map((p) => `${p.name} ${p.pid}`).join(', ')})`)
  }
  return faults
}

/** Each tab has its own assistant running once, with no click. */
export function runningFaults(tabs: ReadonlyArray<{ label: string; programs: number }>): string[] {
  return tabs.filter((t) => t.programs !== 1).map((t) => t.programs === 0
    ? `update: no program runs for ${t.label} after the new version is back, with no click`
    : `update: ${t.programs} programs run for ${t.label} after the new version is back`)
}

/** A tab comes back on the one conversation it had, and no second one is started for it. */
export function sameConversationFaults(label: string, before: readonly string[], after: ReadonlyArray<{ id: string; said: readonly string[] }>, first: string): string[] {
  if (before.length !== 1) return [`update: ${label} had ${before.length} conversations before the update, so which one it came back on is not proven`]
  const faults: string[] = []
  const started = after.filter((c) => c.id !== before[0])
  if (started.length) faults.push(`update: a second conversation was started for ${label} (${started.length} beside the one before the update)`)
  const kept = after.find((c) => c.id === before[0])
  if (!kept) faults.push(`update: the conversation ${label} had before the update is gone`)
  else if (!kept.said.some((s) => s.includes(first))) faults.push(`update: the conversation of ${label} no longer holds its first message`)
  return faults
}

/** A tab's command line after the update names no other tab's conversation. */
export function otherConversationFaults(tabs: ReadonlyArray<{ label: string; own: readonly string[]; commands: readonly string[] }>): string[] {
  const faults: string[] = []
  for (const t of tabs) {
    for (const other of tabs) {
      if (other === t) continue
      if (other.own.some((id) => !t.own.includes(id) && t.commands.some((c) => c.includes(id)))) faults.push(`update: the program of ${t.label} was started on the conversation of ${other.label}`)
    }
  }
  return faults
}

/** The close dialog of a version before the Keep running one counts the sessions: "You have N active session(s)". */
export function sessionCountFaults(dialog: string, count: number): string[] {
  const said = /You have (\d+) active session/i.exec(dialog)?.[1]
  if (said === undefined) return ['update: the dialog before the update says no count of sessions (not proven)']
  return Number(said) === count ? [] : [`update: the dialog before the update counts ${said} sessions of ${count}`]
}

/** The lines of app.log that say an error or a warning, and those that say something was not caught. */
export function logTroubles(log: string): { errors: string[]; warnings: string[]; crashes: string[] } {
  const lines = log.split('\n')
  return {
    errors: lines.filter((l) => / \[ERROR\] /.test(l)),
    warnings: lines.filter((l) => / \[WARN\] /.test(l)),
    crashes: lines.filter((l) => / \[ERROR\] (Uncaught exception|Unhandled rejection)(?! \(suppressed)/.test(l)),
  }
}

export interface AllowedError { line: RegExp; why: string }
/** Error lines that are right to see after the click on the update, each with why. Empty: no run has shown one. */
export const ALLOWED_ERRORS: readonly AllowedError[] = []

/** Every error line app.log got after the click on the update, cut to 200 characters (the app cleans each line as it writes it). */
export function errorLineFaults(log: string, clickedAt: string, allowed: readonly AllowedError[] = ALLOWED_ERRORS): string[] {
  if (!clickedAt) return ['log: the click on the update was not reached, so the error lines after it were not read (not proven)']
  const after = log.split('\n').filter((l) => /^\[\d{4}-\d\d-\d\dT[\d:.]+Z\] /.test(l) && l.slice(1, 25) > clickedAt)
  if (!after.length) return ['log: app.log holds no line written after the click on the update (not proven)']
  const errors = logTroubles(after.join('\n')).errors.filter((l) => !allowed.some((a) => a.line.test(l)))
  const named = errors.slice(0, 40).map((l) => `log: ${l.slice(0, 200)}`)
  return errors.length > named.length ? [...named, `log: ${errors.length - named.length} more error lines after the click (app.log)`] : named
}

/** What the main process says of the app's window processes: the window's own now, and each that ended since it was back. */
export interface WindowProcessRead { pid: number; gone: ReadonlyArray<{ reason: string; exitCode: number; main: boolean }> | null }

/** No window process of the new version ends or crashes between its window being back and the end. */
export function windowProcessFaults(atBack: number, atEnd: WindowProcessRead | null): string[] {
  if (!(atBack > 0) || !atEnd?.gone) return ['window: the window process of the new version was not read (not proven)']
  const faults = atEnd.gone.map((g) => `window: ${g.main ? 'the process of the app window' : 'a window process'} of the new version ended (${g.reason}, exit ${g.exitCode})`)
  if (atEnd.pid !== atBack) faults.push(`window: the app window ran in process ${atBack} when it was back and in ${atEnd.pid || 'none'} at the end`)
  return faults
}

/** A tab nobody has touched says idle well after the window is back. */
export function idleCardFaults(label: string, card: { state: string | null } | null | undefined, seconds: number): string[] {
  if (!card) return [`update: the card of ${label} was not read ${seconds} s after the window was back (not proven)`]
  return card.state === 'idle' ? [] : [`update: the card of ${label}, which nobody touched, says ${card.state ?? 'nothing'} ${seconds} s after the window was back, not idle`]
}

/** The turn at work is read while its own tab is in front (a hidden terminal does not repaint), and a row says Working. */
export function workReadFaults(label: string, inFront: boolean, rows: readonly string[]): string[] {
  if (!inFront || !rows.some((l) => l.trim() !== '')) return [`update: the turn at work of ${label} was not read with its tab in front (not proven)`]
  return rows.some((l) => /^\W*Working\b/.test(l)) ? [] : [`update: the screen of ${label} has no row that says Working while its turn is still held`]
}

/**
 * From 2.2.0 on a waiting update is offered with nothing pressed; only GitHub's hourly limit, said in app.log, excuses
 * that. `log` is app.log as it stood before the check pressed Check now: a limit met by that press excuses nothing.
 */
export function offerFaults(from: string, byItself: boolean, log: string): string[] {
  const [major, minor] = from.split('.').map(Number)
  if (byItself || major < 2 || (major === 2 && minor < 2)) return []
  if (/\(rate-limited[:)]/.test(log)) return []
  return [`update: ${from} did not offer the update by itself, and app.log says nothing of GitHub's hourly limit`]
}

/** No service of the new version goes to crashed between its boot line and the quit. */
export function serviceCrashFaults(log: string, version: string, quitAt: string): string[] {
  const lines = log.split('\n')
  const boot = lines.findIndex((l) => l.includes(' [boot] ') && l.includes(` ${version} running as `))
  if (boot < 0) return [`service: app.log holds no boot line of ${version}, so its services were not read (not proven)`]
  if (!quitAt) return ['service: the quit was not reached, so the services of the new version were not read up to it (not proven)']
  return lines.slice(boot + 1)
    .filter((l) => / \[services\] [\w.-]+: [\w-]+ -> crashed\b/.test(l) && l.slice(1, 25) <= quitAt)
    .map((l) => `service: ${l.slice(0, 200)}`)
}

/* ---------- the one known fault ---------- */

export interface StoppedRead { pid: number; started: string; name: string; ppid: number; state: string }
export type LeftRead = StoppedRead & { tab: string }

/**
 * The known fault of the published 2.1.2 on Linux (#965), by its exact shape: of all the sessions' processes one is left
 * after the old app ended, the claude of the Claude tab, stopped (state T) with parent 1. Anything else is not it.
 */
export function knownLeftProcess(from: string, platform: string, claudeTab: string, left: readonly LeftRead[]): LeftRead | null {
  const [p] = left
  const it = from === '2.1.2' && platform === 'linux' && left.length === 1
    && p.tab === claudeTab && p.name === 'claude' && p.state === 'T' && p.ppid === 1
  return it ? p : null
}

/** Two programs run for a tab, and one of them is that process. */
export function isOneOfTwo(programs: ReadonlyArray<{ pid: number; started: string }>, known: { pid: number; started: string }): boolean {
  return programs.length === 2 && programs.some((p) => p.pid === known.pid && p.started === known.started)
}

/** What each later reading found of that process. A reading that was not taken is null. */
export interface KnownLater {
  halfMinute: StoppedRead | null
  newVersion: { process: StoppedRead | null; programs: ReadonlyArray<{ pid: number; started: string }> } | null
  afterQuit: StoppedRead | null
}

/** Each later reading finds the same process as it was, and in the new version it is one of its tab's two programs. */
export function stillKnown(known: LeftRead, later: KnownLater): boolean {
  const same = (now: StoppedRead | null | undefined): boolean => !!now && now.pid === known.pid && now.started === known.started
    && now.name === known.name && now.state === 'T' && now.ppid === 1
  return same(later.halfMinute) && same(later.newVersion?.process) && same(later.afterQuit) && isOneOfTwo(later.newVersion!.programs, known)
}

/** The one line the known fault is written as, in place of the faults it causes. */
export function knownLine(known: LeftRead, held: readonly string[]): string {
  return `KNOWN 2.1.2 on Linux (#965): the claude of ${known.tab} (pid ${known.pid}) is left stopped (state T, parent 1) after the old app ends, and stays; not counted: ${held.join(' | ')}`
}
