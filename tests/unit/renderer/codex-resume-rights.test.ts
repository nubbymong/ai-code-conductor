// @vitest-environment jsdom
// 2.1.3-beta.42 (#852): LEAVING UNRESTRICTED. A conversation keeps its own
// permissions, so a tab moved from Unrestricted to Default would keep full
// access on the conversation it resumes. The harness's renderer package says
// what each start asks for and what the tab's record keeps of it; the record is
// saved with the tab.
import { describe, it, expect } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { getRendererProvider } from '../../../src/renderer/providers/core'
import { useSessionStore, NEW_RUN_CLEARED, type Session } from '../../../src/renderer/stores/sessionStore'
import { buildSessionState, restoreSavedSessions } from '../../../src/renderer/session-persistence'

composeRendererProviders()
const rights = getRendererProvider('codex').conversationRights!
type Opts = NonNullable<Session['codexOptions']>
const record = (permissionsPreset: Opts['permissionsPreset'], lastStartMode?: string) => ({ codexOptions: { permissionsPreset, model: 'gpt-5.5' }, ...(lastStartMode === undefined ? {} : { lastStartMode }) })
const asked = (r: object): unknown => (rights.request(r) as { codexOptions?: Opts }).codexOptions?.resumePermissions

describe('what a start asks for a resumed conversation', () => {
  it('Standard, on Default, when the last start was Unrestricted or is not known', () => {
    expect(asked(record('default', 'unrestricted'))).toBe('standard')
    expect(asked(record('default'))).toBe('standard')
    expect(rights.request(record('default', 'unrestricted'))).toEqual({ codexOptions: { permissionsPreset: 'default', model: 'gpt-5.5', resumePermissions: 'standard' } })
  })

  it('nothing after a last start on anything else, or on a named choice', () => {
    for (const last of ['default', 'standard', 'read-only', 'plan', 'auto', 'approve-for-me']) expect(asked(record('default', last)), last).toBeUndefined()
    for (const preset of ['read-only', 'standard', 'plan', 'approve-for-me', 'auto', 'unrestricted'] as const) expect(asked(record(preset, 'unrestricted')), preset).toBeUndefined()
    // A record with no options of its own gets none added.
    expect(rights.request({})).toEqual({})
  })
})

describe('what the record keeps of a start', () => {
  const kept = (last: string | undefined, given: string | undefined, attached = false, list = false) =>
    rights.keep(record('default', last), { given, attached, list })

  it('the mode main answers it gave', () => {
    expect(kept('unrestricted', 'standard')).toEqual({ lastStartMode: 'standard' })
    expect(kept(undefined, 'default')).toEqual({ lastStartMode: 'default' })
    expect(kept('default', 'unrestricted')).toEqual({ lastStartMode: 'unrestricted' })
    expect(kept('standard', undefined)).toEqual({})
  })

  it('a start that may only have attached to a running session changes nothing, unless it names Unrestricted', () => {
    for (const last of [undefined, 'unrestricted', 'standard']) expect(kept(last, 'default', true), String(last)).toEqual({})
    expect(kept('standard', 'unrestricted', true)).toEqual({ lastStartMode: 'unrestricted' })
  })

  it('a start from the list of conversations does not clear an Unrestricted it may not have resumed', () => {
    expect(kept('unrestricted', 'default', false, true)).toEqual({})
    expect(kept(undefined, 'default', false, true)).toEqual({ lastStartMode: 'default' })
    expect(kept('standard', 'default', false, true)).toEqual({ lastStartMode: 'default' })
  })

  it('once: after the start that gave Standard, the next asks nothing', () => {
    const first = record('default', 'unrestricted')
    expect(asked(first)).toBe('standard')
    const after = { ...first, ...rights.keep(first, { given: 'standard', attached: false, list: false }) }
    expect(asked(after)).toBeUndefined()
  })
})

describe('the record is saved with the tab', () => {
  const tab = (over: Partial<Session>): Session => ({
    id: 'codex-1', label: 'Codex', workingDirectory: 'C:/work', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'local',
    provider: 'codex', codexOptions: { permissionsPreset: 'default' }, ...over,
  } as Session)

  it('saved, brought back, and kept by a Restart', async () => {
    useSessionStore.setState({ sessions: [tab({ lastStartMode: 'unrestricted' })], activeSessionId: 'codex-1', isRestoring: false })
    const state = buildSessionState()
    expect(state.sessions[0].lastStartMode).toBe('unrestricted')
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { session: { save: async () => true }, logsdb: { getResumeTarget: async () => null }, pty: { tabsRestored: () => {}, tabsComingBack: () => {} } }
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true })
    await restoreSavedSessions(state, { current: true }, {})
    expect(useSessionStore.getState().sessions[0].lastStartMode).toBe('unrestricted')
    expect(NEW_RUN_CLEARED).not.toHaveProperty('lastStartMode')
  })

  it('a tab with none saves none', () => {
    useSessionStore.setState({ sessions: [tab({})], activeSessionId: 'codex-1', isRestoring: false })
    expect(buildSessionState().sessions[0]).not.toHaveProperty('lastStartMode')
  })
})
