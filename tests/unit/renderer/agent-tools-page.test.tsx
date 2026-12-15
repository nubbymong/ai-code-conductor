// @vitest-environment jsdom
/**
 * The Agent tools page (2.1.3-beta.38), built to the approved mockup "Agent
 * tools" v3 and to nothing else: the header (the spanner, the title, one
 * master switch, Close), one group "Bundled 3", one tray of three rows
 * (Vision, Agent Canvas, Code review). A row is the tool's icon, its name,
 * the machines using it now as chips, then its switch(es). No calls, errors,
 * state words, tool lists, descriptions or sentences: with the tool server
 * down it is the same page.
 *
 * Code review's first switch, and the reasons each review switch gives, are
 * pinned beside the Settings switches they share their rule with
 * (tests/unit/renderer/code-review-tools.test.tsx).
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot, ProviderInstallationView, AccountView } from '../../../src/shared/providers'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: AgentToolsPage, AGENT_TOOLS_READ_MS } = await import('../../../src/renderer/components/AgentToolsPage')
const { SPANNER_PATH, PAGE_TAB_META } = await import('../../../src/renderer/page-tab-meta')
const { default: SidebarNav } = await import('../../../src/renderer/components/sidebar/SidebarNav')
const { useSettingsStore, DEFAULT_SETTINGS, DEFAULT_CONDUCTOR_TOOLS } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useConductorMcpStore } = await import('../../../src/renderer/stores/conductorMcpStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!

// A Claude Code reviewer that can run reviews now: Claude review is live.
const cap = { enabled: true, labelExperimental: false }
const claudeProvider: ProviderInstallationView = {
  providerId: DEFAULT_PROVIDER_ID, displayName: 'Claude Code', enabled: true, preference: 'on', discoveryState: 'found', version: '1.0.0', compatibility: 'supported', managedAccounts: false,
  signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
  review: { ready: true, accountId: 'acc-me', source: 'provider-default' },
}
const me: AccountView = {
  id: 'acc-me', providerId: DEFAULT_PROVIDER_ID, identityId: 'id-me', providerLabel: 'me@example.invalid', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser',
  lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
  external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
}
const snapshot: AccountsSnapshot = {
  revision: 1, registry: { mode: 'ready' }, providers: [claudeProvider],
  identities: [{ id: 'id-me', friendlyName: 'Me', colourKey: 'mauve' }], groups: [], accounts: [me], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
}

// Two sessions on this computer, one on an added machine, and one id the
// window holds no tab for.
const SESSIONS = [
  { id: 'loc-1', name: 'api' },
  { id: 'loc-2', name: 'site' },
  { id: 'far-1', name: 'infra', remoteDid: 'did-build', sshConfig: { host: 'build-box.invalid', port: 22, username: 'dev' } },
]
const MACHINES = [{ did: 'did-build', name: 'build-box', target: 'dev@build-box.invalid:22', label: 'build-box', kind: 'rocky' }]
// 2.1.3-beta.39: one in-use row for each review tool, named by its switch.
const REVIEW_FIRST = `${DEFAULT_PROVIDER_ID}Review`
const REVIEW_SECOND = `${SECOND}Review`
const ANSWER: Record<string, string[]> = { vision: ['loc-1', 'loc-2', 'far-1', 'gone-1'], canvas: ['loc-1'], [REVIEW_FIRST]: [], [REVIEW_SECOND]: [] }

const inUse = vi.fn(async () => ANSWER as Record<string, string[]> | null)
const updateSettings = vi.fn(() => Promise.resolve())

let container: HTMLDivElement
let root: Root

function setup(settings: Record<string, unknown> = {}) {
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...settings } as typeof DEFAULT_SETTINGS, updateSettings } as never)
  useProviderAccountsStore.setState({ snapshot, loaded: true })
  useSessionStore.setState({ sessions: SESSIONS as never })
  useHostAccountsStore.setState({ machines: MACHINES as never, loaded: true })
}

async function render(props: { active?: boolean; onClose?: () => void } = {}) {
  await act(async () => { root.render(React.createElement(AgentToolsPage, { active: true, onClose: () => {}, ...props })) })
  await act(async () => { await Promise.resolve() })
}

const q = (sel: string) => container.querySelector(sel) as HTMLElement | null
const row = (key: string) => q(`[data-testid="agent-tool-${key}"]`)!
const chips = (key: string) => [...row(key).querySelectorAll('[data-testid="agent-tool-machine"]')] as HTMLElement[]

beforeEach(() => {
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = { agentTools: { inUse } }
  inUse.mockClear()
  inUse.mockImplementation(async () => ANSWER)
  updateSettings.mockClear()
  setup()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
  useSessionStore.setState({ sessions: [] })
  useHostAccountsStore.setState({ machines: [], loaded: false })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
})

describe('the header', () => {
  it('the spanner, the title, one master switch, then Close; no other text', async () => {
    await render()
    const head = container.firstElementChild!.firstElementChild as HTMLElement
    expect(head.textContent).toBe('Agent tools')
    const icon = head.querySelector('svg path')!
    expect(icon.getAttribute('d')).toBe(SPANNER_PATH)
    const master = head.querySelector('[role="switch"]')!
    expect(master.getAttribute('aria-label')).toBe('Agent tools')
    const close = head.querySelector('button[aria-label="Close"]')!
    // In document order: icon, title, switch, Close.
    const order = [icon, [...head.querySelectorAll('span')].find((s) => s.textContent === 'Agent tools')!, master, close]
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // No "Running on port N", no separator.
    expect(head.textContent).not.toMatch(/port|Running|Stopped|·/)
  })

  it('Close goes back to the sessions', async () => {
    const onClose = vi.fn()
    await render({ onClose })
    act(() => { q('button[aria-label="Close"]')!.click() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('names no Sentinel finding tagged for this page', async () => {
    setup({ sentinelEnabled: true })
    useSentinelStore.setState({ snap: {
      lastSeenCcVersion: '2.1.251', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null,
      findings: [
        { id: 'cc:2.1.187:3', kind: 'compat', severity: 'info', title: 'MCP config note', evidence: '- An MCP note', affectedFeature: 'mcp', badgeText: 'A leftover sentence about MCP.', status: 'open', createdAt: 1 },
      ],
    } } as never)
    try {
      await render()
      expect(container.textContent).not.toContain('A leftover sentence about MCP.')
    } finally {
      useSentinelStore.setState({ snap: null })
    }
  })
})

describe('the tools', () => {
  it('one group, Bundled 3, and three rows in order: Vision, Agent Canvas, Code review', async () => {
    await render()
    expect(q('[data-testid="agent-tools-group-name"]')!.textContent).toBe('Bundled')
    expect(q('[data-testid="agent-tools-group-count"]')!.textContent).toBe('3')
    const rows = [...container.querySelectorAll('[role="list"][aria-label="Bundled"] > [role="listitem"]')]
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(['agent-tool-vision', 'agent-tool-canvas', 'agent-tool-review'])
    expect(rows.map((r) => r.querySelector('[data-testid$="-name"]')!.textContent)).toEqual(['Vision', 'Agent Canvas', 'Code review'])
    expect(q('[role="list"][aria-label="Bundled"]')).toBeTruthy()
  })

  it('the machines using a tool, one chip a machine: its mark, its name, its sessions there, and a hover title', async () => {
    await render()
    expect(inUse).toHaveBeenCalledWith()
    const vision = chips('vision')
    expect(vision.map((c) => c.textContent)).toEqual(['This computer2', 'build-box1'])
    expect(vision.map((c) => c.title)).toEqual(['This computer, 2 sessions', 'build-box, 1 session'])
    expect(vision.map((c) => c.querySelector('[data-testid="machine-glyph"]')!.getAttribute('data-kind'))).toEqual(['windows', 'rocky'])
    const canvas = chips('canvas')
    expect(canvas.map((c) => c.title)).toEqual(['This computer, 1 session'])
  })

  // The Machines page's rule (machine-kinds.ts thisComputerKind): the system
  // main read for this computer first, then the platform's kind.
  it('This computer\'s mark is the one Machines draws: the system main read, else the platform\'s', async () => {
    ;(window as any).electronPlatform = 'linux'
    const status = vi.fn(async () => ({ system: { kind: 'ubuntu', name: 'Ubuntu 24.04', arch: 'x86-64' } }) as unknown)
    ;(window as any).electronAPI = { agentTools: { inUse }, machines: { status } }
    const kind = () => chips('vision')[0].querySelector('[data-testid="machine-glyph"]')!.getAttribute('data-kind')
    await render()
    expect(status).toHaveBeenCalledTimes(1)
    expect(kind()).toBe('ubuntu')
    status.mockImplementation(async () => ({}))
    act(() => { root.unmount() })
    root = createRoot(container)
    await render()
    expect(kind()).toBe('linux')
    status.mockImplementation(async () => { throw new Error('no answer') })
    act(() => { root.unmount() })
    root = createRoot(container)
    await render()
    expect(kind()).toBe('linux')
  })

  it('a tool nobody uses shows no chips', async () => {
    await render()
    expect(chips('review')).toEqual([])
    inUse.mockImplementation(async () => ({ vision: [], canvas: [], [REVIEW_FIRST]: [], [REVIEW_SECOND]: [] }))
    act(() => { root.unmount() })
    root = createRoot(container)
    await render()
    for (const key of ['vision', 'canvas', 'review']) expect(chips(key), key).toEqual([])
  })

  // 2.1.3-beta.39: the channel answers a row for each review tool; until the
  // page has a row for each, its one Code review row draws both.
  it('the one Code review row draws the sessions of both review rows, a session in both once', async () => {
    inUse.mockImplementation(async () => ({ vision: [], canvas: [], [REVIEW_FIRST]: ['loc-1', 'far-1'], [REVIEW_SECOND]: ['loc-1', 'loc-2'] }))
    await render()
    expect(chips('review').map((c) => c.title)).toEqual(['This computer, 2 sessions', 'build-box, 1 session'])
  })

  it('a session the window holds no tab for is left out', async () => {
    inUse.mockImplementation(async () => ({ vision: ['gone-1', 'gone-2'], canvas: [], [REVIEW_FIRST]: ['gone-3'], [REVIEW_SECOND]: [] }))
    await render()
    expect(chips('vision')).toEqual([])
    expect(chips('review')).toEqual([])
  })

  it('reads the channel when it opens and every 10 s while it is the page shown, never while hidden', async () => {
    vi.useFakeTimers()
    expect(AGENT_TOOLS_READ_MS).toBe(10_000)
    await render({ active: true })
    expect(inUse).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(AGENT_TOOLS_READ_MS) })
    expect(inUse).toHaveBeenCalledTimes(2)
    await render({ active: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(AGENT_TOOLS_READ_MS * 3) })
    expect(inUse).toHaveBeenCalledTimes(2)
  })
})

describe('the switches', () => {
  it('each switch writes its saved key through the settings store', async () => {
    await render()
    act(() => { (q('[role="switch"][aria-label="Agent tools"]') as HTMLButtonElement).click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorToolsEnabled: false })
    act(() => { (row('vision').querySelector('[role="switch"][aria-label="Vision"]') as HTMLButtonElement).click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false } })
    act(() => { (row('review').querySelector('[role="switch"][aria-label="Claude review"]') as HTMLButtonElement).click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, claudeReview: false } })
  })

  // One writer for the four tool keys (settingsStore writeConductorToolSwitch),
  // merging over the store's settings as they are now: a press never writes
  // back what the page last drew over a press the page has not drawn yet.
  it('switches pressed before the page draws again all stay written', async () => {
    const applying = vi.fn((u: Record<string, unknown>) => {
      useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...u } }) as never)
      return Promise.resolve()
    })
    useSettingsStore.setState({ updateSettings: applying } as never)
    await render()
    const vision = row('vision').querySelector('[role="switch"][aria-label="Vision"]') as HTMLButtonElement
    const host = q('[data-testid="host-screenshots-switch"] [role="switch"]') as HTMLButtonElement
    const claude = row('review').querySelector('[role="switch"][aria-label="Claude review"]') as HTMLButtonElement
    act(() => { vision.click(); host.click(); claude.click() })
    expect(applying).toHaveBeenCalledTimes(3)
    expect(useSettingsStore.getState().settings.conductorTools).toEqual({ ...DEFAULT_CONDUCTOR_TOOLS, vision: false, hostTransfer: false, claudeReview: false })
  })

  // 2.1.3-beta.39: Agent Canvas is on whenever the master is, so its row has
  // no switch and says so; it reads Off with the master, and writes nothing.
  it('the Agent Canvas row has no switch: Always on, and Off while the master is off', async () => {
    await render()
    expect(row('canvas').querySelector('[role="switch"]')).toBeNull()
    expect(q('[data-testid="agent-tool-canvas-state"]')!.textContent).toBe('Always on')
    expect(Object.hasOwn(DEFAULT_CONDUCTOR_TOOLS, 'canvas')).toBe(false)
    setup({ conductorToolsEnabled: false })
    await render()
    expect(row('canvas').querySelector('[role="switch"]')).toBeNull()
    expect(q('[data-testid="agent-tool-canvas-state"]')!.textContent).toBe('Off')
    expect(updateSettings).not.toHaveBeenCalled()
  })

  // The state word is the one the Accounts providers draw beside a switch
  // (ProvidersCard): 12 px, regular weight, --text-secondary, --text-muted
  // for Off. Not a heavier weight in a brighter grey, which made the row's
  // only word look like a heading.
  it('the Agent Canvas state word is the app\'s state word: 12 px, regular, secondary; muted for Off', async () => {
    await render()
    const word = () => q('[data-testid="agent-tool-canvas-state"]') as HTMLElement
    expect(word().className).toMatch(/\btext-xs\b/)
    expect(word().className).not.toMatch(/font-(medium|semibold|bold)/)
    expect(word().style.color).toBe('var(--text-secondary)')
    setup({ conductorToolsEnabled: false })
    await render()
    expect(word().className).not.toMatch(/font-(medium|semibold|bold)/)
    expect(word().style.color).toBe('var(--text-muted)')
  })

  it('Code review ends in two switches, each led by its harness mark, the Claude one second', async () => {
    await render()
    const pairs = [...row('review').querySelectorAll('[data-testid^="review-switch-"]')] as HTMLElement[]
    expect(pairs).toHaveLength(2)
    expect(pairs.map((p) => p.querySelector('.hpill--mark')!.getAttribute('data-harness'))).toEqual([SECOND, DEFAULT_PROVIDER_ID])
    expect(pairs[1].querySelector('[role="switch"]')!.getAttribute('aria-label')).toBe('Claude review')
    for (const p of pairs) {
      const mark = p.querySelector('.hpill--mark')!
      expect(mark.getAttribute('aria-hidden')).toBe('true')
      expect(mark.compareDocumentPosition(p.querySelector('[role="switch"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('the master off makes the rows inert and dimmed, as Settings does', async () => {
    setup({ conductorToolsEnabled: false })
    await render()
    const list = q('[data-testid="agent-tools-list"]')!
    expect(list.hasAttribute('inert')).toBe(true)
    expect(list.className).toContain('opacity-40')
    expect(q('[role="switch"][aria-label="Agent tools"]')!.getAttribute('aria-checked')).toBe('false')
    setup()
    await render()
    expect(q('[data-testid="agent-tools-list"]')!.hasAttribute('inert')).toBe(false)
    expect(q('[data-testid="agent-tools-list"]')!.className).not.toContain('opacity-40')
  })

  it('a review switch that cannot be on is inert, its reason its hover title only', async () => {
    setup({ claudeEnabled: false })
    await render()
    const pair = q('[data-testid="review-switch-claudeReview"]')!
    const sw = pair.querySelector('[role="switch"]') as HTMLButtonElement
    expect(sw.disabled).toBe(true)
    expect(pair.title).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
    expect(container.textContent).not.toContain('Claude Code is off')
    act(() => { sw.click() })
    expect(updateSettings).not.toHaveBeenCalled()
  })

  // The beta.38 merge of the Agent tools PR 2: Host screenshots keeps its
  // switch, here and nowhere else, as one more switch in the Vision row. It is
  // drawn as a review switch is (a mark, then the switch; a state, no
  // sentence), before Vision's own, and writes the key Settings wrote
  // (hostTransfer) through the one writer. Main reads that key; the page only
  // writes it.
  it('the Vision row has Host screenshots: its mark, then its switch, before Vision\'s own, writing hostTransfer', async () => {
    await render()
    const pair = row('vision').querySelector('[data-testid="host-screenshots-switch"]') as HTMLElement
    expect(pair).toBeTruthy()
    expect(pair.title).toBe('Host screenshots')
    const sw = pair.querySelector('[role="switch"]') as HTMLButtonElement
    expect(sw.getAttribute('aria-label')).toBe('Host screenshots')
    expect(sw.getAttribute('aria-checked')).toBe('true')
    const mark = pair.querySelector('svg')!
    expect(mark.getAttribute('aria-hidden')).toBe('true')
    expect(mark.compareDocumentPosition(sw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect([...row('vision').querySelectorAll('[role="switch"]')].map((x) => x.getAttribute('aria-label'))).toEqual(['Host screenshots', 'Vision'])
    act(() => { sw.click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, hostTransfer: false } })
    expect((DEFAULT_CONDUCTOR_TOOLS as Record<string, boolean>).hostTransfer).toBe(true)
  })

  it('Host screenshots is greyed with the master off, as the other switches are', async () => {
    setup({ conductorToolsEnabled: false })
    await render()
    const list = q('[data-testid="agent-tools-list"]')!
    const pair = q('[data-testid="host-screenshots-switch"]')
    expect(pair).toBeTruthy()
    expect(list.contains(pair)).toBe(true)
    expect(list.hasAttribute('inert')).toBe(true)
    expect(list.className).toContain('opacity-40')
  })

  // An upgrade keeps what betas and stable stored: an off saved in Settings or
  // onboarding (to beta.37) reads off here, and a press of another switch
  // writes it back off. A stored file with no key keeps the old default, on.
  it('an upgrade from a stored hostTransfer false stays false, and another switch\'s press keeps it', async () => {
    const applying = vi.fn((u: Record<string, unknown>) => {
      useSettingsStore.setState((st) => ({ settings: { ...st.settings, ...u } }) as never)
      return Promise.resolve()
    })
    useSettingsStore.getState().hydrate({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, hostTransfer: false } } as never)
    useSettingsStore.setState({ updateSettings: applying } as never)
    expect((useSettingsStore.getState().settings.conductorTools as Record<string, boolean>).hostTransfer).toBe(false)
    await render()
    const sw = q('[data-testid="host-screenshots-switch"] [role="switch"]')
    expect(sw?.getAttribute('aria-checked')).toBe('false')
    act(() => { (row('vision').querySelector('[role="switch"][aria-label="Vision"]') as HTMLButtonElement).click() })
    expect(useSettingsStore.getState().settings.conductorTools).toEqual({ ...DEFAULT_CONDUCTOR_TOOLS, vision: false, hostTransfer: false })
    useSettingsStore.getState().hydrate({ conductorTools: { vision: true } } as never)
    expect((useSettingsStore.getState().settings.conductorTools as Record<string, boolean>).hostTransfer).toBe(true)
  })
})

describe('no sentences', () => {
  const WORDS = new Set(['Agent tools', 'Bundled', '3', 'Vision', 'Agent Canvas', 'Always on', 'Off', 'Code review', 'This computer', 'build-box', '2', '1'])
  const leafTexts = (el: Element): string[] => {
    const out: string[] = []
    const walk = (n: Node) => {
      if (n.nodeType === Node.TEXT_NODE) { const t = (n.textContent ?? '').trim(); if (t) out.push(t) }
      n.childNodes.forEach(walk)
    }
    walk(el)
    return out
  }

  it('the page\'s whole text is its closed list of words', async () => {
    await render()
    const texts = leafTexts(container)
    expect(texts.filter((t) => !WORDS.has(t)), 'text that is not one of the page\'s words').toEqual([])
    // And with the master off, nothing is added.
    setup({ conductorToolsEnabled: false, claudeEnabled: false })
    await render()
    expect(leafTexts(container).filter((t) => !WORDS.has(t))).toEqual([])
  })

  it('with the tool server down it is the same page', async () => {
    useConductorMcpStore.setState({ serverRunning: true, mcpPort: 19333 })
    await render()
    const up = container.innerHTML
    useConductorMcpStore.setState({ serverRunning: false, mcpPort: 0 })
    await render()
    expect(container.innerHTML).toBe(up)
  })
})

describe('the spanner, defined once, in the page\'s three places', () => {
  const OLD_GLYPH = 'rect[x="2"][y="2"][width="20"][height="8"]'

  it('the tab: Agent tools, the spanner', () => {
    const meta = PAGE_TAB_META.vision!
    expect(meta.label).toBe('Agent tools')
    const host = document.createElement('div')
    const r = createRoot(host)
    act(() => { r.render(<>{meta.icon}</>) })
    expect(host.querySelector('path')!.getAttribute('d')).toBe(SPANNER_PATH)
    expect(host.querySelector(OLD_GLYPH)).toBeNull()
    act(() => { r.unmount() })
  })

  it('the rail button: Agent tools, the spanner, and no server dot', () => {
    act(() => { root.render(<SidebarNav currentView="sessions" onViewChange={() => {}} insightsStatus={null} insightsMessage={null} />) })
    const button = q('button[aria-label="Agent tools"]')!
    expect(button).toBeTruthy()
    expect(button.querySelector('path')!.getAttribute('d')).toBe(SPANNER_PATH)
    expect(container.querySelector(OLD_GLYPH)).toBeNull()
    expect(q('[data-testid="conductor-mcp-dot"]')).toBeNull()
  })

  it('the page header: the spanner, not the old glyph', async () => {
    await render()
    expect(container.querySelector(OLD_GLYPH)).toBeNull()
  })
})
