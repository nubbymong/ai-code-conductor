/**
 * The app's own record of the sessions it started and the account each runs
 * on (plan section 3.1 and D3), kept in
 * session-accounts.json after a tab closes, so the Accounts page can count a
 * session that has no tab in this window. Ids and a title only: no
 * credential, no terminal text.
 *
 * 2.1.3-beta.31, lane L1. Per app session id (a tab's id, and the
 * `appSessionId` of the held or kept session that tab started) it keeps the
 * provider, the account, the tab's title and where the session runs: This
 * computer, a machine's id (through the session helper), or over the usual
 * SSH path.
 *
 * Fed from the app's own save of its tabs (noteSavedSessions, at the call
 * that feeds noteSavedTabs: session-helper/app-wiring.ts). A Claude Code tab
 * that names no account is the primary account's, the rule the page's own tab
 * count uses (providerAccountsStore.ts claudeSessionsOnProfile): a tab on
 * This computer only, since a tab on another computer runs on that
 * computer's own sign-in.
 *
 * An entry stays after its tab closes. It goes only:
 *  - when its tab is closed and the place it ran was listed and holds no
 *    session for it: a machine's listing (noteMachineListing, from
 *    remote-helper/kept.ts), This computer's (noteThisComputerListing, from
 *    the accounts:sessions door), and for a session an earlier version kept
 *    under tmux the left-running list in the same save (a session there is
 *    left running, or it ended with its tab). A place that could not be listed removes nothing, and
 *    neither does any listing before this run's first save (which tabs are
 *    open is not known yet);
 *  - when its tab names no account any more (it became terminal only, say);
 *  - when its machine is removed from the app: the machine list's
 *    `forgotten` hook (wired in ipc/remote-machines-handlers.ts) calls
 *    forgetMachineSessions as the machine leaves the list, on Remove and on
 *    Remove anyway, also when the Remove ends after the door's answer said it
 *    did not answer in time. So the machine's entries leave the record at
 *    that moment and a session left running there stops counting its account
 *    (the left-running list is read against the record and never asks whether
 *    the machine is still listed). A Remove that failed forgets nothing;
 *  - past ENTRIES_MAX, the closed one seen longest ago first.
 *
 * Electron-free (it is imported by remote-helper/kept.ts, which the
 * no-electron-import test loads under plain Node): the file and the primary
 * account come in through initSessionAccounts, from index.ts.
 */
import * as fs from 'fs'
import * as path from 'path'
import { atomicWriteFileSync } from './atomic-write'
import { heldAgentSessionId } from './session-helper/protocol'
import { isOpaqueId, isProviderId, unknownAssistantOf, type ProviderId } from '../shared/providers/ids'
import { isValidProfileId } from '../shared/profile-id'
import { REMOTE_DID_RE } from '../shared/remote-machines'
import { REATTACH_TAB_ID } from '../shared/machines'
import { stripSpoofableText } from '../shared/safe-text'
import type { SessionAccountEntry } from '../shared/account-types'
import { SESSION_ACCOUNTS_FILE } from './config-dir-files'

export type { SessionAccountEntry } from '../shared/account-types'

export { SESSION_ACCOUNTS_FILE }
/** The most entries kept. */
export const ENTRIES_MAX = 500
/** The longest title kept (account-profiles' name bound). */
export const SESSION_TITLE_MAX = 120
/** The most tabs one save is read for. */
const TABS_MAX = 1000

export interface SessionAccountsDeps {
  /** session-accounts.json, read per call (it follows the CONFIG folder). */
  file: () => string
  /** The app's primary account (an app profile id), or null when there is
   *  none or the list cannot be read. */
  primaryProfileId: () => string | null
  /** The provider whose accounts are the app's own profiles (the package
   *  with legacy accounts), or null when there is none. */
  profileProviderId: () => ProviderId | null
  now?: () => number
  log?: (m: string) => void
}

/** An entry as it is kept: the contract's, and when something last showed
 *  the session (its tab saved, or a listing that held it). */
interface Kept extends SessionAccountEntry {
  seenAt: number
}

let deps: SessionAccountsDeps | null = null
let entries = new Map<string, Kept>()
/** The record's entries of an assistant this version does not have, as read. */
let aside: Array<Record<string, unknown>> = []
let loaded = false
/** The last read was a failure, not an absence: nothing is written until a
 *  read succeeds, so a record that is there is never written over by one that
 *  did not see it (the persist-latch rule, #371). */
let readFailed = false
/** The tabs the last save named; null until this run's first save. */
let openTabs: Set<string> | null = null

const now = (): number => (deps?.now ?? Date.now)()
const log = (m: string): void => { try { deps?.log?.(m) } catch { /* a log never breaks the record */ } }

/** Plug the record in (index.ts, at start-up). */
export function initSessionAccounts(d: SessionAccountsDeps): void {
  deps = d
  entries = new Map()
  aside = []
  loaded = false
  readFailed = false
  openTabs = null
}

/** Test seam: none plugged in, nothing known. */
export function _resetSessionAccountsForTest(): void {
  deps = null
  entries = new Map()
  aside = []
  loaded = false
  readFailed = false
  openTabs = null
}

/** A tab's title as it is kept: its own name, else its label; every control
 *  and spoofing character a space (terminal text never reaches the page as
 *  anything but prose), runs of space one, at most SESSION_TITLE_MAX. */
export function sessionTitleOf(customName: unknown, label: unknown): string {
  const raw = typeof customName === 'string' && customName.trim() ? customName : typeof label === 'string' ? label : ''
  return stripSpoofableText(raw, SESSION_TITLE_MAX * 4).replace(/\s+/g, ' ').trim().slice(0, SESSION_TITLE_MAX)
}

function isAccountId(v: unknown): v is string {
  return isOpaqueId(v, 'account') || isValidProfileId(v)
}

/** One kept entry as it was read, or null when it does not check. */
function entryOf(raw: unknown, at: number): Kept | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (typeof o.sessionId !== 'string' || !REATTACH_TAB_ID.test(o.sessionId)) return null
  if (!isProviderId(o.providerId) || !isAccountId(o.accountId)) return null
  if (o.machineId !== undefined && (typeof o.machineId !== 'string' || !REMOTE_DID_RE.test(o.machineId))) return null
  if (o.overSsh !== undefined && (o.overSsh !== true || o.machineId !== undefined)) return null
  const seenAt = typeof o.seenAt === 'number' && Number.isFinite(o.seenAt) && o.seenAt >= 0 ? Math.min(o.seenAt, at) : 0
  return {
    sessionId: o.sessionId,
    providerId: o.providerId,
    accountId: o.accountId,
    title: sessionTitleOf(o.title, ''),
    ...(o.machineId !== undefined ? { machineId: o.machineId as string } : {}),
    ...(o.overSsh === true ? { overSsh: true as const } : {}),
    seenAt,
  }
}

function load(): void {
  if (!deps || (loaded && !readFailed)) return
  let text: string
  try {
    text = fs.readFileSync(deps.file(), 'utf8')
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    loaded = true
    if (code === 'ENOENT') { readFailed = false; return }
    if (!readFailed) log(`[session-accounts] ${SESSION_ACCOUNTS_FILE} could not be read (${code ?? 'error'}); it is not written until it can be`)
    readFailed = true
    return
  }
  let parsed: unknown = null
  try { parsed = JSON.parse(text) } catch { log(`[session-accounts] ${SESSION_ACCOUNTS_FILE} did not parse; the record starts again`) }
  const list = parsed && typeof parsed === 'object' ? (parsed as { sessions?: unknown }).sessions : undefined
  const at = now()
  aside = []
  for (const raw of Array.isArray(list) ? list.slice(0, ENTRIES_MAX * 2) : []) {
    // An assistant this version does not have: kept as read, written back, never listed.
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null
    if (o && typeof o.providerId === 'string' && unknownAssistantOf(o.providerId) !== undefined) { if (aside.length < ENTRIES_MAX) aside.push(o); continue }
    const e = entryOf(raw, at)
    // What this run noted before the read stays: it is newer.
    if (e && !entries.has(e.sessionId)) entries.set(e.sessionId, e)
  }
  loaded = true
  readFailed = false
  bound()
}

/** Past ENTRIES_MAX: the closed entries seen longest ago go first, then (only
 *  if every one is open) the oldest. */
function bound(): boolean {
  if (entries.size <= ENTRIES_MAX) return false
  const order = [...entries.values()].sort((a, b) => {
    const ao = openTabs?.has(a.sessionId) ? 1 : 0
    const bo = openTabs?.has(b.sessionId) ? 1 : 0
    return ao - bo || a.seenAt - b.seenAt
  })
  for (const e of order.slice(0, entries.size - ENTRIES_MAX)) entries.delete(e.sessionId)
  return true
}

function save(): void {
  if (!deps) return
  if (readFailed) { load(); if (readFailed) return }
  try {
    const file = deps.file()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    atomicWriteFileSync(file, JSON.stringify({ version: 1, sessions: [...entries.values(), ...aside] }))
  } catch (err) {
    log(`[session-accounts] ${SESSION_ACCOUNTS_FILE} was not written: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function sameEntry(a: Kept, b: Kept): boolean {
  return a.providerId === b.providerId && a.accountId === b.accountId && a.title === b.title && a.machineId === b.machineId && a.overSsh === b.overSsh
}

/** Where a closed entry ran: This computer when it names no machine and is
 *  not over SSH. */
function onThisComputer(e: SessionAccountEntry): boolean {
  return e.machineId === undefined && e.overSsh !== true
}

/**
 * The app saved its tabs (session:save, the same state noteSavedTabs reads).
 * Each tab that runs on an account is noted (its account, title and place);
 * a tab that names none any more loses its entry. A closed tab's entry for a session
 * kept under tmux goes when the save's left-running list does not hold it; an
 * entry of any place that list holds was seen now.
 * Never throws: a save is never stopped by the record.
 */
export function noteSavedSessions(state: unknown): void {
  try {
    if (!deps) return
    const st = state && typeof state === 'object' ? state as { sessions?: unknown; detachedRemotes?: unknown } : null
    if (!st || !Array.isArray(st.sessions)) return
    load()
    const at = now()
    const open = new Set<string>()
    const profileProvider = deps.profileProviderId()
    let primary: string | null | undefined
    const primaryId = (): string | null => {
      if (primary === undefined) { try { primary = deps?.primaryProfileId() ?? null } catch { primary = null } }
      return primary !== null && isValidProfileId(primary) ? primary : null
    }
    let changed = false
    for (const raw of st.sessions.slice(0, TABS_MAX)) {
      if (!raw || typeof raw !== 'object') continue
      const t = raw as Record<string, unknown>
      if (typeof t.id !== 'string' || !REATTACH_TAB_ID.test(t.id)) continue
      const id = t.id
      open.add(id)
      const ssh = t.sessionType === 'ssh'
      let accountId: string | undefined
      if (t.shellOnly !== true && isProviderId(t.provider)) {
        if (isOpaqueId(t.providerAccountId, 'account')) accountId = t.providerAccountId as string
        else if (t.provider === profileProvider) accountId = (isValidProfileId(t.profileId) ? t.profileId : ssh ? null : primaryId()) ?? undefined
      }
      if (!accountId || !isProviderId(t.provider)) {
        if (entries.delete(id)) changed = true
        continue
      }
      const did = t.remoteDid
      const place = !ssh ? {} : t.remoteVia === 'helper' && typeof did === 'string' && REMOTE_DID_RE.test(did) ? { machineId: did } : { overSsh: true as const }
      const next: Kept = { sessionId: id, providerId: t.provider, accountId, title: sessionTitleOf(t.customName, t.label), ...place, seenAt: at }
      const prev = entries.get(id)
      if (!prev || !sameEntry(prev, next)) changed = true
      entries.set(id, next)
    }
    if (Array.isArray(st.detachedRemotes)) {
      const left = new Set<string>()
      for (const d of st.detachedRemotes) {
        const sid = d && typeof d === 'object' ? (d as { sessionId?: unknown }).sessionId : undefined
        if (typeof sid === 'string') left.add(sid)
      }
      for (const [id, e] of entries) {
        if (open.has(id)) continue
        // Whatever its place: a session the list holds was seen now, so a
        // helper session left running on a machine nobody lists is not the
        // first to go past ENTRIES_MAX. Only a session kept under tmux
        // is removed by the list not holding it.
        if (left.has(id)) e.seenAt = at
        else if (e.overSsh === true) { entries.delete(id); changed = true }
      }
    }
    openTabs = open
    if (bound()) changed = true
    if (changed) save()
  } catch (err) {
    log(`[session-accounts] a save of the tabs was not noted: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * Machine `did` was listed (its kept sessions, remote-helper/kept.ts): a
 * closed tab's entry there that the listing does not hold goes; one it holds
 * was seen now. Called only for a listing that came back; before this run's
 * first save nothing goes. Never throws.
 */
export function noteMachineListing(did: string, appSessionIds: Iterable<string | null>): void {
  try {
    if (!deps || typeof did !== 'string' || !REMOTE_DID_RE.test(did)) return
    load()
    const listed = new Set<string>()
    for (const id of appSessionIds) if (typeof id === 'string') listed.add(id)
    const at = now()
    let changed = false
    for (const [id, e] of entries) {
      if (e.machineId !== did) continue
      if (listed.has(id)) e.seenAt = at
      else if (openTabs !== null && !openTabs.has(id)) { entries.delete(id); changed = true }
    }
    if (changed) save()
  } catch (err) {
    log(`[session-accounts] a listing was not noted: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * This computer was listed (the Machines page's status of its session
 * helper): a closed tab's entry here whose session the helper does not hold
 * goes. A listing is taken as complete only with the helper off (nothing is
 * held but what this run knows) or ready; one starting, failed or not
 * installed removes nothing. Never throws.
 */
export function noteThisComputerListing(status: { helper?: { state?: unknown }; sessions?: ReadonlyArray<{ id?: unknown }> } | null | undefined): void {
  try {
    if (!deps || !status || !Array.isArray(status.sessions)) return
    const state = status.helper?.state
    if (state !== 'off' && state !== 'ready') return
    load()
    if (openTabs === null) return
    const held = new Set<string>()
    for (const s of status.sessions) if (typeof s?.id === 'string') held.add(s.id)
    const at = now()
    let changed = false
    for (const [id, e] of entries) {
      if (!onThisComputer(e) || openTabs.has(id)) continue
      if (held.has(heldAgentSessionId(id, e.providerId))) e.seenAt = at
      else { entries.delete(id); changed = true }
    }
    if (changed) save()
  } catch (err) {
    log(`[session-accounts] This computer's listing was not noted: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** Machine `did` was removed from the app (the machine list's `forgotten`
 *  hook calls this, for Remove and for Remove anyway): its entries go with
 *  it, but for a tab still open (its next save notes it again). Never throws. */
export function forgetMachineSessions(did: string): void {
  try {
    if (!deps || typeof did !== 'string' || !REMOTE_DID_RE.test(did)) return
    load()
    let changed = false
    for (const [id, e] of entries) {
      if (e.machineId === did && !openTabs?.has(id)) { entries.delete(id); changed = true }
    }
    const stay = aside.filter((o) => o.machineId !== did || openTabs?.has(String(o.sessionId)) === true)
    if (stay.length !== aside.length) { aside = stay; changed = true }
    if (changed) save()
  } catch { /* the record keeps them, bounded by ENTRIES_MAX */ }
}

/** The account the record names for a session that runs on This computer,
 *  under provider `providerId` (session-helper/manager.ts toHeld, for a held
 *  session the saved tabs do not name). */
export function recordedAccountId(sessionId: string, providerId: string): string | undefined {
  try {
    load()
    const e = entries.get(sessionId)
    return e && e.providerId === providerId && onThisComputer(e) ? e.accountId : undefined
  } catch {
    return undefined
  }
}

/** The account and title the record names for a session kept on machine
 *  `did` (remote-helper/kept.ts); none for a session it does not hold there. */
export function keptSessionAccount(did: string, appSessionId: string | null): { accountId: string; title: string } | undefined {
  try {
    if (!appSessionId) return undefined
    load()
    const e = entries.get(appSessionId)
    return e && e.machineId === did ? { accountId: e.accountId, title: e.title } : undefined
  } catch {
    return undefined
  }
}

/** The record as accounts:sessions answers it: the contract's fields, and
 *  for a session on This computer the id its held session has
 *  (heldAgentSessionId), so the page can match a held session with no tab. */
export function sessionAccountEntries(): SessionAccountEntry[] {
  try {
    load()
    return [...entries.values()].map(({ seenAt: _s, ...e }) => (onThisComputer(e) ? { ...e, heldId: heldAgentSessionId(e.sessionId, e.providerId) } : e))
  } catch {
    return []
  }
}
