// @vitest-environment jsdom
//
// The Start session dialog (components/AccountLaunchGate.tsx) shows the
// account of the tab that asks from its FIRST drawing (#977). The dialog is
// always mounted and answers one tab after another, so a choice that belongs
// to the tab before must never be drawn, not even for the one frame an effect
// needs to put it right: a Launch pressed then starts that account.
//
// How a drawing is read: a Profiler around the dialog reports every commit,
// after the DOM has changed and before the effects that follow a drawing run.
// Each report notes the account the control shows.
//
// PURE: the real dialog and the real stores (start-session-harness.tsx).
// Every name and address is made up.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { Profiler } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { NOW, MAIN, WORK, HOME, STARTING, seed, settle, unseed, byTest, squash } = await import('./start-session-harness')
const { default: AccountLaunchGate } = await import('../../../src/renderer/components/AccountLaunchGate')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { useAccountGateStore, GATE_NOT_NOW } = await import('../../../src/renderer/stores/accountGateStore')

const ACCOUNTS = [MAIN, WORK, HOME]
let container: HTMLDivElement
let root: Root
/** What each drawing of the dialog showed: the tab it names and its account. */
let drawn: Array<{ tab: string; account: string }>

const dialogTab = () => squash(document.body.querySelector('[role="dialog"] h2 + p')?.textContent)
const note = () => {
  const control = byTest('account-launch-select')
  if (control) drawn.push({ tab: dialogTab(), account: control.dataset.account ?? '' })
}
/** The accounts the drawings of one tab's dialog showed, each once, in order. */
const shownFor = (label: string) => drawn.filter((d) => d.tab === label).map((d) => d.account).filter((a, i, all) => i === 0 || all[i - 1] !== a)

const ask = (sessionId: string, sessionLabel: string, currentProfileId: string | undefined, resolve = vi.fn()) => {
  act(() => useAccountGateStore.setState((st) => ({ queue: [...st.queue, { sessionId, sessionLabel, currentProfileId, resolve }] })))
  return resolve
}
async function press(id: string): Promise<void> {
  const el = byTest(id)
  expect(el, `${id} is there`).not.toBeNull()
  await act(async () => { el!.click() })
  await settle()
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  forgetSwitchListReads()
  drawn = []
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  // The app mounts the dialog at its start, when no tab asks yet.
  seed({ accounts: ACCOUNTS }, vi.fn())
  useAccountGateStore.setState({ queue: [], restored: [], predetermined: [] })
  act(() => root.render(<Profiler id="gate" onRender={note}><AccountLaunchGate /></Profiler>))
  await settle()
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  unseed()
  vi.useRealTimers()
})

describe('the Start session dialog shows the asking tab\'s own account from its first drawing', () => {
  it('the first tab that asks', async () => {
    ask(STARTING, 'first tab', HOME.id)
    await settle()
    expect(shownFor('first tab')).toEqual([HOME.id])
  })

  it('a tab that waited behind another one', async () => {
    const first = ask(STARTING, 'first tab', WORK.id)
    const second = ask('s-two', 'second tab', HOME.id)
    await settle()
    await press('account-launch-confirm')
    expect(first).toHaveBeenCalledWith(WORK.id)
    expect(shownFor('second tab')).toEqual([HOME.id])
    await press('account-launch-confirm')
    expect(second).toHaveBeenCalledWith(HOME.id)
  })

  it('a tab with no account of its own, behind one on another account', async () => {
    ask(STARTING, 'first tab', HOME.id)
    ask('s-two', 'second tab', undefined)
    await settle()
    await press('account-launch-confirm')
    expect(shownFor('second tab')).toEqual([MAIN.id])
  })

  it('the same tab asking again shows its own account, not the one picked before', async () => {
    useAccountGateStore.setState({ restored: [STARTING] })
    const first = ask(STARTING, 'first tab', HOME.id)
    await settle()
    await press('account-launch-select')
    const menu = document.body.querySelector('[role="menu"][aria-label="Account"]')
    const work = Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]') ?? []).find((el) => squash(el.textContent).includes(WORK.name))
    expect(work, 'the other account is in the menu').toBeDefined()
    await act(async () => { work!.click() })
    await settle()
    expect(shownFor('first tab')).toEqual([HOME.id, WORK.id])
    await press('account-launch-not-now')
    expect(first).toHaveBeenCalledWith(GATE_NOT_NOW)
    drawn = []
    useAccountGateStore.setState({ restored: [STARTING] })
    ask(STARTING, 'first tab', HOME.id)
    await settle()
    expect(shownFor('first tab')).toEqual([HOME.id])
  })
})
