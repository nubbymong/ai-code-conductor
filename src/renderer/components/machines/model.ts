// The Machines page's model (2.1.3-beta.32, lane L6):
// what each machine's card and bar say, decided from main's answers
// and the app's own lists. Pure: no store, no bridge, so each rule is tested
// on its own (tests/unit/renderer/machines-model.test.ts).
import { IN_THE_MACS_KEYCHAIN } from '../accounts/words'
import type { HostAccountSignIn, HostMachineAccounts } from '../../../shared/host-accounts'
import type { HeldSession, HelperState } from '../../../shared/machines'
import type { MachineToolStamp } from '../../../shared/machine-tools'
import { MACHINE_TOOL_NAMES } from '../../../shared/machine-tools'
import type { ProviderId } from '../../../shared/providers'
import type { RemoteAddMachine, RemoteMachineView } from '../../../shared/remote-machines'
import type { ReachViewMachine } from '../../../shared/reach-view'
import { HELPER_STATE_WORDS, MACHINE_CONTEXT_WORDS, MACHINE_STATE_WORDS, MACHINE_WORDS } from '../../../shared/machine-reason-words'
import { accountMachineState, accountStateIn, type AccountMachineState } from '../../../shared/account-state-words'
import { hostEarlierInstall, hostElsewhere } from '../../utils/hostAccounts'
import type { UsageGridEntry } from '../../utils/accountUsageGrid'
import { weeklyOrder } from '../accounts/cards'
import { MACHINES_PAGE_WORDS } from './words'

/** A dot's tone: a ring is fine, half needs a look, full is out; dashed is
 *  not known (the usage dots' shapes, as the mockup draws them). */
export type DotTone = 'green' | 'amber' | 'red' | 'none'

/** Where another machine stands (the mockup's five states, less This
 *  computer's Ready). `checking` while a Check of it runs. */
export type RemoteState = 'reachable' | 'checking' | 'check' | 'down'

export const REMOTE_STATE_WORDS: Readonly<Record<RemoteState, string>> = Object.freeze({
  reachable: MACHINE_STATE_WORDS.reachable,
  checking: MACHINES_PAGE_WORDS.checking,
  check: MACHINE_STATE_WORDS.needsCheck,
  down: MACHINE_STATE_WORDS.unreachable,
})

export const REMOTE_STATE_TONES: Readonly<Record<RemoteState, DotTone>> = Object.freeze({
  reachable: 'green',
  checking: 'none',
  check: 'amber',
  down: 'red',
})

/**
 * What main's owner of the tries says of a machine it lists (shared/reach-view.ts, stores/reachStore.ts): the machine does not answer
 * now (`reconnecting`, `unreachable`) or a try runs now (`checking`). 2.1.3-beta.42 (REACH41 PR 6, review round): while it lists the
 * machine as out its word decides the page's, over the record's last Check, so a machine that passed a Check before this computer's
 * address changed does not read Reachable beside No answer and Address changed. `needs-check` is the owner's too (PR 7): a machine it
 * stopped at Needs Check (a refused sign-in, a changed host key, this computer's own ssh, a helper that would not run three times) reads
 * Needs Check on the page whatever its record's last Check said, as its tabs and its cards do, and the bar names the owner's reason
 * (shared/machine-reach.ts REACH_FINAL_WORDS), not the record's.
 *
 * `how` says whether the owner holds the machine as out: an out machine always has one (the last try's word); a machine that answers,
 * and an entry held only so that Checking can be seen, have none. The owner says Checking for any machine with a wait on it while a
 * look runs, one that answers included, so a Checking with no `how` is no sign that the machine is out.
 */
export type OwnerReading = Pick<ReachViewMachine, 'state' | 'how'>

/** A machine's state from its record: not reachable at its last Check;
 *  reachable but not checked by this build (another helper file there, a
 *  Check that failed); or reachable and checked. A Check that runs now,
 *  or a try of the owner's that runs now, reads Checking over all of them;
 *  a machine the owner lists as out reads Unreachable. */
export function remoteState(m: Pick<RemoteMachineView, 'reachable' | 'checked'>, checking = false, owner?: OwnerReading): RemoteState {
  if (checking || owner?.state === 'checking') return 'checking'
  if (owner?.state === 'reconnecting' || owner?.state === 'unreachable') return 'down'
  if (owner?.state === 'needs-check') return 'check'
  if (!m.reachable) return 'down'
  if (!m.checked) return 'check'
  return 'reachable'
}

/** This computer's helper state as its dot. */
export const HELPER_STATE_TONES: Readonly<Record<HelperState, DotTone>> = Object.freeze({
  ready: 'green',
  starting: 'none',
  'not-installed': 'none',
  failed: 'red',
})

/** This computer's helper state in a word; a state this build does not know
 *  reads Not read. */
export function helperStateWord(state: HelperState | undefined): string {
  if (state === undefined) return MACHINE_WORDS.reading
  return Object.prototype.hasOwnProperty.call(HELPER_STATE_WORDS, state) ? HELPER_STATE_WORDS[state] : MACHINE_WORDS.notRead
}

/** The contexts above the other machines (in place of the filter bar). */
export type MachineContext = 'all' | 'reachable' | 'check' | 'down'
export const MACHINE_CONTEXTS: ReadonlyArray<{ key: MachineContext; word: string }> = Object.freeze(
  (['all', 'reachable', 'check', 'down'] as const).map((key, i) => ({ key, word: MACHINE_CONTEXT_WORDS[i] })),
)

/** A machine's settled state: what a try that runs now (a Check, or the owner's) does not move. A machine the owner lists as out is
 *  settled as not reachable, whatever its record's last Check said; so is one it tries now when its reading says the machine is out
 *  (it carries `how`). A try of the owner's on a machine that answers (no `how`) settles by the record, as a Check that runs does. */
function settledState(m: Pick<RemoteMachineView, 'reachable' | 'checked'>, owner?: OwnerReading): Exclude<RemoteState, 'checking'> {
  const settled: OwnerReading | undefined = owner?.state === 'checking' ? (owner.how !== undefined ? { state: 'unreachable' } : undefined) : owner
  return remoteState(m, false, settled) as Exclude<RemoteState, 'checking'>
}

/** Is a machine in a context? By its settled state: a try that runs now (a
 *  Check, or one of the owner's on a machine that answers) does not move its
 *  card out of the context it is in. */
export function inContext(m: Pick<RemoteMachineView, 'reachable' | 'checked'>, ctx: MachineContext, owner?: OwnerReading): boolean {
  return ctx === 'all' || settledState(m, owner) === ctx
}

/** Each context's count (the contexts row draws a count only above 0). */
export function contextCounts(machines: ReadonlyArray<Pick<RemoteMachineView, 'reachable' | 'checked'> & { owner?: OwnerReading }>): Record<MachineContext, number> {
  const out: Record<MachineContext, number> = { all: machines.length, reachable: 0, check: 0, down: 0 }
  for (const m of machines) out[settledState(m, m.owner)] += 1
  return out
}

/** One session running on a machine, as its card's chip and its bar's row
 *  draw it. */
export interface RunningRow {
  key: string
  name: string
  /** A tab of this app shows it: the chip is solid, an outline without. */
  inTab: boolean
  /** The account it runs on, by the Accounts page's name and colour. */
  account?: { name: string; colour: string }
  /** The account's key ("<provider>:<id>"), for its in-use count. */
  accountKey?: string
  /** It runs on no account (a terminal): the row names its connection. */
  connection?: string
  /** The tab Go to tab brings forward, while the app holds it. */
  tabId?: string
  /** The row's state in a few words ("In a tab", "No tab, ends soon"). */
  word: string
}

/** The chips' and the scope's count of sessions: every row. */
export function sessionsOn(rows: readonly RunningRow[]): number {
  return rows.length
}

/** An account's row in a machine's Accounts fold. */
export interface AccountRow {
  key: string
  provider: ProviderId
  id: string
  name: string
  colour?: string
  /** D54's state there; null on This computer, where every account is its own. */
  state: AccountMachineState | null
  /** The state's word beside the name, where it is not plain Signed in. */
  role: string | null
  /** Sessions running on it there now. */
  inUse: number
  /** Sign out is offered (another machine only, D54's machines action). */
  signOut: boolean
  /** Is it signed in there, as the page judged it: true, false (listed only
   *  because a session there runs on it), or null where that is not known
   *  (not read yet, or not readable). The bar counts every row but a false one
   *  as signed in, and says "Signed in" on a true one except Other account:
   *  true there means a sign-in sits in its folder there, as another account,
   *  and the row says so in its own word. */
  signedIn: boolean | null
}

/** The accounts a machine lists (owner, 8 Dec 2026: only the accounts
 *  signed in or in use there, as a count that expands): each account whose
 *  D54 state there has the Machines action, Sign out, or that a session runs
 *  on there. In the order this computer holds them. */
export function remoteAccountRows(
  provider: ProviderId,
  read: HostMachineAccounts | undefined,
  held: ReadonlyArray<{ id: string; name: string; colour?: string }>,
  inUseOf: (id: string) => number,
): AccountRow[] {
  const out: AccountRow[] = []
  for (const a of held) {
    const signIn: HostAccountSignIn | undefined = read?.ok ? read.accounts.find((x) => x.profileId === a.id) : undefined
    const state = accountMachineState(signIn?.state, { elsewhere: hostElsewhere(read, a.id), earlierInstall: hostEarlierInstall(read, a.id) })
    const words = accountStateIn(state, 'machines')
    const inUse = inUseOf(a.id)
    if (words.action === null && inUse === 0) continue
    out.push({
      key: `${provider}:${a.id}`,
      provider,
      id: a.id,
      name: a.name,
      ...(a.colour ? { colour: a.colour } : {}),
      state,
      role: signIn?.keychain ? IN_THE_MACS_KEYCHAIN : words.word !== null && state !== 'signed-in-here' ? words.word : null,
      inUse,
      signOut: words.action === 'sign-out',
      signedIn: words.action === 'sign-out' ? true : state === 'not-read' ? null : false,
    })
  }
  return out
}

/** This computer's accounts (owner, 8 Dec 2026: only the accounts signed in
 *  or in use there): each account the app holds that is signed in here, or
 *  that a session here runs on, in the app's own order, with the sessions on
 *  each. One whose sign-in is not known (`signedIn` null: not read yet, or not
 *  readable) stays listed. Each row carries the sign-in it was judged on, so
 *  the bar counts only the rows not known signed out. No Sign out on This
 *  computer. */
export function localAccountRows(
  held: ReadonlyArray<{ provider: ProviderId; id: string; name: string; colour?: string }>,
  inUseOf: (provider: ProviderId, id: string) => number,
  signedIn: (provider: ProviderId, id: string) => boolean | null = () => null,
): AccountRow[] {
  const out: AccountRow[] = []
  for (const a of held) {
    const inUse = inUseOf(a.provider, a.id)
    const here = signedIn(a.provider, a.id)
    if (inUse === 0 && here === false) continue
    out.push({
      key: `${a.provider}:${a.id}`,
      provider: a.provider,
      id: a.id,
      name: a.name,
      ...(a.colour ? { colour: a.colour } : {}),
      state: null,
      role: null,
      inUse,
      signOut: false,
      signedIn: here,
    })
  }
  return out
}

/** The accounts the app holds in the Accounts page's weekly order (#564;
 *  accounts/cards.ts weeklyOrder, the order of its cards): the usable first,
 *  then out until a reset, to sign in and inactive; within each, the least
 *  of the week used first and an account with no reading after every one
 *  with a reading; ties in the page's own order. Each as its row's key,
 *  `provider:id`. */
export function weeklyKeys(entries: ReadonlyArray<{ key: string; entry: UsageGridEntry }>): string[] {
  const keyOf = new Map(entries.map((x) => [x.entry, x.key] as const))
  return weeklyOrder(entries.map((x) => x.entry)).map((e) => keyOf.get(e)!)
}

/** A machine's account rows in that order (lane V2, review finding 8: the
 *  Accounts fold lists them by weekly, least used first, as the Accounts page
 *  does, never by name). Each harness's rows stay together, in the order the
 *  harnesses came (Claude Code's, then the next), as the page's groups are;
 *  a row the order does not hold keeps its place after every row it does. */
export function weeklyRows<T extends { key: string; provider: string }>(rows: readonly T[], order: readonly string[]): T[] {
  const at = new Map(order.map((k, i) => [k, i] as const))
  const group = new Map<string, number>()
  for (const r of rows) if (!group.has(r.provider)) group.set(r.provider, group.size)
  const rank = (r: T) => at.get(r.key) ?? Number.MAX_SAFE_INTEGER
  return rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => group.get(x.r.provider)! - group.get(y.r.provider)! || rank(x.r) - rank(y.r) || x.i - y.i)
    .map((x) => x.r)
}

/** The bar's "N signed in": every listed row but one known signed out (a
 *  row listed only because a session there runs on it). An account not known
 *  either way is counted, as it is listed. */
export function signedInRows(rows: readonly Pick<AccountRow, 'signedIn'>[]): number {
  return rows.filter((r) => r.signedIn !== false).length
}

/** A reading's time is not today (the bar then says how old it is). */
export function notToday(at: number, now: number): boolean {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime())) return true
  return d.toDateString() !== new Date(now).toDateString()
}

/** One held session is the tab `tabId` names (a held terminal's or an agent
 *  session's own tab). */
export function heldTabIds(held: readonly HeldSession[]): Set<string> {
  return new Set(held.map((h) => h.tabId).filter((x): x is string => typeof x === 'string' && x !== ''))
}

/** A tool's stamp on a card: its name, and how many it holds when counted. */
export function toolName(t: Pick<MachineToolStamp, 'tool'>): string {
  return Object.prototype.hasOwnProperty.call(MACHINE_TOOL_NAMES, t.tool) ? MACHINE_TOOL_NAMES[t.tool] : String(t.tool)
}

/** A stamp is off (its words quieter) while its tool is installed and not
 *  running. */
export function toolOff(t: Pick<MachineToolStamp, 'installed' | 'running'>): boolean {
  return t.installed && !t.running
}

/** A tool's row in the bar: what it says at its end. Not running; Not
 *  visible where its counts could not be read; else its pips (null here). */
export function toolRowWord(t: Pick<MachineToolStamp, 'installed' | 'running' | 'counted'>): string | null {
  if (toolOff(t)) return MACHINE_WORDS.notRunning
  if (!t.counted) return MACHINE_WORDS.notVisible
  return null
}

/** The most pips a tool's row draws; past it the row draws the count. */
export const PIPS_MAX = 12

/** The pips of a counted tool: one per VM, distribution or container, the
 *  running ones lit. Null past PIPS_MAX or when not counted. */
export function toolPips(t: Pick<MachineToolStamp, 'counted' | 'count' | 'runningCount'>): boolean[] | null {
  if (!t.counted || typeof t.count !== 'number' || t.count < 0 || t.count > PIPS_MAX) return null
  const on = Math.max(0, Math.min(t.count, t.runningCount ?? 0))
  return Array.from({ length: t.count }, (_, i) => i < on)
}

/** One entry of Add's "Fill from config" menu: a saved config, by its name,
 *  with the machine it reaches (mockup v3 over the plan's grouped list, D4).
 *  `inactive`: no tab of it is open now. */
export interface FillItem {
  configId: string
  label: string
  target: string
  host: string
  user: string
  port: number
  inactive: boolean
  /** The machine already added at that user and address. */
  did?: string
}

/** The fill menu from main's Add list (one entry per machine, its configs
 *  as its second part), one item per config, in the list's order. */
export function fillItems(machines: readonly RemoteAddMachine[] | undefined, openConfigIds: ReadonlySet<string>): FillItem[] {
  const out: FillItem[] = []
  for (const m of machines ?? []) {
    for (const c of m.configs) {
      out.push({
        configId: c.configId,
        label: c.label,
        target: m.target,
        host: m.host,
        user: m.user,
        port: m.port,
        inactive: !openConfigIds.has(c.configId),
        ...(m.did ? { did: m.did } : {}),
      })
    }
  }
  return out
}

/** The address a machine's bar shows: `user@host`, with its port only when
 *  it is not 22. */
export function addressText(target: string): string {
  return target.endsWith(':22') ? target.slice(0, -3) : target
}

/** "user@host:port" from Add's fields. */
export function targetOf(host: string, user: string, port: number): string {
  return `${user}@${host}:${port}`
}

/** The added machine at Add's user, address and port, before any contact
 *  (D40's first test: the same three). */
export function addedAt(machines: ReadonlyArray<Pick<RemoteMachineView, 'did' | 'target'>>, host: string, user: string, port: number): string | undefined {
  const t = targetOf(host.trim(), user.trim(), port)
  return machines.find((m) => m.target === t)?.did
}
