// @vitest-environment jsdom
//
// The Machines page's This computer (2.1.3-beta.32, lane L6
// and the approved mockup "Accounts and Machines" v3): its card, full width,
// and its bar (Running, VMs and containers, Accounts, Software). Its helper's
// state in a word on the card and at the top of the bar; its reads (newest
// wins, again each time the page comes back to the front); the self-test;
// Re-attach and End of a terminal its helper holds (End asks first, with
// Keep it focused); every action's answer in the page's toast.
//
// PURE: the real page, a fake window.electronAPI.machines, no IPC.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React, { act } from 'react'
import type { MachineStatus, SelfTestResult } from '../../../src/shared/machines'
import { $, $$, click, flush, heldSession, install, key, mount, pick, rerender, thisStatus, tool, unmount, visible } from './machines-harness'
import '../../helpers/window-providers'

// Re-attach hands the helper's tab answer to the tab helper (its own test is
// held-terminal-tab.test.ts); here it is watched, and answers as asked.
const showTab = vi.hoisted(() => vi.fn((_tab: unknown) => true))
vi.mock('../../../src/renderer/utils/heldTerminalTab', () => ({ showHeldTerminalTab: showTab }))

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { TOAST_MS, TOAST_FADE_MS } = await import('../../../src/renderer/components/machines/parts')

const page = (active = true) => <MachinesPage active={active} />
const openThisBar = () => click($('machines-this-card'))
const toastText = () => visible($('machines-toast'))
const toastOk = () => $('machines-toast')?.querySelector('[data-ok]')?.getAttribute('data-ok')

beforeEach(() => {
  showTab.mockClear()
  showTab.mockImplementation(() => true)
  useAccountProfilesStore.setState({ profiles: [] })
})
afterEach(() => {
  vi.useRealTimers()
  unmount()
})

describe('This computer\'s card', () => {
  it('reads the status once on open; names This computer with its state word, its system and the scope line', async () => {
    const f = install()
    await mount(page())
    expect(f.machines.status).toHaveBeenCalledTimes(1)
    expect(visible($('machines-this-name'))).toBe('This computer')
    expect(visible($('machines-state'))).toBe('Ready')
    expect(visible($('machines-system'))).toBe('Windows 11')
    expect(visible($('machines-arch'))).toBe('x86-64')
    expect(document.body.textContent).toContain('1 machine · 0 sessions running')
  })

  it('reads Reading until the first answer, and Not read when the bridge fails; Refresh reads again', async () => {
    let answer: (s: MachineStatus) => void = () => {}
    const f = install({ status: () => new Promise<MachineStatus>((r) => { answer = r }) })
    await mount(page())
    expect(visible($('machines-state'))).toBe('Reading')
    answer(thisStatus())
    await flush()
    expect(visible($('machines-state'))).toBe('Ready')
    f.machines.status.mockImplementation(async () => { throw new Error('gone') })
    await click($('machines-refresh'))
    expect(visible($('machines-state'))).toBe('Not read')
    await openThisBar()
    expect(visible($('machines-bar-problem'))).toBe('No answer Refresh')
    f.machines.status.mockImplementation(async () => thisStatus())
    await click($('machines-refresh'))
    expect(visible($('machines-state'))).toBe('Ready')
    expect($('machines-bar-problem')).toBeNull()
  })

  it('each helper state in its one word, with its reason line in the bar when it is not Ready', async () => {
    const cases: Array<[Partial<MachineStatus['helper']>, string, string | null]> = [
      [{ state: 'ready' }, 'Ready', null],
      [{ state: 'not-installed', detailCode: 'helper-not-installed' }, 'Not installed', null],
      [{ state: 'starting' }, 'Starting', null],
      [{ state: 'failed', detailCode: 'helper-not-set-up', detailData: 'access denied' }, 'Failed', 'Not set up access denied'],
      [{ state: 'odd' as never }, 'Not read', null],
    ]
    for (const [helper, word, line] of cases) {
      install({ status: thisStatus(helper) })
      await mount(page())
      expect(visible($('machines-state')), word).toBe(word)
      await openThisBar()
      expect(visible($('machines-bar-state')), word).toBe(word)
      if (line) expect(visible($('machines-bar-problem')), word).toBe(line)
      else expect($('machines-bar-problem'), word).toBeNull()
      unmount()
    }
  })

  it('a held session\'s chip on the card: solid while a tab shows it, an outline without; the pill counts them', async () => {
    install({ status: thisStatus({}, [heldSession({ id: 'a' }), heldSession({ id: 'b', label: 'logs', tabOpen: false, attached: false })]) })
    await mount(page())
    expect(visible($('machines-this-sessions-pill'))).toBe('2 sessions')
    const chips = [...($('machines-this-sessions-chips')?.querySelectorAll('i') ?? [])]
    expect(chips.map((c) => c.dataset.inTab)).toEqual(['true', 'false'])
    expect(document.body.textContent).toContain('1 machine · 2 sessions running')
  })
})

describe('This computer\'s bar', () => {
  it('opens from the card: Running, VMs and containers, Accounts, Software; no name, address or Needs Check', async () => {
    install({ status: thisStatus({ selfTest: { ok: true, at: Date.now() } }) })
    await mount(page())
    await openThisBar()
    expect($('machines-bar')?.dataset.mode).toBe('machine')
    expect(visible($('machines-bar-title'))).toBe('This computer')
    expect($('machines-this-card')?.getAttribute('aria-current')).toBe('true')
    for (const id of ['machines-bar-running', 'machines-bar-tools', 'machines-bar-accounts', 'machines-bar-software']) expect($(id), id).toBeTruthy()
    for (const id of ['machines-bar-identity', 'machines-bar-needs-check', 'machines-bar-connection']) expect($(id), id).toBeNull()
    expect(visible($('machines-version'))).toBe('0.4.1')
    expect(visible($('machines-self-test-result'))).toMatch(/^Passed \d/)
    await key($('machines-bar'), 'Escape')
    expect($('machines-bar')).toBeNull()
  })

  it('Running: each held session by its name, its state in words, its menu; the empty list says No sessions, or Not available until the helper is ready', async () => {
    install({ status: thisStatus({}, [heldSession({ attached: false, tabOpen: false })]) })
    await mount(page())
    await openThisBar()
    expect(visible($('machines-bar-running-name'))).toBe('build watcher')
    expect($('machines-bar-running-chip')?.getAttribute('aria-label')).toBe('No tab')
    expect(visible($('machines-bar-running-count'))).toBe('1')
    unmount()
    install({ status: thisStatus() })
    await mount(page())
    await openThisBar()
    expect(visible($('machines-bar-running-empty'))).toBe('No sessions')
    unmount()
    install({ status: thisStatus({ state: 'starting' }) })
    await mount(page())
    await openThisBar()
    expect(visible($('machines-bar-running-empty'))).toBe('Not available')
  })

  it('a Codex agent session is an agent: End, never Re-attach; a terminal offers Re-attach while no attached tab shows it', async () => {
    install({ status: thisStatus({}, [heldSession({ id: 'agent', kind: 'codex', label: 'review', attached: false, tabOpen: false }), heldSession({ id: 'term', attached: false, tabOpen: false })]) })
    await mount(page())
    await openThisBar()
    const menus = $$('machines-bar-running-menu')
    await click(menus[0])
    expect($('machines-bar-running-menu-reattach')).toBeNull()
    expect($('machines-bar-running-menu-end')).toBeTruthy()
    await key($('machines-bar-running-menu-menu'), 'Escape')
    await click(menus[1])
    expect($('machines-bar-running-menu-reattach')).toBeTruthy()
  })
})

describe('the self-test', () => {
  it('reads Running while it runs, then Passed now, and the toast says Self-test passed', async () => {
    let done: (r: SelfTestResult) => void = () => {}
    const f = install()
    f.machines.runSelfTest.mockImplementation(() => new Promise<SelfTestResult>((r) => { done = r }))
    await mount(page())
    await openThisBar()
    await click($('machines-run-self-test'))
    expect(visible($('machines-self-test-result'))).toBe('Running')
    expect(($('machines-run-self-test') as HTMLButtonElement).disabled).toBe(true)
    done({ ok: true, at: Date.now() })
    await flush()
    expect(visible($('machines-self-test-result'))).toBe('Passed now')
    expect(toastText()).toBe('Self-test passed')
    expect(toastOk()).toBe('true')
    expect(f.machines.status).toHaveBeenCalledTimes(2)
  })

  it('a failed one reads Failed and its time with its reason; a bridge that throws reads No answer, in the toast too', async () => {
    const f = install()
    f.machines.runSelfTest.mockImplementation(async () => ({ ok: false, at: Date.now(), detailCode: 'self-test-failed', detailData: 'pipe, list' }))
    await mount(page())
    await openThisBar()
    await click($('machines-run-self-test'))
    expect(visible($('machines-self-test-result'))).toMatch(/^Failed \d\d:\d\d( [AP]M)? pipe, list$/)
    expect(toastOk()).toBe('false')
    f.machines.runSelfTest.mockImplementation(async () => { throw new Error('x') })
    await click($('machines-run-self-test'))
    expect(visible($('machines-self-test-result'))).toMatch(/^Failed \d\d:\d\d( [AP]M)? No answer$/)
    expect(toastText()).toBe('Self-test: No answer')
  })

  it('held back while the helper is not running; a passed one this page ran is dropped once it stops', async () => {
    const f = install()
    await mount(page())
    await openThisBar()
    await click($('machines-run-self-test'))
    expect(visible($('machines-self-test-result'))).toBe('Passed now')
    f.machines.status.mockImplementation(async () => thisStatus({ state: 'not-installed' }))
    await click($('machines-refresh'))
    expect(visible($('machines-self-test-result'))).toBe('Not available')
    expect($('machines-run-self-test')).toBeNull()
  })
})

describe('the reads stay true to what is on screen', () => {
  it('an older answer that arrives late does not replace a newer one', async () => {
    const answers: Array<(s: MachineStatus) => void> = []
    const f = install({ status: () => new Promise<MachineStatus>((r) => { answers.push(r) }) })
    await mount(page())
    await click($('machines-refresh'))
    expect(f.machines.status).toHaveBeenCalledTimes(2)
    answers[1](thisStatus({ state: 'failed' }))
    await flush()
    answers[0](thisStatus({ state: 'ready' }))
    await flush()
    expect(visible($('machines-state'))).toBe('Failed')
  })

  it('reads again each time the page comes back to the front, and not at all while it is behind another tab', async () => {
    const f = install()
    await mount(page(false))
    expect(f.machines.status).not.toHaveBeenCalled()
    await rerender(page(true))
    expect(f.machines.status).toHaveBeenCalledTimes(1)
    await rerender(page(false))
    await rerender(page(true))
    expect(f.machines.status).toHaveBeenCalledTimes(2)
  })

  it('the toast fades out before it leaves: shown for its time, then faded for its fade, then gone', async () => {
    // The date is faked with the timers: the toast keeps "the rest of its time" by the date (parts.tsx, PageToast), so on a
    // loaded runner one real millisecond between its two reads of the date shortened the fade's timer to 3999 fake ms, and
    // the check at TOAST_MS - 1 read it already faded (run 50578556604, macOS: expected '0' to be '1').
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    install()
    await mount(page())
    await openThisBar()
    await click($('machines-run-self-test'))
    const note = () => $('machines-toast')?.querySelector('p') as HTMLElement | null
    expect(note()?.style.opacity).toBe('1')
    const wait = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms) }) }
    await wait(TOAST_MS - 1)
    expect(note()?.style.opacity).toBe('1')
    await wait(1)
    // Fading: still there, at no opacity, while its transition runs.
    expect(note()?.style.opacity).toBe('0')
    expect(toastText()).toBe('Self-test passed')
    await wait(TOAST_FADE_MS - 1)
    expect(note()).toBeTruthy()
    await wait(1)
    expect(note()).toBeNull()
  })

  it('the other machines\' heading reads as This computer\'s does: 14 px, in the primary text, its preview beside it at 11 px', async () => {
    install()
    await mount(page())
    const title = $('remote-machines-title') as HTMLElement
    expect(title.tagName).toBe('H2')
    expect(title.className).toContain('text-[14px]')
    expect(title.className).not.toMatch(/uppercase|text-\[10px\]|tracking-/)
    expect(title.style.color).toBe('var(--text-primary)')
    expect($('machines-this-name')?.className).toContain('text-[14px]')
    // Remote sessions are the only way there is, so the word "preview" beside the title is gone.
    expect($('remote-machines-preview')).toBeFalsy()
  })

  it('leaving the page clears its toast', async () => {
    install()
    await mount(page())
    await openThisBar()
    await click($('machines-run-self-test'))
    expect(toastText()).toBe('Self-test passed')
    await rerender(page(false))
    expect(toastText()).toBe('')
  })
})

describe('End and Re-attach of a held terminal', () => {
  async function askEnd(): Promise<void> {
    const item = await pick($('machines-bar-running-menu'), 'end')
    await click(item)
  }

  it('End asks first, Keep it focused: nothing ends until you confirm; Keep it backs out to the row\'s menu', async () => {
    const f = install({ status: thisStatus({}, [heldSession()]) })
    await mount(page())
    await openThisBar()
    await askEnd()
    expect(visible($('machines-bar-running-question-text'))).toBe('End build watcher?')
    expect(document.activeElement).toBe($('machines-bar-running-question-keep'))
    expect(f.machines.endSession).not.toHaveBeenCalled()
    await click($('machines-bar-running-question-keep'))
    expect($('machines-bar-running-question')).toBeNull()
    expect(document.activeElement).toBe($('machines-bar-running-menu'))
  })

  it('confirming End calls the bridge, reads again, toasts "<name> ended", and puts focus on the Running heading', async () => {
    const f = install({ status: thisStatus({}, [heldSession()]) })
    await mount(page())
    await openThisBar()
    await askEnd()
    f.machines.status.mockImplementation(async () => thisStatus())
    await click($('machines-bar-running-question-confirm'))
    expect(f.machines.endSession).toHaveBeenCalledWith('held-1')
    expect(toastText()).toBe('build watcher ended')
    expect(toastOk()).toBe('true')
    expect(document.activeElement?.textContent).toBe('Running')
  })

  it('an End refused or not answered toasts its reason line and keeps the row', async () => {
    const f = install({ status: thisStatus({}, [heldSession()]) })
    f.machines.endSession.mockImplementation(async () => ({ ok: false, messageCode: 'not-held' }))
    await mount(page())
    await openThisBar()
    await askEnd()
    await click($('machines-bar-running-question-confirm'))
    expect(toastText()).toBe('No longer held')
    expect(toastOk()).toBe('false')
    expect($('machines-bar-running-name')).toBeTruthy()
    f.machines.endSession.mockImplementation(async () => { throw new Error('x') })
    await askEnd()
    await click($('machines-bar-running-question-confirm'))
    expect(toastText()).toBe('No answer')
  })

  it('Re-attach shows the tab the helper names; one that cannot be shown, or a refusal, toasts why', async () => {
    const f = install({ status: thisStatus({}, [heldSession({ attached: false, tabOpen: false })]) })
    f.machines.reattach.mockImplementation(async () => ({ ok: true, tab: { id: 't', label: 'build watcher', open: false, partner: false } }))
    await mount(page())
    await openThisBar()
    await click(await pick($('machines-bar-running-menu'), 'reattach'))
    expect(f.machines.reattach).toHaveBeenCalledWith('held-1')
    expect(showTab).toHaveBeenCalledWith({ id: 't', label: 'build watcher', open: false, partner: false })
    expect(toastText()).toBe('')
    showTab.mockImplementation(() => false)
    await click(await pick($('machines-bar-running-menu'), 'reattach'))
    expect(toastText()).toBe('Already in a tab')
    f.machines.reattach.mockImplementation(async () => ({ ok: false, messageCode: 'not-held' }))
    await click(await pick($('machines-bar-running-menu'), 'reattach'))
    expect(toastText()).toBe('No longer held')
  })
})

describe('This computer\'s tools (stamps on the card, rows in the bar)', () => {
  it('land after the page without moving anything: the row keeps its height and reads Reading while the reading is on its way, then they fade in', async () => {
    let answer: (r: unknown) => void = () => {}
    const f = install()
    f.machines.tools.mockImplementation(() => new Promise((r) => { answer = r }))
    await mount(page())
    const stamps = $('machines-this-tools') as HTMLElement
    expect(stamps.className).toContain('min-h-6')
    expect(stamps.dataset.loaded).toBe('false')
    expect(visible(stamps)).toBe('Reading')
    expect(visible($('machines-this-name'))).toBe('This computer')
    answer({ ok: true, reading: { at: 1, tools: [tool({ tool: 'hyper-v' }), tool({ tool: 'wsl', running: false }), tool({ tool: 'docker', installed: false })] } })
    await flush()
    expect($('machines-this-tools')).toBe(stamps)
    expect(stamps.dataset.loaded).toBe('true')
    expect($$('machines-this-tools').length).toBe(1)
    expect(visible($('machines-this-tools-hyper-v'))).toBe('Hyper-V')
    expect($('machines-this-tools-reading')).toBeNull()
    // Opacity only (styles.css .pane-fade-in, off under reduced motion): nothing moves.
    expect($('machines-this-tools-hyper-v')?.className).toContain('pane-fade-in')
    expect($('machines-this-tools-wsl')?.dataset.off).toBe('true')
    expect($('machines-this-tools-docker')).toBeNull()
  })

  it('read Not read on the card and in the bar when the call fails, or the bridge has no door for it', async () => {
    install({ tools: 'fail' })
    await mount(page())
    expect(visible($('machines-this-tools-not-read'))).toBe('Not read')
    await openThisBar()
    expect(visible($('machines-bar-tool-not-read'))).toBe('Not read')
    unmount()
    const f = install()
    f.machines.tools.mockImplementation(async () => { throw new Error('x') })
    await mount(page())
    expect(visible($('machines-this-tools-not-read'))).toBe('Not read')
  })

  it('the bar\'s rows: Not running, Not visible, or a pip per VM with the running ones lit (the count past 12)', async () => {
    install({ tools: [tool({ tool: 'hyper-v', count: 3, runningCount: 2 }), tool({ tool: 'wsl', running: false }), tool({ tool: 'docker', counted: false }), tool({ tool: 'podman', count: 20, runningCount: 4 })] })
    await mount(page())
    await openThisBar()
    const pips = [...($('machines-bar-tool-hyper-v-pips')?.querySelectorAll('i') ?? [])].map((i) => i.dataset.on)
    expect(pips).toEqual(['true', 'true', 'false'])
    expect(visible($('machines-bar-tool-wsl'))).toBe('WSL Not running')
    expect(visible($('machines-bar-tool-docker'))).toBe('Docker Not visible')
    expect(visible($('machines-bar-tool-podman'))).toBe('Podman 4 / 20')
  })

  it('the bar reads Reading until the reading lands, then its rows fade in (plan 3.5), as the card\'s stamps do', async () => {
    let answer: (r: unknown) => void = () => {}
    const f = install()
    f.machines.tools.mockImplementation(() => new Promise((r) => { answer = r }))
    await mount(page())
    await openThisBar()
    const rows = $('machines-bar-tool') as HTMLElement
    expect(rows.dataset.loaded).toBe('false')
    expect(rows.className).toContain('min-h-6')
    expect(visible($('machines-bar-tools'))).toBe('VMs and containers Reading')
    answer({ ok: true, reading: { at: 1, tools: [tool({ tool: 'hyper-v' })] } })
    await flush()
    expect($('machines-bar-tool')?.dataset.loaded).toBe('true')
    expect($('machines-bar-tool-reading')).toBeNull()
    expect($('machines-bar-tool-hyper-v')?.className).toContain('pane-fade-in')
  })

  it('a reading that found none installed says None found, not an empty heading (CI run 48151327346, the macOS screen)', async () => {
    install({ tools: [tool({ tool: 'docker', installed: false })] })
    await mount(page())
    await openThisBar()
    expect(visible($('machines-bar-tools'))).toBe('VMs and containers None found')
    expect($('machines-bar-tool-docker')).toBeNull()
  })
})

describe('This computer\'s accounts', () => {
  beforeEach(() => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: '', active: true }, { id: 'p2', name: 'Spare', accountEmail: '', active: true }] as never })
  })

  it('only the accounts signed in here or in use here: one signed out with no session here is not listed or counted; one not read stays; Refresh reads them again', async () => {
    const DAY = 24 * 60 * 60_000
    useAccountProfilesStore.setState({ profiles: [
      { id: 'p1', name: 'Work', accountEmail: '', active: true },
      { id: 'p2', name: 'Spare', accountEmail: '', active: true },
      { id: 'p3', name: 'Old', accountEmail: '', active: true },
      { id: 'p4', name: 'Unread', accountEmail: '', active: true },
    ] as never })
    let p2 = { profileId: 'p2', credentialsMissing: true } as Record<string, unknown>
    const f = install({
      status: thisStatus({}, [heldSession({ kind: 'claude', accountId: 'p3', label: 'app' })]),
      authInfo: async () => [
        { profileId: 'p1', hasRefreshToken: true, refreshTokenExpiresAt: Date.now() + 30 * DAY },
        p2,
        // Signed out, but a session here runs on it: listed.
        { profileId: 'p3', credentialsMissing: true },
      ],
    })
    await mount(page())
    expect(f.authInfo).toHaveBeenCalledWith({ quiet: true })
    expect(visible($('machines-this-accounts'))).toBe('3 accounts')
    await click($('machines-this-accounts'))
    expect($$('machines-bar-accounts-name').map((n) => visible(n)).sort()).toEqual(['Old', 'Unread', 'Work'])
    // The bar's count is the accounts signed in: Old is listed for its session and is known signed out, so it is not counted; Unread is not known, so it is.
    expect(visible($('machines-bar-accounts-count'))).toBe('2 signed in')
    // Signed in is said only of an account known signed in: not of Old (in use, signed out), not of Unread (not known).
    const endOf = (key: string) => $$('machines-bar-accounts-row').find((r) => r.dataset.key === key)?.querySelector('[data-testid="machines-bar-accounts-end"]')
    expect(endOf('claude:p1')?.getAttribute('title')).toBe('Signed in')
    expect(endOf('claude:p3')?.getAttribute('title')).toBeNull()
    expect(endOf('claude:p4')?.getAttribute('title')).toBeNull()
    p2 = { profileId: 'p2', hasRefreshToken: true, refreshTokenExpiresAt: Date.now() + 30 * DAY }
    await click($('machines-refresh'))
    expect(f.authInfo).toHaveBeenCalledTimes(2)
    expect(visible($('machines-this-accounts'))).toBe('4 accounts')
    expect(visible($('machines-bar-accounts-count'))).toBe('3 signed in')
    expect(endOf('claude:p2')?.getAttribute('title')).toBe('Signed in')
  })

  it('a build with no door for the sign-ins, or a read that fails, lists every account as before', async () => {
    install({ status: thisStatus() })
    await mount(page())
    expect(visible($('machines-this-accounts'))).toBe('2 accounts')
    unmount()
    install({ status: thisStatus(), authInfo: async () => { throw new Error('x') } })
    await mount(page())
    expect(visible($('machines-this-accounts'))).toBe('2 accounts')
  })

  it('a count on the card that opens the bar on them; each row has Open in Accounts and never Sign out', async () => {
    install({ status: thisStatus({}, [heldSession({ kind: 'claude', accountId: 'p1', label: 'app' })]) })
    await mount(page())
    expect(visible($('machines-this-accounts'))).toBe('2 accounts')
    await click($('machines-this-accounts'))
    expect($('machines-bar-accounts-toggle')?.getAttribute('aria-expanded')).toBe('true')
    expect(visible($('machines-bar-accounts-count'))).toBe('2 signed in')
    const names = $$('machines-bar-accounts-name').map((n) => visible(n))
    expect([...names].sort()).toEqual(['Spare', 'Work'])
    const work = $$('machines-bar-accounts-row').find((r) => r.dataset.key === 'claude:p1')
    expect(visible(work?.querySelector('[data-testid="machines-bar-accounts-in-use"]'))).toBe('1')
    expect($$('machines-bar-accounts-in-use')).toHaveLength(1)
    for (const trigger of $$('machines-bar-accounts-row-menu')) {
      await click(trigger)
      expect($('machines-bar-accounts-row-menu-open-in-accounts')).toBeTruthy()
      expect($('machines-bar-accounts-row-menu-sign-out')).toBeNull()
      await key($('machines-bar-accounts-row-menu-menu'), 'Escape')
    }
  })

  it('Open in Accounts opens the Accounts page on that account; the section\'s menu opens it', async () => {
    install()
    const seen: unknown[] = []
    const on = (e: Event) => seen.push((e as CustomEvent).detail)
    window.addEventListener('app:openAccounts', on)
    await mount(page())
    await click($('machines-this-accounts'))
    const at = $$('machines-bar-accounts-row').findIndex((r) => r.dataset.key === 'claude:p1')
    await click(await pick($$('machines-bar-accounts-row-menu')[at], 'open-in-accounts'))
    await click(await pick($('machines-bar-accounts-menu'), 'open-accounts'))
    window.removeEventListener('app:openAccounts', on)
    expect(seen).toEqual([{ providerId: 'claude', accountId: 'p1' }, null])
  })
})

describe('this computer\'s name on its card (2.1.3-beta.45)', () => {
  const settings = async (localMachineName: string) => {
    const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, localMachineName }, isLoaded: true })
  }
  afterEach(() => settings(''))

  it('is the card\'s name, with This computer under it', async () => {
    await settings('  STUDIO-PC ')
    install()
    await mount(page())
    expect(visible($('machines-this-name'))).toBe('STUDIO-PC')
    expect(visible($('machines-this-is'))).toBe('This computer')
  })

  it('leaves the card as it was where no name is given', async () => {
    await settings('')
    install()
    await mount(page())
    expect(visible($('machines-this-name'))).toBe('This computer')
    expect($('machines-this-is')).toBeNull()
  })
})
