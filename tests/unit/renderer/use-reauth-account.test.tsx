// @vitest-environment jsdom
/**
 * rc.14 review F7: re-authenticating an EXISTING account
 * must not report success until the credentials actually change.
 *
 * refreshIdentity only reads the identity file, and an expired account still
 * has its email there, so the old poll completed on its first 4 s tick with no
 * login having happened: needsLogin cleared, the completion callback fired, and
 * a login finished later was never observed. The poll now also requires the
 * credential generation (a stat-only stamp) to differ from the one captured
 * when the login shell opened, and the account to read as signed in.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'reauth-session' }))
const killed = vi.hoisted(() => vi.fn())
vi.mock('../../../src/renderer/ptyTracker', async (real) => ({ ...(await real<object>()), killSessionPty: killed }))

const refreshIdentityMock = vi.fn()
const credentialStampMock = vi.fn()
const listMock = vi.fn(async () => [])
;(globalThis as any).window = (globalThis as any).window ?? {}
const api = ((globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  accountProfiles: {
    list: listMock,
    refreshIdentity: refreshIdentityMock,
    credentialStamp: credentialStampMock,
  },
})

function renderHook<T>(hook: () => T): { result: { current: T }; unmount: () => void } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  const result: { current: T } = { current: undefined as unknown as T }
  const HookHost: React.FC = () => { result.current = hook(); return null }
  act(() => { root.render(<HookHost />) })
  return { result, unmount: () => { act(() => { root.unmount() }); container.remove() } }
}

const { useReauthAccount } = await import('../../../src/renderer/hooks/useReauthAccount')
const { buildSessionState } = await import('../../../src/renderer/session-persistence')

/** One poll interval plus enough microtask turns for the two awaits inside it. */
async function tick() {
  await act(async () => {
    vi.advanceTimersByTime(4100)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })
}
const session = () => useSessionStore.getState().sessions.find((s) => s.id === 'reauth-session')
/** Any length of time, with every look in it run. */
const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

describe('useReauthAccount completion', () => {
  let unmount: (() => void) | undefined
  beforeEach(() => {
    vi.useFakeTimers()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-aaa111', name: 'Work', accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
    refreshIdentityMock.mockReset()
    credentialStampMock.mockReset()
    api.accountProfiles.credentialStamp = credentialStampMock
    // The expired account: its email is still on disk, its credentials unchanged.
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '100:50', signedIn: true })
  })
  afterEach(() => { unmount?.(); unmount = undefined; vi.useRealTimers() })

  it('REGRESSION: with the email present but credentials unchanged, the login stays pending past 4 s', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    expect(session()?.needsLogin).toBe(true)

    await tick(); await tick(); await tick()
    expect(credentialStampMock.mock.calls.length).toBeGreaterThan(1)
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('completes once the credentials change and the account reads as signed in', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    expect(session()?.needsLogin).toBe(true)

    // /login rewrote .credentials.json; judged once the stamp has held for a
    // whole poll (the sign-in guard: the identity is a second write).
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await tick()
    expect(session()?.needsLogin).toBe(true)
    await tick()
    // #928: it was opened to sign in, and has: the tab closes with its card.
    expect(session()).toBeUndefined()
    expect(onDone).toHaveBeenCalledTimes(1)

    // The poll stopped: no further completion calls.
    await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a rewrite that leaves the account signed OUT does not complete', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '300:10', signedIn: false })
    await tick(); await tick()
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('an older preload without the stamp API keeps the previous email-only rule', async () => {
    api.accountProfiles.credentialStamp = undefined
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone) })
    await tick()
    expect(session()?.needsLogin).toBe(false)
    expect(session()?.label).toBe('work@corp.example')
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

// The sign-in guard (owner, 12 Dec 2026): a sign-in on this computer that
// ends as another account is caught at once. Main keeps the account's label
// and answers otherAccount; the poll then asks for the account's card again
// at once (onDone: the card reads Other account with Sign in), says so in the
// tab in one word, keeps the tab a sign-in tab, and keeps watching from that
// sign-in, so a /login as the right account still completes it.
describe('a sign-in that ends as another account', () => {
  let unmount: (() => void) | undefined
  beforeEach(() => {
    vi.useFakeTimers()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-aaa111', name: 'Work', accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
    refreshIdentityMock.mockReset()
    credentialStampMock.mockReset()
    api.accountProfiles.credentialStamp = credentialStampMock
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '100:50', signedIn: true })
  })
  afterEach(() => { unmount?.(); unmount = undefined; vi.useRealTimers() })

  it('reads the card again at once, says Other account in the tab, and keeps the tab a sign-in tab', async () => {
    const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    // /login rewrote the credentials, as another account.
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await tick()
    expect(onDone).not.toHaveBeenCalled()
    await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(session()?.needsLogin).toBe(true)
    expect(session()?.label).not.toBe('other@corp.example')
    expect(usePasteHintStore.getState().notices['reauth-session']?.text).toBe('Other account')

    // Nothing new: no second read of the card.
    await tick()
    expect(onDone).toHaveBeenCalledTimes(1)

    // A /login as the right account completes it as usual.
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '300:70', signedIn: true })
    await tick(); await tick()
    expect(session()).toBeUndefined()
    expect(onDone).toHaveBeenCalledTimes(2)
  })
})

describe('the two writes of a /login (the sign-in guard)', () => {
  let unmount: (() => void) | undefined
  beforeEach(() => {
    vi.useFakeTimers()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-aaa111', name: 'Work', accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
    refreshIdentityMock.mockReset()
    credentialStampMock.mockReset()
    api.accountProfiles.credentialStamp = credentialStampMock
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '100:50', signedIn: true })
  })
  afterEach(() => { unmount?.(); unmount = undefined; vi.useRealTimers() })

  it('new credentials beside the old identity are not taken for a finished sign-in: the identity a poll later decides', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    // The credentials are written; the identity still reads the old account.
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await tick()
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    // The identity write lands: another account.
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    await tick()
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a settled stamp whose identity is older than its credentials waits for the identity write', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    // The credentials are written and settle; the identity write has not landed.
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await tick(); await tick(); await tick()
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    // It lands: another account.
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: false })
    await tick()
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  /** A tab judged on an identity that stayed older than the credentials for the whole wait. */
  async function judgedWhileBehind() {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await tick(); await tick(); await tick(); await tick()
    expect(onDone).not.toHaveBeenCalled()
    await tick()
    return onDone
  }
  const identityNewer = () => credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: false })

  it('an identity that never moves is judged as it reads after a few polls, and the tab stays until the identity is newer', async () => {
    const onDone = await judgedWhileBehind()
    expect(onDone.mock.calls).toEqual([[]])
    // Still a sign-in tab, with its bar and its name.
    expect(session()?.needsLogin).toBe(true)
    expect(session()?.label).toBe('Sign in: Work')
    await tick(); await tick(); await tick(); await tick(); await tick()
    expect(session()).toBeDefined()
    expect(onDone).toHaveBeenCalledTimes(1)
    identityNewer()
    await tick(); await tick()
    expect(session()).toBeUndefined()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('two minutes on, with the identity still not rewritten, it is a renewal and the tab closes', async () => {
    const onDone = await judgedWhileBehind()
    await pass(100_000)
    expect(session()?.needsLogin).toBe(true)
    expect(refreshIdentityMock).toHaveBeenCalledTimes(1)
    await pass(30_000)
    expect(session()).toBeUndefined()
    expect(refreshIdentityMock).toHaveBeenCalledTimes(2)
    expect(onDone.mock.calls).toEqual([[]])
  })

  it('a new sign-in in those two minutes starts them anew', async () => {
    const onDone = await judgedWhileBehind()
    await pass(60_000)
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '300:70', signedIn: true, identityBehind: true })
    // Past two minutes of the first sign-in, not of the second.
    await pass(90_000)
    expect(session()?.needsLogin).toBe(true)
    expect(onDone.mock.calls).toEqual([[], []])
    await pass(90_000)
    expect(session()).toBeUndefined()
    expect(onDone.mock.calls).toEqual([[], []])
  })

  it('a new sign-in near the end of those two minutes, judged only after they end, keeps the tab open', async () => {
    const onDone = await judgedWhileBehind()
    await pass(110_000)
    expect(session()?.needsLogin).toBe(true)
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '300:70', signedIn: true, identityBehind: true })
    await pass(24_000)
    expect(session()?.needsLogin).toBe(true)
    // Its identity arrives: another account.
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '300:70', signedIn: true, identityBehind: false })
    await pass(180_000)
    expect(session()?.needsLogin).toBe(true)
    expect(onDone.mock.calls).toEqual([[], []])
  })

  it('an identity that names another account never closes the tab, and is asked no more once the two minutes are over', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await pass(10 * 60_000)
    expect(session()?.needsLogin).toBe(true)
    expect(onDone.mock.calls).toEqual([[true]])
    // Once as it was judged, once as the two minutes ended.
    expect(refreshIdentityMock).toHaveBeenCalledTimes(2)
  })

  it('a look with nothing to judge asks nothing of the identity', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick(); await tick(); await tick()
    expect(refreshIdentityMock).not.toHaveBeenCalled()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await tick(); await tick(); await tick(); await tick()
    expect(refreshIdentityMock).toHaveBeenCalledTimes(1)
  })

  it('an identity that is owed is asked again only once it is newer', async () => {
    await judgedWhileBehind()
    await tick(); await tick()
    expect(refreshIdentityMock).toHaveBeenCalledTimes(1)
    identityNewer()
    await tick()
    expect(refreshIdentityMock).toHaveBeenCalledTimes(2)
    expect(session()).toBeUndefined()
  })

  it('judged as another account while behind, then closed by hand once the identity is newer: not told again', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    const onNothing = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone, undefined, onNothing); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await tick(); await tick(); await tick(); await tick(); await tick()
    expect(onDone.mock.calls).toEqual([[true]])
    identityNewer()
    useSessionStore.setState({ sessions: [] } as never)
    await tick(); await tick()
    expect(onDone.mock.calls).toEqual([[true]])
    expect(onNothing).toHaveBeenCalledTimes(1)
  })

  it('an identity that arrives late and reads another account keeps the tab, and says so', async () => {
    const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
    usePasteHintStore.setState({ notices: {} } as never)
    const onDone = await judgedWhileBehind()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    identityNewer()
    await tick()
    expect(usePasteHintStore.getState().notices['reauth-session']?.text).toBe('Other account')
    await tick(); await tick()
    expect(session()?.needsLogin).toBe(true)
    expect(session()?.label).toBe('Sign in: Work')
    expect(onDone).toHaveBeenCalledTimes(1)
    // The right account, signed in after it, completes it as usual.
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '300:70', signedIn: true })
    await tick(); await tick()
    expect(session()).toBeUndefined()
    expect(onDone.mock.calls).toEqual([[], []])
  })

  it('a new sign-in as another account while it waits for the identity is told, and the tab stays', async () => {
    const onDone = await judgedWhileBehind()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '300:70', signedIn: true, identityBehind: false })
    await tick(); await tick()
    expect(session()?.needsLogin).toBe(true)
    expect(session()?.label).toBe('Sign in: Work')
    expect(onDone.mock.calls).toEqual([[], [true]])
  })

  it('a tab closed by hand while it waits for the identity tells of the sign-in no second time', async () => {
    const onDone = await judgedWhileBehind()
    identityNewer()
    useSessionStore.setState({ sessions: [] } as never)
    await tick(); await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('judged as another account while behind, the identity that arrives later is still read', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await tick(); await tick(); await tick(); await tick(); await tick()
    expect(onDone.mock.calls).toEqual([[true]])
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    identityNewer()
    await tick(); await tick()
    expect(session()).toBeUndefined()
    expect(onDone.mock.calls).toEqual([[true], []])
  })

  it('each poll reads the stamp before the identity, so an identity write between them is never missed', async () => {
    const order: string[] = []
    let stamp = '100:50'
    credentialStampMock.mockImplementation(async () => { order.push('stamp'); return { ok: true, stamp, signedIn: true } })
    refreshIdentityMock.mockImplementation(async () => { order.push('identity'); return { ok: true, email: 'work@corp.example', configDir: '/p/work' } })
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }); for (let i = 0; i < 4; i++) await Promise.resolve() })
    order.length = 0
    stamp = '200:61'
    await tick(); await tick()
    expect(order).toEqual(['stamp', 'stamp', 'identity'])
  })

  it('one poll at a time: a slow answer is not asked again over itself', async () => {
    let answer: (v: unknown) => void = () => {}
    refreshIdentityMock.mockImplementation(() => new Promise((r) => { answer = r }))
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }); for (let i = 0; i < 4; i++) await Promise.resolve() })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await tick(); await tick()
    const looked = credentialStampMock.mock.calls.length
    await tick(); await tick(); await tick()
    expect(credentialStampMock).toHaveBeenCalledTimes(looked)
    expect(refreshIdentityMock).toHaveBeenCalledTimes(1)
    await act(async () => { answer({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true }); for (let i = 0; i < 10; i++) await Promise.resolve() })
    await tick()
    expect(credentialStampMock).toHaveBeenCalledTimes(looked + 1)
  })

  // Review finding (the sign-in guard is to act at once): a tab closed after
  // the new credentials landed but before the poll judged them still gets
  // the check, so the card reads Other account now, not at the next read.
  it('a tab closed between the new credentials and the poll\'s judgement still reads the card again at once', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    await tick()
    expect(onDone).not.toHaveBeenCalled()
    // The user closes the tab before the stamp has held for a whole poll.
    useSessionStore.setState({ sessions: [] } as never)
    await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
    const asked = refreshIdentityMock.mock.calls.length
    await tick(); await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(refreshIdentityMock).toHaveBeenCalledTimes(asked)
  })

  it('a tab closed with no sign-in in it asks nothing more, and says nothing was signed in', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    const onNothing = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone, undefined, onNothing); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    const asked = refreshIdentityMock.mock.calls.length
    useSessionStore.setState({ sessions: [] } as never)
    await tick(); await tick()
    expect(onDone).not.toHaveBeenCalled()
    expect(onNothing).toHaveBeenCalledTimes(1)
    expect(refreshIdentityMock).toHaveBeenCalledTimes(asked)
  })

  it.each([
    ['the write is still under way (the identity behind)', [{ ok: true, stamp: '100:50', signedIn: true }, { ok: true, stamp: '200:61', signedIn: true, identityBehind: true }]],
    ['the stamp cannot be read at the close', [{ ok: true, stamp: '100:50', signedIn: true }, { ok: false, stamp: null, signedIn: false }]],
    ['the stamp could not be read as the tab opened', [{ ok: false, stamp: null, signedIn: false }, { ok: true, stamp: null, signedIn: false }]],
  ])('does not say nothing was signed in where %s', async (_why, [opened, closed]) => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onNothing = vi.fn()
    credentialStampMock.mockResolvedValue(closed)
    credentialStampMock.mockResolvedValueOnce(opened)
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, undefined, undefined, onNothing); for (let i = 0; i < 4; i++) await Promise.resolve() })
    useSessionStore.setState({ sessions: [] } as never)
    await tick(); await tick()
    expect(onNothing).not.toHaveBeenCalled()
  })

  it('after Other account, a tab closed with nothing more signed in says so', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    const onNothing = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone, undefined, onNothing); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await tick(); await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
    useSessionStore.setState({ sessions: [] } as never)
    await tick()
    expect(onNothing).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a tab closed while the identity write is still awaited leaves the account to its next read', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await tick()
    useSessionStore.setState({ sessions: [] } as never)
    await tick()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('after Other account, a stamp that cannot be read does not say it again', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await tick(); await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
    credentialStampMock.mockResolvedValueOnce({ ok: false, stamp: null, signedIn: false })
    await tick(); await tick(); await tick()
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

// #928: the tab was opened to sign one account in. Once that is done it closes
// with its card, as a sign-in tab of another machine does.
describe('the tab closes once the account is signed in', () => {
  let unmount: (() => void) | undefined
  const PROFILE = { id: 'profile-aaa111', name: 'Work' }
  const DUPLICATE = { kind: 'duplicate' as const, account: 'Shared@corp.example', profileIds: ['profile-bbb222'] }
  beforeEach(() => {
    vi.useFakeTimers()
    killed.mockReset()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    useAccountProfilesStore.setState({ profiles: [{ ...PROFILE, accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
    refreshIdentityMock.mockReset()
    credentialStampMock.mockReset()
    api.accountProfiles.credentialStamp = credentialStampMock
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '100:50', signedIn: true })
  })
  afterEach(() => { unmount?.(); unmount = undefined; vi.useRealTimers() })

  async function open(onDone?: (other?: boolean) => void, problem?: typeof DUPLICATE) {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    await act(async () => { result.current(PROFILE, onDone, problem); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
  }
  async function signedInAs(email: string, more: object = {}) {
    refreshIdentityMock.mockResolvedValue({ ok: true, email, configDir: '/p/work', ...more })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: `${email}:61`, signedIn: true })
    await tick(); await tick()
  }

  it('its terminal ends and its card goes, and no other tab is touched', async () => {
    useSessionStore.setState({ sessions: [{ id: 'mine', label: 'Mine', sessionType: 'local' }] } as never)
    await open()
    expect(killed).not.toHaveBeenCalled()
    await signedInAs('work@corp.example')
    expect(killed.mock.calls).toEqual([['reauth-session']])
    expect(useSessionStore.getState().sessions.map((s) => s.id)).toEqual(['mine'])
  })

  it('the session that waits for the sign-in is told first, with the tab still in front', async () => {
    let there: unknown
    await open(() => { there = [session()?.id, useSessionStore.getState().activeSessionId] })
    await signedInAs('work@corp.example')
    expect(there).toEqual(['reauth-session', 'reauth-session'])
    expect(session()).toBeUndefined()
  })

  it('a caller that throws does not keep it open', async () => {
    await open(() => { throw new Error('gone') })
    await signedInAs('work@corp.example')
    expect(session()).toBeUndefined()
  })

  it('it stays after a sign-in as another account', async () => {
    await open()
    await signedInAs('other@corp.example', { otherAccount: true })
    expect(session()?.needsLogin).toBe(true)
    expect(killed).not.toHaveBeenCalled()
  })

  // A duplicate profile: main answers otherAccount by the profile's own
  // label, which is either the shared address or the account it is for.
  const labelled = (accountEmail: string) => useAccountProfilesStore.setState({ profiles: [{ ...PROFILE, accountEmail, createdAt: 1 }] } as never)
  const staysADuplicate = (onDone: ReturnType<typeof vi.fn>) => {
    expect(session()?.needsLogin).toBe(true)
    expect(session()?.label).toBe('Sign in: Work')
    expect(killed).not.toHaveBeenCalled()
    expect(onDone.mock.calls).toEqual([[true]])
  }

  it('a duplicate labelled with the shared address: a renewal is no success, and a sign-in as its own account closes it', async () => {
    labelled('shared@corp.example')
    const onDone = vi.fn()
    await open(onDone, DUPLICATE)
    await signedInAs('shared@corp.example')
    staysADuplicate(onDone)
    // Main answers otherAccount here: the label is the shared address.
    await signedInAs('own@corp.example', { otherAccount: true })
    expect(session()).toBeUndefined()
    expect(onDone.mock.calls).toEqual([[true], []])
  })

  it('a duplicate labelled with its own address: a renewal is no success, and a sign-in as that account closes it', async () => {
    labelled('own@corp.example')
    const onDone = vi.fn()
    await open(onDone, DUPLICATE)
    // Main answers otherAccount here: the label is not the shared address.
    await signedInAs('shared@corp.example', { otherAccount: true })
    staysADuplicate(onDone)
    await signedInAs('own@corp.example')
    expect(session()).toBeUndefined()
    expect(onDone.mock.calls).toEqual([[true], []])
  })

  it('a duplicate labelled with its own address, signed in as a third account: the tab closes, and the caller hears another account', async () => {
    labelled('own@corp.example')
    const onDone = vi.fn()
    await open(onDone, DUPLICATE)
    await signedInAs('third@corp.example', { otherAccount: true })
    expect(session()).toBeUndefined()
    expect(onDone.mock.calls).toEqual([[true]])
  })

  it('a duplicate renewal seen only by the last look is no success either', async () => {
    labelled('shared@corp.example')
    const onDone = vi.fn()
    await open(onDone, DUPLICATE)
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'shared@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    useSessionStore.setState({ sessions: [] } as never)
    await tick(); await tick()
    expect(onDone.mock.calls).toEqual([[true]])
  })

  it('a duplicate judged while its identity is behind closes once the identity reads its own account', async () => {
    labelled('shared@corp.example')
    const onDone = vi.fn()
    await open(onDone, DUPLICATE)
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'shared@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await tick(); await tick(); await tick(); await tick(); await tick()
    expect(session()?.needsLogin).toBe(true)
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'own@corp.example', configDir: '/p/work', otherAccount: true })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: false })
    await tick(); await tick()
    expect(session()).toBeUndefined()
    expect(onDone.mock.calls).toEqual([[true], []])
  })

  it('it is never saved with the session set', async () => {
    await open()
    expect(session()?.transient).toBe(true)
    expect(buildSessionState().sessions).toEqual([])
    expect(buildSessionState().activeSessionId).toBeNull()
  })
})

// Main answers when the sign-in the file holds lapses (expiresAt, ms; null when
// the file gives none). A sign-in is a new one only when that time lies ahead
// and differs from the one read as the tab opened; a file that gives no time on
// either side is judged by its stamp.
describe('what counts as a new sign-in', () => {
  let unmount: (() => void) | undefined
  const HOUR = 3_600_000
  const file = (stamp: string, expiresAt: number | null) => ({ ok: true, stamp, signedIn: true, expiresAt })
  beforeEach(() => {
    vi.useFakeTimers()
    killed.mockReset()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-aaa111', name: 'Work', accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
    refreshIdentityMock.mockReset()
    credentialStampMock.mockReset()
    api.accountProfiles.credentialStamp = credentialStampMock
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
  })
  afterEach(() => { unmount?.(); unmount = undefined; vi.useRealTimers() })

  async function open(first: object) {
    const onDone = vi.fn()
    const onNothing = vi.fn()
    credentialStampMock.mockResolvedValue(first)
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone, undefined, onNothing); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    return { onDone, onNothing }
  }
  async function rewritten(next: object) {
    credentialStampMock.mockResolvedValue(next)
    await tick(); await tick(); await tick()
  }

  it('the file rewritten around the sign-in it already held is no new sign-in: the tab stays', async () => {
    const lapses = Date.now() + HOUR
    const { onDone } = await open(file('1:10', lapses))
    await rewritten(file('2:20', lapses))
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    expect(killed).not.toHaveBeenCalled()
  })

  it.each([
    ['lapsed before and after', () => Date.now() - 2 * HOUR, () => Date.now() - 2 * HOUR],
    ['lapsed, another time', () => Date.now() - 2 * HOUR, () => Date.now() - HOUR],
    ['no time read at the start', () => null, () => Date.now() - HOUR],
    ['a time ahead at the start', () => Date.now() + HOUR, () => Date.now() - HOUR],
  ])('a sign-in whose time has passed is never a finished one (%s)', async (_why, before, after) => {
    const { onDone } = await open(file('1:10', before()))
    await rewritten(file('2:20', after()))
    expect(session()?.needsLogin).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('a time ahead that differs from the one read at the start is a new sign-in', async () => {
    const { onDone } = await open(file('1:10', Date.now() - HOUR))
    await rewritten(file('2:20', Date.now() + HOUR))
    expect(session()).toBeUndefined()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['none at the start', null, 1],
    ['none afterwards', 1, null],
  ])('with a time on one side only the stamp tells (%s)', async (_why, before, after) => {
    const at = (x: number | null) => (x === null ? null : Date.now() + HOUR)
    const { onDone } = await open(file('1:10', at(before)))
    await rewritten(file('2:20', at(after)))
    expect(session()).toBeUndefined()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('after Other account, the same sign-in rewritten is not judged again, and a new one is', async () => {
    const first = Date.now() + HOUR
    const { onDone } = await open(file('1:10', first))
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'other@corp.example', configDir: '/p/work', otherAccount: true })
    await rewritten(file('2:20', first + 1000))
    expect(onDone.mock.calls).toEqual([[true]])
    await rewritten(file('3:30', first + 1000))
    expect(onDone).toHaveBeenCalledTimes(1)
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    await rewritten(file('4:40', first + 2000))
    expect(onDone.mock.calls).toEqual([[true], []])
    expect(session()).toBeUndefined()
  })

  it.each([
    ['the sign-in it already held', () => Date.now() + HOUR],
    ['a lapsed sign-in, unchanged', () => Date.now() - HOUR],
  ])('the last look goes by the same rule: %s is nothing signed in', async (_why, time) => {
    const lapses = time()
    const { onDone, onNothing } = await open(file('1:10', lapses))
    credentialStampMock.mockResolvedValue(file('2:20', lapses))
    useSessionStore.setState({ sessions: [] } as never)
    await tick(); await tick()
    expect(onDone).not.toHaveBeenCalled()
    expect(onNothing).toHaveBeenCalledTimes(1)
  })

  it('the last look never takes a time that has passed for a finished sign-in', async () => {
    const { onDone } = await open(file('1:10', Date.now() - 2 * HOUR))
    credentialStampMock.mockResolvedValue(file('2:20', Date.now() - HOUR))
    useSessionStore.setState({ sessions: [] } as never)
    await tick(); await tick()
    expect(onDone).not.toHaveBeenCalled()
  })
})

// The tab is a re-auth of an existing account, so
// its banner says so (signInAgain), not "Setting up a new account".
describe('a re-auth tab is marked as one', () => {
  it('the session it opens carries signInAgain beside needsLogin', async () => {
    vi.useFakeTimers()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-aaa111', name: 'Work', accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
    credentialStampMock.mockReset()
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '100:50', signedIn: true })
    api.accountProfiles.credentialStamp = credentialStampMock
    const { result, unmount } = renderHook(() => useReauthAccount())
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }); for (let i = 0; i < 4; i++) await Promise.resolve() })
    expect(session()?.needsLogin).toBe(true)
    expect(session()?.signInAgain).toBe(true)
    unmount()
    vi.useRealTimers()
  })

  it('the reason the card gave travels with the tab, for its banner', async () => {
    vi.useFakeTimers()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    const dup = { kind: 'duplicate' as const, account: 'work@corp.example', profileIds: ['profile-bbb222'] }
    const { result, unmount } = renderHook(() => useReauthAccount())
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, undefined, dup); for (let i = 0; i < 4; i++) await Promise.resolve() })
    expect(session()?.signInProblem).toEqual(dup)
    unmount()
    vi.useRealTimers()
  })
})

describe('the watch lives as long as the tab', () => {
  it('after the first 20 minutes it looks every 30 seconds, and a sign-in made then still closes the tab', async () => {
    vi.useFakeTimers()
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
    useAccountProfilesStore.setState({ profiles: [{ id: 'profile-aaa111', name: 'Work', accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
    refreshIdentityMock.mockReset()
    credentialStampMock.mockReset()
    api.accountProfiles.credentialStamp = credentialStampMock
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '100:50', signedIn: true })
    const { result, unmount } = renderHook(() => useReauthAccount())
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await pass(20 * 60_000)
    const atTwentyMinutes = credentialStampMock.mock.calls.length
    expect(atTwentyMinutes).toBeGreaterThanOrEqual(299)
    await pass(10 * 60_000)
    expect(credentialStampMock.mock.calls.length - atTwentyMinutes).toBeGreaterThanOrEqual(19)
    expect(credentialStampMock.mock.calls.length - atTwentyMinutes).toBeLessThanOrEqual(21)
    expect(session()?.needsLogin).toBe(true)
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await pass(61_000)
    expect(session()).toBeUndefined()
    const after = credentialStampMock.mock.calls.length
    await pass(5 * 60_000)
    expect(credentialStampMock.mock.calls.length).toBe(after)
    unmount()
    vi.useRealTimers()
  })
})
