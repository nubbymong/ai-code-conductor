// @vitest-environment jsdom
//
// A page that is not on screen does NO work (2.1.3-beta.39, One page tab, PR 1).
//
// Every page (a list closed against ViewType, and so against PAGE_TAB_META: a
// view other than sessions with no case here, or no tab meta, fails the first
// test; PageBody's switch is exhaustive, so a view with no page fails the
// typecheck) is mounted in the page host, shown, settled, then hidden. From
// then on, over 15 minutes of fake time, with every store in
// src/renderer/stores changed (references made again, flags and counts and
// words flipped) and every push listener the app holds fired:
//   - zero timers set, zero timers pending (so none fires),
//   - zero animation frames requested,
//   - zero ResizeObserver observe calls,
//   - zero WebGL getContext calls,
//   - zero calls into window.electronAPI (every function of the mock counted),
//   - zero live push listeners the page registered (registered minus released),
//   - zero React commits of the page (a Profiler inside the boundary).
// Shown again, each page reads again (one named read per page). A hidden page
// stays still when its parent re-renders for an unrelated reason. Settings is
// run on the tabs that hold the page's listeners and dialogs-in-waiting, each
// as its own case.
import React, { Profiler, useState, type ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PAGE_TAB_META } from '../../../src/renderer/page-tab-meta'
import type { ViewType } from '../../../src/renderer/types/views'
import { PageHost, PageBody, type PageActions, type PageBodyProps } from '../../../src/renderer/components/PageHost'
import type { SettingsTab, SettingsTabRequest } from '../../../src/renderer/components/SettingsPage'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// ---------------------------------------------------------------- the bridge
// window.electronAPI as a recording stand-in: any function anywhere under it
// can be called, is counted, and answers what `answers` says for its path
// (else nothing). A call named on[A-Z]... with a function is a push listener,
// kept until the release it returns is called. A function handed to any other
// call (a stream's callback) is kept too, so it can be fired with the rest.
let answers: Record<string, unknown> = {}
const calls: string[] = []
const handlers = new Set<(...a: unknown[]) => unknown>()
let live = 0
const lastOf = (path: string) => path.slice(path.lastIndexOf('.') + 1)

function makeBridge(path = ''): any {
  return new Proxy(function () {}, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined
      return makeBridge(path ? `${path}.${String(prop)}` : String(prop))
    },
    apply(_t, _this, args) {
      calls.push(path)
      // A page that asks without end is stopped, not looped on forever.
      if (calls.length > 4000) return new Promise(() => {})
      const fn = args.find((a) => typeof a === 'function') as ((...a: unknown[]) => unknown) | undefined
      if (/^on[A-Z]/.test(lastOf(path)) && fn) {
        handlers.add(fn)
        live++
        let released = false
        return () => { if (released) return; released = true; handlers.delete(fn); live-- }
      }
      if (fn) handlers.add(fn)
      const a = answers[path]
      if (a === NEVER) return new Promise(() => {})
      return Promise.resolve(typeof a === 'function' ? (a as (...x: unknown[]) => unknown)(...args) : a)
    },
  })
}
const NEVER = Symbol('never answers')

// ----------------------------------------------------- what a page may start
const counts = { ro: 0 }
class FakeResizeObserver {
  observe() { counts.ro++ }
  unobserve() {}
  disconnect() {}
}

// ------------------------------------------------------------ the stores read
// Every store the pages read (the union), reached through the modules the
// pages import. "Changed" is a new reference on every array, map, set and
// object field, so a selector returning one repaints if it is still subscribed.
type AnyStore = { getState: () => any; setState: (s: any, replace?: boolean) => void; subscribe: unknown }
const stores: AnyStore[] = []
/** What each store held before the first change of a test, put back after it. */
const held = new Map<AnyStore, unknown>()
function touchAllStores() {
  for (const store of stores) {
    const s = store.getState()
    if (!held.has(store)) held.set(store, s)
    const next: Record<string, unknown> = {}
    for (const k of Object.keys(s)) {
      const v = s[k]
      if (typeof v === 'function') continue
      if (Array.isArray(v)) next[k] = [...v]
      else if (v instanceof Map) next[k] = new Map(v)
      else if (v instanceof Set) next[k] = new Set(v)
      else if (v && typeof v === 'object') next[k] = { ...v }
      // A selector that returns a primitive repaints on a new primitive: flipped (a change twice over is the old value).
      else if (typeof v === 'boolean') next[k] = !v
      else if (typeof v === 'number') next[k] = v + 1
      else if (typeof v === 'string') next[k] = v.endsWith('\u200b') ? v.slice(0, -1) : v + '\u200b'
    }
    store.setState(next)
  }
}
function restoreStores() {
  for (const [store, state] of held) store.setState(state, true)
  held.clear()
}

// ----------------------------------------------------------------- the pages
// The views the app has: parsed from the type, so a view added there with no
// page in the host, no case here and no tab meta fails below.
const VIEWS = [...readFileSync(resolve(__dirname, '../../../src/renderer/types/views.ts'), 'utf8').matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
const PAGE_VIEWS = VIEWS.filter((v) => v !== 'sessions')
const noop = () => {}
// What App hands every page body: made once, as App makes it.
/** The pages a page's own close button closed, and the times it only showed the sessions. */
const closedPages: string[] = []
let navigated = 0
const ACTIONS: PageActions = {
  onNavigateToSessions: () => { navigated++ }, onClosePage: (p) => { closedPages.push(p) }, onOpenTokenomics: noop, onOpenMachine: noop, onJumpToSession: noop,
  onLogsSessionConsumed: noop, onUpdateRequested: noop, onGuideCardShown: noop, onStartTour: noop,
}
const BODY: Omit<PageBodyProps, 'page' | 'shown'> = { actions: ACTIONS, logsSession: null, settingsTab: null, updateBusy: false, machineFocus: undefined, guideCard: null }
/** The page body, as App renders it. */
const element = (c: PageCase, shown: boolean): ReactElement => <PageBody {...BODY} {...c.props} page={c.page} shown={shown} />
const DID = 'a'.repeat(32)
const NOW = 1_800_000_000_000

const THIS_STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.1' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } }
const A_MACHINE = { did: DID, label: 'build-box', name: 'build-box (dev@build-box.example:22)', target: 'dev@build-box.example:22', checked: true, lastCheck: { at: NOW - 60_000, ok: true }, lastSeen: NOW - 60_000, helperVersion: '0.4.1', kind: 'linux', os: 'Ubuntu 24.04', arch: 'x86-64', reachable: true, inUse: 0 }
const REMOTE_STATE = { available: true, bundled: { ok: true, version: '0.4.1', files: [] }, machines: [A_MACHINE], candidates: [], addMachines: [] }
const MEMORY_READ = { sep: '/', globalPath: '~/.claude/CLAUDE.md', global: { lines: 2, bytes: 40 }, truncated: false, at: NOW, projects: [] }
const T0 = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
const KPI = { lifeToDateCostUsd: 20, last7dCostUsd: 2, prev7dCostUsd: 1, cacheEfficiencyPct: 50, cacheSavingsUsd: 1, lifeToDateTokens: T0, last7dTokens: T0 }
const TK_SUMMARY = {
  kpis: KPI, kpisByProvider: { claude: KPI },
  dailySeries: [{ day: '2026-12-01', costUsd: 10, byProvider: { claude: 10 }, tokens: T0, tokensByProvider: { claude: 0 } }, { day: '2026-12-02', costUsd: 10, byProvider: { claude: 10 }, tokens: T0, tokensByProvider: { claude: 0 } }],
  modelSplit: [], unpriced: [], cacheSplit: { inputUsd: 1, outputUsd: 1, cacheReadUsd: 1, cacheCreateUsd: 1 }, costByConfig: [], heatmap: [],
}
// One finished conversation in one day group (the Logs page opens it, as it opens the latest).
const DAY = (() => { const d = new Date(NOW); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
const GROUPS = { building: false, groups: [{ key: DAY, name: null, count: 1, live: 0, lastTs: NOW }] }
const ROWS = [{ conversationId: 2, title: 'APP', provider: 'claude', projectCwd: '/work/api', machineId: null, accountEmail: null, sessionId: 's1', nPrompt: 1, nReply: 1, nTool: 0, firstTs: NOW - 1000, lastTs: NOW, live: false }]

interface PageCase {
  page: Exclude<ViewType, 'sessions'>
  label: string
  /** What App hands the page body besides the page and whether it is shown. */
  props?: Partial<PageBodyProps>
  /** What the bridge answers while this page runs. */
  answers?: Record<string, unknown>
  /** The one read the page makes again when it comes back (a bridge path), or null for a page that reads nothing. */
  reads: string | null
  /** Leave the page as a user would: a transcript open, a card shown. */
  drive?: (container: HTMLElement) => Promise<void>
  /** A selector the drawn page holds when it is shown, not only some markup: a page that loads its pane (React.lazy) is proved with the pane, not with the box that stands in for it. */
  has?: string
  /** Put the stores in the state the page needs. */
  seed?: () => void
}

const click = async (el: Element | undefined) => { await act(async () => { (el as HTMLElement).click() }) }

async function buildCases(): Promise<PageCase[]> {
  const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
  const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
  const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
  const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
  const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
  const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
  const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
  const { useInsightsStore } = await import('../../../src/renderer/stores/insightsStore')
  const { useTokenomicsStore } = await import('../../../src/renderer/stores/tokenomicsStore')
  const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
  const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
  const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
  // Every store the app has (src/renderer/stores), not the ones the pages are known to read today: a page that starts reading another is covered with no list to keep.
  stores.length = 0
  const seen = new Set<unknown>()
  for (const load of Object.values(import.meta.glob('../../../src/renderer/stores/*.ts'))) {
    let mod: Record<string, unknown>
    try { mod = (await load()) as Record<string, unknown> } catch { continue }
    for (const v of Object.values(mod)) {
      const s = v as Partial<AnyStore> | null
      if (typeof v === 'function' && s && typeof s.getState === 'function' && typeof s.setState === 'function' && typeof s.subscribe === 'function' && !seen.has(v)) { seen.add(v); stores.push(s as AnyStore) }
    }
  }
  expect(stores.length, 'the stores were found').toBeGreaterThan(30)

  const seedCommon = () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, loggingEnabled: true } as never })
    useSessionStore.setState({ sessions: [{ id: 'loc-1', name: 'api', workingDirectory: '/work/api' }] as never })
    useConfigStore.setState({ configs: [{ id: 'c1', label: 'APP' }] as never })
  }
  const settingsOn = (tab: string): PageCase => ({
    page: 'settings', label: `settings, ${tab}`, reads: tab === 'general' ? 'tokenomics.accounts' : null, seed: seedCommon,
    props: { settingsTab: { tab: tab as SettingsTab, n: 1 } },
  })
  return [
    settingsOn('general'),
    settingsOn('github'),
    settingsOn('hooks'),
    settingsOn('accounts'),
    {
      page: 'logs', label: 'logs, a transcript open', reads: 'logs2.conversationGroups', seed: seedCommon,
      answers: { 'logs2.conversationGroups': GROUPS, 'logs2.conversations': ROWS, 'logs2.readMessages': [], 'logs2.outline': [] },
    },
    { page: 'insights', label: 'insights', reads: 'insights.getCatalogue', seed: seedCommon, answers: { 'insights.getCatalogue': [], 'insights.isRunning': false } },
    {
      page: 'cloud-agents', label: 'cloud agents', reads: 'cloudAgent.list', seed: seedCommon, has: '.nc',
      drive: async () => { await vi.dynamicImportSettled() },
    },
    {
      page: 'tokenomics', label: 'tokenomics', reads: 'tokenomics.indexStatus', seed: seedCommon,
      answers: {
        'tokenomics.indexStatus': { firstIndexComplete: true, indexing: false, filesDone: 1, filesTotal: 1, eventsTotal: 1, lastIndexAt: 1 },
        'tokenomics.summary': TK_SUMMARY, 'tokenomics.sessions': { rows: [], nextCursor: null }, 'tokenomics.accounts': [],
      },
    },
    {
      page: 'machines', label: 'machines', reads: 'machines.remote.state', seed: seedCommon,
      answers: {
        'machines.status': THIS_STATUS, 'machines.tools': { ok: true, reading: { at: NOW, tools: [] } },
        'machines.remote.state': REMOTE_STATE, 'machines.remote.sessions': { machines: [] }, 'machines.remote.accounts': { machines: [] },
        'accountProfiles.authInfo': [],
      },
    },
    {
      page: 'vision', label: 'agent tools', reads: 'agentTools.inUse', seed: seedCommon,
      answers: { 'agentTools.inUse': { vision: ['loc-1'], canvas: [], review: [] }, 'machines.status': THIS_STATUS, 'machines.remote.state': REMOTE_STATE },
    },
    {
      page: 'memory', label: 'memory', reads: 'memory.map', seed: seedCommon,
      answers: { 'memory.map': { ok: true, read: MEMORY_READ }, 'machines.remote.state': REMOTE_STATE, 'machines.remote.memory': { ok: true, read: MEMORY_READ } },
    },
    {
      page: 'accounts', label: 'accounts', reads: 'accountProfiles.list', seed: seedCommon,
      answers: {
        'accountProfiles.list': [], 'accountProfiles.authInfo': [], 'accountUsage.lastKnown': [], 'accountUsage.fetchAllStream': undefined,
        'providerAccounts.usageStream': NEVER, 'machines.status': THIS_STATUS, 'machines.remote.sessions': { machines: [] }, 'machines.remote.state': REMOTE_STATE,
      },
    },
    { page: 'help', label: 'feature guide', reads: null, seed: seedCommon },
  ]
}

const CASES: PageCase[] = await buildCases()

let container: HTMLDivElement
let root: Root
let commits = 0
let getContext: ReturnType<typeof vi.fn>

beforeEach(() => {
  calls.length = 0
  handlers.clear()
  live = 0
  answers = {}
  counts.ro = 0
  commits = 0
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] })
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = makeBridge()
  ;(globalThis as any).ResizeObserver = FakeResizeObserver
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  getContext = vi.fn(() => null)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(getContext as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  restoreStores()
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Let what a page started settle: its reads answer, its timers up to 5 s run. */
async function settle(ms = 5000) {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}

/** The page in the host, in a Profiler that counts its commits. */
const tree = (c: PageCase, shown: boolean) => (
  <PageHost shown={shown}>
    <Profiler id={c.label} onRender={() => { commits++ }}>{element(c, shown)}</Profiler>
  </PageHost>
)

async function mountShown(c: PageCase) {
  answers = c.answers ?? {}
  c.seed?.()
  await act(async () => { root.render(tree(c, true)) })
  await settle()
  await c.drive?.(container)
  await settle()
}

describe('every page has a case here: the list is closed against ViewType', () => {
  it('ViewType, PAGE_TAB_META and the cases name the same pages', () => {
    expect(PAGE_VIEWS.length, 'the view names were read from the type').toBeGreaterThanOrEqual(10)
    expect(Object.keys(PAGE_TAB_META).sort(), 'a view other than sessions with no tab meta').toEqual([...PAGE_VIEWS].sort())
    expect([...new Set(CASES.map((c) => c.page))].sort(), 'a view with no case').toEqual([...PAGE_VIEWS].sort())
  })
})

describe('a hidden page does nothing', () => {
  it.each(CASES.map((c) => [c.label, c] as const))('%s', async (_label, c) => {
    await mountShown(c)
    expect(container.innerHTML.length, `${c.label} drew something`).toBeGreaterThan(50)
    if (c.has) expect(container.querySelector(c.has), `${c.label} drew ${c.has}`).not.toBeNull()

    await act(async () => { root.render(tree(c, false)) })
    await settle(0)

    // The window opens: everything the page is going to do from here is counted.
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame')
    const callsFrom = calls.length
    const roFrom = counts.ro
    const glFrom = getContext.mock.calls.length
    const commitsFrom = commits
    expect(vi.getTimerCount(), `${c.label}: timers still pending at the hide`).toBe(0)
    expect(live, `${c.label}: push listeners still live at the hide`).toBe(0)

    await act(async () => {
      touchAllStores()
      for (const h of [...handlers]) { try { h({}) } catch { /* a handler that wants a real payload */ } }
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60_000) })
    await act(async () => { touchAllStores() })

    expect(calls.slice(callsFrom), `${c.label}: calls into the bridge while hidden`).toEqual([])
    expect(setTimeoutSpy, `${c.label}: timers set`).not.toHaveBeenCalled()
    expect(setIntervalSpy, `${c.label}: intervals set`).not.toHaveBeenCalled()
    expect(rafSpy, `${c.label}: animation frames requested`).not.toHaveBeenCalled()
    expect(counts.ro - roFrom, `${c.label}: ResizeObserver observe calls`).toBe(0)
    expect(getContext.mock.calls.length - glFrom, `${c.label}: getContext calls`).toBe(0)
    expect(commits - commitsFrom, `${c.label}: React commits of the page`).toBe(0)
    expect(vi.getTimerCount(), `${c.label}: timers pending`).toBe(0)
  })
})

// Two buttons named Close sat one above the other at the top right, the tab's
// and the page's own, and only the tab's closed the page. The page's own now
// closes its tab, the same (the six pages that have one; the others have none).
describe('a page\'s own close button closes its tab', () => {
  const WITH_CLOSE = ['cloud-agents', 'machines', 'vision', 'memory', 'accounts', 'help']
  it.each(CASES.filter((c) => WITH_CLOSE.includes(c.page)).map((c) => [c.label, c] as const))('%s', async (_label, c) => {
    closedPages.length = 0
    navigated = 0
    await mountShown(c)
    const button = container.querySelector<HTMLElement>('[title="Close (back to sessions)"]')
    expect(button, `${c.label} has its own close button`).not.toBeNull()
    await click(button!)
    expect(closedPages).toEqual([c.page])
    expect(navigated).toBe(0)
  })

  it('the other pages have no close button of their own', async () => {
    for (const c of CASES.filter((x) => !WITH_CLOSE.includes(x.page) && x.label !== 'settings, general')) {
      await mountShown(c)
      expect(container.querySelector('[title="Close (back to sessions)"]'), c.label).toBeNull()
      await act(async () => { root.render(<div />) })
    }
  })
})

describe('a page shown again reads again', () => {
  it.each(CASES.map((c) => [c.label, c] as const))('%s', async (_label, c) => {
    await mountShown(c)
    await act(async () => { root.render(tree(c, false)) })
    await settle(0)
    const from = calls.length
    await act(async () => { root.render(tree(c, true)) })
    await settle()
    if (c.reads) expect(calls.slice(from), `${c.label} reads ${c.reads} on its return`).toContain(c.reads)
    expect(container.innerHTML.length, `${c.label} still has its page`).toBeGreaterThan(50)
    if (c.has) expect(container.querySelector(c.has), `${c.label} still has ${c.has}`).not.toBeNull()
  })
})

// A page that is hidden has its effects cleaned up and set again at the show
// (PageHost); what the user had open on it is not theirs to lose by that.
describe('a page shown again keeps what the user had open', () => {
  const tokenomics = () => CASES.find((c) => c.page === 'tokenomics')!
  const detail = {
    sessionId: 'session-1', provider: 'claude', configId: null, configLabel: 'APP', model: 'opus', costUsd: 1.5, unpricedTokens: 0,
    inTok: 10, outTok: 20, cacheReadTok: 0, cacheCreateTok: 0, msgCount: 3, lastTs: NOW, accountKey: '',
    firstTs: NOW - 1000, projectDir: '/work/api',
    byModel: [{ model: 'opus', costUsd: 1.5, inTok: 10, outTok: 20, cacheReadTok: 0, cacheCreateTok: 0, msgCount: 3 }],
  }

  it('Tokenomics: the session detail stays open through a hide and a show', async () => {
    const c = tokenomics()
    const { useTokenomicsStore } = await import('../../../src/renderer/stores/tokenomicsStore')
    await mountShown(c)
    await act(async () => { useTokenomicsStore.setState({ selected: detail as never }) })
    await act(async () => { root.render(tree(c, false)) })
    await settle(0)
    await act(async () => { root.render(tree(c, true)) })
    await settle()
    expect(useTokenomicsStore.getState().selected?.sessionId).toBe('session-1')
  })

  it('Tokenomics: opened again after it was closed, it starts without one', async () => {
    const c = tokenomics()
    const { useTokenomicsStore } = await import('../../../src/renderer/stores/tokenomicsStore')
    await mountShown(c)
    await act(async () => { useTokenomicsStore.setState({ selected: detail as never }) })
    await act(async () => { root.render(null) })
    await act(async () => { root.render(tree(c, true)) })
    await settle()
    expect(useTokenomicsStore.getState().selected).toBeNull()
  })

  const type = async (input: HTMLInputElement, value: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => { set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })) })
  }
  const hide = async (c: PageCase) => { await act(async () => { root.render(tree(c, false)) }); await settle(0) }
  const showAgain = async (c: PageCase) => { await act(async () => { root.render(tree(c, true)) }); await settle() }

  it('Tokenomics: a Rescan that ended while the page was hidden does not stay on Rescanning', async () => {
    const c = tokenomics()
    const { useTokenomicsStore } = await import('../../../src/renderer/stores/tokenomicsStore')
    await mountShown(c)
    await act(async () => { useTokenomicsStore.setState({ rescanning: true }) })
    await hide(c)
    // Its end was pushed while the page listened to nothing; main says it is not indexing now.
    await showAgain(c)
    expect(useTokenomicsStore.getState().rescanning).toBe(false)
  })

  it('Tokenomics: a search typed just before leaving is applied when the page is shown again', async () => {
    const c = tokenomics()
    const { useTokenomicsStore } = await import('../../../src/renderer/stores/tokenomicsStore')
    await mountShown(c)
    await type(container.querySelector('input[placeholder="model, project\u2026"]') as HTMLInputElement, 'opus')
    await hide(c)
    expect(useTokenomicsStore.getState().filter.search ?? '').toBe('')
    await showAgain(c)
    expect(useTokenomicsStore.getState().filter.search).toBe('opus')
    expect((container.querySelector('input[placeholder="model, project\u2026"]') as HTMLInputElement).value).toBe('opus')
  })

  // ---- Logs
  const msg = (runId: number, idx: number, content: string) => ({ runId, idx, ts: NOW, role: 'user', kind: 'message', content, toolName: null, toolMeta: null })
  const logsWith = (readMessages: (a: any) => unknown, extra: Record<string, unknown> = {}): PageCase => ({
    ...CASES.find((c) => c.page === 'logs')!,
    answers: { 'logs2.conversationGroups': GROUPS, 'logs2.conversations': ROWS, 'logs2.outline': [], 'logs2.readMessages': readMessages, ...extra },
  })
  const msgKeys = () => Array.from(container.querySelectorAll('[data-msgkey]')).map((n) => n.getAttribute('data-msgkey'))

  it('Logs: an older page the reader loaded is kept through a hide and a show, and no loading row comes up', async () => {
    // Pages are 200 rows: a tail of fewer is the whole conversation (nothing older to read), so each page here is full.
    const page = (from: number) => Array.from({ length: 200 }, (_, i) => msg(1, from + i, `row ${from + i}`))
    const c = logsWith((a) => (a.dir === 'older' ? page(1) : page(201)))
    await mountShown(c)
    expect(msgKeys()).toHaveLength(200)
    expect(msgKeys()[0]).toBe('1:201')
    // The reader scrolls up to the top (jsdom lays nothing out: every offset is 0, and a scroll asks for a page only toward the edge
    // the reader MOVED to, so they are first somewhere below it): the next older page is read.
    const scroller = container.querySelector('[data-testid="chat-transcript"]') as HTMLElement
    scroller.scrollTop = 500
    await act(async () => { scroller.dispatchEvent(new Event('scroll')) })
    scroller.scrollTop = 0
    await act(async () => { scroller.dispatchEvent(new Event('scroll')) })
    await settle(0)
    expect(msgKeys()).toHaveLength(400)
    expect(msgKeys()[0]).toBe('1:1')

    await hide(c)
    act(() => { root.render(tree(c, true)) })
    expect(container.textContent, 'the first commit of the show').not.toContain('loading\u2026')
    await settle()
    expect(msgKeys()).toHaveLength(400)
    expect(msgKeys()[0]).toBe('1:1')
  })

  it('Logs: a search hit the reader jumped to is not jumped to again, nor the window read again, when the page is shown', async () => {
    const reads: string[] = []
    const HIT = { runId: 1, idx: 3, conversationId: 2, ts: NOW, role: 'user', provider: 'claude', projectCwd: '/work/api', machineId: null, snippet: '[three]' }
    const c = logsWith((a) => { reads.push(typeof a.anchor === 'string' ? a.anchor : a.dir ?? 'window'); return [msg(1, 3, 'three')] }, { 'logs2.search': [HIT] })
    // A jump scrolls the hit into view; jsdom has no such call: counted, so a scroll made again at a show is seen.
    const scrolled = vi.fn()
    ;(HTMLElement.prototype as any).scrollIntoView = scrolled
    await mountShown(c)
    await type(container.querySelector('[role="searchbox"]') as HTMLInputElement, 'three')
    await settle(400)
    await click(Array.from(container.querySelectorAll('button')).find((b) => /three/.test(b.textContent || '')))
    await settle()
    expect(container.querySelector('[data-testid="chat-transcript"]'), 'the transcript is back, on the hit').not.toBeNull()
    const before = reads.length
    expect(scrolled, 'the hit is scrolled to when it is pressed').toHaveBeenCalledTimes(1)

    await hide(c)
    await showAgain(c)
    await hide(c)
    await showAgain(c)
    delete (HTMLElement.prototype as any).scrollIntoView
    expect(reads.slice(before), 'reads made when the page came back').toEqual([])
    expect(msgKeys()).toEqual(['1:3'])
    expect(scrolled, 'the reader is not pulled back to the hit at a show').toHaveBeenCalledTimes(1)
  })

  // ---- Insights
  it('Insights: the report stays drawn when the page is shown again: no spinner takes its place', async () => {
    const { useInsightsStore } = await import('../../../src/renderer/stores/insightsStore')
    const REPORT = '<h1>Weekly report</h1><div class="at-a-glance"><h2>At a glance</h2><div class="glance-section">all well</div></div>'
    const c: PageCase = {
      ...CASES.find((x) => x.page === 'insights')!,
      answers: { 'insights.getCatalogue': { runs: [{ id: 'r1', timestamp: 1, status: 'complete' }] }, 'insights.isRunning': false, 'insights.getReport': REPORT, 'insights.getKpis': null },
    }
    await mountShown(c)
    await act(async () => { useInsightsStore.setState({ selectedRunId: 'r1' }) })
    await settle()
    expect(container.textContent).toContain('Weekly report')

    await hide(c)
    act(() => { root.render(tree(c, true)) })
    expect(container.textContent, 'the first commit of the show').not.toContain('Loading report')
    expect(container.textContent).toContain('Weekly report')
    await settle()
    expect(container.textContent).toContain('Weekly report')
  })

  // ---- Machines
  it('Machines: a name half written keeps its caret: the show does not select it for the next key to replace', async () => {
    const c = CASES.find((x) => x.page === 'machines')!
    await mountShown(c)
    await click(container.querySelector('[data-testid="remote-machine-rename"]') ?? undefined)
    const field = () => container.querySelector('input[maxlength]') as HTMLInputElement
    await type(field(), 'build-b')
    field().setSelectionRange(7, 7)
    await hide(c)
    await showAgain(c)
    expect(field().value).toBe('build-b')
    expect([field().selectionStart, field().selectionEnd]).toEqual([7, 7])
  })

  it('Machines: a name typed in the machine bar and not yet sent is not put back at a show', async () => {
    const c = CASES.find((x) => x.page === 'machines')!
    await mountShown(c)
    await click(container.querySelector('[data-testid="remote-machine"]') ?? undefined)
    await settle(0)
    const field = () => container.querySelector('[data-testid="machines-bar-name"]') as HTMLInputElement
    expect(field(), 'the machine bar is open on its name').not.toBeNull()
    await type(field(), 'build-box-2')
    await hide(c)
    await showAgain(c)
    expect(field().value).toBe('build-box-2')
  })

  it('Machines: a new name shows at once and stays until the list confirms it, through a hide and a show', async () => {
    const c: PageCase = { ...CASES.find((x) => x.page === 'machines')!, answers: { ...CASES.find((x) => x.page === 'machines')!.answers, 'machines.remote.rename': { ok: true, message: '' } } }
    await mountShown(c)
    await click(container.querySelector('[data-testid="remote-machine-rename"]') ?? undefined)
    const field = () => container.querySelector('[data-testid="remote-machine-name-input"]') as HTMLInputElement
    await type(field(), 'renamed-box')
    await act(async () => { field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    await settle(0)
    expect(container.querySelector('[data-testid="remote-machine-name"]')?.textContent).toBe('renamed-box')
    await hide(c)
    act(() => { root.render(tree(c, true)) })
    expect(container.querySelector('[data-testid="remote-machine-name"]')?.textContent, 'the first commit of the show').toBe('renamed-box')
  })

  // ---- Feature Guide
  it('Feature Guide: the card it was asked for is scrolled to once, not again at each show', async () => {
    const { trainingSteps } = await import('../../../src/renderer/training-steps')
    const step = trainingSteps.find((s) => s.section)!
    const scroll = vi.fn()
    ;(HTMLElement.prototype as any).scrollIntoView = scroll
    try {
      const c: PageCase = { ...CASES.find((x) => x.page === 'help')!, props: { guideCard: { id: step.id } } }
      await mountShown(c)
      expect(scroll, 'scrolled to the card it was asked for').toHaveBeenCalledTimes(1)
      await hide(c)
      await showAgain(c)
      await hide(c)
      await showAgain(c)
      expect(scroll, 'not again at a show').toHaveBeenCalledTimes(1)
    } finally {
      delete (HTMLElement.prototype as any).scrollIntoView
    }
  })

  // A link that names a Settings tab is a REQUEST, not a value: it counts every
  // time it is used, so the same tab asked for again opens it again (SettingsTabRequest,
  // handed down by App with a counter). App takes the ask back when the view leaves
  // Settings, so a hidden page is handed nothing and the next use of the link hands
  // the same tab again: to an effect keyed on the tab's name that is no change.
  let asks = 0
  /** A link used: a request of its own, counted as App counts. */
  const ask = (tab: SettingsTab): SettingsTabRequest => ({ tab, n: ++asks })
  const settingsWith = (request: SettingsTabRequest | null): PageCase => ({ ...CASES.find((x) => x.page === 'settings')!, props: { settingsTab: request } })
  const GITHUB_TAB = /GitHub integration|Loading GitHub config/
  const GENERAL_TAB = 'Default Working Directory'
  const ACCOUNTS_TAB = 'Resuming sessions'
  const nav = (label: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)
  const onGeneral = () => {
    expect(container.textContent, 'the reader is on General').toContain(GENERAL_TAB)
    expect(container.textContent).not.toMatch(GITHUB_TAB)
  }
  /** The view leaves Settings: the page hides first, with its ask still handed; App takes the ask back once it is hidden (a hidden page runs no effect for it). */
  const leave = async (request: SettingsTabRequest | null) => { await hide(settingsWith(request)); await hide(settingsWith(null)) }
  /** Settings opened by a link on GitHub, and the reader moved on to General. */
  const openedOnGithubThenGeneral = async () => {
    const first = ask('github')
    const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
    useGitHubStore.setState({ config: null })
    await mountShown(settingsWith(first))
    expect(container.textContent, 'opened on the tab the link named').toMatch(GITHUB_TAB)
    await click(nav('General'))
    onGeneral()
    return first
  }

  it('Settings: opened on a tab, the reader moves to another, the page is left, and the link asks for the first again: it shows the first', async () => {
    const first = await openedOnGithubThenGeneral()
    await leave(first)
    await showAgain(settingsWith(ask('github')))
    expect(container.textContent, 'the link names GitHub').toMatch(GITHUB_TAB)
    expect(container.textContent).not.toContain(GENERAL_TAB)
  })

  it('Settings: the link asks for the tab the page is already on the ask of, while the page is on screen on another tab: it shows it', async () => {
    await openedOnGithubThenGeneral()
    await act(async () => { root.render(tree(settingsWith(ask('github')), true)) })
    await settle(0)
    expect(container.textContent, 'the link names GitHub again').toMatch(GITHUB_TAB)
    expect(container.textContent).not.toContain(GENERAL_TAB)
  })

  it('Settings: a show that carries no ask changes nothing', async () => {
    const first = await openedOnGithubThenGeneral()
    await leave(first)
    await showAgain(settingsWith(null))
    onGeneral()
  })

  it('Settings: a show that carries the ask it was last given changes nothing (the same request is not a new one)', async () => {
    const first = await openedOnGithubThenGeneral()
    await hide(settingsWith(first))
    await showAgain(settingsWith(first))
    onGeneral()
  })

  it('Settings: a link that names another tab opens that one', async () => {
    const first = await openedOnGithubThenGeneral()
    await leave(first)
    await showAgain(settingsWith(ask('accounts')))
    expect(container.textContent).toContain(ACCOUNTS_TAB)
    expect(container.textContent).not.toContain(GENERAL_TAB)
  })
})

describe('a hidden page stays still when its parent re-renders', () => {
  it.each(CASES.map((c) => [c.label, c] as const))('%s', async (_label, c) => {
    let bump: () => void = () => {}
    // The parent makes the page's element again on every render, as App does;
    // what it hands the page must not change, so the page is left alone.
    function Parent() {
      const [n, setN] = useState(0)
      bump = () => setN((x) => x + 1)
      return (
        <div data-n={n}>
          <PageHost shown={false}>
            <Profiler id={c.label} onRender={() => { commits++ }}>{element(c, false)}</Profiler>
          </PageHost>
        </div>
      )
    }
    answers = c.answers ?? {}
    c.seed?.()
    await act(async () => { root.render(tree(c, true)) })
    await settle()
    await act(async () => { root.render(<Parent />) })
    await settle(0)
    const commitsFrom = commits
    await act(async () => { bump(); bump(); bump() })
    await settle(0)
    expect(commits - commitsFrom, `${c.label}: commits when the parent re-rendered`).toBe(0)
  })
})

// App is too large to mount in jsdom, so what keeps a hidden page still there
// is pinned as the other App wiring is: from its text.
describe('App hands the page body props that do not change between App renders', () => {
  const app = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
  const body = /<PageBody\b[\s\S]*?\/>/.exec(app)?.[0] ?? ''

  it('every page is drawn inside the PageHost: the one place a page is on screen or not', () => {
    // A page drawn beside it would be hidden with a display toggle only, and run.
    expect(app.match(/<PageBody\b/g) ?? []).toHaveLength(1)
    expect(app).toMatch(/<PageHost key=\{`page-pane:\$\{v\}`\} shown=\{pageShown\} onKept=\{\(on\) => keepPage\(v, on\)\} onKeptReader=\{\(read\) => keepPageReader\(v, read\)\}>\s*<PageBody\b[\s\S]*?\/>\s*<\/PageHost>/)
    // And no page component is mounted by App itself.
    for (const name of ['SettingsPage', 'GlobalLogsView', 'InsightsPage', 'CloudAgentsPage', 'TokenomicsPage', 'MachinesPage', 'AgentToolsPage', 'MemoryPage', 'AccountsRoute', 'FeatureGuidePage']) {
      expect(app, `${name} is mounted by PageBody, not by App`).not.toMatch(new RegExp(`<${name}\\b`))
    }
  })

  it('the page body is memoised', () => {
    expect((PageBody as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'))
  })

  it('no prop of the page body is made again on every App render: no arrow, function, object or array literal', () => {
    expect(body, 'the PageBody element in App.tsx').toContain('page={v}')
    expect(body).not.toMatch(/=>|function\s*\(|=\{\{|=\{\[/)
    // What App does hand it: the one actions object, and a value each page reads.
    expect(body).toContain('actions={pageActions}')
  })

  it('the callbacks the page body is given are stable: setView, the update request and the actions object are made once', () => {
    // setView stands on the hook's show, which is made once (use-page-tabs.test.tsx); closePageTab likewise.
    expect(app).toMatch(/const setView = useCallback\(\(v: ViewType\) => \{[\s\S]*?\}, \[show\]\)/)
    expect(app).toMatch(/const handleUpdateRequested = useCallback\(\(\) => \{[\s\S]*?\}, \[\]\)/)
    expect(app).toMatch(/const pageActions = useMemo<PageActions>\(\(\) => \(\{[\s\S]*?\}\), \[setView, closePageTab, machineFocus\.open, handleUpdateRequested\]\)/)
  })
})
