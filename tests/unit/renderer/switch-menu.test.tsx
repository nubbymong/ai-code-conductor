// @vitest-environment jsdom
//
// Switch account is one list (2.1.3-beta.44, lane b44switch; the approved
// drawing "Switch account" v4): it opens at what opened it, holds every
// account in the two groups it had, moves with the keys, gives the focus back
// to where it came from, switches only on a press made inside it, and shows
// more above and below with chevrons, never a scrollbar.
//
// PURE: the real list, stores and switch over the owner's seed; a fake
// window.electronAPI answers the reads; nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: vi.fn(), clearSpawned: vi.fn(), hasSpawned: vi.fn(() => false), markSpawned: vi.fn(),
}))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ markSessionForResumePicker: vi.fn(), shouldUseResumePicker: vi.fn(() => false) }))
// What runs in a tab, as the switch reads it.
const h = vi.hoisted(() => ({ sign: { kind: 'live', working: false, background: 0, screen: true } }))
vi.mock('../../../src/renderer/lib/sessionSign', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/renderer/lib/sessionSign')>()), readSign: () => h.sign }))

const { NOW, ownerSeed, pid } = await import('./fixtures/accounts-page-seeds')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { endHush, openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { resetHostAccountsStore, useHostAccountsStore, SIGN_IN_END_GRACE_MS } = await import('../../../src/renderer/stores/hostAccountsStore')
const { listenGoToSession } = await import('../../../src/renderer/lib/goToSession')
const { useSwitchChoiceStore, cancelSwitchWait } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { default: HostSignInNotice } = await import('../../../src/renderer/components/HostSignInNotice')

const SEED = ownerSeed()
const W = pid('w0rk')
const tab: Session = {
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: '', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', profileId: W,
}

let profiles = SEED.profiles.list
let container: HTMLDivElement
let root: Root
const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const list = () => byTest('switch-list')
const rows = () => [...document.body.querySelectorAll<HTMLElement>('.sw-row')]
const names = () => rows().map((r) => r.querySelector('[data-testid="switch-row-name"]')!.textContent)
const row = (name: string) => rows().find((r) => r.querySelector('[data-testid="switch-row-name"]')!.textContent === name)!
const focused = () => (document.activeElement as HTMLElement | null)?.querySelector('[data-testid="switch-row-name"]')?.textContent
const door = () => byTest('door')!
const account = () => useSessionStore.getState().getSession('sess-1')?.profileId
const live = () => useSessionStore.getState().getSession('sess-1')!
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const work = (working: boolean, background = 0) => { h.sign = { kind: 'live', working, background, screen: true } }
/** The tab is on a conversation the app can resume. */
const onConversation = () => { (window as any).electronAPI.logsdb.getResumeTarget = vi.fn(async () => ({ uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/work' })) }
const ask = () => byTest('switch-ask')
const buttons = () => [...ask()!.querySelectorAll('button')].map((b) => b.textContent)
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve() })
}
/** Past the time presses are ignored for after the content changed. */
const later = () => { vi.setSystemTime(Date.now() + 500) }
async function press(el: Element): Promise<void> {
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
async function key(k: string, el: EventTarget = document.activeElement ?? document.body): Promise<void> {
  await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
}
async function open(keys = false, over: Partial<Session> = {}): Promise<void> {
  useSessionStore.setState({ sessions: [{ ...tab, ...over }], activeSessionId: 'sess-1' })
  await act(async () => { root.render(<><button data-testid="door" data-switch-door="strip-sess-1">door</button><button data-testid="elsewhere">elsewhere</button><SwitchMenuHost notice={null} /></>) })
  door().focus()
  await act(async () => { openSwitchMenu('sess-1', 'strip', door(), keys) })
  await settle()
  later()
}

beforeEach(() => {
  endHush()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  h.sign = { kind: 'live', working: false, background: 0, screen: true }
  useTabLinkStore.setState({ links: {} } as never)
  forgetSwitchListReads()
  forgetAccountsKeptSessions()
  resetHostAccountsStore()
  useSwitchMenuStore.getState().close()
  profiles = SEED.profiles.list
  ;(window as any).electronAPI = {
    pty: { kill: vi.fn() },
    session: { save: vi.fn(async () => true) },
    logsdb: { getResumeTarget: vi.fn(async () => null) },
    accountProfiles: { authInfo: vi.fn(async () => Object.values(SEED.profiles.auth)), refreshIdentity: vi.fn(async () => ({ email: 'c***@example.net' })), list: vi.fn(async () => profiles) },
    accountUsage: { lastKnown: vi.fn(async () => Object.values(SEED.profiles.usage)), fetchOne: vi.fn(async () => null) },
    accounts: { usageHistory: vi.fn(async () => []), sessions: vi.fn(async () => []) },
    machines: { remote: { sessions: vi.fn(async () => ({ machines: [] })), onAccountsChanged: vi.fn(() => () => {}) } },
  }
  useAccountProfilesStore.setState({ profiles })
  useProviderAccountsStore.setState({ snapshot: SEED.accounts, loaded: true } as never)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  cancelSwitchWait('sess-1')
  useSwitchChoiceStore.setState({ request: null, work: null })
  useSwitchMenuStore.getState().close()
  act(() => { root.unmount() })
  container.remove()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the one list', () => {
  it('every account in the two groups, the column heads over the first, the current ticked, no second list', async () => {
    await open()
    expect(list()!.getAttribute('data-from')).toBe('strip')
    expect(names()).toEqual(['Research', 'Family', 'Personal', 'Hobby', 'Studio', 'Lab', 'Client A', 'Client C', 'Teaching', 'Work'])
    expect([...list()!.querySelectorAll('.sw-gh')].map((h) => h.textContent)).toEqual(['Not in useUsed this weekResets in', 'In use'])
    expect(rows().filter((r) => r.getAttribute('aria-current') === 'true').map((r) => r.getAttribute('data-row'))).toEqual([W])
    expect(list()!.textContent).not.toContain('Other accounts')
    expect(byTest('switch-account-dialog')).toBeNull()
  })

  it('a second door takes the list: there is only one', async () => {
    await open()
    await act(async () => { openSwitchMenu('sess-1', 'card', door(), false) })
    await settle()
    expect(document.body.querySelectorAll('[data-testid="switch-list"]')).toHaveLength(1)
    expect(list()!.getAttribute('data-from')).toBe('card')
  })

  it('opened by a key, the first account that can be chosen has the keys; the arrows wrap, Home, End and a first letter move; Escape gives the focus back', async () => {
    await open(true)
    expect(focused()).toBe('Research')
    await key('ArrowDown'); expect(focused()).toBe('Family')
    await key('ArrowUp'); await key('ArrowUp'); expect(focused()).toBe('Work')
    await key('Home'); expect(focused()).toBe('Research')
    await key('End'); expect(focused()).toBe('Work')
    await key('l'); expect(focused()).toBe('Lab')
    await key('c'); expect(focused()).toBe('Client A')
    await key('c'); expect(focused()).toBe('Client C')
    await key('Escape')
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(door())
    expect(account()).toBe(W)
  })

  it('opened by a press, the keys are still the list\'s', async () => {
    await open()
    await key('ArrowDown')
    expect(focused()).toBe('Research')
  })

  it('a press on an account switches to it and the list goes, the focus back on its door', async () => {
    await open()
    await press(row('Lab'))
    expect(account()).toBe(pid('l4b'))
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(door())
  })

  it('a press within 400 ms of the list appearing under the pointer takes nothing', async () => {
    await open()
    vi.setSystemTime(Date.now() - 300)
    await press(row('Lab'))
    expect(account()).toBe(W)
    later()
    await press(row('Lab'))
    expect(account()).toBe(pid('l4b'))
  })

  it('figures that arrive late move the rows: a press on what has just moved under the pointer takes nothing', async () => {
    let answer: (v: unknown) => void = () => {}
    ;(window as any).electronAPI.accountUsage.lastKnown = vi.fn(() => new Promise((r) => { answer = r }))
    await open()
    const before = names()
    await act(async () => { answer(Object.values(SEED.profiles.usage)) })
    await settle()
    expect(names()).not.toEqual(before)
    // What now stands where another row stood.
    const moved = rows().find((r, i) => r.getAttribute('data-action') === 'switch' && names()[i] !== before[i])!
    await press(moved)
    expect(account()).toBe(W)
    later()
    await press(moved)
    expect(account()).toBe(moved.getAttribute('data-row'))
  })

  /** A door that opens the list by its own press, and something where the list stands. */
  async function mountDoor(under: () => void = () => {}): Promise<void> {
    useSessionStore.setState({ sessions: [tab], activeSessionId: 'sess-1' })
    await act(async () => { root.render(<><button data-testid="door" data-switch-door="strip-sess-1" onClick={(e) => openSwitchMenu('sess-1', 'strip', e.currentTarget, false)}>door</button><button data-testid="under" onClick={under}>under</button><SwitchMenuHost notice={null} /></>) })
  }

  it('a double press on a door opens the list and leaves it open; a press on the door later closes it', async () => {
    await mountDoor()
    await press(door())
    vi.setSystemTime(Date.now() + 100)
    await press(door())
    expect(list()).not.toBeNull()
    later()
    await press(door())
    expect(list()).toBeNull()
  })

  it('the second press of a double press on a row takes nothing where the list stood', async () => {
    const under = vi.fn()
    await mountDoor(under)
    await press(door())
    later()
    await press(row('Lab'))
    expect(list()).toBeNull()
    await press(byTest('under')!)
    expect(under).not.toHaveBeenCalled()
    later()
    await press(byTest('under')!)
    expect(under).toHaveBeenCalledTimes(1)
  })

  it('a press on the tab\'s own account, and on one that cannot be chosen, does nothing; its reason shows beside it', async () => {
    await open()
    await press(row('Work'))
    await press(row('Teaching'))
    expect(account()).toBe(W)
    expect(list()).not.toBeNull()
    expect(row('Teaching').getAttribute('aria-disabled')).toBe('true')
    await act(async () => { row('Teaching').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(byTest('switch-row-reason')!.textContent).toBe('Inactive')
  })

  it('the reason of the row the keys are on stays through a scroll and the pointer leaving, while the row is in view', async () => {
    await open(true)
    const stands = (el: Element, top: number, bottom: number) => {
      el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 200, width: 200, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    }
    const reason = () => byTest('switch-row-reason')?.textContent ?? null
    const scrolled = async () => { await act(async () => { byTest('switch-list-rows')!.dispatchEvent(new Event('scroll')) }) }
    const left = async () => { await act(async () => { list()!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) }) }
    stands(byTest('switch-list-rows')!, 0, 300)
    stands(row('Teaching'), 40, 70)
    await act(async () => { row('Teaching').focus() })
    expect(reason()).toBe('Inactive')
    await scrolled()
    expect(reason()).toBe('Inactive')
    // The pointer passes over another row and leaves the list.
    await act(async () => { row('Lab').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(reason()).toBeNull()
    await left()
    expect(reason()).toBe('Inactive')
    stands(row('Teaching'), 400, 430)
    await scrolled()
    expect(reason()).toBeNull()
  })

  it('Enter or Space held down presses nothing again (the key that opened the list is not a choice)', async () => {
    await open(true)
    const at = document.activeElement!
    const down = async (key: string, repeat: boolean) => {
      const e = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true })
      await act(async () => { at.dispatchEvent(e) })
      return e.defaultPrevented
    }
    for (const k of ['Enter', ' ']) {
      expect(await down(k, false)).toBe(false)
      expect(await down(k, true)).toBe(true)
    }
    // (A held arrow goes on moving.)
    await down('ArrowDown', true)
    expect(document.activeElement).not.toBe(at)
  })

  it('a press outside closes it and switches nothing; a press on its own door closes it too', async () => {
    await open()
    await act(async () => { byTest('elsewhere')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })) })
    expect(list()).toBeNull()
    expect(account()).toBe(W)
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    later()
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    expect(list()).toBeNull()
  })

  /** Something under the pointer that would act on any part of a press (a terminal pastes on a right-click). */
  function terminal(): { el: HTMLElement; heard: string[] } {
    const el = document.createElement('div')
    const heard: string[] = []
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu']) el.addEventListener(t, () => heard.push(t))
    document.body.appendChild(el)
    return { el, heard }
  }
  /** A press on `el` as a browser on Windows sends it: the left button (0) or the right (2). */
  async function pressOn(el: Element, button: 0 | 2): Promise<void> {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', button === 2 ? 'contextmenu' : 'click']) {
      await act(async () => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button, detail: 1 })) })
    }
    // The press is over once its last event is done.
    await flush(10)
  }

  it.each([['left', 0], ['right', 2]] as const)('a %s press outside closes the list and reaches nothing under it', async (_word, button) => {
    const under = terminal()
    await open()
    await pressOn(under.el, button)
    expect(list()).toBeNull()
    expect(under.heard).toEqual([])
    expect(account()).toBe(W)
    // The next press is its own.
    await pressOn(under.el, button)
    expect(under.heard).not.toEqual([])
  })

  it.each([['left', 0], ['right', 2]] as const)('a %s press outside the question is its Cancel and reaches nothing under it', async (_word, button) => {
    onConversation()
    const under = terminal()
    await open()
    await press(row('Lab'))
    later()
    await pressOn(under.el, button)
    expect(list()).toBeNull()
    expect(useSwitchChoiceStore.getState().request).toBeNull()
    expect(under.heard).toEqual([])
    expect(account()).toBe(W)
  })

  it.each([['left', 0], ['right', 2]] as const)('in the first 400 ms a %s press outside closes nothing and still reaches nothing under it', async (_word, button) => {
    const under = terminal()
    await open()
    vi.setSystemTime(Date.now() - 300)
    await pressOn(under.el, button)
    expect(list()).not.toBeNull()
    expect(under.heard).toEqual([])
    later()
    await pressOn(under.el, button)
    expect(list()).toBeNull()
    expect(under.heard).toEqual([])
  })

  it('a press on its own door is the door\'s: it reaches it, and the door closes the list', async () => {
    await mountDoor()
    await press(door())
    later()
    await pressOn(door(), 0)
    expect(list()).toBeNull()
    later()
    await pressOn(door(), 0)
    expect(list()).not.toBeNull()
  })

  it('a long list: chevrons at its edges, and no scrollbar', async () => {
    await open()
    const box = list()!.querySelector<HTMLElement>('.sw-scroll')!
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 200 })
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 600 })
    await act(async () => { box.dispatchEvent(new Event('scroll')) })
    expect(byTest('list-edge-down')!.getAttribute('aria-label')).toBe('Show the accounts below')
    expect(byTest('list-edge-up')).toBeNull()
    box.scrollTop = 100
    await act(async () => { box.dispatchEvent(new Event('scroll')) })
    expect(byTest('list-edge-up')!.getAttribute('aria-label')).toBe('Show the accounts above')
  })

  it('two accounts of one name are told apart by their address, the full one on a hover', async () => {
    // The name the list leads with is the identity's (the Accounts page's).
    useProviderAccountsStore.setState({ snapshot: { ...SEED.accounts, identities: SEED.accounts.identities.map((i) => (i.friendlyName === 'Lab' ? { ...i, friendlyName: 'Studio' } : i)) } } as never)
    await open()
    const addresses = rows().map((r) => r.querySelector('.sw-addr')?.getAttribute('title')).filter(Boolean)
    expect(addresses.sort()).toEqual(['l***@example.io', 's***@example.com'])
  })
})

describe('the one panel', () => {
  it('running work and a conversation are asked together, with one press for each answer', async () => {
    onConversation()
    work(true, 2)
    await open()
    await press(row('Lab'))
    expect(document.querySelectorAll('[data-testid="switch-ask"]')).toHaveLength(1)
    expect(byTest('switch-ask-title')!.textContent).toBe('Switch to Lab?')
    expect(byTest('switch-ask-work-line')!.textContent).toBe('Work is still running')
    expect(byTest('switch-ask-work-tasks')!.textContent).toBe('2 background tasks')
    expect(buttons()).toEqual(['Wait for it', 'Switch now', 'Cancel', 'New conversation', 'Carry conversation'])
    expect(byTest('switch-when-wait')!.getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(byTest('switch-ask-carry'))
    // The second half of a double press takes nothing.
    await press(byTest('switch-ask-carry')!)
    expect(account()).toBe(W)
    expect(ask()).not.toBeNull()
    later()
    await press(byTest('switch-when-now')!)
    await press(byTest('switch-ask-carry')!)
    expect(account()).toBe(pid('l4b'))
    expect(list()).toBeNull()
  })

  it('Cancel returns to the list, on the row that was picked, and nothing changes', async () => {
    onConversation()
    await open()
    await press(row('Lab'))
    expect(byTest('switch-ask-work')).toBeNull()
    expect(buttons()).toEqual(['Cancel', 'New conversation', 'Carry conversation'])
    later()
    await press(byTest('switch-ask-cancel')!)
    expect(ask()).toBeNull()
    expect(focused()).toBe('Lab')
    expect(account()).toBe(W)
    expect(useSwitchChoiceStore.getState().request).toBeNull()
  })

  it('the keys move among its buttons, and Escape is its Cancel', async () => {
    onConversation()
    await open()
    await press(row('Lab'))
    await key('ArrowRight'); expect(document.activeElement).toBe(byTest('switch-ask-cancel'))
    await key('ArrowLeft'); expect(document.activeElement).toBe(byTest('switch-ask-carry'))
    await key('Escape')
    expect(ask()).toBeNull()
    expect(list()).not.toBeNull()
    expect(account()).toBe(W)
  })

  it('a new conversation reads 0 and the tab reads restarting until its new run answers', async () => {
    onConversation()
    await open(false, { contextPercent: 40, inputTokens: 90_000, contextWindowSize: 1_000_000 })
    await press(row('Lab'))
    later()
    await press(byTest('switch-ask-new')!)
    expect(account()).toBe(pid('l4b'))
    expect([live().contextPercent, live().inputTokens, live().contextWindowSize]).toEqual([0, 0, 1_000_000])
    expect(useTabLinkStore.getState().links['sess-1']).toBe('restarting')
  })

  it('the work ends while the panel asks: its part about the work goes, the conversation stays asked', async () => {
    onConversation()
    work(true)
    await open()
    await press(row('Lab'))
    expect(byTest('switch-ask-work')).not.toBeNull()
    work(false)
    await flush(20_000)
    expect(byTest('switch-ask-work')).toBeNull()
    expect(buttons()).toEqual(['Cancel', 'New conversation', 'Carry conversation'])
    expect(account()).toBe(W)
    later()
    await press(byTest('switch-ask-carry')!)
    expect(account()).toBe(pid('l4b'))
  })

  it('the part about the work goes under the pointer: a press right after it takes nothing', async () => {
    onConversation()
    work(true)
    await open()
    await press(row('Lab'))
    later()
    work(false)
    for (let i = 0; i < 100 && byTest('switch-ask-work'); i++) await flush(100)
    expect(buttons()).toEqual(['Cancel', 'New conversation', 'Carry conversation'])
    await press(byTest('switch-ask-carry')!)
    expect(account()).toBe(W)
    later()
    await press(byTest('switch-ask-carry')!)
    expect(account()).toBe(pid('l4b'))
  })

  it('work that starts again while the panel asks brings its part back: presses wait 400 ms, and the Switch now chosen before is not taken for it', async () => {
    onConversation()
    work(true)
    await open()
    await press(row('Lab'))
    later()
    await press(byTest('switch-when-now')!)
    work(false)
    for (let i = 0; i < 100 && byTest('switch-ask-work'); i++) await flush(100)
    later()
    work(true, 2)
    for (let i = 0; i < 100 && !byTest('switch-ask-work'); i++) await flush(100)
    expect(byTest('switch-ask-work-tasks')?.textContent).toBe('2 background tasks')
    expect(byTest('switch-when-wait')!.getAttribute('aria-checked')).toBe('true')
    await press(byTest('switch-ask-carry')!)
    expect(ask()).not.toBeNull()
    later()
    await press(byTest('switch-ask-carry')!)
    // It waits for the new work, ending nothing.
    expect(account()).toBe(W)
    expect(useSwitchChoiceStore.getState().waiting['sess-1']).toBe(pid('l4b'))
  })

  it('the question turns to another account under the pointer: a press right after it takes nothing', async () => {
    onConversation()
    await open()
    await press(row('Lab'))
    later()
    const proceed = vi.fn()
    await act(async () => { useSwitchChoiceStore.getState().ask({ sessionId: 'sess-1', toId: pid('cl1entc'), proceed }) })
    await settle()
    expect(byTest('switch-ask-title')!.textContent).toBe('Switch to Client C?')
    await press(byTest('switch-ask-carry')!)
    expect(proceed).not.toHaveBeenCalled()
    later()
    await press(byTest('switch-ask-carry')!)
    expect(proceed).toHaveBeenCalledWith(true)
  })

  it('with no conversation to decide on, the work\'s end switches by itself', async () => {
    work(true)
    await open()
    await press(row('Lab'))
    expect(buttons()).toEqual(['Cancel', 'Wait for it', 'Switch now'])
    work(false)
    await flush(20_000)
    expect(account()).toBe(pid('l4b'))
    expect(list()).toBeNull()
  })

  it('a switch that waits shows on its row, with the arrow and Cancel, and a press there ends the wait', async () => {
    work(true)
    await open()
    await press(row('Lab'))
    later()
    await press(byTest('switch-ask-wait')!)
    expect(list()).toBeNull()
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    later()
    expect(row('Lab').getAttribute('data-action')).toBe('waiting')
    expect(row('Lab').querySelector('[data-tick]')!.getAttribute('data-tick')).toBe('to')
    expect(byTest(`switch-row-${pid('l4b')}-action`)!.textContent).toBe('Cancel')
    await press(row('Lab'))
    expect(useSwitchChoiceStore.getState().waiting['sess-1']).toBeUndefined()
    expect(row('Lab').getAttribute('data-action')).toBe('switch')
    work(false)
    await flush(20_000)
    expect(account()).toBe(W)
  })

  /** A wait for a running turn, then the list again. */
  async function listOfAWait(): Promise<void> {
    work(true)
    await open()
    await press(row('Lab'))
    later()
    await press(byTest('switch-ask-wait')!)
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    later()
  }
  const saidAtTheHead = () => byTest('switch-wait-why')?.textContent

  it('the head of the list says what the wait is for, as the work changes, and only while a switch waits', async () => {
    await open()
    expect(saidAtTheHead()).toBeUndefined()
    expect(byTest('switch-wait-now')).toBeNull()
    await act(async () => { useSwitchMenuStore.getState().close() })
    await listOfAWait()
    expect(saidAtTheHead()).toBe('Waiting: the current reply')
    expect(byTest('switch-wait-now')!.textContent).toBe('Switch now')
    work(false, 5)
    await flush(4000)
    expect(saidAtTheHead()).toBe('Waiting: 5 background tasks')
    await press(row('Lab'))
    expect(saidAtTheHead()).toBeUndefined()
    expect(byTest('switch-wait-now')).toBeNull()
  })

  it('the head\'s Switch now is red where it ends what is waited for, and plain where another tab\'s question holds the switch', async () => {
    await listOfAWait()
    const red = () => byTest('switch-wait-now')!.classList.contains('sw-btn--danger')
    for (const hold of [5, 'turn', 'question', 'link', 'switch'] as const) {
      await act(async () => { useSwitchChoiceStore.setState({ waitingFor: { 'sess-1': hold } }) })
      expect(red(), String(hold)).toBe(hold !== 'switch')
      expect(byTest('switch-wait-now')!.classList.contains('sw-btn')).toBe(true)
    }
  })

  it('Switch now at the head of the list switches at once and the list goes', async () => {
    await listOfAWait()
    await press(byTest('switch-wait-now')!)
    expect(account()).toBe(pid('l4b'))
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(door())
    expect(useSwitchChoiceStore.getState().waiting).toEqual({})
  })

  it('the keys reach Switch now above the accounts, by Up from the first of them and by Home; Down from the list itself goes to the first account, as with no wait', async () => {
    await listOfAWait()
    const head = () => byTest('switch-wait-now')
    // Opened by a press: the list itself has the focus.
    expect(document.activeElement).toBe(list())
    await key('ArrowDown')
    const first = focused()
    expect(first).toBe(names()[0])
    await key('ArrowUp')
    expect(document.activeElement).toBe(head())
    await key('ArrowDown')
    expect(focused()).toBe(first)
    await key('Home')
    expect(document.activeElement).toBe(head())
    await key('ArrowDown')
    expect(focused()).toBe(first)
    await key('Home')
    // Enter is the button's own: the list takes nothing of it.
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    await act(async () => { head()!.dispatchEvent(enter) })
    expect(enter.defaultPrevented).toBe(false)
    await press(head()!)
    expect(account()).toBe(pid('l4b'))
  })

  it('a question the tab raises while no list is up opens the list there, while the tab is shown', async () => {
    onConversation()
    useSessionStore.setState({ sessions: [tab], activeSessionId: 'sess-1' })
    await act(async () => { root.render(<><button data-testid="door" data-switch-door="strip-sess-1">door</button><SwitchAccountTabHost sessionId="sess-1" shown /><SwitchMenuHost notice={null} /></>) })
    await act(async () => { useSwitchChoiceStore.getState().ask({ sessionId: 'sess-1', toId: pid('l4b'), proceed: () => {} }) })
    await settle()
    expect(byTest('switch-ask-title')!.textContent).toBe('Switch to Lab?')
    await key('Escape')
    expect(list()).toBeNull()
    expect(useSwitchChoiceStore.getState().request).toBeNull()
  })
})

describe('where the list stands and how high it may be', () => {
  const box = (el: Element, r: { left: number; top: number; width: number; height: number }) => {
    el.getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => r }) as DOMRect
  }
  const cap = () => list()!.style.getPropertyValue('--cap')

  it('under the header\'s account, its height stopping above the status line; above the status line\'s account under the header', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1500 })
    useSessionStore.setState({ sessions: [tab], activeSessionId: 'sess-1' })
    await act(async () => { root.render(<><div data-testid="session-header" /><button data-switch-door="head-sess-1">head</button><button data-switch-door="strip-sess-1">door</button><SwitchMenuHost notice={null} /></>) })
    const head = document.querySelector('[data-switch-door="head-sess-1"]')!
    const strip = document.querySelector('[data-switch-door="strip-sess-1"]')!
    box(document.querySelector('[data-testid="session-header"]')!, { left: 296, top: 80, width: 1200, height: 34 })
    box(head, { left: 1180, top: 86, width: 60, height: 20 })
    box(strip, { left: 308, top: 877, width: 60, height: 20 })
    await act(async () => { openSwitchMenu('sess-1', 'head', head as HTMLElement, false) })
    await settle()
    expect(list()!.style.top).toBe('112px')
    // The status line's top, less the margin, the header's foot and the gap.
    expect(cap()).toBe(`${877 - 10 - 106 - 6 - 2}px`)
    await act(async () => { useSwitchMenuStore.getState().close() })
    await act(async () => { openSwitchMenu('sess-1', 'strip', strip as HTMLElement, false) })
    await settle()
    expect(list()!.style.bottom).toBe(`${900 - 877 + 6}px`)
    expect(cap()).toBe(`${877 - 6 - 114 - 10 - 2}px`)
  })
})

describe('Sign in from the list, on this computer', () => {
  const C = pid('cl1entc')

  /** The list, open at its door, with the app root's host (it runs what a sign-in ends in). */
  async function mount(): Promise<void> {
    useSessionStore.setState({ sessions: [tab], activeSessionId: 'sess-1' })
    await act(async () => { root.render(<><button data-testid="door" data-switch-door="strip-sess-1">door</button><HostSignInNotice /></>) })
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    later()
  }

  async function signIn(): Promise<void> {
    await mount()
    await press(row('Client C'))
  }

  // The tab's one waiting record (hostAccountsStore), the same a sign-in on a machine has.
  const waiting = () => useHostAccountsStore.getState().waiting
  const signInTab = () => useSessionStore.getState().sessions.find((x) => x.signInAgain === true)!
  /** The account's sign-in on disk, as main reads it. */
  const stamps = (read: () => { ok: boolean; stamp: string | null; signedIn: boolean; identityBehind?: boolean }) => {
    ;(window as any).electronAPI.accountProfiles.credentialStamp = vi.fn(async () => read())
    ;(window as any).electronAPI.accountProfiles.refreshIdentity = vi.fn(async () => null)
  }
  const nothingGoesOn = async () => {
    await flush(20_000)
    expect(account()).not.toBe(C)
    expect(waiting()).toEqual([])
    expect(useHostAccountsStore.getState().runs).toEqual([])
  }

  // The newest choice on a tab ends everything before it (a pick, then Sign in on another account).
  const identity = () => (window as any).electronAPI.accountProfiles.refreshIdentity as ReturnType<typeof vi.fn>
  /** The sign-in stays open until `signInEnds`. */
  const stillSigningIn = () => { identity().mockImplementation(async () => null) }
  const signInEnds = async () => {
    identity().mockImplementation(async () => ({ email: 'c***@example.net' }))
    await flush(5000)
  }
  /** main's answer about the tab's conversation, held until it is called. */
  function heldRead(): (v: unknown) => void {
    let answer: (v: unknown) => void = () => {}
    ;(window as any).electronAPI.logsdb.getResumeTarget.mockImplementationOnce(() => new Promise((r) => { answer = r }))
    return (v) => answer(v)
  }

  it('Sign in takes the place of a pick main has not answered: the tab stays until that sign-in ends, then goes to that account', async () => {
    stillSigningIn()
    const answer = heldRead()
    await mount()
    await press(row('Lab'))
    later()
    await press(row('Client C'))
    await act(async () => { answer(null) })
    await settle()
    expect(account()).toBe(W)
    await signInEnds()
    expect(account()).toBe(C)
  })

  it('Sign in takes the place of a question still being read: no question for the earlier pick stands behind the sign-in', async () => {
    stillSigningIn()
    work(true)
    const answer = heldRead()
    await mount()
    await press(row('Lab'))
    later()
    await press(row('Client C'))
    await act(async () => { answer(null) })
    await settle()
    expect(useSwitchChoiceStore.getState().work).toBeNull()
    expect(account()).toBe(W)
    work(false)
    await signInEnds()
    expect(account()).toBe(C)
  })

  it('Sign in takes the place of a switch that waits: the work ends and nothing moves until the sign-in has ended', async () => {
    stillSigningIn()
    work(true)
    await mount()
    await press(row('Lab'))
    later()
    await press(byTest('switch-ask-wait')!)
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    later()
    await press(row('Client C'))
    work(false)
    await flush(20_000)
    expect(account()).toBe(W)
    await signInEnds()
    expect(account()).toBe(C)
  })

  it('opens the sign-in the app has for it, and once signed in the session goes on to that account by itself', async () => {
    await signIn()
    expect(signInTab().profileId).toBe(C)
    expect(list()).toBeNull()
    expect(waiting()).toMatchObject([{ sessionId: 'sess-1', signInTabId: signInTab().id, did: '', profileId: C, mode: 'pick' }])
    expect(account()).toBe(W)
    // Opened again while it signs in: its row has the arrow, as where the tab goes next.
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    expect(row('Client C').querySelector('[data-tick]')!.getAttribute('data-tick')).toBe('to')
    await key('Escape')
    await flush(5000)
    expect(account()).toBe(C)
    expect(waiting()).toEqual([])
  })

  it('a sign-in that ends as another account moves nothing; the right account, signed in after it, does', async () => {
    let onDisk: 'nothing' | 'other' | 'right' = 'nothing'
    stamps(() => ({ ok: true, stamp: onDisk === 'nothing' ? null : onDisk, signedIn: onDisk !== 'nothing' }))
    ;(window as any).electronAPI.accountProfiles.refreshIdentity = vi.fn(async () => ({ email: 'c***@example.net', otherAccount: onDisk === 'other' }))
    await signIn()
    onDisk = 'other'
    await flush(12_000)
    expect(account()).toBe(W)
    expect(waiting()).toHaveLength(1)
    onDisk = 'right'
    await flush(12_000)
    expect(account()).toBe(C)
    expect(waiting()).toEqual([])
  })

  it('where two accounts share the name, the sign-in tab is named by the address', async () => {
    useProviderAccountsStore.setState({ snapshot: { ...SEED.accounts, identities: SEED.accounts.identities.map((i) => (i.friendlyName === 'Client C' ? { ...i, friendlyName: 'Client A' } : i)) } } as never)
    useSessionStore.setState({ sessions: [tab], activeSessionId: 'sess-1' })
    await act(async () => { root.render(<HostSignInNotice />) })
    await act(async () => { openSwitchMenu('sess-1', 'strip', null, false) })
    await settle()
    later()
    const out = rows().find((r) => r.getAttribute('data-row') === C)!
    const address = out.querySelector('.sw-addr')!.getAttribute('title')
    expect(address).toBeTruthy()
    await press(out)
    expect(signInTab().label).toBe(`Sign in: ${address}`)
  })

  it('the sign-in tab still in front as it ends: the session comes forward again, to ask what a pick asks', async () => {
    const off = listenGoToSession(() => {})
    onConversation()
    await signIn()
    expect(useSessionStore.getState().activeSessionId).toBe(signInTab().id)
    await flush(5000)
    expect(useSwitchChoiceStore.getState().request).toMatchObject({ sessionId: 'sess-1', toId: C, afterSignIn: true })
    expect(useSessionStore.getState().activeSessionId).toBe('sess-1')
    off()
  })

  /** The sign-in tab closed, and the watch's next look (well inside the grace). */
  const closeSignInTab = async () => {
    await act(async () => { useSessionStore.getState().removeSession(signInTab().id) })
    await flush(5000)
  }

  it('a sign-in tab closed with nothing signed in lets the record go at the last look, and the arrow goes', async () => {
    stamps(() => ({ ok: true, stamp: null, signedIn: false }))
    await signIn()
    await closeSignInTab()
    expect(waiting()).toEqual([])
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    expect(row('Client C').querySelector('[data-tick]')!.getAttribute('data-tick')).not.toBe('to')
    await nothingGoesOn()
  })

  it('a sign-in half written as its tab closed keeps the record for the grace: the next read can still end it well', async () => {
    let written = false
    stamps(() => ({ ok: true, stamp: written ? 'after' : null, signedIn: written, identityBehind: written }))
    await signIn()
    written = true
    await closeSignInTab()
    expect(waiting()).toHaveLength(1)
    await flush(SIGN_IN_END_GRACE_MS)
    await nothingGoesOn()
  })

  it('where the stamp cannot be read, the record stays for the grace, as before', async () => {
    stamps(() => ({ ok: false, stamp: null, signedIn: false }))
    await signIn()
    await closeSignInTab()
    expect(waiting()).toHaveLength(1)
    await flush(SIGN_IN_END_GRACE_MS)
    await nothingGoesOn()
  })

  it('a sign-in tab closed as soon as it signed in still goes on, after the last look', async () => {
    let stamp = 'before'
    ;(window as any).electronAPI.accountProfiles.credentialStamp = vi.fn(async () => ({ stamp, signedIn: true }))
    await signIn()
    stamp = 'after'
    await act(async () => { useSessionStore.getState().removeSession(signInTab().id) })
    expect(waiting()).toHaveLength(1)
    await flush(5000)
    expect(account()).toBe(C)
    expect(waiting()).toEqual([])
  })

  it('the waiting tab closed lets the record go', async () => {
    await signIn()
    await act(async () => { useSessionStore.getState().removeSession('sess-1') })
    await settle()
    expect(waiting()).toEqual([])
    await flush(20_000)
    expect(useHostAccountsStore.getState().runs).toEqual([])
    expect(useSessionStore.getState().getSession('sess-1')).toBeUndefined()
  })

  it('a newer pick takes its place, also one that waits: the record goes, and the sign-in then moves nothing', async () => {
    await signIn()
    work(true)
    await act(async () => { openSwitchMenu('sess-1', 'strip', door(), false) })
    await settle()
    later()
    await press(row('Lab'))
    expect(waiting()).toEqual([])
    later()
    await press(byTest('switch-ask-wait')!)
    await flush(5000)
    expect(account()).toBe(W)
    work(false)
    await flush(20_000)
    expect(account()).toBe(pid('l4b'))
  })
})
