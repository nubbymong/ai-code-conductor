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
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { NOW, MAIN, WORK, HOME, FRESH, PARKED, GONE, drawStart, settle, unseed, byTest, squash } = await import('./start-session-harness')
const { useAccountGateStore, GATE_CANCELLED, GATE_NOT_NOW } = await import('../../../src/renderer/stores/accountGateStore')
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

interface Drawn { buttons: string[]; title: string; under: string; shortcut: string | null; shortcutKind: string | null; shortcutTitle: string | null; state: string | null; label: string; control: string | null; offered: string[]; selected: string | null; cancel: string; cancelTitle: string | null; launch: string }
async function drawn(): Promise<Drawn> {
  const panel = document.body.querySelector('[role="dialog"]')!
  const row = byTest('account-launch-lastused')
  // 2.1.3-beta.42 (#820): the secondary button of a resume is Not now (its own
  // id); a new session's is Cancel. Both are the one button beside Launch.
  const secondary = byTest('account-launch-not-now') ?? byTest('account-launch-cancel')
  return {
    buttons: Array.from(panel.querySelectorAll('[data-testid^="account-launch-"]')).map((b) => b.getAttribute('data-testid')!).filter((id) => ['account-launch-cancel', 'account-launch-not-now', 'account-launch-confirm'].includes(id)),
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
    cancel: squash(secondary?.textContent),
    cancelTitle: secondary?.getAttribute('title') ?? null,
    launch: squash(byTest('account-launch-confirm')?.textContent),
  }
}

const NEW_CANCEL = { buttons: ['account-launch-cancel', 'account-launch-confirm'], cancel: 'Cancel', cancelTitle: "Don't launch; close this session tab" }
// 2.1.3-beta.42 (#820): a resume has two buttons that do two things, Not now
// and Launch, whatever its account's state (it was Keep this session's account
// and Launch, which did one thing twice, or Not now and Launch when the account
// was gone).
const NOT_NOW = { buttons: ['account-launch-not-now', 'account-launch-confirm'], cancel: 'Not now', cancelTitle: 'Keep the tab without starting it. It asks again when you start it.' }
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
    drawn: { ...RESUME, ...NOT_NOW, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, control: "Work | This session's account | 10% green | 100h", offered: ['[Not in use]', 'Work | 10% green | 100h · on', 'Main (Primary) | 40% green | 50h', '[In use]', 'Home | 70% amber | 20h'], selected: WORK.id },
  },
  {
    name: 'a resume on a removed account',
    state: { accounts: [MAIN, WORK, HOME], pin: GONE, resume: true },
    drawn: { ...RESUME, ...NOT_NOW, shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'Account removed', control: MAIN_ROW, offered: OFFERED, selected: MAIN.id },
  },
  {
    name: 'a resume on an inactive account',
    state: { accounts: [MAIN, WORK, PARKED], pin: PARKED.id, resume: true },
    drawn: { ...RESUME, ...NOT_NOW, shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'Account inactive', control: MAIN_ROW, offered: ['[Not in use]', 'Work | 10% green | 100h', 'Main (Primary) | 40% green | 50h · on'], selected: MAIN.id },
  },
  {
    name: 'a resume with no account saved (it ran on the primary)',
    state: { accounts: [MAIN, WORK, HOME], resume: true, last: WORK.id },
    drawn: { ...RESUME, ...NOT_NOW, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, control: "Main (Primary) | This session's account | 40% green | 50h", offered: OFFERED, selected: MAIN.id },
  },
  {
    name: 'a resume with no account saved and no primary',
    state: { accounts: [WORK, HOME], resume: true, last: HOME.id },
    drawn: { ...RESUME, ...NOT_NOW, shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'No saved account', control: 'Work | 10% green | 100h', offered: ['[Not in use]', 'Work | 10% green | 100h · on', '[In use]', 'Home | 70% amber | 20h'], selected: WORK.id },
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
async function keyOn(el: Element, k: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  await act(async () => { el.dispatchEvent(e) })
  await settle()
  return e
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

  it('Escape on the account control cancels a new session', async () => {
    await draw({ accounts: [MAIN, WORK, HOME] })
    await key('Escape')
    expect(resolve).toHaveBeenCalledWith(GATE_CANCELLED)
    expect(resolve).toHaveBeenCalledTimes(1)
  })

  it('Launch starts on the selection (the pre-selection when nothing was chosen)', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], pin: WORK.id })
    await press('account-launch-confirm')
    expect(resolve).toHaveBeenCalledWith(WORK.id)
  })

  it('Cancel answers the cancel of a new session, and closes nothing else', async () => {
    await draw({ accounts: [MAIN, WORK] })
    expect(byTest('account-launch-not-now')).toBeNull()
    await press('account-launch-cancel')
    expect(resolve).toHaveBeenCalledWith(GATE_CANCELLED)
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(useAccountGateStore.getState().queue).toHaveLength(0)
    expect(useAccountGateStore.getState().isNotNow('s-start')).toBe(false)
  })

  // 2.1.3-beta.42 (#820): the resume dialog's two buttons do two things.
  it.each([
    ['its own account', { accounts: [MAIN, WORK], pin: WORK.id, resume: true }],
    ['a removed account', { accounts: [MAIN, WORK], pin: GONE, resume: true }],
    ['an inactive account', { accounts: [MAIN, WORK, PARKED], pin: PARKED.id, resume: true }],
    ['no saved account', { accounts: [MAIN, WORK], resume: true }],
  ] as Array<[string, State]>)('a resume on %s: Not now answers Not now and starts nothing; there is no Cancel', async (_name, s) => {
    await draw(s)
    expect(byTest('account-launch-cancel')).toBeNull()
    await press('account-launch-not-now')
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledWith(GATE_NOT_NOW)
    expect(resolve).not.toHaveBeenCalledWith(GATE_CANCELLED)
    expect(useAccountGateStore.getState().queue).toHaveLength(0)
  })

  it('on a resume Launch is the only button that starts it, and it answers the account selected', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], pin: WORK.id, resume: true })
    await choose(HOME.id)
    expect(resolve).not.toHaveBeenCalled()
    await press('account-launch-confirm')
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledWith(HOME.id)
  })

  it('Escape on a resume is Not now: on the account control, on the Launch button, on the Not now button, and it answers once', async () => {
    for (const where of ['account-launch-select', 'account-launch-confirm', 'account-launch-not-now']) {
      resolve = vi.fn()
      useAccountGateStore.setState({ queue: [], notNowIds: [] })
      await draw({ accounts: [MAIN, WORK], pin: WORK.id, resume: true })
      const e = await keyOn(byTest(where)!, 'Escape')
      expect(e.defaultPrevented, where).toBe(true)
      expect(resolve, where).toHaveBeenCalledTimes(1)
      expect(resolve, where).toHaveBeenCalledWith(GATE_NOT_NOW)
    }
  })

  it('a held Escape answers one session, not the ones waiting behind it', async () => {
    await draw({ accounts: [MAIN, WORK], pin: WORK.id, resume: true })
    await keyOn(control(), 'Escape', { repeat: true })
    expect(resolve).not.toHaveBeenCalled()
    expect(useAccountGateStore.getState().queue).toHaveLength(1)
    await keyOn(control(), 'Escape')
    expect(resolve).toHaveBeenCalledTimes(1)
  })

  // Review finding 6: a key held on Not now answers the first session, and the
  // next session's dialog opens with the focus on its account control. Its Enter
  // had no repeat guard, so the repeats of the same key started that session
  // too. A held Enter answers nothing there; the next fresh Enter launches.
  // Red on e00b4b826.
  it.each([
    ['a resume', true],
    ['a new session', false],
  ] as Array<[string, boolean]>)('a held Enter on the account control of %s launches nothing; the next fresh Enter launches once', async (_name, resume) => {
    await draw({ accounts: [MAIN, WORK], pin: WORK.id, resume })
    const held = await keyOn(control(), 'Enter', { repeat: true })
    expect(held.defaultPrevented).toBe(true)
    expect(resolve).not.toHaveBeenCalled()
    expect(useAccountGateStore.getState().queue).toHaveLength(1)
    await keyOn(control(), 'Enter')
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledWith(WORK.id)
  })

  it('Escape in the open menu closes the menu only: no Not now', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], pin: WORK.id, resume: true })
    await press('account-launch-select')
    const menu = document.body.querySelector('[role="menu"][aria-label="Account"]')!
    await keyOn(menu.querySelector('[role="menuitemradio"], [role="menuitem"]') ?? document.activeElement!, 'Escape')
    expect(document.body.querySelector('[role="menu"][aria-label="Account"]')).toBeNull()
    expect(resolve).not.toHaveBeenCalled()
    expect(useAccountGateStore.getState().queue).toHaveLength(1)
  })

  it('Escape with the menu open and the focus elsewhere in the dialog closes the menu only', async () => {
    await draw({ accounts: [MAIN, WORK, HOME], pin: WORK.id, resume: true })
    await press('account-launch-select')
    expect(document.body.querySelector('[role="menu"][aria-label="Account"]')).not.toBeNull()
    await keyOn(byTest('account-launch-confirm')!, 'Escape')
    expect(document.body.querySelector('[role="menu"][aria-label="Account"]')).toBeNull()
    expect(resolve).not.toHaveBeenCalled()
    expect(useAccountGateStore.getState().queue).toHaveLength(1)
    // The next Escape, the menu closed, is Not now.
    await keyOn(byTest('account-launch-confirm')!, 'Escape')
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalledWith(GATE_NOT_NOW)
  })

  it('several sessions resuming: Not now on the first shows the second\'s dialog, still asking', async () => {
    await draw({ accounts: [MAIN, WORK], pin: WORK.id, resume: true })
    const second = vi.fn()
    await act(async () => {
      useAccountGateStore.setState((st) => ({ restored: [...st.restored, 's-two'], queue: [...st.queue, { sessionId: 's-two', sessionLabel: 'second one', currentProfileId: MAIN.id, resolve: second }] }))
    })
    await settle()
    await press('account-launch-not-now')
    expect(resolve).toHaveBeenCalledWith(GATE_NOT_NOW)
    expect(second).not.toHaveBeenCalled()
    expect(squash(document.body.querySelector('[role="dialog"] h2 + p')?.textContent)).toBe('second one')
    expect(byTest('account-launch-not-now')).not.toBeNull()
  })
})
