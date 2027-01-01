/**
 * Each saved config's record of the account it last ran on, in a record of
 * its own (2.1.3-beta.37, crash recovery phase 2): config-accounts.json,
 * beside session-accounts.json. One entry per config, place and provider:
 * This computer (no machine id), or a machine through the session helper (its
 * device id). Ids and a time only: no e-mail, no name, no path, no credential.
 *
 * Why a record of its own: a config's account used to live only on its tabs
 * (the tab's pin, saved with the tabs) and, for one provider, on the config
 * itself. Don't open deletes the saved tabs, the zero-tab clear does the
 * same, and session-accounts.json loses a closed tab's entry at the next
 * listing of its place, so after a crash nothing was left that knew the
 * config's account and the next start fell back to the primary account or
 * the provider default.
 *
 * Written only by main, at a launch it took: spawnSession (ipc/pty-handlers.ts)
 * for a start on This computer, remoteHelperPty (remote-helper/index.ts) for a
 * start through the session helper. A Switch account restarts the tab on the
 * new account, so its restart writes it the same way. Only a start that names
 * its account writes; a start on the account already recorded writes nothing.
 * A restored tab's first start and a kept tab's re-attach only fill a key that
 * has no entry (`seedOnly`), and so does the first load of the saved tabs
 * (seedConfigAccounts); a restored tab's first start on This computer on
 * another account than its saved tab named was chosen at that start (the
 * Start picker of Ask each time), and writes as any choice does. A tab on a
 * machine never gets that picker, so there such a start stays a seed.
 *
 * Removed only:
 *  - with its config: the configs save hands its list in (forgetConfigsNotIn);
 *    an empty list removes nothing;
 *  - with its account: a profile deleted, a registry account archived
 *    (forgetAccountEverywhere);
 *  - by the config dialog, when its account field is edited (the forget
 *    channel: forgetConfigAccounts);
 *  - this computer's entry only, by a Switch back to no account (the same
 *    channel, `thisComputer`);
 *  - past CONFIG_ACCOUNTS_MAX, the entry written longest ago first.
 * Don't open, the zero-tab clear, a tab's close and every clean-up of
 * session-accounts.json have no door into this module.
 *
 * Kept in memory: the file is read once, at the first ask. The read and the
 * write go through two optional deps (`read`, `write`), whose defaults are a
 * plain read and session-accounts' own write (the folder made, then an
 * atomic write), so the drive worker can be handed in at index.ts with
 * nothing else changed. Sync file calls: one read at the first ask; one mkdir
 * and one atomic write per change of an entry; none per launch on an
 * unchanged account. No timer, poll or watcher.
 *
 * Electron-free, as session-accounts.ts is: remote-helper/index.ts imports it,
 * and the no-electron-import test loads that folder under plain Node. The
 * file and the provider whose accounts are the app's profiles come in through
 * initConfigAccounts, from index.ts. Nothing here throws: a launch, a save and
 * a delete are never stopped by the record.
 */
import * as fs from 'fs'
import * as path from 'path'
import { atomicWriteFileSync } from './atomic-write'
import { DEFAULT_PROVIDER_ID, isOpaqueId, isProviderId, unknownAssistantOf, type ProviderId } from '../shared/providers/ids'
import { isValidProfileId } from '../shared/profile-id'
import { REMOTE_DID_RE } from '../shared/remote-machines'
import type { ConfigAccountEntry } from '../shared/account-types'
import { CONFIG_ACCOUNTS_FILE } from './config-dir-files'

export type { ConfigAccountEntry } from '../shared/account-types'

export { CONFIG_ACCOUNTS_FILE }
/** The most entries kept. */
export const CONFIG_ACCOUNTS_MAX = 2000
/** A config id: letters and digits, at most 64 (pty-handlers' configIdSchema). */
const CONFIG_ID_RE = /^[A-Za-z0-9]{1,64}$/
/** The most tabs one load of the saved tabs is read for. */
const TABS_MAX = 1000
/** The most configs one save of the configs list is read for. */
const CONFIGS_MAX = 10_000

export interface ConfigAccountsDeps {
  /** config-accounts.json, read per call (it follows the CONFIG folder). */
  file: () => string
  /** The provider whose accounts are the app's own profiles (the package with
   *  legacy accounts), or null when there is none. Its accounts are profile
   *  ids; every other provider's are registry account ids. */
  profileProviderId: () => ProviderId | null
  /** The file's text; throws as fs.readFileSync does (ENOENT: no file). */
  read?: (file: string) => string
  /** Write the file's text. */
  write?: (file: string, text: string) => void
  now?: () => number
  log?: (m: string) => void
}

/** A launch, as the two places a launch is taken describe it. */
export interface ConfigLaunchNote {
  configId: unknown
  providerId: unknown
  /** The account the start named, already chosen by its provider's rule (a
   *  start through the session helper: remote-helper/index.ts tabAccountId). */
  accountId?: unknown
  /** Or the two fields a start on This computer carries; the one of the
   *  provider's kind is taken: profileId for the provider whose accounts are
   *  the app's profiles, providerAccountId for the others. */
  profileId?: unknown
  providerAccountId?: unknown
  /** The machine it started on through the session helper; missing => This
   *  computer. */
  machineId?: unknown
  /** A restored tab's first start or a kept tab's re-attach: not a new
   *  choice, so it fills a key that has no entry and never changes one. */
  seedOnly?: boolean
  /** The tab's id. A `seedOnly` start of a restored tab on This computer that
   *  names another account than its saved tab named (the last load of the
   *  saved tabs) was chosen at that start, so it writes as a choice. A tab on
   *  a machine is never compared (no Start picker there). */
  sessionId?: unknown
}

/** An entry as it is kept: the contract's, and when it was last written. */
interface Kept extends ConfigAccountEntry {
  at: number
}

let deps: ConfigAccountsDeps | null = null
let entries = new Map<string, Kept>()
let loaded = false
/** The last read was a failure, not an absence: nothing is written until a
 *  read succeeds, so a record that is there is never written over by one that
 *  did not see it (session-accounts' persist-latch rule). */
let readFailed = false
const listeners = new Set<(list: ConfigAccountEntry[]) => void>()
/** The account each saved tab on This computer named, by tab id, from the
 *  last load of the saved tabs (seedConfigAccounts): its key and account.
 *  Read, and let go, at that tab's first note; at most TABS_MAX; in memory
 *  only. A tab on a machine is not kept: it never gets the Start picker, so a
 *  first start there on another account is a re-attach, never a choice. */
let savedTabAccounts = new Map<string, { key: string; accountId: string }>()
/** The record's entries of an assistant this version does not have, as read. */
let aside: Array<Record<string, unknown>> = []
/** A tab id as the saved tabs hold it: a short string. */
const TAB_ID_MAX = 128

const now = (): number => (deps?.now ?? Date.now)()
const log = (m: string): void => { try { deps?.log?.(m) } catch { /* a log never breaks the record */ } }
const readText = (file: string): string => (deps?.read ?? ((f: string) => fs.readFileSync(f, 'utf8')))(file)
const writeText = (file: string, text: string): void => {
  if (deps?.write) { deps.write(file, text); return }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  atomicWriteFileSync(file, text)
}

/** Plug the record in (index.ts, at start-up). The change hooks stay. */
export function initConfigAccounts(d: ConfigAccountsDeps): void {
  deps = d
  entries = new Map()
  aside = []
  loaded = false
  readFailed = false
  savedTabAccounts = new Map()
}

/** Test seam: none plugged in, nothing known, no change hook. */
export function _resetConfigAccountsForTest(): void {
  deps = null
  entries = new Map()
  aside = []
  loaded = false
  readFailed = false
  savedTabAccounts = new Map()
  listeners.clear()
}

const keyOf = (e: Pick<ConfigAccountEntry, 'configId' | 'providerId' | 'machineId'>): string => `${e.configId}\n${e.machineId ?? ''}\n${e.providerId}`

/** Whether `id` is an account of provider `providerId`'s kind. */
function accountOfKind(providerId: ProviderId, id: unknown): id is string {
  let profiles: ProviderId | null = null
  try { profiles = deps?.profileProviderId() ?? null } catch { profiles = null }
  return providerId === profiles ? isValidProfileId(id) : isOpaqueId(id, 'account')
}

/** An entry's ids, checked: a config id, a provider id, an account of its
 *  provider's kind and, when there is one, a device id. Null otherwise. */
function idsOf(configId: unknown, providerId: unknown, accountId: unknown, machineId: unknown): ConfigAccountEntry | null {
  if (typeof configId !== 'string' || !CONFIG_ID_RE.test(configId)) return null
  if (!isProviderId(providerId) || !accountOfKind(providerId, accountId)) return null
  if (machineId !== undefined && (typeof machineId !== 'string' || !REMOTE_DID_RE.test(machineId))) return null
  return { configId, providerId, accountId, ...(machineId !== undefined ? { machineId: machineId as string } : {}) }
}

/** The account a launch named, by its provider's kind. */
function namedAccount(note: Pick<ConfigLaunchNote, 'accountId' | 'profileId' | 'providerAccountId'>, providerId: unknown): unknown {
  if (note.accountId !== undefined) return note.accountId
  let profiles: ProviderId | null = null
  try { profiles = deps?.profileProviderId() ?? null } catch { profiles = null }
  return providerId === profiles ? note.profileId : note.providerAccountId
}

function load(): void {
  if (!deps || (loaded && !readFailed)) return
  let text: string
  try {
    text = readText(deps.file())
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    loaded = true
    if (code === 'ENOENT') { readFailed = false; return }
    if (!readFailed) log(`[config-accounts] ${CONFIG_ACCOUNTS_FILE} could not be read (${code ?? 'error'}); it is not written until it can be`)
    readFailed = true
    return
  }
  let parsed: unknown = null
  try { parsed = JSON.parse(text) } catch { log(`[config-accounts] ${CONFIG_ACCOUNTS_FILE} did not parse; the record starts again`) }
  const list = parsed && typeof parsed === 'object' ? (parsed as { configs?: unknown }).configs : undefined
  const at = now()
  aside = []
  for (const raw of Array.isArray(list) ? list.slice(0, CONFIG_ACCOUNTS_MAX * 2) : []) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const o = raw as Record<string, unknown>
    // An assistant this version does not have: kept as read, written back, never listed.
    if (unknownAssistantOf(o.providerId) !== undefined && typeof o.providerId === 'string') { if (aside.length < CONFIG_ACCOUNTS_MAX) aside.push(o); continue }
    const ids = idsOf(o.configId, o.providerId, o.accountId, o.machineId)
    if (!ids) continue
    const written = typeof o.at === 'number' && Number.isFinite(o.at) && o.at >= 0 ? Math.min(o.at, at) : 0
    // What this run wrote before the read stays: it is newer.
    if (!entries.has(keyOf(ids))) entries.set(keyOf(ids), { ...ids, at: written })
  }
  loaded = true
  readFailed = false
  bound()
}

/** Past CONFIG_ACCOUNTS_MAX: the entry written longest ago goes first. */
function bound(): void {
  if (entries.size <= CONFIG_ACCOUNTS_MAX) return
  const order = [...entries.entries()].sort((a, b) => a[1].at - b[1].at)
  for (const [k] of order.slice(0, entries.size - CONFIG_ACCOUNTS_MAX)) entries.delete(k)
}

function save(): void {
  if (!deps) return
  if (readFailed) { load(); if (readFailed) return }
  try {
    writeText(deps.file(), JSON.stringify({ version: 1, configs: [...entries.values(), ...aside] }))
  } catch (err) {
    log(`[config-accounts] ${CONFIG_ACCOUNTS_FILE} was not written: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** The record changed: written, and each change hook told the list. */
function changed(): void {
  bound()
  save()
  if (listeners.size === 0) return
  const list = configAccountEntries()
  for (const cb of [...listeners]) {
    try { cb(list) } catch { /* a hook never stops the record or another hook */ }
  }
}

/**
 * A launch was taken (spawnSession; remoteHelperPty): its config's entry for
 * that place and provider names the account the start named. A start that
 * names none, or names the account already recorded, writes nothing; a
 * `seedOnly` start fills an empty key only, unless it is a restored tab's
 * start on This computer on another account than its saved tab named (a
 * choice made at that start). Never throws.
 */
export function noteConfigLaunch(note: ConfigLaunchNote): void {
  try {
    if (!deps || !note || typeof note !== 'object') return
    // The saved tab's account is read once, at the tab's first note.
    const saved = typeof note.sessionId === 'string' ? savedTabAccounts.get(note.sessionId) : undefined
    if (saved) savedTabAccounts.delete(note.sessionId as string)
    const ids = idsOf(note.configId, note.providerId, namedAccount(note, note.providerId), note.machineId)
    if (!ids) return
    load()
    const k = keyOf(ids)
    const prev = entries.get(k)
    const chosenAtRestore = saved !== undefined && saved.key === k && saved.accountId !== ids.accountId
    const seedOnly = note.seedOnly === true && !chosenAtRestore
    if (prev && (seedOnly || prev.accountId === ids.accountId)) return
    entries.set(k, { ...ids, at: now() })
    changed()
  } catch (err) {
    log(`[config-accounts] a launch was not noted: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * The saved tabs were loaded (session:load, at start): each key that has no
 * entry takes the account its saved tab names (where copies of a config
 * differ, the last in the list), so a first run of this build that answers
 * Don't open still knows each config's account. A key that has an entry is
 * never changed. A tab that names no account, a terminal only tab, Ask
 * Conductor, a tab with no config and a tab an earlier version
 * left under tmux seed nothing. Each This computer tab's own account is kept in memory for its
 * first start (noteConfigLaunch: a restored start there on another account is
 * a choice; a machine's tab never gets the Start picker, so it is not kept).
 * Never throws.
 */
export function seedConfigAccounts(state: unknown): void {
  try {
    if (!deps) return
    const st = state && typeof state === 'object' ? state as { sessions?: unknown } : null
    if (!st || !Array.isArray(st.sessions)) return
    savedTabAccounts = new Map()
    const seen = new Map<string, ConfigAccountEntry>()
    for (const raw of st.sessions.slice(0, TABS_MAX)) {
      if (!raw || typeof raw !== 'object') continue
      const t = raw as Record<string, unknown>
      if (t.shellOnly === true || t.kind === 'ask') continue
      const providerId = t.provider === undefined ? DEFAULT_PROVIDER_ID : t.provider
      let machineId: string | undefined
      if (t.sessionType === 'ssh') {
        if (t.remoteVia !== 'helper' || typeof t.remoteDid !== 'string' || !REMOTE_DID_RE.test(t.remoteDid)) continue
        machineId = t.remoteDid
      }
      const ids = idsOf(t.configId, providerId, namedAccount({ profileId: t.profileId, providerAccountId: t.providerAccountId }, providerId), machineId)
      if (!ids) continue
      seen.set(keyOf(ids), ids)
      if (machineId === undefined && typeof t.id === 'string' && t.id.length > 0 && t.id.length <= TAB_ID_MAX) savedTabAccounts.set(t.id, { key: keyOf(ids), accountId: ids.accountId })
    }
    if (seen.size === 0) return
    load()
    const at = now()
    let any = false
    for (const [k, ids] of seen) {
      if (entries.has(k)) continue
      entries.set(k, { ...ids, at })
      any = true
    }
    if (any) changed()
  } catch (err) {
    log(`[config-accounts] the saved tabs were not read for the record: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * `load` (the session:load step, session-durability.ts loadNewest) with the
 * seed run on what it answers: the same state, untouched, and the seed never
 * changes or stops the answer. index.ts wraps its durability core's
 * loadNewest with this once, so the handler itself stays as it is.
 */
export function seedConfigAccountsOnLoad<T>(load: () => Promise<T>): () => Promise<T> {
  return async () => {
    const state = await load()
    try { seedConfigAccounts(state) } catch { /* the load goes on */ }
    return state
  }
}

/** Remove every entry `drop` names; true when one went. */
function removeWhere(drop: (e: Kept) => boolean): boolean {
  load()
  let any = false
  for (const [k, e] of entries) {
    if (drop(e)) { entries.delete(k); any = true }
  }
  // Those set aside go by the same rule: with their config, never on their own.
  const kept = aside.filter((o) => !drop(o as unknown as Kept))
  if (kept.length !== aside.length) { aside = kept; any = true }
  return any
}

/** A config's record is let go (the config dialog's edit of its account, a
 *  Switch back to no account): every place, or with `thisComputer` this
 *  computer's only, for provider `providerId` or, with none, every provider.
 *  Never throws. */
export function forgetConfigAccounts(configId: string, providerId?: ProviderId, thisComputer?: boolean): void {
  try {
    if (!deps || typeof configId !== 'string' || !CONFIG_ID_RE.test(configId)) return
    if (providerId !== undefined && !isProviderId(providerId)) return
    if (removeWhere((e) => e.configId === configId && (providerId === undefined || e.providerId === providerId) && (thisComputer !== true || e.machineId === undefined))) changed()
  } catch { /* the record keeps them */ }
}

/**
 * The configs list was saved (config-handlers.ts, after its own guards): a
 * config no longer in it loses its entries. Only a list of configs each with
 * an id is read, and an empty one removes nothing: a wrong empty save must
 * not empty the record. Never throws.
 */
export function forgetConfigsNotIn(savedConfigs: unknown): void {
  try {
    if (!deps || !Array.isArray(savedConfigs) || savedConfigs.length === 0 || savedConfigs.length > CONFIGS_MAX) return
    const kept = new Set<string>()
    for (const c of savedConfigs) {
      const id = c && typeof c === 'object' && !Array.isArray(c) ? (c as { id?: unknown }).id : undefined
      if (typeof id !== 'string') return
      kept.add(id)
    }
    if (removeWhere((e) => !kept.has(e.configId))) changed()
  } catch { /* the record keeps them */ }
}

/** An account truly went (a profile deleted, a registry account archived):
 *  its entries go, everywhere. Never because a list did not hold it, and not
 *  when it is only made inactive. Never throws. */
export function forgetAccountEverywhere(accountId: string): void {
  try {
    if (!deps || !(isValidProfileId(accountId) || isOpaqueId(accountId, 'account'))) return
    if (removeWhere((e) => e.accountId === accountId)) changed()
  } catch { /* the record keeps them */ }
}

/** The record, ids only (ACCOUNTS_CONFIG_ACCOUNTS's answer and its push). */
export function configAccountEntries(): ConfigAccountEntry[] {
  try {
    load()
    return [...entries.values()].map(({ at: _at, ...e }) => e)
  } catch {
    return []
  }
}

/** Be told the list after each change (accounts-handlers.ts: the push to the
 *  window). Returns the way to stop. */
export function onConfigAccountsChanged(cb: (list: ConfigAccountEntry[]) => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
