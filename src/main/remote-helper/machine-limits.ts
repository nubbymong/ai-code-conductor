/**
 * 2.1.3-beta.42 (PARI42 PR 8, scope 5.3): who asks a machine for the saved copy of its limits, and when.
 *
 * Keyed by the machine (or the container on it: its own device id) and the sign-in folder (the file the provider package names for
 * the account). A tab asks once its connection is up (after its holder answered its attach, so never at a start's expense), and
 * again when it reports new windows; at most once a minute for each key, however many tabs, and one answer serves every tab of the
 * key. A sign-in inside a container tab asks at once (its own once-a-minute rule bounds it, sign-in-notice.ts).
 *
 * Only a connection whose holder offered `limits` and a provider that keeps a copy make an asker (limitsTabOf): no other holder is
 * ever asked. The answer is read strictly (shared/helper-limits.ts); one that does not read is nothing. No timer of its own.
 */
import type { HolderConnection } from '../session-helper/connection'
import { readLimitsReport, type HelperLimitsReport } from '../../shared/helper-limits'

/** At most one ask of a key this often. */
export const LIMITS_ASK_EVERY_MS = 60_000

/** What a tab's session says of itself, read at each look at its machine's own reading (PARI42 PR 9, scope 5.9). */
export interface LimitsSessionFacts {
  /** When this run of the tab started, by this computer's clock; null: not started. */
  since: number | null
  /** The CLI's version, as the session's own status says it; absent: no status came, or none says one. */
  version?: string
  /** When the session last did work: a status that moved its token, cost or line figures; null: none seen. */
  workedAt: number | null
  /** There is nothing a run could read: the machine said the sign-in folder is not signed in, or the CLI signs in with an API key. */
  signedOut: boolean
}

/** One tab's way to ask, and to take an answer. */
export interface LimitsTab {
  key: string
  ask(): Promise<HelperLimitsReport | null>
  /** `receivedAt`: this computer's clock when the answer came. */
  take(report: HelperLimitsReport, receivedAt: number): void
}

interface KeyState {
  askedAt?: number
  /** The asks of the key, numbered as they begin, and the number of the one whose answer is held: an ask that began before it is
   *  dropped however late it answers (after a sign-in it would give the earlier account). */
  asks?: number
  answeredAsk?: number
  answer?: { report: HelperLimitsReport; at: number }
  flying?: Promise<HelperLimitsReport | null>
}

/** One registered tab's way to ask again, and to leave. */
export interface LimitsAsker {
  /** The tab reports new windows: asked if the key's minute has passed. */
  due(): void
  /** An ask at once on the tab's own connection (a sign-in inside a container tab, whose own rule bounds it). */
  now(): Promise<HelperLimitsReport | null>
  /** The tab's run, or this connection of it, is over: it takes nothing more. */
  gone(): void
}

/** The tabs registered under each key, and what each key last asked and got. Keyed by the key, never by a tab. */
const members = new Map<string, Set<LimitsTab>>()
const keys = new Map<string, KeyState>()
let clock: () => number = () => Date.now()

/** For tests: everything forgotten, and the clock. */
export function _resetMachineLimitsForTest(opts: { now?: () => number } = {}): void {
  members.clear()
  keys.clear()
  clock = opts.now ?? (() => Date.now())
}

function stateOf(key: string): KeyState {
  let st = keys.get(key)
  if (!st) {
    st = {}
    keys.set(key, st)
  }
  return st
}

/** One ask on `tab`'s own connection; its answer goes to every tab of the key. A failed ask, or one that does not read, keeps the
 *  answer held before and gives nobody anything. */
function ask(tab: LimitsTab): Promise<HelperLimitsReport | null> {
  const st = stateOf(tab.key)
  st.askedAt = clock()
  const order = (st.asks = (st.asks ?? 0) + 1)
  const flying: Promise<HelperLimitsReport | null> = (async () => {
    let report: HelperLimitsReport | null = null
    try { report = await tab.ask() } catch { report = null }
    if (!report) return null
    if (order < (st.answeredAsk ?? 0)) return st.answer?.report ?? null
    st.answeredAsk = order
    const at = clock()
    st.answer = { report, at }
    for (const t of members.get(tab.key) ?? []) {
      try { t.take(report, at) } catch { /* the tab's own */ }
    }
    return report
  })()
  st.flying = flying
  void flying.finally(() => { if (st.flying === flying) st.flying = undefined })
  return flying
}

/** An ask if the key's minute has passed and none is in flight. */
function askIfDue(tab: LimitsTab): boolean {
  const st = stateOf(tab.key)
  if (st.flying || (st.askedAt !== undefined && clock() - st.askedAt < LIMITS_ASK_EVERY_MS)) return false
  void ask(tab)
  return true
}

/** A tab's connection is up: it is registered under its key, asks if the key's minute has passed, and otherwise takes the answer
 *  held for the key (an ask in flight answers it too). */
export function limitsTabUp(tab: LimitsTab): LimitsAsker {
  const set = members.get(tab.key) ?? new Set<LimitsTab>()
  set.add(tab)
  members.set(tab.key, set)
  if (!askIfDue(tab)) {
    const st = stateOf(tab.key)
    if (st.answer && !st.flying) tab.take(st.answer.report, st.answer.at)
  }
  const here = (): boolean => members.get(tab.key)?.has(tab) === true
  return {
    due: () => { if (here()) askIfDue(tab) },
    now: () => (here() ? ask(tab) : Promise.resolve(null)),
    gone: () => {
      const s = members.get(tab.key)
      s?.delete(tab)
      if (s && s.size === 0) members.delete(tab.key)
    },
  }
}

/** The asker of one tab's connection, or none: a holder that did not offer `limits`, or a provider that names no file. */
export function limitsTabOf(o: {
  conn: Pick<HolderConnection, 'limits' | 'readLimits'>
  did: string
  file: string | null
  take(report: HelperLimitsReport, receivedAt: number): void
}): LimitsTab | null {
  const { conn, file } = o
  if (!conn.limits || !file) return null
  return {
    key: `${o.did}|${file}`,
    ask: async () => {
      const { reply, size } = await conn.readLimits(file)
      return readLimitsReport(reply, size)
    },
    take: o.take,
  }
}
