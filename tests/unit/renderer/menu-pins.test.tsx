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
// canvas menus and the notices); PR 2 the sidebar's (1 to 9), a tab's (10),
// the terminal's (13) and the Model pill's (15); the rest join with the PRs
// that move them. 41, the Start session dialog's Account menu, joins with the
// dialog's move off its native dropdown (lane PICKA38).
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
// The sidebar (PR 2's menus 2, 3, 5, 6 and 9) reads these at start.
vi.mock('../../../src/renderer/stores/insightsStore', () => ({ useInsightsStore: (sel: any) => sel({ status: null, statusMessage: null }) }))
vi.mock('../../../src/renderer/stores/cloudAgentStore', () => ({ useCloudAgentStore: (sel: any) => sel({ agents: [] }) }))
vi.mock('../../../src/renderer/stores/conductorMcpStore', () => ({ useConductorMcpStore: (sel: any) => sel({ browserRunning: false, serverRunning: true }) }))
vi.mock('../../../src/renderer/stores/appMetaStore', () => {
  const STATE = { meta: { hasCreatedFirstConfig: true, firstRunCardDismissed: true }, update: () => {} }
  const useAppMetaStore: any = (sel: any) => sel(STATE)
  useAppMetaStore.getState = () => STATE
  return { useAppMetaStore }
})
vi.mock('../../../src/renderer/components/SessionDialog', () => ({ default: () => null }))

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

// PR 2's surfaces: the sidebar's menus, a tab's, the terminal's and the Model pill's.
const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { default: QuickStartPanel } = await import('../../../src/renderer/components/sidebar/QuickStartPanel')
const { default: AskConductorDock } = await import('../../../src/renderer/components/sidebar/AskConductorDock')
const { default: RemoteResumableSection } = await import('../../../src/renderer/components/sidebar/RemoteResumableSection')
const { default: SessionContextMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { default: TerminalContextMenu } = await import('../../../src/renderer/components/TerminalContextMenu')
const { ItemMenu } = await import('../../../src/renderer/components/ui/ItemMenu')
const { modelMenu } = await import('../../../src/renderer/components/modelMenu')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { switchAccountItems } = await import('../../../src/renderer/utils/switchAccountItems')
const { modelGroupsFromRegistry, effortsForModel, isModelActive } = await import('../../../src/renderer/lib/claude-cli-options')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { chatgptSignIn } = await import('./accounts-snapshot-harness')
import type { ModelRegistry } from '../../../src/shared/model-registry'

// PR 3's surfaces: the command bar's menus (16-22) and Snap's (23).
const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')
const { default: ScreenshotButton } = await import('../../../src/renderer/components/ScreenshotButton')
const { useCommandStore } = await import('../../../src/renderer/stores/commandStore')
const { useCommandBarStore, coerceCommandBarUi } = await import('../../../src/renderer/stores/commandBarStore')
/** The setup's window.electronAPI (tests/unit/setup.ts), kept before a test takes it away: the bar's tools read it. */
const SETUP_API = (window as any).electronAPI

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

// --- PR 2's reading: one reader for a menu drawn by hand and for the part -----

/** An item's line, PR 2's: its words, its keys, then off, on and red. */
const fullLine = (words: string, f: { keys?: string; off?: boolean; on?: boolean; red?: boolean }) =>
  [words, f.keys || null, f.off ? 'off' : null, f.on ? 'on' : null, f.red ? 'red' : null].filter(Boolean).join(' · ')
/** An account row of Switch account: its name, its share, its hours. */
const accountRow = (el: Element) => ['switch-row-name', 'week', 'reset'].map((t) => squash(el.querySelector(`[data-testid$="${t}"]`)?.textContent)).join(' ')

/** An item of a menu drawn by hand: its words (a Model pill row's hint in
 *  brackets after them), the key or digit drawn at its end. */
function handItem(b: HTMLButtonElement): string {
  const spans = Array.from(b.children).filter((c) => c.tagName === 'SPAN')
  const text = squash(Array.from(b.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '))
  const col = b.querySelector(':scope > div.flex-col')
  let words = squash(b.textContent)
  let keys = ''
  if (b.querySelector('[data-testid="switch-row-name"]')) words = accountRow(b)
  else if (col) {
    const hint = squash(col.children[1]?.textContent)
    words = squash(col.children[0]?.textContent) + (hint ? ` (${hint})` : '')
    keys = squash(Array.from(b.querySelectorAll(':scope > span > span')).find((s) => /^\d$/.test(squash(s.textContent)))?.textContent)
  } else if (text) { words = text; keys = squash(spans.map((s) => s.textContent).join(' ')) }
  else if (spans.length >= 2) { words = squash(spans[0].textContent); keys = squash(spans[1].textContent) }
  return fullLine(words, {
    keys,
    // The Model pill greys a level the model does not take, and sets nothing else.
    off: b.disabled || b.getAttribute('aria-disabled') === 'true' || b.style.color === 'var(--text-muted)',
    on: b.getAttribute('aria-checked') === 'true' || !!col?.parentElement?.textContent?.includes(String.fromCodePoint(0x2713)),
    red: b.style.color.includes('status-danger'),
  })
}
/** A menu drawn by hand, child by child: a line on top of a box as ---; a
 *  group's name (small capitals, a list's head, a picker's section) as [..];
 *  a line that is not an item as (..); a field as {its placeholder | its
 *  buttons}; an item as handItem reads it; the rows of a list it holds
 *  open (Switch account) after "> ". */
function handLines(menu: Element): string[] {
  const out: string[] = []
  const walk = (el: Element, pre: string) => {
    for (const c of Array.from(el.children) as HTMLElement[]) {
      if (c.tagName.toLowerCase() === 'svg') continue
      if (c.tagName === 'BUTTON') { out.push(pre + handItem(c as HTMLButtonElement)); continue }
      if (c.getAttribute('role') === 'separator' || /(^|\s)border-t(\s|$)/.test(c.className) || c.style.borderTop) out.push(pre + '---')
      const field = c.querySelector(':scope > input')
      if (field) { out.push(pre + `{${field.getAttribute('placeholder')} | ${Array.from(c.querySelectorAll('button')).map((b) => squash(b.textContent)).join(' | ')}}`); continue }
      if (!c.querySelector('button, input')) {
        const t = squash(Array.from(c.childNodes).map((n) => n.textContent).join(' '))
        const head = /uppercase/.test(c.className) || /-head$/.test(c.dataset.testid ?? '') || !!c.querySelector(':scope > span.font-medium')
        if (t) out.push(pre + (head ? `[${t}]` : `(${t})`))
        continue
      }
      walk(c, c.dataset.testid === 'session-ctx-switch-list' ? '> ' : pre)
    }
  }
  walk(menu, '')
  return out
}
/** A menu the one part draws, child by child, in the same words as handLines;
 *  a layer it holds open (a submenu) after "> ". */
function partMenuLines(menu: Element, pre = ''): string[] {
  const out: string[] = []
  for (const el of Array.from(menu.children) as HTMLElement[]) {
    if (el.getAttribute('role') === 'separator') out.push(pre + '---')
    else if (el.getAttribute('role') === 'menu') out.push(...partMenuLines(el, '> '))
    else if (el.classList.contains('svc-ml')) {
      const d = el.querySelector('.svc-ml-d')
      out.push(pre + `[${squash(el.firstElementChild?.textContent)}${d ? ` · ${squash(d.textContent)}` : ''}]`)
    } else if (el.classList.contains('svc-mb')) {
      const field = el.querySelector('input')
      out.push(pre + (field ? `{${field.getAttribute('placeholder')} | ${Array.from(el.querySelectorAll('button')).map((b) => squash(b.textContent)).join(' | ')}}` : `{${squash(el.textContent)}}`))
    } else if (el.classList.contains('svc-mi-why')) out.push(pre + `(${squash(el.textContent)})`)
    else if (el.tagName === 'BUTTON') {
      // A row's second line (a model's Latest Opus) as (..) after its label.
      const sub = squash(el.querySelector('.svc-mi-2 > .svc-mi-sub')?.textContent)
      const words = el.querySelector('[data-testid="switch-row-name"]') ? accountRow(el) : squash(el.querySelector('.svc-mi-l')?.textContent) + (sub ? ` (${sub})` : '')
      const end = squash(el.querySelector('.svc-mi-end')?.textContent)
      out.push(pre + fullLine(end ? `${words} ${end}` : words, {
        keys: squash(el.querySelector('.svc-mi-keys')?.textContent),
        off: el.getAttribute('aria-disabled') === 'true', on: el.getAttribute('aria-checked') === 'true', red: el.hasAttribute('data-red'),
      }))
    }
  }
  return out
}
/** A command bar menu drawn by hand (command-bar/menus.tsx's Menu), child by
 *  child, in partMenuLines' words: its header as a group's name with its data
 *  ([title · sub]); an item by its words, then a hint that is not a key and
 *  the place mark as its data, then a key hint (Ctrl+click); a rule as ---; a
 *  line that is not an item as (..); an open submenu's lines after "> " (one
 *  that holds no item, a picker, as {its text}). */
function barHandLines(menu: Element, pre = ''): string[] {
  const out: string[] = []
  for (const c of Array.from(menu.children) as HTMLElement[]) {
    const title = c.querySelector(':scope > [data-testid="menu-title"]')
    if (title) {
      const sub = squash(c.querySelector(':scope > [data-testid="menu-sub"]')?.textContent)
      out.push(pre + `[${squash(title.textContent)}${sub ? ` · ${sub}` : ''}]`)
      continue
    }
    if (c.classList.contains('h-px')) { out.push(pre + '---'); continue }
    const b = c.querySelector<HTMLButtonElement>(':scope > button')
    if (!b) { const t = squash(c.textContent); if (t) out.push(pre + `(${t})`); continue }
    const hint = squash(b.querySelector('span.font-mono')?.textContent)
    const keys = /^(Ctrl|Alt|Shift|Cmd)\+/.test(hint) ? hint : ''
    const end = [keys ? '' : hint, squash(b.querySelector('.cb-mi-mark')?.textContent)].filter(Boolean).join(' ')
    const label = b.querySelector('span.flex-1')
    // A part of the words drawn as its own element (a count, a section's name) stands apart from them.
    const words = squash(Array.from(label?.childNodes ?? []).map((n) => (n.nodeType === 3 ? n.textContent : ` ${n.textContent} `)).join(''))
    out.push(pre + fullLine(end ? `${words} ${end}` : words, { keys, off: b.getAttribute('aria-disabled') === 'true', on: b.getAttribute('aria-checked') === 'true', red: b.style.color.includes('status-danger') }))
    const sub = c.querySelector(':scope > [role="menu"]')
    if (sub) out.push(...(sub.querySelector('[role^="menuitem"]') ? barHandLines(sub, '> ') : [`> {${squash(sub.textContent)}}`]))
  }
  return out
}
/** PR 2's reader, and PR 3's: a menu drawn by hand (today: the command bar's
 *  by its Menu, Snap's by none) or by the one part. */
const menuLines = (menu: Element) => (menu.hasAttribute('data-item-menu') ? partMenuLines(menu) : menu.getAttribute('role') === 'menu' ? barHandLines(menu) : handLines(menu))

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

// --- PR 2's fixtures ----------------------------------------------------------

/** The menu an item is in: the part's, or one drawn by hand (its role, its
 *  fixed box, or the box it opens over). */
const menuAround = (el: Element | null | undefined): Element | null => el?.closest('[data-item-menu], [role="menu"], .fixed:not(.inset-0), .absolute') ?? null
/** An item found by its words, in any case: for a menu with no test id. */
const itemByText = (re: RegExp): HTMLElement | null => Array.from(document.querySelectorAll<HTMLElement>('button')).find((b) => re.test(squash(b.textContent))) ?? null
const sideCfg = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, label: `cfg ${id}`, workingDirectory: 'C:\\w', color: '#fff', sessionType: 'local', provider: 'claude', ...over }) as never
/** The sidebar, on its Saved or its Running tab, with these configs and sessions. */
async function sidebar(s: { configs: unknown[]; groups?: unknown[]; sections?: unknown[]; sessions?: Session[]; tab?: 'saved' | 'running'; settings?: Record<string, unknown> }): Promise<void> {
  ;(window as any).electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') }, pty: { kill: () => {} } }
  useConfigStore.setState({ groups: s.groups ?? [], sections: s.sections ?? [], configs: s.configs } as never)
  useSessionStore.setState({ sessions: s.sessions ?? [], activeSessionId: s.sessions?.[0]?.id ?? null } as never)
  useSettingsStore.setState((st: any) => ({ isLoaded: true, settings: { ...st.settings, sidebarCompact: false, claudeEnabled: true, ...s.settings } }) as never)
  await draw(<Sidebar currentView="sessions" onViewChange={() => {}} />)
  await press(byTest(`panel-tab-${s.tab ?? 'saved'}`))
}
const configRow = (id: string) => one(`[data-config-id="${id}"]`)
const GROUPS = [{ id: 'g1', name: 'Backend' }, { id: 'g2', name: 'Frontend' }]
const SECTIONS = [{ id: 's1', name: 'Work' }, { id: 's2', name: 'Home' }]
/** A sidebar session of config `configId`. */
const sideSession = (id: string, configId: string, over: Partial<Session> = {}) => tabSession(id, { configId, provider: 'claude', ...over } as Partial<Session>)

/** The session menu (1) as the sidebar hands it its values. */
const sessionMenuProps = (over: Record<string, unknown> = {}) => ({
  x: 40, y: 40, session: sideSession('s1', 'a'), hasGroup: false,
  onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {}, onDismiss: () => {},
  configPinned: false, onPinConfig: () => {},
  watchdogChecks: { rateLimit: true, overload: true, safeguard: false }, onToggleWatchdogCheck: () => {},
  onOpenArtifacts: () => {}, onAuthenticateWeb: () => {}, onSignInCode: () => {},
  hasWebSession: false, codeSignedIn: false,
  ...over,
})
async function sessionMenu(over: Record<string, unknown> = {}): Promise<Element | null> {
  useSettingsStore.setState((st: any) => ({ settings: { ...st.settings, sidebarCompact: false } }) as never)
  await draw(<SessionContextMenu {...(sessionMenuProps(over) as any)} />)
  return menuAround(itemByText(/^rename/i))
}
/** The owner's seed, read as the Switch account list reads it (switch-account-dialog.test.tsx). */
function switchAccounts(): () => void {
  const seed = ownerSeed()
  useAccountProfilesStore.setState({ profiles: seed.profiles!.list } as never)
  useProviderAccountsStore.setState({ snapshot: seed.accounts, loaded: true } as never)
  return () => {
    useAccountProfilesStore.setState({ profiles: [] } as never)
    useProviderAccountsStore.setState({ snapshot: null, loaded: false } as never)
  }
}
async function switchMenu(): Promise<Element | null> {
  const seed = ownerSeed()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(SEED_NOW)
  forgetSwitchListReads()
  ;(window as any).electronAPI = {
    accountProfiles: { authInfo: vi.fn(async () => Object.values(seed.profiles!.auth)), list: vi.fn(async () => seed.profiles!.list), credentialStamp: vi.fn(async () => null), refreshIdentity: vi.fn(async () => null) },
    accountUsage: { lastKnown: vi.fn(async () => Object.values(seed.profiles!.usage)), fetchOne: vi.fn(async () => null) },
    accounts: { usageHistory: vi.fn(async () => []), sessions: vi.fn(async () => []) },
  }
  const session = sideSession('s1', 'a', { profileId: pid('w0rk'), label: 'web-app' })
  useSessionStore.setState({ sessions: [session] } as never)
  const items = switchAccountItems(session, { profiles: useAccountProfilesStore.getState().profiles, aliases: {}, snapshot: useProviderAccountsStore.getState().snapshot })
  return sessionMenu({ session, canSwitchAccount: true, switchItems: items, onSwitchAccount: () => {}, watchdogChecks: undefined, onPinConfig: undefined, onOpenArtifacts: undefined, onAuthenticateWeb: undefined, onSignInCode: undefined })
}

/** A small registry for the Model pill (15): two models of one family, one of another. */
const PILL_REGISTRY = {
  models: [
    { id: 'claude-opus-4-8', patterns: ['claude-opus-4-8'], aliases: ['opus'], family: 'opus', label: 'Opus 4.8', efforts: ['low', 'medium', 'high', 'max'] },
    { id: 'claude-opus-4-5', patterns: ['claude-opus-4-5'], family: 'opus', label: 'Opus 4.5', efforts: ['medium', 'high'] },
    { id: 'claude-haiku-4-5', patterns: ['claude-haiku-4-5'], aliases: ['haiku'], family: 'haiku', label: 'Haiku 4.5', efforts: ['low'] },
  ],
  families: { opus: { label: 'Opus', color: '#cba6f7' }, haiku: { label: 'Haiku', color: '#94e2d5' } },
  effortLevels: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }, { value: 'max', label: 'Max' }],
  dropdown: [{ value: 'opus', label: 'Opus', hint: 'Latest Opus' }, { value: 'haiku', label: 'Haiku' }],
} as unknown as ModelRegistry
/** The Model pill's sections as the status strip builds them (SessionStatusStrip.tsx). */
function pillSections(running: string, lastEffort: string | null) {
  return [
    ...modelGroupsFromRegistry(PILL_REGISTRY).map((g) => ({ title: g.title, items: g.items.map((m) => ({ ...m, active: isModelActive(m.value, running, PILL_REGISTRY) })) })),
    { title: 'Effort', items: effortsForModel(PILL_REGISTRY, running).map((e) => ({ ...e, active: e.value === lastEffort })) },
  ]
}

// --- PR 3's fixtures: the command bar, with the app's own stores ---------------

/** A Global prompt with no arguments; a Global prompt with arguments, in the
 *  Global section Tools; a Session command for the partner shell. */
const BAR_PROMPT = { id: 'g1', label: 'Fix', prompt: 'fix it', scope: 'global', kind: 'prompt' }
const BAR_ARGS = { id: 'g2', label: 'Explain', prompt: 'explain', scope: 'global', kind: 'prompt', defaultArgs: ['--all'], sectionId: 'sg' }
const BAR_SHELL = { id: 'c1', label: 'Build', prompt: 'npm run build', scope: 'config', configId: 'cfg', kind: 'shell', target: 'partner' }
const BAR_PAGE = { id: 'p1', label: 'Docs', scope: 'global', kind: 'page', pageUrl: 'https://example.com/docs' }
const BAR_SECTIONS = [{ id: 'sg', name: 'Tools', scope: 'global', color: '#A6E3A1' }, { id: 'sc', name: 'Deploy', scope: 'config', configId: 'cfg' }]
/** A session on another machine (its partner has two places). */
const FAR = { sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '/srv/app' } }
/** The command bar of tab s-1 (config cfg, unless `noConfig`), its stores set as given. */
async function commandBar(s: { commands?: unknown[]; sections?: unknown[]; bar?: Record<string, unknown>; session?: Record<string, unknown>; props?: Record<string, unknown>; noConfig?: boolean } = {}): Promise<void> {
  ;(window as any).electronAPI = {
    ...SETUP_API,
    pty: { write: vi.fn(), submitPrompt: vi.fn(async () => ({ outcome: 'sent' })) },
    credentials: { save: vi.fn(async () => true), delete: vi.fn(async () => true) },
    notes: { list: vi.fn(async () => []), load: vi.fn(async () => ''), save: vi.fn(async () => true), delete: vi.fn(async () => true) },
    ssh: { onFlowState: vi.fn(() => () => {}), getState: vi.fn(async () => ({ state: 'connected' })) },
  }
  const configId = s.noConfig ? undefined : 'cfg'
  useCommandStore.setState({ commands: s.commands ?? [BAR_PROMPT, BAR_ARGS, BAR_SHELL], sections: s.sections ?? BAR_SECTIONS } as never)
  useCommandBarStore.setState({ state: coerceCommandBarUi(s.bar ?? {}) } as never)
  useSessionStore.setState({ sessions: [tabSession('s-1', { label: 'web-app', provider: 'claude', model: 'sonnet', configId, ...s.session } as Partial<Session>)], activeSessionId: 's-1' } as never)
  await draw(<CommandBar sessionId="s-1" parentSessionId="s-1" configId={configId} partnerEnabled partnerSessionId="s-1-partner" onTogglePartner={() => {}} {...(s.props ?? {})} />)
}
/** The bar's stores as they were, after its pins. */
function barStores(): () => void {
  const commands = useCommandStore.getState()
  const bar = useCommandBarStore.getState().state
  const profiles = useAccountProfilesStore.getState().profiles
  const settings = useSettingsStore.getState().settings
  return () => {
    useCommandStore.setState({ commands: commands.commands, sections: commands.sections } as never)
    useCommandBarStore.setState({ state: bar } as never)
    useAccountProfilesStore.setState({ profiles } as never)
    useSettingsStore.setState({ settings } as never)
    useCanvasTotalsStore.setState({ bySessionId: {} } as never)
  }
}
const chipOf = (id: string) => one(`[data-testid="command-chip"][data-command-id="${id}"]`)
const sectionLabel = (id: string) => one(`[data-testid="command-section-label"][data-section-id="${id}"]`)
/** `lines` with `sub`'s lines, each after "> ", after the line `at`: a submenu open under it. */
function withSub(lines: string[], at: string, sub: string[]): string[] {
  const i = lines.indexOf(at)
  if (i < 0) throw new Error(`withSub: no line "${at}"`)
  return [...lines.slice(0, i + 1), ...sub.map((l) => `> ${l}`), ...lines.slice(i + 1)]
}
/** 16 for Fix, a Global prompt with no arguments. */
const FIX_LINES = ['[Fix · Prompt · Agent · Global]', 'Run', 'Run with arguments… · Ctrl+click · off', 'Send to all sessions…', '---', 'Edit…', 'Duplicate', 'Icon and colour', 'Pin to bar', '---', 'Show in Global', 'Move to section', 'Move', '---', 'Delete… from every config · red']
/** 16 for Explain, a Global prompt with arguments in Tools: it cannot go to every session. */
const EXPLAIN_LINES = ['[Explain · Prompt · Agent · Global · Tools · --all]', 'Run', 'Run with arguments… · Ctrl+click', "Send to all sessions… can't send · off", '(Only a prompt with no arguments can go to every open session.)', ...FIX_LINES.slice(4)]
/** 17's end, after a tool's own items. */
const TOOL_TAIL = ['---', 'Hide this tool', '---', '(Hidden tools come back from Settings → Custom Commands)']
/** 19 for Tools, a Global section of one button. */
const TOOLS_LINES = ['[Tools · section · Global · 1 button]', 'Rename…', 'Colour', '---', 'Collapse to a chip', 'Move', '---', 'Add command to this section…', '---', 'Delete section keeps its 1 · red']
/** 20, one row chosen, Compact view off, nothing hidden. */
const BAR_LINES = ['Add command…', 'Add section…', '---', '● One row — fold the rest', '○ Two rows, then fold', 'Compact view', 'Show hidden tools none · off', '---', 'Manage commands…', 'Hide the command bar', '(comes back from Settings → Custom Commands)']
/** The command menu (16) of chip `id`, opened by a right-click; `sub`, a submenu then pressed open. */
async function commandMenu(id: string, sub?: string): Promise<Element | null> {
  await rightClick(chipOf(id))
  if (sub) await press(byTest(sub))
  return byTest('command-menu')
}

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
  /** Drawn by hand today: the commit that moves it onto the part takes this away. */
  hand?: true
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
  // --- PR 2: the sidebar's menus (1-9), a tab's (10), the terminal's (13) and the Model pill's (15) ---
  {
    n: 1, menu: 'Session row', setup: switchAccounts,
    states: [
      { state: 'a Claude row out of a group, signed in to neither', open: () => sessionMenu(), read: menuLines,
        lines: ['Rename\u2026', 'Pin to Quick Start', '---', '[Watchdog auto-retry]', 'Rate-limit resume \u00b7 on', 'API overload \u00b7 on', 'Safeguard', '---', 'Open artifacts \u00b7 off', '(Not signed in)', 'Sign in to claude.ai\u2026', 'Sign in to Claude Code', '---', 'Close session \u00b7 red'] },
      { state: 'in a group, pinned, signed in to both, a check not available', open: () => sessionMenu({ hasGroup: true, configPinned: true, hasWebSession: true, codeSignedIn: true, watchdogUnavailable: ['safeguard'] }), read: menuLines,
        lines: ['Rename\u2026', 'Unpin from Quick Start', '---', '[Watchdog auto-retry]', 'Rate-limit resume \u00b7 on', 'API overload \u00b7 on', 'Safeguard \u00b7 off', '(Not available)', '---', 'Remove from group \u00b7 red', '---', 'Open artifacts', 'Sign in to claude.ai again\u2026', 'Sign in to Claude Code \u00b7 off', '(Signed in)', '---', 'Close session \u00b7 red'] },
      { state: 'Claude Code not checked', open: () => sessionMenu({ watchdogChecks: undefined, onPinConfig: undefined, codeNotChecked: { label: 'Claude Code not checked', reason: 'The app did not check this account' } }), read: menuLines,
        lines: ['Rename\u2026', '---', 'Open artifacts \u00b7 off', '(Not signed in)', 'Sign in to claude.ai\u2026', 'Sign in to Claude Code \u00b7 off', '(Claude Code not checked)', '---', 'Close session \u00b7 red'] },
      ...(['none', 'active', 'newer'] as const).map((web) => ({
        state: web === 'none' ? 'the other harness, not signed in to chatgpt.com' : web === 'active' ? 'the other harness, signed in to chatgpt.com' : 'the other harness, its chatgpt.com records newer',
        open: () => sessionMenu({ session: sideSession('s1', 'a', { provider: REGISTRY as never }), watchdogChecks: undefined, onPinConfig: undefined, ...chatgptSignIn(web) }),
        read: menuLines,
        lines: ['Rename\u2026', '---',
          ...(web === 'none' ? ['Sign in to chatgpt.com\u2026'] : web === 'active' ? ['Sign in to chatgpt.com again\u2026'] : ['Sign in to chatgpt.com\u2026 \u00b7 off', '(Needs newer app)']),
          '---', 'Close session \u00b7 red'],
      })),
      { state: 'accounts to switch to (Switch account pressed: its layer to the side)', open: async () => { const m = await switchMenu(); await press(byTest('session-ctx-switch')); return m }, read: menuLines,
        lines: ['Rename\u2026', '---', 'Switch account', '> {Not in use}', '> Research 3% 132h', '> Family ~18% 78h', '> Personal 20% 46h', '> Hobby 27% 32h', '> Studio 29% 117h', '> Lab 59% 43h', '> Client A 100% 5h', '> ---', '> {In use}', '> Work 36% 89h \u00b7 on', '> ---', '> Other accounts\u2026', '---', 'Close session \u00b7 red'] },
    ],
  },
  {
    n: 2, menu: 'Config row',
    states: [
      { state: 'a saved config, out of a group and a section', open: async () => { await sidebar({ configs: [sideCfg('a')], groups: GROUPS, sections: SECTIONS }); await rightClick(configRow('a')); return menuAround(byTest('ctx-pin')) }, read: menuLines,
        lines: ['Start', '---', 'Pin to Quick Start', 'Edit\u2026', 'Duplicate', 'Delete \u00b7 red', '---', '[Move to group]', 'Backend', 'Frontend', '---', 'New group\u2026', '---', '[Move to section]', 'Work', 'Home', '---', 'New section\u2026'] },
      { state: 'running', open: async () => { await sidebar({ configs: [sideCfg('a')], groups: GROUPS, sections: SECTIONS, sessions: [sideSession('s1', 'a')] }); await rightClick(configRow('a')); return menuAround(byTest('ctx-pin')) }, read: menuLines,
        lines: ['Open', 'Start another', '---', 'Pin to Quick Start', 'Edit\u2026', 'Duplicate', 'Delete \u00b7 off \u00b7 red', '(Running)', '---', '[Move to group]', 'Backend', 'Frontend', '---', 'New group\u2026', '---', '[Move to section]', 'Work', 'Home', '---', 'New section\u2026'] },
      { state: 'in a group', open: async () => { await sidebar({ configs: [sideCfg('a', { groupId: 'g1' })], groups: GROUPS, sections: SECTIONS }); await rightClick(configRow('a')); return menuAround(byTest('ctx-pin')) }, read: menuLines,
        lines: ['Start', '---', 'Pin to Quick Start', 'Edit\u2026', 'Duplicate', 'Delete \u00b7 red', '---', '[Move to group]', 'Remove from group \u00b7 red', 'Frontend', '---', 'New group\u2026'] },
      { state: 'in a section', open: async () => { await sidebar({ configs: [sideCfg('a', { sectionId: 's1' })], groups: GROUPS, sections: SECTIONS }); await rightClick(configRow('a')); return menuAround(byTest('ctx-pin')) }, read: menuLines,
        lines: ['Start', '---', 'Pin to Quick Start', 'Edit\u2026', 'Duplicate', 'Delete \u00b7 red', '---', '[Move to group]', 'Backend', 'Frontend', '---', 'New group\u2026', '---', '[Move to section]', 'Remove from section \u00b7 red', 'Home', '---', 'New section\u2026'] },
      { state: 'its harness off', open: async () => { await sidebar({ configs: [sideCfg('a')], settings: { claudeEnabled: false } }); await rightClick(configRow('a')); return menuAround(byTest('ctx-pin')) }, read: menuLines,
        lines: ['Start \u00b7 off', '(Claude Code off)', '---', 'Pin to Quick Start', 'Edit\u2026', 'Duplicate', 'Delete \u00b7 red', '---', '[Move to group]', 'New group\u2026', '---', '[Move to section]', 'New section\u2026'] },
      { state: 'naming a new group', open: async () => { await sidebar({ configs: [sideCfg('a')], groups: GROUPS }); await rightClick(configRow('a')); await press(itemByText(/new group/i)); return menuAround(byTest('ctx-pin')) }, read: menuLines,
        lines: ['Start', '---', 'Pin to Quick Start', 'Edit\u2026', 'Duplicate', 'Delete \u00b7 red', '---', '[Move to group]', 'Backend', 'Frontend', '---', '{Group name | OK}', '---', '[Move to section]', 'New section\u2026'] },
      { state: 'a Quick Start row', open: async () => { await sidebar({ configs: [sideCfg('a', { pinned: true }), sideCfg('b', { pinned: true })], tab: 'running' }); await rightClick(one('[data-config-id="a"]')); return menuAround(byTest('ctx-pin')) }, read: menuLines,
        lines: ['Start', 'Select', '---', 'Unpin from Quick Start', 'Edit\u2026', '---', '[Move to group]', 'New group\u2026', '---', '[Move to section]', 'New section\u2026'] },
    ],
  },
  {
    n: 3, menu: 'Saved group header',
    states: (['out of a section', 'in a section'] as const).map((state) => ({
      state,
      open: async () => {
        await sidebar({ configs: [sideCfg('a', { groupId: 'g1' })], groups: [{ id: 'g1', name: 'Backend', ...(state === 'in a section' ? { sectionId: 's1' } : {}) }], sections: SECTIONS })
        await rightClick(byTest('group-header-name')?.parentElement)
        return menuAround(itemByText(/new section/i))
      },
      read: menuLines,
      lines: ['[Move to section]', ...(state === 'in a section' ? ['Remove from section \u00b7 red', 'Home'] : ['Work', 'Home']), '---', 'New section\u2026'],
    })),
  },
  {
    n: 4, menu: 'Quick Start header',
    states: (['a pin to start', 'every pin running', 'rows ticked'] as const).map((state) => ({
      state,
      open: async () => {
        const configs = [sideCfg('a', { pinned: true })] as unknown as Parameters<typeof QuickStartPanel>[0]['configs']
        await draw(<QuickStartPanel configs={configs} running={new Map(state === 'every pin running' ? [['a', 1]] : [])} onLaunch={() => {}} onContextMenu={() => {}} onStartAll={() => {}}
          selectMode={state === 'rows ticked'} selectedIds={new Set(state === 'rows ticked' ? ['a'] : [])} onClearPicks={() => {}} />)
        await rightClick(byTest('quick-start-header')?.parentElement)
        return menuAround(byTest('quick-start-menu-start-all'))
      },
      read: menuLines,
      lines: state === 'a pin to start' ? ['Start all'] : ['Start all \u00b7 off', state === 'rows ticked' ? '(Rows ticked)' : '(Nothing to start)'],
    })),
  },
  {
    n: 5, menu: 'Running group header',
    states: [{
      state: 'a group with sessions',
      open: async () => {
        await sidebar({ configs: [sideCfg('a', { groupId: 'g1' })], groups: GROUPS, sessions: [sideSession('s1', 'a')], tab: 'running' })
        await rightClick(one('[data-testid="group-header-name"]')?.closest('.grp-head'))
        return menuAround(itemByText(/^close/i))
      },
      read: menuLines,
      lines: ['Rename\u2026', 'Close all \u00b7 red'],
    }],
  },
  {
    n: 6, menu: "The sidebar's own",
    states: (['off', 'on'] as const).map((state) => ({
      state: `Compact view ${state}`,
      open: async () => {
        await sidebar({ configs: [], settings: { sidebarCompact: state === 'on' } })
        await rightClick(one('.side-top'))
        return byTest('sidebar-menu')
      },
      read: menuLines,
      lines: [state === 'on' ? 'Compact view \u00b7 on' : 'Compact view'],
    })),
  },
  {
    n: 7, menu: 'Dock rows',
    states: (['ask', 'tips'] as const).map((row) => ({
      state: row === 'ask' ? 'the Ask Conductor row' : 'the tip row',
      open: async () => {
        const tip = TIPS_LIBRARY.find((t) => !t.requires?.length && !t.excludes?.length)!
        useTipsStore.setState({ tracking: { features: {}, tipsShown: { [tip.id]: 1 }, tipsDismissed: {}, tipsActed: {} }, currentTipId: tip.id, silencedUntilRestart: false, isLoaded: true } as never)
        useSettingsStore.setState((st: any) => ({ settings: { ...st.settings, showTips: true, showAskConductor: true, sidebarCompact: false } }) as never)
        useSessionStore.setState({ sessions: [], activeSessionId: null } as never)
        await draw(<AskConductorDock onOpened={() => {}} isActive={false} onShowTip={() => {}} />)
        await rightClick(one(`[data-ux-id="${row === 'ask' ? 'sidebar-ask-pill' : 'sidebar-tip-pill'}"]`))
        return one('[data-ux-id="dock-row-menu"]')
      },
      read: menuLines,
      lines: [row === 'ask' ? 'Hide Ask Conductor\u2026' : 'Hide tips\u2026'],
    })),
  },
  {
    n: 8, menu: 'Remote resumable card',
    states: (['its config there', 'its config deleted', 'its config changed'] as const).map((state) => ({
      state,
      open: async () => {
        ;(window as any).electronAPI = { ssh: { checkDetachedLive: vi.fn(async () => ({ configId: 'cfg-1', results: [] })), pingHost: vi.fn(async () => ({ host: 'pi.local', reachable: true, via: 'icmp' })), endRemote: vi.fn(async () => {}) }, session: { save: vi.fn() } }
        const ssh = { host: state === 'its config changed' ? 'other.local' : 'pi.local', port: 22, username: 'dev', remotePath: '~/work' }
        useConfigStore.setState({ configs: state === 'its config deleted' ? [] : [sideCfg('cfg-1', { sessionType: 'ssh', sshConfig: ssh })] } as never)
        useDetachedRemotesStore.setState({ entries: [{ sessionId: 'det-1', configId: 'cfg-1', host: 'pi.local', username: 'dev', remotePath: '~/work', mux: 'tmux', label: 'Pi-Miner', detachedAt: Date.now() - 60_000 }] } as never)
        useSettingsStore.setState((st: any) => ({ settings: { ...st.settings, remoteResumableCollapsed: false } }) as never)
        await draw(<RemoteResumableSection liveSessionIds={[]} onRevealSession={() => {}} />)
        await rightClick(byTest('remote-resumable-card'))
        return byTest('rr-context-menu')
      },
      read: menuLines,
      lines: state === 'its config there' ? ['Resume', 'Remove \u00b7 red'] : ['Resume \u00b7 off', state === 'its config deleted' ? '(Config deleted)' : '(Config changed)', 'Remove \u00b7 red'],
    })),
  },
  {
    n: 9, menu: 'New',
    states: [{
      state: 'the New button',
      open: async () => { await sidebar({ configs: [] }); await press(byTest('new-button')); return byTest('new-menu') },
      read: menuLines,
      lines: ['Config\u2026 \u00b7 Ctrl+T', 'Section\u2026'],
    }],
  },
  {
    n: 10, menu: 'Tab',
    states: [{
      state: 'a session tab',
      open: async () => {
        useSessionStore.setState({ sessions: [tabSession('s1'), tabSession('s2')], activeSessionId: 's1', renamingSessionId: null } as never)
        await draw(<TabBar activeView="sessions" openPageTabs={[]} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} />)
        await rightClick(document.querySelectorAll('[data-testid="session-tab"]')[1])
        return menuAround(itemByText(/^rename/i))
      },
      read: menuLines,
      lines: ['Rename\u2026', 'Close session \u00b7 red'],
    }],
  },
  {
    n: 13, menu: 'Terminal',
    states: (['text selected, a link under the pointer', 'nothing selected'] as const).map((state) => ({
      state,
      open: async () => {
        const sel = state !== 'nothing selected'
        await draw(<TerminalContextMenu x={40} y={40} hasSelection={sel} linkUri={sel ? 'https://example.com/a' : undefined} onCopyLink={() => {}} onCopy={() => {}} onCopyOneLine={() => {}} onCopyAsShown={() => {}} onPaste={() => {}} onRepaint={() => {}} onClose={() => {}} />)
        return menuAround(itemByText(/^paste/i))
      },
      read: menuLines,
      lines: state === 'nothing selected'
        ? ['Copy \u00b7 Ctrl+Shift+C \u00b7 off', 'Copy one line \u00b7 off', 'Copy as shown \u00b7 off', '(Nothing selected: Shift+drag)', 'Paste \u00b7 Ctrl+V', '---', 'Repaint terminal \u00b7 Ctrl+Alt+R']
        : ['Copy link address', 'Copy \u00b7 Ctrl+Shift+C', 'Copy one line', 'Copy as shown', 'Paste \u00b7 Ctrl+V', '---', 'Repaint terminal \u00b7 Ctrl+Alt+R'],
    })),
  },
  {
    n: 15, menu: 'Model pill',
    states: [
      { state: 'Opus 4.8 running: every level', open: async () => { await draw(<ItemMenu label="Model" items={modelMenu(pillSections('claude-opus-4-8', null), () => {})} at={document.body} onClose={() => {}} testId="model-menu" />); return one('[data-testid="model-menu"]') }, read: menuLines,
        // The number beside a row is the digit that picks it: 1 and 2 the
        // Latest group's, 3 and 4 the first group with that many rows.
        lines: ['[Latest]', 'Opus (Latest Opus) \u00b7 1 \u00b7 on', 'Haiku \u00b7 2', '---', '[Opus]', 'Opus 4.8 \u00b7 on', 'Opus 4.5', '---', '[Haiku]', 'Haiku 4.5', '---', '[Effort]', 'Low', 'Medium', 'High \u00b7 3', 'Max \u00b7 4'] },
      { state: 'Opus 4.5 running, high chosen: two levels', open: async () => { await draw(<ItemMenu label="Model" items={modelMenu(pillSections('claude-opus-4-5', 'high'), () => {})} at={document.body} onClose={() => {}} testId="model-menu" />); return one('[data-testid="model-menu"]') }, read: menuLines,
        lines: ['[Latest]', 'Opus (Latest Opus) \u00b7 1', 'Haiku \u00b7 2', '---', '[Opus]', 'Opus 4.8', 'Opus 4.5 \u00b7 on', '---', '[Haiku]', 'Haiku 4.5', '---', '[Effort]', 'Low \u00b7 off', '(Not on this model)', 'Medium', 'High \u00b7 on', 'Max \u00b7 off', '(Not on this model)'] },
    ],
  },
  // --- PR 3: the command bar's menus (16-22) and Snap's (23) ---
  {
    n: 16, menu: 'Command button', setup: barStores, hand: true,
    states: [
      { state: 'a Global prompt with no arguments', open: async () => { await commandBar(); return commandMenu('g1') }, read: menuLines, lines: FIX_LINES },
      {
        state: 'a pinned Session command with arguments, in a section',
        open: async () => { await commandBar({ commands: [BAR_PROMPT, { ...BAR_SHELL, pinned: true, defaultArgs: ['--watch'], sectionId: 'sc' }] }); return commandMenu('c1') },
        read: menuLines,
        lines: ['[Build · Command · This computer · Session · Deploy · --watch]', 'Run', 'Run with arguments… · Ctrl+click', '---', 'Edit…', 'Duplicate', 'Icon and colour', 'Unpin from bar', '---', 'Show in Session', 'Move to section', 'Move', '---', 'Delete… · red'],
      },
      {
        state: 'tagged for review',
        open: async () => { await commandBar({ commands: [{ ...BAR_PROMPT, needsReview: ['secret-like-arg', 'section-dissolved'] }] }); return commandMenu('g1') },
        read: menuLines,
        lines: [FIX_LINES[0], 'Review this button… (2)', ...FIX_LINES.slice(1)],
      },
      {
        state: 'a Global prompt with arguments: it cannot go to every session',
        open: async () => { await commandBar(); return commandMenu('g2') },
        read: menuLines,
        lines: EXPLAIN_LINES,
      },
      {
        state: 'a page',
        open: async () => { await commandBar({ commands: [BAR_PAGE] }); return commandMenu('p1') },
        read: menuLines,
        lines: ['[Docs · Page · https://example.com/docs · Global]', 'Open', ...FIX_LINES.slice(4)],
      },
      {
        state: 'it cannot run here: a prompt on a tab with no agent (from its band\'s "N more")',
        open: async () => {
          await commandBar({ session: { shellOnly: true } })
          await press(byTest('command-more-global'))
          await rightClick(one('[data-testid="command-overflow-item"][data-command-id="g1"]'))
          return byTest('command-menu')
        },
        read: menuLines,
        lines: [FIX_LINES[0], "Run can't run here · off", "Run with arguments… can't run here · off", '(No agent in this session to read a prompt)', "Send to all sessions… can't send · off", '(Only an agent session can send to other sessions.)', ...FIX_LINES.slice(4)],
      },
      { state: 'Icon and colour open', open: async () => { await commandBar(); return commandMenu('g1', 'menu-icon-colour') }, read: menuLines, lines: withSub(FIX_LINES, 'Icon and colour', ['{F+29 more…}']) },
      { state: 'Show in open, a Global button', open: async () => { await commandBar(); return commandMenu('g1', 'menu-show-in') }, read: menuLines, lines: withSub(FIX_LINES, 'Show in Global', ['● Global — every config · off', '○ Session — this config only']) },
      {
        state: 'Show in open, a Session button',
        open: async () => { await commandBar(); return commandMenu('c1', 'menu-show-in') },
        read: menuLines,
        lines: ['[Build · Command · This computer · Session]', 'Run', 'Run with arguments… · Ctrl+click · off', '---', 'Edit…', 'Duplicate', 'Icon and colour', 'Pin to bar', '---', 'Show in Session', '> ○ Global — every config', '> ● Session — this config only · off', 'Move to section', 'Move', '---', 'Delete… · red'],
      },
      {
        state: 'Show in open, a tab with no saved config',
        open: async () => { await commandBar({ noConfig: true }); return commandMenu('g1', 'menu-show-in') },
        read: menuLines,
        lines: withSub(FIX_LINES, 'Show in Global', ['● Global — every config · off', '○ Session — this config only · off', '(This session has no saved config.)']),
      },
      { state: 'Move to section open, the button in no section', open: async () => { await commandBar(); return commandMenu('g1', 'menu-move-section') }, read: menuLines, lines: withSub(FIX_LINES, 'Move to section', ['No section · off', 'Tools']) },
      { state: 'Move to section open, the button in Tools', open: async () => { await commandBar(); return commandMenu('g2', 'menu-move-section') }, read: menuLines, lines: withSub(EXPLAIN_LINES, 'Move to section', ['No section', 'Tools · current · off']) },
      {
        state: 'Move to section open, no section in its band',
        open: async () => { await commandBar({ sections: [BAR_SECTIONS[1]] }); return commandMenu('g1', 'menu-move-section') },
        read: menuLines,
        lines: withSub(FIX_LINES, 'Move to section', ['No section · off', '(No sections in this band yet — Add ▾ → Add section.)']),
      },
      {
        state: 'Move open',
        open: async () => { await commandBar(); return commandMenu('g1', 'menu-move') },
        read: menuLines,
        lines: withSub(FIX_LINES, 'Move', ['Left · Alt+←', 'Right · Alt+→', 'To the start of the band', 'To the end of the band', '(Alt+Shift+←/→ moves it to the other band)']),
      },
    ],
  },
  {
    n: 17, menu: 'Core tool', setup: barStores, hand: true,
    states: [
      { state: 'Logs', open: async () => { await commandBar(); await rightClick(byTest('core-tool-logs')); return byTest('core-tool-menu') }, read: menuLines, lines: ["[Logs · this session's transcript]", ...TOOL_TAIL.slice(1)] },
      { state: 'Logs, Hide this tool open', open: async () => { await commandBar(); await rightClick(byTest('core-tool-logs')); await press(byTest('menu-hide-tool')); return byTest('core-tool-menu') }, read: menuLines, lines: withSub(["[Logs · this session's transcript]", ...TOOL_TAIL.slice(1)], 'Hide this tool', ['In this session', 'Everywhere']) },
      { state: 'Partner, on a tab here', open: async () => { await commandBar(); await rightClick(byTest('core-tool-partner')); return byTest('core-tool-menu') }, read: menuLines, lines: ['[Partner · Partner terminal]', 'Partner terminal', ...TOOL_TAIL] },
      { state: 'Partner, in view', open: async () => { await commandBar({ props: { isPartnerActive: true } }); await rightClick(byTest('core-tool-partner')); return byTest('core-tool-menu') }, read: menuLines, lines: ['[Partner · Partner terminal]', 'Back to Claude', ...TOOL_TAIL] },
      {
        state: 'Partner, on a tab on another machine',
        open: async () => { await commandBar({ session: FAR, props: { partnerInView: null, openPartners: [], onShowPartner: () => {} } }); await rightClick(byTest('core-tool-partner')); return byTest('core-tool-menu') },
        read: menuLines,
        lines: ['[Partner · Partner terminal]', 'box', 'This computer', ...TOOL_TAIL],
      },
      { state: 'Snap', open: async () => { await commandBar(); await rightClick(byTest('core-tool-snap')); return byTest('core-tool-menu') }, read: menuLines, lines: ['[Snap · a screenshot, sent to the agent]', 'Screenshot settings…', ...TOOL_TAIL] },
      { state: 'Notes', open: async () => { await commandBar(); await rightClick(byTest('core-tool-notes')); return byTest('core-tool-menu') }, read: menuLines, lines: ['[Notes · encrypted notes · Global and this config]', 'Add note…', 'Open notes', ...TOOL_TAIL] },
      { state: 'Canvas, nothing waiting', open: async () => { await commandBar(); await rightClick(byTest('core-tool-canvas')); return byTest('core-tool-menu') }, read: menuLines, lines: ['[Canvas · Agent Canvas · reviews and mock-ups]', ...TOOL_TAIL.slice(1)] },
      {
        state: 'Canvas, three reviews waiting',
        open: async () => {
          useCanvasTotalsStore.setState({ bySessionId: { 's-1': { loaded: true, canvases: 1, openReviews: 0, withOpenReviews: 0, unknown: 0, onActive: 0, queue: 3, queueOnActive: 1, queueRows: [] } } } as never)
          await commandBar()
          await rightClick(byTest('core-tool-canvas'))
          return byTest('core-tool-menu')
        },
        read: menuLines,
        lines: ['[Canvas · Agent Canvas · reviews and mock-ups]', "Show what's waiting (3)", ...TOOL_TAIL],
      },
      ...(['window', 'pane'] as const).map((target) => ({
        state: `Artifacts, ${target === 'window' ? 'a separate window' : "the session's browser pane"} chosen`,
        open: async () => {
          useAccountProfilesStore.setState({ profiles: [{ id: 'p-main', label: 'Main', isPrimary: true }] } as never)
          useSettingsStore.setState((st: any) => ({ settings: { ...st.settings, artifactsOpenTarget: target } }) as never)
          await commandBar()
          await rightClick(byTest('core-tool-artifacts'))
          return byTest('core-tool-menu')
        },
        read: menuLines,
        lines: ["[Artifacts · this account's artifacts on claude.ai]", 'Open artifacts', `${target === 'window' ? '✓ ' : ''}Open in a separate window`, `${target === 'pane' ? '✓ ' : ''}Open in the session's browser pane`, ...TOOL_TAIL],
      })),
    ],
  },
  {
    n: 18, menu: 'Partner', setup: barStores, hand: true,
    states: ([[], ['session'], ['session', 'here']] as const).map((open) => ({
      state: open.length === 0 ? 'no partner open' : open.length === 1 ? "the machine's partner open" : 'both partners open',
      open: async () => {
        await commandBar({ session: FAR, props: { partnerInView: null, openPartners: open, onShowPartner: () => {} } })
        await press(byTest('partner-toggle'))
        return byTest('partner-menu')
      },
      read: menuLines,
      lines: [open.length ? 'box open SSH' : 'box SSH', open.length === 2 ? 'This computer open' : 'This computer'],
    })),
  },
  {
    n: 19, menu: 'Section label', setup: barStores, hand: true,
    states: [
      { state: 'a Global section', open: async () => { await commandBar(); await rightClick(sectionLabel('sg')); return byTest('section-menu') }, read: menuLines, lines: TOOLS_LINES },
      { state: 'collapsed', open: async () => { await commandBar({ bar: { collapsedSectionIds: ['sg'] } }); await rightClick(byTest('command-section-collapsed')); return byTest('section-menu') }, read: menuLines, lines: TOOLS_LINES.map((l) => (l === 'Collapse to a chip' ? 'Expand' : l)) },
      { state: 'Colour open', open: async () => { await commandBar(); await rightClick(sectionLabel('sg')); await press(byTest('menu-section-colour')); return byTest('section-menu') }, read: menuLines, lines: withSub(TOOLS_LINES, 'Colour', ['{}']) },
      { state: 'Move open, a Global section', open: async () => { await commandBar(); await rightClick(sectionLabel('sg')); await press(byTest('menu-section-move')); return byTest('section-menu') }, read: menuLines, lines: withSub(TOOLS_LINES, 'Move', ['To the Global band… · off', 'To the Session band…']) },
      {
        state: 'Move open, a Session section',
        open: async () => { await commandBar({ commands: [BAR_PROMPT, { ...BAR_SHELL, sectionId: 'sc' }] }); await rightClick(sectionLabel('sc')); await press(byTest('menu-section-move')); return byTest('section-menu') },
        read: menuLines,
        lines: withSub(['[Deploy · section · Session · 1 button]', ...TOOLS_LINES.slice(1)], 'Move', ['To the Global band…', 'To the Session band… · off']),
      },
      { state: 'Move open, a tab with no saved config', open: async () => { await commandBar({ noConfig: true }); await rightClick(sectionLabel('sg')); await press(byTest('menu-section-move')); return byTest('section-menu') }, read: menuLines, lines: withSub(TOOLS_LINES, 'Move', ['To the Global band… · off', 'To the Session band… · off']) },
    ],
  },
  {
    n: 20, menu: 'Bar', setup: barStores, hand: true,
    states: [
      { state: 'nothing hidden', open: async () => { await commandBar(); await rightClick(byTest('command-bar')); return byTest('bar-menu') }, read: menuLines, lines: BAR_LINES },
      {
        state: 'two rows chosen, Compact view on',
        open: async () => { await commandBar({ bar: { overflow: 'wrap2', compact: true } }); await rightClick(byTest('command-bar')); return byTest('bar-menu') },
        read: menuLines,
        lines: BAR_LINES.map((l) => ({ '● One row — fold the rest': '○ One row — fold the rest', '○ Two rows, then fold': '● Two rows, then fold', 'Compact view': 'Compact view · on' } as Record<string, string>)[l] ?? l),
      },
      {
        state: 'a tool hidden, Show hidden tools open',
        open: async () => { await commandBar({ bar: { hiddenCoreTools: { everywhere: ['logs'], bySession: {} } } }); await rightClick(byTest('command-bar')); await press(byTest('bar-show-hidden')); return byTest('bar-menu') },
        read: menuLines,
        lines: withSub(BAR_LINES.map((l) => (l === 'Show hidden tools none · off' ? 'Show hidden tools 1' : l)), 'Show hidden tools 1', ['Show Logs']),
      },
      {
        state: 'the Ask Conductor bar',
        open: async () => { await commandBar({ session: { kind: 'ask' } }); await rightClick(byTest('command-bar')); return byTest('bar-menu') },
        read: menuLines,
        lines: BAR_LINES.filter((l) => !['Add command…', 'Add section…', 'Compact view'].includes(l)).slice(1),
      },
    ],
  },
  {
    n: 21, menu: 'Band', setup: barStores, hand: true,
    states: (['global', 'config'] as const).map((band) => ({
      state: band === 'global' ? 'the Global band' : 'the Session band',
      open: async () => { await commandBar(); await rightClick(byTest(`command-band-${band}`)); return byTest('band-menu') },
      read: menuLines,
      lines: [band === 'global' ? '[Global · shows in every config]' : '[Session · this config only — web-app]', 'Add command here…', 'Add section here…', '---', 'Manage commands…'],
    })),
  },
  {
    n: 22, menu: 'Add', setup: barStores, hand: true,
    states: [
      { state: 'nothing to review', open: async () => { await commandBar(); await press(byTest('command-add-caret')); return byTest('add-menu') }, read: menuLines, lines: ['Add command…', 'Add section…', 'Add note…', '---', 'Manage commands…'] },
      {
        state: 'two commands to review, Notes hidden',
        open: async () => {
          await commandBar({ commands: [{ ...BAR_PROMPT, needsReview: ['a'] }, { ...BAR_SHELL, needsReview: ['b'] }], bar: { hiddenCoreTools: { everywhere: ['notes'], bySession: {} } } })
          await press(byTest('command-add-caret'))
          return byTest('add-menu')
        },
        read: menuLines,
        lines: ['Add command…', 'Add section…', '---', 'Review 2 commands…', '---', 'Manage commands…'],
      },
    ],
  },
  {
    n: 23, menu: 'Snap', hand: true,
    states: [{
      state: 'the Snap button',
      open: async () => {
        await draw(<ScreenshotButton sessionId="s-1" />)
        await press(byTest('snap-button'))
        return itemByText(/^rectangle$/i)?.closest('[data-item-menu]') ?? itemByText(/^rectangle$/i)?.parentElement ?? null
      },
      read: menuLines,
      lines: ['Rectangle', 'Window'],
    }],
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
  it('every menu of the inventory, 1 to 40, and 41 (the Start session dialog\'s Account menu) is pinned, each once', () => {
    const ns = PINS.map((p) => p.n)
    expect(new Set(ns).size).toBe(ns.length)
    expect(ns.sort((a, b) => a - b)).toEqual(Array.from({ length: 41 }, (_, i) => i + 1))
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
          // Every pinned menu is the one part's, and keeps its rules; one still
          // drawn by hand is pinned as it is, until the commit that moves it.
          expect(menu!.hasAttribute('data-item-menu'), `${pin.n} ${pin.menu}: drawn by the one menu part`).toBe(!pin.hand)
          if (!pin.hand) expect(brokenRules(menu!)).toEqual([])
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
