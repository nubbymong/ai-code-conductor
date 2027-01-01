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
import * as fs from 'fs'
import * as path from 'path'
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act, Activity } from 'react'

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
import { composeRendererProviders } from '../../../../src/renderer/providers'
import { useConfigStore } from '../../../../src/renderer/stores/configStore'
import { useTokenomicsStore } from '../../../../src/renderer/stores/tokenomicsStore'
import { useSessionStore } from '../../../../src/renderer/stores/sessionStore'
import { PROVIDER_IDS } from '../../../../src/shared/providers'
import { useSettingsStore } from '../../../../src/renderer/stores/settingsStore'
import { CLAUDE_OFF_LAUNCH_REASON, CLAUDE_OFF_WORDS } from '../../../../src/renderer/lib/claudeOff'
import '../../../helpers/window-providers'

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
  useSessionStore.setState({ sessions: [] })
  useTokenomicsStore.setState({ pendingSession: null })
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
/** The reason a refused menu item gives: the line its aria-describedby names. */
const whyOf = (item: HTMLElement): string => document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent ?? ''
const openMenu = async (c: ParentNode, id: string) => { await click(byId(c, id)!) }
const resume = (c: ParentNode) => byId(c, 'logs-resume') as HTMLButtonElement
/** Off, either way: a real disabled button (nothing to say yet) or aria-disabled (the reason beside it). */
const isOff = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true'
const why = (c: ParentNode) => byId(c, 'logs-resume-why')?.textContent ?? ''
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
    expect(isOff(resume(c))).toBe(false)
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

  it('off with the title No config when the config is gone: the reason is beside the button, and a press starts nothing', async () => {
    useConfigStore.setState({ configs: [CONFIGS[0]] as any })
    const c = await mount()
    expect(isOff(resume(c))).toBe(true)
    expect(resume(c).title).toBe('No config')
    expect(why(c)).toBe('No config')
    expect(resume(c).getAttribute('aria-describedby')).toBe('logs-resume-why')
    expect(resume(c).textContent).toBe('Resume')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('a reason is a button that stays in the tab order (aria-disabled), not a disabled one that is skipped', async () => {
    useConfigStore.setState({ configs: [CONFIGS[0]] as any })
    const c = await mount()
    expect(resume(c).disabled).toBe(false)
    expect(resume(c).getAttribute('aria-disabled')).toBe('true')
  })

  it('a config of another harness than the conversation is not its config: No config', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, provider: 'other-harness' })
    const c = await mount()
    expect(isOff(resume(c))).toBe(true)
    expect(resume(c).title).toBe('No config')
  })

  it('a conversation with no config on record is No config too', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, configId: null })
    const c = await mount()
    expect(isOff(resume(c))).toBe(true)
    expect(resume(c).title).toBe('No config')
  })

  it('off on a conversation that ran on another machine, with its own title and word', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, machineId: 'pi', fileThere: false })
    const c = await mount()
    expect(isOff(resume(c))).toBe(true)
    expect(resume(c).title).toBe('Other machine')
    expect(why(c)).toBe('Other machine')
    expect(resume(c).textContent).toBe('Resume')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
  })

  it('a live conversation is off with the word Live: a second tab on it would open a blank conversation', async () => {
    const c = await mount({ live: true })
    expect(isOff(resume(c))).toBe(true)
    expect(why(c)).toBe('Live')
    expect(resume(c).title).toBe('Live')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
    expect(resumeTarget).toHaveBeenCalledTimes(1)
  })

  it('a config that runs one at a time and is running is off with Already running before the press, and on again when its tab closes', async () => {
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'cfg-a', kind: undefined, neverStarted: false } as any] })
    const c = await mount()
    expect(isOff(resume(c))).toBe(true)
    expect(why(c)).toBe('Already running')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
    await act(async () => { useSessionStore.setState({ sessions: [] }); await wait(20) })
    expect(isOff(resume(c))).toBe(false)
    expect(why(c)).toBe('')
    // a Multi Spawn config may run again
    useConfigStore.setState({ configs: CONFIGS.map((x) => (x.id === 'cfg-a' ? { ...x, allowMultiSpawn: true } : x)) as any })
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'cfg-a', kind: undefined, neverStarted: false } as any] })
    await act(async () => { await wait(20) })
    expect(isOff(resume(c))).toBe(false)
  })

  it('a harness that is switched off is off, with its tag beside the button and the long reason as its title', async () => {
    const settings = useSettingsStore.getState().settings as Record<string, unknown>
    settings.claudeEnabled = false
    try {
      const c = await mount()
      expect(isOff(resume(c))).toBe(true)
      expect(why(c)).toBe(CLAUDE_OFF_WORDS)
      expect(resume(c).title).toBe(CLAUDE_OFF_LAUNCH_REASON)
      await click(resume(c))
      expect(launch).not.toHaveBeenCalled()
    } finally {
      delete settings.claudeEnabled
    }
  })

  it('off, without a reason, until the target is read; a read that failed leaves it on (the press asks again and says Failed)', async () => {
    resumeTarget.mockImplementation(() => new Promise(() => {}))
    const c = await mount()
    expect(resume(c).disabled).toBe(true)
    expect(resume(c).title).toBe('')
    expect(why(c)).toBe('')
    resumeTarget.mockReset().mockRejectedValue(new Error('busy'))
    const d = await mount()
    expect(isOff(resume(d))).toBe(false)
    await click(resume(d))
    expect(launch).not.toHaveBeenCalled()
    expect(status(d)?.textContent).toBe('Failed')
  })

  it('the file there but no folder on record: off with No folder, not a blank tab', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, cwd: null })
    const c = await mount()
    expect(isOff(resume(c))).toBe(true)
    expect(why(c)).toBe('No folder')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
  })

  it('the file gone on a harness whose launch does not carry the opening text: off with File gone (a blank tab would open)', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, fileThere: false, canStartFrom: false })
    const c = await mount()
    expect(resume(c).textContent).toBe('Resume')
    expect(isOff(resume(c))).toBe(true)
    expect(why(c)).toBe('File gone')
    expect(resume(c).title).toBe('File gone')
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
  })

  it('the button keeps its width whichever words it has (it does not push the switch about when the target is read)', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/renderer/styles.css'), 'utf8')
    const rule = css.split('\n').find((l) => l.startsWith('.lg-go {'))!
    expect(rule).toMatch(/min-width: calc\(15ch/)
  })

  it('the newest file gone: the button reads Start from this, and the press opens a new tab on the config with the opening text, no resume', async () => {
    resumeTarget.mockImplementation(async (a: { text?: boolean }) => ({ ...TARGET, fileThere: false, canStartFrom: true, ...(a.text ? { startText: 'Continuing an earlier conversation.' } : {}) }))
    const c = await mount()
    expect(resume(c).textContent).toBe('Start from this')
    expect(isOff(resume(c))).toBe(false)
    expect(resumeTarget).toHaveBeenLastCalledWith({ conversationId: 5 })
    await click(resume(c))
    expect(resumeTarget).toHaveBeenLastCalledWith({ conversationId: 5, text: true })
    expect(launch.mock.calls[0][0].id).toBe('cfg-a')
    expect(launch.mock.calls[0][1]).toEqual({ startFrom: 'Continuing an earlier conversation.' })
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('a file that went between the head\'s read and the press starts from this, not a resume of nothing', async () => {
    resumeTarget.mockImplementation(async (a: { text?: boolean }) => (a.text ? { ...TARGET, fileThere: false, canStartFrom: true, startText: 'the words' } : TARGET))
    const c = await mount()
    expect(resume(c).textContent).toBe('Resume')
    await click(resume(c))
    expect(launch.mock.calls[0][1]).toEqual({ startFrom: 'the words' })
  })

  it('a file that went and a launch that does not carry the words: nothing opens, and the press says so', async () => {
    resumeTarget.mockImplementation(async (a: { text?: boolean }) => (a.text ? { ...TARGET, fileThere: false, canStartFrom: false } : TARGET))
    const c = await mount()
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
    expect(status(c)?.textContent).toBe('File gone')
  })

  it('nothing to say it with: no tab is opened (an unrelated new conversation under the word Resume), and the press says Gone', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, fileThere: false, canStartFrom: true })
    const c = await mount()
    await click(resume(c))
    expect(launch).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
    expect(status(c)?.textContent).toBe('Gone')
  })

  it('a launch that came back empty (a config that started running since the head was read) says so and does not leave the page', async () => {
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
    // a word that says a press did not do what it said is not let go by the clock: it is red and stays until the next press
    expect(status(c)?.getAttribute('data-tone')).toBe('bad')
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(status(c)?.textContent).toBe('Failed')
    exportConversation.mockResolvedValueOnce({ written: 1 })
    await run('Markdown')
    expect(status(c)?.textContent).toBe('Saved')
    expect(status(c)?.getAttribute('data-tone')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(status(c)?.textContent ?? '').toBe('')
  })

  it('the place for the word is in the page for a screen reader even while it is empty (display: none is not announced when it fills)', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/renderer/styles.css'), 'utf8')
    expect(css).not.toMatch(/\.lg-flash:empty\s*\{[^}]*display:\s*none/)
    expect(css).toMatch(/\.lg-flash\[data-tone="bad"\]\s*\{[^}]*--status-danger/)
  })

  it('a kept word can be dismissed; a word that goes by itself has no button', async () => {
    const c = await mount()
    exportConversation.mockRejectedValueOnce(new Error('disk'))
    await openMenu(c, 'logs-export')
    await click(menuItem('JSON')!)
    expect(status(c)?.textContent).toBe('Failed')
    await click(byId(c, 'logs-flash-dismiss')!)
    expect(status(c)?.textContent ?? '').toBe('')
    expect(byId(c, 'logs-flash-dismiss')).toBeNull()
    await openMenu(c, 'logs-export')
    await click(menuItem('Markdown')!)
    expect(status(c)?.textContent).toBe('Saved')
    expect(byId(c, 'logs-flash-dismiss')).toBeNull()
  })

  it('a word that is going quiet by itself is quiet when the page is hidden and shown again (a stale Copied is not there on return)', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(() => { act(() => root.unmount()); container.remove() })
    const draw = async (shown: boolean) => { await act(async () => { root.render(<Activity mode={shown ? 'visible' : 'hidden'}><OpenConversation {...propsOf()} /></Activity>); await wait(60) }) }
    await draw(true)
    exportConversation.mockResolvedValueOnce({ copied: true })
    await openMenu(container, 'logs-export')
    await click(menuItem('Copy text')!)
    expect(status(container)?.textContent).toBe('Copied')
    await draw(false)
    await draw(true)
    expect(status(container)?.textContent ?? '').toBe('')
  })
})

describe('More: Rename, Open project folder, Open in Tokenomics, Delete', () => {
  /** Tokenomics has a record of the conversation's files (the head reads the cost of each). */
  const tokenomicsKnows = () => {
    ;(window as any).electronAPI.tokenomics.sessionDetail = vi.fn().mockResolvedValue({ sessionId: UUID_NEW, costUsd: 1.5, model: 'm', lastTs: 1 })
  }
  it('in that order, a rule before Delete', async () => {
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    const menu = byId(document.body, 'logs-conversation-menu')!
    const rows = Array.from(menu.querySelectorAll('[role="menuitem"], [role="separator"]')).map((e) => (e.getAttribute('role') === 'separator' ? '---' : e.textContent?.trim()))
    expect(rows).toEqual(['Rename', 'Open project folder', 'Open in Tokenomics', '---', 'Delete'])
  })

  it('Open project folder names the conversation by its id and nothing else', async () => {
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open project folder')!)
    expect(openProjectFolder).toHaveBeenCalledTimes(1)
    expect(openProjectFolder).toHaveBeenCalledWith({ conversationId: 5 })
  })

  it('a conversation of another machine has no folder here: the item is off with why, and a press asks nothing', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, machineId: 'pi', fileThere: false })
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    const item = menuItem('Open project folder')!
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(whyOf(item)).toBe('Other machine')
    await click(item)
    expect(openProjectFolder).not.toHaveBeenCalled()
  })

  it('a conversation with no folder on record is off with No folder', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, cwd: null })
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    expect(menuItem('Open project folder')!.getAttribute('aria-disabled')).toBe('true')
    expect(whyOf(menuItem('Open project folder')!)).toBe('No folder')
  })

  it('main telling it is another machine says so, not Gone', async () => {
    openProjectFolder.mockResolvedValue({ otherMachine: true })
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open project folder')!)
    expect(status(c)?.textContent).toBe('Other machine')
  })

  it('a folder that is gone says Gone', async () => {
    openProjectFolder.mockResolvedValue({ missing: true })
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open project folder')!)
    expect(status(c)?.textContent).toBe('Gone')
  })

  it('Open in Tokenomics asks the page to open on the newest file\'s session, then shows Tokenomics (the page opens fresh and takes it)', async () => {
    const order: string[] = []
    openTokenomics.mockImplementation(() => { order.push(`show:${useTokenomicsStore.getState().pendingSession?.id}`) })
    tokenomicsKnows()
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open in Tokenomics')!)
    expect(order).toEqual([`show:${UUID_NEW}`])
    // the selection is the page's to make when it opens: the head selected nothing itself (it would be let go at the open)
    expect(selectSession).not.toHaveBeenCalled()
  })

  it('no record in Tokenomics for the files: the item is off with No data, and a press shows nothing', async () => {
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    const item = menuItem('Open in Tokenomics')!
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(whyOf(item)).toBe('No data')
    await click(item)
    expect(openTokenomics).not.toHaveBeenCalled()
    expect(useTokenomicsStore.getState().pendingSession).toBeNull()
  })

  it('Open in Tokenomics with no file on record shows nothing and says Gone', async () => {
    resumeTarget.mockResolvedValue({ ...TARGET, uuid: null, fileThere: false })
    tokenomicsKnows()
    const c = await mount()
    await openMenu(c, 'logs-conversation-more')
    await click(menuItem('Open in Tokenomics')!)
    expect(useTokenomicsStore.getState().pendingSession).toBeNull()
    expect(openTokenomics).not.toHaveBeenCalled()
    expect(status(c)?.textContent).toBe('Gone')
  })
})

describe('Rename: an inline field on the title', () => {
  const field = (c: ParentNode) => c.querySelector('h2 input') as HTMLInputElement | null
  const startRename = async (c: ParentNode) => { await openMenu(c, 'logs-conversation-more'); await click(menuItem('Rename')!) }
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

  it('a conversation main does not know (no answer) leaves the title as it was, and says Failed (a rename that did nothing is not silent)', async () => {
    renameConversation.mockResolvedValue(null)
    const c = await mount()
    await startRename(c)
    await type(field(c)!, 'Anything')
    await key(field(c)!, 'Enter')
    expect(renamed).not.toHaveBeenCalled()
    expect(status(c)?.textContent).toBe('Failed')
  })

  it('a rename main could not do (the channel rejects) says Failed too', async () => {
    renameConversation.mockRejectedValue(new Error('worker gone'))
    const c = await mount()
    await startRename(c)
    await type(field(c)!, 'Anything')
    await key(field(c)!, 'Enter')
    expect(renamed).not.toHaveBeenCalled()
    expect(status(c)?.textContent).toBe('Failed')
  })

  it('the focus goes back to More, where the reader came from, when the field is closed by Enter or by Escape', async () => {
    const c = await mount()
    for (const k of ['Enter', 'Escape']) {
      await startRename(c)
      expect(document.activeElement).toBe(field(c))
      await key(field(c)!, k)
      expect(field(c)).toBeNull()
      expect(document.activeElement).toBe(byId(c, 'logs-conversation-more'))
    }
  })

  it('the title\'s tooltip (the old title) is not over the field while the name is typed', async () => {
    const c = await mount()
    expect(c.querySelector('h2')!.getAttribute('title')).toBe('A conversation')
    await startRename(c)
    expect(c.querySelector('h2')!.hasAttribute('title')).toBe(false)
    await key(field(c)!, 'Escape')
    expect(c.querySelector('h2')!.getAttribute('title')).toBe('A conversation')
  })

  it('an Enter that confirms a word of an input method (composing) does not set the name', async () => {
    const c = await mount()
    await startRename(c)
    await type(field(c)!, 'ni')
    await act(async () => { field(c)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true })); await wait(20) })
    expect(renameConversation).not.toHaveBeenCalled()
    expect(field(c)).not.toBeNull()
  })
})

// #852: the new tab knows nothing of the conversation it is handed, so the
// press says what main read of it. Last in the file: it composes the harnesses.
describe('Resume of a conversation that may have had full access', () => {
  beforeAll(() => {
    composeRendererProviders()
    Object.assign(useSettingsStore.getState().settings, { codexEnabled: true })
  })
  const press = async (preset: string, fullAccess?: boolean) => {
    useConfigStore.setState({ configs: [{ id: 'cfg-x', label: 'Codex', workingDirectory: '/work/alpha', color: '#fff', sessionType: 'local', provider: 'codex', codexOptions: { permissionsPreset: preset } }] as any })
    resumeTarget.mockImplementation(async () => ({ ...TARGET, configId: 'cfg-x', provider: 'codex', ...(fullAccess === undefined ? {} : { fullAccess }) }))
    const c = await mount()
    launch.mockClear()
    await click(resume(c))
    return launch.mock.calls[0][1]
  }
  const RESUME = { uuid: UUID_NEW, cwd: '/work/alpha' }

  it('on Default, the tab of one that may have had it starts with a yes, and the tab of one that had not with a no', async () => {
    expect(await press('default', true)).toEqual({ resume: RESUME, fullAccessGiven: true })
    expect(await press('default', false)).toEqual({ resume: RESUME, fullAccessGiven: false })
  })

  it('on a named choice too, the tab keeps what was read of the conversation, so a later Default goes on as Standard', async () => {
    for (const preset of ['unrestricted', 'read-only', 'standard']) {
      expect(await press(preset, true), preset).toEqual({ resume: RESUME, fullAccessGiven: true })
      expect(await press(preset, false), preset).toEqual({ resume: RESUME, fullAccessGiven: false })
    }
  })

  it('says nothing of it where main read none', async () => {
    expect(await press('default')).toEqual({ resume: RESUME })
  })
})
