/**
 * Statusline Watcher (generic dispatcher)
 *
 * After the P0.7 lift this module is provider-agnostic plumbing:
 *
 * 1. The Claude statusline bridge script (deployed by
 *    providers/claude/statusline.ts → deployClaudeStatuslineScript) writes
 *    one JSON file per session to <resourcesDir>/status/<sessionId>.json.
 * 2. startStatuslineWatcher() runs an fs.watch + poll-fallback over that
 *    directory and on each change:
 *      a. sends `statusline:update` to the renderer
 *      b. fans out to per-session subscribers registered via the Claude
 *         provider's ingestSessionTelemetry()
 *    (Tokenomics no longer ingests here — the indexing worker reads raw
 *    transcripts on its own timer/fs-watch.)
 *
 * Since the harmonise-remote unification the PRIMARY delivery for every
 * session type is an HTTP POST to the conductor MCP server's /status endpoint
 * (local bridge → loopback; SSH shim → reverse tunnel), which lands here via
 * dispatchSSHStatuslineUpdate() and the same fan-out pipeline. The file watch
 * below is the LOCAL fallback (MCP server unbound, stale per-session
 * settings); the OSC sentinel path (pty-manager.ts:extractSshOscSentinels →
 * dispatchSSHStatuslineUpdate) is the SSH fallback for tunnel-less sessions.
 *
 * Provider-specific deploy/configure logic lives in providers/claude/statusline.ts
 * and is reached through the registered provider only (WP2 PR 4: no deep import
 * into the package): the start's deploys call deployStatuslineScript on each
 * registered provider that offers it (providerMembers, index.ts).
 */
import { BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'

import { getResourcesDirectory } from './ipc/setup-handlers'
import { getProvider } from './providers'
import { deliverStatus } from './session-signals/status'
import { logWarn } from './debug-logger'
import { sanitiseTranscriptPath } from './logging/transcript-discovery'

// Re-export from shared types for backward compatibility
export type { StatuslineData } from '../shared/types'
// The two status sinks live with the fan-out in the session signals module;
// re-exported here for the code that sets them from this module.
export { setTranscriptPathSink, setStatuslineUsageSink } from './session-signals/status'
import { REMOTE_ACCOUNT_NOT_SHOWN, type RemoteAccountNotShown, type RemoteUsageNotShown, type StatuslineData } from '../shared/types'
import type { RemoteAccountUsage } from './providers/types'
import { EXTRA_USAGE_OFF, RemoteTabUsageReader, heldProfileFor, helperFrameBuckets } from './usage/remote-tab-usage'
import { forgetTabLaunch, noteTabLaunch, setFilesOnAgreement, tabLaunchRecord } from './remote-helper/tab-launch-account'
import { currentRun, setAccount } from './sessions/session-directory'

/** The boot heal of a legacy global statusLine stanza, kept here for its boot
 *  caller and done by the Claude package through the registry. Throws while
 *  the package is not registered (the caller catches and warns). */
export function healGlobalStatusline(): void {
  getProvider('claude').healGlobalStatusline?.()
}

// Lazy-initialized: can't call getResourcesDirectory() at module load time
let STATUS_DIR: string | null = null
function getStatusDir(): string {
  if (!STATUS_DIR) {
    STATUS_DIR = path.join(getResourcesDirectory(), 'status')
  }
  return STATUS_DIR
}

// SSH statusline dispatch — receives parsed status data from pty-manager's
// OSC sentinel parser and feeds it through the same pipeline as the file watcher.
let sshDispatchWindow: (() => BrowserWindow | null) | null = null

/** Sessions a refused update has been logged for: one line per session, so
 *  a stream of them cannot fill the log. Bounded; cleared when full. */
const otherSessionLogged = new Set<string>()
const OTHER_SESSION_LOGGED_MAX = 256

/** A session id as a session is started with one (the pty:spawn rule,
 *  ipc/pty-handlers.ts sessionIdSchema): a status file's name is read as a
 *  session only when it is one. */
const STATUS_FILE_SESSION_ID_RE = /^[A-Za-z0-9_-]{1,200}$/

/** Whether a payload naming `named` is taken for the session `from` it
 *  arrived from: only when they are the same session. Said once per session
 *  in the log, with neither the payload nor the session it named. */
function isOwnSession(named: unknown, from: string, via: string): boolean {
  if (named === from) return true
  if (!otherSessionLogged.has(from)) {
    if (otherSessionLogged.size >= OTHER_SESSION_LOGGED_MAX) otherSessionLogged.clear()
    otherSessionLogged.add(from)
    logWarn(`[statusline-watcher] a status update from session ${from} (${via}) named another session; not taken`)
  }
  return false
}

/**
 * Dispatch a statusline payload that arrived as a STRING (not via the file
 * watcher) to the renderer. Two callers: the conductor MCP server's /status
 * ingest (the primary channel for BOTH local and SSH sessions since the
 * harmonise-remote unification — the name predates that), which binds the
 * payload to the session its credential was issued for before it gets here,
 * and pty-manager's OSC sentinel parser (SSH fallback), which passes the
 * session whose terminal the sentinel arrived on as `fromSessionId`: a
 * payload naming any other session is not taken (never re-keyed to this
 * one). Every payload passes the same shape filter regardless of origin.
 */
export function dispatchSSHStatuslineUpdate(json: string, fromSessionId?: string): void {
  if (!sshDispatchWindow) return
  try {
    const parsed: unknown = JSON.parse(json)
    const data = sanitiseSentinelPayload(parsed)
    if (!data) return
    if (fromSessionId !== undefined && !isOwnSession(data.sessionId, fromSessionId, 'terminal')) return
    deliverStatus(data, sshDispatchWindow)
  } catch { /* ignore malformed sentinel payloads */ }
}

/**
 * 2.1.3-beta.18 (plan section 3.2): the status line of a tab through the
 * session helper on another machine, as its provider mapped it from the
 * status its holder passed on (remote-helper/signals.ts). It is the tab's own
 * (`appPtyId`): the session id is set here, never read from the host. A path
 * on that host is display text, so no transcript path goes on to the
 * transcript binder and none of the host's usage buckets to the usage sink
 * (docs/remote/helper-protocol.md, payload allow-lists), whatever the mapping
 * gave. Then the shape filter every payload passes (sanitiseSentinelPayload)
 * and the same fan-out.
 *
 * 2.1.3-beta.19 section 3 (aicc_planning#434): nor does the host's frame give
 * the account label, the extra usage or the not-shown reasons: the label is
 * the tab's start's account read and the bars and extra usage are the reading
 * this computer holds of that account (setHelperAccount), joined to each
 * frame here, each through its own gate. A frame of a tab whose account this
 * computer holds also asks for that reading again once it is due. The bars
 * joined here are that reading, so the fan-out is told they are this
 * computer's own (usageIsThisComputers) and offers them to no usage sink
 * (nubbymong/aicc_planning#516: the sink no longer tells a helper frame by its
 * missing transcript path, which a plain SSH tab's report lacks too).
 *
 * nubbymong/aicc_planning#509: the tab is a session open on that account, so
 * its 5-hour and weekly windows (the frame's rateLimitCurrent and
 * rateLimitWeekly, which Claude Code there reports to its status line) go to
 * the tab's usage source as the session's live reading (noteHelperReading);
 * when they change, the reading the strip shows is read again.
 */
export function dispatchHelperStatus(appPtyId: string, line: Readonly<Record<string, unknown>>): void {
  if (!sshDispatchWindow) return
  const {
    transcriptPath: _path, usageBuckets: _buckets, rateLimitExtra: _extra, accountEmail: _account,
    remoteAccountNotShown: _accountWhy, remoteUsageNotShown: _usageWhy, ...shown
  } = line
  const data = sanitiseSentinelPayload({ ...shown, sessionId: appPtyId })
  if (!data) return
  deliverStatus({ ...data, ...helperAccountFields(appPtyId) }, sshDispatchWindow, { usageIsThisComputers: true })
  // New windows from the tab: filed, then the strip's reading is read again.
  if (noteHelperReading(appPtyId, data)) return
  refreshHelperUsageIfDue(appPtyId)
}

// ── 2.1.3-beta.19 section 3 (aicc_planning#434): a helper tab's account ──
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

/** The account fields a helper tab's strip and header show, each already through its gate. */
function helperAccountFields(appPtyId: string): Partial<StatuslineData> {
  const st = helperAccounts.get(appPtyId)
  if (!st) return {}
  const out: Partial<StatuslineData> = {}
  if (st.email) out.accountEmail = st.email
  else if (st.accountNotShown) out.remoteAccountNotShown = st.accountNotShown
  let why: RemoteUsageNotShown | undefined = st.usageNotShown
  if (st.profileId && st.usage) {
    const view = readerFor(st.usage).newest(st.profileId)
    if (view?.shown) {
      const buckets = sanitiseUsageBuckets(view.buckets)
      const extra = sanitiseRateLimitExtra(view.extra)
      if (buckets && buckets.length > 0) out.usageBuckets = buckets as StatuslineData['usageBuckets']
      else why = 'no-reading'
      // A figure the gate refuses switches the block off: the strip keeps
      // the last extra usage it was given, so leaving it out would leave an
      // earlier reading's block showing.
      out.rateLimitExtra = extra ?? { ...EXTRA_USAGE_OFF }
    } else if (view) {
      why = view.why
    }
    // No reading yet: nothing, so no empty or zero bar shows while it comes.
  }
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
  if (!sshDispatchWindow || !helperAccounts.has(appPtyId)) return
  deliverStatus({ sessionId: appPtyId, ...helperAccountFields(appPtyId) }, sshDispatchWindow, { usageIsThisComputers: true })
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
 * nubbymong/aicc_planning#509: the windows a frame of a held account's tab
 * reports, handed to its usage source as its session's live reading
 * (RemoteAccountUsage.tabReading), every frame that carries one. True when
 * they changed: the strip's reading is then read again once they are filed
 * (so it takes them), and the caller asks for nothing more.
 */
function noteHelperReading(appPtyId: string, frame: StatuslineData): boolean {
  const st = helperAccounts.get(appPtyId)
  if (!st) return false
  const buckets = helperFrameBuckets(frame)
  if (buckets.length === 0) return false
  const key = buckets.map((b) => `${b.key}=${b.percent}@${b.resetsAt}`).join(' ')
  // The earlier account's windows, replayed at this start: not this
  // account's reading. Nothing is filed or read again for them.
  if (st.earlierWindows !== undefined) {
    if (key === st.earlierWindows) return true
    st.earlierWindows = undefined
  }
  // Every start keeps the windows its tab last showed, held account or not,
  // for the next start to know them (setHelperAccount).
  st.seenWindows = key
  const source = st.usage
  if (!st.profileId || !source?.tabReading) return false
  const { gen, profileId } = st
  const changed = st.lastWindows !== key
  st.lastWindows = key
  void inTabOrder(appPtyId, () => source.tabReading?.(appPtyId, profileId, buckets)).then(async () => {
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

/** S2.7.4: the tab runs on the account this start of it found here (or the
 *  one kept for its launch), under its run's provider; none: no account
 *  known (session-directory.ts accountOf). */
function noteHelperTabAccount(appPtyId: string, profileId: string | undefined): void {
  const provider = currentRun(appPtyId)?.agent
  if (provider) setAccount(appPtyId, profileId ? { provider, id: profileId } : null)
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
export function setHelperAccount(appPtyId: string, read: HelperAccountRead, usage: RemoteAccountUsage | undefined): void {
  // The earlier start's session on its account is over: this start reads its own.
  const earlier = helperAccounts.get(appPtyId)
  endHelperTabSession(appPtyId, earlier)
  const gen = ++helperAccountGen
  const email = read && 'account' in read ? sanitiseRemoteAccountEmail(read.account) : undefined
  const st: HelperAccount = { gen }
  // Another account than the earlier start's: that start's last windows
  // (or the ones it was still waiting to see pass) are not this account's.
  const carried = earlier?.seenWindows ?? earlier?.earlierWindows
  if (carried !== undefined && !sameHelperAccount(earlier, email, usage)) st.earlierWindows = carried
  if (email) st.email = email
  else st.accountNotShown = read && 'notShown' in read && REMOTE_ACCOUNT_NOT_SHOWN.includes(read.notShown) ? read.notShown : 'no-account'
  const source = usage && typeof usage.profiles === 'function' && typeof usage.usage === 'function' ? usage : undefined
  // No account named, or no usage source from the provider: this computer
  // holds no reading of it; the tab's machine uses its own sign-in.
  if (!email || !source) st.usageNotShown = 'own-sign-in'
  else st.usage = source
  helperAccounts.set(appPtyId, st)
  deliverHelperAccount(appPtyId)
  if (!email || !source) {
    st.resolved = true
    noteHelperTabAccount(appPtyId, undefined)
    return
  }
  void (async () => {
    let profiles: ReadonlyArray<{ id: string; accountEmail?: string }> = []
    try { profiles = await source.profiles() } catch { profiles = [] }
    const now = helperAccounts.get(appPtyId)
    if (!now || now.gen !== gen) return
    now.held = profiles
    // 2.1.3-beta.25 plan phase 5: a source that names the tab's account (a
    // provider whose accounts here carry no email: Codex) is that account,
    // while this computer still lists it; else the profile with that email.
    const named = typeof source.account === 'string' && source.account !== '' ? source.account : undefined
    const id = named !== undefined ? (profiles.some((p) => p.id === named) ? named : undefined) : heldProfileFor(email, profiles)
    if (!id) {
      now.usageNotShown = 'own-sign-in'
      now.resolved = true
      noteHelperTabAccount(appPtyId, undefined)
      deliverHelperAccount(appPtyId)
      await applyHelperStart(appPtyId)
      return
    }
    now.profileId = id
    now.resolved = true
    noteHelperTabAccount(appPtyId, id)
    // The tab is a session open on that account (in use on the Accounts
    // page), told before any of its readings and before this start's end,
    // which tells its usage source in turn.
    if (source.tabSession) await inTabOrder(appPtyId, () => source.tabSession?.(appPtyId, id))
    await readHelperUsage(appPtyId, gen)
    await applyHelperStart(appPtyId)
  })().catch(() => { /* a reading that fails shows not available */ })
}

/**
 * Whether one start of a tab launched its session or attached to one kept
 * for it, on machine `machineId` (owner, 12 Dec 2026; remote-helper/
 * signals.ts RemoteSignals.started, once its holder answered). A launch
 * keeps the account its start read as the tab's (remote-helper/
 * tab-launch-account.ts). An attach takes the account kept for its launch on
 * that machine, whatever the machine's CLI names now; with none kept, it
 * keeps the account its start read, and its frames are filed only when they
 * agree with that account's held reading.
 */
export function noteHelperStart(appPtyId: string, kind: 'launch' | 'attach', machineId: string): void {
  const st = helperAccounts.get(appPtyId)
  // No account read for the tab (none named, or none made at this start and
  // none before it in this run): nothing is filed, nothing is kept.
  if (!st) return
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
    noteTabLaunch(appPtyId, machineId, st.profileId ?? null)
    return
  }
  const kept = tabLaunchRecord(appPtyId)
  if (!kept || kept.machineId !== machineId) {
    setFilesOnAgreement(appPtyId, st.profileId !== undefined)
    return
  }
  setFilesOnAgreement(appPtyId, false)
  const source = st.usage
  if (!source) return
  const want = kept.profileId !== null && st.held?.some((p) => p.id === kept.profileId) ? kept.profileId : undefined
  if (want === st.profileId) return
  // The session kept for the tab runs on the account it was launched on.
  endHelperTabSession(appPtyId, st)
  const gen = st.gen
  st.profileId = want
  noteHelperTabAccount(appPtyId, want)
  st.lastWindows = undefined
  if (!want) {
    st.usageNotShown = 'own-sign-in'
    deliverHelperAccount(appPtyId)
    return
  }
  st.usageNotShown = undefined
  // Its label: that account's own (a source that names accounts by their
  // folder keeps the start's read).
  const named = typeof source.account === 'string' && source.account !== ''
  const label = named ? undefined : sanitiseRemoteAccountEmail(st.held?.find((p) => p.id === want)?.accountEmail)
  if (label) { st.email = label; st.accountNotShown = undefined }
  if (source.tabSession) await inTabOrder(appPtyId, () => source.tabSession?.(appPtyId, want))
  if (helperAccounts.get(appPtyId)?.gen !== gen) return
  await readHelperUsage(appPtyId, gen)
}

/** Whether a start names the same account as the earlier start of its tab:
 *  the same label, and the same account named by its usage source (a
 *  provider whose accounts here carry no email names it by its folder). */
function sameHelperAccount(earlier: HelperAccount | undefined, email: string | undefined, usage: RemoteAccountUsage | undefined): boolean {
  if (!earlier) return false
  const named = (u: RemoteAccountUsage | undefined): string | undefined => (typeof u?.account === 'string' && u.account !== '' ? u.account : undefined)
  return earlier.email === email && named(earlier.usage) === named(usage)
}

/** The tab's run is over: its account and usage source go, and its session
 *  on the account with them. `runsOn`: its holder runs on (a session kept
 *  until it is ended, only let go of: its link stayed down, or another
 *  connection took it), so a Restart attaches to it again and the account
 *  its launch was on stays kept; else its holder ended, no attach can
 *  follow, and the launch is not kept. */
export function endHelperAccount(appPtyId: string, runsOn = false): void {
  const st = helperAccounts.get(appPtyId)
  helperAccounts.delete(appPtyId)
  endHelperTabSession(appPtyId, st)
  if (!runsOn) forgetTabLaunch(appPtyId)
}

/**
 * Length cap for every free string a status payload can carry.
 *
 * Adversarial review (ADR-009): the sanitiser bounded `sessionId` and nothing
 * else, so every other string -- model name, reset timestamps, account label --
 * was copied at whatever length the sender chose, on every tick, straight into
 * the renderer. 256 is generous for every real field (Claude's longest model
 * display name is well under 40) and the same bound `sessionId` already used.
 */
const STATUS_STRING_MAX = 256

/** Cap on `usageBuckets` entries. Real payloads carry 2-6 (5h + per-model weekly). */
const STATUS_BUCKETS_MAX = 32

/**
 * Maximum length of a remote account label, and the display charset it must
 * match. An email address and nothing else.
 *
 * THE single validator for this field, shared by both delivery paths (ADR-009):
 * pty-manager's `parseSetupAccountSentinel` (the setup-sentinel path, which has
 * gated it since item 10) and `sanitiseSentinelPayload` below (the /status
 * ingest, which did not). Both are fed by a REMOTE host that chooses the value,
 * both surface it as a label next to the session, and the renderer prefers the
 * /status value where both exist -- so a validator on only one of them was a
 * validator on neither. It is never interpreted, never a credential, never an
 * auth key; the gate is a display gate, so anything that is not plainly an email
 * is dropped rather than repaired.
 */
export const REMOTE_ACCOUNT_MAX = 254
export const REMOTE_ACCOUNT_DISPLAY_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/

/** Returns the label when it passes the display gate, `undefined` otherwise. */
export function sanitiseRemoteAccountEmail(v: unknown): string | undefined {
  if (typeof v !== 'string' || v.length === 0 || v.length > REMOTE_ACCOUNT_MAX) return undefined
  return REMOTE_ACCOUNT_DISPLAY_RE.test(v) ? v : undefined
}

/**
 * Shape-check an OSC sentinel payload before it is fanned out.
 *
 * This payload is lifted verbatim out of an SSH PTY byte stream, so it is
 * REMOTE-CONTROLLED: the host you connected to decides its contents, and it
 * reached `JSON.parse` with no validation at all. Everything downstream --
 * the renderer, the telemetry fan-out, the transcript binder -- was trusting a
 * `StatuslineData` type assertion over a value the type system never checked.
 *
 * Deliberately a shape filter, not a strict schema. Rejecting the whole payload
 * on one unexpected field would break the statusline against any CLI version
 * whose fields we do not yet know about, which is a reliability regression paid
 * for no security gain. Instead: require an object with a usable `sessionId`,
 * then keep only fields whose runtime type matches the declared one and drop
 * the rest. A hostile host can still send *valid* values -- that is inherent to
 * a statusline -- but it can no longer smuggle a value of the wrong TYPE into
 * code that assumed otherwise.
 */
function sanitiseSentinelPayload(v: unknown): StatuslineData | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const src = v as Record<string, unknown>

  // sessionId is the routing key -- without a usable one there is nothing to
  // fan out to. Bounded because it is used to build log lines and lookups.
  const sessionId = src.sessionId
  if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > STATUS_STRING_MAX) return null

  const out: Record<string, unknown> = { sessionId }
  for (const [key, val] of Object.entries(src)) {
    if (key === 'sessionId') continue
    // A helper tab's not-shown reasons are main's own (setHelperAccount),
    // never a payload's: whatever a host or a file says of them is dropped.
    if (key === 'remoteAccountNotShown' || key === 'remoteUsageNotShown') continue
    // The remote account label. The OSC/setup-sentinel path has always run this
    // through a strict display validator (parseSetupAccountSentinel,
    // pty-manager.ts); this path copied it verbatim -- any length, any codepoint
    // -- and the renderer reads `accountEmail || sshRemoteAccount`, so the
    // UNVALIDATED value won wherever both existed. A hostile remote controls this
    // field. One validator now gates both deliveries; anything that fails is
    // DROPPED, so the render sites fall back to the sentinel-validated snapshot.
    if (key === 'accountEmail') {
      const clean = sanitiseRemoteAccountEmail(val)
      if (clean !== undefined) out[key] = clean
      continue
    }
    // Per-model usage buckets: an array of small label/percent records the
    // renderer draws directly. Bound the array AND the strings inside it -- the
    // generic object passthrough below would otherwise let a hostile remote hand
    // the renderer thousands of buckets carrying megabyte-long labels.
    if (key === 'usageBuckets') {
      const clean = sanitiseUsageBuckets(val)
      if (clean !== null) out[key] = clean
      continue
    }
    // rateLimitExtra is the ONE nested object the renderer reads by field
    // (SessionStatusStrip renders `.usedUsd.toFixed(2)` gated only on
    // `.enabled`). A hostile remote that posts `{enabled:true}` with the
    // numbers missing/typed wrong throws in the render and the App-level
    // ErrorBoundary blanks the whole window -- persistently, since the next
    // tick re-poisons the store (ADR-009 re-attack R1). Structurally validate
    // it here at the single ingest chokepoint: all four fields must be the
    // right type or the key is dropped (the previous good value stays on
    // screen). This is also why the generic object pass-through below is gone
    // -- no other nested object is read by field, so none should ride through.
    if (key === 'rateLimitExtra') {
      const clean = sanitiseRateLimitExtra(val)
      if (clean !== null) out[key] = clean
      continue
    }
    // transcriptPath goes to the SAME transcript binder the hooks gateway feeds,
    // and the gateway shape-filters it (#180). This side only type-checked it, so
    // the two sources disagreed about the same field: any string, any length, any
    // characters. Use the one filter, so a third source added later cannot pick
    // the weaker of two.
    if (key === 'transcriptPath') {
      const clean = sanitiseTranscriptPath(val)
      if (clean !== null) out[key] = clean
      continue
    }
    const t = typeof val
    // Scalars are copied when they are finite/real; objects are passed through
    // for the nested shapes (rateLimitExtra) that the renderer already treats
    // defensively. Strings are LENGTH-BOUNDED: every one of them is a label the
    // renderer puts on screen, and an unbounded copy let a hostile remote push
    // an arbitrarily long value through the fan-out on every tick. Over-long
    // values are dropped, not truncated -- a half-string is not a better label
    // than none, and dropping keeps the previous good value on screen.
    if (t === 'string') { if ((val as string).length <= STATUS_STRING_MAX) out[key] = val }
    else if (t === 'boolean') out[key] = val
    else if (t === 'number' && Number.isFinite(val as number)) out[key] = val
    // Objects are NOT passed through generically any more: the only nested
    // shapes the renderer reads (usageBuckets, rateLimitExtra) are validated
    // above, and an unhandled object can only be dead weight or a render hazard.
  }
  return out as unknown as StatuslineData
}

/**
 * Validate the extra-usage block: every field the renderer reads must be the
 * right type, or the whole key is dropped. Returns null (key omitted) for a
 * non-object or any field mismatch -- fail closed, keeping the last good value.
 */
function sanitiseRateLimitExtra(v: unknown): { enabled: boolean; utilization: number; usedUsd: number; limitUsd: number } | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.enabled !== 'boolean') return null
  for (const k of ['utilization', 'usedUsd', 'limitUsd'] as const) {
    if (typeof o[k] !== 'number' || !Number.isFinite(o[k])) return null
  }
  return { enabled: o.enabled, utilization: o.utilization as number, usedUsd: o.usedUsd as number, limitUsd: o.limitUsd as number }
}

/**
 * Bound the per-model usage-bucket array: at most STATUS_BUCKETS_MAX entries,
 * each an object whose string fields are length-capped the same way every other
 * displayed string is. Non-object entries are dropped. Returns null when the
 * value is not an array at all (the key is then omitted entirely).
 */
function sanitiseUsageBuckets(v: unknown): unknown[] | null {
  if (!Array.isArray(v)) return null
  const out: unknown[] = []
  for (const entry of v.slice(0, STATUS_BUCKETS_MAX)) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const clean: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(entry as Record<string, unknown>)) {
      if (typeof val === 'string') { if (val.length <= STATUS_STRING_MAX) clean[k] = val }
      else if (typeof val === 'number') { if (Number.isFinite(val)) clean[k] = val }
      else if (typeof val === 'boolean') clean[k] = val
    }
    out.push(clean)
  }
  return out
}

/**
 * Watch the status directory for updates and send to the renderer.
 * Uses fs.watch for instant local notifications, plus a polling fallback
 * for remote/SMB writes that don't trigger ReadDirectoryChangesW on Windows.
 */
export function startStatuslineWatcher(getWindow: () => BrowserWindow | null): () => void {
  // Register the same window getter for SSH dispatch so OSC sentinels feed the renderer
  sshDispatchWindow = getWindow

  const statusDir = getStatusDir()
  if (!fs.existsSync(statusDir)) {
    fs.mkdirSync(statusDir, { recursive: true })
  }

  // Track last-seen mtime per file to avoid redundant sends
  const lastMtime = new Map<string, number>()

  // Async so the per-tick stat + read never block the main thread. The
  // statusline bridge rewrites these files frequently (≈1-3/s per session) and
  // fs.watch fired this synchronously on every write -- a sync readFileSync +
  // JSON.parse on the hot path, multiplied by N sessions. The mtime guard stays
  // race-safe: the check+set sits in one synchronous block immediately after the
  // awaited stat (no await between), so two concurrent calls for the same file
  // can't both pass the guard -- the first sets the mtime, the second is deduped.
  async function processFile(filename: string): Promise<void> {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    // A status file is `<session id>.json`. A name that is not a session id
    // is no session's file: it is not read, and nothing is logged for it.
    const fileSessionId = filename.slice(0, -'.json'.length)
    if (!STATUS_FILE_SESSION_ID_RE.test(fileSessionId)) return

    const filePath = path.join(statusDir, filename)
    try {
      const mtime = (await fs.promises.stat(filePath)).mtimeMs
      if (lastMtime.get(filename) === mtime) return
      lastMtime.set(filename, mtime)

      const content = await fs.promises.readFile(filePath, 'utf-8')
      // The same shape filter every other delivery passes (the /status
      // ingest and the terminal sentinel, dispatchSSHStatuslineUpdate): a
      // status file is read from the resources folder, so what it holds is
      // checked field by field before anything reads it.
      const data = sanitiseSentinelPayload(JSON.parse(content))
      if (!data) return
      // A status file is `<session id>.json`, written for that session alone:
      // a payload naming another session is not taken.
      if (!isOwnSession(data.sessionId, fileSessionId, 'status file')) return
      deliverStatus(data, getWindow)
    } catch { /* ignore read errors during writes */ }
  }

  // Boot-time reaper: drop status files from sessions that ended long ago so the
  // poll fan-out (a readdir + per-file stat every 5s) and the lastMtime map can't
  // grow unbounded for the life of the install. Session ids are unique per run and
  // the resources dir survives reinstalls, so without this they accumulate forever.
  sweepStaleStatusFiles()

  // fs.watch: instant for local writes. Must attach an 'error' listener -- without
  // one, an FSWatcher 'error' (EPERM/UNKNOWN on a network-drive disconnect, the dir
  // being deleted, or a ReadDirectoryChangesW failure) is an uncaughtException, and
  // the global handler re-throws everything except EPIPE/EIO -> whole-app crash with
  // all live PTYs lost. On error we close the broken watcher and lean on the 5s poll
  // fallback below, which already covers exactly this (remote/SMB/missed-event) case.
  let watcher: fs.FSWatcher | null = null
  function startWatcher(): void {
    try {
      const w = fs.watch(statusDir, (_eventType, filename) => {
        if (!filename || !filename.endsWith('.json')) return
        void processFile(filename)
      })
      w.on('error', (err) => {
        logWarn('[statusline-watcher] fs.watch error; falling back to polling:', err)
        try { w.close() } catch { /* already closed */ }
        if (watcher === w) watcher = null
      })
      watcher = w
    } catch (err) {
      // fs.watch itself can throw synchronously (e.g. dir vanished). Poll covers it.
      logWarn('[statusline-watcher] fs.watch could not start; relying on polling:', err)
      watcher = null
    }
  }
  startWatcher()

  // Polling fallback: catches remote/SMB writes that fs.watch misses, AND is the
  // sole notification path after a watcher error closes the FSWatcher. Local writes
  // are caught instantly by fs.watch above, so this only needs to be a slow safety
  // net -- 5s (was 3s) cuts the periodic readdir + stat fan-out.
  const POLL_INTERVAL = 5000
  const pollTimer = setInterval(() => {
    void (async () => {
      try {
        const present = new Set<string>()
        const files = (await fs.promises.readdir(statusDir)).filter(f => f.endsWith('.json'))
        for (const f of files) present.add(f)
        await Promise.all(files.map(f => processFile(f)))
        // Evict lastMtime entries for files that have gone (cleaned-up sessions),
        // so the map tracks only live status files rather than every file ever seen.
        for (const known of lastMtime.keys()) if (!present.has(known)) lastMtime.delete(known)
      } catch { /* ignore */ }
    })()
  }, POLL_INTERVAL)

  return () => {
    if (watcher) { try { watcher.close() } catch { /* ignore */ } watcher = null }
    clearInterval(pollTimer)
  }
}

/**
 * Clean up the status file for a given session. Intended to be wired into the
 * per-session PTY exit teardown so the poll fan-out doesn't grow for the life of
 * the install. Safe to call when the file is already gone.
 */
export function cleanupStatusFile(sessionId: string): void {
  const filePath = path.join(getStatusDir(), `${sessionId}.json`)
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
  } catch { /* ignore */ }
}

const STALE_STATUS_MS = 1000 * 60 * 60 * 24 * 3 // 3 days

/**
 * Boot-time reaper: unlink status files whose mtime is older than `maxAgeMs`.
 * Session ids are unique per run and the resources dir survives reinstalls, so
 * without this each session ever run leaves a status JSON behind forever and the
 * 5s poll degrades into a readdir + thousands of stats. Returns the count removed.
 */
export function sweepStaleStatusFiles(maxAgeMs: number = STALE_STATUS_MS): number {
  const dir = getStatusDir()
  const cutoff = Date.now() - maxAgeMs
  let removed = 0
  let files: string[]
  try {
    files = fs.readdirSync(dir).filter(f => f.endsWith('.json'))
  } catch { return 0 } // dir missing -> nothing to sweep
  for (const f of files) {
    const filePath = path.join(dir, f)
    try {
      if (fs.statSync(filePath).mtimeMs < cutoff) { fs.unlinkSync(filePath); removed++ }
    } catch { /* concurrent write/remove; ignore */ }
  }
  return removed
}
