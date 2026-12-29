// @vitest-environment jsdom
/**
 * The card of an account being added, on the Accounts page (2.2.0): drawn from
 * the list's pending setups, so it is there after the panel is closed and
 * after a restart; nothing an account has is offered on it, and nothing that
 * picks an account sees it.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import {
  NEW_ID, account, all, barMode, mountPage, pa, press, pressEl, q, setup, show, snap, startAdd, type, unmountAll,
} from './sign-in-page-harness'
import { ledgerItems, leftoversLine } from '../../../src/renderer/components/accounts/ledger'
import { pendingAccounts } from '../../../src/renderer/components/accounts/pending'
import { selectProviderAccounts, sentinelCodexAccountChoices, useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { sessionAccountOptions } from '../../../src/renderer/utils/launchAccount'
import type { AccountsPageData } from '../../../src/renderer/components/accounts/model'

afterEach(() => unmountAll())

const cards = () => all('accounts-pending-card')
const keys = () => cards().map((c) => c.dataset.accountKey)
const card = (id: string) => document.querySelector<HTMLElement>(`[data-testid="accounts-pending-card"][data-account-key="codex:${id}"]`)!

const THREE = [
  setup('acc-a', { createdAt: 1 }),
  setup('acc-b', { createdAt: 2, state: 'credentials-written' }),
  setup('acc-c', { createdAt: 3, signingIn: true }),
]
const NOT_CARDS = [
  setup('acc-external', { external: true }),
  setup('acc-again', { replacesAccountId: 'acc-work' }),
  setup('acc-discarding', { state: 'discarding' }),
  setup('acc-discard-run', { discardRunning: true }),
]

describe('the card of an account being added', () => {
  beforeEach(() => mountPage(snap({ pendingSetups: [...THREE, ...NOT_CARDS] })))

  it('one card for each new account\'s setup, from the list alone; none for this computer\'s sign-in, a replacement or one being discarded', () => {
    expect(keys()).toEqual(['codex:acc-a', 'codex:acc-b', 'codex:acc-c'])
    expect(cards().map((c) => c.dataset.state)).toEqual(['sign-in', 'finish', 'signing-in'])
    expect(card('acc-a').querySelector('[data-testid="accounts-pending-sign-in"]')!.textContent).toBe('sign in')
    expect(card('acc-b').querySelector('[data-testid="accounts-pending-finish"]')!.textContent).toBe('Finish')
    expect(card('acc-c').textContent).toContain('Signing in')
  })

  it('a card waiting on a sign-in draws the waiting part, which says the word', () => {
    const line = card('acc-c').querySelector('[data-testid="accounts-card-wait"]')!
    expect(line.getAttribute('data-wait-form')).toBe('edge')
    expect(card('acc-a').querySelector('[data-testid="accounts-card-wait"]')).toBeNull()
  })

  it('the word of a waiting card is the size of the row\'s other words', () => {
    const wrap = card('acc-c').querySelector('[data-testid="accounts-card-wait"]')!.parentElement!
    expect(wrap.className).toContain('text-[11px]')
    expect(wrap.className).toContain('leading-4')
    // Air between the word and the line under it, so it does not read as a link.
    expect(wrap.className).toContain('pb-0.5')
  })

  it('it has no menu, details or usage, and nothing that picks an account sees it', async () => {
    const c = card('acc-b')
    expect(c.querySelector('[data-testid*="menu"]')).toBeNull()
    expect(c.querySelector('[data-testid*="refresh"]')).toBeNull()
    expect(c.textContent).toContain('No session')
    for (const row of all('accounts-row')) expect(['codex:acc-a', 'codex:acc-b', 'codex:acc-c']).not.toContain(row.dataset.accountKey)
    // What picks an account, run for real: the launch picker, Sentinel's choice,
    // the list every other surface reads and the page's lines. (The reviewer is
    // main's choice among accounts.)
    const snapshot = useProviderAccountsStore.getState().snapshot!
    const pending = ['acc-a', 'acc-b', 'acc-c']
    expect(sessionAccountOptions(snapshot, 'codex').map((o) => o.id)).toEqual(['acc-work'])
    expect(sentinelCodexAccountChoices(snapshot).map((a) => a.id).filter((id) => pending.includes(id))).toEqual([])
    expect(selectProviderAccounts(snapshot, 'codex').map((a) => a.id)).toEqual(['acc-work'])
    const data = { platform: 'win32', now: 0, reading: false, settled: true, profiles: { on: false, list: [], auth: {}, usage: {}, lastOkAt: {}, web: {}, cliAuthMethod: {} }, registry: { on: true, usage: {}, web: {} }, accounts: snapshot, running: {} } as unknown as AccountsPageData
    expect(ledgerItems(data).map((i) => i.key)).toEqual(['codex:acc-work'])
    await pressEl(c)
    expect(barMode()).toBe('sign-in')
    expect(q('accounts-bar-title')!.textContent).toBe('Add account')
    expect(q('sign-in-named')).not.toBeNull()
  })

  it('the headings and the page count the cards; the leftovers line counts only what has no card', () => {
    expect(q('page-strip-context')?.textContent ?? document.body.textContent).toContain('4 accounts')
    // Work and the three: all of them stand in Available.
    expect(q('accounts-band-heading-free')!.textContent).toContain('4')
    const snapshot = useProviderAccountsStore.getState().snapshot!
    // Not the replacement: Settings lists it with its account.
    expect(leftoversLine(snapshot)).toBe('3 unfinished setups.')
  })

  it('a card with no name of its own is offered the next default name and a colour of its own', () => {
    const names = cards().map((c) => c.querySelector('[data-testid="accounts-pending-name"]')!.textContent)
    expect(new Set(names).size).toBe(3)
    const colours = pendingAccounts(useProviderAccountsStore.getState().snapshot, []).map((p) => p.colourKey)
    expect(new Set([...colours, 'slate-blue']).size).toBe(4)
  })
})

describe('two accounts being added, neither finished', () => {
  const two = (state: 'pending' | 'credentials-written') => snap({ pendingSetups: [setup('acc-1', { state, createdAt: 1 }), setup('acc-2', { state, createdAt: 2 })] })
  const nameOn = (id: string) => card(id).querySelector('[data-testid="accounts-pending-name"]')!.textContent

  it.each([['acc-1', 'Codex 2'], ['acc-2', 'Codex 3']])('%s: the panel says the name and sends the name and colour its card has', async (id, name) => {
    mountPage(two('credentials-written'))
    const colourKey = card(id).dataset.colour
    await pressEl(card(id))
    expect([nameOn(id), q('sign-in-head-name')!.textContent, (q('sign-in-name') as HTMLInputElement).value]).toEqual([name, name, name])
    await press('sign-in-finish')
    expect(pa.completeSetup).toHaveBeenCalledExactlyOnceWith({ accountId: id, identity: expect.objectContaining({ friendlyName: name, colourKey }) })
  })

  it('and when the other one goes while the panel is open: name, colour and card stay one', async () => {
    mountPage(two('credentials-written'))
    await pressEl(card('acc-2'))
    const shown = () => ({ card: [nameOn('acc-2'), card('acc-2').dataset.colour], panel: [q('sign-in-head-name')!.textContent, document.querySelector<HTMLElement>('[data-testid^="sign-in-colour-"][aria-pressed="true"]')!.dataset.testid!.replace('sign-in-colour-', '')] })
    expect(shown().panel).toEqual(shown().card)
    act(() => show({ pendingSetups: [setup('acc-2', { state: 'credentials-written', createdAt: 2 })] }))
    expect(shown().card[0]).toBe('Codex 2')
    expect(shown().panel).toEqual(shown().card)
    // What is typed is the user's: it stays.
    type(q('sign-in-name') as HTMLInputElement, 'Mine')
    act(() => show({ pendingSetups: [setup('acc-0', { createdAt: 1 }), setup('acc-2', { state: 'credentials-written', createdAt: 2 })] }))
    expect(nameOn('acc-2')).toBe('Codex 3')
    expect((q('sign-in-name') as HTMLInputElement).value).toBe('Mine')
  })

  it('the name stays while its setup is being discarded', async () => {
    mountPage(two('credentials-written'))
    await pressEl(card('acc-1'))
    pa.abandonSetup.mockImplementation(() => {
      act(() => show({ pendingSetups: [setup('acc-1', { state: 'discarding', createdAt: 1 }), setup('acc-2', { state: 'credentials-written', createdAt: 2 })] }))
      return new Promise(() => {})
    })
    await press('sign-in-discard')
    expect(card('acc-1')).toBeNull()
    expect(q('sign-in-head-name')!.textContent).toBe('Codex 2')
  })

  it('a name cleared after a refused add is not sent again: the default name is', async () => {
    mountPage(snap({ pendingSetups: [setup('acc-1', { state: 'credentials-written' })] }))
    await pressEl(card('acc-1'))
    pa.completeSetup.mockImplementation(async () => ({ ok: false, code: 'failed', message: 'No.' }))
    for (const name of ['Night', '']) { type(q('sign-in-name') as HTMLInputElement, name); await press('sign-in-finish') }
    expect(pa.completeSetup.mock.calls.map(([r]) => (r as { identity: { friendlyName: string } }).identity.friendlyName)).toEqual(['Night', 'Codex 2'])
  })

  it('its own colour is not marked as used by another', async () => {
    mountPage(two('credentials-written'))
    await pressEl(card('acc-1'))
    expect(q(`sign-in-colour-${card('acc-1').dataset.colour}`)!.dataset.used).toBe('false')
    expect(q(`sign-in-colour-${card('acc-2').dataset.colour}`)!.dataset.used).toBe('true')
  })

  it('and before they are signed in', async () => {
    mountPage(two('pending'))
    await pressEl(card('acc-1'))
    expect([nameOn('acc-1'), q('sign-in-head-name')!.textContent]).toEqual(['Codex 2', 'Codex 2'])
  })
})

describe('what a new account is offered', () => {
  // The Add form and every other naming step offer it the same way: an account
  // counts, and holds its colour, whether or not it has a name of its own.
  it('steps past the colour, and counts the number, of an account with no name of its own', () => {
    const [offered] = pendingAccounts(snap({
      identities: [{ id: 'id-work', friendlyName: 'Work', colourKey: 'slate-blue' }, { id: 'id-x', colourKey: 'pink' }],
      accounts: [account('acc-work', 'id-work'), account('acc-x', 'id-x')],
      pendingSetups: [setup('acc-a')],
    }), [])
    expect(offered.colourKey).toBe('indigo')
    expect(offered.name).toBe('Codex 3')
  })
})

describe('the first account ever', () => {
  it('has its card: the page does not say there are none', () => {
    mountPage(snap({ accounts: [], identities: [], pendingSetups: [setup('acc-a')] }))
    expect(keys()).toEqual(['codex:acc-a'])
    expect(q('accounts-empty')).toBeNull()
  })

  it('is drawn as soon as its sign-in starts', async () => {
    mountPage(snap({ accounts: [], identities: [] }))
    expect(q('accounts-empty')).not.toBeNull()
    await startAdd('browser', 'Spare')
    expect(card(NEW_ID).textContent).toContain('Spare')
    expect(q('accounts-empty')).toBeNull()
  })
})

describe('a card follows its setup', () => {
  it('goes when the account is added, and its account card takes its place', async () => {
    mountPage(snap({ pendingSetups: [setup('acc-a', { state: 'credentials-written' })] }))
    const list = useProviderAccountsStore.getState().snapshot!
    await act(async () => {
      show({ pendingSetups: [], identities: [...list.identities, { id: 'id-a', friendlyName: 'Codex 2', colourKey: 'rose' }], accounts: [...list.accounts, account('acc-a', 'id-a')] })
    })
    expect(cards()).toHaveLength(0)
    expect(document.querySelector('[data-testid="accounts-row"][data-account-key="codex:acc-a"]')).not.toBeNull()
  })
})
