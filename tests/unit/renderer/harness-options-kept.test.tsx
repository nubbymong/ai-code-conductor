// @vitest-environment jsdom
// A tab of an assistant whose package names no field of its own keeps its
// options in harnessOptions: taken from its config at a launch, saved, and
// given back at a restore. A tab of an assistant that names one takes none.
// Codex's own window part stands in for the assistant with no field, with that
// member taken out.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { _resetRendererProviderRegistryForTest, getRendererProvider, recordOptions, registerRendererProvider } from '../../../src/renderer/providers/core'
import { buildLaunchSession } from '../../../src/renderer/hooks/useLaunchConfig'
import { buildSessionState, restoreSavedSessions } from '../../../src/renderer/session-persistence'
import { useSessionStore, type Session } from '../../../src/renderer/stores/sessionStore'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import type { TerminalConfig } from '../../../src/renderer/stores/configStore'

const SLOT = { codex: { wind: 'north' }, 'made-up-cli': { pace: 'slow' } }

const config = (over: Partial<TerminalConfig>): TerminalConfig => ({
  id: 'c1', label: 'Maps', workingDirectory: 'C:/work', color: '#89B4FA', identityColorKey: 'blue', sessionType: 'local', provider: 'codex', harnessOptions: SLOT, ...over,
}) as TerminalConfig

/** The tab saved, and the tab as a restore of that entry gives it back to an empty window. */
async function savedAndRestored(tab: Session): Promise<{ saved: Record<string, unknown>; restored: Record<string, unknown> }> {
  useSessionStore.setState({ sessions: [tab], activeSessionId: tab.id })
  const state = buildSessionState()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  expect(await restoreSavedSessions(state, { current: false }, {})).toBe(true)
  const restored = useSessionStore.getState().sessions.find((s) => s.id === tab.id)
  return { saved: state.sessions[0] as never, restored: restored as never }
}

beforeAll(() => {
  Object.assign((window as unknown as { electronAPI: Record<string, unknown> }).electronAPI, {
    session: { save: async () => true, clear: async () => true },
    update: { restoreOutcomes: async () => [] },
    pty: { tabsComingBack: () => {}, tabsRestored: () => {}, kill: () => {} },
  })
})

beforeEach(() => {
  _resetRendererProviderRegistryForTest()
  composeRendererProviders()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: true }, isLoaded: true })
})

afterAll(() => _resetRendererProviderRegistryForTest())

/** Codex registered with no field of its own. */
function withoutAField(): void {
  const { options: _field, ...rest } = getRendererProvider('codex')
  const claude = getRendererProvider('claude')
  _resetRendererProviderRegistryForTest()
  registerRendererProvider(claude)
  registerRendererProvider(rest)
}

describe('a tab of an assistant with no field of its own', () => {
  // Mutant: leave carriedOptions out of the launch, the save or the restore.
  it('takes its config\'s options at a launch and keeps them through a save and a restore, every entry', async () => {
    withoutAField()
    const tab = buildLaunchSession(config({}))!
    expect(tab.harnessOptions).toEqual(SLOT)
    const { saved, restored } = await savedAndRestored(tab)
    expect(saved.harnessOptions).toEqual(SLOT)
    expect(restored.harnessOptions).toEqual(SLOT)
  })

  // Mutant: read the opt-out from a named assistant's field, not the tab's own options.
  it('reads its indexing opt-out from its own entry, at a launch and a restore', async () => {
    withoutAField()
    const tab = buildLaunchSession(config({ harnessOptions: { codex: { loggingEnabled: false } }, claudeOptions: { loggingEnabled: true } }))!
    expect(tab.loggingEnabled).toBe(false)
    const { restored } = await savedAndRestored(tab)
    expect(restored.loggingEnabled).toBe(false)
  })

  // Mutant: take the slot whatever it holds.
  it('takes nothing from a slot that is not a set of entries', () => {
    withoutAField()
    for (const slot of ['not an object', ['a'], 7, null]) {
      expect('harnessOptions' in buildLaunchSession(config({ harnessOptions: slot as never }))!, JSON.stringify(slot)).toBe(false)
    }
  })
})

describe('a tab of an assistant that names a field', () => {
  // Mutant: carry the slot for every assistant.
  it.each(['claude', 'codex'] as const)('%s takes no harnessOptions, at a launch, a save or a restore', async (provider) => {
    const tab = buildLaunchSession(config({ provider }))!
    expect('harnessOptions' in tab).toBe(false)
    const { saved, restored } = await savedAndRestored({ ...tab, harnessOptions: SLOT })
    expect('harnessOptions' in saved).toBe(false)
    expect('harnessOptions' in restored).toBe(false)
  })
})

describe('a field of a tab\'s record that two assistants\' options give', () => {
  /** Both assistants registered with options that give the record the same field. */
  function sharingAField(): void {
    const both = (['claude', 'codex'] as const).map((id) => getRendererProvider(id))
    _resetRendererProviderRegistryForTest()
    for (const d of both) registerRendererProvider({ ...d, options: { ...d.options!, toRecord: (o) => ({ shared: (o as { shared?: string } | undefined)?.shared }) } })
  }
  const held = { claudeOptions: { shared: 'of claude' }, codexOptions: { shared: 'of codex' } }

  // Mutant: take the assistants in the registry's order, so that the later one answers whoever's tab it is.
  it('is the answer of the tab\'s own assistant; with no provider, Claude Code\'s', () => {
    sharingAField()
    expect(recordOptions('claude', held)).toEqual({ shared: 'of claude' })
    expect(recordOptions('codex', held)).toEqual({ shared: 'of codex' })
    expect(recordOptions(undefined, held)).toEqual({ shared: 'of claude' })
  })

  it('is nothing where the tab\'s own gives nothing', () => {
    sharingAField()
    expect((recordOptions('claude', { codexOptions: held.codexOptions }) as { shared?: string }).shared).toBeUndefined()
    expect((recordOptions('codex', { claudeOptions: held.claudeOptions }) as { shared?: string }).shared).toBeUndefined()
  })
})
