// @vitest-environment jsdom
// 2.1.3-beta.44: the Setup token row, its two windows and the Machines ticks (the approved "Setup token" mockup v1). Main makes
// and keeps the token: nothing here is ever given one.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { SetupTokensState } from '../../../src/shared/setup-token'
import { SetupTokenRow, useSetupToken } from '../../../src/renderer/components/accounts/bar/SetupTokenRow'
import { MachinesRow } from '../../../src/renderer/components/accounts/bar/MachinesRow'
import { accountMachines, type AccountMachinesData } from '../../../src/renderer/components/accounts/machineRows'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const A = 'a'.repeat(32)
const B = 'b'.repeat(32)
const UNTIL = new Date(2027, 11, 25, 12).getTime()
let state: SetupTokensState
let bridge: Record<string, ReturnType<typeof vi.fn>>
let container: HTMLDivElement
let root: Root

beforeEach(() => {
  state = { making: null, keyStore: 'own', accounts: {}, supported: ['p1'] }
  bridge = {
    state: vi.fn(async () => structuredClone(state)),
    make: vi.fn(async () => { state.accounts.p1 = { made: 1, until: UNTIL, check: 'ok', machines: [], stands: 'ok' }; return { ok: true, check: 'ok', start: 'made-up-start-' } }),
    cancel: vi.fn(async () => true),
    remove: vi.fn(async () => { delete state.accounts.p1; return true }),
    tick: vi.fn(async () => true),
    copy: vi.fn(async () => true),
    copyClose: vi.fn(async () => true),
  }
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { accounts: { setupToken: bridge } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => { act(() => root.unmount()); container.remove() })

function Row({ account = 'p1', machines = [] as string[] }) {
  const token = useSetupToken(account)
  return token ? <SetupTokenRow token={token} name="work" email="work@example.com" machines={machines} /> : null
}
const show = async (el: React.ReactElement) => { await act(async () => { root.render(el) }) }
const q = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const press = async (id: string) => { await act(async () => { q(id)!.click() }) }

describe('the Setup token row', () => {
  it('is not there for an account whose program makes none', async () => {
    await show(<Row account="other" />)
    expect(q('accounts-setup-token')).toBeNull()
  })

  it('with none yet: what it is for, and Make', async () => {
    await show(<Row />)
    expect(q('setup-token-what')!.textContent).toBe('Signs in other machines from here')
    expect(q('setup-token-make')!.getAttribute('title')).toContain('for a year')
  })

  it('on a computer with no key store: it says so and offers no Make', async () => {
    state.keyStore = 'none'
    await show(<Row />)
    expect(q('setup-token-what')!.textContent).toBe('No key store on this computer')
    expect(q('setup-token-make')).toBeNull()
  })

  it('on an account that cannot make one here: the reason, and no Make', async () => {
    state.cannotMake = { p1: 'On a Mac, only your normal Claude sign-in can be used.' }
    await show(<Row />)
    expect(q('setup-token-what')!.textContent).toBe('On a Mac, only your normal Claude sign-in can be used.')
    expect(q('setup-token-make')).toBeNull()
  })

  it('while waiting it says which account to approve as, over the travelling light, and Cancel asks main to stop', async () => {
    bridge.make.mockImplementation(() => new Promise(() => {}))
    await show(<Row />)
    await press('setup-token-make')
    expect(q('setup-token-waiting')!.textContent).toBe('Approve in your browser as work@example.com')
    const wait = q('setup-token-wait')!
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(wait.querySelector('.wt-light')).not.toBeNull()
    // The row's own words say it (Approve in your browser): the part draws the line alone.
    expect(wait.querySelector('output')).toBeNull()
    await press('setup-token-cancel')
    expect(bridge.cancel).toHaveBeenCalledWith('p1')
  })

  it('a new token: shown once by its start, Copy asks main, and the window\'s close drops main\'s copy', async () => {
    await show(<Row />)
    await press('setup-token-make')
    expect(q('token-window-token')!.textContent).toBe(`made-up-start-${'•'.repeat(10)}`)
    expect(q('token-window')!.textContent).toContain('Shown only now. Machines you tick get it, so copy it for elsewhere.')
    expect(bridge.copy).not.toHaveBeenCalled()
    await press('token-window-copy')
    expect(bridge.copy).toHaveBeenCalledWith('p1')
    expect(q('token-window-copy')!.textContent).toBe('Copied')
    await press('token-window-done')
    expect(q('token-window')).toBeNull()
    expect(bridge.copyClose).toHaveBeenCalledWith('p1')
    expect(q('setup-token-valid')!.textContent).toBe('Valid until 25 Dec 2027')
    expect(q('setup-token-kept')!.textContent).toBe('Kept encrypted on this computer, never saved on a machine.')
  })

  it('a refusal says why in a few words, and another account is said as that', async () => {
    bridge.make.mockImplementation(async () => ({ ok: false, reason: 'other-account' }))
    await show(<Row />)
    await press('setup-token-make')
    expect(q('setup-token-refused')!.textContent).toBe('Other account')
    expect(q('token-window')).toBeNull()
  })

  it('Delete asks first, names the machines, and says the token itself stays valid', async () => {
    state.accounts.p1 = { made: 1, until: UNTIL, check: 'unchecked', machines: [A, B], stands: 'ok' }
    await show(<Row machines={['mac-studio', 'build-box']} />)
    expect(q('setup-token-unchecked')!.textContent).toBe('Not checked')
    await press('setup-token-delete')
    expect(q('delete-window')!.textContent).toContain('It no longer signs in mac-studio and build-box.')
    expect(q('delete-window')!.textContent).toContain('The token itself stays valid until 25 Dec 2027.')
    expect(bridge.remove).not.toHaveBeenCalled()
    await press('delete-window-delete')
    expect(bridge.remove).toHaveBeenCalledWith('p1')
  })

  it.each([
    ['ended', 'Ended on 25 Dec 2027'],
    ['other-account', 'Made for another account'],
    ['unreadable', 'Could not be read on this computer'],
  ] as const)('a token no start takes (%s): the row says so, never that it is valid, and offers Replace and Delete', async (stands, words) => {
    state.accounts.p1 = { made: 1, until: UNTIL, check: 'unchecked', machines: [A], stands }
    await show(<Row machines={['mac-studio']} />)
    expect(q('setup-token-valid')!.textContent).toBe(words)
    expect(q('accounts-setup-token')!.textContent).not.toContain('Valid until')
    expect(q('setup-token-unchecked')).toBeNull()
    expect(q('setup-token-replace')).not.toBeNull()
    expect(q('setup-token-delete')).not.toBeNull()
  })
})

describe('the Machines list of an account with a token', () => {
  const data = { machines: [{ did: A, label: 'mac-studio' }, { did: B, label: 'build-box' }], reads: {}, signingIn: [] } as unknown as AccountMachinesData
  const machines = (ticked?: Set<string>, stands: 'ok' | 'ended' = 'ok') => accountMachines({ providerId: 'claude', accountId: 'p1', sessions: [], here: { signedIn: true, words: 'Signed in' }, data, ...(ticked ? { token: { machines: [...ticked], stands } } : {}) })

  it('holds every machine, and counts the ticked ones as signed in', () => {
    expect(machines().rows).toHaveLength(1)
    const r = machines(new Set([B]))
    expect(r.rows.map((x) => [x.name, x.end])).toEqual([['This computer', 'Signed in'], ['mac-studio', 'Not read'], ['build-box', 'Uses the token']])
    expect(r.count).toBe(2)
  })

  it('a token no start takes: its machines are not counted as signed in and say nothing of the token, their ticks stay', () => {
    const r = machines(new Set([B]), 'ended')
    expect(r.rows.map((x) => [x.name, x.end, x.signedIn])).toEqual([['This computer', 'Signed in', true], ['mac-studio', 'Not read', false], ['build-box', 'Not read', false]])
    expect(r.count).toBe(1)
  })

  it('opens on the first tick when a new token\'s window closes, and a press on a name ticks it', async () => {
    const toggle = vi.fn()
    const row = (opened: number) => <MachinesRow accountKey="k" machines={machines(new Set([B]))} onSignIn={() => {}} onAdopt={() => {}} ticks={{ on: new Set([B]), toggle, opened }} />
    await show(row(0))
    expect(q('accounts-machines-list')).toBeNull()
    await show(row(1))
    expect(q('accounts-machines-hint')!.textContent).toBe('Tick the machines the token signs in')
    // As drawn: the names stand in one column with This computer, and each tick hangs to the left of it by its own width and gap.
    for (const pick of Array.from(document.body.querySelectorAll('[data-testid="accounts-machine-pick"]'))) {
      expect(pick.className).toContain('-ml-[21px]')
      expect(pick.className).toContain('gap-2')
      expect(pick.querySelector('input')!.className).toContain('w-[13px]')
    }
    const ticks = Array.from(document.body.querySelectorAll<HTMLInputElement>('[data-testid="accounts-machine-tick"]'))
    expect(ticks.map((t) => [t.getAttribute('aria-label'), t.checked])).toEqual([['Use the setup token on mac-studio', false], ['Use the setup token on build-box', true]])
    expect(document.activeElement).toBe(ticks[0])
    await act(async () => { (ticks[0].parentElement!.querySelector('[data-testid="accounts-machine-name"]') as HTMLElement).click() })
    expect(toggle).toHaveBeenCalledWith(A, true)
  })
})
