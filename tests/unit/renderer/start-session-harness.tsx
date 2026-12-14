// The Start session dialog's test accounts and tabs (components/
// AccountLaunchGate.tsx), shared by its pin (start-session-dialog-pin.test.tsx)
// and its tests (start-session-accounts.test.tsx): the real stores, seeded;
// a fake window.electronAPI answers the quiet reads the Switch account list
// makes (the sign-ins here, the last known usage, the app's record, the
// sessions held here). Every name and address is made up.
//
// A test file mocks hooks/useThemeController (useResolvedTheme: 'dark') and
// sets the clock to NOW before it draws.
import React from 'react'
import { act } from 'react'
import { vi } from 'vitest'
import type { Root } from 'react-dom/client'
import type { AccountProfile } from '../../../src/shared/account-types'
import type { ProfileAuthInfo } from '../../../src/shared/account-auth'
import type { AccountUsage } from '../../../src/shared/usage-types'
import type { IdentityColorKey } from '../../../src/shared/identity-colors'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { GateChoice } from '../../../src/renderer/stores/accountGateStore'
import { HOUR, MIN, NOW, weekly } from './fixtures/accounts-page-seeds'
import AccountLaunchGate from '../../../src/renderer/components/AccountLaunchGate'
import { useAccountGateStore } from '../../../src/renderer/stores/accountGateStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'

export { NOW }

export interface Seat {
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
export const MAIN: Seat = { id: 'profile-m41n', name: 'Main', email: 'main@example.com', colourKey: 'mauve', createdAt: 1, isPrimary: true, week: [40, 50] }
export const WORK: Seat = { id: 'profile-w0rk', name: 'Work', email: 'work@example.com', colourKey: 'lavender', createdAt: 2, week: [10, 100] }
export const HOME: Seat = { id: 'profile-h0me', name: 'Home', email: 'home@example.com', colourKey: 'rose', createdAt: 3, week: [70, 20] }
/** No sign-in yet: its setup is not done (no address). */
export const FRESH: Seat = { id: 'profile-fr3sh', name: 'Fresh', email: '', colourKey: 'orchid', createdAt: 4, signedIn: false }
/** Made inactive. */
export const PARKED: Seat = { id: 'profile-p4rk', name: 'Parked', email: 'parked@example.com', colourKey: 'plum', createdAt: 5, active: false, week: [5, 60] }
/** An account no longer set up here. */
export const GONE = 'profile-g0ne'

const profileOf = (s: Seat): AccountProfile => ({ id: s.id, name: s.name, accountEmail: s.email, colourKey: s.colourKey, createdAt: s.createdAt, ...(s.isPrimary ? { isPrimary: true } : {}), ...(s.active === false ? { active: false } : {}) } as AccountProfile)
const authOf = (s: Seat): ProfileAuthInfo => ({ profileId: s.id, accountEmail: s.email, oauthEmail: s.email, hasRefreshToken: s.signedIn !== false, expiresAt: NOW + 3 * HOUR })
const usageOf = (s: Seat): AccountUsage => ({
  profileId: s.id, email: s.email, name: s.name, isPrimary: !!s.isPrimary, status: 'ok',
  buckets: s.week ? [weekly(s.week[0], NOW + s.week[1] * HOUR)] : [], fetchedAt: NOW - 2 * MIN,
})

/** The tab being started: the head of the queue. */
export const STARTING = 's-start'
export const tab = (id: string, label: string, profileId: string | undefined): Session =>
  ({ id, label, workingDirectory: 'C:/work', model: '', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...(profileId ? { profileId } : {}) } as Session)

/** One state: the accounts, the start's own account (its pin), whether it
 *  is a resume, and the account used last. `others`: the other tabs open
 *  (default: one on Home whenever Home is set up). */
export interface State { accounts: Seat[]; pin?: string; resume?: boolean; last?: string; others?: Session[] }

/** The stores and the reads for one state; `resolve` answers the start. */
export function seed(s: State, resolve: (choice: GateChoice) => void): void {
  useAccountProfilesStore.setState({ profiles: s.accounts.map(profileOf) })
  useSettingsStore.setState((st) => ({ settings: { ...st.settings, accountAliases: {}, accountColourOverrides: {}, lastUsedAccountId: s.last } }))
  const others = s.others ?? (s.accounts.includes(HOME) ? [tab('s-other', 'build', HOME.id)] : [])
  useSessionStore.setState({ sessions: [tab(STARTING, 'api-server', s.pin), ...others], activeSessionId: STARTING })
  useAccountGateStore.setState({ queue: [{ sessionId: STARTING, sessionLabel: 'api-server', currentProfileId: s.pin, resolve }], restored: s.resume ? [STARTING] : [], predetermined: [] })
  ;(window as any).electronAPI = {
    accountProfiles: { authInfo: vi.fn(async () => s.accounts.map(authOf)) },
    accountUsage: { lastKnown: vi.fn(async () => s.accounts.map(usageOf)) },
    accounts: { sessions: vi.fn(async () => []) },
    machines: { status: vi.fn(async () => ({ sessions: [] })) },
  }
}

/** Forgets what a test seeded. */
export function unseed(): void {
  useAccountProfilesStore.setState({ profiles: [] })
  useAccountGateStore.setState({ queue: [], restored: [], predetermined: [] })
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  delete (window as any).electronAPI
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve() })
}

/** Seeds `s` and draws the dialog in `root`. */
export async function drawStart(root: Root, s: State, resolve: (choice: GateChoice) => void): Promise<void> {
  seed(s, resolve)
  await act(async () => { root.render(<AccountLaunchGate />) })
  await settle()
}

export const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
export const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
