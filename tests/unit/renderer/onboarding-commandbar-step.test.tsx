// @vitest-environment jsdom
/**
 * The one-row command bar's welcome page (#382, ADR-018): shown once to every
 * existing user on the first launch after the upgrade, and to fresh installs in
 * the full flow. It says how many of THEIR buttons were tagged for review on
 * this launch and where to go -- nothing was changed for them, and the page
 * must not pretend otherwise.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let COMMANDS: Array<{ id: string; needsReview?: string[] }> = []
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: (sel: (s: { commands: typeof COMMANDS }) => unknown) => sel({ commands: COMMANDS }),
}))

const { CommandBarStep } = await import('../../../src/renderer/onboarding/CommandBarStep')

let container: HTMLDivElement
let root: Root
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); COMMANDS = [] })
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const render = (props: { onNext: () => void; onBack?: () => void }) => act(() => { root.render(React.createElement(CommandBarStep, props)) })
const byUx = (id: string) => container.querySelector<HTMLElement>(`[data-ux-id="${id}"]`)

describe('the command-bar welcome page', () => {
  it('names the change in one headline and a handful of one-line items, grouped', () => {
    render({ onNext: vi.fn() })
    expect(byUx('commandbar-heading')!.textContent).toBe('The command bar is one row')
    const sections = Array.from(byUx('commandbar-sections')!.querySelectorAll('section'))
    expect(sections.length).toBe(3)
    const items = byUx('commandbar-sections')!.querySelectorAll('.wn-item')
    expect(items.length).toBeGreaterThanOrEqual(6)
    expect(byUx('commandbar-sub')!.textContent).toContain(`${items.length} things to know`)
    expect(byUx('commandbar-sub')!.textContent).toContain('Nothing you had was changed')
  })

  // 2.1.3-beta.31 (aicc_planning#538 changes 1, 5, 7 and 8; lane L11 fix
  // round 1): only a shell cluster has a mark (chips.tsx TargetMark), the
  // bar names no assistant, the pills moved to the status strip, and
  // Announce opens the Global buttons, with no menu of its own.
  it('says what the beta.31 bar shows: shell marks only, the same buttons on every agent, Announce', () => {
    render({ onNext: vi.fn() })
    const text = byUx('commandbar-sections')!.textContent!
    expect(text).toContain('Where a command runs. In a partner terminal. On a session on another machine, on the machine or on This computer, as its dialog says; one that runs here ends in a small computer mark. Hover a button there to see where it runs.')
    expect(text).not.toContain('Where a shell button runs.')
    expect(text).toContain('The same buttons on every agent.')
    // Round 2: the pills are one kind of session's (the second assistant's); its name stays out
    // of the pin because WP1's gate matches any test file that holds it.
    // 2.1.3-beta.38 (lane PICKM38): its Model pill gave way to the Model and
    // Effort every session has on its strip.
    expect(text).toContain('session\'s Permissions pill is on its status strip, beside the Model and Effort every session has there')
    expect(text).toMatch(/and a \S+ session's Permissions pill is on its status strip/)
    expect(text).not.toContain('and a session\'s Permissions pill')
    expect(text).toContain('Announce. The megaphone at the start of the Global buttons sends one message you write to every open session, or the ones you pick.')
    expect(text).toContain('Every saved button, tool, section and band has a menu')
    expect(text).not.toContain('A small mark before each cluster: the agent, the partner shell, the browser.')
    expect(text).not.toContain('Which agent.')
    expect(text).not.toContain('Every button, tool, section and band has a menu')
    expect(byUx('commandbar-sub')!.textContent).toContain('10 things to know')
  })

  it('tells the user how many of THEIR buttons carry the review mark, and where to look', () => {
    COMMANDS = [{ id: 'a', needsReview: ['secret-like-arg'] }, { id: 'b' }, { id: 'c', needsReview: ['section-dissolved'] }]
    render({ onNext: vi.fn() })
    const p = byUx('commandbar-review')!
    expect(p.dataset.reviewCount).toBe('2')
    expect(p.textContent).toContain('2 of your existing buttons carry an amber mark')
    expect(p.textContent).toContain('Review 2 commands')
    expect(p.textContent).toContain('Settings → Custom Commands')
    expect(p.textContent).toContain('Nothing was changed')
  })

  it('singular when one button needs a look; "nothing to review" when none do', () => {
    COMMANDS = [{ id: 'a', needsReview: ['ssh-partner-is-local'] }]
    render({ onNext: vi.fn() })
    expect(byUx('commandbar-review')!.textContent).toContain('1 of your existing buttons carries an amber mark')
    expect(byUx('commandbar-review')!.textContent).toContain('Review 1 command')
    act(() => { root.unmount() })
    root = createRoot(container)
    COMMANDS = [{ id: 'a' }]
    render({ onNext: vi.fn() })
    expect(byUx('commandbar-review')!.dataset.reviewCount).toBe('0')
    expect(byUx('commandbar-review')!.textContent).toContain('nothing to review')
  })

  it('Continue moves on; Back appears only when there is a page before it (a notes run has none)', () => {
    const onNext = vi.fn()
    const onBack = vi.fn()
    render({ onNext, onBack })
    expect(container.querySelector('button.back')).not.toBeNull()
    act(() => { container.querySelector<HTMLButtonElement>('button.back')!.click() })
    expect(onBack).toHaveBeenCalledTimes(1)
    act(() => { byUx('commandbar-cta')!.click() })
    expect(onNext).toHaveBeenCalledTimes(1)
    act(() => { root.unmount() })
    root = createRoot(container)
    render({ onNext })
    expect(container.querySelector('button.back')).toBeNull()
    expect(container.querySelector('.foot .hint')!.textContent).toContain('Right-click anything on the bar')
  })
})
