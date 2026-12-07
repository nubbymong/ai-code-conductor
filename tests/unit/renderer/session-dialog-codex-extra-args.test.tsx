// @vitest-environment jsdom
/**
 * P3.11 (row 62): the session dialog's Extra CLI arguments for Codex, driven
 * through the REAL dialog. One field for both assistants (one render: the same
 * label, help button, input and hint shape), saved as the config's
 * codexOptions.extraArgs (claudeOptions.extraArgs for Claude Code): trimmed,
 * and nothing for a blank. Round 1 (B2): while the value is one the
 * assistant's rule refuses, the field says why under it and Save waits (the
 * footer names it), for either assistant; a saved value the rule refuses is
 * dropped at launch (tests/unit/main/codex-extra-args-launch.test.ts).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { computeAccessibleName } from 'dom-accessibility-api'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/configStore', () => ({
  useConfigStore: (sel: any) => sel({ groups: [], addGroup: vi.fn(), sections: [], addSection: vi.fn() }),
}))

;(window as any).electronAPI = {
  debug: { isEnabled: vi.fn().mockResolvedValue(false) },
  dialog: { openFolder: vi.fn().mockResolvedValue(null) },
  credentials: { save: vi.fn(), delete: vi.fn() },
  legacyVersion: {
    fetchVersions: vi.fn().mockResolvedValue([]),
    isInstalled: vi.fn().mockResolvedValue(false),
    install: vi.fn().mockResolvedValue({ ok: true }),
    onInstallProgress: vi.fn().mockReturnValue(() => {}),
  },
}
;(window as any).electronPlatform = 'win32'

import SessionDialog from '../../../src/renderer/components/SessionDialog'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { snapshot } from './accounts-snapshot-harness'
import { claudeExtraArgsProblem } from '../../../src/shared/extra-args'
import { BYPASS_IN_CYCLE_WARNING, CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING, SETTINGS_CARRIED_WARNING } from '../../../src/shared/extra-args-marks'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useProviderAccountsStore.setState({ snapshot: snapshot({ externalDefaults: [{ providerId: 'codex', home: '~/.codex' }] }), loaded: true })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: true, codexAnswered: true } })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

function render(props: Record<string, unknown> = {}) {
  const onConfirm = vi.fn()
  act(() => { root.render(React.createElement(SessionDialog, { onConfirm, onCancel: vi.fn(), ...props } as any)) })
  return onConfirm
}
function card(group: string, title: string): HTMLInputElement {
  const g = container.querySelector(`[role="radiogroup"][aria-label="${group}"]`)!
  const lab = Array.from(g.querySelectorAll('label')).find((l) => l.querySelector('span')?.textContent === title)!
  return lab.querySelector('input[type="radio"]') as HTMLInputElement
}
function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
function newConfig(provider: 'Codex' | 'Claude Code'): ReturnType<typeof vi.fn> {
  const onConfirm = render()
  act(() => { card('Provider', provider).click() })
  act(() => { card('Connection', 'Local').click() })
  const wd = Array.from(container.querySelectorAll('input')).find((i) => (i as HTMLInputElement).placeholder === 'C:\\path\\to\\project') as HTMLInputElement
  setInput(wd, 'C:\\proj')
  const label = Array.from(container.querySelectorAll('input')).find((i) => (i as HTMLInputElement).placeholder === 'e.g. App Dev') as HTMLInputElement
  setInput(label, 'api-server')
  return onConfirm
}
const submit = () => act(() => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
const saved = (onConfirm: ReturnType<typeof vi.fn>) => onConfirm.mock.calls[0][0]

/** The Extra CLI arguments field: its label, its help button and its input. */
function field() {
  const labels = Array.from(container.querySelectorAll('label')).filter((l) => l.textContent === 'Extra CLI arguments')
  expect(labels).toHaveLength(1)
  const row = labels[0].parentElement!
  const help = row.querySelector('button[aria-label="About extra CLI arguments"]') as HTMLButtonElement
  const input = row.parentElement!.querySelector('input[type="text"]') as HTMLInputElement
  return { row, help, input, box: row.parentElement! }
}

describe('a Codex config has the Extra CLI arguments field (row 62)', () => {
  it('shows the same field, after the Permissions, and saves what is typed, trimmed', () => {
    const onConfirm = newCodexConfig()
    const f = field()
    expect(f.help).not.toBeNull()
    expect(f.input.className).toMatch(/font-mono/)
    const perms = container.querySelector('input[name="codex-permissions"]')!
    expect(perms.compareDocumentPosition(f.input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    setInput(f.input, '  --search --add-dir /srv/shared  ')
    submit()
    expect(saved(onConfirm).codexOptions.extraArgs).toBe('--search --add-dir /srv/shared')
    expect(saved(onConfirm).claudeOptions?.extraArgs).toBeUndefined()
  })

  it('saves nothing for a blank field', () => {
    const onConfirm = newCodexConfig()
    setInput(field().input, '   ')
    submit()
    expect(saved(onConfirm).codexOptions.extraArgs).toBeUndefined()
  })

  it('an edit reopens what is stored and keeps it', () => {
    const onConfirm = render({ initial: { id: 'c1', provider: 'codex', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '', codexOptions: { permissionsPreset: 'auto', extraArgs: '--no-alt-screen' } } })
    expect(field().input.value).toBe('--no-alt-screen')
    submit()
    expect(saved(onConfirm).codexOptions).toEqual({ permissionsPreset: 'auto', extraArgs: '--no-alt-screen' })
  })

  it('its help says each word is one argument, and what the app refuses', () => {
    newCodexConfig()
    const f = field()
    act(() => { f.help.click() })
    const hint = f.box.querySelector('p')!.textContent!
    expect(hint).toMatch(/one argument/i)
    expect(hint).toMatch(/--model/)
    expect(hint).toMatch(/-c/)
    expect(hint).toMatch(/--sandbox/)
    expect(hint).toMatch(/--cd/)
    expect(hint).toMatch(/--worktree/)
    expect(hint).toMatch(/--profile/)
    expect(hint).toMatch(/opening prompt/)
    expect(hint).toMatch(/--add-dir \.\/docs/)
    expect(hint).toMatch(/account, provider or endpoint/)
    expect(hint).toMatch(/command/)
  })

  function newCodexConfig() { return newConfig('Codex') }
})

describe('Claude Code\'s field is the same field', () => {
  it('saves claudeOptions.extraArgs as before, and a Codex config never inherits it', () => {
    const onConfirm = render({ initial: { id: 'c2', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '', claudeOptions: { extraArgs: '--verbose' } } })
    const f = field()
    expect(f.input.value).toBe('--verbose')
    expect(f.input.placeholder).toBe('--verbose --add-dir F:\\shared_libs')
    setInput(f.input, ' --verbose --add-dir=docs ')
    submit()
    expect(saved(onConfirm).claudeOptions.extraArgs).toBe('--verbose --add-dir=docs')
    expect(saved(onConfirm).codexOptions).toBeUndefined()
  })

  it('both sections render the one field: the same label, help button and input', () => {
    newConfig('Claude Code')
    const claude = field()
    const claudeShape = { label: claude.row.outerHTML, input: claude.input.className }
    setInput(claude.input, '--verbose')
    act(() => { card('Provider', 'Codex').click() })
    const codex = field()
    expect(codex.row.outerHTML.replace(/xargs-cx/g, 'xargs')).toBe(claudeShape.label)
    expect(codex.input.className).toBe(claudeShape.input)
    // What was typed for one assistant stays with it.
    expect(codex.input.value).toBe('')
  })

  it('its help says the words go after the app\'s own options, and what the app refuses, as the Codex field does', () => {
    render({ initial: { id: 'c3', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '' } })
    const f = field()
    act(() => { f.help.click() })
    const hint = f.box.querySelector('p')!.textContent!
    expect(hint).toMatch(/^Advanced\. Added to the claude command after the app's own options; start with an option\. /)
    expect(hint).not.toMatch(/one argument/i)
    // aicc_planning #544 part 2 (S33): what is taken, each value after an = sign.
    expect(hint).toMatch(/Taken, each value after an = sign: --setting-sources, --mcp-config and --plugin-dir \(a full path\), --strict-mcp-config, --agent=<name>, --teammate-mode=in-process, --allow-dangerously-skip-permissions and --restricted, and channels right after --channels or --dangerously-load-development-channels, each as server:<name> or plugin:<name>@<marketplace>\./)
    // What is refused, and that each refusal says its own reason, naming the app's control.
    expect(hint).toMatch(/Refused, each with its own reason under the field: an option the app sets from its own control \(--model is Starting model, --permission-mode is Permission mode, --resume is the resume list\)/)
    for (const flag of ['--print', '--cloud', '--init', '--fork-session', '--settings', '--worktree', '--bare', '--safe-mode']) expect(hint).toContain(flag)
    expect(hint).toContain('mcp (or /logout)')
    expect(hint).toContain('an address (name://)')
    expect(hint).toMatch(/give a folder as --add-dir=docs\.$/)
    expect(hint).not.toMatch(/exactly as typed/)
    // Each option the hint says is taken, the rule takes; each it says is refused, the rule refuses.
    for (const v of ['--setting-sources=user', '--mcp-config=/m.json', '--plugin-dir=/p', '--strict-mcp-config', '--agent=x', '--teammate-mode=in-process', '--allow-dangerously-skip-permissions', '--restricted']) {
      expect(claudeExtraArgsProblem(v), v).toBeNull()
    }
    for (const v of ['--model', '--permission-mode', '--resume', '--print', '--cloud', '--init', '--fork-session', '--settings', '--worktree', '--bare', '--safe-mode']) {
      expect(claudeExtraArgsProblem(v), v).not.toBeNull()
    }
  })

  // Fixer 10 (gate 3 quality nit 1): the label names its input, in both
  // sections, so the field is not known by its placeholder.
  it('the label names the input: its accessible name is "Extra CLI arguments" in both sections', () => {
    newConfig('Claude Code')
    expect(computeAccessibleName(field().input)).toBe('Extra CLI arguments')
    act(() => { card('Provider', 'Codex').click() })
    const codex = field()
    expect(computeAccessibleName(codex.input)).toBe('Extra CLI arguments')
    expect(codex.input.id).toBeTruthy()
    expect(container.querySelectorAll(`#${codex.input.id}`)).toHaveLength(1)
  })
})

// Round 1 (B2): the rule's message under the field, and Save held back, while
// the value is refused; for either assistant, each by its own rule.
const footer = () => container.querySelector('[data-testid="session-dialog-validation"]')!.textContent ?? ''
const saveButton = () => container.querySelector('[data-testid="session-dialog-submit"]') as HTMLButtonElement
const inline = () => container.querySelector('[data-testid="extra-args-problem"]')

describe('a refused value is said under the field, and Save waits (round 1, B2)', () => {
  it('Codex: the rule\'s message under the field and in the footer; Save disabled and not taken; a fixed value saves', () => {
    const onConfirm = newConfig('Codex')
    const f = field()
    expect(inline()).toBeNull()
    // Fixer 10 (ADR-009 D3): the footer's status line is the one announcer, so
    // it is a status region, in the page and empty before the bad value, and
    // the same element says it after.
    const status = container.querySelector('[data-testid="session-dialog-validation"]')!
    expect(status.getAttribute('role')).toBe('status')
    expect(status.textContent).toBe('')
    setInput(f.input, '--search --model=gpt-5')
    expect(container.querySelector('[data-testid="session-dialog-validation"]')).toBe(status)
    expect(inline()?.textContent).toBe(`Extra CLI arguments: "--model=gpt-5" sets the model; the app sets it from the config's Model`)
    // Gate 3 (quality item 7): the message is tied to the input (invalid, and
    // described by it), so a screen reader says it with the field; the
    // footer's status line, always in the page, is the one announcer.
    expect(f.input.getAttribute('aria-invalid')).toBe('true')
    expect(inline()?.id).toBeTruthy()
    expect(f.input.getAttribute('aria-describedby')).toBe(inline()?.id)
    expect(inline()?.getAttribute('aria-live')).toBeNull()
    expect(inline()?.getAttribute('role')).toBeNull()
    expect(footer()).toMatch(/Extra CLI arguments: "--model=gpt-5"/)
    expect(saveButton().disabled).toBe(true)
    submit()
    expect(onConfirm).not.toHaveBeenCalled()
    for (const bad of ['login', '--worktree', '--not-so-yolo', '--add-dir a;b', '--add-dir x\\']) {
      setInput(f.input, bad)
      expect(inline(), bad).not.toBeNull()
      expect(saveButton().disabled, bad).toBe(true)
    }
    setInput(f.input, '--search --add-dir ./docs')
    expect(inline()).toBeNull()
    expect(f.input.getAttribute('aria-invalid')).toBeNull()
    expect(f.input.getAttribute('aria-describedby')).toBeNull()
    expect(saveButton().disabled).toBe(false)
    submit()
    expect(saved(onConfirm).codexOptions.extraArgs).toBe('--search --add-dir ./docs')
  })

  it('Codex: an edit whose stored value is refused says so on opening, and Save waits until it is fixed', () => {
    const onConfirm = render({ initial: { id: 'c3', provider: 'codex', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '', codexOptions: { permissionsPreset: 'auto', extraArgs: '--yolo' } } })
    expect(inline()?.textContent).toMatch(/"--yolo"/)
    submit()
    expect(onConfirm).not.toHaveBeenCalled()
    setInput(field().input, '')
    submit()
    expect(saved(onConfirm).codexOptions.extraArgs).toBeUndefined()
  })

  it('Claude Code: its own rule, the same way', () => {
    const onConfirm = render({ initial: { id: 'c4', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '' } })
    const f = field()
    setInput(f.input, '--settings x.json')
    expect(inline()?.textContent).toMatch(/^Extra CLI arguments: /)
    expect(saveButton().disabled).toBe(true)
    submit()
    expect(onConfirm).not.toHaveBeenCalled()
    setInput(f.input, '--verbose --add-dir F:\\shared_libs')
    expect(inline()).toBeNull()
    submit()
    expect(saved(onConfirm).claudeOptions.extraArgs).toBe('--verbose --add-dir F:\\shared_libs')
  })

  // Gate 3 (quality item 7, nit): what the changelog says, pinned. A Claude
  // Code config that already carries a saved value its rule refuses says so on
  // opening, and Save waits until it is fixed.
  it('Claude Code: an edit whose stored value is refused says so on opening, and Save waits until it is fixed', () => {
    const onConfirm = render({ initial: { id: 'c5', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '', claudeOptions: { extraArgs: '--settings x.json' } } })
    const f = field()
    expect(f.input.value).toBe('--settings x.json')
    expect(inline()?.textContent).toMatch(/^Extra CLI arguments: /)
    expect(footer()).toMatch(/Extra CLI arguments: /)
    expect(saveButton().disabled).toBe(true)
    submit()
    expect(onConfirm).not.toHaveBeenCalled()
    setInput(f.input, '--verbose')
    expect(inline()).toBeNull()
    expect(saveButton().disabled).toBe(false)
    submit()
    expect(saved(onConfirm).claudeOptions.extraArgs).toBe('--verbose')
  })

  // aicc_planning #544: the owner's value, a development channel, is taken and
  // saved as typed; a refused option says its own reason under the field,
  // naming the dialog's own control for the same thing.
  it('Claude Code: a channel option with its channels saves as typed; --dangerously-skip-permissions says its own reason', () => {
    const onConfirm = render({ initial: { id: 'c6', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '' } })
    const f = field()
    setInput(f.input, '--dangerously-skip-permissions')
    expect(inline()?.textContent).toBe('Extra CLI arguments: "--dangerously-skip-permissions" lets Claude Code do anything without asking; the app does that from Permission mode, as Bypass')
    expect(saveButton().disabled).toBe(true)
    setInput(f.input, '--dangerously-load-development-channels server:agent-orchestration')
    expect(inline()).toBeNull()
    expect(saveButton().disabled).toBe(false)
    submit()
    expect(saved(onConfirm).claudeOptions.extraArgs).toBe('--dangerously-load-development-channels server:agent-orchestration')
  })

  it('Claude Code: the development option mis-spelt is told the spelling, not the permission reason', () => {
    render({ initial: { id: 'c8', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '' } })
    const f = field()
    setInput(f.input, '--dangerously-load-development-channel server:agent-orchestration')
    expect(inline()?.textContent).toBe('Extra CLI arguments: "--dangerously-load-development-channel": give a channel option exactly as --channels or --dangerously-load-development-channels')
    expect(saveButton().disabled).toBe(true)
    setInput(f.input, '--channels plugin:a@b \\-d')
    expect(inline()?.textContent).toBe('Extra CLI arguments: "\\-d" after --channels: a backslash before a hyphen ends this list in some shells and not in others; write the next option without the backslash')
    expect(saveButton().disabled).toBe(true)
  })

  it('Claude Code: a channel with no channel option before it says where a channel goes', () => {
    render({ initial: { id: 'c7', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '' } })
    setInput(field().input, 'server:agent-orchestration')
    expect(inline()?.textContent).toMatch(/^Extra CLI arguments: "server:agent-orchestration": a word that starts with an address .*; a channel goes right after --channels or --dangerously-load-development-channels$/)
    expect(saveButton().disabled).toBe(true)
  })
})

// aicc_planning #544 part 2 (S32, S33; lane L16.3): an accepted option that
// lets something other than the user put text into the session, or lets
// Claude Code act without asking, says so under the field in the Bypass
// hint's tone; the rule reads the config's own Permission mode.
const warnings = () => Array.from(container.querySelectorAll('[data-testid="extra-args-warning"]')).map((p) => p.textContent)
function permissionSelect(): HTMLSelectElement {
  const label = Array.from(container.querySelectorAll('label')).find((l) => l.textContent === 'Permission mode')!
  return label.parentElement!.querySelector('select') as HTMLSelectElement
}
function choose(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  act(() => { setter.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })) })
}

describe('the warning line under the field (S32)', () => {
  const claude = () => render({ initial: { id: 'w1', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: 'C:\\proj', color: '' } })
  it('a channel says what a channel can do; the development option says Claude Code asks first, in the Bypass hint\'s tone', () => {
    claude()
    expect(warnings()).toEqual([])
    setInput(field().input, '--channels plugin:telegram@claude-plugins-official')
    expect(warnings()).toEqual([CHANNEL_WARNING])
    setInput(field().input, '--dangerously-load-development-channels server:agent-orchestration')
    expect(warnings()).toEqual([CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING])
    const line = container.querySelector('[data-testid="extra-args-warning"]')!
    expect(line.className).toContain('text-[var(--status-danger)]')
    expect(inline()).toBeNull()
    expect(saveButton().disabled).toBe(false)
  })
  it('--allow-dangerously-skip-permissions says Shift+Tab can reach Bypass', () => {
    claude()
    setInput(field().input, '--allow-dangerously-skip-permissions')
    expect(warnings()).toEqual([BYPASS_IN_CYCLE_WARNING])
  })
  it('an accepted option that widens nothing says nothing; a refused value shows its reason, not a warning', () => {
    claude()
    setInput(field().input, '--agent=reviewer --strict-mcp-config --mcp-config=C:\\tools\\mcp.json')
    expect(warnings()).toEqual([])
    expect(inline()?.textContent ?? null).toBeNull()
    setInput(field().input, '--channels plugin:a@b --model=x')
    expect(warnings()).toEqual([])
    expect(inline()).not.toBeNull()
  })
  it('--restricted with Permission mode Bypass is refused under the field, and Save waits; another mode takes it', () => {
    const onConfirm = claude()
    setInput(field().input, '--restricted')
    expect(inline()).toBeNull()
    choose(permissionSelect(), 'bypassPermissions')
    expect(inline()?.textContent).toBe('Extra CLI arguments: "--restricted" refuses Permission mode Bypass, which this config uses, so the session would not start; choose another Permission mode, or remove --restricted')
    expect(saveButton().disabled).toBe(true)
    choose(permissionSelect(), 'plan')
    expect(inline()).toBeNull()
    submit()
    expect(saved(onConfirm).claudeOptions.extraArgs).toBe('--restricted')
  })
  // Review fix round (MAJOR): --restricted and --setting-sources narrow less
  // in the app than their names say; the dialog says what still applies.
  it('--restricted, or --setting-sources leaving a file out, says the settings and hooks the app still carries', () => {
    claude()
    setInput(field().input, '--restricted')
    expect(warnings()).toEqual([SETTINGS_CARRIED_WARNING])
    setInput(field().input, '--setting-sources=project')
    expect(warnings()).toEqual([SETTINGS_CARRIED_WARNING])
    setInput(field().input, '--setting-sources=user,project,local')
    expect(warnings()).toEqual([])
  })
})

// Review fix round (MINOR): a path value is held to the machine the launch
// reads it on, as the door holds it: this computer's own for a local config.
describe('a drive path is held to the machine the session runs on', () => {
  const claude = () => render({ initial: { id: 'w1', provider: 'claude', sessionType: 'local', label: 'x', workingDirectory: '/home/me/proj', color: '' } })
  it('on a Mac or Linux computer: refused under the field with its reason, and Save waits; on Windows, taken', () => {
    const w = window as unknown as { electronPlatform?: string }
    try {
      w.electronPlatform = 'linux'
      claude()
      setInput(field().input, '--mcp-config=C:\\tools\\mcp.json')
      expect(inline()?.textContent).toBe(`Extra CLI arguments: ${claudeExtraArgsProblem('--mcp-config=C:\\tools\\mcp.json', { host: 'posix' })}`)
      expect(inline()?.textContent).toMatch(/is a Windows drive path, and this session runs on a Mac or Linux machine/)
      expect(saveButton().disabled).toBe(true)
      setInput(field().input, '--mcp-config=/home/me/mcp.json')
      expect(inline()).toBeNull()
    } finally {
      w.electronPlatform = 'win32'
    }
    act(() => { root.unmount() })
    root = createRoot(container)
    claude()
    setInput(field().input, '--mcp-config=C:\\tools\\mcp.json')
    expect(inline()).toBeNull()
  })
})
