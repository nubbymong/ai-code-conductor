/**
 * Which account each tab through the session helper was launched on (owner,
 * 12 Dec 2026), kept in tab-launch-accounts.json, so a later attach to the
 * same kept session, after a restart of the app too, files the tab's usage
 * under the account its session runs on, not the one the machine's CLI names
 * at that attach (it may have signed in as another since).
 *
 * Per app session id (a tab's id): the machine it runs on, the account this
 * computer holds for it (a profile id or an account id), or none when it
 * holds none, when the launch was, and (2.1.3-beta.42, PARI42 PR 8) a one-way
 * digest of the address the launch named (launchAddressDigest), so that an
 * attach can tell the session's own account from another when this computer
 * does not hold it. Ids, a time and that digest only: never an email, a name
 * or a credential. A record written before the digest has none.
 *
 * - A launch writes its entry (session-signals/helper-status.ts noteHelperStart).
 * - An attach reads it: the entry of the same machine is the tab's account,
 *   unless that account has since been signed in as another one here.
 *   An attach with no entry (one from before this record, or after it was
 *   dropped) keeps the account the start read, but its frames are filed only
 *   when they agree with the account's held reading (filesOnAgreement, read
 *   by usage/account-usage.ts recordHelperTabUsage).
 * - The tab's end drops its entry (its holder ended: there is nothing left
 *   to attach to).
 * - Past TAB_LAUNCH_MAX entries, the oldest launch goes.
 *
 * The file is read once, at the first use (the load latch of
 * session-accounts.ts): a read that fails is not an absence, so nothing is
 * written until a read succeeds, and a record that is there is never written
 * over by one that did not see it. A file from an older build, or none,
 * loads as an empty record.
 *
 * Electron-free: the file comes in through initTabLaunchAccounts, from
 * index.ts.
 */
import * as fs from 'fs'
import * as path from 'path'
import { createHash } from 'crypto'
import { canonicaliseEmail } from '../../shared/account-chip-color'
import { atomicWriteFileSync } from '../atomic-write'
import { isOpaqueId } from '../../shared/providers/ids'
import { isValidProfileId } from '../../shared/profile-id'
import { REMOTE_DID_RE } from '../../shared/remote-machines'
import { REATTACH_TAB_ID } from '../../shared/machines'
import { TAB_LAUNCH_ACCOUNTS_FILE } from '../config-dir-files'

export { TAB_LAUNCH_ACCOUNTS_FILE }
/** The most entries kept. */
export const TAB_LAUNCH_MAX = 200
/** An address digest as a record keeps one. */
const ADDRESS_DIGEST_RE = /^[0-9a-f]{64}$/

/** A one-way SHA-256 digest of an account's address in its canonical form, with a fixed text in front: what a launch's record keeps
 *  of the address, and what a machine's report is compared by. The address itself is never written. */
export function launchAddressDigest(address: string): string {
  return createHash('sha256').update(`aicc-launch-address\0${canonicaliseEmail(address)}`, 'utf8').digest('hex')
}

/** One tab's launch: where, on which account, when. */
export interface TabLaunchRecord {
  /** The machine's id (its did). */
  machineId: string
  /** The account this computer holds for it (an app profile id, or a
   *  provider account id), or null when it held none. Never an email. */
  profileId: string | null
  /** When it was launched, epoch ms. */
  at: number
  /** launchAddressDigest of the address the launch named; none where it named none, or in a record from before it. */
  addressDigest?: string
  /** 2.1.3-beta.44: the session was started on the account's setup token. */
  token?: true
}

export interface TabLaunchAccountsDeps {
  /** tab-launch-accounts.json, read per call (it follows the CONFIG folder). */
  file: () => string
  now?: () => number
  log?: (m: string) => void
}

let deps: TabLaunchAccountsDeps | null = null
let entries = new Map<string, TabLaunchRecord>()
let loaded = false
/** The last read was a failure, not an absence: nothing is written until a
 *  read succeeds. */
let readFailed = false
/** Tabs whose frames are filed only on agreement (in memory: a start's own). */
const onAgreement = new Set<string>()

const now = (): number => (deps?.now ?? Date.now)()
const log = (m: string): void => { try { deps?.log?.(m) } catch { /* a log never breaks the record */ } }

/** Plug the record in (index.ts, at start-up). */
export function initTabLaunchAccounts(d: TabLaunchAccountsDeps): void {
  deps = d
  entries = new Map()
  loaded = false
  readFailed = false
  onAgreement.clear()
}

/** Test seam: none plugged in, nothing known. */
export function _resetTabLaunchAccountsForTest(): void {
  deps = null
  entries = new Map()
  loaded = false
  readFailed = false
  onAgreement.clear()
}

/** An account id as a record keeps it: an app profile's or a registry
 *  account's. */
function isAccountId(v: unknown): v is string {
  return isOpaqueId(v, 'account') || isValidProfileId(v)
}

/** The digest field of a record, when the value is one; nothing otherwise, so no other text is ever kept in its place. */
function digestOf(v: unknown): { addressDigest?: string } {
  return typeof v === 'string' && ADDRESS_DIGEST_RE.test(v) ? { addressDigest: v } : {}
}

/** One entry as it was read, or null when it does not check. */
function entryOf(raw: unknown): [string, TabLaunchRecord] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (typeof o.tabId !== 'string' || !REATTACH_TAB_ID.test(o.tabId)) return null
  if (typeof o.machineId !== 'string' || !REMOTE_DID_RE.test(o.machineId)) return null
  if (o.profileId !== null && !isAccountId(o.profileId)) return null
  if (typeof o.at !== 'number' || !Number.isFinite(o.at) || o.at < 0) return null
  return [o.tabId, { machineId: o.machineId, profileId: o.profileId as string | null, at: o.at, ...digestOf(o.addressDigest), ...(o.token === true ? { token: true as const } : {}) }]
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
    if (!readFailed) log(`[tab-launch-account] ${TAB_LAUNCH_ACCOUNTS_FILE} could not be read (${code ?? 'error'}); it is not written until it can be`)
    readFailed = true
    return
  }
  let parsed: unknown = null
  try { parsed = JSON.parse(text) } catch { log(`[tab-launch-account] ${TAB_LAUNCH_ACCOUNTS_FILE} did not parse; the record starts again`) }
  const list = parsed && typeof parsed === 'object' ? (parsed as { tabs?: unknown }).tabs : undefined
  for (const raw of Array.isArray(list) ? list.slice(0, TAB_LAUNCH_MAX * 2) : []) {
    const e = entryOf(raw)
    // What this run noted before the read stays: it is newer.
    if (e && !entries.has(e[0])) entries.set(e[0], e[1])
  }
  loaded = true
  readFailed = false
  bound()
}

/** Past TAB_LAUNCH_MAX: the oldest launches go. */
function bound(): void {
  if (entries.size <= TAB_LAUNCH_MAX) return
  const order = [...entries].sort((a, b) => a[1].at - b[1].at)
  for (const [id] of order.slice(0, entries.size - TAB_LAUNCH_MAX)) entries.delete(id)
}

function save(): void {
  if (!deps) return
  if (readFailed) { load(); if (readFailed) return }
  try {
    const file = deps.file()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    atomicWriteFileSync(file, JSON.stringify({ version: 1, tabs: [...entries].map(([tabId, e]) => ({ tabId, ...e })) }))
  } catch (err) {
    log(`[tab-launch-account] ${TAB_LAUNCH_ACCOUNTS_FILE} was not written: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** A launch of tab `tabId` on machine `machineId`, on the account this
 *  computer holds for it (`profileId`), or none, naming the address of this
 *  digest (launchAddressDigest), or none. Never throws. */
export function noteTabLaunch(tabId: string, machineId: string, profileId: string | null, addressDigest?: string, token?: boolean): void {
  try {
    if (!REATTACH_TAB_ID.test(tabId) || !REMOTE_DID_RE.test(machineId)) return
    if (profileId !== null && !isAccountId(profileId)) return
    load()
    entries.delete(tabId)
    entries.set(tabId, { machineId, profileId, at: now(), ...digestOf(addressDigest), ...(token ? { token: true as const } : {}) })
    bound()
    onAgreement.delete(tabId)
    save()
  } catch { /* the record never stops a start */ }
}

/** The launch kept for tab `tabId`, or undefined. */
export function tabLaunchRecord(tabId: string): TabLaunchRecord | undefined {
  try {
    if (!REATTACH_TAB_ID.test(tabId)) return undefined
    load()
    const e = entries.get(tabId)
    return e ? { ...e } : undefined
  } catch { return undefined }
}

/** The tab's run is over (its holder ended): its entry goes. Never throws. */
export function forgetTabLaunch(tabId: string): void {
  try {
    onAgreement.delete(tabId)
    if (!REATTACH_TAB_ID.test(tabId)) return
    load()
    if (entries.delete(tabId)) save()
  } catch { /* the record never stops an end */ }
}

/** This start of tab `tabId` attached with no launch kept for it: its frames
 *  are filed only when they agree with the account's held reading (`on`),
 *  or as any other start's (`off`: a launch, an attach with an entry, or a
 *  frame that agreed). */
export function setFilesOnAgreement(tabId: string, on: boolean): void {
  if (on) onAgreement.add(tabId)
  else onAgreement.delete(tabId)
}

/** Whether tab `tabId`'s frames are filed only on agreement. */
export function filesOnAgreement(tabId: string): boolean {
  return onAgreement.has(tabId)
}
