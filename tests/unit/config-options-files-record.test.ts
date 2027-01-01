// @vitest-environment jsdom
/**
 * The options of a config and of a saved tab, as the app's own functions load
 * and save them: main's config-manager and session-state, the window's config
 * store, the launch of a config (hooks/useLaunchConfig buildLaunchSession),
 * the tab list (session-persistence) and the start's check
 * (sanitize-restored-spawn-options). The inputs and every output are fixtures
 * (tests/fixtures/config-options), compared byte for byte.
 *
 * The files hold each assistant's options with every option set, absent, at
 * its default and at a wrong value, a plain terminal, an entry of an assistant
 * this version does not have, and fields it does not know.
 *
 * A change that is meant to change what is written takes the record again with
 * CCC_WRITE_RECORD=1, and the difference is read.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionState } from '../../src/shared/types'
import type { Session } from '../../src/renderer/stores/sessionStore'
import type { TerminalConfig } from '../../src/renderer/stores/configStore'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'config-options-'))
const CONFIG = path.join(TMP, 'CONFIG')
vi.mock('../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => TMP, registerSetupHandlers: vi.fn() }))
// Writes only: nothing here changes who can read a folder.
vi.mock('../../src/main/account-profiles', async (importOriginal) => {
  const disk = await import('fs')
  return {
    ...(await importOriginal<typeof import('../../src/main/account-profiles')>()),
    atomicWriteSecure: (file: string, data: string) => { disk.writeFileSync(file, data) },
    mkdirSecure: (dir: string) => { disk.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => true,
    hardenCredentialDirForWrite: () => true,
    hardenCredentialDirOffThread: async () => true,
    hardenCredentialFile: () => undefined,
    forgetHardenedDir: () => undefined,
  }
})
vi.mock('../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/debug-logger')>()),
  logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(),
}))

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/config-options')
const input = (name: string) => fs.readFileSync(path.join(FIXTURES, name), 'utf8')
/** Holds `text` to the recorded file of this name. */
function held(name: string, text: string): void {
  const file = path.join(FIXTURES, 'record', name)
  if (process.env.CCC_WRITE_RECORD === '1') { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
  expect(text, name).toBe(fs.readFileSync(file, 'utf8'))
}
/** A value as text, a key whose value is undefined shown as one: a patch with
 *  such a key clears the field it is merged into, and one without it does not. */
const show = (v: unknown): string => JSON.stringify(v, (_k, x) => (x === undefined ? '<undefined>' : x), 1)
const onDisk = (name: string) => fs.readFileSync(path.join(CONFIG, name), 'utf8')

const written: Promise<unknown>[] = []
const main = await import('../../src/main/config-manager')
const tabs = await import('../../src/main/session-state')
const { sanitizeRestoredSpawnOptions } = await import('../../src/main/sanitize-restored-spawn-options')
// What main keeps and checks of each assistant's options is its package's: the two the app ships, composed as the app composes them.
const { composeProviders } = await import('../../src/main/providers/compose')
composeProviders()
;(window as unknown as Record<string, unknown>).electronAPI = {
  config: { save: (key: string, data: unknown) => { const p = Promise.resolve(main.saveConfig(key as never, structuredClone(data))); written.push(p); return p } },
  session: { save: async (state: SessionState) => tabs.saveSessionState(structuredClone(state)), clear: async () => true },
  pty: { tabsRestored: () => undefined, tabsComingBack: () => undefined },
}
const { composeRendererProviders } = await import('../../src/renderer/providers')
const { useConfigStore } = await import('../../src/renderer/stores/configStore')
const { useSessionStore } = await import('../../src/renderer/stores/sessionStore')
const { useSettingsStore } = await import('../../src/renderer/stores/settingsStore')
const { buildLaunchSession } = await import('../../src/renderer/hooks/useLaunchConfig')
const { restoreSavedSessions, buildSessionState } = await import('../../src/renderer/session-persistence')
const { flushPendingConfigSaves } = await import('../../src/renderer/utils/config-saver')
composeRendererProviders()

/** The options the window hands the start for a session (TerminalView). */
const startOf = (s: Session) => ({
  cwd: s.workingDirectory, shellOnly: s.shellOnly, provider: s.provider,
  legacyVersion: s.legacyVersion, effortLevel: s.effortLevel, permissionMode: s.permissionMode, extraArgs: s.extraArgs,
  disableAutoMemory: s.disableAutoMemory, enableCodexReview: s.enableCodexReview, loggingEnabled: s.loggingEnabled,
  model: s.model, codexOptions: s.codexOptions,
})
/** What the start's check makes of each session's options, and what it says. */
function starts(sessions: readonly Session[]): string {
  return sessions.map((s) => {
    const said: string[] = []
    let out: unknown
    try {
      out = sanitizeRestoredSpawnOptions(startOf(s), (m) => said.push(m), { extraArgsLeftOut: (why) => said.push(`left out: ${why}`) })
    } catch (err) {
      out = `threw: ${(err as Error).message}`
    }
    return `== ${s.id}\n${show(out)}\n${said.join('\n')}`
  }).join('\n')
}

async function loadConfigs(): Promise<TerminalConfig[]> {
  const loaded = main.loadAllConfig()
  expect(loaded.failedKeys).toEqual([])
  return loaded.data.configs as TerminalConfig[]
}
/** The window takes the list and writes it back, as a change of one config does. */
async function saveFromTheWindow(configs: TerminalConfig[]): Promise<string> {
  useConfigStore.getState().hydrate(configs, [])
  useConfigStore.getState().updateConfig(configs[0].id, {})
  await flushPendingConfigSaves()
  await Promise.all(written.splice(0))
  return onDisk('configs.json')
}
async function restore(state: SessionState): Promise<Session[]> {
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  expect(await restoreSavedSessions(state, { current: true }, {})).toBe(true)
  return useSessionStore.getState().sessions
}

beforeAll(() => {
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, claudeEnabled: true, codexEnabled: true } }))
  fs.mkdirSync(CONFIG, { recursive: true })
})
afterAll(() => { vi.restoreAllMocks(); fs.rmSync(TMP, { recursive: true, force: true }) })

describe('a config file with every kind of option', () => {
  it('is loaded, saved by the window and loaded and saved again to the same bytes', async () => {
    fs.writeFileSync(path.join(CONFIG, 'configs.json'), input('configs.json'))
    const first = await loadConfigs()
    // One file for the load and for the window's save: the save changes no byte.
    held('configs.written.json', onDisk('configs.json'))
    held('configs.read.txt', show(first))
    held('configs.written.json', await saveFromTheWindow(first))

    const second = await loadConfigs()
    held('configs.read.txt', show(second))
    held('configs.written.json', await saveFromTheWindow(second))
  })

  it('each config launches, is saved as a tab and starts as recorded', async () => {
    fs.writeFileSync(path.join(CONFIG, 'configs.json'), input('configs.json'))
    const configs = await loadConfigs()
    const sessions: Session[] = []
    const launched = configs.map((c) => {
      const s = buildLaunchSession(c, { sessionId: `tab-${c.id}` })
      if (s) sessions.push(s)
      return `== ${c.id}\n${show(s)}`
    })
    held('launched.txt', launched.join('\n'))

    useSessionStore.setState({ sessions, activeSessionId: sessions[0].id })
    const state = buildSessionState()
    held('launched.tabs.txt', show(state.sessions))
    expect(tabs.saveSessionState(structuredClone(state))).toBe(true)
    held('launched.session-state.json', onDisk('session-state.json'))
    held('launched.starts.txt', starts(sessions))
  })
})

describe('a saved-tabs file with every kind of option', () => {
  it('is loaded, restored and saved, then loaded and saved again to the same bytes', async () => {
    fs.writeFileSync(path.join(CONFIG, 'session-state.json'), input('session-state.json'))
    const first = tabs.loadSessionState()!
    held('tabs.loaded.json', onDisk('session-state.json'))
    held('tabs.read.txt', show(first))
    const restored = await restore(first)
    held('tabs.saved.json', onDisk('session-state.json'))
    held('tabs.restored.txt', show(restored))
    held('tabs.starts.txt', starts(restored))

    const second = tabs.loadSessionState()!
    held('tabs.loaded-again.txt', show(second))
    const again = await restore(second)
    held('tabs.saved.json', onDisk('session-state.json'))
    held('tabs.restored-again.txt', show(again))

    const third = tabs.loadSessionState()!
    await restore(third)
    held('tabs.saved.json', onDisk('session-state.json'))
  })
})
