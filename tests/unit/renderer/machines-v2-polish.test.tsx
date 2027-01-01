// @vitest-environment jsdom
//
// The Machines page's polish (2.1.3-beta.33 lane V2; the review of the real
// page against the approved mockup v3, canvas 0ea53e5e):
//   6  the header has the close cross the Accounts page's has;
//   7  a tab of this app on no helper's list offers End, asked once: a tab
//      whose close asks End or Leave running there is ended there through
//      that question's own End, any other closes as the tab's own close
//      does; "<name> ended" once it is gone, No answer when a helper's
//      machine did not end it;
//   8  each machine's Accounts fold lists its accounts in the Accounts page's
//      weekly order, least of the week used first, from the page's figures
//      and main's last known ones; each harness's rows stay together;
//   9  Add a machine opens on its Address field and gives the focus back to
//      Add a machine as it closes;
//  17  a Running row's account is the mockup's mono meta;
//  18  the Add panel as drawn: Fill from config bordered (its hover a shade
//      up while closed), the sign-in's two parts each bordered, Cancel the
//      raised .gb with no border (the mockup draws none), a divider before
//      the Name; "No other machines" centred;
//  19  the toast is the mockup's one 28 px line.
//
// PURE: the real page over a fake window.electronAPI, no IPC.
import React, { act } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { $, $$, click, flush, heldSession, install, key, machine, mount, pick, remoteState, rerender, thisStatus, unmount, visible } from './machines-harness'
import '../../helpers/window-providers'

// The tab's own close (sshCloseStore) is watched: a plain tab closes at once
// (the spy drops it, as the store does); an SSH tab that can be left running
// opens its End or Leave running question first (the spy keeps it). That
// question's End (endRemoteAndClose) is watched too.
const closeTab = vi.hoisted(() => ({ fn: vi.fn((_id: string) => {}) }))
const endThere = vi.hoisted(() => ({ fn: vi.fn(async (_id: string) => {}) }))
vi.mock('../../../src/renderer/stores/sshCloseStore', async (orig) => ({
  ...(await orig<typeof import('../../../src/renderer/stores/sshCloseStore')>()),
  requestCloseSession: (id: string) => closeTab.fn(id),
  endRemoteAndClose: (id: string) => endThere.fn(id),
}))

// What the Accounts page last showed (accountsPageShown), as the weekly
// order reads it: set by a test where it needs one, and counted, so a test
// sees whether the order was worked out.
const pageShown = vi.hoisted(() => ({ value: null as unknown, calls: 0 }))
vi.mock('../../../src/renderer/components/accounts/useAccountsPageData', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/components/accounts/useAccountsPageData')>()
  return { ...real, accountsPageShown: () => { pageShown.calls += 1; return (pageShown.value as ReturnType<typeof real.accountsPageShown> | null) ?? real.accountsPageShown() } }
})

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useSshCloseStore } = await import('../../../src/renderer/stores/sshCloseStore')
const { weeklyRows, weeklyKeys } = await import('../../../src/renderer/components/machines/model')
const { RunningSection, META_STYLE } = await import('../../../src/renderer/components/machines/BarParts')
const { textButtonStyle, segmentStyle, CANCEL_STYLE, CANCEL_HOVER, TEXT_BUTTON_HOVER } = await import('../../../src/renderer/components/machines/AddMachinePanel')
const { TOAST_CLASS } = await import('../../../src/renderer/components/machines/parts')

const DAY = 86_400_000
const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const page = (onClose?: () => void) => <MachinesPage active onClose={onClose} />
const openThisBar = () => click($('machines-this-card'))
const toastText = () => visible($('machines-toast'))
const classes = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/)
/** The header's close cross: a Close that is not the right bar's own. */
const headerCross = () => [...document.querySelectorAll<HTMLButtonElement>('button[aria-label="Close"]')].find((b) => !b.closest('[data-testid="machines-bar"]')) ?? null

const localTab = (over: Record<string, unknown> = {}) => ({
  id: 'tab-1', label: 'notes', workingDirectory: '', model: '', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', shellOnly: true, ...over,
})
const sshTab = (over: Record<string, unknown> = {}) => ({
  id: 'tab-2', label: 'app', workingDirectory: '', model: '', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'ssh', provider: 'claude', shellOnly: true,
  remoteDid: ONE.did, sshConfig: { host: 'build-box.lan', port: 22, username: 'dev', remotePath: '~' }, ...over,
})

/** A reading main keeps for a profile: the week's share, or none. */
const reading = (profileId: string, weekly: number | null) => ({
  profileId, email: null, name: '', isPrimary: false, status: 'ok', fetchedAt: Date.now(),
  buckets: weekly === null ? [] : [{ key: 'weekly', label: 'Weekly', group: 'weekly', percent: weekly, resetsAt: new Date(Date.now() + 3 * DAY).toISOString(), severity: 'normal' }],
})
function lastKnown(list: unknown[]): void {
  ;(window as any).electronAPI.accountUsage = { lastKnown: vi.fn(async () => list) }
}

beforeEach(() => {
  pageShown.value = null
  pageShown.calls = 0
  closeTab.fn.mockReset()
  endThere.fn.mockReset()
  useDetachedRemotesStore.setState({ entries: [] })
  useSshCloseStore.setState({ pending: null })
  useAccountProfilesStore.setState({ profiles: [] })
  useSessionStore.setState({ sessions: [], activeSessionId: null })
})
afterEach(() => {
  unmount()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
})

describe('finding 6: the header\'s close cross', () => {
  it('the page given a close has the cross, and the cross closes it; without one, none', async () => {
    install()
    const onClose = vi.fn()
    await mount(page(onClose))
    const cross = headerCross()
    expect(cross).toBeTruthy()
    await click(cross)
    expect(onClose).toHaveBeenCalledTimes(1)
    unmount()
    install()
    await mount(page())
    expect(headerCross()).toBeNull()
  })
})

describe('finding 7: End on a tab no helper holds', () => {
  it('This computer\'s tab: Go to tab and End; End asks first; confirmed, the tab closes as its own close does, and says so', async () => {
    useSessionStore.setState({ sessions: [localTab() as never], activeSessionId: null })
    closeTab.fn.mockImplementation((id: string) => useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== id) }))
    install()
    await mount(page())
    await openThisBar()
    const row = $$('machines-bar-running-row').find((r) => r.dataset.key === 'tab:tab-1')
    expect(row).toBeTruthy()
    await click(row?.querySelector('[data-testid="machines-bar-running-menu"]'))
    expect($('machines-bar-running-menu-go-to-tab')).toBeTruthy()
    expect($('machines-bar-running-menu-end')).toBeTruthy()
    await click($('machines-bar-running-menu-end'))
    expect(visible($('machines-bar-running-question-text'))).toBe('End notes?')
    expect(closeTab.fn).not.toHaveBeenCalled()
    await click($('machines-bar-running-question-confirm'))
    expect(closeTab.fn).toHaveBeenCalledWith('tab-1')
    expect(toastText()).toBe('notes ended')
    expect(document.activeElement?.textContent).toBe('Running')
  })

  it('a tab still open after its close is not said to have ended', async () => {
    useSessionStore.setState({ sessions: [localTab() as never], activeSessionId: null })
    install()
    await mount(page())
    await openThisBar()
    const item = await pick($('machines-bar-running-menu'), 'end')
    await click(item)
    await click($('machines-bar-running-question-confirm'))
    expect(closeTab.fn).toHaveBeenCalledWith('tab-1')
    expect(toastText()).toBe('')
  })

  it('another machine\'s tab: End there too, through the same close', async () => {
    useSessionStore.setState({ sessions: [sshTab() as never], activeSessionId: null })
    closeTab.fn.mockImplementation((id: string) => useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== id) }))
    install({ remote: remoteState([ONE]) })
    await mount(page())
    await click($('remote-machine'))
    const item = await pick($('machines-bar-running-menu'), 'end')
    await click(item)
    expect(visible($('machines-bar-running-question-text'))).toBe('End app?')
    await click($('machines-bar-running-question-confirm'))
    expect(closeTab.fn).toHaveBeenCalledWith('tab-2')
    expect(toastText()).toBe('app ended')
  })

  // Review round 2, finding 2: a tab whose own close asks End or Leave
  // running there (tmux keeps it, or the helper does and it is on no kept
  // list) is ended there after the row's one question; the app's End or
  // Leave running question never opens after it.
  it('a tab kept by tmux there: End asks once, ends it there through that question\'s own End, never opens the question', async () => {
    useSessionStore.setState({ sessions: [sshTab({ sshTmuxPersistent: true }) as never], activeSessionId: null })
    endThere.fn.mockImplementation(async (id: string) => { useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== id) }) })
    install({ remote: remoteState([ONE]) })
    await mount(page())
    await click($('remote-machine'))
    const item = await pick($('machines-bar-running-menu'), 'end')
    await click(item)
    expect(visible($('machines-bar-running-question-text'))).toBe('End app?')
    await click($('machines-bar-running-question-confirm'))
    await flush()
    expect(endThere.fn).toHaveBeenCalledWith('tab-2')
    expect(closeTab.fn).not.toHaveBeenCalled()
    expect(useSshCloseStore.getState().pending).toBeNull()
    expect(toastText()).toBe('app ended')
  })

  it('a helper\'s tab its machine did not end (kept as left running): ended there, and the toast says No answer, never ended', async () => {
    useSessionStore.setState({ sessions: [sshTab({ remoteVia: 'helper' }) as never], activeSessionId: null })
    endThere.fn.mockImplementation(async (id: string) => {
      useDetachedRemotesStore.setState({ entries: [{ sessionId: id, label: 'app', did: ONE.did } as never] })
      useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== id) })
    })
    install({ remote: remoteState([ONE]) })
    await mount(page())
    await click($('remote-machine'))
    const item = await pick($('machines-bar-running-menu'), 'end')
    await click(item)
    await click($('machines-bar-running-question-confirm'))
    await flush()
    expect(endThere.fn).toHaveBeenCalledWith('tab-2')
    expect(closeTab.fn).not.toHaveBeenCalled()
    expect(toastText()).toBe('No answer')
  })

  it('a held terminal\'s End is still the helper\'s, never the tab close', async () => {
    const f = install({ status: thisStatus({}, [heldSession()]) })
    await mount(page())
    await openThisBar()
    const item = await pick($('machines-bar-running-menu'), 'end')
    await click(item)
    await click($('machines-bar-running-question-confirm'))
    expect(f.machines.endSession).toHaveBeenCalledWith('held-1')
    expect(closeTab.fn).not.toHaveBeenCalled()
  })
})

describe('finding 8: the Accounts fold in the weekly order', () => {
  const PROFILES = [
    { id: 'p1', name: 'Alpha', accountEmail: '', active: true, createdAt: 1 },
    { id: 'p2', name: 'Bravo', accountEmail: '', active: true, createdAt: 2 },
    { id: 'p3', name: 'Charlie', accountEmail: '', active: true, createdAt: 3 },
    { id: 'p4', name: 'Delta', accountEmail: '', active: true, createdAt: 4 },
  ]
  const order = () => $$('machines-bar-accounts-row').map((r) => r.dataset.key)

  it('This computer\'s: the least of the week used first, by main\'s last known figures; no reading after every reading', async () => {
    useAccountProfilesStore.setState({ profiles: PROFILES as never })
    install()
    lastKnown([reading('p1', 80), reading('p2', 10), reading('p3', null), reading('p4', 45)])
    await mount(page())
    await click($('machines-this-accounts'))
    expect(order()).toEqual(['claude:p2', 'claude:p4', 'claude:p1', 'claude:p3'])
  })

  it('a tie keeps the page\'s own order; with no figures at all, the order is the page\'s', async () => {
    useAccountProfilesStore.setState({ profiles: PROFILES as never })
    install()
    lastKnown([reading('p1', 30), reading('p2', 30), reading('p3', 30), reading('p4', 5)])
    await mount(page())
    await click($('machines-this-accounts'))
    expect(order()).toEqual(['claude:p4', 'claude:p1', 'claude:p2', 'claude:p3'])
    unmount()
    install()
    await mount(page())
    await click($('machines-this-accounts'))
    expect(order()).toEqual(['claude:p1', 'claude:p2', 'claude:p3', 'claude:p4'])
  })

  it('the figures are read again each time the page comes to the front, never while it is behind', async () => {
    useAccountProfilesStore.setState({ profiles: PROFILES as never })
    install()
    lastKnown([reading('p1', 10)])
    const door = (window as any).electronAPI.accountUsage.lastKnown
    await mount(page())
    expect(door).toHaveBeenCalledTimes(1)
    await rerender(<MachinesPage active={false} />)
    expect(door).toHaveBeenCalledTimes(1)
    await rerender(<MachinesPage active />)
    expect(door).toHaveBeenCalledTimes(2)
  })

  // Review round 2, finding 12: the order is worked out again as the page
  // comes to the front, from what the Accounts page last showed, even when
  // main's read gives nothing; while the page is behind, nothing is.
  const shownWith = (list: ReturnType<typeof reading>[]) => ({ profiles: null, auth: {}, usage: Object.fromEntries(list.map((r) => [r.profileId, r])), lastOkAt: {}, views: {} })

  it('coming to the front takes the Accounts page\'s newer figures, even when main\'s read gives nothing', async () => {
    useAccountProfilesStore.setState({ profiles: PROFILES as never })
    install()
    pageShown.value = shownWith([reading('p1', 80), reading('p2', 10)])
    await mount(page())
    await click($('machines-this-accounts'))
    expect(order()).toEqual(['claude:p2', 'claude:p1', 'claude:p3', 'claude:p4'])
    await rerender(<MachinesPage active={false} />)
    pageShown.value = shownWith([reading('p1', 5), reading('p2', 10)])
    await rerender(<MachinesPage active />)
    if (order().length === 0) await click($('machines-this-accounts'))
    expect(order()).toEqual(['claude:p1', 'claude:p2', 'claude:p3', 'claude:p4'])
  })

  it('while the page is behind, a change in the accounts works nothing out', async () => {
    useAccountProfilesStore.setState({ profiles: PROFILES as never })
    install()
    await mount(page())
    expect(pageShown.calls).toBeGreaterThan(0)
    await rerender(<MachinesPage active={false} />)
    const before = pageShown.calls
    await act(async () => { useAccountProfilesStore.setState({ profiles: [...PROFILES] as never }) })
    await flush()
    expect(pageShown.calls).toBe(before)
  })

  it('weeklyRows: each harness\'s rows together, in the order they came; the order\'s rank inside; a row it does not hold last', () => {
    const rows = [
      { key: 'claude:a', provider: 'claude' }, { key: 'claude:b', provider: 'claude' }, { key: 'claude:c', provider: 'claude' },
      { key: 'next:x', provider: 'next' }, { key: 'next:y', provider: 'next' },
    ]
    expect(weeklyRows(rows, ['next:y', 'claude:c', 'next:x', 'claude:a']).map((r) => r.key)).toEqual(['claude:c', 'claude:a', 'claude:b', 'next:y', 'next:x'])
    expect(weeklyRows(rows, []).map((r) => r.key)).toEqual(rows.map((r) => r.key))
  })

  it('weeklyKeys: the Accounts page\'s own order of its cards, as keys', () => {
    const entry = (state: string, weeklyUsed: number | null) => ({ state, weeklyUsed, fiveHourUsed: null }) as never
    expect(weeklyKeys([
      { key: 'claude:a', entry: entry('ready', 70) },
      { key: 'claude:b', entry: entry('in-use', null) },
      { key: 'claude:c', entry: entry('ready', 20) },
      { key: 'claude:d', entry: entry('out', 5) },
    ])).toEqual(['claude:c', 'claude:a', 'claude:b', 'claude:d'])
  })
})

describe('finding 9: Add a machine\'s focus', () => {
  it('opens on the Address field; Cancel, the bar\'s close and Escape each give the focus back to Add a machine', async () => {
    install({ remote: remoteState([ONE]) })
    await mount(page())
    for (const close of ['cancel', 'close', 'escape'] as const) {
      await click($('remote-add'))
      expect(document.activeElement).toBe($('machines-add-host'))
      if (close === 'cancel') await click($('machines-add-cancel'))
      if (close === 'close') await click($('machines-bar-close'))
      if (close === 'escape') await key($('machines-add-host'), 'Escape')
      expect($('machines-add'), close).toBeNull()
      expect(document.activeElement, close).toBe($('remote-add'))
    }
  })
})

describe('finding 17: a Running row\'s account', () => {
  it('is the mockup\'s mono meta: JetBrains Mono, 10 px on 14 px, the muted colour', async () => {
    await mount(
      <RunningSection
        machine="This computer"
        rows={[{ key: 'held:1', name: 'review', inTab: true, account: { name: 'Work', colour: '#34b39a' }, word: 'In a tab' }]}
        empty="No sessions"
        busy={false}
        testId="machines-bar-running"
      />,
    )
    const account = $('machines-bar-running-account') as HTMLElement
    expect(visible(account)).toBe('Work')
    expect(classes(account)).toEqual(expect.arrayContaining(['text-[10px]', 'leading-[14px]']))
    expect(classes(account)).not.toContain('text-[12px]')
    expect(account.style.fontFamily).toContain('JetBrains Mono')
    expect(account.style.color).toBe('var(--text-muted)')
    expect(META_STYLE.fontFamily).toContain('JetBrains Mono')
  })
})

describe('finding 18: the Add panel as drawn', () => {
  async function openAdd(): Promise<void> {
    install({ remote: remoteState([ONE], { addMachines: [{ target: 'ops@lab-host.lan:22', host: 'lab-host.lan', user: 'ops', port: 22, configs: [{ configId: 'cfg-lab', label: 'Lab host' }] }] as never }) })
    await mount(page())
    await click($('remote-add'))
  }

  it('Fill from config is the bordered text button, a shade up while its list is open', async () => {
    await openAdd()
    const fill = $('machines-add-fill') as HTMLButtonElement
    expect(classes(fill)).toEqual(expect.arrayContaining(['border', 'h-6', 'px-[9px]', 'rounded-[7px]', 'font-medium']))
    expect(fill.style.borderColor).toBe('var(--card-line)')
    expect(fill.style.background).toContain('4%')
    expect(fill.style.color).toBe('var(--text-secondary)')
    // Closed, the mockup's .tb:hover: the fill at 9%, the words primary.
    expect(classes(fill)).toEqual(expect.arrayContaining(['enabled:hover:!bg-[color-mix(in_srgb,var(--text-primary)_9%,transparent)]', 'enabled:hover:!text-[var(--text-primary)]']))
    await click(fill)
    expect(fill.style.background).toContain('11%')
    expect(fill.style.color).toBe('var(--text-primary)')
    // Open, it keeps its open shade on hover (.tb[aria-expanded] follows .tb:hover).
    expect(classes(fill).some((c) => c.includes('hover:'))).toBe(false)
    expect(textButtonStyle(false).borderColor).toBe('var(--card-line)')
    expect(TEXT_BUTTON_HOVER).toContain('_9%')
  })

  it('Fill from config and the sign-in\'s parts ease on the app\'s motion, which reduced motion stills (review finding 4\'s rule)', async () => {
    await openAdd()
    for (const id of ['machines-add-fill', 'machines-add-sign-in-key', 'machines-add-sign-in-password']) {
      const t = ($(id) as HTMLElement).style.transition
      expect(t, id).toContain('var(--m) var(--m-ease)')
      expect(t, id).not.toMatch(/\d+ms|cubic-bezier/)
    }
  })

  it('the sign-in\'s two parts each have the card line; the one not chosen is sunken and muted', async () => {
    await openAdd()
    const key = $('machines-add-sign-in-key') as HTMLElement
    const password = $('machines-add-sign-in-password') as HTMLElement
    expect(key.style.borderColor).toBe('var(--card-line)')
    expect(key.style.background).toBe('var(--surface-overlay)')
    expect(password.style.borderColor).toBe('var(--card-line)')
    expect(password.style.background).toBe('var(--surface-sunken)')
    expect(password.style.color).toBe('var(--text-muted)')
    expect(segmentStyle(false).background).toBe('var(--surface-sunken)')
  })

  // Review round 2, finding 9: the approved mockup draws Cancel as .gb, a
  // filled button with no border (plan D4: the mockup wins).
  it('Cancel is the mockup\'s raised .gb: its fill and muted words, no border; its words brighten on hover', async () => {
    await openAdd()
    const cancel = $('machines-add-cancel') as HTMLElement
    expect(cancel.style.background).toBe('var(--surface-overlay)')
    expect(cancel.style.color).toBe('var(--text-secondary)')
    expect(cancel.style.border).toBe('')
    expect(cancel.style.borderColor).toBe('')
    expect(classes(cancel)).toEqual(expect.arrayContaining(['h-7', 'px-3', 'rounded-[7px]', 'enabled:hover:!text-[var(--text-primary)]']))
    expect(CANCEL_STYLE).toEqual({ background: 'var(--surface-overlay)', color: 'var(--text-secondary)' })
    expect(CANCEL_HOVER).toBe('enabled:hover:!text-[var(--text-primary)]')
  })

  it('three sections, as drawn: the connection, the name (a divider before it), the actions', async () => {
    await openAdd()
    const sections = [...($('machines-add') as HTMLElement).children].map((c) => (c as HTMLElement).dataset.testid)
    expect(sections).toEqual(['machines-add-form', 'machines-add-identity', 'machines-add-actions'])
    expect($('machines-add-form')?.contains($('machines-add-name'))).toBe(false)
    expect($('machines-add-identity')?.contains($('machines-add-name'))).toBe(true)
    expect($('machines-add-actions')?.contains($('machines-add-submit'))).toBe(true)
  })

  it('"No other machines" is centred under the title, as "No match" is', async () => {
    install({ remote: remoteState([]) })
    await mount(page())
    const none = $('remote-none') as HTMLElement
    expect(visible(none)).toBe('No other machines')
    expect(classes(none)).toEqual(expect.arrayContaining(['text-center', 'pt-5', 'pb-2.5']))
  })
})

describe('finding 19: the toast', () => {
  it('is one 28 px line: 12 px words at 500 on 16 px, 10 px in and 12 px out, the card line its edge', async () => {
    install()
    await mount(page())
    await openThisBar()
    await click($('machines-run-self-test'))
    await flush()
    const line = $('machines-toast')?.querySelector('[data-ok]') as HTMLElement
    expect(visible(line)).toBe('Self-test passed')
    expect(classes(line)).toEqual(expect.arrayContaining(['h-7', 'pl-2.5', 'pr-3', 'rounded-[8px]', 'text-[12px]', 'leading-4', 'font-medium', 'whitespace-nowrap']))
    expect(classes(line)).not.toContain('py-2')
    expect(line.style.borderColor).toBe('var(--card-line)')
    expect(TOAST_CLASS).toContain('h-7')
  })
})
