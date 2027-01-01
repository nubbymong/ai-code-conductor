// @vitest-environment jsdom
/**
 * Settings, General, Sentinel (2.1.3-beta.36, lane SVS; the approved Services
 * and Sentinel v4, canvas 2db7e0ab91292cecba6c3577): Enable Sentinel, then
 * one Account select for each assistant in use, in the title bar's order,
 * "Auto" first and the default (stored as unset); no sentence, and the
 * "Auto-open findings panel" setting is gone. Each assistant's choice is its
 * own setting (SENTINEL_ACCOUNT_SETTING). The assistants are those of
 * SENTINEL_PROVIDERS, by position.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { SENTINEL_ACCOUNT_SETTING, SENTINEL_HARNESS_NAME, SENTINEL_PROVIDERS } from '../../../src/shared/sentinel-types'
import '../../helpers/window-providers'
/** The two switches of Settings for the assistants in use. */
const choiceSettings = (choice: 'claude' | 'codex' | 'both') => ({ claudeEnabled: choice !== 'codex', codexEnabled: choice !== 'claude' })

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const store = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, saved: [] as Array<Record<string, unknown>> }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [], activeSessionId: null }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/stores/settingsStore')>()
  const state = () => ({ settings: { ...real.DEFAULT_SETTINGS, ...store.settings }, updateSettings: async (u: Record<string, unknown>) => { store.saved.push(u) } })
  const hook: any = (selector: any) => selector(state())
  hook.getState = state
  hook.setState = () => {}
  hook.subscribe = () => () => {}
  return { ...real, useSettingsStore: hook }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const state = { profiles: [{ id: 'p1', name: 'Home', accountEmail: 'home@example.com', isPrimary: true }, { id: 'p2', name: '', accountEmail: 'work@example.com' }], hydrate: vi.fn() }
  const hook: any = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  hook.getState = () => state
  return { useAccountProfilesStore: hook }
})

if (typeof window !== 'undefined') {
  (window as any).electronAPI = {
    accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
    // General now holds the Logs group, which reads the index's size when it is shown.
    logs2: { storage: vi.fn().mockResolvedValue({ bytes: 0, conversations: 0, older: { 365: 0, 90: 0, 30: 0 } }), onNewMessages: vi.fn().mockReturnValue(() => {}) },
  }
}

const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')

const [A, B] = SENTINEL_PROVIDERS

describe('Settings, Sentinel: an Account for each assistant in use', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    store.saved = []
    store.settings = { sentinelEnabled: true, ...choiceSettings('both') }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  const render = () => act(() => { root.render(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'general' })) })
  const section = () => container.querySelector('[data-testid="settings-sentinel"]') as HTMLElement
  const selects = () => [...section().querySelectorAll('select')] as HTMLSelectElement[]

  it('one select for each, in order, each "Auto" first and on it while nothing is set', () => {
    render()
    expect([...section().querySelectorAll('[data-testid^="sentinel-account-"]')].map((e) => e.getAttribute('data-testid'))).toEqual([`sentinel-account-${A}`, `sentinel-account-${B}`])
    for (const [i, s] of selects().entries()) {
      expect(s.options[0].value).toBe('')
      expect(s.options[0].textContent).toBe('Auto')
      expect(s.value).toBe('')
      expect(s.getAttribute('aria-label')).toBe(`${SENTINEL_HARNESS_NAME[SENTINEL_PROVIDERS[i]]} account for Sentinel`)
      expect(s.className).toContain('focus-ring-strong')
    }
    // A profile is named by its name, else its address.
    expect([...selects()[0].options].map((o) => o.textContent)).toEqual(['Auto', 'Home (home@example.com)', 'work@example.com'])
  })

  it('each row says whose account it is, beside its logo, and the select carries the same name', () => {
    render()
    for (const h of SENTINEL_PROVIDERS) {
      const row = section().querySelector(`[data-testid="sentinel-account-${h}"]`) as HTMLElement
      const label = row.querySelector('span') as HTMLElement
      expect(label.textContent).toBe(`${SENTINEL_HARNESS_NAME[h]} account`)
      expect(label.querySelector('svg, img')).not.toBeNull()
      expect(row.querySelector('select')!.getAttribute('aria-label')).toBe(`${SENTINEL_HARNESS_NAME[h]} account for Sentinel`)
    }
  })

  it('a choice is saved as that assistant\'s own setting; Auto is saved as unset', () => {
    render()
    act(() => {
      selects()[0].value = 'p2'
      selects()[0].dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(store.saved).toEqual([{ [SENTINEL_ACCOUNT_SETTING[A]]: 'p2' }])
    store.settings = { ...store.settings, [SENTINEL_ACCOUNT_SETTING[A]]: 'p2' }
    render()
    expect(selects()[0].value).toBe('p2')
    act(() => {
      selects()[0].value = ''
      selects()[0].dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(store.saved[1]).toEqual({ [SENTINEL_ACCOUNT_SETTING[A]]: null })
  })

  it('a stored account no longer listed shows Auto', () => {
    store.settings = { ...store.settings, [SENTINEL_ACCOUNT_SETTING[A]]: 'gone' }
    render()
    expect(selects()[0].value).toBe('')
  })

  it('one assistant in use: its select alone', () => {
    store.settings = { sentinelEnabled: true, ...choiceSettings('claude') }
    render()
    expect([...section().querySelectorAll('[data-testid^="sentinel-account-"]')].map((e) => e.getAttribute('data-testid'))).toEqual([`sentinel-account-${A}`])
  })

  it('no sentence: its words are the names alone, and Auto-open is gone', () => {
    render()
    const walk = document.createTreeWalker(section(), NodeFilter.SHOW_TEXT)
    const words: string[] = []
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.parentElement?.closest('select')) continue
      const t = n.textContent?.trim()
      if (t) words.push(t)
    }
    // Each row is named for its assistant (UX review of the shots, 12 Dec): the overlay names every row.
    expect(words).toEqual(['Sentinel', 'Enable Sentinel', ...SENTINEL_PROVIDERS.map((h) => `${SENTINEL_HARNESS_NAME[h]} account`)])
    for (const t of words) expect(t.split(/\s+/).length).toBeLessThanOrEqual(3)
    expect(section().textContent).not.toContain('Auto-open')
    expect(section().querySelectorAll('input[type="checkbox"]')).toHaveLength(1)
  })
})
