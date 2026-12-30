// @vitest-environment jsdom
//
// Plan 2.1.3-beta.32, lane L9.
//  - D49: a sign-in tab closes itself, with its card, when its sign-in
//    program ended with exit code 0 AND the machine reads the account as
//    signed in there, whether or not a tab waits on it; any other end keeps
//    it open with one reason line, the account's own word (D54): "Not signed
//    in", "Other account", "Not read". A waiting tab's start is queued first,
//    and the close never drops it.
//  - L9.3: a link a sign-in tab shows goes to main's account door
//    (accountWeb.openSignInLink, on that account's own partition); every
//    other tab's link to main's terminal-link channel (MACU42 pull request 1:
//    http and https, and an address of this computer printed on another
//    machine opens nothing), the tab's toast saying a link that did not open.
//
// PURE: the real stores, notice host and helpers; a fake window.electronAPI;
// the waiting tab's Restart is a spy, so nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HostAccountNotice, HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const restartSpy = vi.fn((_overrides?: Partial<Session>) => true)
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  useRestartSession: () => ({ restart: restartSpy }),
}))
vi.mock('../../../src/renderer/session-persistence', async () => {
  const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
  return {
    persistLastUsedAccount: vi.fn(async (id: string, profileId: string | undefined) => { useSessionStore.getState().updateSession(id, { profileId }) }),
    persistSessionProviderAccount: vi.fn(async () => {}),
    persistSessionState: vi.fn(async () => {}),
  }
})

const { default: HostSignInNotice } = await import('../../../src/renderer/components/HostSignInNotice')
const { endHush, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useHostAccountsStore, resetHostAccountsStore, handleHostAccountNotice } = await import('../../../src/renderer/stores/hostAccountsStore')
const { signInTabEnd, signInTabProfile, settleHostSignInTab, openHostTabLink } = await import('../../../src/renderer/utils/hostSignIn')
const { listenForSpawnEnd, forgetSpawnEnd } = await import('../../../src/renderer/utils/spawnEndNotice')
const { markSpawned, clearSpawned, hasSpawned } = await import('../../../src/renderer/ptyTracker')
const { registryHostProviders } = await import('../../../src/renderer/utils/hostProviderAccounts')
const { ACCOUNT_STATE_WORDS } = await import('../../../src/shared/account-state-words')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
// The app's providers, as at start (the registry kind among them).
composeRendererProviders()

const DID = 'a'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.1.0', kind: 'rocky' as const, os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 }
const STATE: RemoteMachinesState = { available: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [ROCKY], candidates: [] }
const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/src/web-app' }
const SIGN_IN_HREF = 'https://claude.ai/oauth/authorize?code=true&client_id=x'
const read = (p1: string, p2: string): HostMachineAccounts => ({
  did: DID, readAt: 1, ok: true, own: null, others: [],
  accounts: [
    { profileId: 'p1', state: p1 as never, facts: null, folder: p1 === 'signed-in-here' },
    { profileId: 'p2', state: p2 as never, facts: null, folder: p2 === 'signed-in-here' },
  ],
})

let notify: ((n: HostAccountNotice) => void) | null = null
let kill: ReturnType<typeof vi.fn>
let openExternal: ReturnType<typeof vi.fn>
let openTerminalLink: ReturnType<typeof vi.fn>
let openSignInLink: ReturnType<typeof vi.fn>
let openRegistrySignInLink: ReturnType<typeof vi.fn>
let openLocalSignInLink: ReturnType<typeof vi.fn>
let container: HTMLDivElement
let root: Root

const tab = (over: Partial<Session>): Session => ({
  id: 'tab-1', label: 'web-app', workingDirectory: '', model: '', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', provider: 'claude', sshConfig: { ...SSH }, profileId: 'p2', ...over,
})
// A sign-in tab whose run has ended (its view marked it so at the exit, before main's notice).
const signInTab = (over: Partial<Session> = {}): Session => tab({ id: 'signin-1', label: 'Sign in on Rocky: Personal', shellOnly: true, transient: true, remoteAccountSignIn: true, ptyExited: true, ...over })
const ended = (sessionId: string, state: string, exitCode?: number, profileId = 'p2'): HostAccountNotice =>
  ({ kind: 'sign-in-ended', sessionId, did: DID, profileId, state: state as never, ...(exitCode === undefined ? {} : { exitCode }) })
const has = (id: string) => useSessionStore.getState().sessions.some((s) => s.id === id)

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
async function mount(node: React.ReactNode): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<>{node}</>) })
  await settle()
}
async function push(n: HostAccountNotice) {
  await act(async () => { notify?.(n) })
  await settle()
}
const byTest = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
/** A press in the list, past the moment presses are ignored for as it appears. */
async function pressRow(id: string): Promise<void> {
  const later = Date.now() + 1000
  const clock = vi.spyOn(Date, 'now').mockReturnValue(later)
  try { await act(async () => { byTest(id)!.click() }) } finally { clock.mockRestore() }
  await settle()
}
/** The lines the sign-in tab's terminal is told (its view's listener). */
function linesOf(id: string): { lines: Array<string | null>; stop: () => void } {
  const lines: Array<string | null> = []
  const stop = listenForSpawnEnd(id, (l) => { lines.push(l) })
  return { lines, stop }
}

beforeEach(() => {
  endHush()
  restartSpy.mockClear()
  resetHostAccountsStore()
  // No case inherits the Switch account list of another.
  useSwitchMenuStore.getState().close()
  notify = null
  kill = vi.fn()
  openExternal = vi.fn(async () => {})
  openTerminalLink = vi.fn(async () => ({ opened: true }))
  usePasteHintStore.setState({ notices: {}, held: {}, queued: {}, hints: {} })
  openSignInLink = vi.fn(async () => ({ ok: true, via: 'account' }))
  openRegistrySignInLink = vi.fn(async () => ({ ok: true, via: 'private' }))
  openLocalSignInLink = vi.fn(async () => ({ ok: true, via: 'private' }))
  ;(window as any).electronAPI = {
    machines: { remote: {
      state: vi.fn(async () => STATE),
      accounts: vi.fn(async () => ({ machines: [read('signed-in-here', 'not-signed-in')] })),
      onAccountsChanged: vi.fn(() => () => {}),
      onAccountNotice: vi.fn((cb: (n: HostAccountNotice) => void) => { notify = cb; return () => { notify = null } }),
      endTab: vi.fn(async () => ({ ok: true, message: 'Ended.' })),
    } },
    pty: { kill },
    shell: { openExternal, openTerminalLink },
    accountWeb: { openSignInLink, openRegistrySignInLink, openLocalSignInLink },
  }
  useAccountProfilesStore.setState({ profiles: [
    { id: 'p1', name: 'Work', accountEmail: 'w@x.io', active: true } as never,
    { id: 'p2', name: 'Personal', accountEmail: 'p@x.io', active: true } as never,
  ] })
  useConfigStore.setState({ configs: [{ id: 'cfg-rocky', label: 'Rocky', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { ...SSH } } as never] })
  useSessionStore.setState({ sessions: [tab({})], activeSessionId: 'tab-1' })
  useHostAccountsStore.getState().setMachines(STATE)
  useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'not-signed-in')] })
})
afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  for (const id of ['signin-1', 'tab-1']) forgetSpawnEnd(id)
  delete (window as any).electronAPI
})

describe('D49, the decision (pure): close only on 0 with the account signed in there', () => {
  it('0 and signed in there (its own folder, or the machine\'s own sign-in): closes', () => {
    expect(signInTabEnd(0, 'signed-in-here')).toEqual({ close: true })
    expect(signInTabEnd(0, 'machine-own')).toEqual({ close: true })
  })

  it('any other end stays, with the account\'s own word', () => {
    expect(signInTabEnd(130, 'not-signed-in')).toEqual({ close: false, reason: 'Not signed in' })
    expect(signInTabEnd(0, 'someone-else')).toEqual({ close: false, reason: 'Other account' })
    expect(signInTabEnd(0, 'not-read')).toEqual({ close: false, reason: 'Not read' })
    expect(signInTabEnd(0, 'not-signed-in')).toEqual({ close: false, reason: 'Not signed in' })
    // Signed in, but the program did not end with 0 (or said no code): stays, and says so.
    expect(signInTabEnd(130, 'signed-in-here')).toEqual({ close: false, reason: 'Signed in' })
    expect(signInTabEnd(-1, 'signed-in-here')).toEqual({ close: false, reason: 'Signed in' })
    expect(signInTabEnd(undefined, 'signed-in-here')).toEqual({ close: false, reason: 'Signed in' })
  })

  it('the words are D54\'s own (account-state-words.ts), never a copy', () => {
    expect(signInTabEnd(0, 'someone-else')).toEqual({ close: false, reason: ACCOUNT_STATE_WORDS['someone-else'].label })
    expect(signInTabEnd(3, 'not-read')).toEqual({ close: false, reason: ACCOUNT_STATE_WORDS['not-read'].label })
  })

  it('a state it does not know reads as "Not read"', () => {
    expect(signInTabEnd(0, 'from-the-future' as never)).toEqual({ close: false, reason: 'Not read' })
  })
})

describe('D49, through the store\'s notice handler', () => {
  it('0 + signed in, no tab waiting: the sign-in tab and its card close', async () => {
    useSessionStore.setState({ sessions: [tab({}), signInTab()] })
    await mount(<HostSignInNotice />)
    await push(ended('signin-1', 'signed-in-here', 0))
    expect(has('signin-1')).toBe(false)
    expect(has('tab-1')).toBe(true)
    expect(kill).toHaveBeenCalledWith('signin-1')
    expect(restartSpy).not.toHaveBeenCalled()
  })

  it('0 + signed in, a tab waiting: its start is queued, THEN the sign-in tab closes; the wait is not dropped', async () => {
    await mount(<HostSignInNotice />)
    await push({ kind: 'launch-refused', sessionId: 'tab-1', refusal: { did: DID, machineName: 'Rocky (dev@rocky.lan:22)', profileId: 'p2', state: 'not-signed-in', signedInThere: ['p1'], text: '' } })
    await pressRow('switch-row-p2-action')
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!
    // Its run ends: its view marks it so at the exit, before main's notice.
    useSessionStore.getState().updateSession(signIn.id, { ptyExited: true })
    expect(useHostAccountsStore.getState().waiting).toHaveLength(1)
    await push(ended(signIn.id, 'signed-in-here', 0))
    expect(restartSpy).toHaveBeenCalledExactlyOnceWith({ profileId: 'p2' })
    expect(has(signIn.id)).toBe(false)
    expect(has('tab-1')).toBe(true)
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    expect(useHostAccountsStore.getState().runs).toEqual([])
  })

  it('the waiting session comes to the front as the sign-in tab goes, and the tab beside it never does', () => {
    useSessionStore.setState({ sessions: [tab({}), tab({ id: 'tab-next', needsAttention: true }), signInTab()], activeSessionId: 'signin-1' })
    useHostAccountsStore.getState().waitForSignIn({ sessionId: 'tab-1', createdAt: tab({}).createdAt, signInTabId: 'signin-1', did: DID, profileId: 'p2', mode: 'pick', carry: false })
    const front: Array<string | null> = []
    const off = useSessionStore.subscribe((s) => { if (front.at(-1) !== s.activeSessionId) front.push(s.activeSessionId) })
    handleHostAccountNotice(ended('signin-1', 'signed-in-here', 0))
    off()
    expect(has('signin-1')).toBe(false)
    expect(front).toEqual(['tab-1'])
  })

  it.each([
    ['the sign-in tab is not in front', 'tab-next', {}],
    ['the wait is for another run of that tab', 'signin-1', { createdAt: 2 }],
    ['the wait is not for a pick', 'signin-1', { mode: 'restart' as const }],
  ])('the waiting session is not brought to the front where %s', (_why, front, wait) => {
    useSessionStore.setState({ sessions: [tab({}), tab({ id: 'tab-next' }), signInTab()], activeSessionId: front })
    useHostAccountsStore.getState().waitForSignIn({ sessionId: 'tab-1', createdAt: tab({}).createdAt, signInTabId: 'signin-1', did: DID, profileId: 'p2', mode: 'pick', carry: false, ...wait })
    useHostAccountsStore.getState().signInEnded('signin-1', DID, 'p2', true)
    expect(useSessionStore.getState().activeSessionId).toBe(front)
    // The wait was taken: its run is queued.
    expect(useHostAccountsStore.getState().runs).toHaveLength(1)
  })

  it('the order: signInEnded queues the run before the tab goes', () => {
    useSessionStore.setState({ sessions: [tab({}), signInTab()] })
    const order: string[] = []
    const real = useHostAccountsStore.getState().signInEnded
    useHostAccountsStore.setState({ signInEnded: (...a) => { order.push(`queued, tab ${has('signin-1') ? 'open' : 'gone'}`); real(...a) } })
    handleHostAccountNotice(ended('signin-1', 'signed-in-here', 0))
    order.push(`after, tab ${has('signin-1') ? 'open' : 'gone'}`)
    expect(order).toEqual(['queued, tab open', 'after, tab gone'])
  })

  for (const [what, state, code, word] of [
    ['130 (Ctrl+C), not signed in', 'not-signed-in', 130, 'Not signed in'],
    ['0, signed in as another account', 'someone-else', 0, 'Other account'],
    ['0, no reading', 'not-read', 0, 'Not read'],
  ] as Array<[string, string, number, string]>) {
    it(`${what}: stays open, with one line "${word}"`, async () => {
      useSessionStore.setState({ sessions: [tab({}), signInTab()] })
      const seen = linesOf('signin-1')
      await mount(<HostSignInNotice />)
      await push(ended('signin-1', state, code))
      expect(has('signin-1')).toBe(true)
      expect(kill).not.toHaveBeenCalled()
      expect(seen.lines).toEqual([`\x1b[90m[${word}]\x1b[0m`])
      seen.stop()
    })
  }

  it('a wrong-account sign-in says "Other account" at once, with a tab waiting too (never silent), and starts nothing', async () => {
    await mount(<HostSignInNotice />)
    await push({ kind: 'launch-refused', sessionId: 'tab-1', refusal: { did: DID, machineName: 'Rocky (dev@rocky.lan:22)', profileId: 'p2', state: 'not-signed-in', signedInThere: ['p1'], text: '' } })
    await pressRow('switch-row-p2-action')
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!
    // Its run ends: its view marks it so at the exit, before main's notice.
    useSessionStore.getState().updateSession(signIn.id, { ptyExited: true })
    const seen = linesOf(signIn.id)
    await push({ ...ended(signIn.id, 'someone-else', 0), identity: 'other@x.io' } as HostAccountNotice)
    expect(seen.lines).toEqual(['\x1b[90m[Other account]\x1b[0m'])
    expect(has(signIn.id)).toBe(true)
    expect(restartSpy).not.toHaveBeenCalled()
    seen.stop()
  })

  it('a notice without a code (an older main) never closes the tab', async () => {
    useSessionStore.setState({ sessions: [tab({}), signInTab()] })
    await mount(<HostSignInNotice />)
    await push(ended('signin-1', 'signed-in-here'))
    expect(has('signin-1')).toBe(true)
  })

  it('never touches a tab that is not that sign-in tab: a plain tab, or another account\'s sign-in', () => {
    useSessionStore.setState({ sessions: [tab({}), signInTab()] })
    expect(settleHostSignInTab(ended('tab-1', 'signed-in-here', 0))).toBe('none')
    expect(settleHostSignInTab(ended('signin-1', 'signed-in-here', 0, 'p1'))).toBe('none')
    expect(settleHostSignInTab(ended('gone-tab', 'signed-in-here', 0))).toBe('none')
    expect(has('tab-1') && has('signin-1')).toBe(true)
    expect(kill).not.toHaveBeenCalled()
  })

  it('a registry account\'s sign-in tab (its account id on the tab) closes the same way', () => {
    const provider = registryHostProviders()[0]
    expect(provider, 'a registry provider is registered').toBeDefined()
    useSessionStore.setState({ sessions: [tab({}), signInTab({ provider, profileId: undefined, providerAccountId: 'acct-1' })] })
    expect(settleHostSignInTab(ended('signin-1', 'signed-in-here', 0, 'acct-1'))).toBe('closed')
    expect(has('signin-1')).toBe(false)
  })
})

// The fixer round's MAJOR 1: a Restart keeps the tab's id, and main's kill
// lets the replaced run's exit read the machine and send its notice anyway.
// That notice must never reach the restarted, live run.
describe('D49, only the run that ended', () => {
  /** What TerminalView's spawn-end listener does with a line (TerminalView.tsx
   *  listenForSpawnEnd: the line, then markExited(null): ptyExited, and the
   *  spawn tracker cleared). */
  function viewOf(id: string): { lines: Array<string | null>; stop: () => void } {
    const lines: Array<string | null> = []
    const stop = listenForSpawnEnd(id, (l) => {
      lines.push(l)
      useSessionStore.getState().updateSession(id, { ptyExited: true })
      clearSpawned(id)
    })
    return { lines, stop }
  }
  /** A sign-in tab just restarted: its record's ptyExited cleared (Restart's
   *  newRunFields) and its new run's spawn tracked (TerminalView markSpawned). */
  function restarted(): void {
    useSessionStore.setState({ sessions: [tab({}), signInTab({ ptyExited: undefined })] })
    markSpawned('signin-1')
  }
  afterEach(() => { clearSpawned('signin-1') })

  it('the replaced run\'s notice (130) after a Restart: no line, ptyExited left unset, the new run still tracked', async () => {
    restarted()
    const view = viewOf('signin-1')
    await mount(<HostSignInNotice />)
    await push(ended('signin-1', 'not-signed-in', 130))
    expect(view.lines).toEqual([])
    const s = useSessionStore.getState().sessions.find((x) => x.id === 'signin-1')
    expect(s?.ptyExited).toBeUndefined()
    expect(hasSpawned('signin-1')).toBe(true)
    expect(has('signin-1')).toBe(true)
    view.stop()
  })

  it('the replaced run\'s 0 + signed in after a Restart: the live run is not closed', async () => {
    restarted()
    await mount(<HostSignInNotice />)
    await push(ended('signin-1', 'signed-in-here', 0))
    expect(has('signin-1')).toBe(true)
    expect(kill).not.toHaveBeenCalled()
  })

  it('settleHostSignInTab says so: a live run is "running", and is left alone', () => {
    restarted()
    expect(settleHostSignInTab(ended('signin-1', 'not-signed-in', 130))).toBe('running')
    expect(settleHostSignInTab(ended('signin-1', 'signed-in-here', 0))).toBe('running')
    expect(has('signin-1')).toBe(true)
  })

  it('a run that ended and starts again on its own (its spawn still tracked) is left alone too', () => {
    useSessionStore.setState({ sessions: [tab({}), signInTab()] })
    markSpawned('signin-1')
    expect(settleHostSignInTab(ended('signin-1', 'not-signed-in', 130))).toBe('running')
  })

  it('once the new run ends, its own notice settles it as before', async () => {
    restarted()
    const view = viewOf('signin-1')
    await mount(<HostSignInNotice />)
    // The new run ends: its view marks it so, and clears its spawn tracker.
    useSessionStore.getState().updateSession('signin-1', { ptyExited: true })
    clearSpawned('signin-1')
    await push(ended('signin-1', 'not-signed-in', 130))
    expect(view.lines).toEqual(['\x1b[90m[Not signed in]\x1b[0m'])
    view.stop()
  })
})

describe('L9.3: where a tab\'s link opens', () => {
  it('a Claude sign-in tab\'s link goes to its account\'s own door, never the system browser', async () => {
    useSessionStore.setState({ sessions: [tab({}), signInTab({ profileId: 'profile-abc1' })] })
    openHostTabLink('signin-1', SIGN_IN_HREF)
    await settle()
    expect(openSignInLink).toHaveBeenCalledExactlyOnceWith('profile-abc1', SIGN_IN_HREF)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('another tab\'s link goes to main\'s terminal-link channel, with the tab\'s id, never the shared https-only one', async () => {
    useSessionStore.setState({ sessions: [tab({ profileId: 'profile-abc1' }), signInTab({ profileId: 'profile-abc1' })] })
    openHostTabLink('tab-1', SIGN_IN_HREF)
    await settle()
    expect(openTerminalLink).toHaveBeenCalledExactlyOnceWith(SIGN_IN_HREF, 'tab-1')
    expect(openExternal).not.toHaveBeenCalled()
    expect(openSignInLink).not.toHaveBeenCalled()
    expect(usePasteHintStore.getState().notices['tab-1']).toBeUndefined()
  })

  it('a registry account\'s sign-in tab, or one with no account id that reads as one, goes to the terminal-link channel', async () => {
    const provider = registryHostProviders()[0]
    useSessionStore.setState({ sessions: [signInTab({ id: 'reg', provider, profileId: 'profile-abc1' }), signInTab({ id: 'odd', profileId: '../profile-abc1' })] })
    openHostTabLink('reg', SIGN_IN_HREF)
    openHostTabLink('odd', SIGN_IN_HREF)
    await settle()
    expect(openSignInLink).not.toHaveBeenCalled()
    expect(openTerminalLink).toHaveBeenCalledTimes(2)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('a door that fails falls back to the system browser', async () => {
    openSignInLink.mockRejectedValueOnce(new Error('gone'))
    useSessionStore.setState({ sessions: [signInTab({ profileId: 'profile-abc1' })] })
    openHostTabLink('signin-1', SIGN_IN_HREF)
    await settle()
    expect(openExternal).toHaveBeenCalledExactlyOnceWith(SIGN_IN_HREF)
  })

  it('a door that answers it did not open the link (a refused request) falls back too, never silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      openSignInLink.mockResolvedValueOnce({ ok: false, error: 'invalid request' })
      useSessionStore.setState({ sessions: [signInTab({ profileId: 'profile-abc1' })] })
      openHostTabLink('signin-1', SIGN_IN_HREF)
      await settle()
      expect(openExternal).toHaveBeenCalledExactlyOnceWith(SIGN_IN_HREF)
      expect(warn).toHaveBeenCalledTimes(1)
      // The address is never logged: its query carries one-time values.
      expect(String(warn.mock.calls[0])).not.toContain('oauth')
    } finally {
      warn.mockRestore()
    }
  })

  it('a door that opened it: nothing else opens', async () => {
    useSessionStore.setState({ sessions: [signInTab({ profileId: 'profile-abc1' })] })
    openHostTabLink('signin-1', SIGN_IN_HREF)
    await settle()
    expect(openSignInLink).toHaveBeenCalledTimes(1)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('signInTabProfile: a Claude sign-in tab\'s profile id only', () => {
    expect(signInTabProfile(signInTab({ profileId: 'profile-abc1' }))).toBe('profile-abc1')
    expect(signInTabProfile(tab({ profileId: 'profile-abc1' }))).toBeNull()
    expect(signInTabProfile(signInTab({ profileId: 'p2' }))).toBeNull()
    expect(signInTabProfile(undefined)).toBeNull()
  })
})

// The sign-in guard (owner, 12 Dec 2026): every sign-in link the app opens
// goes through main's door, which opens it in a Claude account's own window
// or a private window of the default browser: a registry account's sign-in
// tab (by its registry id) and a sign-in tab on this computer as well, whose
// links go to a private window, never the account's own window.
describe('the sign-in guard: more sign-in tabs reach main\'s door', () => {
  const REG = 'acct-0123456789abcdef'
  const localSignInTab = (over: Partial<Session> = {}): Session => ({
    id: 'local-1', label: 'Sign in: Personal', workingDirectory: '', model: '', color: '#89B4FA', status: 'idle', createdAt: 1,
    sessionType: 'local', shellOnly: true, provider: 'claude', profileId: 'profile-loc1', needsLogin: true, ...over,
  })

  it('a registry account\'s sign-in tab on another machine: its registry id to the door, never a Claude partition', async () => {
    const provider = registryHostProviders()[0]
    useSessionStore.setState({ sessions: [signInTab({ id: 'reg', provider, providerAccountId: REG, profileId: undefined })] })
    openHostTabLink('reg', 'https://auth.openai.com/device')
    await settle()
    expect(openRegistrySignInLink).toHaveBeenCalledExactlyOnceWith(REG, 'https://auth.openai.com/device')
    expect(openSignInLink).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('a sign-in tab on this computer: its profile to the door as a tab on this computer, so even its sign-in address takes a private window, not the account\'s own', async () => {
    useSessionStore.setState({ sessions: [localSignInTab()] })
    openHostTabLink('local-1', SIGN_IN_HREF)
    await settle()
    expect(openLocalSignInLink).toHaveBeenCalledExactlyOnceWith('profile-loc1', SIGN_IN_HREF)
    expect(openSignInLink).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('the same tab once its account is detected (a plain shell again), or a plain local tab: the terminal-link channel', async () => {
    useSessionStore.setState({ sessions: [localSignInTab({ needsLogin: false }), localSignInTab({ id: 'plain', shellOnly: false, needsLogin: undefined })] })
    openHostTabLink('local-1', SIGN_IN_HREF)
    openHostTabLink('plain', SIGN_IN_HREF)
    await settle()
    expect(openSignInLink).not.toHaveBeenCalled()
    expect(openLocalSignInLink).not.toHaveBeenCalled()
    expect(openTerminalLink).toHaveBeenCalledTimes(2)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('a registry door that fails still opens the system browser', async () => {
    openRegistrySignInLink.mockRejectedValueOnce(new Error('gone'))
    const provider = registryHostProviders()[0]
    useSessionStore.setState({ sessions: [signInTab({ id: 'reg', provider, providerAccountId: REG, profileId: undefined })] })
    openHostTabLink('reg', 'https://auth.openai.com/device')
    await settle()
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://auth.openai.com/device')
  })

  it('a link main could open only in the normal browser: the tab says so in one word, with the reason', async () => {
    openLocalSignInLink.mockResolvedValueOnce({ ok: true, via: 'system', reason: 'Safari has no private window switch' })
    useSessionStore.setState({ sessions: [localSignInTab()] })
    openHostTabLink('local-1', 'https://docs.example.org/x')
    await settle()
    const n = usePasteHintStore.getState().notices['local-1']
    expect(n?.text).toBe('Normal window')
    expect(n?.title).toBe('Safari has no private window switch')
    // Main opened it already: the renderer does not open it a second time.
    expect(openExternal).not.toHaveBeenCalled()
  })
})

// MACU42 pull request 1 (2.1.3-beta.42, #788): a link of a terminal that did
// not open says so in the tab's own toast, in a state's words and never in
// silence. A sign-in tab's account door stays https only (main checks), so an
// http address there is said before any door is asked.
describe('a link of a terminal that did not open says so in the tab\'s toast', () => {
  const noticeOf = (id: string) => usePasteHintStore.getState().notices[id]

  it('main answers that the address is the other machine\'s own: "On the other machine", and nothing else opened', async () => {
    openTerminalLink.mockResolvedValueOnce({ opened: false, why: 'other-machine' })
    useSessionStore.setState({ sessions: [tab({})] })
    openHostTabLink('tab-1', 'http://localhost:3000/')
    await settle()
    expect(openTerminalLink).toHaveBeenCalledExactlyOnceWith('http://localhost:3000/', 'tab-1')
    expect(noticeOf('tab-1')).toMatchObject({ text: 'On the other machine', tone: 'info' })
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('main refuses it for any other reason: "Not opened"', async () => {
    openTerminalLink.mockResolvedValueOnce({ opened: false, why: 'refused' })
    useSessionStore.setState({ sessions: [tab({})] })
    openHostTabLink('tab-1', 'http://example.org/')
    await settle()
    expect(noticeOf('tab-1')).toMatchObject({ text: 'Not opened', tone: 'info' })
  })

  it('the channel fails, or is not there, or answers nothing: "Not opened", never silence', async () => {
    openTerminalLink.mockRejectedValueOnce(new Error('gone'))
    useSessionStore.setState({ sessions: [tab({})] })
    openHostTabLink('tab-1', 'http://example.org/')
    await settle()
    expect(noticeOf('tab-1')).toMatchObject({ text: 'Not opened' })
    usePasteHintStore.getState().dismiss('tab-1')
    openTerminalLink.mockResolvedValueOnce(undefined)
    openHostTabLink('tab-1', 'http://example.org/')
    await settle()
    expect(noticeOf('tab-1')).toMatchObject({ text: 'Not opened' })
    usePasteHintStore.getState().dismiss('tab-1')
    delete (window as any).electronAPI.shell.openTerminalLink
    openHostTabLink('tab-1', 'http://example.org/')
    await settle()
    expect(noticeOf('tab-1')).toMatchObject({ text: 'Not opened' })
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('a link that opened says nothing', async () => {
    useSessionStore.setState({ sessions: [tab({})] })
    openHostTabLink('tab-1', 'http://example.org/')
    await settle()
    expect(openTerminalLink).toHaveBeenCalledTimes(1)
    expect(noticeOf('tab-1')).toBeUndefined()
  })

  it('a partner terminal\'s link: its id goes to main (which reads where it runs), its toast is the tab\'s', async () => {
    openTerminalLink.mockResolvedValueOnce({ opened: false, why: 'other-machine' })
    useSessionStore.setState({ sessions: [tab({})] })
    openHostTabLink('tab-1-partner', 'http://localhost:3000/')
    await settle()
    expect(openTerminalLink).toHaveBeenCalledExactlyOnceWith('http://localhost:3000/', 'tab-1-partner')
    expect(noticeOf('tab-1')).toMatchObject({ text: 'On the other machine' })
    expect(noticeOf('tab-1-partner')).toBeUndefined()
  })

  it('a sign-in tab\'s http link: no door is asked (they stay https only) and nothing opens, and it says Not opened', async () => {
    const provider = registryHostProviders()[0]
    const local = (id: string): Session => ({ ...signInTab({ id, profileId: 'profile-loc1', sessionType: 'local' }), needsLogin: true, ptyExited: undefined })
    useSessionStore.setState({ sessions: [
      signInTab({ profileId: 'profile-abc1' }),
      signInTab({ id: 'reg', provider, providerAccountId: 'acct-0123456789abcdef', profileId: undefined }),
      local('loc'),
    ] })
    for (const id of ['signin-1', 'reg', 'loc']) {
      openHostTabLink(id, 'http://localhost:3000/')
      await settle()
      expect(noticeOf(id), id).toMatchObject({ text: 'Not opened' })
    }
    expect(openSignInLink).not.toHaveBeenCalled()
    expect(openRegistrySignInLink).not.toHaveBeenCalled()
    expect(openLocalSignInLink).not.toHaveBeenCalled()
    expect(openTerminalLink).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('a sign-in tab\'s https link still goes to its door, and says nothing', async () => {
    useSessionStore.setState({ sessions: [signInTab({ profileId: 'profile-abc1' })] })
    openHostTabLink('signin-1', SIGN_IN_HREF)
    await settle()
    expect(openSignInLink).toHaveBeenCalledExactlyOnceWith('profile-abc1', SIGN_IN_HREF)
    expect(noticeOf('signin-1')).toBeUndefined()
  })
})
