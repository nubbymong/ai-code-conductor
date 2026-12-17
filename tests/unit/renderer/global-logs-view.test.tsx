// @vitest-environment jsdom
//
// The Logs page (LOGS40, PR 1): a list of conversations on the left, grouped the
// way the reader chooses, one conversation open on the right, one search over all
// of it. The conversations are made up here; the channels are answered by the
// test, as the page's own reads are (groups, a group's page, the outline, the
// search, a delete). The windowed transcript hook is a stand-in that records the
// scope it was asked for.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const HOUR = 3_600_000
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

const jumpToSpy = vi.fn().mockResolvedValue(undefined)
const hook = vi.hoisted(() => {
  const page = [{ runId: 7, idx: 0, ts: 1, role: 'assistant', kind: 'message', content: 'hi', toolName: null, toolMeta: null }]
  return {
    page,
    scopes: [] as unknown[],
    state: { loading: false, messages: page as unknown[] },
    rerender: (() => {}) as () => void,
  }
})
vi.mock('../../../src/renderer/hooks/useWindowedTurns', async () => {
  const react = await import('react')
  return {
    useWindowedTurns: (scope: unknown) => {
      const [, force] = react.useState(0)
      hook.rerender = () => force((n: number) => n + 1)
      hook.scopes.push(scope)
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
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (sel: any) => sel({ settings: { loggingEnabled, accountAliases: {}, sentinelEnabled: true }, updateSettings }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))

import GlobalLogsView from '../../../src/renderer/components/GlobalLogsView'
import { LIST_REFRESH_MS } from '../../../src/renderer/components/logs/list-words'
import { useSentinelStore } from '../../../src/renderer/stores/sentinelStore'
import { TabOnScreen } from '../../../src/renderer/stores/paneOcclusionStore'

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
const typeInto = async (input: HTMLInputElement, value: string, ms = 360) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await wait(ms)
  })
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
  hook.state = { loading: false, messages: hook.page }
  hook.scopes = []
  for (const f of [groupsFn, conversationsFn, outlineFn, conversationForSession, search, deleteConversation, clearAll, onNewMessages, setFollow, updateSettings, jumpToSpy]) f.mockReset()
  jumpToSpy.mockResolvedValue(undefined)
  groupsFn.mockImplementation(async ({ by }: { by: string }) => ({ recent: recentGroups, projects: projectGroups, machines: machineGroups, accounts: accountGroups, dates: recentGroups }[by]!()))
  conversationsFn.mockImplementation(async ({ by, key }: { by: string; key: string }) => rowsOf(by, key))
  outlineFn.mockResolvedValue([])
  conversationForSession.mockResolvedValue(null)
  search.mockResolvedValue([])
  deleteConversation.mockResolvedValue({ deleted: true, deletedRuns: 1, deletedMessages: 8 })
  clearAll.mockResolvedValue({ deletedRuns: 3, deletedMessages: 30 })
  setFollow.mockResolvedValue(undefined)
  updateSettings.mockResolvedValue(undefined)
  onNewMessages.mockImplementation((cb: (e: Record<string, unknown>) => void) => { push = cb; return () => {} })
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  ;(globalThis as any).confirm = vi.fn(() => true)
  ;(globalThis as any).window.confirm = (globalThis as any).confirm
  ;(globalThis as any).window.electronAPI = {
    logs2: { conversationGroups: groupsFn, conversations: conversationsFn, outline: outlineFn, conversationForSession, search, deleteConversation, clearAll, onNewMessages, setFollow, readMessages: vi.fn().mockResolvedValue([]) },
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

  it('the head: Logs, the count, a labelled search field and a More menu with Delete all', async () => {
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('Logs')
    expect(byId(container, 'logs-count')?.textContent).toBe('4 conversations')
    const box = searchBox(container)
    expect(box.placeholder).toBe('Search')
    expect(box.getAttribute('aria-label')).toBe('Search conversations')
    const more = container.querySelector('[data-testid="logs-more"]') as HTMLElement
    expect(more.getAttribute('aria-label')).toBe('More')
    await click(more)
    expect(menuItem('Delete all')).toBeTruthy()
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
  it('while the build runs: grey bars, no spinner, no words', async () => {
    groupsFn.mockResolvedValue({ building: true, groups: [] })
    const { container } = await mount(<GlobalLogsView />)
    expect(container.querySelector('[data-testid="logs-list"] .lg-skel')).toBeTruthy()
    expect(container.textContent).not.toMatch(/No conversations yet|Loading|loading|Could not load/)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeFalsy()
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

  it('logging off: "Logging is off" and Turn on, which saves the setting', async () => {
    loggingEnabled = false
    const { container } = await mount(<GlobalLogsView />)
    expect(container.textContent).toContain('Logging is off')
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
    snippet: 'a [needle] here', ...over,
  })

  it('typing reads the search once the typing stops, and the matches replace the list: the line with the word marked, the time, the project', async () => {
    search.mockResolvedValue([hit(), hit({ idx: 9, machineId: 'pi', snippet: 'second [needle]' })])
    const { container } = await mount(<GlobalLogsView />)
    await typeInto(searchBox(container), 'needle')
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenCalledWith({ query: 'needle', limit: expect.any(Number) })
    const hits = allById(container, 'log-hit')
    expect(hits).toHaveLength(2)
    expect(hits[0].querySelector('mark')?.textContent).toBe('needle')
    expect(hits[0].textContent).toContain('alpha')
    expect(hits[1].textContent).toContain('pi')
    expect(allById(container, 'log-conversation')).toHaveLength(0)
  })

  it('picking a match opens its conversation at that line, and the matches stay until the field is cleared', async () => {
    search.mockResolvedValue([hit(), hit({ runId: 8, idx: 2, conversationId: 2, snippet: 'other [needle]' })])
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

  it('a second match in the open conversation jumps within it, without reading it again', async () => {
    search.mockResolvedValue([hit(), hit({ idx: 9, snippet: 'again [needle]' })])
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

describe('GlobalLogsView: delete', () => {
  const openMore = async (container: HTMLElement) => {
    const more = container.querySelector('[data-testid="logs-conversation"] [aria-haspopup="menu"]') as HTMLElement
    await click(more)
  }

  it('Delete is in the open conversation\'s menu and asks in the app\'s own dialog, never the browser\'s', async () => {
    const { container } = await mount(<GlobalLogsView />)
    await openMore(container)
    await click(menuItem('Delete')!)
    expect((globalThis as any).confirm).not.toHaveBeenCalled()
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog.textContent).toContain('Delete conversation')
    expect(deleteConversation).not.toHaveBeenCalled()
    await click(button(dialog, 'Cancel')!)
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
    expect(deleteConversation).not.toHaveBeenCalled()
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
    expect(clearAll).not.toHaveBeenCalled()
    groupsFn.mockResolvedValue({ building: false, groups: [] })
    await click(button(dialog, 'Delete all')!)
    expect(clearAll).toHaveBeenCalledTimes(1)
    expect((globalThis as any).confirm, 'not asked a second time, in the browser\'s way').not.toHaveBeenCalled()
    expect(container.textContent).toContain('No conversations yet')
    expect(container.querySelector('[data-testid="logs-conversation"]')).toBeFalsy()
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
    conversationForSession.mockResolvedValue(3)
    const consumed = vi.fn()
    const { container } = await mount(<GlobalLogsView initialSessionId="s3" onInitialSessionConsumed={consumed} />)
    expect(conversationForSession).toHaveBeenCalledWith({ sessionId: 's3' })
    expect(hook.scopes.at(-1)).toEqual({ conversationId: 3 })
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
  const items = [
    { kind: 'prompt', runId: 7, idx: 0, ts: TODAY_TS - 2 * HOUR },
    { kind: 'resume', runId: 8, idx: 5, ts: TODAY_TS - HOUR },
    { kind: 'prompt', runId: 8, idx: 5, ts: TODAY_TS - HOUR + 1 },
  ]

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
      { runId: 8, idx: 6, conversationId: 2, ts: TODAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null, snippet: 'x [needle]' },
      { runId: 9, idx: 1, conversationId: 3, ts: YESTERDAY_TS, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null, snippet: 'y [needle]' },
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
