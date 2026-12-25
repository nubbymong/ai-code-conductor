// @vitest-environment jsdom
// A config's New conversation each time, on this computer: a start, the tabs
// that come back, a plain Restart and a lost terminal started again open no
// list and start a new conversation; Switch account keeps the conversation,
// and Pick a conversation still offers the earlier ones. Without the switch,
// everything is as before.
import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import type { SavedSession, SessionState } from '../../../src/shared/types'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const kill = vi.fn()
;(window as any).electronAPI = {
  ...((window as any).electronAPI ?? {}),
  session: { save: vi.fn(async () => true), clear: vi.fn(async () => true), load: vi.fn(), hasSaved: vi.fn() },
  pty: { kill, tabsRestored: vi.fn(), tabsComingBack: vi.fn() },
}

const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useLaunchSessionAction } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { restartSessionNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { useSwitchAccount, switchClaudeTabBack } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { restoreSavedSessions, buildSessionState } = await import('../../../src/renderer/session-persistence')
const { heldTerminalLost } = await import('../../../src/renderer/utils/heldTerminalLost')
const { shouldUseResumePicker } = await import('../../../src/renderer/utils/resumePicker')
const { takeFreshConversation } = await import('../../../src/renderer/utils/freshConversation')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { TerminalConfig } from '../../../src/renderer/stores/configStore'

const config = (id: string, over: Partial<TerminalConfig> = {}): TerminalConfig =>
  ({ id, label: id, workingDirectory: 'C:/work', color: '#89b4fa', sessionType: 'local', provider: 'claude', ...over }) as TerminalConfig
const NEW = config('cfg-new', { alwaysNewConversation: true })
const OLD = config('cfg-old')

const tab = (id: string, over: Partial<Session> = {}): Session =>
  ({ id, configId: 'cfg-new', label: id, workingDirectory: 'C:/work', model: '', color: '#89b4fa', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...over } as Session)

/** What the next start of the tab would do: open the list, start a new conversation (and how), spending both marks.
 *  'when-started' starts one only where a new session really starts (an attach keeps the conversation). */
const nextStart = (id: string) => ({ list: shouldUseResumePicker(id), fresh: takeFreshConversation(id) })

/** A hook's value, read in a mounted component. */
function hookOf<T>(use: () => T): T {
  let value!: T
  const root = createRoot(document.createElement('div'))
  act(() => root.render(React.createElement(() => { value = use(); return null })))
  return value
}

beforeEach(() => {
  kill.mockClear()
  delete (window as any).electronAPI.logsdb
  useConfigStore.setState({ configs: [NEW, OLD], groups: [] } as never)
  useSessionStore.setState({ sessions: [], activeSessionId: null } as never)
})

describe('a config with New conversation each time', () => {
  it('a start opens no list and starts a new conversation; without the switch the list opens, as before', () => {
    const launch = hookOf(() => useLaunchSessionAction())
    const on = launch(NEW)
    expect(useSessionStore.getState().getSession(on)!.alwaysNewConversation).toBe(true)
    expect(nextStart(on)).toEqual({ list: false, fresh: 'when-started' })
    const off = launch(OLD)
    expect(useSessionStore.getState().getSession(off)!.alwaysNewConversation).toBeUndefined()
    expect(nextStart(off)).toEqual({ list: true, fresh: false })
  })

  it('a start told which conversation to open opens it', () => {
    const launch = hookOf(() => useLaunchSessionAction())
    const id = launch(NEW, { resume: { uuid: '11111111-2222-3333-4444-555555555555', cwd: 'C:/work' } })
    expect(nextStart(id)).toEqual({ list: false, fresh: false })
  })

  it('a tab that comes back starts a new conversation, with or without a saved one; the switch is saved only where it is on', async () => {
    const saved = (id: string, over: Partial<SavedSession> = {}): SavedSession =>
      ({ id, configId: 'cfg-new', label: id, workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', ...over })
    const state: SessionState = {
      sessions: [
        saved('r-new', { resumeUuid: '11111111-2222-3333-4444-555555555555', resumeCwd: 'C:/work' }),
        saved('r-none'),
        saved('r-old', { configId: 'cfg-old' }),
        saved('r-gone', { configId: 'cfg-deleted', alwaysNewConversation: true }),
      ],
      activeSessionId: 'r-new',
      savedAt: 1,
    }
    await restoreSavedSessions(state, { current: true }, {})
    expect(nextStart('r-new')).toEqual({ list: false, fresh: 'when-started' })
    expect(nextStart('r-none')).toEqual({ list: false, fresh: 'when-started' })
    expect(nextStart('r-old')).toEqual({ list: true, fresh: false })
    expect(nextStart('r-gone')).toEqual({ list: false, fresh: 'when-started' })
    const written = buildSessionState().sessions
    expect(written.find((s) => s.id === 'r-gone')!.alwaysNewConversation).toBe(true)
    expect('alwaysNewConversation' in written.find((s) => s.id === 'r-old')!).toBe(false)
  })

  it('a plain Restart opens no list and starts a new conversation, and reads the config as it is now', () => {
    useSessionStore.setState({ sessions: [tab('a'), tab('b', { configId: 'cfg-old' })] } as never)
    restartSessionNow(tab('a'))
    expect(nextStart('a')).toEqual({ list: false, fresh: 'when-started' })
    restartSessionNow(tab('b', { configId: 'cfg-old' }))
    expect(nextStart('b')).toEqual({ list: true, fresh: false })
    useConfigStore.setState({ configs: [NEW, { ...OLD, alwaysNewConversation: true }] } as never)
    restartSessionNow(tab('b', { configId: 'cfg-old' }))
    expect(nextStart('b')).toEqual({ list: false, fresh: 'when-started' })
  })

  it('on another machine too: a start, a tab that comes back and a Restart are marked the same way; a Switch account New starts one at once', async () => {
    const box = { host: 'build-box', port: 22, username: 'dev', remotePath: '~' }
    const REMOTE = config('cfg-remote', { alwaysNewConversation: true, sessionType: 'ssh', sshConfig: box })
    useConfigStore.setState({ configs: [NEW, OLD, REMOTE], groups: [] } as never)
    const launch = hookOf(() => useLaunchSessionAction())
    expect(nextStart(launch(REMOTE))).toEqual({ list: false, fresh: 'when-started' })
    await restoreSavedSessions({
      sessions: [{ id: 'r-ssh', configId: 'cfg-remote', label: 'r-ssh', workingDirectory: '', color: '#89B4FA', sessionType: 'ssh', provider: 'claude', sshConfig: box, resumeUuid: '11111111-2222-3333-4444-555555555555', resumeCwd: '/home/dev' }],
      activeSessionId: 'r-ssh',
      savedAt: 1,
    } as SessionState, { current: true }, {})
    expect(nextStart('r-ssh')).toEqual({ list: false, fresh: 'when-started' })
    const remote = tab('s-ssh', { configId: 'cfg-remote', sessionType: 'ssh', sshConfig: box as never })
    useSessionStore.setState({ sessions: [remote] } as never)
    restartSessionNow(remote)
    expect(nextStart('s-ssh')).toEqual({ list: false, fresh: 'when-started' })
    restartSessionNow(remote, undefined, { freshConversation: true })
    expect(nextStart('s-ssh')).toEqual({ list: false, fresh: true })
  })

  it('Pick a conversation still offers the earlier ones; a start that only attaches keeps the conversation', () => {
    useSessionStore.setState({ sessions: [tab('a'), tab('b')] } as never)
    restartSessionNow(tab('a'), undefined, { pickConversation: true })
    expect(nextStart('a')).toEqual({ list: true, fresh: false })
    restartSessionNow(tab('b'), undefined, { attachOnly: true })
    expect(nextStart('b').fresh).toBe(false)
  })

  it('a terminal that was lost and starts again starts a new conversation, with no list', async () => {
    useSessionStore.setState({ sessions: [tab('lost-1')] } as never)
    ;(window as any).electronAPI.logsdb = { getResumeTarget: vi.fn(async () => null) }
    heldTerminalLost('lost-1')
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(kill).toHaveBeenCalledWith('lost-1', 'restart')
    expect(nextStart('lost-1')).toEqual({ list: false, fresh: 'when-started' })
  })

  it('Switch account keeps the conversation, for Claude Code', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true }, { id: 'p2', name: 'Two' }] } as never)
    useSessionStore.setState({ sessions: [tab('sw', { profileId: 'p1' })] } as never)
    const switchTo = hookOf(() => useSwitchAccount(useSessionStore.getState().getSession('sw')))
    act(() => switchTo('sw', 'p2'))
    expect(useSessionStore.getState().getSession('sw')!.profileId).toBe('p2')
    expect(kill).toHaveBeenCalledWith('sw', 'restart')
    expect(nextStart('sw').fresh).toBe(false)
  })

  it('Switch back, from the end note, keeps the conversation too', () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'One', isPrimary: true }, { id: 'p2', name: 'Two' }] } as never)
    useSessionStore.setState({ sessions: [tab('sb', { profileId: 'p1' })] } as never)
    const live = () => useSessionStore.getState().getSession('sb')!
    const switchTo = hookOf(() => useSwitchAccount(live()))
    act(() => switchTo('sb', 'p2'))
    nextStart('sb')
    kill.mockClear()
    let went = false
    act(() => { went = switchClaudeTabBack(live(), (overrides, options) => restartSessionNow(live(), overrides, options)) })
    expect(went).toBe(true)
    expect(live().profileId).toBe('p1')
    expect(kill).toHaveBeenCalledWith('sb', 'restart')
    expect(nextStart('sb').fresh).toBe(false)
  })

  it('Switch account keeps the conversation, for a Codex session', async () => {
    const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
    useProviderAccountsStore.setState({ snapshot: { providers: [], accounts: ['a1', 'a2'].map((id) => ({ id, providerId: 'codex', lifecycle: 'active', operationalState: 'ready', label: id })) } } as never)
    useSessionStore.setState({ sessions: [tab('cx', { provider: 'codex', providerAccountId: 'a1' })] } as never)
    const switchTo = hookOf(() => useSwitchAccount(useSessionStore.getState().getSession('cx')))
    await act(async () => { switchTo('cx', 'a2'); for (let i = 0; i < 8; i++) await Promise.resolve() })
    expect(kill).toHaveBeenCalledWith('cx', 'restart')
    expect(nextStart('cx').fresh).toBe(false)
  })
})
