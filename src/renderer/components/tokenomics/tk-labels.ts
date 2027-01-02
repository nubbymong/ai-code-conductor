// Usage track MP12 (owner decisions Q1.4, Q1.5; the approved canvas
// "Tokenomics with two providers", option A): what the Tokenomics page says
// about providers and accounts. Pure: the page, the filter bar and the tables
// read their labels, groups, notices and tooltips from here. Which assistants
// there are, and each one's name, colour and order, are the window registry's.
import type { AccountsSnapshot, AccountView, ProviderId } from '../../../shared/providers'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { TkAccountPresent, TkAccountReread, TkProvider, TkSummary, TkTokenTotals } from '../../../shared/types'
import { accountDisplayName } from '../../stores/providerAccountsStore'
import { listRendererProviders, tryGetRendererProvider } from '../../providers/core'

/** The package of the assistant with this id, or null: the app has none. */
const assistant = (id: TkProvider) => tryGetRendererProvider(id as ProviderId)

/** The assistants the page lists, in its order: every one the window has. */
export function tkProviders(): TkProvider[] {
  return listRendererProviders().map((d) => d.id)
}
/** An assistant's name on the page; undefined for one the app does not have. */
export function tkProviderLabel(id: TkProvider): string | undefined {
  const own = assistant(id)
  return own ? own.pageName ?? own.displayName : undefined
}
/** Its colour on the page, as its ProviderMark has it. */
export function tkProviderColor(id: TkProvider): string | undefined {
  const own = assistant(id)
  return own ? `var(--color-${own.accentToken})` : undefined
}
/** What its cost figures say of themselves, where its package says something. */
export function tkProviderCostNote(id: TkProvider): string | undefined {
  return assistant(id)?.copy.costNote
}
/** Usage recorded to no account (Q1.4): older sessions, sessions run outside
 *  the app, and Codex history from before its folders were known. */
export const TK_NOT_RECORDED = 'Not recorded'
/** This computer's own home of an assistant (U3): its history, never its sign-in. */
export const TK_THIS_COMPUTER = "This computer's sign-in"
/** 2.1.3-beta.34 (TK3): what the page counts, as a state in its header: the
 *  usage on this computer. The Insights page reads this computer only. */
export const TK_SCOPE = 'This computer'
/** 2.1.3-beta.44: Tokenomics also counts the tabs on the machines the user added. */
export const TK_SCOPE_MACHINES = 'This computer and machines'
/** The header's context: the scope, then the life-to-date cost once the
 *  figures are in. */
export function tkHeaderContext(lifeToDateCostUsd: number | null | undefined, machines = false): string {
  const scope = machines ? TK_SCOPE_MACHINES : TK_SCOPE
  return typeof lifeToDateCostUsd === 'number' && Number.isFinite(lifeToDateCostUsd)
    ? `${scope} ${String.fromCharCode(0xb7)} $${lifeToDateCostUsd.toFixed(2)} life-to-date`
    : scope
}
/** An account no longer in the registry. */
export const TK_REMOVED_ACCOUNT = 'Removed account'
/** A cost with no price, said as briefly as the page's notice says it. */
export const TK_NO_PRICE_NOTE = 'No price yet, so not in the totals.'
/** What the page says while a Rescan runs (2.1.3-beta.4): a state
 *  (2.1.3-beta.34, TK9; the Feature Guide says the figures stay up). */
export const TK_RESCAN_NOTICE = 'Reading every transcript again'
/** 2.1.3-beta.34 (TK9): what Rescan asks before it starts, the question
 *  alone, and what its button's tooltip says: a state. How long it takes and
 *  that nothing is removed are in the Feature Guide. */
export const TK_RESCAN_CONFIRM = 'Read every transcript again?'
export const TK_RESCAN_TIP = 'Read every transcript again'

/** 2.1.3-beta.34 (TK9): the transcripts the index could not read, as a
 *  state (their usage is missing from the figures; the Feature Guide says so). */
export function tkFilesFailedNotice(filesFailed: number): string | null {
  if (!(filesFailed > 0)) return null
  return filesFailed === 1 ? '1 transcript not read' : `${filesFailed} transcripts not read`
}

/** The key of this computer's own home of an assistant. */
const thisComputerKey = (provider: TkProvider): string => `${provider}:external`

/** Whether the key is that of this computer's own home of an assistant the app has. */
function isThisComputer(accountKey: string): boolean {
  const provider = accountKey.slice(0, accountKey.indexOf(':'))
  return accountKey === thisComputerKey(provider) && !!assistant(provider)
}

/** The registry account an account key names, if the snapshot has it. */
export function tkAccountView(snapshot: AccountsSnapshot | null, accountKey: string): AccountView | undefined {
  const at = accountKey.indexOf(':')
  if (at <= 0) return undefined
  const provider = accountKey.slice(0, at)
  const id = accountKey.slice(at + 1)
  return snapshot?.accounts.find((a) => a.providerId === provider && a.id === id)
}

/** The identity colour of an account key's account, if it has one (the
 *  chip beside its name in the sessions table). */
export function tkAccountColourKey(snapshot: AccountsSnapshot | null, accountKey: string): IdentityColorKey | null {
  const account = tkAccountView(snapshot, accountKey)
  const key = account ? snapshot?.identities.find((i) => i.id === account.identityId)?.colourKey : undefined
  return typeof key === 'string' && key ? key as IdentityColorKey : null
}

/** An account key's label: its account's name ("(archived)" once archived),
 *  "This computer's sign-in", or "Not recorded". */
export function tkAccountLabel(snapshot: AccountsSnapshot | null, accountKey: string): string {
  if (accountKey === '') return TK_NOT_RECORDED
  if (isThisComputer(accountKey)) return TK_THIS_COMPUTER
  const account = tkAccountView(snapshot, accountKey)
  if (!account) return TK_REMOVED_ACCOUNT
  const name = accountDisplayName(snapshot, account)
  return account.lifecycle === 'archived' ? `${name} (archived)` : name
}

/** The KPI split for these figures (MP12), or undefined when one provider
 *  is shown: the providers with usage here (a provider chosen in the filter
 *  is the only one), and those whose usage here has no price at all. */
export function tkKpiSplit(summary: TkSummary, present: readonly TkAccountPresent[], chosen?: TkProvider): {
  byProvider: TkSummary['kpisByProvider']; providers: TkProvider[]; noPrice: TkProvider[]
} | undefined {
  if (chosen) return undefined
  const providers = tkProvidersWithData(present)
  if (providers.length < 2) return undefined
  const noPrice = providers.filter((p) => summary.kpisByProvider[p].lifeToDateCostUsd === 0 && summary.unpriced.some((u) => u.provider === p))
  return { byProvider: summary.kpisByProvider, providers, noPrice }
}

/** What the chart over time plots (2.1.3-beta.4): cost, or tokens. */
export type TkChartMetric = 'cost' | 'tokens'

/** The chart's series (MP12 round 1): of the split's providers, those with
 *  some of what the chart plots in the range shown (cost, or with `tokens`
 *  their tokens: a provider whose usage has no price has tokens and no
 *  cost), or none when fewer than two are left. */
export function tkSeriesInRange(providers: readonly TkProvider[] | undefined, daily: TkSummary['dailySeries'], metric: TkChartMetric = 'cost'): TkProvider[] | undefined {
  const part = (d: TkSummary['dailySeries'][number], p: TkProvider): number =>
    (metric === 'tokens' ? d.tokensByProvider?.[p] : d.byProvider?.[p]) ?? 0
  const shown = (providers ?? []).filter((p) => daily.some((d) => part(d, p) > 0))
  return shown.length > 1 ? shown : undefined
}

/** The providers the stored usage has, in page order. */
export function tkProvidersWithData(present: readonly TkAccountPresent[]): TkProvider[] {
  return tkProviders().filter((p) => present.some((a) => a.provider === p))
}

export interface TkAccountOption { value: string; provider: TkProvider; accountKey: string; label: string }
export interface TkAccountGroup { provider: TkProvider; label: string; options: TkAccountOption[] }

/** The value an Account filter option carries: its provider and its key
 *  ("Not recorded" is '' under either provider). */
export function tkAccountValue(provider: TkProvider, accountKey: string): string {
  return `${provider}|${accountKey}`
}
export function tkParseAccountValue(value: string): { provider: TkProvider; key: string } | null {
  const at = value.indexOf('|')
  if (at <= 0) return null
  const provider = value.slice(0, at)
  if (!tkProviders().includes(provider)) return null
  return { provider, key: value.slice(at + 1) }
}

/** The Account filter's groups (Q1.4): one per provider with usage (only
 *  the chosen one when a provider is chosen), each listing its accounts by
 *  name, then "This computer's sign-in", then "Not recorded" (under Codex as
 *  under Claude: MP9 round 1). */
export function tkAccountGroups(present: readonly TkAccountPresent[], snapshot: AccountsSnapshot | null, only?: TkProvider): TkAccountGroup[] {
  const groups: TkAccountGroup[] = []
  for (const provider of tkProviders()) {
    if (only && provider !== only) continue
    const own = thisComputerKey(provider)
    const mine = present.filter((a) => a.provider === provider)
    if (mine.length === 0) continue
    const named = mine
      .filter((a) => a.accountKey !== '' && a.accountKey !== own)
      .map((a) => ({ value: tkAccountValue(provider, a.accountKey), provider, accountKey: a.accountKey, label: tkAccountLabel(snapshot, a.accountKey) }))
      .sort((x, y) => x.label.localeCompare(y.label))
    const options = [...named]
    if (mine.some((a) => a.accountKey === own)) options.push({ value: tkAccountValue(provider, own), provider, accountKey: own, label: TK_THIS_COMPUTER })
    if (mine.some((a) => a.accountKey === '')) options.push({ value: tkAccountValue(provider, ''), provider, accountKey: '', label: TK_NOT_RECORDED })
    groups.push({ provider, label: tkProviderLabel(provider)!, options })
  }
  return groups
}

/** A session's cost tooltip (Q1.5, as the approved canvas draws it): an
 *  API-equivalent estimate, except an account signed in with an API key, of an
 *  assistant that offers that sign-in, estimated at list prices; no price, said
 *  so. */
export function tkCostTooltip(provider: TkProvider, accountKey: string, snapshot: AccountsSnapshot | null, costUsd: number | null): string {
  if (costUsd === null) return TK_NO_PRICE_NOTE
  const byKey = !!assistant(provider)?.authMethods.some((m) => m.method === 'apiKey') && tkAccountView(snapshot, accountKey)?.authMethod === 'apiKey'
  return byKey ? 'Estimate at API list prices' : 'API-equivalent estimate'
}

/** Tokens, compactly: 1.4M, 220k, 12. */
export function tkTokens(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}

/** A token figure's parts, for its tooltip (2.1.3-beta.4). */
export function tkTokenBreakdown(t: TkTokenTotals): string {
  return `Input ${tkTokens(t.input)}, output ${tkTokens(t.output)}, cache read ${tkTokens(t.cacheRead)}, cache write ${tkTokens(t.cacheWrite)}`
}

/** "a", "a and b", "a, b and c". */
function joined(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/** The unpriced notice (Q1.4), or null: the models in these figures with no
 *  price and their tokens. A model with no tokens in these figures is not
 *  named: there is nothing for its missing price to leave out (this is how the
 *  transcript's own "<synthetic>" entries, which carry no usage, used to show
 *  up as "has no price yet (0 tokens)"). */
export function tkUnpricedNotice(unpriced: TkSummary['unpriced'] | undefined): string | null {
  const used = (unpriced ?? []).filter((u) => u.tokens > 0)
  if (used.length === 0) return null
  const models = [...new Set(used.map((u) => u.model))]
  const tokens = used.reduce((s, u) => s + u.tokens, 0)
  // 2.1.3-beta.34 (TK9): a state; the Feature Guide says what it leaves out.
  return `No price yet: ${joined(models)} (${tkTokens(tokens)} tokens)`
}

/** The one-off attribution notice (MP9 round 1, the decided wording), or
 *  null when it is not running: the totals are complete throughout; only the
 *  split fills in. */
export function tkRereadNotice(r: TkAccountReread | null | undefined): string | null {
  if (!r) return null
  const count = (unit: string) => (r.total > 0 ? `: ${r.done} of ${r.total} ${unit}` : '')
  // While stage 1 is still counting its files, it says so. 2.1.3-beta.34
  // (TK9): the state alone; the Feature Guide says the totals are complete
  // throughout.
  return r.stage === 'reread'
    ? `Sorting Codex history by account${r.counting === true ? ': counting files' : count('files')}`
    : `Sorting usage by account and provider${count('entries')}`
}
