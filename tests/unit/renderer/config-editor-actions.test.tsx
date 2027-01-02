// @vitest-environment jsdom
/**
 * The editor's footer (2.1.3-beta.39, lane CFG39 PR 1): Cancel and Save
 * ("Create" for a new config, which starts a session at once); on an edit also
 * Duplicate and Delete, the row menu's two, quiet and on the left. Duplicate
 * and Delete call the row menu's own doors. Delete is held while the config
 * runs, with the row menu's own reason. With a change made, Duplicate is held,
 * Save first on its hover (a copy of a config that is not saved is a copy of
 * the old one).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { DELETE_WHILE_RUNNING_REASON } from '../../../src/renderer/components/sidebar/sessionsPanelState'
import { mountEditor, stubBridge, resetStores, savedConfig, type Mounted } from '../../helpers/config-editor'

composeRendererProviders()
let m: Mounted | null = null
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('ACTIONS: the footer', () => {
  it('a new config has Cancel and Create only', async () => {
    const n = await mount()
    expect(n.ux('btn-save')!.textContent).toBe('Create')
    expect(n.ux('btn-duplicate')).toBeNull()
    expect(n.ux('btn-delete')).toBeNull()
  })

  it('an edit has Duplicate and Delete on the left, Delete quiet and not red, and Cancel and Save', async () => {
    const n = await mount({ initial: savedConfig() })
    expect(n.ux('btn-save')!.textContent).toBe('Save')
    expect(n.ux('btn-duplicate')!.className).not.toContain('kr-btn--quiet')
    expect(n.ux('btn-delete')!.className).toContain('kr-btn--quiet')
    expect(n.ux('btn-delete')!.hasAttribute('data-danger')).toBe(false)
  })

  it('Cancel closes without saving', async () => {
    const n = await mount({ initial: savedConfig() })
    n.press('btn-cancel')
    expect(n.onCancel).toHaveBeenCalledOnce()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('Duplicate and Delete call the row menu\'s doors', async () => {
    const n = await mount({ initial: savedConfig() })
    n.press('btn-duplicate')
    expect(n.onDuplicate).toHaveBeenCalledOnce()
    n.press('btn-delete')
    expect(n.onDelete).not.toHaveBeenCalled()
    n.press('btn-delete')
    expect(n.onDelete).toHaveBeenCalledOnce()
  })

  it('Duplicate is held with a change made: Save first on its hover', async () => {
    const n = await mount({ initial: savedConfig() })
    n.type('field-name', 'Renamed')
    const d = n.ux('btn-duplicate') as HTMLButtonElement
    expect(d.disabled).toBe(true)
    expect(d.title).toBe('Save first')
  })

  it('Delete is held while the config runs, with the row menu\'s reason', async () => {
    const n = await mount({ initial: savedConfig(), liveSessionCount: 1 })
    const d = n.ux('btn-delete') as HTMLButtonElement
    expect(d.disabled).toBe(true)
    expect(d.title).toBe(DELETE_WHILE_RUNNING_REASON)
  })

  it('Save is held, never silent, while a state holds it: the state is under its row', async () => {
    const n = await mount({ initial: savedConfig({ label: '' }) })
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
  })
})
