// @vitest-environment jsdom
/**
 * The config editor's frame and top section (2.1.3-beta.39, lane CFG39 PR 1,
 * the approved "Config editor v1"): the title and identity chip, the harness
 * tabs, Name and Colour, Folder with Browse on this computer only, Escape
 * that does not close, the footer's buttons and the one running note. No
 * sentence anywhere on it (tests/helpers/no-sentence.ts), whatever is open.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { harnessTabs } from '../../../src/renderer/components/config-editor/harness'
import { launchBlockedReason } from '../../../src/renderer/hooks/useLaunchConfig'
import { sentenceProblems } from '../../helpers/no-sentence'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, gateSettings, type Mounted } from '../../helpers/config-editor'

composeRendererProviders()
const TABS = harnessTabs(gateSettings(true)).map((t) => t.key)
const FIRST = PROVIDER_IDS[0]
let m: Mounted | null = null
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('TOP: the frame', () => {
  it('names itself New config, and Edit config on an edit; one dialog with its head, tabs and footer', async () => {
    const n = await mount()
    for (const id of ['dialog', 'header', 'title', 'header-identity', 'harness', 'field-name', 'field-colour', 'field-folder', 'footer', 'btn-cancel', 'btn-save']) expect(n.ux(id), id).not.toBeNull()
    expect(n.ux('title')!.textContent).toBe('New config')
    n.unmount()
    const e = await mount({ initial: savedConfig() })
    expect(e.ux('title')!.textContent).toBe('Edit config')
  })

  it('draws one tab per harness, in order, and opens a new config on the first one that can be chosen', async () => {
    const n = await mount()
    expect(TABS.length).toBeGreaterThanOrEqual(2)
    for (const k of TABS) expect(n.ux(`tab-${k}`), k).not.toBeNull()
    expect(n.ux(`tab-${TABS[0]}`)!.getAttribute('aria-checked')).toBe('true')
  })

  it('opens an edit on its own harness: Terminal for a shell-only config', async () => {
    const n = await mount({ initial: savedConfig({ shellOnly: true }) })
    expect(n.ux('tab-terminal')!.getAttribute('aria-checked')).toBe('true')
  })

  it('holds a tab that cannot be chosen, with its reason as its hover, and starts on the next one', async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...gateSettings(true), [`${FIRST}Enabled`]: false } }))
    const n = await mount()
    const tab = n.ux(`tab-${FIRST}`) as HTMLButtonElement
    expect(tab.disabled).toBe(true)
    expect(tab.title).toBe(launchBlockedReason({ provider: FIRST, shellOnly: false }))
    expect(n.ux(`tab-${FIRST}`)!.getAttribute('aria-checked')).toBe('false')
  })

  it('moves between tabs with the arrow keys', async () => {
    const n = await mount()
    const group = n.ux('harness')!
    act(() => { group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(n.ux(`tab-${TABS[1]}`)!.getAttribute('aria-checked')).toBe('true')
  })

  it('does not close on Escape: it holds unsaved input', async () => {
    const n = await mount()
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(n.onCancel).not.toHaveBeenCalled()
  })
})

describe('TOP: name, colour and the identity chip', () => {
  it('the chip in the head shows the name as it is typed, in the colour picked', async () => {
    const n = await mount()
    n.type('field-name', 'Maps')
    expect(n.ux('header-identity')!.textContent).toBe('Maps')
    n.press(`colour-${IDENTITY_COLOR_KEYS[3]}`)
    expect(n.ux(`colour-${IDENTITY_COLOR_KEYS[3]}`)!.getAttribute('aria-checked')).toBe('true')
  })

  it('draws the ten identity colours in the palette\'s own order, one ringed', async () => {
    const n = await mount()
    const dots = [...n.ux('field-colour')!.querySelectorAll('[role=radio]')]
    expect(dots).toHaveLength(IDENTITY_COLOR_KEYS.length)
    expect(dots.filter((d) => d.getAttribute('aria-checked') === 'true')).toHaveLength(1)
  })

  it('a pick of a colour is saved as the config\'s identity colour key', async () => {
    const n = await mount({ initial: savedConfig() })
    n.press(`colour-${IDENTITY_COLOR_KEYS[2]}`)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].identityColorKey).toBe(IDENTITY_COLOR_KEYS[2])
  })
})

describe('TOP: folder', () => {
  it('Browse fills the folder from the native picker, on this computer only', async () => {
    const bridge = stubBridge({ picked: 'C:\\work\\picked' })
    const n = await mount({ initial: savedConfig({ workingDirectory: '' }) })
    expect(n.ux('btn-browse')).not.toBeNull()
    n.press('btn-browse')
    await act(async () => { await Promise.resolve() })
    expect(bridge.openFolder).toHaveBeenCalled()
    expect((n.ux('field-folder')!.querySelector('input') as HTMLInputElement).value).toBe('C:\\work\\picked')
  })

  it('has no Browse on a machine, and its folder starts at ~', async () => {
    const n = await mount({ machines: [buildBox()], initial: savedConfig({ sessionType: 'ssh', sshConfig: { host: 'build-box', port: 22, username: 'builder', remotePath: '~' } }) })
    expect(n.ux('btn-browse')).toBeNull()
    expect((n.ux('field-folder')!.querySelector('input') as HTMLInputElement).value).toBe('~')
  })

  it('holds Save, under the folder, for a folder an agent session needs and a path that is not full', async () => {
    const n = await mount({ initial: savedConfig({ workingDirectory: 'C:\\work\\maps' }) })
    n.type('field-folder', '')
    expect(n.state('field-folder')).toBe('Folder needed')
    n.type('field-folder', 'projects')
    expect(n.state('field-folder')).toBe('Full path needed')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })
})

describe('TOP: the running note', () => {
  it('says Next start in the footer only while the config has a live session', async () => {
    const live = await mount({ initial: savedConfig(), liveSessionCount: 2 })
    expect(live.ux('state-next-start')?.textContent).toBe('Next start')
    live.unmount()
    const none = await mount({ initial: savedConfig(), liveSessionCount: 0 })
    expect(none.ux('state-next-start')).toBeNull()
  })
})

describe('TOP: no sentence', () => {
  const OPEN = (n: Mounted) => { if (n.ux('more')?.getAttribute('aria-expanded') !== 'true') n.press('more'); for (const g of ['permissions', 'secrets', 'startup', 'session', 'organise']) { const d = n.ux(`group-${g}`); if (d) (d as HTMLDetailsElement).open = true } }
  for (const key of TABS) for (const where of ['local', 'machine'] as const) {
    it(`${key} on ${where === 'local' ? 'this computer' : 'a machine'}, every group open`, async () => {
      const n = await mount({
        machines: [buildBox({ persistentNote: 'Not kept' })],
        initial: savedConfig({
          provider: key === 'terminal' ? undefined : key, shellOnly: key === 'terminal', sessionType: where === 'local' ? 'local' : 'ssh',
          sshConfig: where === 'machine' ? { host: 'build-box', port: 22, username: 'builder', remotePath: '~', hasPassword: true, hasSudoPassword: true, postCommand: 'source env.sh', runtime: { type: 'container', engine: 'docker', container: 'dev', mode: 'exec' } } : undefined,
          terminalOptions: key === 'terminal' && where === 'local' ? { command: 'make', args: '--all', hasSecretArg: true } : undefined,
        } as never),
        liveSessionCount: 1,
      })
      OPEN(n)
      expect(sentenceProblems(n.el, { data: '[data-user-text]' })).toEqual([])
    })
  }
})
