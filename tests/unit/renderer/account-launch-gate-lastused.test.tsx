// @vitest-environment jsdom
// AccountLaunchGate shortcut row. On a NEW session it is the "Most recent"
// line (the global last-used account); it is a one-click shortcut that bypasses
// the account dropdown, so it must apply the SAME active-only gate the dropdown
// does. Adversarial review found it offered (and launched) a PARKED account.
// On a RESUME (O9) it names the session's OWN account instead, never the
// global one: in a multi-session resume the global value names whichever
// session was answered just before.
//
// 2.1.3-beta.38: the dropdown is the account control and its Account menu
// (the Switch account v3 rows on the one menu part). The shortcut row shows
// only while its account is not the selection; while it is, the control
// carries the shortcut's mark (it replaces the row's "selected" and the
// option's "(this session)"). A resume whose own account cannot be used
// shows its state alone: Account removed, Account inactive, No saved account.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const gateState: any = { queue: [], restored: [], resolveChoice: vi.fn(), cancelChoice: vi.fn(), notNow: vi.fn() }
const profilesState: any = { profiles: [] }
const settingsState: any = { settings: { accountAliases: {}, accountColourOverrides: {}, lastUsedAccountId: undefined } }

vi.mock('../../../src/renderer/stores/accountGateStore', () => ({ useAccountGateStore: (sel: any) => sel(gateState) }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: (sel: any) => sel(profilesState) }))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({ useSettingsStore: (sel: any) => sel(settingsState) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: AccountLaunchGate } = await import('../../../src/renderer/components/AccountLaunchGate')

function profile(over: Partial<any> = {}): any {
  return { id: 'p1', name: 'Acct', accountEmail: 'a@b.co', isPrimary: false, active: true, ...over }
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  gateState.resolveChoice = vi.fn()
  gateState.cancelChoice = vi.fn()
  gateState.notNow = vi.fn()
  gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, resolve: () => {} }]
  gateState.restored = []
  profilesState.profiles = []
  settingsState.settings = { accountAliases: {}, accountColourOverrides: {}, lastUsedAccountId: undefined }
})
afterEach(() => { act(() => root.unmount()); container.remove() })
const render = () => act(() => root.render(<AccountLaunchGate />))
const q = (sel: string) => container.querySelector(sel) as HTMLElement | null
/** The account control, the account it has selected, and the mark it carries. */
const control = () => q('[data-testid="account-launch-select"]')!
const selectedId = () => control().getAttribute('data-account')
const controlMark = () => q('[data-testid="account-launch-select-mark"]')?.textContent ?? null
/** An account's row in the Account menu (opened from the control; the menu
 *  draws on the page, outside the dialog's own box). */
const menuRow = (id: string) => document.body.querySelector(`[data-testid="account-launch-row-${id}"]`) as HTMLElement | null
const openMenu = () => act(() => control().click())
const choose = (id: string) => { openMenu(); act(() => menuRow(id)!.click()) }

describe('AccountLaunchGate — suppressed while a boot gate owns the screen', () => {
  it('renders the picker when no boot gate is up', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true })]
    act(() => root.render(<AccountLaunchGate suppressed={false} />))
    expect(container.textContent, 'the queued request paints normally').toContain('Start session')
  })

  it('paints NOTHING while a boot gate is up, even with a request queued', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true })]
    act(() => root.render(<AccountLaunchGate suppressed />))
    expect(container.textContent, 'a picker must not paint over the Multi Spawn startup page').toBe('')
  })

  it('does not consume or answer the queued request while suppressed', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true })]
    const resolve = vi.fn()
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, resolve }]
    act(() => root.render(<AccountLaunchGate suppressed />))
    // The awaiting spawn has no timeout anywhere in this path, so suppression
    // must PARK it, never answer it on the user's behalf.
    expect(resolve, 'the spawn must keep waiting, not be launched blind').not.toHaveBeenCalled()
    expect(gateState.resolveChoice).not.toHaveBeenCalled()
    expect(gateState.queue.length, 'the queue survives suppression intact').toBe(1)
  })

  it('surfaces the same unanswered request once the gate chain clears', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true })]
    act(() => root.render(<AccountLaunchGate suppressed />))
    expect(container.textContent).toBe('')
    act(() => root.render(<AccountLaunchGate suppressed={false} />))
    expect(container.textContent, 'the picker returns for the SAME session').toContain('web')
  })

  it('defaults to not suppressed, so an ordinary launch is unaffected', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true })]
    act(() => root.render(<AccountLaunchGate />))
    expect(container.textContent).toContain('Start session')
  })
})

describe('AccountLaunchGate: Most recent line (new session)', () => {
  it('shows the Most recent line for an ACTIVE last-used account', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'p-active', accountEmail: 'used@b.co' })]
    settingsState.settings.lastUsedAccountId = 'p-active'
    render()
    expect(q('[data-testid="account-launch-lastused"]')).not.toBeNull()
    expect(container.textContent).toContain('Most recent')
  })

  it('O9 (e): a new session tags the global row "Most recent" (data-kind recent), never "Last used", and keeps the "Start session" title', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'p-active', name: 'Used acct', accountEmail: 'used@b.co' })]
    settingsState.settings.lastUsedAccountId = 'p-active'
    render()
    const row = q('[data-testid="account-launch-lastused"]')!
    expect(row.textContent).toContain('Used acct')
    expect(row.textContent).toContain('Most recent')
    expect(row.getAttribute('data-kind')).toBe('recent')
    expect(container.textContent).not.toContain('Last used')
    expect(container.textContent).not.toContain("This session's account")
    expect(container.textContent).toContain('Start session')
    // No option is marked as the session's own on a new session.
    expect(container.textContent).not.toContain('(this session)')
  })

  it('does NOT show the Last used line when the last-used account has been PARKED (inactive)', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'p-parked', accountEmail: 'parked@b.co', active: false })]
    settingsState.settings.lastUsedAccountId = 'p-parked'
    render()
    // The parked account must not be offered as a one-click launch shortcut.
    expect(q('[data-testid="account-launch-lastused"]')).toBeNull()
    expect(q('[data-testid="account-launch-lastused-use"]')).toBeNull()
  })

  it('does not show a parked last-used account even when it is the session’s own pinned account (main refuses it)', () => {
    // A session on a switched-off account is refused in main, so the picker
    // offers it nowhere: not in the list and not in the Last used line.
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'p-pinned', accountEmail: 'pinned@b.co', active: false })]
    settingsState.settings.lastUsedAccountId = 'p-pinned'
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: 'p-pinned', resolve: () => {} }]
    render()
    expect(q('[data-testid="account-launch-lastused"]')).toBeNull()
    openMenu()
    expect(menuRow('primary'), 'the menu is open').not.toBeNull()
    expect(menuRow('p-pinned')).toBeNull()
    expect(selectedId()).toBe('primary')
  })

  it('does not show the line when there is no last-used account, or it was deleted', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true })]
    settingsState.settings.lastUsedAccountId = undefined
    render()
    expect(q('[data-testid="account-launch-lastused"]')).toBeNull()
    act(() => root.unmount()); root = createRoot(container)
    settingsState.settings.lastUsedAccountId = 'gone'
    render()
    expect(q('[data-testid="account-launch-lastused"]')).toBeNull()
  })

  it('#446: a session pinned to a DELETED account pre-selects a real account, not blank', () => {
    // The 'ask' resume path routes an already-pinned profileId through this
    // gate; if that account was deleted, the pre-select must fall through to
    // primary rather than pointing at an account with no row (a blank picker
    // that then launches a dead id).
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'p-other', accountEmail: 'o@b.co' })]
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: 'deleted-acct', resolve: () => {} }]
    render()
    expect(q('[data-testid="account-launch-select"]')).not.toBeNull()
    expect(selectedId()).toBe('primary') // fell through to primary, not '' or the dead id
    expect(control().textContent).toContain('Acct') // the control draws the account's row, never blank
    // Launch resolves a REAL account.
    const launchBtn = Array.from(container.querySelectorAll('button')).find((b) => /launch|start/i.test(b.textContent || '')) as HTMLButtonElement
    act(() => launchBtn.click())
    expect(gateState.resolveChoice).toHaveBeenCalledWith('primary')
  })

  it('#446, #820: the secondary button reads "Not now" on a RESTORED session, "Cancel" otherwise', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'p2', accountEmail: 'p2@b.co' })]
    // Fresh session (not restored): Cancel/discard wording.
    render()
    expect(q('[data-testid="account-launch-cancel"]')!.textContent).toContain('Cancel')
    act(() => root.unmount()); root = createRoot(container)
    // Restored session (2.1.3-beta.42, #820): Not now, which starts nothing,
    // and the one button that starts it, Launch. No third wording, no Cancel.
    gateState.restored = ['s1']
    render()
    expect(q('[data-testid="account-launch-cancel"]')).toBeNull()
    expect(q('[data-testid="account-launch-not-now"]')!.textContent).toBe('Not now')
    expect(q('[data-testid="account-launch-not-now"]')!.getAttribute('title')).toBe('Keep the tab without starting it. It asks again when you start it.')
    expect(container.textContent).not.toContain("Keep this session's account")
    act(() => q('[data-testid="account-launch-not-now"]')!.click())
    expect(gateState.notNow).toHaveBeenCalledTimes(1)
    expect(gateState.cancelChoice).not.toHaveBeenCalled()
    expect(gateState.resolveChoice).not.toHaveBeenCalled()
  })

  it('Use → then Launch resolves the gate with an ACTIVE last-used account', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'p-active', accountEmail: 'used@b.co' })]
    settingsState.settings.lastUsedAccountId = 'p-active'
    render()
    act(() => q('[data-testid="account-launch-lastused-use"]')!.click())
    // Launch is the primary button; find it by text.
    const launchBtn = Array.from(container.querySelectorAll('button')).find((b) => /launch|start/i.test(b.textContent || '')) as HTMLButtonElement
    expect(launchBtn, 'a launch button').toBeTruthy()
    act(() => launchBtn.click())
    expect(gateState.resolveChoice).toHaveBeenCalledWith('p-active')
  })
})

describe("AccountLaunchGate: a RESUMED session shows its own account (O9)", () => {
  const P = () => [
    profile({ id: 'primary', name: 'Primary acct', accountEmail: 'primary@b.co', isPrimary: true }),
    profile({ id: 'p2', name: 'Second acct', accountEmail: 'two@b.co' }),
    profile({ id: 'p3', name: 'Third acct', accountEmail: 'three@b.co' }),
  ]
  const row = () => q('[data-testid="account-launch-lastused"]')

  it('(a) pinned p2 while the global last-used is p3: p2 is selected and carries the mark "This session\'s account"; chosen away, the row names p2; nothing offers p3', () => {
    profilesState.profiles = P()
    settingsState.settings.lastUsedAccountId = 'p3'
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: 'p2', resolve: () => {} }]
    gateState.restored = ['s1']
    render()
    // Its account is the selection: no row; the control carries its mark.
    expect(row()).toBeNull()
    expect(selectedId()).toBe('p2')
    expect(control().textContent).toContain('Second acct')
    expect(controlMark()).toBe("This session's account")
    expect(container.textContent).not.toContain('selected')
    expect(container.textContent).not.toContain('Third acct')
    expect(container.textContent).not.toContain('Most recent')
    expect(container.textContent).not.toContain('Last used')
    expect(q('[data-testid="account-launch-lastused-use"]')).toBeNull()
    expect(container.textContent).toContain('Resume session')
    // Another account chosen: the row is back, naming p2, never p3.
    choose('p3')
    expect(container.querySelectorAll('[data-testid="account-launch-lastused"]')).toHaveLength(1)
    expect(row()!.textContent).toContain('Second acct')
    expect(row()!.textContent).toContain("This session's account")
    expect(row()!.getAttribute('data-kind')).toBe('own')
    expect(row()!.textContent).not.toContain('Third acct')
    expect(controlMark()).toBeNull()
  })

  it('(b) a multi-session resume: after s1 is answered on p2, s2 (pinned p3) shows p3, selected, and no shortcut to p2', () => {
    profilesState.profiles = P()
    settingsState.settings.lastUsedAccountId = undefined
    gateState.queue = [
      { sessionId: 's1', sessionLabel: 'first', currentProfileId: 'p2', resolve: () => {} },
      { sessionId: 's2', sessionLabel: 'second', currentProfileId: 'p3', resolve: () => {} },
    ]
    gateState.restored = ['s1', 's2']
    render()
    expect(selectedId()).toBe('p2')
    act(() => q('[data-testid="account-launch-confirm"]')!.click())
    expect(gateState.resolveChoice).toHaveBeenCalledWith('p2')
    // What answering s1 does in the app: the queue moves on and the global
    // last-used becomes s1's account.
    gateState.queue = gateState.queue.slice(1)
    settingsState.settings.lastUsedAccountId = 'p2'
    render()
    expect(container.textContent).toContain('second')
    // s2's own account is its selection: the control names p3 with the mark,
    // and nothing offers p2 (the global value) as a shortcut.
    expect(row()).toBeNull()
    expect(selectedId()).toBe('p3')
    expect(control().textContent).toContain('Third acct')
    expect(controlMark()).toBe("This session's account")
    expect(container.textContent).not.toContain('Most recent')
    expect(q('[data-testid="account-launch-lastused-use"]')).toBeNull()
    choose('p2')
    expect(container.querySelectorAll('[data-testid="account-launch-lastused"]')).toHaveLength(1)
    expect(row()!.textContent).toContain('Third acct')
    expect(row()!.textContent).not.toContain('Second acct')
    expect(row()!.getAttribute('data-kind')).toBe('own')
  })

  it('(c) no pin saved: the primary is this session\'s account, selected with its mark; no hover sentence', () => {
    profilesState.profiles = P()
    settingsState.settings.lastUsedAccountId = 'p3'
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, resolve: () => {} }]
    gateState.restored = ['s1']
    render()
    expect(selectedId()).toBe('primary')
    expect(controlMark()).toBe("This session's account")
    expect(q('[data-testid="account-launch-own-notice"]')).toBeNull()
    choose('p3')
    expect(row()!.textContent).toContain('Primary acct')
    expect(row()!.getAttribute('data-kind')).toBe('own')
    expect(row()!.getAttribute('title')).toBeNull()
    expect(row()!.textContent).not.toContain('Third acct')
  })

  it('(c2) no pin and no primary: no row, a notice, and the picker still offers a choice', () => {
    profilesState.profiles = [profile({ id: 'p2', name: 'Second acct', accountEmail: 'two@b.co' }), profile({ id: 'p3', name: 'Third acct', accountEmail: 'three@b.co' })]
    settingsState.settings.lastUsedAccountId = 'p3'
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, resolve: () => {} }]
    gateState.restored = ['s1']
    render()
    expect(row()).toBeNull()
    expect(q('[data-testid="account-launch-own-notice"]')!.textContent).toBe('No saved account')
    expect(selectedId()).toBe('p2')
    openMenu()
    expect(menuRow('p2')).not.toBeNull()
    expect(menuRow('p3')).not.toBeNull()
  })

  it('(d) pinned to a DELETED account: no row, the state Account removed, the picker falls back to primary, and the secondary button reads "Not now"', () => {
    profilesState.profiles = P()
    settingsState.settings.lastUsedAccountId = 'p3'
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: 'deleted-acct', resolve: () => {} }]
    gateState.restored = ['s1']
    render()
    expect(row()).toBeNull()
    expect(q('[data-testid="account-launch-own-notice"]')!.textContent).toBe('Account removed')
    expect(selectedId()).toBe('primary')
    const cancel = q('[data-testid="account-launch-not-now"]')!
    expect(cancel.textContent).toBe('Not now')
    expect(cancel.getAttribute('title')).toBe('Keep the tab without starting it. It asks again when you start it.')
    expect(container.textContent).not.toContain("This session's account")
  })

  it('(g) a PARKED pin on a resume is not offered; the state Account inactive, and the picker falls back', () => {
    profilesState.profiles = [profile({ id: 'primary', name: 'Primary acct', accountEmail: 'primary@b.co', isPrimary: true }), profile({ id: 'p-parked', name: 'Parked acct', accountEmail: 'parked@b.co', active: false }), profile({ id: 'p3', name: 'Third acct', accountEmail: 'three@b.co' })]
    settingsState.settings.lastUsedAccountId = 'p3'
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: 'p-parked', resolve: () => {} }]
    gateState.restored = ['s1']
    render()
    expect(row()).toBeNull()
    expect(q('[data-testid="account-launch-own-notice"]')!.textContent).toBe('Account inactive')
    expect(selectedId()).toBe('primary')
    openMenu()
    expect(menuRow('p3'), 'the menu is open').not.toBeNull()
    expect(menuRow('p-parked')).toBeNull()
  })

  it('(h) the session\'s own account carries the mark "This session\'s account" while it is selected, and only it; the menu\'s rows carry none', () => {
    profilesState.profiles = P()
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: 'p2', resolve: () => {} }]
    gateState.restored = ['s1']
    render()
    expect(controlMark()).toBe("This session's account")
    openMenu()
    for (const id of ['p2', 'p3', 'primary']) expect(menuRow(id)!.textContent).not.toContain("This session's account")
    expect(container.textContent).not.toContain('(this session)')
    act(() => menuRow('p3')!.click())
    expect(controlMark()).toBeNull()
    // With no pin, the primary is the session's own account.
    act(() => root.unmount()); root = createRoot(container)
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, resolve: () => {} }]
    render()
    expect(selectedId()).toBe('primary')
    expect(controlMark()).toBe("This session's account")
    choose('p2')
    expect(controlMark()).toBeNull()
    expect(row()!.textContent).toContain('Primary acct')
  })

  it('choosing another account and then the row\'s Use puts it back on the session\'s own account', () => {
    profilesState.profiles = P()
    settingsState.settings.lastUsedAccountId = 'p3'
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: 'p2', resolve: () => {} }]
    gateState.restored = ['s1']
    render()
    choose('p3')
    expect(selectedId()).toBe('p3')
    act(() => q('[data-testid="account-launch-lastused-use"]')!.click())
    expect(selectedId()).toBe('p2')
    act(() => q('[data-testid="account-launch-confirm"]')!.click())
    expect(gateState.resolveChoice).toHaveBeenCalledWith('p2')
  })
})

describe('AccountLaunchGate: a new tab on a machine', () => {
  it('lists only the accounts signed in or ticked there, and starts on one of them', () => {
    profilesState.profiles = [profile({ id: 'primary', isPrimary: true }), profile({ id: 'there-1', accountEmail: 'one@b.co' }), profile({ id: 'there-2', accountEmail: 'two@b.co' })]
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, only: ['there-1', 'there-2'], resolve: () => {} }]
    render()
    expect(selectedId()).toBe('there-1')
    openMenu()
    expect(menuRow('there-2')).not.toBeNull()
    expect(menuRow('primary')).toBeNull()
  })
})
