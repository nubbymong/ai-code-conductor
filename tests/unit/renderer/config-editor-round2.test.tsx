// @vitest-environment jsdom
/**
 * The second review round of the config editor (2.1.3-beta.39, lane CFG39 PR
 * 1): what an escalated review found still open after the first fixes, each
 * pinned by a case that was red before its fix.
 *
 *  - ARGUMENTS: an accepted argument that weakens safety (Bypass in the
 *    Shift+Tab cycle, a channel, a development channel) is a red state word on
 *    its row and on the shut Startup line, its whole warning on the hover; a
 *    chip that is harmless carries nothing.
 *  - PERMISSIONS: a preset that turns prompts off says so in every harness, on
 *    its row and on the shut Permissions line.
 *  - SAVE: a greyed Create says why as soon as the user has started, not only
 *    once one field was left; an edit says it at once.
 *  - TONE: one state, one tone, on its row, its group line and the More line.
 *  - SECRET: a value typed on a new config is New, not Next start; Change is
 *    not drawn while its field is open.
 *  - FOOTER: the second press of Delete looks like what it does.
 *  - STYLES: the rules the pictures of the review asked for.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { permissionRow, tryGetRendererProvider } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { BYPASS_IN_CYCLE_WARNING, CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING } from '../../../src/shared/extra-args-marks'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import { mountEditor, stubBridge, resetStores, savedConfig, type Mounted } from '../../helpers/config-editor'

composeRendererProviders()
const FIRST = PROVIDER_IDS[0]
let m: Mounted | null = null
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const add = (n: Mounted, text: string) => { n.press('startup-arguments-add'); n.type('startup-arguments-input', text); n.press('startup-arguments-commit') }
const chipOf = (n: Mounted, text: string) => [...n.ux('startup-arguments')!.querySelectorAll('.cb-arg')].find((c) => (c.textContent ?? '').startsWith(text)) as HTMLElement | undefined
const ROOT = resolve(__dirname, '../../..')
const css = readFileSync(resolve(ROOT, 'src/renderer/styles.css'), 'utf8')
const has = (re: RegExp): boolean => re.test(css)

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null; document.body.innerHTML = '' })

describe('R2 ARGUMENTS: a safety warning is a state on the screen, not only a hover', () => {
  it('Bypass in the cycle: a red word on the row and on the shut Startup line, the whole warning as hover, Save not held, the harmless chip bare', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    add(n, '--allow-dangerously-skip-permissions --verbose')
    const line = n.ux('group-startup-state')!
    expect(line.textContent).toBe('Bypass in cycle')
    expect(line.title).toBe(BYPASS_IN_CYCLE_WARNING)
    expect(line.getAttribute('data-tone')).toBe('danger')
    const row = n.ux('state-startup-arguments-bypass-in-cycle')!
    expect(row.textContent).toBe('Bypass in cycle')
    expect(row.title).toBe(BYPASS_IN_CYCLE_WARNING)
    expect(row.getAttribute('data-tone')).toBe('danger')
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
    const bare = chipOf(n, '--verbose')!
    expect(bare.getAttribute('title')).toBeNull()
    expect(bare.getAttribute('data-tone')).toBeNull()
    const warned = chipOf(n, '--allow-dangerously-skip-permissions')!
    expect(warned.getAttribute('title')).toBe(BYPASS_IN_CYCLE_WARNING)
    expect(warned.getAttribute('data-tone')).toBe('danger')
  })

  it('a channel says Channel; the development option says both words; a refusal says only Argument refused', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    add(n, '--channels plugin:telegram@claude-plugins-official')
    expect(n.ux('group-startup-state')!.textContent).toBe('Channel')
    expect(n.ux('group-startup-state')!.title).toBe(CHANNEL_WARNING)
    expect(n.ux('state-startup-arguments-channel')!.title).toBe(CHANNEL_WARNING)
    add(n, '--dangerously-load-development-channels server:agent-orchestration')
    expect(n.ux('state-startup-arguments-development-channel')!.title).toBe(DEVELOPMENT_CHANNEL_WARNING)
    add(n, '--model=x')
    expect(n.ux('group-startup-state')!.textContent).toBe('Argument refused')
    expect(n.ux('state-startup-arguments-channel')).toBeNull()
    expect(n.ux('state-startup-arguments-development-channel')).toBeNull()
  })

  it('with More shut the warning stands on the More line too', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    add(n, '--allow-dangerously-skip-permissions')
    n.press('more')
    const more = n.ux('more-state')!
    expect(more.textContent).toBe('Bypass in cycle')
    expect(more.getAttribute('data-tone')).toBe('danger')
  })

  it('an argument that widens nothing draws no state and no tone anywhere', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    add(n, '--verbose')
    expect(n.ux('group-startup-state')).toBeNull()
    expect(n.el.querySelector('[data-ux-id^="state-startup-arguments"]')).toBeNull()
    expect(chipOf(n, '--verbose')!.getAttribute('data-tone')).toBeNull()
  })

  it('a chip the rule refuses carries its own reason and the danger tone; one it takes carries neither', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    add(n, '--verbose --model=x')
    expect(chipOf(n, '--model=x')!.getAttribute('data-tone')).toBe('danger')
    expect((chipOf(n, '--model=x')!.getAttribute('title') ?? '').length).toBeGreaterThan(10)
    expect(chipOf(n, '--verbose')!.getAttribute('data-tone')).toBeNull()
    expect(chipOf(n, '--verbose')!.getAttribute('title')).toBeNull()
  })
})

describe('R2 PERMISSIONS: a preset that turns prompts off says so, in every harness', () => {
  for (const id of PROVIDER_IDS) {
    it(`${id}: every such choice draws a red state on its row and on the shut line, and the select carries the pick's hint`, async () => {
      const form = tryGetRendererProvider(id)!.configForm!
      const dangers = permissionRow(form)!.choices.filter((c) => c.tone === 'danger')
      expect(dangers.length, 'the harness marks the choices that turn prompts off').toBeGreaterThan(0)
      for (const danger of dangers) {
        const n = await mount({ initial: savedConfig({ provider: id }) })
        n.type('permissions-mode', danger.value)
        const row = n.ux('state-permissions-mode')!
        expect(row.getAttribute('data-tone')).toBe('danger')
        expect(row.title).toBe(danger.hint)
        const line = n.ux('group-permissions-state')!
        expect(line.textContent).toBe(row.textContent)
        expect(line.getAttribute('data-tone')).toBe('danger')
        expect(line.title).toBe(danger.hint)
        expect((n.ux('permissions-mode')!.querySelector('select') as HTMLSelectElement).title).toBe(danger.hint)
        n.unmount()
        m = null
      }
    })
  }

  it('the default choice draws no state on the row or the line', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    expect(n.ux('state-permissions-mode')).toBeNull()
    expect(n.ux('group-permissions-state')).toBeNull()
  })
})

describe('R2 SAVE: a greyed Create says why once the user has started', () => {
  it('a new config with only a name typed says Folder needed, in the warning tone, with no red border', async () => {
    const n = await mount()
    expect(n.state('field-folder')).toBeNull()
    n.type('field-name', 'Maps')
    expect(n.state('field-folder')).toBe('Folder needed')
    expect(n.ux('state-field-folder')!.getAttribute('data-tone')).toBe('warn')
    expect(n.el.querySelector('[aria-invalid="true"]')).toBeNull()
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
    expect((n.ux('btn-save') as HTMLButtonElement).title).toContain('Folder needed')
  })

  it('a change of the harness or the colour counts as having started', async () => {
    const n = await mount()
    expect(n.state('field-name')).toBeNull()
    n.press(`colour-${IDENTITY_COLOR_KEYS[2]}`)
    expect(n.state('field-name')).toBe('Name needed')
    expect(n.state('field-folder')).toBe('Folder needed')
  })

  it('a saved config that opens with a value missing says so at once', async () => {
    const n = await mount({ initial: savedConfig({ workingDirectory: '' }) })
    expect(n.state('field-folder')).toBe('Folder needed')
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
  })

  it('a saved config that is whole says nothing and saves', async () => {
    const n = await mount({ initial: savedConfig() })
    expect(n.state('field-folder')).toBeNull()
    expect(n.state('field-name')).toBeNull()
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('R2 BLUR: a value said because a field was left is drawn out of the flow (the dialog is centred, so a state that adds a line moves the tabs under a click in flight)', () => {
  const leave = (input: HTMLElement) => { act(() => { input.focus() }); act(() => { input.blur() }) }

  it('leaving the empty Name and Folder of a new config says both, each out of the flow', async () => {
    const n = await mount()
    leave(n.ux('field-name')!.querySelector('input')!)
    expect(n.state('field-name')).toBe('Name needed')
    expect(n.state('field-folder')).toBe('Folder needed')
    expect(n.ux('state-field-name')!.classList.contains('ce-over')).toBe(true)
    expect(n.ux('state-field-folder')!.classList.contains('ce-over')).toBe(true)
  })

  it('a refusal stays in the flow: it appears while typing, never on a click in flight', async () => {
    const n = await mount()
    n.type('field-name', 'Maps')
    n.type('field-folder', '')
    const missing = n.ux('state-field-folder')!
    expect(missing.classList.contains('ce-over')).toBe(true)
    // A folder that is not a full path is a refusal, not a missing value: it stays in the flow.
    n.type('field-folder', 'docs')
    expect(n.state('field-folder')).toBe('Full path needed')
    const refusal = n.ux('state-field-folder')!
    expect(refusal.classList.contains('ce-over')).toBe(false)
  })

  it('the rule takes the state out of the flow, on the label row of the field', () => {
    const r = /\.ce-dlg \.nd-state\.ce-over \{[^}]*position: absolute/
    expect(has(r), String(r)).toBe(true)
    const f = /\.ce-dlg \.cb-field\[data-ux-id="field-name"\][^{]*\{[^}]*position: relative/
    expect(has(f), String(f)).toBe(true)
  })
})

describe('R2 TONE: one state, one tone, wherever it is said', () => {
  it('a refusal in a shut group is red on its row, on the group line and on the More line', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    add(n, '--print')
    expect(n.ux('state-startup-arguments')!.getAttribute('data-tone')).toBe('danger')
    expect(n.ux('group-startup-state')!.getAttribute('data-tone')).toBe('danger')
    n.press('more')
    expect(n.ux('more-state')!.getAttribute('data-tone')).toBe('danger')
  })

  it('a refused secret is red on its row and on the Secrets line; a missing value stays in the warning tone', async () => {
    const n = await mount({ initial: savedConfig({ shellOnly: true, provider: undefined, terminalOptions: { command: 'deploy {secret}' } } as never) })
    n.press('secret-arg-add')
    n.type('secret-arg-input', 'a\u0000b')
    expect(n.ux('state-secret-arg')!.getAttribute('data-tone')).toBe('danger')
    expect(n.ux('group-secrets-state')!.getAttribute('data-tone')).toBe('danger')
  })

  it('a machine that is needed is red under the Machine field, as it has been', async () => {
    const n = await mount({ initial: savedConfig({ sessionType: 'ssh', workingDirectory: '~', sshConfig: { host: '', port: 22, username: 'u', remotePath: '~' } as never }) })
    expect(n.ux('state-field-machine')!.getAttribute('data-tone')).toBe('danger')
  })
})

describe('R2 SECRET: the words of a typed value, and Change', () => {
  const term = () => savedConfig({ shellOnly: true, provider: undefined, terminalOptions: { command: 'deploy {secret}' } } as never)

  it('a value typed on a new config is New; on a saved config it is Next start', async () => {
    const fresh = await mount()
    fresh.press('tab-terminal')
    fresh.press('secret-arg-add')
    fresh.type('secret-arg-input', 'hunter2')
    expect(fresh.ux('secret-arg-state')!.textContent).toBe('New')
    fresh.unmount()
    const saved = await mount({ initial: term() })
    saved.press('secret-arg-add')
    saved.type('secret-arg-input', 'hunter2')
    expect(saved.ux('secret-arg-state')!.textContent).toBe('Next start')
  })

  it('Change is not drawn while its field is open; it is drawn for a stored value that is not being changed', async () => {
    const n = await mount({ initial: savedConfig({ shellOnly: true, provider: undefined, terminalOptions: { command: 'deploy {secret}', hasSecretArg: true } } as never) })
    expect(n.ux('secret-arg-change')).not.toBeNull()
    n.press('secret-arg-change')
    expect(n.ux('secret-arg-input')).not.toBeNull()
    expect(n.ux('secret-arg-change')).toBeNull()
    expect(n.ux('secret-arg-remove')).not.toBeNull()
  })
})

describe('R2 FOOTER: the second press of Delete looks like what it does', () => {
  it('the first press makes Delete red and says what the next press does; leaving it puts it back', async () => {
    const n = await mount({ initial: savedConfig() })
    const del = n.ux('btn-delete') as HTMLButtonElement
    expect(del.hasAttribute('data-danger')).toBe(false)
    n.press('btn-delete')
    expect(del.hasAttribute('data-danger')).toBe(true)
    expect(del.title.length).toBeGreaterThan(5)
    expect(del.title.toLowerCase()).toContain('delete')
    act(() => { del.focus() })
    act(() => { del.blur() })
    expect(del.hasAttribute('data-danger')).toBe(false)
    expect(n.onDelete).not.toHaveBeenCalled()
  })
})

describe('R2 STYLES: the rules the review pictures asked for', () => {
  it('a chip with a tone is coloured', () => {
    expect(has(/\.ce-dlg \.cb-arg\[data-tone="danger"\]/), String(/\.ce-dlg \.cb-arg\[data-tone="danger"\]/)).toBe(true)
    expect(has(/\.ce-dlg \.cb-arg\[data-tone="warn"\]/), String(/\.ce-dlg \.cb-arg\[data-tone="warn"\]/)).toBe(true)
  })
  it('the body of a shut form has nothing to scroll: the More line hangs 4px below the form, so the form pads it', () => {
    expect(has(/\.ce-body > \.cb-form \{[^}]*padding:[^}]*4px/), String(/\.ce-body > \.cb-form \{[^}]*padding:[^}]*4px/)).toBe(true)
  })
  it('the head holds a gap under the tabs, so a scrolled body clips below them', () => {
    expect(has(/\.ce-head \{[^}]*padding-bottom: 8px/), String(/\.ce-head \{[^}]*padding-bottom: 8px/)).toBe(true)
  })
  it('a state with a dot has a gap between the dot and its word', () => {
    expect(has(/\.ce-dlg \.nd-state \{[^}]*gap: 5px/), String(/\.ce-dlg \.nd-state \{[^}]*gap: 5px/)).toBe(true)
    expect(has(/\.ce-dlg \.nd-state \.nd-dot \{[^}]*margin-right: 0/), String(/\.ce-dlg \.nd-state \.nd-dot \{[^}]*margin-right: 0/)).toBe(true)
  })
  it('an input with a list (the Name row\'s kept container names) hides Chromium\'s picker arrow, which the app\'s dark theme does not style', () => {
    expect(has(/\.cb-input\[list\]::-webkit-calendar-picker-indicator \{[^}]*display: none/), String(/\.cb-input\[list\]::-webkit-calendar-picker-indicator \{ display: none/)).toBe(true)
  })
})
