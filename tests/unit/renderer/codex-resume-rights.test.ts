// @vitest-environment jsdom
// 2.1.3-beta.42 (#852): THE APP TAKES BACK THE FULL ACCESS IT GAVE. A resumed
// Codex conversation can keep full access, so a tab's record holds whether the
// app ever gave it any, and a start on Default then asks that the conversation
// it resumes go on as Standard. The harness's renderer package says, once
// before each start, what the start asks for and what the record keeps.
import { describe, it, expect, beforeAll } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { getRendererProvider } from '../../../src/renderer/providers/core'
import { useSessionStore, NEW_RUN_CLEARED, type Session } from '../../../src/renderer/stores/sessionStore'
import { buildSessionState, restoreSavedSessions, closeDeclinedTabs } from '../../../src/renderer/session-persistence'
import { buildLaunchSession } from '../../../src/renderer/hooks/useLaunchConfig'
import { useRemoteMachines, type RemoteMachines } from '../../../src/renderer/components/machines/useRemoteMachines'
import { useStatuslineSubscription } from '../../../src/renderer/hooks/useStatuslineSubscription'
import { useDetachedRemotesStore } from '../../../src/renderer/stores/detachedRemotesStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { buildDetachedRemote } from '../../../src/renderer/utils/detachedRemotes'
import type { TerminalConfig } from '../../../src/renderer/stores/configStore'
import type { DetachedRemote } from '../../../src/shared/types'
import type { SavedSession, SessionState } from '../../../src/renderer/types/electron'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

composeRendererProviders()
const rights = getRendererProvider('codex').conversationRights!
type Opts = NonNullable<Session['codexOptions']>
const record = (permissionsPreset: Opts['permissionsPreset'], fullAccessGiven?: boolean) => ({ codexOptions: { permissionsPreset, model: 'gpt-5.5' }, ...(fullAccessGiven === undefined ? {} : { fullAccessGiven }) })
const asked = (r: object, list = false): unknown => (rights(r, list).request as { codexOptions?: Opts }).codexOptions?.resumePermissions
const NAMED = ['read-only', 'standard', 'plan', 'approve-for-me', 'auto', 'unrestricted'] as const

describe('what the record keeps of a start', () => {
  it('yes for a start on Unrestricted, from the list or not', () => {
    for (const list of [false, true]) {
      expect(rights(record('unrestricted'), list).keep, String(list)).toEqual({ fullAccessGiven: true })
      expect(rights(record('unrestricted', false), list).keep, String(list)).toEqual({ fullAccessGiven: true })
    }
  })

  it('a yes stays a yes, whatever the tab starts on next', () => {
    for (const preset of ['default', ...NAMED] as const) expect(rights(record(preset, true), false).keep, preset).toEqual({ fullAccessGiven: true })
  })

  it('no while the app has given none', () => {
    for (const preset of ['default', 'read-only', 'standard', 'plan', 'approve-for-me', 'auto'] as const) {
      expect(rights(record(preset), false).keep, preset).toEqual({ fullAccessGiven: false })
      expect(rights(record(preset, false), true).keep, preset).toEqual({ fullAccessGiven: false })
    }
  })
})

describe('what a start asks for the conversation it resumes', () => {
  it('Standard on Default, at every start of a tab the app gave full access', () => {
    const given = record('default', true)
    const first = rights(given, false)
    expect(first.request).toEqual({ codexOptions: { permissionsPreset: 'default', model: 'gpt-5.5', resumePermissions: 'standard' } })
    expect(asked({ ...given, ...first.keep })).toBe('standard')
  })

  it('Standard on Default for a start from the list, which says for itself which conversations take it', () => {
    expect(asked(record('default'), true)).toBe('standard')
    expect(asked(record('default', false), true)).toBe('standard')
  })

  it('nothing on Default otherwise, and nothing on a named choice', () => {
    expect(asked(record('default'))).toBeUndefined()
    expect(asked(record('default', false))).toBeUndefined()
    for (const preset of NAMED) {
      expect(asked(record(preset, true)), preset).toBeUndefined()
      expect(asked(record(preset, true), true), preset).toBeUndefined()
    }
    // A record with no options of its own gets none added.
    expect(rights({}, true).request).toEqual({})
  })
})

describe('a pick that was given the resume words', () => {
  const on = (sessionType: 'local' | 'ssh', preset: Opts['permissionsPreset'], fullAccessGiven?: boolean) => ({ ...record(preset, fullAccessGiven), sessionType })

  it('on another machine, where every pick on Default takes them, leaves a yes before the start', () => {
    const first = rights(on('ssh', 'default'), true)
    expect(first.keep).toEqual({ fullAccessGiven: true })
    // A later Restart of the tab, without the list, asks again.
    expect(asked({ ...on('ssh', 'default'), ...first.keep })).toBe('standard')
  })

  it('on this computer is decided by the list, pick by pick, so the start leaves the record as it was', () => {
    expect(rights(on('local', 'default'), true).keep).toEqual({ fullAccessGiven: false })
    for (const preset of NAMED) expect(rights(on('ssh', preset), true).keep, preset).toEqual({ fullAccessGiven: preset === 'unrestricted' })
  })

  it('a Restart of a tab on Default whose user chose full access in Codex asks nothing', () => {
    for (const sessionType of ['local', 'ssh'] as const) expect(asked(on(sessionType, 'default', false)), sessionType).toBeUndefined()
  })

  it('is kept by the tab when the list says so, and by nothing else', () => {
    let toWindow: ((p: unknown) => void) | null = null
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { statusline: { onUpdate: (fn: (p: unknown) => void) => { toWindow = fn; return () => { toWindow = null } } } }
    useSessionStore.setState({ sessions: [{ id: 'codex-1', provider: 'codex', sessionType: 'local', codexOptions: { permissionsPreset: 'default' } } as unknown as Session] })
    const Host = () => { useStatuslineSubscription('codex-1'); return null }
    const root = createRoot(document.createElement('div'))
    act(() => { root.render(React.createElement(Host)) })
    for (const other of [false, 'yes', 1]) {
      act(() => { toWindow!({ sessionId: 'codex-1', fullAccessGiven: other }) })
      expect(useSessionStore.getState().sessions[0].fullAccessGiven, String(other)).toBeUndefined()
    }
    act(() => { toWindow!({ sessionId: 'codex-1', fullAccessGiven: true }) })
    expect(useSessionStore.getState().sessions[0].fullAccessGiven).toBe(true)
    // So its Restart asks for Standard.
    expect(asked(useSessionStore.getState().sessions[0])).toBe('standard')
    act(() => { root.unmount() })
  })
})

// 2.1.3-beta.44: main says a session is on a setup token beside its binding; the tab keeps it, and its Restart lets go of it.
describe('main\'s word that a session is on a setup token', () => {
  it('is kept by the tab until its next start', () => {
    let toWindow: ((p: unknown) => void) | null = null
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { statusline: { onUpdate: (fn: (p: unknown) => void) => { toWindow = fn; return () => { toWindow = null } } } }
    useSessionStore.setState({ sessions: [{ id: 'cl-1', provider: 'claude', sessionType: 'ssh' } as unknown as Session] })
    const Host = () => { useStatuslineSubscription('cl-1'); return null }
    const root = createRoot(document.createElement('div'))
    act(() => { root.render(React.createElement(Host)) })
    act(() => { toWindow!({ sessionId: 'cl-1', remoteTokenSignIn: true }) })
    expect(useSessionStore.getState().sessions[0].tokenSignIn).toBe(true)
    act(() => { toWindow!({ sessionId: 'cl-1', model: 'x' }) })
    expect(useSessionStore.getState().sessions[0].tokenSignIn).toBe(true)
    expect(NEW_RUN_CLEARED).toHaveProperty('tokenSignIn', undefined)
    act(() => { toWindow!({ sessionId: 'cl-1', remoteTokenSignIn: false }) })
    expect(useSessionStore.getState().sessions[0].tokenSignIn).toBe(false)
    act(() => { root.unmount() })
  })
})

describe('the record is saved with the tab', () => {
  const tab = (over: Partial<Session>): Session => ({
    id: 'codex-1', label: 'Codex', workingDirectory: 'C:/work', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'local',
    provider: 'codex', codexOptions: { permissionsPreset: 'default' }, ...over,
  } as Session)
  const restore = async (over: Record<string, unknown>): Promise<Session> => {
    useSessionStore.setState({ sessions: [tab({})], activeSessionId: 'codex-1', isRestoring: false })
    const state = buildSessionState()
    state.sessions = [{ ...state.sessions[0], ...over } as SavedSession]
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { session: { save: async () => true }, logsdb: { getResumeTarget: async () => null }, pty: { tabsRestored: () => {}, tabsComingBack: () => {} } }
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true })
    await restoreSavedSessions(state, { current: true }, {})
    return useSessionStore.getState().sessions[0]
  }

  it('saved as it stands, and kept by a Restart', () => {
    for (const given of [true, false]) {
      useSessionStore.setState({ sessions: [tab({ fullAccessGiven: given })], activeSessionId: 'codex-1', isRestoring: false })
      expect(buildSessionState().sessions[0].fullAccessGiven).toBe(given)
    }
    expect(NEW_RUN_CLEARED).not.toHaveProperty('fullAccessGiven')
    useSessionStore.setState({ sessions: [tab({})], activeSessionId: 'codex-1', isRestoring: false })
    expect(buildSessionState().sessions[0]).not.toHaveProperty('fullAccessGiven')
  })

  it('a saved yes or no is brought back as it is', async () => {
    expect((await restore({ fullAccessGiven: true })).fullAccessGiven).toBe(true)
    expect((await restore({ fullAccessGiven: false })).fullAccessGiven).toBe(false)
    expect((await restore({ fullAccessGiven: false, codexOptions: { permissionsPreset: 'unrestricted' } })).fullAccessGiven).toBe(false)
  })

  it('a tab an earlier version saved is a yes when it is saved on Unrestricted, else a no', async () => {
    expect((await restore({ codexOptions: { permissionsPreset: 'unrestricted' } })).fullAccessGiven).toBe(true)
    for (const preset of ['default', 'read-only', 'standard', 'auto'] as const) {
      expect((await restore({ codexOptions: { permissionsPreset: preset } })).fullAccessGiven, preset).toBe(false)
    }
  })

  it('any other saved value is a yes', async () => {
    for (const other of ['standard', 'no', 0, 1, null, {}]) {
      expect((await restore({ fullAccessGiven: other })).fullAccessGiven, JSON.stringify(other)).toBe(true)
    }
  })

  it('a tab with no Codex options is given no record', async () => {
    const back = await restore({ provider: 'claude', codexOptions: undefined })
    expect(back).not.toHaveProperty('fullAccessGiven')
  })

  it('a preset the run was started with is brought back only where it is one of the choices', async () => {
    for (const other of ['nonsense', 'Unrestricted', 1, {}, '']) {
      expect(await restore({ launchedCodexPreset: other }), JSON.stringify(other)).not.toHaveProperty('launchedCodexPreset')
    }
    for (const preset of ['default', ...NAMED]) expect((await restore({ launchedCodexPreset: preset })).launchedCodexPreset).toBe(preset)
  })

  it('the preset the run was started with is saved and brought back, for a session that is kept', async () => {
    useSessionStore.setState({ sessions: [tab({ launchedCodexPreset: 'unrestricted' })], activeSessionId: 'codex-1', isRestoring: false })
    expect(buildSessionState().sessions[0].launchedCodexPreset).toBe('unrestricted')
    expect((await restore({ launchedCodexPreset: 'unrestricted' })).launchedCodexPreset).toBe('unrestricted')
    useSessionStore.setState({ sessions: [tab({})], activeSessionId: 'codex-1', isRestoring: false })
    expect(buildSessionState().sessions[0]).not.toHaveProperty('launchedCodexPreset')
  })

  // #847: a machine's tab is told the version its last Check read by its connection; null says none was read.
  it("a status that tells the run's version sets it, a null clears it, and one that says nothing leaves it", () => {
    let toWindow: ((p: unknown) => void) | null = null
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { statusline: { onUpdate: (fn: (p: unknown) => void) => { toWindow = fn; return () => { toWindow = null } } } }
    useSessionStore.setState({ sessions: [{ id: 'codex-1', provider: 'codex', sessionType: 'ssh', launchedCliVersion: '0.160.0' } as unknown as Session] })
    const Host = () => { useStatuslineSubscription('codex-1'); return null }
    const root = createRoot(document.createElement('div'))
    act(() => { root.render(React.createElement(Host)) })
    const told = (patch: Record<string, unknown>) => { act(() => { toWindow!({ sessionId: 'codex-1', ...patch }) }); return useSessionStore.getState().sessions[0].launchedCliVersion }
    expect(told({ modelName: 'gpt-5.5' })).toBe('0.160.0')
    expect(told({ cliVersion: '0.179.0' })).toBe('0.179.0')
    expect(told({ cliVersion: null })).toBeUndefined()
    act(() => { root.unmount() })
  })

  // #847: the version the run was started with is the tab's too, so a session kept through an app update is typed to as it
  // was started, whatever is installed now.
  it('the version the run was started with is saved and brought back, only in a version\'s own shape', async () => {
    useSessionStore.setState({ sessions: [tab({ launchedCliVersion: '0.160.0' })], activeSessionId: 'codex-1', isRestoring: false })
    expect(buildSessionState().sessions[0].launchedCliVersion).toBe('0.160.0')
    expect((await restore({ launchedCliVersion: '0.179.0-alpha.2' })).launchedCliVersion).toBe('0.179.0-alpha.2')
    for (const other of ['', 'latest', '1.2', '0.179.0; rm', 179, {}]) expect(await restore({ launchedCliVersion: other }), JSON.stringify(other)).not.toHaveProperty('launchedCliVersion')
  })

})

// A tab left on a machine lives on as a card, and the tab made from the card is
// the same tab to the user: it starts with what the card says.
describe('the card of a tab on a machine', () => {
  const SSH = { host: 'pi.local', port: 22, username: 'dev', remotePath: '~/work' }
  const DID = '0123456789abcdef0123456789abcdef'
  const cfg = (permissionsPreset: Opts['permissionsPreset']) => ({
    id: 'cfg-1', label: 'Pi', workingDirectory: '', color: '#89B4FA', sessionType: 'ssh', provider: 'codex', codexOptions: { permissionsPreset }, sshConfig: SSH,
  }) as unknown as TerminalConfig
  const cardOf = (over: Partial<Session>): DetachedRemote => buildDetachedRemote({
    id: 'codex-1', configId: 'cfg-1', label: 'Pi', sessionType: 'ssh', sshConfig: SSH, provider: 'codex', codexOptions: { permissionsPreset: 'default' }, ...over,
  } as Session, 5)!
  const born = (preset: Opts['permissionsPreset'], card: DetachedRemote): Session => buildLaunchSession(cfg(preset), {
    sessionId: card.sessionId, reconnect: true, ...(card.fullAccessGiven === undefined ? {} : { fullAccessGiven: card.fullAccessGiven }),
  })!
  // A Codex config starts only with Codex on.
  beforeAll(() => { useSettingsStore.setState((s) => ({ settings: { ...s.settings, codexEnabled: true } })) })

  it('a plain new launch of a config on Default starts with no yes, and a start of that tab on Default asks for nothing', () => {
    const tab = buildLaunchSession(cfg('default'))!
    expect(tab).not.toHaveProperty('fullAccessGiven')
    expect(asked(tab)).toBeUndefined()
    expect(asked({ ...tab, ...rights(tab, false).keep })).toBeUndefined()
  })

  it('is written with the tab record\'s yes or no, and the tab made from it starts with it', () => {
    for (const given of [true, false]) {
      const card = cardOf({ fullAccessGiven: given })
      expect(card.fullAccessGiven).toBe(given)
      const tab = born('default', card)
      expect(tab.fullAccessGiven).toBe(given)
      expect(asked(tab)).toBe(given ? 'standard' : undefined)
    }
  })

  it('with none, as an earlier version wrote it, the tab made from it starts with a yes, so a start on Default goes on as Standard', () => {
    const none = cardOf({})
    expect(none).not.toHaveProperty('fullAccessGiven')
    for (const preset of ['default', 'unrestricted', 'standard'] as const) expect(born(preset, none).fullAccessGiven, preset).toBe(true)
    expect(rights(born('default', none), false).keep).toEqual({ fullAccessGiven: true })
    expect(asked(born('default', none))).toBe('standard')
  })

  it('a tab with no Codex options made from a card is given no record', () => {
    const other = { id: 'cfg-2', label: 'Pi', workingDirectory: '', color: '#89B4FA', sessionType: 'ssh', provider: 'claude', sshConfig: SSH } as unknown as TerminalConfig
    expect(buildLaunchSession(other, { sessionId: 'claude-1', reconnect: true })!).not.toHaveProperty('fullAccessGiven')
  })

  it('with any other value is a yes', () => {
    for (const other of ['standard', 'no', 0, null, {}]) {
      const tab = born('default', { ...cardOf({}), fullAccessGiven: other as never })
      expect(rights(tab, false).keep, JSON.stringify(other)).toEqual({ fullAccessGiven: true })
      expect(asked(tab), JSON.stringify(other)).toBe('standard')
    }
  })

  it('made for a saved tab the user does not open again says what that record means', () => {
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { pty: { kill: async () => true } }
    for (const [preset, yes] of [['unrestricted', true], ['default', false]] as const) {
      useDetachedRemotesStore.setState({ entries: [] })
      useSessionStore.setState({ sessions: [], activeSessionId: null })
      closeDeclinedTabs({
        activeSessionId: null,
        sessions: [{ id: 'codex-9', configId: 'cfg-1', label: 'Pi', workingDirectory: '', color: '#89B4FA', sessionType: 'ssh', sshConfig: SSH, provider: 'codex', codexOptions: { permissionsPreset: preset }, remoteVia: 'helper', remoteDid: DID }],
      } as unknown as SessionState, 5)
      expect(useDetachedRemotesStore.getState().entries[0]?.fullAccessGiven, preset).toBe(yes)
    }
  })

  it('is what Re-attach on the Machines page makes its tab from', async () => {
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { machines: {}, session: { save: async () => true } }
    let machines: RemoteMachines | null = null
    const Host = () => { machines = useRemoteMachines(false); return null }
    const root = createRoot(document.createElement('div'))
    act(() => { root.render(React.createElement(Host)) })
    for (const given of [true, false]) {
      useSessionStore.setState({ sessions: [], activeSessionId: null })
      useDetachedRemotesStore.setState({ entries: [cardOf({ fullAccessGiven: given })] })
      act(() => { machines!.reattachKept(DID, { config: cfg('default'), session: { appSessionId: 'codex-1' } } as never) })
      expect(useSessionStore.getState().sessions[0]?.fullAccessGiven, String(given)).toBe(given)
    }
    act(() => { root.unmount() })
  })

  it('Re-attach for a session this computer keeps no card of starts with a yes', () => {
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { machines: {}, session: { save: async () => true } }
    let machines: RemoteMachines | null = null
    const Host = () => { machines = useRemoteMachines(false); return null }
    const root = createRoot(document.createElement('div'))
    act(() => { root.render(React.createElement(Host)) })
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useDetachedRemotesStore.setState({ entries: [] })
    act(() => { machines!.reattachKept(DID, { config: cfg('default'), session: { appSessionId: 'codex-1' } } as never) })
    const tab = useSessionStore.getState().sessions[0]
    expect(tab?.fullAccessGiven).toBe(true)
    expect(asked(tab!)).toBe('standard')
    act(() => { root.unmount() })
  })
})
