// @vitest-environment jsdom
//
// Planning #518 step 1 (the approved mockup "machines-uniform" v4): the
// Machines page in the Accounts page's row language. Each machine is one
// full-width card; the sessions running on it are session rows under
// "Running on <it>" (2.1.3-beta.30, screens S3 and S4 v2 as approved: one
// 40 px row of one shared grid, one under another on the card's text edge,
// no badge); each row says first whether a tab of this app
// shows it, names the account it runs on, and offers Go to tab while its
// tab is open (This computer's only once main names that tab, HeldSession.tabId).
//
// PURE: the real page and section, fake window.electronAPI bridges, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HeldSession, MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachinesState, RemoteSessionsState } from '../../../src/shared/remote-machines'
import { resolveIdentityColor } from '../../../src/shared/identity-colors'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { default: RemoteMachinesSection } = await import('../../../src/renderer/components/RemoteMachinesSection')
const { SESSION_ROW_COLUMNS, CARD_TEXT_EDGE, ROWS_LAST_PAD } = await import('../../../src/renderer/components/MachineRows')
const { heldState, offersGoToTab } = await import('../../../src/renderer/utils/heldRows')
const { keptState } = await import('../../../src/renderer/utils/keptRows')
const { GO_TO_SESSION_EVENT } = await import('../../../src/renderer/lib/goToSession')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { ownerSeed, rid } = await import('./fixtures/accounts-page-seeds')

// Tab ids in the shape main gives them (24 lowercase hex).
const TAB_A = 'abcdef0123456789abcdef01'
const TAB_B = 'abcdef0123456789abcdef02'

const held = (over: Partial<HeldSession> = {}): HeldSession => ({
  id: 'held-1', kind: 'plain', label: 'build watcher', startedAt: Date.now() - 5 * 60_000, attached: true, tabOpen: true, ...over,
})
const status = (sessions: HeldSession[]): MachineStatus => ({
  id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.1' }, sessions,
})

let container: HTMLDivElement
let root: Root
const goneTo: Array<{ sessionId: string; partner: boolean }> = []
const onGoTo = (e: Event) => { goneTo.push((e as CustomEvent).detail) }

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
async function openPage(sessions: HeldSession[]): Promise<void> {
  ;(window as any).electronAPI = {
    machines: {
      status: vi.fn(async () => status(sessions)),
      runSelfTest: vi.fn(), endSession: vi.fn(async () => ({ ok: true })), reattach: vi.fn(async () => ({ ok: true })),
    },
  }
  await act(async () => { root.render(<MachinesPage active />) })
  await flush()
}
const q = (sel: string, el: ParentNode = container) => el.querySelector(sel) as HTMLElement | null
const rowsOf = (testId: string) => [...container.querySelectorAll(`[data-testid="${testId}"]`)] as HTMLElement[]
const heldRow = (id: string) => q(`[data-testid="machines-session"][data-session-id="${id}"]`)
const buttonIn = (el: Element | null, label: string) => [...(el?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label) as HTMLButtonElement | undefined
const shown = (el: Element | null | undefined): string => {
  if (!el) return ''
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('.sr-only').forEach((n) => n.remove())
  return copy.textContent ?? ''
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  goneTo.length = 0
  window.addEventListener(GO_TO_SESSION_EVENT, onGoTo)
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useAccountProfilesStore.setState({ profiles: [] })
  useConfigStore.setState({ configs: [] })
  useDetachedRemotesStore.setState({ entries: [] })
})
afterEach(() => {
  window.removeEventListener(GO_TO_SESSION_EVENT, onGoTo)
  act(() => root.unmount())
  container.remove()
  delete (window as any).electronAPI
  vi.restoreAllMocks()
})

describe('a held terminal\'s state says first whether a tab shows it (section 4)', () => {
  const words = (s: Partial<HeldSession>) => { const st = heldState(held(s)); return [st.text, st.tone, st.more] }
  it('each state in the approved words, decided as before on attached, tabOpen and its kind', () => {
    expect(words({ attached: true, tabOpen: true })).toEqual(['In a tab', 'ok', 'Attached to the app.'])
    expect(words({ attached: true, tabOpen: false })).toEqual(['No tab, attached', 'ok', 'Attached to the app. No tab shows it.'])
    expect(words({ attached: false, tabOpen: true })).toEqual(['In a tab, detached', 'warn', 'Waiting for the app.'])
    expect(words({ attached: false, tabOpen: false })).toEqual(['No tab', 'warn', 'Waiting for the app. No tab shows it.'])
    expect(words({ kind: 'claude', attached: false, tabOpen: false })).toEqual(['No tab, ending', 'none', 'A crash or a quit left it, and the app is ending it.'])
    expect(words({ kind: 'claude', attached: false, tabOpen: true })).toEqual(['In a tab, detached', 'warn', 'Waiting for the app.'])
  })

  it('a report the app runs itself is never in a tab, whatever tabOpen says, and never offers Go to tab', () => {
    const report = held({ kind: 'claude', run: true, attached: true, tabOpen: true, tabId: TAB_A })
    expect(heldState(report)).toEqual({ tone: 'ok', text: 'No tab, attached', more: 'The app runs this report itself. No tab shows it.' })
    expect(heldState({ ...report, attached: false })).toMatchObject({ tone: 'warn', text: 'No tab' })
    expect(offersGoToTab(report, new Set([TAB_A]))).toBe(false)
  })
})

describe('Go to tab on This computer (section 5, HeldSession.tabId)', () => {
  it('offered only for a row in a tab whose tab main names and the app holds: an agent session, or an attached terminal', () => {
    const open = new Set([TAB_A])
    expect(offersGoToTab(held({ kind: 'claude', attached: true, tabId: TAB_A }), open)).toBe(true)
    expect(offersGoToTab(held({ kind: 'claude', attached: false, tabId: TAB_A }), open)).toBe(true)
    expect(offersGoToTab(held({ attached: true, tabId: TAB_A }), open)).toBe(true)
    // A detached terminal keeps Re-attach, which brings its tab forward itself.
    expect(offersGoToTab(held({ attached: false, tabId: TAB_A }), open)).toBe(false)
    // No tab id from main, or a tab the app does not hold: no Go to tab.
    expect(offersGoToTab(held({ kind: 'claude' }), open)).toBe(false)
    expect(offersGoToTab(held({ kind: 'claude', tabId: TAB_B }), open)).toBe(false)
    expect(offersGoToTab(held({ kind: 'claude', tabOpen: false, tabId: TAB_A }), open)).toBe(false)
  })

  it('the row\'s Go to tab brings that tab forward, first in its buttons; the attached terminal\'s disabled Re-attach gives it its place', async () => {
    useSessionStore.setState({ sessions: [{ id: TAB_A, label: 'Payments' }, { id: TAB_B, label: 'Repo' }] as never })
    await openPage([
      held({ id: 'h-agent', kind: 'claude', label: 'Payments', attached: true, tabId: TAB_A }),
      held({ id: 'h-partner', kind: 'partner', label: 'Repo shell', attached: true, tabId: TAB_B }),
    ])
    const agent = heldRow('h-agent')!
    const goTo = q('[data-testid="machines-session-goto"]', agent) as HTMLButtonElement
    expect(goTo).not.toBeNull()
    expect(goTo.textContent).toBe('Go to tab')
    expect(goTo.title).toBe('Show its tab')
    expect(goTo.getAttribute('aria-label')).toBe('Go to tab Payments')
    expect([...agent.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Go to tab', 'End'])
    await act(async () => { goTo.click() })
    expect(goneTo).toEqual([{ sessionId: TAB_A, partner: false }])
    const partner = heldRow('h-partner')!
    expect([...partner.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Go to tab', 'End'])
    await act(async () => { q('[data-testid="machines-session-goto"]', partner)!.click() })
    expect(goneTo[1]).toEqual({ sessionId: TAB_B, partner: true })
  })

  it('absent where main names no tab, where the app does not hold it, and on a row with no tab: the attached terminal keeps its disabled Re-attach', async () => {
    useSessionStore.setState({ sessions: [{ id: TAB_A, label: 'Payments' }] as never })
    await openPage([
      held({ id: 'h-none', attached: true }),
      held({ id: 'h-gone', kind: 'claude', label: 'Old tab', attached: true, tabId: TAB_B }),
      held({ id: 'h-notab', kind: 'claude', label: 'Left', attached: false, tabOpen: false, tabId: TAB_A }),
    ])
    expect(rowsOf('machines-session-goto')).toHaveLength(0)
    const plain = heldRow('h-none')!
    expect([...plain.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Re-attach', 'End'])
    expect(buttonIn(plain, 'Re-attach')!.disabled).toBe(true)
    expect(buttonIn(plain, 'Re-attach')!.title).toBe('Already attached to the app')
  })
})

describe('each row names the account it runs on (section 10 item 1)', () => {
  it('an agent session: the Accounts page\'s name and colour for its account, then its kind and start time; a terminal names none', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'w@example.test', active: true, createdAt: 1, colourKey: 'pink' }] as never })
    await openPage([
      held({ id: 'h-agent', kind: 'claude', label: 'Payments', accountId: 'p1' }),
      held({ id: 'h-unknown', kind: 'claude', label: 'Other', accountId: 'p9' }),
      held({ id: 'h-plain', label: 'watch' }),
    ])
    const line = (id: string) => q('[data-testid="machines-session-kind"]', heldRow(id)!)!
    expect(line('h-agent').textContent).toMatch(/^Work · Claude Code · \S/)
    const chip = heldRow('h-agent')!.querySelector('.rounded-\\[3px\\]') as HTMLElement
    // The same colour the Accounts page gives that account (as the browser writes it).
    const same = document.createElement('span')
    same.style.background = resolveIdentityColor('pink', 'dark')
    expect(chip.style.background).toBe(same.style.background)
    // An id the app does not hold names nothing; a terminal runs on no account.
    expect(line('h-unknown').textContent).toMatch(/^Claude Code · \S/)
    expect(heldRow('h-unknown')!.querySelector('.rounded-\\[3px\\]')).toBeNull()
    expect(line('h-plain').textContent).toMatch(/^Terminal · \S/)
    expect(heldRow('h-plain')!.querySelector('.rounded-\\[3px\\]')).toBeNull()
  })

  it('a session of the other provider: its registry account by the page\'s name while that provider is on, none once it is off; an id of the other provider\'s accounts names nothing', async () => {
    const settings = useSettingsStore.getState().settings
    const snapshot = useProviderAccountsStore.getState().snapshot
    try {
      // The registry's account in use is "Build" (rid(1)), as on the Accounts page.
      useProviderAccountsStore.setState({ snapshot: ownerSeed().accounts ?? null })
      useSettingsStore.setState({ settings: { ...settings, codexEnabled: true } })
      useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'w@example.test', active: true, createdAt: 1, colourKey: 'pink' }] as never })
      await openPage([
        held({ id: 'h-reg', kind: 'codex', label: 'Review', accountId: rid(1) }),
        // Main passes an id as the tab's save names it (it compares no
        // provider name); each is looked up under the session's own provider,
        // so the other provider's account names nothing.
        held({ id: 'h-cross-1', kind: 'claude', label: 'Cross one', accountId: rid(1) }),
        held({ id: 'h-cross-2', kind: 'codex', label: 'Cross two', accountId: 'p1' }),
      ])
      const line = () => q('[data-testid="machines-session-kind"]', heldRow('h-reg')!)!
      expect(line().textContent).toMatch(/^Build · Codex · \S/)
      expect(heldRow('h-reg')!.querySelector('.rounded-\\[3px\\]')).not.toBeNull()
      expect(q('[data-testid="machines-session-kind"]', heldRow('h-cross-1')!)!.textContent).toMatch(/^Claude Code · \S/)
      expect(q('[data-testid="machines-session-kind"]', heldRow('h-cross-2')!)!.textContent).toMatch(/^Codex · \S/)
      for (const id of ['h-cross-1', 'h-cross-2']) expect(heldRow(id)!.querySelector('.rounded-\\[3px\\]')).toBeNull()
      await act(async () => { useSettingsStore.setState({ settings: { ...settings, codexEnabled: false } }) })
      expect(line().textContent).toMatch(/^Codex · \S/)
      expect(heldRow('h-reg')!.querySelector('.rounded-\\[3px\\]')).toBeNull()
    } finally {
      useSettingsStore.setState({ settings })
      useProviderAccountsStore.setState({ snapshot })
    }
  })
})

describe('the list under "Running on this computer" (sections 6 and 7)', () => {
  it('its heading names where they run, with the count; no badge on a row', async () => {
    await openPage([held({ id: 'a' }), held({ id: 'b' })])
    const heading = q('[data-testid="machines-held"] h3')!
    expect(shown(heading)).toBe('Running on this computer2')
    const list = q('[role="list"]', q('[data-testid="machines-held"]')!)!
    expect(list.getAttribute('aria-label')).toBe('Running on this computer')
    expect(q('[title="Terminal held by the session helper on this computer"]', heldRow('a')!)).toBeNull()
    expect(heldRow('a')!.querySelector('svg')).toBeNull()
  })

  it('one column of 40 px rows on one shared grid (name 176 | account and kind | state 124 | buttons 144, 16 apart), the rule and the text on the card\'s 56 px edge, 12 px under the head', async () => {
    await openPage(['a', 'b', 'c', 'd'].map((id) => held({ id, label: `tab ${id}` })))
    expect(SESSION_ROW_COLUMNS).toBe('176px minmax(0, 1fr) 124px 144px')
    expect(CARD_TEXT_EDGE).toBe('pl-14')
    const section = q('[data-testid="machines-held"]')!
    // The section is a part of the card: on the text edge, 4 px here and the heading's own 8 px over its words.
    expect(section.className.split(/\s+/)).toEqual(expect.arrayContaining(['mt-1', 'pl-14']))
    // The heading takes no edge of its own: the section's is the one.
    expect(q('h3', section)!.className).not.toContain('pl-14')
    const list = q('[role="list"]', section)!
    // The rule starts on the edge: no margin of the list's own, no columns.
    expect(list.className).toContain('border-t')
    expect(list.className).not.toMatch(/\bm[lx]-/)
    expect(list.style.gridTemplateColumns).toBe('')
    const rows = [...list.children] as HTMLElement[]
    expect(rows.map((r) => r.getAttribute('role'))).toEqual(['listitem', 'listitem', 'listitem', 'listitem'])
    expect(rows.map((r) => r.dataset.sessionId)).toEqual(['a', 'b', 'c', 'd'])
    for (const row of rows) {
      const grid = row.querySelector('[data-session-row]') as HTMLElement
      expect(grid.style.gridTemplateColumns).toBe(SESSION_ROW_COLUMNS)
      expect(grid.className.split(/\s+/)).toEqual(expect.arrayContaining(['grid', 'gap-x-4', 'h-10', 'items-center']))
      expect(grid.className).not.toMatch(/\b(py|pl|ml|mx)-/)
      // Its four columns, in order: the name, the account line, the state, the buttons at the right.
      const cells = [...grid.children] as HTMLElement[]
      expect(cells).toHaveLength(4)
      expect(cells[0].textContent).toBe(row.dataset.sessionId ? `tab ${row.dataset.sessionId}` : '')
      expect(cells[1].dataset.testid).toBe('machines-session-kind')
      expect(cells[2].dataset.testid).toBe('machines-session-state')
      expect(cells[3].className).toContain('justify-end')
    }
    // A rule between rows, none over the first beyond the list's own.
    expect(rows.every((r) => r.className.includes('border-t') && r.className.includes('first:border-t-0'))).toBe(true)
    // The card ends with its rows: 8 px under the last.
    expect(q('[data-testid="machines-this-card"]')!.className.split(/\s+/)).toContain(ROWS_LAST_PAD)
  })

  it('a card that does not end with rows keeps its padding', async () => {
    await openPage([])
    expect(q('[data-testid="machines-this-card"]')!.className.split(/\s+/)).not.toContain(ROWS_LAST_PAD)
  })
})

describe('cards full width (section 9 items 1, 2 and 6)', () => {
  it('This computer is one card on a page as wide as the Accounts page\'s, with no width cap', async () => {
    await openPage([])
    const page = q('[data-testid="machines-page"]')!
    expect(page.className).toContain('px-6')
    expect(container.innerHTML).not.toContain('max-w-[1100px]')
    const card = q('[data-testid="machines-this-card"]')!
    expect(card.className).toContain('relative')
    expect(card.className).toContain('isolate')
    expect(card.style.background).toBe('var(--surface-panel)')
    expect(card.querySelectorAll('[data-testid="machine-mark"]')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Other machines.

const DID = 'd'.repeat(32)
const SID_OPEN = `rm${'a'.repeat(30)}`
const SID_KEPT = `rm${'b'.repeat(30)}`
const SID_NONE = `rm${'c'.repeat(30)}`
const machine = { did: DID, label: 'Pi', name: 'Pi (dev@pi.lan:22)', target: 'dev@pi.lan:22', checked: true, lastCheck: { at: Date.now(), ok: true }, helperVersion: '0.4.1', kind: 'pi' as const, os: 'Raspberry Pi OS 12', arch: 'arm64', reachable: true, inUse: 1 }
const remoteState = (over: Partial<RemoteMachinesState> = {}): RemoteMachinesState => ({
  available: true, switchOn: true, bundled: { ok: true, version: '0.4.1', files: [{ arch: 'aarch64', size: 3_000_000, sha12: 'abcdef012345' }] }, machines: [machine], candidates: [], ...over,
})
const kept: RemoteSessionsState = { machines: [{ did: DID, ok: true, sessions: [
  { sid: SID_OPEN, appSessionId: 'open-1', untilEnded: true, attached: true, running: true },
  { sid: SID_KEPT, appSessionId: 'left-1', untilEnded: true, attached: false, running: true },
  { sid: SID_NONE, appSessionId: null, untilEnded: false, attached: false, running: true },
] }] }

async function openSection(s: RemoteMachinesState = remoteState(), sessions: RemoteSessionsState = kept): Promise<void> {
  ;(window as any).electronAPI = {
    machines: { remote: { state: vi.fn(async () => s), sessions: vi.fn(async () => sessions), endSession: vi.fn(), prepare: vi.fn(), add: vi.fn(), check: vi.fn(), remove: vi.fn() } },
    session: { save: vi.fn(async () => true) },
  }
  await act(async () => { root.render(<RemoteMachinesSection active />) })
  await flush()
}
const keptRow = (sid: string) => q(`[data-testid="remote-kept-session"][data-sid="${sid}"]`)

describe('another machine\'s sessions', () => {
  beforeEach(() => {
    useAccountProfilesStore.setState({ profiles: [
      { id: 'p1', name: 'Work', accountEmail: 'w@example.test', active: true, createdAt: 1 },
      { id: 'p2', name: 'Personal', accountEmail: 'p@example.test', active: true, createdAt: 2 },
    ] as never })
    useSessionStore.setState({ sessions: [{ id: 'open-1', label: 'nightly-sync', sessionType: 'ssh', provider: 'claude', profileId: 'p1' }] as never, activeSessionId: null })
    useDetachedRemotesStore.setState({ entries: [{ sessionId: 'left-1', configId: 'cfg-pi', host: 'pi.lan', username: 'dev', remotePath: '~/work', port: 22, mux: 'helper', did: DID, label: 'api-tests', detachedAt: 1 }] })
    useConfigStore.setState({ configs: [{ id: 'cfg-pi', label: 'Pi', sessionType: 'ssh', provider: 'claude', profileId: 'p2', sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' } }] as never })
  })

  it('under "Running on <it>" with the count, each row in the approved words, on the same grid as This computer\'s, with no badge', async () => {
    await openSection()
    const card = q('[data-testid="remote-machine"]')!
    expect(shown(q('h3', card))).toBe('Running on Pi3')
    const list = q('[data-testid="remote-kept-sessions"]', card)!
    expect(list.getAttribute('role')).toBe('list')
    expect(list.getAttribute('aria-label')).toBe('Running on Pi')
    expect(list.querySelectorAll('[role="listitem"]')).toHaveLength(3)
    const state = (sid: string) => shown(q('[data-testid="remote-kept-state"]', keptRow(sid)!))
    expect([state(SID_OPEN), state(SID_KEPT), state(SID_NONE)]).toEqual(['In a tab', 'No tab', 'No tab, ends soon'])
    expect(q('[title="Session running on Pi"]', keptRow(SID_OPEN)!)).toBeNull()
    expect(keptRow(SID_OPEN)!.querySelector('svg')).toBeNull()
    const section = q('[data-testid="remote-kept-section"]', card)!
    expect(section.className.split(/\s+/)).toEqual(expect.arrayContaining(['mt-1', 'pl-14']))
    expect(q('h3', section)!.className).not.toContain('pl-14')
    expect(list.className).not.toMatch(/\bm[lx]-/)
    for (const row of list.querySelectorAll('[role="listitem"]')) {
      const grid = row.querySelector('[data-session-row]') as HTMLElement
      expect(grid.style.gridTemplateColumns).toBe(SESSION_ROW_COLUMNS)
      expect(grid.className.split(/\s+/)).toEqual(expect.arrayContaining(['gap-x-4', 'h-10']))
      expect(grid.children).toHaveLength(4)
    }
    expect(card.className.split(/\s+/)).toContain(ROWS_LAST_PAD)
  })

  it('names the account each runs on: its open tab\'s, else its saved config\'s; with neither it says so', async () => {
    await openSection()
    const line = (sid: string) => q('[data-testid="remote-kept-kind"]', keptRow(sid)!)!.textContent
    expect(line(SID_OPEN)).toBe('Work · Claude Code')
    expect(line(SID_KEPT)).toBe('Personal · Claude Code')
    expect(line(SID_NONE)).toBe('No saved config')
  })

  it('Go to tab on a row whose tab is open brings it forward; none on a row with no tab', async () => {
    await openSection()
    const goTo = q('[data-testid="remote-kept-goto"]', keptRow(SID_OPEN)!) as HTMLButtonElement
    expect(goTo).not.toBeNull()
    expect(goTo.title).toBe('Show its tab')
    expect(goTo.getAttribute('aria-label')).toBe('Go to tab nightly-sync')
    // A tab attached to it ends it from that tab: Go to tab alone.
    expect([...keptRow(SID_OPEN)!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Go to tab'])
    await act(async () => { goTo.click() })
    expect(goneTo).toEqual([{ sessionId: 'open-1', partner: false }])
    expect(q('[data-testid="remote-kept-goto"]', keptRow(SID_KEPT)!)).toBeNull()
    expect(q('[data-testid="remote-kept-goto"]', keptRow(SID_NONE)!)).toBeNull()
    expect([...keptRow(SID_KEPT)!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Re-attach', 'End'])
  })

  it('a machine with no sessions has no heading and no list: its card is its head', async () => {
    await openSection(remoteState(), { machines: [{ did: DID, ok: true, sessions: [] }] })
    const card = q('[data-testid="remote-machine"]')!
    expect(q('h3', card)).toBeNull()
    expect(q('[data-testid="remote-kept-sessions"]', card)).toBeNull()
  })

  it('its words: a tab of this app first, then what else is true, the sentence on hover', () => {
    const r = (open: boolean, s: Partial<{ untilEnded: boolean; attached: boolean; running: boolean }>) => keptState({ open, session: { sid: 'x', appSessionId: 'y', untilEnded: true, attached: true, running: true, ...s } })
    expect(r(true, {})).toEqual({ tone: 'ok', text: 'In a tab', more: 'Open in a tab of this app.' })
    expect(r(true, { attached: false })).toEqual({ tone: 'warn', text: 'In a tab, detached', more: 'Open in a tab that is not attached to it. End it here.' })
    expect(r(false, { attached: false })).toEqual({ tone: 'info', text: 'No tab', more: 'Kept until you end it.' })
    expect(r(false, { attached: false, untilEnded: false })).toEqual({ tone: 'warn', text: 'No tab, ends soon', more: 'Ends two minutes after its tab went.' })
    expect(r(true, { running: false })).toEqual({ tone: 'none', text: 'In a tab, ended', more: 'Open in a tab of this app. Its program has ended.' })
    expect(r(false, { running: false })).toEqual({ tone: 'none', text: 'No tab, ended', more: 'Kept until you end it. Its program has ended.' })
  })
})

describe('other machines\' cards (section 9 items 6 to 8)', () => {
  it('stack full width, each a card with its mark, its helper\'s version on its line of what runs there, Check and Remove as line buttons', async () => {
    await openSection(remoteState({ machines: [machine, { ...machine, did: 'e'.repeat(32), label: 'Rocky', kind: 'linux' as const, inUse: 0 }] }), { machines: [] })
    const list = q('[data-testid="remote-machine-list"]')!
    expect(list.className).toContain('flex-col')
    expect(list.style.gridTemplateColumns).toBe('')
    const cards = [...list.querySelectorAll('[data-testid="remote-machine"]')] as HTMLElement[]
    expect(cards).toHaveLength(2)
    for (const card of cards) {
      expect(card.className).toContain('isolate')
      expect(card.style.background).toBe('var(--surface-panel)')
      expect(card.querySelectorAll('[data-testid="machine-mark"]')).toHaveLength(1)
      // Check and Remove are the Accounts page's 24 px line buttons.
      expect(buttonIn(card, 'Check')!.className).toContain('h-6')
      expect(buttonIn(card, 'Remove')!.className).toContain('h-6')
    }
    const facts = q('[data-testid="remote-machine-helper"]', cards[0])!
    expect(facts.textContent).toBe('Helper 0.4.1')
    // 2.1.3-beta.30 (screens S3/S4): the address beside the name, not on a facts line; the helper on the line after the system's.
    expect(q('[data-testid="remote-machine-address"]', cards[0])!.closest('.machine-facts')).toBeNull()
    expect(facts.closest('.machine-facts')!.previousElementSibling).toBe(q('[data-testid="remote-machine-system"]', cards[0])!.closest('.machine-facts'))
    // No raised section around them.
    expect(q('[data-testid="remote-machines"]')!.style.background).toBe('')
  })

  it('the count joins the title; Status and Sort are segmented choices', async () => {
    await openSection(remoteState(), { machines: [] })
    expect(q('h2')!.textContent).toBe('Other machines')
    expect(shown(q('[data-testid="remote-list-count"]'))).toBe('1')
    expect(q('[data-testid="remote-filter-status"]')!.getAttribute('role')).toBe('group')
    expect(q('[data-testid="remote-filter-status-all"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('[data-testid="remote-sort-seen"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelectorAll('select[data-testid="remote-sort"]')).toHaveLength(0)
  })
})

// The design note's section 5: the Machines page's strip is the Accounts
// page's height, 43 px, so the two never differ. jsdom lays nothing out, so
// the heights are read from the classes the parts draw with; the Accounts
// page's own box is held in accounts-page.test.tsx.
describe('the header strip, as tall as the Accounts page\'s (section 5)', () => {
  const PX: Record<string, number> = { 'h-6': 24, 'p-0.5': 2, 'py-1.5': 6 }
  const classes = (el: Element) => el.getAttribute('class')!.split(/\s+/)
  const sized = (el: Element, wanted: string[]) => wanted.filter((c) => classes(el).includes(c))

  it('a Segmented, the tallest control either page shows, is the 30 px a strip control stands in; with the strip\'s padding and rule, 43 px', async () => {
    const { Segmented } = await import('../../../src/renderer/components/rows/RowParts')
    const { STRIP_CONTROL_PX, STRIP_CONTROL_HEIGHT, PAGE_STRIP_PX } = await import('../../../src/renderer/components/rows/layout')
    await act(async () => {
      root.render(<Segmented label="Sort" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} value="a" onChange={() => {}} testId="strip-seg" />)
    })
    const group = q('[data-testid="strip-seg"]')!
    const buttons = [...group.querySelectorAll('button')]
    expect(buttons).toHaveLength(2)
    for (const b of buttons) expect(sized(b, ['h-6'])).toEqual(['h-6'])
    expect(sized(group, ['p-0.5', 'border'])).toEqual(['p-0.5', 'border'])
    expect(PX['h-6'] + 2 * PX['p-0.5'] + 2 * 1).toBe(STRIP_CONTROL_PX)
    expect(STRIP_CONTROL_HEIGHT).toBe(`min-h-[${STRIP_CONTROL_PX}px]`)
    expect(2 * PX['py-1.5'] + STRIP_CONTROL_PX + 1).toBe(PAGE_STRIP_PX)
  })

  it('the Machines page stands Refresh in that box, in PageFrame\'s strip: 6 px above and below, a 1 px rule', async () => {
    const { STRIP_CONTROL_HEIGHT } = await import('../../../src/renderer/components/rows/layout')
    await openPage([])
    const box = q('[data-testid="page-strip-controls"]')!
    expect(classes(box)).toContain(STRIP_CONTROL_HEIGHT)
    expect(buttonIn(box, 'Refresh')).toBeDefined()
    // The box, in PageFrame's actions slot, in its strip.
    const strip = box.parentElement!.parentElement!
    expect(sized(strip, ['py-1.5'])).toEqual(['py-1.5'])
    expect(strip.style.borderBottom).toMatch(/^1px solid/)
    expect(strip.textContent).toContain('Machines')
  })
})
