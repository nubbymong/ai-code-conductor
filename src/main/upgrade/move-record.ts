/**
 * The upgrade migration's mark (2.1.3-beta.38): the update flow asks about
 * the old configs once per computer, and this file says it did.
 *
 * A file of its own beside remote-machines.json (instanceRecordPath: per
 * computer, as the machines list is, never app-meta, which follows the
 * resources folder between computers). It keeps the version that wrote it,
 * when, whether the page was shown, and each machine target's answer
 * (added, skipped, not reached, refused): no secret, no folder.
 *
 * It is written when the page is passed, or silently at the first start
 * with nothing to ask (a new install, no SSH config, every machine added
 * and no session left running under tmux). Present, the page is never
 * asked again: a machine added later goes through the tab's Install
 * (the remote cutover's door). Configs that cannot be read leave no mark
 * and do nothing, so the next start asks with the configs it can read.
 *
 * No older file is rewritten: configs.json, session-state.json and
 * settings.json are only read.
 *
 * 2.1.3-beta.39 (containers under machines): the mark gains a `containers`
 * flag. Every mark written now says the pass that writes each container an
 * old config names onto its machine's entries has run for the machines added
 * then; a mark of beta.38 has no flag, and the next start runs that pass once,
 * silently, and writes the flag into it (move-engine.ts).
 */
import type { MoveCounts, MovePlan } from './move-plan'

/** The mark's file name, beside remote-machines.json. */
export const MOVE_RECORD_FILE = 'upgrade-move.json'

export type MoveAnswer = 'added' | 'skipped' | 'notReached' | 'refused'

export interface MoveRecord {
  v: 1
  /** The app version that wrote it. */
  version: string
  /** When, in ms since the epoch. */
  at: number
  /** Whether the page was shown (false: written at a start with nothing to ask). */
  asked: boolean
  /** Each machine target's answer, by `user@host:port`. */
  targets: Record<string, MoveAnswer>
  /** 2.1.3-beta.39: the containers pass ran. Absent on a beta.38 mark. */
  containers?: true
}

/** A mark's text as a record; null when it does not read as one (it is then left as it is). */
export function moveRecordRead(text: string | null): MoveRecord | null {
  if (text === null) return null
  let v: unknown
  try { v = JSON.parse(text) } catch { return null }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (o.v !== 1 || typeof o.version !== 'string' || typeof o.at !== 'number' || typeof o.asked !== 'boolean' || !o.targets || typeof o.targets !== 'object' || Array.isArray(o.targets)) return null
  return { v: 1, version: o.version, at: o.at, asked: o.asked, targets: o.targets as Record<string, MoveAnswer>, ...(o.containers === true ? { containers: true as const } : {}) }
}

/** What a start does about the old configs. */
export type MoveStart =
  /** The page is due: a machine to ask or a session left running under tmux. */
  | 'ask'
  /** Nothing to ask: the mark is written now, silently. */
  | 'mark'
  /** Nothing is done and no mark is written (the mark is there, or the configs or the machines list did not read). */
  | 'nothing'

/** What a start does, from the mark, whether the configs read, and the plan (null: no machines list). */
export function moveStartOf(markPresent: boolean, configsRead: boolean, plan: MovePlan | null): MoveStart {
  if (markPresent || !configsRead || plan === null) return 'nothing'
  return plan.due ? 'ask' : 'mark'
}

/**
 * The mark as the page is passed. A row is added where the machine is on
 * the list now (`added`), refused where the plan refused it, not reached
 * where the page's last Install of it could not reach it, and skipped
 * otherwise: Continue records every unanswered row as skipped.
 */
export function moveRecordOf(plan: MovePlan, added: (target: string) => boolean, notReached: readonly string[], version: string, at: number, asked: boolean): MoveRecord {
  const targets: Record<string, MoveAnswer> = {}
  const unreached = new Set(notReached)
  for (const r of plan.rows) {
    targets[r.target] = added(r.target) ? 'added' : r.state === 'refused' ? 'refused' : unreached.has(r.target) ? 'notReached' : 'skipped'
  }
  return { v: 1, version, at, asked, targets, containers: true }
}

/** The mark's text (one JSON object, a newline after it). */
export function moveRecordText(r: MoveRecord): string {
  return `${JSON.stringify(r)}\n`
}

/**
 * The one line main logs at a start while the mark is absent: counts only,
 * never a host, a user, a label or a folder. CI reads it.
 */
export function moveCountsLine(c: MoveCounts, start: MoveStart): string {
  return `[upgrade] old configs: machines ${c.machines}, configs ${c.configs}, left-running ${c.leftRunning}, left elsewhere ${c.leftElsewhere}, skipped entries ${c.skipped}, switch ${c.switch === 'never' ? 'never saved' : `saved ${c.switch}`}; ${start === 'ask' ? 'page due' : start === 'mark' ? 'nothing to ask, marked' : 'nothing done'}`
}
