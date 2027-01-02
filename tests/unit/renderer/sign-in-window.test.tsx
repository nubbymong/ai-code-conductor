// @vitest-environment jsdom
// The window a sign-in runs in where no panel is for it (setup, the Switch
// account list): X and Escape are Cancel, it stays on Stopping until main is
// done, it says how it ended to whoever opened it, and it stands above setup
// when asked to.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountsSnapshot, AccountView, ProviderInstallationView } from '../../../src/shared/providers'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { useSignInRunStore, _resetSignInRunStoreForTest } from '../../../src/renderer/stores/signInRunStore'
import { _resetSignInDetailsForTest } from '../../../src/renderer/components/accounts/sign-in/DetailsBlock'
import { SignInWindow, type SignInWindowOpen } from '../../../src/renderer/components/accounts/sign-in/SignInWindow'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ok = async () => ({ ok: true })
const pa = {
  snapshot: vi.fn(), onChanged: vi.fn(() => () => {}), onSignInOutput: vi.fn(() => () => {}),
  setEnabled: vi.fn(ok), beginSetup: vi.fn(), signIn: vi.fn(), signInAgain: vi.fn(), cancelSignIn: vi.fn(ok),
  completeSetup: vi.fn(ok), abandonSetup: vi.fn(ok), issueSecretHandle: vi.fn(), sendSecret: vi.fn(), refreshStatus: vi.fn(ok),
}
;(window as unknown as { electronAPI: unknown }).electronAPI = { providerAccounts: pa }

const cap = { enabled: true, labelExperimental: false }
const codex = {
  providerId: 'codex', displayName: 'Codex', enabled: true, preference: 'on', discoveryState: 'found', version: '1.0.0', compatibility: 'supported',
  managedAccounts: true, signInMethods: { browser: cap, device: cap, apiKey: cap }, status: cap, logout: cap, inUse: 0,
} as ProviderInstallationView
const work: AccountView = {
  id: 'acc-work', providerId: 'codex', identityId: 'id-work', lifecycle: 'active', isProviderDefault: true, isReviewerDefault: false, authMethod: 'browser',
  lastKnownAuthState: 'signed-in', operationalState: 'ready', identityAssurance: 'user-asserted', realmLifecycle: 'active',
  external: false, unverified: false, legacyLinked: false, runningSessions: 0, runningReviews: 0, consumers: 0,
}
let container: HTMLElement
let root: Root
let mounted = false
const onClose = vi.fn()

function open(what: SignInWindowOpen, snap: AccountsSnapshot, overlayZ?: string) {
  useProviderAccountsStore.setState({ snapshot: snap, loaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  mounted = true
  act(() => { root.render(<SignInWindow providerId="codex" open={what} overlayZ={overlayZ} onClose={onClose} />) })
}
const snap = (over: Partial<AccountsSnapshot> = {}): AccountsSnapshot => ({
  revision: 1, registry: { mode: 'ready' }, providers: [codex], identities: [{ id: 'id-work', friendlyName: 'Work', colourKey: 'indigo' }], groups: [],
  accounts: [work], pendingSetups: [], externalDefaults: [], conflicts: [], reviewerNotices: [], ...over,
})
const flush = () => act(async () => { for (let i = 0; i < 16; i++) await Promise.resolve() })
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
async function click(id: string) {
  const el = q(id)
  expect(el, id).not.toBeNull()
  await act(async () => { el!.click() })
  await flush()
}
const escape = async () => {
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  await flush()
}

/** A sign-in main has not answered, and a cancel that answers only when told. */
function held() {
  let answerCancel: () => void = () => {}
  let answerSignIn: (r: unknown) => void = () => {}
  let ends: unknown = { ok: false, code: 'cancelled', message: 'Cancelled.' }
  pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
  pa.signIn.mockImplementation(() => new Promise((r) => { answerSignIn = r }))
  pa.signInAgain.mockImplementation(() => new Promise((r) => { answerSignIn = r }))
  pa.cancelSignIn.mockImplementation(() => new Promise((r) => {
    answerCancel = () => { answerSignIn(ends); r({ ok: true }) }
  }))
  return { endAs: (r: unknown) => { ends = r }, answerCancel: async () => { await act(async () => { answerCancel() }); await flush() } }
}

beforeEach(() => {
  for (const fn of Object.values(pa)) fn.mockReset()
  pa.onChanged.mockImplementation(() => () => {})
  pa.onSignInOutput.mockImplementation(() => () => {})
  for (const fn of [pa.setEnabled, pa.cancelSignIn, pa.completeSetup, pa.abandonSetup, pa.refreshStatus]) fn.mockImplementation(ok)
  onClose.mockClear()
})
afterEach(() => {
  if (mounted) { act(() => { root.unmount() }); container.remove(); mounted = false }
  _resetSignInRunStoreForTest()
  _resetSignInDetailsForTest()
})

describe('closing the window', () => {
  it.each(['X', 'Escape'])('%s is Cancel: it says Stopping and stays until main is done, then says nothing was signed in', async (how) => {
    const cancel = held()
    open({ kind: 'add', method: 'browser' }, snap())
    await flush()
    if (how === 'X') await click('sign-in-window-close')
    else await escape()
    expect(pa.cancelSignIn).toHaveBeenCalledExactlyOnceWith('acc-new')
    expect(q('sign-in-stopping')).not.toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await cancel.answerCancel()
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('X on the form, with nothing running, closes at once', async () => {
    open({ kind: 'add' }, snap())
    await click('sign-in-window-close')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
  })

  it('Sign in another way stops the run and comes back to the form', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' })
    open({ kind: 'add', method: 'browser' }, snap())
    await flush()
    await click('sign-in-other-way')
    expect(q('sign-in-ways')).not.toBeNull()
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-new')
    expect(onClose).not.toHaveBeenCalled()
  })
})

// Main keeps a setup it cannot remove (its folder is held, the CLI cannot sign out).
describe('a setup main will not remove', () => {
  const WHY = 'The account folder could not be removed; the setup is kept.'
  const runs = () => useSignInRunStore.getState().runs
  /** A failed sign-in whose first Cancel main refused. */
  async function refusedOnce() {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' })
    pa.abandonSetup.mockResolvedValue({ ok: false, code: 'io-failed', message: WHY })
    open({ kind: 'add', method: 'browser' }, snap())
    await flush()
    await click('sign-in-window-close')
    expect(onClose).not.toHaveBeenCalled()
    expect(q('sign-in-failed-why')!.textContent).toBe(WHY)
    expect(q('sign-in-retry')).toBeNull()
  }

  it.each(['X', 'Escape', 'Close'])('says so once, then %s closes the window and leaves the setup as it is', async (how) => {
    await refusedOnce()
    if (how === 'Escape') await escape()
    else await click(how === 'X' ? 'sign-in-window-close' : 'sign-in-close')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(runs()).toEqual([])
    // Main is asked once more, and the window does not wait for it.
    expect(pa.abandonSetup.mock.calls).toEqual([['acc-new'], ['acc-new']])
  })

  it('puts the focus on Close', async () => {
    await refusedOnce()
    expect(document.activeElement).toBe(q('sign-in-close'))
  })

  it('the page closing lets it go too, with one more try', async () => {
    await refusedOnce()
    await act(async () => { root.unmount() })
    container.remove()
    mounted = false
    await flush()
    expect(runs()).toEqual([])
    expect(pa.abandonSetup).toHaveBeenCalledTimes(2)
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
  })

  it('of a sign in again that ended as another person: X says nothing was signed in, and asks for that person\'s setup again', async () => {
    const cancel = held()
    open({ kind: 'again', accountId: 'acc-work' }, snap())
    await click('sign-in-who-same')
    await click('sign-in-continue')
    pa.abandonSetup.mockResolvedValue({ ok: false, code: 'io-failed', message: WHY })
    cancel.endAs({ ok: true, state: 'signed-in', separateAccountId: 'acc-other' })
    await click('sign-in-window-close')
    await cancel.answerCancel()
    expect(onClose).not.toHaveBeenCalled()
    expect(q('sign-in-failed-why')!.textContent).toContain(WHY)
    await click('sign-in-window-close')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(pa.abandonSetup.mock.calls).toEqual([['acc-other'], ['acc-other']])
  })

  it('one the window was only shown stays when X closes the window', async () => {
    const cancel = held()
    pa.abandonSetup.mockResolvedValue({ ok: false, code: 'io-failed', message: WHY })
    useProviderAccountsStore.setState({ snapshot: snap(), loaded: true })
    let elsewhere = ''
    await act(async () => { const r = useSignInRunStore.getState().start({ kind: 'add', providerId: 'codex', method: 'browser' }); if (r.ok) elsewhere = r.runId })
    await flush()
    open({ kind: 'add' }, snap())
    await click('sign-in-show')
    await act(async () => { void useSignInRunStore.getState().cancel(elsewhere) })
    await cancel.answerCancel()
    expect(q('sign-in-failed-why')!.textContent).toContain(WHY)
    await click('sign-in-window-close')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(runs().map((r) => [r.id, r.state])).toEqual([[elsewhere, 'failed']])
    expect(pa.abandonSetup).toHaveBeenCalledTimes(1)
  })

  it('Sign in another way comes back to the form, where another sign-in can start', async () => {
    await refusedOnce()
    await click('sign-in-other-way')
    expect(onClose).not.toHaveBeenCalled()
    expect(q('sign-in-ways')).not.toBeNull()
    await click('sign-in-continue')
    expect(pa.beginSetup).toHaveBeenCalledTimes(2)
  })

  it('one signed in already is let go of the same way, also from its naming step', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    pa.abandonSetup.mockResolvedValue({ ok: false, code: 'io-failed', message: WHY })
    open({ kind: 'add', method: 'browser' }, snap())
    await flush()
    await click('sign-in-discard')
    expect(q('sign-in-run')!.dataset.state).toBe('named')
    expect(document.body.textContent).toContain(WHY)
    await click('sign-in-window-close')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(runs()).toEqual([])
  })
})

describe('how it ended', () => {
  it('a sign in again that signed the account in says so', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    open({ kind: 'again', accountId: work.id }, snap())
    await click('sign-in-who-same')
    await click('sign-in-continue')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('a sign in again that was cancelled does not, and one that is over leaves no run behind', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in' })
    open({ kind: 'again', accountId: 'acc-work' }, snap())
    await click('sign-in-who-same')
    await click('sign-in-continue')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
    expect(useSignInRunStore.getState().runs).toEqual([])
    act(() => root.unmount())
    container.remove()
    onClose.mockClear()
    const cancel = held()
    open({ kind: 'again', accountId: 'acc-work' }, snap())
    await click('sign-in-who-same')
    await click('sign-in-continue')
    await escape()
    await cancel.answerCancel()
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(useSignInRunStore.getState().runs).toEqual([])
  })

  it('one that found another person signed in does not', async () => {
    pa.signInAgain.mockResolvedValue({ ok: true, state: 'signed-in', separateAccountId: 'acc-sep' })
    open({ kind: 'again', accountId: work.id }, snap())
    await click('sign-in-who-same')
    await click('sign-in-continue')
    await click('sign-in-finish')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('a new account given a way starts it at once, and is named after', async () => {
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockResolvedValue({ ok: true, state: 'signed-in' })
    open({ kind: 'add', method: 'browser' }, snap())
    await flush()
    await flush()
    expect(q('sign-in-named')).not.toBeNull()
    expect(pa.completeSetup).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})

// A sign-in of another account, under way from somewhere else: the form's
// button is off, and Show turns this window to it.
describe('a sign-in the window only shows', () => {
  const other: AccountView = { ...work, id: 'acc-b', identityId: 'id-b', isProviderDefault: false }
  const both = () => snap({ accounts: [work, other], identities: [{ id: 'id-work', friendlyName: 'Work', colourKey: 'indigo' }, { id: 'id-b', friendlyName: 'Website', colourKey: 'rose' }] })
  async function showTheOther() {
    let answer: (r: unknown) => void = () => {}
    pa.signInAgain.mockImplementation(() => new Promise((r) => { answer = r }))
    useProviderAccountsStore.setState({ snapshot: both(), loaded: true })
    await act(async () => { useSignInRunStore.getState().start({ kind: 'again', providerId: 'codex', accountId: 'acc-b', method: 'browser', sameAccount: true }) })
    open({ kind: 'again', accountId: work.id }, both())
    await click('sign-in-who-same')
    await click('sign-in-show')
    expect(q('sign-in-run')).not.toBeNull()
    return { answer: async (r: unknown) => { await act(async () => { answer(r) }); await flush() } }
  }

  it('one that ends signed in does not say the account the window was opened for is signed in', async () => {
    const theirs = await showTheOther()
    await theirs.answer({ ok: true, state: 'signed-in' })
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
  })

  it.each(['X', 'Escape'])('%s closes the window and cancels nothing', async (how) => {
    await showTheOther()
    if (how === 'X') await click('sign-in-window-close')
    else await escape()
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
    expect(useSignInRunStore.getState().runs.map((r) => r.accountId)).toEqual(['acc-b'])
  })

  it('a window that goes with its page cancels nothing of it either', async () => {
    await showTheOther()
    act(() => { root.unmount() })
    container.remove()
    mounted = false
    await flush()
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
  })

  it('its Cancel button is still a Cancel', async () => {
    const theirs = await showTheOther()
    await click('sign-in-cancel')
    expect(pa.cancelSignIn).toHaveBeenCalledExactlyOnceWith('acc-b')
    await theirs.answer({ ok: false, code: 'cancelled', message: 'Cancelled.' })
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
  })
})

describe('above setup', () => {
  it('takes the stacking class it is given', () => {
    open({ kind: 'add' }, snap(), 'z-[110]')
    expect(q('sign-in-overlay')!.className).toContain('z-[110]')
  })
})
