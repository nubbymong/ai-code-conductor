// @vitest-environment jsdom
//
// The Logs page (LOGS40, PR 1): a list of conversations on the left, grouped the
// way the reader chooses, one conversation open on the right, one search over all
// of it. The conversations are made up here; the channels are answered by the
// test, as the page's own reads are (groups, a group's page, the outline, the
// search, a delete). The windowed transcript hook is a stand-in that records the
// scope it was asked for.
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import React, { Activity } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const HOUR = 3_600_000
// The file's clock starts at a fixed noon: the page names its days by the clock as it draws, so a run that crossed the machine's
// midnight read 'Yesterday' for a row made here as today's. Only the date is moved, by one fixed step, so it runs on at the
// real pace (the waiting parts go by it); a test that fakes the date of its own starts from here too.
const RealDate = Date
const TO_NOON = new RealDate(2026, 4, 15, 12, 0, 0).getTime() - RealDate.now()
class NoonDate extends RealDate {
  constructor(...args: any[]) { super(...((args.length ? args : [RealDate.now() + TO_NOON]) as [number])) }
  static now(): number { return RealDate.now() + TO_NOON }
}
vi.stubGlobal('Date', NoonDate)
afterAll(() => { vi.unstubAllGlobals() })
const dayKey = (ts: number): string => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const noonOf = (daysAgo: number): number => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo, 12, 0, 0).getTime()
}
const startOfToday = noonOf(0) - 12 * HOUR

const TODAY_TS = Math.max(Date.now() - 60_000, startOfToday + 5_000)
const YESTERDAY_TS = noonOf(1)
const OLD_TS = noonOf(20)

const conv = (id: number, over: Record<string, unknown> = {}) => ({
  conversationId: id,
  title: `Title ${id}`,
  provider: 'claude',
  projectCwd: '/work/alpha',
  machineId: null,
  accountEmail: 'dev@example.test',
  sessionId: `s${id}`,
  nPrompt: 4,
  nReply: 6,
  nTool: 9,
  firstTs: TODAY_TS - 2 * HOUR,
  lastTs: TODAY_TS,
  live: false,
  ...over,
})

const LIVE = conv(1, { title: 'Live one', live: true, lastTs: Date.now() - 30_000, sessionId: 'live-session' })
const TODAY = conv(2, { title: 'Finished today', lastTs: TODAY_TS })
const YESTERDAY = conv(3, { title: 'Finished yesterday', lastTs: YESTERDAY_TS })
const OLD = conv(4, { title: 'Finished long ago', lastTs: OLD_TS, projectCwd: '/work/beta', machineId: 'pi' })

const recentGroups = () => ({
  building: false,
  groups: [
    { key: 'live', name: null, count: 1, live: 1, lastTs: LIVE.lastTs },
    { key: dayKey(TODAY_TS), name: null, count: 1, live: 0, lastTs: TODAY_TS },
    { key: dayKey(YESTERDAY_TS), name: null, count: 1, live: 0, lastTs: YESTERDAY_TS },
    { key: dayKey(OLD_TS), name: null, count: 1, live: 0, lastTs: OLD_TS },
  ],
})
const projectGroups = () => ({
  building: false,
  groups: [
    { key: 'alpha', name: '/work/alpha', count: 3, live: 1, lastTs: LIVE.lastTs },
    { key: 'home', name: '/home/someone', count: 2, live: 0, lastTs: YESTERDAY_TS, isHome: true },
    { key: 'beta', name: '/work/beta', count: 1, live: 0, lastTs: OLD_TS },
  ],
})
const machineGroups = () => ({
  building: false,
  groups: [
    { key: '', name: null, count: 3, live: 1, lastTs: LIVE.lastTs },
    { key: 'pi', name: 'pi', count: 1, live: 0, lastTs: OLD_TS },
  ],
})
const accountGroups = () => ({
  building: false,
  groups: [
    { key: 'dev@example.test', name: 'dev@example.test', count: 3, live: 1, lastTs: LIVE.lastTs },
    { key: '', name: null, count: 1, live: 0, lastTs: OLD_TS },
  ],
})

const rowsOf = (by: string, key: string): unknown[] => {
  if (by === 'recent') {
    if (key === 'live') return [LIVE]
    if (key === dayKey(TODAY_TS)) return [TODAY]
    if (key === dayKey(YESTERDAY_TS)) return [YESTERDAY]
    if (key === dayKey(OLD_TS)) return [OLD]
  }
  if (by === 'projects' && key === 'alpha') return [LIVE, TODAY, YESTERDAY]
  if (by === 'machines' && key === '') return [LIVE, TODAY, YESTERDAY]
  if (by === 'machines' && key === 'pi') return [OLD]
  return []
}

const groupsFn = vi.fn()
const conversationsFn = vi.fn()
const outlineFn = vi.fn()
const conversationForSession = vi.fn()
const search = vi.fn()
const deleteConversation = vi.fn()
const clearAll = vi.fn()
const onNewMessages = vi.fn()
const setFollow = vi.fn()
const updateSettings = vi.fn()
let push: (e: Record<string, unknown>) => void = () => {}

const conversationFn = vi.fn()
const sessionDetail = vi.fn()
const resumeTarget = vi.fn()
const exportConversation = vi.fn()
const renameConversation = vi.fn()
const openProjectFolder = vi.fn()
const jumpToSpy = vi.fn().mockResolvedValue(undefined)
const hook = vi.hoisted(() => {
  const page = [{ runId: 7, idx: 0, ts: 1, role: 'assistant', kind: 'message', content: 'hi', toolName: null, toolMeta: null }]
  return {
    page,
    scopes: [] as unknown[],
    /** The line each call of the hook was given to open the window on (its second argument). */
    openings: [] as unknown[],
    state: { loading: false, messages: page as unknown[] },
    rerender: (() => {}) as () => void,
  }
})
vi.mock('../../../src/renderer/hooks/useWindowedTurns', async () => {
  const react = await import('react')
  return {
    useWindowedTurns: (scope: unknown, opening: { runId: number; idx: number } | null = null) => {
      const [, force] = react.useState(0)
      hook.rerender = () => force((n: number) => n + 1)
      hook.scopes.push(scope)
      hook.openings.push(opening)
      // The real hook opens its window on the line it is given, as a jump does: at its first load, once.
      react.useEffect(() => { if (opening) void jumpToSpy(opening) }, []) // eslint-disable-line react-hooks/exhaustive-deps
      return {
        messages: hook.state.messages,
        pageCount: 1,
        follow: true,
        loading: hook.state.loading,
        loadingOlder: false,
        error: null,
        setFollow: vi.fn(),
        loadOlder: vi.fn().mockResolvedValue(undefined),
        jumpTo: jumpToSpy,
        prependToken: 0,
        jumpTarget: null,
      }
    },
  }
})

let loggingEnabled = true
// The saved Chat or Plain choice: the store answers it, and tells the page when it changes (as the real one does).
let logsView: 'chat' | 'plain' | undefined
const settingsListeners = new Set<() => void>()
vi.mock('../../../src/renderer/stores/settingsStore', async () => {
  const react = await import('react')
  let cache: any = null
  let cacheKey = ''
  const state = () => {
    const key = `${loggingEnabled}|${logsView}`
    if (key !== cacheKey) { cacheKey = key; cache = { settings: { loggingEnabled, logsView, accountAliases: {}, sentinelEnabled: true, theme: 'dark' }, updateSettings } }
    return cache
  }
  const subscribe = (l: () => void) => { settingsListeners.add(l); return () => { settingsListeners.delete(l) } }
  return { useSettingsStore: Object.assign((sel: any) => react.useSyncExternalStore(subscribe, () => sel(state())), { getState: state }) }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))

import GlobalLogsView from '../../../src/renderer/components/GlobalLogsView'
import { LIST_REFRESH_MS } from '../../../src/renderer/components/logs/list-words'
import { FLASH_MS } from '../../../src/renderer/components/logs/useConversationActions'
import { useSentinelStore } from '../../../src/renderer/stores/sentinelStore'
import { PageCloseScope, TabOnScreen } from '../../../src/renderer/stores/paneOcclusionStore'
import { SNIPPET_MARK_CLOSE as C, SNIPPET_MARK_OPEN as O } from '../../../src/shared/logs-conversations'

// Real waits: `wait`, `mount` and `click` below run on real timers, and so do most tests of this file, WAIT42 PR 4's other tests
// among them (short waits: 20 to 60 ms; a search is waited for itself, however long the page's debounce takes). The list's build refreshes every 2 s, so the
// two tests that wait for that (mountOnFakeClock, further down) run on a fake clock and wait for nothing.
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const roots: Array<() => void> = []
const mount = async (el: React.ReactElement) => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(el) })
  await act(async () => { await wait(40) })
  const cleanup = () => { root.unmount(); container.remove() }
  roots.push(cleanup)
  return { container, cleanup }
}
const click = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); await wait(30) }) }
// The page searches on a timer of its own once the typing stops: the search itself is waited for, never a fixed time.
const searched = async (n: number) => {
  await act(async () => {
    await vi.waitFor(() => expect(search.mock.calls.length).toBeGreaterThanOrEqual(n), { timeout: 4_000 })
    await Promise.resolve(search.mock.results[n - 1]!.value).catch(() => {}) // its answer, or its failure, is in
  })
}
/** Longer than the page waits before it searches: for the cases that expect no search. */
const QUIET_MS = 360
/** Types into the search field, and returns once the search that makes is answered and drawn. A case that expects no search
 *  says how long it gives the page instead (`quietMs`). */
const typeInto = async (input: HTMLInputElement, value: string, quietMs?: number) => {
  const next = search.mock.calls.length + 1
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    if (quietMs !== undefined) await wait(quietMs)
  })
  if (quietMs === undefined) await searched(next)
}
const byId = (c: ParentNode, id: string) => c.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const allById = (c: ParentNode, id: string) => Array.from(c.querySelectorAll(`[data-testid="${id}"]`)) as HTMLElement[]
const button = (c: ParentNode, text: RegExp | string) =>
  (Array.from(c.querySelectorAll('button')) as HTMLElement[]).find((b) => (typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? ''))) as HTMLElement | undefined
const searchBox = (c: ParentNode) => c.querySelector('[role="searchbox"]') as HTMLInputElement
const openTitle = (c: ParentNode) => c.querySelector('[data-testid="logs-conversation"] h2')?.textContent
const menuItem = (text: string) => (Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLElement[]).find((b) => b.textContent?.trim() === text)

beforeEach(() => {
  loggingEnabled = true
  logsView = undefined
  hook.state = { loading: false, messages: hook.page }
  hook.scopes = []
  hook.openings = []
  for (const f of [groupsFn, conversationsFn, outlineFn, conversationFn, sessionDetail, conversationForSession, search, deleteConversation, clearAll, onNewMessages, setFollow, updateSettings, jumpToSpy, resumeTarget, exportConversation, renameConversation, openProjectFolder]) f.mockReset()
  resumeTarget.mockResolvedValue(null)
  exportConversation.mockResolvedValue({ written: 3 })
  renameConversation.mockImplementation(async (a: { name: string }) => ({ title: a.name === '' ? 'Derived title' : a.name }))
  openProjectFolder.mockResolvedValue({ opened: true })
  jumpToSpy.mockResolvedValue(undefined)
  groupsFn.mockImplementation(async ({ by }: { by: string }) => ({ recent: recentGroups, projects: projectGroups, machines: machineGroups, accounts: accountGroups, dates: recentGroups }[by]!()))
  conversationsFn.mockImplementation(async ({ by, key }: { by: string; key: string }) => rowsOf(by, key))
  outlineFn.mockResolvedValue({ prompts: [], resumes: [] })
  conversationForSession.mockResolvedValue(null)
  search.mockResolvedValue([])
  deleteConversation.mockResolvedValue({ deleted: true, deletedRuns: 1, deletedMessages: 8 })
  clearAll.mockResolvedValue({ deletedRuns: 3, deletedMessages: 30 })
  setFollow.mockResolvedValue(undefined)
  updateSettings.mockImplementation(async (patch: Record<string, unknown>) => {
    if ('logsView' in patch) { logsView = patch.logsView as 'chat' | 'plain'; settingsListeners.forEach((l) => l()) }
  })
  conversationFn.mockResolvedValue(null)
  sessionDetail.mockResolvedValue(null)
  onNewMessages.mockImplementation((cb: (e: Record<string, unknown>) => void) => { push = cb; return () => {} })
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  ;(globalThis as any).confirm = vi.fn(() => true)
  ;(globalThis as any).window.confirm = (globalThis as any).confirm
  ;(globalThis as any).window.electronAPI = {
    logs2: { conversationGroups: groupsFn, conversations: conversationsFn, outline: outlineFn, conversation: conversationFn, conversationForSession, search, deleteConversation, clearAll, onNewMessages, setFollow, readMessages: vi.fn().mockResolvedValue([]), resumeTarget, exportConversation, renameConversation, openProjectFolder },
    tokenomics: { sessionDetail },
  }
})
afterEach(() => { while (roots.length) roots.pop()!() })

describe('GlobalLogsView: the conversations', () => {
  it('opens on Recent with the latest finished conversation open, never on an empty pane', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(groupsFn).toHaveBeenCalledWith({ by: 'recent' })
    expect(openTitle(container)).toBe('Finished today')
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 2 })
    expect(byId(container, 'chat-transcript')).toBeTruthy()
    expect(allById(container, 'log-conversation').find((r) => r.getAttribute('aria-current') === 'true')?.textContent).toContain('Finished today')
  })

  it('with only a live conversation, that one is open', async () => {
    groupsFn.mockResolvedValue({ building: false, groups: [recentGroups().groups[0]] })
    const { container } = await mount(<GlobalLogsView />)
    expect(openTitle(container)).toBe('Live one')
  })

  it('the head: Logs, the count, a labelled search field and a More menu: Export all, Transcripts settings, a rule, Delete all', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('Transcripts')
    expect(byId(container, 'logs-count')?.textContent).toBe('4 conversations')
    const box = searchBox(container)
    expect(box.placeholder).toBe('Search')
    expect(box.getAttribute('aria-label')).toBe('Search conversations')
    const more = container.querySelector('[data-testid="logs-more"]') as HTMLElement
    expect(more.getAttribute('aria-label')).toBe('More')
    await click(more)
    expect(menuItem('Delete all')).toBeTruthy()
    const rows = Array.from(byId(document.body, 'logs-menu')!.querySelectorAll('[role="menuitem"], [role="separator"]')).map((e) => (e.getAttribute('role') === 'separator' ? '---' : e.textContent?.trim()))
    expect(rows).toEqual(['Export all', 'Transcripts settings', '---', 'Delete all'])
  })

  it('Transcripts settings opens Settings on General at the Logs group (the app:openSettings link), and closes the menu', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const heard: unknown[] = []
    const listen = (e: Event) => { heard.push((e as CustomEvent).detail) }
    window.addEventListener('app:openSettings', listen)
    try {
      await click(container.querySelector('[data-testid="logs-more"]')!)
      await click(menuItem('Transcripts settings')!)
    } finally {
      window.removeEventListener('app:openSettings', listen)
    }
    expect(heard).toEqual([{ tab: 'general', section: 'logs' }])
    expect(byId(document.body, 'logs-menu')).toBeNull()
  })

  it('the count says one conversation in the singular', async () => {
    groupsFn.mockResolvedValue({ building: false, groups: [recentGroups().groups[1]] })
    const { container } = await mount(<GlobalLogsView />)
    expect(byId(container, 'logs-count')?.textContent).toBe('1 conversation')
  })

  it('five chips in the group Group by, Recent pressed; a group is read when it is shown', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const row = container.querySelector('[role="group"][aria-label="Group by"]') as HTMLElement
    const chips = Array.from(row.querySelectorAll('button'))
    expect(chips.map((c) => c.textContent)).toEqual(['Recent', 'Projects', 'Machines', 'Accounts', 'Dates'])
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false'])
    await click(chips[1])
    expect(groupsFn).toHaveBeenCalledWith({ by: 'projects' })
    expect(Array.from(row.querySelectorAll('button')).map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false', 'false'])
  })

  it('Recent: a live tray, then a day; a day with nothing in the last 7 days is a name and a count, read only when opened', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const names = allById(container, 'log-group').map((g) => g.querySelector('[data-testid="log-group-name"]')?.textContent)
    expect(names).toEqual(['Live', 'Today', 'Yesterday', expect.stringMatching(/^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}( \d{4})?$/)])
    const old = allById(container, 'log-group')[3]
    const fold = old.querySelector('[data-testid="log-group-fold"]') as HTMLElement
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(fold.textContent).toContain('1')
    expect(old.querySelectorAll('[data-testid="log-conversation"]')).toHaveLength(0)
    expect(conversationsFn.mock.calls.some(([a]: any[]) => a.key === dayKey(OLD_TS))).toBe(false)
    await click(fold)
    expect(conversationsFn).toHaveBeenCalledWith({ by: 'recent', key: dayKey(OLD_TS), limit: 5 })
    expect(old.querySelectorAll('[data-testid="log-conversation"]')).toHaveLength(1)
    expect(fold.getAttribute('aria-expanded')).toBe('true')
  })

  it('an open group whose rows are on their way shows the waiting line in its place: an edge that says Loading', async () => {
    groupsFn.mockResolvedValue({ building: false, groups: [{ key: dayKey(TODAY_TS), name: null, count: 3, live: 0, lastTs: TODAY_TS }] })
    conversationsFn.mockImplementation(() => new Promise(() => {}))
    const { container } = await mount(<GlobalLogsView />)
    await act(async () => { await wait(330) })
    { const w = container.querySelector('[data-testid="logs-group-wait"]')!; expect(w.getAttribute('data-wait-form')).toBe('edge'); expect(w.querySelector('output')!.textContent).toBe('Loading') }
  })

  it('a group shows its newest five and a More fold with the rest; More reads the page after the last row', async () => {
    const many = Array.from({ length: 12 }, (_, i) => conv(100 + i, { title: `Row ${i}`, lastTs: TODAY_TS - i * 1000 }))
    groupsFn.mockResolvedValue({ building: false, groups: [{ key: dayKey(TODAY_TS), name: null, count: 12, live: 0, lastTs: TODAY_TS }] })
    conversationsFn.mockImplementation(async ({ before, limit }: { before?: { lastTs: number; conversationId: number }; limit: number }) => {
      const from = before ? many.findIndex((m) => m.conversationId === before.conversationId) + 1 : 0
      return many.slice(from, from + limit)
    })
    const { container } = await mount(<GlobalLogsView />)
    expect(conversationsFn).toHaveBeenCalledWith({ by: 'recent', key: dayKey(TODAY_TS), limit: 5 })
    expect(allById(container, 'log-conversation')).toHaveLength(5)
    const more = byId(container, 'log-group-more')!
    expect(more.textContent).toContain('More')
    expect(more.textContent).toContain('7')
    await click(more)
    const page2 = conversationsFn.mock.calls.map(([a]: any[]) => a).find((a: any) => a.before)
    expect(page2).toEqual({ by: 'recent', key: dayKey(TODAY_TS), before: { lastTs: many[4].lastTs, conversationId: many[4].conversationId }, limit: expect.any(Number) })
    expect(page2.limit).toBeLessThanOrEqual(200)
    expect(allById(container, 'log-conversation')).toHaveLength(12)
    expect(byId(container, 'log-group-more')).toBeNull()
  })

  it('a row is a button: its title, its project, its prompts and the time; a live one carries a green dot and its age', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const rows = allById(container, 'log-conversation')
    expect(rows.every((r) => r.tagName === 'BUTTON')).toBe(true)
    const finished = rows.find((r) => r.textContent?.includes('Finished today'))!
    expect(finished.textContent).toContain('alpha')
    expect(finished.textContent).toContain('4 prompts')
    expect(finished.textContent).toMatch(/\d{2}:\d{2}/)
    const live = rows.find((r) => r.textContent?.includes('Live one'))!
    expect(live.querySelector('[role="img"][aria-label="Live"]')).toBeTruthy()
    expect(live.textContent).toMatch(/now|\d+ min/)
  })

  it('a conversation that ran on another machine says which', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await click(byId(container, 'log-group-fold')!)
    const old = allById(container, 'log-conversation').find((r) => r.textContent?.includes('Finished long ago'))!
    expect(old.textContent).toContain('pi')
  })

  it('pressing a row opens that conversation: the transcript is read for it and the row is the current one', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const live = allById(container, 'log-conversation').find((r) => r.textContent?.includes('Live one'))!
    await click(live)
    expect(openTitle(container)).toBe('Live one')
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 1 })
    expect(live.getAttribute('aria-current')).toBe('true')
  })

  it('Projects: a name for the folder, Home folder for the home folder; Machines: This computer; Accounts: No account', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const names = () => allById(container, 'log-group').map((g) => g.querySelector('[data-testid="log-group-name"]')?.textContent)
    await click(button(container, 'Projects')!)
    expect(names()).toEqual(['alpha', 'Home folder', 'beta'])
    await click(button(container, 'Machines')!)
    expect(names()).toEqual(['This computer', 'pi'])
    await click(button(container, 'Accounts')!)
    expect(names()).toEqual(['dev@example.test', 'No account'])
  })

  it('in Projects a row does not repeat its project', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await click(button(container, 'Projects')!)
    const alpha = allById(container, 'log-group')[0]
    expect(alpha.querySelector('[data-testid="log-conversation"]')!.textContent).not.toContain('alpha')
  })
})

describe('GlobalLogsView: states', () => {
  it('while the build runs: the waiting line (the part draws nothing for its first 300 ms)', async () => {
    groupsFn.mockResolvedValue({ building: true, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    expect(container.querySelector('[data-testid="logs-list"] [data-testid="logs-list-wait"]')).toBeTruthy()
    expect(container.textContent).not.toMatch(/No conversations yet|Loading|loading|Could not load/)
    await act(async () => { await wait(330) })
    { const w = container.querySelector('[data-testid="logs-list-wait"]')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('output')!.textContent).toBe('Building list') }
    { const w = container.querySelector('[data-testid="logs-page-wait"]')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('output')!.textContent).toBe('Loading') }
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeFalsy()
  })

  it('while the list is first read: the waiting line says Loading (its other word, Building list, is the build above)', async () => {
    groupsFn.mockImplementation(() => new Promise(() => {}))
    const { container } = await mount(<GlobalLogsView />)
    expect(container.querySelector('[data-testid="logs-list"] [data-testid="logs-list-wait"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="logs-list-wait"] .wt-light')).toBeNull()
    expect(container.textContent).not.toMatch(/No conversations yet|Loading|Could not load/)
    await act(async () => { await wait(330) })
    const w = container.querySelector('[data-testid="logs-list-wait"]')!
    expect(w.getAttribute('data-wait-form')).toBe('column')
    expect(w.querySelector('.wt-light')).not.toBeNull()
    expect(w.querySelector('output')!.textContent).toBe('Loading')
    expect(container.querySelector('[data-testid="logs-page-wait"] output')!.textContent).toBe('Loading')
  })

  it('when the build ends the list is read again and opens on the latest', async () => {
    groupsFn.mockResolvedValueOnce({ building: true, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    expect(groupsFn).toHaveBeenCalledTimes(1)
    await act(async () => { push({ sessionId: '', configId: null, count: 0, built: true }); await wait(40) })
    expect(groupsFn).toHaveBeenCalledTimes(2)
    expect(openTitle(container)).toBe('Finished today')
  })

  it('nothing indexed: "No conversations yet", and nothing else to do', async () => {
    groupsFn.mockResolvedValue({ building: false, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('No conversations yet')
    expect(container.querySelector('[data-testid="logs-conversation"]')).toBeFalsy()
  })

  it('a list that cannot be read: "Could not load" and Retry, which reads it again', async () => {
    groupsFn.mockRejectedValueOnce(new Error('worker down'))
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('Could not load')
    await click(button(container, 'Retry')!)
    expect(groupsFn).toHaveBeenCalledTimes(2)
    expect(container.textContent).not.toContain('Could not load')
    expect(openTitle(container)).toBe('Finished today')
  })

  it('a group whose rows cannot be read says so in its place, with Retry', async () => {
    let failLive = true
    conversationsFn.mockImplementation(async ({ by, key }: { by: string; key: string }) => {
      if (key === 'live' && failLive) { failLive = false; throw new Error('busy') }
      return rowsOf(by, key)
    })
    const { container } = await mount(<GlobalLogsView />)
    const live = allById(container, 'log-group')[0]
    expect(live.textContent).toContain('Could not load')
    await click(button(live, 'Retry')!)
    expect(live.textContent).not.toContain('Could not load')
    expect(live.textContent).toContain('Live one')
  })

  it('logging off: "Indexing is off" and Turn on, which saves the setting', async () => {
    loggingEnabled = false
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('Indexing is off')
    expect(groupsFn).not.toHaveBeenCalled()
    await click(button(container, 'Turn on')!)
    expect(updateSettings).toHaveBeenCalledWith({ loggingEnabled: true })
  })

  it('the old "select a slot" state is gone: nothing in the page names a slot', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).not.toMatch(/slot/i)
  })
})

describe('GlobalLogsView: search', () => {
  const hit = (over: Record<string, unknown> = {}) => ({
    runId: 7, idx: 4, conversationId: 3, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null,
    title: 'Finished yesterday', live: false,
    snippet: `a ${O}needle${C} here`, ...over,
  })

  it('typing reads the search once the typing stops, and the matches replace the list: the line with the word marked, the time, the project', async () => {
    search.mockResolvedValue([hit(), hit({ idx: 9, machineId: 'pi', snippet: `second ${O}needle${C}` })])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenCalledWith({ query: 'needle', limit: 101 }) // one more than is shown, so "100+" is true
    const hits = allById(container, 'log-hit')
    expect(hits).toHaveLength(2)
    expect(hits[0].querySelector('mark')?.textContent).toBe('needle')
    expect(hits[0].textContent).toContain('alpha')
    expect(hits[1].textContent).toContain('pi')
    expect(allById(container, 'log-conversation')).toHaveLength(0)
  })

  it('picking a match opens its conversation at that line, and the matches stay until the field is cleared', async () => {
    search.mockResolvedValue([hit(), hit({ runId: 8, idx: 2, conversationId: 2, title: 'Finished today', snippet: `other ${O}needle${C}` })])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    await click(allById(container, 'log-hit')[0])
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 3 })
    expect(jumpToSpy).toHaveBeenCalledWith({ runId: 7, idx: 4 })
    expect(searchBox(container).value).toBe('needle')
    expect(allById(container, 'log-hit')).toHaveLength(2)
    await click(allById(container, 'log-hit')[1])
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 2 })
    expect(jumpToSpy).toHaveBeenLastCalledWith({ runId: 8, idx: 2 })
    expect(allById(container, 'log-hit')).toHaveLength(2)
  })

  it('picking a match in a conversation that is not open opens its window on that line: the hook is given the line, and jumpTo is not asked for it again', async () => {
    search.mockResolvedValue([hit()])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    await click(allById(container, 'log-hit')[0])
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 3 })
    expect(hook.openings.at(-1)).toEqual({ runId: 7, idx: 4 })
    expect(jumpToSpy).toHaveBeenCalledTimes(1)
    expect(jumpToSpy).toHaveBeenCalledWith({ runId: 7, idx: 4 })
  })

  it('a conversation opened from the list or the Memory link opens with no line, at its end', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(hook.openings.at(-1)).toBeNull()
    await click(allById(container, 'log-conversation')[1])
    expect(hook.openings.at(-1)).toBeNull()
  })

  it('a second match in the open conversation jumps within it, without reading it again', async () => {
    search.mockResolvedValue([hit(), hit({ idx: 9, snippet: `again ${O}needle${C}` })])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    await click(allById(container, 'log-hit')[0])
    const reads = hook.scopes.length
    await click(allById(container, 'log-hit')[1])
    expect(jumpToSpy).toHaveBeenLastCalledWith({ runId: 7, idx: 9 })
    expect(hook.scopes.slice(reads).every((s) => JSON.stringify(s) === JSON.stringify({ conversationId: 3 }))).toBe(true)
  })

  it('the clear button empties the field and the list comes back', async () => {
    search.mockResolvedValue([hit()])
    const { container } = await mount(<GlobalLogsView />)
    expect(container.querySelector('[aria-label="Clear search"]')).toBeFalsy()
    await typeInto(searchBox(container), 'needle')
    await click(container.querySelector('[aria-label="Clear search"]')!)
    expect(searchBox(container).value).toBe('')
    expect(allById(container, 'log-hit')).toHaveLength(0)
    expect(allById(container, 'log-conversation').length).toBeGreaterThan(0)
  })

  it('no matches: "No matches"', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'zzz')
    expect(container.textContent).toContain('No matches')
    expect(container.textContent).not.toContain('Search failed')
  })

  it('a search that fails is not "No matches": "Search failed" and Retry, which searches again', async () => {
    search.mockRejectedValueOnce(new Error('worker down'))
    search.mockResolvedValue([hit()])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    expect(container.textContent).toContain('Search failed')
    expect(container.textContent).not.toContain('No matches')
    await click(button(container, 'Retry')!)
    // The page searches again on a timer it sets only once it has drawn the press. A draw slower than the press's own
    // wait ends that wait first, so what is waited for here is the second search itself.
    await searched(2)
    expect(search).toHaveBeenCalledTimes(2)
    expect(allById(container, 'log-hit')).toHaveLength(1)
    expect(container.textContent).not.toContain('Search failed')
  })

  it('/ puts the cursor in the search field; Escape clears it', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })) })
    expect(document.activeElement).toBe(searchBox(container))
    expect(searchBox(container).value).toBe('')
    await typeInto(searchBox(container), 'needle')
    await act(async () => { searchBox(container).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(20) })
    expect(searchBox(container).value).toBe('')
  })

  it('/ is not taken while the page is in a tab that is not on screen, and is once it is', async () => {
    const hidden = await mount(<TabOnScreen shown={false}><GlobalLogsView /></TabOnScreen>)
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })) })
    expect(document.activeElement).not.toBe(searchBox(hidden.container))
    const shown = await mount(<TabOnScreen shown><GlobalLogsView /></TabOnScreen>)
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })) })
    expect(document.activeElement).toBe(searchBox(shown.container))
  })

  it('/ typed into another field is not taken from it', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const other = document.createElement('input')
    document.body.appendChild(other)
    other.focus()
    await act(async () => { other.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })) })
    expect(document.activeElement).toBe(other)
    expect(document.activeElement).not.toBe(searchBox(container))
    other.remove()
  })

  it('Up and Down move through the rows', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const rows = allById(container, 'log-conversation')
    rows[0].focus()
    await act(async () => { rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })) })
    expect(document.activeElement).toBe(rows[1])
    await act(async () => { rows[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })) })
    expect(document.activeElement).toBe(rows[0])
  })
})

describe('GlobalLogsView: the page\'s Export all, a rename, and the places Resume and Tokenomics go to', () => {
  it('Export all asks main for every conversation as Markdown, by nothing but that and the harnesses\' names, and says Saved', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    expect(exportConversation).toHaveBeenCalledTimes(1)
    const arg = exportConversation.mock.calls[0][0]
    expect(Object.keys(arg).sort()).toEqual(['all', 'format', 'names'])
    expect(arg.all).toBe(true)
    expect(arg.format).toBe('markdown')
    expect(arg.names.claude).toBe('Claude')
    // the count of what it wrote (the mock answers 3), which stays until it is dismissed or the next press
    expect(byId(container, 'logs-flash')?.textContent).toBe('3 saved')
  })

  it('while Export all runs the line runs along the head, at once, and says Exporting to a reader alone; the menu says nothing of it', async () => {
    exportConversation.mockReturnValueOnce(new Promise(() => {}))
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    const w = container.querySelector('[data-testid="logs-export-wait"]')!
    expect(w.getAttribute('data-wait-form')).toBe('edge')
    expect(w.querySelector('.wt-light')).not.toBeNull()
    expect(w.querySelector('output')!.className).toMatch(/\bsr-only\b/)
    expect(w.querySelector('output')!.textContent).toBe('Exporting')
  })

  it('Export all says how many it saved with thousands apart, and the count stays (the clock does not take it)', async () => {
    exportConversation.mockResolvedValueOnce({ written: 1234 })
    const { container } = await mount(<GlobalLogsView />)
    // the page's helpers wait on real timers: the clock is taken over after the page is up, and the presses go through it
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); await vi.advanceTimersByTimeAsync(5) }) }
      await press(container.querySelector('[data-testid="logs-more"]')!)
      await press(menuItem('Export all')!)
      expect(byId(container, 'logs-flash')?.textContent).toBe('1,234 saved')
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
      expect(byId(container, 'logs-flash')?.textContent).toBe('1,234 saved')
      await press(byId(container, 'logs-flash-dismiss')!)
      expect(byId(container, 'logs-flash')?.textContent ?? '').toBe('')
    } finally {
      vi.useRealTimers()
    }
  })

  it('conversations that could not be written are counted beside those that were, in red', async () => {
    exportConversation.mockResolvedValueOnce({ written: 7, failed: 3 })
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    expect(byId(container, 'logs-flash')?.textContent).toBe('7 saved, 3 failed')
    expect(byId(container, 'logs-flash')?.getAttribute('data-tone')).toBe('bad')
  })

  it('nothing to export is its own word, not Saved', async () => {
    exportConversation.mockResolvedValueOnce({ written: 0 })
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    expect(byId(container, 'logs-flash')?.textContent).toBe('Nothing to export')
  })

  it('while Export all runs the word says so and the item is off with Exporting: a second press starts nothing', async () => {
    let finish: (v: unknown) => void = () => {}
    exportConversation.mockImplementationOnce(() => new Promise((r) => { finish = r }))
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    expect(byId(container, 'logs-flash')?.textContent).toBe('Exporting')
    await click(container.querySelector('[data-testid="logs-more"]')!)
    const item = menuItem('Export all')!
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Exporting')
    await click(item)
    expect(exportConversation).toHaveBeenCalledTimes(1)
    await act(async () => { finish({ written: 5 }); await new Promise((r) => setTimeout(r, 20)) })
    expect(byId(container, 'logs-flash')?.textContent).toBe('5 saved')
    // the menu was left open by the refused press, and the item is on again the moment the export ends
    expect(menuItem('Export all')!.getAttribute('aria-disabled')).not.toBe('true')
  })

  it('main telling it that an Export all is already running (a page opened again meanwhile) says Exporting, and the word goes by itself: the run is not this page\'s to wait for', async () => {
    exportConversation.mockResolvedValueOnce({ busy: true })
    const { container } = await mount(<GlobalLogsView />)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); await vi.advanceTimersByTimeAsync(5) }) }
      await press(container.querySelector('[data-testid="logs-more"]')!)
      await press(menuItem('Export all')!)
      expect(byId(container, 'logs-flash')?.textContent).toBe('Exporting')
      expect(byId(container, 'logs-flash-dismiss')).toBeNull()
      // a word that stayed would say Exporting for ever after the run it names has ended
      await act(async () => { await vi.advanceTimersByTimeAsync(FLASH_MS + 100) })
      expect(byId(container, 'logs-flash')?.textContent ?? '').toBe('')
    } finally {
      vi.useRealTimers()
    }
  })

  // The page that is replaced in the page tab is closed, and an export answers to nothing once it is: while one runs the page
  // holds unfinished work (usePageKeep, as a form half filled does), so another page opening hides this one and its count is
  // there on return.
  it('Export all holds the page while it runs: another page opening hides it, and its count is there when it is shown again', async () => {
    let finish: (v: unknown) => void = () => {}
    exportConversation.mockImplementationOnce(() => new Promise((r) => { finish = r }))
    const told: boolean[] = []
    const page = (shown: boolean) => (
      <PageCloseScope shown={shown} onKept={(on) => { told.push(on) }}>
        <Activity mode={shown ? 'visible' : 'hidden'}><TabOnScreen shown={shown}><GlobalLogsView /></TabOnScreen></Activity>
      </PageCloseScope>
    )
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(() => { root.unmount(); container.remove() })
    await act(async () => { root.render(page(true)) })
    await act(async () => { await wait(40) })
    expect(told).toEqual([])
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    expect(byId(container, 'logs-flash')?.textContent).toBe('Exporting')
    expect(told).toEqual([true])
    // another page opens: this one is hidden, not closed, and still holds the work
    await act(async () => { root.render(page(false)) })
    await act(async () => { await wait(20) })
    expect(told.at(-1)).toBe(true)
    await act(async () => { finish({ written: 5 }); await wait(20) })
    await act(async () => { root.render(page(true)) })
    await act(async () => { await wait(40) })
    expect(byId(container, 'logs-flash')?.textContent).toBe('5 saved')
    expect(told.at(-1)).toBe(false)
  })

  it('Export all that is cancelled says nothing; one that fails says Failed', async () => {
    const { container } = await mount(<GlobalLogsView />)
    exportConversation.mockResolvedValueOnce({ cancelled: true })
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    expect(byId(container, 'logs-flash')?.textContent ?? '').toBe('')
    exportConversation.mockRejectedValueOnce(new Error('disk'))
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Export all')!)
    expect(byId(container, 'logs-flash')?.textContent).toBe('Failed')
  })

  it('Export all is asked only by the press: opening the page and the menu asks nothing of the channels of the actions but the target', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    expect(exportConversation).not.toHaveBeenCalled()
    expect(renameConversation).not.toHaveBeenCalled()
    expect(openProjectFolder).not.toHaveBeenCalled()
    expect(resumeTarget).toHaveBeenCalledWith({ conversationId: 2 })
  })

  it('a rename changes the title in the head at once and reads the list again (its row has the new title)', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const reads = groupsFn.mock.calls.length
    await click(container.querySelector('[data-testid="logs-conversation-more"]')!)
    await click(menuItem('Rename')!)
    const input = container.querySelector('[data-testid="logs-conversation"] h2 input') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'My name')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await wait(5)
    })
    // main now holds the name: the list's rows say it too
    conversationsFn.mockImplementation(async ({ by, key }: { by: string; key: string }) => (rowsOf(by, key) as Array<{ conversationId: number }>).map((r) => (r.conversationId === 2 ? { ...r, title: 'My name' } : r)))
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(40) })
    expect(renameConversation).toHaveBeenCalledWith({ conversationId: 2, name: 'My name' })
    expect(openTitle(container)).toBe('My name')
    expect(groupsFn.mock.calls.length).toBeGreaterThan(reads)
  })

  // The title's field in the head (2.1.3-beta.40 merge check): the title and the spacer both took a share of the free room, so the field
  // was about 140 px wide, and a browser scrolls a field it selects to the end of the selection, which cut off the first letter.
  it('the rename field opens with its start in view: the text is selected, then the field is scrolled back to its first letter', async () => {
    const select = vi.spyOn(HTMLInputElement.prototype, 'select').mockImplementation(function (this: HTMLInputElement) { this.scrollLeft = 120 })
    try {
      const { container } = await mount(<GlobalLogsView />)
      await click(container.querySelector('[data-testid="logs-conversation-more"]')!)
      await click(menuItem('Rename')!)
      const input = container.querySelector('[data-testid="logs-conversation"] h2 input') as HTMLInputElement
      expect(input).toBeTruthy()
      expect(select).toHaveBeenCalled()
      expect(input.scrollLeft).toBe(0)
    } finally {
      select.mockRestore()
    }
  })

  it('while the title is a field the head\'s spacer takes no room, so the field has all of it (the title and the spacer each had flex: 1 and shared it)', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
    expect(css).toMatch(/^\.lg-sp \{ flex: 1;/m)
    expect(css).toMatch(/^\.lg-ctitle:has\(\.lg-rename\) \{ flex: 1;/m)
    expect(css).toMatch(/^\.lg-chead:has\(\.lg-rename\) \.lg-sp \{ display: none; \}/m)
  })

  it('Resume goes on to the sessions and Open in Tokenomics to Tokenomics: the page hands them on', async () => {
    const goSessions = vi.fn()
    const goTokenomics = vi.fn()
    resumeTarget.mockResolvedValue({ uuid: '33333333-3333-4333-8333-333333333333', cwd: '/work/alpha', configId: 'cfg-a', provider: 'claude', machineId: null, fileThere: true })
    const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
    const { useTokenomicsStore } = await import('../../../src/renderer/stores/tokenomicsStore')
    useConfigStore.setState({ configs: [{ id: 'cfg-a', label: 'Alpha', workingDirectory: '/work/alpha', color: '#fff', sessionType: 'local', provider: 'claude' }] as any })
    // Tokenomics has a record of it (a cost, read for the files the head names), or the item is off
    conversationFn.mockResolvedValue({
      facts: { conversationId: 2, provider: 'claude', projectCwd: '/work/alpha', machineId: null, sessionId: 's2', live: false, firstTs: TODAY_TS - 2 * HOUR, lastTs: TODAY_TS, nPrompt: 4, nReply: 6, nTool: 0, nFile: 0, activeMs: HOUR, runs: 1, accounts: [], fileKeys: ['k1'] },
      tools: [], files: [],
    })
    sessionDetail.mockResolvedValue({ sessionId: '33333333-3333-4333-8333-333333333333', costUsd: 1.5, model: 'm', lastTs: 1 })
    const selectSession = vi.fn(async () => {})
    useTokenomicsStore.setState({ selectSession, pendingSession: null } as any)
    const { container } = await mount(<GlobalLogsView onNavigateToSessions={goSessions} onOpenTokenomics={goTokenomics} />)
    await click(container.querySelector('[data-testid="logs-conversation-more"]')!)
    await click(menuItem('Open in Tokenomics')!)
    // the page opens fresh and lets go of a pick: it is asked, once, to open on this session (the pick is not made here)
    expect(useTokenomicsStore.getState().pendingSession?.id).toBe('33333333-3333-4333-8333-333333333333')
    expect(selectSession).not.toHaveBeenCalled()
    expect(goTokenomics).toHaveBeenCalledTimes(1)
    expect(goSessions).not.toHaveBeenCalled()
  })
})

describe('GlobalLogsView: delete', () => {
  const openMore = async (container: HTMLElement) => {
    const more = container.querySelector('[data-testid="logs-conversation-more"]') as HTMLElement
    await click(more)
  }

  it('Delete is in the open conversation\'s menu and asks in the app\'s own dialog, never the browser\'s', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await openMore(container)
    await click(menuItem('Delete')!)
    expect((globalThis as any).confirm).not.toHaveBeenCalled()
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog.textContent).toContain('Delete conversation')
    // it names the conversation it deletes
    expect(byId(dialog, 'logs-delete-name')?.textContent).toBe('Finished today')
    expect(deleteConversation).not.toHaveBeenCalled()
    await click(button(dialog, 'Cancel')!)
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
    expect(deleteConversation).not.toHaveBeenCalled()
  })

  // The dialog is modal: a keyboard or screen-reader user is put inside it (on Cancel, never on the red button), Tab stays in it, and
  // Escape is Cancel. Without a trap the dialog's buttons came last in the tab order, behind the whole page.
  it('the dialog takes focus on Cancel, not on Delete; Tab from its last control comes round to its first; Escape closes it', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await openMore(container)
    await click(menuItem('Delete')!)
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(document.activeElement).toBe(button(dialog, 'Cancel'))
    const del = button(dialog, 'Delete')!
    del.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    await act(async () => { del.dispatchEvent(tab) })
    expect(tab.defaultPrevented).toBe(true)
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).not.toBe(del)
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
  })

  it('confirming deletes it, reads the list again and opens the next latest', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await openMore(container)
    await click(menuItem('Delete')!)
    groupsFn.mockResolvedValue({ building: false, groups: [recentGroups().groups[0], recentGroups().groups[2]] })
    await click(button(document.querySelector('[role="dialog"]') as HTMLElement, 'Delete')!)
    expect(deleteConversation).toHaveBeenCalledWith({ conversationId: 2 })
    expect((globalThis as any).confirm, 'not asked a second time, in the browser\'s way').not.toHaveBeenCalled()
    expect(groupsFn.mock.calls.length).toBeGreaterThan(1)
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
    expect(openTitle(container)).toBe('Finished yesterday')
  })

  it('a live conversation cannot be deleted: Delete is off, with its reason', async () => {
    groupsFn.mockResolvedValue({ building: false, groups: [recentGroups().groups[0]] })
    const { container } = await mount(<GlobalLogsView />)
    await openMore(container)
    const item = menuItem('Delete')!
    expect(item.getAttribute('aria-disabled')).toBe('true')
    await click(item)
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
    expect(deleteConversation).not.toHaveBeenCalled()
  })

  it('Delete all asks in a dialog named Delete all conversations, then clears and reads again', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Delete all')!)
    expect((globalThis as any).confirm).not.toHaveBeenCalled()
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog.textContent).toContain('Delete all conversations')
    expect(byId(dialog, 'logs-delete-name')?.textContent).toBe('4 conversations')
    expect(clearAll).not.toHaveBeenCalled()
    groupsFn.mockResolvedValue({ building: false, groups: [] })
    await click(button(dialog, 'Delete all')!)
    expect(clearAll).toHaveBeenCalledTimes(1)
    expect((globalThis as any).confirm, 'not asked a second time, in the browser\'s way').not.toHaveBeenCalled()
    expect(container.textContent).toContain('No conversations yet')
    expect(container.querySelector('[data-testid="logs-conversation"]')).toBeFalsy()
  })

  // LOGSDEL40: Logging turned on in a run that started with it off. The Logs page comes back but no log service runs, so the list cannot be
  // read and its count stays 0; Delete all still works there (main deletes the index files itself). A dialog that said "0 conversations"
  // and then deleted everything would be untrue: while the count is not known it says All conversations, as the Settings group's does.
  it('Delete all names no count while the list could not be read: "All conversations", never "0 conversations", and it still deletes', async () => {
    groupsFn.mockRejectedValue(new Error('no log service'))
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('Could not load')
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Delete all')!)
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(byId(dialog, 'logs-delete-name')?.textContent).toBe('All conversations')
    expect(dialog.textContent).not.toContain('0 conversations')
    await click(button(dialog, 'Delete all')!)
    expect(clearAll).toHaveBeenCalledTimes(1)
  })

  it('Delete all names no count while the one-time build has not given one (0 is no count then)', async () => {
    groupsFn.mockResolvedValue({ building: true, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Delete all')!)
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(byId(dialog, 'logs-delete-name')?.textContent).toBe('All conversations')
  })

  it('Delete all names no count after a good read that a later read lost: the count it had is stale', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(byId(container, 'logs-count')?.textContent).toBe('4 conversations')
    groupsFn.mockRejectedValue(new Error('worker gone'))
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Delete all')!)
    let dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(byId(dialog, 'logs-delete-name')?.textContent).toBe('4 conversations')
    await click(button(dialog, 'Cancel')!)
    await act(async () => { push({ sessionId: '', configId: null, count: 0, built: true }); await wait(40) })
    expect(container.textContent).toContain('Could not load')
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Delete all')!)
    dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(byId(dialog, 'logs-delete-name')?.textContent).toBe('All conversations')
  })

  it('Delete all names the count when it is a real 0 (an index read that holds nothing)', async () => {
    groupsFn.mockResolvedValue({ building: false, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('No conversations yet')
    await click(container.querySelector('[data-testid="logs-more"]')!)
    await click(menuItem('Delete all')!)
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(byId(dialog, 'logs-delete-name')?.textContent).toBe('0 conversations')
  })
})

describe('GlobalLogsView: live and links', () => {
  it('LG1: follows live while it is mounted, and lets go when it is not', async () => {
    const { cleanup } = await mount(<GlobalLogsView />)
    expect(setFollow.mock.calls).toEqual([[true]])
    cleanup()
    expect(setFollow.mock.calls).toEqual([[true], [false]])
  })

  it('a push for a conversation makes the list read again, soon and once', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const before = groupsFn.mock.calls.length
    // A second push inside the wait is taken by the same read, not a read of its own.
    // Three acts, so a read made by a timer of its own would land in an act of its own
    // (inside one act React batches every update into a single render).
    await act(async () => {
      push({ sessionId: 'live-session', configId: null, count: 2, conversationId: 1 })
      await wait(1000)
    })
    await act(async () => {
      push({ sessionId: 'live-session', configId: null, count: 2, conversationId: 1 })
      await wait(LIST_REFRESH_MS - 800)
    })
    await act(async () => { await wait(LIST_REFRESH_MS - 800) })
    expect(groupsFn.mock.calls.length).toBe(before + 1)
    expect(container.textContent).toContain('Live one')
  }, 15_000)

  it('the Memory link: a session\'s own conversation opens, and the link is taken', async () => {
    conversationForSession.mockResolvedValue({ conversationId: 3, title: 'Finished yesterday', live: false })
    const consumed = vi.fn()
    const { container } = await mount(<GlobalLogsView initialSessionId="s3" onInitialSessionConsumed={consumed} />)
    expect(conversationForSession).toHaveBeenCalledWith({ sessionId: 's3' })
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 3 })
    expect(openTitle(container)).toBe('Finished yesterday')
    expect(consumed).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-testid="logs-conversation"]')).toBeTruthy()
  })

  it('a Memory link for a session nothing is stored for leaves the page on the latest, and is taken', async () => {
    conversationForSession.mockResolvedValue(null)
    const consumed = vi.fn()
    const { container } = await mount(<GlobalLogsView initialSessionId="nope" onInitialSessionConsumed={consumed} />)
    expect(consumed).toHaveBeenCalledTimes(1)
    expect(openTitle(container)).toBe('Finished today')
  })
})

describe('GlobalLogsView: the outline', () => {
  const items = {
    prompts: [
      { runId: 7, idx: 0, ts: TODAY_TS - 2 * HOUR },
      { runId: 8, idx: 5, ts: TODAY_TS - HOUR + 1 },
    ],
    resumes: [{ runId: 8, idx: 5, ts: TODAY_TS - HOUR }],
  }

  it('LOG1: no outline read while the first page is loading; with the page in, one for that conversation', async () => {
    hook.state = { loading: true, messages: [] }
    outlineFn.mockResolvedValue(items)
    const { container } = await mount(<GlobalLogsView />)
    expect(byId(container, 'chat-transcript')).toBeTruthy()
    expect(outlineFn).not.toHaveBeenCalled()
    await act(async () => {
      hook.state = { loading: false, messages: hook.page }
      hook.rerender()
      await wait(20)
    })
    expect(outlineFn).toHaveBeenCalledTimes(1)
    expect(outlineFn).toHaveBeenCalledWith({ conversationId: 2 })
  })

  it('a page that is over with nothing in it (it failed, or the conversation is empty) still lets the outline read, once', async () => {
    hook.state = { loading: false, messages: [] }
    await mount(<GlobalLogsView />)
    expect(outlineFn).toHaveBeenCalledTimes(1)
  })

  it('a window that holds messages keeps the outline reading even while a jump loads', async () => {
    hook.state = { loading: true, messages: hook.page }
    await mount(<GlobalLogsView />)
    expect(outlineFn).toHaveBeenCalledTimes(1)
  })

  it('a tick for each prompt, a longer one for a resume; a tick jumps to its place; matches in this conversation are marked', async () => {
    outlineFn.mockResolvedValue(items)
    search.mockResolvedValue([
      { runId: 8, idx: 6, conversationId: 2, ts: TODAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null, title: 'Finished today', live: false, snippet: `x ${O}needle${C}` },
      { runId: 9, idx: 1, conversationId: 3, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null, title: 'Finished yesterday', live: false, snippet: `y ${O}needle${C}` },
    ])
    const { container } = await mount(<GlobalLogsView />)
    const rail = container.querySelector('.lg-rail') as HTMLElement
    expect(rail.getAttribute('aria-hidden')).toBe('true')
    expect(rail.querySelectorAll('i[data-k="prompt"]')).toHaveLength(2)
    expect(rail.querySelectorAll('i[data-k="resume"]')).toHaveLength(1)
    await typeInto(searchBox(container), 'needle')
    expect(container.querySelector('.lg-rail')!.querySelectorAll('[data-k="hit"]')).toHaveLength(1)
    await act(async () => { (container.querySelector('.lg-rail i[data-k="resume"]') as HTMLElement).click(); await wait(10) })
    expect(jumpToSpy).toHaveBeenCalledWith({ runId: 8, idx: 5 })
  })
})

// The LOGS40 review round: what the page does about a build that is running or stopped, what a
// match and a link carry, a delete that is refused, the keys, the groups' names, the clock and a join.
describe('GlobalLogsView: while the one-time build runs, and when it fails', () => {
  const hit = (over: Record<string, unknown> = {}) => ({
    runId: 7, idx: 4, conversationId: 3, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null,
    title: 'Finished yesterday', live: false, snippet: `a ${O}needle${C} here`, ...over,
  })

  it('a search typed while the build runs is not read: the waiting line, never "No matches"; it is read when the build ends', async () => {
    groupsFn.mockResolvedValueOnce({ building: true, groups: [] })
    search.mockResolvedValue([hit()])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle', QUIET_MS)
    expect(search).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="logs-list"] [data-testid="logs-search-wait"]')).toBeTruthy()
    await act(async () => { await wait(330) })
    { const w = container.querySelector('[data-testid="logs-search-wait"]')!; expect(w.getAttribute('data-wait-form')).toBe('column'); expect(w.querySelector('output')!.textContent).toBe('Searching') }
    expect(container.textContent).not.toContain('No matches')
    // the build ends: the list is read again, and the search with it
    await act(async () => { push({ sessionId: '', configId: null, count: 0, built: true }); await wait(40) })
    await searched(1)
    expect(search).toHaveBeenCalledTimes(1)
    expect(allById(container, 'log-hit')).toHaveLength(1)
    expect(container.textContent).not.toContain('No matches')
  })

  it('a search typed before the groups are read waits for them the same way', async () => {
    let release: (v: unknown) => void = () => {}
    groupsFn.mockImplementationOnce(() => new Promise((r) => { release = r }))
    search.mockResolvedValue([])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle', QUIET_MS)
    expect(search).not.toHaveBeenCalled()
    await act(async () => { release(recentGroups()); await wait(40) })
    await searched(1)
    expect(search).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('No matches')
  })

  it('a build that stopped on an error is "Could not load" with Retry, not the waiting line for good; Retry builds again', async () => {
    groupsFn.mockResolvedValueOnce({ building: true, failed: true, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    expect(groupsFn).toHaveBeenLastCalledWith({ by: 'recent' }) // a plain read never asks for a new build
    expect(container.querySelector('[data-testid="logs-list"] [data-testid="logs-list-wait"]')).toBeFalsy()
    expect(container.querySelector('[data-testid="logs-state"]')?.textContent).toContain('Could not load')
    await click(button(container, 'Retry')!)
    expect(groupsFn).toHaveBeenLastCalledWith({ by: 'recent', retry: true })
    expect(container.textContent).not.toContain('Could not load')
    expect(openTitle(container)).toBe('Finished today')
    // and the Retry is spent: the next read is a plain one again
    await act(async () => { push({ sessionId: '', configId: null, count: 0, built: true }); await wait(40) })
    expect(groupsFn).toHaveBeenLastCalledWith({ by: 'recent' })
  })

  it('while the build is stopped, a search says the same, and reads nothing', async () => {
    groupsFn.mockResolvedValue({ building: true, failed: true, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle', QUIET_MS)
    expect(search).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="logs-state"]')?.textContent).toContain('Could not load')
    expect(container.textContent).not.toContain('No matches')
  })
})

describe('GlobalLogsView: what a match and a link carry', () => {
  const hit = (over: Record<string, unknown> = {}) => ({
    runId: 7, idx: 4, conversationId: 31, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null,
    title: 'Fix the login form', live: false, snippet: `a ${O}needle${C} here`, ...over,
  })

  it('a conversation opened from a match is headed with its own title, not the project or a word', async () => {
    search.mockResolvedValue([hit()])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    await click(allById(container, 'log-hit')[0])
    expect(openTitle(container)).toBe('Fix the login form')
    expect(container.querySelector('[data-testid="logs-conversation"] h2')?.getAttribute('title')).toBe('Fix the login form')
  })

  it('a match in a conversation that is live opens it live: Delete is off', async () => {
    search.mockResolvedValue([hit({ title: 'Working now', live: true })])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    await click(allById(container, 'log-hit')[0])
    expect(openTitle(container)).toBe('Working now')
    await click(container.querySelector('[data-testid="logs-conversation-more"]')!)
    expect(menuItem('Delete')!.getAttribute('aria-disabled')).toBe('true')
  })

  it('the Memory link opens the session\'s conversation with its title, and live when it is live', async () => {
    conversationForSession.mockResolvedValue({ conversationId: 77, title: 'Running session', live: true })
    const { container } = await mount(<GlobalLogsView initialSessionId="s77" />)
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 77 })
    expect(openTitle(container)).toBe('Running session')
    await click(container.querySelector('[data-testid="logs-conversation-more"]')!)
    expect(menuItem('Delete')!.getAttribute('aria-disabled')).toBe('true')
  })

  it('only the match the reader picked is current, not every match in its conversation', async () => {
    search.mockResolvedValue([hit({ conversationId: 3, idx: 4 }), hit({ conversationId: 3, idx: 9, snippet: `again ${O}needle${C}` }), hit({ conversationId: 2, runId: 8, idx: 1, snippet: `other ${O}needle${C}` })])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    expect(allById(container, 'log-hit').map((h) => h.getAttribute('aria-current'))).toEqual(['false', 'false', 'false'])
    await click(allById(container, 'log-hit')[1])
    expect(allById(container, 'log-hit').map((h) => h.getAttribute('aria-current'))).toEqual(['false', 'true', 'false'])
    await click(allById(container, 'log-hit')[0])
    expect(allById(container, 'log-hit').map((h) => h.getAttribute('aria-current'))).toEqual(['true', 'false', 'false'])
  })

  it('the picked match is the same match for the transcript: its place goes down to the view', async () => {
    search.mockResolvedValue([hit({ conversationId: 3 })])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    await click(allById(container, 'log-hit')[0])
    expect(jumpToSpy).toHaveBeenCalledWith({ runId: 7, idx: 4 })
  })

  it('more matches than are shown say so: 100+ matches, and no more than 100 are drawn', async () => {
    search.mockResolvedValue(Array.from({ length: 101 }, (_, i) => hit({ idx: i, snippet: `m ${i} ${O}needle${C}` })))
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    expect(allById(container, 'log-hit')).toHaveLength(100)
    expect(byId(container, 'log-match-count')?.textContent).toBe('100+ matches')
    search.mockResolvedValue(Array.from({ length: 100 }, (_, i) => hit({ idx: i, snippet: `m ${i} ${O}needle${C}` })))
    await typeInto(searchBox(container), 'needles')
    expect(byId(container, 'log-match-count')?.textContent).toBe('100 matches')
  })
})

describe('GlobalLogsView: a delete that is refused', () => {
  const openDialog = async (container: HTMLElement) => {
    await click(container.querySelector('[data-testid="logs-conversation-more"]')!)
    await click(menuItem('Delete')!)
    return document.querySelector('[role="dialog"]') as HTMLElement
  }

  it('a conversation that went live is not deleted: the dialog stays open and says it is live; the list is not read again', async () => {
    deleteConversation.mockResolvedValue({ deleted: false, live: true })
    const { container } = await mount(<GlobalLogsView />)
    const dialog = await openDialog(container)
    const reads = groupsFn.mock.calls.length
    await click(button(dialog, 'Delete')!)
    expect(deleteConversation).toHaveBeenCalledWith({ conversationId: 2 })
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
    expect(byId(document.body, 'logs-delete-failed')?.textContent).toBe('Still live')
    expect(groupsFn.mock.calls.length).toBe(reads)
    expect(openTitle(container)).toBe('Finished today')
  })

  it('a deletion that did not happen for another reason says "Could not delete", and a second try goes through', async () => {
    deleteConversation.mockResolvedValueOnce({ deleted: false })
    const { container } = await mount(<GlobalLogsView />)
    const dialog = await openDialog(container)
    await click(button(dialog, 'Delete')!)
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
    expect(byId(document.body, 'logs-delete-failed')?.textContent).toBe('Could not delete')
    groupsFn.mockResolvedValue({ building: false, groups: [recentGroups().groups[0], recentGroups().groups[2]] })
    await click(button(document.querySelector('[role="dialog"]') as HTMLElement, 'Delete')!)
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
    expect(openTitle(container)).toBe('Finished yesterday')
  })

  it('a deletion that throws says "Could not delete" too', async () => {
    deleteConversation.mockRejectedValueOnce(new Error('worker down'))
    const { container } = await mount(<GlobalLogsView />)
    const dialog = await openDialog(container)
    await click(button(dialog, 'Delete')!)
    expect(byId(document.body, 'logs-delete-failed')?.textContent).toBe('Could not delete')
  })
})

describe('GlobalLogsView: keys', () => {
  const hit = (idx: number) => ({
    runId: 7, idx, conversationId: 3, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null,
    title: 'Finished yesterday', live: false, snippet: `m ${idx} ${O}needle${C}`,
  })

  it('Down from the search field goes to the first match, Up to the last', async () => {
    search.mockResolvedValue([hit(1), hit(2), hit(3)])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    const hits = allById(container, 'log-hit')
    searchBox(container).focus()
    await act(async () => { searchBox(container).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    expect(document.activeElement).toBe(hits[0])
    searchBox(container).focus()
    await act(async () => { searchBox(container).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })) })
    expect(document.activeElement).toBe(hits[2])
  })

  it('Down from the search field with nothing typed goes to the first row, and with nothing to go to it does nothing', async () => {
    const { container } = await mount(<GlobalLogsView />)
    searchBox(container).focus()
    await act(async () => { searchBox(container).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    expect(document.activeElement).toBe(allById(container, 'log-conversation')[0])
    search.mockResolvedValue([])
    await typeInto(searchBox(container), 'zzz')
    searchBox(container).focus()
    await act(async () => { searchBox(container).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    expect(document.activeElement).toBe(searchBox(container))
  })
})

describe('GlobalLogsView: the groups\' words and marks', () => {
  it('Recent ends in one Earlier fold, which is the Dates grouping', async () => {
    groupsFn.mockImplementation(async ({ by }: { by: string }) => (by === 'recent'
      ? { building: false, groups: [recentGroups().groups[1], { key: 'earlier', name: null, count: 41, live: 0, lastTs: OLD_TS }] }
      : { building: false, groups: [{ key: dayKey(TODAY_TS), name: null, count: 1, live: 0, lastTs: TODAY_TS }] }))
    const { container } = await mount(<GlobalLogsView />)
    const earlier = byId(container, 'log-group-earlier')!
    expect(earlier.textContent).toContain('Earlier')
    expect(earlier.textContent).toContain('41')
    expect(conversationsFn.mock.calls.some(([a]: any[]) => a.key === 'earlier')).toBe(false) // it reads nothing: it is a way to Dates
    await click(earlier)
    expect(groupsFn).toHaveBeenLastCalledWith({ by: 'dates' })
    expect(button(container, 'Dates')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('Dates names a month where it folds the days of one', async () => {
    const d = new Date()
    const ago = new Date(d.getFullYear(), d.getMonth() - 3, 10, 12)
    const key = `${ago.getFullYear()}-${String(ago.getMonth() + 1).padStart(2, '0')}`
    groupsFn.mockImplementation(async ({ by }: { by: string }) => (by === 'dates'
      ? { building: false, groups: [{ key: dayKey(TODAY_TS), name: null, count: 1, live: 0, lastTs: TODAY_TS }, { key, name: null, count: 9, live: 0, lastTs: ago.getTime() }] }
      : recentGroups()))
    const { container } = await mount(<GlobalLogsView />)
    await click(button(container, 'Dates')!)
    const names = allById(container, 'log-group').map((g) => g.querySelector('[data-testid="log-group-name"]')?.textContent)
    const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][ago.getMonth()]
    expect(names).toEqual(['Today', ago.getFullYear() === d.getFullYear() ? month : `${month} ${ago.getFullYear()}`])
    // a month is a name and a count until it is pressed, and then reads its newest rows by its key
    await click(byId(container, 'log-group-fold')!)
    expect(conversationsFn).toHaveBeenCalledWith({ by: 'dates', key, limit: 5 })
  })

  // A day's group says the day, so its rows say the time; a month's rows span many days, so each says its own day.
  it('a row in a month of Dates says its day, and a row in a day says its time', async () => {
    const d = new Date()
    const ago = new Date(d.getFullYear(), d.getMonth() - 3, 10, 12)
    const key = `${ago.getFullYear()}-${String(ago.getMonth() + 1).padStart(2, '0')}`
    const older = conv(40, { title: 'An older one', lastTs: ago.getTime() })
    groupsFn.mockImplementation(async ({ by }: { by: string }) => (by === 'dates'
      ? { building: false, groups: [{ key: dayKey(TODAY_TS), name: null, count: 1, live: 0, lastTs: TODAY_TS }, { key, name: null, count: 1, live: 0, lastTs: ago.getTime() }] }
      : recentGroups()))
    conversationsFn.mockImplementation(async ({ by, key: k }: { by: string; key: string }) => {
      if (by === 'dates' && k === key) return [older]
      if (by === 'dates' && k === dayKey(TODAY_TS)) return [TODAY]
      return rowsOf(by, k)
    })
    const { container } = await mount(<GlobalLogsView />)
    await click(button(container, 'Dates')!)
    await click(byId(container, 'log-group-fold')!)
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const t = new Date(TODAY_TS)
    const two = (n: number) => String(n).padStart(2, '0')
    expect(container.querySelector('[data-conversation="40"] .lg-age')?.textContent).toBe(`10 ${MON[ago.getMonth()]}`)
    expect(container.querySelector('[data-conversation="2"] .lg-age')?.textContent).toBe(`${two(t.getHours())}:${two(t.getMinutes())}`)
  })

  it('a group head draws its mark: the account\'s own colour dot, this computer\'s system, the Live dot; a project is in the mono face', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const live = allById(container, 'log-group')[0]
    expect(live.querySelector('.lg-h .lg-dot[data-tone="green"]')).toBeTruthy()
    await click(button(container, 'Machines')!)
    expect(allById(container, 'log-group')[0].querySelector('.lg-h .lg-mk svg')).toBeTruthy()
    await click(button(container, 'Accounts')!)
    expect(allById(container, 'log-group')[0].querySelector('.lg-h [data-chip]')).toBeTruthy()
    expect(allById(container, 'log-group')[1].querySelector('.lg-h [data-chip]')).toBeFalsy() // No account has no colour
    await click(button(container, 'Projects')!)
    expect(allById(container, 'log-group')[0].querySelector('.lg-h')?.getAttribute('data-by')).toBe('projects')
  })

  it('a screen reader hears a group by its name, a row\'s harness by its name, and a state and the match count as a status', async () => {
    groupsFn.mockResolvedValueOnce({ building: false, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    expect(container.querySelector('[data-testid="logs-state"]')?.getAttribute('role')).toBe('status')
    groupsFn.mockImplementation(async () => recentGroups())
    await click(container.querySelector('[data-testid="logs-more"]')!) // (a re-read follows a delete; here just a render)
    await act(async () => { push({ sessionId: '', configId: null, count: 0, built: true }); await wait(40) })
    expect(allById(container, 'log-group').map((g) => g.getAttribute('aria-label'))).toEqual(['Live', 'Today', 'Yesterday', expect.any(String)])
    const row = allById(container, 'log-conversation')[0]
    const mark = row.querySelector('[data-harness]') as HTMLElement
    expect(mark.getAttribute('aria-hidden')).toBeNull()
    expect(mark.getAttribute('aria-label')).toBe('Claude')
    search.mockResolvedValue([{ runId: 7, idx: 4, conversationId: 3, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null, title: 'T', live: false, snippet: `a ${O}needle${C}` }])
    await typeInto(searchBox(container), 'needle')
    expect(byId(container, 'log-match-count')?.getAttribute('role')).toBe('status')
  })
})

describe('GlobalLogsView: the list keeps what it shows, and the page keeps its clock', () => {
  it('a group opened past 200 rows with More keeps every row it showed when the list is read again', async () => {
    const many = Array.from({ length: 260 }, (_, i) => conv(1000 + i, { title: `Row ${i}`, lastTs: TODAY_TS - i * 1000 }))
    groupsFn.mockResolvedValue({ building: false, groups: [{ key: dayKey(TODAY_TS), name: null, count: 260, live: 0, lastTs: TODAY_TS }] })
    conversationsFn.mockImplementation(async ({ before, limit }: { before?: { lastTs: number; conversationId: number }; limit: number }) => {
      expect(limit).toBeLessThanOrEqual(200)
      const from = before ? many.findIndex((m) => m.conversationId === before.conversationId) + 1 : 0
      return many.slice(from, from + limit)
    })
    const { container } = await mount(<GlobalLogsView />)
    for (let i = 0; i < 5; i++) await click(byId(container, 'log-group-more')!)
    expect(allById(container, 'log-conversation')).toHaveLength(255) // 5 + 5 x 50
    // a push: the list is read again, and nothing the reader brought in is taken away
    await act(async () => { push({ sessionId: 's', configId: null, count: 1, conversationId: 1000 }); await wait(LIST_REFRESH_MS + 400) })
    expect(allById(container, 'log-conversation')).toHaveLength(255)
    expect(allById(container, 'log-conversation')[254].textContent).toContain('Row 254')
    expect(conversationsFn.mock.calls.every(([a]: any[]) => a.limit <= 200)).toBe(true)
  }, 20_000)

  it('the count beside the title stays while the list is read again', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(byId(container, 'logs-count')?.textContent).toBe('4 conversations')
    let release: (v: unknown) => void = () => {}
    groupsFn.mockImplementationOnce(() => new Promise((r) => { release = r }))
    await click(button(container, 'Projects')!)
    expect(byId(container, 'logs-count')?.textContent).toBe('4 conversations') // while it is read
    await act(async () => { release(projectGroups()); await wait(20) })
    expect(byId(container, 'logs-count')?.textContent).toBe('6 conversations')
  })

  it('a join that merged the open conversation away is followed: the page goes on in the conversation that took it', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 2 })
    await act(async () => { push({ sessionId: 's9', configId: null, count: 3, conversationId: 1, mergedFrom: 2 }); await wait(40) })
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 1 })
    expect(container.querySelector('[data-testid="logs-conversation"]')).toBeTruthy()
    // a push that merged another conversation leaves the open one where it is
    await act(async () => { push({ sessionId: 's9', configId: null, count: 1, conversationId: 3, mergedFrom: 4 }); await wait(40) })
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 1 })
  })

  // The open conversation is mounted again for the one that took it (the page keys it by conversation), and a match the
  // reader picked earlier is still the page's jump: a jump is taken once, so it is not run again for the new mount.
  it('a join that merged the open conversation away does not take the reader back to the match they picked: the jump is not run again', async () => {
    search.mockResolvedValue([{
      runId: 7, idx: 4, conversationId: 3, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null,
      title: 'Finished yesterday', live: false, snippet: `a ${O}needle${C} here`,
    }])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    await click(allById(container, 'log-hit')[0])
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 3 })
    expect(jumpToSpy).toHaveBeenCalledTimes(1)
    await act(async () => { push({ sessionId: 's9', configId: null, count: 3, conversationId: 1, mergedFrom: 3 }); await wait(40) })
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 1 })
    expect(jumpToSpy).toHaveBeenCalledTimes(1)
    // a match picked after the join is still taken
    search.mockResolvedValue([{
      runId: 7, idx: 9, conversationId: 1, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null,
      title: 'Live one', live: true, snippet: `again ${O}needle${C}`,
    }])
    await typeInto(searchBox(container), 'needle2')
    await click(allById(container, 'log-hit')[0])
    expect(jumpToSpy).toHaveBeenCalledTimes(2)
    expect(jumpToSpy).toHaveBeenLastCalledWith({ runId: 7, idx: 9 })
  })

  it('the age of a live row and Today move on once a minute while the page is on screen', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      vi.setSystemTime(LIVE.lastTs + 30_000)
      const { container } = await mount(<GlobalLogsView />)
      const live = () => allById(container, 'log-conversation').find((r) => r.textContent?.includes('Live one'))!
      expect(live().textContent).toContain('now')
      await act(async () => { vi.advanceTimersByTime(60_000) })
      expect(live().textContent).toContain('1 min')
      await act(async () => { vi.advanceTimersByTime(120_000) })
      expect(live().textContent).toContain('3 min')
    } finally {
      vi.useRealTimers()
    }
  })

  it('the clock does not run while the page\'s tab is not on screen', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      vi.setSystemTime(LIVE.lastTs + 30_000)
      const { container } = await mount(<TabOnScreen shown={false}><GlobalLogsView /></TabOnScreen>)
      await act(async () => { vi.advanceTimersByTime(180_000) })
      const live = allById(container, 'log-conversation').find((r) => r.textContent?.includes('Live one'))!
      expect(live.textContent).toContain('now')
    } finally {
      vi.useRealTimers()
    }
  })
})

// 2.1.3-beta.34 (TK, B2/B3): no page shows a Sentinel finding. The header used
// to carry a badge with the finding's own sentence for any open finding tagged
// logs, the leftovers the Sentinel panel no longer lists among them; the
// title-bar Sentinel part is now the one place a finding shows.
describe('GlobalLogsView header: no Sentinel badge', () => {
  it('names no Sentinel finding tagged for this page, a leftover or a breaking one, with Sentinel on', async () => {
    useSentinelStore.setState({ snap: {
      lastSeenCcVersion: '2.1.251', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null,
      findings: [
        { id: 'cc:2.1.195:2', kind: 'compat', severity: 'info', title: 'Log line format note', evidence: '- A log note', affectedFeature: 'logs', badgeText: 'A leftover sentence about the logs.', status: 'open', createdAt: 1 },
        { id: 'minver:logs-x', kind: 'compat', severity: 'high', title: 'Older than required for: logs', evidence: 'logs contract', affectedFeature: 'logs', badgeText: 'Needs a newer Claude Code for the logs.', status: 'open', createdAt: 2 },
      ],
    } })
    try {
      const { container } = await mount(<GlobalLogsView />)
      expect(container.textContent).toMatch(/Finished today/)
      expect(container.textContent).not.toContain('A leftover sentence about the logs.')
      expect(container.textContent).not.toContain('Needs a newer Claude Code for the logs.')
      expect(container.textContent).not.toContain('Older than required')
    } finally {
      useSentinelStore.setState({ snap: null })
    }
  })
})

// LOGS40 PR 2: the open conversation, Chat and Plain, its facts, and the Tools and Files lists.
describe('GlobalLogsView: the open conversation (head, view, panes)', () => {
  const FACTS = {
    conversationId: 2, provider: 'claude', projectCwd: '/work/alpha', machineId: null, sessionId: 's2', live: false,
    firstTs: TODAY_TS - 2 * HOUR, lastTs: TODAY_TS, nPrompt: 4, nReply: 6, nTool: 9, nFile: 3, activeMs: 2.5 * HOUR, runs: 1,
    accounts: ['dev@example.test'], fileKeys: ['k1'],
  }
  const detail = (over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
    facts: { ...FACTS, ...over },
    tools: [{ name: 'Bash', count: 5 }, { name: 'Edit', count: 3 }, { name: 'Read', count: 1 }],
    files: [{ path: '/work/alpha/src/a.ts', count: 3 }, { path: '/work/alpha/src/b.ts', count: 1 }, { path: '/elsewhere/c.ts', count: 1 }],
    ...extra,
  })
  const head = (c: ParentNode) => c.querySelector('[data-testid="logs-conversation"]') as HTMLElement
  const chip = (c: ParentNode, name: string) => c.querySelector(`[data-testid="logs-chip-${name}"]`) as HTMLElement
  const facts = (c: ParentNode) => (Array.from(c.querySelectorAll('[data-testid="logs-facts"] .lg-fact')) as HTMLElement[]).map((f) => f.textContent)
  const tabOf = (c: ParentNode, v: 'chat' | 'plain') => c.querySelector(`[data-testid="logs-view-${v}"]`) as HTMLElement
  beforeEach(() => {
    conversationFn.mockReset()
    conversationFn.mockResolvedValue(detail())
    sessionDetail.mockReset()
    sessionDetail.mockResolvedValue(null)
  })

  it('the head names where it ran: the project, the machine, the harness, the account and when', async () => {
    conversationFn.mockResolvedValue(detail({ machineId: 'pi', accounts: ['dev@example.test', 'other@example.test'] }))
    const { container } = await mount(<GlobalLogsView />)
    expect(conversationFn).toHaveBeenCalledWith({ conversationId: 2 })
    const meta = byId(container, 'logs-meta')!
    expect(meta.querySelector('.lg-where')?.textContent).toBe('alpha')
    expect(meta.querySelector('.lg-mach')?.textContent).toBe('pi')
    expect(meta.querySelector('[data-harness="claude"]')).toBeTruthy()
    expect(meta.querySelector('.lg-accts')?.textContent).toBe('2 accounts')
    expect(meta.querySelector('.lg-when')?.textContent).toMatch(/ \u2013 /)
    // the machine of a conversation that ran on this computer is named as the list names it
    conversationFn.mockResolvedValue(detail({ machineId: null, accounts: ['dev@example.test'] }))
    const again = await mount(<GlobalLogsView />)
    expect(byId(again.container, 'logs-meta')!.querySelector('.lg-mach')?.textContent).toBe('This computer')
    expect(byId(again.container, 'logs-meta')!.querySelector('.lg-accts')?.textContent).toBe('dev@example.test')
  })

  it('the view switch: Chat and Plain, Chat chosen, left of More (and so of what comes after it)', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const sw = byId(container, 'logs-view')!
    expect(sw.getAttribute('aria-label')).toBe('View')
    // a group of two buttons, each one pressed or not, both reached by Tab (no arrow keys, no roving)
    expect(sw.getAttribute('role')).toBe('group')
    expect(tabOf(container, 'chat').textContent).toBe('Chat')
    expect(tabOf(container, 'plain').textContent).toBe('Plain')
    expect(tabOf(container, 'chat').getAttribute('aria-pressed')).toBe('true')
    expect(tabOf(container, 'plain').getAttribute('aria-pressed')).toBe('false')
    expect([tabOf(container, 'chat'), tabOf(container, 'plain')].map((b) => [b.getAttribute('role'), b.getAttribute('aria-selected'), b.getAttribute('tabindex')])).toEqual([[null, null, null], [null, null, null]])
    updateSettings.mockClear()
    await act(async () => { tabOf(container, 'chat').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await wait(10) })
    expect(updateSettings).not.toHaveBeenCalled()
    expect(sw.getAttribute('class')).toContain('t-switch')
    expect(byId(container, 'chat-transcript')!.getAttribute('data-mview')).toBe('chat')
    const more = byId(container, 'logs-conversation-more')!
    expect(sw.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(head(container).querySelector('header')!.contains(sw)).toBe(true)
  })

  it('Plain draws the same conversation as text, and the choice is saved and read back when the page is opened again', async () => {
    const first = await mount(<GlobalLogsView />)
    await click(tabOf(first.container, 'plain'))
    expect(updateSettings).toHaveBeenCalledWith({ logsView: 'plain' })
    expect(byId(first.container, 'chat-transcript')!.getAttribute('data-mview')).toBe('plain')
    expect(tabOf(first.container, 'plain').getAttribute('aria-pressed')).toBe('true')
    expect(first.container.querySelector('.lg-plain')).toBeTruthy()
    first.cleanup()
    // a new page reads the saved choice: Plain, with no press
    const again = await mount(<GlobalLogsView />)
    expect(byId(again.container, 'chat-transcript')!.getAttribute('data-mview')).toBe('plain')
    expect(tabOf(again.container, 'plain').getAttribute('aria-pressed')).toBe('true')
    await click(tabOf(again.container, 'chat'))
    expect(updateSettings).toHaveBeenLastCalledWith({ logsView: 'chat' })
    expect(byId(again.container, 'chat-transcript')!.getAttribute('data-mview')).toBe('chat')
  })

  it('switching the view does not read the conversation again', async () => {
    const { container } = await mount(<GlobalLogsView />)
    const reads = hook.scopes.length
    const detailReads = conversationFn.mock.calls.length
    await click(tabOf(container, 'plain'))
    await click(tabOf(container, 'chat'))
    expect(conversationFn.mock.calls.length).toBe(detailReads)
    // the hook's scope is the conversation's, once: the window is not made again for a switch
    expect(new Set(hook.scopes.slice(reads).map((s) => JSON.stringify(s)))).toEqual(new Set([JSON.stringify({ conversationId: 2 })]))
  })

  it('chips: Messages, Tools and Files with their counts; Messages is pressed', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(chip(container, 'messages').textContent).toBe('Messages')
    expect(chip(container, 'tools').textContent).toBe('Tools9')
    expect(chip(container, 'files').textContent).toBe('Files3')
    expect(chip(container, 'messages').getAttribute('aria-pressed')).toBe('true')
    expect(chip(container, 'tools').getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('[role="group"][aria-label="Show"]')).toBeTruthy()
  })

  it('Tools: its names and how often each ran, most first, the messages put away (kept, unseen) and no view switch while it is shown; Messages brings them back', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await click(chip(container, 'tools'))
    expect(chip(container, 'tools').getAttribute('aria-pressed')).toBe('true')
    const rows = Array.from(byId(container, 'logs-tools')!.querySelectorAll('.lg-li')) as HTMLElement[]
    expect(rows.map((r) => [r.querySelector('.lg-nm')?.textContent, r.querySelector('.ct')?.textContent])).toEqual([['Bash', '5'], ['Edit', '3'], ['Read', '1']])
    expect(byId(container, 'chat-transcript')!.closest('.lg-main')!.hasAttribute('data-away')).toBe(true)
    expect(byId(container, 'logs-view')).toBeNull()
    await click(chip(container, 'messages'))
    expect(byId(container, 'chat-transcript')!.closest('.lg-main')!.hasAttribute('data-away')).toBe(false)
    expect(byId(container, 'logs-view')).toBeTruthy()
    expect(byId(container, 'logs-tools')).toBeNull()
  })

  it('Files: the files an edit touched, the project folder taken off the front of those under it, most touched first', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await click(chip(container, 'files'))
    const rows = Array.from(byId(container, 'logs-files')!.querySelectorAll('.lg-li')) as HTMLElement[]
    expect(rows.map((r) => [r.querySelector('.lg-nm')?.textContent, r.querySelector('.ct')?.textContent])).toEqual([['src/a.ts', '3'], ['src/b.ts', '1'], ['/elsewhere/c.ts', '1']])
    expect(byId(container, 'logs-view')).toBeNull()
  })

  it('a conversation with no tool and no file: the chips count 0 and the lists say nothing in grey words, not an empty box', async () => {
    conversationFn.mockResolvedValue(detail({ nTool: 0, nFile: 0 }, { tools: [], files: [] }))
    const { container } = await mount(<GlobalLogsView />)
    expect(chip(container, 'tools').textContent).toBe('Tools0')
    await click(chip(container, 'tools'))
    expect(byId(container, 'logs-tools')!.textContent).toBe('None')
  })

  it('the facts: prompts, replies and hours, with runs only when there is more than one', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(facts(container)).toEqual(['4prompts', '6replies', '2.5h'])
    conversationFn.mockResolvedValue(detail({ runs: 3, nPrompt: 1, nReply: 1, activeMs: 42 * 60_000 }))
    const again = await mount(<GlobalLogsView />)
    expect(facts(again.container)).toEqual(['1prompt', '1reply', '42min', '3runs'])
  })

  it('cost is shown only when Tokenomics answers it: the sum over the files it knows, and nothing at all when it has none (never 0, never a dash)', async () => {
    conversationFn.mockResolvedValue(detail({ fileKeys: ['k1', 'k2'] }))
    sessionDetail.mockImplementation(async (k: string) => (k === 'k1' ? { costUsd: 1.5, model: 'claude-opus-5-5' } : { costUsd: null, model: 'claude-opus-5-5' }))
    const { container } = await mount(<GlobalLogsView />)
    expect(sessionDetail).toHaveBeenCalledWith('k1')
    expect(sessionDetail).toHaveBeenCalledWith('k2')
    expect(facts(container)).toEqual(['4prompts', '6replies', '2.5h', '$1.50'])
    sessionDetail.mockReset()
    sessionDetail.mockResolvedValue(null)
    const none = await mount(<GlobalLogsView />)
    expect(facts(none.container)).toEqual(['4prompts', '6replies', '2.5h'])
    expect(head(none.container).textContent).not.toMatch(/\$/)
    sessionDetail.mockReset()
    sessionDetail.mockRejectedValue(new Error('off'))
    const off = await mount(<GlobalLogsView />)
    expect(facts(off.container)).toEqual(['4prompts', '6replies', '2.5h'])
  })

  it('the model is on the harness pill when Tokenomics knows it; with none the pill is the logo alone', async () => {
    sessionDetail.mockResolvedValue({ costUsd: 2, model: 'claude-opus-4-8' })
    const { container } = await mount(<GlobalLogsView />)
    expect(byId(container, 'logs-meta')!.querySelector('[data-testid="harness-model"]')?.textContent).toMatch(/opus/i)
    sessionDetail.mockResolvedValue(null)
    const none = await mount(<GlobalLogsView />)
    expect(byId(none.container, 'logs-meta')!.querySelector('[data-testid="harness-model"]')).toBeNull()
  })

  it('a conversation that cannot be read says Could not load in its place with Retry, and the chips have no counts', async () => {
    conversationFn.mockRejectedValue(new Error('busy'))
    const { container } = await mount(<GlobalLogsView />)
    expect(chip(container, 'tools').textContent).toBe('Tools')
    expect(facts(container)).toEqual([])
    await click(chip(container, 'tools'))
    expect(byId(container, 'logs-tools')!.textContent).toBe('Could not loadRetry')
    conversationFn.mockResolvedValue(detail())
    await click(button(byId(container, 'logs-tools')!, 'Retry')!)
    expect(chip(container, 'tools').textContent).toBe('Tools9')
    expect(Array.from(byId(container, 'logs-tools')!.querySelectorAll('.lg-li'))).toHaveLength(3)
  })

  it('the model on the pill is the one of the file written last (by the time Tokenomics gives), not the last of the keys', async () => {
    conversationFn.mockResolvedValue(detail({ fileKeys: ['k1', 'k2'] }))
    sessionDetail.mockImplementation(async (k: string) => (k === 'k1'
      ? { costUsd: 1, model: 'claude-opus-4-8', lastTs: TODAY_TS }
      : { costUsd: 1, model: 'claude-haiku-4-5', lastTs: TODAY_TS - 5 * HOUR }))
    const { container } = await mount(<GlobalLogsView />)
    expect(byId(container, 'logs-meta')!.querySelector('[data-testid="harness-model"]')?.textContent).toMatch(/opus/i)
  })

  it('a push that names the open conversation reads the cost again with the head; one that names another reads neither', async () => {
    // each answer is its own object, as one that crossed the bridge is
    conversationFn.mockImplementation(async () => detail({ fileKeys: ['k1'] }))
    sessionDetail.mockResolvedValue({ costUsd: 1.5, model: 'claude-opus-4-8', lastTs: TODAY_TS })
    const { container } = await mount(<GlobalLogsView />)
    expect(conversationFn).toHaveBeenCalledTimes(1)
    expect(outlineFn).toHaveBeenCalledTimes(1)
    const costReads = sessionDetail.mock.calls.length
    // another conversation moved on: the list reads again, the open one is left as it is
    await act(async () => { push({ sessionId: 's9', configId: null, count: 2, conversationId: 3 }); await wait(LIST_REFRESH_MS + 150) })
    expect(conversationFn).toHaveBeenCalledTimes(1)
    expect(outlineFn).toHaveBeenCalledTimes(1)
    expect(sessionDetail.mock.calls.length).toBe(costReads)
    // the end of the one-time build reads the head once (a head that could not be read while it ran recovers)
    await act(async () => { push({ sessionId: '', configId: null, count: 0, built: true }); await wait(40) })
    expect(conversationFn).toHaveBeenCalledTimes(2)
    expect(outlineFn).toHaveBeenCalledTimes(2)
    // this one moved on: its head, its outline and the cost it has so far
    sessionDetail.mockResolvedValue({ costUsd: 2.25, model: 'claude-opus-4-8', lastTs: TODAY_TS })
    await act(async () => { push({ sessionId: 's2', configId: null, count: 2, conversationId: 2 }); await wait(LIST_REFRESH_MS + 150) })
    expect(conversationFn).toHaveBeenCalledTimes(3)
    expect(outlineFn).toHaveBeenCalledTimes(3)
    expect(facts(container)).toContain('$2.25')
  })

  it('a conversation in the home folder is named Home folder in its head, as the list names its group', async () => {
    conversationFn.mockResolvedValue(detail({ projectCwd: '/home/dev', projectIsHome: true }))
    const { container } = await mount(<GlobalLogsView />)
    expect(byId(container, 'logs-meta')!.querySelector('.lg-where')?.textContent).toBe('Home folder')
    expect(byId(container, 'logs-meta')!.querySelector('.lg-where')?.getAttribute('title')).toBe('/home/dev')
  })

  it('the files list: a path too long for its line is cut at its start (its name and its nearest folders stay) with the whole path in its title; the rest row has no number in the count column', async () => {
    const LONG = '/work/alpha/src/renderer/components/logs/very/deeply/nested/folders/of/the/project/ConversationParts.tsx'
    conversationFn.mockResolvedValue(detail({ nFile: 3 }, { files: [{ path: LONG, count: 2 }, { path: '/work/alpha/src/b.ts', count: 1 }] }))
    const { container } = await mount(<GlobalLogsView />)
    await click(chip(container, 'files'))
    const rows = Array.from(byId(container, 'logs-files')!.querySelectorAll('.lg-li')) as HTMLElement[]
    expect(rows).toHaveLength(3)
    const first = rows[0].querySelector('.lg-nm') as HTMLElement
    expect(first.textContent!.length).toBeLessThan(LONG.length)
    expect(first.textContent!.startsWith('\u2026/')).toBe(true)
    expect(first.textContent!.endsWith('ConversationParts.tsx')).toBe(true)
    expect(first.getAttribute('title')).toBe(LONG)
    expect(rows[1].querySelector('.lg-nm')?.textContent).toBe('src/b.ts')
    // "1 more" says its number once, in its words
    expect(rows[2].querySelector('.lg-nm')?.textContent).toBe('1 more')
    expect(rows[2].querySelector('.ct')?.textContent).toBe('')
  })

  it('a push reads the head again (with the list), once; the counts follow', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(conversationFn).toHaveBeenCalledTimes(1)
    conversationFn.mockResolvedValue(detail({ nTool: 10, nPrompt: 5 }))
    await act(async () => { push({ sessionId: 's2', configId: null, count: 2, conversationId: 2 }); await wait(LIST_REFRESH_MS + 150) })
    expect(conversationFn).toHaveBeenCalledTimes(2)
    expect(chip(container, 'tools').textContent).toBe('Tools10')
    expect(facts(container)[0]).toBe('5prompts')
  })

  it('another conversation is read when it is opened, and only its own head is drawn while it is on its way (no counts of the one before)', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(chip(container, 'tools').textContent).toBe('Tools9')
    conversationFn.mockImplementation(() => new Promise(() => {}))
    await click(container.querySelector('[data-conversation="3"]') ?? button(container, /Finished yesterday/)!)
    expect(conversationFn).toHaveBeenLastCalledWith({ conversationId: 3 })
    expect(chip(container, 'tools').textContent).toBe('Tools')
    expect(facts(container)).toEqual([])
  })
})

// WAIT42 PR 4 (#823): the list says how far the build is, and the page says when Transcripts does not answer.
// The state is the Services row's own (the title bar's feed reads it from main's push); the page asks for nothing new.
import { useTitleStatusStore } from '../../../src/renderer/stores/titleStatusStore'
import type { ServiceHealth } from '../../../src/shared/service-health'
import { createInitialHealth } from '../../../src/shared/service-health'
import '../../helpers/window-providers'

describe('GlobalLogsView: how far the build is (WAIT42 PR 4)', () => {
  const buildingAnswer = (done: number, total: number) => ({ ...recentGroups(), building: true, done, total })
  /** The page mounted with its timers on a fake clock (mount() waits on real ones): `tick` moves it, and no test waits for the refresh. */
  const mountOnFakeClock = async (el: React.ReactElement) => {
    // the waiting part reads the clock for the moments it changes at, so Date moves with the timers
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(() => { root.unmount(); container.remove(); vi.useRealTimers() })
    await act(async () => { root.render(el) })
    await tick(40)
    return { container }
  }
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

  it('while the list builds: Building list, the count in sessions, and the groups it has beneath it', async () => {
    groupsFn.mockResolvedValue(buildingAnswer(339, 1380))
    const { container } = await mount(<GlobalLogsView />)
    await act(async () => { await wait(330) })
    const w = container.querySelector('[data-testid="logs-list-wait"]')!
    expect(w.getAttribute('data-wait-form')).toBe('column')
    expect(w.querySelector('output')!.textContent).toBe('Building list')
    expect(w.querySelector('[data-wait-number]')!.textContent).toBe('339 of 1,380 sessions')
    // the groups the answer holds are listed under it, in the list, and the line is the one wait of the page's list
    expect(allById(container, 'log-group').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('[data-testid="logs-list-wait"]')).toHaveLength(1)
    expect(w.compareDocumentPosition(allById(container, 'log-group')[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a push of the build\'s count moves the number at once, and the list is read again at the refresh', async () => {
    groupsFn.mockResolvedValue(buildingAnswer(339, 1380))
    const { container } = await mountOnFakeClock(<GlobalLogsView />)
    await tick(330)
    const reads = groupsFn.mock.calls.length
    await act(async () => { push({ sessionId: '', configId: null, count: 0, conversationId: null, building: { done: 800, total: 1380 } }); await vi.advanceTimersByTimeAsync(20) })
    expect(container.querySelector('[data-testid="logs-list-wait"] [data-wait-number]')!.textContent).toBe('800 of 1,380 sessions')
    expect(groupsFn.mock.calls.length).toBe(reads)
    groupsFn.mockResolvedValue(buildingAnswer(900, 1380))
    // just short of the refresh nothing is read again; at it the list is
    await tick(LIST_REFRESH_MS - 100)
    expect(groupsFn.mock.calls.length).toBe(reads)
    await tick(160)
    expect(groupsFn.mock.calls.length).toBeGreaterThan(reads)
    expect(container.querySelector('[data-testid="logs-list-wait"] [data-wait-number]')!.textContent).toBe('900 of 1,380 sessions')
  })

  // The worker's real shape while it builds: the groups read so far, each with its count now (transcripts-db.ts conversationGroups).
  it('a group appears as soon as the list has read it, its count rises at the next read, and it opens as it does once built', async () => {
    const earlier = (count: number) => ({ building: true, done: count, total: 1380, groups: [{ key: 'earlier', name: null, count, live: 0, lastTs: OLD_TS }] })
    groupsFn.mockImplementation(async ({ by }: { by: string }) => (by === 'recent' ? earlier(215) : { building: true, done: 215, total: 1380, groups: [] }))
    const { container } = await mountOnFakeClock(<GlobalLogsView />)
    await tick(330)
    const countOfEarlier = () => byId(container, 'log-group-earlier')?.querySelector('.lg-c')?.textContent
    expect(countOfEarlier()).toBe('215')
    expect(container.querySelector('[data-testid="logs-list-wait"] [data-wait-number]')!.textContent).toBe('215 of 1,380 sessions')
    groupsFn.mockImplementation(async ({ by }: { by: string }) => (by === 'recent' ? earlier(400) : { building: true, done: 400, total: 1380, groups: [] }))
    await act(async () => { push({ sessionId: '', configId: null, count: 0, conversationId: null, building: { done: 400, total: 1380 } }); await vi.advanceTimersByTimeAsync(LIST_REFRESH_MS + 60) })
    expect(countOfEarlier()).toBe('400')
    // it opens as it does once built: Earlier is the way to Dates
    await act(async () => { byId(container, 'log-group-earlier')!.click(); await vi.advanceTimersByTimeAsync(30) })
    expect(groupsFn).toHaveBeenLastCalledWith({ by: 'dates' })
  })

  it('a list that is built carries no count, and a failed build keeps its Retry', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(container.querySelector('[data-testid="logs-list-wait"]')).toBeNull()
    groupsFn.mockResolvedValue({ building: true, failed: true, groups: [] })
    await act(async () => { push({ sessionId: '', configId: null, count: 0, conversationId: null, built: true }); await wait(40) })
    expect(container.textContent).toContain('Could not load')
    expect(button(container, 'Retry')).toBeTruthy()
  })
})

describe('GlobalLogsView: Transcripts not answering (WAIT42 PR 4)', () => {
  const logging = (state: ServiceHealth['state'], over: Partial<ServiceHealth> = {}): ServiceHealth =>
    ({ ...createInitialHealth('logging', 'Transcripts', 'utility-process'), state, pid: 4242, ...over })
  const say = async (state: ServiceHealth['state'], over: Partial<ServiceHealth> = {}) => {
    await act(async () => { useTitleStatusStore.setState({ snap: { capturedAt: 1, services: [logging(state, over)], log: [] } }); await wait(20) })
  }
  const restart = vi.fn().mockResolvedValue({ ok: true })
  beforeEach(() => {
    restart.mockClear()
    ;(globalThis as any).window.electronAPI.serviceHealth = { restart }
  })
  afterEach(() => { useTitleStatusStore.setState({ snap: null }) })

  it('says Transcripts not answering in the amber line, whole, with one action: Restart', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await say('not-answering', { silentSince: 1_000 })
    const w = container.querySelector('[data-testid="logs-list-wait"]') as HTMLElement
    expect(w.getAttribute('data-wait-form')).toBe('column')
    expect(w.getAttribute('data-s')).toBe('stuck')
    expect(w.querySelector('output')!.textContent).toBe('Transcripts not answering')
    // drawn at once (a known state), with no light travelling
    expect(w.querySelector('[data-testid="wait-action"]')!.textContent).toBe('Restart')
    // the page's other waits and failures are not said beside it
    expect(container.querySelector('[data-testid="logs-page-wait"]')).toBeNull()
    expect(container.textContent).not.toMatch(/Could not load|No conversations yet|Building list/)
    expect(allById(container, 'log-group')).toHaveLength(0)
  })

  it('Restart restarts Transcripts and nothing else', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await say('not-answering', { silentSince: 1_000 })
    await click(container.querySelector('[data-testid="logs-list-wait"] [data-testid="wait-action"]')!)
    expect(restart).toHaveBeenCalledTimes(1)
    expect(restart).toHaveBeenCalledWith('logging')
  })

  it('after the press it says Restarting transcripts, the light travelling, with no action', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await say('not-answering', { silentSince: 1_000 })
    await say('restarting')
    await act(async () => { await wait(330) })
    const w = container.querySelector('[data-testid="logs-list-wait"]') as HTMLElement
    expect(w.getAttribute('data-s')).toBe('work')
    expect(w.querySelector('output')!.textContent).toBe('Restarting transcripts')
    expect(w.querySelector('[data-testid="wait-action"]')).toBeNull()
    expect(w.querySelector('.wt-light')).not.toBeNull()
  })

  it('when it listens again the list is read again and the groups come back', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await say('not-answering', { silentSince: 1_000 })
    expect(allById(container, 'log-group')).toHaveLength(0)
    const reads = groupsFn.mock.calls.length
    await say('restarting')
    await say('listening')
    await act(async () => { await wait(60) })
    expect(groupsFn.mock.calls.length).toBeGreaterThan(reads)
    expect(container.querySelector('[data-testid="logs-list-wait"]')).toBeNull()
    expect(allById(container, 'log-group').length).toBeGreaterThan(0)
  })

  it('a service that listens, or is not read yet, changes nothing of the page', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(container.querySelector('[data-testid="logs-list-wait"]')).toBeNull()
    await say('listening')
    expect(container.querySelector('[data-testid="logs-list-wait"]')).toBeNull()
    expect(allById(container, 'log-group').length).toBeGreaterThan(0)
  })

  it('chips and search stay usable beside it', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await say('not-answering', { silentSince: 1_000 })
    expect(button(container, 'Projects')).toBeTruthy()
    expect(searchBox(container)).toBeTruthy()
    expect((searchBox(container) as HTMLInputElement).disabled).toBe(false)
  })
})
