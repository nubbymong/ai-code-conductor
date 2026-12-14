// @vitest-environment jsdom
/**
 * The command dialog asks WHAT THE BUTTON DOES first, and shows exactly what it
 * will type. Backlog items 17 and 18.
 *
 * The old dialog had one "Prompt" field that was a shell line for the partner
 * terminal and an English sentence for Claude, with a placeholder that only
 * fitted one of them, and no way to see the button before saving it.
 *
 * Command buttons v1 (approved 2026-12-11; ADR-040, PR 2): one switch,
 * Prompt / Command / Page; the field named by the kind; the preview is the
 * chip itself in the dialog's head; the rest in More. 2.1.3-beta.38: a new
 * button opens on the kind picked last (kept in command-bar-ui.json as
 * lastButtonKind), Prompt the first time; most cases below speak of a user
 * whose last pick was Command, and the first describe of the kind itself.
 */
import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// CommandDialog only needs the swatch list from SessionDialog; the real module
// drags in the whole config/registry/theme graph.
vi.mock('../../../src/renderer/components/SessionDialog', () => ({
  COLOR_SWATCHES: ['#00FFFF', '#FF00FF', '#00FF7F'],
  default: () => null,
}))
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({ sections: [], addSection: vi.fn() }),
}))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))

const { default: CommandDialog, previewLine, kindOf, targetFor } =
  await import('../../../src/renderer/components/CommandDialog')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { useCommandBarStore, coerceCommandBarUi } = await import('../../../src/renderer/stores/commandBarStore')
/** The kind picked last in a new button's switch, as the bar's preferences hold it (none: never picked). */
const pickedLast = (kind?: 'prompt' | 'shell' | 'page') => useCommandBarStore.setState({ state: coerceCommandBarUi(kind ? { lastButtonKind: kind } : {}) })
const remembered = () => useCommandBarStore.getState().state.lastButtonKind
// The two sessions these tests speak of: a local Claude session, and a
// terminal-only one whose main pane is itself a shell (ADR-018 D2).
const claudeCaps = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)
const shellCaps = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg', shellOnly: true } as never)

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  pickedLast('shell')
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byTest = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function render(props: Record<string, unknown>) {
  const onConfirm = vi.fn()
  act(() => {
    root.render(React.createElement(CommandDialog, { onConfirm, onCancel: vi.fn(), ...props } as never))
  })
  return { onConfirm }
}

const labelInput = () => byTest<HTMLInputElement>('command-label')!
const openMore = () => act(() => { byTest('command-more')!.click() })
const addArg = (value: string) => {
  if (!byTest('command-arg-input')) act(() => { byTest('command-arg-add')!.click() })
  act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, value) })
  act(() => { byTest<HTMLInputElement>('command-arg-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
}

const pick = (kind: 'prompt' | 'shell' | 'page') => act(() => { byTest(`command-kind-${kind}`)!.click() })
const checkedKind = () => q('[data-testid="command-field-kind"] [aria-checked="true"]')?.getAttribute('data-kind')

describe('a new button opens on the kind picked last, Prompt the first time (2.1.3-beta.38)', () => {
  it('never picked: it opens on Prompt, aimed at the agent, with the prompt\'s icon and colour; opening saves nothing', () => {
    pickedLast()
    const { onConfirm } = render({ capabilities: claudeCaps, configId: 'cfg' })
    expect(checkedKind()).toBe('prompt')
    expect(byTest('command-text-name')!.textContent).toBe('Prompt')
    expect(remembered()).toBeUndefined()
    act(() => { type(labelInput(), 'Fix'); type(byTest<HTMLTextAreaElement>('command-text')!, 'fix the lint') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'prompt', target: 'claude', icon: 'chat', color: '#89B4FA' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
    expect(remembered()).toBeUndefined()
  })

  it('it opens on the kind picked last, with that kind\'s icon and colour', () => {
    for (const [kind, icon, color] of [['shell', 'play', '#A6E3A1'], ['page', 'globe', '#94E2D5'], ['prompt', 'chat', '#89B4FA']] as const) {
      pickedLast(kind)
      const { onConfirm } = render({ capabilities: claudeCaps, configId: 'cfg' })
      expect(checkedKind(), kind).toBe(kind)
      act(() => { type(labelInput(), 'B') })
      if (kind === 'page') act(() => { type(byTest<HTMLInputElement>('command-page-url')!, 'https://example.com') })
      else act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, 'x') })
      act(() => { byTest('command-submit')!.click() })
      expect(onConfirm.mock.calls[0][0], kind).toMatchObject({ kind, icon, color })
      act(() => { root.unmount() }); root = createRoot(container)
    }
  })

  it('a pick in a new button\'s switch is kept at the pick, a cancelled dialog too, and the next new button opens on it', () => {
    pickedLast()
    const first = render({ capabilities: claudeCaps, configId: 'cfg' })
    pick('page')
    expect(remembered()).toBe('page')
    pick('shell')
    expect(remembered()).toBe('shell')
    act(() => { byTest('command-cancel')!.click() })
    expect(first.onConfirm).not.toHaveBeenCalled()
    act(() => { root.unmount() }); root = createRoot(container)
    render({ capabilities: claudeCaps, configId: 'cfg' })
    expect(checkedKind()).toBe('shell')
  })

  it('a pick with the arrow keys is kept too', () => {
    pickedLast()
    render({ capabilities: claudeCaps, configId: 'cfg' })
    act(() => { byTest('command-field-kind')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(checkedKind()).toBe('shell')
    expect(remembered()).toBe('shell')
  })

  it('an edit opens on its own kind, and a pick inside an edit is not kept', () => {
    pickedLast('page')
    render({ capabilities: claudeCaps, configId: 'cfg', initial: { id: 'e', label: 'E', prompt: 'npm test', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell' } })
    expect(checkedKind()).toBe('shell')
    pick('prompt')
    expect(checkedKind()).toBe('prompt')
    expect(remembered()).toBe('page')
  })

  it('a tab with no agent: a remembered (or first) Prompt opens on Command, and that is not kept', () => {
    for (const last of [undefined, 'prompt'] as const) {
      pickedLast(last)
      render({ capabilities: shellCaps })
      expect(checkedKind(), String(last)).toBe('shell')
      expect(byTest<HTMLButtonElement>('command-kind-prompt')!.disabled).toBe(true)
      expect(remembered(), String(last)).toBe(last)
      act(() => { root.unmount() }); root = createRoot(container)
    }
    pickedLast('page')
    render({ capabilities: shellCaps })
    expect(checkedKind()).toBe('page')
  })
})

describe('the dialog asks what the button does FIRST (Command buttons v1: one switch)', () => {
  it('one switch of three; a new button opens on the kind picked last (Command here), with its fields, and cannot submit empty', () => {
    render({})
    const kinds = Array.from(byTest('command-field-kind')!.querySelectorAll('[role="radio"]'))
    expect(kinds.map((k) => k.textContent)).toEqual(['Prompt', 'Command', 'Page'])
    expect(byTest('command-kind-shell')!.getAttribute('aria-checked')).toBe('true')
    expect(byTest('command-text')).not.toBeNull()
    expect(byTest('command-preview')).not.toBeNull()
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(true)
    expect(byTest('command-submit')!.textContent).toBe('Create')
  })

  it('Command produces a shell-kind button aimed at the partner shell', () => {
    const { onConfirm } = render({ configId: 'cfg' })
    act(() => { type(labelInput(), 'Tests'); type(byTest<HTMLTextAreaElement>('command-text')!, 'npm test') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].target).toBe('partner')
    expect(onConfirm.mock.calls[0][0].kind).toBe('shell')
    expect(onConfirm.mock.calls[0][0].prompt).toBe('npm test')
  })

  it('Prompt produces a prompt-kind button aimed at the agent', () => {
    const { onConfirm } = render({ configId: 'cfg' })
    act(() => { byTest('command-kind-prompt')!.click() })
    act(() => { type(labelInput(), 'Fix'); type(byTest<HTMLTextAreaElement>('command-text')!, 'fix the lint') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0].target).toBe('claude')
    expect(onConfirm.mock.calls[0][0].kind).toBe('prompt')
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
  })

  it('the second field is named by the kind, mono for a command, with the kind\'s own placeholder', () => {
    render({})
    const text = () => byTest<HTMLTextAreaElement>('command-text')!
    expect(byTest('command-text-name')!.textContent).toBe('Command')
    expect(text().getAttribute('placeholder')).toBe('npm test')
    expect(text().classList.contains('cb-input--mono')).toBe(true)
    act(() => { byTest('command-kind-prompt')!.click() })
    expect(byTest('command-text-name')!.textContent).toBe('Prompt')
    expect(text().getAttribute('placeholder')).toBe('Review the diff')
    expect(text().classList.contains('cb-input--mono')).toBe(false)
  })

  it('EDIT opens with the kind read off the stored target', () => {
    render({
      initial: { id: 'x', label: 'Old', prompt: 'dir', scope: 'global', target: 'partner' },
    })
    expect(byTest('command-kind-shell')!.getAttribute('aria-checked')).toBe('true')
    expect(byTest('command-kind-prompt')!.getAttribute('aria-checked')).toBe('false')
    expect(byTest('command-text')).not.toBeNull()
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(false)
    expect(byTest('command-submit')!.textContent).toBe('Save')
  })
})

describe('a terminal-only session has no agent to prompt', () => {
  it('Prompt is drawn, off; Where it runs offers This terminal first, then this computer\'s partner', () => {
    render({ capabilities: shellCaps })
    expect(byTest<HTMLButtonElement>('command-kind-prompt')!.disabled).toBe(true)
    expect(byTest('command-kind-shell')!.getAttribute('aria-checked')).toBe('true')
    expect(q('[role="radiogroup"][aria-label="Where it runs"]')).not.toBeNull()
    const term = byTest<HTMLButtonElement>('command-where-terminal')!
    const here = byTest<HTMLButtonElement>('command-where-here')!
    expect(term.textContent).toBe('This terminal')
    expect(here.textContent).toBe('This computer')
    expect(term.getAttribute('aria-checked')).toBe('true')
  })

  it('the legacy prop still works: mainPaneIsShell alone describes a terminal-only session', () => {
    render({ mainPaneIsShell: true })
    expect(byTest<HTMLButtonElement>('command-kind-prompt')!.disabled).toBe(true)
    expect(byTest('command-where-terminal')).not.toBeNull()
  })

  it('This terminal means the main pane, so the target is claude -- the pane the main shell IS', () => {
    const { onConfirm } = render({ capabilities: shellCaps })
    act(() => { type(labelInput(), 'L'); type(byTest<HTMLTextAreaElement>('command-text')!, 'ls') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0].target).toBe('claude')
    expect(onConfirm.mock.calls[0][0].kind).toBe('shell')
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
  })

  it('This computer targets the partner', () => {
    const { onConfirm } = render({ capabilities: shellCaps })
    act(() => { byTest('command-where-here')!.click() })
    act(() => { type(labelInput(), 'L'); type(byTest<HTMLTextAreaElement>('command-text')!, 'ls') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0].target).toBe('partner')
  })

  it('on an agent session there is no This terminal row: the main pane reads prompts', () => {
    // A This config only button on a tab on this computer: its one place is
    // This computer, so Where it runs is not drawn; All configs adds the
    // session's machine, and still no This terminal.
    render({ capabilities: claudeCaps, configId: 'cfg' })
    expect(byTest('command-field-runs')).toBeNull()
    act(() => { byTest('command-more')!.click() })
    act(() => { byTest('command-scope-global')!.click() })
    expect(byTest('command-where-terminal')).toBeNull()
    expect(byTest('command-where-here')).not.toBeNull()
    expect(byTest('command-where-session')!.hasAttribute('data-folded')).toBe(false)
  })

  it('a Global button on a tab on this computer offers the session\'s machine, and opens on it (place absent)', () => {
    const { onConfirm } = render({ capabilities: claudeCaps })
    expect(byTest('command-where-session')!.hasAttribute('data-folded')).toBe(false)
    expect(byTest('command-where-session')!.getAttribute('aria-checked')).toBe('true')
    act(() => { type(labelInput(), 'L'); type(byTest<HTMLTextAreaElement>('command-text')!, 'ls') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ target: 'partner', kind: 'shell' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
  })
})

describe('the preview draws the button as the row will', () => {
  // The preview draws the REAL chip (the bar's own component).
  const previewChip = () => byTest('command-preview')!.querySelector('[data-testid="command-chip"]')!

  it('tracks the label live; "Button", muted, until one is typed', () => {
    render({})
    expect(previewChip().textContent).toContain('Button')
    expect(previewChip().querySelector('[data-testid="command-chip-label"]')!.hasAttribute('data-empty')).toBe(true)
    act(() => { type(labelInput(), 'Start'); type(byTest<HTMLTextAreaElement>('command-text')!, './start.ps1') })
    expect(previewChip().textContent).toContain('Start')
    expect(previewChip().textContent).not.toContain('Button')
    expect(previewChip().querySelector('[data-testid="command-chip-label"]')!.hasAttribute('data-empty')).toBe(false)
  })

  it('arguments are added in More, and saved in order', () => {
    const { onConfirm } = render({})
    act(() => { type(labelInput(), 'Start'); type(byTest<HTMLTextAreaElement>('command-text')!, './start.ps1') })
    openMore()
    addArg('-Port 8080')
    addArg('-Background')
    expect(byTest('command-field-args')!.textContent).toContain('-Port 8080')
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0].defaultArgs).toEqual(['-Port 8080', '-Background'])
  })

  it('the page watch opens one address field, and saving writes it', () => {
    const { onConfirm } = render({})
    act(() => { type(labelInput(), 'Dev'); type(byTest<HTMLTextAreaElement>('command-text')!, 'npm run dev') })
    expect(byTest('command-watch-url')).toBeNull()
    act(() => { byTest<HTMLInputElement>('command-watch-toggle')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-watch-url')!, 'http://localhost:5173') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0].webView).toEqual({ enabled: true, url: 'http://localhost:5173' })
  })

  it('a watch address that is not http or https is refused in a few words, and nothing is saved', () => {
    const { onConfirm } = render({})
    act(() => { type(labelInput(), 'Dev'); type(byTest<HTMLTextAreaElement>('command-text')!, 'npm run dev') })
    act(() => { byTest<HTMLInputElement>('command-watch-toggle')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-watch-url')!, 'file:///etc/passwd') })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(byTest('command-watch-error')!.textContent).toBe('http(s) only')
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('true')
  })
})

describe('the line a button types is shown again, under its field (2.1.3-beta.38)', () => {
  const farCaps = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', sshConfig: { host: 'build.example.test' } } as never, 'build-box')
  const line = () => byTest('command-preview-line')
  const lineText = () => byTest('command-preview-line-text')!.textContent
  const lineAt = () => byTest('command-preview-line-at')!.textContent
  const text = (v: string) => act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, v) })
  afterEach(() => { delete (window as any).electronPlatform })

  it('not drawn while the line is the field as written; drawn once arguments join it, ending in where it runs, whole in its hover', () => {
    render({ capabilities: claudeCaps, configId: 'cfg' })
    text('npm test')
    expect(line()).toBeNull()
    text('  npm test  ')
    expect(line()).toBeNull()
    addArg('--watch')
    expect(lineText()).toBe('npm test --watch')
    expect(lineAt()).toBe('This computer')
    expect(line()!.getAttribute('title')).toBe('npm test --watch')
    expect(line()!.classList.contains('cb-line')).toBe(true)
  })

  it('a secret: the REFERENCE in its token\'s place, never the value; a new button has no id yet, so <id> stands in its name', () => {
    render({ capabilities: claudeCaps, configId: 'cfg' })
    text('deploy --token {secret}')
    expect(line()).toBeNull()
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    expect(lineText()).toBe('deploy --token "${CCC_CMD_SECRET_<id>}"')
    act(() => { type(byTest<HTMLInputElement>('command-secret-value')!, 'not-a-real-value') })
    expect(lineText()).toBe('deploy --token "${CCC_CMD_SECRET_<id>}"')
    expect(line()!.getAttribute('title')).not.toContain('not-a-real-value')
    expect(container.textContent).not.toContain('not-a-real-value')
  })

  it('an edit names its own variable; on Windows the reference is PowerShell\'s', () => {
    ;(window as any).electronPlatform = 'win32'
    render({ capabilities: claudeCaps, configId: 'cfg', initial: { id: 'abc123', label: 'Deploy', prompt: 'deploy', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: true, defaultArgs: ['-Token {secret}'] } })
    expect(lineText()).toBe('deploy -Token "${env:CCC_CMD_SECRET_abc123}"')
  })

  it('a prompt joins its arguments and ends in Agent; a page shows its address as opened, in the Browser pane', () => {
    render({ capabilities: claudeCaps, configId: 'cfg' })
    pick('prompt')
    text('review')
    addArg('--fast')
    expect(lineText()).toBe('review --fast')
    expect(lineAt()).toBe('Agent')
    pick('page')
    act(() => { type(byTest<HTMLInputElement>('command-page-url')!, 'localhost:5173') })
    expect(lineText()).toBe('http://localhost:5173/')
    expect(lineAt()).toBe('Browser pane')
    act(() => { type(byTest<HTMLInputElement>('command-page-url')!, 'https://example.com/') })
    expect(line()).toBeNull()
  })

  it('the place word follows Where it runs: the machine by its name, This computer, This terminal', () => {
    render({ capabilities: farCaps, configId: 'cfg' })
    text('uptime'); addArg('-p')
    expect(lineAt()).toBe('build-box')
    act(() => { byTest('command-where-here')!.click() })
    expect(lineAt()).toBe('This computer')
    act(() => { root.unmount() }); root = createRoot(container)
    render({ capabilities: shellCaps })
    text('ls'); addArg('-la')
    expect(lineAt()).toBe('This terminal')
  })

  it('a terminal-only tab on another machine: This terminal ends in This terminal, the machine\'s partner row in the machine\'s name, so the line tells the two rows apart', () => {
    const farTerm = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', shellOnly: true, sshConfig: { host: 'build.example.test' } } as never, 'build-box')
    render({ capabilities: farTerm, configId: 'cfg' })
    text('ls'); addArg('-la')
    expect(byTest('command-where-terminal')).not.toBeNull()
    expect(lineAt()).toBe('This terminal')
    act(() => { byTest('command-where-session')!.click() })
    expect(lineAt()).toBe('build-box')
    act(() => { byTest('command-where-here')!.click() })
    expect(lineAt()).toBe('This computer')
    act(() => { byTest('command-where-terminal')!.click() })
    expect(lineAt()).toBe('This terminal')
  })

  it('one line, cut with an ellipsis; the place word is never cut', () => {
    const css = readFileSync(resolve(__dirname, '../../..', 'src/renderer/styles.css'), 'utf8')
    const rule = (sel: string) => css.match(new RegExp(`^\\${sel} \\{([^}]*)\\}`, 'm'))?.[1] ?? ''
    expect(rule('.cb-line-t')).toMatch(/white-space: nowrap/)
    expect(rule('.cb-line-t')).toMatch(/text-overflow: ellipsis/)
    expect(rule('.cb-line-t')).toMatch(/overflow: hidden/)
    expect(rule('.cb-line-at')).toMatch(/flex: none/)
    expect(rule('.cb-line')).toMatch(/JetBrains Mono/)
  })
})

describe('the pure rules the preview and the bar share', () => {
  it('previewLine is exactly the bar\'s concatenation -- spaces, no quoting', () => {
    expect(previewLine('npm test', [])).toBe('npm test')
    expect(previewLine('npm test', ['--watch', '-t foo'])).toBe('npm test --watch -t foo')
    expect(previewLine('  x  ', ['a'])).toBe('x a')
    expect(previewLine('   ', ['a'])).toBe('')
  })

  it('kind is the stored kind when there is one; a legacy record is read off target and scope', () => {
    expect(kindOf({ kind: 'shell', target: 'claude', scope: 'global' }, claudeCaps)).toBe('shell')
    expect(kindOf({ target: 'partner', scope: 'global' }, claudeCaps)).toBe('shell')
    expect(kindOf({ target: 'claude', scope: 'global' }, claudeCaps)).toBe('prompt')
    expect(kindOf({ scope: 'global' }, claudeCaps)).toBe('prompt')
    // Terminal-only: a Session button of that config is the shell's own line;
    // a Global claude-target button is still a prompt (it cannot run here).
    expect(kindOf({ target: 'claude', scope: 'config' }, shellCaps)).toBe('shell')
    expect(kindOf({ target: 'claude', scope: 'global' }, shellCaps)).toBe('prompt')
    expect(kindOf(undefined, shellCaps)).toBe('prompt')
  })

  it('targetFor: a prompt can only go to the agent; a shell line only to a shell', () => {
    expect(targetFor('prompt', claudeCaps, 'main')).toBe('claude')
    expect(targetFor('page', claudeCaps, 'partner')).toBe('claude')
    expect(targetFor('shell', claudeCaps, 'main')).toBe('partner')
    expect(targetFor('shell', shellCaps, 'main')).toBe('claude')
    expect(targetFor('shell', shellCaps, 'partner')).toBe('partner')
  })
})

describe('a secret argument (shell kind only)', () => {
  const armShell = () => {
    render({ configId: 'cfg' })
    act(() => { type(labelInput(), 'Deploy'); type(byTest<HTMLTextAreaElement>('command-text')!, './deploy.ps1') })
  }

  it('is offered for a shell command; a prompt shows it off, Command only', () => {
    render({})
    act(() => { byTest('command-kind-prompt')!.click() })
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.disabled).toBe(true)
    expect(byTest('command-secret-unavailable')!.textContent).toBe('Command only')
    act(() => { byTest('command-kind-shell')!.click() })
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.disabled).toBe(false)
  })

  it('switched on with no value, the button cannot be created', () => {
    armShell()
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(true)
  })

  it('hands the VALUE to the caller separately, and marks the command -- the value is never in the record', () => {
    const onConfirm = vi.fn()
    act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel: vi.fn(), configId: 'cfg' } as never)) })
    act(() => { type(labelInput(), 'Deploy'); type(byTest<HTMLTextAreaElement>('command-text')!, './deploy.ps1') })
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-secret-value')!, 'sk-verysecret') })
    act(() => { byTest('command-submit')!.click() })
    const [record, secret] = onConfirm.mock.calls[0]
    expect(record.hasSecretArg).toBe(true)
    expect(secret).toBe('sk-verysecret')
    expect(JSON.stringify(record)).not.toContain('sk-verysecret')
  })

  it('the value is never on screen nor in the record: the line keeps {secret}, and the value field is a password field', () => {
    const onConfirm = vi.fn()
    act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel: vi.fn(), configId: 'cfg' } as never)) })
    act(() => { type(labelInput(), 'Deploy'); type(byTest<HTMLTextAreaElement>('command-text')!, './deploy.ps1') })
    addArg('-Token {secret}')
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    expect(byTest('command-secret-token-missing')).toBeNull()
    act(() => { type(byTest<HTMLInputElement>('command-secret-value')!, 'sk-verysecret') })
    expect(byTest<HTMLInputElement>('command-secret-value')!.type).toBe('password')
    expect(container.textContent).not.toContain('sk-verysecret')
    act(() => { byTest('command-submit')!.click() })
    const [record] = onConfirm.mock.calls[0]
    expect(record.defaultArgs).toEqual(['-Token {secret}'])
    expect(JSON.stringify(record)).not.toContain('sk-verysecret')
  })

  it('a secret on with no {secret} in the line says so in a few words', () => {
    armShell()
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    expect(byTest('command-secret-token-missing')!.textContent).toBe('No {secret} token')
  })

  it('on edit, a stored secret is kept unless replaced, and switching it off reports that', () => {
    const onConfirm = vi.fn()
    act(() => {
      root.render(React.createElement(CommandDialog, {
        onConfirm, onCancel: vi.fn(), configId: 'cfg',
        initial: { id: 'abc123', label: 'Deploy', prompt: './deploy.ps1', scope: 'global', target: 'partner', hasSecretArg: true, defaultArgs: ['-T {secret}'] },
      } as never))
    })
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.checked).toBe(true)
    // Nothing typed: submit is allowed (stored value stays), and no value is handed over.
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(false)
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[0][0].hasSecretArg).toBe(true)
    expect(onConfirm.mock.calls[0][1]).toBeUndefined()
    // Switch it off: the record says so, which is the caller's cue to delete.
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    act(() => { byTest('command-submit')!.click() })
    expect(onConfirm.mock.calls[1][0].hasSecretArg).toBeUndefined()
  })
})
