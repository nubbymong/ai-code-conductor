// @vitest-environment jsdom
/**
 * 2.1.3-beta.43 (lane OPT40, PR 6): a status tick draws its own session's bar and card, and none of the parts counted here.
 *
 * A working session's status line arrives one to three times a second and changes its figures (context, cost, time, tokens,
 * lines, the allowance windows and their times, the account's credits). Each one replaces the session list in the store, so a
 * part that reads the list, or a record, whole is drawn again for figures it does not show.
 *
 * Counted here, each to no draw over twenty ticks of one session's figures, in both shapes a status comes in (a Claude Code
 * report and a Codex report):
 * - always up: the sidebar and the other sessions' rows, the tab strip, the update notice, the helper cards, Ask
 *   Conductor's state publisher, the keeper of a saved config's chip and the footer's other account;
 * - open: the Transcripts pane, the Machines, Agent tools, Memory and Accounts pages, the services panel, the account
 *   dialog, the announce box, the broadcast chooser and three parts of Settings (the Commands tab, a GitHub account's panel
 *   and the status line tab).
 * A part that is not named here is not counted here.
 *
 * The statuses go through the app's own bridge handler (useStatuslineSubscription on the session router), so what a tick
 * writes is what the app writes. How it is counted: the sidebar's draws by the type setting it reads once per draw; each
 * account's pill in the footer by the times its identity colour is resolved; the rest by the React Profiler. The ticking
 * session's own strip and card must show each new figure. After the ticks the sidebar, the tab strip, the strip, the footer
 * and the three parts of Settings must read as a fresh mount of the same record reads, so none of them is stale.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { Profiler, act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { remoteState, thisStatus } from './machines-harness'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({
  typo: {} as Record<string, number>,
  rows: {} as Record<string, number>,
  colour: {} as Record<string, number>,
  parts: {} as Record<string, number>,
  report: null as null | ((d: Record<string, unknown>) => void),
}))

vi.mock('../../../src/renderer/hooks/useTypography', async (orig) => ({
  ...(await orig<typeof import('../../../src/renderer/hooks/useTypography')>()),
  useRegionTypography: (region: string) => { h.typo[region] = (h.typo[region] ?? 0) + 1; return {} },
}))
vi.mock('../../../src/renderer/hooks/useThemeController', async (orig) => ({
  ...(await orig<typeof import('../../../src/renderer/hooks/useThemeController')>()),
  useResolvedTheme: () => 'dark' as const,
}))
vi.mock('../../../src/shared/identity-colors', async (orig) => {
  const real = await orig<typeof import('../../../src/shared/identity-colors')>()
  return {
    ...real,
    resolveIdentityColor: (...a: Parameters<typeof real.resolveIdentityColor>) => {
      h.colour[a[0]] = (h.colour[a[0]] ?? 0) + 1
      return real.resolveIdentityColor(...a)
    },
  }
})
vi.mock('../../../src/renderer/components/sidebar/SessionRow', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/components/sidebar/SessionRow')>()
  const Row = real.default as React.ComponentType<any>
  return {
    ...real,
    default: (props: any) => createElement(
      Profiler,
      { id: props.session.id, onRender: () => { h.rows[props.session.id] = (h.rows[props.session.id] ?? 0) + 1 } },
      createElement(Row, props),
    ),
  }
})
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(async () => true), saveConfigDebounced: vi.fn() }))

const NOW = new Date('2026-12-23T12:00:00.000Z').getTime()
const SOON = new Date(NOW + 3 * 3_600_000).toISOString()
const WEEK = new Date(NOW + 4 * 86_400_000).toISOString()

/** What the Machines page and the services panel read at mount, as main answers with nothing to show. */
const ANSWERS: Record<string, () => unknown> = {
  'api.machines.status': () => thisStatus(),
  'api.machines.tools': () => ({ ok: true, reading: { at: NOW, tools: [] } }),
  'api.machines.remote.state': () => remoteState(),
  'api.machines.remote.sessions': () => ({ machines: [] }),
  'api.machines.remote.accounts': () => ({ machines: [] }),
  // Settings, Custom Commands: the pictures an earlier build kept.
  'api.pictures.summary': () => ({ ok: true, count: 0, bytes: 0 }),
}

/** The bridge the parts read at mount: every call answers nothing, every subscription takes its handler and returns a release.
 *  The status line's handler is kept, to hand the reports to. */
function stubApi(): any {
  // One object for each path, as the preload's own are: a part that reads a bridge object again finds the same one.
  const made = new Map<string, any>()
  const make = (path: string): any => made.get(path) ?? made.set(path, new Proxy(function () {}, {
    get: (_t, p) => (p === 'then' ? undefined : make(`${path}.${String(p)}`)),
    apply: (_t, _self, args) => {
      if (path === 'api.statusline.onUpdate') { h.report = args[0]; return () => {} }
      if (/\.on[A-Z][A-Za-z]*$/.test(path)) return () => {}
      if (path in ANSWERS) return Promise.resolve(ANSWERS[path]())
      // Main's view of the machines is not read here: the store keeps its empty one.
      if (path === 'api.pty.readRemoteReach') return Promise.reject(new Error('not read in this test'))
      return Promise.resolve(undefined)
    },
  })).get(path)
  return make('api')
}
;(window as any).electronAPI = stubApi()
;(window as any).electronPlatform = 'win32'

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { default: MultiAccountStatusline, liveIdentityUsage, samePill, FOOTER_SESSION_FIELDS } = await import('../../../src/renderer/components/MultiAccountStatusline')
const { default: UpdateHandoverNotice } = await import('../../../src/renderer/components/UpdateHandoverNotice')
const { AskAppStatePublisher } = await import('../../../src/renderer/components/AskAppStatePublisher')
const { useHelperCards } = await import('../../../src/renderer/components/services/useHelperCards')
const { usePersistentKeeper } = await import('../../../src/renderer/hooks/usePersistentKeeper')
const { useStatuslineSubscription } = await import('../../../src/renderer/hooks/useStatuslineSubscription')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { snapshot: accountsSnapshot } = await import('./accounts-snapshot-harness')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
// The pages and panes that read the session list while they are open.
const { default: LogsPane } = await import('../../../src/renderer/components/LogsPane')
const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { default: AgentToolsPage } = await import('../../../src/renderer/components/AgentToolsPage')
const { default: MemoryPage } = await import('../../../src/renderer/components/MemoryPage')
const { AccountsRoute } = await import('../../../src/renderer/components/accounts/AccountsRoute')
const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { openSwitchMenu } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { AnnounceBox } = await import('../../../src/renderer/components/command-bar/AnnounceBox')
const { default: BroadcastChooser } = await import('../../../src/renderer/components/command-bar/BroadcastChooser')
// The parts of Settings that read a session's record.
const { CustomCommandsTab } = await import('../../../src/renderer/components/settings/CustomCommandsTab')
const { default: AccountPanel } = await import('../../../src/renderer/components/github/config/AccountPanel')
const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')

const IDS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7']
/** Eight sessions on two accounts (A: s0 to s3, B: s4 to s7), and Ask Conductor's own tab, which turns the publisher on.
 *  `first`: what account A's sessions run on and how their account is known. */
function tabs(first: Record<string, unknown>): any[] {
  const list: any[] = IDS.map((id, i) => ({
    id, label: `session ${id}`, workingDirectory: 'C:\\work', model: 'x', color: '#89b4fa', status: 'idle', createdAt: 1,
    sessionType: 'local',
    ...(i < 4 ? first : { provider: 'claude', accountEmail: 'b@example.com', accountColour: 'rose' }),
  }))
  list.push({ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:\\help', model: 'x', color: '#a6e3a1', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude' })
  return list
}

/** One status of a working Claude Code session, i ticks on: its figures move, what it runs on does not. */
const claudeReport = (id: string, i: number): Record<string, unknown> => ({
  sessionId: id,
  model: 'Opus 5', effortLevel: 'high', fastMode: false,
  contextUsedPercent: 1 + i, contextWindowSize: 200_000, inputTokens: 2_000 * (i + 1), outputTokens: 10 * i,
  costUsd: (i + 1) / 10, totalDurationMs: 1_000 * (i + 1), linesAdded: i, linesRemoved: i,
  rateLimitCurrent: 20 + i, rateLimitCurrentResets: SOON, rateLimitWeekly: 30 + i, rateLimitWeeklyResets: WEEK,
  usageBuckets: [
    { key: 'session', label: '5h', group: 'session', percent: 20 + i, resetsAt: SOON, severity: 'normal' },
    { key: 'weekly', label: '7d', group: 'weekly', percent: 30 + i, resetsAt: WEEK, severity: 'normal' },
  ],
})

/** One status of the other shape, as main sends a Codex session's: the same figures, its allowance with the time of its
 *  reading, and the account's credits, whose balance moves as the session spends them. */
const codexReport = (id: string, i: number): Record<string, unknown> => ({
  sessionId: id, conversationId: 'conv-1',
  model: 'gpt-5.6', reasoningEffort: 'high',
  contextUsedPercent: 1 + i, contextWindowSize: 200_000, inputTokens: 2_000 * (i + 1), outputTokens: 10 * i,
  costUsd: (i + 1) / 10, totalDurationMs: 1_000 * (i + 1), linesAdded: i, linesRemoved: i,
  allowanceReported: true, allowanceCredits: { hasCredits: true, unlimited: false, balance: 1_250 - i },
  rateLimitCurrent: 20 + i, rateLimitCurrentResets: SOON, rateLimitWeekly: 30 + i, rateLimitWeeklyResets: WEEK, rateLimitsAt: NOW + i * 1_000,
  usageBuckets: [
    { key: 'session', label: '5h', group: 'session', percent: 20 + i, resetsAt: SOON, severity: 'normal' },
    { key: 'weekly', label: '7d', group: 'weekly', percent: 30 + i, resetsAt: WEEK, severity: 'normal' },
  ],
})

/** The two shapes a status comes in, each with the sessions of account A that send it. */
const SHAPES = [
  {
    name: 'a Claude Code report',
    report: claudeReport,
    first: { provider: 'claude', accountEmail: 'a@example.com', accountColour: 'orchid' },
    ownColour: 'orchid',
    snapshot: null,
    /** Whether Settings' status line tab says its settings apply to Codex sessions too, with this shape's session in front. */
    codexNote: false,
  },
  {
    name: 'a Codex report, its credit balance moving',
    report: codexReport,
    first: { provider: 'codex', providerAccountId: 'acc-work' },
    ownColour: 'indigo',
    snapshot: accountsSnapshot(),
    codexNote: true,
  },
]

let roots: Array<{ root: Root; el: HTMLDivElement }> = []
function mount(node: React.ReactElement): HTMLDivElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => { root.render(node) })
  roots.push({ root, el })
  return el
}
function unmountAll(): void {
  for (const r of roots) { act(() => r.root.unmount()); r.el.remove() }
  roots = []
}
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await vi.advanceTimersByTimeAsync(0) }) }
/** A status, as main sends it. The clock moves with it, so a reading time changes as it does live. */
let clock = NOW
const send = (d: Record<string, unknown>) => { clock += 1_000; vi.setSystemTime(clock); act(() => { h.report!(d) }) }

const Hooks = () => { for (const id of IDS) { useOneHook(id) } return null }
function useOneHook(id: string) { useStatuslineSubscription(id) }
const Cards = () => { useHelperCards(false, undefined); return null }
const Keeper = () => { usePersistentKeeper(); return null }
const counted = (name: string, node: React.ReactElement) =>
  createElement(Profiler, { id: name, onRender: () => { h.parts[name] = (h.parts[name] ?? 0) + 1 } }, node)
const sidebarEl = () => createElement(Sidebar, { activeView: 'sessions', onViewChange: () => {}, onUpdateRequested: () => {} } as any)
const tabBarEl = () => createElement(TabBar, {
  activeView: 'sessions', openPageTabs: [], pinnedPages: [],
  onActivateSession: () => {}, onActivatePage: () => {}, onClosePage: () => {}, onPinPage: () => {},
} as any)
/** useId values and the mark's gradient counter differ between two mounts: the page is compared without them. */
const readable = (el: Element) => el.innerHTML.replace(/:r[0-9a-z]+:/g, ':id:').replace(/ccc-mono-\d+/g, 'ccc-mono')

function reset(): void { h.typo = {}; h.rows = {}; h.colour = {}; h.parts = {} }

afterEach(() => { unmountAll(); vi.useRealTimers() })

describe.each(SHAPES)('a status tick that changes only figures: $name', ({ report, first, snapshot, ownColour }) => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    clock = NOW
    vi.setSystemTime(NOW)
    composeRendererProviders()
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot })
    useConfigStore.setState({ configs: [], groups: [], sections: [] })
    useSessionStore.setState({ sessions: tabs(first), activeSessionId: 's0', renamingSessionId: null })
    mount(createElement(Hooks))
    // The first status sets what the session runs on (its model and effort): a change to the record, which is drawn.
    send(report('s0', 0))
    await flush()
  })

  it('draws the ticking session\'s own strip and card, and no other part of the window', async () => {
    const sidebar = mount(sidebarEl())
    const bar = mount(counted('tabBar', tabBarEl()))
    const strip = mount(counted('strip', createElement(SessionStatusStrip, { sessionId: 's0' })))
    mount(counted('updateNotice', createElement(UpdateHandoverNotice)))
    mount(counted('helperCards', createElement(Cards)))
    mount(counted('askPublisher', createElement(AskAppStatePublisher)))
    mount(counted('persistentKeeper', createElement(Keeper)))
    await flush()
    expect(Object.keys(h.rows).sort()).toEqual(IDS)
    reset()

    const stripSaid: string[] = []
    let stripMissed = 0
    for (let i = 1; i <= 20; i++) {
      const before = h.parts.strip ?? 0
      send(report('s0', i))
      if ((h.parts.strip ?? 0) === before) stripMissed++
      stripSaid.push(strip.textContent ?? '')
    }
    await flush()

    const drawn = {
      sidebar: h.typo.sidebar ?? 0,
      otherRows: IDS.slice(1).reduce((n, id) => n + (h.rows[id] ?? 0), 0),
      tabBar: h.parts.tabBar ?? 0,
      updateNotice: h.parts.updateNotice ?? 0,
      helperCards: h.parts.helperCards ?? 0,
      askPublisher: h.parts.askPublisher ?? 0,
      persistentKeeper: h.parts.persistentKeeper ?? 0,
    }
    expect(drawn).toEqual({ sidebar: 0, otherRows: 0, tabBar: 0, updateNotice: 0, helperCards: 0, askPublisher: 0, persistentKeeper: 0 })

    // The session's own bar draws each tick, with the new figures; its card draws too.
    expect(stripMissed).toBe(0)
    expect(new Set(stripSaid).size).toBe(20)
    expect(stripSaid[19]).toContain('$2.10')
    expect(h.rows.s0).toBeGreaterThanOrEqual(20)
    expect(sidebar.querySelector('[data-testid="card-line2"]')?.textContent).toContain('21%')

    // What did not draw is not stale: a fresh mount of the same record reads the same.
    const live = { sidebar: readable(sidebar), bar: readable(bar), strip: readable(strip) }
    unmountAll()
    const again = { sidebar: mount(sidebarEl()), bar: mount(tabBarEl()), strip: mount(createElement(SessionStatusStrip, { sessionId: 's0' })) }
    await flush()
    expect(readable(again.sidebar)).toBe(live.sidebar)
    expect(readable(again.bar)).toBe(live.bar)
    expect(readable(again.strip)).toBe(live.strip)
  })

  it('draws its own account\'s pill in the footer, and no other account\'s', async () => {
    // The other account has windows of its own to show (and to age).
    send(claudeReport('s4', 0))
    const footer = mount(createElement(MultiAccountStatusline))
    await flush()
    expect(footer.querySelectorAll('[data-testid="multi-account-pill"]')).toHaveLength(2)
    reset()

    for (let i = 1; i <= 20; i++) send(report('s0', i))
    await flush()

    expect({ own: h.colour[ownColour] ?? 0, other: h.colour.rose ?? 0 }).toEqual({ own: 20, other: 0 })
    const live = readable(footer)
    unmountAll()
    const again = mount(createElement(MultiAccountStatusline))
    await flush()
    expect(readable(again)).toBe(live)

    // And the clock still reaches every pill: eleven quiet minutes on, the other account's reading says its age.
    reset()
    await act(async () => { await vi.advanceTimersByTimeAsync(11 * 60_000) })
    expect(h.colour.rose ?? 0).toBeGreaterThan(0)
    const aged = readable(again)
    expect(aged).toContain('old')
    unmountAll()
    const later = mount(createElement(MultiAccountStatusline))
    await flush()
    expect(readable(later)).toBe(aged)
  })
})

/** A GitHub account that the first session's repo is linked to, so its panel in Settings names that session. */
const GH_PROFILE = { id: 'gh-a', kind: 'oauth', label: 'Work', username: 'work-user', scopes: [], capabilities: [], createdAt: 0, lastVerifiedAt: 0, expiryObservable: false } as any

describe.each(SHAPES)('an open page or pane that shows no figure draws nothing on a tick of figures: $name', ({ report, first, snapshot, codexNote }) => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    clock = NOW
    vi.setSystemTime(NOW)
    composeRendererProviders()
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
    useProviderAccountsStore.setState({ snapshot })
    useAccountProfilesStore.setState({ profiles: [] })
    useConfigStore.setState({ configs: [], groups: [], sections: [] })
    useSessionStore.setState({ sessions: tabs(first), activeSessionId: 's0', renamingSessionId: null })
    // A tool hidden in the first session and a GitHub account linked to it, so Settings names that session.
    useCommandBarStore.setState((st) => ({ state: { ...st.state, hiddenCoreTools: { everywhere: [], bySession: { s0: ['notes'] } } } }))
    useGitHubStore.setState({ config: { featureDefaults: {}, authProfiles: { [GH_PROFILE.id]: GH_PROFILE } } as any, profiles: [GH_PROFILE] })
    useSessionStore.getState().updateSession('s0', { githubIntegration: { enabled: true, authProfileId: GH_PROFILE.id, autoDetected: false } })
    mount(createElement(Hooks))
    send(report('s0', 0))
    await flush()
  })

  it('the Transcripts pane, the four pages, the services panel, the account dialog, the announce box, the chooser and three parts of Settings', async () => {
    const open: Record<string, React.ReactElement> = {
      transcriptsPane: createElement(LogsPane, { sessionId: 's0' }),
      machinesPage: createElement(MachinesPage, { active: true, onClose: () => {} }),
      agentToolsPage: createElement(AgentToolsPage, { active: true, onClose: () => {} }),
      memoryPage: createElement(MemoryPage, {}),
      accountsPage: createElement(AccountsRoute, { onClose: () => {}, onNavigateToSessions: () => {}, onOpenTokenomics: () => {} }),
      servicesPanel: createElement(ConductorServicesPanel, { open: true, onClose: () => {} } as any),
      switchList: createElement(SwitchMenuHost, { notice: null }),
      announceBox: createElement(AnnounceBox, { rect: { left: 0, top: 0, bottom: 0 } as DOMRect, draft: '', typeOnly: false, side: 'all', onSide: () => {}, onDraft: () => {}, onSend: () => {}, onChoose: () => {}, onClose: () => {} } as any),
      broadcastChooser: createElement(BroadcastChooser, { label: 'go', listed: IDS, pressedId: 's0', onAnswer: () => {} }),
      commandsTab: createElement(CustomCommandsTab),
      githubAccountPanel: createElement(AccountPanel, { profile: GH_PROFILE, index: 0 }),
      statusLineTab: createElement(SettingsPage, { initialTab: 'statusline' }),
    }
    openSwitchMenu('s0', 'strip', null, false)
    const shown: Record<string, HTMLDivElement> = {}
    for (const [name, node] of Object.entries(open)) shown[name] = mount(counted(name, node))
    await flush()
    reset()

    for (let i = 1; i <= 20; i++) send(report('s0', i))
    await flush()

    expect(Object.fromEntries(Object.keys(open).map((n) => [n, h.parts[n] ?? 0]))).toEqual(Object.fromEntries(Object.keys(open).map((n) => [n, 0])))

    // The parts of Settings are not stale: each reads what a fresh mount of the same record reads.
    expect(shown.commandsTab.textContent).toContain('Hidden in 1 session (session s0)')
    expect(shown.githubAccountPanel.textContent).toContain('1 live session: session s0')
    // The note about Codex is on the status line tab where the front session is a Codex one, and not otherwise.
    expect(shown.statusLineTab.querySelector('[data-testid="statusline-codex-note"]') !== null).toBe(codexNote)
    const settings = ['commandsTab', 'githubAccountPanel', 'statusLineTab']
    const live = settings.map((n) => readable(shown[n]))
    unmountAll()
    const again = settings.map((n) => mount(open[n]))
    await flush()
    expect(again.map(readable)).toEqual(live)
  })
})

describe('the footer is told of every field it reads of a session', () => {
  it('reads no field of a session outside FOOTER_SESSION_FIELDS, for either way of counting an account', () => {
    const read = new Set<string>()
    const watched = (s: Record<string, unknown>) => new Proxy(s, { get: (t, p) => { read.add(String(p)); return t[String(p)] } }) as any
    const snapshot: any = {
      providers: [], externalAccounts: [],
      identities: [{ id: 'i1', friendlyName: 'Codex one', colourKey: 'plum' }],
      accounts: [{ id: 'c1', providerId: 'codex', identityId: 'i1', isProviderDefault: true, lifecycle: 'active', label: 'c@example.com' }],
    }
    const windows = [{ key: 'weekly', label: '7d', group: 'weekly', percent: 4, resetsAt: WEEK, severity: 'normal' }]
    const list = [
      { id: 'a', provider: 'claude', sessionType: 'local', status: 'working', accountEmail: 'a@example.com', usageBuckets: windows, usageReadAt: NOW },
      { id: 'b', provider: 'claude', sessionType: 'ssh', status: 'working', sshRemoteAccount: 'b@example.com', rateLimitCurrent: 3, rateLimitWeekly: 4 },
      { id: 'c', provider: 'codex', sessionType: 'local', status: 'idle', allowanceReported: true },
      { id: 'd', provider: 'codex', sessionType: 'ssh', status: 'idle', providerAccountId: 'c1', usageUnavailable: 'no-reading', usageTimeUnknown: true, rateLimitCurrent: 1 },
      { id: 'e', status: 'disconnected', provider: 'claude' },
    ].map(watched)
    expect(liveIdentityUsage(list, [], {}, {}, snapshot, NOW).length).toBeGreaterThanOrEqual(3)
    expect([...read].filter((f) => !(FOOTER_SESSION_FIELDS as readonly string[]).includes(f))).toEqual([])
    // The list is not a longer one than the footer needs either: each field named is read in these cases.
    expect((FOOTER_SESSION_FIELDS as readonly string[]).filter((f) => f !== 'id' && !read.has(f))).toEqual([])
  })
})

describe('a pill on a mounted footer follows what it is drawn by, with no status arriving', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    clock = NOW
    vi.setSystemTime(NOW)
    composeRendererProviders()
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
    // Account A on the other shape, so one pill is drawn from the accounts list and one from the profiles.
    useProviderAccountsStore.setState({ snapshot: SHAPES[1].snapshot })
    useAccountProfilesStore.setState({ profiles: [] })
    useConfigStore.setState({ configs: [], groups: [], sections: [] })
    useSessionStore.setState({ sessions: tabs(SHAPES[1].first), activeSessionId: 's0', renamingSessionId: null })
    mount(createElement(Hooks))
    send(codexReport('s0', 0))
    send(claudeReport('s4', 0))
  })

  it('the hidden windows, the dots setting and the account list each reach every pill', async () => {
    const footer = mount(createElement(MultiAccountStatusline))
    await flush()
    const pills = () => Array.from(footer.querySelectorAll('[data-testid="multi-account-pill"]')) as HTMLElement[]
    const labelOf = (p: HTMLElement) => p.querySelector('[data-testid="multi-account-pill-label"]')!.textContent!
    /** The pill of the account listed, then the one known by its email (the two are ordered by name). */
    const listed = () => pills().find((p) => p.getAttribute('title')!.startsWith('Work'))!
    const byEmail = () => pills().find((p) => p !== listed())!
    expect(pills()).toHaveLength(2)
    expect(pills().map((p) => p.textContent!.includes('7d'))).toEqual([true, true])

    // One thing changed at a time, so no other change can draw a pill for it.
    const hidden = ['claude:7d', 'codex:7d']
    act(() => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, footerHiddenUsageBuckets: hidden } }) })
    await flush()
    expect(pills().map((p) => p.textContent!.includes('7d'))).toEqual([false, false])

    act(() => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, footerHiddenUsageBuckets: hidden, footerAccountDisplay: 'dots' } }) })
    await flush()
    expect(pills().map((p) => p.getAttribute('data-minimal'))).toEqual(['true', 'true'])
    expect([labelOf(listed()), labelOf(byEmail())]).toEqual(['Work', 'b@example.com'])

    act(() => { useAccountProfilesStore.setState({ profiles: [{ id: 'p-b', name: 'Blair at home', accountEmail: 'b@example.com' }] as any }) })
    await flush()
    expect(labelOf(byEmail())).toBe('Blair at home')

    // The accounts list, in a way that changes nothing of who a pill is: only what the providers are called.
    const list = accountsSnapshot()
    act(() => { useProviderAccountsStore.setState({ snapshot: { ...list, providers: list.providers.map((p) => ({ ...p, displayName: 'Renamed CLI' })) } }) })
    await flush()
    expect(listed().getAttribute('title')).toContain('Renamed CLI')
  })

  it('a prop the comparison does not name is compared like the rest', () => {
    const identity = { key: 'k', name: 'n', colourKey: 'orchid', count: 1, isPrimary: false, plain: false, groups: [] }
    const props = { identity, hidden: [] as string[], theme: 'dark', compact: false, showPending: true, minimal: false, now: NOW, snapshot: null } as any
    // The identity by value and the time by what it changes in the pill: a new object a second on is no draw.
    expect(samePill(props, { ...props, identity: { ...identity }, now: NOW + 1_000 })).toBe(true)
    expect(samePill(props, { ...props, identity: { ...identity, name: 'other' } })).toBe(false)
    expect(samePill({ ...props, addedLater: 1 }, { ...props, addedLater: 2 })).toBe(false)
  })
})
