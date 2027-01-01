// @vitest-environment jsdom
// rc.14 review F14: a session's transcript-indexing opt-out
// must survive Save -> relaunch -> restore.
//
// The serializer packed every other Claude option into `claudeOptions` but not
// `loggingEnabled`; restore read the missing field as undefined, and the
// run-registration gate treats undefined as "enabled" (global setting wins).
// So a session launched with indexing OFF came back indexed. The restore
// mapper already reads `claude?.loggingEnabled`; the serializer is the fix,
// and this test walks the whole chain: store -> serialize -> JSON -> the gate.
import { describe, it, expect, beforeEach } from 'vitest'
// The window's providers, composed as the app composes them at load: each one's options are its own part's.
import '../../../src/renderer/providers/compose-at-load'
import { buildSessionState, restoreSavedSessions } from '../../../src/renderer/session-persistence'
import { buildLaunchSession } from '../../../src/renderer/hooks/useLaunchConfig'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { loggingOption } from '../../../src/renderer/providers/core'
import { shouldRegisterRun } from '../../../src/main/logging/should-register-run'

function seed(loggingEnabled: boolean | undefined) {
  useSessionStore.setState({
    sessions: [{
      id: 's1',
      label: 'local claude',
      provider: 'claude',
      sessionType: 'local',
      workingDirectory: 'C:\\work',
      createdAt: Date.now(),
      loggingEnabled,
    } as never],
    activeSessionId: 's1',
  } as never)
}

/** What App.tsx's restore does with the saved record: read from claudeOptions. */
function restoredLoggingEnabled(): boolean | undefined {
  const roundTripped = JSON.parse(JSON.stringify(buildSessionState()))
  const saved = roundTripped.sessions[0]
  expect(saved).toBeTruthy()
  return saved.claudeOptions?.loggingEnabled
}

beforeEach(() => {
  useSessionStore.setState({ sessions: [], activeSessionId: null } as never)
})

describe('session save/restore keeps the indexing opt-out', () => {
  it('REGRESSION: explicit false survives the round trip and the gate refuses to register the run', () => {
    seed(false)
    const restored = restoredLoggingEnabled()
    expect(restored).toBe(false)
    expect(shouldRegisterRun(
      { provider: 'claude', shellOnly: false, ssh: false, isAsk: false, loggingEnabled: restored },
      { loggingEnabled: true },
    )).toBe(false)
  })

  it('explicit true survives and registers', () => {
    seed(true)
    const restored = restoredLoggingEnabled()
    expect(restored).toBe(true)
    expect(shouldRegisterRun(
      { provider: 'claude', shellOnly: false, ssh: false, isAsk: false, loggingEnabled: restored },
      { loggingEnabled: true },
    )).toBe(true)
  })

  it('unspecified stays unspecified: the global setting decides, as before', () => {
    seed(undefined)
    const restored = restoredLoggingEnabled()
    expect(restored).toBeUndefined()
    expect(shouldRegisterRun(
      { provider: 'claude', shellOnly: false, ssh: false, isAsk: false, loggingEnabled: restored },
      { loggingEnabled: true },
    )).toBe(true)
    expect(shouldRegisterRun(
      { provider: 'claude', shellOnly: false, ssh: false, isAsk: false, loggingEnabled: restored },
      { loggingEnabled: false },
    )).toBe(false)
  })
})

// A Terminal only entry that names an assistant this version does not have still
// starts, as a plain terminal. Its indexing opt-out is read from claudeOptions.
describe('an entry that names an assistant the app does not have', () => {
  const entry = { label: 'Maps', workingDirectory: 'C:\\work', color: '#89B4FA', identityColorKey: 'blue', sessionType: 'local', shellOnly: true, provider: 'kite', claudeOptions: { loggingEnabled: false } }

  // Mutant: an assistant that is not registered answers nothing.
  it('keeps its opt-out on the tab its config starts', () => {
    expect(buildLaunchSession({ id: 'c1', ...entry } as never)?.loggingEnabled).toBe(false)
  })

  // Mutants: a name that is also a member of every object, or one that is no text, is taken for an assistant of the app.
  it('is read the same way whatever it names', () => {
    for (const provider of ['Claude', 'claude ', '__proto__', 'constructor', 5, 0, false, '', {}]) {
      expect(loggingOption(provider as never, { ...entry, provider }), JSON.stringify(provider)).toBe(false)
    }
  })

  // Mutant: the same, at a restore.
  it('keeps its opt-out on the tab a saved entry gives back', async () => {
    Object.assign((window as unknown as { electronAPI: Record<string, unknown> }).electronAPI, {
      session: { save: async () => true, clear: async () => true },
      update: { restoreOutcomes: async () => [] },
      pty: { tabsComingBack: () => {}, tabsRestored: () => {}, kill: () => {} },
    })
    expect(await restoreSavedSessions({ sessions: [{ id: 'sh', ...entry }], activeSessionId: 'sh', savedAt: 1 } as never, { current: false }, {})).toBe(true)
    expect(useSessionStore.getState().sessions.find((x) => x.id === 'sh')?.loggingEnabled).toBe(false)
  })
})

// A config and a saved tab with no provider are Claude Code's.
describe('an entry that names no assistant', () => {
  const entry = { label: 'Maps', workingDirectory: 'C:\\work', color: '#89B4FA', identityColorKey: 'blue', sessionType: 'local', claudeOptions: { loggingEnabled: false } }

  // Mutants: no provider reads, saves or restores as no assistant's.
  it('keeps its opt-out from its config, through a save, and on the tab a restore gives back', async () => {
    Object.assign((window as unknown as { electronAPI: Record<string, unknown> }).electronAPI, {
      session: { save: async () => true, clear: async () => true },
      update: { restoreOutcomes: async () => [] },
      pty: { tabsComingBack: () => {}, tabsRestored: () => {}, kill: () => {} },
    })
    const tab = buildLaunchSession({ id: 'c2', ...entry } as never)!
    expect(tab.loggingEnabled).toBe(false)
    useSessionStore.setState({ sessions: [tab], activeSessionId: tab.id } as never)
    const state = JSON.parse(JSON.stringify(buildSessionState()))
    expect(state.sessions[0].claudeOptions?.loggingEnabled).toBe(false)
    useSessionStore.setState({ sessions: [], activeSessionId: null } as never)
    expect(await restoreSavedSessions(state, { current: false }, {})).toBe(true)
    expect(useSessionStore.getState().sessions.find((x) => x.id === tab.id)?.loggingEnabled).toBe(false)
  })
})
