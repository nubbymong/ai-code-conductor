// @vitest-environment jsdom
//
// The Start session dialog (components/AccountLaunchGate.tsx), pinned as it
// draws in each state, read line by line: its title and the line under it,
// the shortcut row, the state on a resume whose account cannot be used, the
// accounts it offers in order with their words, the one selected, and the
// words and hovers of its two buttons. Then what Use, Enter, Escape, Launch
// and each Cancel do. One dialog for a session start, a resume and an Ask
// Conductor start (TerminalView asks it for all three).
//
// The accounts, the tabs and the reads below are the same in every version
// of this pin: only the words a state reads change with the dialog, so this
// file's history is the dialog's.
//
// PURE: the real dialog and stores; a fake window.electronAPI answers the
// quiet reads the Switch account list makes (the sign-ins here, the last
// known usage). Every name and address is made up.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { NOW, MAIN, WORK, HOME, FRESH, PARKED, GONE, drawStart, settle, unseed, byTest, squash } = await import('./start-session-harness')
const { useAccountGateStore, GATE_CANCELLED } = await import('../../../src/renderer/stores/accountGateStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
type State = import('./start-session-harness').State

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

// --- reading the dialog ---------------------------------------------------------

/** A row drawn as parts, part by part: its name (and role), its mark, its
 *  share and band (or its state word), its hours, then a button's words. */
const parts = (el: Element | null) => {
  if (!el) return null
  const name = squash(el.querySelector('[data-testid="switch-row-name"]')?.textContent)
  const role = el.querySelector('[data-testid="switch-row-role"]')
  const pill = el.querySelector('[data-band]')
  return [
    name + (role ? ` (${squash(role.textContent)})` : ''),
    squash(el.querySelector('[data-testid$="-mark"]')?.textContent),
    pill ? `${squash(pill.textContent)} ${pill.getAttribute('data-band')}` : squash(el.querySelector('[data-testid$="-state"]')?.textContent),
    squash(el.querySelector('[data-testid$="-reset"]')?.textContent),
    squash(el.querySelector(':scope > button')?.textContent),
  ].filter(Boolean).join(' | ')
}

const control = () => byTest('account-launch-select')!
/** The accounts it offers, in order, with their words (the selected one
 *  marked `on`): the Account menu, opened from the account control, a
 *  group's name in [ ]. */
async function offered(): Promise<string[]> {
  await press('account-launch-select')
  const menu = document.body.querySelector('[role="menu"][aria-label="Account"]')
  return Array.from(menu?.children ?? []).map((el) => (el.classList.contains('svc-ml') ? `[${squash(el.textContent)}]` : `${parts(el)}${el.getAttribute('aria-checked') === 'true' ? ' · on' : ''}`))
}
const selected = () => control().getAttribute('data-account')

interface Drawn { title: string; under: string; shortcut: string | null; shortcutKind: string | null; shortcutTitle: string | null; state: string | null; label: string; control: string | null; offered: string[]; selected: string | null; cancel: string; cancelTitle: string | null; launch: string }
async function drawn(): Promise<Drawn> {
  const panel = document.body.querySelector('[role="dialog"]')!
  const row = byTest('account-launch-lastused')
  return {
    title: squash(panel.querySelector('h2')?.textContent),
    under: squash(panel.querySelector('h2 + p')?.textContent),
    shortcut: parts(row),
    shortcutKind: row?.getAttribute('data-kind') ?? null,
    shortcutTitle: row?.getAttribute('title') ?? null,
    state: byTest('account-launch-own-notice') ? squash(byTest('account-launch-own-notice')!.textContent) : null,
    label: squash(panel.querySelector('label')?.textContent),
    control: parts(control()),
    offered: await offered(),
    selected: selected(),
    cancel: squash(byTest('account-launch-cancel')?.textContent),
    cancelTitle: byTest('account-launch-cancel')?.getAttribute('title') ?? null,
    launch: squash(byTest('account-launch-confirm')?.textContent),
  }
}

const NEW_CANCEL = { cancel: 'Cancel', cancelTitle: "Don't launch; close this session tab" }
const KEEP_CANCEL = { cancel: "Keep this session's account", cancelTitle: 'Start it on the account it last ran on' }
const START = { title: 'Start session', under: 'api-server', label: 'Account', launch: 'Launch' }
const RESUME = { ...START, title: 'Resume session' }
/** Main selected, and the three accounts: the tab on Home puts it In use. */
const MAIN_ROW = 'Main (Primary) | 40% green | 50h'
const OFFERED = ['[Not in use]', 'Work | 10% green | 100h', 'Main (Primary) | 40% green | 50h · on', '[In use]', 'Home | 70% amber | 20h']

const STATES: Array<{ name: string; state: State; drawn: Drawn }> = [
  {
    name: 'a new session with no last account',
    state: { accounts: [MAIN, WORK, HOME] },
    drawn: { ...START, ...NEW_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, control: MAIN_ROW, offered: OFFERED, selected: MAIN.id },
  },
  {
    name: 'a new session with a last account (Home)',
    state: { accounts: [MAIN, WORK, HOME], last: HOME.id },
    drawn: { ...START, ...NEW_CANCEL, shortcut: 'Home | Most recent | 70% amber | 20h | Use', shortcutKind: 'recent', shortcutTitle: null, state: null, control: MAIN_ROW, offered: OFFERED, selected: MAIN.id },
  },
  {
    name: 'a resume on its own account (Work)',
    state: { accounts: [MAIN, WORK, HOME], pin: WORK.id, resume: true, last: HOME.id },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, control: "Work | This session's account | 10% green | 100h", offered: ['[Not in use]', 'Work | 10% green | 100h · on', 'Main (Primary) | 40% green | 50h', '[In use]', 'Home | 70% amber | 20h'], selected: WORK.id },
  },
  {
    name: 'a resume on a removed account',
    state: { accounts: [MAIN, WORK, HOME], pin: GONE, resume: true },
    drawn: { ...RESUME, cancel: 'Not now', cancelTitle: 'Keep the tab without starting it. Its account is no longer set up here.', shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'Account removed', control: MAIN_ROW, offered: OFFERED, selected: MAIN.id },
  },
  {
    name: 'a resume on an inactive account',
    state: { accounts: [MAIN, WORK, PARKED], pin: PARKED.id, resume: true },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'Account inactive', control: MAIN_ROW, offered: ['[Not in use]', 'Work | 10% green | 100h', 'Main (Primary) | 40% green | 50h · on'], selected: MAIN.id },
  },
  {
    name: 'a resume with no account saved (it ran on the primary)',
    state: { accounts: [MAIN, WORK, HOME], resume: true, last: WORK.id },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, control: "Main (Primary) | This session's account | 40% green | 50h", offered: OFFERED, selected: MAIN.id },
  },
  {
    name: 'a resume with no account saved and no primary',
    state: { accounts: [WORK, HOME], resume: true, last: HOME.id },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'No saved account', control: 'Work | 10% green | 100h', offered: ['[Not in use]', 'Work | 10% green | 100h · on', '[In use]', 'Home | 70% amber | 20h'], selected: WORK.id },
  },
  {
    name: 'one account without a sign-in (its setup not done)',
    state: { accounts: [MAIN, WORK, FRESH] },
    drawn: { ...START, ...NEW_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, control: MAIN_ROW, offered: ['[Not in use]', 'Work | 10% green | 100h', 'Main (Primary) | 40% green | 50h · on', 'Fresh | Sign in | -'], selected: MAIN.id },
  },
  {
    name: 'every account inactive (all listed)',
    state: { accounts: [{ ...WORK, active: false }, { ...PARKED }] },
    drawn: { ...START, ...NEW_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, control: 'Work | - none | -', offered: ['[Not in use]', 'Work | - none | - · on', 'Parked | - none | -'], selected: WORK.id },
  },
]

describe('the Start session dialog, as drawn in each state', () => {
  for (const s of STATES) {
    it(s.name, async () => {
      await draw(s.state)
      expect(await drawn()).toEqual(s.drawn)
    })
  }
})

// --- what its controls do -------------------------------------------------------------

/** Chooses `id` in the dialog's account control. */
async function choose(id: string): Promise<void> {
  await press('account-launch-select')
  await press(`account-launch-row-${id}`)
}
async function key(k: string): Promise<void> {
  await act(async () => { control().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
  await settle()
}
async function press(id: string): Promise<void> {
  await act(async () => { byTest(id)!.click() })
  await settle()
}

describe('what its controls do', () => {
  it('Use selects the shortcut\'s account and starts nothing; Launch then starts on it', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], last: HOME.id })
    await press('account-launch-lastused-use')
    expect(selected()).toBe(HOME.id)
    expect(resolve).not.toHaveBeenCalled()
    await press('account-launch-confirm')
    expect(resolve).toHaveBeenCalledWith(HOME.id)
  })

  it('Enter on the account control launches with the selection', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await choose(WORK.id)
    await key('Enter')
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledWith(WORK.id)
  })

  it('Escape on the account control cancels', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await key('Escape')
    expect(resolve).toHaveBeenCalledWith(GATE_CANCELLED)
  })

  it('Launch starts on the selection (the pre-selection when nothing was chosen)', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], pin: WORK.id })
    await press('account-launch-confirm')
    expect(resolve).toHaveBeenCalledWith(WORK.id)
  })

  it('each Cancel answers the cancel: Cancel (a new session), Keep this session\'s account and Not now (a resume)', async () => {
    for (const s of [{ accounts: [MAIN, WORK] }, { accounts: [MAIN, WORK], pin: WORK.id, resume: true }, { accounts: [MAIN, WORK], pin: GONE, resume: true }] as State[]) {
      resolve = vi.fn()
      await draw(s)
      await press('account-launch-cancel')
      expect(resolve).toHaveBeenCalledWith(GATE_CANCELLED)
      expect(useAccountGateStore.getState().queue).toHaveLength(0)
    }
  })
})
