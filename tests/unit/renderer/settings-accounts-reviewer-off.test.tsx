// @vitest-environment jsdom
/**
 * Settings, Accounts: the reviewer line of a provider that is off (VM audit
 * 2026-09-25, round 2). "No account can run code reviews yet. When none is
 * set, reviews use the default account." is not shown for a provider that
 * is off, Claude Code or Codex.
 *
 * Lane 1.2 of nubbymong/aicc_planning#499 moved the Claude card's accounts
 * to the Accounts page: this file was accounts-panel-claude-card.test.tsx.
 * Its add-button and notes tests went with the card (the page's own Add
 * account, its Claude Code off line and its foot: accounts-page.test.tsx
 * and accounts-line-parity.test.tsx; the mapping is in the CONTEXT.d
 * fragment).
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { provider, snapshot } from './accounts-snapshot-harness'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  accountProfiles: {
    list: vi.fn(async () => []),
    delete: vi.fn(async () => ({ ok: true })),
    rename: vi.fn(async () => ({ ok: true })),
    setActive: vi.fn(async () => ({ ok: true })),
    globalEmail: vi.fn(async () => null),
    create: vi.fn(),
    refreshIdentity: vi.fn(async () => null),
    managedLaunchReports: vi.fn(async () => []),
  },
  config: { save: vi.fn(async () => undefined) },
  // Rendered per account; not under test here.
  accountWeb: {
    status: vi.fn().mockResolvedValue({ ok: false, error: 'not under test' }),
    signIn: vi.fn().mockResolvedValue({ ok: false, error: 'not under test' }),
    signInState: vi.fn().mockResolvedValue({ ok: true, state: { phase: 'idle' } }),
    cancel: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue({ ok: true }),
    openArtifacts: vi.fn().mockResolvedValue({ ok: true }),
    setAuthMethod: vi.fn().mockResolvedValue({ ok: true }),
    setAuthBrowser: vi.fn().mockResolvedValue({ ok: true }),
  },
}
;(globalThis as any).window.electronPlatform = 'win32'

const { AccountsSurface } = await import('../../../src/renderer/components/settings/accounts/AccountsSurface')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { ReviewerLineBlock } = await import('../../../src/renderer/components/settings/accounts/accounts-ui')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useAccountProfilesStore.setState({ profiles: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, accountAliases: {}, accountColourOverrides: {} }, isLoaded: true })
  useProviderAccountsStore.setState({ snapshot: null, loaded: true })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const byTest = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

async function render() {
  await act(async () => { root.render(<AccountsSurface />) })
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve() })
}

describe('the reviewer line of a provider that is off', () => {
  // Both providers review here (review set) and have no reviewer account yet.
  function snap(claudeOn: boolean, codexOn: boolean) {
    return snapshot({
      providers: [
        provider({ providerId: 'claude', displayName: 'Claude Code', enabled: claudeOn, review: { ready: false } }),
        provider({ providerId: 'codex', displayName: 'Codex', enabled: codexOn, review: { ready: false } }),
      ],
      accounts: [],
    })
  }
  async function line(providerId: 'claude' | 'codex') {
    await act(async () => { root.render(<ReviewerLineBlock providerId={providerId} />) })
    return byTest(`reviewer-line-${providerId}`)
  }

  it('on: the line says which account reviews use', async () => {
    useProviderAccountsStore.setState({ snapshot: snap(true, true), loaded: true })
    expect((await line('claude'))!.textContent).toContain('No account can run code reviews yet.')
    expect((await line('codex'))!.textContent).toContain('When none is set, reviews use the default account.')
  })

  it('Claude Code off: Settings, Accounts says nothing about its reviews', async () => {
    useProviderAccountsStore.setState({ snapshot: snap(false, true), loaded: true })
    expect(await line('claude')).toBeNull()
    await render()
    expect(byTest('reviewer-line-claude')).toBeNull()
    expect(byTest('reviewer-line-codex')).not.toBeNull()
    // The Code reviews section names only the providers that are on.
    expect(byTest('accounts-code-reviews')!.textContent).not.toContain('Claude Code')
  })

  it('Codex off: nor does the Codex card', async () => {
    useProviderAccountsStore.setState({ snapshot: snap(true, false), loaded: true })
    expect(await line('codex')).toBeNull()
  })
})
