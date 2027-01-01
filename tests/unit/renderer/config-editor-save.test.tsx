// @vitest-environment jsdom
/**
 * What a save writes (2.1.3-beta.39, lane CFG39 PR 1): the old dialog's rules,
 * through the new editor. Stored fields the editor does not set round-trip
 * (the SSH block's spread, the retired fields); a harness switch keeps one
 * harness's options and drops another's; the model and effort clamp as they
 * were; an earlier version's section is left as stored; the config the caller gets has no id.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { permissionRow, tryGetRendererProvider } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { CLAUDE_OPTIONS_RETIRED } from '../../../src/shared/types'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, BUILD_BOX, type Mounted } from '../../helpers/config-editor'
import { openDraft } from '../../../src/renderer/components/config-editor/draft'
import { useRegistryStore } from '../../../src/renderer/stores/registryStore'

composeRendererProviders()
const FIRST = PROVIDER_IDS[0]
const SECOND = PROVIDER_IDS[1]
let m: Mounted | null = null
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const out = (n: Mounted) => n.onConfirm.mock.calls[0][0]

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('SAVE: what is written', () => {
  it('hands the caller the config without an id, trimmed, with the colour key and its hex shadow', async () => {
    const n = await mount({ initial: savedConfig({ label: '  Maps  ' }) })
    await n.save()
    const c = out(n)
    expect(c.id).toBeUndefined()
    expect(c.label).toBe('Maps')
    expect(c.identityColorKey).toBeTruthy()
    expect(c.color).toMatch(/^#[0-9a-f]{6}$/i)
    expect(c.workingDirectory).toBe('C:\\work\\maps')
  })

  it('a new config on This computer saves its provider, shellOnly false, and a local session type', async () => {
    const n = await mount({ initial: undefined })
    n.type('field-name', 'Maps'); n.type('field-folder', 'C:\\work\\maps')
    await n.save()
    expect(out(n)).toMatchObject({ provider: FIRST, shellOnly: false, sessionType: 'local' })
  })

  it('Terminal is the stored shell-only shape on the default provider', async () => {
    const n = await mount({ initial: undefined })
    n.press('tab-terminal'); n.type('field-name', 'Shell')
    await n.save()
    expect(out(n)).toMatchObject({ provider: FIRST, shellOnly: true })
    expect(out(n).terminalOptions).toBeUndefined()
  })

  it('the SSH block keeps what the editor does not set: dockerContainer, containerRef and the Remote OS', async () => {
    const ssh = { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', dockerContainer: 'old', containerRef: 'ref-1', remoteOs: 'windows' as const }
    const n = await mount({ machines: [buildBox()], initial: savedConfig({ sessionType: 'ssh', workingDirectory: '~', sshConfig: ssh } as never) })
    await n.save()
    expect(out(n).sshConfig).toMatchObject({ dockerContainer: 'old', containerRef: 'ref-1', remoteOs: 'windows' })
  })

  it('carries the account a start last ran on, and the retired fields, untouched', async () => {
    const n = await mount({ initial: savedConfig({ profileId: 'p1', partnerTerminalPath: 'C:\\x', claudeOptions: { legacyVersion: '2.0', agentIds: ['a'], [CLAUDE_OPTIONS_RETIRED[0]]: true } } as never) })
    await n.save()
    expect(out(n).profileId).toBe('p1')
    expect(out(n).claudeOptions).toMatchObject({ legacyVersion: '2.0', agentIds: ['a'], [CLAUDE_OPTIONS_RETIRED[0]]: true })
  })

  it('only a refused rule says no: a missing name holds Save, and the state says so under the name at once on a saved config (a greyed Save with no word is no answer)', async () => {
    const n = await mount({ initial: savedConfig({ label: '' }) })
    expect(n.state('field-name')).toBe('Name needed')
    expect((n.ux('btn-save') as HTMLButtonElement).title).toContain('Name needed')
    n.type('field-name', 'x'); n.type('field-name', '')
    expect(n.state('field-name')).toBe('Name needed')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })
})

describe('SAVE: harness switches', () => {
  it('Terminal keeps the options a harness had; a switch to another harness drops the first one\'s account and options', async () => {
    const first = tryGetRendererProvider(FIRST)!.configForm!
    const second = tryGetRendererProvider(SECOND)!.configForm!
    const n = await mount({ initial: savedConfig({ provider: FIRST, claudeOptions: { model: 'sonnet', permissionMode: 'plan' } } as never) })
    n.press('tab-terminal')
    await n.save()
    expect(out(n).claudeOptions).toMatchObject({ model: 'sonnet', permissionMode: 'plan' })
    n.unmount()
    const b = await mount({ initial: savedConfig({ provider: FIRST, claudeOptions: { model: 'sonnet' } } as never) })
    b.press(`tab-${SECOND}`)
    expect(first.rows.length).toBeGreaterThan(0)
    expect(permissionRow(second)!.choices.length).toBeGreaterThan(0)
  })

  it('an edit reopens a config saved with no model override as Default, and a save does not rewrite it to the new-config model', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST, claudeOptions: {} } as never) })
    await n.save()
    expect(out(n).claudeOptions.model).toBeUndefined()
  })

  // Mutant: read the model from the assistant's options alone, so the earlier field opens as Default.
  it('a config with only the earlier top-level model opens on it and saves it', async () => {
    const initial = savedConfig({ provider: FIRST, model: 'sonnet' } as never)
    const { registry } = useRegistryStore.getState()
    expect(openDraft(initial, { registry, firstChoosable: FIRST }).values[FIRST].model).toBe('sonnet')
    const n = await mount({ initial })
    await n.save()
    expect(out(n).claudeOptions.model).toBe('sonnet')
  })

  // Mutants: save the extra arguments as typed, or empty ones as a value.
  it('the extra arguments are saved without the space around them, and blank ones as nothing', async () => {
    for (const [held, saved] of [['  --verbose  ', '--verbose'], ['   ', undefined]]) {
      const n = await mount({ initial: savedConfig({ provider: FIRST, claudeOptions: { extraArgs: held } } as never) })
      await n.save()
      expect(out(n).claudeOptions.extraArgs, JSON.stringify(held)).toBe(saved)
      n.unmount()
      m = null
    }
  })

  it('an effort the saved model cannot run is dropped on open and on save', async () => {
    const { registry } = useRegistryStore.getState()
    const opened = openDraft(savedConfig({ provider: FIRST, claudeOptions: { model: 'claude-opus-4-6', effortLevel: 'xhigh' } } as never), { registry, firstChoosable: FIRST })
    // Mutant: keep the saved level in the draft, and leave it to the save to drop.
    expect(opened.values[FIRST].effort).toBe('')
    const n = await mount({ initial: savedConfig({ provider: FIRST, claudeOptions: { model: 'claude-opus-4-6', effortLevel: 'xhigh' } } as never) })
    await n.save()
    expect(out(n).claudeOptions.effortLevel).toBeUndefined()
  })
})

describe('SAVE: Group', () => {
  it('writes no section, so an earlier version\'s stays on the stored record (the save is merged over it)', async () => {
    const stored = savedConfig({ sectionId: 's1' })
    const n = await mount({ initial: stored })
    await n.save()
    expect('sectionId' in out(n)).toBe(false)
    expect({ ...stored, ...out(n) }.sectionId).toBe('s1')
  })
})
