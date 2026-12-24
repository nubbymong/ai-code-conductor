/**
 * What a line of the app log is about (#849): which tab, which start of it, the
 * config, the machine and the account. Read at the one place a line is made
 * (debug-logger.ts), from the words of the line, from the work it was written
 * in (log-scope.ts) and from the session directory, so no call is rewritten to
 * pass them.
 *
 * A field that is wrong is worse than none: where two tabs, two runs or two
 * machines fit, the field is left out. The log keeps two things of its own for
 * each tab until the tab is closed, which the directory does not: how many
 * starts were asked for, and the facts of the last one. The names of machines
 * and accounts are handed in (setLogNames) and read again only when they are
 * said to have changed (logNamesChanged): never a file for a line.
 *
 * This module reads the session directory and imports nothing else at run time,
 * so the logger can use it without a circle.
 */
import { accountOf, accountWrittenAt, currentRun, endingRuns, pendingStart, session } from './sessions/session-directory'
import type { Run } from './sessions/session-directory'

/** A machine the app knows, as its record says it. */
export interface LogMachine { readonly did: string; readonly name: string; readonly user: string; readonly host: string; readonly port: number }
/** An account by its id: its own name, the name the user gave it, and the address it signs in with. */
export interface LogAccount { readonly id: string; readonly name?: string; readonly alias?: string; readonly address?: string }
export interface LogNames {
  machines(): readonly LogMachine[]
  accounts(): readonly LogAccount[]
}

/** What a start or a run says of itself. A fact not known is absent; account null is the default one; machine is
 *  'local' or a machine's id. */
export interface LogRunFacts {
  readonly config?: string
  readonly machine?: string
  readonly start?: number
  readonly account?: string | null
  /** A start's: when the directory had last written the tab's account as the start was asked. Until it writes it
   *  again, what it holds is an earlier run's, and `account` (what the start was asked with, absent where it named
   *  none) stands. */
  readonly asOf?: number
}

/** The work a line is written in, as it names it: a tab, and for a start or a run's end the facts of that one. */
export interface LineScope { readonly tab: string; readonly run?: LogRunFacts }

/** What a start was asked with. `remote` is the address of a start on another machine, looked up to its id. */
export interface StartAsked {
  readonly config?: string
  readonly machine?: string
  readonly remote?: { readonly user?: string; readonly host: string; readonly port?: number }
  readonly account?: string | null
}

const kept = new Map<string, { starts: number; last?: LogRunFacts; account?: string | null }>()
/** Of a run: the facts of the start it came from, and the account noted on it once the tab moves on. */
let ofRun = new WeakMap<Run, { asked?: LogRunFacts; account?: string | null }>()
/** Open tabs by the first eight characters of their ids. */
const sharing = new Map<string, Set<string>>()

let names: LogNames | null = null
let table: Table | null = null

/** index.ts hands in where the names come from. */
export function setLogNames(from: LogNames | null): void {
  names = from
  table = null
}

/** A list of accounts or machines changed: the names are read again at their next use. */
export function logNamesChanged(): void {
  table = null
}

/** A test's clean state. */
export function forgetLogFacts(): void {
  kept.clear()
  sharing.clear()
  ofRun = new WeakMap()
  names = null
  table = null
}

/** Whether the last start of `tab` is on another account than the one asked about here before (the app log's account
 *  switch, log-marks.ts): the account that start's lines name, null being the default one. A start with none known
 *  says nothing. What is kept is
 *  this tab's, with its starts, and goes at its close. */
export function startedOnOtherAccount(tab: string): boolean {
  const of = kept.get(tab)
  const account = of && accountSince(tab, of.last)
  if (!of || account === undefined) return false
  const was = of.account
  of.account = account
  return was !== undefined && was !== account
}

const TAB_SHAPE = /^[0-9a-f]{24}$/

/** A start of `tab` was asked for: its number, counted from 1 since the app started, and its facts. */
export function noteStart(tab: string, asked: StartAsked): LogRunFacts {
  let of = kept.get(tab)
  if (!of) {
    kept.set(tab, of = { starts: 0 })
    const head = tab.slice(0, 8)
    sharing.set(head, (sharing.get(head) ?? new Set()).add(tab))
  }
  const machine = asked.remote ? machineAt(asked.remote) : asked.machine
  return of.last = { config: asked.config, machine, account: asked.account, start: ++of.starts, asOf: accountWrittenAt(tab) }
}

/** The number of the last start asked for of a tab the log still keeps. */
export function lastStartOf(tab: string): number | undefined {
  return kept.get(tab)?.starts
}

/** The account of a start, or of the run that came from it: the directory's, once written since the start was
 *  asked, and until then what the start was asked with. */
function accountSince(tab: string, asked: LogRunFacts | undefined): string | null | undefined {
  return asked?.asOf !== undefined && accountWrittenAt(tab) <= asked.asOf ? asked.account : accountOf(tab)?.id
}

/** A start's facts as they stand now. Those of a run's end, and of a start a newer one took over from, are fixed. */
function asNow(tab: string, facts: LogRunFacts): LogRunFacts {
  return facts.asOf === undefined || facts.start !== kept.get(tab)?.starts ? facts : { ...facts, account: accountSince(tab, facts) }
}

/** Note on each run of `tab` the account it is on now, before a new start or the tab's close can change it. */
export function noteRunsAccount(tab: string): void {
  const note = (run: Run, again: boolean): void => {
    const of = ofRun.get(run)
    if (!again && of?.account !== undefined) return
    const account = accountSince(tab, of?.asked)
    if (account !== undefined) ofRun.set(run, { ...of, account })
  }
  const run = currentRun(tab)
  if (run) note(run, true)
  for (const ending of endingRuns(tab)) note(ending, false)
}

/** Which start a run came from: that start's facts. */
export function noteRunStart(run: Run, asked: LogRunFacts): void {
  ofRun.set(run, { ...ofRun.get(run), asked })
}

/** The start a run came from, where it was told. */
export function startOfRun(run: Run): number | undefined {
  return ofRun.get(run)?.asked?.start
}

/** The tab is closed: nothing more is kept of it. A run of it still ending keeps its own facts. */
export function noteTabClosed(tab: string): void {
  kept.delete(tab)
  const head = tab.slice(0, 8)
  const same = sharing.get(head)
  if (same?.delete(tab) && same.size === 0) sharing.delete(head)
}

function factsOfRun(tab: string, run: Run): LogRunFacts {
  const of = ofRun.get(run)
  const current = currentRun(tab)
  // A run with no account noted is on the tab's, unless another run or start of the tab may have changed it.
  const account = of?.account !== undefined ? of.account
    : current === run || (!current && !pendingStart(tab)) ? accountSince(tab, of?.asked) : undefined
  return { config: run.launch?.configLabel, machine: run.launch?.machine ?? undefined, start: of?.asked?.start, account }
}

/** The facts of one run, for the work that ends it. */
export function factsForEnd(tab: string, run: Run): LogRunFacts {
  const facts = factsOfRun(tab, run)
  const of = kept.get(tab)
  // The end of the tab's newest start is what its later lines are about.
  if (of && facts.start !== undefined && facts.start === of.starts) of.last = facts
  return facts
}

/** What a line of `tab` is about when no work says which run: the runs and the waiting start it can be about. */
function stateFacts(tab: string): LogRunFacts | undefined {
  const run = currentRun(tab)
  const found = [...(run ? [run] : []), ...endingRuns(tab)].map((r) => factsOfRun(tab, r))
  const noted = kept.get(tab)?.last
  const last = noted && asNow(tab, noted)
  if (pendingStart(tab) && last && !found.some((f) => f.start === last.start)) found.push(last)
  if (found.length === 0) return last
  if (found.length === 1) return found[0]
  const same = <K extends 'config' | 'machine' | 'account'>(key: K): LogRunFacts[K] | undefined =>
    (found.every((f) => f[key] === found[0][key]) ? found[0][key] : undefined)
  return { config: same('config'), machine: same('machine'), account: same('account') }
}

interface Machine extends LogMachine { readonly key: string; readonly exact: RegExp | null; readonly any: RegExp; readonly signedIn: RegExp }
interface Table {
  readonly byDid: Map<string, Machine>
  /** A short id two machines share maps to null. */
  readonly byShort: Map<string, Machine | null>
  readonly byHost: Map<string, Machine[]>
  readonly accounts: Map<string, LogAccount>
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** This computer's own names say nothing about which machine. */
const OWN_HOST = /^(?:localhost|127\.0\.0\.1|::1)$/
const AFTER = String.raw`(?![\p{L}\p{N}-]|\.[\p{L}\p{N}])`
const END = String.raw`(?::\d{1,5})?${AFTER}`
/** A sign-in the cleaner left out of a web address (log-clean.ts): what stands after it is a host. */
const SIGNED_IN = String.raw`(?<=\[REDACTED\]@)`

function machineOf(m: LogMachine): Machine {
  const key = m.host.replace(/^\[|\]$/g, '').toLowerCase()
  const host = String.raw`\[?${escape(key)}\]?`
  return {
    ...m,
    key,
    exact: m.user ? new RegExp(String.raw`(?<![\p{L}\p{N}])${escape(m.user)}(?:@|%40)${host}(?::(\d{1,5}))?${AFTER}`, 'giu') : null,
    any: new RegExp(String.raw`(?:${SIGNED_IN}|(?<![\p{L}\p{N}._%+@-])(?:[\p{L}\p{M}\p{N}._%+-]{1,256}(?:@|%40))?)${host}${END}`, 'giu'),
    signedIn: new RegExp(`${SIGNED_IN}${host}${END}`, 'giu'),
  }
}

function tables(): Table {
  if (table) return table
  const made: Table = { byDid: new Map(), byShort: new Map(), byHost: new Map(), accounts: new Map() }
  // Set before the lists are read: a line written while they are read uses what is there.
  table = made
  // A list that cannot be read leaves its names out.
  let machines: readonly LogMachine[] = []
  let accounts: readonly LogAccount[] = []
  try { machines = names?.machines() ?? [] } catch { /* no machine is named */ }
  try { accounts = names?.accounts() ?? [] } catch { /* no account is named */ }
  for (const record of [...machines].sort((a, b) => b.host.length - a.host.length)) {
    const m = machineOf(record)
    if (!m.key) continue
    made.byDid.set(m.did, m)
    const short = m.did.slice(0, 8)
    made.byShort.set(short, made.byShort.has(short) ? null : m)
    made.byHost.set(m.key, [...(made.byHost.get(m.key) ?? []), m])
  }
  for (const a of accounts) if (!made.accounts.has(a.id)) made.accounts.set(a.id, a)
  return made
}

function machineAt(at: NonNullable<StartAsked['remote']>): string | undefined {
  const host = at.host.replace(/^\[|\]$/g, '').toLowerCase()
  const found = (tables().byHost.get(host) ?? [])
    .filter((m) => (!at.user || m.user === at.user) && (!at.port || m.port === at.port))
  return found.length === 1 ? found[0].did : undefined
}

/** The names a line may show: what the cleaner would leave as it is holds no address. */
const fit = (value: string | undefined, clean: (text: string) => string): string | undefined => {
  const text = value?.trim()
  return text && clean(text) === text ? text : undefined
}

function machineName(did: string, clean: (text: string) => string): string {
  return fit(tables().byDid.get(did)?.name, clean) ?? `machine-${did.slice(0, 8)}`
}

function accountName(id: string, clean: (text: string) => string): string {
  const account = tables().accounts.get(id)
  return fit(account?.name, clean) ?? fit(account?.alias, clean) ?? `account-${id.slice(-4)}`
}

/** The lines of the link to other machines, where a machine's host is named alone even when it has no dot. */
const LINK_TAGS = new Set(['remote-helper', 'ssh'])

interface Named {
  readonly machines: Set<string>
  /** A machine is meant and which one cannot be told. */
  unsure: boolean
}

/** `text` with every address of a known machine taken out, and which machines those were. */
function withoutAddresses(text: string, link: boolean, clean: (text: string) => string, named: Named): string {
  const marks: string[] = []
  const mark = (did: string): string => `\u0000${marks.push(did) - 1}\u0000`
  const lower = text.toLowerCase()
  let out = text
  const t = tables()
  // A sign-in name and its host first: a name with a space is read whole.
  for (const m of t.byDid.values()) {
    if (m.exact && lower.includes(m.key)) out = out.replace(m.exact, (_all, port: string | undefined) => {
      // Of machines that differ by their port alone, the one whose port the text says; none where it says none.
      const same = t.byHost.get(m.key)!.filter((o) => o.user.toLowerCase() === m.user.toLowerCase())
      const meant = same.length === 1 ? same : same.filter((o) => String(o.port) === port)
      if (meant.length !== 1) { named.unsure = true; return mark('') }
      named.machines.add(meant[0].did)
      return mark(meant[0].did)
    })
  }
  for (const [host, at] of t.byHost) {
    if (OWN_HOST.test(host) || !lower.includes(host)) continue
    // A host written alone counts where it has a dot or the line is the link's; after a sign-in, always.
    out = out.replace(link || /[.:]/.test(host) ? at[0].any : at[0].signedIn, () => {
      if (at.length > 1) { named.unsure = true; return mark('') }
      named.machines.add(at[0].did)
      return mark(at[0].did)
    })
  }
  if (!marks.length) return out
  // One machine: "this machine", and the field says which. More: each by its name.
  return out.replace(/\u0000(\d+)\u0000/g, (_all, i: string) => {
    const did = marks[Number(i)]
    return !did || (named.machines.size === 1 && !named.unsure) ? 'this machine' : machineName(did, clean)
  })
}

const WORD = /[A-Za-z0-9_-]{8,200}/g

export interface AboutLine {
  /** The line's text, a known machine's address taken out of it. */
  readonly text: string
  /** The fields, or ''. */
  readonly fields: string
  /** The same taking-out for a text that goes under the line (a stack). */
  rename(under: string): string
}

/** A value as a field writes it: one line, no double quote, at most 60 characters, quoted when it holds a space. */
function written(value: string): string {
  const text = value.replace(/[\r\n\t]+/g, ' ').replace(/"/g, "'").trim().slice(0, 60).replace(/[\ud800-\udbff]$/, '')
  return /\s/.test(text) ? `"${text}"` : text
}

/** What the line `said` is about: `said` is its text with the secrets already out of it (log-clean.ts). `clean`
 *  is the cleaner every field goes through. */
export function lineFacts(said: string, how: { tag?: string; scope?: LineScope; clean: (text: string) => string }): AboutLine {
  const { tag, scope, clean } = how
  const t = tables()
  const tabs = new Set<string>()
  const accounts = new Set<string>()
  const named: Named = { machines: new Set(), unsure: false }
  for (const word of said.match(WORD) ?? []) {
    if (kept.has(word) || session(word) !== undefined) tabs.add(word)
    if (t.accounts.has(word)) accounts.add(word)
    // This computer's own helper, as its report lines name it (helper-health.ts).
    if (tag === 'helper-health' && word === 'this-computer') named.machines.add('local')
    if (word.length === 32 && t.byDid.has(word)) named.machines.add(word)
    const short = word.length === 8 ? t.byShort.get(word) : undefined
    if (short) named.machines.add(short.did)
    else if (short === null) named.unsure = true
  }
  for (const a of t.accounts.values()) if (a.address && said.includes(a.address)) accounts.add(a.id)

  const link = tag !== undefined && LINK_TAGS.has(tag)
  const text = withoutAddresses(said, link, clean, named)
  const rename = (under: string): string => withoutAddresses(under, link, clean, { machines: new Set(named.machines), unsure: named.unsure })

  const tab = tabs.size === 1 ? [...tabs][0] : tabs.size === 0 ? scope?.tab : undefined
  const run = tab === undefined ? undefined : scope?.tab === tab && scope.run ? asNow(tab, scope.run) : stateFacts(tab)
  // The machine the line names, else the tab's; none where it cannot be told.
  const machine = named.unsure || named.machines.size > 1 ? undefined : named.machines.size === 1 ? [...named.machines][0] : run?.machine
  const account = run?.account !== undefined ? run.account : tab === undefined && tabs.size === 0 && accounts.size === 1 ? [...accounts][0] : undefined

  const fields: string[] = []
  const field = (key: string, value: string | undefined): void => {
    const shown = value === undefined ? '' : written(value)
    if (shown) fields.push(`${key}=${shown}`)
  }
  field('machine', machine === undefined ? undefined : machine === 'local' ? 'this-computer' : machineName(machine, clean))
  field('config', run?.config === undefined ? undefined : clean(run.config))
  field('start', run?.start === undefined ? undefined : String(run.start))
  if (tab !== undefined) {
    const same = sharing.get(tab.slice(0, 8))
    const alone = !same || [...same].every((other) => other === tab)
    field('session', TAB_SHAPE.test(tab) && alone ? tab.slice(0, 8) : tab)
  }
  field('account', account === undefined ? undefined : account === null ? 'default' : accountName(account, clean))
  return { text, fields: fields.join(' '), rename }
}
