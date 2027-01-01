// @vitest-environment jsdom
/** 2.1.3-beta.45, the one short setup: a person who updates never meets it. With app-meta.json, settings.json and the
 *  saved configs as 2.1.2, beta.43 and beta.44 left them, loaded into the stores, nothing covers the window. And what
 *  the end of the new setup writes is what beta.44 reads, so going back to it opens no setup there either. */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import '../../helpers/window-providers'

;(globalThis as any).__APP_VERSION__ = '2.2.0-beta.1'
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.electronAPI = {
  config: { save: vi.fn(async () => true) },
  firstSetup: { finished: vi.fn(async () => true) },
}

const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { setupCoversWindow, setupDue } = await import('../../../src/renderer/setup/due')
const { finishShortSetup } = await import('../../../src/renderer/setup/finish')

const stored = (folder: string, file: string): any => {
  const at = path.join(__dirname, '../../fixtures/upgrade', folder, file)
  return fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : undefined
}

function load(folder: string, configs: unknown[]): void {
  useAppMetaStore.setState({ meta: stored(folder, 'app-meta.json'), isLoaded: true })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...stored(folder, 'settings.json') }, isLoaded: true })
  useConfigStore.setState({ configs, groups: [], isLoaded: true } as any)
}

beforeEach(() => {
  useAppMetaStore.setState({ meta: {}, isLoaded: true })
  useConfigStore.setState({ configs: [], groups: [], isLoaded: true } as any)
})

describe('a person who updates is set up: no new setup', () => {
  const SAVED = stored('stable-2.1.2', 'configs.json') as unknown[]

  for (const folder of ['stable-2.1.2', 'beta-43', 'beta-44']) {
    it(`from ${folder}, with saved configs and with none`, () => {
      load(folder, Array.isArray(SAVED) ? SAVED : [{ id: 'one' }])
      expect(setupCoversWindow()).toBe(false)
      load(folder, [])
      expect(setupCoversWindow()).toBe(false)
    })
  }

  it('the stored files are read (an empty profile does get the setup)', () => {
    expect(setupCoversWindow()).toBe(true)
  })
})

describe('going back to beta.44 after a finished new setup opens no setup there', () => {
  // The pages beta.44's setup had, as its own registry listed them: it opens for a page that is not marked walked.
  const BETA_44_STEPS = [
    'whatsNewV2', 'machinesMove', 'welcome', 'assistants', 'commandBar', 'statuses', 'findClaude', 'compatibility',
    'accounts', 'codexSetup', 'github', 'statusline', 'builtinTools', 'transparency', 'finish',
  ]

  it('marks every page beta.44 knew, and leaves no full walk pending', async () => {
    await finishShortSetup('2.2.0-beta.1')
    const meta = useAppMetaStore.getState().meta
    const walked = Object.keys(meta.completedSteps ?? {})
    for (const id of BETA_44_STEPS) expect(walked, id).toContain(id)
    // beta.44 walks everything again only where a finished walk of another version is recorded.
    expect(meta.onboardingCompletedVersion).toBeUndefined()
    expect(meta.setupVersion).toBe('2.2.0-beta.1')
    expect(meta.lastSeenVersion).toBe('2.2.0-beta.1')
    // And it asks no question about Codex or about the conversations it indexes.
    const settings = useSettingsStore.getState().settings
    expect(settings.codexAnswered).toBe(true)
    expect(settings.loggingConsentSeen).toBe(true)
    // Coming forward again: still no setup.
    expect(setupDue(meta, 0)).toBe(false)
  })
})
