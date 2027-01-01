// @vitest-environment jsdom
/**
 * Signing an account in from the Accounts page's right bar (2.2.0): the Add
 * account form starts the run, the bar shows it, and only Cancel, "Sign in
 * another way" and Discard end it. Driven through the real page, its real
 * actions and the real run store, over a stand-in for main
 * (sign-in-page-harness.tsx).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  NEW_ID, account, all, answer, barMode, closePage, current, flush, hostPage, mountPage, openPage, pa, press, pressEl, q, say, setThrowaway, setup, show, snap, startAdd,
  type, unmountAll, useSignInRunStore,
} from './sign-in-page-harness'
import { useAccountsPanelStore } from '../../../src/renderer/stores/accountsPanelStore'
import { notCarriedOverText } from '../../../src/renderer/stores/providerAccountsStore'
import { SignInWindow } from '../../../src/renderer/components/accounts/sign-in/SignInWindow'
import { sentencesIn } from './no-sentence-harness'
import '../../helpers/window-providers'

beforeEach(() => mountPage())
afterEach(() => unmountAll())

const runs = () => useSignInRunStore.getState().runs
const cardFor = (id: string) => document.querySelector<HTMLElement>(`[data-testid="accounts-pending-card"][data-account-key="codex:${id}"]`)!
const accountCard = (id: string) => document.querySelector<HTMLElement>(`[data-testid="accounts-row"][data-account-key="codex:${id}"]`)!
const escape = () => act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
const SIGNED_IN = { ok: true, state: 'signed-in' }
const REFUSED = { ok: false, code: 'failed', message: 'Codex did not complete the operation.' }

describe('a sign-in started from Add account', () => {
  it('starts one run with the way chosen and what was typed, and the bar shows it', async () => {
    await startAdd('browser', 'Spare')
    expect(runs()).toHaveLength(1)
    expect(runs()[0]).toMatchObject({ kind: 'add', providerId: 'codex', method: 'browser', choice: { name: 'Spare', throwaway: false } })
    expect(barMode()).toBe('sign-in')
    expect(q('accounts-bar-title')!.textContent).toBe('Add account')
    expect(q('sign-in-run')).not.toBeNull()
    expect(cardFor(NEW_ID).textContent).toContain('Spare')
    expect(cardFor(NEW_ID).dataset.selected).toBe('true')
  })

  it('closing the bar, leaving the page or choosing another card sends no cancel: the run goes on and its card opens it again', async () => {
    await startAdd()
    await press('accounts-bar-close')
    expect(barMode()).toBeNull()
    expect(cardFor(NEW_ID).dataset.state).toBe('signing-in')

    await pressEl(cardFor(NEW_ID))
    expect(barMode()).toBe('sign-in')
    await escape()
    await flush()
    expect(barMode()).toBeNull()

    await pressEl(cardFor(NEW_ID))
    await pressEl(accountCard('acc-work'))
    expect(barMode()).toBe('details')

    closePage()
    await flush()
    expect(pa.cancelSignIn).not.toHaveBeenCalled()
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    expect(runs()).toHaveLength(1)

    openPage()
    await pressEl(cardFor(NEW_ID))
    expect(q('sign-in-run')!.dataset.state).toBe('waiting')
  })

  it('the key field is empty after the bar is closed and opened again, and after another card', async () => {
    await startAdd('apiKey')
    const field = () => q('sign-in-key') as HTMLInputElement
    type(field(), 'typed-and-left-behind-0001')
    const first = field()
    await press('accounts-bar-close')
    expect(first.value).toBe('')
    await pressEl(cardFor(NEW_ID))
    expect(field().value).toBe('')

    type(field(), 'typed-and-left-behind-0002')
    const second = field()
    await pressEl(accountCard('acc-work'))
    expect(second.value).toBe('')
    await pressEl(cardFor(NEW_ID))
    expect(field().value).toBe('')
    expect(pa.sendSecret).not.toHaveBeenCalled()
  })

  it('the key field is empty once its step ends while the page is hidden, and keeps what is typed over a mere hide', async () => {
    await hostPage(true)
    await startAdd('apiKey')
    const field = q('sign-in-key') as HTMLInputElement
    type(field, 'typed-and-left-behind-0003')
    await hostPage(false)
    await hostPage(true)
    expect(q('sign-in-key')).toBe(field)
    expect(field.value).toBe('typed-and-left-behind-0003')

    await hostPage(false)
    // Sent from another view of the same run (the window), with a field of its own.
    const other = document.createElement('input')
    other.value = 'typed-in-the-window-0004'
    await act(async () => { void useSignInRunStore.getState().sendKey(runs()[0].id, other) })
    await flush()
    expect(runs()[0].state).toBe('checking')
    // The hidden page has not been drawn since: the field is there, and empty.
    expect(field.isConnected).toBe(true)
    expect(field.value).toBe('')
  })

  it('a field emptied while the page was hidden has Continue off when the step is shown again', async () => {
    await hostPage(true)
    await startAdd('apiKey')
    type(q('sign-in-key') as HTMLInputElement, 'typed-and-left-behind-0006')
    await hostPage(false)
    const other = document.createElement('input')
    other.value = 'typed-in-the-window-0007'
    const id = runs()[0].id
    await act(async () => { void useSignInRunStore.getState().sendKey(id, other) })
    await flush()
    await answer({ ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' })
    await act(async () => { useSignInRunStore.getState().retry(id) })
    await flush()
    await hostPage(true)
    expect((q('sign-in-key') as HTMLInputElement).value).toBe('')
    expect((q('sign-in-key-continue') as HTMLButtonElement).disabled).toBe(true)
  })

  it('the key field is empty once its setup is discarded elsewhere while the page is hidden', async () => {
    await hostPage(true)
    await startAdd('apiKey')
    const field = q('sign-in-key') as HTMLInputElement
    type(field, 'typed-and-left-behind-0005')
    await hostPage(false)
    await act(async () => { show({ pendingSetups: [] }) })
    await flush()
    expect(runs()).toEqual([])
    expect(field.isConnected).toBe(true)
    expect(field.value).toBe('')
  })

  it('a setup main would not remove is let go of by the bar: its card is main\'s own again', async () => {
    await startAdd()
    await answer(REFUSED)
    pa.abandonSetup.mockResolvedValue({ ok: false, code: 'io-failed', message: 'The account folder could not be removed; the setup is kept.' })
    await press('sign-in-other-way')
    expect(barMode()).toBe('sign-in')
    expect(q('sign-in-failed-why')!.textContent).toBe('The account folder could not be removed; the setup is kept.')

    await press('sign-in-other-way')
    expect(barMode()).toBe('add')
    expect(runs()).toEqual([])
    // Let go of at once; main is asked once more, and still refuses.
    expect(pa.abandonSetup).toHaveBeenCalledTimes(2)
    expect(current().pendingSetups).toHaveLength(1)

    await pressEl(cardFor(NEW_ID))
    await press('sign-in-other-way')
    await press('sign-in-close')
    expect(barMode()).toBeNull()
    expect(runs()).toEqual([])
  })

  it('while one signs in, another cannot start: the button is off and says who, and Show opens that run', async () => {
    await startAdd('browser', 'Spare')
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    expect(q('accounts-add-sign-in')!.getAttribute('aria-disabled')).toBe('true')
    expect(q('sign-in-why')!.textContent).toBe('Spare is signing in')
    await press('accounts-add-sign-in')
    expect(pa.beginSetup).toHaveBeenCalledTimes(1)
    await press('sign-in-show')
    expect(barMode()).toBe('sign-in')
    expect(q('sign-in-run')).not.toBeNull()
  })

  it('a sign-in that fails while the focus is elsewhere does not take it; with the focus in the bar it goes to Try again', async () => {
    await startAdd()
    const elsewhere = document.createElement('input')
    document.body.appendChild(elsewhere)
    act(() => { elsewhere.focus() })
    await answer(REFUSED)
    expect(q('sign-in-run')!.dataset.state).toBe('failed')
    expect(document.activeElement).toBe(elsewhere)

    act(() => { q('sign-in-retry')!.focus() })
    await press('sign-in-retry')
    expect(q('sign-in-run')!.dataset.state).toBe('waiting')
    await answer(REFUSED)
    expect(document.activeElement).toBe(q('sign-in-retry'))
    elsewhere.remove()
  })

  // The keyboard's focus moves by itself only from the bar, or from nothing.
  const elsewhere = () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    act(() => { input.focus() })
    return input
  }
  const later = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }); await flush() }

  it('the details that replace "Signed in" do not take the focus from another field', async () => {
    await startAdd('browser', 'Spare')
    await answer(SIGNED_IN)
    const input = elsewhere()
    await later(1000)
    expect(barMode()).toBe('details')
    expect(document.activeElement).toBe(input)
  })

  it('a Cancel answered late brings the form back and leaves the focus where it is', async () => {
    let stopped!: () => void
    pa.cancelSignIn.mockImplementation(() => new Promise((resolve) => { stopped = () => resolve({ ok: true }) }))
    await startAdd('browser', 'Spare')
    await press('sign-in-cancel')
    const input = elsewhere()
    await answer({ ok: false, code: 'cancelled', message: 'Cancelled.' })
    await act(async () => { stopped() })
    await later(50)
    expect(barMode()).toBe('add')
    expect(document.activeElement).toBe(input)
  })

  it('a setup discarded elsewhere shuts the bar and leaves the focus where it is', async () => {
    await startAdd('browser', 'Spare')
    const input = elsewhere()
    await act(async () => { show({ pendingSetups: [] }) })
    await later(50)
    expect(barMode()).toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it('a form no press started from, come back to after a late Cancel, leaves the focus where it is', async () => {
    unmountAll()
    mountPage(snap({ pendingSetups: [setup('acc-left', { signingIn: true })] }))
    let stopped!: () => void
    pa.cancelSignIn.mockImplementation(() => new Promise((resolve) => { stopped = () => resolve({ ok: true }) }))
    await act(async () => { useAccountsPanelStore.getState().ask({ kind: 'open', accountId: 'acc-left' }) })
    await flush()
    await press('sign-in-cancel')
    const input = elsewhere()
    await act(async () => { show({ pendingSetups: [setup('acc-left')] }) })
    await act(async () => { stopped() })
    await later(50)
    expect(barMode()).toBe('add')
    expect(document.activeElement).toBe(input)
  })

  it('a yes that cannot be saved at the key leaves the key in its field and Continue on, each time', async () => {
    await startAdd('apiKey')
    await act(async () => { show({ providers: current().providers.map((p) => (p.providerId === 'codex' ? { ...p, preference: 'undecided' as const } : p)) }) })
    pa.setEnabled.mockImplementation(async () => ({ ok: false, code: 'persist-failed', message: 'The change could not be saved.' }))
    type(q('sign-in-key') as HTMLInputElement, 'typed-only-for-this-test-04')
    for (let press_ = 0; press_ < 2; press_++) {
      await press('sign-in-key-continue')
      expect(q('sign-in-key-note')!.textContent).toContain('The change could not be saved.')
      expect((q('sign-in-key') as HTMLInputElement).value).toBe('typed-only-for-this-test-04')
      expect((q('sign-in-key-continue') as HTMLButtonElement).disabled).toBe(false)
    }
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
  })

  // "Checking the key" while the key's sign-in runs; "Adding the account" once
  // the account is being added, whatever the way it signed in.
  const waitWord = () => q('sign-in-wait')!.textContent
  const holdCompleteSetup = () => pa.completeSetup.mockImplementation(() => new Promise(() => {}))

  it('an API key account says it is checking the key, then that it is adding the account', async () => {
    holdCompleteSetup()
    await startAdd('apiKey', 'Spare')
    type(q('sign-in-key') as HTMLInputElement, 'typed-only-for-this-test-05')
    await press('sign-in-key-continue')
    expect(waitWord()).toContain('Checking the key')
    await answer(SIGNED_IN)
    expect(pa.completeSetup).toHaveBeenCalledTimes(1)
    expect(waitWord()).toContain('Adding the account')
    expect(waitWord()).not.toContain('Checking the key')
  })

  it('an API key account named after a restart says it is adding the account', async () => {
    unmountAll()
    mountPage(snap({ pendingSetups: [setup('acc-left', { method: 'apiKey', state: 'credentials-written' })] }))
    holdCompleteSetup()
    await act(async () => { useAccountsPanelStore.getState().ask({ kind: 'open', accountId: 'acc-left' }) })
    await flush()
    await press('sign-in-finish')
    expect(waitWord()).toContain('Adding the account')
  })

  it('no address, no button to open one; an address that is not https gets none either', async () => {
    await startAdd()
    say('Opening your browser.\n')
    expect(q('sign-in-open')).toBeNull()
    say('http://localhost:1455/auth\n')
    expect(q('sign-in-open')).toBeNull()
    say('https://auth.openai.com/oauth/authorize?x=1\n')
    expect(q('sign-in-open')).not.toBeNull()
  })

  it('Cancel stops it and goes back to the form with what was typed; the card goes', async () => {
    await startAdd('device', 'Spare')
    await press('sign-in-cancel')
    expect(pa.cancelSignIn).toHaveBeenCalledWith(NEW_ID)
    expect(pa.abandonSetup).toHaveBeenCalled()
    expect(barMode()).toBe('add')
    expect((q('accounts-add-name') as HTMLInputElement).value).toBe('Spare')
    expect(q('sign-in-way-device')!.getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(q('accounts-add-sign-in'))
    expect(all('accounts-pending-card')).toHaveLength(0)
  })

  it('"Sign in another way" after a failure does the same', async () => {
    await startAdd('browser', 'Spare')
    await answer(REFUSED)
    await press('sign-in-other-way')
    expect(barMode()).toBe('add')
    expect((q('accounts-add-name') as HTMLInputElement).value).toBe('Spare')
  })

  it('signed in: the name and colour typed are sent once, "Signed in" shows, then the account\'s own details', async () => {
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    type(q('accounts-add-name') as HTMLInputElement, 'Spare')
    await press('accounts-add-colour-rose')
    await press('sign-in-way-browser')
    await press('accounts-add-sign-in')
    await answer(SIGNED_IN)
    expect(pa.completeSetup).toHaveBeenCalledTimes(1)
    expect(pa.completeSetup.mock.calls[0][0]).toMatchObject({ accountId: NEW_ID, identity: { mode: 'new', friendlyName: 'Spare', colourKey: 'rose' } })
    expect(q('sign-in-done')).not.toBeNull()
    await act(async () => { await new Promise((r) => setTimeout(r, 1000)) })
    await flush()
    expect(barMode()).toBe('details')
    expect(q('accounts-bar-title')!.textContent).toBe('Spare')
    expect(runs()).toHaveLength(0)
  })

  it('a sign-in that finishes with the bar closed adds the account all the same, and leaves no run', async () => {
    await startAdd('browser', 'Spare')
    await press('accounts-bar-close')
    await answer(SIGNED_IN)
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(current().accounts.some((a) => a.id === NEW_ID)).toBe(true)
    expect(runs()).toHaveLength(0)
    expect(barMode()).toBeNull()
  })

  it('the bar closed while "Signed in" stands still says a throwaway mark was not saved', async () => {
    setThrowaway.mockImplementation(async () => ({ ok: false, error: 'The list could not be saved.' }))
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    await pressEl(q('accounts-add-throwaway')!)
    await press('accounts-add-sign-in')
    await answer(SIGNED_IN)
    expect(q('sign-in-done')).not.toBeNull()
    await press('accounts-bar-close')
    expect(q('accounts-notice')!.textContent).toBe('Throwaway mark not saved: The list could not be saved.')
    expect(runs()).toHaveLength(0)
  })

  it('a sign-in that ends with the bar on another card still says a throwaway mark was not saved', async () => {
    setThrowaway.mockImplementation(async () => ({ ok: false, error: 'The list could not be saved.' }))
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    await pressEl(q('accounts-add-throwaway')!)
    await press('accounts-add-sign-in')
    await pressEl(accountCard('acc-work'))
    await answer(SIGNED_IN)
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    await flush()
    expect(barMode()).toBe('details')
    expect(q('accounts-notice')!.textContent).toBe('Throwaway mark not saved: The list could not be saved.')
  })

  it('the Add form steps past the name and colour of an account still being added', async () => {
    unmountAll()
    mountPage(snap({ pendingSetups: [setup('acc-left')] }))
    const theirs = cardFor('acc-left').dataset.colour!
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    expect((q('accounts-add-name') as HTMLInputElement).value).toBe('Codex 3')
    expect(q(`accounts-add-colour-${theirs}`)!.dataset.used).toBe('true')
    expect(q(`accounts-add-colour-${theirs}`)!.getAttribute('aria-pressed')).toBe('false')
  })

  it.each([
    ['on screen, its bar on that sign-in', true, false],
    ['hidden, its bar on that sign-in', false, false],
    ['hidden, its bar on another card', false, true],
  ])('a sign-in the window shows too ends for the page as any other, the page %s: a mark not saved is said', async (_name, onScreen, elsewhere) => {
    await hostPage(true)
    setThrowaway.mockImplementation(async () => ({ ok: false, error: 'The list could not be saved.' }))
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    await pressEl(q('accounts-add-throwaway')!)
    await press('accounts-add-sign-in')
    if (elsewhere) await pressEl(accountCard('acc-work'))
    await hostPage(onScreen)
    const box = document.body.appendChild(document.createElement('div'))
    const root = createRoot(box)
    const ends: boolean[] = []
    await act(async () => { root.render(<SignInWindow providerId="codex" open={{ kind: 'again', accountId: 'acc-work' }} onClose={(signedIn) => { ends.push(signedIn) }} />) })
    const inWindow = (id: string) => document.querySelector<HTMLElement>(`[data-testid="sign-in-window"] [data-testid="${id}"]`)!
    await pressEl(inWindow('sign-in-who-same'))
    await pressEl(inWindow('sign-in-show'))
    await answer(SIGNED_IN)
    expect(ends).toEqual([false])
    act(() => { root.unmount() })
    await hostPage(true)
    // "Signed in" stands a moment in the bar before the account's details.
    await act(async () => { await new Promise((r) => setTimeout(r, 1000)) })
    await flush()
    expect(runs()).toHaveLength(0)
    expect(barMode()).toBe('details')
    expect(q('accounts-bar-title')!.textContent).toBe(elsewhere ? 'Work' : 'Codex 2')
    expect(q('accounts-notice')!.textContent).toBe('Throwaway mark not saved: The list could not be saved.')
  })

  it('one the window took up from the list, tried again and added is let go by the page: its account can be asked for at once', async () => {
    act(() => show({ pendingSetups: [setup(NEW_ID, { signingIn: true })] }))
    await hostPage(false)
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => { root.render(<SignInWindow providerId="codex" open={{ kind: 'again', accountId: 'acc-work' }} onClose={() => {}} />) })
    const inWindow = (id: string) => document.querySelector<HTMLElement>(`[data-testid="sign-in-window"] [data-testid="${id}"]`)!
    await pressEl(inWindow('sign-in-who-same'))
    await pressEl(inWindow('sign-in-show'))
    act(() => show({ pendingSetups: [setup(NEW_ID, { signingIn: false })] }))
    await flush()
    await pressEl(inWindow('sign-in-retry'))
    await answer(SIGNED_IN)
    await pressEl(inWindow('sign-in-finish'))
    act(() => { root.unmount() })
    await hostPage(true)
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(runs()).toHaveLength(0)
    act(() => useAccountsPanelStore.getState().ask({ kind: 'again', accountId: NEW_ID } as never))
    await flush()
    expect(q('sign-in-again-form')).not.toBeNull()
  })

  it('files left behind for one account, let go by the page, are not said to be the sign-in a window is open for', async () => {
    act(() => show({
      identities: [...current().identities, { id: 'id-home', friendlyName: 'Home', colourKey: 'rose' }],
      accounts: [...current().accounts, account('acc-home', 'id-home', { lastKnownAuthState: 'signed-out' })],
    }))
    act(() => useAccountsPanelStore.getState().ask({ kind: 'again', accountId: 'acc-home' } as never))
    await flush()
    await press('sign-in-who-same')
    await press('sign-in-continue')
    await press('accounts-bar-close')
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    const ends: boolean[] = []
    await act(async () => { root.render(<SignInWindow providerId="codex" open={{ kind: 'again', accountId: 'acc-work' }} onClose={(signedIn) => { ends.push(signedIn) }} />) })
    const inWindow = (id: string) => document.querySelector<HTMLElement>(`[data-testid="sign-in-window"] [data-testid="${id}"]`)!
    await pressEl(inWindow('sign-in-who-same'))
    await pressEl(inWindow('sign-in-show'))
    await answer({ ...SIGNED_IN, notCarriedOver: 3 })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(ends).toEqual([false])
    act(() => { root.unmount() })
  })

  it('a throwaway mark that cannot be written is said in the page\'s notice line', async () => {
    setThrowaway.mockImplementation(async () => ({ ok: false, error: 'The list could not be saved.' }))
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    await pressEl(q('accounts-add-throwaway')!)
    await press('accounts-add-sign-in')
    await answer(SIGNED_IN)
    await act(async () => { await new Promise((r) => setTimeout(r, 1000)) })
    await flush()
    expect(q('accounts-notice')!.textContent).toBe('Throwaway mark not saved: The list could not be saved.')
  })
})

const signedOut = () => snap({ accounts: [account('acc-work', 'id-work', { isProviderDefault: true, lastKnownAuthState: 'signed-out' })] })
// A reading that says it is signed out: its card asks for a sign-in.
const NOT_SIGNED_IN = { 'acc-work': { status: 'not-signed-in', buckets: [] } } as unknown as Parameters<typeof mountPage>[1]
// Under "All": the Availability view leaves a signed-out account out.
const openAgain = async () => {
  await press('accounts-context-all')
  await pressEl(accountCard('acc-work').querySelector('[data-testid="accounts-card-sign-in-now"]')!)
}
const choose = (who: 'same' | 'different') => press(`sign-in-who-${who}`)

describe('sign in again, in the bar', () => {
  beforeEach(() => { unmountAll(); mountPage(signedOut(), NOT_SIGNED_IN) })

  it('the card\'s "sign in" asks which account, neither chosen, with the question focused and the button off; nothing runs', async () => {
    await openAgain()
    expect(barMode()).toBe('again')
    expect(q('accounts-bar-title')!.textContent).toBe('Sign in again')
    expect(q('sign-in-again-form')).not.toBeNull()
    expect(document.activeElement).toBe(q('sign-in-who-title'))
    expect(accountCard('acc-work').dataset.selected).toBe('true')
    expect(q('sign-in-who-same')!.getAttribute('aria-checked')).toBe('false')
    expect(q('sign-in-continue')!.getAttribute('aria-disabled')).toBe('true')
    await press('sign-in-continue')
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(pa.beginSetup).not.toHaveBeenCalled()
    expect(runs()).toHaveLength(0)
  })

  it('"The same account" signs that account in, saying so; Cancel goes back to the question with what was chosen', async () => {
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    expect(pa.signInAgain).toHaveBeenCalledWith({ accountId: 'acc-work', method: 'browser', sameAccount: true })
    expect(q('accounts-bar-title')!.textContent).toBe('Sign in again')
    await press('sign-in-cancel')
    expect(q('sign-in-again-form')).not.toBeNull()
    expect(q('sign-in-who-same')!.getAttribute('aria-checked')).toBe('true')
  })

  it('"A different account" asks a name and a colour, retitles the bar, adds a new one and leaves the old alone', async () => {
    await openAgain()
    await choose('different')
    expect(q('accounts-bar-title')!.textContent).toBe('Add account')
    expect(accountCard('acc-work').dataset.selected).not.toBe('true')
    type(q('sign-in-name') as HTMLInputElement, 'Second')
    await press('sign-in-colour-rose')
    await press('sign-in-continue')
    expect(pa.signInAgain).not.toHaveBeenCalled()
    expect(pa.beginSetup).toHaveBeenCalledTimes(1)
    expect(runs()[0]).toMatchObject({ kind: 'add', choice: { name: 'Second', colourKey: 'rose', throwaway: false } })
    expect(cardFor(NEW_ID).textContent).toContain('Second')
    await answer(SIGNED_IN)
    expect(pa.completeSetup.mock.calls[0][0]).toMatchObject({ identity: { mode: 'new', friendlyName: 'Second', colourKey: 'rose' } })
  })

  it('Try again stays off while the account\'s own sign-in still runs', async () => {
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    await answer(REFUSED)
    await act(async () => { show({ accounts: [account('acc-work', 'id-work', { isProviderDefault: true, lastKnownAuthState: 'signed-out', signingIn: true })] }) })
    await flush()
    expect(q('sign-in-retry')!.getAttribute('aria-disabled')).toBe('true')
    expect(q('sign-in-why')!.textContent).toBe('Work is signing in')
    await press('sign-in-retry')
    expect(pa.signInAgain).toHaveBeenCalledTimes(1)
  })

  it('a press while its sign-in is running shows that run, not the question', async () => {
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    await press('accounts-bar-close')
    await act(async () => { useAccountsPanelStore.getState().ask({ kind: 'again', accountId: 'acc-work' }) })
    await flush()
    expect(q('sign-in-run')).not.toBeNull()
    expect(pa.signInAgain).toHaveBeenCalledTimes(1)
  })

  it('a Cancel answered late brings the question back and leaves the focus where it is', async () => {
    let stopped!: () => void
    pa.cancelSignIn.mockImplementation(() => new Promise((resolve) => { stopped = () => resolve({ ok: true }) }))
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    await press('sign-in-cancel')
    const input = document.createElement('input')
    document.body.appendChild(input)
    act(() => { input.focus() })
    await answer({ ok: false, code: 'cancelled', message: 'Cancelled.' })
    await act(async () => { stopped() })
    await flush()
    expect(q('sign-in-again-form')).not.toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it('the account gone, the bar closes', async () => {
    await openAgain()
    await act(async () => { show({ accounts: [] }) })
    await flush()
    expect(barMode()).toBeNull()
  })

  // The card and the bar never say two things: while its sign-in runs the card
  // says what the run says and offers no "sign in".
  const signInPill = () => accountCard('acc-work').querySelector('[data-testid="accounts-card-sign-in-now"]')
  const cardWait = () => accountCard('acc-work').querySelector('[data-testid="accounts-card-wait"]')

  it('while the account signs in, its card says so and offers no "sign in", with the bar open and closed', async () => {
    await openAgain()
    expect(signInPill()).not.toBeNull()
    await choose('same')
    await press('sign-in-continue')
    expect(cardWait()!.textContent).toContain('Signing in')
    expect(signInPill()).toBeNull()
    await press('accounts-bar-close')
    expect(cardWait()!.textContent).toContain('Signing in')
    expect(signInPill()).toBeNull()
  })

  it('while it is being stopped the card says so; once it has stopped the card is as before', async () => {
    let stopped!: () => void
    pa.cancelSignIn.mockImplementation(() => new Promise((resolve) => { stopped = () => resolve({ ok: true }) }))
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    await press('sign-in-cancel')
    expect(cardWait()!.textContent).toContain('Stopping')
    expect(signInPill()).toBeNull()
    await answer({ ok: false, code: 'cancelled', message: 'Cancelled.' })
    await act(async () => { stopped() })
    await flush()
    expect(cardWait()).toBeNull()
    expect(signInPill()).not.toBeNull()
  })

  it('after a failure the card is as before', async () => {
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    await answer(REFUSED)
    expect(q('sign-in-run')!.dataset.state).toBe('failed')
    expect(cardWait()).toBeNull()
    expect(signInPill()).not.toBeNull()
  })

  it('once it has ended nothing waits on the card, and a sign-in only main knows of is said too', async () => {
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    await press('accounts-bar-close')
    await answer(SIGNED_IN)
    expect(cardWait()).toBeNull()
    await act(async () => { show({ accounts: [account('acc-work', 'id-work', { isProviderDefault: true, lastKnownAuthState: 'signed-out', signingIn: true })] }) })
    await flush()
    expect(cardWait()!.textContent).toContain('Signing in')
    expect(signInPill()).toBeNull()
  })

  it('a key asked for again is said on the card, with no "sign in"', async () => {
    unmountAll()
    mountPage(snap({ accounts: [account('acc-work', 'id-work', { isProviderDefault: true, authMethod: 'apiKey', lastKnownAuthState: 'signed-out' })] }), NOT_SIGNED_IN)
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    expect(q('sign-in-run')!.dataset.state).toBe('key')
    const cell = accountCard('acc-work').querySelector('[data-testid="accounts-card-sign-in"]')!
    expect(cell.textContent).toBe('Waiting for key')
    expect(signInPill()).toBeNull()
  })
})

describe('a sign in again that ends with files left behind while the bar is elsewhere', () => {
  beforeEach(() => { unmountAll(); mountPage(signedOut(), NOT_SIGNED_IN) })

  const left = async () => {
    await answer({ ok: true, state: 'signed-in', notCarriedOver: 3 })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    await flush()
  }
  const startSame = async () => {
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
  }

  it('says so in the notice line, with the whole sentence on hover, and leaves no run', async () => {
    await startSame()
    await press('accounts-bar-close')
    await left()
    expect(q('accounts-notice')!.textContent).toBe('Work: 3 files left behind')
    expect(q('accounts-notice')!.title).toBe(notCarriedOverText(3))
    expect(runs()).toHaveLength(0)
  })

  it('on the bar it is said there, and not in the notice line too', async () => {
    await startSame()
    await left()
    expect(q('sign-in-left')!.textContent).toBe('3 files left behind')
    expect(q('accounts-notice')).toBeNull()
    expect(runs()).toHaveLength(1)
  })
})

describe('a name and colour half given in the naming step', () => {
  it('are there when the step is shown again after another card', async () => {
    unmountAll()
    mountPage(snap({ pendingSetups: [setup('acc-left', { state: 'credentials-written' })] }))
    await pressEl(cardFor('acc-left'))
    type(q('sign-in-name') as HTMLInputElement, 'Night shift')
    const other = document.querySelector<HTMLElement>('[data-testid^="sign-in-colour-"][aria-pressed="false"]:not([data-used="true"])')!
    const picked = other.dataset.testid!
    await pressEl(other)
    await pressEl(accountCard('acc-work'))
    expect(q('sign-in-name')).toBeNull()
    await pressEl(cardFor('acc-left'))
    expect((q('sign-in-name') as HTMLInputElement).value).toBe('Night shift')
    expect(q(picked)!.getAttribute('aria-pressed')).toBe('true')
    await press('sign-in-finish')
    expect(pa.completeSetup).toHaveBeenCalledTimes(1)
    expect(pa.completeSetup.mock.calls[0][0]).toMatchObject({ accountId: 'acc-left', identity: { friendlyName: 'Night shift' } })
  })
})

describe('the note that a normal window was opened', () => {
  it('belongs to the attempt that opened it: an answer after Try again says nothing', async () => {
    unmountAll()
    mountPage(snap())
    const api = (globalThis as any).window.electronAPI
    const before = api.accountWeb
    let say1: (r: unknown) => void = () => {}
    api.accountWeb = { ...(before ?? {}), openRegistrySignInLink: vi.fn(() => new Promise((r) => { say1 = r })) }
    try {
      await startAdd()
      say('https://auth.example.com/a')
      await press('sign-in-open')
      await answer({ ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' })
      await press('sign-in-retry')
      say('https://auth.example.com/b')
      await act(async () => { say1({ ok: true, via: 'system', reason: 'default browser not known' }) })
      expect(q('sign-in-open')).not.toBeNull()
      expect(q('sign-in-window-note')).toBeNull()
      // This attempt's own answer is said.
      await press('sign-in-open')
      await act(async () => { say1({ ok: true, via: 'system', reason: 'default browser not known' }) })
      expect(q('sign-in-window-note')).not.toBeNull()
      // And it ends with the attempt.
      await answer({ ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' })
      await press('sign-in-retry')
      say('https://auth.example.com/c')
      expect(q('sign-in-open')).not.toBeNull()
      expect(q('sign-in-window-note')).toBeNull()
    } finally { api.accountWeb = before }
  })
})

describe('the window turned to a sign-in it did not start', () => {
  const inWindow = (id: string) => document.querySelector<HTMLElement>(`[data-testid="sign-in-window"] [data-testid="${id}"]`)
  const openWindow = async (onClose: (signedIn: boolean) => void) => {
    const box = document.body.appendChild(document.createElement('div'))
    const root = createRoot(box)
    await act(async () => { root.render(<SignInWindow providerId="codex" open={{ kind: 'again', accountId: 'acc-work' }} onClose={onClose} />) })
    return root
  }

  it('"Sign in another way" after it failed goes back to the window\'s own form and leaves that account\'s setup', async () => {
    unmountAll()
    mountPage(snap())
    await startAdd()
    const root = await openWindow(() => {})
    await pressEl(inWindow('sign-in-who-same')!)
    await pressEl(inWindow('sign-in-show')!)
    await answer({ ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' })
    await pressEl(inWindow('sign-in-other-way')!)
    expect(inWindow('sign-in-who-same')).not.toBeNull()
    expect(pa.abandonSetup).not.toHaveBeenCalled()
    expect(runs().map((r) => r.state)).toEqual(['failed'])
    act(() => { root.unmount() })
  })

  it('an answer about the page the panel opened says nothing once the window has tried again', async () => {
    unmountAll()
    mountPage(snap())
    const api = (globalThis as any).window.electronAPI
    const before = api.accountWeb
    let opened: (r: unknown) => void = () => {}
    api.accountWeb = { ...(before ?? {}), openRegistrySignInLink: vi.fn(() => new Promise((r) => { opened = r })) }
    try {
      await startAdd()
      say('https://auth.example.com/a')
      await press('sign-in-open')
      const root = await openWindow(() => {})
      await pressEl(inWindow('sign-in-who-same')!)
      await pressEl(inWindow('sign-in-show')!)
      await answer({ ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' })
      await pressEl(inWindow('sign-in-retry')!)
      say('https://auth.example.com/b')
      await act(async () => { opened({ ok: true, via: 'system', reason: 'default browser not known' }) })
      expect(document.querySelectorAll('[data-testid="sign-in-open"]')).toHaveLength(2)
      expect(q('sign-in-window-note')).toBeNull()
      act(() => { root.unmount() })
    } finally { api.accountWeb = before }
  })

  it('let go by the page after files were left behind, it closes as signed in', async () => {
    unmountAll()
    mountPage(signedOut(), NOT_SIGNED_IN)
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    await press('accounts-bar-close')
    const ends: boolean[] = []
    const root = await openWindow((signedIn) => { ends.push(signedIn) })
    if (!inWindow('sign-in-run')) { await pressEl(inWindow('sign-in-who-same')!); await pressEl(inWindow('sign-in-show')!) }
    await answer({ ok: true, state: 'signed-in', notCarriedOver: 3 })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    await flush()
    expect(ends).toEqual([true])
    act(() => { root.unmount() })
  })
})

describe('the colours a naming step shows as taken', () => {
  // A Claude Code profile the accounts list does not hold: only the page has its
  // colour, and every naming step on the page dims it as the Add form does.
  const PROFILE = { id: 'prof-a', name: 'Personal', accountEmail: 'alex@example.co', colourKey: 'plum' }
  const mount = (s = signedOut()) => { unmountAll(); mountPage(s, NOT_SIGNED_IN, [PROFILE] as never) }
  const dimmed = (testId: string) => q(testId)!.dataset.used

  it('the Add form and "A different account" dim the colour of a profile', async () => {
    mount()
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    expect(dimmed('accounts-add-colour-plum')).toBe('true')
    await openAgain()
    await choose('different')
    expect(dimmed('sign-in-colour-plum')).toBe('true')
  })

  it('the step that names a setup left unfinished dims it too', async () => {
    mount(snap({ pendingSetups: [setup('acc-left', { state: 'credentials-written' })] }))
    await resume('acc-left')
    expect(q('sign-in-named')).not.toBeNull()
    expect(dimmed('sign-in-colour-plum')).toBe('true')
  })
})

describe('the rule of at most four words, in the bar\'s forms', () => {
  // Allowed beside it: the question, by name (with the failure sentences, which are data).
  const reads = () => sentencesIn(q('accounts-bar')!, ['Work', 'Codex 2', 'Codex 3', 'Which account are you signing in to?'])

  it('sign in again, before and after each answer', async () => {
    unmountAll()
    mountPage(signedOut(), NOT_SIGNED_IN)
    await openAgain()
    expect(reads()).toEqual([])
    await choose('same')
    expect(reads()).toEqual([])
    await choose('different')
    expect(reads()).toEqual([])
  })

  it('the step that names an account, also when another person signed in', async () => {
    unmountAll()
    mountPage(snap({ pendingSetups: [setup('acc-left', { state: 'credentials-written' })] }))
    await resume('acc-left')
    expect(q('sign-in-named')).not.toBeNull()
    expect(reads()).toEqual([])
    unmountAll()
    mountPage(signedOut(), NOT_SIGNED_IN)
    pa.signInAgain.mockImplementation(async () => {
      show({ pendingSetups: [setup('acc-sep', { state: 'credentials-written' })] })
      return { ok: true, state: 'signed-in', separateAccountId: 'acc-sep' }
    })
    await openAgain()
    await choose('same')
    await press('sign-in-continue')
    expect(q('sign-in-another')).not.toBeNull()
    expect(reads()).toEqual([])
  })
})

// Settings' Resume leads here: the page opens the setup named, read once.
const resume = async (accountId: string) => {
  await act(async () => { useAccountsPanelStore.getState().ask({ kind: 'open', accountId }) })
  await flush()
}
const unanswered = (s: ReturnType<typeof snap>) => ({ ...s, providers: s.providers.map((p) => (p.providerId === 'codex' ? { ...p, preference: 'undecided' as const } : p)) })
const answeredOnSwitch = (order: string[]) => {
  pa.setEnabled.mockImplementation(async () => {
    order.push('yes')
    show({ providers: current().providers.map((p) => (p.providerId === 'codex' ? { ...p, preference: 'on' as const } : p)) })
    return { ok: true }
  })
}

describe('a setup left unfinished, opened from Settings', () => {
  const left = (over: Parameters<typeof setup>[1] = {}) => snap({ pendingSetups: [setup('acc-left', over)] })
  const from = (s: ReturnType<typeof snap>) => { unmountAll(); mountPage(s) }

  it('that had signed in asks for a name and a colour, with no sign-in; Discard removes it', async () => {
    from(left({ state: 'credentials-written' }))
    await resume('acc-left')
    expect(q('sign-in-named')).not.toBeNull()
    expect(pa.signIn).not.toHaveBeenCalled()
    await press('sign-in-discard')
    expect(pa.abandonSetup).toHaveBeenCalledWith('acc-left')
    expect(barMode()).toBeNull()
  })

  it('that had signed in is added under the colour chosen there', async () => {
    from(left({ state: 'credentials-written' }))
    await resume('acc-left')
    await press('sign-in-colour-plum')
    await press('sign-in-finish')
    expect(pa.completeSetup.mock.calls[0][0]).toMatchObject({ accountId: 'acc-left', identity: { mode: 'new', colourKey: 'plum' } })
  })

  it('that had not signed in offers its way again, and tries it on a press', async () => {
    from(left({ method: 'device' }))
    await resume('acc-left')
    expect(q('sign-in-run')!.dataset.state).toBe('failed')
    expect(pa.signIn).not.toHaveBeenCalled()
    await press('sign-in-retry')
    expect(pa.signIn).toHaveBeenCalledWith({ accountId: 'acc-left', method: 'device' })
    expect(pa.beginSetup).not.toHaveBeenCalled()
  })

  it('that is gone opens no sign-in, and the request is read once', async () => {
    await resume('acc-gone')
    expect(q('sign-in-run')).toBeNull()
    expect(q('sign-in-again-form')).toBeNull()
    expect(runs()).toHaveLength(0)
    expect(useAccountsPanelStore.getState().request).toBeNull()
  })

  it('while the provider is not answered, the yes is recorded before the sign-in runs', async () => {
    from(unanswered(left()))
    const order: string[] = []
    answeredOnSwitch(order)
    pa.signIn.mockImplementation(async () => { order.push('signIn'); return SIGNED_IN })
    await resume('acc-left')
    await press('sign-in-retry')
    expect(order).toEqual(['yes', 'signIn'])
    expect(pa.setEnabled).toHaveBeenCalledWith('codex', true)
  })

  it('with a key, the yes is recorded first, then the handle, then the sign-in', async () => {
    from(unanswered(left({ method: 'apiKey' })))
    const order: string[] = []
    answeredOnSwitch(order)
    pa.issueSecretHandle.mockImplementation(async () => { order.push('handle'); return { ok: true, handle: 'h-1' } })
    pa.signIn.mockImplementation(async () => { order.push('signIn'); return SIGNED_IN })
    await resume('acc-left')
    await press('sign-in-retry')
    expect(q('sign-in-key')).not.toBeNull()
    type(q('sign-in-key') as HTMLInputElement, 'typed-only-for-this-test-06')
    await press('sign-in-key-continue')
    expect(order).toEqual(['yes', 'handle', 'signIn'])
  })

  it('a key is handed over only after the yes, and a yes that could not be saved stops there', async () => {
    from(unanswered(left({ method: 'apiKey' })))
    pa.setEnabled.mockImplementation(async () => ({ ok: false, code: 'persist-failed', message: 'The change could not be saved.' }))
    await resume('acc-left')
    await press('sign-in-retry')
    expect(q('sign-in-key')).not.toBeNull()
    type(q('sign-in-key') as HTMLInputElement, 'typed-only-for-this-test-03')
    await press('sign-in-key-continue')
    expect(pa.issueSecretHandle).not.toHaveBeenCalled()
    expect(pa.sendSecret).not.toHaveBeenCalled()
    expect(pa.signIn).not.toHaveBeenCalled()
    expect(document.querySelector('[data-testid="accounts-bar"]')!.textContent).toContain('The change could not be saved.')
  })
})
