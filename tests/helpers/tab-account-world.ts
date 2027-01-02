// The made-up world the two tab-account records are read in
// (tests/unit/renderer/tab-account-answers-record.test.tsx and
// tab-account-drawn-record.test.tsx): the app's account profiles and account
// list with none, one and three accounts, the tabs of every kind the window
// draws, a stand-in window.electronAPI, and how a drawn surface is written
// down. Every name, address and id here is made up.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import type { AccountProfile } from '../../src/shared/account-types'
import type { AccountsSnapshot, AccountView, ProviderInstallationView, ProviderId } from '../../src/shared/providers'
import type { Session } from '../../src/renderer/stores/sessionStore'

/** A tab's assistant: Claude Code, Codex, none named, and an id this version
 *  does not know. */
export const ASSISTANTS = ['claude', 'codex', 'none', 'zed'] as const
export type Assistant = (typeof ASSISTANTS)[number]
export const providerOf = (a: Assistant): ProviderId | undefined => (a === 'none' ? undefined : (a as ProviderId))

export const PLATFORMS = ['win32', 'darwin', 'linux'] as const
export type Platform = (typeof PLATFORMS)[number]

/** Where a tab runs: on this computer, on a machine over the usual way, on a
 *  machine through the session helper. */
export const PLACES = ['here', 'ssh', 'helper'] as const
export type Place = (typeof PLACES)[number]

/** An agent's tab, a terminal only tab, Ask Conductor's. */
export const KINDS = ['agent', 'shell', 'ask'] as const
export type Kind = (typeof KINDS)[number]

/** The account the tab's record names: none, the second, the third (the one
 *  each world below changes). */
export const ON_TAB = ['without', 'second', 'third'] as const
export type OnTab = (typeof ON_TAB)[number]

export const WORLDS = ['none', 'one', 'three', 'three-inactive', 'three-blocked', 'three-archived', 'three-external', 'three-key'] as const
export type World = (typeof WORLDS)[number]

// -- The app's account profiles -----------------------------------------------

const P1: AccountProfile = { id: 'prof-one', name: 'Rowan', accountEmail: 'rowan@mail.example', isPrimary: true, createdAt: 1, colourKey: 'teal' } as AccountProfile
const P2: AccountProfile = { id: 'prof-two', name: '', accountEmail: 'sam.field@work.example', createdAt: 2 } as AccountProfile
const P3: AccountProfile = { id: 'prof-three', name: 'Spare', accountEmail: 'spare@mail.example', createdAt: 3, colourKey: 'rose' } as AccountProfile

export function profilesOf(world: World): AccountProfile[] {
  if (world === 'none') return []
  if (world === 'one') return [P1]
  return [P1, P2, world === 'three-inactive' ? { ...P3, active: false } : P3]
}

// -- The account list ----------------------------------------------------------

function account(over: Partial<AccountView> & Pick<AccountView, 'id' | 'providerId' | 'identityId'>): AccountView {
  return {
    lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false, authMethod: 'browser',
    lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
    external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
    ...over,
  } as AccountView
}

/** What a world changes about the third account. */
function third(world: World): Partial<AccountView> {
  switch (world) {
    case 'three-inactive': return { lifecycle: 'inactive' }
    case 'three-blocked': return { operationalState: 'blocked', lastKnownAuthState: 'signed-out' }
    case 'three-archived': return { lifecycle: 'archived' }
    case 'three-external': return { external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only', lastKnownAuthState: 'signed-out' }
    case 'three-key': return { authMethod: 'apiKey' }
    default: return {}
  }
}

function listedAccounts(world: World): AccountView[] {
  if (world === 'none') return []
  const work = account({ id: 'acc-work', providerId: 'codex', identityId: 'id-work', providerLabel: 'alex@work.example', isProviderDefault: true })
  if (world === 'one') return [work]
  return [
    work,
    account({ id: 'acc-home', providerId: 'codex', identityId: 'id-home', providerLabel: 'alex@home.example', authMethod: 'device' }),
    account({ id: 'acc-spare', providerId: 'codex', identityId: 'id-spare', providerLabel: 'spare@mail.example', ...third(world) }),
  ]
}

/** The list's mirror of each profile (Claude Code's accounts). */
function mirrors(world: World): AccountView[] {
  return profilesOf(world).map((p, i) => account({
    id: `acc-${p.id}`, providerId: 'claude', identityId: `id-${p.id}`, legacyId: p.id, legacyLinked: true,
    providerLabel: p.accountEmail, isProviderDefault: i === 0,
    ...(p.id === P3.id ? third(world) : {}),
  }))
}

function installation(providerId: ProviderId, displayName: string, over: Partial<ProviderInstallationView> = {}): ProviderInstallationView {
  const cap = { enabled: true, labelExperimental: false }
  return {
    providerId, displayName, enabled: true, preference: 'on', discoveryState: 'found', version: '9.9.9', compatibility: 'supported',
    managedAccounts: true, signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
    ...over,
  } as ProviderInstallationView
}

const IDENTITY_NAMES: Record<string, [string, string]> = {
  'id-work': ['Work', 'indigo'], 'id-home': ['Home', 'pink'], 'id-spare': ['Spare key', 'slate-blue'],
  'id-prof-one': ['Rowan', 'mauve'], 'id-prof-two': ['Sam', 'peach'], 'id-prof-three': ['Third', 'plum'],
}

export function snapshotOf(world: World, over: Partial<AccountsSnapshot> = {}): AccountsSnapshot {
  const accounts = [...listedAccounts(world), ...mirrors(world)]
  return {
    revision: 1,
    registry: { mode: 'ready' },
    providers: [
      installation('claude', 'Claude Code', { review: { ready: true, accountId: accounts.find((a) => a.providerId === 'claude')?.id, source: 'provider-default' } as never }),
      installation('codex', 'Codex', { review: { ready: true, accountId: accounts.find((a) => a.providerId === 'codex')?.id, source: 'provider-default' } as never }),
    ],
    identities: accounts.map((a) => ({ id: a.identityId, friendlyName: IDENTITY_NAMES[a.identityId]?.[0] ?? a.identityId, colourKey: IDENTITY_NAMES[a.identityId]?.[1] ?? 'mauve' })),
    groups: [],
    accounts,
    pendingSetups: [],
    externalDefaults: [],
    conflicts: [],
    reviewerNotices: [],
    ...over,
  } as AccountsSnapshot
}

// -- Tabs ----------------------------------------------------------------------

const ON_TAB_FIELDS: Record<OnTab, Partial<Session>> = {
  without: {},
  second: { profileId: 'prof-two', providerAccountId: 'acc-home', accountEmail: 'sam.field@work.example' },
  third: { profileId: 'prof-three', providerAccountId: 'acc-spare' },
}

/** What a tab has read of its usage: every figure the strip can draw, with no
 *  reset time (a time would read as the clock and the time zone have it). */
const FIGURES: Partial<Session> = {
  contextPercent: 40, contextWindowSize: 200000, inputTokens: 80000, costUsd: 1.25, linesAdded: 12, linesRemoved: 3,
  totalDurationMs: 65000, rateLimitCurrent: 30, rateLimitWeekly: 55,
  allowanceReported: true, allowanceCredits: { hasCredits: true, unlimited: false, balance: 42 },
}

export interface TabCase { assistant: Assistant; place: Place; kind?: Kind; onTab?: OnTab }

export function tabOf(c: TabCase, extra: Partial<Session> = {}): Session {
  const provider = providerOf(c.assistant)
  const kind = c.kind ?? 'agent'
  const remote = c.place !== 'here'
  return {
    id: 's1', label: 'web', workingDirectory: '/srv/web', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 1000,
    sessionType: remote ? 'ssh' : 'local',
    ...(provider ? { provider } : {}),
    ...(remote ? { sshConfig: { host: 'box.example', port: 22, username: 'dev', remotePath: '/srv/web', detachable: true }, remoteDid: 'd'.repeat(32) } : {}),
    ...(c.place === 'helper' ? { remoteVia: 'helper' } : {}),
    ...(kind === 'shell' ? { shellOnly: true } : {}),
    ...(kind === 'ask' ? { kind: 'ask' } : {}),
    ...FIGURES,
    ...ON_TAB_FIELDS[c.onTab ?? 'without'],
    ...extra,
  } as Session
}

export const caseName = (c: TabCase, world?: World, platform?: Platform): string =>
  [c.assistant, c.place, c.kind ?? 'agent', c.onTab ?? 'without', world, platform].filter(Boolean).join('/')

// -- The stand-in window.electronAPI -------------------------------------------

/** Every call answers with `answer()`; a name in `given` answers with that; an
 *  `onX` subscription hands back its unsubscribe. */
export function standIn(answer: () => unknown, given: Record<string, (...args: unknown[]) => unknown> = {}): unknown {
  const at = (path: string): unknown => new Proxy(function () {}, {
    get: (_t, p) => {
      if (typeof p !== 'string' || p === 'then') return undefined
      const next = path ? `${path}.${p}` : p
      if (given[next]) return given[next]
      if (/^on[A-Z]/.test(p)) return () => () => {}
      return at(next)
    },
    apply: () => answer(),
  })
  return at('')
}

/** An answer that never comes: nothing changes after the first draw. */
export const never = (): Promise<never> => new Promise<never>(() => {})

// -- Writing a surface down ------------------------------------------------------

const ATTRS = ['data-testid', 'title', 'aria-label', 'data-s', 'data-tone', 'data-on', 'data-mark', 'aria-disabled', 'disabled', 'aria-haspopup', 'aria-checked', 'aria-pressed', 'aria-valuenow', 'role']

/** What an element shows: its words, titles, states and account colours, and a
 *  digest of its whole markup (a style or a class that changes shows there). */
export function drawn(el: Element | null): string {
  if (!el) return '(nothing)'
  const lines: string[] = []
  const walk = (node: Node, depth: number): void => {
    if (node.nodeType === 3) {
      const t = node.textContent?.trim()
      if (t) lines.push(`${' '.repeat(depth)}"${t}"`)
      return
    }
    if (!(node instanceof Element) || node.tagName.toLowerCase() === 'svg') return
    const parts = ATTRS.filter((a) => node.hasAttribute(a)).map((a) => `${a.replace(/^data-/, '')}=${JSON.stringify(node.getAttribute(a))}`)
    const acct = (node as HTMLElement).style?.getPropertyValue('--acct')
    if (acct) parts.push(`acct=${acct}`)
    if (parts.length) lines.push(`${' '.repeat(depth)}<${parts.join(' ')}>`)
    node.childNodes.forEach((c) => walk(c, parts.length ? depth + 1 : depth))
  }
  walk(el, 0)
  const markup = el.innerHTML.replace(/:r[0-9a-z]+:/g, ':r:').replace(/«r[0-9a-z]+»/g, '«r»')
  return `${createHash('sha1').update(markup).digest('hex').slice(0, 12)}\n${lines.join('\n')}`
}

/** One section's rows, a row that reads as an earlier one written as its name:
 *  the record stays small and still names every case. */
export function folded(rows: Record<string, string>): Record<string, string> {
  const first = new Map<string, string>()
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(rows)) {
    const seen = first.get(value)
    if (seen !== undefined && value.length > seen.length + 8) out[name] = `= ${seen}`
    else {
      out[name] = value
      if (seen === undefined) first.set(value, name)
    }
  }
  return out
}

// -- The record file -------------------------------------------------------------

/** A record is written only when asked to (CCC_RECORD_TAB_ACCOUNT=1); every
 *  other run reads it and each section is held to it. */
export function recordFile(file: string): { recording: boolean; recorded: Record<string, Record<string, string>>; produced: Record<string, Record<string, string>>; write: () => void } {
  const recording = process.env.CCC_RECORD_TAB_ACCOUNT === '1'
  const recorded = recording ? {} : (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Record<string, string>>)
  const produced: Record<string, Record<string, string>> = {}
  return {
    recording,
    recorded,
    produced,
    write: () => { if (recording) fs.writeFileSync(file, `${JSON.stringify(produced, null, 1)}\n`) },
  }
}
