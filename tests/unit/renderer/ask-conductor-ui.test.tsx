// @vitest-environment jsdom
/**
 * The two UI invariants that make an Ask session read as the app answering
 * rather than as one of your projects:
 *
 *  - its tab carries the app monogram in place of the identity dot, in BOTH the
 *    normal and the inline-rename branch (the dot was duplicated across the two
 *    before this, which is exactly how they drift apart); and
 *  - a restart clears the one-shot opening question, so restarting an Ask
 *    session does not re-submit whatever you first typed. `forceRemount` merges
 *    the captured session over the live one, so the field survives unless it is
 *    explicitly cleared.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/ptyTracker', () => ({ killSessionPty: vi.fn(), clearSpawned: vi.fn() }))

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn() }))

const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { useSessionStore, NEW_RUN_CLEARED } = await import('../../../src/renderer/stores/sessionStore')
const { useRestartSession } = await import('../../../src/renderer/hooks/useRestartSession')
const { default: AskConductorDock } = await import('../../../src/renderer/components/sidebar/AskConductorDock')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useTipsStore } = await import('../../../src/renderer/stores/tipsStore')
const askConductor = await import('../../../src/renderer/lib/askConductor')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import '../../helpers/window-providers'

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 's1', label: 'API Refactor', workingDirectory: '/x', model: 'opus',
    color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  ;(globalThis as any).window.electronAPI = { pty: { kill: vi.fn() } }
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const render = () => act(() => {
  root.render(
    <TabBar activeView="sessions" openPageTabs={[]} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} />,
  )
})

describe('TabBar -- the Ask Conductor tab glyph', () => {
  it('renders the monogram, not an identity dot, for a kind:"ask" session', () => {
    useSessionStore.setState({
      sessions: [makeSession({ id: 'ask', label: 'Ask Conductor', kind: 'ask' })],
      activeSessionId: 'ask',
      renamingSessionId: null,
    })
    render()
    // The monogram is the only <svg> inside a session tab; a plain session has
    // a <span class="tab-dot"> there instead.
    expect(container.querySelector('[data-testid="session-tab"] svg')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-tab"] span.tab-dot')).toBeNull()
  })

  it('keeps the monogram while the tab is being renamed inline', () => {
    useSessionStore.setState({
      sessions: [makeSession({ id: 'ask', label: 'Ask Conductor', kind: 'ask' })],
      activeSessionId: 'ask',
      renamingSessionId: 'ask',
    })
    render()
    expect(container.querySelector('input')).not.toBeNull()
    expect(container.querySelector('.tab-main svg')).not.toBeNull()
    expect(container.querySelector('span.tab-dot')).toBeNull()
  })

  it('takes the accent, as a page tab does, not a session colour of its own (mockup v7 [data-ask])', () => {
    useSessionStore.setState({
      sessions: [makeSession({ id: 'ask', label: 'Ask Conductor', kind: 'ask', color: '#f38ba8' }), makeSession({ color: '#f38ba8' })],
      activeSessionId: 'ask',
      renamingSessionId: null,
    })
    render()
    // The Ask tab comes after the sessions: the tabs follow the sidebar, whose
    // Ask dock is at its foot (2.1.3-beta.33, lane V3, lib/sessionOrder.ts).
    const [other, ask] = Array.from(container.querySelectorAll('.session-tab-shell')) as HTMLElement[]
    expect(ask.hasAttribute('data-ask')).toBe(true)
    expect(ask.style.getPropertyValue('--sc')).toBe('')
    expect(other.hasAttribute('data-ask')).toBe(false)
    expect(other.style.getPropertyValue('--sc')).not.toBe('')
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    expect(css).toContain('.tab:is([data-page], [data-ask]) { --sc: var(--accent-rgb); }')
  })

  it('still renders the identity dot for an ordinary session', () => {
    useSessionStore.setState({
      sessions: [makeSession()],
      activeSessionId: 's1',
      renamingSessionId: null,
    })
    render()
    expect(container.querySelector('[data-testid="session-tab"] span.tab-dot')).not.toBeNull()
    expect(container.querySelector('[data-testid="session-tab"] svg')).toBeNull()
  })
})

// [host] WP2 PR 4, P4.3: the dock row's type badge while both assistants are
// on, and the carrier's one-line notices (main raises them; the dock draws
// them and keeps the question a not-delivered one is about).
describe('the Ask Conductor dock row (P4.3)', () => {
  const BOTH = { claudeEnabled: true, codexEnabled: true, codexAnswered: true }
  const q = (id: string) => container.querySelector(`[data-ux-id="${id}"]`)
  let noticeCb: ((n: unknown) => void) | null = null
  const handOff = vi.fn()

  beforeEach(() => {
    noticeCb = null
    askConductor._resetAskNoticesForTest()
    askConductor._resetAskLaunchForTest()
    handOff.mockReset()
    handOff.mockResolvedValue({ delivered: true })
    ;(globalThis as any).window.electronAPI = {
      pty: { kill: vi.fn(), write: vi.fn() },
      help: { workspace: () => Promise.resolve('C:/res/help') },
      askConductor: { handOff, onNotice: (cb: (n: unknown) => void) => { noticeCb = cb; return () => { noticeCb = null } } },
    }
    useSessionStore.setState({ sessions: [], activeSessionId: null, renamingSessionId: null })
    useTipsStore.setState({ currentTipId: null, silencedUntilRestart: false, isLoaded: true } as any)
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, showAskConductor: true } })
  })
  afterEach(() => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
    askConductor._resetAskNoticesForTest()
  })

  const renderDock = (collapsed = false) => act(() => {
    root.render(<AskConductorDock onOpened={() => {}} isActive={false} collapsed={collapsed} />)
  })
  const badge = () => q('sidebar-ask-type-badge')

  it('one assistant on: no badge, whichever it is', () => {
    for (const on of [{}, { claudeEnabled: false, codexEnabled: true, codexAnswered: true }]) {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...on } })
      renderDock()
      expect(badge(), JSON.stringify(on)).toBeNull()
    }
  })

  it('both on: the badge of the assistant the next start uses -- Claude Code by default, Codex when chosen', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...BOTH } })
    renderDock()
    expect(badge()!.querySelector('[data-testid="type-badge-claude"]')).not.toBeNull()
    act(() => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...BOTH, askConductorProvider: 'codex' } }) })
    expect(badge()!.querySelector('[data-testid="type-badge-claude"]')).toBeNull()
    expect(badge()!.querySelector('[data-testid="type-badge-codex"]')).not.toBeNull()
  })

  it('both on, Codex chosen, then Codex off: no badge, and the saved choice is not rewritten', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...BOTH, askConductorProvider: 'codex', codexEnabled: false } })
    renderDock()
    expect(badge()).toBeNull()
    expect(useSettingsStore.getState().settings.askConductorProvider).toBe('codex')
  })

  it('both on, an open tab: the badge is that tab\'s assistant (it keeps the one it started on)', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...BOTH, askConductorProvider: 'codex' } })
    useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude' } as never] })
    renderDock()
    expect(badge()!.querySelector('[data-testid="type-badge-claude"]')).not.toBeNull()
  })

  it('Codex only: the row is live, not greyed, and says nothing about being off', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false, codexEnabled: true, codexAnswered: true } })
    renderDock()
    expect(q('sidebar-ask-pill')!.getAttribute('aria-disabled')).toBeNull()
    expect(q('sidebar-ask-off')).toBeNull()
  })

  it('neither on: the row is greyed and says why', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false } })
    renderDock()
    expect(q('sidebar-ask-pill')!.getAttribute('aria-disabled')).toBe('true')
    expect(q('sidebar-ask-off')!.textContent).toBe('Ask Conductor runs on Claude Code or Codex, and both are off. Turn one on in Settings, Accounts.')
  })

  it('the removal notice from main: one line saying how many were removed, and Dismiss', () => {
    renderDock()
    expect(noticeCb, 'the dock listens for main\'s notices').not.toBeNull()
    act(() => { noticeCb!({ sessionId: 'ask', kind: 'removed', count: 2 }) })
    expect(q('sidebar-ask-notice-line')!.textContent).toBe('Codex cannot take emoji or some rare characters typed into its prompt; 2 removed from your question.')
    expect(q('sidebar-ask-notice-send')).toBeNull()
    act(() => { (q('sidebar-ask-notice-dismiss') as HTMLButtonElement).click() })
    expect(q('sidebar-ask-notice')).toBeNull()
  })

  it('not delivered: says it was not sent and why, KEEPS the question, and Send again hands it over again', async () => {
    useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude' } as never] })
    renderDock()
    await act(async () => { await askConductor.launchAskConductor('how do I hide tips?') })
    handOff.mockClear()
    act(() => { noticeCb!({ sessionId: 'ask', kind: 'not-delivered', reason: 'prompt-on-screen' }) })
    expect(q('sidebar-ask-notice-line')!.textContent).toBe('Your question was not sent: the prompt was not ready, so nothing was typed. In the Ask tab, answer any question on the screen and send or clear any text at the prompt first.')
    // 2.1.3-beta.31 (#544 L16.4): this Ask tab runs on Claude Code, whose prompt gate gives this reason too.
    expect(q('sidebar-ask-notice-line')!.textContent).not.toMatch(/codex/i)
    expect(q('sidebar-ask-notice-question')!.textContent).toBe('"how do I hide tips?"')
    await act(async () => { (q('sidebar-ask-notice-send') as HTMLButtonElement).click() })
    expect(handOff).toHaveBeenCalledWith({ sessionId: 'ask', question: 'how do I hide tips?' })
    expect(q('sidebar-ask-notice')).toBeNull()
  })

  // 2.1.3-beta.42 (#853): the question was written before the answer, so it
  // may already be with Codex: the bar's words, and no second send.
  it('a question that may already be at the session says so, keeps it to copy, and offers no Send again', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false, codexEnabled: true, codexAnswered: true } })
    useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'codex', codexOptions: { permissionsPreset: 'read-only' } } as never] })
    handOff.mockResolvedValueOnce({ delivered: false, reason: 'prompt-on-screen', typed: true })
    ;(globalThis as any).window.electronAPI.askConductor.handOff = handOff
    renderDock()
    await act(async () => { await askConductor.launchAskConductor('how do I hide tips?'); for (let i = 0; i < 5; i++) await Promise.resolve() })
    const check = () => {
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('May already be sent')
      expect(q('sidebar-ask-notice-question')!.textContent).toBe('"how do I hide tips?"')
      expect(q('sidebar-ask-notice-send')).toBeNull()
      expect(q('sidebar-ask-notice-copy')).not.toBeNull()
    }
    check()
    // The same notice as main pushes it.
    act(() => { askConductor.useAskNoticeStore.getState().dismiss() })
    act(() => { noticeCb!({ sessionId: 'ask', kind: 'not-delivered', reason: 'prompt-on-screen', typed: true }) })
    check()
  })

  it('a run that ends just after the Enter says May already be sent, not that the session was still starting', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false, codexEnabled: true, codexAnswered: true } })
    useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'codex', codexOptions: { permissionsPreset: 'read-only' } } as never] })
    // The tab is live again by the time of the answer, as after a Restart.
    handOff.mockResolvedValueOnce({ delivered: false, reason: 'session-gone', typed: true })
    ;(globalThis as any).window.electronAPI.askConductor.handOff = handOff
    renderDock()
    await act(async () => { await askConductor.launchAskConductor('how do I hide tips?'); for (let i = 0; i < 5; i++) await Promise.resolve() })
    expect(q('sidebar-ask-notice-line')!.textContent).toBe('May already be sent')
    expect(q('sidebar-ask-notice-send')).toBeNull()
    expect(q('sidebar-ask-notice-copy')).not.toBeNull()
  })

  it('a notice about another session, or one main could not have sent, keeps no question / is not drawn', () => {
    renderDock()
    act(() => { noticeCb!({ sessionId: 'other', kind: 'not-delivered', reason: 'too-tall' }) })
    expect(q('sidebar-ask-notice-line')!.textContent).toContain('too long to check')
    expect(q('sidebar-ask-notice-question')).toBeNull()
    expect(q('sidebar-ask-notice-send')).toBeNull()
    act(() => { askConductor.useAskNoticeStore.getState().dismiss() })
    for (const bad of [null, 'x', { sessionId: 'a', kind: 'removed', count: 0 }, { sessionId: 'a', kind: 'removed', count: 1.5 }, { sessionId: 'a', kind: 'not-delivered', reason: 'toString' }, { sessionId: '', kind: 'removed', count: 1 }, { sessionId: 'a', kind: 'other' }]) {
      act(() => { noticeCb!(bad) })
      expect(q('sidebar-ask-notice'), JSON.stringify(bad)).toBeNull()
    }
  })

  it('collapsed rail: the notice rides the pill\'s tooltip', () => {
    renderDock(true)
    act(() => { noticeCb!({ sessionId: 'ask', kind: 'removed', count: 1 }) })
    expect(q('sidebar-ask-pill')!.getAttribute('title')).toContain('1 removed from your question.')
  })

  // 2.1.3-beta.43: with no card to say it, the Ask tab's own notice does.
  describe('a question not sent, while the Ask card cannot be seen', () => {
    const tab = () => usePasteHintStore.getState().notices['ask']
    const show = (on: boolean) => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, showAskConductor: on } })
    const refused = (typed?: true) => act(() => { noticeCb!({ sessionId: 'ask', kind: 'not-delivered', reason: 'prompt-on-screen', ...(typed ? { typed } : {}) }) })
    const ask = async (collapsed: boolean) => {
      useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude' } as never] })
      renderDock(collapsed)
      await act(async () => { await askConductor.launchAskConductor('how do I hide tips?'); for (let i = 0; i < 5; i++) await Promise.resolve() })
      handOff.mockClear()
    }
    beforeEach(() => { usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} }) })

    it.each([
      ['Show Ask Conductor off', false, false],
      ['the sidebar collapsed', true, true],
    ])('%s: the tab says it, keeps the question to copy, and Send again hands it over', async (_what, showAsk, collapsed) => {
      show(showAsk)
      await ask(collapsed)
      refused()
      expect(tab()).toMatchObject({ text: 'Not sent: prompt not ready', tone: 'needs', ms: null, copy: 'how do I hide tips?' })
      expect(tab().title).toContain('Your question was not sent: the prompt was not ready')
      expect(tab().action!.label).toBe('Send again')
      await act(async () => { tab().action!.run(); for (let i = 0; i < 5; i++) await Promise.resolve() })
      expect(handOff).toHaveBeenCalledWith({ sessionId: 'ask', question: 'how do I hide tips?' })
      expect(tab()).toBeUndefined()
    })

    it('a question that may already be there says so and offers no Send again', async () => {
      show(false)
      await ask(false)
      refused(true)
      expect(tab()).toMatchObject({ text: 'May already be sent', copy: 'how do I hide tips?' })
      expect(tab().action).toBeUndefined()
    })

    it('never both at once: nothing in the tab while the card shows it, and the tab\'s goes when the card is back', async () => {
      await ask(false)
      refused()
      expect(q('sidebar-ask-notice-line')).not.toBeNull()
      expect(tab()).toBeUndefined()
      renderDock(true)
      expect(tab()).toMatchObject({ text: 'Not sent: prompt not ready' })
      renderDock(false)
      expect(q('sidebar-ask-notice-line')).not.toBeNull()
      expect(tab()).toBeUndefined()
    })

    // 2.1.3-beta.44: the tab's Dismiss ends the question's note everywhere, not only there.
    it('Dismiss on the tab\'s notice ends it: no line in the rail, none in the card, none again in the tab', async () => {
      show(false)
      await ask(false)
      refused()
      act(() => { tab().onDismiss!() })
      expect(tab()).toBeUndefined()
      show(true)
      expect(q('sidebar-ask-notice')).toBeNull()
      renderDock(true)
      expect(q('sidebar-ask-pill')!.getAttribute('title')).not.toContain('not sent')
      expect(tab()).toBeUndefined()
    })

    it('Send again from the tab\'s notice gives the keyboard back to the tab\'s terminal', async () => {
      show(false)
      await ask(false)
      refused()
      const focus = vi.fn()
      const onFocus = (e: Event) => focus((e as CustomEvent<{ sessionId?: string }>).detail?.sessionId)
      window.addEventListener('ccc:focus-terminal', onFocus)
      await act(async () => { tab().action!.run(); for (let i = 0; i < 5; i++) await Promise.resolve() })
      window.removeEventListener('ccc:focus-terminal', onFocus)
      expect(focus.mock.calls).toEqual([['ask']])
    })

    it('with Ask off altogether the tab offers no Send again', async () => {
      show(false)
      await ask(false)
      act(() => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, showAskConductor: false, claudeEnabled: false } }) })
      refused()
      expect(tab()).toMatchObject({ text: 'Not sent: prompt not ready' })
      expect(tab().action).toBeUndefined()
    })

    it.each([
      ['busy-timeout', 'Not sent: session busy'],
      ['too-tall', 'Not sent: text too tall'],
      ['not-drawn', 'Not sent: check the prompt'],
      ['refused-text', 'Not sent: text refused'],
      ['session-gone', 'Not sent: session not running'],
    ])('the tab\'s words name the reason: %s', async (reason, words) => {
      show(false)
      await ask(false)
      act(() => { noticeCb!({ sessionId: 'ask', kind: 'not-delivered', reason }) })
      expect(tab()).toMatchObject({ text: words })
    })
  })

  // 2.1.3-beta.44: while a question waits for the assistant, it says so, and it can be taken back.
  describe('a question that waits for its assistant', () => {
    const Q = 'how do I hide tips?'
    const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
    const tab = () => usePasteHintStore.getState().notices['ask']
    const cancel = vi.fn(async () => true)
    const openTab = (provider: 'claude' | 'codex') => useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider, ...(provider === 'codex' ? { codexOptions: { permissionsPreset: 'read-only' } } : {}) } as never] })
    const asked = async (provider: 'claude' | 'codex' = 'claude') => {
      if (provider === 'codex') useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: false, codexEnabled: true, codexAnswered: true } })
      openTab(provider)
      renderDock()
      await act(async () => { await askConductor.launchAskConductor(Q); await flush() })
    }
    const push = (n: Record<string, unknown>) => act(() => { noticeCb!({ sessionId: 'ask', question: Q, ...n }) })
    beforeEach(() => {
      cancel.mockClear()
      ;(globalThis as any).window.electronAPI.askConductor.cancel = cancel
      usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
    })

    it('one line names the assistant, with Cancel; Cancel takes it back, and its late answer says nothing', async () => {
      let answer: (v: unknown) => void = () => {}
      handOff.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
      await asked()
      expect(q('sidebar-ask-notice')).toBeNull()
      push({ kind: 'waiting', cancel: true })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Waiting for Claude Code')
      expect(q('sidebar-ask-notice-send')).toBeNull()
      expect(q('sidebar-ask-notice-copy')).toBeNull()
      expect(q('sidebar-ask-notice-dismiss')).toBeNull()
      act(() => { (q('sidebar-ask-notice-cancel') as HTMLButtonElement).click() })
      expect(cancel).toHaveBeenCalledWith({ sessionId: 'ask', question: Q })
      expect(q('sidebar-ask-notice')).toBeNull()
      await act(async () => { answer({ delivered: false, reason: 'session-gone' }); await flush() })
      expect(q('sidebar-ask-notice')).toBeNull()
    })

    it('a question already written when Cancel was pressed still says it may be sent', async () => {
      let answer: (v: unknown) => void = () => {}
      handOff.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
      await asked()
      push({ kind: 'waiting', cancel: true })
      act(() => { (q('sidebar-ask-notice-cancel') as HTMLButtonElement).click() })
      await act(async () => { answer({ delivered: false, reason: 'not-drawn', typed: true }); await flush() })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('May already be sent')
    })

    it('the same words for Codex, with Cancel, and gone once main says it went', async () => {
      await asked('codex')
      push({ kind: 'waiting', cancel: true })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Waiting for Codex')
      expect(q('sidebar-ask-notice-cancel')).not.toBeNull()
      expect(q('sidebar-ask-notice-dismiss')).toBeNull()
      push({ kind: 'sent' })
      expect(q('sidebar-ask-notice')).toBeNull()
    })

    it('a removal note the wait stands over comes back once the question went', async () => {
      await asked('codex')
      push({ kind: 'removed', count: 2 })
      push({ kind: 'waiting' })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Waiting for Codex')
      push({ kind: 'sent' })
      expect(q('sidebar-ask-notice-line')!.textContent).toContain('2 removed from your question.')
    })

    it('a question that waited and was not sent says why, and keeps it', async () => {
      await asked()
      push({ kind: 'waiting', cancel: true })
      push({ kind: 'not-delivered', reason: 'prompt-on-screen' })
      expect(q('sidebar-ask-notice-line')!.textContent).toContain('Your question was not sent')
      expect(q('sidebar-ask-notice-question')!.textContent).toBe(`"${Q}"`)
    })

    it('the same question asked again while it waits keeps its line and Cancel, also behind another', async () => {
      handOff.mockImplementation(() => new Promise(() => {}))
      await asked()
      push({ kind: 'waiting', cancel: true })
      await act(async () => { await askConductor.launchAskConductor(Q); await flush() })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Waiting for Claude Code')
      expect(q('sidebar-ask-notice-cancel')).not.toBeNull()
      await act(async () => { await askConductor.launchAskConductor('another?'); await flush() })
      await act(async () => { await askConductor.launchAskConductor(Q); await flush() })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Waiting for Claude Code')
      expect(q('sidebar-ask-notice-cancel')).not.toBeNull()
    })

    // Two wait on a starting assistant: each answer's notice goes to its own question.
    const refused = { delivered: false, reason: 'prompt-on-screen' }
    it.each([
      ['both not sent', refused, refused, ['"another?"', `"${Q}"`], 'Your question was not sent'],
      ['the second delivered', refused, { delivered: true }, [`"${Q}"`], 'Your question was not sent'],
      // Main has no running session for it while its tab is live: it was still starting.
      ['the first answered while the tab was starting', { delivered: false, reason: 'session-gone' }, { delivered: true }, [`"${Q}"`], 'the Ask session was still starting'],
    ])('two questions waiting, %s: each one not sent is kept to send again or copy, and none is left waiting', async (_name, first, second, kept, says) => {
      const answers: Array<(v: unknown) => void> = []
      handOff.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
      await asked()
      push({ kind: 'waiting', cancel: true })
      await act(async () => { await askConductor.launchAskConductor('another?'); await flush() })
      push({ kind: 'waiting', cancel: true, question: 'another?' })
      await act(async () => { answers[0](first); await flush() })
      await act(async () => { answers[1](second); await flush() })
      for (const question of kept) {
        expect(q('sidebar-ask-notice-question')!.textContent).toBe(question)
        expect(q('sidebar-ask-notice-line')!.textContent).toContain(says)
        expect(q('sidebar-ask-notice-send')).not.toBeNull()
        expect(q('sidebar-ask-notice-copy')).not.toBeNull()
        expect(q('sidebar-ask-notice-cancel')).toBeNull()
        act(() => { (q('sidebar-ask-notice-dismiss') as HTMLButtonElement).click() })
      }
      expect(q('sidebar-ask-notice')).toBeNull()
    })

    it.each([
      ['went', { delivered: true }],
      ['may be at the prompt', { delivered: false, reason: 'not-drawn', typed: true }],
    ])('an earlier hand-off\'s answer (%s) leaves the question asked again waiting, with its Cancel', async (_name, earlier) => {
      const answers: Array<(v: unknown) => void> = []
      handOff.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
      await asked()
      push({ kind: 'waiting', cancel: true })
      act(() => { (q('sidebar-ask-notice-cancel') as HTMLButtonElement).click() })
      await act(async () => { await askConductor.launchAskConductor(Q); await flush() })
      push({ kind: 'waiting', cancel: true })
      await act(async () => { answers[0](earlier); await flush() })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Waiting for Claude Code')
      expect(q('sidebar-ask-notice-cancel')).not.toBeNull()
    })

    // Nothing is kept of a question once it is over, or once its tab is closed (main answers for a closed tab).
    it('nothing is kept of a question after its hand-off, a closed tab\'s too, or after the Cancel of one with no hand-off', async () => {
      let answer: (v: unknown) => void = () => {}
      handOff.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
      await asked()
      expect(askConductor._askRecordsForTest()).toBe(1)
      act(() => { useSessionStore.setState({ sessions: [] }) })
      await act(async () => { answer({ delivered: false, reason: 'session-gone' }); await flush() })
      expect(askConductor._askRecordsForTest()).toBe(0)
      // The launch's own question has no hand-off here: its Cancel's reply ends it.
      await act(async () => { askConductor.cancelAsk('ask', 'the launch question'); await flush() })
      expect(askConductor._askRecordsForTest()).toBe(0)
    })

    it('a Cancel that came too late says it was already sent', async () => {
      handOff.mockImplementationOnce(() => new Promise(() => {}))
      cancel.mockResolvedValueOnce(false)
      await asked()
      push({ kind: 'waiting', cancel: true })
      await act(async () => { (q('sidebar-ask-notice-cancel') as HTMLButtonElement).click(); await flush() })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Your question was already sent.')
      expect(q('sidebar-ask-notice-send')).toBeNull()
      act(() => { (q('sidebar-ask-notice-dismiss') as HTMLButtonElement).click() })
      expect(q('sidebar-ask-notice')).toBeNull()
    })

    it('one Cancel took back that went all the same says so, by its answer or by main\'s notice', async () => {
      let answer: (v: unknown) => void = () => {}
      handOff.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
      await asked()
      push({ kind: 'waiting', cancel: true })
      act(() => { (q('sidebar-ask-notice-cancel') as HTMLButtonElement).click() })
      await act(async () => { answer({ delivered: true }); await flush() })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Your question was already sent.')
      // The launch's own question has no answer here: main's notice says it went.
      handOff.mockImplementationOnce(() => new Promise(() => {}))
      await act(async () => { await askConductor.launchAskConductor('and this?'); await flush() })
      act(() => { noticeCb!({ sessionId: 'ask', question: 'and this?', kind: 'waiting', cancel: true }) })
      act(() => { (q('sidebar-ask-notice-cancel') as HTMLButtonElement).click() })
      act(() => { noticeCb!({ sessionId: 'ask', question: 'and this?', kind: 'sent' }) })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Your question was already sent.')
    })

    it('one not sent before the Cancel reached main: nothing says it went', async () => {
      let answer: (v: unknown) => void = () => {}
      let reply: (v: boolean) => void = () => {}
      handOff.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
      cancel.mockImplementationOnce(() => new Promise<boolean>((resolve) => { reply = resolve }))
      await asked()
      push({ kind: 'waiting', cancel: true })
      act(() => { (q('sidebar-ask-notice-cancel') as HTMLButtonElement).click() })
      await act(async () => { answer({ delivered: false, reason: 'busy-timeout' }); await flush() })
      await act(async () => { reply(false); await flush() })
      expect(q('sidebar-ask-notice')).toBeNull()
    })

    it('collapsed: the tab says it was already sent', async () => {
      handOff.mockImplementationOnce(() => new Promise(() => {}))
      cancel.mockResolvedValueOnce(false)
      await asked()
      renderDock(true)
      push({ kind: 'waiting', cancel: true })
      await act(async () => { tab().action!.run(); await flush() })
      expect(tab()).toMatchObject({ text: 'Already sent', tone: 'info' })
    })

    it('collapsed: the rail tooltip and the tab\'s notice say the same, and the tab\'s Cancel takes it back and returns the keyboard', async () => {
      await asked()
      renderDock(true)
      push({ kind: 'waiting', cancel: true })
      expect(q('sidebar-ask-pill')!.getAttribute('title')).toContain('Waiting for Claude Code')
      expect(tab()).toMatchObject({ text: 'Waiting for Claude Code', tone: 'info', ms: null })
      expect(tab().action!.label).toBe('Cancel')
      const focus = vi.fn()
      const onFocus = (e: Event) => focus((e as CustomEvent<{ sessionId?: string }>).detail?.sessionId)
      window.addEventListener('ccc:focus-terminal', onFocus)
      act(() => { tab().action!.run() })
      window.removeEventListener('ccc:focus-terminal', onFocus)
      expect(cancel).toHaveBeenCalledWith({ sessionId: 'ask', question: Q })
      expect(focus.mock.calls).toEqual([['ask']])
      expect(tab()).toBeUndefined()
      expect(q('sidebar-ask-pill')!.getAttribute('title')).not.toContain('Waiting')
    })
  })

  // 2.1.3-beta.44: two questions refused are both kept.
  describe('two questions not sent', () => {
    const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
    const openTab = () => useSessionStore.setState({ sessions: [{ id: 'ask', kind: 'ask', label: 'Ask Conductor', workingDirectory: 'C:/res/help', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude' } as never] })
    const shown = () => q('sidebar-ask-notice-question')?.textContent
    const askBoth = async () => {
      openTab()
      handOff.mockResolvedValue({ delivered: false, reason: 'prompt-on-screen' })
      renderDock()
      await act(async () => { await askConductor.launchAskConductor('first?'); await flush() })
      await act(async () => { await askConductor.launchAskConductor('second?'); await flush() })
    }

    it('Dismiss on the one shown brings up the other, and then nothing', async () => {
      await askBoth()
      expect(shown()).toBe('"second?"')
      act(() => { (q('sidebar-ask-notice-dismiss') as HTMLButtonElement).click() })
      expect(shown()).toBe('"first?"')
      act(() => { (q('sidebar-ask-notice-dismiss') as HTMLButtonElement).click() })
      expect(q('sidebar-ask-notice')).toBeNull()
    })

    it('Send again on the one shown sends it, and the other is still there', async () => {
      await askBoth()
      handOff.mockResolvedValue({ delivered: true })
      handOff.mockClear()
      await act(async () => { (q('sidebar-ask-notice-send') as HTMLButtonElement).click(); await flush() })
      expect(handOff.mock.calls).toEqual([[{ sessionId: 'ask', question: 'second?' }]])
      expect(shown()).toBe('"first?"')
    })

    it('a new question on its way leaves the one not sent on show', async () => {
      openTab()
      handOff.mockResolvedValueOnce({ delivered: false, reason: 'prompt-on-screen' }).mockResolvedValue({ delivered: true })
      renderDock()
      await act(async () => { await askConductor.launchAskConductor('first?'); await flush() })
      await act(async () => { await askConductor.launchAskConductor('second?'); await flush() })
      expect(shown()).toBe('"first?"')
    })

    it('a new question that is then sent drops none of the five not sent', async () => {
      openTab()
      handOff.mockResolvedValue({ delivered: false, reason: 'prompt-on-screen' })
      renderDock()
      for (let i = 1; i <= 5; i++) await act(async () => { await askConductor.launchAskConductor('q' + i); await flush() })
      handOff.mockResolvedValue({ delivered: true })
      await act(async () => { await askConductor.launchAskConductor('q6'); await flush() })
      const seen: string[] = []
      while (q('sidebar-ask-notice')) {
        seen.push(shown()!)
        act(() => { (q('sidebar-ask-notice-dismiss') as HTMLButtonElement).click() })
      }
      expect(seen).toEqual(['"q1"', '"q2"', '"q3"', '"q4"', '"q5"'])
    })

    it('one that waits is never dropped by the five', async () => {
      openTab()
      handOff.mockImplementationOnce(() => new Promise(() => {}))
      renderDock()
      await act(async () => { await askConductor.launchAskConductor('w?'); await flush() })
      act(() => { noticeCb!({ sessionId: 'ask', question: 'w?', kind: 'waiting', cancel: true }) })
      handOff.mockResolvedValue({ delivered: false, reason: 'prompt-on-screen' })
      for (let i = 1; i <= 6; i++) await act(async () => { await askConductor.launchAskConductor('q' + i); await flush() })
      expect(q('sidebar-ask-notice-line')!.textContent).toBe('Waiting for Claude Code')
      expect(q('sidebar-ask-notice-cancel')).not.toBeNull()
    })

    it('the list is short: the oldest one goes past five', async () => {
      openTab()
      handOff.mockResolvedValue({ delivered: false, reason: 'prompt-on-screen' })
      renderDock()
      for (let i = 1; i <= 7; i++) await act(async () => { await askConductor.launchAskConductor(`q${i}`); await flush() })
      const seen: string[] = []
      while (q('sidebar-ask-notice')) {
        seen.push(shown()!)
        act(() => { (q('sidebar-ask-notice-dismiss') as HTMLButtonElement).click() })
      }
      expect(seen).toEqual(['"q7"', '"q3"', '"q4"', '"q5"', '"q6"'])
    })
  })
})

describe('useRestartSession -- the one-shot question', () => {
  function restartOf(session: Session) {
    let restart: () => void = () => {}
    function Harness() {
      restart = useRestartSession(session).restart
      return null
    }
    const c = document.createElement('div')
    const r = createRoot(c)
    act(() => { r.render(React.createElement(Harness)) })
    act(() => { restart() })
    act(() => { r.unmount() })
  }

  it('clears askPrompt so a restart does not re-submit the opening question', () => {
    const session = makeSession({ id: 'ask', kind: 'ask', askPrompt: 'why is my terminal blank?' })
    useSessionStore.setState({ sessions: [session], activeSessionId: 'ask', renamingSessionId: null })
    restartOf(session)
    const after = useSessionStore.getState().sessions.find((s) => s.id === 'ask')
    expect(after).toBeDefined()
    expect(after!.askPrompt).toBeUndefined()
    // The session itself must survive the restart intact as an Ask session.
    expect(after!.kind).toBe('ask')
  })
})

// [host] WP2 PR 4, P4.3 review (A2-1): Past discussions in an Ask tab's header
// opens the resume picker on either assistant, as Claude's always has. A Codex
// session's plain Restart carries on with its conversation (canvas F7), so the
// button has to ask for the picker outright.
describe('the Ask header\'s Past discussions (P4.3)', () => {
  beforeEach(() => {
    ;(globalThis as any).__APP_VERSION__ = '0.0.0-test'
    ;(globalThis as any).window.electronAPI = {
      pty: { kill: vi.fn() },
      accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
    }
  })

  for (const provider of ['claude', 'codex'] as const) {
    it(`on ${provider === 'codex' ? 'Codex' : 'Claude Code'}: marks the session for the resume picker`, () => {
      const session = makeSession({
        id: 'ask', kind: 'ask', label: 'Ask Conductor', configId: undefined, provider,
        ...(provider === 'codex' ? { codexOptions: { permissionsPreset: 'read-only' as const } } : {}),
      })
      useSessionStore.setState({ sessions: [session], activeSessionId: 'ask', renamingSessionId: null })
      act(() => { root.render(<SessionHeader session={session} />) })
      shouldUseResumePicker('ask') // drop any mark an earlier case left
      act(() => { (container.querySelector('[data-ux-id="ask-band-history"]') as HTMLButtonElement).click() })
      expect(shouldUseResumePicker('ask')).toBe(true)
      expect(useSessionStore.getState().sessions.find((s) => s.id === 'ask')?.provider).toBe(provider)
    })
  }
})

// [host] WP2 PR 4, P4.3 review (A2-7): a revive is a new start, so it clears
// everything a restart clears from the previous run -- on the same assistant
// and across a change of assistant (a Claude tab's usage limits must not stay
// painted on the Codex run that revives it). The restart's list is read off
// the restart itself, so a field added to it later is held here too.
describe('a revive clears what a restart clears (P4.3)', () => {
  /** The records `addSession` is given while `run` runs. */
  async function recordAdds(run: () => void | Promise<unknown>): Promise<Session[]> {
    const original = useSessionStore.getState().addSession
    const seen: Session[] = []
    useSessionStore.setState({ addSession: (s: Session) => { seen.push(s); original(s) } } as never)
    try {
      await run()
    } finally {
      useSessionStore.setState({ addSession: original } as never)
    }
    return seen
  }
  const STALE = {
    contextPercent: 61, costUsd: 2.5, needsAttention: true, modelName: 'Opus 4.8', launchedCodexPreset: 'standard', launchedCliVersion: '0.170.0',
    effortLive: 'high', fastMode: true, sshTmuxPersistent: true, linesAdded: 4, linesRemoved: 2,
    inputTokens: 900, outputTokens: 300, totalDurationMs: 5000, rateLimitCurrent: 88, rateLimitCurrentResets: 'r1',
    rateLimitWeekly: 40, rateLimitWeeklyResets: 'r2', rateLimitExtra: { used: 1 },
    usageBuckets: [{ id: 'b' }], usageUnavailable: true, watchdog: { status: 'monitoring' },
    // CXF38 part 2 (2.1.3-beta.38): a Codex run's report mark and credits.
    allowanceReported: true, allowanceCredits: { hasCredits: true, unlimited: false, balance: 1250 },
  } as unknown as Partial<Session>

  beforeEach(() => {
    askConductor._resetAskLaunchForTest()
    ;(globalThis as any).window.electronAPI = { pty: { kill: vi.fn(), write: vi.fn() }, help: { workspace: () => Promise.resolve('C:/res/help') } }
  })
  afterEach(() => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } }) })

  // The lane's open point (b), at the beta.38 merge: the revive's list had
  // fallen behind the restart's (the footer reading, the reported level, a
  // helper tab's not-shown reasons, the sandbox screen), and the test held
  // only the fields STALE seeds. Every field the restart clears is now
  // seeded, so a field added to the restart is held here at once.
  it('every field a restart clears, each seeded stale, is cleared by a revive too, across a change of assistant and on the same one', async () => {
    const live = makeSession({ id: 'ask', kind: 'ask', label: 'Ask Conductor', provider: 'claude', ...STALE })
    useSessionStore.setState({ sessions: [live], activeSessionId: 'ask', renamingSessionId: null })
    const [restarted] = await recordAdds(() => {
      let restart: () => void = () => {}
      function Harness() { restart = useRestartSession(live).restart; return null }
      const c = document.createElement('div')
      const r = createRoot(c)
      act(() => { r.render(React.createElement(Harness)) })
      act(() => { restart() })
      act(() => { r.unmount() })
    })
    const cleared = Object.keys(restarted).filter((k) => (restarted as any)[k] === undefined && k !== 'askPrompt')
    expect(cleared.length, 'the restart clears fields').toBeGreaterThan(10)
    // The restart reads the one list (sessionStore NEW_RUN_CLEARED).
    for (const [k, v] of Object.entries(NEW_RUN_CLEARED)) if (v === undefined && k !== 'askPrompt') expect(cleared, k).toContain(k)
    // Each one stale on the tab that is revived, not only those STALE names.
    const stale = Object.fromEntries(cleared.map((k) => [k, (STALE as any)[k] ?? `stale ${k}`])) as Partial<Session>

    // Claude Code tab, Codex now the only one on (a change of assistant); then
    // the same assistant.
    for (const settings of [{ claudeEnabled: false, codexEnabled: true, codexAnswered: true }, {}]) {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...settings } as never })
      askConductor._resetAskLaunchForTest()
      useSessionStore.setState({ sessions: [{ ...live, ...stale, ptyExited: true }], activeSessionId: null, renamingSessionId: null })
      const [revived] = await recordAdds(() => askConductor.launchAskConductor('again?'))
      const label = JSON.stringify(settings)
      expect(revived, label).toBeDefined()
      for (const k of cleared) expect((revived as any)[k], `${label} ${k}`).toBeUndefined()
      expect(revived.needsAttention, label).toBe(false)
      expect(revived.askPrompt, label).toBe('again?')
    }
  })
})
