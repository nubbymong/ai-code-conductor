// @vitest-environment jsdom
//
// The Start session dialog's accounts (components/AccountLaunchGate.tsx):
// the approved Switch account v3 rows (9 Dec 2026), on the one menu part.
// Each account it offers is the row Switch account draws for it: its dot,
// its name and role, its weekly share as a pill in its band and the hours to
// its reset, in two groups, Not in use and then In use, the least used of its
// week first. The tab being started runs on no account yet, so it puts no
// account In use. No account's address shows beyond the name Switch account
// shows.
//
// Red first: the four cases of the first block, and the list's case for a
// tab being started, were marked `it.fails` in the commit before the dialog
// (and the list) read them, and failed there each for its own reason.
//
// PURE: the real dialog, the real Switch account list and the real stores
// (start-session-harness.tsx). Every name and address is made up.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { NOW, MAIN, WORK, HOME, FRESH, PARKED, GONE, STARTING, drawStart, seed, settle, unseed, byTest, squash, tab } = await import('./start-session-harness')
const { forgetSwitchListReads, useSwitchList } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountGateStore, GATE_CANCELLED } = await import('../../../src/renderer/stores/accountGateStore')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { endHush, openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { sentencesIn } = await import('./no-sentence-harness')
type State = import('./start-session-harness').State
type SwitchRow = import('../../../src/renderer/components/switch-account/model').SwitchRow

let resolve = vi.fn()
let container: HTMLDivElement
let root: Root
const draw = (s: State) => drawStart(root, s, resolve)

beforeEach(() => {
  endHush()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  forgetSwitchListReads()
  resolve = vi.fn()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  unseed()
  vi.useRealTimers()
})

async function press(el: Element | null): Promise<void> {
  expect(el, 'the control is there').not.toBeNull()
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
/** Opens the account control's menu. */
const openMenu = () => press(byTest('account-launch-select'))
const menu = () => document.body.querySelector<HTMLElement>('[role="menu"][aria-label="Account"]')
/** The open menu, entry by entry: a group's name in [ ], a row as its name
 *  and role, its share (and band) and its hours, `on` for the ticked one. */
function menuLines(): string[] {
  const m = menu()
  if (!m) return []
  return Array.from(m.children).map((el) => {
    if (el.classList.contains('svc-ml')) return `[${squash(el.textContent)}]`
    const name = squash(el.querySelector('[data-testid="switch-row-name"]')?.textContent)
    const role = el.querySelector('[data-testid="switch-row-role"]')
    const pill = el.querySelector('[data-band]')
    const share = pill ? `${squash(pill.textContent)} ${pill.getAttribute('data-band')}` : squash(el.querySelector('[data-testid$="-state"]')?.textContent)
    const hours = squash(el.querySelector('[data-testid$="-reset"]')?.textContent)
    const on = el.getAttribute('aria-checked') === 'true' ? ' · on' : ''
    return [name + (role ? ` (${squash(role.textContent)})` : ''), share, hours].join(' | ') + on
  })
}

describe('what the dialog lacks before it reads the Switch account rows', () => {
  it('each account it offers shows its weekly share, in its band, and the hours to its reset', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await openMenu()
    const row = byTest(`account-launch-row-${WORK.id}`)
    expect(squash(row?.querySelector('[data-band]')?.textContent)).toBe('10%')
    expect(row?.querySelector('[data-band]')?.getAttribute('data-band')).toBe('green')
    expect(squash(byTest(`account-launch-row-${WORK.id}-reset`)?.textContent)).toBe('100h')
  })

  it('the accounts are in two groups, Not in use and then In use, the least used of its week first', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await openMenu()
    expect(menuLines()).toEqual([
      '[Not in use]',
      'Work | 10% green | 100h',
      'Main (Primary) | 40% green | 50h · on',
      '[In use]',
      'Home | 70% amber | 20h',
    ])
  })

  it('no account address in the text, a hover or an aria attribute', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], last: HOME.id })
    await openMenu()
    const said: string[] = [document.body.textContent ?? '']
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      for (const a of Array.from(el.attributes)) if (a.name === 'title' || a.name.startsWith('aria-')) said.push(`${a.name}=${a.value}`)
    }
    expect(said.filter((s) => s.includes('@'))).toEqual([])
  })

  it('the tab being started puts no account In use: Work, its own, is Not in use', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], pin: WORK.id })
    await openMenu()
    expect(menuLines()).toEqual([
      '[Not in use]',
      'Work | 10% green | 100h · on',
      'Main (Primary) | 40% green | 50h',
      '[In use]',
      'Home | 70% amber | 20h',
    ])
  })
})

// --- the Switch account list, for a running tab and for a tab being started ---------

/** The rows the Switch account list draws for the tab `id`; `starting`: the
 *  tab is being started (the Start session dialog's). */
async function listRows(id: string, starting?: boolean): Promise<SwitchRow[]> {
  const out: { rows: SwitchRow[] } = { rows: [] }
  function Probe() {
    const session = useSessionStore((s) => s.sessions.find((x) => x.id === id) ?? null)
    const list = useSwitchList(session, undefined, starting)
    out.rows = list?.rows ?? []
    return null
  }
  await act(async () => { root.render(<Probe />) })
  await settle()
  return out.rows
}
const inUse = (rows: SwitchRow[]) => Object.fromEntries(rows.map((r) => [r.name, r.inUse]))

describe('the Switch account list counts a tab on its own account', () => {
  it('a running tab is In use on its account (Switch account of that tab)', async () => {
    seed({ accounts: [MAIN, WORK, HOME], pin: WORK.id }, resolve)
    expect(inUse(await listRows(STARTING))).toEqual({ Main: false, Work: true, Home: true })
  })

  it('a tab being started leaves only itself out: another tab on its account still puts it In use', async () => {
    seed({ accounts: [MAIN, WORK, HOME], pin: WORK.id, others: [tab('s-other', 'build', HOME.id), tab('s-two', 'docs', WORK.id)] }, resolve)
    expect(inUse(await listRows(STARTING, true))).toEqual({ Main: false, Work: true, Home: true })
  })

  it('a tab being started is left out: its own account is not In use for it', async () => {
    seed({ accounts: [MAIN, WORK, HOME], pin: WORK.id }, resolve)
    expect(inUse(await listRows(STARTING, true))).toEqual({ Main: false, Work: false, Home: true })
  })
})

// --- the account control and its menu -------------------------------------------------

const control = () => byTest('account-launch-select')!
async function keyOn(el: Element, key: string): Promise<KeyboardEvent> {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  await act(async () => { el.dispatchEvent(e) })
  await settle()
  return e
}

describe('the account control opens the Account menu on the one part', () => {
  it('it has the focus when the dialog opens, says it opens a menu, and opens it on a press, Space or Down', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    expect(document.activeElement).toBe(control())
    expect(control().getAttribute('aria-haspopup')).toBe('menu')
    expect(control().getAttribute('aria-expanded')).toBe('false')
    for (const open of [() => openMenu(), () => keyOn(control(), ' '), () => keyOn(control(), 'ArrowDown')]) {
      await open()
      expect(menu(), 'the Account menu is open').not.toBeNull()
      expect(menu()!.hasAttribute('data-item-menu'), 'drawn by the one menu part').toBe(true)
      expect(control().getAttribute('aria-expanded')).toBe('true')
      await keyOn(document.activeElement!, 'Escape')
      expect(menu()).toBeNull()
    }
  })

  it('a press on a row selects it, closes the menu and gives the focus back to the control; nothing starts', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await openMenu()
    await press(byTest(`account-launch-row-${HOME.id}`))
    expect(menu()).toBeNull()
    expect(control().getAttribute('data-account')).toBe(HOME.id)
    expect(document.activeElement).toBe(control())
    expect(resolve).not.toHaveBeenCalled()
    await openMenu()
    expect(menuLines().filter((l) => l.endsWith(' · on'))).toEqual(['Home | 70% amber | 20h · on'])
  })

  it('Escape in the open menu closes the menu only: the dialog stays, nothing is cancelled, the tab is still there', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await openMenu()
    expect(menu()!.contains(document.activeElement)).toBe(true)
    await keyOn(document.activeElement!, 'Escape')
    expect(menu()).toBeNull()
    expect(resolve).not.toHaveBeenCalled()
    expect(useAccountGateStore.getState().queue).toHaveLength(1)
    expect(useSessionStore.getState().sessions.some((x) => x.id === STARTING)).toBe(true)
    expect(byTest('account-launch-select')).not.toBeNull()
    expect(document.activeElement).toBe(control())
    // Escape on the control, the menu closed: the dialog's own cancel.
    await keyOn(control(), 'Escape')
    expect(resolve).toHaveBeenCalledWith(GATE_CANCELLED)
  })

  it('Enter on the control launches with the selection, and does not open the menu', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], pin: WORK.id })
    const e = await keyOn(control(), 'Enter')
    expect(e.defaultPrevented).toBe(true)
    expect(menu()).toBeNull()
    expect(resolve).toHaveBeenCalledWith(WORK.id)
  })

  it('every account it may start on is offered and, picked, is the one it starts on; an inactive one is never offered', async () => {
    const accounts = [MAIN, WORK, HOME, FRESH, PARKED]
    const selectable = [MAIN.id, WORK.id, HOME.id, FRESH.id]
    for (const id of selectable) {
      resolve = vi.fn()
      await draw({ accounts })
      await openMenu()
      const offered = Array.from(menu()!.querySelectorAll('[role="menuitemradio"]')).map((el) => el.getAttribute('data-testid')!.replace('account-launch-row-', ''))
      expect([...offered].sort()).toEqual([...selectable].sort())
      await press(byTest(`account-launch-row-${id}`))
      await press(byTest('account-launch-confirm'))
      expect(resolve.mock.calls).toEqual([[id]])
    }
  })
})

describe('the shortcut', () => {
  it('shows only while its account is not the selection; Use selects it and starts nothing, and the control then carries its mark', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], last: HOME.id })
    expect(byTest('account-launch-lastused')).not.toBeNull()
    expect(byTest('account-launch-select-mark')).toBeNull()
    await press(byTest('account-launch-lastused-use'))
    expect(resolve).not.toHaveBeenCalled()
    expect(byTest('account-launch-lastused')).toBeNull()
    expect(squash(byTest('account-launch-select-mark')?.textContent)).toBe('Most recent')
    // Another account chosen: the shortcut is back.
    await openMenu()
    await press(byTest(`account-launch-row-${WORK.id}`))
    expect(byTest('account-launch-lastused')).not.toBeNull()
    expect(byTest('account-launch-select-mark')).toBeNull()
  })
})

describe('the same parts as Switch account', () => {
  it('an account\'s row here and in the Switch account list: the same name, role, pill, band, pill hover and hours', async () => {
    const read = (id: string) => {
      const week = byTest(`${id}-week`)!
      const reset = byTest(`${id}-reset`)!
      const row = week.parentElement!
      return {
        name: squash(row.querySelector('[data-testid="switch-row-name"]')?.textContent),
        role: squash(row.querySelector('[data-testid="switch-row-role"]')?.textContent),
        pill: squash(week.textContent),
        band: week.getAttribute('data-band'),
        pillHover: week.getAttribute('title'),
        hours: squash(reset.textContent),
        hoursHover: reset.getAttribute('title'),
      }
    }
    await draw({ accounts: [MAIN, WORK, HOME] })
    await openMenu()
    const here = read(`account-launch-row-${MAIN.id}`)
    act(() => root.unmount())
    document.body.innerHTML = ''
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    forgetSwitchListReads()
    await act(async () => { root.render(<SwitchMenuHost notice={null} />) })
    await act(async () => { openSwitchMenu(STARTING, 'strip', null, false) })
    await settle()
    const there = read(`switch-row-${MAIN.id}`)
    act(() => useSwitchMenuStore.getState().close())
    expect(here).toEqual(there)
    expect(here).toEqual({ name: 'Main', role: 'Primary', pill: '40%', band: 'green', pillHover: 'Weekly 40% used', hours: '50h', hoursHover: expect.stringMatching(/^Resets /) })
  })
})

describe('no address, no sentence', () => {
  it('an account with no name: its row holds exactly the name Switch account gives it, once', async () => {
    const SOLO = { ...WORK, id: 'profile-s0l0', name: '', email: 'solo@example.com' }
    seed({ accounts: [MAIN, SOLO] }, resolve)
    const rows = await listRows(STARTING, true)
    const name = rows.find((r) => r.id === SOLO.id)!.name
    await draw({ accounts: [MAIN, SOLO] })
    await openMenu()
    const row = byTest(`account-launch-row-${SOLO.id}`)!
    expect(squash(row.querySelector('[data-testid="switch-row-name"]')?.textContent)).toBe(name)
    expect(row.textContent!.split(name).length - 1).toBe(1)
  })

  it('no state of the dialog says a sentence', async () => {
    const states: State[] = [
      { accounts: [MAIN, WORK, HOME], last: HOME.id },
      { accounts: [MAIN, WORK, HOME], pin: WORK.id, resume: true },
      { accounts: [MAIN, WORK, HOME], pin: GONE, resume: true },
      { accounts: [MAIN, WORK, PARKED], pin: PARKED.id, resume: true },
      { accounts: [WORK, HOME], resume: true },
      { accounts: [MAIN, WORK, FRESH] },
    ]
    const names = [MAIN, WORK, HOME, FRESH, PARKED].map((a) => a.name).concat('api-server')
    for (const s of states) {
      await draw(s)
      await openMenu()
      expect(sentencesIn(document.body, names), JSON.stringify(s)).toEqual([])
    }
  })
})
