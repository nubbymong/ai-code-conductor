// @vitest-environment jsdom
// tests/unit/renderer/logs/conversation-actions.test.tsx
//
// What the head of the open conversation does on the reader's press (LOGS40 PR 3): Resume (or Start from this), Export,
// and the More menu's Rename, Open project folder and Open in Tokenomics. Every action names the conversation by its id
// and nothing else; the folder, the file and the config are main's (the index), so a press hands over an id and a format.
// The channels are answered by the test. Nothing here reads a real transcript or a real folder.
//
// What these hold: nothing starts without a press (the head's one read is the resume target, without its text), the uuid
// to resume is the target's (the newest file), never one the page made up, and a launch that cannot happen says so.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const launch = vi.fn()
vi.mock('../../../../src/renderer/hooks/useLaunchConfig', async () => {
  const actual = await vi.importActual<typeof import('../../../../src/renderer/hooks/useLaunchConfig')>('../../../../src/renderer/hooks/useLaunchConfig')
  return { ...actual, useLaunchConfig: () => launch }
})
vi.mock('../../../../src/renderer/stores/settingsStore', async () => {
  const react = await import('react')
  const cache = { settings: { logsView: undefined, accountAliases: {}, theme: 'dark' }, updateSettings: vi.fn() }
  const subscribe = () => () => {}
  return { useSettingsStore: Object.assign((sel: any) => react.useSyncExternalStore(subscribe, () => sel(cache)), { getState: () => cache }) }
})
vi.mock('../../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))

import OpenConversation from '../../../../src/renderer/components/logs/OpenConversation'
import { useConfigStore } from '../../../../src/renderer/stores/configStore'
import { useTokenomicsStore } from '../../../../src/renderer/stores/tokenomicsStore'
import { PROVIDER_IDS } from '../../../../src/shared/providers'

const UUID_NEW = '22222222-2222-4222-8222-222222222222'
const UUID_OLD = '11111111-1111-4111-8111-111111111111'

const msg = (idx: number) => ({
  runId: 1, idx, ts: 1_700_000_000_000 + idx * 1000, role: idx % 2 === 0 ? 'user' : 'assistant', kind: 'message',
  content: `line ${idx}`, toolName: null, toolMeta: null,
})
const ROWS = Array.from({ length: 20 }, (_, i) => msg(i))
const DETAIL = {
  facts: {
    conversationId: 5, provider: 'claude', projectCwd: '/work/alpha', machineId: null, sessionId: 's5', live: false,
    firstTs: 1_700_000_000_000, lastTs: 1_700_000_400_000, nPrompt: 10, nReply: 10, nTool: 0, nFile: 0, activeMs: 60_000, runs: 1,
    // sorted by key, as the worker gives them: the first is NOT the newest file
    accounts: [], fileKeys: [UUID_OLD, UUID_NEW],
  },
  tools: [],
  files: [],
}
const TARGET = { uuid: UUID_NEW, cwd: '/work/alpha', configId: 'cfg-a', provider: 'claude', machineId: null, fileThere: true }
const CONFIGS = [
  { id: 'cfg-b', label: 'Beta', workingDirectory: '/work/beta', color: '#fff', sessionType: 'local', provider: 'claude' },
  { id: 'cfg-a', label: 'Alpha', workingDirectory: '/work/alpha', color: '#fff', sessionType: 'local', provider: 'claude' },
]

let resumeTarget: ReturnType<typeof vi.fn>
let exportConversation: ReturnType<typeof vi.fn>
let renameConversation: ReturnType<typeof vi.fn>
let openProjectFolder: ReturnType<typeof vi.fn>
let readMessages: ReturnType<typeof vi.fn>
let conversation: ReturnType<typeof vi.fn>
let selectSession: ReturnType<typeof vi.fn>
const navigate = vi.fn()
const openTokenomics = vi.fn()
const renamed = vi.fn()
const roots: Array<() => void> = []

beforeEach(() => {
  resumeTarget = vi.fn(async () => TARGET)
  exportConversation = vi.fn(async () => ({ written: 1 }))
  renameConversation = vi.fn(async (a: { name: string }) => ({ title: a.name === '' ? 'Derived title' : a.name }))
  openProjectFolder = vi.fn(async () => ({ opened: true }))
  readMessages = vi.fn(async () => ROWS)
  conversation = vi.fn(async () => DETAIL)
  selectSession = vi.fn(async () => {})
  launch.mockReset().mockReturnValue('new-session')
  navigate.mockReset()
  openTokenomics.mockReset()
  renamed.mockReset()
  useConfigStore.setState({ configs: CONFIGS as any })
  useTokenomicsStore.setState({ selectSession } as any)
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  ;(HTMLElement.prototype as any).scrollIntoView = (HTMLElement.prototype as any).scrollIntoView ?? function () {}
  ;(globalThis as any).window.electronAPI = {
    logs2: {
      readMessages, conversation, outline: vi.fn(async () => ({ prompts: [], resumes: [] })), onNewMessages: () => () => {}, setFollow: vi.fn(),
      resumeTarget, exportConversation, renameConversation, openProjectFolder,
    },
    tokenomics: { sessionDetail: vi.fn().mockResolvedValue(null) },
  }
})
afterEach(() => { while (roots.length) roots.pop()!(); vi.useRealTimers() })

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Props = Partial<React.ComponentProps<typeof OpenConversation>>
const propsOf = (over: Props = {}): React.ComponentProps<typeof OpenConversation> => ({
  conversationId: 5, title: 'A conversation', live: false, changed: 0, hits: [], jumpRequest: null, accountName: () => null, onDelete: () => {},
  onNavigateToSessions: navigate, onOpenTokenomics: openTokenomics, onRenamed: renamed, ...over,
})
let again: (next: Props) => Promise<void> = async () => {}
async function mount(over: Props = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(<OpenConversation {...propsOf(over)} />) })
  await act(async () => { await wait(40) })
  roots.push(() => { act(() => root.unmount()); container.remove() })
  again = async (next) => { await act(async () => { root.render(<OpenConversation {...propsOf(next)} />) }); await act(async () => { await wait(30) }) }
  return container
}
const byId = (c: ParentNode, id: string) => c.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const click = async (el: Element, ms = 30) => { await act(async () => { (el as HTMLElement).click(); await wait(ms) }) }
const menuItems = () => (Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLElement[])
const menuItem = (text: string) => menuItems().find((b) => b.textContent?.trim() === text)
const openMenu = async (c: ParentNode, id: string) => { await click(byId(c, id)!) }
const resume = (c: ParentNode) => byId(c, 'logs-resume') as HTMLButtonElement
const status = (c: ParentNode) => byId(c, 'logs-flash')

describe('the head: Resume, Export and More', () => {
  it('left to right: the title, the View switch, Resume, Export, More', async () => {
    const c = await mount()
    const head = c.querySelector('header')!
    const order = ['logs-conversation-title', 'logs-view', 'logs-resume', 'logs-export', 'logs-conversation-more']
    const at = (id: string) => (id === 'logs-conversation-title' ? head.querySelector('h2')! : byId(head, id)!)
    for (let i = 1; i < order.length; i++) {
      expect(at(order[i - 1]).compareDocumentPosition(at(order[i])) & Node.DOCUMENT_POSITION_FOLLOWING, `${order[i - 1]} before ${order[i]}`).toBeTruthy()
    }
    expect(resume(c).textContent).toBe('Resume')
    expect(resume(c).className).toContain('lg-go')
    const exp = byId(c, 'logs-export')!
    expect(exp.className).toContain('lg-lb')
    expect(exp.getAttribute('aria-haspopup')).toBe('menu')
    expect(exp.textContent).toBe('Export')
  })

  it('the head reads the resume target once, without its text, after the first page; nothing else is asked until a press', async () => {
    let land: (rows: unknown[]) => void = () => {}
    readMessages.mockImplementation(() => new Promise((r) => { land = r }))
    const c = await mount()
    expect(resumeTarget).not.toHaveBeenCalled()
    await act(async () => { land(ROWS); await wait(40) })
    expect(resumeTarget).toHaveBeenCalledTimes(1)
    expect(resumeTarget).toHaveBeenCalledWith({ conversationId: 5 })
    expect(exportConversation).not.toHaveBeenCalled()
    expect(renameConversation).not.toHaveBeenCalled()
    expect(openProjectFolder).not.toHaveBeenCalled()
    expect(launch).not.toHaveBeenCalled()
    expect(resume(c).disabled).toBe(false)
  })

  it('a conversation that moved on is read again for its target; a title that changed, or nothing, is not a reason', async () => {
    await mount()
    expect(resumeTarget).toHaveBeenCalledTimes(1)
    await again({ title: 'renamed' })
    expect(resumeTarget).toHaveBeenCalledTimes(1)
    await again({ title: 'renamed', changed: 1 })
    expect(resumeTarget).toHaveBeenCalledTimes(2)
  })
})

describe('Resume', () => {
  it('opens a tab on the config the conversation last ran on, on the newest file\'s id and the project folder, then shows the sessions', async () => {
    const c = await mount()
    await click(resume(c))
    // asked again at the press, with the text (the answer is read fresh: the file may have gone since the head was read)
    expect(resumeTarget).toHaveBeenLastCalledWith({ conversationId: 5, text: true })
    expect(launch).toHaveBeenCalledTimes(1)
    const [config, opening] = launch.mock.calls[0]
    expect(config.id).toBe('cfg-a')
    expect(opening).toEqual({ resume: { uuid: UUID_NEW, cwd: '/work/alpha' } })
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('the id to resume is the target\'s (the newest file), never one of the facts\' keys, which are sorted by key', async () => {
    const c = await mount()
    await click(resume(c))
    expect(launch.mock.calls[0][1].resume.uuid).toBe(UUID_NEW)
    expect(launch.mock.calls[0][1].resume.uuid).not.toBe(DETAIL.facts.fileKeys[0])
  })

  it('off with the title No config when the config is gone: a press starts nothing', async () => {
    useConfigStore.setState({ configs: [CONFIGS[0]] as any })
    const c = await mount()
    expect(resume(c).disabled).toBe(true)
    expect(resume(c).title).toBe('No config')
    expect(resume(c).textContent).toBe('Resume')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('a config of another harness than the conversation is not its config: No config', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, provider: 'other-harness' })
    const c = await mount()
    expect(resume(c).disabled).toBe(true)
    expect(resume(c).title).toBe('No config')
  })

  it('a conversation with no config on record is No config too', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, configId: null })
    const c = await mount()
    expect(resume(c).disabled).toBe(true)
    expect(resume(c).title).toBe('No config')
  })

  it('off on a conversation that ran on another machine, with its own title', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, machineId: 'pi', fileThere: false })
    const c = await mount()
    expect(resume(c).disabled).toBe(true)
    expect(resume(c).title).toBe('Other machine')
    expect(resume(c).textContent).toBe('Resume')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
  })

  it('off until the target is read, and when it could not be', async () => {
    resumeTarget.mockImplementation(() => new Promise(() => {}))
    const c = await mount()
    expect(resume(c).disabled).toBe(true)
    expect(resume(c).title).toBe('')
    resumeTarget.mockReset().mockRejectedValue(new Error('busy'))
    const d = await mount()
    expect(resume(d).disabled).toBe(true)
  })

  it('the newest file gone: the button reads Start from this, and the press opens a new tab on the config with the opening text, no resume', async () => {
    resumeTarget.mockImplementation(async (a: { text?: boolean }) => ({ ...TARGET, fileThere: false, ...(a.text ? { startText: 'Continuing an earlier conversation.' } : {}) }))
    const c = await mount()
    expect(resume(c).textContent).toBe('Start from this')
    expect(resume(c).disabled).toBe(false)
    expect(resumeTarget).toHaveBeenLastCalledWith({ conversationId: 5 })
    await click(resume(c))
    expect(resumeTarget).toHaveBeenLastCalledWith({ conversationId: 5, text: true })
    expect(launch.mock.calls[0][0].id).toBe('cfg-a')
    expect(launch.mock.calls[0][1]).toEqual({ startFrom: 'Continuing an earlier conversation.' })
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('a file that went between the head\'s read and the press starts from this, not a resume of nothing', async () => {
    resumeTarget.mockImplementation(async (a: { text?: boolean }) => (a.text ? { ...TARGET, fileThere: false, startText: 'the words' } : TARGET))
    const c = await mount()
    expect(resume(c).textContent).toBe('Resume')
    await click(resume(c))
    expect(launch.mock.calls[0][1]).toEqual({ startFrom: 'the words' })
  })

  it('nothing to say it with: a new tab on the config, opened plain', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, fileThere: false })
    const c = await mount()
    await click(resume(c))
    expect(launch).toHaveBeenCalledTimes(1)
    expect(launch.mock.calls[0][1]).toBeUndefined()
  })

  it('a launch that came back empty (the config runs one at a time and is running) says so and does not leave the page', async () => {
    launch.mockReturnValue('')
    const c = await mount()
    await click(resume(c))
    expect(navigate).not.toHaveBeenCalled()
    expect(status(c)?.textContent).toBe('Already running')
  })

  it('two presses in a row start one tab', async () => {
    let answer: (t: unknown) => void = () => {}
    const c = await mount()
    resumeTarget.mockImplementation(() => new Promise((r) => { answer = r }))
    await act(async () => { resume(c).click(); resume(c).click(); await wait(10) })
    await act(async () => { answer(TARGET); await wait(30) })
    expect(launch).toHaveBeenCalledTimes(1)
  })
})

describe('Export', () => {
  const names = () => exportConversation.mock.calls[0][0].names
  it('a menu of Markdown, JSON and Copy text', async () => {
    const c = await mount()
    await openMenu(c, 'logs-export')
    expect(menuItems().map((b) => b.textContent?.trim())).toEqual(['Markdown', 'JSON', 'Copy text'])
  })

  it.each([['Markdown', 'markdown'], ['JSON', 'json'], ['Copy text', 'text']])('%s asks main for the conversation by its id, in the format, with the harnesses\' names, and nothing else', async (label, format) => {
    const c = await mount()
    await openMenu(c, 'logs-export')
    await click(menuItem(label)!)
    expect(exportConversation).toHaveBeenCalledTimes(1)
    const arg = exportConversation.mock.calls[0][0]
    expect(Object.keys(arg).sort()).toEqual(['conversationId', 'format', 'names'])
    expect(arg.conversationId).toBe(5)
    expect(arg.format).toBe(format)
    expect(Object.keys(names()).sort()).toEqual([...PROVIDER_IDS].sort())
    expect(names().claude).toBe('Claude')
  })

  it('says what it did in a word, then goes quiet: Saved, Copied, nothing for a cancelled dialog, Failed', async () => {
    const c = await mount()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); await vi.advanceTimersByTimeAsync(5) }) }
    const run = async (label: string) => { await press(byId(c, 'logs-export')!); await press(menuItem(label)!) }
    exportConversation.mockResolvedValueOnce({ written: 1 })
    await run('Markdown')
    expect(status(c)?.textContent).toBe('Saved')
    exportConversation.mockResolvedValueOnce({ copied: true })
    await run('Copy text')
    expect(status(c)?.textContent).toBe('Copied')
    exportConversation.mockResolvedValueOnce({ cancelled: true })
    await run('JSON')
    expect(status(c)?.textContent ?? '').toBe('')
    exportConversation.mockRejectedValueOnce(new Error('disk'))
    await run('JSON')
    expect(status(c)?.textContent).toBe('Failed')
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(status(c)?.textContent ?? '').toBe('')
  })
})

describe('More: Rename, Open project folder, Open in Tokenomics, Delete', () => {
  it('in that order, a rule before Delete', async () => {
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    const menu = byId(document.body, 'logs-conversation-menu')!
    const rows = Array.from(menu.querySelectorAll('[role="menuitem"], [role="separator"]')).map((e) => (e.getAttribute('role') === 'separator' ? '---' : e.textContent?.trim()))
    expect(rows).toEqual(['Rename…', 'Open project folder', 'Open in Tokenomics', '---', 'Delete'])
  })

  it('Open project folder names the conversation by its id and nothing else', async () => {
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open project folder')!)
    expect(openProjectFolder).toHaveBeenCalledTimes(1)
    expect(openProjectFolder).toHaveBeenCalledWith({ conversationId: 5 })
  })

  it('a folder that is gone says Gone', async () => {
    openProjectFolder.mockResolvedValue({ missing: true })
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open project folder')!)
    expect(status(c)?.textContent).toBe('Gone')
  })

  it('Open in Tokenomics selects the newest file\'s session, then shows Tokenomics', async () => {
    const order: string[] = []
    selectSession.mockImplementation(async () => { order.push('select') })
    openTokenomics.mockImplementation(() => { order.push('show') })
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open in Tokenomics')!)
    expect(selectSession).toHaveBeenCalledWith(UUID_NEW)
    expect(order).toEqual(['select', 'show'])
  })

  it('Open in Tokenomics with no file on record shows nothing and says Gone', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, uuid: null, fileThere: false })
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open in Tokenomics')!)
    expect(selectSession).not.toHaveBeenCalled()
    expect(openTokenomics).not.toHaveBeenCalled()
    expect(status(c)?.textContent).toBe('Gone')
  })
})

describe('Rename: an inline field on the title', () => {
  const field = (c: ParentNode) => c.querySelector('h2 input') as HTMLInputElement | null
  const startRename = async (c: ParentNode) => { await openMenu(c, 'logs-conversation-more'); await click(menuItem('Rename…')!) }
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await wait(5)
    })
  }
  const key = async (input: HTMLInputElement, k: string) => { await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await wait(20) }) }

  it('the title becomes a field holding the title, with the focus and its text selected', async () => {
    const c = await mount()
    await startRename(c)
    const input = field(c)!
    expect(input).toBeTruthy()
    expect(input.value).toBe('A conversation')
    expect(document.activeElement).toBe(input)
    expect(input.getAttribute('aria-label')).toBe('Name')
  })

  it('Enter sets the name: asked by id and name, and the page is told the title main answered', async () => {
    const c = await mount()
    await startRename(c)
    await type(field(c)!, '  Login form  ')
    await key(field(c)!, 'Enter')
    expect(renameConversation).toHaveBeenCalledWith({ conversationId: 5, name: '  Login form  ' })
    expect(renamed).toHaveBeenCalledWith('  Login form  ')
    expect(field(c)).toBeNull()
  })

  it('an empty field clears the name: main answers the title it falls back to', async () => {
    const c = await mount()
    await startRename(c)
    await type(field(c)!, '')
    await key(field(c)!, 'Enter')
    expect(renameConversation).toHaveBeenCalledWith({ conversationId: 5, name: '' })
    expect(renamed).toHaveBeenCalledWith('Derived title')
  })

  it('a title left as it was asks nothing (it would turn the fallback into a name); Escape asks nothing', async () => {
    const c = await mount()
    await startRename(c)
    await key(field(c)!, 'Enter')
    expect(renameConversation).not.toHaveBeenCalled()
    await startRename(c)
    await type(field(c)!, 'Something else')
    await key(field(c)!, 'Escape')
    expect(renameConversation).not.toHaveBeenCalled()
    expect(field(c)).toBeNull()
  })

  it('the last name wins: an answer to an earlier one that comes late changes nothing', async () => {
    const answers: Array<(v: unknown) => void> = []
    renameConversation.mockImplementation(() => new Promise((r) => { answers.push(r) }))
    const c = await mount()
    await startRename(c)
    await type(field(c)!, 'First')
    await key(field(c)!, 'Enter')
    await startRename(c)
    await type(field(c)!, 'Second')
    await key(field(c)!, 'Enter')
    expect(answers).toHaveLength(2)
    await act(async () => { answers[1]({ title: 'Second' }); await wait(10) })
    await act(async () => { answers[0]({ title: 'First' }); await wait(10) })
    expect(renamed.mock.calls.map((a) => a[0])).toEqual(['Second'])
  })

  it('a conversation main does not know (no answer) leaves the title as it was', async () => {
    renameConversation.mockResolvedValue(null)
    const c = await mount()
    await startRename(c)
    await type(field(c)!, 'Anything')
    await key(field(c)!, 'Enter')
    expect(renamed).not.toHaveBeenCalled()
  })
})
