// @vitest-environment jsdom
/**
 * The Agent tools page (2.1.3-beta.39, page v2 of the approved mockup "Agent
 * tools", canvas 33df554d, the owner's approval of 15 Dec), built to the
 * mockup and to nothing else. The test names and ids are the mockup's
 * data-ux-id values (data-testid is the same string):
 *
 *   header: the spanner, the title, Close. No switch.
 *   one tray, its head row tools-head: the h2 tools-label (Agent tools), the
 *   state word tools-master-state, the master switch tools-master-switch
 *   labelled by the h2.
 *   tools-list: one row each for Vision, Agent Canvas (no switch; Always on),
 *   the two review tools and Host screenshots. A row is tool-<row>: its icon,
 *   tool-<row>-name, tool-<row>-in-use (In use on, then one chip a machine,
 *   tool-<row>-machine-<machine>: its mark and its name, no number),
 *   tool-<row>-state (On or Off) and tool-<row>-switch, labelled by the name.
 *
 * Every name and state word is visible text; no sentences; with the tool
 * server down it is the same page. The rule for a review switch that cannot
 * be on (reviewToolView) and its closed list of reasons are pinned in
 * tests/unit/renderer/code-review-tools.test.tsx.
 *
 * This file names no harness but the default one: the review rows' ids and
 * words are built from the provider list, as the page builds them.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { computeAccessibleDescription, computeAccessibleName } from 'dom-accessibility-api'
import type { AccountsSnapshot, ProviderInstallationView, AccountView } from '../../../src/shared/providers'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const pageModule = await import('../../../src/renderer/components/AgentToolsPage')
const AgentToolsPage = pageModule.default
const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { SPANNER_PATH, PAGE_TAB_META } = await import('../../../src/renderer/page-tab-meta')
const { default: SidebarNav } = await import('../../../src/renderer/components/sidebar/SidebarNav')
const { useSettingsStore, DEFAULT_SETTINGS, DEFAULT_CONDUCTOR_TOOLS } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useProviderAccountsStore, PROVIDER_ENABLED_SETTING } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useConductorMcpStore } = await import('../../../src/renderer/stores/conductorMcpStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const SECOND_REVIEW = `${cap(SECOND)} review`
const FIRST_REVIEW = `${cap(DEFAULT_PROVIDER_ID)} review`
// The two review rows' ids, in the mockup's order: the second provider's
// review first, then the default one's.
const SECOND_ID = `${SECOND}-review`
const FIRST_ID = `${DEFAULT_PROVIDER_ID}-review`
const ROW_IDS = ['vision', 'canvas', SECOND_ID, FIRST_ID, 'host-screenshots']
const ROW_NAMES = ['Vision', 'Agent Canvas', SECOND_REVIEW, FIRST_REVIEW, 'Host screenshots']
const WITH_SWITCH = ROW_IDS.filter((id) => id !== 'canvas')

// A reviewer that can run reviews now: its review switch is live.
const capab = { enabled: true, labelExperimental: false }
const claudeProvider: ProviderInstallationView = {
  providerId: DEFAULT_PROVIDER_ID, displayName: 'Claude Code', enabled: true, preference: 'on', discoveryState: 'found', version: '1.0.0', compatibility: 'supported', managedAccounts: false,
  signInMethods: { browser: capab, device: capab, apiKey: capab }, status: capab, logout: capab, inUse: 0,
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
const withProviders = (providers: ProviderInstallationView[]): AccountsSnapshot => ({ ...snapshot, providers })
const secondProvider = (over: Partial<ProviderInstallationView> = {}): ProviderInstallationView =>
  ({ ...claudeProvider, providerId: SECOND, displayName: cap(SECOND), review: { ready: true, accountId: 'acc-me', source: 'provider-default' }, ...over })

// Two sessions on this computer, one on an added machine, and one id the
// window holds no tab for.
const SESSIONS = [
  { id: 'loc-1', name: 'api' },
  { id: 'loc-2', name: 'site' },
  { id: 'far-1', name: 'infra', remoteDid: 'did-build', sshConfig: { host: 'build-box.invalid', port: 22, username: 'dev' } },
]
const MACHINES = [{ did: 'did-build', name: 'build-box', target: 'dev@build-box.invalid:22', label: 'build-box', kind: 'rocky' }]
// One in-use row for each review tool, named by its saved switch.
const REVIEW_FIRST = `${DEFAULT_PROVIDER_ID}Review`
const REVIEW_SECOND = `${SECOND}Review`
const ANSWER: Record<string, string[]> = { vision: ['loc-1', 'loc-2', 'far-1', 'gone-1'], canvas: ['loc-1'], [REVIEW_FIRST]: [], [REVIEW_SECOND]: [] }

const inUse = vi.fn(async () => ANSWER as Record<string, string[]> | null)
const updateSettings = vi.fn(() => Promise.resolve())

let container: HTMLDivElement
let root: Root

function setup(settings: Record<string, unknown> = {}, snap: AccountsSnapshot | null = snapshot, loaded = true) {
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...settings } as typeof DEFAULT_SETTINGS, updateSettings } as never)
  useProviderAccountsStore.setState({ snapshot: snap, loaded })
  useSessionStore.setState({ sessions: SESSIONS as never })
  useHostAccountsStore.setState({ machines: MACHINES as never, loaded: true })
}

async function render(props: { active?: boolean; onClose?: () => void } = {}) {
  await act(async () => { root.render(React.createElement(AgentToolsPage, { active: true, onClose: () => {}, ...props })) })
  await act(async () => { await Promise.resolve() })
}
const remount = () => { act(() => { root.unmount() }); root = createRoot(container) }

const q = (sel: string) => container.querySelector(sel) as HTMLElement | null
const t = (id: string) => q(`[data-testid="${id}"]`)!
const sw = (row: string) => t(`tool-${row}-switch`) as HTMLButtonElement
const state = (row: string) => t(`tool-${row}-state`).textContent
const chips = (row: string) => [...t(`tool-${row}-in-use`).querySelectorAll(`[data-testid^="tool-${row}-machine-"]`)] as HTMLElement[]
const focusWindow = async () => { await act(async () => { window.dispatchEvent(new Event('focus')) }) }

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

describe('mcp-page-head', () => {
  it('the spanner, the title, then Close; no switch in the header', async () => {
    await render()
    const head = container.firstElementChild!.firstElementChild as HTMLElement
    expect(head.textContent).toBe('Agent tools')
    const icon = head.querySelector('svg path')!
    expect(icon.getAttribute('d')).toBe(SPANNER_PATH)
    expect(head.querySelector('[role="switch"]')).toBeNull()
    const close = head.querySelector('button[aria-label="Close"]')!
    const title = [...head.querySelectorAll('span')].find((s) => s.textContent === 'Agent tools')!
    // In document order: icon, title, Close.
    const order = [icon, title, close]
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

describe('tools-head', () => {
  it('one tray labelled by its head: the h2 Agent tools, the state word On, and the master switch labelled by the h2', async () => {
    await render()
    const tray = t('mcp-tools')
    expect(tray.tagName).toBe('SECTION')
    const label = t('tools-label')
    expect(label.tagName).toBe('H2')
    expect(label.textContent).toBe('Agent tools')
    expect(tray.getAttribute('aria-labelledby')).toBe(label.id)
    expect(t('tools-head').contains(label)).toBe(true)
    expect(t('tools-master-state').textContent).toBe('On')
    const master = t('tools-master-switch')
    expect(master.getAttribute('role')).toBe('switch')
    expect(master.getAttribute('aria-checked')).toBe('true')
    expect(master.getAttribute('aria-labelledby')).toBe(label.id)
    expect(computeAccessibleName(master)).toBe('Agent tools')
    // The head row reads: the label, the state word, then the switch.
    const order = [label, t('tools-master-state'), master]
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('has no Bundled label and no count', async () => {
    await render()
    expect(container.textContent).not.toMatch(/Bundled/)
    expect(q('[data-testid^="agent-tools-group"]')).toBeNull()
    expect(container.querySelectorAll('h2')).toHaveLength(1)
  })

  it('the master off: its state word reads Off and the switch is unchecked, and pressing it writes the master on', async () => {
    setup({ conductorToolsEnabled: false })
    await render()
    expect(t('tools-master-state').textContent).toBe('Off')
    expect(t('tools-master-switch').getAttribute('aria-checked')).toBe('false')
    act(() => { t('tools-master-switch').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorToolsEnabled: true })
  })

  it('the master on, pressed, writes the saved master off', async () => {
    await render()
    act(() => { t('tools-master-switch').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorToolsEnabled: false })
  })
})

describe('tools-list', () => {
  it('five rows in order: Vision, Agent Canvas, the two review tools, Host screenshots; each name is visible text', async () => {
    await render()
    const list = t('tools-list')
    expect(list.getAttribute('role')).toBe('list')
    expect(list.getAttribute('aria-label')).toBe('Tools')
    const rows = [...list.querySelectorAll(':scope > [role="listitem"]')]
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(ROW_IDS.map((id) => `tool-${id}`))
    expect(ROW_IDS.map((id) => t(`tool-${id}-name`).textContent)).toEqual(ROW_NAMES)
    // The tray holds the head row, then the list; nothing else.
    expect([...t('mcp-tools').children].map((c) => c.getAttribute('data-testid'))).toEqual(['tools-head', 'tools-list'])
  })

  it('every switch is labelled by its row\'s visible name and has its state word right beside it, before it', async () => {
    await render()
    for (const id of WITH_SWITCH) {
      const name = t(`tool-${id}-name`)
      const s = sw(id)
      expect(s.getAttribute('role'), id).toBe('switch')
      expect(s.getAttribute('aria-labelledby'), id).toBe(name.id)
      expect(computeAccessibleName(s), id).toBe(name.textContent)
      expect(t(`tool-${id}-state`).nextElementSibling, id).toBe(s)
      expect(['On', 'Off']).toContain(state(id))
      expect(name.getAttribute('title'), `${id}: the name is not a hover-only label`).toBeNull()
    }
  })

  it('Agent Canvas has no switch: its state reads Always on, and Off while the master is off', async () => {
    await render()
    expect(q('[data-testid="tool-canvas-switch"]')).toBeNull()
    expect(t('tool-canvas').querySelector('[role="switch"]')).toBeNull()
    expect(state('canvas')).toBe('Always on')
    expect(Object.hasOwn(DEFAULT_CONDUCTOR_TOOLS, 'canvas')).toBe(false)
    setup({ conductorToolsEnabled: false })
    await render()
    expect(t('tool-canvas').querySelector('[role="switch"]')).toBeNull()
    expect(state('canvas')).toBe('Off')
    expect(updateSettings).not.toHaveBeenCalled()
  })

  // The state word is the one the Accounts providers draw beside a switch
  // (ProvidersCard): 12 px, regular weight, --text-secondary, --text-muted
  // for Off. The mockup's: not a heavier weight in a brighter grey.
  it('a state word is the app\'s state word: 12 px, regular, secondary; muted for Off', async () => {
    setup({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false } })
    await render()
    for (const id of ['tools-master', ...ROW_IDS.map((r) => `tool-${r}`)]) {
      const word = t(`${id}-state`)
      // In px, as the names beside it are: a rem size grows with Font & Size
      // (a global scale of 1.3 made it 15.6 px beside a 13 px name).
      expect(word.className, id).toMatch(/text-\[12px\]/)
      expect(word.className, id).toMatch(/\bleading-4\b/)
      expect(word.className, id).not.toMatch(/\btext-xs\b/)
      expect(word.className, id).not.toMatch(/font-(medium|semibold|bold)/)
    }
    expect(t('tool-vision-state').style.color).toBe('var(--text-muted)')
    expect(t('tool-canvas-state').style.color).toBe('var(--text-secondary)')
    expect(t('tool-host-screenshots-state').style.color).toBe('var(--text-secondary)')
    expect(t('tools-master-state').style.color).toBe('var(--text-secondary)')
  })

  it('the review rows lead with their harness mark, the second provider\'s first; the others have an icon of their own', async () => {
    await render()
    expect([SECOND_ID, FIRST_ID].map((id) => t(`tool-${id}-icon`).getAttribute('data-harness'))).toEqual([SECOND, DEFAULT_PROVIDER_ID])
    for (const id of [SECOND_ID, FIRST_ID]) {
      expect(t(`tool-${id}-icon`).classList.contains('hpill--mark'), id).toBe(true)
      expect(t(`tool-${id}-icon`).getAttribute('aria-hidden'), id).toBe('true')
    }
    for (const id of ['vision', 'canvas', 'host-screenshots']) {
      const icon = t(`tool-${id}-icon`)
      expect(icon.tagName.toLowerCase(), id).toBe('svg')
      expect(icon.getAttribute('aria-hidden'), id).toBe('true')
    }
  })

  it('the master off makes the rows inert and dim, and moves nothing: each switch keeps its position and its word', async () => {
    setup({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false } })
    await render()
    const onWords = ROW_IDS.map((id) => state(id))
    const ids = (el: HTMLElement) => [...el.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'))
    const positions = () => WITH_SWITCH.map((id) => sw(id).getAttribute('aria-checked'))
    const before = { ids: ids(t('tools-list')), positions: positions() }
    setup({ conductorToolsEnabled: false, conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false } })
    await render()
    const list = t('tools-list')
    expect(list.hasAttribute('inert')).toBe(true)
    expect(list.className).toContain('opacity-40')
    expect(t('tools-master-switch').getAttribute('aria-checked')).toBe('false')
    // Nothing moves: the same parts in the same order, each switch where it
    // was. Only Agent Canvas changes its word.
    expect(ids(list)).toEqual(before.ids)
    expect(positions()).toEqual(before.positions)
    expect(ROW_IDS.map((id) => state(id))).toEqual(onWords.map((w, i) => (ROW_IDS[i] === 'canvas' ? 'Off' : w)))
    expect(sw('vision').getAttribute('aria-checked')).toBe('false')
    expect(sw('host-screenshots').getAttribute('aria-checked')).toBe('true')
    expect(sw(FIRST_ID).getAttribute('aria-checked')).toBe('true')
    setup()
    await render()
    expect(t('tools-list').hasAttribute('inert')).toBe(false)
    expect(t('tools-list').className).not.toContain('opacity-40')
  })
})

describe('a review that cannot run', () => {
  const reasonOf = (id: string) => t(`tool-${id}-switch`).getAttribute('title')

  it('its switch is disabled and reads off, its state word is a short reason, and the full reason is the switch\'s hover title and description only', async () => {
    setup({ [PROVIDER_ENABLED_SETTING[DEFAULT_PROVIDER_ID]]: false })
    await render()
    const s = sw(FIRST_ID)
    expect(s.disabled).toBe(true)
    expect(s.getAttribute('aria-checked')).toBe('false')
    expect(state(FIRST_ID)).toBe(`${cap(DEFAULT_PROVIDER_ID)} off`)
    expect(reasonOf(FIRST_ID)).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
    expect(computeAccessibleName(s)).toBe(FIRST_REVIEW)
    expect(computeAccessibleDescription(s)).toBe('Claude Code is off. Turn it on in Settings, Accounts.')
    expect(container.textContent).not.toContain('Turn it on')
    act(() => { s.click() })
    expect(updateSettings).not.toHaveBeenCalled()
    // The other review row is not held back by it.
    expect(sw(SECOND_ID).disabled).toBe(false)
    expect(state(SECOND_ID)).toBe('On')
    expect(reasonOf(SECOND_ID)).toBeNull()
  })

  // A disabled switch is 34 by 19 px and half faded: pointing at the word (the
  // thing a user reads) must say the reason too, not only the switch.
  it('pointing at the state word says the whole reason too: the word and its switch share one hover title, the row\'s end', async () => {
    setup({ [PROVIDER_ENABLED_SETTING[DEFAULT_PROVIDER_ID]]: false })
    await render()
    const reason = 'Claude Code is off. Turn it on in Settings, Accounts.'
    const word = t(`tool-${FIRST_ID}-state`)
    const holder = word.closest('[title]') as HTMLElement | null
    expect(holder?.getAttribute('title')).toBe(reason)
    expect(holder?.contains(sw(FIRST_ID))).toBe(true)
    // Only the row's end holds it: not the name, not the row.
    expect(holder?.contains(t(`tool-${FIRST_ID}-name`))).toBe(false)
    // A row that can run has no title on its word, and neither has the master's or Agent Canvas's.
    for (const id of [SECOND_ID, 'vision', 'canvas', 'host-screenshots']) expect(t(`tool-${id}-state`).closest('[title]'), id).toBeNull()
    expect(t('tools-master-state').closest('[title]')).toBeNull()
  })

  it('the second provider off, by its saved setting: its own row says so', async () => {
    setup({ [PROVIDER_ENABLED_SETTING[SECOND]]: false })
    await render()
    expect(sw(SECOND_ID).disabled).toBe(true)
    expect(state(SECOND_ID)).toBe(`${cap(SECOND)} off`)
    expect(sw(FIRST_ID).disabled).toBe(false)
  })

  it('each state word comes from the closed list, chosen by the cause and never by the message', async () => {
    const words: string[] = []
    // No account list yet: Checking; answered with nothing: Unavailable.
    setup({}, null, false)
    await render()
    words.push(state(FIRST_ID)!)
    expect(state(FIRST_ID)).toBe('Checking')
    expect(state(SECOND_ID)).toBe('Checking')
    expect(reasonOf(FIRST_ID)).toBe('Checking accounts...')
    setup({}, null, true)
    await render()
    words.push(state(FIRST_ID)!)
    expect(state(FIRST_ID)).toBe('Unavailable')
    // The provider not answered for: Not set up.
    setup({}, withProviders([claudeProvider, secondProvider({ preference: 'undecided' })]))
    await render()
    words.push(state(SECOND_ID)!)
    expect(state(SECOND_ID)).toBe('Not set up')
    // No account that can review: No account.
    setup({}, withProviders([{ ...claudeProvider, review: { ready: false } }]))
    await render()
    words.push(state(FIRST_ID)!)
    expect(state(FIRST_ID)).toBe('No account')
    expect(reasonOf(FIRST_ID)).toBe('No Claude account can run reviews right now.')
    // The closed list, and nothing of a message on the page.
    expect(new Set(words)).toEqual(new Set(['Checking', 'Unavailable', 'Not set up', 'No account']))
    expect(container.textContent).not.toMatch(/can run reviews|not set up yet|Set it up/)
  })

  it('with the master off a blocked review moves nothing: its position, its word, its reason and its disabled switch stay', async () => {
    const reading = (id: string) => ({ checked: sw(id).getAttribute('aria-checked'), word: state(id), title: reasonOf(id), disabled: sw(id).disabled })
    // The first provider off (a saved setting), the second not answered for.
    const blocked = { [PROVIDER_ENABLED_SETTING[DEFAULT_PROVIDER_ID]]: false }
    const unanswered = withProviders([claudeProvider, secondProvider({ preference: 'undecided' })])
    setup(blocked, unanswered)
    await render()
    const before = [FIRST_ID, SECOND_ID].map(reading)
    expect(before.map((r) => r.word)).toEqual([`${cap(DEFAULT_PROVIDER_ID)} off`, 'Not set up'])
    expect(before.every((r) => r.checked === 'false' && r.disabled && !!r.title)).toBe(true)
    setup({ ...blocked, conductorToolsEnabled: false }, unanswered)
    await render()
    expect([FIRST_ID, SECOND_ID].map(reading)).toEqual(before)
  })

  it('the master off is no reason: the switches keep their position and are not marked as blocked', async () => {
    setup({ conductorToolsEnabled: false })
    await render()
    for (const id of [FIRST_ID, SECOND_ID]) {
      expect(state(id)).toBe('On')
      expect(reasonOf(id)).toBeNull()
    }
  })
})

describe('tool-<row>-in-use', () => {
  it('In use on, then one chip a machine, This computer first: its mark and its name, no number on its face, and the sessions in its hover title', async () => {
    await render()
    expect(inUse).toHaveBeenCalledWith()
    const group = t('tool-vision-in-use')
    expect(group.getAttribute('role')).toBe('list')
    expect(group.getAttribute('aria-label')).toBe('In use on')
    const label = t('tool-vision-in-use-label')
    expect(label.textContent).toBe('In use on')
    expect(label.getAttribute('aria-hidden')).toBe('true')
    expect(group.firstElementChild).toBe(label)
    const vision = chips('vision')
    expect(vision.map((c) => c.getAttribute('data-testid'))).toEqual(['tool-vision-machine-this-computer', 'tool-vision-machine-did-build'])
    expect(vision.map((c) => c.textContent)).toEqual(['This computer', 'build-box'])
    for (const c of vision) expect(c.textContent).not.toMatch(/\d/)
    expect(vision.map((c) => c.title)).toEqual(['This computer, 2 sessions', 'build-box, 1 session'])
    expect(vision.map((c) => c.getAttribute('role'))).toEqual(['listitem', 'listitem'])
    expect(vision.map((c) => c.querySelector('[data-testid="machine-glyph"]')!.getAttribute('data-kind'))).toEqual(['windows', 'rocky'])
    expect(chips('canvas').map((c) => c.title)).toEqual(['This computer, 1 session'])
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
    remount()
    await render()
    expect(kind()).toBe('linux')
    status.mockImplementation(async () => { throw new Error('no answer') })
    remount()
    await render()
    expect(kind()).toBe('linux')
  })

  it('a row nobody has used shows nothing there, not even the label; Host screenshots has no read and shows none', async () => {
    await render()
    for (const id of [SECOND_ID, FIRST_ID, 'host-screenshots']) {
      const group = t(`tool-${id}-in-use`)
      expect(group.textContent, id).toBe('')
      expect(q(`[data-testid="tool-${id}-in-use-label"]`), id).toBeNull()
      expect(group.getAttribute('role'), id).toBeNull()
    }
    inUse.mockImplementation(async () => ({ vision: [], canvas: [], [REVIEW_FIRST]: [], [REVIEW_SECOND]: [] }))
    remount()
    await render()
    for (const id of ROW_IDS) {
      expect(chips(id), id).toEqual([])
      expect(t(`tool-${id}-in-use`).textContent, id).toBe('')
    }
  })

  it('each review row draws the sessions of its own review tool only', async () => {
    inUse.mockImplementation(async () => ({ vision: [], canvas: [], [REVIEW_FIRST]: ['loc-1', 'far-1'], [REVIEW_SECOND]: ['loc-2'] }))
    await render()
    expect(chips(FIRST_ID).map((c) => c.title)).toEqual(['This computer, 1 session', 'build-box, 1 session'])
    expect(chips(SECOND_ID).map((c) => c.title)).toEqual(['This computer, 1 session'])
  })

  it('a session the window holds no tab for is left out, and a tab on a machine not added is named by its SSH target', async () => {
    inUse.mockImplementation(async () => ({ vision: ['gone-1', 'gone-2'], canvas: [], [REVIEW_FIRST]: ['gone-3'], [REVIEW_SECOND]: [] }))
    await render()
    expect(chips('vision')).toEqual([])
    expect(chips(FIRST_ID)).toEqual([])
    useSessionStore.setState({ sessions: [...SESSIONS, { id: 'odd-1', name: 'odd', sshConfig: { host: 'odd-box.invalid', port: 22, username: 'dev' } }] as never })
    inUse.mockImplementation(async () => ({ vision: ['odd-1'], canvas: [], [REVIEW_FIRST]: [], [REVIEW_SECOND]: [] }))
    remount()
    await render()
    expect(chips('vision').map((c) => c.textContent)).toEqual(['dev@odd-box.invalid:22'])
  })

  it('the master off leaves the chips as they are', async () => {
    setup({ conductorToolsEnabled: false })
    await render()
    expect(chips('vision')).toHaveLength(2)
  })
})

describe('the reads', () => {
  it('one when the page is shown, and one on each window focus while it is shown', async () => {
    await render({ active: true })
    expect(inUse).toHaveBeenCalledTimes(1)
    await focusWindow()
    expect(inUse).toHaveBeenCalledTimes(2)
    await focusWindow()
    expect(inUse).toHaveBeenCalledTimes(3)
  })

  it('none while hidden: a focus then reads nothing, and showing it again reads once', async () => {
    await render({ active: false })
    await focusWindow()
    expect(inUse).not.toHaveBeenCalled()
    await render({ active: true })
    expect(inUse).toHaveBeenCalledTimes(1)
    await render({ active: false })
    await focusWindow()
    expect(inUse).toHaveBeenCalledTimes(1)
  })

  it('no timer: fifteen minutes with no focus read nothing more, and no interval is set', async () => {
    vi.useFakeTimers()
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    await render({ active: true })
    expect(inUse).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60_000) })
    expect(inUse).toHaveBeenCalledTimes(1)
    expect(setIntervalSpy).not.toHaveBeenCalled()
    setIntervalSpy.mockRestore()
    expect('AGENT_TOOLS_READ_MS' in pageModule).toBe(false)
  })

  it('the focus listener goes with the page: unmounted, a focus reads nothing', async () => {
    await render({ active: true })
    inUse.mockClear()
    remount()
    await focusWindow()
    expect(inUse).not.toHaveBeenCalled()
  })

  it('a read that fails keeps the chips it had', async () => {
    await render()
    expect(chips('vision')).toHaveLength(2)
    inUse.mockImplementation(async () => { throw new Error('no answer') })
    await focusWindow()
    expect(chips('vision')).toHaveLength(2)
  })
})

// The page lives in the page host (PAGE39): a page that is not on screen sits
// in a hidden Activity, which lets every effect go. The focus listener is an
// effect, so a hidden page holds none whether or not the page is also handed
// active (the page's own gate stays so it is right under either host).
describe('under the page host', () => {
  const host = (shown: boolean, active: boolean) =>
    React.createElement(PageHost, { shown }, React.createElement(AgentToolsPage, { active, onClose: () => {} }))
  const draw = async (shown: boolean, active: boolean) => {
    await act(async () => { root.render(host(shown, active)) })
    await act(async () => { await Promise.resolve() })
    await act(async () => { await Promise.resolve() })
  }

  it('hidden, a window focus reads nothing; shown it reads once and listens; hidden again it lets the listener go', async () => {
    await draw(false, false)
    await focusWindow()
    expect(inUse).not.toHaveBeenCalled()
    await draw(true, true)
    expect(inUse).toHaveBeenCalledTimes(1)
    await focusWindow()
    expect(inUse).toHaveBeenCalledTimes(2)
    await draw(false, false)
    await focusWindow()
    expect(inUse).toHaveBeenCalledTimes(2)
  })

  it('the host alone stops it: a page handed active the whole time still reads nothing and holds no listener while hidden', async () => {
    await draw(false, true)
    await focusWindow()
    expect(inUse).not.toHaveBeenCalled()
    await draw(true, true)
    const shownReads = inUse.mock.calls.length
    expect(shownReads).toBe(1)
    await draw(false, true)
    await focusWindow()
    await focusWindow()
    expect(inUse).toHaveBeenCalledTimes(shownReads)
  })
})

describe('the switches', () => {
  it('each switch writes its saved key through the settings store', async () => {
    await render()
    act(() => { sw('vision').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false } })
    act(() => { sw(FIRST_ID).click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, [REVIEW_FIRST]: false } })
    act(() => { sw(SECOND_ID).click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, [REVIEW_SECOND]: false } })
    act(() => { sw('host-screenshots').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, hostTransfer: false } })
  })

  it('a switch saved off reads Off and turns back on', async () => {
    setup({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, [REVIEW_FIRST]: false } })
    await render()
    expect(state(FIRST_ID)).toBe('Off')
    expect(sw(FIRST_ID).getAttribute('aria-checked')).toBe('false')
    expect(sw(FIRST_ID).disabled).toBe(false)
    act(() => { sw(FIRST_ID).click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, [REVIEW_FIRST]: true } })
  })

  it('a pressed switch flips its word with the saved key, and the other rows are untouched', async () => {
    const applying = vi.fn((u: Record<string, unknown>) => {
      useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...u } }) as never)
      return Promise.resolve()
    })
    useSettingsStore.setState({ updateSettings: applying } as never)
    await render()
    act(() => { sw(FIRST_ID).click() })
    expect(state(FIRST_ID)).toBe('Off')
    expect(sw(FIRST_ID).getAttribute('aria-checked')).toBe('false')
    for (const id of ROW_IDS.filter((r) => r !== FIRST_ID && r !== 'canvas')) expect(state(id), id).toBe('On')
    act(() => { sw(FIRST_ID).click() })
    expect(state(FIRST_ID)).toBe('On')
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
    act(() => { sw('vision').click(); sw('host-screenshots').click(); sw(FIRST_ID).click() })
    expect(applying).toHaveBeenCalledTimes(3)
    expect(useSettingsStore.getState().settings.conductorTools).toEqual({ ...DEFAULT_CONDUCTOR_TOOLS, vision: false, hostTransfer: false, [REVIEW_FIRST]: false })
  })

  // Host screenshots is its own row (in the beta.38 build it was a camera and a
  // bare switch in the Vision row): drawn as every other row, writing the key
  // Settings and onboarding wrote (hostTransfer) through the one writer; main
  // reads that key and is the gate.
  it('Host screenshots is a row of its own with its camera icon, writing hostTransfer', async () => {
    await render()
    expect(t('tool-vision').contains(t('tool-host-screenshots'))).toBe(false)
    expect(t('tool-vision').querySelectorAll('[role="switch"]')).toHaveLength(1)
    expect(t('tool-vision').querySelector('[role="switch"]')!.getAttribute('aria-labelledby')).toBe(t('tool-vision-name').id)
    expect(sw('host-screenshots').getAttribute('aria-checked')).toBe('true')
    expect(state('host-screenshots')).toBe('On')
    act(() => { sw('host-screenshots').click() })
    expect(updateSettings).toHaveBeenLastCalledWith({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, hostTransfer: false } })
    expect((DEFAULT_CONDUCTOR_TOOLS as Record<string, boolean>).hostTransfer).toBe(true)
  })

  it('Host screenshots is inert and dim with the master off, as the other rows are', async () => {
    setup({ conductorToolsEnabled: false })
    await render()
    const list = t('tools-list')
    expect(list.contains(t('tool-host-screenshots'))).toBe(true)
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
    expect(sw('host-screenshots').getAttribute('aria-checked')).toBe('false')
    expect(state('host-screenshots')).toBe('Off')
    act(() => { sw('vision').click() })
    expect(useSettingsStore.getState().settings.conductorTools).toEqual({ ...DEFAULT_CONDUCTOR_TOOLS, vision: false, hostTransfer: false })
    useSettingsStore.getState().hydrate({ conductorTools: { vision: true } } as never)
    expect((useSettingsStore.getState().settings.conductorTools as Record<string, boolean>).hostTransfer).toBe(true)
  })
})

describe('no sentences', () => {
  const WORDS = new Set([
    'Agent tools', 'On', 'Off', 'Always on', 'In use on', ...ROW_NAMES, 'This computer', 'build-box',
    // A review that cannot run: its state is one of these.
    'Checking', `${cap(SECOND)} off`, `${cap(DEFAULT_PROVIDER_ID)} off`, 'Not set up', 'No account', 'Unavailable',
  ])
  const leafTexts = (el: Element): string[] => {
    const out: string[] = []
    const walk = (n: Node) => {
      if (n.nodeType === Node.TEXT_NODE) { const s = (n.textContent ?? '').trim(); if (s) out.push(s) }
      n.childNodes.forEach(walk)
    }
    walk(el)
    return out
  }

  it('the page\'s whole text is its closed list of names and states', async () => {
    await render()
    const texts = leafTexts(container)
    expect(texts.filter((s) => !WORDS.has(s)), 'text that is not one of the page\'s words').toEqual([])
    // Every row's name and state is among them, drawn as text.
    expect(texts.filter((s) => s === 'Always on')).toHaveLength(1)
    // With the master off, and with a review that cannot run, nothing is added.
    setup({ conductorToolsEnabled: false, [PROVIDER_ENABLED_SETTING[DEFAULT_PROVIDER_ID]]: false })
    await render()
    expect(leafTexts(container).filter((s) => !WORDS.has(s))).toEqual([])
    setup({ [PROVIDER_ENABLED_SETTING[DEFAULT_PROVIDER_ID]]: false })
    await render()
    expect(leafTexts(container).filter((s) => !WORDS.has(s))).toEqual([])
  })

  it('no hover-only label: every switch\'s name is the text of an element on the page', async () => {
    await render()
    for (const id of ['tools-master', ...WITH_SWITCH.map((r) => `tool-${r}`)]) {
      const s = t(`${id}-switch`)
      const labelId = s.getAttribute('aria-labelledby')!
      expect(document.getElementById(labelId)!.textContent!.trim().length, id).toBeGreaterThan(0)
      expect(s.getAttribute('aria-label'), id).toBeNull()
    }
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

describe('the page column', () => {
  it('is 680 px wide with the tray 640 px: the column\'s padding is 20 px each side', async () => {
    await render()
    const col = t('mcp-tools').parentElement!
    expect(col.className).toMatch(/max-w-\[680px\]/)
    expect(col.style.padding).toBe('20px')
    expect(col.className).not.toMatch(/\bp-5\b/)
  })

  // The rows are sized in px (inline); the head row was sized in rem, so at a
  // Font & Size scale other than 100% its side padding left the rows' by up to
  // 3.6 px and the master switch left their column. One column of switches:
  // the head row has the rows' own px values.
  it('the head row is sized in px as the rows are, so the master switch stays in the rows\' column at any Font & Size scale', async () => {
    await render()
    const head = t('tools-head')
    const row = t('tool-vision')
    expect(head.style.minHeight).toBe('48px')
    expect(head.style.padding).toBe('6px 12px')
    expect(head.style.columnGap).toBe('10px')
    expect(head.className).not.toMatch(/\b(min-h-12|px-3|py-1\.5|gap-2\.5)\b/)
    // The same side padding as every row, and the rows' own are px.
    expect(row.style.padding).toBe('6px 12px')
    for (const id of ROW_IDS) expect(t(`tool-${id}`).style.padding, id).toBe(head.style.padding)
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
