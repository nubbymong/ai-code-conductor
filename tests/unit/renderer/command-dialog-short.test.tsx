// @vitest-environment jsdom
/**
 * The short button dialog (Command buttons v1, approved 2026-12-11, canvas
 * b02fbd20; ADR-040, PR 2), as drawn:
 *
 *   head      New button / Edit button, and the chip itself as the preview
 *   kind      one switch, Prompt / Command / Page; a new button opens on the
 *             kind picked last (2.1.3-beta.38), Prompt the first time
 *   fields    Label, then the kind's own field (Prompt, Command or Page)
 *   where     drawn only when there is a choice (2.1.3-beta.38): more than
 *             one row shows, or a Command has none chosen. Prompt: its one
 *             row is Agent, so none. Page: none. Command on a far tab: the
 *             machine by its name, then This computer. Command on a tab on
 *             this computer: This computer (none drawn), the session's
 *             machine folded unless All configs
 *   More      closed at open: Icon, Colour, Section, Shows in (All configs /
 *             This config only / Selected configs, 2.1.3-beta.38, the
 *             switch on the line under its name), Arguments, Secret (on every
 *             kind, 2.1.3-beta.38: Command only; this computer only), Send
 *             to all (on every kind: Prompt only; All configs only), Page
 *             watch. More opens by itself the first time a Command holds
 *             {secret}
 *   footer    Cancel, Create / Save; Escape closes
 *
 * And the no-fluff rule: no sentence anywhere in it. A text node is a name or
 * a state of one to three words; only a refusal the shared rules write (a
 * secret value or a page the app cannot take) says more, in one line.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const store = vi.hoisted(() => ({ sections: [] as unknown[], addSection: vi.fn(), clearReview: vi.fn() }))
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({ sections: store.sections, addSection: store.addSection, clearReview: store.clearReview }),
}))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))

const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { useCommandBarStore, coerceCommandBarUi } = await import('../../../src/renderer/stores/commandBarStore')
/** The kind picked last in a new button's switch (2.1.3-beta.38: a new button opens on it; none: Prompt). */
const pickedLast = (kind?: 'prompt' | 'shell' | 'page') => useCommandBarStore.setState({ state: coerceCommandBarUi(kind ? { lastButtonKind: kind } : {}) })

const near = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)
const far = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', sshConfig: { host: '192.0.2.9' } } as never, 'pi5')
const farTerm = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', shellOnly: true, sshConfig: { host: '192.0.2.9' } } as never, 'pi5')
const nearTerm = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg', shellOnly: true } as never)

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  store.sections = []
  // Most cases speak of a user whose last pick in a new button was Command.
  pickedLast('shell')
})
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byTest = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function render(props: Record<string, unknown>) {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel, configId: 'cfg', ...props } as never)) })
  return { onConfirm, onCancel }
}
const click = (id: string) => act(() => { byTest(id)!.click() })
const fill = (label: string, text: string) => act(() => { type(byTest<HTMLInputElement>('command-label')!, label); type(byTest<HTMLTextAreaElement>('command-text')!, text) })
const submit = () => act(() => { byTest<HTMLButtonElement>('command-submit')!.click() })
/** The rows of Where it runs that show, by key. */
const rows = () => Array.from(container.querySelectorAll('[data-testid="command-runs-in"] [role="radio"]:not([data-folded])')).map((r) => r.getAttribute('data-choice'))
const rowName = (key: string) => q(`[data-testid="command-where-${key}"] .nd-row-n`)!.textContent
const checked = () => q('[data-testid="command-runs-in"] [aria-checked="true"]')?.getAttribute('data-choice') ?? null

describe('the head, the kind switch and the fields', () => {
  it('New button, the chip as preview, one switch of three opening on Prompt the first time, Label then Prompt', () => {
    pickedLast()
    render({ capabilities: near })
    expect(byTest('command-dialog-title')!.textContent).toBe('New button')
    expect(q('[data-testid="command-preview"] [data-testid="command-chip"]')).not.toBeNull()
    expect(byTest('command-field-kind')!.getAttribute('role')).toBe('radiogroup')
    expect(Array.from(byTest('command-field-kind')!.querySelectorAll('[role="radio"]')).map((r) => r.textContent)).toEqual(['Prompt', 'Command', 'Page'])
    expect(byTest('command-kind-prompt')!.getAttribute('aria-checked')).toBe('true')
    const names = () => Array.from(container.querySelectorAll('.cb-form > .cb-field > .cb-lab')).map((l) => l.textContent)
    expect(names()).toEqual(['Label', 'Prompt'])
    click('command-kind-shell')
    expect(names()).toEqual(['Label', 'Command'])
    click('command-scope-global')
    expect(names()).toEqual(['Label', 'Command', 'Where it runs'])
  })

  it('Prompt and Page change the second field\'s name and placeholder; Page has no Where it runs', () => {
    render({ capabilities: near })
    click('command-kind-prompt')
    expect(byTest('command-text-name')!.textContent).toBe('Prompt')
    expect(byTest('command-text')!.getAttribute('placeholder')).toBe('Review the diff')
    click('command-kind-page')
    expect(byTest('command-page-url')!.getAttribute('placeholder')).toBe('https://')
    expect(byTest('command-field-runs')).toBeNull()
  })

  it('More is closed at open, and opens in place', () => {
    render({ capabilities: near })
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('false')
    expect(byTest('command-more-fold')!.hasAttribute('data-open')).toBe(false)
    click('command-more')
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('true')
    expect(byTest('command-more-fold')!.hasAttribute('data-open')).toBe(true)
    const names = () => Array.from(container.querySelectorAll('[data-testid="command-more-fold"] .cb-mrow-n')).map((n) => n.textContent)
    expect(names()).toEqual(['Icon', 'Colour', 'Section', 'Shows in', 'Arguments', 'Secret', 'Send to all', 'Page watch'])
    click('command-kind-prompt')
    expect(names()).toEqual(['Icon', 'Colour', 'Section', 'Shows in', 'Arguments', 'Secret', 'Send to all', 'Page watch'])
    click('command-kind-page')
    expect(names()).toEqual(['Icon', 'Colour', 'Section', 'Shows in', 'Secret', 'Send to all'])
  })

  it('Edit button and Save on an edit', () => {
    render({ capabilities: near, initial: { id: 'x', label: 'Old', prompt: 'dir', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell' } })
    expect(byTest('command-dialog-title')!.textContent).toBe('Edit button')
    expect(byTest('command-submit')!.textContent).toBe('Save')
    expect(byTest('command-cancel')!.textContent).toBe('Cancel')
  })
})

describe('Where it runs is drawn only when there is a choice (2.1.3-beta.38)', () => {
  const drawn = () => byTest('command-field-runs') !== null
  it('never for a Prompt or a Page, on any tab', () => {
    for (const caps of [near, far, nearTerm, farTerm]) {
      for (const scope of ['config', 'global'] as const) {
        render({ capabilities: caps, presetScope: scope })
        click('command-kind-page')
        expect(drawn(), `page ${scope}`).toBe(false)
        if (caps.agent) {
          click('command-kind-prompt')
          expect(drawn(), `prompt ${scope}`).toBe(false)
        }
        act(() => { root.unmount() }); root = createRoot(container)
      }
    }
  })

  it('not for a This config only Command on an agent tab on this computer (its one row is This computer); drawn for All configs', () => {
    const { onConfirm } = render({ capabilities: near })
    expect(drawn()).toBe(false)
    fill('Up', 'uptime'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'shell', target: 'partner', scope: 'config' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
    click('command-scope-global')
    expect(drawn()).toBe(true)
    expect(rows()).toEqual(['session', 'here'])
  })

  it('drawn wherever there is a choice: a far tab, a terminal-only tab', () => {
    for (const caps of [far, nearTerm, farTerm]) {
      render({ capabilities: caps })
      expect(drawn(), caps.machineName ?? 'near terminal').toBe(true)
      act(() => { root.unmount() }); root = createRoot(container)
    }
  })

  it('drawn for a Command with no row chosen (a place this build does not know), even where it would fold to one', () => {
    const { onConfirm } = render({ capabilities: near, initial: { id: 'u', label: 'U', prompt: 'x', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', place: 'mars' } })
    expect(drawn()).toBe(true)
    expect(checked()).toBeNull()
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(true)
    click('command-where-here')
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(false)
    submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'shell', target: 'partner' })
  })
})

describe('Where it runs, per case, and what it stores', () => {
  it('a prompt: Agent, not drawn; stored prompt to the agent, no place', () => {
    const { onConfirm } = render({ capabilities: far })
    click('command-kind-prompt')
    expect(byTest('command-field-runs')).toBeNull()
    fill('Fix', 'fix it'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'prompt', target: 'claude' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
  })

  it('a command on a far tab: the machine, then This computer; stored partner, place absent or here', () => {
    const { onConfirm } = render({ capabilities: far })
    expect(rows()).toEqual(['session', 'here'])
    expect(rowName('session')).toBe('pi5')
    expect(rowName('here')).toBe('This computer')
    expect(checked()).toBe('session')
    fill('Up', 'uptime'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'shell', target: 'partner' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
    click('command-where-here'); submit()
    expect(onConfirm.mock.calls[1][0]).toMatchObject({ kind: 'shell', target: 'partner', place: 'here' })
  })

  it('a command on a tab on this computer: This computer; the session\'s machine folded unless All configs', () => {
    render({ capabilities: nearTerm })
    expect(rows()).toEqual(['terminal', 'here'])
    expect(byTest('command-where-session')!.hasAttribute('data-folded')).toBe(true)
    click('command-where-here')
    expect(checked()).toBe('here')
    click('command-scope-global')
    expect(rows()).toEqual(['terminal', 'session', 'here'])
    expect(rowName('session')).toBe("Session's machine")
  })

  it('a terminal-only tab offers This terminal first; stored to the main pane, no place', () => {
    const { onConfirm } = render({ capabilities: farTerm })
    expect(rows()).toEqual(['terminal', 'session', 'here'])
    expect(rowName('terminal')).toBe('This terminal')
    fill('Ls', 'ls'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'shell', target: 'claude' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
  })

  it('a This config only button edited on a tab on this computer keeps its place, whichever it holds (one row: not drawn)', () => {
    const { onConfirm } = render({ capabilities: near, initial: { id: 'h', label: 'H', prompt: 'x', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', place: 'here' } })
    expect(byTest('command-field-runs')).toBeNull()
    submit()
    expect(onConfirm.mock.calls[0][0].place).toBe('here')
    act(() => { root.unmount() }); root = createRoot(container)
    const second = render({ capabilities: near, initial: { id: 's', label: 'S', prompt: 'x', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell' } })
    expect(byTest('command-field-runs')).toBeNull()
    submit()
    expect(second.onConfirm.mock.calls[0][0].place).toBeUndefined()
  })

  it('an edit shows its stored place on a far tab', () => {
    render({ capabilities: far, initial: { id: 'h', label: 'H', prompt: 'x', scope: 'global', target: 'partner', kind: 'shell', place: 'here' } })
    expect(checked()).toBe('here')
    act(() => { root.unmount() }); root = createRoot(container)
    render({ capabilities: far, initial: { id: 's', label: 'S', prompt: 'x', scope: 'global', target: 'partner', kind: 'shell' } })
    expect(checked()).toBe('session')
  })

  it('a place this build does not know is no row chosen, and the button cannot be saved until one is', () => {
    const { onConfirm } = render({ capabilities: far, initial: { id: 'u', label: 'U', prompt: 'x', scope: 'global', target: 'partner', kind: 'shell', place: 'mars' } })
    expect(checked()).toBeNull()
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(true)
    click('command-where-here')
    submit()
    expect(onConfirm.mock.calls[0][0].place).toBe('here')
  })
})

describe('Secret and Send to all', () => {
  it('a secret is unavailable on the machine, "this computer only"; picking the machine turns it off', () => {
    render({ capabilities: far })
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.disabled).toBe(true)
    expect(byTest('command-secret-unavailable')!.textContent).toBe('this computer only')
    click('command-where-here')
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.disabled).toBe(false)
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.checked).toBe(true)
    click('command-where-session')
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.checked).toBe(false)
  })

  it('a Global or session\'s-machine button made on a tab on this computer can still hold a secret', () => {
    render({ capabilities: near, presetScope: 'global' })
    expect(checked()).toBe('session')
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.disabled).toBe(false)
    expect(byTest('command-secret-unavailable')).toBeNull()
  })

  it('Send to all on a This config only prompt: "All configs only"', () => {
    render({ capabilities: near })
    click('command-kind-prompt')
    expect(byTest<HTMLInputElement>('command-broadcast-toggle')!.disabled).toBe(true)
    expect(byTest('command-broadcast-hint')!.textContent).toBe('All configs only')
    click('command-scope-global')
    expect(byTest<HTMLInputElement>('command-broadcast-toggle')!.disabled).toBe(false)
    expect(byTest('command-broadcast-hint')).toBeNull()
  })
})

describe('the secret is findable on every kind, and says when and where it arrives (2.1.3-beta.38)', () => {
  const secret = () => byTest<HTMLInputElement>('command-secret-toggle')!
  const sendToAll = () => byTest<HTMLInputElement>('command-broadcast-toggle')!
  afterEach(() => { delete (window as any).electronPlatform })

  it('Secret is drawn for every kind: on a Prompt and a Page off, "Command only"; on a Command as before', () => {
    render({ capabilities: near })
    click('command-more')
    for (const kind of ['prompt', 'page'] as const) {
      click(`command-kind-${kind}`)
      expect(secret().checked, kind).toBe(false)
      expect(secret().disabled, kind).toBe(true)
      expect(byTest('command-field-secret')!.getAttribute('aria-disabled'), kind).toBe('true')
      expect(byTest('command-secret-unavailable')!.textContent, kind).toBe('Command only')
    }
    click('command-kind-shell')
    expect(secret().disabled).toBe(false)
    expect(byTest('command-secret-unavailable')).toBeNull()
  })

  it('Send to all is drawn for every kind: on a Command and a Page off, "Prompt only"', () => {
    render({ capabilities: near, presetScope: 'global' })
    click('command-more')
    for (const kind of ['shell', 'page'] as const) {
      click(`command-kind-${kind}`)
      expect(sendToAll().checked, kind).toBe(false)
      expect(sendToAll().disabled, kind).toBe(true)
      expect(byTest('command-broadcast-hint')!.textContent, kind).toBe('Prompt only')
    }
    click('command-kind-prompt')
    expect(sendToAll().disabled).toBe(false)
    expect(byTest('command-broadcast-hint')).toBeNull()
  })

  it('More opens by itself the first time a Command\'s text holds {secret}, and only the first time', () => {
    render({ capabilities: near })
    const more = () => byTest('command-more')!.getAttribute('aria-expanded')
    act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, 'deploy --token') })
    expect(more()).toBe('false')
    act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, 'deploy --token {secret}') })
    expect(more()).toBe('true')
    click('command-more')
    expect(more()).toBe('false')
    act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, 'deploy --token {secret} --x') })
    act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, 'deploy') })
    act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, 'deploy {secret}') })
    expect(more()).toBe('false')
  })

  it('an argument holding {secret} opens it too; a Prompt holding it does not; an edit that holds it opens closed', () => {
    render({ capabilities: near })
    click('command-more'); click('command-more')
    act(() => { byTest('command-arg-add')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, '-t {secret}') })
    act(() => { byTest('command-arg-confirm')!.click() })
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('true')
    act(() => { root.unmount() }); root = createRoot(container)
    render({ capabilities: near })
    click('command-kind-prompt')
    act(() => { type(byTest<HTMLTextAreaElement>('command-text')!, 'use {secret}') })
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('false')
    act(() => { root.unmount() }); root = createRoot(container)
    render({ capabilities: near, initial: { id: 'k', label: 'K', prompt: 'deploy {secret}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: true } })
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('false')
  })

  it('a NEW value typed says Next shell start; a secret on names the shell that expands it', () => {
    for (const [platform, shell] of [['win32', 'PowerShell'], ['darwin', 'bash, zsh'], ['linux', 'bash, zsh']] as const) {
      ;(window as any).electronPlatform = platform
      render({ capabilities: near })
      click('command-more')
      expect(byTest('command-secret-shell'), platform).toBeNull()
      act(() => { secret().click() })
      expect(byTest('command-secret-shell')!.textContent, platform).toBe(shell)
      expect(byTest('command-secret-next'), platform).toBeNull()
      act(() => { type(byTest<HTMLInputElement>('command-secret-value')!, 'not-a-real-value') })
      expect(byTest('command-secret-next')!.textContent, platform).toBe('Next shell start')
      expect(container.textContent).not.toContain('not-a-real-value')
      act(() => { secret().click() })
      expect(byTest('command-secret-shell'), platform).toBeNull()
      expect(byTest('command-secret-next'), platform).toBeNull()
      act(() => { root.unmount() }); root = createRoot(container)
    }
  })

  it('a stored secret kept (nothing typed) names its shell, and no Next shell start', () => {
    render({ capabilities: near, initial: { id: 'k', label: 'K', prompt: 'deploy {secret}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: true } })
    click('command-more')
    expect(byTest('command-secret-shell')!.textContent).toBe('bash, zsh')
    expect(byTest('command-secret-next')).toBeNull()
  })
})

describe('what More holds, said as states (2.1.3-beta.38)', () => {
  const holds = () => Array.from(container.querySelectorAll('[data-testid="command-more-holds"] > span')).map((s) => s.textContent)
  const FULL = { id: 'f', label: 'F', prompt: 'deploy {secret}', scope: 'config' as const, configId: 'cfg', target: 'partner' as const, kind: 'shell' as const, sectionId: 'sec1', defaultArgs: ['--env prod'], hasSecretArg: true, webView: { enabled: true, url: 'http://localhost:3000' } }

  it('with More closed its line names what it holds beyond the defaults, in row order; open, the rows say it', () => {
    store.sections = [{ id: 'sec1', name: 'Ops', scope: 'config', configId: 'cfg' }]
    render({ capabilities: near, initial: FULL })
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('false')
    expect(holds()).toEqual(['Section', 'Arguments', 'Secret', 'Page watch'])
    click('command-more')
    expect(byTest('command-more-holds')).toBeNull()
    click('command-more')
    expect(holds()).toEqual(['Section', 'Arguments', 'Secret', 'Page watch'])
  })

  it('a new button holds nothing beyond the defaults; Send to all on is named', () => {
    render({ capabilities: near, presetScope: 'global' })
    expect(byTest('command-more-holds')).toBeNull()
    click('command-kind-prompt')
    click('command-more')
    act(() => { byTest<HTMLInputElement>('command-broadcast-toggle')!.click() })
    click('command-more')
    expect(holds()).toEqual(['Send to all'])
  })

  it('the More line never shows a secret\'s value, only that there is one', () => {
    render({ capabilities: near })
    fill('Deploy', 'deploy {secret}')
    act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-secret-value')!, 'not-a-real-value') })
    click('command-more')
    expect(byTest('command-more')!.getAttribute('aria-expanded')).toBe('false')
    expect(holds()).toEqual(['Secret'])
    expect(byTest('command-more')!.textContent).not.toContain('not-a-real-value')
    expect(container.textContent).not.toContain('not-a-real-value')
  })

  it('an argument holding a space: Not quoted; with arguments, the key Ctrl+click, for one run', () => {
    render({ capabilities: near })
    click('command-more')
    expect(byTest('command-args-key')).toBeNull()
    act(() => { byTest('command-arg-add')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, '--watch') })
    act(() => { byTest('command-arg-confirm')!.click() })
    expect(byTest('command-args-not-quoted')).toBeNull()
    expect(byTest('command-args-key')!.textContent).toBe('Ctrl+click')
    expect(byTest('command-args-key')!.getAttribute('title')).toBe('For one run')
    act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, '-t my test') })
    act(() => { byTest('command-arg-confirm')!.click() })
    expect(byTest('command-args-not-quoted')!.textContent).toBe('Not quoted')
  })

  it('Send to all on: the key Shift+click; off, or where it cannot be on, none', () => {
    render({ capabilities: near, presetScope: 'global' })
    click('command-kind-prompt')
    click('command-more')
    expect(byTest('command-broadcast-key')).toBeNull()
    act(() => { byTest<HTMLInputElement>('command-broadcast-toggle')!.click() })
    expect(byTest('command-broadcast-key')!.textContent).toBe('Shift+click')
    click('command-scope-config')
    expect(byTest('command-broadcast-key')).toBeNull()
  })
})

describe('the footer and Escape', () => {
  it('Escape closes; Cancel closes', () => {
    const { onCancel } = render({ capabilities: near })
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(onCancel).toHaveBeenCalledTimes(1)
    click('command-cancel')
    expect(onCancel).toHaveBeenCalledTimes(2)
  })

  it('Add on a tab with a config opens on This config only', () => {
    render({ capabilities: near })
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('true')
  })
})

describe('review fix round: keyboard, a This terminal button, the approved ids, the preview', () => {
  /** The rows of Where it runs the Tab key can land on (tabIndex 0). */
  const tabStops = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid="command-runs-in"] [role="radio"]')).filter((r) => r.tabIndex === 0).map((r) => r.getAttribute('data-choice'))

  it('a place this build does not know: Tab still reaches Where it runs (its first row), and an arrow picks a row', () => {
    const { onConfirm } = render({ capabilities: far, initial: { id: 'u', label: 'U', prompt: 'x', scope: 'global', target: 'partner', kind: 'shell', place: 'mars' } })
    expect(checked()).toBeNull()
    expect(tabStops()).toEqual(['session'])
    act(() => { byTest('command-runs-in')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })) })
    expect(checked()).toBe('session')
    expect(tabStops()).toEqual(['session'])
    submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ target: 'partner' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
  })

  it('a picked row is the one tab stop; a folded row never is', () => {
    render({ capabilities: nearTerm })
    click('command-where-here')
    expect(tabStops()).toEqual(['here'])
  })

  it('a Global This terminal button edited from Settings or an agent tab keeps This terminal, and a save stores it unmoved', () => {
    // Settings' caps for a Global button: an agent session on this computer.
    const { onConfirm } = render({ capabilities: near, configId: undefined, initial: { id: 't', label: 'T', prompt: 'ls', scope: 'global', target: 'claude', kind: 'shell' } })
    expect(rows()).toEqual(['terminal', 'session', 'here'])
    expect(checked()).toBe('terminal')
    submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'shell', target: 'claude' })
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
    act(() => { root.unmount() }); root = createRoot(container)
    // On a far agent tab too; picking a partner row still moves it, when asked.
    const second = render({ capabilities: far, initial: { id: 't', label: 'T', prompt: 'ls', scope: 'global', target: 'claude', kind: 'shell' } })
    expect(checked()).toBe('terminal')
    click('command-where-here')
    submit()
    expect(second.onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'shell', target: 'partner', place: 'here' })
  })

  it('a new command on an agent tab offers no This terminal row', () => {
    render({ capabilities: far })
    expect(rows()).toEqual(['session', 'here'])
  })

  it('the approved design\'s ids: the title, Cancel, Save, and the note beside the machine of a Global button', () => {
    render({ capabilities: far, presetScope: 'global' })
    expect(q('[data-ux-id="cb-dialog-title"]')!.textContent).toBe('New button')
    expect(q('[data-ux-id="cb-dialog-cancel"]')!.textContent).toBe('Cancel')
    expect(q('[data-ux-id="cb-dialog-save"]')!.textContent).toBe('Create')
    expect(q('[data-testid="command-where-session"] [data-ux-id="cb-where-session-machine-note"]')!.textContent).toBe("session's machine")
    click('command-scope-config')
    expect(q('[data-ux-id="cb-where-session-machine-note"]')).toBeNull()
  })

  it('the preview draws the bar chip\'s marks: an argument\'s chevron', () => {
    render({ capabilities: near, initial: { id: 'a', label: 'A', prompt: 'npm run build', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', defaultArgs: ['--watch'] } })
    expect(q('[data-testid="command-preview"] [data-testid="command-args-mark"]')).not.toBeNull()
  })

  it('the Section pick carries its caret', () => {
    render({ capabilities: near })
    expect(q('[data-testid="command-field-section"] .cb-select-at > .cb-caret')).not.toBeNull()
  })

  it('Send to all\'s refusal is keyed on the reason, every reason has its words', async () => {
    const { BROADCAST_WHY } = await import('../../../src/renderer/components/CommandDialog')
    const { BROADCAST_BLOCKED, BROADCAST_WHY: held } = await import('../../../src/renderer/lib/commandBroadcast')
    expect(Object.values(BROADCAST_BLOCKED).map((r) => BROADCAST_WHY[r])).toEqual(['Prompt only', 'All configs only', 'Has arguments'])
    // The right-click menu says them too: one map, held in the lib.
    expect(BROADCAST_WHY).toBe(held)
  })
})

describe('Shows in says All configs and This config only, from one module (2.1.3-beta.38)', () => {
  it('the words module holds the words once; the stored values, band keys and test ids do not change', async () => {
    const { SHOWS_IN_WORDS } = await import('../../../src/renderer/lib/shows-in-words')
    expect(SHOWS_IN_WORDS).toEqual({ global: 'All configs', config: 'This config only', selected: 'Selected configs', globalOnly: 'All configs only' })
    expect(Object.isFrozen(SHOWS_IN_WORDS)).toBe(true)
  })

  it('the two halves of Shows in, by their test ids and the approved ux ids', () => {
    const { onConfirm } = render({ capabilities: near })
    click('command-more')
    const all = byTest('command-scope-global')!
    const one = byTest('command-scope-config')!
    expect(all.textContent).toBe('All configs')
    expect(one.textContent).toBe('This config only')
    expect(all.getAttribute('data-ux-id')).toBe('cb-more-shows-in-global')
    expect(one.getAttribute('data-ux-id')).toBe('cb-more-shows-in-session')
    expect(one.getAttribute('aria-checked')).toBe('true')
    click('command-scope-global')
    expect(all.getAttribute('aria-checked')).toBe('true')
    fill('Up', 'uptime'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ scope: 'global' })
    expect(onConfirm.mock.calls[0][0].configId).toBeUndefined()
  })

  it('the dialog\'s source names neither Global nor Session as a word the user reads', () => {
    const text = readFileSync(resolve(__dirname, '../../..', 'src/renderer/components/CommandDialog.tsx'), 'utf8')
    expect(text).not.toMatch(/>\s*(Global|Session)\s*</)
    expect(text).not.toMatch(/'(Global|Session) only'/)
  })

  it('the switch grows to fit its words: no fixed width, three equal halves, and a half never wraps', () => {
    const css = readFileSync(resolve(__dirname, '../../..', 'src/renderer/styles.css'), 'utf8')
    const rule = (sel: string) => css.match(new RegExp(`^${sel.replace(/[.>*]/g, (c) => `\\${c}`)} \\{([^}]*)\\}`, 'm'))?.[1] ?? ''
    expect(rule('.cb-sw2')).not.toMatch(/(^|;)\s*width:/)
    expect(rule('.cb-sw2')).toMatch(/grid-template-columns: repeat\(3, 1fr\)/)
    expect(rule('.cb-sw2 > button')).toMatch(/white-space: nowrap/)
  })
})

describe('no sentence in the dialog (the no-fluff rule)', () => {
  /** The refusals the shared rules write, in one line each: the only text
   *  allowed past three words. */
  const REFUSALS = ['command-secret-problem', 'command-secret-named-problem', 'command-secret-placement-problem', 'command-page-error']
  /** A user's own text (a label, a section name, an argument, the line the
   *  button types) is theirs. */
  const USER_TEXT = ['.cb-arg', 'textarea', 'option', '[data-testid="command-chip-label"]', '[data-testid="command-preview-line"]', '.cb-cfg-n']
  function longTextNodes(): string[] {
    const out: string[] = []
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement!
      if (REFUSALS.some((id) => el.closest(`[data-testid="${id}"]`))) continue
      if (USER_TEXT.some((sel) => el.closest(sel))) continue
      const words = (n.textContent ?? '').trim().split(/\s+/).filter(Boolean)
      if (words.length > 3) out.push(n.textContent!.trim())
    }
    return out
  }
  /** Also a title or an aria-label is not a sentence, but a hover may give a
   *  refusal its full reason. */
  const states: Array<[string, () => void]> = [
    ['a new command on a far tab, More open', () => { render({ capabilities: far }); click('command-more') }],
    ['a new command on a tab on this computer, Global, secret and watch on', () => {
      render({ capabilities: near, presetScope: 'global' }); click('command-more')
      act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
      act(() => { byTest<HTMLInputElement>('command-watch-toggle')!.click() })
      click('command-arg-add')
    }],
    ['a Session prompt, Send to all refused', () => { render({ capabilities: near }); click('command-kind-prompt'); click('command-more') }],
    ['a command with arguments and a secret: the line it types', () => {
      render({ capabilities: far }); fill('Deploy', 'deploy {secret}')
      click('command-where-here')
      act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
      for (const arg of ['--dry-run', '--region eu', '--verbose']) {
        if (!byTest('command-arg-input')) act(() => { byTest('command-arg-add')!.click() })
        act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, arg) })
        act(() => { byTest('command-arg-confirm')!.click() })
      }
      expect(byTest('command-preview-line')!.textContent!.split(/\s+/).length).toBeGreaterThan(3)
    }],
    ['an edit holding everything, More closed: its line names each', () => {
      store.sections = [{ id: 'sec1', name: 'Ops', scope: 'config', configId: 'cfg' }]
      render({ capabilities: near, initial: { id: 'f', label: 'F', prompt: 'deploy {secret}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', sectionId: 'sec1', defaultArgs: ['--env prod'], hasSecretArg: true, webView: { enabled: true, url: 'http://localhost:3000' } } })
    }],
    ['arguments with a space and Send to all on, More open: Not quoted, the keys', () => {
      render({ capabilities: near, presetScope: 'global' }); click('command-kind-prompt'); click('command-more')
      act(() => { byTest<HTMLInputElement>('command-broadcast-toggle')!.click() })
      act(() => { byTest('command-arg-add')!.click() })
      act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, '-m two words') })
      act(() => { byTest('command-arg-confirm')!.click() })
    }],
    ['a prompt, More open: Secret Command only', () => { render({ capabilities: near, presetScope: 'global' }); click('command-kind-prompt'); click('command-more') }],
    ['a command with a new secret value: Next shell start, its shell', () => {
      render({ capabilities: near }); fill('Deploy', 'deploy {secret}')
      act(() => { byTest<HTMLInputElement>('command-secret-toggle')!.click() })
      act(() => { type(byTest<HTMLInputElement>('command-secret-value')!, 'not-a-real-value') })
    }],
    ['an edit holding named secrets, More open: a refused name, a name taken, No token, a new value, Add', () => {
      render({ capabilities: near, initial: { id: 'n', label: 'N', prompt: 'fetch {secret:API} {secret:DB} {secret:KEY}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }, { id: 'dd44', name: 'KEY' }] } })
      click('command-more')
      const named = Array.from(container.querySelectorAll<HTMLElement>('[data-testid="command-secret-row"]'))
      const nameOf = (r: HTMLElement) => r.querySelector<HTMLInputElement>('[data-testid="command-secret-name"]')!
      act(() => { type(nameOf(named[0]), '9lives') })
      act(() => { type(nameOf(named[1]), 'KEY') })
      act(() => { type(named[2].querySelector<HTMLInputElement>('[data-testid="command-secret-named-value"]')!, 'not-a-real-value') })
      act(() => { byTest('command-secret-add')!.click() })
      expect(byTest('command-secret-name-problem')).not.toBeNull()
      expect(byTest('command-secret-named-next')).not.toBeNull()
    }],
    ['an edit holding named secrets, switched to All configs: the secrets\' reach beside Shows in', () => {
      render({ capabilities: near, initial: { id: 'n', label: 'N', prompt: 'fetch {secret:API} {secret:DB}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }] } })
      click('command-more')
      click('command-scope-global')
      expect(byTest('command-scope-secret')!.textContent).toBe('Secrets: every shell')
    }],
    ['an edit holding a secret, more configs ticked: the count of configs it newly reaches', () => {
      render({ capabilities: near, configs: [{ id: 'cfg', label: 'App Dev' }, { id: 'cfgA', label: 'The long config name of a site' }], initial: { id: 'u', label: 'U', prompt: 'deploy {secret}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: true } })
      click('command-more')
      click('command-scope-selected')
      act(() => { q<HTMLInputElement>('[data-testid="command-config"][data-config-id="cfgA"] input')!.click() })
      expect(byTest('command-scope-secret')!.textContent).toBe('Secret: +1 config')
    }],
    ['a {secret} that no secret fills: No secret', () => {
      render({ capabilities: near }); fill('Deploy', 'deploy {secret}')
      expect(byTest('command-secret-unfilled')!.textContent).toBe('No secret')
    }],
    ['a named secret whose token is not in the text: No token', () => {
      render({ capabilities: near, initial: { id: 'n', label: 'N', prompt: 'fetch', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', secrets: [{ id: 'bb22', name: 'API' }] } })
      click('command-more')
      expect(byTest('command-secret-named-token-missing')).not.toBeNull()
    }],
    ['a page, with the new section field open', () => {
      render({ capabilities: near }); click('command-kind-page'); click('command-more')
      const select = byTest<HTMLSelectElement>('command-section')!
      act(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, '__new__'); select.dispatchEvent(new Event('change', { bubbles: true })) })
    }],
    ['an edit with every review reason and a secret that will be dropped', () => {
      render({ capabilities: farTerm, initial: { id: 'r', label: 'R', prompt: 'x', scope: 'global', target: 'claude', kind: 'shell', hasSecretArg: true, defaultArgs: ['-T', '{secret}'], needsReview: ['secret-like-arg', 'prompt-inert-on-shell-configs', 'section-dissolved', 'ssh-partner-is-local'] } })
      click('command-kind-prompt')
      click('command-more')
    }],
    ['Selected configs, More open, nothing ticked: Pick a config, the list of configs', () => {
      render({ capabilities: near, configs: [{ id: 'cfgA', label: 'The long config name of a site' }, { id: 'cfg', label: 'App Dev' }] })
      fill('E2E', 'npm run e2e'); click('command-more'); click('command-scope-selected')
      act(() => { q<HTMLInputElement>('[data-testid="command-config"][data-config-id="cfg"] input')!.click() })
      expect(byTest('command-configs-none')).not.toBeNull()
    }],
    ['Selected configs off: fewer than two saved configs', () => { render({ capabilities: near, configs: [{ id: 'cfg', label: 'App Dev' }] }); click('command-more') }],
    ['a watch address refused', () => {
      render({ capabilities: near }); fill('Dev', 'npm run dev')
      act(() => { byTest<HTMLInputElement>('command-watch-toggle')!.click() })
      act(() => { type(byTest<HTMLInputElement>('command-watch-url')!, 'ftp://x') })
      submit()
    }],
  ]
  for (const [name, arrange] of states) {
    it(`no text node over three words: ${name}`, () => {
      arrange()
      expect(container.textContent!.length).toBeGreaterThan(0)
      expect(longTextNodes()).toEqual([])
    })
  }

  it('the guard can fail: a sentence is caught', () => {
    render({ capabilities: near })
    const p = document.createElement('p')
    p.textContent = 'This button runs on the machine'
    q('.cb-form')!.appendChild(p)
    expect(longTextNodes()).toEqual(['This button runs on the machine'])
  })
})

describe('"this PC" is said nowhere', () => {
  // Command buttons v1: the place words are This computer and the machine's
  // name. The files this change edits say neither "this PC" nor "this pc".
  const EDITED = [
    'src/renderer/lib/command-place.ts',
    'src/renderer/lib/session-capabilities.ts',
    'src/renderer/lib/command-upgrade.ts',
    'src/renderer/stores/commandStore.ts',
    'src/renderer/components/CommandBar.tsx',
    'src/renderer/components/CommandDialog.tsx',
    'src/renderer/components/command-bar/chips.tsx',
    'src/renderer/components/command-bar/layout.ts',
    'src/renderer/components/settings/CustomCommandsTab.tsx',
    'src/renderer/components/ui/NoticeDialogParts.tsx',
    'src/renderer/tips-library.ts',
    'src/renderer/training-steps.ts',
    'src/renderer/onboarding/CommandBarStep.tsx',
  ]
  for (const f of EDITED) {
    it(f, () => {
      const text = readFileSync(resolve(__dirname, '../../..', f), 'utf8')
      expect(text).not.toMatch(/this PC/i)
    })
  }
})
