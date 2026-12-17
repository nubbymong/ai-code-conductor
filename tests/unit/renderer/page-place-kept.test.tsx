// @vitest-environment jsdom
//
// A page shown again keeps what the reader had in it (2.1.3-beta.39, One page
// tab, PR 1). Under the page host every effect of a hidden page is set up
// again at the show, whatever its deps; an effect that means "when X changes,
// reset / fill / focus / scroll" must therefore run once per key and never per
// show (useOnChange, stores/paneOcclusionStore.ts). Each case below puts a
// part in a real PageHost, changes what the reader would change, hides the
// page, shows it again, and asks for what was there. The files they cover:
//   accounts/bar/ViewEditor      the view being written: its name and rules
//   accounts/bar/AddAccount      the name being typed: not selected for the next key
//   accounts/bar/AccountDetails  a name typed and not yet committed
//   accounts/bar/MachinesRow     the machine list the reader opened
//   settings/AccountIsolationNotice  the What to do the reader opened
//   github/config/GitHubConfigTab    the refusal being read: kept, not scrolled to again
// (Machines, Logs, Insights and the Add machine panel: page-hidden-idle.test.tsx
// and page-close-effect.test.tsx.)
import React, { act, type ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { ownerSeed, rid, registryKey } from './fixtures/accounts-page-seeds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '0.0.0-test'

const { addProfile, reauth } = vi.hoisted(() => ({ addProfile: vi.fn(async () => {}), reauth: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useAddAccount', () => ({ useAddAccount: () => addProfile }))
vi.mock('../../../src/renderer/hooks/useReauthAccount', () => ({ useReauthAccount: () => reauth }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

// What any bridge call answers: nothing. A report for the isolation notice is the one thing a case sets.
let launchReports: unknown = []
const bridge = () => new Proxy({}, {
  get: (_t, ns) => {
    if (ns === 'accountProfiles') return new Proxy({}, { get: (_x, fn) => (fn === 'managedLaunchReports' ? vi.fn(async () => launchReports) : fn === 'list' ? vi.fn(async () => []) : vi.fn(async () => undefined)) })
    return new Proxy(() => Promise.resolve(undefined), { get: () => () => Promise.resolve(undefined) })
  },
})

const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { ViewEditor } = await import('../../../src/renderer/components/accounts/bar/ViewEditor')
const { AddAccount } = await import('../../../src/renderer/components/accounts/bar/AddAccount')
const { MachinesRow } = await import('../../../src/renderer/components/accounts/bar/MachinesRow')
const { AccountIsolationNotice } = await import('../../../src/renderer/components/settings/AccountIsolationNotice')
const { default: GitHubConfigTab } = await import('../../../src/renderer/components/github/config/GitHubConfigTab')
const { AccountsPage } = await import('../../../src/renderer/components/accounts/AccountsPage')
const { useAccountsPageActions } = await import('../../../src/renderer/components/accounts/useAccountsPageActions')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { PROVIDER_IDS } = await import('../../../src/shared/providers')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = bridge()
  launchReports = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() }) }
const show = (el: ReactElement | null, shown: boolean) => act(async () => { root.render(el ? <PageHost shown={shown}>{el}</PageHost> : null) })
/** The part, shown, hidden, shown again. */
const leaveAndReturn = async (el: ReactElement) => {
  await show(el, false)
  await settle()
  await show(el, true)
  await settle()
}
const q = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const press = async (id: string) => { await act(async () => { q(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true })) }); await settle() }
const type = async (id: string, value: string) => {
  const el = q(id) as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}

// ------------------------------------------------------------- Accounts bar
describe('Accounts: the bar the reader was filling in', () => {
  const providers = [...PROVIDER_IDS]
  const noop = () => {}
  const editor = (id = 'v-0123456789abcdef') => (
    <ViewEditor
      view={{ id, name: '', rules: [] }} saved={false} providers={providers} count={() => 0}
      onDraft={noop} onName={noop} onSave={async () => null} onDelete={async () => null} onClose={noop}
    />
  )

  it('a view being written keeps its name and its rules', async () => {
    const el = editor()
    await show(el, true)
    await settle()
    await type('accounts-view-name', 'Lab ones')
    await press('accounts-view-add-rule')
    await press('accounts-view-add-rule')
    expect(document.querySelectorAll('[data-testid^="accounts-view-rule-"][data-testid$="-kind"]').length).toBe(2)

    await leaveAndReturn(el)
    expect((q('accounts-view-name') as HTMLInputElement).value, 'the name').toBe('Lab ones')
    expect(document.querySelectorAll('[data-testid^="accounts-view-rule-"][data-testid$="-kind"]').length, 'the rules').toBe(2)
  })

  it('another view opened in the same editor is still taken as its own', async () => {
    await show(editor('v-aaaaaaaaaaaaaaaa'), true)
    await type('accounts-view-name', 'First')
    await show(<ViewEditor view={{ id: 'v-bbbbbbbbbbbbbbbb', name: 'Second', rules: [] }} saved providers={providers} count={() => 0} onDraft={noop} onName={noop} onSave={async () => null} onDelete={async () => null} onClose={noop} />, true)
    await settle()
    expect((q('accounts-view-name') as HTMLInputElement).value).toBe('Second')
  })

  it('Add account: a name being typed is not selected at a show for the next key to replace', async () => {
    const el = (
      <AddAccount providers={providers} items={[]} now={Date.now()} theme="dark" onAdd={async () => null} onAccent={noop} />
    )
    await show(el, true)
    await settle()
    await type('accounts-add-name', 'Spare box')
    const field = q('accounts-add-name') as HTMLInputElement
    field.setSelectionRange(3, 3)

    await leaveAndReturn(el)
    expect(field.value).toBe('Spare box')
    expect([field.selectionStart, field.selectionEnd], 'the caret where it was').toEqual([3, 3])
  })

  it('a machine list the reader opened stays open', async () => {
    const machines = {
      rows: [{ did: 'd1', name: 'build-box', end: '2 sessions', signedIn: true, kind: 'signed-in' as const }],
      count: 1, offers: [],
    }
    const el = <MachinesRow accountKey="acct-1" machines={machines} onSignIn={noop} onAdopt={noop} />
    await show(el, true)
    await settle()
    expect(q('accounts-machines-list')).toBeNull()
    await press('accounts-machines-toggle')
    expect(q('accounts-machines-list')).not.toBeNull()

    await leaveAndReturn(el)
    expect(q('accounts-machines-list'), 'still open').not.toBeNull()
  })
})

// A whole Accounts page, as accounts-row-actions.test.tsx draws it, for the
// details of one account.
describe('Accounts: the details of an account', () => {
  const seed = ownerSeed()
  const { initialOpen: _o, reloadProfiles: _r, ...data } = seed
  const source = { data, refreshProfile: vi.fn(async () => {}), refreshUsage: vi.fn(async () => null), refreshWeb: vi.fn(async () => {}), reload: vi.fn(), trackWebSignIn: vi.fn(), clearWebSignIn: vi.fn() }
  const nav = { toSessions: vi.fn(), toTokenomics: vi.fn() }
  function Page() {
    const r = useAccountsPageActions(source as never, nav)
    return <AccountsPage data={{ ...data, context: { kind: 'all' } }} actions={r.actions} />
  }

  it('a name typed and not yet committed is not put back at a show', async () => {
    useProviderAccountsStore.setState({ snapshot: seed.accounts, loaded: true })
    useAccountProfilesStore.setState({ hydrate: vi.fn(async () => {}) } as never)
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
    await show(<Page />, true)
    await settle()
    const row = [...document.querySelectorAll<HTMLElement>('[data-testid="accounts-row"]')].find((r) => r.dataset.accountKey === registryKey(1))!
    await act(async () => { row.click() })
    await settle()
    expect(q('accounts-bar-name'), 'the details are open with a name field').not.toBeNull()
    await type('accounts-bar-name', 'A name half written')

    await leaveAndReturn(<Page />)
    expect((q('accounts-bar-name') as HTMLInputElement).value).toBe('A name half written')
    expect(rid(1)).toBeTruthy()
  })
})

// ------------------------------------------------------- Settings, GitHub
describe('Settings: what the reader opened', () => {
  it('Accounts: the What to do of the isolation line stays open', async () => {
    const finding = { id: 'f1', severity: 'blocked' as const, title: 'T f1', detail: 'D f1', action: 'A f1' }
    launchReports = [{ profileId: 'p1', sessionId: 's1', at: 1, preflight: { ok: false, findings: [finding] } }]
    const el = <AccountIsolationNotice profileId="p1" />
    await show(el, true)
    await settle()
    await press('account-isolation-what-to-do')
    expect(q('account-isolation-findings'), 'open').not.toBeNull()

    await leaveAndReturn(el)
    expect(q('account-isolation-findings'), 'still open').not.toBeNull()
  })

  it('GitHub: a refusal being read stays, is not scrolled to again, and the config is read again', async () => {
    const loadConfig = vi.fn(async () => {})
    useGitHubStore.setState({
      config: {
        schemaVersion: 1, authProfiles: {}, featureToggles: {}, featureDefaults: {}, appWideToggles: { localGit: true, sessionContext: true },
        syncIntervals: { activeSessionSec: 60, backgroundSec: 300, notificationsSec: 180 }, enabledByDefault: false, transcriptScanningOptIn: false,
      } as never,
      profiles: [], loadConfig, saveError: null, configUnread: false,
    } as never)
    const scroll = vi.fn()
    ;(HTMLElement.prototype as any).scrollIntoView = scroll
    try {
      const el = <GitHubConfigTab />
      await show(el, true)
      await settle()
      await act(async () => { useGitHubStore.setState({ saveError: 'github-config.json could not be read' }) })
      await settle()
      expect(document.body.textContent).toContain('github-config.json could not be read')
      expect(scroll, 'scrolled to the refusal once').toHaveBeenCalledTimes(1)
      const reads = loadConfig.mock.calls.length

      await leaveAndReturn(el)
      expect(document.body.textContent, 'the refusal is still there').toContain('github-config.json could not be read')
      expect(scroll, 'not scrolled to again').toHaveBeenCalledTimes(1)
      expect(loadConfig.mock.calls.length, 'the config is read again at the show').toBe(reads + 1)
    } finally {
      delete (HTMLElement.prototype as any).scrollIntoView
    }
  })
})
