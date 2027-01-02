// @vitest-environment jsdom
/**
 * #928: what is in front once the app closes the sign-in tab on this computer.
 * A sign-in started on the Accounts or Insights page brings the user back to
 * that page; one started from the Switch account list brings the session that
 * waits for it. Either way no neighbouring tab comes to the front in between,
 * so its terminal does not take the keyboard and keeps its mark. A user who has
 * gone elsewhere meanwhile is left there.
 *
 * Real hook, real page tabs, real tab focus rule, real waiting record.
 */
import React, { useEffect, useLayoutEffect, useRef } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { useHostAccountsStore, resetHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { usePaneOcclusionStore } from '../../../src/renderer/stores/paneOcclusionStore'
import { usePageTabs, type UsePageTabs } from '../../../src/renderer/hooks/usePageTabs'
import { useActiveTabEffect } from '../../../src/renderer/hooks/useActiveTabEffect'
import { listenOpenPage, openPage } from '../../../src/renderer/lib/openPage'
import { goToSession, listenGoToSession } from '../../../src/renderer/lib/goToSession'
import type { PageView } from '../../../src/renderer/page-tabs'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

/** The ids the next tabs take; with none left, 'reauth-session'. */
const tabIds = vi.hoisted(() => ({ next: [] as string[] }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => tabIds.next.shift() ?? 'reauth-session' }))
vi.mock('../../../src/renderer/ptyTracker', async (real) => ({ ...(await real<object>()), killSessionPty: vi.fn() }))

const refreshIdentity = vi.fn()
const credentialStamp = vi.fn()
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  accountProfiles: { list: vi.fn(async () => []), refreshIdentity, credentialStamp },
}

const { useReauthAccount } = await import('../../../src/renderer/hooks/useReauthAccount')

const PROFILE = { id: 'profile-aaa111', name: 'Work' }
/** The terminals that were given the keyboard, by tab id. */
let typedInto: string[] = []
let pages: UsePageTabs
let reauth: ReturnType<typeof useReauthAccount>

function Tab({ id, isActive }: { id: string; isActive: boolean }) {
  const term = useRef({ rows: 1, refresh: () => {}, focus: () => { typedInto.push(id) } } as never)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const acked = useRef(false)
  useActiveTabEffect(id, isActive, term, timer, acked)
  return null
}

/** The runs the waiting record gave, each with whether it takes the user along. */
let ran: Array<[string, boolean]> = []
/** What HostSignInNotice's runner does of the front: a run marked `back` goes to its session. */
function Runner() {
  const runs = useHostAccountsStore((s) => s.runs)
  useEffect(() => {
    for (const r of runs) {
      ran.push([r.sessionId, r.back === true])
      useHostAccountsStore.getState().takeRun(r.id)
      if (r.back) goToSession(r.sessionId)
    }
  }, [runs])
  return null
}

/** The parts of App that decide what is in front. */
function Shell() {
  const tabs = usePageTabs()
  pages = tabs
  reauth = useReauthAccount()
  const { view, show } = tabs
  useLayoutEffect(() => { usePaneOcclusionStore.getState().setActiveView(view) }, [view])
  useEffect(() => listenOpenPage(show), [show])
  useEffect(() => listenGoToSession(() => show('sessions')), [show])
  const sessions = useSessionStore((s) => s.sessions)
  const active = useSessionStore((s) => s.activeSessionId)
  return <><Runner />{sessions.map((s) => <Tab key={s.id} id={s.id} isActive={s.id === active && view === 'sessions'} />)}</>
}

const tab = (id: string, more: object = {}) => ({ id, label: id, sessionType: 'local', workingDirectory: '', status: 'idle', createdAt: 1, ...more }) as never
const session = (id: string) => useSessionStore.getState().sessions.find((s) => s.id === id)
const front = () => useSessionStore.getState().activeSessionId

let root: Root
let box: HTMLDivElement
async function pass(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
async function run(fn: () => void) { await act(async () => { fn() }); await pass(50) }

beforeEach(async () => {
  vi.useFakeTimers()
  typedInto = []
  ran = []
  tabIds.next = []
  resetHostAccountsStore()
  usePaneOcclusionStore.getState().setActiveView('sessions')
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false } as never)
  useAccountProfilesStore.setState({ profiles: [{ ...PROFILE, accountEmail: 'work@corp.example', createdAt: 1 }] } as never)
  refreshIdentity.mockReset().mockResolvedValue({ ok: true, email: 'work@corp.example', configDir: '/p/work' })
  credentialStamp.mockReset().mockResolvedValue({ ok: true, stamp: '100:50', signedIn: true })
  box = document.createElement('div')
  document.body.appendChild(box)
  root = createRoot(box)
  await act(async () => { root.render(<Shell />) })
})
afterEach(async () => {
  // The watch ends at its next look once its tab is gone.
  useSessionStore.setState({ sessions: [], activeSessionId: null } as never)
  await pass(31_000)
  act(() => { root.unmount() })
  box.remove()
  resetHostAccountsStore()
  vi.useRealTimers()
})

/** As the Accounts and Insights pages do: the page is up, the sign-in starts, the sessions show. */
async function signInFrom(page: PageView) {
  await run(() => useSessionStore.setState({ sessions: [tab('next')], activeSessionId: 'next' } as never))
  await run(() => pages.show(page))
  await run(() => { reauth(PROFILE) })
  await run(() => pages.show('sessions'))
  expect(front()).toBe('reauth-session')
  // The neighbour gets something to show while the user is away signing in.
  await run(() => useSessionStore.getState().updateSession('next', { needsAttention: true }))
  typedInto = []
}
async function signsIn() {
  await pass(4100)
  credentialStamp.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
  await pass(12_000)
  expect(session('reauth-session')).toBeUndefined()
}

describe('the page the sign-in was started from', () => {
  it.each(['accounts', 'insights'] as const)('closed while in front, the tab takes the user back to %s, and the tab beside it keeps its mark', async (page) => {
    await signInFrom(page)
    await signsIn()
    expect(pages.view).toBe(page)
    expect(session('next')?.needsAttention).toBe(true)
    expect(typedInto).toEqual([])
  })

  it('a page closed meanwhile is opened again', async () => {
    await signInFrom('insights')
    await run(() => pages.close('insights'))
    expect(pages.openPageTabs).toEqual([])
    await signsIn()
    expect(pages.view).toBe('insights')
    expect(pages.openPageTabs).toEqual(['insights'])
    expect(typedInto).toEqual([])
  })

  it('with another session in front the user is left there', async () => {
    await signInFrom('accounts')
    await run(() => useSessionStore.getState().setActiveSession('next'))
    await signsIn()
    expect(pages.view).toBe('sessions')
    expect(front()).toBe('next')
  })

  it('with another page in front the user is left there', async () => {
    await signInFrom('accounts')
    await run(() => pages.show('settings'))
    await signsIn()
    expect(pages.view).toBe('settings')
  })

  it('a sign-in started from the sessions brings no page', async () => {
    await run(() => useSessionStore.setState({ sessions: [tab('next')], activeSessionId: 'next' } as never))
    await run(() => { reauth(PROFILE) })
    await signsIn()
    expect(pages.view).toBe('sessions')
    expect(front()).toBe('next')
  })
})

/** A sign-in the Switch account list starts for the session 'waiting', as
 *  SwitchMenu does it (its own look at the row left out). */
async function switchSignIn() {
  await run(() => useSessionStore.setState({ sessions: [tab('waiting'), tab('next')], activeSessionId: 'waiting' } as never))
  await run(() => {
    const tabId: string = reauth(PROFILE, (other) => {
      if (other !== true) useHostAccountsStore.getState().signInEnded(tabId, '', PROFILE.id, true)
    })
    useHostAccountsStore.getState().waitForSignIn({ sessionId: 'waiting', createdAt: 1, profileId: PROFILE.id, mode: 'pick', carry: false, did: '', signInTabId: tabId })
  })
}

describe('the Switch account list', () => {
  it('the waiting session comes to the front as the tab goes, and the tab beside it keeps its mark', async () => {
    await switchSignIn()
    expect(front()).toBe('reauth-session')
    await run(() => useSessionStore.getState().updateSession('next', { needsAttention: true }))
    typedInto = []
    await signsIn()
    expect(front()).toBe('waiting')
    expect(pages.view).toBe('sessions')
    expect(session('next')?.needsAttention).toBe(true)
    expect(typedInto).toEqual(['waiting'])
    expect(ran).toEqual([['waiting', true]])
  })

  it('a user on another page as the sign-in lands stays there, and the waiting session still goes on', async () => {
    await switchSignIn()
    await run(() => pages.show('settings'))
    typedInto = []
    await signsIn()
    expect(pages.view).toBe('settings')
    expect(typedInto).toEqual([])
    expect(ran).toEqual([['waiting', false]])
  })

  it('with a second sign-in tab of the account, the one that brings its page is not followed by the other taking it away', async () => {
    tabIds.next = ['reauth-first', 'reauth-second']
    await switchSignIn()
    await run(() => pages.show('accounts'))
    // Opened so that it looks just before the first one does.
    await pass(3800)
    await run(() => { reauth(PROFILE) })
    await run(() => pages.show('sessions'))
    expect(front()).toBe('reauth-second')
    typedInto = []
    await pass(4050)
    credentialStamp.mockResolvedValue({ ok: true, stamp: '200:61', signedIn: true })
    await pass(20_000)
    expect(useSessionStore.getState().sessions.map((s) => s.id)).toEqual(['waiting', 'next'])
    expect(pages.view).toBe('accounts')
    expect(typedInto).toEqual([])
    expect(ran).toEqual([['waiting', false]])
  })
})

describe('how App hears the page to bring', () => {
  it('only a page is shown for it', async () => {
    const show = vi.fn()
    const off = listenOpenPage(show)
    await run(() => { openPage('sessions' as PageView); openPage('no-such-page' as PageView) })
    expect(show).not.toHaveBeenCalled()
    await run(() => { openPage('accounts') })
    expect(show.mock.calls).toEqual([['accounts']])
    off()
  })

  it('App listens with the rail\'s own call', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8')
    expect(app).toContain('useEffect(() => listenOpenPage(setView), [setView])')
  })
})
