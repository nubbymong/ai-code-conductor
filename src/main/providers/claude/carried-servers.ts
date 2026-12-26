// What goes along when a tab's account changes: the MCP servers Claude Code keeps
// in an account's settings file (`.claude.json`), the account's own (top level)
// and those it files under the folder the session starts in (`projects`), with
// the folder's approvals of its own server file, which it keeps in the same
// entry.
//
// ONE RULE, for both places: what the new account does not have by name is added,
// with its entry as it is; what it has is never changed; another folder's entry
// is left alone. The app's own entries are not carried. It runs before the
// program starts on the new account, so the program reads them.
//
// An entry can hold a secret. It goes from one account's file to the other's on
// the same machine and nowhere else: the answer and the log say counts and
// names, and no error's text is kept, which can quote the file it read.
import { readProfileSettingsText, writeProfileSettingsText } from '../../account-profiles'
import { projectEntryFoldersSync } from '../../git-local-settings-root'
import { accountOf } from '../../sessions/session-directory'
import { stripSpoofableText } from '../../../shared/safe-text'
import type { ProviderId } from '../../../shared/providers'

/** The server entries the app itself wrote in an earlier release. */
const APP_SERVERS: ReadonlySet<string> = new Set(['conductor', 'conductor-vision'])
/** A folder's approvals of its own server file: the two lists of names, and the one switch. */
const APPROVAL_LISTS = ['enabledMcpjsonServers', 'disabledMcpjsonServers'] as const
const APPROVE_ALL = 'enableAllProjectMcpServers'
/** The most names one log line holds. */
const NAMES_SAID = 20

/** `kept`: the names both accounts have with different entries, where the new account's own stays. */
export type ServerCarry =
  | { done: 'carried'; added: string[]; kept: string[] }
  | { done: 'nothing'; kept: string[] }
  | { done: 'failed'; why: 'unreadable' | 'changed' | 'unwritable' }

type Json = Record<string, unknown>
const plain = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const has = (o: Json, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)
/** A member of its own, whatever its name (`__proto__` too). */
const put = (o: Json, k: string, v: unknown): void => { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }) }

interface Tally { added: string[]; kept: string[]; changed: boolean }

/** The servers of `from` that `holder` does not have, added to `holder.mcpServers`. */
function addServers(holder: Json, from: unknown, tally: Tally): void {
  const now = holder.mcpServers
  if (!plain(from) || (now !== undefined && !plain(now))) return
  const servers: Json = plain(now) ? now : {}
  let added = false
  for (const name of Object.keys(from)) {
    if (APP_SERVERS.has(name)) continue
    if (has(servers, name)) {
      if (JSON.stringify(servers[name]) !== JSON.stringify(from[name])) tally.kept.push(name)
      continue
    }
    put(servers, name, from[name])
    tally.added.push(name)
    added = true
  }
  if (added) { holder.mcpServers = servers; tally.changed = true }
}

/** The approvals of `from` that `into` says nothing about: a name it has approved or refused stays as it is. */
function addApprovals(into: Json, from: Json, tally: Tally): void {
  if (APPROVAL_LISTS.some((k) => into[k] !== undefined && !Array.isArray(into[k]))) return
  const said = new Set<unknown>(APPROVAL_LISTS.flatMap((k) => (into[k] as unknown[] | undefined) ?? []))
  for (const list of APPROVAL_LISTS) {
    const names = from[list]
    if (!Array.isArray(names)) continue
    const more = names.filter((n) => typeof n === 'string' && !said.has(n))
    if (more.length === 0) continue
    into[list] = [...((into[list] as unknown[] | undefined) ?? []), ...more]
    for (const n of more) said.add(n)
    tally.changed = true
  }
  if (typeof from[APPROVE_ALL] === 'boolean' && into[APPROVE_ALL] === undefined) {
    into[APPROVE_ALL] = from[APPROVE_ALL]
    tally.changed = true
  }
}

/** A folder's name in `projects`, however it is spelled: Claude Code writes forward slashes. */
const folderName = (p: string): string => {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '')
  return process.platform === 'linux' ? s : s.toLowerCase()
}

/** `target` with what `source` holds that it does not, for the folders a session's entry may be filed under. */
function addCarried(target: Json, source: Json, folders: readonly string[]): Tally {
  const tally: Tally = { added: [], kept: [], changed: false }
  addServers(target, source.mcpServers, tally)
  const theirs = source.projects
  if (!plain(theirs)) return tally
  const wanted = new Set(folders.map(folderName))
  for (const key of Object.keys(theirs)) {
    const entry = theirs[key]
    const mine = target.projects === undefined ? {} : target.projects
    if (!wanted.has(folderName(key)) || !plain(entry) || !plain(mine)) continue
    const at = Object.keys(mine).find((k) => folderName(k) === folderName(key)) ?? key
    const now = has(mine, at) ? mine[at] : undefined
    if (now !== undefined && !plain(now)) continue
    const next: Json = plain(now) ? now : {}
    const before = tally.changed
    tally.changed = false
    addServers(next, entry.mcpServers, tally)
    addApprovals(next, entry, tally)
    if (tally.changed) { put(mine, at, next); target.projects = mine }
    tally.changed = tally.changed || before
  }
  return tally
}

/** The object `text` holds, or null when it holds none (a parser's message can quote the file, so it is let go). */
function objectOf(text: string): Json | null {
  try {
    const v = JSON.parse(text) as unknown
    return plain(v) ? v : null
  } catch {
    return null
  }
}

/** A server's name as it is said anywhere: cleaned, and on one line. */
const shownName = (n: string): string => stripSpoofableText(n, 64).replace(/[\r\n\t]/g, ' ')
/** Names as a log line says them, no more than a line's worth. */
const named = (names: readonly string[]): string =>
  `${names.slice(0, NAMES_SAID).join(', ')}${names.length > NAMES_SAID ? ` and ${names.length - NAMES_SAID} more` : ''}`

/**
 * Carries what account `toId` does not have from account `fromId`'s settings
 * file into its own, for a session that starts in `folder`. Never throws: a
 * file that cannot be read, or that changed under it, is left as it is.
 */
export function carryServers(fromId: string, toId: string, folder: string, log: (line: string) => void): ServerCarry {
  const fail = (why: 'unreadable' | 'changed' | 'unwritable'): ServerCarry => {
    log(`[accounts] the MCP servers did not go along with the account change (${why}); nothing was written`)
    return { done: 'failed', why }
  }
  let was: string | null
  let source: Json | null
  let target: Json | null
  try {
    const from = readProfileSettingsText(fromId)
    if (from === null) return { done: 'nothing', kept: [] }
    was = readProfileSettingsText(toId)
    source = objectOf(from)
    target = was === null ? {} : objectOf(was)
  } catch {
    return fail('unreadable')
  }
  if (!source || !target) return fail('unreadable')
  const tally = addCarried(target, source, projectEntryFoldersSync(folder))
  const added = tally.added.map(shownName)
  const kept = tally.kept.map(shownName)
  if (kept.length > 0) log(`[accounts] ${kept.length} MCP server(s) differ between the two accounts, and the new account keeps its own: ${named(kept)}`)
  if (!tally.changed) return { done: 'nothing', kept }
  try {
    if (!writeProfileSettingsText(toId, JSON.stringify(target, null, 2), was)) return fail('changed')
  } catch {
    return fail('unwritable')
  }
  log(added.length > 0
    ? `[accounts] ${added.length} MCP server(s) went with the account change: ${named(added)}`
    : "[accounts] the folder's approvals of its own MCP servers went with the account change")
  return { done: 'carried', added, kept }
}

/**
 * A start of tab `sessionId` by harness `provider` on account `toId`, in
 * `folder`: when the tab last ran on another account of the same harness, what
 * goes along goes now. A tab that has run on no account carries nothing.
 */
export function carryServersAtStart(sessionId: string, provider: ProviderId, toId: string, folder: string, log: (line: string) => void): void {
  const before = accountOf(sessionId)
  if (!before || before.provider !== provider || !before.id || before.id === toId) return
  carryServers(before.id, toId, folder, log)
}
