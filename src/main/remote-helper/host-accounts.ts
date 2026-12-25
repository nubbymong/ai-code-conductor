/**
 * Sign in on this machine (2.1.3-beta.20 section 3; ADR-030 D7, Standard
 * login on a remote machine): the accounts of this computer as they are
 * signed in on each Linux machine added on the Machines page.
 *
 * An account signs in on a machine in a folder of its own there,
 * `~/.aicc/accounts/<profile id>/` (scripts.ts `account`: owner-only, the
 * app's marker, links into `~/.claude` for everything but the sign-in), by
 * the CLI's own sign-in in a helper tab (section 3.1.4). The machine's own
 * sign-in (`~/.claude`) counts as an account's when it names that account
 * (section 3.1.5). One exec reads every sign-in there (`accounts`, through
 * the helper's field mode, which prints only the fields on its list: the
 * account, plan, tier and expiry, never a token), at Check, at the start-up
 * list, at the end of a sign-in tab and at each launch of a helper tab on an
 * account (section 3.1.6), and before and after a sign-out (to decide, then
 * to show the result); nothing polls. An attach to a session kept for a tab
 * reads too, for display only: it never stops the attach. What a read found is kept per
 * machine for the run, and each account's state is worked out from it and
 * this computer's accounts when asked (`machineAccounts`), so an account
 * added since reads right without a new exec.
 *
 * A launch on an account (section 3.1.7, accountBinding): signed in in its
 * own folder, the CLI runs with that folder as its config folder; signed in
 * as the machine's own sign-in, on the machine's own folder; otherwise
 * nothing is spawned and the tab's notice says why (HostLaunchRefusal). A
 * folder signed in as another account is marked, never used.
 *
 * Sign out (section 3.1.8, signOutOnMachine): the CLI's own sign-out in the
 * account's folder, then that folder goes, and only it; the machine's own
 * sign-in only after the user confirmed it (Q5), and its folder stays.
 *
 * Everything a machine reports is untrusted display text: each value is
 * checked here before it lands in a shape, and none is put on a command line.
 * This file imports nothing of Electron.
 *
 * 2.1.3-beta.25 plan phase 4: Codex accounts sign in on
 * a machine too, each in a folder of its own under the same
 * `~/.aicc/accounts/` (its registry id, which no Claude Code profile id can
 * be). Everything here is per provider: a read, its record for the run, a
 * sign-out and Remove's sign-outs each take one provider's accounts
 * (`RemoteAccounts`), its files and keys, and only the folders it `owns`.
 */
import { createHash } from 'crypto'
import type { RemoteAccounts, RemoteHostFile, RemoteHostRead } from '../providers/types'
import { mergeAccountSettings, type SettingsFileRead, type SettingsMerge } from '../account-settings'
import { underHostHome } from '../../shared/account-folder'
import type { ProviderId } from '../../shared/providers/ids'
import type { HostAccountSignIn, HostAccountsState, HostAdoptResult, HostLaunchRefusal, HostMachineAccounts, HostSignInFacts, HostSignInState } from '../../shared/host-accounts'
import { HOST_ACCOUNTS_FOLDER, NOT_HELD_ACCOUNT, folderOfStart, hostAccountNamer, joinNames, sentenceStart } from '../../shared/host-accounts'
import { canonicaliseEmail } from '../../shared/account-chip-color'
import { stripSpoofableText } from '../../shared/safe-text'
import { ACCOUNT_PROFILE_RE, HOST_READ_MAX } from './scripts'
import { afterHashLine, markedLines, newNonce, notStartedLogLine, reachOf, readHashLine, readScriptResult, runScript, sshFailure, type SshRunner, type SshTarget } from './ssh-exec'
import type { ReachState, SignInMissed } from '../../shared/machine-reach'
import { launchHash, refusalText, type RemoteMachineRecord } from './machines'
import { scriptHostOf } from './kept'
import { hostFlavour } from './host-flavour'
import { windowsInputValue, windowsScriptInput } from './scripts-windows'

/** Where an exec runs, and where its log lines go. */
export interface HostAccountsContext {
  runner: SshRunner
  installId: string
  log: (message: string) => void
  now?: () => number
}

/** One of this computer's accounts, as the provider package lists it
 *  (`stopped`: RemoteAccounts.profiles; `settingsLeftOut`: the parts of the
 *  user's own settings this account has turned off). */
export type HostProfile = { id: string; accountEmail?: string; name?: string; stopped?: true; settingsLeftOut?: readonly string[] }

/** What one read found: the machine's own sign-in (null: none), each
 *  account folder's there that holds this install's marker, by profile id,
 *  and the folders the app on another computer made there (`elsewhere`:
 *  not read, never touched). */
export interface SignInsRead {
  own: HostSignInFacts | null
  folders: Map<string, HostSignInFacts>
  elsewhere: Set<string>
  /** Round 2 (R1): the folders among `folders` with the marker of the
   *  builds before the install id was in it. */
  old: Set<string>
}

/** The machine a script runs on, as ssh reaches it. */
const targetOf = (m: Pick<RemoteMachineRecord, 'host' | 'port' | 'user'>): SshTarget => ({ host: m.host, port: m.port, user: m.user })

/** A control or format character (a bidi override included), anywhere. */
const UNSAFE_RE = /[\p{Cc}\p{Cf}]/u
/** An account the way a sign-in names it: one address, no space. */
const IDENTITY_RE = /^[^\s@]{1,128}@[^\s@]{1,253}$/
/** A plan or tier word. */
const WORD_RE = /^[A-Za-z0-9_.-]{1,64}$/
/** The largest integer the field mode prints: 2^53 - 1. */
const MAX_INTEGER = Number.MAX_SAFE_INTEGER
/** The longest line a field read prints that is read: 8 keys of 1 KiB, with room. */
const FIELD_LINE_MAX = 16 * 1024

/** The account a sign-in names, when it reads as one: an address with no
 *  space, control or format character, at most 254 characters. */
export function identityOf(v: unknown): string | null {
  return typeof v === 'string' && v.length <= 254 && IDENTITY_RE.test(v) && !UNSAFE_RE.test(v) ? v : null
}
const wordOf = (v: unknown): string | null => (typeof v === 'string' && WORD_RE.test(v) ? v : null)
const integerOf = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_INTEGER ? v : null)

/** One sign-in's facts from its two field reads (each the helper's object,
 *  or null when its file was not read). `credentials`: its credentials file
 *  names a sign-in (an expiry). `expiresIn` (2.1.3-beta.25 phase 4): the
 *  expiry's unit as the provider's file holds it; the facts hold ms. */
export function factsOf(id: Record<string, unknown> | null, cr: Record<string, unknown> | null, keys: RemoteAccounts['keys'], expiresIn: RemoteAccounts['expiresIn'] = 'ms'): HostSignInFacts {
  const raw = integerOf(cr?.[keys.expiresAt])
  const expiresAt = raw === null ? null : expiresIn === 's' ? (raw <= MAX_INTEGER / 1000 ? raw * 1000 : null) : raw
  return {
    identity: identityOf(id?.[keys.identity]),
    plan: wordOf(cr?.[keys.plan]),
    tier: keys.tier ? wordOf(cr?.[keys.tier]) : null,
    expiresAt,
    credentials: expiresAt !== null,
  }
}

/** 2.1.3-beta.25 phase 4: a read's view of one provider's folders: which are
 *  its own (`owns`; absent, every one) and its expiry's unit. */
export type SignInsReadOptions = Pick<RemoteAccounts, 'owns' | 'expiresIn'>

/** The folder is the provider's (RemoteAccounts.owns; absent: every one). */
export function ownsFolder(via: Pick<RemoteAccounts, 'owns'>, id: string): boolean {
  try { return via.owns ? via.owns(id) === true : true } catch { return false }
}

/** One field read's object, or null for none: the line after its header,
 *  when it is one JSON object of at most FIELD_LINE_MAX characters. */
function objectLine(line: string | undefined): Record<string, unknown> | null {
  if (!line || !line.startsWith('{') || line.length > FIELD_LINE_MAX) return null
  try {
    const v: unknown = JSON.parse(line)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * What the `accounts` exec printed after the launcher's hash line: after
 * each `AICC-FIELD <nonce> <own or profile id> <id or cr>` header, the
 * helper's object for that file, or nothing. A slot that is not `own` or a
 * profile id of the app's shape, a part that is not `id` or `cr`, and a
 * header seen twice are left out. The machine's own sign-in is null when
 * neither of its files named anything. `AICC-FIELD <nonce> <profile id>
 * elsewhere`: that folder is another computer's (its marker names another
 * install), and nothing of it is read.
 */
export function readSignIns(stdout: string, nonce: string, keys: RemoteAccounts['keys'], opts: SignInsReadOptions = {}): SignInsRead {
  const prefix = `AICC-FIELD ${nonce} `
  const lines = afterHashLine(stdout, nonce).split(/\r?\n/)
  const got = new Map<string, { id?: Record<string, unknown> | null; cr?: Record<string, unknown> | null }>()
  const elsewhere = new Set<string>()
  const old = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith(prefix)) continue
    const [slot, part, more] = lines[i].slice(prefix.length).split(' ')
    // 2.1.3-beta.25 phase 4: another provider's folder is its own read's.
    if (slot !== 'own' && ACCOUNT_PROFILE_RE.test(slot ?? '') && !ownsFolder(opts, slot)) continue
    if (more === undefined && part === 'elsewhere' && ACCOUNT_PROFILE_RE.test(slot ?? '')) { elsewhere.add(slot); continue }
    if (more === undefined && part === 'old' && ACCOUNT_PROFILE_RE.test(slot ?? '')) { old.add(slot); continue }
    if (more !== undefined || (slot !== 'own' && !ACCOUNT_PROFILE_RE.test(slot ?? '')) || (part !== 'id' && part !== 'cr')) continue
    const entry = got.get(slot) ?? {}
    if (entry[part] !== undefined) continue
    entry[part] = objectLine(lines[i + 1])
    got.set(slot, entry)
  }
  const ownRead = got.get('own')
  const own = ownRead ? factsOf(ownRead.id ?? null, ownRead.cr ?? null, keys, opts.expiresIn) : null
  const folders = new Map<string, HostSignInFacts>()
  for (const [slot, e] of got) if (slot !== 'own' && !elsewhere.has(slot)) folders.set(slot, factsOf(e.id ?? null, e.cr ?? null, keys, opts.expiresIn))
  for (const slot of old) if (!folders.has(slot)) old.delete(slot)
  return { own: own && (own.identity !== null || own.credentials) ? own : null, folders, elsewhere, old }
}

/** The two emails name the same account (compared as the account chips compare them). */
const sameAccount = (email: string | undefined, identity: string | null): boolean =>
  !!email && !!identity && canonicaliseEmail(email) === canonicaliseEmail(identity)

/**
 * One account's state on a machine (sections 3.1.4 and 3.1.5) from a read:
 * - its own folder signed in (credentials there) as this account:
 *   `signed-in-here`; as another account, or as one the folder does not
 *   name (so it cannot be told to be this one): `someone-else`, marked and
 *   never used;
 * - else the machine's own sign-in as this account: `machine-own`;
 * - else `not-signed-in`.
 * An account this computer knows no email for is never matched: its folder
 * signed in reads `someone-else`, and the machine's own sign-in is not taken
 * for it. 2.1.3-beta.25 phase 4: unless its provider takes a folder by the
 * folder (`match` 'folder', RemoteAccounts.folderMatch: its accounts here
 * carry no email): then its own folder signed in reads `signed-in-here`
 * whoever it names, and `someone-else` only when this computer knows
 * another email for it. Such a provider's account never takes the
 * machine's own sign-in, email or not (2.1.3-beta.37 review round): its
 * email tells only that its folder is someone else's, and the same
 * person's other workspace has the same email and spends another pool.
 */
export function signInStateOf(email: string | undefined, folder: HostSignInFacts | undefined, own: HostSignInFacts | null, match: RemoteAccounts['folderMatch'] = 'email'): Pick<HostAccountSignIn, 'state' | 'facts' | 'folder'> {
  if (folder?.credentials) {
    return sameAccount(email, folder.identity) || (match === 'folder' && !email)
      ? { state: 'signed-in-here', facts: folder, folder: true }
      : { state: 'someone-else', facts: folder, folder: true }
  }
  if (match !== 'folder' && own?.credentials && sameAccount(email, own.identity)) return { state: 'machine-own', facts: own, folder: !!folder }
  return { state: 'not-signed-in', facts: null, folder: !!folder }
}

/** What the last read of each machine found, or why it did not answer, by
 *  device id (and 2.1.3-beta.25 phase 4, provider: stateKey), for the run;
 *  and the last read that answered, for Remove's account list when the
 *  machine no longer answers. `match`: the provider's folder rule. */
type AnsweredRead = { at: number; read: SignInsRead; match?: RemoteAccounts['folderMatch']; mac?: true }
const lastRead = new Map<string, AnsweredRead | { at: number; why: string }>()
const lastAnswer = new Map<string, AnsweredRead>()

/** A machine's record key for one provider's reads: the device id alone for
 *  the default provider's (its accounts name no provider: as before
 *  beta.25), else the provider first. */
function stateKey(did: string, provider?: ProviderId): string {
  return provider ? `${provider}:${did}` : did
}

let listener: ((m: HostMachineAccounts) => void) | null = null

/** Where each read's result goes (the renderer's push), or null for nowhere. */
export function setHostAccountsListener(fn: ((m: HostMachineAccounts) => void) | null): void {
  listener = fn
}

/** A machine removed: its reads are forgotten, every provider's. */
export function forgetHostAccounts(did: string): void {
  for (const m of [lastRead, lastAnswer]) {
    for (const k of [...m.keys()]) if (k === did || k.endsWith(`:${did}`)) m.delete(k)
  }
}

/** For tests: every read forgotten. */
export function _resetHostAccountsForTest(): void {
  lastRead.clear()
  lastAnswer.clear()
  ownNameSaid.clear()
  listener = null
}

/**
 * One machine's accounts from its last read and this computer's accounts
 * now (`profiles`, in their order; an id of another shape is left out).
 * Never read this run: every account `not-read`, `readAt` null. A read that
 * did not answer: every account `not-read`, with `why`; an account's folder
 * as the last read that answered found it. `others`: this install's folders
 * of accounts this computer no longer holds; `elsewhere` (2.1.3-beta.20 fix
 * round, MAJOR-1): the folders the app on another computer made there,
 * which this computer never signs out or removes.
 */
export function machineAccounts(did: string, profiles: readonly HostProfile[], provider?: ProviderId): HostMachineAccounts {
  const accounts = profiles.filter((p) => ACCOUNT_PROFILE_RE.test(p.id))
  const held = new Set(accounts.map((p) => p.id))
  const key = stateKey(did, provider)
  // 2.1.3-beta.25 phase 4: whose accounts these are, for every provider but the default.
  const whose = provider ? { provider } : {}
  const last = lastRead.get(key)
  if (!last) return { did, ...whose, readAt: null, ok: false, own: null, accounts: accounts.map((p) => ({ profileId: p.id, state: 'not-read', facts: null, folder: false })), others: [], elsewhere: [], mayBeEarlierInstall: false, oldMarker: [] }
  if ('why' in last) {
    const answered = lastAnswer.get(key)?.read
    const known = answered?.folders
    return {
      did, ...whose, readAt: last.at, ok: false, why: last.why, own: null,
      accounts: accounts.map((p) => ({ profileId: p.id, state: 'not-read', facts: null, folder: known?.has(p.id) ?? false })),
      ...foldersElsewhere(answered, held),
    }
  }
  const { own, folders } = last.read
  return {
    did, ...whose, readAt: last.at, ok: true, own,
    accounts: accounts.map((p) => {
      const signIn = signInStateOf(p.accountEmail, folders.get(p.id), own, last.match)
      // 2.1.3-beta.44: a Mac keeps a sign-in in its keychain, so a file there names the account and holds no credential.
      const keychain = last.mac && last.match !== 'folder' && signIn.state === 'not-signed-in' && (sameAccount(p.accountEmail, folders.get(p.id)?.identity ?? null) || sameAccount(p.accountEmail, own?.identity ?? null))
      return { profileId: p.id, ...signIn, ...(keychain ? { keychain: true as const } : {}) }
    }),
    ...foldersElsewhere(last.read, held),
  }
}

/**
 * A read's folders that are not one of this computer's accounts' (round 2,
 * R1): `others`, this install's folders of accounts it no longer holds;
 * `oldMarker`, folders with the marker of the builds before the install id
 * was in it, for ids this computer does not hold (one for an id it holds is
 * its own, and reads as that account's); `elsewhere`, another install's,
 * with `mayBeEarlierInstall` when every one of them is named by an id this
 * computer holds (its own from an earlier install whose id was lost, most
 * likely: Adopt is offered, on the user's choice only).
 */
export function foldersElsewhere(read: SignInsRead | undefined, held: ReadonlySet<string>): Pick<HostMachineAccounts, 'others' | 'elsewhere' | 'mayBeEarlierInstall' | 'oldMarker'> {
  if (!read) return { others: [], elsewhere: [], mayBeEarlierInstall: false, oldMarker: [] }
  const elsewhere = [...read.elsewhere].sort()
  return {
    others: [...read.folders.keys()].filter((id) => !held.has(id) && !read.old.has(id)).sort(),
    elsewhere,
    mayBeEarlierInstall: elsewhere.length > 0 && elsewhere.every((id) => held.has(id)),
    oldMarker: [...read.old].filter((id) => !held.has(id)).sort(),
  }
}

/** Every machine named, as machineAccounts gives each (MACHINES_REMOTE_ACCOUNTS: no exec). */
export function hostAccountsState(dids: readonly string[], profiles: readonly HostProfile[], provider?: ProviderId): HostAccountsState {
  return { machines: dids.map((did) => machineAccounts(did, profiles, provider)) }
}

/** The values the `accounts` script takes after its nonce, device id and
 *  install id. 2.1.3-beta.30 (lane L6's fix round): the hash its launcher
 *  checks is the machine's launch hash (machines.ts launchHash: on a POSIX
 *  machine its helper's SHA-256, as before). */
export function accountsValues(m: Pick<RemoteMachineRecord, 'helper' | 'flavour'>, via: RemoteAccounts): string[] {
  return [
    m.helper.folder, launchHash(m),
    via.files.own.identity, via.files.own.credentials, via.files.folder.identity, via.files.folder.credentials,
    via.keys.identity, [via.keys.plan, via.keys.tier, via.keys.expiresAt].filter((k): k is string => typeof k === 'string').join(','),
  ]
}

/**
 * Section 3.1.6: one exec reads every sign-in on machine `m` (the `accounts`
 * script), records what it found (or why it did not answer) for the run,
 * and tells the listener the machine's accounts. Never throws.
 */
export async function readMachineAccounts(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts): Promise<HostMachineAccounts> {
  return (await readMachineAccountsReach(ctx, m, via)).accounts
}

/**
 * 2.1.3-beta.42 (REACH41 PR 3, review round): the read above, and how far ssh got when the read did not reach the machine
 * (`reach`, reachOf: no route, no answer, a refused sign-in; never set for an answer of the machine's own, however unwelcome).
 * A tab's start reads it, to wait for a machine it did not reach instead of ending as if its accounts were refused.
 */
export async function readMachineAccountsReach(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts): Promise<{ accounts: HostMachineAccounts; reach?: ReachState; missed?: SignInMissed }> {
  const at = ctx.now?.() ?? Date.now()
  const answered = await runAccountsRead(ctx, m, via)
  const provider = via.provider
  const key = stateKey(m.did, provider)
  if (answered.ok) {
    const rec: AnsweredRead = { at, read: answered.read, ...(via.folderMatch ? { match: via.folderMatch } : {}), ...(m.os === 'Darwin' ? { mac: true as const } : {}) }
    lastRead.set(key, rec)
    lastAnswer.set(key, rec)
  } else {
    lastRead.set(key, { at, why: answered.why })
    ctx.log(`[remote-helper] the accounts on ${m.host} were not read (${answered.why})`)
  }
  let profiles: readonly HostProfile[] = []
  try {
    profiles = await via.profiles()
  } catch (err) {
    ctx.log(`[remote-helper] this computer's accounts did not read (${(err as Error).message})`)
  }
  const out = machineAccounts(m.did, profiles, provider)
  try { listener?.(out) } catch { /* the listener's own */ }
  return { accounts: out, ...(!answered.ok && answered.reach !== undefined ? { reach: answered.reach, ...(answered.missed ? { missed: answered.missed } : {}) } : {}) }
}

async function runAccountsRead(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts): Promise<{ ok: true; read: SignInsRead } | { ok: false; why: string; reach?: ReachState; missed?: SignInMissed }> {
  try {
    const nonce = newNonce()
    // 2.1.3-beta.30 (lane L6's fix round): the machine's own table (kept.ts
    // scriptHostOf), so a Windows machine runs the Windows table's loaded
    // `accounts` (lane L8 part 2, plan step L8.1), never the sh text.
    const values = [nonce, m.did, ctx.installId, ...accountsValues(m, via)]
    const r = await runScript(ctx.runner, targetOf(m), 'accounts', values, { ...windowsLoaded(m, 'accounts', values), host: scriptHostOf(m) })
    if (r.notStarted) ctx.log(notStartedLogLine(m.host, r.stderr))
    const failed = sshFailure(r)
    if (failed) return { ok: false, why: `${m.host} could not be reached: ${failed}`, ...(reachOf(r) !== null ? { reach: reachOf(r)! } : {}), ...(r.signInMissed ? { missed: r.signInMissed } : {}) }
    const result = readScriptResult(r.stdout, nonce)
    if (result && !result.ok) return { ok: false, why: `${m.host} did not read its accounts: ${refusalText(result.refused)}; press Check on the Machines page` }
    const hash = readHashLine(r.stdout, nonce)
    if (!hash) return { ok: false, why: 'the session helper there did not answer; press Check on the Machines page' }
    if (hash.state !== 'ok') return { ok: false, why: `the session helper file there did not pass its hash check (${hash.state}); press Check on the Machines page` }
    if (!result) return { ok: false, why: 'the read there did not finish' }
    return { ok: true, read: readSignIns(r.stdout, nonce, via.keys, { ...(via.owns ? { owns: (id: string) => ownsFolder(via, id) } : {}), ...(via.expiresIn ? { expiresIn: via.expiresIn } : {}) }) }
  } catch (err) {
    return { ok: false, why: (err as Error).message }
  }
}

/** An account's folder on machine `m`: absolute, under the home folder its
 *  check read. 2.1.3-beta.30 (lane L8 part 2, step L8.1): on a Windows
 *  machine its names are joined by `\`, under the profile folder its probe
 *  read, as the Windows table's account scripts make it
 *  (scripts-windows.ts W_ACCOUNTS). */
export function accountFolder(m: Pick<RemoteMachineRecord, 'home' | 'flavour'>, profileId: string): string {
  if (!ACCOUNT_PROFILE_RE.test(profileId)) throw new Error('that is not an account id the app makes')
  if (hostFlavour(m) === 'windows') return [m.home.replace(/\\+$/, ''), ...HOST_ACCOUNTS_FOLDER.split('/'), profileId].join('\\')
  return `${m.home.replace(/\/+$/, '')}/${HOST_ACCOUNTS_FOLDER}/${profileId}`
}

/** #862: the name an account's folder on machine `m` is also given, by a link
 *  inside it to itself, and under which its CLI is given it
 *  (RemoteAccounts.configLink), or null: on a Linux machine only. Elsewhere the
 *  CLI is given the folder itself (a Mac is as it was, ADR-030 P13; a Windows
 *  machine's account folder is made another way). */
export function accountConfigLink(via: Pick<RemoteAccounts, 'configLink'>, m: Pick<RemoteMachineRecord, 'os'>): string | null {
  return m.os === 'Linux' && via.configLink ? via.configLink : null
}

/** #862: what a start on account `profileId` on machine `m` is given of its
 *  folder: the folder, and the name its CLI is given it by, where it has one.
 *  Only for a start the `account` script prepares that folder for first (a
 *  sign-in's `make`, a launch's `refresh`): a CLI started on a name with no
 *  link behind it would find an empty folder and ask for a sign-in. */
export function accountLaunchFolder(via: Pick<RemoteAccounts, 'configLink'>, m: Pick<RemoteMachineRecord, 'home' | 'flavour' | 'os'>, profileId: string): { configDir: string; cliConfigDir?: string } {
  const configDir = accountFolder(m, profileId)
  const link = accountConfigLink(via, m)
  return link ? { configDir, cliConfigDir: `${configDir}/${link}` } : { configDir }
}

/** 2.1.3-beta.30 (lane L8 part 2, step L8.1): a Windows machine's account
 *  scripts are loaded (C3), so the exec's standard input is the script's own
 *  text (scripts-windows.ts windowsScriptInput), never the caller's; a POSIX
 *  machine's take none here. */
function windowsLoaded(m: Pick<RemoteMachineRecord, 'flavour'>, name: 'accounts' | 'account' | 'signout', values: readonly string[]): { stdin?: Buffer } {
  return hostFlavour(m) === 'windows' ? { stdin: windowsScriptInput(name, values) } : {}
}

/** How a launch on an account runs on a machine (section 3.1.7): in the
 *  account's own folder there, on the machine's own sign-in, or not at all. */
export type AccountBinding =
  | { via: 'folder'; configDir: string }
  | { via: 'own' }
  | { refused: HostLaunchRefusal }

/** The account aliases the app's settings hold (Settings, Accounts: a name
 *  for an account, keyed by its email), as the renderer names accounts by
 *  them; undefined when there are none. Only string values are kept. */
export function accountAliasesOf(settings: Readonly<Record<string, unknown>> | null | undefined): Record<string, string> | undefined {
  const raw = settings?.accountAliases
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, string> = Object.create(null)
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') out[k] = v
  return out
}

/**
 * How main's answers name an account by its profile id. Final review round 2
 * (F2-1): by the renderer's rule, since the Machines page shows main's
 * answers word for word: its name on this computer, else its alias
 * (`aliases`, accountAliasesOf), else its email, else NAMELESS_ACCOUNT, for
 * which a sentence it starts takes a capital (sentenceStart). Round 3
 * (F3-1): the one shared namer (hostAccountNamer), so an id this computer
 * does not hold reads NOT_HELD_ACCOUNT, never its profile id.
 */
export function accountNamer(profiles: readonly HostProfile[], aliases?: Readonly<Record<string, string>>): (profileId: string) => string {
  const nameOf = hostAccountNamer(profiles, aliases)
  return (id) => stripSpoofableText(nameOf(id), 120)
}

/**
 * 2.1.3-beta.40: the control a note in a tab's terminal tells the user to press. RemoteDriver.press (session.ts) is the one
 * place that decides it; a refusal below takes it and never names a control of its own. Restart where nothing is given:
 * a tab its machine does not keep draws no Reconnect.
 */
export type NotePress = 'Restart' | 'Reconnect'

/**
 * Plan phase 4 fix round 2: why a tab on account `profileId` starts nothing
 * on its machine, on this computer's own word, before the machine is read:
 * its provider lists it `stopped` (Codex: made inactive, or blocked until its
 * sign-in here is confirmed), so it starts no session here either, and a
 * Switch Account and the notice's list never offer it. Null otherwise. Said
 * in the tab only: no notice, since signing it in there does not help.
 */
export function stoppedAccountText(profiles: readonly HostProfile[] | null, profileId: string, aliases?: Readonly<Record<string, string>>, press: NotePress = 'Restart'): string | null {
  if (!profiles?.some((p) => p.id === profileId && p.stopped === true)) return null
  const who = sentenceStart(accountNamer(profiles, aliases)(profileId))
  return `${who} needs attention on this computer, so this tab started nothing. Open the Accounts page to make it active again or confirm its sign-in, then ${press}, or start this tab on another account.`
}

/**
 * Section 3.1.7: the config's account decides. `accounts` is the machine's
 * read at this launch. Signed in in its own folder: the folder. Signed in as
 * the machine's own sign-in: the machine's own folder. Otherwise the tab
 * starts nothing, and the refusal says why and lists the accounts that are
 * signed in there (the notice's other choice). `profiles` null: this
 * computer's accounts did not read, which the refusal says as such
 * (2.1.3-beta.20 fix round, NIT-11), never as an account gone. `aliases`:
 * the app's account aliases (accountAliasesOf), so the account is named as
 * the renderer names it (final review round 2, F2-1). `press`: the control
 * a refusal that a new start may mend names (NotePress). `place`: the
 * setting a refused connection names, where the accounts read did not reach
 * the machine (shared/machine-setup-rows.ts refusalPlaceOf), said before the
 * next step; '' where none is known. `stepSaid`: the note that shows this text
 * says the next step itself (a tab its machine keeps), so it is not said here.
 */
export function accountBinding(accounts: HostMachineAccounts, profileId: string, m: Pick<RemoteMachineRecord, 'home' | 'did' | 'flavour'>, name: string, profiles: readonly HostProfile[] | null, aliases?: Readonly<Record<string, string>>, press: NotePress = 'Restart', place = '', stepSaid = false): AccountBinding {
  const a = accounts.accounts.find((x) => x.profileId === profileId)
  if (a?.state === 'signed-in-here') return { via: 'folder', configDir: accountFolder(m, profileId) }
  if (a?.state === 'machine-own') return { via: 'own' }
  const who = accountNamer(profiles ?? [], aliases)(profileId)
  const Who = sentenceStart(who)
  // "Work's folder"; the app's own words for an account take no possessive.
  const whoseFolder = folderOfStart(who)
  const signedInThere = accounts.accounts.filter((x) => x.state === 'signed-in-here' || x.state === 'machine-own').map((x) => x.profileId)
  // 2.1.3-beta.25 phase 4: whose tab it is, for any provider but the default.
  const base = { did: m.did, machineName: name, ...(accounts.provider ? { provider: accounts.provider } : {}), profileId, signedInThere }
  if (profiles === null) {
    return { refused: { ...base, state: 'not-read', text: `This computer's accounts could not be read, so this tab started nothing. ${press} it to try again.` } }
  }
  if (!accounts.ok) {
    return { refused: { ...base, state: 'not-read', text: `The accounts on ${name} could not be read (${accounts.why ?? 'no answer'}), so this tab started nothing${place ? `. ${place}` : ''}${stepSaid ? '' : `. Press Check on the Machines page, then ${press}.`}` } }
  }
  // Final review round 3 (F3-1): named as every surface names an account this
  // computer does not hold, never by its profile id; nothing here signs it in.
  if (!profiles.some((p) => p.id === profileId)) {
    return { refused: { ...base, state: 'not-signed-in', text: `This tab is on ${NOT_HELD_ACCOUNT}, so it started nothing. Start it on an account that is signed in on ${name}.` } }
  }
  if (a?.state === 'someone-else') {
    const identity = a.facts?.identity ?? null
    const as = identity ? `as ${stripSpoofableText(identity, 254)}, another account` : 'as an account it does not name'
    return { refused: { ...base, state: 'someone-else', ...(identity ? { identity } : {}), text: `${Who} on ${name} is signed in ${as}, so this tab started nothing. Sign it out on the Machines page, then sign it in again as ${who}.` } }
  }
  // Phase 5 round 3 (R3-1): one rule for Adopt, here, in Adopt itself and on
  // every renderer surface: only while EVERY folder there with another
  // install's mark is for one of this computer's accounts
  // (mayBeEarlierInstall). One for an account it does not hold shows another
  // computer's app uses that login, so this one is taken as that computer's.
  if (accounts.elsewhere?.includes(profileId) && accounts.mayBeEarlierInstall === true) {
    return { refused: { ...base, state: 'not-signed-in', adoptable: true, text: `${whoseFolder} on ${name} carries another install's mark, so this tab started nothing. It may be this computer's own from an earlier install of the app: if so, choose Adopt on the machine in the account's Machines row on the Accounts page; if it is the app's on another computer, start this tab on an account signed in there.` } }
  }
  if (accounts.elsewhere?.includes(profileId)) {
    return { refused: { ...base, state: 'not-signed-in', text: `${whoseFolder} on ${name} is used by the app on another computer, so this tab started nothing. Start this tab on an account signed in there, or sign ${who} in there from that computer.` } }
  }
  return { refused: { ...base, state: 'not-signed-in', text: `${Who} is not signed in on ${name}, so this tab started nothing. Sign it in on that machine from the Machines page, or start this tab on an account that is signed in there.` } }
}

/** The read a start on an added account asks beside its package's own: the user's settings file, where the accounts of
 *  that program take the user's settings (RemoteAccounts.settings); null otherwise. */
export function userSettingsReadOf(via: Pick<RemoteAccounts, 'settings' | 'links'> | undefined): RemoteHostRead | null {
  return via?.settings ? { from: 'home', path: `${via.links.home}/${via.settings.file}` } : null
}

/** The read such a start asks too where the account's file is the program's own (a part that is not `whole`): that
 *  account's settings file there, composed with the user's (accountSettingsMergeOf); null otherwise. */
export function accountSettingsReadOf(via: Pick<RemoteAccounts, 'settings'> | undefined, m: Pick<RemoteMachineRecord, 'home' | 'flavour'>, configDir: string): RemoteHostRead | null {
  const part = via?.settings
  if (!part || part.whole) return null
  const folder = underHostHome(m.home, configDir, hostFlavour(m) === 'windows')
  return folder === null ? null : { from: 'home', path: `${folder}/${part.file}` }
}

/** For a program's own account file: the user's file and the account's as a start read them there, composed by this
 *  computer's own rule (account-settings.ts) with the account's switches (`leftOut`). `held`: what the account's file
 *  must still be when the new one goes over it (`account`'s value): the SHA-256 of the bytes read, never of their
 *  decoded text, or `-` for none. Null: no such part, or a read not made. */
export function accountSettingsMergeOf(via: Pick<RemoteAccounts, 'settings' | 'links'>, m: Pick<RemoteMachineRecord, 'home' | 'flavour'>, profileId: string, reads: readonly RemoteHostFile[], leftOut: readonly string[]): { merge: SettingsMerge; held: string } | null {
  const part = via.settings
  const found = (want: RemoteHostRead | null): RemoteHostFile | undefined => reads.find((r) => r.from === want?.from && r.path === want.path)
  const user = found(userSettingsReadOf(via))
  const account = found(accountSettingsReadOf(via, m, accountFolder(m, profileId)))
  if (!part || !user || !account) return null
  const asRead = (f: RemoteHostFile): SettingsFileRead =>
    f.skipped === undefined ? { bytes: f.bytes ?? null } : f.skipped === 'size' ? { tooLarge: HOST_READ_MAX } : { failed: f.skipped }
  const merge = mergeAccountSettings(part, (file) => asRead(file === 'user' ? user : account), leftOut)
  return { merge, held: account.bytes ? createHash('sha256').update(account.bytes).digest('hex') : '-' }
}

/** What an added account's settings file is to hold on a machine, from a start's host reads: the part's composition of
 *  the user's own file, where the account's file is the app's copy (`whole`); null: none. */
export function accountSettingsText(via: Pick<RemoteAccounts, 'settings' | 'links'>, reads: readonly RemoteHostFile[]): string | null {
  const want = userSettingsReadOf(via)
  if (!want || !via.settings?.whole) return null
  const content = reads.find((r) => r.from === want.from && r.path === want.path)?.content ?? null
  try {
    return via.settings.compose(content, null).text
  } catch {
    // Fixed words only: a parser's message can hold text of the file.
    throw new Error('your own settings could not be read, so no copy was made')
  }
}

/** The settings copy as `account` takes it: `keep`, `0` (none) or its size,
 *  and its bytes. Throws for a copy larger than a host read can be. */
export function settingsInput(settings: string | null | 'keep'): { value: string; stdin?: Buffer } {
  if (settings === 'keep') return { value: 'keep' }
  if (settings === null || settings === '') return { value: '0' }
  const bytes = Buffer.from(settings, 'utf8')
  if (bytes.length > HOST_READ_MAX * 2) throw new Error('the account\'s settings copy is larger than the app sends')
  return { value: String(bytes.length), stdin: bytes }
}

/** #862: the account folders (machine and account) this run of the app has said are given to the CLI by their own name. */
const ownNameSaid = new Set<string>()

/** #862: the folder did not take its second name, so the CLI is given it by its own: said once for each folder.
 *  `said`: the script's word for it (`taken`, `failed`), or none. */
function sayOwnName(ctx: HostAccountsContext, m: RemoteMachineRecord, profileId: string, said: string | undefined): void {
  const key = `${m.did}/${profileId}`
  if (ownNameSaid.has(key)) return
  ownNameSaid.add(key)
  const why = said === 'taken' ? 'something else stands under the second name the app would give it there, and nothing of that was changed' : 'the second name the app would give it there could not be made'
  ctx.log(`[remote-helper] ${profileId}: the CLI is given its folder on machine ${m.did.slice(0, 8)} by the folder's own name: ${why}`)
}

/**
 * Section 3.1.3: the account's folder on machine `m`, made (`make`, at its
 * sign-in) or brought up to date (`refresh`, at a launch on it: it makes
 * nothing, and a folder that is not there answers `gone`): its links into
 * the CLI's own folder (the provider's links) and its settings copy. #862:
 * `plainName`, the folder did not take the second name asked for, so a start
 * gives its CLI the folder by its own. Never throws.
 */
export async function prepareAccountFolder(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts, profileId: string, mode: 'make' | 'refresh' | 'adopt', settings: string | null | 'keep', held?: string, tokenSignsIn = false): Promise<{ ok: true; own: string[]; adopted?: 'old' | 'elsewhere'; settingsChanged?: true; plainName?: true } | { ok: false; why: string; gone?: true; refused?: string; reach?: ReachState; missed?: SignInMissed }> {
  try {
    // The account's settings file is the app's copy where the program's part says so (`whole`, ADR-068): written or
    // removed whatever it holds. Any other is the program's own: written only with text composed from it, over the file
    // it was read as (`held`), so a null there does nothing.
    const whole = via.settings?.whole === true
    const { value, stdin } = settingsInput(whole ? settings : typeof settings === 'string' && held !== undefined ? settings : 'keep')
    const name = via.settings?.file ?? KEPT_SETTINGS_NAME
    const nonce = newNonce()
    const values = [nonce, m.did, ctx.installId, profileId, mode, via.links.home, via.links.folders.join(','), via.links.files.join(','), name, value, !whole && value !== 'keep' ? held! : 'any']
    // 2.1.3-beta.30 (lane L8 part 2, step L8.1): on a Windows machine the
    // settings copy's bytes are the loaded script's last value (base64url,
    // `-` for none), since its standard input is its own text.
    const windows = hostFlavour(m) === 'windows'
    if (windows) values.push(stdin && stdin.length > 0 ? windowsInputValue(stdin) : '-')
    // #862: the sh table's last value, the folder's second name there (`-`: none).
    const link = windows ? null : accountConfigLink(via, m)
    if (!windows) values.push(link ?? '-')
    // 2.1.3-beta.44: a folder a setup token signs in has had no first run (the table's last value, sh and Windows alike).
    values.push(tokenSignsIn ? via.firstRun ?? '-' : '-')
    const r = await runScript(ctx.runner, targetOf(m), 'account', values, windows ? { ...windowsLoaded(m, 'account', values), host: scriptHostOf(m) } : { ...(stdin ? { stdin } : {}), host: scriptHostOf(m) })
    if (r.notStarted) ctx.log(notStartedLogLine(m.host, r.stderr))
    const failed = sshFailure(r)
    // 2.1.3-beta.42 (REACH41 PR 3, review round): how far ssh got, so a start that did not reach its machine here waits for it (never set for an answer of the machine's own).
    if (failed) return { ok: false, why: `${m.host} could not be reached: ${failed}`, ...(reachOf(r) !== null ? { reach: reachOf(r)! } : {}), ...(r.signInMissed ? { missed: r.signInMissed } : {}) }
    const result = readScriptResult(r.stdout, nonce)
    if (!result) return { ok: false, why: `${m.host} did not answer the session helper's write of the account's folder` }
    if (!result.ok) return { ok: false, why: `the account's folder on ${m.host} was not ${mode === 'make' ? 'made' : mode === 'adopt' ? 'adopted' : 'brought up to date'}: ${refusalText(result.refused)}`, ...(result.refused ? { refused: result.refused } : {}) }
    if (result.values.get('gone') === 'yes') return { ok: false, why: `the account's folder on ${m.host} is not there any more`, gone: true }
    // `own <name>`: a real folder or file where a link goes, left as it is.
    // On a Windows machine each shared file is a copy (scripts-windows.ts
    // `account`), so a file named here is one the account changed.
    const own = r.stdout.split(/\r?\n/).filter((l) => l.startsWith(`AICC-RESULT ${nonce} own `)).map((l) => l.slice(`AICC-RESULT ${nonce} own `.length))
    for (const n of own) ctx.log(`[remote-helper] ${profileId}: its folder on ${m.host} keeps its own ${stripSpoofableText(n, 128)}, not ${windows && via.links.files.includes(n) ? 'a copy of the one in' : 'a link to'} ~/${via.links.home}`)
    // Round 2 (R1): its marker rewritten as this install's: one of the builds before the install id was in it, or (Adopt) another install's.
    const adopted = result.values.get('adopted')
    // The settings file there is not the one it was composed from, so nothing was written.
    const changed = result.values.get('settings') === 'changed' ? { settingsChanged: true as const } : {}
    // #862: a start gives its CLI the second name only when the script says the folder has it. An adopt starts nothing.
    const linked = result.values.get('config-link')
    const plain = link !== null && mode !== 'adopt' && linked !== 'ok' ? { plainName: true as const } : {}
    if (plain.plainName) sayOwnName(ctx, m, profileId, linked)
    if (adopted === 'old' || adopted === 'elsewhere') {
      ctx.log(`[remote-helper] ${profileId}: its folder on ${m.host} is marked as this install's now (it had ${adopted === 'old' ? 'the marker of an earlier build' : "another install's marker"})`)
      return { ok: true, own, adopted, ...changed, ...plain }
    }
    return { ok: true, own, ...changed, ...plain }
  } catch (err) {
    return { ok: false, why: (err as Error).message }
  }
}

/** The settings file name `account` takes for a provider with no settings
 *  part (RemoteAccounts.settings absent, 2.1.3-beta.25 phase 4): its
 *  file is always `keep`, so nothing of that name is read or written. */
const KEPT_SETTINGS_NAME = 'settings.json'

/** What one sign-out on a machine did: `logout`, the CLI's sign-out's exit
 *  status (null when it printed none); `removed`, the account's folder went;
 *  `gone`, there was no folder to sign out. */
export type SignOutRun = { ok: true; logout: number | null; removed: boolean; gone: boolean } | { ok: false; why: string }

/** One account folder's sign-out in a `signout` exec. */
export interface FolderSignOut { profileId: string; logout: number | null; removed: boolean }

/** An exit status as the script prints it, or null. */
const exitOf = (v: string | undefined): number | null => (v !== undefined && /^[0-9]{1,3}$/.test(v) ? Number(v) : null)

/** Each folder's `out <id> <exit>` and `removed <id>` lines, in order. */
export function folderSignOuts(stdout: string, nonce: string): FolderSignOut[] {
  const out: FolderSignOut[] = []
  for (const line of markedLines(stdout, 'AICC-RESULT', nonce)) {
    const [key, id, exit, more] = line.split(' ')
    if (more !== undefined || !ACCOUNT_PROFILE_RE.test(id ?? '')) continue
    if (key === 'out' && !out.some((o) => o.profileId === id)) out.push({ profileId: id, logout: exitOf(exit), removed: false })
    if (key === 'removed' && exit === undefined) {
      const o = out.find((x) => x.profileId === id)
      if (o) o.removed = true
    }
  }
  return out
}

/** How long one sign-out exec may take: the CLI's own sign-out has 60 s
 *  there (`timeout`), and the exec a little more. */
export const SIGN_OUT_EXEC_MS = 90_000
/** How long Remove's sign-out exec may take (2.1.3-beta.20 fix round,
 *  NIT-10): one sign-out after another for each of this computer's folders
 *  there. The Remove door waits longer than this, its list exec and its
 *  removal together (ipc/remote-machines-handlers.ts REMOTE_REMOVE_TIMEOUT_MS). */
export const REMOVE_SIGN_OUT_EXEC_MS = 600_000

/** The words a `list` exec names each folder it left with: this install's
 *  that the list did not name (`left`), and another computer's
 *  (`elsewhere`). */
export function leftFolders(stdout: string, nonce: string, key: 'left' | 'old' | 'elsewhere'): string[] {
  const out: string[] = []
  for (const line of markedLines(stdout, 'AICC-RESULT', nonce)) {
    const [k, id, more] = line.split(' ')
    if (k === key && more === undefined && ACCOUNT_PROFILE_RE.test(id ?? '') && !out.includes(id)) out.push(id)
  }
  return out
}

type SignOutExec = { ok: true; values: Map<string, string>; folders: FolderSignOut[]; left: string[]; old: string[]; elsewhere: string[] } | { ok: false; why: string; folders: FolderSignOut[] }

/** One `signout` exec: the folders it signed out (and removed), and the
 *  ones it left; or why it stopped, with those it did before. */
async function runSignOut(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts, kind: 'folder' | 'own' | 'list', profileIds: string): Promise<SignOutExec> {
  try {
    const nonce = newNonce()
    const values = [nonce, m.did, ctx.installId, kind, profileIds, via.configVar, via.signOut.program, via.signOut.args.join(',')]
    const r = await runScript(ctx.runner, targetOf(m), 'signout', values, { ...windowsLoaded(m, 'signout', values), timeoutMs: kind === 'list' ? REMOVE_SIGN_OUT_EXEC_MS : SIGN_OUT_EXEC_MS, host: scriptHostOf(m) })
    if (r.notStarted) ctx.log(notStartedLogLine(m.host, r.stderr))
    const failed = sshFailure(r)
    if (failed) return { ok: false, why: `${m.host} could not be reached: ${failed}`, folders: [] }
    const folders = folderSignOuts(r.stdout, nonce)
    const result = readScriptResult(r.stdout, nonce)
    if (!result) return { ok: false, why: `${m.host} did not say whether it signed out`, folders }
    if (!result.ok) return { ok: false, why: `${m.host} stopped the sign-out: ${refusalText(result.refused)}`, folders }
    return { ok: true, values: result.values, folders, left: leftFolders(r.stdout, nonce, 'left'), old: leftFolders(r.stdout, nonce, 'old'), elsewhere: leftFolders(r.stdout, nonce, 'elsewhere') }
  } catch (err) {
    return { ok: false, why: (err as Error).message, folders: [] }
  }
}

/**
 * Section 3.1.8: the CLI's own sign-out on machine `m`, in the account's
 * folder (`{ profileId }`: then that folder goes, and only it) or of the
 * machine's own sign-in (`own`: only after the user confirmed it, Q5; its
 * folder stays). Never throws.
 */
export async function signOutOnMachine(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts, which: { profileId: string } | 'own'): Promise<SignOutRun> {
  if (which !== 'own' && !ACCOUNT_PROFILE_RE.test(which.profileId)) return { ok: false, why: 'that is not an account id the app makes' }
  const run = await runSignOut(ctx, m, via, which === 'own' ? 'own' : 'folder', which === 'own' ? '-' : which.profileId)
  if (!run.ok) return { ok: false, why: run.why }
  if (which === 'own') return { ok: true, logout: exitOf(run.values.get('logout')), removed: false, gone: false }
  if (run.values.get('gone') === 'yes') return { ok: true, logout: null, removed: false, gone: true }
  const f = run.folders.find((x) => x.profileId === which.profileId)
  return { ok: true, logout: f?.logout ?? null, removed: f?.removed ?? false, gone: false }
}

/** What Remove's sign-out did: each folder it signed out; the folders it
 *  left (this install's it was not given, and another computer's); and
 *  `deviceGone`, the device folder was not there, so nothing was signed out
 *  and Remove goes on as before (2.1.3-beta.20 fix round, MAJOR-2). */
export type RemoveSignOut =
  | { ok: true; deviceGone: boolean; folders: FolderSignOut[]; left: string[]; old: string[]; elsewhere: string[] }
  | { ok: false; why: string; folders: FolderSignOut[] }

/** Most profile ids one `list` exec names (ACCOUNT_IDS_RE). */
const MAX_LIST_IDS = 64

/**
 * Section 3.1.8, Remove (2.1.3-beta.20 fix round, MAJOR-1): the account
 * folders on machine `m` that `profileIds` names (this computer's accounts,
 * and its folders of accounts it no longer holds), each only when its
 * folder holds this install's marker, signed out and removed in one exec,
 * with no read first (a machine whose helper is not this build's is removed
 * too). A folder another computer's app made there is never touched, and is
 * named in the answer. Never throws.
 */
export async function signOutListOnMachine(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts, profileIds: readonly string[]): Promise<RemoveSignOut> {
  // 2.1.3-beta.25 phase 4: only this provider's folders, by its own CLI's
  // sign-out; the folders it leaves are named by each provider for its own.
  const mine = (id: string): boolean => ownsFolder(via, id)
  const ids = [...new Set(profileIds.filter((id) => ACCOUNT_PROFILE_RE.test(id) && mine(id)))].slice(0, MAX_LIST_IDS)
  const run = await runSignOut(ctx, m, via, 'list', ids.length > 0 ? ids.join(',') : '-')
  if (!run.ok) return { ok: false, why: run.why, folders: run.folders }
  return { ok: true, deviceGone: run.values.get('device') === 'gone', folders: run.folders, left: run.left.filter(mine), old: run.old.filter(mine), elsewhere: run.elsewhere.filter(mine) }
}

/** The states a launch may start on. */
export const launchable = (s: HostSignInState): boolean => s === 'signed-in-here' || s === 'machine-own'

/**
 * Round 2 (R1): Adopt, the user's own choice in an account's Machines row on
 * the Accounts page. Each of `profileIds` that the machine's last read named
 * `elsewhere` and that is one of this computer's accounts gets this install's
 * marker on its folder (`account adopt`, one exec each); nothing is signed in,
 * out or removed. Any other id is refused before anything runs. The machine is
 * read again after it. Never throws. `aliases`: as accountNamer takes them (F2-1).
 */
export async function adoptAccountFolders(ctx: HostAccountsContext, m: RemoteMachineRecord, via: RemoteAccounts, profileIds: readonly string[], aliases?: Readonly<Record<string, string>>): Promise<HostAdoptResult> {
  let profiles: readonly HostProfile[]
  try { profiles = await via.profiles() } catch { return { ok: false, message: "This computer's accounts could not be read, so nothing was adopted.", adopted: [] } }
  const held = new Set(profiles.filter((p) => ACCOUNT_PROFILE_RE.test(p.id)).map((p) => p.id))
  const last = machineAccounts(m.did, profiles, via.provider)
  const elsewhere = new Set(last.elsewhere ?? [])
  const ids = [...new Set(profileIds)]
  const not = ids.filter((id) => !ACCOUNT_PROFILE_RE.test(id) || !held.has(id) || !elsewhere.has(id))
  if (ids.length === 0 || not.length > 0) return { ok: false, message: "Nothing was adopted: only a folder the machine's last read names as another install's, for one of this computer's accounts, can be adopted.", adopted: [] }
  // Phase 5 round 3 (R3-1): the one rule (accountBinding): not while a folder
  // there with another install's mark is for an account this computer does not hold.
  if (last.mayBeEarlierInstall !== true) return { ok: false, message: "Nothing was adopted: not every folder there with another install's mark is for one of this computer's accounts, so they are taken as the app's on another computer.", adopted: [] }
  const adopted: string[] = []
  // Final review (F-4): each id not adopted with its reason, for the
  // renderer's dialog, which names the accounts by its own rule.
  const notAdopted: Array<{ profileId: string; why: string }> = []
  for (const id of ids) {
    const r = await prepareAccountFolder(ctx, m, via, id, 'adopt', 'keep')
    if (r.ok) adopted.push(id)
    else notAdopted.push({ profileId: id, why: r.why })
  }
  await readMachineAccounts(ctx, m, via)
  const nameOf = accountNamer(profiles, aliases)
  const names = adopted.map(nameOf)
  const done = names.length ? `Adopted ${joinNames(names)}: ${names.length === 1 ? 'its folder' : 'their folders'} there ${names.length === 1 ? 'is' : 'are'} this computer's now.` : ''
  const failed = notAdopted.map((x) => `${nameOf(x.profileId)}: ${x.why}`)
  return {
    ok: notAdopted.length === 0,
    message: [done, failed.length ? `Not adopted: ${failed.join('; ')}.` : ''].filter(Boolean).join(' '),
    adopted,
    ...(notAdopted.length ? { notAdopted } : {}),
  }
}
