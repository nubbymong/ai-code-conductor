// @vitest-environment jsdom
//
// The menu pins (2.1.3-beta.38, lane MENU38: one menu). Each right-click and
// "..." menu of the app, by its number in the lane's inventory, opened on its
// surface as the app draws it, in each state that changes its items, and read
// line by line: its items in order (the label, then `off` for an item that
// cannot be used now and `on` for a ticked one), its rules (---), its group
// names ([...]) and its blocks ({...}: a row that is not one item). A menu
// moved onto the one part keeps its items, their order and their conditions;
// only its words change, as the lane's table says, so this file's history is
// that table.
//
// PR 1 pins the 20 menus it moves (Services, Sentinel, Accounts, Machines, the
// canvas menus and the notices); the rest join with the PRs that move them.
// 41, the Start session dialog's Account menu, joins with the dialog's move
// off its native dropdown (lane PICKA38).
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '0.0.0-test'

vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn() }))

const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { TabToast } = await import('../../../src/renderer/components/TabToast')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')
const { default: SentinelPanel } = await import('../../../src/renderer/components/sentinel/SentinelPanel')
const { AccountsPage, resetAccountsPageMemory } = await import('../../../src/renderer/components/accounts/AccountsPage')
const { MachinesRow } = await import('../../../src/renderer/components/accounts/bar/MachinesRow')
const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { RunningSection, AccountsSection } = await import('../../../src/renderer/components/machines/BarParts')
const { default: CanvasHistoryControl } = await import('../../../src/renderer/components/CanvasHistoryControl')
const { default: CanvasQueuePopover } = await import('../../../src/renderer/components/CanvasQueuePopover')
const { default: LaunchAckConfirm } = await import('../../../src/renderer/components/LaunchAckConfirm')
const { default: TipCard } = await import('../../../src/renderer/components/TipCard')
const { default: AccountLaunchGate } = await import('../../../src/renderer/components/AccountLaunchGate')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useCanvasTotalsStore } = await import('../../../src/renderer/stores/canvasTotalsStore')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { useTipsStore } = await import('../../../src/renderer/stores/tipsStore')
const { TIPS_LIBRARY } = await import('../../../src/renderer/tips-library')
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { RowTick } = await import('../../../src/renderer/components/switch-account/SwitchRows')
const { resolveIdentityColor } = await import('../../../src/shared/identity-colors')
const { createInitialHealth } = await import('../../../src/shared/service-health')
import type { AccountsPageActions, AccountsPageData } from '../../../src/renderer/components/accounts/model'
import type { AccountMachines } from '../../../src/renderer/components/accounts/machineRows'
import type { CanvasVersion } from '../../../src/shared/canvas'
import type { DiagnosticsSnapshot, HelperHealthSnapshot } from '../../../src/shared/service-health'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import { DAY, NOW as SEED_NOW, ownerSeed, pid, profileKey, registryKey, rid, REGISTRY, type Seed } from './fixtures/accounts-page-seeds'
import type { AccountView } from '../../../src/shared/providers'
import * as M from './machines-harness'
import * as Start from './start-session-harness'
import { PROVIDER_NAMES } from '../../../src/renderer/provider-names'

// --- mounting -------------------------------------------------------------

let root: Root | null = null
let host: HTMLDivElement | null = null

async function settle(times = 6): Promise<void> {
  for (let i = 0; i < times; i++) await act(async () => { await Promise.resolve() })
}
async function draw(ui: React.ReactElement): Promise<void> {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root!.render(ui) })
  await settle()
}
async function press(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('nothing to press')
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  await settle()
}
async function rightClick(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('nothing to right-click')
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })) })
  await settle()
}
const one = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel)
const byTest = (id: string): HTMLElement | null => one(`[data-testid="${id}"]`)

afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  host?.remove()
  root = null
  host = null
  M.unmount()
  document.body.innerHTML = ''
  delete (window as any).electronAPI
  vi.useRealTimers()
})

// --- reading a menu as drawn today ------------------------------------------

/** An item's line: its label, then off and on. */
function itemLine(el: Element, label: string): string {
  const off = el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true
  const on = el.getAttribute('aria-checked') === 'true'
  return [label, off ? 'off' : null, on ? 'on' : null].filter(Boolean).join(' · ')
}
const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
/** The label of an item drawn as its words then a smaller line or a reason: its first text. */
const firstText = (el: Element) => squash(el.childNodes[0]?.textContent)
/** Every menuitem under `menu`, each by `label`. */
const items = (menu: Element, label: (el: Element) => string = (el) => squash(el.textContent)) =>
  Array.from(menu.querySelectorAll('[role="menuitem"]')).map((el) => itemLine(el, label(el)))
/** A menu the one part draws, child by child: a group's name in [ ], with
 *  its data after a dot; a rule as ---; an item by its words (a row drawn as
 *  its own data by its first words), then what is at its end; a block as
 *  `block` reads it. */
const partLines = (menu: Element, block: (el: Element) => string = (el) => `{${squash(el.textContent)}}`) =>
  Array.from(menu.children).map((el) => {
    if (el.getAttribute('role') === 'separator') return '---'
    if (el.classList.contains('svc-ml')) {
      const d = el.querySelector('.svc-ml-d')
      return `[${squash(el.firstElementChild?.textContent)}${d ? ` · ${squash(d.textContent)}` : ''}]`
    }
    if (el.classList.contains('svc-mb')) return block(el.firstElementChild ?? el)
    if (el.classList.contains('svc-mi-why')) return `(${squash(el.textContent)})`
    const words = el.hasAttribute('data-content')
      ? squash((el.querySelector('.svc-mi-l') ?? el.querySelector(':scope > span > span'))?.textContent)
      : squash(el.querySelector('.svc-mi-l')?.textContent)
    const end = squash(el.querySelector('.svc-mi-end')?.textContent)
    return itemLine(el, end ? `${words} ${end}` : words)
  })
/** The items and rules under `menu`, in order. */
const itemsAndRules = (menu: Element, label: (el: Element) => string = firstText) =>
  Array.from(menu.querySelectorAll('[role="menuitem"], [role="separator"]')).map((el) => (el.getAttribute('role') === 'separator' ? '---' : itemLine(el, label(el))))

// --- the words' rules, on every menu the one part draws ----------------------

/** R1-R5 and the refusal rule, read off a menu the one part (ui/ItemMenu.tsx)
 *  draws. Answers what breaks them, one line each. */
function brokenRules(menu: Element): string[] {
  const out: string[] = []
  for (const el of Array.from(menu.querySelectorAll('[role^="menuitem"]'))) {
    const label = squash(el.querySelector('.svc-mi-l')?.textContent ?? el.textContent)
    // A row drawn as its own data (a tab, a config, a canvas) carries names, not words.
    const words = !el.hasAttribute('data-content')
    if (words && /^[a-z]/.test(label) && !/^v\d/.test(label)) out.push(`R1 sentence case: ${label}`)
    if (label.includes('...')) out.push(`R2 the ellipsis character, not three dots: ${label}`)
    if (/[.!?]$/.test(label) && !label.endsWith('…')) out.push(`R4 no sentences: ${label}`)
    if (words && /^(Remove|Delete|End)\b/.test(label) && !el.hasAttribute('data-red')) out.push(`R5 red: ${label}`)
    if (el.getAttribute('aria-disabled') === 'true') {
      const why = squash(document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent)
      if (!why) out.push(`refused with no why: ${label}`)
      else if (why.split(' ').length > 4 || /[.]$/.test(why) || !/^[A-Z0-9]/.test(why)) out.push(`a why is 1 to 4 words, sentence case, no full stop: ${label}: ${why}`)
    }
    if (el.tagName !== 'BUTTON' || el.hasAttribute('disabled')) out.push(`an item is a button, refused by aria-disabled: ${label}`)
  }
  return out
}

// --- fixtures -----------------------------------------------------------------

const NOW = 1_765_200_000_000

function services(over: { restartable?: boolean; helperLead?: boolean } = {}): void {
  const diag: DiagnosticsSnapshot = {
    capturedAt: NOW,
    services: [
      { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: over.restartable === false ? 'stopped' : 'listening', port: 43909, pid: 4242, startedAt: NOW - 5_000_000 },
    ],
    log: [],
    pty: { sessions: [], totals: { activeSessions: 0, bytesFromPty: 0, resizes: 0, desyncs: 0 }, recentEvents: [] },
    watchdog: { activeSessions: 0, waitingSessions: 0, silentSessions: 0, throttle: { stallsLastMin: 0, tickMs: 5000 }, sessions: [] },
  } as unknown as DiagnosticsSnapshot
  const helpers: HelperHealthSnapshot = {
    capturedAt: NOW, since: NOW - 86_400_000, events: [],
    machines: [{ id: 'this-computer', holders: 1, answered: 1, older: 0, held: 1, cpu: 5, mem: 1, up: 1000, started: NOW - 1000, errors: 0, version: [0, 3, 0], readAt: NOW, history: { cpu: [], mem: [] }, linkedAt: NOW, lostAt: null }],
  } as unknown as HelperHealthSnapshot
  const state = over.helperLead ? 'failed' : 'ready'
  ;(window as any).electronAPI = {
    serviceHealth: { get: vi.fn().mockResolvedValue(diag), restart: vi.fn().mockResolvedValue({ ok: true }), onUpdate: vi.fn(() => () => {}), helpers: vi.fn().mockResolvedValue(helpers) },
    machines: {
      status: vi.fn().mockResolvedValue({ id: 'this-computer', name: 'This computer', helper: { state, version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } }),
      runSelfTest: vi.fn().mockResolvedValue({ ok: true, at: NOW }),
      remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn().mockResolvedValue({ ok: true }) },
    },
    debug: { openFolder: vi.fn() },
  }
}

const OK = { ok: true } as const
function accountActions(): AccountsPageActions {
  const f = () => vi.fn(async () => OK)
  return {
    setContext: vi.fn(), saveView: vi.fn(async () => null), deleteView: vi.fn(async () => {}), setThrowaway: vi.fn(async () => null),
    addWith: vi.fn(async () => null), addAccount: vi.fn(), signInAgain: vi.fn(),
    setActive: f(), rename: vi.fn(async () => null), recolour: vi.fn(async () => null),
    makeReviewer: f(), makeDefault: f(), checkSignIn: f(), signOut: f(), remove: f(), setAuthMethod: f(),
    webSignIn: f(), webSignOut: f(), openArtifacts: f(), openTokenomics: vi.fn(), openAccountsSettings: vi.fn(), reload: vi.fn(),
    reconcileSignIn: f(), setAuthBrowser: f(), detectBrowsers: vi.fn(async () => []), webCancel: vi.fn(), goToSession: vi.fn(),
    resolveConflict: f(), signInOnMachine: vi.fn(() => null), adoptOnMachine: vi.fn(), openMachine: vi.fn(),
  } as unknown as AccountsPageActions
}
/** The owner's seed with one registry account changed. */
function withRegistry(n: number, over: Partial<AccountView>): Seed {
  const base = ownerSeed()
  return { ...base, accounts: { ...base.accounts!, accounts: base.accounts!.accounts.map((a) => (a.id === rid(n) ? { ...a, ...over } : a)) } }
}
/** The owner's seed with its primary profile signed out (its sign-in lapsed, as Client C's has): no Sign in again…, and the primary has no Remove. */
function primarySignedOut(): Seed {
  const base = ownerSeed()
  const id = pid('w0rk')
  const p = base.profiles!
  return {
    ...base,
    profiles: {
      ...p,
      auth: { ...p.auth, [id]: { ...p.auth[id]!, refreshTokenExpiresAt: SEED_NOW - DAY } },
      usage: { ...p.usage, [id]: { ...p.usage[id]!, status: 'needs-login', detail: 'session expired' } },
    },
  }
}
async function accounts(open?: string, seed: Seed = ownerSeed()): Promise<void> {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(SEED_NOW)
  resetAccountsPageMemory()
  const { initialOpen: _o, reloadProfiles: _r, ...data } = seed
  await draw(<TabOnScreen shown><AccountsPage data={data as Omit<AccountsPageData, 'now'>} actions={accountActions()} initialOpen={open} /></TabOnScreen>)
}
const accountLine = (key: string) => one(`[data-testid="accounts-row"][data-account-key="${key}"]`)

const cv = (id: string, mode: CanvasVersion['mode'], over: Partial<CanvasVersion> = {}): CanvasVersion => ({
  id, mode, createdAt: '2026-08-24T10:00:00Z',
  source: mode === 'uat' ? { mode: 'uat', distRoot: '/d', entry: 'index.html' } : { mode: 'design', entry: 'index.html' },
  ...over,
} as CanvasVersion)

const tabSession = (id: string, over: Partial<Session> = {}): Session =>
  ({ id, label: `Tab ${id}`, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', ...over } as Session)

// --- the pins -------------------------------------------------------------------

/** jsdom lays nothing out: the tab strip as tab-overflow.test.tsx lays it
 *  out, each tab 150 px in a 400 px strip, while the More tabs pin runs. */
function layTabStrip(): () => void {
  const TAB_W = 150
  const ROW_W = 400
  const isRow = (el: Element) => el.classList?.contains('tab-row')
  const isTab = (el: Element) => (el as HTMLElement).dataset?.tabKey !== undefined
  const indexOf = (el: Element) => Array.from(el.parentElement?.children ?? []).indexOf(el)
  const keys = ['scrollWidth', 'clientWidth', 'offsetLeft', 'offsetWidth'] as const
  const saved = Object.fromEntries(keys.map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k) ?? Object.getOwnPropertyDescriptor(Element.prototype, k)]))
  const rect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return isRow(this) ? this.children.length * TAB_W : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return isRow(this) ? ROW_W : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get() { return isTab(this) ? indexOf(this) * TAB_W : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return isTab(this) ? TAB_W : 0 } })
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Element) {
      if (isRow(this)) return { left: 0, right: ROW_W, top: 0, bottom: 38, width: ROW_W, height: 38, x: 0, y: 0, toJSON() {} }
      if (isTab(this)) { const left = indexOf(this) * TAB_W; return { left, right: left + TAB_W, top: 7, bottom: 38, width: TAB_W, height: 31, x: left, y: 7, toJSON() {} } }
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} }
    },
  })
  return () => {
    for (const k of keys) { delete (HTMLElement.prototype as any)[k]; if (saved[k]) Object.defineProperty(HTMLElement.prototype, k, saved[k]!) }
    if (rect) Object.defineProperty(Element.prototype, 'getBoundingClientRect', rect)
  }
}

/** One menu: its number in the inventory, where it opens, and for each state
 *  that changes its items, how to open it there and the lines it reads. */
interface Pin {
  n: number
  menu: string
  /** A fake the surface needs while the pin runs; returns its undo. */
  setup?: () => () => void
  states: Array<{ state: string; open: () => Promise<Element | null>; read: (menu: Element) => string[]; lines: string[] }>
}

const PINS: Pin[] = [
  {
    n: 11, menu: 'More tabs', setup: layTabStrip,
    states: [{
      state: 'four tabs out of sight',
      open: async () => {
        useSessionStore.setState({ sessions: ['s1', 's2', 's3', 's4', 's5', 's6'].map((id) => tabSession(id)), activeSessionId: 's1', renamingSessionId: null } as never)
        await draw(<TabBar activeView="sessions" openPageTabs={[]} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} />)
        await press(byTest('tab-over'))
        return byTest('tab-over-menu')
      },
      read: (m) => partLines(m),
      lines: ['Tab s3', 'Tab s4', 'Tab s5', 'Tab s6'],
    }],
  },
  { n: 12, menu: 'Tab notice', states: (['plain', 'own items', 'copy first', 'copied'] as const).map((state): Pin['states'][number] => ({
    state,
    open: async () => {
      useSessionStore.setState({ sessions: [tabSession('s1')] } as never)
      usePasteHintStore.setState({ hints: {}, notices: {}, held: {} } as never)
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      await draw(<TabToast sessionId="s1" />)
      await act(async () => {
        usePasteHintStore.getState().notify('s1', {
          text: 'Update failed', tone: 'error', ms: null, copy: 'npm error code EACCES',
          ...(state === 'own items' ? { menu: [{ label: 'Restart without update', run: () => {} }] } : {}),
          ...(state === 'copy first' || state === 'copied' ? { dismissAfterCopy: true } : {}),
        })
      })
      await settle()
      await press(byTest('tab-toast-more'))
      if (state === 'copied') await press(byTest('tab-toast-copy'))
      return byTest('tab-toast-menu')
    },
    read: (m) => partLines(m),
    lines: state === 'plain' ? ['Copy line', '---', 'Dismiss']
      : state === 'own items' ? ['Restart without update', 'Copy line', '---', 'Dismiss']
        : state === 'copy first' ? ['Copy line', '---', 'Dismiss · off', '(Copy first)']
          : ['Copied', '---', 'Dismiss'],
  })) },
  {
    n: 14, menu: 'The conversation caret of a tab header',
    states: [{
      state: 'a tab on this computer',
      open: async () => {
        ;(window as any).electronAPI = { accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) }, pty: { kill: vi.fn() } }
        const s = { id: 's1', label: 'api-server', workingDirectory: 'C:/proj', model: '', color: '#ff0000', status: 'idle', createdAt: 1, sessionType: 'local', provider: REGISTRY } as unknown as Session
        useSessionStore.setState({ sessions: [s], activeSessionId: s.id, isRestoring: false } as never)
        await draw(<SessionHeader session={s} />)
        await press(one('[aria-label="Restart this session"]'))
        return one('[role="menu"][aria-label="Restart this session"]')
      },
      read: (m) => partLines(m),
      lines: ['Pick a conversation…'],
    }],
  },
  {
    n: 24, menu: 'Services head',
    states: [{
      state: 'open',
      open: async () => { services(); await draw(<ConductorServicesPanel open onClose={() => {}} />); await press(byTest('services-panel-menu')); return one('[data-item-menu]') },
      read: (m) => items(m),
      lines: ['Copy report', 'Open logs'],
    }],
  },
  {
    n: 25, menu: 'Service row',
    states: (['running', 'stopped'] as const).map((state) => ({
      state,
      open: async () => {
        services({ restartable: state === 'running' })
        await draw(<ConductorServicesPanel open onClose={() => {}} />)
        await press(one('.svc-tray [aria-haspopup="menu"]'))
        return one('[data-item-menu]')
      },
      read: (m: Element) => items(m),
      lines: state === 'running' ? ['Restart', 'Show log', 'Copy report'] : ['Restart · off', 'Show log', 'Copy report'],
    })),
  },
  {
    n: 26, menu: 'Helper card',
    states: (['ready', 'failed', 'ready, no machine page'] as const).map((state) => ({
      state,
      open: async () => {
        services({ helperLead: state === 'failed' })
        await draw(<ConductorServicesPanel open onClose={() => {}} {...(state === 'ready, no machine page' ? {} : { onOpenMachine: () => {} })} />)
        await press(one('.svc-cards [aria-haspopup="menu"]'))
        return one('[data-item-menu]')
      },
      read: (m: Element) => items(m),
      lines: state === 'ready' ? ['Check now', 'Open machine', 'Show log', 'Copy report']
        : state === 'failed' ? ['Start', 'Open machine', 'Show log', 'Copy report']
          : ['Check now', 'Show log', 'Copy report'],
    })),
  },
  {
    n: 27, menu: 'Sentinel head',
    states: [{
      state: 'open',
      open: async () => {
        ;(window as any).electronAPI = { sentinel: { rerun: vi.fn(async () => {}), setStatus: vi.fn(async () => {}) }, debug: { openFolder: vi.fn() } }
        act(() => useSentinelStore.setState({ snap: null, panelOpen: true, focus: null } as never))
        await draw(<SentinelPanel open onClose={() => {}} inUse={[]} />)
        await press(byTest('sentinel-panel-menu'))
        return one('[data-item-menu]')
      },
      read: (m) => items(m),
      lines: ['Copy report', 'Open logs'],
    }],
  },
  {
    n: 28, menu: 'Account card',
    states: ([['the primary profile', profileKey('w0rk')], ['a registry account', registryKey(1)], ['a throwaway', registryKey(1)]] as const).map(([state, key]) => ({
      state,
      open: async () => { await accounts(undefined, state === 'a throwaway' ? withRegistry(1, { throwaway: true, throwawayUntil: '2026-12-20' } as Partial<AccountView>) : ownerSeed()); await rightClick(accountLine(key)); return byTest('accounts-line-menu') },
      read: (m: Element) => items(m),
      lines: state === 'the primary profile' ? ['Open details', 'Rename…', 'Mark as throwaway']
        : state === 'a registry account' ? ['Open details', 'Rename…', 'Make inactive', 'Mark as throwaway']
          : ['Open details', 'Rename…', 'Make inactive', 'Unmark throwaway'],
    })),
  },
  {
    n: 29, menu: 'Account details',
    states: ([
      ['the primary profile', profileKey('w0rk')], ['another profile', profileKey('stud10')], ['a registry account', registryKey(1)],
      ['a registry account signed in outside the app', registryKey(1)], ['one of them, inactive', registryKey(1)],
    ] as const).map(([state, key]) => ({
      state,
      open: async () => {
        // Signed in outside the app (the CLI's own sign-in): signing it out asks first, and so does archiving it.
        const outside = { external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only', isProviderDefault: false } as Partial<AccountView>
        const seed = state === 'a registry account signed in outside the app' ? withRegistry(1, outside)
          : state === 'one of them, inactive' ? withRegistry(1, { ...outside, lifecycle: 'inactive' })
            : ownerSeed()
        await accounts(key, seed)
        await press(byTest('accounts-bar-menu'))
        return byTest('accounts-bar-menu-menu')
      },
      read: (m: Element) => itemsAndRules(m),
      lines: state === 'the primary profile' ? ['Sign in again…']
        : state === 'another profile' ? ['Sign in again…', 'Make reviewer', '---', 'Remove…']
          : state === 'a registry account' ? ['Make reviewer', `Sign out of ${PROVIDER_NAMES[REGISTRY]}`]
            : state === 'a registry account signed in outside the app' ? ['Make default', '---', `Sign ${PROVIDER_NAMES[REGISTRY]} out on this computer…`]
              : ['Archive…', '---', `Sign ${PROVIDER_NAMES[REGISTRY]} out on this computer…`],
    })),
  },
  {
    n: 30, menu: "An account's machines",
    states: [{
      state: 'two offers',
      open: async () => {
        const machines: AccountMachines = {
          rows: [], count: 0,
          offers: [
            { did: 'd1', name: 'lab-box', state: 'not-signed-in', action: 'sign-in', label: 'Sign in on lab-box', word: null },
            { did: 'd2', name: 'mac-studio', state: 'other-account', action: 'adopt', label: 'Adopt on mac-studio', word: 'Other account' },
          ],
        } as unknown as AccountMachines
        await draw(<MachinesRow accountKey="k" machines={machines} onSignIn={() => {}} onAdopt={() => {}} />)
        await press(byTest('accounts-machines-menu'))
        return byTest('accounts-machines-menu-menu')
      },
      read: (m) => items(m, firstText),
      lines: ['Sign in on lab-box', 'Adopt on mac-studio'],
    }],
  },
  {
    n: 31, menu: 'Machine bar head',
    states: (['no tabs', 'two tabs open'] as const).map((state) => ({
      state,
      open: async () => {
        M.install({ remote: M.remoteState([M.machine({ did: '1'.repeat(32), inUse: state === 'no tabs' ? 0 : 2 })]) })
        await M.mount(<MachinesPage active />)
        await M.click(M.$('remote-machine'))
        await M.click(M.$('machines-bar-menu'))
        return M.$('machines-bar-menu-menu')
      },
      read: (m: Element) => items(m, firstText),
      lines: state === 'no tabs' ? ['Remove…'] : ['Remove… · off'],
    })),
  },
  {
    n: 32, menu: "A machine's session row",
    states: (['free', 'busy', 'no tab'] as const).map((state) => ({
      state,
      open: async () => {
        const row = { key: 'r1', name: 'build watcher', inTab: state !== 'no tab', word: '', ...(state === 'no tab' ? {} : { goTo: () => {} }), reattach: () => {}, end: () => {} }
        await draw(<RunningSection machine="build-box" rows={[row as never]} empty="No sessions" busy={state === 'busy'} testId="pin-running" />)
        await press(byTest('pin-running-menu'))
        return byTest('pin-running-menu-menu')
      },
      read: (m: Element) => items(m, firstText),
      lines: state === 'free' ? ['Go to tab', 'Re-attach', 'End…']
        : state === 'busy' ? ['Go to tab · off', 'Re-attach · off', 'End… · off']
          : ['Re-attach', 'End…'],
    })),
  },
  {
    n: 33, menu: 'Accounts section',
    states: [{
      state: 'open',
      open: async () => {
        await draw(<AccountsSection machine="build-box" rows={[]} open={false} onToggle={() => {}} onOpenAccounts={() => {}} onOpenAccount={() => {}} busy={false} testId="pin-accounts" />)
        await press(byTest('pin-accounts-menu'))
        return byTest('pin-accounts-menu-menu')
      },
      read: (m) => items(m, firstText),
      lines: ['Open Accounts'],
    }],
  },
  {
    n: 34, menu: 'Account row',
    states: (['signed in there', 'in use', 'busy', 'this computer', "the machine's own sign-in"] as const).map((state) => ({
      state,
      open: async () => {
        const row = { key: 'claude:p1', provider: 'claude', id: 'p1', name: 'Work', state: state === "the machine's own sign-in" ? 'machine-own' : 'signed-in-here', role: null, inUse: state === 'in use' ? 1 : 0, signOut: state !== 'this computer', signedIn: true }
        await draw(<AccountsSection machine="build-box" rows={[row as never]} open onToggle={() => {}} onOpenAccounts={() => {}} onOpenAccount={() => {}} onSignOut={async () => 'done' as const} busy={state === 'busy'} testId="pin-accounts" />)
        await press(byTest('pin-accounts-row-menu'))
        return byTest('pin-accounts-row-menu-menu')
      },
      read: (m: Element) => items(m, firstText),
      lines: state === 'signed in there' ? ['Open in Accounts', 'Sign out']
        : state === 'this computer' ? ['Open in Accounts']
          : state === "the machine's own sign-in" ? ['Open in Accounts', 'Sign out…']
            : ['Open in Accounts', 'Sign out · off'],
    })),
  },
  {
    n: 35, menu: 'Other machines',
    states: [{
      state: 'open',
      open: async () => {
        M.install({ remote: M.remoteState([]) })
        await M.mount(<MachinesPage active />)
        await M.click(M.$('remote-machines-more'))
        return M.$('remote-machines-more-menu')
      },
      read: (m) => items(m, firstText),
      lines: ['How it works'],
    }],
  },
  {
    n: 36, menu: 'Fill from config',
    states: [{
      state: 'three saved configs',
      open: async () => {
        M.install({ remote: M.remoteState([], { addMachines: [
          { target: 'ops@lab-host.lan:2222', host: 'lab-host.lan', user: 'ops', port: 2222, configs: [{ configId: 'cfg-lab', label: 'Lab host' }, { configId: 'cfg-lab-2', label: 'Lab host (logs)' }] },
          { target: 'dev@build-box.lan:22', host: 'build-box.lan', user: 'dev', port: 22, configs: [{ configId: 'cfg-build', label: 'Build box' }] },
        ] as never }) })
        await M.mount(<MachinesPage active />)
        await M.click(M.$('remote-add'))
        await M.click(M.$('machines-add-fill'))
        return M.$('machines-add-fill-menu')
      },
      read: (m) => items(m, (el) => squash(el.querySelector('[data-copy="data"]')?.textContent)),
      lines: ['Lab host', 'Lab host (logs)', 'Build box'],
    }],
  },
  {
    n: 37, menu: 'Canvas history',
    states: [{
      state: 'a plan run with a withdrawn version, and a mockup',
      open: async () => {
        const versions = [
          cv('v1', 'plan'), cv('v2', 'plan', { verdict: { state: 'withdrawn', at: '2026-08-24T10:00:00Z' } as never }), cv('v3', 'plan'),
          cv('v4', 'design', { artifact: 'mockup' } as never),
        ]
        await draw(<CanvasHistoryControl versions={versions} activeVersionId="v3" onSelectVersion={() => {}} onArchive={() => {}} onDelete={() => {}} />)
        await press(byTest('canvas-history-button'))
        return byTest('canvas-history-popover')
      },
      read: (m) => partLines(m, (el) => `{${squash(el.querySelector('[data-testid="canvas-history-artifact-label"]')?.textContent)} | ${Array.from(el.querySelectorAll('[data-testid^="canvas-history-"]:not([data-testid="canvas-history-artifact-label"])')).map((b) => squash(b.textContent)).join(' | ')}}`),
      lines: ['[Versions · Plan]', 'v3 · on', 'v1', 'Show withdrawn 1', '[Other artifacts]', '{Mockup | Archive | Delete…}'],
    }],
  },
  {
    n: 38, menu: 'Canvas queue',
    states: (['nothing waiting', 'a review and a canvas to resume'] as const).map((state) => ({
      state,
      open: async () => {
        useSessionStore.setState({ sessions: [tabSession('s1')] } as never)
        useCanvasTotalsStore.setState({ bySessionId: state === 'nothing waiting' ? {} : { s1: {
          queueRows: [{ canvasId: 'c1', kind: 'review', title: 'Plan', at: NOW, onActive: false }],
          resumableRows: [{ canvasId: 'c2', title: 'Old plan', kind: 'plan', noteCount: 2, lastRenderedAt: NOW }],
          unknown: 0,
        } } } as never)
        const trigger = document.createElement('button')
        document.body.appendChild(trigger)
        await draw(<CanvasQueuePopover sessionId="s1" at={trigger} onClose={() => {}} />)
        return byTest('canvas-queue-popover')
      },
      read: (m: Element) => partLines(m, (el) => `{${squash(el.querySelector('span.truncate')?.textContent)} | ${Array.from(el.querySelectorAll('button')).map((b) => squash(b.textContent)).join(' | ')}}`),
      lines: state === 'nothing waiting' ? ['[Waiting on you]', '[Nothing waiting]'] : ['[Waiting on you]', 'Plan', '[Can be resumed]', '{Old plan | Resume | Dismiss}'],
    })),
  },
  {
    n: 39, menu: 'Launch notice',
    states: (['a session', 'an agent'] as const).map((state) => ({
      state,
      open: async () => {
        useSessionStore.setState({ sessions: [tabSession('s1')] } as never)
        useLaunchAckStore.setState({ queue: [{ requestId: 1, sessionId: 's1', sessionLabel: 'api-server', accountName: 'Work', ...(state === 'an agent' ? { retryAgent: true } : {}), resolve: () => {} }] } as never)
        await draw(<LaunchAckConfirm />)
        await press(byTest('launch-ack-more'))
        return byTest('launch-ack-more-menu')
      },
      read: (m: Element) => partLines(m),
      lines: state === 'a session' ? ['Use another account…', 'Open Accounts'] : ['Open Accounts'],
    })),
  },
  {
    n: 40, menu: 'Tip card',
    states: [{
      state: 'a tip',
      open: async () => {
        const tip = TIPS_LIBRARY.find((t) => !t.requires?.length && !t.excludes?.length)!
        useTipsStore.setState({ tracking: { features: {}, tipsShown: {}, tipsDismissed: {}, tipsActed: {} }, currentTipId: tip.id, silencedUntilRestart: false, isLoaded: true } as never)
        await draw(<TipCard onClose={() => {}} />)
        await press(byTest('tip-card-overflow'))
        return byTest('tip-card-overflow-menu')
      },
      read: (m) => partLines(m),
      lines: ['Silence until restart', 'Never show again'],
    }],
  },
  {
    // An account's row: its name (and role), its weekly share and band (or
    // its state word where the share is), its hours to reset; the ticked row
    // then names the account whose colour its tick is in, as Switch account
    // v3's own tick (RowTick) draws it (accent: the part's default).
    n: 41, menu: 'Start session account', setup: () => () => Start.unseed(),
    states: ([
      ['three accounts, none in use', { accounts: [Start.MAIN, Start.WORK, Start.HOME], others: [] }, ['[Not in use]', 'Work | 10% green | 100h', 'Main (Primary) | 40% green | 50h · on · mauve', 'Home | 70% amber | 20h']],
      ['one in use', { accounts: [Start.MAIN, Start.WORK, Start.HOME] }, ['[Not in use]', 'Work | 10% green | 100h', 'Main (Primary) | 40% green | 50h · on · mauve', '[In use]', 'Home | 70% amber | 20h']],
      ['the selection in the second group', { accounts: [Start.MAIN, Start.WORK, Start.HOME], pin: Start.HOME.id }, ['[Not in use]', 'Work | 10% green | 100h', 'Main (Primary) | 40% green | 50h', '[In use]', 'Home | 70% amber | 20h · on · rose']],
      ['one with no reading', { accounts: [Start.MAIN, { ...Start.WORK, week: undefined }] }, ['[Not in use]', 'Main (Primary) | 40% green | 50h · on · mauve', 'Work | - none | -']],
      // Not signed in here, its last known week still orders it and gives its hours.
      ['one not signed in', { accounts: [Start.MAIN, { ...Start.WORK, signedIn: false }] }, ['[Not in use]', 'Work | Sign in | 100h', 'Main (Primary) | 40% green | 50h · on · mauve']],
      ['one with its setup not done', { accounts: [Start.MAIN, Start.FRESH] }, ['[Not in use]', 'Main (Primary) | 40% green | 50h · on · mauve', 'Fresh | Sign in | -']],
      ['every account inactive', { accounts: [{ ...Start.WORK, active: false }, Start.PARKED] }, ['[Not in use]', 'Work | - none | - · on · lavender', 'Parked | - none | -']],
    ] as Array<[string, import('./start-session-harness').State, string[]]>).map(([state, seat, lines]) => ({
      state,
      open: async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(Start.NOW)
        forgetSwitchListReads()
        Start.seed(seat, () => {})
        await draw(<AccountLaunchGate />)
        await Start.settle()
        await press(byTest('account-launch-select'))
        return byTest('account-launch-menu')
      },
      read: (m: Element) => Array.from(m.children).map((el) => {
        if (el.classList.contains('svc-ml')) return `[${squash(el.firstElementChild?.textContent)}]`
        const role = el.querySelector('[data-testid="switch-row-role"]')
        const pill = el.querySelector('[data-band]')
        const line = itemLine(el, [
          squash(el.querySelector('[data-testid="switch-row-name"]')?.textContent) + (role ? ` (${squash(role.textContent)})` : ''),
          pill ? `${squash(pill.textContent)} ${pill.getAttribute('data-band')}` : squash(el.querySelector('[data-testid$="-state"]')?.textContent),
          squash(el.querySelector('[data-testid$="-reset"]')?.textContent),
        ].join(' | '))
        return el.getAttribute('aria-checked') === 'true' ? `${line} · ${startTickColour(el)}` : line
      }),
      lines,
    })),
  },
]

// 41's tick: the colour key of the test account whose Switch account v3 tick
// (RowTick, drawn here on its own) is the colour of this row's tick; accent
// for the part's default; else the colour as it reads.
const START_KEYS = [Start.MAIN, Start.WORK, Start.HOME, Start.FRESH, Start.PARKED].map((s) => s.colourKey)
function v3TickColour(key: (typeof START_KEYS)[number]): string {
  const at = document.createElement('div')
  const r = createRoot(at)
  act(() => { r.render(<RowTick on colour={resolveIdentityColor(key, 'dark')} />) })
  const colour = (at.querySelector('svg') as unknown as SVGElement).style.color
  act(() => { r.unmount() })
  if (!colour) throw new Error(`RowTick drew no colour for ${key}`)
  return colour
}
function startTickColour(row: Element): string {
  const colour = row.querySelector<SVGElement>('[data-testid="menu-tick"]')?.style.color ?? ''
  if (colour === 'var(--accent)') return 'accent'
  return START_KEYS.find((k) => v3TickColour(k) === colour) ?? (colour || 'no colour')
}

describe('the menu pins', () => {
  it('PR 1 pins its 20 menus and 41 joins them, each once', () => {
    const ns = PINS.map((p) => p.n)
    expect(new Set(ns).size).toBe(ns.length)
    expect(ns.sort((a, b) => a - b)).toEqual([11, 12, 14, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41])
  })

  for (const pin of PINS) {
    describe(`${pin.n} ${pin.menu}`, () => {
      let undo: (() => void) | undefined
      beforeAll(() => { undo = pin.setup?.() })
      afterAll(() => { undo?.() })
      for (const s of pin.states) {
        it(s.state, async () => {
          const menu = await s.open()
          expect(menu, `${pin.n} ${pin.menu} (${s.state}): no menu opened`).not.toBeNull()
          expect(s.read(menu!)).toEqual(s.lines)
          // Every pinned menu is the one part's, and keeps its rules.
          expect(menu!.hasAttribute('data-item-menu'), `${pin.n} ${pin.menu}: drawn by the one menu part`).toBe(true)
          expect(brokenRules(menu!)).toEqual([])
        })
      }
    })
  }
})

// 29 with nothing to offer: the details' "..." stays drawn, greyed (PR 1's
// review round 1, finding 10), and an open menu whose last rare action goes
// in a refresh is shut, not left open on the trigger (the recheck's notes).
describe('29 Account details, with no rare action', () => {
  const page = (seed: Seed, actions: AccountsPageActions) => {
    const { initialOpen: _o, reloadProfiles: _r, ...data } = seed
    return <TabOnScreen shown><AccountsPage data={data as Omit<AccountsPageData, 'now'>} actions={actions} initialOpen={profileKey('w0rk')} /></TabOnScreen>
  }
  async function redraw(ui: React.ReactElement): Promise<void> {
    await act(async () => { root!.render(ui) })
    await settle()
  }

  it('the primary profile signed out has none: its "..." is greyed, not disabled, and a press opens nothing', async () => {
    await accounts(profileKey('w0rk'), primarySignedOut())
    const dots = byTest('accounts-bar-menu')!
    expect(dots.getAttribute('aria-disabled')).toBe('true')
    expect(dots.hasAttribute('disabled')).toBe(false)
    await press(dots)
    expect(byTest('accounts-bar-menu-menu')).toBeNull()
    expect(dots.getAttribute('aria-expanded')).toBe('false')
  })

  it('a refresh that takes the last one away shuts the open menu, and it does not open again by itself when one comes back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(SEED_NOW)
    resetAccountsPageMemory()
    const actions = accountActions()
    await draw(page(ownerSeed(), actions))
    await press(byTest('accounts-bar-menu'))
    expect(byTest('accounts-bar-menu-menu')).not.toBeNull()
    // Its sign-in lapses: Sign in again… goes, and the primary has no Remove.
    await redraw(page(primarySignedOut(), actions))
    expect(byTest('accounts-bar-menu-menu')).toBeNull()
    expect(byTest('accounts-bar-menu')!.getAttribute('aria-disabled')).toBe('true')
    expect(byTest('accounts-bar-menu')!.getAttribute('aria-expanded')).toBe('false')
    // Signed in again: Sign in again… is back, and the menu stays shut until the "..." is pressed.
    await redraw(page(ownerSeed(), actions))
    expect(byTest('accounts-bar-menu')!.hasAttribute('aria-disabled')).toBe(false)
    expect(byTest('accounts-bar-menu-menu')).toBeNull()
    expect(byTest('accounts-bar-menu')!.getAttribute('aria-expanded')).toBe('false')
  })
})
