// @vitest-environment jsdom
/**
 * 2.1.3-beta.44: the count of what runs on a session card, by the approved
 * drawing. A working card says the number after its play mark; a card that
 * needs you says it in a quiet grey part before the bell; no other state says
 * one. A rest of the pointer on it says what runs, in one hover of the app's
 * own, and the pill's own words say it too. The most shown is 16.
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings: { theme: 'dark' as const, accountAliases: {}, accountColourOverrides: {} } }
  const useSettingsStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const STATE = { profiles: [] }
  const useAccountProfilesStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useAccountProfilesStore.getState = () => STATE
  return { useAccountProfilesStore }
})

const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { cardRunOf, RUN_SHOWN_MAX } = await import('../../../src/renderer/components/sidebar/cardState')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

const counts = (agents: number, shells = 0, watchers = 0) => ({ agents, shells, watchers })
const base = {
  id: 's1', label: 'Checkout flow', model: 'opus', modelName: 'Opus 5.5', identityColorKey: 'mauve' as const,
  color: '', status: 'idle' as const, createdAt: 0, provider: 'claude' as const,
  sessionType: 'local' as const, contextPercent: 42,
}
const props = {
  isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
  renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
  onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  useActiveStore.setState({ activeIds: new Set<string>(), running: {} })
  useTabLinkStore.setState({ links: {} })
  useHostAccountsStore.setState({ machines: [], loaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})
function render(session: Record<string, unknown> = {}, over: Record<string, unknown> = {}) {
  act(() => root.render(React.createElement(SessionRow, { ...(props as any), ...over, session: { ...base, ...session } })))
}
const running = (c: ReturnType<typeof counts>) => act(() => useActiveStore.setState({ running: { s1: c } }))
const pill = () => container.querySelector('[data-testid="card-state-pill"]') as HTMLElement
const counted = () => pill().querySelector('[data-run]') as HTMLElement | null
const hovers = () => Array.from(document.querySelectorAll('[role="tooltip"]'))
const point = (el: Element, type: 'pointerover' | 'pointerout') => act(() => { el.dispatchEvent(new MouseEvent(type, { bubbles: true })) })

describe('the words of what runs', () => {
  it('names each kind there is, one and more than one, and joins them', () => {
    expect(cardRunOf(counts(2))).toEqual({ n: 2, words: '2 agents running' })
    expect(cardRunOf(counts(0, 1, 1))).toEqual({ n: 2, words: '1 shell and 1 watcher running' })
    expect(cardRunOf(counts(1, 2, 1))).toEqual({ n: 4, words: '1 agent, 2 shells and 1 watcher running' })
  })

  it('says a shell as its assistant calls it', () => {
    expect(cardRunOf(counts(0, 1), 'background terminal')).toEqual({ n: 1, words: '1 background terminal running' })
    expect(cardRunOf(counts(0, 3), 'background terminal')).toEqual({ n: 3, words: '3 background terminals running' })
  })

  it('shows at most 16, and nothing where nothing runs', () => {
    expect(RUN_SHOWN_MAX).toBe(16)
    expect(cardRunOf(counts(30))).toEqual({ n: 16, words: '16 agents running' })
    expect(cardRunOf(counts(12, 12))).toEqual({ n: 16, words: '12 agents and 12 shells running' })
    expect(cardRunOf(counts(0))).toBeUndefined()
    expect(cardRunOf(undefined)).toBeUndefined()
  })
})

describe('the count on the card', () => {
  it('a working card says it after the play mark, and its pill says what runs', () => {
    render()
    running(counts(2))
    expect(pill().getAttribute('data-state')).toBe('working')
    expect(pill().getAttribute('aria-label')).toBe('This computer, working, 2 agents running')
    expect(pill().getAttribute('title')).toBe('This computer, working, 2 agents running')
    const part = counted()!
    expect(part.classList.contains('st-mark')).toBe(true)
    expect(part.getAttribute('data-run')).toBe('2 agents running')
    // An empty title, so that only the app's own hover shows.
    expect(part.getAttribute('title')).toBe('')
    const mark = part.querySelector('[data-testid="working-badge"]')!
    expect(mark.hasAttribute('title')).toBe(false)
    expect(Array.from(mark.children).map((c) => c.getAttribute('class'))).toEqual(['st-ico st-ico-play', 'st-run-n'])
    expect(mark.textContent).toBe('2')
  })

  it('a card that needs you says it in its own part before the bell', () => {
    render({}, { needsAttention: true })
    running(counts(1))
    expect(pill().getAttribute('data-state')).toBe('waiting')
    expect(pill().getAttribute('aria-label')).toBe('This computer, needs you, 1 agent running')
    const part = counted()!
    expect(part.className).toBe('st-run')
    expect(part.getAttribute('title')).toBe('')
    expect(part.textContent).toBe('1')
    expect(part.querySelector('svg')!.getAttribute('class')).toBe('st-ico st-ico-play st-run-i')
    expect(part.nextElementSibling!.classList.contains('st-mark')).toBe(true)
    expect(pill().querySelector('.st-mark')!.hasAttribute('data-run')).toBe(false)
  })

  it('a working card with nothing running says none, and keeps its mark\'s words', () => {
    render()
    act(() => useActiveStore.setState({ activeIds: new Set(['s1']) }))
    expect(pill().getAttribute('data-state')).toBe('working')
    expect(counted()).toBeNull()
    expect(pill().querySelector('.st-mark')!.hasAttribute('title')).toBe(false)
    expect(pill().querySelector('[data-testid="working-badge"]')!.getAttribute('title')).toBe('Claude is working')
  })

  it('an idle card, an ended one and one whose link is down say none', () => {
    render()
    expect(counted()).toBeNull()
    running(counts(2))
    render({ ptyExited: true })
    expect(pill().getAttribute('data-state')).toBe('ended')
    expect(counted()).toBeNull()
    expect(pill().getAttribute('aria-label')).toBe('This computer, ended')
    render()
    act(() => useTabLinkStore.setState({ links: { s1: 'off' } }))
    expect(counted()).toBeNull()
    act(() => useTabLinkStore.setState({ links: { s1: 'attaching' } }))
    expect(counted()).toBeNull()
  })

  it('a rest of the pointer shows one short line, which goes when the pointer does', () => {
    render()
    running(counts(0, 1, 1))
    expect(hovers()).toHaveLength(0)
    point(counted()!, 'pointerover')
    expect(hovers().map((h) => h.textContent)).toEqual(['1 shell and 1 watcher running'])
    point(counted()!, 'pointerout')
    expect(hovers()).toHaveLength(0)
  })

  it('the line follows the count, and goes with it', () => {
    render()
    running(counts(2))
    point(counted()!, 'pointerover')
    running(counts(1))
    expect(hovers().map((h) => h.textContent)).toEqual(['1 agent running'])
    running(counts(0))
    expect(hovers()).toHaveLength(0)
    // It does not come back by itself when something runs again.
    running(counts(1))
    expect(hovers()).toHaveLength(0)
  })
})

describe('the count in the stylesheet', () => {
  const rule = (sel: string): string => {
    const at = CSS.indexOf(`\n${sel} {`)
    if (at < 0) throw new Error(`no rule "${sel}"`)
    return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
  }

  it('the part before the bell is quiet grey, from the colours the card already has', () => {
    expect(rule('.st-run')).toContain('var(--idle-ink)')
    expect(rule('.st-run')).toContain('var(--chip)')
    expect(rule('.st-run')).not.toMatch(/#[0-9a-f]{3,8}\b/i)
  })

  it('nothing on it moves, and the hover takes no pointer', () => {
    for (const sel of ['.st-run', '.st-run-n']) expect(rule(sel)).not.toMatch(/animation|transition/)
    expect(rule('.st-hov')).toContain('pointer-events: none')
    expect(CSS).toContain('@media (prefers-reduced-motion: reduce) { .st-hov { animation: none; } }')
  })
})
