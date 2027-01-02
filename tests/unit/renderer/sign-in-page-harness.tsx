// The Accounts page with its real actions and the real sign-in run store, over a
// stand-in for main: beginSetup lists the setup, signIn waits until a test
// answers it, completeSetup makes the account. Shared by sign-in-panel.test.tsx
// and accounts-pending-cards.test.tsx. Main is never called for real.
import React from 'react'
import { vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot, AccountView, PendingSetupView, SignInOutputEvent } from '../../../src/shared/providers'
import type { AccountsPageData } from '../../../src/renderer/components/accounts/model'
import type { AccountsPageSource } from '../../../src/renderer/components/accounts/useAccountsPageData'
import { emptySeed, NOW, REGISTRY } from './fixtures/accounts-page-seeds'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export const NEW_ID = 'acc-new'

let output: ((e: SignInOutputEvent) => void) | null = null
/** The sign-ins main has not answered yet, oldest first. */
export const waiting: ((answer: unknown) => void)[] = []

export const pa = {
  snapshot: vi.fn(async () => null),
  onChanged: vi.fn(() => () => {}),
  setEnabled: vi.fn(async () => ({ ok: true })),
  onSignInOutput: vi.fn((cb: (e: SignInOutputEvent) => void) => { output = cb; return () => { output = null } }),
  beginSetup: vi.fn(),
  signIn: vi.fn(),
  signInAgain: vi.fn(),
  cancelSignIn: vi.fn(),
  issueSecretHandle: vi.fn(async () => ({ ok: true, handle: 'h-1' })),
  sendSecret: vi.fn(),
  completeSetup: vi.fn(),
  abandonSetup: vi.fn(),
}
export const setThrowaway = vi.fn(async (): Promise<unknown> => ({ ok: true }))

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  configurable: true,
  value: {
    providerAccounts: pa,
    accounts: { setThrowaway, usageHistory: vi.fn(async () => []), sessions: vi.fn(async () => []) },
    config: { save: vi.fn(async () => true) },
  },
})

const { useAccountsPageActions } = await import('../../../src/renderer/components/accounts/useAccountsPageActions')
const { AccountsPage, resetAccountsPageMemory } = await import('../../../src/renderer/components/accounts/AccountsPage')
const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useAccountsPanelStore } = await import('../../../src/renderer/stores/accountsPanelStore')
export const { useSignInRunStore, _resetSignInRunStoreForTest } = await import('../../../src/renderer/stores/signInRunStore')
const { _resetSignInDetailsForTest } = await import('../../../src/renderer/components/accounts/sign-in/DetailsBlock')

const seed = emptySeed()

export function account(id: string, identityId: string, over: Partial<AccountView> = {}): AccountView {
  return {
    id, providerId: REGISTRY, identityId, lifecycle: 'active', isProviderDefault: false, isReviewerDefault: false, authMethod: 'browser',
    lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
    external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0, ...over,
  }
}
export function setup(accountId: string, over: Partial<PendingSetupView> = {}): PendingSetupView {
  return { accountId, providerId: REGISTRY, method: 'browser', state: 'pending', external: false, createdAt: NOW, signingIn: false, ...over }
}
/** Two providers, one Codex account ("Work") and the setups a test names. */
export function snap(over: Partial<AccountsSnapshot> = {}): AccountsSnapshot {
  return {
    ...seed.accounts!,
    identities: [{ id: 'id-work', friendlyName: 'Work', colourKey: 'slate-blue' }],
    accounts: [account('acc-work', 'id-work', { isProviderDefault: true })],
    pendingSetups: [],
    ...over,
  }
}

export const current = (): AccountsSnapshot => useProviderAccountsStore.getState().snapshot!
export function show(next: Partial<AccountsSnapshot>): void {
  useProviderAccountsStore.setState({ snapshot: { ...current(), ...next, revision: current().revision + 1 } })
}
const signingIn = (accountId: string, on: boolean) => show({ pendingSetups: current().pendingSetups.map((s) => (s.accountId === accountId ? { ...s, signingIn: on } : s)) })

/** Main's stand-in, as each test starts. */
export function resetMain(): void {
  for (const f of Object.values(pa)) f.mockClear()
  setThrowaway.mockClear()
  setThrowaway.mockImplementation(async () => ({ ok: true }))
  waiting.length = 0
  pa.beginSetup.mockImplementation(async (r: { method: PendingSetupView['method'] }) => {
    show({ pendingSetups: [...current().pendingSetups, setup(NEW_ID, { method: r.method })] })
    return { ok: true, accountId: NEW_ID }
  })
  pa.signIn.mockImplementation((r: { accountId: string }) => {
    signingIn(r.accountId, true)
    return new Promise((resolve) => waiting.push((answer) => { signingIn(r.accountId, false); resolve(answer) }))
  })
  pa.signInAgain.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)))
  pa.cancelSignIn.mockImplementation(async () => { waiting.shift()?.({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
  pa.abandonSetup.mockImplementation(async (r: unknown) => {
    const id = typeof r === 'string' ? r : (r as { accountId: string }).accountId
    show({ pendingSetups: current().pendingSetups.filter((s) => s.accountId !== id) })
    return { ok: true }
  })
  pa.completeSetup.mockImplementation(async (r: { accountId: string; identity: { friendlyName?: string; colourKey: string } }) => {
    show({
      pendingSetups: current().pendingSetups.filter((s) => s.accountId !== r.accountId),
      identities: [...current().identities, { id: 'id-new', friendlyName: r.identity.friendlyName ?? 'Codex 2', colourKey: r.identity.colourKey as never }],
      accounts: [...current().accounts, account(r.accountId, 'id-new')],
    })
    return { ok: true }
  })
}

// ---------------------------------------------------------------------------
// The page

export let container: HTMLDivElement
let root: Root | null = null
const source = { data: { ...seed } } as unknown as AccountsPageSource
/** The registry accounts' usage readings, as a test mounts the page. */
let readings: AccountsPageData['registry']['usage'] = {}
/** The page's own Claude Code profiles, as a test mounts it. */
let profiles: AccountsPageData['profiles']['list'] = []
const nav = { toSessions: vi.fn(), toTokenomics: vi.fn() }

function Host() {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const { actions } = useAccountsPageActions(source, nav)
  const data: Omit<AccountsPageData, 'now'> = {
    platform: 'win32', reading: false, settled: true,
    profiles: { on: true, list: profiles, auth: {}, usage: {}, lastOkAt: {}, web: {}, cliAuthMethod: {} },
    registry: { on: true, usage: readings, web: {} },
    accounts: snapshot, running: {},
  }
  return <AccountsPage data={data} actions={actions} />
}

export function mountPage(snapshot: AccountsSnapshot = snap(), usage: AccountsPageData['registry']['usage'] = {}, own: AccountsPageData['profiles']['list'] = []): void {
  readings = usage
  profiles = own
  resetMain()
  resetAccountsPageMemory()
  _resetSignInRunStoreForTest()
  _resetSignInDetailsForTest()
  useAccountsPanelStore.setState({ request: null })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(async () => {}) } as never)
  useProviderAccountsStore.setState({ snapshot, loaded: true })
  openPage()
}
/** The page opened (again): the runs and main's list are as they were. */
export function openPage(): void {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root!.render(<Host />) })
}
/** The page in its host, as the app keeps it: hidden, it stays and draws nothing. Mounted anew at the first call. */
export async function hostPage(shown: boolean): Promise<void> {
  if (!hosted) { closePage(); openPage(); hosted = true }
  await act(async () => { root!.render(<PageHost shown={shown}><Host /></PageHost>) })
  await flush()
}
let hosted = false
export function closePage(): void {
  hosted = false
  if (!root) return
  act(() => { root!.unmount() })
  root = null
  container.remove()
}
export function unmountAll(): void {
  closePage()
  document.body.innerHTML = ''
  _resetSignInRunStoreForTest()
  useProviderAccountsStore.setState({ snapshot: null, loaded: false })
}

export const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve() })
export const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
export const all = (id: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`))
export async function press(id: string): Promise<void> {
  const el = q(id)
  if (!el) throw new Error(`no element ${id}`)
  await act(async () => { el.click() })
  await flush()
}
export async function pressEl(el: Element): Promise<void> {
  await act(async () => { (el as HTMLElement).click() })
  await flush()
}
export function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
export function say(text: string, accountId: string = NEW_ID): void {
  act(() => { output?.({ accountId, text } as SignInOutputEvent) })
}
export async function answer(result: unknown): Promise<void> {
  const next = waiting.shift()
  if (!next) throw new Error('answer(): no sign-in is waiting for one')
  await act(async () => { next(result) })
  await flush()
}
/** The Add account form, Codex chosen, a name typed, a way chosen, Sign in. */
export async function startAdd(method: 'browser' | 'device' | 'apiKey' = 'browser', name = 'Spare'): Promise<void> {
  await press('accounts-add')
  await press('accounts-add-provider-codex')
  type(q('accounts-add-name') as HTMLInputElement, name)
  await press(`sign-in-way-${method}`)
  await press('accounts-add-sign-in')
}
export const barMode = () => q('accounts-bar-host')?.dataset.mode ?? null
