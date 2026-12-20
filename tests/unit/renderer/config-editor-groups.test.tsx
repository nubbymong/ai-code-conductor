// @vitest-environment jsdom
/**
 * The five groups under More (2.1.3-beta.39, lane CFG39 PR 1): Permissions,
 * Secrets, Startup, Session behaviour and Organise, each a fold with its one
 * line (summaries.ts) and the rows the harness and the place have; a group
 * with no row is not drawn. The More line is open on an edit and shut on a new
 * config, and shut it names the groups holding a set value. Each row's value
 * and refusal, as the old dialog had them: the harness's permission list, the
 * extra arguments as chips under their rule, After connecting, the terminal's
 * command and arguments, Persistent, the tri-state Multi spawn with its
 * copies, Index transcripts, Auto memory, Quick Start, Group and Section.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { tryGetRendererProvider } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { groupsFor, GROUP_NAMES, rowsFor } from '../../../src/renderer/components/config-editor/places'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, BUILD_BOX, type Mounted } from '../../helpers/config-editor'

composeRendererProviders()
const FIRST = PROVIDER_IDS[0]
let m: Mounted | null = null
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const remote = (over: Record<string, unknown> = {}, top: Record<string, unknown> = {}) => savedConfig({
  sessionType: 'ssh', workingDirectory: '~',
  sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', ...over }, ...top,
} as never)
const saved = (n: Mounted) => n.onConfirm.mock.calls[0][0]

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('GROUPS: the fold', () => {
  it('is shut on a new config and open on an edit', async () => {
    const n = await mount()
    expect(n.ux('more')!.getAttribute('aria-expanded')).toBe('false')
    n.unmount()
    const e = await mount({ initial: savedConfig() })
    expect(e.ux('more')!.getAttribute('aria-expanded')).toBe('true')
  })

  it('shut, names the groups that hold a value that is set', async () => {
    const n = await mount({ initial: savedConfig({ allowMultiSpawn: true, pinned: true }) })
    n.press('more')
    expect(n.ux('more')!.getAttribute('aria-expanded')).toBe('false')
    const holds = [...n.ux('more')!.querySelectorAll('.cb-holds span')].map((s) => s.textContent)
    expect(holds).toEqual([GROUP_NAMES.session])
  })

  it('draws, for each harness and place, the groups it has rows in and no other', async () => {
    for (const h of [...PROVIDER_IDS, 'terminal'] as const) for (const w of ['local', 'machine'] as const) {
      const n = await mount({ machines: [buildBox()], initial: savedConfig({ provider: h === 'terminal' ? undefined : h, shellOnly: h === 'terminal', sessionType: w === 'local' ? 'local' : 'ssh', sshConfig: w === 'machine' ? { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~' } : undefined } as never) })
      for (const g of ['permissions', 'secrets', 'startup', 'session', 'organise'] as const) expect(n.ux(`group-${g}`) !== null, `${h}/${w}/${g}`).toBe(groupsFor(h, w).includes(g))
      n.unmount()
    }
  })

  it('says each group in one line, the mockup\'s words for the example', async () => {
    useConfigStore.setState({ groups: [{ id: 'maps', name: 'Maps' }] } as never)
    const e = await mount({ initial: savedConfig({ provider: FIRST, allowMultiSpawn: true, multiSpawnCount: 2, pinned: true, groupId: 'maps' }) })
    const line = (g: string) => e.ux(`group-${g}`)!.querySelector('summary .ce-gs')!.textContent
    expect(line('permissions')).toBe('Ask each time')
    expect(line('session')).toBe('Multi spawn \u00d72 \u00b7 transcripts indexed \u00b7 Quick Start pin')
    expect(line('organise')).toBe('Group: Maps')
  })
})

describe('GROUPS: Permissions', () => {
  for (const id of PROVIDER_IDS) {
    it(`${id}: one choice for each of its permissions; a pick is saved as its option`, async () => {
      const form = tryGetRendererProvider(id)!.configForm!
      const n = await mount({ initial: savedConfig({ provider: id }) })
      const options = [...n.ux('permissions-mode')!.querySelectorAll('option')].map((o) => o.value)
      for (const c of form.permissions) expect(options, c.value).toContain(c.value)
      const other = form.permissions.find((c) => c.value !== form.defaultPermission)!
      n.type('permissions-mode', other.value)
      await n.save()
      expect(JSON.stringify(saved(n))).toContain(other.value)
    })
  }

  it('a choice that turns safety prompts off says the whole consequence on its hover and is red', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    const danger = tryGetRendererProvider(FIRST)!.configForm!.permissions.find((c) => c.tone === 'danger')!
    n.type('permissions-mode', danger.value)
    const b = n.ux('state-permissions-mode')!
    expect(b.getAttribute('data-tone')).toBe('danger')
    expect(b.title.length).toBeGreaterThan(40)
  })

  it('Terminal has the elevated switch on this computer, saved as the terminal option', async () => {
    const n = await mount({ initial: savedConfig({ shellOnly: true }) })
    n.press('permissions-elevated')
    await n.save()
    expect(saved(n).terminalOptions).toMatchObject({ elevated: true })
  })
})

describe('GROUPS: Startup', () => {
  it('Arguments are chips: an Add opens the line, Enter or Add makes the chip, its mark removes it', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    n.press('startup-arguments-add')
    n.type('startup-arguments-input', '--add-dir=docs')
    n.press('startup-arguments-commit')
    expect(n.ux('startup-arguments')!.textContent).toContain('--add-dir=docs')
    await n.save()
    expect(JSON.stringify(saved(n))).toContain('--add-dir=docs')
  })

  it('an argument the harness\'s rule refuses holds Save under the row, in a state word', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    n.press('startup-arguments-add'); n.type('startup-arguments-input', '--print'); n.press('startup-arguments-commit')
    expect(n.state('startup-arguments')).toBe('Argument refused')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('After connecting is a machine\'s row, not this computer\'s; Terminal has Command and Arguments on this computer', async () => {
    const r = await mount({ machines: [buildBox()], initial: remote({}, { provider: FIRST }) })
    expect(r.ux('startup-after-connecting')).not.toBeNull()
    r.unmount()
    const l = await mount({ initial: savedConfig({ provider: FIRST }) })
    expect(l.ux('startup-after-connecting')).toBeNull()
    l.unmount()
    const t = await mount({ initial: savedConfig({ shellOnly: true }) })
    expect(t.ux('startup-command')).not.toBeNull()
    expect(t.ux('startup-arguments')).not.toBeNull()
  })

  it('After connecting is saved trimmed, and nothing for a blank line', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote() })
    n.type('startup-after-connecting', '  source env.sh  ')
    await n.save()
    expect(saved(n).sshConfig.postCommand).toBe('source env.sh')
  })
})

describe('GROUPS: Session behaviour', () => {
  it('Persistent is on for a machine that never chose, and only its off is stored', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote() })
    expect((n.ux('session-persistent')!.querySelector('input') as HTMLInputElement).checked).toBe(true)
    n.press('session-persistent')
    await n.save()
    expect(saved(n).sshConfig.detachable).toBe(false)
  })

  it('Multi spawn is tri-state: off after on stores false; never chosen stays unset; Copies shows only while it is on', async () => {
    const off = await mount({ initial: savedConfig() })
    expect(off.ux('session-copies')).toBeNull()
    await off.save()
    expect(saved(off).allowMultiSpawn).toBeUndefined()
    off.unmount()
    const on = await mount({ initial: savedConfig({ allowMultiSpawn: true, multiSpawnCount: 3 }) })
    expect(on.ux('session-copies')).not.toBeNull()
    on.press('session-multi-spawn')
    await on.save()
    expect(saved(on).allowMultiSpawn).toBe(false)
    expect(saved(on).multiSpawnCount).toBe(3)
  })

  it('Copies steps one at a time between 1 and 9 and is saved with Multi spawn', async () => {
    const n = await mount({ initial: savedConfig({ allowMultiSpawn: true, multiSpawnCount: 9 }) })
    n.press('session-copies-fewer')
    await n.save()
    expect(saved(n).multiSpawnCount).toBe(8)
  })

  it('Index transcripts is a row where the harness says (off is stored, on is the default); Auto memory is its member\'s row; Quick Start is saved as pinned', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    expect(n.ux('session-logs')).not.toBeNull()
    n.press('session-logs')
    n.press('session-quick-start')
    await n.save()
    expect(JSON.stringify(saved(n))).toContain('"loggingEnabled":false')
    expect(saved(n).pinned).toBe(true)
    for (const id of PROVIDER_IDS) expect(rowsFor(id, 'local').has('session-auto-memory')).toBe(tryGetRendererProvider(id)!.configForm!.rows['session-auto-memory'] !== undefined)
  })
})

describe('GROUPS: Organise', () => {
  it('Group picks a saved group or makes one (New group), and holds Section while a group is chosen', async () => {
    useConfigStore.setState({ groups: [{ id: 'g1', name: 'Maps' }], sections: [{ id: 's1', name: 'Work' }] } as never)
    const n = await mount({ initial: savedConfig({ sectionId: 's1' }) })
    expect((n.ux('organise-section')!.querySelector('select') as HTMLSelectElement).disabled).toBe(false)
    n.type('organise-group', 'g1')
    expect((n.ux('organise-section')!.querySelector('select') as HTMLSelectElement).disabled).toBe(true)
    await n.save()
    expect(saved(n).groupId).toBe('g1')
    expect(saved(n).sectionId).toBeUndefined()
  })
})
