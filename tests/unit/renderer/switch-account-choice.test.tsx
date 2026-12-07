// @vitest-environment jsdom
//
// 2.1.3-beta.31, planning #533 (plan 3.3, L5.1, L5.2, L5.4): a Switch Account
// of a Claude Code tab that is on a conversation asks first, before anything
// is killed: carry the conversation, or start a new one. Cancel (focused)
// changes nothing. "Start a new conversation" restarts with the spawn's
// `freshConversation` mark (takeFreshConversation: main then resumes none,
// tests/unit/main/fresh-conversation.test.ts) and no resume picker; "Carry
// this conversation" restarts as a switch always has. And the tab's notes:
// while Claude Code's account prompt is on its screen, what each answer does;
// when Claude Code ended there, why, with Switch back and Start a new
// conversation.
//
// PURE: the real hook, dialog, stores and restart; the terminal tracker and
// the picker mark are spies; a fake window.electronAPI; the screen is a
// registered reader returning recorded-style rows. Nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const killSessionPtyMock = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: (...args: unknown[]) => killSessionPtyMock(...args),
  clearSpawned: vi.fn(),
  hasSpawned: vi.fn(() => false),
  markSpawned: vi.fn(),
}))
const markPickerMock = vi.fn()
vi.mock('../../../src/renderer/utils/resumePicker', () => ({
  markSessionForResumePicker: (...args: unknown[]) => markPickerMock(...args),
  shouldUseResumePicker: vi.fn(() => false),
}))

const getResumeTarget = vi.fn(async (_id: string): Promise<{ uuid: string; cwd: string } | null> => ({ uuid: '671210ff-e528-4528-ae98-928a2b6d68ab', cwd: 'C:/work' }))
;(window as any).electronAPI = {
  ...((window as any).electronAPI ?? {}),
  pty: { kill: vi.fn() },
  logsdb: { getResumeTarget: (id: string) => getResumeTarget(id) },
}

const { useSwitchAccount, useSwitchChoiceStore, answerSwitchChoice, claudeSwitchBackTarget } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { restartSessionNow, takeFreshConversation } = await import('../../../src/renderer/hooks/useRestartSession')
const { SwitchAccountTabHost, ACCOUNT_PROMPT_POLL_MS } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')

const tab = (over: Partial<Session> = {}): Session => ({
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: 'claude-sonnet', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', profileId: 'p1', ...over,
})
const profile = (id: string, name: string) => ({ id, name, accountEmail: '', configDir: `C:/p/${id}`, createdAt: 1, active: true }) as never

let container: HTMLDivElement
let root: Root
let switchFn: ((id: string, p: string | undefined) => void) | null = null

function Harness({ session }: { session: Session }) {
  const fn = useSwitchAccount(session)
  React.useEffect(() => { switchFn = fn }, [fn])
  return <SwitchAccountTabHost sessionId={session.id} shown />
}

async function mount(session: Session) {
  useSessionStore.setState({ sessions: [session], activeSessionId: session.id })
  await act(async () => { root.render(<Harness session={session} />) })
}
const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const click = async (id: string) => { await act(async () => { byTest(id)!.click() }) }
const live = () => useSessionStore.getState().getSession('sess-1')
async function switchTo(profileId: string | undefined) {
  await act(async () => { switchFn!('sess-1', profileId) })
  await act(async () => { await Promise.resolve() })
}

beforeEach(() => {
  killSessionPtyMock.mockClear()
  markPickerMock.mockClear()
  getResumeTarget.mockClear()
  useSwitchChoiceStore.getState().clear()
  useAccountProfilesStore.setState({ profiles: [profile('p1', 'Work'), profile('p2', 'Home')] } as never)
  takeFreshConversation('sess-1')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('L5.1: the question before anything is killed', () => {
  it('a tab on a conversation asks; Cancel has the focus, and nothing is killed or moved yet', async () => {
    await mount(tab())
    await switchTo('p2')
    expect(getResumeTarget).toHaveBeenCalledWith('sess-1')
    expect(byTest('switch-choice-dialog')).not.toBeNull()
    expect(byTest('switch-choice-dialog')!.textContent).toContain('Switch to Home')
    expect(byTest('switch-choice-dialog')!.textContent).toContain('started on Work')
    expect(byTest('switch-choice-carry')!.textContent).toContain('Copying shares its history, including the files Claude read, with that account.')
    expect(document.activeElement).toBe(byTest('switch-choice-cancel'))
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(live()?.profileId).toBe('p1')
  })

  it('Cancel changes nothing, and no choice is remembered: the next switch asks again', async () => {
    await mount(tab())
    await switchTo('p2')
    await click('switch-choice-cancel')
    expect(byTest('switch-choice-dialog')).toBeNull()
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(live()?.profileId).toBe('p1')
    expect(takeFreshConversation('sess-1')).toBe(false)
    await switchTo('p2')
    expect(byTest('switch-choice-dialog')).not.toBeNull()
  })

  it('Escape is Cancel', async () => {
    await mount(tab())
    await switchTo('p2')
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(byTest('switch-choice-dialog')).toBeNull()
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(live()?.profileId).toBe('p1')
  })

  it('"Start a new conversation": the tab restarts on the account, its spawn marked fresh (no resume), no picker', async () => {
    await mount(tab())
    await switchTo('p2')
    await click('switch-choice-new')
    expect(byTest('switch-choice-dialog')).toBeNull()
    expect(killSessionPtyMock).toHaveBeenCalledWith('sess-1', { restart: true })
    expect(live()?.profileId).toBe('p2')
    expect(markPickerMock).not.toHaveBeenCalled()
    // The spawn that follows carries freshConversation, once.
    expect(takeFreshConversation('sess-1')).toBe(true)
    expect(takeFreshConversation('sess-1')).toBe(false)
    // Nothing to switch back to: the conversation never moved.
    expect(claudeSwitchBackTarget('sess-1', 'p2')).toBeNull()
  })

  it('"Carry this conversation": the restart a switch always was (the picker mark, no fresh mark)', async () => {
    await mount(tab())
    await switchTo('p2')
    await click('switch-choice-carry')
    expect(killSessionPtyMock).toHaveBeenCalledWith('sess-1', { restart: true })
    expect(live()?.profileId).toBe('p2')
    expect(markPickerMock).toHaveBeenCalledWith('sess-1')
    expect(takeFreshConversation('sess-1')).toBe(false)
    expect(claudeSwitchBackTarget('sess-1', 'p2')).toEqual({ from: 'p1' })
  })

  it('a tab on no conversation switches at once, as before', async () => {
    getResumeTarget.mockResolvedValueOnce(null)
    await mount(tab())
    await switchTo('p2')
    expect(byTest('switch-choice-dialog')).toBeNull()
    expect(killSessionPtyMock).toHaveBeenCalledTimes(1)
    expect(live()?.profileId).toBe('p2')
    expect(takeFreshConversation('sess-1')).toBe(false)
  })

  it('a restored tab not started yet is on its saved conversation: it asks without asking main', async () => {
    await mount(tab({ resumeUuid: '671210ff-e528-4528-ae98-928a2b6d68ab', resumeCwd: 'C:/work' }))
    await switchTo(undefined)
    expect(getResumeTarget).not.toHaveBeenCalled()
    expect(byTest('switch-choice-dialog')!.textContent).toContain('Switch to the default account')
  })

  it('the same account, or a tab closed while main was asked, asks nothing and kills nothing', async () => {
    await mount(tab())
    await switchTo('p1')
    expect(getResumeTarget).not.toHaveBeenCalled()
    let answer: (v: { uuid: string; cwd: string } | null) => void = () => {}
    getResumeTarget.mockImplementationOnce(() => new Promise((r) => { answer = r }))
    await switchTo('p2')
    useSessionStore.setState({ sessions: [] })
    await act(async () => { answer({ uuid: 'x', cwd: 'C:/work' }) })
    expect(useSwitchChoiceStore.getState().request).toBeNull()
    expect(killSessionPtyMock).not.toHaveBeenCalled()
  })

  it('an answer for a tab closed while the question was open does nothing', async () => {
    await mount(tab())
    await switchTo('p2')
    useSessionStore.setState({ sessions: [] })
    answerSwitchChoice('new')
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(takeFreshConversation('sess-1')).toBe(false)
  })
})

describe('L5.2: restartSessionNow with freshConversation', () => {
  it('marks the spawn and no picker; any other restart lets go of a mark a torn-down view never spent', () => {
    useSessionStore.setState({ sessions: [tab()] })
    expect(restartSessionNow(tab(), undefined, { freshConversation: true })).toBe(true)
    expect(markPickerMock).not.toHaveBeenCalled()
    restartSessionNow(tab())
    expect(markPickerMock).toHaveBeenCalledTimes(1)
    expect(takeFreshConversation('sess-1')).toBe(false)
    restartSessionNow(tab(), undefined, { freshConversation: true, pickConversation: true })
    expect(markPickerMock).toHaveBeenCalledTimes(1)
    expect(takeFreshConversation('sess-1')).toBe(true)
  })
})

// Claude Code's prompt, as its rows come off the screen (the shape
// tests/unit/shared/claude-account-prompt.test.ts reads).
const row = (text: string, dim = false) => ({ text, typed: dim ? '' : text })
const PROMPT = [
  row('\u2500'.repeat(80)),
  row(' This session belongs to another account'),
  row(''),
  row(' Started as    work@example.com'),
  row(' Logged in as  home@example.com'),
  row(''),
  row(' \u276f Exit Claude Code'),
  row('   Change login', true),
  row('   Copy to home@example.com and continue', true),
  row(''),
  row(' Enter to confirm \u00b7 Esc to exit'),
]
const READY = [row('\u2500'.repeat(80)), row('\u276f '), row('\u2500'.repeat(80)), row('  ? for shortcuts')]

describe('L5.3 and L5.4: the notes on Claude Code\'s account prompt', () => {
  let screen = READY
  let unregister: () => void = () => {}
  beforeEach(() => {
    vi.useFakeTimers()
    screen = READY
    unregister = registerScreenReader('sess-1', () => screen)
  })
  afterEach(() => unregister())
  const tick = async () => { await act(async () => { vi.advanceTimersByTime(ACCOUNT_PROMPT_POLL_MS) }) }

  it('while the prompt is up: what each answer does, advising against Change login; gone with the prompt', async () => {
    await mount(tab())
    expect(byTest('claude-account-prompt-note')).toBeNull()
    screen = PROMPT
    await tick()
    const note = byTest('claude-account-prompt-note')!
    expect(note.textContent).toContain('Claude Code is asking which account this conversation belongs to')
    expect(note.textContent).toContain('Change login: not advised in this tab.')
    expect(note.textContent).toContain('The app does not answer this for you.')
    screen = READY
    await tick()
    expect(byTest('claude-account-prompt-note')).toBeNull()
  })

  it('Claude Code ended at the prompt after a carried switch: why, Switch back to the account it came from, or a new conversation', async () => {
    await mount(tab())
    await switchTo('p2')
    await click('switch-choice-carry')
    killSessionPtyMock.mockClear()
    markPickerMock.mockClear()
    // The restart re-keyed nothing here; the harness keeps its host.
    screen = PROMPT
    await tick()
    await act(async () => { useSessionStore.getState().updateSession('sess-1', { ptyExited: true }) })
    expect(byTest('claude-account-prompt-note')).toBeNull()
    const end = byTest('claude-account-prompt-end')!
    expect(end.textContent).toContain('Claude Code ended at its question about which account this conversation belongs to')
    expect(end.textContent).toContain('Switch back to Work to carry on with it there')
    await click('claude-account-prompt-switch-back')
    expect(killSessionPtyMock).toHaveBeenCalledWith('sess-1', { restart: true })
    expect(live()?.profileId).toBe('p1')
    expect(takeFreshConversation('sess-1')).toBe(false)
  })

  it('"Start a new conversation" from the end note: the tab\'s own account, no resume', async () => {
    await mount(tab({ profileId: 'p2' }))
    screen = PROMPT
    await tick()
    await act(async () => { useSessionStore.getState().updateSession('sess-1', { ptyExited: true }) })
    const end = byTest('claude-account-prompt-end')!
    // The app did not switch this tab: no Switch back, the other way said instead.
    expect(byTest('claude-account-prompt-switch-back')).toBeNull()
    expect(end.textContent).toContain('switch the tab to the account that started the conversation')
    await click('claude-account-prompt-start-new')
    expect(live()?.profileId).toBe('p2')
    expect(markPickerMock).not.toHaveBeenCalled()
    expect(takeFreshConversation('sess-1')).toBe(true)
  })

  it('an end that did not come from the prompt says nothing of it', async () => {
    await mount(tab())
    screen = PROMPT
    await tick()
    screen = READY
    await tick()
    await act(async () => { useSessionStore.getState().updateSession('sess-1', { ptyExited: true }) })
    expect(byTest('claude-account-prompt-end')).toBeNull()
  })

  it('a terminal tab is not a Claude Code tab: no note, whatever its screen shows', async () => {
    screen = PROMPT
    await mount(tab({ shellOnly: true }))
    await tick()
    expect(byTest('claude-account-prompt-note')).toBeNull()
  })
})
