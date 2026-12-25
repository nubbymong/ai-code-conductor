// src/main/session-signals/helper-status.ts
// The status line of a tab through the session helper on another machine, and
// the account that tab runs on (2.1.3-beta.40, lane LEG39, PR 6: moved here from
// statusline-watcher.ts as it was; the status line's window is now the one
// status-post.ts holds).
import { canonicaliseEmail } from '../../shared/account-chip-color'
import { REMOTE_ACCOUNT_NOT_SHOWN, type RateLimitExtra, type RemoteAccountNotShown, type RemoteUsageNotShown, type StatuslineData } from '../../shared/types'
import type { RemoteAccountUsage, RemoteRunFacts } from '../providers/types'
import type { HelperLimitsReport } from '../../shared/helper-limits'
import { machineCopyReading, type MachineCopyReading } from '../usage/machine-copy'
import { EXTRA_USAGE_OFF, RemoteTabUsageReader, heldProfileFor, helperFrameBuckets } from '../usage/remote-tab-usage'
import { CHECKED_WINDOW_KEYS, windowsAgainstHeld, windowsDrawn } from '../usage/reset-agreement'
import type { UsageBucket } from '../../shared/usage-types'
import { forgetTabLaunch, launchAddressDigest, noteTabLaunch, setFilesOnAgreement, tabLaunchRecord } from '../remote-helper/tab-launch-account'
import { setRunAccount } from '../sessions/session-directory'
import { deliverStatus } from './status'
import { getStatusWindow, sanitiseRateLimitExtra, sanitiseRemoteAccountEmail, sanitiseStatusPayload, sanitiseUsageBuckets } from './status-post'

/**
 * 2.1.3-beta.18 (plan section 3.2): the status line of a tab through the
 * session helper on another machine, as its provider mapped it from the
 * status its holder passed on (remote-helper/signals.ts). It is the tab's own
 * (`appPtyId`): the session id is set here, never read from the host. A path
 * on that host is display text, so no transcript path goes on to the
 * transcript binder and none of the host's usage buckets to the usage sink
 * (docs/remote/helper-protocol.md, payload allow-lists), whatever the mapping
 * gave. Then the shape filter every payload passes (sanitiseStatusPayload)
 * and the same fan-out.
 *
 * 2.1.3-beta.19 section 3: nor does the host's frame give
 * the account label, the extra usage or the not-shown reasons: the label is
 * the tab's start's account read and the bars and extra usage are the reading
 * this computer holds of that account (setHelperAccount), joined to each
 * frame here, each through its own gate. A frame of a tab whose account this
 * computer holds also asks for that reading again once it is due. The bars
 * joined here are that reading, so the fan-out is told they are this
 * computer's own (usageIsThisComputers) and offers them to no usage sink (the
 * sink does not tell a helper frame by its missing transcript path).
 *
 * The tab is a session open on that account, so
 * its 5-hour and weekly windows (the frame's rateLimitCurrent and
 * rateLimitWeekly, which Claude Code there reports to its status line) go to
 * the tab's usage source as the session's live reading (fileHelperWindows);
 * when they change, the reading the strip shows is read again.
 */
export function dispatchHelperStatus(appPtyId: string, line: Readonly<Record<string, unknown>>): void {
  const win = getStatusWindow()
  if (!win) return
  const {
    transcriptPath: _path, usageBuckets: _buckets, rateLimitExtra: _extra, rateLimitExtraAt: _extraAt, accountEmail: _account,
    remoteAccountNotShown: _accountWhy, remoteUsageNotShown: _usageWhy, allowanceCredits: _credits, machineLimits, machineCredits,
    machineTimeUnknown, machineRights, ...shown
  } = line
  const data = sanitiseStatusPayload({ ...shown, sessionId: appPtyId })
  if (!data) return
  // 2.1.3-beta.42 (#847): the mapping's labels are the tab's rights, told to the tab and to the screen's door, which
  // reads the running turn's Plan mode from them.
  if (machineRights && typeof machineRights === 'object') {
    data.rights = machineRights as StatuslineData['rights']
  }
  // The provider mapping's own two names (RemoteStatusLine), bounded as every bucket and credit is.
  const limits = machineLimits === undefined ? undefined : (sanitiseUsageBuckets(machineLimits) as UsageBucket[] | null) ?? undefined
  const credits = machineCreditsOf(machineCredits)
  if (credits !== undefined) data.allowanceCredits = credits
  const st = helperAccounts.get(appPtyId)
  if (st) { st.statusSeen = true; tellTabStatus(appPtyId, st) }
  const buckets = helperFrameBuckets(data)
  // The provider's word that the pair's own time is not known (a machine's report with none that reads).
  const unknown = machineTimeUnknown === true
  const named = limits && limits.length > 0 ? limits : undefined
  if (!st || (buckets.length === 0 && !named)) {
    if (st) noteOwnLimits(st, limits, false)
    deliverStatus({ ...data, ...(unknown ? { windowsTimeUnknown: true } : {}), ...(!st && limits ? { usageBuckets: limits as StatuslineData['usageBuckets'] } : {}), ...helperAccountFields(appPtyId) }, win, { usageIsThisComputers: true })
    refreshHelperUsageIfDue(appPtyId)
    return
  }
  // A status with only limits by name is judged new or held by the same rule as one with windows.
  const key = windowsKey(buckets.length > 0 ? buckets : named!)
  const at = helperNow()
  const verdict = judgeFrame(st, { key, data, at, limits, unknown })
  if (verdict === 'earlier') {
    // Another account's windows (kind b below): neither drawn nor filed.
    deliverStatus({ ...withoutWindows(data), ...helperAccountFields(appPtyId) }, win, { usageIsThisComputers: true })
    return
  }
  if (verdict === 'held' || unknown) {
    // Not known to be new (kind a below), or of a time the machine could not say: drawn muted, with no age, and filed nowhere.
    // The reading this computer holds of the account is still read again once
    // it is due, as for any frame: it files nothing.
    st.seenWindows = key
    noteOwnWindows(st, buckets, null)
    noteOwnLimits(st, limits, true)
    deliverStatus({ ...data, ...helperAccountFields(appPtyId), windowsTimeUnknown: true }, win, { usageIsThisComputers: true })
    refreshHelperUsageIfDue(appPtyId)
    return
  }
  newFrame(appPtyId, data, buckets, limits, key, at)
}

/** The credits a provider's mapping gave: the three fields, or null for none now; undefined for anything else. */
function machineCreditsOf(v: unknown): StatuslineData['allowanceCredits'] | undefined {
  if (v === null) return null
  if (typeof v !== 'object') return undefined
  const c = v as Record<string, unknown>
  if (typeof c.hasCredits !== 'boolean' || typeof c.unlimited !== 'boolean') return undefined
  return { hasCredits: c.hasCredits, unlimited: c.unlimited, balance: typeof c.balance === 'number' && Number.isFinite(c.balance) ? c.balance : null }
}

/** A frame whose windows are known to be new: its own windows are noted BEFORE
 *  its first delivery, so what the strip draws of this frame already has them
 *  (PARI42 D10); then the windows are filed and the strip's reading is read
 *  again once it is due. A status that says when its pair was read (a machine's
 *  own clock, data.rateLimitsAt) is shown and filed with that time, never now. */
function newFrame(appPtyId: string, data: StatuslineData, buckets: UsageBucket[], limits: readonly UsageBucket[] | undefined, key: string, at: number): void {
  const win = getStatusWindow()
  const st = helperAccounts.get(appPtyId)
  if (!win || !st) return
  const made = typeof data.rateLimitsAt === 'number' && Number.isFinite(data.rateLimitsAt) ? data.rateLimitsAt : undefined
  noteOwnLimits(st, limits, false)
  noteOwnWindows(st, buckets, made ?? at)
  deliverStatus({ ...data, ...helperAccountFields(appPtyId) }, win, { usageIsThisComputers: true })
  if (buckets.length === 0) {
    st.seenWindows = key
    refreshHelperUsageIfDue(appPtyId)
    return
  }
  const filed = made === undefined ? buckets : buckets.map((b) => ({ ...b, readingAt: made }))
  if (fileHelperWindows(appPtyId, st, filed, key)) return
  refreshHelperUsageIfDue(appPtyId)
}

/** A frame's windows as one key: a frame that repeats them asks for no new reading. */
function windowsKey(buckets: readonly UsageBucket[]): string {
  return buckets.map((b) => `${b.key}=${b.percent}@${b.resetsAt}`).join(' ')
}

/** The frame without its 5-hour and weekly windows. */
function withoutWindows(data: StatuslineData): StatuslineData {
  const { rateLimitCurrent: _a, rateLimitCurrentResets: _b, rateLimitWeekly: _c, rateLimitWeeklyResets: _d, rateLimitsAt: _e, allowanceCredits: _f, ...rest } = data
  return rest
}

/** The limits a machine's session reports, noted as the tab's own are (PARI42 PR 8): their times are already this computer's
 *  (the provider's mapping), and one held back as not known to be new is marked with no time. */
function noteOwnLimits(st: HelperAccount, limits: readonly UsageBucket[] | undefined, held: boolean): void {
  if (!limits) return
  st.ownLimits = held ? limits.map((b) => { const { readingAt: _at, ...rest } = b; return { ...rest, timeUnknown: true as const } }) : [...limits]
}

// ── PARI42 D9: windows held back until they are known to be new ──
//
// The holder sends the newest status it kept when a start attaches to a
// session kept for it, and again when a link comes back: hours old, perhaps,
// and an earlier account's too. Two kinds of windows are held back:
//   (a) "not known to be new" (HelperAccount.pending, .unsure): every window of
//       a start, until its kind is known (a launch's are its own: released and
//       filed; an attach's kept status stays held), and a replay after a link
//       that came back. Drawn muted with no age (the mark windowsTimeUnknown,
//       main's alone), filed nowhere, until a status with other windows comes.
//   (b) the earlier account's windows (HelperAccount.earlierWindows), replayed
//       at a start on another account: neither drawn nor filed, until a status
//       with other windows comes. A launch lets go of (a) only.
type FrameVerdict = 'earlier' | 'held' | 'new'

/** A status with windows or limits by name, as it came: the key of what it shows, when (by this computer's clock), and whether
 *  the provider said its own time is not known. */
interface HeldFrame { key: string; data: StatuslineData; at: number; limits?: readonly UsageBucket[]; unknown: boolean }

function judgeFrame(st: HelperAccount, frame: HeldFrame): FrameVerdict {
  const { key } = frame
  if (st.earlierWindows !== undefined) {
    if (key === st.earlierWindows) {
      // A link's return that this frame was the replay of: used up with it, so
      // the new account's first status is judged again by its start's kind, as
      // when no link had come back. (An attach's own hold is worked out from
      // the start's kind at the next status with other windows, below.)
      if (st.unsure?.key === null) st.unsure = undefined
      return 'earlier'
    }
    // Windows other than the earlier account's last: the replay is over. Of an
    // attach they are the status its holder kept, so held as kind (a) until
    // others come; of a link that came back (noteHelperRelinked, which
    // set `unsure`) they are the status the holder kept while it was down, held
    // the same; only a launch's own, on a link that held, are drawn as new.
    const relinked = st.unsure !== undefined
    st.earlierWindows = undefined
    st.unsure = relinked || (st.start?.applied && st.start.kind === 'attach') ? { key } : undefined
    if (st.unsure) return 'held'
  }
  if (!st.start?.applied) {
    st.pending = frame
    return 'held'
  }
  if (st.unsure) {
    if (st.unsure.key === null) { st.unsure.key = key; return 'held' }
    if (st.unsure.key === key) return 'held'
    st.unsure = undefined
  }
  return 'new'
}

/** The start's kind is now known: a launch's held windows are its own (released:
 *  drawn with the time they came and filed); an attach's stay held. */
function settleHeldFrames(appPtyId: string, st: HelperAccount, kind: 'launch' | 'attach'): void {
  const pending = st.pending
  st.pending = undefined
  if (kind === 'attach') {
    st.unsure = { key: pending?.key ?? null }
    return
  }
  st.unsure = undefined
  // One of a time not known was drawn so already, and stays filed nowhere.
  if (pending && !pending.unknown) newFrame(appPtyId, pending.data, helperFrameBuckets(pending.data), pending.limits, pending.key, pending.at)
}

/** 2.1.3-beta.42 (PARI42 PR 6, D35): nothing will report the allowance of a tab on a machine whose package waited for a status line
 *  (ProviderRemoteLaunch.noReadingAfterMs) and none came: the strip is sent the one word a local tab is sent at its deadline
 *  (the local tail's telemetry.ts), for the tab's own id and nothing else. A reading that comes later is delivered as any status is
 *  and clears the word in the renderer. */
export function noteHelperNoReading(appPtyId: string): void {
  const win = getStatusWindow()
  if (!win) return
  deliverStatus({ sessionId: appPtyId, usageUnavailable: 'no-reading' }, win, { usageIsThisComputers: true })
}

/** 2.1.3-beta.42 (#847): what the tab is told of its run at a start through the helper: the version of the CLI the
 *  machine's last Check read, or that a kept session's mode is not known until it says. Main's own, never a host's. */
export function noteHelperRunFacts(appPtyId: string, facts: RemoteRunFacts): void {
  const win = getStatusWindow()
  if (!win) return
  deliverStatus({ sessionId: appPtyId, ...(facts.cliVersion !== undefined ? { cliVersion: facts.cliVersion } : {}), ...(facts.rights ? { rights: facts.rights } : {}) }, win, { usageIsThisComputers: true })
}

/** A link of the tab's that came back (remote-helper/signals.ts), told just
 *  before the first status on it that the tab has not had: the status its
 *  holder kept while the link was down, which may be hours old whatever its
 *  windows are (a status the tab already had is dropped by its seq and never
 *  comes here). Held like an attach's: that status's windows, drawn muted and
 *  filed nowhere, until a status with other windows comes. */
export function noteHelperRelinked(appPtyId: string): void {
  const st = helperAccounts.get(appPtyId)
  if (!st) return
  st.unsure = { key: null }
}

// ── 2.1.3-beta.19 section 3: a helper tab's account ──
//
// Every start of a tab through the session helper, launch or attach, reads
// the one host field that names the account its CLI is signed in as
// (remote-helper/host-reads.ts readHostForStart) and hands it here
// (setHelperAccount, through ipc/remote-machines-handlers.ts). The label goes
// through the display gate every account label passes
// (sanitiseRemoteAccountEmail). The weekly bars and extra usage come from
// this computer, never the host, through the usage source the tab's provider
// package hands with the read (ProviderRemoteLaunch.accountUsage): for an
// account it holds (one of that source's account profiles with that email),
// this computer's own usage reading of it (usage/remote-tab-usage.ts; for
// Claude Code, the Account usage page's figure), through the bucket and extra
// usage gates (sanitiseUsageBuckets, sanitiseRateLimitExtra); for one it does
// not hold, or a provider that gives no source, the strip says "not
// available" with the reason. Both are set again at each start, and ride
// every status frame of the tab.

/** The account read a start of the tab gave (remote-helper/host-reads.ts HostAccountRead). */
export type HelperAccountRead = { account: string } | { notShown: RemoteAccountNotShown }

interface HelperAccount {
  /** Which start set it: an older start's late usage reading is not taken. */
  gen: number
  email?: string
  accountNotShown?: RemoteAccountNotShown
  /** The address a start read, where its attach found that it is not the session's account and took the label (applyHelperStart):
   *  the next start of the tab is still judged against it (sameHelperAccount). */
  unshownEmail?: string
  /** The provider package's usage source the start handed, when it gave one
   *  and the start named an account: nothing is looked up without it. */
  usage?: RemoteAccountUsage
  /** The account profile on this computer with that email, when it holds one. */
  profileId?: string
  /** Why no bars are shown, when this computer holds no such account. */
  usageNotShown?: RemoteUsageNotShown
  /** The windows the tab's frames last reported, as a key: a frame that
   *  repeats them asks for no new reading. */
  lastWindows?: string
  /** The windows the tab's frames last showed, filed or not (an account
   *  this computer does not hold has none filed). */
  seenWindows?: string
  /** The tab's own 5-hour and weekly windows, from its last frames, each with
   *  the time its frame came on this computer (readingAt): what the strip
   *  draws of the account's limits is these and the reading held of the
   *  account (usage/reset-agreement.ts windowsDrawn). */
  ownWindows?: UsageBucket[]
  /** The limits the tab's session reports by name (PARI42 PR 8, noteOwnLimits). */
  ownLimits?: UsageBucket[]
  /** How the CLI on the tab's machine is signed in, as this start read it (PARI42 PR 8, D15). */
  signInMethod?: 'apiKey' | 'account'
  /** A sign-in in the session moved the tab to another account since its last start (moveHelperAccount): that start's read of how
   *  the CLI is signed in is of the earlier account. */
  movedSinceStart?: boolean
  /** 2.1.3-beta.44: the tab's session runs on a setup token: its account is the one this computer chose, and what the machine
   *  says of its own sign-in never replaces it. */
  onToken?: boolean
  /** Kind (a), below: windows shown since a replay may have come, as a key
   *  (null: the next frame's windows), held until a status with others comes. */
  unsure?: { key: string | null }
  /** The newest frame with windows or limits that came before this start's
   *  kind was known, held back until it is. */
  pending?: HeldFrame
  /** A status of this start has come (PARI42 D18): told to the usage source once the tab's session on its account is open, and at
   *  each status after it. Set by dispatchHelperStatus, whatever its windows are or whether they are held back. */
  statusSeen?: boolean
  /** The look-up of the account is done (profileId set, or none). */
  resolved?: boolean
  /** The accounts this computer holds, as the look-up found them. */
  held?: ReadonlyArray<{ id: string; accountEmail?: string }>
  /** Whether this start launched the tab's session or attached to one kept
   *  for it, and on which machine (noteHelperStart); `applied` once acted on. */
  start?: { kind: 'launch' | 'attach'; machineId: string; applied: boolean }
  /** The earlier start's last windows, when this start named another
   *  account (owner, 12 Dec 2026): the holder first sends the newest status
   *  it kept, which is the earlier account's, so a frame with these windows
   *  is not filed under this start's account. Cleared by the first frame
   *  with other windows. */
  earlierWindows?: string
  /** PARI42 PR 8: the last answer of the limits read this run's tab was given, and when, by this computer's clock: judged again
   *  against the account each start reads (noteHelperLimits). */
  report?: { report: HelperLimitsReport; receivedAt: number }
  /** PARI42 PR 8: the saved copy of the limits whose two account names agree with this start's account: one more reading of it. */
  copy?: MachineCopyReading
  /** PARI42 PR 8: the address a machine's saved copy is judged by, as its digest (launchAddressDigest), apart from the label: the
   *  start's read, until an attach takes the account its session was launched on (applyHelperStart), and none where no address
   *  of that one is known, or the profile held for it has signed in as another account since. */
  copyFor?: string
  /** PARI42 PR 8: whether the start runs on the account's own folder or on the machine's own sign-in, for the header. */
  binding?: 'own' | 'folder'
}

const helperAccounts = new Map<string, HelperAccount>()
let helperAccountGen = 0

/** One reader per usage source: a reading through one provider's source never
 *  serves another's tab, and one reading serves every tab of a source on an
 *  account (a provider package hands the same source at each start). */
let helperReaders = new WeakMap<RemoteAccountUsage, RemoteTabUsageReader>()
let helperReaderClock: { now?: () => number; maxAgeMs?: number } = {}

function readerFor(source: RemoteAccountUsage): RemoteTabUsageReader {
  let reader = helperReaders.get(source)
  if (!reader) {
    reader = new RemoteTabUsageReader({ usage: (id) => source.usage(id), staleShown: source.staleReadingShown === true, ...helperReaderClock })
    helperReaders.set(source, reader)
  }
  return reader
}

/** Test seam: the readers' clock, and fresh readers and tab map. */
export function _resetHelperUsageForTest(opts: { now?: () => number; maxAgeMs?: number } = {}): void {
  helperReaderClock = opts
  helperReaders = new WeakMap()
  helperAccounts.clear()
  tabCalls.clear()
}

/** This computer's clock for a helper tab's windows: the readers' (a test's) or the real one. */
function helperNow(): number {
  return helperReaderClock.now?.() ?? Date.now()
}

/** The windows a frame reports are the tab's own, with the time it came (`at`);
 *  held back as not known to be new (`at` null), with none, and marked so. A
 *  window the frame does not report keeps the one an earlier frame gave; a held
 *  one equal to a figure already shown with a known time leaves that time. */
function noteOwnWindows(st: HelperAccount, fresh: readonly UsageBucket[], at: number | null): void {
  const byKey = new Map((st.ownWindows ?? []).map((b) => [b.key, b]))
  for (const b of fresh) {
    const shown = byKey.get(b.key)
    if (at !== null) byKey.set(b.key, { ...b, readingAt: at })
    else if (!(shown && shown.timeUnknown !== true && shown.percent === b.percent && shown.resetsAt === b.resetsAt)) byKey.set(b.key, { ...b, timeUnknown: true })
  }
  st.ownWindows = CHECKED_WINDOW_KEYS.map((k) => byKey.get(k)).filter((b): b is UsageBucket => b !== undefined)
}

/** The account fields a helper tab's strip and header show, each already through its gate. */
function helperAccountFields(appPtyId: string): Partial<StatuslineData> {
  const st = helperAccounts.get(appPtyId)
  if (!st) return {}
  const out: Partial<StatuslineData> = {}
  if (st.email) out.accountEmail = st.email
  else if (st.accountNotShown) out.remoteAccountNotShown = st.accountNotShown
  if (st.binding) out.remoteAccountBinding = st.binding
  if (st.onToken !== undefined) out.remoteTokenSignIn = st.onToken
  if (st.signInMethod) out.remoteSignInMethod = st.signInMethod
  let why: RemoteUsageNotShown | undefined = st.usageNotShown
  const held = st.profileId && st.usage ? readerFor(st.usage).newest(st.profileId) : undefined
  const view = held?.shown ? held : undefined
  const now = helperNow()
  // What the strip draws: the tab's own windows, the reading held of the
  // account and the machine's saved copy of it as one list (PARI42 D10, PR 8).
  // A reading the tab's own windows contradict is another account's: none of
  // it is drawn, nor its extra usage.
  const mine = st.ownWindows ?? []
  const another = (buckets: UsageBucket[]): boolean => mine.length > 0 && windowsAgainstHeld(mine, buckets, now) === 'contradicts'
  const copy = st.copy && !another(st.copy.buckets) ? st.copy : undefined
  // The limits the tab's own session reports by name (PARI42 PR 8), one more reading.
  const reported = st.ownLimits ?? []
  if (view || copy || reported.length > 0) {
    const readings = [...(view ? [view.buckets] : []), ...(copy ? [copy.buckets] : []), ...(reported.length > 0 ? [reported] : [])]
    // The own windows only against readings that name the same windows (their
    // keys): a provider whose limits have other keys than these two is drawn
    // as it came, by key and not by provider.
    const own = mine.length > 0 && readings.some((r) => r.some((b) => mine.some((o) => o.key === b.key))) ? mine : []
    const buckets = sanitiseUsageBuckets(windowsDrawn(own, readings, now))
    // Extra usage: the newer statement of the held reading's credits and the copy's wins, on or off, each at its own time (both by
    // this computer's clock), and is drawn with it; one that says nothing of it takes no part.
    const extras: Array<{ extra: RateLimitExtra; at: number | undefined }> = []
    if (view && !another(view.buckets)) {
      if (view.extra.enabled) extras.push({ extra: view.extra, at: view.extraAt })
      else if (view.extraOffAt !== undefined) extras.push({ extra: EXTRA_USAGE_OFF, at: view.extraOffAt })
    }
    if (copy?.extra) extras.push({ extra: copy.extra, at: copy.at })
    const newest = extras.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]
    const extra = sanitiseRateLimitExtra(newest?.extra ?? (view && !another(view.buckets) ? view.extra : EXTRA_USAGE_OFF))
    if (buckets && buckets.length > 0) { out.usageBuckets = buckets as StatuslineData['usageBuckets']; why = undefined }
    else why = 'no-reading'
    // A figure the gate refuses switches the block off: the strip keeps
    // the last extra usage it was given, so leaving it out would leave an
    // earlier reading's block showing.
    out.rateLimitExtra = extra ?? { ...EXTRA_USAGE_OFF }
    if (extra?.enabled === true && newest?.at !== undefined) out.rateLimitExtraAt = newest.at
  } else if (held && !held.shown) {
    why = held.why
  }
  // No reading yet: nothing, so no empty or zero bar shows while it comes.
  if (why) {
    out.remoteUsageNotShown = why
    // An earlier start's bars and extra usage (another account) are cleared.
    out.usageBuckets = []
    out.rateLimitExtra = { ...EXTRA_USAGE_OFF }
  }
  return out
}

/** The tab's account fields alone, at once (before its first status frame).
 *  Its bars are this computer's own reading, as a frame's are. */
function deliverHelperAccount(appPtyId: string): void {
  const win = getStatusWindow()
  if (!win || !helperAccounts.has(appPtyId)) return
  deliverStatus({ sessionId: appPtyId, ...helperAccountFields(appPtyId) }, win, { usageIsThisComputers: true })
}

/** One usage reading of a held account's tab; delivered when it lands, if that start still stands. */
async function readHelperUsage(appPtyId: string, gen: number): Promise<void> {
  const st = helperAccounts.get(appPtyId)
  if (!st?.profileId || !st.usage || st.gen !== gen) return
  await readerFor(st.usage).read(st.profileId)
  if (helperAccounts.get(appPtyId)?.gen !== gen) return
  deliverHelperAccount(appPtyId)
}

function refreshHelperUsageIfDue(appPtyId: string): void {
  const st = helperAccounts.get(appPtyId)
  if (!st?.profileId || !st.usage || !readerFor(st.usage).due(st.profileId)) return
  void readHelperUsage(appPtyId, st.gen).catch(() => { /* a reading that fails shows not available */ })
}

/**
 * The windows a frame of a held account's tab
 * reports, handed to its usage source as its session's live reading
 * (RemoteAccountUsage.tabReading), every frame that carries one. True when
 * they changed: the strip's reading is then read again once they are filed
 * (so it takes them), and the caller asks for nothing more.
 */
function fileHelperWindows(appPtyId: string, st: HelperAccount, buckets: readonly UsageBucket[], key: string): boolean {
  // Every start keeps the windows its tab last showed, held account or not,
  // for the next start to know them (setHelperAccount).
  st.seenWindows = key
  const source = st.usage
  if (!st.profileId || !source?.tabReading) return false
  const { gen, profileId } = st
  const changed = st.lastWindows !== key
  st.lastWindows = key
  void inTabOrder(appPtyId, () => source.tabReading?.(appPtyId, profileId, [...buckets])).then(async () => {
    if (!changed || helperAccounts.get(appPtyId)?.gen !== gen) return
    readerFor(source).markDue(profileId)
    await readHelperUsage(appPtyId, gen)
  }).catch(() => { /* a reading that fails shows not available */ })
  return changed
}

/** Each tab's calls to its usage source's session hooks, in the order they
 *  were made: a session's open, its readings and its end land in that order
 *  however long each takes (Claude Code's loads its module first), so a late
 *  end never clears a later start's session, nor a reading land before its
 *  session opens. */
const tabCalls = new Map<string, Promise<void>>()

function inTabOrder(appPtyId: string, call: () => void | Promise<void>): Promise<void> {
  const prev = tabCalls.get(appPtyId) ?? Promise.resolve()
  const next = prev.then(call).catch(() => { /* a hook that fails changes nothing */ })
  tabCalls.set(appPtyId, next)
  void next.then(() => { if (tabCalls.get(appPtyId) === next) tabCalls.delete(appPtyId) })
  return next
}

/** The tab has sent a status (PARI42 D18): its usage source is told, in order after the session's open, when the tab's session is open
 *  on an account this computer holds (a tab with none holds nothing, and a source with no hook is told nothing). */
function tellTabStatus(appPtyId: string, st: HelperAccount): void {
  const source = st.usage
  if (!st.profileId || !source?.tabStatus) return
  void inTabOrder(appPtyId, () => source.tabStatus?.(appPtyId))
}

/** The tab's session on its held account is over (the tab ended, or a new
 *  start of it reads its account again): its usage source is told. */
function endHelperTabSession(appPtyId: string, st: HelperAccount | undefined): void {
  const source = st?.usage
  if (!st?.profileId || !source?.tabSession) return
  void inTabOrder(appPtyId, () => source.tabSession?.(appPtyId, null))
}

/**
 * The account one start of a tab through the session helper read on its
 * host, launch or attach (remote-helper/signals.ts RemoteSignals.account),
 * with `usage`, the tab's provider package's usage source
 * (ProviderRemoteLaunch.accountUsage): sets the tab's label and the source of
 * its weekly bars and extra usage again, delivers the label at once, and
 * reads the usage of an account this computer holds through that source.
 * With no source, nothing is looked up: the strip says "not available".
 */
export function setHelperAccount(appPtyId: string, read: HelperAccountRead, usage: RemoteAccountUsage | undefined, binding?: 'own' | 'folder'): void {
  // The earlier start's session on its account is over: this start reads its own.
  const earlier = helperAccounts.get(appPtyId)
  endHelperTabSession(appPtyId, earlier)
  const gen = ++helperAccountGen
  const email = read && 'account' in read ? sanitiseRemoteAccountEmail(read.account) : undefined
  const st: HelperAccount = { gen }
  if (read && 'token' in read && read.token) st.onToken = true
  const bound = binding ?? earlier?.binding
  if (bound) st.binding = bound
  // The run's last answer of the limits read is judged again against this start's account (PARI42 PR 8).
  if (earlier?.report) st.report = earlier.report
  // Another account than the earlier start's: that start's last windows
  // (or the ones it was still waiting to see pass) are not this account's.
  const carried = earlier?.seenWindows ?? earlier?.earlierWindows
  if (carried !== undefined && !sameHelperAccount(earlier, email, usage)) st.earlierWindows = carried
  if (email) { st.email = email; st.copyFor = launchAddressDigest(email) }
  else st.accountNotShown = read && 'notShown' in read && REMOTE_ACCOUNT_NOT_SHOWN.includes(read.notShown) ? read.notShown : 'no-account'
  const source = usage && typeof usage.profiles === 'function' && typeof usage.usage === 'function' ? usage : undefined
  // No account named, or no usage source from the provider: this computer
  // holds no reading of it; the tab's machine uses its own sign-in.
  if (!email || !source) st.usageNotShown = 'own-sign-in'
  else st.usage = source
  helperAccounts.set(appPtyId, st)
  applyHelperCopy(st)
  deliverHelperAccount(appPtyId)
  if (!email || !source) {
    st.resolved = true
    setRunAccount(appPtyId, undefined)
    return
  }
  void (async () => {
    let profiles: ReadonlyArray<{ id: string; accountEmail?: string }> = []
    try { profiles = await source.profiles() } catch { profiles = [] }
    const now = helperAccounts.get(appPtyId)
    if (!now || now.gen !== gen) return
    now.held = profiles
    // 2.1.3-beta.25 plan phase 5: a source that names the tab's account (a
    // provider whose accounts here carry no email) is that account,
    // while this computer still lists it; else the profile with that email.
    const named = typeof source.account === 'string' && source.account !== '' ? source.account : undefined
    const id = named !== undefined ? (profiles.some((p) => p.id === named) ? named : undefined) : heldProfileFor(email, profiles)
    if (!id) {
      now.usageNotShown = 'own-sign-in'
      now.resolved = true
      setRunAccount(appPtyId, undefined)
      deliverHelperAccount(appPtyId)
      await applyHelperStart(appPtyId)
      return
    }
    now.profileId = id
    now.resolved = true
    // S2.7.4: the tab runs on the account this start found here (session-directory.ts accountOf).
    setRunAccount(appPtyId, id)
    // The tab is a session open on that account (in use on the Accounts
    // page), told before any of its readings and before this start's end,
    // which tells its usage source in turn.
    if (source.tabSession) await inTabOrder(appPtyId, () => source.tabSession?.(appPtyId, id))
    // A status that came before the session was open is told now, in order after the open (PARI42 D18).
    if (now.statusSeen) tellTabStatus(appPtyId, now)
    await readHelperUsage(appPtyId, gen)
    await applyHelperStart(appPtyId)
    // A copy that came before the account was found here is filed now (PARI42 PR 8).
    const found = helperAccounts.get(appPtyId)
    if (found?.gen === gen) fileHelperCopy(appPtyId, found)
  })().catch(() => { /* a reading that fails shows not available */ })
}

/** 2.1.3-beta.42 (PARI42 PR 8, D15): how the CLI on the tab's machine is signed in, kept for the tab's status. The answer of a
 *  start's read, so it is dropped for a tab that has moved to another account since that start. */
export function noteHelperSignInMethod(appPtyId: string, method: 'apiKey' | 'account'): void {
  const st = helperAccounts.get(appPtyId)
  if (!st || st.movedSinceStart || st.onToken || (method !== 'apiKey' && method !== 'account')) return
  st.signInMethod = method
  deliverHelperAccount(appPtyId)
}

/**
 * 2.1.3-beta.42 (PARI42 PR 8, scope 5.2 and 5.4): the answer of the limits read for one tab (the holder's `limits.report`, or an
 * older holder's field read), received at `receivedAt` by this computer's clock. The copy is taken only when both account names
 * agree: it belongs to the folder's sign-in (its accountUuid is the folder's account's), and that sign-in is the tab's (the
 * folder's address is the tab's, in the canonical form, compared by its digest). Then it is one more reading of what the strip
 * draws, and, for an account this computer holds, filed under it with its own time. Otherwise nothing is drawn or filed. It never
 * moves the tab's account.
 */
export function noteHelperLimits(appPtyId: string, report: HelperLimitsReport, receivedAt: number): void {
  const st = helperAccounts.get(appPtyId)
  if (!st) return
  st.report = { report, receivedAt }
  if (!applyHelperCopy(st)) return
  deliverHelperAccount(appPtyId)
  fileHelperCopy(appPtyId, st)
}

/** Takes the copy of the run's last answer for this start's account (`copyFor`), when both names agree; a copy older than the one
 *  held replaces nothing. True when it was taken. */
function applyHelperCopy(st: HelperAccount): boolean {
  const held = st.report
  if (!held || !st.copyFor) return false
  const { copy, account } = held.report
  if (!copy || !account || copy.accountUuid !== account.uuid || launchAddressDigest(account.email) !== st.copyFor) return false
  const reading = machineCopyReading(held.report, held.receivedAt)
  if (!reading || (st.copy && reading.at < st.copy.at)) return false
  st.copy = reading
  return true
}

/** The copy, handed to the tab's usage source for the account this computer holds (RemoteAccountUsage.tabCopy), in the order of the
 *  tab's calls; the strip's reading is then read again. */
function fileHelperCopy(appPtyId: string, st: HelperAccount): void {
  const source = st.usage
  const copy = st.copy
  if (!st.profileId || !source?.tabCopy || !copy) return
  const { gen, profileId } = st
  const reading = { buckets: copy.buckets, ...(copy.credits ? { credits: copy.credits } : {}), at: copy.at }
  void inTabOrder(appPtyId, () => source.tabCopy?.(appPtyId, profileId, reading)).then(async () => {
    if (helperAccounts.get(appPtyId)?.gen !== gen) return
    readerFor(source).markDue(profileId)
    await readHelperUsage(appPtyId, gen)
  }).catch(() => { /* a reading that fails shows not available */ })
}

/**
 * Whether one start of a tab launched its session or attached to one kept
 * for it, on machine `machineId` (owner, 12 Dec 2026; remote-helper/
 * signals.ts RemoteSignals.started, once its holder answered). A launch
 * keeps the account its start read as the tab's (remote-helper/
 * tab-launch-account.ts). An attach takes the account kept for its launch on
 * that machine, whatever the machine's CLI names now, unless that account has
 * since been signed in as another one here (applyHelperStart); with none kept,
 * it keeps the account its start read, and its frames are filed only when they
 * agree with that account's held reading.
 */
export function noteHelperStart(appPtyId: string, kind: 'launch' | 'attach', machineId: string): void {
  let st = helperAccounts.get(appPtyId)
  // No account read for the tab (none named, or none made at this start and
  // none before it in this run): nothing is filed, nothing is kept. An attach
  // still holds the kept status back as it does with an account (D9), so it
  // gets a bare record: no account, no source, and so nothing to file under.
  if (!st) {
    if (kind !== 'attach') return
    st = { gen: ++helperAccountGen, resolved: true }
    helperAccounts.set(appPtyId, st)
  }
  st.start = { kind, machineId, applied: false }
  void applyHelperStart(appPtyId).catch(() => { /* a reading that fails shows not available */ })
}

/** Acts on a start's launch-or-attach once both it and the account's
 *  look-up are known. */
async function applyHelperStart(appPtyId: string): Promise<void> {
  const st = helperAccounts.get(appPtyId)
  if (!st?.start || st.start.applied || !st.resolved) return
  st.start.applied = true
  const { kind, machineId } = st.start
  if (kind === 'launch') {
    setFilesOnAgreement(appPtyId, false)
    noteTabLaunch(appPtyId, machineId, st.profileId ?? null, st.copyFor, st.onToken)
    // The kind is known: a launch's windows held back are its own (D9).
    settleHeldFrames(appPtyId, st, kind)
    return
  }
  // An attach's kept status, and any replayed after it, stay held back (D9).
  settleHeldFrames(appPtyId, st, kind)
  const kept = tabLaunchRecord(appPtyId)
  // 2.1.3-beta.44: an attached session is on a token where its launch was, and the window is told where that says otherwise.
  const wasOnToken = st.onToken === true
  if (kept && kept.machineId === machineId) st.onToken = kept.token === true
  const tokenTold = wasOnToken !== (st.onToken === true)
  if (!kept || kept.machineId !== machineId) {
    setFilesOnAgreement(appPtyId, st.profileId !== undefined)
    return
  }
  setFilesOnAgreement(appPtyId, false)
  const source = st.usage
  const named = typeof source?.account === 'string' && source.account !== ''
  const listed = kept.profileId !== null && st.held?.some((p) => p.id === kept.profileId) ? kept.profileId : undefined
  // PARI42 PR 8: the session kept for the tab runs on the account it was launched on, and a machine's saved copy is judged by that
  // account's own address from here on: this computer's for an account it holds, else the digest its launch kept. Where the launch
  // kept a digest, a held profile gives its copy only while its address is still the launch's: the profile may have signed in as
  // another account since, and then neither account's copy is this session's. A record from before the digest has none: there the
  // held profile's address is taken where the attach moved or there is no account held, and else the start's read stands.
  const address = listed === undefined ? undefined : st.held?.find((p) => p.id === listed)?.accountEmail
  const mine = address ? launchAddressDigest(address) : undefined
  const judged = listed === undefined ? kept.addressDigest : kept.addressDigest === undefined || mine === kept.addressDigest ? mine : undefined
  // The same comparison decides the profile: one found by its address that no longer has the launch's is not the session's account,
  // so the tab is on an account not held here. A source that names its account itself has named it, whatever its address.
  const another = !named && listed !== undefined && kept.addressDigest !== undefined && mine !== kept.addressDigest
  const want = another ? undefined : listed
  // With no account here for this session, an address that is not the one it was launched with names another account than the
  // session's: the tab takes no label of it, and the header says why.
  const strange = want === undefined && kept.addressDigest !== undefined && st.email !== undefined && launchAddressDigest(st.email) !== kept.addressDigest
  if (strange) { st.unshownEmail = st.email; st.email = undefined; st.accountNotShown = 'other-account' }
  const moved = source !== undefined && want !== st.profileId
  if (moved || want === undefined || (kept.addressDigest !== undefined && judged !== st.copyFor)) {
    const before = st.copy
    st.copyFor = judged
    st.copy = undefined
    applyHelperCopy(st)
    if (!moved && (before || st.copy)) deliverHelperAccount(appPtyId)
  }
  if ((strange || tokenTold) && !moved) deliverHelperAccount(appPtyId)
  if (!source || !moved) return
  endHelperTabSession(appPtyId, st)
  const gen = st.gen
  st.profileId = want
  setRunAccount(appPtyId, want) // S2.7.4: the account kept for its launch is the tab's
  st.lastWindows = undefined
  if (!want) {
    st.usageNotShown = 'own-sign-in'
    deliverHelperAccount(appPtyId)
    return
  }
  st.usageNotShown = undefined
  // Its label: that account's own (a source that names accounts by their
  // folder keeps the start's read).
  const label = named ? undefined : sanitiseRemoteAccountEmail(st.held?.find((p) => p.id === want)?.accountEmail)
  if (label) { st.email = label; st.accountNotShown = undefined }
  if (source.tabSession) await inTabOrder(appPtyId, () => source.tabSession?.(appPtyId, want))
  if (helperAccounts.get(appPtyId)?.gen !== gen) return
  // A copy that came before the account moved is filed under the account its names agree with (PARI42 PR 8).
  fileHelperCopy(appPtyId, st)
  if (st.statusSeen) tellTabStatus(appPtyId, st) // the session was opened afresh: what this start's status said is told again (PARI42 D18)
  await readHelperUsage(appPtyId, gen)
}

/**
 * 2.1.3-beta.42 (PARI42 PR 5, D8): the account a tab's session runs on changed inside it (a /login typed in the session; its machine
 * was read again, remote-helper/sign-in-notice.ts), and `read` names the new account. The tab takes it as a launch would: its label
 * and its figures' account are the new account's, and its launch's record is rewritten to the account this computer holds for it
 * (or none), so that the next attach to the kept session, after the app starts again, is on the new account and files nothing under
 * the earlier one. The earlier account's last windows are neither drawn nor filed under the new one (setHelperAccount keeps them as
 * the earlier ones, D9), the tab's session on the earlier account is ended, and its figures are filed as any launch's are.
 *
 * 'same': the new account is the one the tab is on already (by the canonical form of its email), so nothing changed. 'unusable': the
 * tab has no account record (it ended), or the read named no label the strip can draw: nothing changed.
 */
export function moveHelperAccount(appPtyId: string, read: { account: string }, usage: RemoteAccountUsage | undefined, machineId: string): 'moved' | 'same' | 'unusable' {
  const email = sanitiseRemoteAccountEmail(read.account)
  const st = helperAccounts.get(appPtyId)
  if (!email || !st) return 'unusable'
  if (st.onToken) return 'same'
  if (st.email !== undefined && canonicaliseEmail(st.email) === canonicaliseEmail(email)) return 'same'
  st.unshownEmail = undefined // a sign-in inside the session is a change of account, whatever an attach read before it
  setHelperAccount(appPtyId, { account: email }, usage)
  const moved = helperAccounts.get(appPtyId)
  if (moved) moved.movedSinceStart = true
  noteHelperStart(appPtyId, 'launch', machineId)
  return 'moved'
}

/** Whether a start names the same account as the earlier start of its tab:
 *  the same label, and the same account named by its usage source (a
 *  provider whose accounts here carry no email names it by its folder). */
function sameHelperAccount(earlier: HelperAccount | undefined, email: string | undefined, usage: RemoteAccountUsage | undefined): boolean {
  if (!earlier) return false
  const named = (u: RemoteAccountUsage | undefined): string | undefined => (typeof u?.account === 'string' && u.account !== '' ? u.account : undefined)
  return (earlier.email ?? earlier.unshownEmail) === email && named(earlier.usage) === named(usage)
}

/** The tab's run is over: its account and usage source go, and its session
 *  on the account with them. `runsOn`: its holder runs on (a session kept
 *  until it is ended, only let go of: its link stayed down, or another
 *  connection took it), so its Reconnect attaches to it again and the account
 *  its launch was on stays kept; else its holder ended, no attach can
 *  follow, and the launch is not kept. */
export function endHelperAccount(appPtyId: string, runsOn = false): void {
  const st = helperAccounts.get(appPtyId)
  helperAccounts.delete(appPtyId)
  endHelperTabSession(appPtyId, st)
  if (!runsOn) forgetTabLaunch(appPtyId)
}
