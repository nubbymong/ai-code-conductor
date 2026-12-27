// @vitest-environment jsdom
/**
 * Settings, General, Logs (2.1.3-beta.40, LOGS40 PR 4): ONE group after Sentinel,
 * built from the Settings parts (Section, Field, Toggle, select, ui/Dialog):
 *   Logging (the global switch, no sentence), an "Index <assistant>" row for each
 *   assistant, Index subagents, Keep for, Size and Reclaim space.
 * Security keeps what it had but loses the Logging switch and Clear index (Delete
 * all lives on the Logs page). Keep for a shorter time asks first, naming the count,
 * with Export first, Delete and Cancel; a longer one saves at once. The sizes are read
 * when the group is on screen (a Settings page shown, General open), never on a timer.
 * app:openSettings takes the section 'logs' and scrolls the group into view.
 *
 * The assistants are those of PROVIDER_IDS, by position, named by PROVIDER_NAMES.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { PROVIDER_NAMES } from '../../../src/renderer/provider-names'
import { PROVIDER_ENABLED_SETTING } from '../../../src/renderer/stores/providerAccountsStore'
import { formatPictureBytes } from '../../../src/shared/pictures'
import { formatLogBytes } from '../../../src/shared/logs-retention'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import pageHostSource from '../../../src/renderer/components/PageHost.tsx?raw'
import appSource from '../../../src/renderer/App.tsx?raw'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const store = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, saved: [] as Array<Record<string, unknown>> }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [], activeSessionId: null }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/stores/settingsStore')>()
  const state = () => ({ settings: { ...real.DEFAULT_SETTINGS, ...store.settings }, updateSettings: async (u: Record<string, unknown>) => { store.saved.push(u) } })
  const hook: any = (selector: any) => selector(state())
  hook.getState = state
  hook.setState = () => {}
  hook.subscribe = () => () => {}
  return { ...real, useSettingsStore: hook }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const state = { profiles: [], hydrate: vi.fn() }
  const hook: any = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  hook.getState = () => state
  return { useAccountProfilesStore: hook }
})

const api = vi.hoisted(() => ({
  storage: vi.fn(),
  reclaim: vi.fn(),
  clearAll: vi.fn(),
  exportConversation: vi.fn(),
  onNewMessages: vi.fn(),
  off: vi.fn(),
  push: null as null | ((e: Record<string, unknown>) => void),
}))

if (typeof window !== 'undefined') {
  (window as any).electronAPI = {
    accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
    logs2: { storage: api.storage, reclaim: api.reclaim, clearAll: api.clearAll, exportConversation: api.exportConversation, onNewMessages: api.onNewMessages },
  }
}
const scrolled = vi.fn()
if (typeof Element !== 'undefined') {
  (Element.prototype as any).scrollIntoView = function (this: Element) { scrolled(this) }
}

const { default: SettingsPage, openSettingsHandler } = await import('../../../src/renderer/components/SettingsPage')
type PageProps = { initialTab?: string; initialSection?: string; tabRequest?: number }

const [A, B] = PROVIDER_IDS
/** The second assistant in use (the first is, unless turned off): the Index rows are those in use, by the settings' own rule. */
const BOTH = { [PROVIDER_ENABLED_SETTING[B]]: true }
const STORAGE = { bytes: 3_500_000, conversations: 600, ready: true, older: { 365: 12, 90: 412, 30: 530 } }
/** LOGSDEL40: what main answers when the app was started with Logging off (no log service): the size of the index files, no count, and closed. */
const CLOSED = { bytes: 1_300_000, conversations: 0, ready: false, closed: true, older: { 365: 0, 90: 0, 30: 0 } }
/** What the index answers while its one-time conversation build is not done: no count is known, and a 0 is not a count. */
const BUILDING = { bytes: 3_500_000, conversations: 0, ready: false, older: { 365: 0, 90: 0, 30: 0 } }

describe('Settings, General: the Logs group', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    store.saved = []
    store.settings = { ...BOTH }
    scrolled.mockClear()
    api.storage.mockReset().mockResolvedValue(STORAGE)
    api.reclaim.mockReset().mockResolvedValue({ before: 3_500_000, after: 1_200_000 })
    api.clearAll.mockReset().mockResolvedValue({ deletedRuns: 5, deletedMessages: 100 })
    api.exportConversation.mockReset().mockResolvedValue({ written: 412, failed: 0 })
    api.off.mockReset()
    api.push = null
    api.onNewMessages.mockReset().mockImplementation((cb: (e: Record<string, unknown>) => void) => { api.push = cb; return api.off })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    vi.useRealTimers()
    act(() => { root.unmount() })
    container.remove()
  })
  const flush = async () => { await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }) }
  const render = async (props: PageProps = { initialTab: 'general' }) => {
    await act(async () => { root.render(React.createElement(SettingsPage as React.ComponentType<PageProps>, props)) })
    await flush()
  }
  const section = () => container.querySelector('[data-testid="settings-logs"]') as HTMLElement
  const byId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement
  const switchOf = (name: string) => byId(`settings-logs-switch-${name}`)
  const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click() }); await flush() }
  const choose = async (value: string) => {
    const s = byId('settings-logs-keep') as HTMLSelectElement
    await act(async () => { s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })) })
    await flush()
  }
  const dialog = () => document.querySelector('[data-testid="settings-logs-keep-dialog"]') as HTMLElement | null
  const dialogButton = (text: string) => ([...(dialog()?.querySelectorAll('button') ?? [])] as HTMLElement[]).find((b) => b.textContent?.trim() === text)

  // Old terminal logs of earlier betas: deleted here or on page 2 of an update, and asked about in no window.
  describe('Old terminal logs', () => {
    const MB212 = 212 * 1024 * 1024
    let detect: ReturnType<typeof vi.fn>
    let confirm: ReturnType<typeof vi.fn>
    beforeEach(() => {
      detect = vi.fn(async () => ({ present: true, totalBytes: MB212 }))
      confirm = vi.fn(async () => ({ deleted: true }))
      ;(window as any).electronAPI.logsWipe = { detect, confirm }
    })
    afterEach(() => { delete (window as any).electronAPI.logsWipe })

    it('a line says their size, only while the files exist', async () => {
      await render()
      expect(byId('settings-logs-row-old').textContent).toContain('Old terminal logs')
      expect(byId('settings-logs-row-old').textContent).toContain(formatLogBytes(MB212))
      expect(byId('settings-logs-row-size').nextElementSibling).toBe(byId('settings-logs-row-old'))
    })

    it('no files: no line', async () => {
      detect.mockResolvedValue({ present: false, totalBytes: 0 })
      await render()
      expect(byId('settings-logs-row-old')).toBeNull()
    })

    it('Delete asks once in the same place, Cancel keeps them, and the delete takes the line away', async () => {
      await render()
      await press(byId('settings-logs-old-delete'))
      expect(byId('settings-logs-old-delete')).toBeNull()
      expect(byId('settings-logs-old-sure').textContent).toBe(`Delete ${formatLogBytes(MB212)}`)
      expect(confirm).not.toHaveBeenCalled()
      await press(byId('settings-logs-old-cancel'))
      expect(byId('settings-logs-old-delete')).not.toBeNull()
      await press(byId('settings-logs-old-delete'))
      detect.mockResolvedValue({ present: false, totalBytes: 0 })
      await press(byId('settings-logs-old-sure'))
      expect(confirm).toHaveBeenCalledTimes(1)
      expect(byId('settings-logs-row-old')).toBeNull()
    })

    it('while they go, the line says Deleting', async () => {
      confirm.mockReturnValue(new Promise(() => {}))
      await render()
      await press(byId('settings-logs-old-delete'))
      await press(byId('settings-logs-old-sure'))
      expect(byId('settings-logs-old-wait').getAttribute('data-wait-form')).toBe('edge')
      expect(byId('settings-logs-row-old').textContent).toContain('Deleting')
    })

    it('a delete that failed keeps the line and its Delete', async () => {
      confirm.mockRejectedValue(new Error('in use'))
      await render()
      await press(byId('settings-logs-old-delete'))
      await press(byId('settings-logs-old-sure'))
      expect(byId('settings-logs-old-delete')).not.toBeNull()
      expect(byId('settings-logs-row-old').textContent).toContain('Not deleted')
    })
  })

  it('one group "Transcripts" straight after Sentinel, with a row each for Indexing, every assistant, Index subagents, Keep for and Size, in that order', async () => {
    await render()
    expect(section()).not.toBeNull()
    expect(byId('settings-sentinel').nextElementSibling).toBe(section())
    expect(section().firstElementChild!.textContent).toBe('Transcripts')
    const body = section().lastElementChild as HTMLElement
    expect([...body.children].map((r) => r.getAttribute('data-testid'))).toEqual([
      'settings-logs-row-logging',
      ...PROVIDER_IDS.map((id) => `settings-logs-row-${id}`),
      'settings-logs-row-subagents',
      'settings-logs-row-keep',
      'settings-logs-row-size',
    ])
  })

  it('the group\'s heading says on hover what it was called before 2.1.3, and its words stay Transcripts: a search for logs finds where the group went', async () => {
    await render()
    const heading = section().firstElementChild as HTMLElement
    expect(heading.getAttribute('title')).toBe('Logs before 2.1.3')
    expect(heading.textContent).toBe('Transcripts')
    // no other group of Settings carries a hover of its own: the part takes one only when a caller gives it
    const others = [...container.querySelectorAll('.settings-card')].filter((c) => c !== section())
    expect(others.length).toBeGreaterThan(0)
    for (const c of others) expect((c.firstElementChild as HTMLElement).hasAttribute('title')).toBe(false)
  })

  it('Indexing says one word and has no sentence; each assistant row says "Index" and its registry name beside its mark; Index subagents likewise', async () => {
    await render()
    expect(byId('settings-logs-row-logging').textContent).toBe('Indexing')
    for (const id of PROVIDER_IDS) {
      const row = byId(`settings-logs-row-${id}`)
      expect(row.textContent).toBe(`Index ${PROVIDER_NAMES[id]}`)
      expect(row.querySelector(`[data-testid="provider-mark-${id}"]`)).not.toBeNull()
    }
    expect(byId('settings-logs-row-subagents').textContent).toBe('Index subagents')
  })

  it('the part names no assistant of its own: the registry does', () => {
    const logsSettingsSource = readFileSync(resolve(__dirname, '../../../src/renderer/components/settings/LogsSettings.tsx'), 'utf8')
    for (const id of PROVIDER_IDS) expect(logsSettingsSource).not.toContain(PROVIDER_NAMES[id])
    expect(logsSettingsSource).toMatch(/PROVIDER_IDS/)
    expect(logsSettingsSource).toMatch(/PROVIDER_NAMES/)
    expect(logsSettingsSource).toMatch(/ProviderMark/)
  })

  it('a settings file of 2.1.2 and one of 2.1.3-beta.41 read the same under the new words: the group Transcripts, its switch Indexing', async () => {
    // 2.1.2 wrote the switch and the notice; the beta wrote the assistants left out, the subagents and the age beside them.
    store.settings = { ...BOTH, loggingEnabled: true, loggingConsentSeen: true, loggingConsentVersion: 2 }
    await render()
    expect(section().firstElementChild!.textContent).toBe('Transcripts')
    expect(byId('settings-logs-row-logging').textContent).toBe('Indexing')
    expect(switchOf('logging').getAttribute('aria-label')).toBe('Indexing')
    expect(switchOf('logging').getAttribute('aria-checked')).toBe('true')
    for (const id of PROVIDER_IDS) expect(switchOf(id).getAttribute('aria-checked')).toBe('true')
    expect(switchOf('subagents').getAttribute('aria-checked')).toBe('true')
    expect((byId('settings-logs-keep') as HTMLSelectElement).value).toBe('')
    store.settings = { ...BOTH, loggingEnabled: true, loggingConsentSeen: true, loggingConsentVersion: 2, loggingOffProviders: [A], loggingSubagents: false, loggingKeepDays: 90 }
    await render()
    expect(section().firstElementChild!.textContent).toBe('Transcripts')
    expect(switchOf('logging').getAttribute('aria-checked')).toBe('true')
    expect(switchOf(A).getAttribute('aria-checked')).toBe('false')
    expect(switchOf(B).getAttribute('aria-checked')).toBe('true')
    expect(switchOf('subagents').getAttribute('aria-checked')).toBe('false')
    expect((byId('settings-logs-keep') as HTMLSelectElement).value).toBe('90')
    store.settings = { ...BOTH, loggingEnabled: false }
    await render()
    expect(switchOf('logging').getAttribute('aria-checked')).toBe('false')
    expect(byId('settings-logs-row-subagents')).toBeNull()
  })

  it('Logging is a switch: on while nothing is saved; a press saves the other state', async () => {
    await render()
    expect(switchOf('logging').getAttribute('role')).toBe('switch')
    expect(switchOf('logging').getAttribute('aria-checked')).toBe('true')
    await press(switchOf('logging'))
    expect(store.saved).toEqual([{ loggingEnabled: false }])
    store.settings = { ...BOTH, loggingEnabled: false }
    await render()
    expect(switchOf('logging').getAttribute('aria-checked')).toBe('false')
    await press(switchOf('logging'))
    expect(store.saved[1]).toEqual({ loggingEnabled: true })
  })

  it('each assistant is on while it is not in loggingOffProviders; a press adds or takes out that one, and keeps what it does not know', async () => {
    await render()
    for (const id of PROVIDER_IDS) expect(switchOf(id).getAttribute('aria-checked')).toBe('true')
    await press(switchOf(A))
    expect(store.saved).toEqual([{ loggingOffProviders: [A] }])
    store.settings = { ...BOTH, loggingOffProviders: [A] }
    await render()
    expect(switchOf(A).getAttribute('aria-checked')).toBe('false')
    expect(switchOf(B).getAttribute('aria-checked')).toBe('true')
    await press(switchOf(B))
    expect(store.saved[1]).toEqual({ loggingOffProviders: [A, B] })
    store.settings = { ...BOTH, loggingOffProviders: [A, 'later-one'] }
    await render()
    await press(switchOf(A))
    expect(store.saved[2]).toEqual({ loggingOffProviders: ['later-one'] })
  })

  it('a saved value that is not a list reads as none turned off', async () => {
    store.settings = { ...BOTH, loggingOffProviders: 'oops' }
    await render()
    for (const id of PROVIDER_IDS) expect(switchOf(id).getAttribute('aria-checked')).toBe('true')
    await press(switchOf(B))
    expect(store.saved).toEqual([{ loggingOffProviders: [B] }])
  })

  it('Index subagents is on while nothing is saved; a press saves false, then true', async () => {
    await render()
    expect(switchOf('subagents').getAttribute('aria-checked')).toBe('true')
    await press(switchOf('subagents'))
    expect(store.saved).toEqual([{ loggingSubagents: false }])
    store.settings = { ...BOTH, loggingSubagents: false }
    await render()
    expect(switchOf('subagents').getAttribute('aria-checked')).toBe('false')
    await press(switchOf('subagents'))
    expect(store.saved[1]).toEqual({ loggingSubagents: true })
  })

  it('Keep for lists Forever, 1 year, 90 days, 30 days, and shows Forever for nothing saved, null or a value it does not know', async () => {
    await render()
    const select = byId('settings-logs-keep') as HTMLSelectElement
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([['', 'Forever'], ['365', '1 year'], ['90', '90 days'], ['30', '30 days']])
    expect(select.getAttribute('aria-label')).toBe('Keep for')
    expect(select.value).toBe('')
    for (const [saved, shown] of [[null, ''], [90, '90'], [30, '30'], [365, '365'], [7, '']] as const) {
      store.settings = { ...BOTH, loggingKeepDays: saved }
      await render()
      expect((byId('settings-logs-keep') as HTMLSelectElement).value, String(saved)).toBe(shown)
    }
  })

  it('a longer time, or Forever, is saved at once, with no dialog', async () => {
    store.settings = { ...BOTH, loggingKeepDays: 30 }
    await render()
    await choose('90')
    expect(store.saved).toEqual([{ loggingKeepDays: 90 }])
    expect(dialog()).toBeNull()
    store.settings = { ...BOTH, loggingKeepDays: 90 }
    await render()
    await choose('')
    expect(store.saved[1]).toEqual({ loggingKeepDays: null })
    expect(dialog()).toBeNull()
  })

  it('a shorter time opens a dialog that names how many conversations, with Export first, Delete and Cancel, and saves nothing yet', async () => {
    await render()
    await choose('90')
    expect(dialog()).not.toBeNull()
    expect(dialog()!.getAttribute('role')).toBe('dialog')
    expect(dialog()!.textContent).toContain('412 conversations')
    expect([...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim()).filter((t) => t)).toEqual(expect.arrayContaining(['Export first', 'Delete', 'Cancel']))
    expect(store.saved).toEqual([])
  })

  it('the dialog says the time once (its title) and the count once, in one line', async () => {
    await render()
    await choose('90')
    expect(dialog()!.querySelector('h2')!.textContent).toBe('Keep for 90 days')
    expect(dialog()!.querySelector('[data-testid="settings-logs-keep-count"]')!.textContent).toBe('412 conversations older')
    expect(dialog()!.textContent).not.toMatch(/Older than/)
    expect(dialog()!.textContent!.match(/90 days/g)).toHaveLength(1)
  })

  it('the count is the one of the moment of the choice, not of when the page was opened', async () => {
    await render()
    api.storage.mockResolvedValue({ ...STORAGE, older: { 365: 12, 90: 415, 30: 530 } })
    await choose('90')
    expect(dialog()!.textContent).toContain('415 conversations')
  })

  it('one conversation is said in the singular', async () => {
    api.storage.mockResolvedValue({ ...STORAGE, older: { 365: 1, 90: 1, 30: 1 } })
    await render()
    await choose('365')
    expect(dialog()!.textContent).toContain('1 conversation')
    expect(dialog()!.textContent).not.toContain('1 conversations')
  })

  it('Cancel keeps the choice it had: nothing saved, the select back on it', async () => {
    store.settings = { ...BOTH, loggingKeepDays: 365 }
    await render()
    await choose('30')
    expect((byId('settings-logs-keep') as HTMLSelectElement).value).toBe('365')
    await press(dialogButton('Cancel')!)
    expect(dialog()).toBeNull()
    expect(store.saved).toEqual([])
    expect((byId('settings-logs-keep') as HTMLSelectElement).value).toBe('365')
  })

  it('Escape is Cancel', async () => {
    await render()
    await choose('30')
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(dialog()).toBeNull()
    expect(store.saved).toEqual([])
  })

  it('Delete saves the time and closes the dialog', async () => {
    await render()
    await choose('30')
    expect(store.saved).toEqual([])
    await press(dialogButton('Delete')!)
    expect(store.saved).toEqual([{ loggingKeepDays: 30 }])
    expect(dialog()).toBeNull()
  })

  it('Export first asks for exactly those: every conversation older than that time, as Markdown; the dialog stays, says what it did, and Delete is still there', async () => {
    await render()
    await choose('90')
    await press(dialogButton('Export first')!)
    expect(api.exportConversation).toHaveBeenCalledTimes(1)
    expect(api.exportConversation.mock.calls[0][0]).toMatchObject({ all: true, format: 'markdown', olderThanDays: 90 })
    expect(dialog()).not.toBeNull()
    expect(dialog()!.textContent).toContain('412 saved')
    expect(store.saved).toEqual([])
    await press(dialogButton('Delete')!)
    expect(store.saved).toEqual([{ loggingKeepDays: 90 }])
  })

  it('while an export runs the dialog says Exporting and Export first is off', async () => {
    let done: (v: unknown) => void = () => {}
    api.exportConversation.mockReturnValue(new Promise((r) => { done = r }))
    await render()
    await choose('90')
    await press(dialogButton('Export first')!)
    expect(dialog()!.textContent).toContain('Exporting')
    // The button keeps its label and holds the reader-only word inside it, so it is found by its id while it works.
    const keep = dialog()!.querySelector('[data-testid="settings-logs-keep-export"]') as HTMLButtonElement
    expect(keep.disabled).toBe(true)
    // The waiting part: the line runs on the edge of the button, which keeps its label, and says its word to a reader alone.
    const wait = dialog()!.querySelector('[data-testid="settings-logs-export-wait"]') as HTMLElement
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(wait.querySelector('.wt-light')).not.toBeNull()
    expect(wait.querySelector('output')!.className).toMatch(/\bsr-only\b/)
    expect(wait.querySelector('output')!.textContent).toBe('Exporting')
    expect(keep.textContent).toContain('Export first')
    await act(async () => { done({ written: 3 }); await Promise.resolve() })
    await flush()
    expect(dialog()!.textContent).toContain('3 saved')
    expect((dialogButton('Export first') as HTMLButtonElement).disabled).toBe(false)
  })

  it('a shorter time with nothing older still asks, naming 0 conversations: the age is a rule that deletes at every later start, so it is never saved unasked', async () => {
    api.storage.mockResolvedValue({ ...STORAGE, older: { 365: 0, 90: 0, 30: 0 } })
    await render()
    await choose('30')
    expect(dialog()).not.toBeNull()
    expect(dialog()!.textContent).toContain('0 conversations')
    expect(store.saved).toEqual([])
    await press(dialogButton('Delete')!)
    expect(store.saved).toEqual([{ loggingKeepDays: 30 }])
  })

  it('a count that cannot be read saves nothing and asks nothing: the time stays where it was', async () => {
    store.settings = { ...BOTH, loggingKeepDays: 365 }
    await render()
    api.storage.mockRejectedValue(new Error('no worker'))
    await choose('30')
    expect(dialog()).toBeNull()
    expect(store.saved).toEqual([])
    expect((byId('settings-logs-keep') as HTMLSelectElement).value).toBe('365')
  })

  // The build that makes the conversations runs once after an update, and until it is done the index cannot say how many are older
  // than a time (it answers 0 for each, and ready false). A shorter time chosen then would be saved with 0 named, and the worker would
  // delete every conversation older than it the moment the build ended: the count never shown, Export first offering nothing.
  it('while the conversations are still being built the counts are not known: Keep for is off, and a shorter time is not saved, not even by a change event', async () => {
    api.storage.mockResolvedValue(BUILDING)
    await render()
    expect((byId('settings-logs-keep') as HTMLSelectElement).disabled).toBe(true)
    await choose('30')
    expect(dialog()).toBeNull()
    expect(store.saved).toEqual([])
    expect((byId('settings-logs-keep') as HTMLSelectElement).value).toBe('')
  })

  it('when the build ends the group reads again and Keep for is on, naming the real count', async () => {
    api.storage.mockResolvedValue(BUILDING)
    await render()
    expect((byId('settings-logs-keep') as HTMLSelectElement).disabled).toBe(true)
    api.storage.mockResolvedValue(STORAGE)
    await act(async () => { api.push!({ sessionId: '', count: 0, built: true }) })
    await flush()
    expect((byId('settings-logs-keep') as HTMLSelectElement).disabled).toBe(false)
    await choose('90')
    expect(dialog()!.textContent).toContain('412 conversations')
  })

  it('a count that was ready when the page opened but is not when the time is chosen (a build started again) asks nothing and saves nothing', async () => {
    await render()
    api.storage.mockResolvedValue(BUILDING)
    await choose('30')
    expect(dialog()).toBeNull()
    expect(store.saved).toEqual([])
  })

  it('Size reads the index once the group is on screen: the page asks nothing before, and nothing while another tab is open', async () => {
    expect(api.storage).not.toHaveBeenCalled()
    await render({ initialTab: 'accounts' })
    expect(api.storage).not.toHaveBeenCalled()
    expect(api.onNewMessages).not.toHaveBeenCalled()
    await render({ initialTab: 'general', tabRequest: 1 })
    expect(api.storage).toHaveBeenCalledTimes(1)
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(STORAGE.bytes))
  })

  it('Size is not read on a timer', async () => {
    vi.useFakeTimers()
    await render()
    expect(api.storage).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * 60 * 60 * 1000) })
    expect(api.storage).toHaveBeenCalledTimes(1)
  })

  it('Size is read again when the worker says a build or a Keep for ended, not for every message, and the listener is let go with the group', async () => {
    await render()
    expect(api.onNewMessages).toHaveBeenCalledTimes(1)
    api.storage.mockResolvedValue({ ...STORAGE, bytes: 2_000_000 })
    await act(async () => { api.push!({ sessionId: 's1', count: 3, conversationId: 7 }) })
    await flush()
    expect(api.storage).toHaveBeenCalledTimes(1)
    await act(async () => { api.push!({ sessionId: '', count: 0, built: true }) })
    await flush()
    expect(api.storage).toHaveBeenCalledTimes(2)
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(2_000_000))
    act(() => { root.unmount() })
    expect(api.off).toHaveBeenCalled()
    root = createRoot(container)
  })

  it('a Size that cannot be read says Unavailable, and what needs it (Keep for, Reclaim space, Delete all) is off', async () => {
    api.storage.mockRejectedValue(new Error('no worker'))
    await render()
    expect(byId('settings-logs-size').textContent).toBe('Unavailable')
    expect(byId('settings-logs-size').getAttribute('data-tone')).toBe('bad')
    expect((byId('settings-logs-reclaim') as HTMLButtonElement).disabled).toBe(true)
    expect((byId('settings-logs-delete-all') as HTMLButtonElement).disabled).toBe(true)
    expect((byId('settings-logs-keep') as HTMLSelectElement).disabled).toBe(true)
  })

  it('a Size that cannot be read while Logging is on says Unavailable in the danger colour', async () => {
    store.settings = { ...BOTH, loggingEnabled: true }
    api.storage.mockRejectedValue(new Error('no worker'))
    await render()
    expect(byId('settings-logs-size').textContent).toBe('Unavailable')
    expect(byId('settings-logs-size').getAttribute('data-tone')).toBe('bad')
  })

  it('Logging turned off in this run leaves the index readable: Size is shown and Reclaim space and Delete all work', async () => {
    store.settings = { ...BOTH, loggingEnabled: false }
    await render()
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(3_500_000))
    expect((byId('settings-logs-reclaim') as HTMLButtonElement).disabled).toBe(false)
    expect((byId('settings-logs-delete-all') as HTMLButtonElement).disabled).toBe(false)
  })

  it('before the first answer Size is empty and Reclaim space and Delete all wait for it', async () => {
    api.storage.mockReturnValue(new Promise(() => {}))
    await render()
    expect(byId('settings-logs-size').textContent).toBe('')
    expect((byId('settings-logs-reclaim') as HTMLButtonElement).disabled).toBe(true)
    expect((byId('settings-logs-delete-all') as HTMLButtonElement).disabled).toBe(true)
  })

  it('Reclaim space asks once, is off and says Reclaiming while it works, then says what it freed once: the new size is the Size, not said twice', async () => {
    let done: (v: unknown) => void = () => {}
    api.reclaim.mockReturnValue(new Promise((r) => { done = r }))
    await render()
    const button = byId('settings-logs-reclaim') as HTMLButtonElement
    const word = byId('settings-logs-reclaimed')
    // the place for the word is on the page before there is a word, so a screen reader announces it when it comes
    expect(word.getAttribute('role')).toBe('status')
    expect(word.textContent).toBe('')
    expect(button.textContent).toBe('Reclaim space')
    await press(button)
    expect(api.reclaim).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(true)
    expect(byId('settings-logs-reclaimed')).toBe(word)
    expect(word.textContent).toBe('Reclaiming')
    expect(word.getAttribute('data-tone')).toBeNull()
    // The word is the waiting part: an edge with the light running, the word it had.
    const wait = byId('settings-logs-reclaim-wait')
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(wait.querySelector('.wt-light')).not.toBeNull()
    expect(wait.querySelector('output')!.textContent).toBe('Reclaiming')
    await press(button)
    expect(api.reclaim).toHaveBeenCalledTimes(1)
    await act(async () => { done({ before: 3_500_000, after: 1_200_000 }); await Promise.resolve() })
    await flush()
    expect(word.textContent).toBe(`Freed ${formatPictureBytes(3_500_000 - 1_200_000)}`)
    expect(word.getAttribute('data-tone')).toBeNull()
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(1_200_000))
    expect(section().textContent).not.toContain('\u2192')
    expect((byId('settings-logs-reclaim') as HTMLButtonElement).disabled).toBe(false)
  })

  it('no room says so, with the room it needs, and leaves Size alone', async () => {
    api.reclaim.mockResolvedValue({ noRoom: true, need: 9_000_000 })
    await render()
    await press(byId('settings-logs-reclaim'))
    expect(byId('settings-logs-reclaimed').textContent).toBe(`Not enough room, needs ${formatPictureBytes(9_000_000)}`)
    expect(byId('settings-logs-reclaimed').getAttribute('data-tone')).toBe('bad')
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(STORAGE.bytes))
  })

  it('a Reclaim that fails says Failed', async () => {
    api.reclaim.mockRejectedValue(new Error('worker gone'))
    await render()
    await press(byId('settings-logs-reclaim'))
    expect(byId('settings-logs-reclaimed').textContent).toBe('Failed')
    expect(byId('settings-logs-reclaimed').getAttribute('data-tone')).toBe('bad')
  })

  it('the buttons beside Size keep to one line, so a long word wraps under them and does not squeeze them', async () => {
    await render()
    for (const id of ['settings-logs-reclaim', 'settings-logs-delete-all']) expect(byId(id).className).toContain('whitespace-nowrap')
    expect(byId('settings-logs-row-size').querySelector('.flex-wrap')).not.toBeNull()
  })

  // ---- Index rows: the assistants in use, as the Sentinel rows above are ----
  it('only the assistants in use have an Index row; an assistant that is not shown and was turned off stays off', async () => {
    store.settings = { loggingOffProviders: [B] }
    await render()
    expect(byId(`settings-logs-row-${A}`)).not.toBeNull()
    expect(byId(`settings-logs-row-${B}`)).toBeNull()
    await press(switchOf(A))
    expect(store.saved).toEqual([{ loggingOffProviders: [B, A] }])
  })

  // ---- Logging off: the rows that would mislead go; Size, Reclaim space and Delete all stay ----
  it('with Logging off the group keeps its Logging switch and Size, and takes off what would read as still working: the Index rows, Index subagents and Keep for', async () => {
    store.settings = { ...BOTH, loggingEnabled: false }
    await render()
    const body = section().lastElementChild as HTMLElement
    expect([...body.children].map((r) => r.getAttribute('data-testid'))).toEqual(['settings-logs-row-logging', 'settings-logs-row-size'])
    expect(switchOf('logging').getAttribute('aria-checked')).toBe('false')
    expect(byId('settings-logs-reclaim')).not.toBeNull()
    expect(byId('settings-logs-delete-all')).not.toBeNull()
  })

  // ---- Delete all: Clear index left Security, and the Logs page is out of reach while Logging is off ----
  const deleteDialog = () => document.querySelector('[data-testid="logs-delete-dialog"]') as HTMLElement | null
  const inDialog = (text: string) => ([...(deleteDialog()?.querySelectorAll('button') ?? [])] as HTMLElement[]).find((b) => b.textContent?.trim() === text)

  it('Delete all is in the group, and with Logging off too (the Logs page cannot be opened then)', async () => {
    await render()
    expect(byId('settings-logs-delete-all').textContent).toBe('Delete all')
    store.settings = { ...BOTH, loggingEnabled: false }
    await render()
    expect(byId('settings-logs-delete-all').textContent).toBe('Delete all')
  })

  it('Delete all asks first, naming how many conversations; Cancel deletes nothing', async () => {
    await render()
    await press(byId('settings-logs-delete-all'))
    expect(deleteDialog()).not.toBeNull()
    expect(deleteDialog()!.querySelector('h2')!.textContent).toBe('Delete all conversations')
    expect(deleteDialog()!.textContent).toContain('600 conversations')
    expect(api.clearAll).not.toHaveBeenCalled()
    await press(inDialog('Cancel')!)
    expect(deleteDialog()).toBeNull()
    expect(api.clearAll).not.toHaveBeenCalled()
  })

  it('confirming clears the index and reads Size again', async () => {
    await render()
    await press(byId('settings-logs-delete-all'))
    api.storage.mockResolvedValue({ bytes: 90_000, conversations: 0, ready: true, older: { 365: 0, 90: 0, 30: 0 } })
    await press(inDialog('Delete all')!)
    expect(api.clearAll).toHaveBeenCalledTimes(1)
    expect(deleteDialog()).toBeNull()
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(90_000))
  })

  it('a Delete all that fails says Could not delete in the dialog, which stays; the buttons are off while it works', async () => {
    let fail: (e: Error) => void = () => {}
    api.clearAll.mockReturnValue(new Promise((_, rej) => { fail = rej }))
    await render()
    await press(byId('settings-logs-delete-all'))
    await press(inDialog('Delete all')!)
    // The button keeps its label and holds the reader-only word inside it, so it is found by its id while it works.
    expect((deleteDialog()!.querySelector('[data-testid="logs-delete-confirm"]') as HTMLButtonElement).disabled).toBe(true)
    expect((inDialog('Cancel') as HTMLButtonElement).disabled).toBe(true)
    await act(async () => { fail(new Error('worker gone')); await Promise.resolve() })
    await flush()
    expect(deleteDialog()).not.toBeNull()
    expect(deleteDialog()!.querySelector('[data-testid="logs-delete-failed"]')!.textContent).toBe('Could not delete')
    expect((inDialog('Cancel') as HTMLButtonElement).disabled).toBe(false)
  })

  it('while the conversations are being built Delete all names no count (the index cannot say, and 0 would be untrue)', async () => {
    api.storage.mockResolvedValue(BUILDING)
    await render()
    await press(byId('settings-logs-delete-all'))
    expect(deleteDialog()!.textContent).not.toContain('0 conversations')
    expect(deleteDialog()!.textContent).toContain('All conversations')
  })

  // ---- the group's own Delete all dialog is the shared DeleteDialog: it is pinned here, as the Logs page pins it there ----
  it('the Delete all dialog takes focus on Cancel (never on the red Delete all), keeps Tab inside it, and gives focus back to Delete all when it closes', async () => {
    await render()
    const opener = byId('settings-logs-delete-all')
    opener.focus()
    await press(opener)
    expect(document.activeElement).toBe(inDialog('Cancel'))
    const del = inDialog('Delete all')!
    del.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    await act(async () => { del.dispatchEvent(tab) })
    expect(tab.defaultPrevented).toBe(true)
    expect(deleteDialog()!.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).not.toBe(del)
    await press(inDialog('Cancel')!)
    expect(deleteDialog()).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('Escape closes the Delete all dialog and gives focus back to Delete all, but not while it deletes', async () => {
    let done: (v: unknown) => void = () => {}
    api.clearAll.mockReturnValue(new Promise((r) => { done = r }))
    await render()
    const opener = byId('settings-logs-delete-all')
    opener.focus()
    await press(opener)
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(deleteDialog()).toBeNull()
    expect(document.activeElement).toBe(opener)
    expect(api.clearAll).not.toHaveBeenCalled()
    await press(opener)
    await press(inDialog('Delete all')!)
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(deleteDialog()).not.toBeNull()
    await act(async () => { done({ deletedRuns: 5, deletedMessages: 100 }); await Promise.resolve() })
    await flush()
    expect(deleteDialog()).toBeNull()
  })

  // ---- LOGSDEL40: the app started with Logging off. No log service runs, main reads and deletes the files itself ----
  describe('with no log service (the app was started with Logging off)', () => {
    beforeEach(() => {
      store.settings = { ...BOTH, loggingEnabled: false }
      api.storage.mockReset().mockResolvedValue(CLOSED)
    })

    it('Size shows the size of what is stored, Delete all is on, and Reclaim space is not drawn (there is nothing to compact without the index open)', async () => {
      await render()
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(1_300_000))
      expect(byId('settings-logs-size').getAttribute('data-tone')).toBeNull()
      expect(byId('settings-logs-reclaim')).toBeNull()
      expect((byId('settings-logs-delete-all') as HTMLButtonElement).disabled).toBe(false)
      expect(section().textContent).not.toContain('Unavailable')
    })

    it('Delete all asks in the same dialog, says All conversations (no count is known), and on confirm clears the index and reads Size again', async () => {
      await render()
      await press(byId('settings-logs-delete-all'))
      expect(deleteDialog()!.querySelector('h2')!.textContent).toBe('Delete all conversations')
      expect(deleteDialog()!.textContent).toContain('All conversations')
      expect(deleteDialog()!.textContent).not.toContain('0 conversations')
      expect(api.clearAll).not.toHaveBeenCalled()
      api.storage.mockResolvedValue({ ...CLOSED, bytes: 0 })
      await press(inDialog('Delete all')!)
      expect(api.clearAll).toHaveBeenCalledTimes(1)
      expect(deleteDialog()).toBeNull()
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(0))
      expect(api.clearAll.mock.calls[0]).toEqual([])
    })

    it('a Delete all that fails says Could not delete in the dialog, which stays; Size shows what is left once it is closed (a file in use leaves a tail), and a second Delete all can finish it', async () => {
      api.clearAll.mockRejectedValueOnce(new Error('in use'))
      await render()
      await press(byId('settings-logs-delete-all'))
      api.storage.mockResolvedValue({ ...CLOSED, bytes: 4096 })
      await press(inDialog('Delete all')!)
      expect(deleteDialog()!.querySelector('[data-testid="logs-delete-failed"]')!.textContent).toBe('Could not delete')
      await press(inDialog('Cancel')!)
      expect(deleteDialog()).toBeNull()
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(4096))
      api.storage.mockResolvedValue({ ...CLOSED, bytes: 0 })
      await press(byId('settings-logs-delete-all'))
      await press(inDialog('Delete all')!)
      expect(api.clearAll).toHaveBeenCalledTimes(2)
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(0))
    })

    it('Logging turned on in this run changes nothing until a restart: the index is still closed, so Reclaim space stays out and Keep for stays off', async () => {
      store.settings = { ...BOTH, loggingEnabled: true }
      await render()
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(1_300_000))
      expect(byId('settings-logs-reclaim')).toBeNull()
      expect((byId('settings-logs-keep') as HTMLSelectElement).disabled).toBe(true)
    })

    // A run that started dark answers through the closed route whatever the switch says (main keeps the route for the whole run), so the
    // group that was drawn with Logging off and has Logging turned on under it has nothing to read again and nothing to draw as an error.
    it('Logging turned on while the group is open, in a run that started dark: Size stays, Delete all still works, and nothing turns red or says Unavailable', async () => {
      await render()
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(1_300_000))
      store.settings = { ...BOTH, loggingEnabled: true }
      await render()
      expect(switchOf('logging').getAttribute('aria-checked')).toBe('true')
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(1_300_000))
      expect(byId('settings-logs-size').getAttribute('data-tone')).toBeNull()
      expect((byId('settings-logs-size') as HTMLElement).style.color).toBe('')
      expect(section().textContent).not.toContain('Unavailable')
      expect(byId('settings-logs-reclaim')).toBeNull()
      expect((byId('settings-logs-delete-all') as HTMLButtonElement).disabled).toBe(false)
      await press(byId('settings-logs-delete-all'))
      expect(deleteDialog()!.textContent).toContain('All conversations')
      api.storage.mockResolvedValue({ ...CLOSED, bytes: 0 })
      await press(inDialog('Delete all')!)
      expect(api.clearAll).toHaveBeenCalledTimes(1)
      expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(0))
      expect(byId('settings-logs-size').getAttribute('data-tone')).toBeNull()
    })

    it('a Size that cannot be read is still a failure with Logging off: red Unavailable, and Delete all is off (nothing says it is fine)', async () => {
      api.storage.mockRejectedValue(new Error('refused'))
      await render()
      expect(byId('settings-logs-size').textContent).toBe('Unavailable')
      expect(byId('settings-logs-size').getAttribute('data-tone')).toBe('bad')
      expect((byId('settings-logs-delete-all') as HTMLButtonElement).disabled).toBe(true)
    })
  })

  it('with a log service running (no closed answer) Reclaim space is drawn, as it was', async () => {
    await render()
    expect(byId('settings-logs-reclaim')).not.toBeNull()
  })

  // ---- the Keep for dialog is modal: a keyboard and a screen reader are put inside it and put back ----
  it('the Keep for dialog takes focus on Cancel (never on the red Delete), keeps Tab inside it, and gives focus back to Keep for when it closes', async () => {
    await render()
    const select = byId('settings-logs-keep') as HTMLSelectElement
    select.focus()
    await choose('90')
    expect(document.activeElement).toBe(dialogButton('Cancel'))
    const del = dialogButton('Delete')!
    del.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    await act(async () => { del.dispatchEvent(tab) })
    expect(tab.defaultPrevented).toBe(true)
    expect(dialog()!.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).not.toBe(del)
    await press(dialogButton('Cancel')!)
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(select)
  })

  it('Escape gives focus back to Keep for as well', async () => {
    await render()
    const select = byId('settings-logs-keep') as HTMLSelectElement
    select.focus()
    await choose('30')
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(select)
  })

  it('while Export first runs, Cancel, the close glyph and Escape are off: the result of the export is not lost, and the dialog stays', async () => {
    let done: (v: unknown) => void = () => {}
    api.exportConversation.mockReturnValue(new Promise((r) => { done = r }))
    await render()
    await choose('90')
    await press(dialogButton('Export first')!)
    expect((dialogButton('Cancel') as HTMLButtonElement).disabled).toBe(true)
    expect(dialog()!.querySelector('[aria-label="Close"]')).toBeNull()
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(dialog()).not.toBeNull()
    await act(async () => { done({ written: 3 }); await Promise.resolve() })
    await flush()
    expect((dialogButton('Cancel') as HTMLButtonElement).disabled).toBe(false)
    expect(dialog()!.querySelector('[aria-label="Close"]')).not.toBeNull()
  })

  it('what Export first did is said in the danger colour when it did not do it all, and in the plain one when it did', async () => {
    api.exportConversation.mockResolvedValue({ written: 3, failed: 2 })
    await render()
    await choose('90')
    await press(dialogButton('Export first')!)
    const word = () => dialog()!.querySelector('[data-testid="settings-logs-keep-word"]') as HTMLElement
    expect(word().textContent).toBe('3 saved, 2 not exported')
    expect(word().getAttribute('data-tone')).toBe('bad')
    api.exportConversation.mockRejectedValue(new Error('x'))
    await press(dialogButton('Export first')!)
    expect(word().textContent, 'all of them').toMatch(/^\d[\d,]* not exported$/)
    expect(word().getAttribute('data-tone')).toBe('bad')
    api.exportConversation.mockResolvedValue({ written: 412, failed: 0 })
    await press(dialogButton('Export first')!)
    expect(word().textContent).toBe('412 saved')
    expect(word().getAttribute('data-tone')).toBeNull()
  })

  it('Delete cannot be pressed while the export runs, and reads Delete anyway after one that did not export them all', async () => {
    const del = () => dialog()!.querySelector('[data-testid="settings-logs-keep-delete"]') as HTMLButtonElement
    let done: (v: unknown) => void = () => {}
    api.exportConversation.mockReturnValueOnce(new Promise((r) => { done = r }))
    await render()
    await choose('90')
    expect(del().textContent).toBe('Delete')
    await press(dialogButton('Export first')!)
    expect(del().disabled).toBe(true)
    await press(del())
    expect(store.saved).toEqual([])
    await act(async () => { done({ written: 3, failed: 2 }); await Promise.resolve() })
    await flush()
    expect([del().disabled, del().textContent]).toEqual([false, 'Delete anyway'])
    // One that was not made at all, then one cancelled (nothing changed since), then one that did it all.
    api.exportConversation.mockRejectedValueOnce(new Error('x'))
    await press(dialogButton('Export first')!)
    expect(del().textContent).toBe('Delete anyway')
    api.exportConversation.mockResolvedValueOnce({ cancelled: true })
    await press(dialogButton('Export first')!)
    expect(del().textContent, 'cancelled: what is said of the last one stands').toBe('Delete anyway')
    expect(dialog()!.querySelector('[data-testid="settings-logs-keep-word"]')!.textContent).toMatch(/not exported$/)
    api.exportConversation.mockResolvedValueOnce({ written: 5 })
    await press(dialogButton('Export first')!)
    expect(del().textContent).toBe('Delete')
    // Pressed after a failure it deletes as before: the setting is saved.
    api.exportConversation.mockResolvedValueOnce({ written: 3, failed: 2 })
    await press(dialogButton('Export first')!)
    await press(del())
    expect(store.saved).toEqual([{ loggingKeepDays: 90 }])
  })

  // ---- the closed select: an arrow must not commit ----
  // On Windows each arrow on a closed select changes it and fires change at once, so going from Forever to 30 days asked about 1 year
  // first (and Cancel put it back to Forever, so 30 days was never reachable by the arrow keys). The arrow opens the list instead; the
  // list moves without a change until a choice is made.
  it('an arrow on the closed Keep for opens its list and changes nothing; Alt+Arrow and other keys are left to the browser', async () => {
    await render()
    const select = byId('settings-logs-keep') as HTMLSelectElement
    const showPicker = vi.fn()
    ;(select as unknown as { showPicker: () => void }).showPicker = showPicker
    const key = (init: KeyboardEventInit) => { const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }); act(() => { select.dispatchEvent(e) }); return e }
    const down = key({ key: 'ArrowDown' })
    expect(down.defaultPrevented).toBe(true)
    expect(showPicker).toHaveBeenCalledTimes(1)
    expect(key({ key: 'ArrowUp' }).defaultPrevented).toBe(true)
    expect(showPicker).toHaveBeenCalledTimes(2)
    expect(key({ key: 'ArrowDown', altKey: true }).defaultPrevented).toBe(false)
    expect(key({ key: 'Enter' }).defaultPrevented).toBe(false)
    expect(showPicker).toHaveBeenCalledTimes(2)
    expect(store.saved).toEqual([])
    expect(dialog()).toBeNull()
  })

  it('where the list cannot be opened by script an arrow is left alone, and one that throws is too', async () => {
    await render()
    const select = byId('settings-logs-keep') as HTMLSelectElement
    const arrow = () => { const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }); act(() => { select.dispatchEvent(e) }); return e }
    expect(arrow().defaultPrevented).toBe(false)
    ;(select as unknown as { showPicker: () => void }).showPicker = () => { throw new Error('not allowed') }
    expect(arrow().defaultPrevented).toBe(false)
  })

  const securityCard = () => ([...container.querySelectorAll('.settings-card')] as HTMLElement[]).find((c) => c.firstElementChild?.textContent === 'Security')!

  it('control: Security keeps its other setting and the group after it, Session Watchdog, is still there', async () => {
    await render()
    expect(securityCard()).toBeTruthy()
    expect(securityCard().textContent).toContain('dynamic workflows')
    expect(container.textContent).toContain('Session Watchdog')
  })

  it('Security no longer holds the Logging switch or Clear index; nothing on the page says Clear index', async () => {
    await render()
    const security = securityCard()
    expect(security.textContent).not.toMatch(/Index conversation logs|Clear index/)
    expect(container.textContent).not.toContain('Clear index')
    expect(container.textContent).not.toContain('Index conversation logs')
  })
})

describe('Settings: a link to the Logs group', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    store.saved = []
    store.settings = {}
    scrolled.mockClear()
    api.storage.mockReset().mockResolvedValue(STORAGE)
    api.onNewMessages.mockReset().mockReturnValue(() => {})
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  const render = async (props: PageProps) => {
    await act(async () => { root.render(React.createElement(SettingsPage as React.ComponentType<PageProps>, props)) })
    await act(async () => { await Promise.resolve() })
  }
  const logs = () => container.querySelector('[data-testid="settings-logs"]')
  const rail = (name: string) => ([...container.querySelectorAll('nav button')] as HTMLElement[]).find((b) => b.textContent?.trim() === name)!

  it('a link that names the section opens General and scrolls the group into view, once for each ask', async () => {
    await render({ initialTab: 'general', initialSection: 'logs', tabRequest: 1 })
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(scrolled.mock.calls[0][0]).toBe(logs())
    await render({ initialTab: 'general', initialSection: 'logs', tabRequest: 1 })
    expect(scrolled).toHaveBeenCalledTimes(1)
    await render({ initialTab: 'general', initialSection: 'logs', tabRequest: 2 })
    expect(scrolled).toHaveBeenCalledTimes(2)
  })

  it('the link puts focus on the group\'s first control as well, so a keyboard or screen-reader user lands in it', async () => {
    await render({ initialTab: 'general', initialSection: 'logs', tabRequest: 1 })
    expect(document.activeElement).toBe(logs()!.querySelector('[data-testid="settings-logs-switch-logging"]'))
  })

  it('from another tab it opens General first, then scrolls to the group', async () => {
    await render({ initialTab: 'accounts', tabRequest: 1 })
    expect(logs()).toBeNull()
    await render({ initialTab: 'general', initialSection: 'logs', tabRequest: 2 })
    expect(logs()).not.toBeNull()
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(scrolled.mock.calls[0][0]).toBe(logs())
  })

  it('General asked for with no section scrolls nothing; leaving General and coming back does not scroll again', async () => {
    await render({ initialTab: 'general', tabRequest: 1 })
    expect(scrolled).not.toHaveBeenCalled()
    await render({ initialTab: 'general', initialSection: 'logs', tabRequest: 2 })
    expect(scrolled).toHaveBeenCalledTimes(1)
    await act(async () => { rail('Accounts').click() })
    await act(async () => { rail('General').click() })
    expect(logs()).not.toBeNull()
    expect(scrolled).toHaveBeenCalledTimes(1)
  })

  it('the app:openSettings listener hands the section on: logs opens General with it; a tab alone sends the tab alone; a section it does not know is ignored', () => {
    const opened: unknown[][] = []
    let shown = 0
    const listener = openSettingsHandler({ openTab: (...a: unknown[]) => { opened.push(a) }, showSettings: () => { shown++ } } as any)
    for (const detail of [{ section: 'logs' }, { tab: 'general', section: 'logs' }, { tab: 'github' }, { section: 'nope' }, { tab: 'accounts', section: 'nope' }]) {
      listener(new CustomEvent('app:openSettings', { detail }))
    }
    expect(opened).toEqual([['general', 'logs'], ['general', 'logs'], ['github'], ['accounts']])
    expect(shown).toBe(5)
  })

  it('App takes the section with the tab, and the page host hands it to Settings', () => {
    const flat = (s: string) => s.replace(/\s+/g, ' ')
    expect(flat(appSource)).toMatch(/const askSettingsTab = useCallback\(\(tab: SettingsTab, section\?: SettingsSection\) => \{/)
    expect(flat(appSource)).toMatch(/setPendingSettingsTab\(\{ tab, \.\.\.\(section \? \{ section \} : \{\}\), n: \+\+settingsAsks\.current \}\)/)
    expect(flat(pageHostSource)).toMatch(/<SettingsPage initialTab=\{settingsTab\?\.tab\} initialSection=\{settingsTab\?\.section\} tabRequest=\{settingsTab\?\.n\}/)
  })
})

// WAIT42 PR 4 (#823): the Size line says when Transcripts does not answer, with Restart, where it said Unavailable.
import { useTitleStatusStore } from '../../../src/renderer/stores/titleStatusStore'
import { createInitialHealth } from '../../../src/shared/service-health'
import type { ServiceHealth } from '../../../src/shared/service-health'

describe('Settings, General, Transcripts: not answering (WAIT42 PR 4)', () => {
  let container: HTMLDivElement
  let root: Root
  const restart = vi.fn().mockResolvedValue({ ok: true })
  beforeEach(() => {
    store.saved = []
    store.settings = { ...BOTH }
    api.storage.mockReset().mockRejectedValue(new Error('transcripts worker is not answering'))
    api.onNewMessages.mockReset().mockImplementation(() => api.off)
    restart.mockClear()
    ;(window as any).electronAPI.serviceHealth = { restart }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    useTitleStatusStore.setState({ snap: null })
    act(() => { root.unmount() })
    container.remove()
  })
  const flush = async () => { await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }) }
  const say = async (state: ServiceHealth['state']) => {
    await act(async () => { useTitleStatusStore.setState({ snap: { capturedAt: 1, services: [{ ...createInitialHealth('logging', 'Transcripts', 'utility-process'), state, pid: 4242, ...(state === 'not-answering' ? { silentSince: 1_000 } : {}) }], log: [] } }) })
    await flush()
  }
  const byId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement
  const render = async () => {
    await act(async () => { root.render(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'general' })) })
    await flush()
  }

  it('the Size line says Not answering where it said Unavailable, with Restart beside it, and what needs the index is off', async () => {
    await render()
    expect(byId('settings-logs-size').textContent).toBe('Unavailable')
    await say('not-answering')
    expect(byId('settings-logs-size').textContent).toBe('Not answering')
    const button = byId('settings-logs-restart') as HTMLButtonElement
    expect(button.textContent).toBe('Restart')
    await act(async () => { button.click() })
    expect(restart).toHaveBeenCalledWith('logging')
    expect((byId('settings-logs-reclaim') as HTMLButtonElement).disabled).toBe(true)
    expect((byId('settings-logs-delete-all') as HTMLButtonElement).disabled).toBe(true)
  })

  it('while it restarts the Size line says Restarting, with no Restart', async () => {
    await render()
    await say('restarting')
    expect(byId('settings-logs-size').textContent).toBe('Restarting')
    // the part's own line, drawn at once (the state is known), under the word the row already has
    expect(byId('settings-logs-size').querySelector('[data-testid="settings-logs-restarting-wait"]')).not.toBeNull()
    expect(byId('settings-logs-restart')).toBeNull()
  })

  it('when it listens again the Size is read again, and the line says the size', async () => {
    await render()
    await say('not-answering')
    api.storage.mockReset().mockResolvedValue(STORAGE)
    await say('restarting')
    await say('listening')
    await flush()
    expect(api.storage).toHaveBeenCalled()
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(3_500_000))
    expect(byId('settings-logs-restart')).toBeNull()
  })

  it('a service that listens leaves the line as it was, and it has no Restart', async () => {
    api.storage.mockReset().mockResolvedValue(STORAGE)
    await render()
    await say('listening')
    expect(byId('settings-logs-size').textContent).toBe(formatPictureBytes(3_500_000))
    expect(byId('settings-logs-restart')).toBeNull()
  })
})
