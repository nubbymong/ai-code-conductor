// @vitest-environment jsdom
// 2.1.3-beta.42 (#852): THE APP TAKES BACK THE FULL ACCESS IT GAVE. A resumed
// Codex conversation can keep full access, so a tab's record holds whether the
// app ever gave it any, and a start on Default then asks that the conversation
// it resumes go on as Standard. The harness's renderer package says, once
// before each start, what the start asks for and what the record keeps.
import { describe, it, expect } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { getRendererProvider } from '../../../src/renderer/providers/core'
import { useSessionStore, NEW_RUN_CLEARED, type Session } from '../../../src/renderer/stores/sessionStore'
import { buildSessionState, restoreSavedSessions } from '../../../src/renderer/session-persistence'
import type { SavedSession } from '../../../src/renderer/types/electron'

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

  it('the preset the run was started with is saved and brought back, for a session that is kept', async () => {
    useSessionStore.setState({ sessions: [tab({ launchedCodexPreset: 'unrestricted' })], activeSessionId: 'codex-1', isRestoring: false })
    expect(buildSessionState().sessions[0].launchedCodexPreset).toBe('unrestricted')
    expect((await restore({ launchedCodexPreset: 'unrestricted' })).launchedCodexPreset).toBe('unrestricted')
    useSessionStore.setState({ sessions: [tab({})], activeSessionId: 'codex-1', isRestoring: false })
    expect(buildSessionState().sessions[0]).not.toHaveProperty('launchedCodexPreset')
  })

})
