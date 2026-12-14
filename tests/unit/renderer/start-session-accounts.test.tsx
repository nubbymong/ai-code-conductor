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
// Red first: each case below marked `it.fails` failed on the dialog before
// it read the Switch account rows.
//
// PURE: the real dialog, the real Switch account list and the real stores
// (start-session-harness.tsx). Every name and address is made up.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { NOW, MAIN, WORK, HOME, STARTING, drawStart, seed, settle, unseed, byTest, squash, tab } = await import('./start-session-harness')
const { forgetSwitchListReads, useSwitchList } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
type State = import('./start-session-harness').State
type SwitchRow = import('../../../src/renderer/components/switch-account/model').SwitchRow

let resolve = vi.fn()
let container: HTMLDivElement
let root: Root
const draw = (s: State) => drawStart(root, s, resolve)

beforeEach(() => {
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
  it.fails('each account it offers shows its weekly share, in its band, and the hours to its reset', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await openMenu()
    const row = byTest(`account-launch-row-${WORK.id}`)
    expect(squash(row?.querySelector('[data-band]')?.textContent)).toBe('10%')
    expect(row?.querySelector('[data-band]')?.getAttribute('data-band')).toBe('green')
    expect(squash(byTest(`account-launch-row-${WORK.id}-reset`)?.textContent)).toBe('100h')
  })

  it.fails('the accounts are in two groups, Not in use and then In use, the least used of its week first', async () => {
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

  it.fails('no account address in the text, a hover or an aria attribute', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], last: HOME.id })
    await openMenu()
    const said: string[] = [document.body.textContent ?? '']
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      for (const a of Array.from(el.attributes)) if (a.name === 'title' || a.name.startsWith('aria-')) said.push(`${a.name}=${a.value}`)
    }
    expect(said.filter((s) => s.includes('@'))).toEqual([])
  })

  it.fails('the tab being started puts no account In use: Work, its own, is Not in use', async () => {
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
