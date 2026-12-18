// @vitest-environment jsdom
/**
 * P3.9 (row 42): Settings, General, Sentinel, the same way for Codex.
 * 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): Sentinel checks each assistant in use on its
 * own account, so the section is Enable Sentinel and one Account select for
 * each assistant in use (Claude Code first), Auto first in each and stored as
 * unset, and no sentence. A Codex choice is saved as its own setting; the
 * account Ask Conductor runs on moves neither.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const store = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, updateSettings: null as null | ((u: Record<string, unknown>) => Promise<void>) }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [], activeSessionId: null }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/stores/settingsStore')>()
  const state = () => ({ settings: { ...real.DEFAULT_SETTINGS, ...store.settings }, updateSettings: store.updateSettings })
  const hook: any = (selector: any) => selector(state())
  hook.getState = state
  hook.setState = () => {}
  hook.subscribe = () => () => {}
  return { ...real, useSettingsStore: hook }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const state = { profiles: [{ id: 'p1', name: 'Home', accountEmail: 'home@example.com', isPrimary: true }], hydrate: vi.fn() }
  const hook: any = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  hook.getState = () => state
  return { useAccountProfilesStore: hook }
})

if (typeof window !== 'undefined') {
  (window as any).electronAPI = {
    debug: { isEnabled: vi.fn().mockResolvedValue(false) },
    accountProfiles: { globalEmail: vi.fn().mockResolvedValue(null) },
    // General now holds the Logs group, which reads the index's size when it is shown.
    logs2: { storage: vi.fn().mockResolvedValue({ bytes: 0, conversations: 0, older: { 365: 0, 90: 0, 30: 0 } }), onNewMessages: vi.fn().mockReturnValue(() => {}) },
  }
}

const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')

const account = (id: string, over: Record<string, unknown> = {}) => ({
  id, providerId: 'codex', identityId: `i-${id}`, lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false, authMethod: 'browser',
  lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active', external: false,
  unverified: false, legacyLinked: false, ...over,
})
const SNAPSHOT = {
  revision: 1, registry: { mode: 'ready' }, providers: [], groups: [], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
  identities: [{ id: 'i-work', friendlyName: 'Work', colourKey: 'blue' }, { id: 'i-play', friendlyName: 'Play', colourKey: 'pink' }, { id: 'i-unv', friendlyName: 'Unverified', colourKey: 'teal' }, { id: 'i-old', friendlyName: 'Old', colourKey: 'teal' }],
  accounts: [
    account('work'), account('play'),
    account('unv', { unverified: true, identityAssurance: 'realm-only' }),
    account('old', { lifecycle: 'inactive' }),
  ],
} as unknown as AccountsSnapshot

describe('Settings, Sentinel for Codex (P3.9)', () => {
  let container: HTMLDivElement
  let root: Root
  let saved: Array<Record<string, unknown>>

  beforeEach(() => {
    saved = []
    store.updateSettings = async (u) => { saved.push(u) }
    store.settings = { sentinelEnabled: true }
    act(() => useProviderAccountsStore.setState({ snapshot: SNAPSHOT, loaded: true }))
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  const render = () => act(() => { root.render(React.createElement(SettingsPage as React.ComponentType<{ initialTab?: string }>, { initialTab: 'general' })) })
  const accountSelect = (h: 'claude' | 'codex') => container.querySelector(`[data-testid="sentinel-account-${h}"] select`) as HTMLSelectElement | null
  /** The Sentinel section's own words (a select's options left out), each
   *  text as it is drawn. */
  const sectionWords = (): string[] => {
    const section = container.querySelector('[data-testid="settings-sentinel"]')!
    const walk = document.createTreeWalker(section, NodeFilter.SHOW_TEXT)
    const out: string[] = []
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.parentElement?.closest('select')) continue
      const t = n.textContent?.trim()
      if (t) out.push(t)
    }
    return out
  }
  const options = (s: HTMLSelectElement) => [...s.options].map((o) => `${o.value}=${o.textContent}`)

  it('Claude Code alone: Enable Sentinel and one Account select, Auto first; no sentence, no Auto-open', () => {
    render()
    expect(accountSelect('codex')).toBeNull()
    expect(options(accountSelect('claude')!)).toEqual(['=Auto', 'p1=Home (home@example.com)'])
    expect(accountSelect('claude')!.value).toBe('')
    expect(accountSelect('claude')!.closest('[data-testid]')!.textContent).toContain('Claude Code account')
    expect(container.textContent).not.toContain('Detects Claude Code updates')
    expect(container.textContent).not.toContain('Auto-open findings panel')
    expect(container.textContent).not.toContain('Analysis account')
  })

  it("Codex alone: one Account select, Auto first, then the Codex accounts that can run unattended; a choice is saved as Codex's own", () => {
    store.settings = { sentinelEnabled: true, claudeEnabled: false, codexEnabled: true, codexAnswered: true }
    render()
    expect(accountSelect('claude')).toBeNull()
    const select = accountSelect('codex')!
    expect(select.getAttribute('aria-label')).toBe('Codex account for Sentinel')
    // The unverified and the inactive accounts are not offered.
    expect(options(select)).toEqual(['=Auto', 'work=Work', 'play=Play'])
    act(() => {
      select.value = 'play'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(saved).toEqual([{ sentinelCodexAccountId: 'play' }])
    expect(saved[0]).not.toHaveProperty('sentinelAccountProfileId')
    expect(container.textContent).not.toContain('Detects Codex updates')
  })

  it('a stored Codex choice that is no longer offered shows Auto', () => {
    store.settings = { sentinelEnabled: true, claudeEnabled: false, codexEnabled: true, codexAnswered: true, sentinelCodexAccountId: 'unv' }
    render()
    expect(accountSelect('codex')!.value).toBe('')
    store.settings = { ...store.settings, sentinelCodexAccountId: 'work' }
    render()
    expect(accountSelect('codex')!.value).toBe('work')
  })

  it('both on: one Account select for each, Claude Code first, Auto first in each; Auto is saved as unset; Ask Conductor moves neither', () => {
    store.settings = { sentinelEnabled: true, claudeEnabled: true, codexEnabled: true, codexAnswered: true, sentinelAccountProfileId: 'p1' }
    render()
    const both = [...container.querySelectorAll('[data-testid^="sentinel-account-"]')].map((e) => e.getAttribute('data-testid'))
    expect(both).toEqual(['sentinel-account-claude', 'sentinel-account-codex'])
    expect(options(accountSelect('claude')!)[0]).toBe('=Auto')
    expect(options(accountSelect('codex')!)[0]).toBe('=Auto')
    expect(accountSelect('claude')!.value).toBe('p1')
    act(() => {
      accountSelect('claude')!.value = ''
      accountSelect('claude')!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(saved).toEqual([{ sentinelAccountProfileId: null }])
    store.settings = { ...store.settings, askConductorProvider: 'codex' }
    render()
    expect([...container.querySelectorAll('[data-testid^="sentinel-account-"]')]).toHaveLength(2)
    // States and names only: no sentence in the section.
    expect(sectionWords()).toEqual(['Sentinel', 'Enable Sentinel', 'Claude Code account', 'Codex account'])
  })

  // [host] WP2 PR 4, P4.3 (OD27 M4, option B): the Settings, General row
  // "Ask Conductor runs on", beside Show Ask Conductor.
  const runsOnRow = () => container.querySelector('[data-ux-id="settings-ask-conductor-runs-on"]')
  const runsOnSelect = () => container.querySelector('[data-ux-id="settings-ask-conductor-runs-on-select"]') as HTMLSelectElement | null

  it('P4.3: "Ask Conductor runs on" shows only while both assistants are on', () => {
    for (const s of [{}, { claudeEnabled: true, codexEnabled: false, codexAnswered: true }, { claudeEnabled: false, codexEnabled: true, codexAnswered: true }]) {
      store.settings = { ...s }
      render()
      expect(runsOnRow(), JSON.stringify(s)).toBeNull()
    }
    store.settings = { claudeEnabled: true, codexEnabled: true, codexAnswered: true }
    render()
    expect(runsOnRow()).not.toBeNull()
    expect(runsOnRow()!.textContent).toContain('Ask Conductor runs on')
    expect(runsOnRow()!.textContent).toContain('Which assistant answers your Ask Conductor questions, and so whose allowance they use. Applies the next time Ask Conductor starts.')
    expect(options(runsOnSelect()!)).toEqual(['claude=Claude Code (default)', 'codex=Codex'])
  })

  it('P4.3: Claude Code by default; choosing Codex saves exactly that, and Sentinel keeps an Account for each assistant', () => {
    store.settings = { sentinelEnabled: true, claudeEnabled: true, codexEnabled: true, codexAnswered: true }
    render()
    expect(runsOnSelect()!.value).toBe('claude')
    act(() => {
      runsOnSelect()!.value = 'codex'
      runsOnSelect()!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(saved).toEqual([{ askConductorProvider: 'codex' }])
    // 2.1.3-beta.36: each assistant is checked on its own account, so the
    // row moves no Sentinel account.
    store.settings = { ...store.settings, ...saved[0] }
    render()
    expect(runsOnSelect()!.value).toBe('codex')
    expect(accountSelect('claude')).not.toBeNull()
    expect(accountSelect('codex')).not.toBeNull()
    act(() => {
      runsOnSelect()!.value = 'claude'
      runsOnSelect()!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(saved[1]).toEqual({ askConductorProvider: 'claude' })
  })

  it('P4.3: never rewritten when an assistant is switched off; the saved choice shows again when both are on', () => {
    store.settings = { claudeEnabled: true, codexEnabled: false, codexAnswered: true, askConductorProvider: 'codex' }
    render()
    expect(runsOnRow()).toBeNull()
    expect(saved).toEqual([])
    store.settings = { ...store.settings, codexEnabled: true }
    render()
    expect(runsOnSelect()!.value).toBe('codex')
    expect(saved).toEqual([])
  })
})
