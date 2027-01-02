// @vitest-environment jsdom
// Switch account from no account (#990): with one added account and no primary one, a Claude Code session that runs on
// none of them is offered that account, at its status line and at its card. The pick restarts the session on it with its
// conversation, the tab, the config and the config's next new tab then name it, and the control goes away again.
//
// PURE: the real doors, list, stores, switch and screen reading; a fake window.electronAPI; nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const NOW = Date.UTC(2027, 0, 1, 12, 0, 0)
const HOUR = 3_600_000
const ADDED = { id: 'profile-added', name: 'Second', accountEmail: 'second@example.com', createdAt: 1 }
const FIRST = { id: 'profile-first', name: 'First', accountEmail: 'first@example.com', createdAt: 1, isPrimary: true }
type Profile = { id: string; name: string; accountEmail: string; createdAt: number; isPrimary?: boolean; active?: boolean }

const signedIn = (p: Profile) => ({ profileId: p.id, accountEmail: p.accountEmail, oauthEmail: p.accountEmail, hasRefreshToken: true, expiresAt: NOW + HOUR, refreshTokenExpiresAt: NOW + 240 * HOUR })
let profiles: Profile[] = [ADDED]
let auth: Record<string, unknown>[] = []
let conversation: { uuid: string; cwd: string } | null = null
const kill = vi.fn()
const save = vi.fn(async (_state: unknown) => true)

;(window as any).electronAPI = {
  update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') },
  session: { save },
  pty: { kill, write: vi.fn() },
  logsdb: { getResumeTarget: vi.fn(async () => conversation) },
  accountProfiles: { authInfo: vi.fn(async () => auth), refreshIdentity: vi.fn(async () => null), list: vi.fn(async () => profiles) },
  accountUsage: { lastKnown: vi.fn(async () => []), fetchOne: vi.fn(async () => null) },
  accountWeb: { status: vi.fn(async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } })) },
  accounts: { usageHistory: vi.fn(async () => []), sessions: vi.fn(async () => []) },
  machines: { remote: { sessions: vi.fn(async () => ({ machines: [] })), onAccountsChanged: vi.fn(() => () => {}), list: async () => [], accounts: async () => ({}) } },
}

const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { endHush, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { useSwitchChoiceStore, cancelSwitchWait } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useConfigAccountsStore } = await import('../../../src/renderer/stores/configAccountsStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { resetHostAccountsStore, useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { default: HostSignInNotice } = await import('../../../src/renderer/components/HostSignInNotice')
const { buildLaunchSession } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
const { initConfigAccounts, noteConfigLaunch, configAccountEntries, _resetConfigAccountsForTest } = await import('../../../src/main/config-accounts')
const claudeScreens = await import('../shared/claude-screens')
import type { Session } from '../../../src/renderer/stores/sessionStore'

const CONFIG = { id: 'cfg1', label: 'web-app', workingDirectory: 'C:/work', color: '#89b4fa', sessionType: 'local', provider: 'claude' }
const tab = (over: Partial<Session> = {}): Session => ({
  id: 'sess-1', configId: CONFIG.id, label: 'web-app', workingDirectory: 'C:/work', model: '', color: '#89b4fa',
  status: 'idle', createdAt: 1_000, sessionType: 'local', provider: 'claude', ...over,
} as Session)

// Claude Code's own sign-in screen, as a person with no sign-in meets it. Written for this test, not recorded: numbered
// choices under a question, and no prompt box.
const POINTER = String.fromCharCode(0x276f)
const LOGIN_SCREEN = ['', ' Claude Code can be used with your Claude subscription or billed by API usage.', '', ' Select login method:', '',
  ` ${POINTER} 1. Claude account with subscription`, '   2. Anthropic Console account', '   3. 3rd-party platform', ''].map((t) => ({ text: t, typed: t }))

let el: HTMLDivElement
let root: Root
let offScreen: (() => void) | null = null
const byTest = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const pill = () => byTest('strip-account-pill')
const rowsOnList = () => [...document.body.querySelectorAll<HTMLElement>('.sw-row')]
const rowNames = () => rowsOnList().map((r) => r.querySelector('[data-testid="switch-row-name"]')!.textContent)
const addedRow = () => byTest(`switch-row-${ADDED.id}`)!
const live = () => useSessionStore.getState().getSession('sess-1')!
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
/** A press, past the moment presses are ignored for after what is under it changed. */
const click = async (target: HTMLElement | null) => {
  if (!target) throw new Error('nothing to press')
  vi.setSystemTime(Date.now() + 500)
  await act(async () => { target.click() })
  await flush()
}
const rightClickCard = async () => {
  const card = document.querySelector<HTMLElement>('button.session-card[data-session-id="sess-1"]')!
  await act(async () => { card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })) })
  await flush()
}
/** The status line, the tab's own question, the window's one list and what goes on after a sign-in, as the app mounts them. */
async function strip(session: Session, others: Session[] = []): Promise<void> {
  useSessionStore.setState({ sessions: [session, ...others], activeSessionId: session.id } as never)
  markSpawned(session.id)
  await act(async () => { root.render(<><SessionStatusStrip sessionId="sess-1" /><SwitchAccountTabHost sessionId="sess-1" shown /><HostSignInNotice /></>) })
  await flush()
}
/** The sidebar on its Running tab, with the list it opens. */
async function sidebar(session: Session): Promise<void> {
  useSessionStore.setState({ sessions: [session], activeSessionId: session.id } as never)
  markSpawned(session.id)
  await act(async () => { root.render(<><Sidebar currentView="sessions" onViewChange={() => {}} /><HostSignInNotice /></>) })
  await flush()
  await click(byTest('panel-tab-running'))
}
const accounts = (list: Profile[], signIns = list.map(signedIn) as Record<string, unknown>[]) => {
  profiles = list
  auth = signIns
  useAccountProfilesStore.setState({ profiles: list } as never)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  endHush()
  kill.mockClear()
  save.mockClear()
  conversation = null
  accounts([ADDED])
  forgetSwitchListReads()
  forgetAccountsKeptSessions()
  resetHostAccountsStore()
  useTabLinkStore.setState({ links: {} } as never)
  useSwitchMenuStore.getState().close()
  useConfigStore.setState({ configs: [CONFIG], groups: [] } as never)
  useConfigAccountsStore.setState({ entries: [], loaded: true })
  useSettingsStore.setState((st: any) => ({ isLoaded: true, settings: { ...st.settings, sidebarCompact: false, claudeEnabled: true } }) as never)
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
})
afterEach(async () => {
  cancelSwitchWait('sess-1')
  useSwitchChoiceStore.setState({ request: null, work: null })
  useSwitchMenuStore.getState().close()
  await act(async () => { root.unmount() })
  el.remove()
  document.body.innerHTML = ''
  offScreen?.()
  offScreen = null
  clearSpawned('sess-1')
  useAccountGateStore.getState().consumePredetermined('sess-1')
  _resetConfigAccountsForTest()
  vi.useRealTimers()
})

describe('one added account, no primary one: a session on none of them (the status line)', () => {
  it('offers Switch account, and the list holds that account, none marked as the one in use', async () => {
    await strip(tab())
    expect(pill()).not.toBeNull()
    await click(pill())
    expect(rowNames()).toEqual(['Second'])
    expect(addedRow().getAttribute('aria-current')).not.toBe('true')
  })

  it('a session on that account is offered nothing, and so is a session with only the primary account', async () => {
    await strip(tab({ profileId: ADDED.id }))
    expect(pill()).toBeNull()
    await act(async () => { accounts([FIRST]); useSessionStore.getState().updateSession('sess-1', { profileId: undefined }) })
    await flush()
    expect(pill()).toBeNull()
  })

  it('Ask Conductor is offered it from two accounts up only, as before', async () => {
    await strip(tab({ kind: 'ask', configId: undefined }))
    expect(pill()).toBeNull()
    await act(async () => { accounts([FIRST, ADDED]) })
    await flush()
    expect(pill()).not.toBeNull()
  })

  it.each([
    ['signed out', { auth: { profileId: ADDED.id, accountEmail: ADDED.accountEmail, credentialsMissing: true } }],
    ['inactive', { over: { active: false } }],
    ['in use', { busy: true }],
  ] as Array<[string, { auth?: Record<string, unknown>; over?: Partial<Profile>; busy?: boolean }]>)('the account reads as it does in a list of two: %s', async (_state, is) => {
    const added = { ...ADDED, ...is.over }
    const other = { id: 'profile-other', name: 'Other', accountEmail: 'other@example.com', createdAt: 1 }
    const running = is.busy ? [tab({ id: 'sess-2', label: 'api', profileId: ADDED.id })] : []
    const read = async (list: Profile[]) => {
      accounts(list, list.map((p) => (p.id === ADDED.id && is.auth ? is.auth : signedIn(p))))
      forgetSwitchListReads()
      await strip(tab(), running)
      await click(pill())
      const row = addedRow()
      const seen = { text: row.textContent, disabled: row.getAttribute('aria-disabled'), group: row.closest('[role="group"]')?.getAttribute('aria-labelledby') }
      await act(async () => { useSwitchMenuStore.getState().close() })
      endHush()
      return seen
    }
    const alone = await read([added])
    const ofTwo = await read([added, other])
    expect(alone).toEqual(ofTwo)
  })

  it('an inactive one is not picked', async () => {
    accounts([{ ...ADDED, active: false }])
    await strip(tab())
    await click(pill())
    await click(addedRow())
    expect(live().profileId).toBeUndefined()
    expect(kill).not.toHaveBeenCalled()
  })

  it('a signed out one is signed in first, and the session then goes to it', async () => {
    accounts([ADDED], [{ profileId: ADDED.id, accountEmail: ADDED.accountEmail, credentialsMissing: true }])
    await strip(tab())
    await click(pill())
    await click(addedRow())
    const signInTab = useSessionStore.getState().sessions.find((s) => s.id !== 'sess-1')!
    expect(signInTab).toMatchObject({ shellOnly: true, profileId: ADDED.id })
    expect(live().profileId).toBeUndefined()
    expect(kill).not.toHaveBeenCalled()
    // The sign-in tab says it signed in (hooks/useReauthAccount.ts, through the list).
    await act(async () => { useHostAccountsStore.getState().signInEnded(signInTab.id, '', ADDED.id, true) })
    await flush()
    expect(live().profileId).toBe(ADDED.id)
    expect(kill).toHaveBeenCalledWith('sess-1', 'restart')
  })

  it('a pick restarts the session on it with its conversation; the tab, its config and the next new tab name it; the control goes', async () => {
    const files = new Map<string, string>()
    initConfigAccounts({
      file: () => 'config-accounts.json',
      profileProviderId: () => 'claude',
      read: (f) => { const t = files.get(f); if (t === undefined) throw Object.assign(new Error('none'), { code: 'ENOENT' }); return t },
      write: (f, t) => { files.set(f, t) },
    })
    conversation = { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: 'C:/work' }
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBeUndefined()
    await strip(tab())
    await click(pill())
    await click(addedRow())
    // The conversation's question, as any switch asks it.
    await click(byTest('switch-ask-carry'))

    const after = live()
    expect(after.profileId).toBe(ADDED.id)
    expect(after.createdAt).not.toBe(1_000)
    expect(kill).toHaveBeenCalledWith('sess-1', 'restart')
    expect(JSON.stringify(save.mock.calls.at(-1)![0])).toContain(ADDED.id)
    // The start that follows takes the tab's account without asking.
    expect(useAccountGateStore.getState().consumePredetermined('sess-1')).toBe(true)
    // Main notes the account a config's start names: the record's own code, on what this tab now carries.
    noteConfigLaunch({ configId: after.configId, providerId: 'claude', profileId: after.profileId, sessionId: after.id })
    useConfigAccountsStore.getState().receive(configAccountEntries())
    expect(buildLaunchSession(CONFIG as never)!.profileId).toBe(ADDED.id)
    expect(pill()).toBeNull()
  })

  it('a session at Claude Code\'s sign-in screen is switched at once, with nothing to wait for', async () => {
    offScreen = registerScreenReader('sess-1', () => LOGIN_SCREEN)
    await strip(tab())
    await click(pill())
    await click(addedRow())
    expect(byTest('switch-ask')).toBeNull()
    expect(useSwitchChoiceStore.getState().waiting).toEqual({})
    expect(live().profileId).toBe(ADDED.id)
    expect(kill).toHaveBeenCalledWith('sess-1', 'restart')
  })

  it('a turn at work still asks first', async () => {
    offScreen = registerScreenReader('sess-1', () => claudeScreens.BUSY)
    await strip(tab())
    await click(pill())
    await click(addedRow())
    expect(byTest('switch-ask')).not.toBeNull()
    expect(live().profileId).toBeUndefined()
    expect(kill).not.toHaveBeenCalled()
  })
})

describe('the card\'s menu and the header', () => {
  it('the card offers Switch account, its list holds the one account, and a pick takes the item away', async () => {
    await sidebar(tab())
    await rightClickCard()
    await click(byTest('session-ctx-switch'))
    expect(rowNames()).toEqual(['Second'])
    await click(addedRow())
    expect(live().profileId).toBe(ADDED.id)
    await rightClickCard()
    expect(byTest('session-ctx-close')).not.toBeNull()
    expect(byTest('session-ctx-switch')).toBeNull()
  })

  it('the card of a session on that account has no Switch account', async () => {
    await sidebar(tab({ profileId: ADDED.id }))
    await rightClickCard()
    expect(byTest('session-ctx-close')).not.toBeNull()
    expect(byTest('session-ctx-switch')).toBeNull()
  })

  it('the header takes the same rule: a session that names an account that has gone is offered the one there is', async () => {
    const door = () => document.body.querySelector('[data-switch-door="head-sess-1"]')
    const draw = async (session: Session) => {
      useSessionStore.setState({ sessions: [session], activeSessionId: session.id } as never)
      await act(async () => { root.render(<SessionHeader session={session} />) })
      await flush()
    }
    await draw(tab({ profileId: 'profile-gone' }))
    expect(door()).not.toBeNull()
    await draw(tab({ profileId: ADDED.id }))
    expect(door()).toBeNull()
  })
})
