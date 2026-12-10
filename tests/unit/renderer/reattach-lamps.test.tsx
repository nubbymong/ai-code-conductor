// @vitest-environment jsdom
/**
 * 2.1.3-beta.33, lane V1 (the Fable review of the released beta.32, finding
 * 2; the approved "Notices and dialogs" mockup v1, its re-attaching state):
 * a tab whose session is not there yet (stores/tabLinkStore.ts: re-attaching,
 * restarting, or its link off) wears its lamp as a ring on its tab and in its
 * header, and its card's pill is the grey dots; attached, each fades up to the
 * solid lamp, with no pulse, and at once with reduced motion. Nothing is said
 * but to a reader and on a rest of the pointer.
 *
 * Read here: the tab (TabBar's data-link and styles.css's --ring), the header
 * (SessionHeader, headerLampStyle and headerLineStyle), the card's pill
 * (sidebar/Badges.tsx CardStatePill) and the card (sidebar/SessionRow.tsx),
 * each in every link state and back.
 */
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { sentenceProblems } from '../../helpers/no-sentence'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))

const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { CardStatePill } = await import('../../../src/renderer/components/sidebar/Badges')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useTabLinkStore, headerLampStyle, headerLineStyle, linkSay, HELD_BACK } = await import('../../../src/renderer/stores/tabLinkStore')
const { LINK_WORDS } = await import('../../../src/renderer/lib/tab-toast-words')
const { _resetAccountAuthForTest } = await import('../../../src/renderer/stores/accountAuthStore')

// LF on every checkout: a Windows runner checks styles.css out with CRLF.
const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

let container: HTMLDivElement
let root: Root
let reduced = false
const originalMatchMedia = window.matchMedia
beforeEach(() => {
  reduced = false
  ;(window as any).matchMedia = (q: string) => ({ matches: reduced && q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  ;(window as any).electronAPI = {
    accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
    pty: { kill: vi.fn() },
  }
  _resetAccountAuthForTest()
  useTabLinkStore.setState({ links: {} })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  ;(window as any).matchMedia = originalMatchMedia
  useTabLinkStore.setState({ links: {} })
})

const link = (id: string, state: 'attaching' | 'restarting' | 'off' | null) => act(() => { useTabLinkStore.getState().set(id, state) })

const base = {
  id: 's1', label: 'App Dev', model: 'opus', modelName: 'Opus 5.5', identityColorKey: 'mauve',
  color: '', status: 'idle', createdAt: 0, provider: 'claude', sessionType: 'local', workingDirectory: '/x',
  contextPercent: 42, accountEmail: 'dev@example.com',
}

/** The CSS rule whose selector is exactly `selector` (the first one). */
function rule(selector: string): string {
  const at = CSS.indexOf(`${selector} {`)
  expect(at, `styles.css has a rule ${selector}`).toBeGreaterThanOrEqual(0)
  return CSS.slice(at, CSS.indexOf('}', at) + 1)
}

describe('the words: what a reader hears of each link state', () => {
  it('re-attaching, restarting, disconnected; and the Restart button\'s two words', () => {
    expect(linkSay('attaching')).toBe('re-attaching')
    expect(linkSay('restarting')).toBe('restarting')
    expect(linkSay('off')).toBe('disconnected')
    expect(LINK_WORDS.restart).toBe('Restart')
    expect(LINK_WORDS.restartingButton).toBe('Restarting')
  })
})

describe('the tab: its lamp is a ring while its session is not there yet', () => {
  const renderTabs = () => {
    useSessionStore.setState({
      sessions: [{ ...base, id: 'a', label: 'Open one' }, { ...base, id: 'b', label: 'Other' }] as any,
      activeSessionId: 'a',
      renamingSessionId: null,
    })
    act(() => root.render(React.createElement(TabBar, { activeView: 'sessions', openPageTabs: [], onActivateSession: () => {}, onActivatePage: () => {}, onClosePage: () => {} } as any)))
  }
  const shell = (id: string) => container.querySelector(`[data-tab-key="${id}"]`) as HTMLElement

  it('none: no link on the tab; re-attaching, restarting and off: the tab says so to its lamp (data-link); attached: gone again', () => {
    renderTabs()
    expect(shell('a').hasAttribute('data-link')).toBe(false)
    expect(shell('b').hasAttribute('data-link')).toBe(false)
    for (const state of ['attaching', 'restarting', 'off'] as const) {
      link('a', state)
      expect(shell('a').getAttribute('data-link'), state).toBe(state)
      // Only its own tab.
      expect(shell('b').hasAttribute('data-link')).toBe(false)
    }
    link('a', null)
    expect(shell('a').hasAttribute('data-link')).toBe(false)
  })

  it('the lamp is drawn by the stylesheet in the tab\'s own colour (no colour of its own to cover the ring), and says nothing', () => {
    renderTabs()
    link('a', 'attaching')
    const dot = shell('a').querySelector('[data-testid="tab-lamp"]') as HTMLElement
    expect(dot.className).toBe('tab-dot')
    expect(dot.style.backgroundColor).toBe('')
    expect(sentenceProblems(container, { data: '.tab-nm' })).toEqual([])
  })

  it('styles.css: a ring while linked (--ring 1), filled again by one eased number; the open tab\'s light low while linked', () => {
    expect(CSS).toMatch(/@property --ring \{ syntax: '<number>'; inherits: true; initial-value: 0; \}/)
    expect(rule('.tab[data-link]')).toContain('--ring: 1;')
    const dot = rule('.tab-dot')
    // Solid at --ring 0, a ring at 1: the fill fades as the inset ring comes up.
    expect(dot).toContain('background-color: rgb(var(--sc) / calc(1 - var(--ring)))')
    expect(dot).toContain('inset 0 0 0 1.5px rgb(var(--sc) / calc(var(--ring) * .64))')
    // The ring has no halo: the halo is the solid lamp's alone.
    expect(dot).toContain('calc(var(--lamp) * (1 - var(--ring)) * .6)')
    // The ring is eased with the tab's light, no animation, no pulse.
    const tabAt = CSS.indexOf('\n.tab {\n')
    expect(tabAt, 'styles.css has the .tab rule').toBeGreaterThanOrEqual(0)
    const tab = CSS.slice(tabAt, CSS.indexOf('}', tabAt))
    expect(tab).toContain('--ring var(--m-light) var(--m-ease)')
    expect(dot).not.toMatch(/animation/)
    const open = rule('.tab[data-open="true"][data-link]')
    expect(open).toContain('--lamp: .4;')
    expect(open).toContain('16%')
  })

  it('reduced motion: the eased number takes no time (--m-light 0ms), so the ring comes and goes at once', () => {
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*:root \{ --m: 0ms; --m-light: 0ms; --m-rest: 0ms; \}/)
  })
})

describe('the header: its lamp a ring, its line held back, both back on attach', () => {
  const lamp = () => container.querySelector('[data-testid="session-header-lamp"]') as HTMLElement
  const line = () => container.querySelector('[data-testid="session-header-line"]') as HTMLElement
  const renderHeader = () => {
    useSessionStore.setState({ sessions: [base] as any, activeSessionId: 's1', isRestoring: false })
    act(() => root.render(React.createElement(SessionHeader, { session: base as any })))
  }

  it('none: solid, its line whole; re-attaching: a ring and a line at .26, said to a reader; attached: solid again', () => {
    renderHeader()
    expect(lamp().hasAttribute('data-link')).toBe(false)
    expect(lamp().style.backgroundColor).not.toBe('transparent')
    expect(lamp().style.backgroundColor).not.toBe('')
    expect(lamp().getAttribute('aria-label')).toBeNull()
    expect(line().style.opacity).toBe('1')
    link('s1', 'attaching')
    expect(lamp().getAttribute('data-link')).toBe('attaching')
    expect(lamp().style.backgroundColor).toBe('transparent')
    expect(lamp().getAttribute('aria-label')).toBe('re-attaching')
    expect(lamp().getAttribute('title')).toBe('re-attaching')
    expect(line().style.opacity).toBe('0.26')
    link('s1', 'restarting')
    expect(lamp().getAttribute('aria-label')).toBe('restarting')
    expect(lamp().style.backgroundColor).toBe('transparent')
    link('s1', null)
    expect(lamp().style.backgroundColor).not.toBe('transparent')
    expect(lamp().getAttribute('aria-label')).toBeNull()
    expect(line().style.opacity).toBe('1')
    expect(sentenceProblems(container, { data: '[data-testid="session-name"], .font-mono, [data-testid^="session-pill"]' }).filter((p) => /attach|restart/i.test(p))).toEqual([])
  })

  it('the lamp\'s look: a ring of its own colour at 64%, faded to and from with no pulse; with reduced motion at once', () => {
    const solid = headerLampStyle(undefined, '#cba6f7', false)
    expect(solid.backgroundColor).toBe('#cba6f7')
    expect(solid.boxShadow).toBe('inset 0 0 0 2px transparent')
    expect(solid.transition).toBe(`background-color ${HELD_BACK.fadeMs}ms ease, box-shadow ${HELD_BACK.fadeMs}ms ease`)
    for (const state of ['attaching', 'restarting', 'off'] as const) {
      const ring = headerLampStyle(state, '#cba6f7', false)
      expect(ring.backgroundColor, state).toBe('transparent')
      expect(ring.boxShadow, state).toBe('inset 0 0 0 2px color-mix(in srgb, #cba6f7 64%, transparent)')
    }
    expect(headerLampStyle('attaching', '#cba6f7', true).transition).toBe('none')
    expect(headerLineStyle('attaching', false)).toEqual({ opacity: 0.26, transition: `opacity ${HELD_BACK.fadeMs}ms ease` })
    expect(headerLineStyle(undefined, true)).toEqual({ opacity: 1, transition: 'none' })
  })

  it('reduced motion, drawn: the header changes at once', () => {
    reduced = true
    renderHeader()
    link('s1', 'attaching')
    expect(lamp().style.transition).toBe('none')
    expect(line().style.transition).toBe('none')
  })
})

describe('the card\'s pill: the grey dots while its session is not there yet', () => {
  const pill = () => container.querySelector('[data-testid="card-state-pill"]') as HTMLElement
  const dots = () => container.querySelector('[data-testid="card-link-dots"]')
  const draw = (over: Record<string, unknown>) => act(() => root.render(React.createElement(CardStatePill, { conn: 'helper', state: 'idle', ...over } as any)))

  it('none: its own state; re-attaching and restarting: the dots, said after where it runs; off: the disconnected mark', () => {
    draw({})
    expect(pill().getAttribute('data-state')).toBe('idle')
    expect(pill().hasAttribute('data-link')).toBe(false)
    expect(dots()).toBeNull()
    draw({ link: 'attaching' })
    expect(pill().getAttribute('data-state')).toBe('attaching')
    expect(dots()).not.toBeNull()
    expect(pill().getAttribute('aria-label')).toBe('SSH Persistent, kept by the session helper, re-attaching')
    expect(pill().getAttribute('title')).toBe('SSH Persistent, kept by the session helper, re-attaching')
    draw({ link: 'restarting' })
    expect(pill().getAttribute('aria-label')).toBe('SSH Persistent, kept by the session helper, restarting')
    draw({ link: 'off' })
    expect(pill().getAttribute('data-state')).toBe('disconnected')
    expect(pill().getAttribute('aria-label')).toBe('SSH Persistent, kept by the session helper, disconnected')
    // No word is drawn for any of them.
    expect(pill().textContent).toBe('SSH')
  })

  it('a state that needs the user, a time, working: none shows while the dots do', () => {
    draw({ state: 'waiting', link: 'attaching' })
    expect(pill().querySelector('.tab-toast-beat')).toBeNull()
    draw({ state: 'sleeping', time: '12m', link: 'attaching' })
    expect(pill().textContent).not.toContain('12m')
    draw({ state: 'working', link: 'restarting' })
    expect(pill().getAttribute('data-state')).toBe('attaching')
  })

  it('attached: its own state fades back in (st-v-in); a pill that never re-attached draws as before, with no fade', () => {
    draw({})
    expect(pill().querySelector('.st-v-in')).toBeNull()
    draw({ link: 'attaching' })
    draw({})
    const back = pill().querySelector('.st-v.st-v-in')
    expect(back).not.toBeNull()
    expect(pill().getAttribute('data-state')).toBe('idle')
    // The dots go by the presence slot's own fade-out.
    expect(container.querySelector('[data-testid="card-link-dots"]')?.closest('[data-phase]')?.getAttribute('data-phase')).toBe('out')
  })

  // Lane V1 review (NIT): the fade is for the first still mark after a link,
  // not for every one a card that re-attached once ever draws.
  it('only the first still mark after the link fades in; a later one (working back to idle) is drawn as a card that never re-attached draws it', () => {
    draw({ link: 'attaching' })
    draw({})
    expect(pill().querySelector('.st-v.st-v-in')).not.toBeNull()
    // The same mark stays on its fade while the card's time or state changes under it.
    draw({ state: 'error' })
    expect(pill().querySelector('.st-v.st-v-in')).not.toBeNull()
    // Working replaces it, and idle comes back as a new mark: no fade.
    draw({ state: 'working' })
    expect(pill().querySelector('.st-v-in')).toBeNull()
    draw({ state: 'idle' })
    expect(pill().querySelector('.st-v')).not.toBeNull()
    expect(pill().querySelector('.st-v-in')).toBeNull()
    // A card whose link ended on a working state: its later idle is plain too.
    draw({ link: 'restarting', state: 'working' })
    draw({ state: 'working' })
    draw({ state: 'idle' })
    expect(pill().querySelector('.st-v-in')).toBeNull()
    // And a second link fades its first mark in again.
    draw({ link: 'attaching' })
    draw({})
    expect(pill().querySelector('.st-v.st-v-in')).not.toBeNull()
  })

  it('styles.css: the fade back is one opacity ease, none with reduced motion; the dots take the idle grey', () => {
    expect(rule('.st-v-in')).toContain('animation: st-v-in var(--m) var(--m-ease)')
    expect(CSS).toMatch(/@keyframes st-v-in \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/)
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.st-v-in \{ animation: none; \} \}/)
    // No rule gives "attaching" a colour of its own: it is the pill's idle grey.
    expect(CSS).not.toMatch(/\.st-pill\[data-state="attaching"\]/)
    expect(rule('.st-pill')).toContain('--tone: var(--idle-ink);')
  })
})

describe('the card: it asks nothing while its session is not there yet', () => {
  const props = {
    isActive: false, needsAttention: true, isRenaming: false, renameValue: '',
    renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
    onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
  }
  const card = () => container.querySelector('.session-card') as HTMLElement
  const draw = () => act(() => root.render(React.createElement(SessionRow, { ...(props as any), session: base })))

  it('needs you, then re-attaching: no amber, the dots; attached: needs you again; off: the alert', () => {
    draw()
    expect(card().getAttribute('data-attention')).toBe('true')
    expect(container.querySelector('[data-testid="card-need-glow"]')).not.toBeNull()
    link('s1', 'attaching')
    expect(card().getAttribute('data-link')).toBe('attaching')
    expect(card().hasAttribute('data-attention')).toBe(false)
    expect(container.querySelector('[data-testid="card-need-glow"]')).toBeNull()
    expect(container.querySelector('[data-testid="card-link-dots"]')).not.toBeNull()
    link('s1', null)
    expect(card().hasAttribute('data-link')).toBe(false)
    expect(card().getAttribute('data-attention')).toBe('true')
    link('s1', 'off')
    expect(card().getAttribute('data-alert')).toBe('true')
    expect(sentenceProblems(container, { data: '.cd-name, .cd-mach-n, .cd-acct-n, .hp-model' })).toEqual([])
  })
})
