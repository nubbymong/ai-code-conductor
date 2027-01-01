// 2.1.3-beta.42 (#852): a new Codex session starts on Default, which gives
// Codex no permission flag, so the user's own Codex settings decide. A config
// that is already saved keeps what it says, and one saved without the field
// still reads Standard.
import { describe, it, expect } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { getRendererProvider, permissionRow, readFormValues, writtenOptions } from '../../../src/renderer/providers/core'
import { sanitizeRestoredSpawnOptions } from '../../../src/main/sanitize-restored-spawn-options'
import { CODEX_PERMISSION_PRESETS } from '../../../src/shared/types'
import type { ModelRegistry } from '../../../src/shared/model-registry'
import baselineJson from '../../../resources/model-registry.json'
import { standMainOptionsParts } from '../../helpers/main-options-parts'

standMainOptionsParts()

composeRendererProviders()
const codex = getRendererProvider('codex')
const form = codex.configForm!
const list = permissionRow(form)!
const values = (config: object | undefined) => readFormValues({ id: 'codex', options: codex.options, configForm: form }, config, registry)
const registry = baselineJson as unknown as ModelRegistry
const saved = (codexOptions?: Record<string, unknown>) => ({ provider: 'codex' as const, ...(codexOptions ? { codexOptions } : {}) })

describe('the permissions a Codex config starts on', () => {
  it('a new config starts on Default, which heads the list', () => {
    expect(list.absent).toBe('default')
    expect(list.choices[0]).toMatchObject({ value: 'default', label: 'Default' })
    expect(values(undefined).permission).toBe('default')
    expect(writtenOptions(form, values(undefined), undefined)).toMatchObject({ permissionsPreset: 'default' })
  })

  it('a saved Standard stays Standard, and so does every other saved choice', () => {
    for (const preset of CODEX_PERMISSION_PRESETS) {
      expect(values(saved({ permissionsPreset: preset })).permission, preset).toBe(preset)
    }
  })

  it('a config saved without the field still reads Standard', () => {
    expect(values(saved({ model: 'gpt-5.5' })).permission).toBe('standard')
    expect(values(saved()).permission).toBe('standard')
  })
})

describe('the permissions a restored session is given', () => {
  const restored = (permissionsPreset: unknown) => sanitizeRestoredSpawnOptions({ provider: 'codex', codexOptions: { permissionsPreset } }).codexOptions.permissionsPreset

  it('keeps every choice of the list, the two new ones among them', () => {
    for (const preset of CODEX_PERMISSION_PRESETS) expect(restored(preset), preset).toBe(preset)
  })

  it('a missing or unknown value becomes Read-only, never Default', () => {
    for (const bad of [undefined, null, '', 'Default', 'full-access', 'unrestricted ', 7]) expect(restored(bad), String(bad)).toBe('read-only')
    expect(sanitizeRestoredSpawnOptions({ provider: 'codex' } as { provider: string; codexOptions?: { permissionsPreset: string } }).codexOptions).toEqual({ permissionsPreset: 'read-only' })
  })
})
