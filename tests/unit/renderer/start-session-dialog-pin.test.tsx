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
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { ProfileAuthInfo } from '../../../src/shared/account-auth'
import type { AccountUsage } from '../../../src/shared/usage-types'
import type { IdentityColorKey } from '../../../src/shared/identity-colors'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { NOW, HOUR, MIN, weekly } = await import('./fixtures/accounts-page-seeds')
const { default: AccountLaunchGate } = await import('../../../src/renderer/components/AccountLaunchGate')
const { useAccountGateStore, GATE_CANCELLED } = await import('../../../src/renderer/stores/accountGateStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')

// --- the accounts -----------------------------------------------------------

interface Seat {
  id: string
  name: string
  email: string
  colourKey: IdentityColorKey
  createdAt: number
  isPrimary?: boolean
  active?: boolean
  /** Its week: the share used and the hours to its reset. */
  week?: [number, number]
  /** Signed in on this computer (default yes). */
  signedIn?: boolean
}
const MAIN: Seat = { id: 'profile-m41n', name: 'Main', email: 'main@example.com', colourKey: 'mauve', createdAt: 1, isPrimary: true, week: [40, 50] }
const WORK: Seat = { id: 'profile-w0rk', name: 'Work', email: 'work@example.com', colourKey: 'lavender', createdAt: 2, week: [10, 100] }
const HOME: Seat = { id: 'profile-h0me', name: 'Home', email: 'home@example.com', colourKey: 'rose', createdAt: 3, week: [70, 20] }
/** No sign-in yet: its setup is not done (no address). */
const FRESH: Seat = { id: 'profile-fr3sh', name: 'Fresh', email: '', colourKey: 'orchid', createdAt: 4, signedIn: false }
/** Made inactive. */
const PARKED: Seat = { id: 'profile-p4rk', name: 'Parked', email: 'parked@example.com', colourKey: 'plum', createdAt: 5, active: false, week: [5, 60] }
const GONE = 'profile-g0ne'

const profileOf = (s: Seat): AccountProfile => ({ id: s.id, name: s.name, accountEmail: s.email, colourKey: s.colourKey, createdAt: s.createdAt, ...(s.isPrimary ? { isPrimary: true } : {}), ...(s.active === false ? { active: false } : {}) } as AccountProfile)
const authOf = (s: Seat): ProfileAuthInfo => ({ profileId: s.id, accountEmail: s.email, oauthEmail: s.email, hasRefreshToken: s.signedIn !== false, expiresAt: NOW + 3 * HOUR })
const usageOf = (s: Seat): AccountUsage => ({
  profileId: s.id, email: s.email, name: s.name, isPrimary: !!s.isPrimary, status: 'ok',
  buckets: s.week ? [weekly(s.week[0], NOW + s.week[1] * HOUR)] : [], fetchedAt: NOW - 2 * MIN,
})

// --- the tabs -----------------------------------------------------------------

/** The tab being started: the head of the queue. */
const STARTING = 's-start'
const tab = (id: string, label: string, profileId: string | undefined): Session =>
  ({ id, label, workingDirectory: 'C:/work', model: '', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...(profileId ? { profileId } : {}) } as Session)

/** One state: the accounts, the start's own account (its pin), whether it is a resume, and the account used last. */
interface State { accounts: Seat[]; pin?: string; resume?: boolean; last?: string }

let resolve = vi.fn()
let container: HTMLDivElement
let root: Root

function seed(s: State): void {
  useAccountProfilesStore.setState({ profiles: s.accounts.map(profileOf) })
  useSettingsStore.setState((st) => ({ settings: { ...st.settings, accountAliases: {}, accountColourOverrides: {}, lastUsedAccountId: s.last } }))
  // Another tab runs on Home whenever Home is set up; the tab being started is on its own account.
  const other = s.accounts.includes(HOME) ? [tab('s-other', 'build', HOME.id)] : []
  useSessionStore.setState({ sessions: [tab(STARTING, 'api-server', s.pin), ...other], activeSessionId: STARTING })
  useAccountGateStore.setState({ queue: [{ sessionId: STARTING, sessionLabel: 'api-server', currentProfileId: s.pin, resolve }], restored: s.resume ? [STARTING] : [], predetermined: [] })
  ;(window as any).electronAPI = {
    accountProfiles: { authInfo: vi.fn(async () => s.accounts.map(authOf)) },
    accountUsage: { lastKnown: vi.fn(async () => s.accounts.map(usageOf)) },
    accounts: { sessions: vi.fn(async () => []) },
    machines: { status: vi.fn(async () => ({ sessions: [] })) },
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() })
}
async function draw(s: State): Promise<void> {
  seed(s)
  await act(async () => { root.render(<AccountLaunchGate />) })
  await settle()
}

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
  useAccountGateStore.setState({ queue: [], restored: [], predetermined: [] })
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  delete (window as any).electronAPI
  vi.useRealTimers()
})

// --- reading the dialog ---------------------------------------------------------

const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
/** A row drawn as parts, part by part. */
const parts = (el: Element | null) => (el ? Array.from(el.children).map((c) => squash(c.textContent)).filter(Boolean).join(' | ') : null)

const control = () => byTest('account-launch-select') as HTMLSelectElement
/** The accounts it offers, in order, with their words (the selected one marked `on`). */
function offered(): string[] {
  return Array.from(control().options).map((o) => `${squash(o.textContent)}${o.value === control().value ? ' · on' : ''}`)
}
const selected = () => control().value

interface Drawn { title: string; under: string; shortcut: string | null; shortcutKind: string | null; shortcutTitle: string | null; state: string | null; label: string; offered: string[]; selected: string; cancel: string; cancelTitle: string | null; launch: string }
function drawn(): Drawn {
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
    offered: offered(),
    selected: selected(),
    cancel: squash(byTest('account-launch-cancel')?.textContent),
    cancelTitle: byTest('account-launch-cancel')?.getAttribute('title') ?? null,
    launch: squash(byTest('account-launch-confirm')?.textContent),
  }
}

const NEW_CANCEL = { cancel: 'Cancel', cancelTitle: "Don't launch; close this session tab" }
const KEEP_CANCEL = { cancel: "Keep this session's account", cancelTitle: 'Start it on the account it last ran on' }
const START = { title: 'Start session', under: 'Choose the account for api-server', label: 'Account', launch: 'Launch' }
const RESUME = { ...START, title: 'Resume session' }

const STATES: Array<{ name: string; state: State; drawn: Drawn }> = [
  {
    name: 'a new session with no last account',
    state: { accounts: [MAIN, WORK, HOME] },
    drawn: { ...START, ...NEW_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, offered: ['Main · on', 'Work', 'Home'], selected: MAIN.id },
  },
  {
    name: 'a new session with a last account (Home)',
    state: { accounts: [MAIN, WORK, HOME], last: HOME.id },
    drawn: { ...START, ...NEW_CANCEL, shortcut: 'Home | Most recent | Use →', shortcutKind: 'recent', shortcutTitle: null, state: null, offered: ['Main · on', 'Work', 'Home'], selected: MAIN.id },
  },
  {
    name: 'a resume on its own account (Work)',
    state: { accounts: [MAIN, WORK, HOME], pin: WORK.id, resume: true, last: HOME.id },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: "Work | This session's account | selected", shortcutKind: 'own', shortcutTitle: null, state: null, offered: ['Main', 'Work (this session) · on', 'Home'], selected: WORK.id },
  },
  {
    name: 'a resume on a removed account',
    state: { accounts: [MAIN, WORK, HOME], pin: GONE, resume: true },
    drawn: { ...RESUME, cancel: 'Not now', cancelTitle: 'Keep the tab without starting it. Its account is no longer set up here.', shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'The account this session last ran on is no longer set up here. Choose one to start it.', offered: ['Main · on', 'Work', 'Home'], selected: MAIN.id },
  },
  {
    name: 'a resume on an inactive account',
    state: { accounts: [MAIN, WORK, PARKED], pin: PARKED.id, resume: true },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'The account this session last ran on is inactive. Choose another to start it.', offered: ['Main · on', 'Work'], selected: MAIN.id },
  },
  {
    name: 'a resume with no account saved (it ran on the primary)',
    state: { accounts: [MAIN, WORK, HOME], resume: true, last: WORK.id },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: "Main | This session's account | selected", shortcutKind: 'own', shortcutTitle: 'No account was saved with this session, so it ran on your primary account.', state: null, offered: ['Main (this session) · on', 'Work', 'Home'], selected: MAIN.id },
  },
  {
    name: 'a resume with no account saved and no primary',
    state: { accounts: [WORK, HOME], resume: true, last: HOME.id },
    drawn: { ...RESUME, ...KEEP_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: 'No account was saved with this session. Choose one to start it.', offered: ['Work · on', 'Home'], selected: WORK.id },
  },
  {
    name: 'one account without a sign-in (its setup not done)',
    state: { accounts: [MAIN, WORK, FRESH] },
    drawn: { ...START, ...NEW_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, offered: ['Main · on', 'Work', 'Fresh (setup incomplete)'], selected: MAIN.id },
  },
  {
    name: 'every account inactive (all listed)',
    state: { accounts: [{ ...WORK, active: false }, { ...PARKED }] },
    drawn: { ...START, ...NEW_CANCEL, shortcut: null, shortcutKind: null, shortcutTitle: null, state: null, offered: ['Work · on', 'Parked'], selected: WORK.id },
  },
]

describe('the Start session dialog, as drawn in each state', () => {
  for (const s of STATES) {
    it(s.name, async () => {
      await draw(s.state)
      expect(drawn()).toEqual(s.drawn)
    })
  }
})

// --- what its controls do -------------------------------------------------------------

/** Chooses `id` in the dialog's account control. */
async function choose(id: string): Promise<void> {
  await act(async () => { const c = control(); c.value = id; c.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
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
