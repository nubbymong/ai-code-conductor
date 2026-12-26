// @vitest-environment jsdom
//
// The Accounts rail entry. It replaces the
// Account usage entry, which usage track MP4, D4 showed only with 2+ accounts
// across the providers that were on. The Accounts page is where every account
// is added, signed in and managed, so it is always on the rail: with no
// account (to add the first), with one, and with either provider off or Codex
// not set up. It sits after Machines, the two separate pages side by side,
// and opens as a page tab like the others.
//
// PURE: the real SidebarNav with its stores set directly; no IPC.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { AccountsSnapshot, AccountView } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: SidebarNav } = await import('../../../src/renderer/components/sidebar/SidebarNav')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
/** The two switches of Settings for the assistants in use. */
const choiceSettings = (choice: 'claude' | 'codex' | 'both') => ({ claudeEnabled: choice !== 'codex', codexEnabled: choice !== 'claude' })
const { PAGE_TAB_META } = await import('../../../src/renderer/page-tab-meta')

const profile = (id: string): AccountProfile => ({ id, name: id, accountEmail: `${id}@example.com`, createdAt: 0 })
const account = (id: string, over: Partial<AccountView> = {}): AccountView => ({
  id, providerId: 'codex', identityId: `identity-${id}`, lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false,
  authMethod: 'browser', lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted',
  realmLifecycle: 'active', external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
  ...over,
})
const snapshotOf = (accounts: AccountView[]): AccountsSnapshot => ({
  revision: 1, registry: { mode: 'ready' } as AccountsSnapshot['registry'], providers: [], identities: [], groups: [], accounts,
  pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [],
})

let container: HTMLDivElement
let root: Root
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  useAccountProfilesStore.setState({ profiles: [] })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
})

function draw(o: { claudeOn: boolean; answer: 'on' | 'off' | 'not set up'; claude: number; codexAccounts: AccountView[] }, onViewChange = vi.fn()) {
  const answer = o.answer === 'not set up' ? {} : choiceSettings(o.answer === 'on' ? 'both' : 'claude')
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...answer, claudeEnabled: o.claudeOn }, isLoaded: true })
  useAccountProfilesStore.setState({ profiles: Array.from({ length: o.claude }, (_, i) => profile(`profile-${i}`)) })
  useProviderAccountsStore.setState({ snapshot: snapshotOf(o.codexAccounts), loaded: true })
  act(() => root.render(React.createElement(SidebarNav, {
    currentView: 'sessions', onViewChange, insightsStatus: null, insightsMessage: null,
  } as React.ComponentProps<typeof SidebarNav>)))
  return container.querySelector('[data-tour="nav-accounts"]') as HTMLButtonElement | null
}

describe('the Accounts rail entry (#499)', () => {
  it('is always shown: no account, one, several, either provider off, Codex not set up', () => {
    for (const o of [
      { claudeOn: true, answer: 'off' as const, claude: 0, codexAccounts: [] },
      { claudeOn: true, answer: 'off' as const, claude: 1, codexAccounts: [] },
      { claudeOn: true, answer: 'on' as const, claude: 2, codexAccounts: [account('a')] },
      { claudeOn: false, answer: 'off' as const, claude: 3, codexAccounts: [] },
      { claudeOn: true, answer: 'not set up' as const, claude: 1, codexAccounts: [account('a')] },
      { claudeOn: false, answer: 'on' as const, claude: 0, codexAccounts: [account('a', { lifecycle: 'archived' })] },
    ]) {
      expect(draw(o), JSON.stringify(o)).not.toBeNull()
      act(() => root.unmount())
      root = createRoot(container)
    }
  })

  it('is named Accounts, with the person mark, and opens the accounts page tab', () => {
    const onViewChange = vi.fn()
    const button = draw({ claudeOn: true, answer: 'off', claude: 1, codexAccounts: [] }, onViewChange)!
    expect(button.getAttribute('aria-label')).toBe('Accounts')
    expect(button.querySelector('svg circle')?.getAttribute('r')).toBe('3.25')
    act(() => { button.click() })
    expect(onViewChange).toHaveBeenCalledWith('accounts')
    expect(PAGE_TAB_META.accounts.label).toBe('Accounts')
  })

  it('no rail entry is named Account usage any more', () => {
    draw({ claudeOn: true, answer: 'on', claude: 2, codexAccounts: [account('a')] })
    expect(container.querySelector('[aria-label="Account usage"]')).toBeNull()
  })
})

// The page's other ways in: a link that means an account (Machines' Manage,
// Insights' sign-in again for a Codex account) dispatches app:openAccounts,
// and App opens the Accounts page tab on it. Read from App.tsx, as the other
// App wiring tests do (app-lifecycle-wiring.test.ts).
describe('app:openAccounts opens the Accounts page tab', () => {
  it('App listens for it, opens the accounts view, and draws AccountsRoute there', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const app = readFileSync(resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toContain("const onOpenAccounts = () => setView('accounts')")
    expect(app).toContain("window.addEventListener('app:openAccounts', onOpenAccounts)")
    expect(app).toContain("window.removeEventListener('app:openAccounts', onOpenAccounts)")
    const host = readFileSync(resolve(process.cwd(), 'src/renderer/components/PageHost.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(host).toMatch(/case 'accounts': return <AccountsRoute /)
    expect(app).not.toMatch(/AccountUsagePanel|'account-usage'/)
  })
})
