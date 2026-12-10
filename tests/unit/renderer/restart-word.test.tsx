// @vitest-environment jsdom
/**
 * 2.1.3-beta.33, lane V1 (the Fable review of the released beta.32, finding
 * 2; the approved "Notices and dialogs" mockup v1, its Restart state): the
 * status line's Restart is one button that restarts the tab's CLI and reads
 * Restarting while it does (components/RestartWord.tsx; the tab's link is
 * `restarting`, stores/tabLinkStore.ts), back to Restart on the new start's
 * first output. A press that was refused changes nothing. The word fades in
 * when it changes (never on its first draw), and with reduced motion it
 * changes at once. The same for a terminal-only tab's Restart and for the
 * Restart menu of a tab on another machine (RemoteRestartControl).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const settingsState: any = { settings: {} }
const restartState = vi.hoisted(() => ({ result: true, calls: 0 }))
const programRestart = vi.hoisted(() => ({ calls: 0 }))

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(sessionState), { getState: () => sessionState }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
const profilesState: { profiles: any[] } = vi.hoisted(() => ({ profiles: [] }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: (sel: any) => sel(profilesState) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  useRestartSession: () => ({ restart: () => { restartState.calls++; return restartState.result } }),
}))
// The one-click offer to restart the CLI on its machine is shown (its notice is on screen).
vi.mock('../../../src/renderer/lib/remoteProgramRestart', async (original) => ({
  ...(await original<typeof import('../../../src/renderer/lib/remoteProgramRestart')>()),
  updateInstalledOnScreen: () => true,
  restartProgramOnMachine: async () => { programRestart.calls++; return { ok: true as const } },
}))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {} }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { RemoteRestartControl } = await import('../../../src/renderer/components/RemoteRestartControl')
const { RestartWord, restartWord, RESTART_RAISED_STYLE } = await import('../../../src/renderer/components/RestartWord')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useSwitchDialogStore } = await import('../../../src/renderer/components/switch-account/SwitchAccountDialog')

let container: HTMLDivElement
let root: Root
let reduced = false
const originalMatchMedia = window.matchMedia
beforeEach(() => {
  reduced = false
  ;(window as any).matchMedia = (q: string) => ({ matches: reduced && q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  ;(window as any).electronAPI = { pty: { write: vi.fn(), kill: vi.fn() } }
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', contextPercent: 10, createdAt: 1 }]
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  restartState.result = true
  restartState.calls = 0
  profilesState.profiles = []
  programRestart.calls = 0
  useTabLinkStore.setState({ links: {} })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  ;(window as any).matchMedia = originalMatchMedia
  useTabLinkStore.setState({ links: {} })
})

const strip = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })
const button = () => container.querySelector('[data-testid="strip-restart"]') as HTMLButtonElement
const word = () => container.querySelector('[data-testid="restart-word"]') as HTMLElement
const fadedIn = () => word().querySelector('.restart-word-in') !== null
const link = (state: 'attaching' | 'restarting' | 'off' | null) => act(() => { useTabLinkStore.getState().set('s1', state) })

describe('the status line\'s Restart reads Restarting while its tab restarts', () => {
  it('a press that restarts: Restarting, its tab\'s link restarting; the new start\'s first output: Restart again', () => {
    strip()
    expect(button().textContent).toBe('Restart')
    expect(button().getAttribute('title')).toBe('Restart session')
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
    expect(useTabLinkStore.getState().links.s1).toBe('restarting')
    expect(button().textContent).toBe('Restarting')
    expect(word().hasAttribute('data-restarting')).toBe(true)
    // TerminalView clears the link on the first output of the new start.
    link(null)
    expect(button().textContent).toBe('Restart')
    expect(word().hasAttribute('data-restarting')).toBe(false)
  })

  it('a press that was refused (restart() false): nothing is held back, the word stays', () => {
    restartState.result = false
    strip()
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
    expect(useTabLinkStore.getState().links.s1).toBeUndefined()
    expect(button().textContent).toBe('Restart')
  })

  it('the app\'s own restart (a lost terminal started again) reads Restarting too; re-attaching and off do not', () => {
    strip()
    link('restarting')
    expect(button().textContent).toBe('Restarting')
    link('attaching')
    expect(button().textContent).toBe('Restart')
    link('off')
    expect(button().textContent).toBe('Restart')
  })

  it('the word fades in when it changes, never on its first draw; the strip keeps one button', () => {
    strip()
    expect(fadedIn()).toBe(false)
    link('restarting')
    expect(fadedIn()).toBe(true)
    link(null)
    expect(fadedIn()).toBe(true)
    expect(container.querySelectorAll('[data-testid="strip-restart"]')).toHaveLength(1)
    // Drawn first while it restarts (a tab change to a tab restarting): in
    // place at once, with no fade.
    act(() => { root.unmount() })
    root = createRoot(container)
    useTabLinkStore.getState().set('s1', 'restarting')
    strip()
    expect(button().textContent).toBe('Restarting')
    expect(fadedIn()).toBe(false)
  })

  it('reduced motion: the word changes at once, with no fade', () => {
    reduced = true
    strip()
    link('restarting')
    expect(button().textContent).toBe('Restarting')
    expect(fadedIn()).toBe(false)
  })

  it('a terminal-only tab\'s Restart does the same', () => {
    sessionState.sessions = [{ id: 's1', shellOnly: true, createdAt: 1 }]
    strip()
    expect(button().textContent).toBe('Restart')
    act(() => { button().click() })
    expect(useTabLinkStore.getState().links.s1).toBe('restarting')
    expect(button().textContent).toBe('Restarting')
  })

  // Lane V1 review (MINOR 2; the approved mockup's Restart state): while the
  // tab restarts the button is raised and takes no press.
  it('Restarting is raised, not the muted ghost: primary text, a subtle border, a 7% fill; no danger tint under the pointer; a press does nothing', () => {
    strip()
    expect(button().style.color).toBe('var(--text-muted)')
    expect(button().hasAttribute('aria-disabled')).toBe(false)
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
    expect(button().textContent).toBe('Restarting')
    expect(button().getAttribute('aria-disabled')).toBe('true')
    expect(RESTART_RAISED_STYLE.background).toBe('color-mix(in srgb, var(--text-primary) 7%, var(--surface-raised))')
    expect(button().style.color).toBe('var(--text-primary)')
    expect(button().style.border).toBe('1px solid var(--border-subtle)')
    expect(button().style.background).toContain('var(--text-primary) 7%')
    act(() => { button().dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(button().style.color).toBe('var(--text-primary)')
    expect(button().style.background).not.toContain('--status-danger')
    // A second press does not restart the CLI that is starting.
    act(() => { button().click() })
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
    expect(useTabLinkStore.getState().links.s1).toBe('restarting')
    // The new start's first output: the ghost again, and it takes a press.
    link(null)
    expect(button().getAttribute('aria-disabled')).toBeNull()
    expect(button().style.color).toBe('var(--text-muted)')
    act(() => { button().click() })
    expect(restartState.calls).toBe(2)
  })

  // 2.1.3-beta.33 (lane V3, b3; the approved "Notices and dialogs" mockup
  // v1: .view[data-link] .s-ctrl > .cpill, pointer-events none): while the tab
  // re-attaches or its link is off, Restart is held back with the other
  // controls and takes no press (it took one before, lane V1). The ways out
  // stay: a link that is off has its notice's Retry (utils/helperUpdate.ts),
  // and the session menu keeps its Restart.
  it('re-attaching and a link that is off hold Restart back: it takes no press, and says so to a reader', () => {
    strip()
    link('attaching')
    expect(button().getAttribute('aria-disabled')).toBe('true')
    expect(button().style.color).toBe('var(--text-muted)')
    act(() => { button().click() })
    expect(restartState.calls).toBe(0)
    link('off')
    expect(button().getAttribute('aria-disabled')).toBe('true')
    act(() => { button().click() })
    expect(restartState.calls).toBe(0)
    // Live again: it takes a press.
    link(null)
    expect(button().hasAttribute('aria-disabled')).toBe(false)
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
  })

  it('a terminal-only tab\'s Restart is held back the same while its tab re-attaches or is off', () => {
    sessionState.sessions = [{ id: 's1', shellOnly: true, createdAt: 1 }]
    strip()
    for (const state of ['attaching', 'off'] as const) {
      link(state)
      expect(button().getAttribute('aria-disabled'), state).toBe('true')
      act(() => { button().click() })
      expect(restartState.calls, state).toBe(0)
    }
    link(null)
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
  })

  it('a terminal-only tab\'s Restart is raised and inert while it restarts too', () => {
    sessionState.sessions = [{ id: 's1', shellOnly: true, createdAt: 1 }]
    strip()
    act(() => { button().click() })
    expect(button().getAttribute('aria-disabled')).toBe('true')
    expect(button().style.color).toBe('var(--text-primary)')
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
  })

  it('restartWord: the two words', () => {
    expect(restartWord(false)).toBe('Restart')
    expect(restartWord(true)).toBe('Restarting')
  })
})

describe('the Restart menu of a tab on another machine (RemoteRestartControl)', () => {
  const session = { id: 's1', label: 'pi work', provider: 'claude', sessionType: 'ssh', remoteVia: 'helper', createdAt: 1, sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~' } } as any
  const draw = () => act(() => { root.render(<RemoteRestartControl session={session} machine="Pi" onNote={() => {}} pillClass="pill" />) })
  const trigger = () => container.querySelector('[data-testid="remote-restart"]') as HTMLButtonElement
  const item = (key: string) => document.body.querySelector(`[data-testid="remote-restart-${key}"]`) as HTMLButtonElement | null

  it('its trigger reads Restarting while the tab restarts; its Restart item makes it so, a refused one does not', () => {
    draw()
    expect(trigger().textContent).toBe('Restart')
    act(() => { trigger().click() })
    act(() => { item('tab')!.click() })
    expect(useTabLinkStore.getState().links.s1).toBe('restarting')
    expect(trigger().textContent).toBe('Restarting')
    link(null)
    expect(trigger().textContent).toBe('Restart')
    restartState.result = false
    act(() => { trigger().click() })
    act(() => { item('tab')!.click() })
    expect(useTabLinkStore.getState().links.s1).toBeUndefined()
    expect(trigger().textContent).toBe('Restart')
  })
})

describe('the remote Restart menu while its tab restarts (lane V1 review, MINOR 2)', () => {
  const session = { id: 's1', label: 'pi work', provider: 'claude', sessionType: 'ssh', remoteVia: 'helper', createdAt: 1, sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~' } } as any
  const draw = () => act(() => { root.render(<RemoteRestartControl session={session} machine="Pi" onNote={() => {}} pillClass="pill" />) })
  const trigger = () => container.querySelector('[data-testid="remote-restart"]') as HTMLButtonElement
  const offer = () => container.querySelector('[data-testid="remote-update-offer"]') as HTMLButtonElement | null
  const menu = () => document.body.querySelector('[data-testid="remote-restart-menu"]')

  it('its trigger is raised and does not open; the menu it had open closes; Restart is a plain menu when it is back', () => {
    draw()
    act(() => { trigger().click() })
    expect(menu()).not.toBeNull()
    link('restarting')
    expect(menu()).toBeNull()
    expect(trigger().textContent).toBe('Restarting')
    expect(trigger().getAttribute('aria-disabled')).toBe('true')
    expect(trigger().style.color).toBe('var(--text-primary)')
    expect(trigger().style.borderColor).toBe('var(--border-subtle)')
    expect(trigger().style.background).toContain('var(--text-primary) 7%')
    act(() => { trigger().click() })
    expect(menu()).toBeNull()
    expect(restartState.calls).toBe(0)
    link(null)
    expect(trigger().hasAttribute('aria-disabled')).toBe(false)
    act(() => { trigger().click() })
    expect(menu()).not.toBeNull()
  })

  it('the one-click offer to restart the CLI on its machine takes no press while the tab restarts: it is not drawn then, not a live-looking button that does nothing', () => {
    draw()
    expect(offer()).not.toBeNull()
    act(() => { offer()!.click() })
    expect(programRestart.calls).toBe(1)
    link('restarting')
    expect(offer()).toBeNull()
    expect(container.querySelector('[data-testid="remote-update-offer"]')).toBeNull()
    expect(programRestart.calls).toBe(1)
    link(null)
    expect(offer()).not.toBeNull()
    act(() => { offer()!.click() })
    expect(programRestart.calls).toBe(2)
  })

  // The review round of lane V3 (NIT 12): re-attaching or off, the strip
  // dims the menu's trigger and takes no press, and the plain Restart says
  // so with aria-disabled; this trigger said nothing. It is held back, not
  // raised: the raised look is Restarting's alone.
  it('re-attaching and off: the trigger says it takes no press, opens nothing, closes the menu it had open, and is not raised', () => {
    for (const state of ['attaching', 'off'] as const) {
      link(null)
      draw()
      act(() => { trigger().click() })
      expect(menu()).not.toBeNull()
      link(state)
      expect(menu(), state).toBeNull()
      expect(trigger().getAttribute('aria-disabled'), state).toBe('true')
      expect(trigger().textContent, state).toBe('Restart')
      expect(trigger().style.borderColor, state).not.toBe('var(--border-subtle)')
      act(() => { trigger().click() })
      expect(menu(), state).toBeNull()
    }
    link(null)
    expect(trigger().hasAttribute('aria-disabled')).toBe(false)
    act(() => { trigger().click() })
    expect(menu()).not.toBeNull()
  })
})

describe('RestartWord on its own', () => {
  it('reads its own tab\'s link, never another\'s', () => {
    act(() => { root.render(<RestartWord sessionId="s2" />) })
    link('restarting')
    expect(container.textContent).toBe('Restart')
    act(() => { useTabLinkStore.getState().set('s2', 'restarting') })
    expect(container.textContent).toBe('Restarting')
  })
})

// 2.1.3-beta.33 (lane V3, b3, from lane V1; the approved "Notices and dialogs"
// mockup v1: .view[data-link] :is(.s-tele, .s-acct) > * and .s-ctrl > .cpill):
// while the tab is not live (re-attaching, restarting, or its link off) the
// strip's account, telemetry and controls are held back to .4 and the
// controls take no press; Restart is raised again while it restarts. Eased,
// and instant under reduced motion.
describe('the strip is held back while its tab is not live (lane V3, b3)', () => {
  const root_ = () => container.querySelector('[data-strip]') as HTMLElement
  const model = () => Array.from(container.querySelectorAll('button')).find((b) => b.getAttribute('title') === 'Model') as HTMLButtonElement
  const picker = () => container.querySelector('.fixed.inset-0')
  beforeEach(() => {
    sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', contextPercent: 10, createdAt: 1, accountEmail: 'main@work.example' }]
    settingsState.settings = { ...settingsState.settings, statusLine: { font: 'sans', fontSize: 11, showAccount: true } }
  })

  it('marks the account, the telemetry and the controls, each a child of the strip, and the strip with its link', () => {
    strip()
    const r = root_()
    expect(r.hasAttribute('data-link')).toBe(false)
    for (const sel of ['[data-strip-acct]', '[data-strip-tele]', '[data-strip-ctrl]']) {
      const el = container.querySelector(sel) as HTMLElement
      expect(el, sel).not.toBeNull()
      expect(el.parentElement, sel).toBe(r)
    }
    for (const state of ['attaching', 'restarting', 'off'] as const) {
      link(state)
      expect(root_().getAttribute('data-link')).toBe(state)
    }
    link(null)
    expect(root_().hasAttribute('data-link')).toBe(false)
  })

  it('a control takes no press while the tab re-attaches, restarts or is off, and takes one once it is live', () => {
    strip()
    for (const state of ['attaching', 'restarting', 'off'] as const) {
      link(state)
      act(() => { model().click() })
      expect(picker(), state).toBeNull()
    }
    link(null)
    act(() => { model().click() })
    expect(picker()).not.toBeNull()
  })

  it('the Switch account pill opens nothing while the tab is not live (a switch respawns the CLI), and opens the dialog once it is', () => {
    profilesState.profiles = [{ id: 'p1', name: 'Main', isPrimary: true, accountEmail: 'main@work.example' }, { id: 'p2', name: 'Second', accountEmail: 'second@work.example' }]
    useSwitchDialogStore.setState({ sessionId: null } as never)
    strip()
    const pill = container.querySelector('[data-testid="strip-account-pill"]') as HTMLButtonElement
    expect(pill.parentElement!.hasAttribute('data-strip-acct')).toBe(true)
    for (const state of ['attaching', 'restarting', 'off'] as const) {
      link(state)
      act(() => { pill.click() })
      expect((useSwitchDialogStore.getState() as any).sessionId ?? null, state).toBeNull()
    }
    link(null)
    act(() => { pill.click() })
    expect((useSwitchDialogStore.getState() as any).sessionId).toBe('s1')
    act(() => { useSwitchDialogStore.setState({ sessionId: null } as never) })
  })

  it('the stylesheet holds them back to .4, eased, the controls without a press, Restart raised while it restarts', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
    expect(css).toContain('[data-strip][data-link] > :is([data-strip-acct], [data-strip-tele]) { opacity: .4; }')
    expect(css).toContain('[data-strip][data-link] [data-strip-ctrl] > * { opacity: .4; pointer-events: none; }')
    expect(css).toContain('[data-strip][data-link="restarting"] [data-strip-ctrl] > [data-strip-restart] { opacity: 1; }')
    expect(css).toContain('[data-strip] > :is([data-strip-acct], [data-strip-tele]) { transition: opacity var(--m-light) var(--m-ease); }')
    expect(css).toMatch(/\[data-strip-ctrl\] > \* \{ transition: [^}]*opacity var\(--m-light\) var\(--m-ease\)/)
    // Instant under reduced motion: the light's duration is 0 there.
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*:root \{[^}]*--m-light: 0ms/)
    // Restart, in either place, is the one the raise rule names.
    strip()
    expect(button().hasAttribute('data-strip-restart')).toBe(true)
    expect(button().parentElement!.hasAttribute('data-strip-ctrl')).toBe(true)
  })
})
