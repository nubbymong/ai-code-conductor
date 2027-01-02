// src/main/session-signals/status.ts
// What a status line means, once it has been parsed and sanitised (ADR-030
// component row 13; 2.1.3-beta.8, section A2). Every delivery calls
// deliverStatus after its shape filter: the /status post (status-post.ts), the
// status file watch (status-file.ts) and a helper tab's frames
// (helper-status.ts). The two sinks are set from main's boot.
import type { BrowserWindow } from 'electron'

import { decorateStatuslineWithColour } from '../account-color'
import { providerMembers } from '../providers'
import { sentinelObserve } from '../sentinel/index'
import { isBackgroundContext } from '../background-context'
import { logWarn } from '../debug-logger'
import { hold } from '../sessions/release-table'
import { currentRun, dropTabFact, launchProviderOf, setTabFact, tabFact } from '../sessions/session-directory'
import { EXTRA_USAGE_OFF, helperFrameBuckets } from '../usage/remote-tab-usage'
import { windowsAgainstHeld, windowsDrawn } from '../usage/reset-agreement'
import { bucketPastReset, withWindowTime } from '../../shared/usage-labels'
import { PROVIDER_IDS, type ProviderId } from '../../shared/providers/ids'
import type { RateLimitExtra, StatuslineData } from '../../shared/types'
import type { UsageBucket } from '../../shared/usage-types'
import { cleanLogHead } from '../log-clean'

/**
 * The usage one status line carries for its account:
 * the windows the status line script read (`usageBuckets`), with the 5-hour
 * and weekly figures the status line holds (`rateLimitCurrent`,
 * `rateLimitWeekly`: Claude Code's own rate limits from its input, else the
 * script's read, statusline.ts) in place of the read ones; with no read at
 * all, those two windows alone. A read window keeps its severity; its share
 * and reset time are the status line's. None, when it carries neither.
 */
export function statuslineUsageOf(data: StatuslineData): UsageBucket[] {
  const read: UsageBucket[] = Array.isArray(data.usageBuckets) ? (data.usageBuckets as UsageBucket[]) : []
  const own = helperFrameBuckets(data)
  if (own.length === 0) return read
  const ownByKey = new Map(own.map((b) => [b.key, b]))
  const used = new Set<string>()
  const out = read.map((b) => {
    const o = b && typeof b === 'object' ? ownByKey.get(b.key) : undefined
    if (!o) return b
    used.add(o.key)
    return { ...b, percent: o.percent, resetsAt: o.resetsAt || b.resetsAt }
  })
  const missing = own.filter((b) => !used.has(b.key))
  return missing.length > 0 ? [...missing, ...out] : out
}

/** What the status line script last read for one local session: the windows it
 *  read, its extra usage with them, and the time the status that carried them
 *  came (PARI42 D24). */
interface LocalRead { at: number; buckets: UsageBucket[]; extra?: RateLimitExtra }

/** The last read of each tab, held under the release table's 'keptRead' row: it goes when the tab's run ends. */
const localReads = new Map<string, LocalRead>()
/** The row's one release: the tab's read is let go of. */
const forgetKeptRead = (tabId: string): void => { localReads.delete(tabId) }
/** The kept reads, for the teardown ledger. */
export const localReadsForTest = (): ReadonlyMap<string, LocalRead> => localReads

/**
 * A local status that carries the session's own windows and no read of the
 * script's (its usage read paused, failed or timed out, which Claude Code's
 * own figures do not wait for) is drawn over the last read the session had,
 * each window with the time of the status that carried it (readingAt), so the
 * limit by model says how old it is and the live figures are laid over what
 * the read has of the same windows (withLocalWindowsDrawn). A read that came
 * empty clears what was kept. Only what is drawn: the filing is not changed.
 */
function withKeptRead(data: StatuslineData, now: number): StatuslineData {
  if (!data.sessionId) return data
  if (Array.isArray(data.usageBuckets)) {
    localReads.delete(data.sessionId)
    if (data.usageBuckets.length > 0) {
      localReads.set(data.sessionId, { at: now, buckets: data.usageBuckets as UsageBucket[], ...(data.rateLimitExtra ? { extra: data.rateLimitExtra } : {}) })
      hold(data.sessionId, 'keptRead', forgetKeptRead)
    }
    return data
  }
  const kept = localReads.get(data.sessionId)
  if (!kept || helperFrameBuckets(data).length === 0) return data
  // Each window of the read keeps the time of its own, else the time of the status that carried the read (usage-labels.ts withWindowTime).
  const timed = kept.buckets.map((b) => withWindowTime(b, kept.at))
  // Its extra usage comes back with it and the time of that read, unless this status has its own.
  const extra = data.rateLimitExtra === undefined && kept.extra ? { rateLimitExtra: kept.extra, rateLimitExtraAt: kept.at } : {}
  return { ...data, usageBuckets: timed as StatuslineData['usageBuckets'], ...extra }
}

/**
 * What a LOCAL tab's strip draws of the windows its status carries
 * (PARI42 D24): the strip draws the windows the status line script read first
 * and its own figures (Claude Code's own 5-hour and weekly ones, live) only
 * without any, so a read taken hours before hid the live figure. For the
 * windows whose keys are in both, usage/reset-agreement.ts windowsDrawn decides
 * (the higher percent of one window; a read the live windows contradict is
 * another account's, so the live two stand alone); a live figure with no reset
 * of its own takes the read window's, as the filing does (statuslineUsageOf).
 * A read the live windows contradict has its extra usage switched off with the
 * rest of it.
 * Windows with no key in common are left as they came: a provider whose limits
 * have other keys than these two is untouched, by key and not by name. Once one
 * key is shared, a live figure the read has no window for is drawn as well. The
 * session's own windows stand first, the 5-hour before the weekly, then the read's
 * others in the read's order; the same payload comes back when nothing changed.
 * Only what is drawn: the filing (statuslineUsageOf) is not changed.
 */
export function withLocalWindowsDrawn(data: StatuslineData, now: number): StatuslineData {
  const read = Array.isArray(data.usageBuckets) ? (data.usageBuckets as UsageBucket[]) : []
  if (read.length === 0) return data
  const own = helperFrameBuckets(data)
  const wasOf = (key: string) => read.find((b) => b && typeof b === 'object' && b.key === key)
  // Windows with no key in common: left as they came.
  if (!own.some((o) => wasOf(o.key))) return data
  // Once one is shared, both live windows are handed over: one the read does not
  // have stands as it is, and the read's other windows stay beside them.
  const live: UsageBucket[] = own.map((o) => {
    const was = wasOf(o.key)
    if (!was) return o
    const resetsAt = o.resetsAt || was.resetsAt
    const timed = typeof was.readingAt === 'number' || was.timeUnknown === true
    // The same window at the same figure, the read with no time of its own: the read's own object, so a tie changes nothing.
    if (!timed && o.percent === was.percent && resetsAt === was.resetsAt) return was
    // The live figure is as current as the status: it takes nothing of the time of the read it stands in for.
    const { readingAt: _at, timeUnknown: _unknown, ...rest } = was
    return { ...rest, percent: o.percent, resetsAt }
  })
  const another = windowsAgainstHeld(live, read, now) === 'contradicts'
  const kept = windowsDrawn(live, [read], now)
  // Nothing changed: every window of the read stands as it came (the list keeps the order the read had).
  if (!another && kept.length === read.length && kept.every((b) => read.includes(b))) return data
  // The session's own windows first (the 5-hour before the weekly, as helperFrameBuckets lists them), then the read's others in its order.
  const ownAt = (b: UsageBucket) => own.findIndex((o) => o.key === b.key)
  const readAt = (b: UsageBucket) => read.findIndex((r) => r && r.key === b.key)
  const out = [
    ...kept.filter((b) => ownAt(b) >= 0).sort((a, b) => ownAt(a) - ownAt(b)),
    ...kept.filter((b) => ownAt(b) < 0).sort((a, b) => readAt(a) - readAt(b)),
  ]
  // Another account's read: its extra usage is not this session's.
  const extra = another ? { rateLimitExtra: { ...EXTRA_USAGE_OFF }, rateLimitExtraAt: undefined } : {}
  return { ...data, usageBuckets: out as StatuslineData['usageBuckets'], ...extra }
}

// #877: the last status a local tab's card was given, a fact of the tab in the session directory. The status line posts it to the app and writes its
// file only when that fails, so a session an update keeps has no file of its own: what is held here is written there as the session is let go of
// (status-file.ts cleanupStatusFile), and read back at its take-over.
const LAST_STATUS = 'lastStatus'
const LAST_STATUS_TABS = 512

const holderOfLast = (id: string): ProviderId | undefined => PROVIDER_IDS.find((p) => tabFact(id, p, LAST_STATUS) !== undefined)

/** A status merged over what the tab was last given, each set of windows with the time it was read. */
function rememberStatus(data: StatuslineData, now: number): void {
  const id = data.sessionId
  const provider = id ? launchProviderOf(id) : null
  if (!id || !provider) return
  const windows = data.rateLimitCurrent !== undefined || data.rateLimitWeekly !== undefined || data.usageBuckets !== undefined
  setTabFact(id, provider, LAST_STATUS, {
    ...(tabFact(id, provider, LAST_STATUS) as StatuslineData | undefined),
    ...data,
    ...(windows ? { rateLimitsAt: data.rateLimitsAt ?? now } : {}),
    ...(data.rateLimitExtra ? { rateLimitExtraAt: data.rateLimitExtraAt ?? now } : {}),
  }, LAST_STATUS_TABS)
}

/** The tab's last status, let go of; undefined when it holds none. */
export function takeLastStatus(id: string): StatuslineData | undefined {
  const provider = holderOfLast(id)
  if (!provider) return undefined
  const last = tabFact(id, provider, LAST_STATUS) as StatuslineData
  dropTabFact(id, provider, LAST_STATUS)
  return last
}

/**
 * A status from before an update, as the tab's card shows it again: no window past its reset, and no name or transcript, which were of the run that
 * said them. To the window alone: nothing is filed from it, an account's usage comes from the account's own reading. `file`: what the status file
 * held, whose `timestamp` is when the status line wrote one it wrote itself. Nothing when a newer status has reached the tab since its take-over.
 */
export function showStatusAgain(data: StatuslineData, file: Record<string, unknown>, win: BrowserWindow): void {
  if (holderOfLast(data.sessionId)) return
  const now = Date.now()
  const wrote = typeof file.timestamp === 'number' ? file.timestamp : now
  const shown: StatuslineData = { ...data }
  delete shown.sessionName
  delete shown.transcriptPath
  if (shown.rateLimitCurrent !== undefined || shown.rateLimitWeekly !== undefined || shown.usageBuckets !== undefined) shown.rateLimitsAt ??= wrote
  if (shown.rateLimitExtra) shown.rateLimitExtraAt = typeof file.rateLimitExtraAt === 'number' ? file.rateLimitExtraAt : wrote
  if (bucketPastReset({ resetsAt: shown.rateLimitCurrentResets ?? '' }, now)) { delete shown.rateLimitCurrent; delete shown.rateLimitCurrentResets }
  if (bucketPastReset({ resetsAt: shown.rateLimitWeeklyResets ?? '' }, now)) { delete shown.rateLimitWeekly; delete shown.rateLimitWeeklyResets }
  if (shown.usageBuckets) shown.usageBuckets = (shown.usageBuckets as UsageBucket[]).filter((b) => !bucketPastReset(b, now)) as StatuslineData['usageBuckets']
  rememberStatus(shown, now)
  if (!win.isDestroyed()) win.webContents.send('statusline:update', decorateStatuslineWithColour(shown))
}

/** The two steps before the sinks, whose throw is logged once per run, not
 *  on every tick. */
type GuardedStep = 'window send' | 'provider step'
const throwLogged = new Set<GuardedStep>()

/** One log line the first time `step` throws in this run; none after it. */
function noteStepThrew(step: GuardedStep, error: unknown): void {
  if (throwLogged.has(step)) return
  throwLogged.add(step)
  try {
    const why = error instanceof Error ? error.message : String(error)
    logWarn(`[status-fan-out] The ${step} threw; the rest of the fan-out still ran (logged once per run): ${cleanLogHead(why, 200)}`)
  } catch { /* the log must not break fan-out */ }
}

/** Test seam: log the next throw of each step again. */
export function _resetStatusThrowLogForTest(): void {
  throwLogged.clear()
}

// Logs v2 (Task 8): the transcript binder sink. The statusline JSON carries
// Claude Code's live `transcript_path` (continuous, exact discovery source);
// every fan-out forwards it here so the binder can tail the file. Registered at
// boot via setTranscriptPathSink(); null until then (and in unit tests).
let transcriptPathSink: ((sessionId: string, path: string) => void) | null = null

/** Register the transcript binder's notify sink (called once at boot). */
export function setTranscriptPathSink(sink: (sessionId: string, path: string) => void): void {
  transcriptPathSink = sink
}

// Plan P2: the account-usage page reuses an OPEN account's live figure instead of
// making its own redundant call. The figure is the buckets a live session's
// statusline just delivered, so it is harvested HERE at the fan-out, through a
// sink (like transcriptPathSink) so this module stays free of the account graph.
// The account email the status line reports goes with it (#509), so the
// figure of a session with no local profile (an SSH tab) can be filed under
// the profile with that email.
type StatuslineUsageSink = (sessionId: string, buckets: unknown, hasCredits: boolean, transcriptPath?: string, accountEmail?: string) => void
let statuslineUsageSink: StatuslineUsageSink | null = null
export function setStatuslineUsageSink(sink: StatuslineUsageSink): void {
  statuslineUsageSink = sink
}

// 2.1.3-beta.44: the model each session has had an answer from, for what its
// account is served (accounts-service noteModelRan). A sink, as the two above are.
let modelRanSink: ((sessionId: string, model: string) => void) | null = null
export function setStatuslineModelSink(sink: (sessionId: string, model: string) => void): void {
  modelRanSink = sink
}

/** What stood when the tab's status first named a model: the run, and the last answer's token figures then. */
const MODEL_NAMED = 'modelNamed'
const MODEL_NAMED_TABS = 512

/**
 * Whether this status says `model` has answered in the tab: the last answer's token figures changed while the status
 * named it, with output of its own. Naming a model (a pick, a resume, a call that is refused) changes none; another
 * model's naming, or a new run of the tab, starts it over.
 */
function answeredBy(id: string, model: string, data: StatuslineData): boolean {
  const run = currentRun(id)
  if (!run?.agent) return false
  const figures = `${data.inputTokens ?? 0}/${data.outputTokens ?? 0}`
  const held = tabFact(id, run.agent, MODEL_NAMED) as { model: string; run: number; figures: string } | undefined
  if (held?.model !== model || held.run !== run.seq) {
    setTabFact(id, run.agent, MODEL_NAMED, { model, run: run.seq, figures }, MODEL_NAMED_TABS)
    return false
  }
  return figures !== held.figures && (data.outputTokens ?? 0) > 0
}

/** How the fan-out reads a payload's usage. */
export interface DeliverStatusOptions {
  /** The bars are this computer's own reading of the account, not the
   *  session's: a frame of a tab through the session helper, whose bars
   *  statusline-watcher.ts joins from what main already holds. They go to the
   *  strip, never to the usage sink, which would file main's own reading back
   *  as the tab's live one. The tab's own windows reach its account through
   *  fileHelperWindows (session-signals/helper-status.ts) and
   *  recordHelperTabUsage instead. */
  usageIsThisComputers?: boolean
}

/**
 * Common fan-out for any parsed StatuslineData payload — used by both the
 * file watcher and the SSH OSC sentinel dispatch path. Sends to the renderer
 * and per-session telemetry subscribers.
 *
 * Tokenomics no longer ingests from the statusline tick (the old
 * tokenomics-manager.handleStatuslineUpdate ran a full ~37k-session aggregate
 * rebuild on EVERY tick — the ~30s UI freeze). The tokenomics worker now
 * indexes from raw transcripts on its own fs-watch/timer.
 */
export function deliverStatus(data: StatuslineData, getWindow: (() => BrowserWindow | null) | null, opts: DeliverStatusOptions = {}): void {
  // Copilot review on PR #31 (p9.17): decorate with accountColour HERE,
  // at the renderer-send site, so the ContextBar sees accountColour. Decorate
  // once and forward the enriched object to every consumer.
  const decorated = decorateStatuslineWithColour(data)
  // While a subagent / dynamic-workflow agent runs under this session, CC's
  // statusline reports the AGENT's model + effort. Strip those two fields from
  // the DISPLAY payload so the strip's pills stay pinned to the main window.
  // Everything else (context %, cost, tokens, rate limits, transcript path)
  // is session- or account-level and still flows. Sentinel (below) and the
  // transcript binder read the RAW `data`, so they are unaffected.
  let forDisplay = decorated
  const background = isBackgroundContext(data.sessionId, data.transcriptPath)
  if (background) {
    forDisplay = { ...decorated }
    delete forDisplay.model
    delete forDisplay.modelId
    delete forDisplay.effortLevel
  }
  // A local tab's windows as the strip draws them (PARI42 D24); a helper tab's
  // are joined in helper-status.ts from its own windows and the reading held.
  if (!opts.usageIsThisComputers) {
    const now = Date.now()
    forDisplay = withLocalWindowsDrawn(withKeptRead(forDisplay, now), now)
    rememberStatus(forDisplay, now)
  }
  // The window send and the provider's step are guarded as the three sinks
  // below are, each on its own: a window torn down between
  // the check and the send, or a provider that throws, must not stop the
  // transcript binder, the usage figure or Sentinel. Each one's first throw
  // in a run is logged; later ones are not, so a step that throws on every
  // tick leaves one line.
  if (getWindow) {
    try {
      const win = getWindow()
      if (win && !win.isDestroyed()) {
        win.webContents.send('statusline:update', forDisplay)
      }
    } catch (error) { noteStepThrew('window send', error) }
  }
  // The provider's step: the session's own package; a status of a tab with no
  // launch of record goes to each package that takes one.
  try {
    const own = data.sessionId ? launchProviderOf(data.sessionId) : null
    for (const { id, call } of providerMembers(['deliverStatusline'])) {
      if (own && id !== own) continue
      try { call(forDisplay) } catch (error) { noteStepThrew('provider step', error) }
    }
  } catch (error) { noteStepThrew('provider step', error) }
  // Logs v2 (Task 8): forward the live transcript path to the binder (continuous,
  // exact discovery source). Guarded — the sink may not be registered yet (and
  // isn't in unit tests). A throw here must not break the statusline pipeline.
  if (data.transcriptPath && data.sessionId && transcriptPathSink) {
    try { transcriptPathSink(data.sessionId, data.transcriptPath) } catch { /* sink must not break fan-out */ }
  }
  // Plan P2: harvest the account-level usage this session just delivered so the
  // account-usage page can reuse an OPEN account's figure. Read from raw `data`
  // (account-level, so unaffected by the subagent model/effort strip on
  // forDisplay). Best-effort and guarded: the sink resolves the session's
  // profile, and must never break the fan-out.
  // With Claude Code's own 5-hour and weekly
  // windows (statuslineUsageOf), so a reading reaches the account even when
  // the status line script read no usage of its own.
  // A payload whose bars are this computer's own
  // reading (a helper tab's frame) is never offered to the sink.
  const usage = data.sessionId && statuslineUsageSink && !opts.usageIsThisComputers ? statuslineUsageOf(data) : []
  if (data.sessionId && usage.length > 0 && statuslineUsageSink) {
    // The transcript path and the account email go with it: a session on
    // this computer is filed under its profile only when the transcript lies
    // in that profile's folder; a session with no local profile (an SSH tab,
    // whose shim sends no transcript path) under the profile that holds the
    // email its status line names.
    try { statuslineUsageSink(data.sessionId, usage, data.rateLimitExtra != null, data.transcriptPath, data.accountEmail) } catch { /* sink must not break fan-out */ }
  }
  // Sentinel Trigger A: observe the raw model id (modelId preferred; fall back to
  // model which may be a display name — the resolver handles both). Safe before
  // initSentinel: sentinelObserve is a no-op when the observer is not yet set.
  const rawModel = data.modelId ?? data.model
  if (typeof rawModel === 'string' && rawModel) {
    // A subagent's status is its own model and figures, so it says nothing of the session's.
    if (data.sessionId && modelRanSink && !background && answeredBy(data.sessionId, rawModel, data)) {
      try { modelRanSink(data.sessionId, rawModel) } catch { /* sink must not break fan-out */ }
    }
    try { sentinelObserve({ kind: 'model', value: rawModel, source: 'statusline' }) } catch { /* must not break fan-out */ }
  }
}
