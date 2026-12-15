// @vitest-environment jsdom
/**
 * The command dialog's E5 look is TOKEN-DRIVEN (ADR-018 D12): surfaces, borders,
 * brand and status colours come from CSS variables set by the theme, not from
 * Catppuccin utility classes baked into the markup.
 *
 * Why this is tested: the old dialog was `bg-mantle` / `text-subtext0` /
 * `border-surface1` soup, which is why it could not follow a theme and why a
 * restyle meant touching every line. The new surfaces take their colours from
 * `--surface-*`, `--border-*`, `--brand` and `--status-*` only. These tests pin
 * that: the tokens on the load-bearing surfaces, and a sweep that reports any
 * palette class that survived on ANY element inside the dialog.
 *
 * Also here: the overlay has no click-to-close (the modal-backdrop rule in
 * AGENTS.md -- Ctrl+C fires click events), and the Icon field carries no
 * colour row of its own (the colours have their own field).
 *
 * Command buttons v1 (ADR-040, PR 2): the short dialog draws with the
 * notice dialog's parts (.nd-*) and its own .cb-* rules in styles.css, so
 * the tokens live in those rules; the sweep below reads them.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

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
const local = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  pickedLast()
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
  const onCancel = vi.fn()
  act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel, ...props } as never)) })
  return { onConfirm, onCancel }
}
const pick = (kind: 'prompt' | 'shell' | 'page') => act(() => { byTest(`command-kind-${kind}`)!.click() })

/** Every class token on every element inside the dialog that is still a
 *  Catppuccin palette utility. Empty means the surfaces are token-driven. */
const PALETTE_CLASS = /^(bg-mantle|bg-surface0|text-subtext0|text-overlay\d|border-surface1|bg-blue|text-blue|bg-crust)/
function paletteSurvivors(): string[] {
  const out: string[] = []
  for (const el of Array.from(container.querySelectorAll('[class]'))) {
    for (const token of (el.getAttribute('class') ?? '').split(/\s+/)) {
      if (PALETTE_CLASS.test(token)) out.push(`${el.tagName.toLowerCase()}[data-testid="${el.getAttribute('data-testid') ?? ''}"] .${token}`)
    }
  }
  return out
}

describe('the dialog shell', () => {
  it('the panel is a raised surface with a subtle border, by token', () => {
    render({ capabilities: local, configId: 'cfg' })
    const panel = q<HTMLElement>('[role="dialog"]')!
    expect(panel.style.background).toBe('var(--surface-raised)')
    expect(panel.style.borderColor).toBe('var(--border-subtle)')
    expect(panel.classList.contains('cb-dlg')).toBe(true)
  })

  it('clicking the overlay does NOT close the dialog (Ctrl+C fires click events)', () => {
    const { onCancel } = render({ capabilities: local, configId: 'cfg' })
    const overlay = byTest('command-dialog')!
    expect(overlay.onclick).toBeNull()
    act(() => { overlay.click() })
    act(() => { overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('the submit button is the notice dialog\'s action button, in the brand colour', () => {
    render({ capabilities: local, configId: 'cfg' })
    expect(byTest('command-submit')!.classList.contains('kr-btn--go')).toBe(true)
    expect(byTest('command-cancel')!.classList.contains('kr-btn--go')).toBe(false)
  })
})

/** The .cb-* rules styles.css adds for the row's mark and the dialog. */
const CB_RULES = (() => {
  const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
  return css.split(/\r?\n/).filter((l) => /^\s*\.cb-(here|dlg|preview|form|field|lab|input|text|kind|seg|more|exp|fold|tray|mrow|inset|why|err|sw|pick|select|dots|dot|arg|review|line|holds|key|sw2|cfgs|cfg)\b/.test(l))
})()

describe('the kind switch, the rows and the fields take their colours from tokens', () => {
  it('the kind switch follows the chosen kind', () => {
    render({ capabilities: local, configId: 'cfg' })
    expect(byTest('command-field-kind')!.getAttribute('data-kind')).toBe('prompt')
    pick('shell')
    expect(byTest('command-field-kind')!.getAttribute('data-kind')).toBe('shell')
    expect(byTest('command-kind-shell')!.getAttribute('aria-checked')).toBe('true')
    expect(byTest('command-kind-prompt')!.getAttribute('aria-checked')).toBe('false')
  })

  it('Shows in is one three-way switch that follows the choice', () => {
    render({ capabilities: local, configId: 'cfg', configs: [{ id: 'cfg', label: 'App Dev' }, { id: 'cfgB', label: 'Beta' }] })
    expect(byTest('command-scope')!.getAttribute('data-v')).toBe('session')
    act(() => { byTest('command-scope-global')!.click() })
    expect(byTest('command-scope')!.getAttribute('data-v')).toBe('global')
    act(() => { byTest('command-scope-selected')!.click() })
    expect(byTest('command-scope')!.getAttribute('data-v')).toBe('selected')
  })

  it('the rules are there, and no rule names a raw hex colour: surfaces, lines and text are tokens', () => {
    expect(CB_RULES.length).toBeGreaterThan(30)
    // The 2.1.3-beta.38 rules (the typed line, the More line's names, the keys
    // and the three-way switch, whose class is .cb-sw2) are held too: the
    // prefix list once missed them, so a raw colour in one would have passed.
    for (const sel of ['.cb-line ', '.cb-line-t ', '.cb-line-at ', '.cb-holds ', '.cb-key ', '.cb-sw2 ', '.cb-sw2::before ', '.cb-sw2 > button ', '.cb-mrow--under ', '.cb-mrow-u ', '.cb-cfgs ', '.cb-cfg ', '.cb-cfg-n ']) {
      expect(CB_RULES.some((l) => l.startsWith(sel)), sel).toBe(true)
    }
    const hex = CB_RULES.filter((l) => /#[0-9a-f]{3,8}\b/i.test(l))
    expect(hex).toEqual([])
    // Review fix round: no raw rgb()/rgba()/hsl() either (the More tray's
    // shadow is the inset highlight token and the scrim token, mixed).
    const raw = CB_RULES.filter((l) => /\b(rgba?|hsla?)\(/i.test(l))
    expect(raw).toEqual([])
    expect(CB_RULES.some((l) => l.includes('var(--accent)'))).toBe(true)
  })

  it('the inputs, the review line and the secret field draw with their rules\' classes, no inline colour', () => {
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 's1', label: 'X', prompt: 'dir', scope: 'global', target: 'partner', kind: 'shell', hasSecretArg: true, defaultArgs: ['-T {secret}'], needsReview: ['section-dissolved'] },
    })
    expect(byTest('command-label')!.classList.contains('cb-input')).toBe(true)
    expect(byTest('command-label')!.getAttribute('style')).toBeNull()
    expect(byTest('command-review-banner')!.classList.contains('cb-review')).toBe(true)
    expect(byTest('command-review-banner')!.getAttribute('style')).toBeNull()
    expect(byTest('command-secret-value')!.classList.contains('cb-input')).toBe(true)
  })
})

describe('no Catppuccin class soup on the new surfaces', () => {
  it('a new prompt button', () => {
    render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    expect(paletteSurvivors()).toEqual([])
  })

  it('a shell button with the secret on, the watch on, and the review line up', () => {
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 'r1', label: 'Deploy', prompt: './deploy.ps1', scope: 'global', target: 'partner', kind: 'shell', hasSecretArg: true, defaultArgs: ['-T {secret}'], webView: { enabled: true, url: 'http://localhost:3000' }, needsReview: ['secret-like-arg', 'ssh-partner-is-local'] },
    })
    act(() => { byTest('command-more')!.click() })
    expect(byTest('command-review-banner')).not.toBeNull()
    expect(byTest('command-secret-value')).not.toBeNull()
    expect(byTest('command-watch-url')).not.toBeNull()
    expect(paletteSurvivors()).toEqual([])
  })

  it('a page button with the "New section…" input open', () => {
    render({ capabilities: local, configId: 'cfg' })
    pick('page')
    act(() => { type(byTest<HTMLInputElement>('command-page-url')!, 'https://docs.example.com') })
    const select = byTest<HTMLSelectElement>('command-section')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, '__new__')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(byTest('command-new-section-name')).not.toBeNull()
    expect(paletteSurvivors()).toEqual([])
  })
})

describe('the Icon field', () => {
  it('carries the icon picks and no colour row of its own -- colours have their own field', () => {
    render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    expect(q('[data-testid="command-icon-picks"] [data-testid="icon-colour-picker"]')).not.toBeNull()
    expect(q('[data-testid="command-icon-picks"] [data-testid="icon-pick-monogram"]')).not.toBeNull()
    expect(q('[data-testid="command-field-colour"] [data-testid="command-colours"]')).not.toBeNull()
    // honours showColours={false} (menus.tsx)
    expect(container.querySelector('[data-testid="command-icon-picks"] [data-testid="colour-picks"]')).toBeNull()
  })
})
