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

/** One poll interval plus enough microtask turns for the two awaits inside it. */
async function tick() {
  await act(async () => {
    vi.advanceTimersByTime(4100)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })
}
const session = () => useSessionStore.getState().sessions.find((s) => s.id === 'reauth-session')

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
    expect(refreshIdentityMock).toHaveBeenCalled()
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
    expect(session()?.needsLogin).toBe(false)
    expect(session()?.label).toBe('work@corp.example')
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
    expect(session()?.needsLogin).toBe(false)
    expect(session()?.label).toBe('work@corp.example')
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

  it('an identity that never moves is judged as it reads after a few polls, so a sign-in is never stuck', async () => {
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    const onDone = vi.fn()
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }, onDone); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick()
    credentialStampMock.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true, identityBehind: true })
    await tick(); await tick(); await tick(); await tick()
    expect(session()?.needsLogin).toBe(true)
    await tick()
    expect(session()?.needsLogin).toBe(false)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('each poll reads the stamp before the identity, so an identity write between them is never missed', async () => {
    const order: string[] = []
    credentialStampMock.mockImplementation(async () => { order.push('stamp'); return { ok: true, stamp: '100:50', signedIn: true } })
    refreshIdentityMock.mockImplementation(async () => { order.push('identity'); return { ok: true, email: 'work@corp.example', configDir: '/p/work' } })
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }); for (let i = 0; i < 4; i++) await Promise.resolve() })
    order.length = 0
    await tick(); await tick()
    expect(order).toEqual(['stamp', 'identity', 'stamp', 'identity'])
  })

  it('one poll at a time: a slow answer is not asked again over itself', async () => {
    let answer: (v: unknown) => void = () => {}
    refreshIdentityMock.mockImplementation(() => new Promise((r) => { answer = r }))
    const { result, unmount: u } = renderHook(() => useReauthAccount())
    unmount = u
    await act(async () => { result.current({ id: 'profile-aaa111', name: 'Work' }); for (let i = 0; i < 4; i++) await Promise.resolve() })
    await tick(); await tick(); await tick()
    expect(refreshIdentityMock).toHaveBeenCalledTimes(1)
    await act(async () => { answer({ ok: true, email: 'work@corp.example', configDir: '/p/work' }); for (let i = 0; i < 10; i++) await Promise.resolve() })
    refreshIdentityMock.mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
    await tick()
    expect(refreshIdentityMock).toHaveBeenCalledTimes(2)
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

describe('an abandoned re-auth tab still stops polling', () => {
  it('after the attempt backstop, no further identity/stamp reads happen even though the login stayed pending', async () => {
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
    for (let i = 0; i < 300; i++) await tick()
    const calls = refreshIdentityMock.mock.calls.length
    expect(calls).toBeGreaterThanOrEqual(300)
    await tick(); await tick()
    expect(refreshIdentityMock.mock.calls.length).toBe(calls)
    expect(session()?.needsLogin).toBe(true)
    unmount()
    vi.useRealTimers()
  })
})
