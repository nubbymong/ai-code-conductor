// @vitest-environment jsdom
/**
 * 2.1.0-beta.5: the agent picker of the session dialog is REMOVED (0 real
 * configs used it). Since #443 (2.1 Agent Hub deprecation) stored agentIds are
 * TOLERATED AND IGNORED: the library that resolved them is gone and nothing
 * builds an --agents flag from them any more. These tests encode what remains,
 * now read on the config editor (2.1.3-beta.39), which replaced that dialog:
 *   1. The picker never renders, for any provider.
 *   2. Stored claudeOptions.agentIds SURVIVE an edit+save: the save path must
 *      not wipe fields it does not edit (the bug that silently ate effortLevel
 *      for years). A field we ignore is still the user's data.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mountEditor, stubBridge, resetStores, type Mounted } from '../../helpers/config-editor'

let mounted: Mounted | null = null
beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { mounted?.unmount(); mounted = null })

describe('config editor agent picker removal', () => {
  it('does NOT render an agent picker for codex configs', async () => {
    mounted = await mountEditor({ initial: { provider: 'codex', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' } } as never })
    expect(mounted.el.textContent ?? '').not.toContain('Agents')
  })

  it('does NOT render an agent picker for claude configs (removed in beta.5)', async () => {
    mounted = await mountEditor({ initial: { provider: 'claude', workingDirectory: 'C:\\proj', label: 'x' } })
    expect(mounted.el.textContent ?? '').not.toContain('Agents')
  })

  it('stored agentIds survive an edit+save (spread-then-set, no field wipe)', async () => {
    mounted = await mountEditor({
      initial: {
        id: 'c1', provider: 'claude', label: 'legacy', workingDirectory: 'C:\\proj',
        claudeOptions: { agentIds: ['tpl-1', 'tpl-2'], legacyVersion: { enabled: true, version: '1.0.0' } },
      } as never,
    })
    await mounted.save()
    expect(mounted.onConfirm).toHaveBeenCalledOnce()
    const [config] = mounted.onConfirm.mock.calls[0]
    expect(config.claudeOptions?.agentIds).toEqual(['tpl-1', 'tpl-2'])
    expect(config.claudeOptions?.legacyVersion).toEqual({ enabled: true, version: '1.0.0' })
  })
})
