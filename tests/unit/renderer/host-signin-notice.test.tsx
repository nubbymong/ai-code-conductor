// @vitest-environment jsdom
//
// 2.1.3-beta.20 section 5 (the approved mockup "Accounts across machines",
// frames 2 and 3, Claude Code rows only): the not-signed-in notice beside
// AccountLaunchGate, and Switch Account on a tab through the session helper.
//  - A helper tab whose launch started nothing for its account (main's
//    launch-refused push) asks how it signs in there: Sign in on <machine>,
//    another account signed in there, Cancel. Lend from this computer is not
//    offered (not built yet; Q7).
//  - Sign in on <machine> opens a sign-in tab on that machine's saved config;
//    once it ends signed in, the waiting tab starts on that account.
//  - Switch Account on a helper tab to an account not signed in there opens
//    the notice and switches nothing; to one signed in there, a kept session
//    is ended first and the tab starts on it with its conversation. Today's
//    plain SSH tab never switches.
//
// 2.1.3-beta.44 (the approved drawing "Switch account" v4): the notice is the
// one Switch account list, open for the tab with the notice's answers kept.
// The notice's account carries Sign in on its row, an account signed in there
// is one press (the notice's "Use this account"), and closing the list is its
// Cancel. No sentence and no Adopt (owner, 2026-12-09: adoption is part of the
// first install); the Adopt question itself, its words and its result stay,
// asked from the Accounts bar and the Machines page (askAdopt).
//
// PURE: the real notice, stores and hook; a fake window.electronAPI; the
// tab's Restart is a spy (useRestartSession is mocked), so nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HostAccountNotice, HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import '../../helpers/window-providers'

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
const { endHush, openSwitchMenu, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { ACCOUNT_STATE_WORDS } = await import('../../../src/shared/account-state-words')
const { USED_BY_ANOTHER_INSTALL } = await import('../../../src/renderer/components/accounts/words')
const { sentencesIn } = await import('./no-sentence-harness')
const { useSwitchAccount, useSwitchChoiceStore, answerSwitchChoice, claudeSwitchBackTarget, forgetClosedTabSwitch, switchHelperTabNoted } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useHostAccountsStore, resetHostAccountsStore, pruneHostWaits, noteStartCarried, startCarried, startedFresh, SIGN_IN_WAIT_MS, SIGN_IN_END_GRACE_MS } = await import('../../../src/renderer/stores/hostAccountsStore')

const DID = 'a'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.1.0', kind: 'rocky' as const, os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 }
const STATE: RemoteMachinesState = { available: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [ROCKY], candidates: [] }
const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/src/web-app' }
/** Main's reason for a folder Adopt did not adopt (prepareAccountFolder). */
const GONE = "the account's folder on rocky.lan is not there any more"
const read = (p1: string, p2: string): HostMachineAccounts => ({
  did: DID, readAt: 1, ok: true, own: null, others: [],
  accounts: [
    { profileId: 'p1', state: p1 as never, facts: null, folder: p1 === 'signed-in-here' },
    { profileId: 'p2', state: p2 as never, facts: null, folder: p2 === 'signed-in-here' },
  ],
})

/** The machine's read, in the store and as main answers the dialog's re-read. */
function there(r: HostMachineAccounts): void {
  ;(window as any).electronAPI.machines.remote.accounts.mockResolvedValue({ machines: [r] })
  useHostAccountsStore.getState().setAccounts({ machines: [r] })
}

let notify: ((n: HostAccountNotice) => void) | null = null
let endTab: ReturnType<typeof vi.fn>
let container: HTMLDivElement
let root: Root

const tab = (over: Partial<Session>): Session => ({
  id: 'tab-1', label: 'web-app', workingDirectory: '', model: '', color: '#fff', status: 'idle', createdAt: 1,
  sessionType: 'ssh', provider: 'claude', sshConfig: { ...SSH }, profileId: 'p2', ...over,
})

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
const dialog = () => document.querySelector('[data-testid="switch-list"]')
const byTest = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
// The list ignores a press for a moment after what is under the pointer has
// changed: each press here is made a while after the one before it (the clock
// these tests read moves a second on for each).
const realNow = Date.now.bind(Date)
let later = 0
let clock: { mockRestore: () => void } | null = null
async function click(el: Element | null) {
  expect(el, 'the control is there').not.toBeNull()
  later += 1000
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
/** The list's own way of closing: Escape. */
async function closeList() {
  await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  await settle()
}
/** The line a row's reason reads as, the pointer on it. */
async function reason(row: Element | null): Promise<string | null> {
  expect(row, 'the row is there').not.toBeNull()
  await act(async () => { row!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
  return byTest('switch-row-reason')?.textContent ?? null
}
async function push(n: HostAccountNotice) {
  await act(async () => { notify?.(n) })
  await settle()
}
const refused = (sessionId: string, state: 'not-signed-in' | 'someone-else' | 'not-read', signedInThere = ['p1']): HostAccountNotice => ({
  kind: 'launch-refused', sessionId,
  refusal: { did: DID, machineName: 'Rocky (dev@rocky.lan:22)', profileId: 'p2', state, signedInThere, text: 'Personal is not signed in on Rocky, so this tab started nothing.' },
})

beforeEach(() => {
  endHush()
  later = 0
  clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + later)
  restartSpy.mockClear()
  resetHostAccountsStore()
  useSwitchMenuStore.getState().close()
  forgetSwitchListReads()
  useSwitchChoiceStore.getState().clear()
  // L5.4: where a tab was switched from is noted per tab id; none carries over between cases.
  for (const id of ['tab-1', 'tab-2', 'tab-3', 'tab-4']) forgetClosedTabSwitch(id)
  notify = null
  endTab = vi.fn(async () => ({ ok: true, message: 'Ended.' }))
  ;(window as any).electronAPI = {
    machines: { remote: {
      state: vi.fn(async () => STATE),
      accounts: vi.fn(async () => ({ machines: [read('signed-in-here', 'not-signed-in')] })),
      onAccountsChanged: vi.fn(() => () => {}),
      onAccountNotice: vi.fn((cb: (n: HostAccountNotice) => void) => { notify = cb; return () => { notify = null } }),
      endTab,
      accountsAdopt: vi.fn(async () => ({ ok: true, message: 'Adopted Personal: its folder there is this computer\'s now.', adopted: ['p2'] })),
    } },
    pty: { kill: vi.fn() },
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
  clock?.mockRestore()
  act(() => root?.unmount())
  container?.remove()
  delete (window as any).electronAPI
})

describe('the not-signed-in notice before a helper launch (frame 2)', () => {
  it('a launch that started nothing opens the one list: the machine by its name, Sign in on the notice\'s account, the account signed in there to press; no Lend, no sentence', async () => {
    await mount(<HostSignInNotice />)
    expect(dialog()).toBeNull()
    await push(refused('tab-1', 'not-signed-in'))
    expect(dialog()).not.toBeNull()
    expect(byTest('switch-list-machine')?.textContent).toBe('Rocky')
    // The tab's own account (the one refused): its tick, and Sign in.
    expect(byTest('switch-row-p2')?.getAttribute('aria-current')).toBe('true')
    expect(byTest('switch-row-p2-action')?.textContent).toBe('Sign in')
    // Signed in there: one press.
    expect(byTest('switch-row-p1')?.tagName).toBe('BUTTON')
    expect(byTest('switch-row-p1')?.getAttribute('data-action')).toBe('switch')
    expect(byTest('switch-row-p1-action')).toBeNull()
    // Lend from this computer is left out, not greyed (Q7); no Adopt; no sentence.
    expect(document.body.textContent).not.toMatch(/lend|adopt/i)
    expect(dialog()!.querySelector('p')).toBeNull()
    // The no-sentence helper, over the notice-driven dialog.
    expect(sentencesIn(dialog()!, ['Rocky', 'Work', 'Personal', 'Hobby'])).toEqual([])
  })

  it.each([['left', 0], ['right', 2]] as const)('a %s press outside the notice\'s list is its Cancel, and reaches nothing under it', async (_word, button) => {
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    later += 1000
    const under = document.createElement('div')
    const heard: string[] = []
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu']) under.addEventListener(t, () => heard.push(t))
    document.body.appendChild(under)
    // The release's events come in one task, as a browser sends them.
    for (const part of [['pointerdown', 'mousedown'], ['pointerup', 'mouseup', button === 2 ? 'contextmenu' : 'click']]) {
      await act(async () => { for (const type of part) under.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button, detail: 1 })) })
    }
    await settle()
    expect(dialog()).toBeNull()
    expect(useHostAccountsStore.getState().notices).toEqual([])
    expect(restartSpy).not.toHaveBeenCalled()
    expect(heard).toEqual([])
    under.remove()
  })

  it('signed in there as another account: Sign in, its one reason line as the hover; with no other account signed in there, nothing to press', async () => {
    there(read('not-signed-in', 'someone-else'))
    await mount(<HostSignInNotice />)
    await push({ kind: 'launch-refused', sessionId: 'tab-1', refusal: { did: DID, machineName: 'Rocky (dev@rocky.lan:22)', profileId: 'p2', state: 'someone-else', identity: 'other@x.io', signedInThere: [], text: '' } })
    expect(byTest('switch-row-p2-action')?.textContent).toBe('Sign in')
    expect(await reason(byTest('switch-row-p2'))).toBe('Other account')
    expect(dialog()!.querySelector('button[data-action="switch"]')).toBeNull()
  })

  it('asks nothing for a machine whose accounts could not be read, a sign-in tab, or a tab closed since', async () => {
    useSessionStore.setState({ sessions: [tab({}), tab({ id: 'signin-1', shellOnly: true, transient: true, remoteAccountSignIn: true })] })
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-read', []))
    await push(refused('signin-1', 'not-signed-in'))
    await push(refused('gone-tab', 'not-signed-in'))
    expect(dialog()).toBeNull()
  })

  it('Sign in opens a sign-in tab on its saved config and the list goes; its row reads Signing in while it runs, and once it ends signed in, the tab starts on that account', async () => {
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p2-action'))
    // The notice is answered and the list has gone; opened again, the row
    // reads Signing in and takes no press.
    expect(useHostAccountsStore.getState().notices).toEqual([])
    expect(dialog()).toBeNull()
    await act(async () => { openSwitchMenu('tab-1', 'strip', null, false) })
    await settle()
    expect(byTest('switch-row-p2-action')?.textContent).toBe('Signing in')
    expect(byTest('switch-row-p2')?.getAttribute('aria-disabled')).toBe('true')
    await closeList()
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)
    expect(signIn).toMatchObject({ label: 'Sign in on Rocky: Personal', sessionType: 'ssh', shellOnly: true, transient: true, provider: 'claude', profileId: 'p2' })
    expect(signIn?.sshConfig).toMatchObject({ host: 'rocky.lan', port: 22, username: 'dev', detachable: false })
    expect(useSessionStore.getState().activeSessionId).toBe(signIn?.id)
    expect(restartSpy).not.toHaveBeenCalled()
    // A sign-in of another account there lets nothing go on.
    await push({ kind: 'sign-in-ended', sessionId: signIn!.id, did: DID, profileId: 'p1', state: 'signed-in-here' })
    expect(restartSpy).not.toHaveBeenCalled()
    await push({ kind: 'sign-in-ended', sessionId: signIn!.id, did: DID, profileId: 'p2', state: 'signed-in-here' })
    expect(restartSpy).toHaveBeenCalledTimes(1)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2' })
  })

  it('a sign-in that ended not signed in (or as another account) starts nothing', async () => {
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p2-action'))
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!
    await push({ kind: 'sign-in-ended', sessionId: signIn.id, did: DID, profileId: 'p2', state: 'someone-else', identity: 'other@x.io' })
    expect(restartSpy).not.toHaveBeenCalled()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })

  // 2.1.3-beta.32 (plan D41): a machine is added by its
  // address, so it may have no saved config. With none that serves, the tab
  // starts from the machine's own record (its user, address and port, the
  // user's keys). Step L5.5: so does one that signs in with its saved
  // password (main's askpass gives its ssh the password kept under its id).
  it('no saved SSH config reaches the machine: the tab starts from its record', async () => {
    useConfigStore.setState({ configs: [] })
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p2-action'))
    expect(byTest('switch-list-problem')).toBeNull()
    expect(useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)?.sshConfig).toMatchObject({ host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~' })
  })

  // 2.1.3-beta.32 step L5.5: a machine that signs in with
  // its saved password has a sign-in config too: the tab starts from its
  // record, carrying no password and naming no saved config; main's askpass
  // gives its ssh the password kept under the machine's id.
  it('no saved SSH config reaches a machine that signs in with its saved password: the tab starts from its record too, with no password in it', async () => {
    useConfigStore.setState({ configs: [] })
    useHostAccountsStore.getState().setMachines({ ...STATE, machines: [{ ...ROCKY, signIn: 'password' }] })
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p2-action'))
    expect(byTest('switch-list-problem')).toBeNull()
    const tab = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)
    expect(tab?.sshConfig).toMatchObject({ host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~' })
    expect(tab?.sshConfig?.hasPassword).toBeUndefined()
    expect(tab?.configId).toBeUndefined()
  })

  it('a press on an account signed in there starts the tab on it (a new tab: a new conversation); closing the list starts nothing', async () => {
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    await closeList()
    expect(dialog()).toBeNull()
    expect(restartSpy).not.toHaveBeenCalled()
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p1'))
    expect(dialog()).toBeNull()
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p1' })
    expect(useSessionStore.getState().sessions.find((s) => s.id === 'tab-1')?.profileId).toBe('p1')
  })
})

function SwitchHarness({ session, onReady }: { session: Session; onReady: (fn: (id: string, p: string | undefined) => void) => void }) {
  const fn = useSwitchAccount(session)
  React.useEffect(() => { onReady(fn) }, [fn, onReady])
  return null
}

describe('Switch Account on a tab through the session helper (frame 3)', () => {
  /** L5.1: a switch that goes straight to the restart of a
   *  tab that started asks first whether to carry its conversation. The
   *  answer given here (`carry`, as every switch did before; `none` leaves
   *  the question open). */
  async function switchTo(session: Session, profileId: string, answer: 'carry' | 'new' | 'cancel' | 'none' = 'carry') {
    useSessionStore.setState({ sessions: [session] })
    let fn: ((id: string, p: string | undefined) => void) | null = null
    await mount(<><HostSignInNotice /><SwitchHarness session={session} onReady={(f) => { fn = f }} /></>)
    await act(async () => { fn!(session.id, profileId) })
    if (answer !== 'none' && useSwitchChoiceStore.getState().request) await act(async () => { answerSwitchChoice(answer) })
    await settle()
  }
  const kept = tab({ id: 'tab-2', profileId: 'p1', remoteVia: 'helper', remoteDid: DID })

  it('an account not signed in on that machine: the notice opens and nothing switches', async () => {
    // Review MINOR (L5.1): the question comes first here too;
    // Cancel opens nothing.
    await switchTo(kept, 'p2', 'none')
    expect(useSwitchChoiceStore.getState().request).toMatchObject({ sessionId: 'tab-2', toId: 'p2' })
    expect(dialog()).toBeNull()
    await act(async () => { answerSwitchChoice('cancel') })
    await settle()
    expect(dialog()).toBeNull()
    act(() => root.unmount())
    container.remove()
    await switchTo(kept, 'p2', 'carry')
    expect(dialog()).not.toBeNull()
    expect(byTest('switch-list-rows')!.getAttribute('aria-label')).toBe('Switch account')
    expect(byTest('switch-row-p2-action')?.textContent).toBe('Sign in')
    expect(useHostAccountsStore.getState().notices[0]).toMatchObject({ kind: 'switch', carry: true })
    expect(useHostAccountsStore.getState().notices[0].newConversation).toBeUndefined()
    // The tab's own account has its tick; no other account is signed in there.
    expect(byTest('switch-row-p1')?.getAttribute('aria-current')).toBe('true')
    expect(dialog()!.querySelector('button[data-action="switch"]')).toBeNull()
    expect(restartSpy).not.toHaveBeenCalled()
    expect(endTab).not.toHaveBeenCalled()
    expect(useSessionStore.getState().sessions[0].profileId).toBe('p1')
  })

  // Review MINOR (L5.1, L5.2): "Start a new conversation" asked
  // before the notice is kept by it, for the switch either way on leads to.
  it('answered "Start a new conversation": the switch after the sign-in there starts a new one', async () => {
    await switchTo({ ...kept, sshReachedClaudeRunning: true }, 'p2', 'new')
    expect(useHostAccountsStore.getState().notices[0]).toMatchObject({ kind: 'switch', carry: false, newConversation: true })
    await click(byTest('switch-row-p2-action'))
    expect(useHostAccountsStore.getState().waiting[0]).toMatchObject({ sessionId: 'tab-2', mode: 'switch', carry: false, newConversation: true })
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!.id
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await push({ kind: 'sign-in-ended', sessionId: signIn, did: DID, profileId: 'p2', state: 'signed-in-here' })
    expect(endTab).toHaveBeenCalledWith('tab-2', DID)
    expect(restartSpy).toHaveBeenCalledTimes(1)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', sshReachedClaudeRunning: false }, { freshConversation: true })
  })

  it('answered "Start a new conversation": a press on another account signed in there starts a new one on it', async () => {
    useAccountProfilesStore.setState({ profiles: [...useAccountProfilesStore.getState().profiles, { id: 'p3', name: 'Spare', accountEmail: '', active: true } as never] })
    const there = { ...read('signed-in-here', 'not-signed-in'), accounts: [...read('signed-in-here', 'not-signed-in').accounts, { profileId: 'p3', state: 'signed-in-here' as never, facts: null, folder: true }] }
    ;(window as any).electronAPI.machines.remote.accounts.mockResolvedValue({ machines: [there] })
    useHostAccountsStore.getState().setAccounts({ machines: [there] })
    await switchTo(kept, 'p2', 'new')
    await click(byTest('switch-row-p3'))
    expect(endTab).toHaveBeenCalledWith('tab-2', DID)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p3', sshReachedClaudeRunning: false }, { freshConversation: true })
  })

  it('an account signed in there: the kept session is ended first, then the tab starts on it with its conversation', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await switchTo(kept, 'p2')
    expect(dialog()).toBeNull()
    expect(endTab).toHaveBeenCalledWith('tab-2', DID)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', carryConversation: true })
    expect(useSessionStore.getState().sessions[0].profileId).toBe('p2')
  })

  // L5.1, L5.2: the question comes before anything is ended.
  it('a tab that started asks first: nothing is ended while it asks, and Cancel ends and moves nothing', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await switchTo(kept, 'p2', 'none')
    expect(useSwitchChoiceStore.getState().request).toMatchObject({ sessionId: 'tab-2', toId: 'p2' })
    expect(endTab).not.toHaveBeenCalled()
    expect(restartSpy).not.toHaveBeenCalled()
    await act(async () => { answerSwitchChoice('cancel') })
    await settle()
    expect(endTab).not.toHaveBeenCalled()
    expect(restartSpy).not.toHaveBeenCalled()
    expect(useSessionStore.getState().sessions[0].profileId).toBe('p1')
  })

  it('"Start a new conversation": the kept session is ended, then the tab starts on the account with no carry, no reconnect, and a fresh start', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await switchTo({ ...kept, sshReachedClaudeRunning: true }, 'p2', 'new')
    expect(endTab).toHaveBeenCalledWith('tab-2', DID)
    expect(restartSpy).toHaveBeenCalledTimes(1)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', sshReachedClaudeRunning: false }, { freshConversation: true })
    expect(useSessionStore.getState().sessions[0].profileId).toBe('p2')
  })

  it('a tab whose launch started nothing is on no conversation there: it asks nothing', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await switchTo({ ...kept, neverStarted: true }, 'p2', 'none')
    expect(useSwitchChoiceStore.getState().request).toBeNull()
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', carryConversation: true })
  })

  it('a kept session that could not be ended: no switch; the tab starts again on its account, and the app says why', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    endTab.mockResolvedValueOnce({ ok: false, message: 'rocky.lan could not be reached.' })
    await switchTo(kept, 'p2')
    expect(restartSpy).toHaveBeenCalledTimes(1)
    // The switch did not happen, so the tab keeps its conversation, also with New conversation each time.
    expect(restartSpy).toHaveBeenCalledWith(undefined, { keepConversation: true })
    expect(useSessionStore.getState().sessions[0].profileId).toBe('p1')
    expect(byTest('host-signin-message')?.textContent).toContain('The switch did not happen')
  })

  it('today\'s plain SSH tab never switches, whatever is signed in there', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await switchTo(tab({ id: 'tab-3', profileId: 'p1' }), 'p2')
    expect(restartSpy).not.toHaveBeenCalled()
    expect(endTab).not.toHaveBeenCalled()
    expect(dialog()).toBeNull()
    expect(useSessionStore.getState().sessions[0].profileId).toBe('p1')
  })

  // MINOR-3 (round 1): a tab main says runs through the helper, with a plain
  // SSH Connection (not kept): no End, and the restart carries the conversation.
  it('a tab main says runs through the helper but does not keep: no End, and it starts on the account carrying its conversation', async () => {
    ;(window as any).electronAPI.ssh = {
      onFlowState: (_id: string, cb: (m: { state: string }) => void) => { cb({ state: 'through-helper' }); return () => {} },
      getState: async () => ({ state: 'through-helper' }),
    }
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await switchTo(tab({ id: 'tab-4', profileId: 'p1', sshConfig: { ...SSH, detachable: false } }), 'p2')
    expect(endTab).not.toHaveBeenCalled()
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', carryConversation: true })
  })

  // NIT-8 (round 1): with the account not read there, ending the kept session
  // first could leave the tab with nothing running; it says to Check instead.
  it('a kept tab, to an account not read there yet: nothing is ended or restarted, and it says to Check first', async () => {
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'not-read')] })
    await switchTo(kept, 'p2')
    expect(endTab).not.toHaveBeenCalled()
    expect(restartSpy).not.toHaveBeenCalled()
    expect(byTest('host-signin-message')?.textContent).toContain('Press Check on Rocky\'s card on the Machines page, then switch again.')
    resetHostAccountsStore()
    useHostAccountsStore.getState().setMachines(STATE)
    act(() => root.unmount())
    container.remove()
    await switchTo(kept, 'p2')
    expect(endTab).not.toHaveBeenCalled()
    expect(restartSpy).not.toHaveBeenCalled()
  })
})

// MAJOR-1 (round 1): the tab that waits for a sign-in goes on only when THAT
// sign-in tab ends signed in as that account, once. Any other way out drops
// the wait: Cancel or the other account, a later notice, a Restart or Switch
// of the tab, either tab closing, a sign-in tab that ends without signing in
// or never starts, and a time limit.
describe('the wait for a sign-in is the sign-in tab\'s own, and is dropped on every other way out', () => {
  async function signInFromNotice(): Promise<string> {
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p2-action'))
    const id = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!.id
    expect(useHostAccountsStore.getState().waiting).toHaveLength(1)
    return id
  }
  const ended = (sessionId: string, state: 'signed-in-here' | 'not-signed-in' = 'signed-in-here'): HostAccountNotice =>
    ({ kind: 'sign-in-ended', sessionId, did: DID, profileId: 'p2', state })

  it('its own sign-in tab ending signed in: the tab starts, once', async () => {
    const signIn = await signInFromNotice()
    await push(ended(signIn))
    await push(ended(signIn))
    expect(restartSpy).toHaveBeenCalledTimes(1)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2' })
  })

  it('another sign-in tab of that account on that machine ending: nothing starts', async () => {
    await signInFromNotice()
    await push(ended('another-sign-in-tab'))
    expect(restartSpy).not.toHaveBeenCalled()
    expect(useHostAccountsStore.getState().waiting).toHaveLength(1)
  })

  it('a later notice for the tab, then a press on another account: it starts once, on that account, and the sign-in\'s end starts nothing', async () => {
    const signIn = await signInFromNotice()
    await push(refused('tab-1', 'not-signed-in'))
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    // A new notice is a new question: its own account offers Sign in again.
    expect(byTest('switch-row-p2-action')?.textContent).toBe('Sign in')
    await click(byTest('switch-row-p1'))
    await push(ended(signIn))
    expect(restartSpy).toHaveBeenCalledTimes(1)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p1' })
  })

  it('a later notice for the tab, then closing it: the sign-in\'s end starts nothing', async () => {
    const signIn = await signInFromNotice()
    await push(refused('tab-1', 'not-signed-in'))
    await closeList()
    await push(ended(signIn))
    expect(restartSpy).not.toHaveBeenCalled()
  })

  it('a Restart or a Switch of the tab meanwhile (it starts again): the sign-in\'s end starts nothing', async () => {
    const signIn = await signInFromNotice()
    await act(async () => { useSessionStore.getState().updateSession('tab-1', { createdAt: 2 }) })
    await settle()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    await push(ended(signIn))
    expect(restartSpy).not.toHaveBeenCalled()
  })

  it('the sign-in tab closed, or the waiting tab closed: the wait goes', async () => {
    const signIn = await signInFromNotice()
    await act(async () => { useSessionStore.getState().removeSession(signIn) })
    await settle()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    await push(ended(signIn))
    expect(restartSpy).not.toHaveBeenCalled()
    act(() => root.unmount())
    container.remove()
    resetHostAccountsStore()
    useHostAccountsStore.getState().setMachines(STATE)
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'not-signed-in')] })
    useSessionStore.setState({ sessions: [tab({})] })
    const second = await signInFromNotice()
    await act(async () => { useSessionStore.getState().removeSession('tab-1') })
    await settle()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    await push(ended(second))
    expect(restartSpy).not.toHaveBeenCalled()
  })

  it('a sign-in tab that ends with no sign-in end (it started nothing): the wait goes after a short grace', async () => {
    const signIn = await signInFromNotice()
    await act(async () => { useSessionStore.getState().updateSession(signIn, { ptyExited: true }) })
    await settle()
    expect(useHostAccountsStore.getState().waiting).toHaveLength(1)
    pruneHostWaits(Date.now() + SIGN_IN_END_GRACE_MS + 1_000)
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    await push(ended(signIn))
    expect(restartSpy).not.toHaveBeenCalled()
  })

  it('a sign-in never finished: the wait goes at its time limit', async () => {
    const signIn = await signInFromNotice()
    pruneHostWaits(Date.now() + SIGN_IN_END_GRACE_MS + 1_000)
    expect(useHostAccountsStore.getState().waiting).toHaveLength(1)
    pruneHostWaits(Date.now() + SIGN_IN_WAIT_MS + 1_000)
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    await push(ended(signIn))
    expect(restartSpy).not.toHaveBeenCalled()
  })

  // R1-N1 (round 2): `claude auth login` exits on success and main reads the
  // machine before it sends the sign-in's end; a finished sign-in tab closed
  // in those seconds keeps the wait until the grace ends.
  it('a finished sign-in tab closed before its end arrives: the tab still goes on, once', async () => {
    const signIn = await signInFromNotice()
    await act(async () => { useSessionStore.getState().updateSession(signIn, { ptyExited: true }) })
    await settle()
    await act(async () => { useSessionStore.getState().removeSession(signIn) })
    await settle()
    expect(useHostAccountsStore.getState().waiting).toHaveLength(1)
    await push(ended(signIn))
    await push(ended(signIn))
    expect(restartSpy).toHaveBeenCalledTimes(1)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2' })
  })

  it('a finished sign-in tab closed, and no end within the grace: the wait goes', async () => {
    const signIn = await signInFromNotice()
    await act(async () => { useSessionStore.getState().updateSession(signIn, { ptyExited: true }) })
    await settle()
    await act(async () => { useSessionStore.getState().removeSession(signIn) })
    await settle()
    pruneHostWaits(Date.now() + SIGN_IN_END_GRACE_MS + 1_000)
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })
})

// R2-1 (round 2): main's refusal says the account's folder there carries
// another install's mark and may be this computer's own (`adoptable`).
// 2.1.3-beta.33 (owner, 2026-12-09: "We need to ensure the
// users go through this on the first install we cant have adoption or
// migration features popping up randomly later"): the dialog offers no Adopt
// and no Sign in for such a folder. The Adopt question, its words and its
// result are unchanged, asked from the Accounts bar and the Machines page.
describe('a folder that may be this computer\'s own from an earlier install', () => {
  const adoptable = (): HostAccountNotice => ({
    kind: 'launch-refused', sessionId: 'tab-1',
    refusal: { did: DID, machineName: 'Rocky (dev@rocky.lan:22)', profileId: 'p2', state: 'not-signed-in', adoptable: true, signedInThere: ['p1'], text: '' },
  })
  it('the list offers no Adopt and no Sign in for it, its one reason line as the hover; another account stays', async () => {
    // The machine's read, as main sends it with such a refusal: every such folder is this computer's.
    there({ ...read('signed-in-here', 'not-signed-in'), elsewhere: ['p2'], mayBeEarlierInstall: true })
    await mount(<HostSignInNotice />)
    await push(adoptable())
    expect(dialog()).not.toBeNull()
    expect(byTest('switch-row-p2-action')).toBeNull()
    // Its folder may be this computer's own, which the app cannot tell: a
    // line that is true either way, with no earlier-install word.
    expect(await reason(byTest('switch-row-p2'))).toBe(USED_BY_ANOTHER_INSTALL)
    expect(dialog()!.textContent).not.toMatch(/adopt|earlier install|migrat/i)
    expect(byTest('switch-row-p1')?.getAttribute('data-action')).toBe('switch')
    expect(useHostAccountsStore.getState().adoptAsk).toBeNull()
  })

  // R3-1 (round 3): only some folders there with another install's mark are
  // this computer's accounts' (mayBeEarlierInstall false): the same row.
  it('only some such folders are this computer\'s: no Adopt, no Sign in, the same reason line', async () => {
    there({ ...read('signed-in-here', 'not-signed-in'), elsewhere: ['p2', 'zz9'], mayBeEarlierInstall: false })
    await mount(<HostSignInNotice />)
    await push(adoptable())
    expect(byTest('switch-row-p2-action')).toBeNull()
    // Known to be the app's on another computer: D54's own line.
    expect(await reason(byTest('switch-row-p2'))).toBe(ACCOUNT_STATE_WORDS['used-elsewhere'].reason)
    expect(dialog()!.textContent).not.toMatch(/adopt/i)
  })

  it('Adopt asks first, naming the accounts; Cancel runs nothing; Adopt runs it, says what it did, and reads the machines again', async () => {
    const remote = (window as any).electronAPI.machines.remote
    await mount(<HostSignInNotice />)
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p2'] }) })
    await settle()
    const dlg = byTest('host-adopt-confirm')
    expect(dlg?.textContent).toContain('Adopt Personal on Rocky? Its folder there carries another install\'s mark.')
    expect(document.activeElement?.textContent).toBe('Cancel')
    await click(byTest('host-adopt-cancel'))
    expect(remote.accountsAdopt).not.toHaveBeenCalled()
    expect(byTest('host-adopt-confirm')).toBeNull()
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p2'] }) })
    await settle()
    const before = remote.accounts.mock.calls.length
    await click(byTest('host-adopt-run'))
    expect(remote.accountsAdopt).toHaveBeenCalledWith({ did: DID, profileIds: ['p2'] })
    // R3-2 (round 3): it says what to do next: Restart a tab on that account
    // (R4-3, round 4: named).
    expect(byTest('host-signin-message')?.textContent).toContain('Adopted Personal: its folder there is this computer\'s now. Restart a tab on Personal to start it there.')
    expect(remote.accounts.mock.calls.length).toBeGreaterThan(before)
  })

  // R6-1 (round 6): an account with no name, alias or email reads as
  // "an account with no name" where its name falls mid-sentence: Adopt's
  // confirm and its next step. Final review (F-4): and its result. The mock
  // puts a profile id in main's sentence on purpose, as a sentinel, so the
  // test proves the dialog writes its own sentence from `adopted` and
  // `notAdopted`; since round 2 (F2-1) main names such an account "an
  // account with no name" as well (host-accounts.test.ts (c) pins it).
  it('an account with no name: Adopt names it mid-sentence in lower case', async () => {
    const remote = (window as any).electronAPI.machines.remote
    useAccountProfilesStore.setState({ profiles: [...useAccountProfilesStore.getState().profiles, { id: 'p9', name: '', accountEmail: '', active: true } as never] })
    remote.accountsAdopt.mockResolvedValueOnce({ ok: true, message: "Adopted p9: its folder there is this computer's now.", adopted: ['p9'] })
    await mount(<HostSignInNotice />)
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p9'] }) })
    await settle()
    expect(byTest('host-adopt-confirm')?.textContent).toContain("Adopt an account with no name on Rocky? Its folder there carries another install's mark.")
    await click(byTest('host-adopt-run'))
    expect(byTest('host-signin-message')?.textContent).toContain("Adopted an account with no name: its folder there is this computer's now. Restart a tab on an account with no name to start it there.")
    expect(byTest('host-signin-message')?.textContent).not.toContain('p9')
    expect(byTest('host-signin-message')?.textContent).not.toContain('That account')
  })

  // Final review round 3 (F3-1): an account with no name is named by the
  // app's one rule, never "That account" and never its id.
  it('an account with no name: its row names it by the app\'s words for it, never by its id', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: 'w@x.io', active: true } as never, { id: 'p2', name: '', accountEmail: '', active: true } as never] })
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'someone-else'))
    const name = byTest('switch-row-p2')?.querySelector('[data-testid="switch-row-name"]')?.textContent ?? ''
    expect(name).not.toBe('')
    expect(name).not.toContain('p2')
    expect(dialog()?.textContent).not.toContain('That account')
  })

  // Final review round 4 (F4-1): nothing signs in or adopts an account this
  // computer does not hold from here: it has no row; the accounts it holds do.
  it('the notice for an account this computer does not hold: no row, no Sign in, no Adopt; the others by name', async () => {
    there({ ...read('signed-in-here', 'not-signed-in'), elsewhere: ['p7'], mayBeEarlierInstall: true })
    await mount(<HostSignInNotice />)
    const base = refused('tab-1', 'not-signed-in')
    await act(async () => { useSessionStore.getState().updateSession('tab-1', { profileId: 'p7' }) })
    await push(base.kind === 'launch-refused' ? { ...base, refusal: { ...base.refusal, profileId: 'p7', adoptable: true } as never } : base)
    expect(useHostAccountsStore.getState().notices[0]?.adoptable).toBe(true)
    expect(dialog()).not.toBeNull()
    expect(byTest('switch-row-p7')).toBeNull()
    expect(dialog()!.textContent).not.toMatch(/adopt/i)
    expect(byTest('switch-row-p1')?.getAttribute('data-action')).toBe('switch')
    expect(byTest('switch-row-p1')?.querySelector('[data-testid="switch-row-name"]')?.textContent).toBe('Work')
  })

  it('from the notice, the result names the tab to Restart; nothing adopted: no Restart line', async () => {
    const remote = (window as any).electronAPI.machines.remote
    await mount(<HostSignInNotice />)
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p2'], tab: { label: 'web-app', profileId: 'p2', kind: 'launch' } }) })
    await settle()
    await click(byTest('host-adopt-run'))
    expect(byTest('host-signin-message')?.textContent).toContain('this computer\'s now. Restart web-app to start it there.')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'OK') ?? null)
    remote.accountsAdopt.mockResolvedValueOnce({ ok: false, message: 'Nothing was adopted: not every folder there with another install\'s mark is for one of this computer\'s accounts, so they are taken as the app\'s on another computer.', adopted: [] })
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p2'], tab: { label: 'web-app', profileId: 'p2', kind: 'launch' } }) })
    await settle()
    await click(byTest('host-adopt-run'))
    expect(byTest('host-signin-message')?.textContent).not.toContain('Restart')
  })

  // R4-1 (round 4): Adopt from a Switch Account's notice. The switch did not
  // happen, so the tab still runs on its old account and a Restart starts it
  // there again: the result says to switch it again, never to Restart it.
  it('from a switch\'s notice: no Adopt there; asked for that tab elsewhere, the result says to switch the tab again, not to Restart it', async () => {
    const remote = (window as any).electronAPI.machines.remote
    const there = { ...read('signed-in-here', 'not-signed-in'), elsewhere: ['p2'], mayBeEarlierInstall: true }
    remote.accounts.mockResolvedValue({ machines: [there] })
    useHostAccountsStore.getState().setAccounts({ machines: [there] })
    const kept = tab({ id: 'tab-2', profileId: 'p1', remoteVia: 'helper', remoteDid: DID })
    useSessionStore.setState({ sessions: [kept] })
    let fn: ((id: string, p: string | undefined) => void) | null = null
    await mount(<><HostSignInNotice /><SwitchHarness session={kept} onReady={(f) => { fn = f }} /></>)
    await act(async () => { fn!(kept.id, 'p2') })
    // A tab that started asks first; carried, as before.
    await act(async () => { answerSwitchChoice('carry') })
    await settle()
    expect(byTest('switch-list-rows')!.getAttribute('aria-label')).toBe('Switch account')
    expect(dialog()!.textContent).not.toMatch(/adopt/i)
    expect(byTest('switch-row-p2-action')).toBeNull()
    await closeList()
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p2'], tab: { label: 'web-app', profileId: 'p2', kind: 'switch' } }) })
    await settle()
    await click(byTest('host-adopt-run'))
    expect(remote.accountsAdopt).toHaveBeenCalledWith({ did: DID, profileIds: ['p2'] })
    expect(byTest('host-signin-message')?.textContent).toContain('Adopted Personal: its folder there is this computer\'s now. Switch web-app to Personal again to move it there.')
    expect(byTest('host-signin-message')?.textContent).not.toContain('Restart')
    // Nothing started or switched on its own: the tab is still on its old account.
    expect(restartSpy).not.toHaveBeenCalled()
    expect(useSessionStore.getState().sessions[0].profileId).toBe('p1')
  })

  // R4-3 (round 4): from a notice, Adopt also asks for the machine's other
  // adoptable folders. The tab is named only when its own account was
  // adopted: with only another one adopted, a start of the tab would be
  // refused again, so the plain line names the account adopted.
  it('from the notice, the tab\'s own account not adopted: the tab is not named', async () => {
    const remote = (window as any).electronAPI.machines.remote
    remote.accountsAdopt.mockResolvedValueOnce({ ok: false, message: `Adopted Work: its folder there is this computer's now. Not adopted: Personal: ${GONE}.`, adopted: ['p1'], notAdopted: [{ profileId: 'p2', why: GONE }] })
    await mount(<HostSignInNotice />)
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p2', 'p1'], tab: { label: 'web-app', profileId: 'p2', kind: 'launch' } }) })
    await settle()
    await click(byTest('host-adopt-run'))
    expect(byTest('host-signin-message')?.textContent).toContain(`Not adopted: Personal: ${GONE}. Restart a tab on Work to start it there.`)
    expect(byTest('host-signin-message')?.textContent).not.toContain('web-app')
  })

  // Final review (F-4): an account main did not adopt is named by this
  // computer's rule too, with main's reason. The mock puts a profile id in
  // main's sentence on purpose, as a sentinel, so the test proves the dialog
  // writes its own sentence from `adopted` and `notAdopted`; since round 2
  // (F2-1) main names such an account "an account with no name" as well.
  it('an account with no name that was not adopted: named as the confirm names it, with main\'s reason', async () => {
    const remote = (window as any).electronAPI.machines.remote
    useAccountProfilesStore.setState({ profiles: [...useAccountProfilesStore.getState().profiles, { id: 'p9', name: '', accountEmail: '', active: true } as never] })
    remote.accountsAdopt.mockResolvedValueOnce({ ok: false, message: `Adopted Work: its folder there is this computer's now. Not adopted: p9: ${GONE}.`, adopted: ['p1'], notAdopted: [{ profileId: 'p9', why: GONE }] })
    await mount(<HostSignInNotice />)
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p1', 'p9'] }) })
    await settle()
    await click(byTest('host-adopt-run'))
    expect(byTest('host-signin-message')?.querySelector('p')?.textContent).toBe(`Adopted Work: its folder there is this computer's now. Not adopted: an account with no name: ${GONE}. Restart a tab on Work to start it there.`)
  })

  // R4-4 (round 4): several accounts adopted (from a card or a Machines row):
  // the next step says one of those accounts. Final review (F-4): the mock
  // gives main's sentence with commas on purpose, as a sentinel, so the test
  // proves the dialog writes its own sentence, naming them as its confirm
  // does. Since round 3 main joins with "and" too.
  it('several accounts adopted: the next step says a tab on one of those accounts', async () => {
    const remote = (window as any).electronAPI.machines.remote
    remote.accountsAdopt.mockResolvedValueOnce({ ok: true, message: 'Adopted Work, Personal: their folders there are this computer\'s now.', adopted: ['p1', 'p2'] })
    await mount(<HostSignInNotice />)
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p1', 'p2'] }) })
    await settle()
    await click(byTest('host-adopt-run'))
    expect(byTest('host-signin-message')?.textContent).toContain('Adopted Work and Personal: their folders there are this computer\'s now. Restart a tab on one of those accounts, Work or Personal, to start it there.')
  })
})

// MINOR-3 (round 1): a refused start that carried the tab's conversation (a
// Switch Account's) carries it again on the notice's two ways on.
describe('a refused start that carried the conversation carries it again', () => {
  it('a press on another account, and the start after the sign-in, both continue the conversation', async () => {
    await mount(<HostSignInNotice />)
    noteStartCarried('tab-1', true)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p1'))
    expect(restartSpy).toHaveBeenLastCalledWith({ profileId: 'p1', carryConversation: true })
    useSessionStore.getState().updateSession('tab-1', { profileId: 'p2' })
    noteStartCarried('tab-1', true)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p2-action'))
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!.id
    await push({ kind: 'sign-in-ended', sessionId: signIn, did: DID, profileId: 'p2', state: 'signed-in-here' })
    expect(restartSpy).toHaveBeenLastCalledWith({ profileId: 'p2', carryConversation: true })
    // A start that did not carry (a new tab's) does not.
    noteStartCarried('tab-1', false)
    expect(startCarried('tab-1')).toBe(false)
  })
})

// MINOR-4 (round 1): the notice and its message take the keyboard focus, and give it back.
describe('focus', () => {
  it('the list starts on the first account a press switches to and gives focus back as it closes; the message starts on OK', async () => {
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    expect(document.activeElement).toBe(byTest('switch-row-p1'))
    await closeList()
    expect(document.activeElement).toBe(outside)
    await act(async () => { useHostAccountsStore.getState().showMessage({ title: 'Switch account', text: 'x' }) })
    await settle()
    expect(document.activeElement?.textContent).toBe('OK')
    outside.remove()
  })

  it('nothing to switch to: the list itself has the keys, no Sign in under Enter; Escape closes it, and the tab waits for nothing', async () => {
    there(read('not-signed-in', 'not-signed-in'))
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in', []))
    expect(document.activeElement).toBe(dialog())
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    await settle()
    expect(dialog()).toBeNull()
    expect(useHostAccountsStore.getState().notices).toEqual([])
    expect(restartSpy).not.toHaveBeenCalled()
  })
})

// MINOR-2 (round 1): the account's folder there is the app on another computer's.
describe('an account whose folder there is another computer\'s', () => {
  it('the dialog offers no Sign in for it, its one reason line as the hover; another account and Close stay', async () => {
    there({ ...read('signed-in-here', 'not-signed-in'), elsewhere: ['p2'] })
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    expect(byTest('switch-row-p2-action')).toBeNull()
    expect(await reason(byTest('switch-row-p2'))).toBe(ACCOUNT_STATE_WORDS['used-elsewhere'].reason)
    expect(byTest('switch-row-p1')?.getAttribute('data-action')).toBe('switch')
  })
})

// L5.4: the review's MINOR: a Switch Account that goes through
// the not-signed-in notice notes where the tab came from when it carries the
// conversation, as the direct switch does, so Claude Code ending at its
// account question offers Switch back on either route. Its two ways on are
// the switch after a sign-in there (HostRunner) and "Use this account".
describe('Switch back after a carried switch that went through the notice (L5.4)', () => {
  const row = (text: string, dim = false) => ({ text, typed: dim ? '' : text })
  // Claude Code's prompt, as its rows come off the screen.
  const PROMPT = [
    row('\u2500'.repeat(80)),
    row(' This session belongs to another account'),
    row(''),
    row(' Started as    work-at-example'),
    row(' Logged in as  home-at-example'),
    row(''),
    row(' \u276f Exit Claude Code'),
    row('   Change login', true),
    row('   Copy to home-at-example and continue', true),
    row(''),
    row(' Enter to confirm \u00b7 Esc to exit'),
  ]
  const kept2 = tab({ id: 'tab-2', profileId: 'p1', remoteVia: 'helper', remoteDid: DID })
  const live = () => useSessionStore.getState().getSession('tab-2')
  let unregister: () => void = () => {}
  beforeEach(() => { unregister = registerScreenReader('tab-2', () => PROMPT) })
  afterEach(() => unregister())

  /** The tab, its notice host and its end-note host, asked to switch to `to` and answered. */
  async function switchThroughNotice(to: string, answer: 'carry' | 'new'): Promise<void> {
    useSessionStore.setState({ sessions: [kept2], activeSessionId: 'tab-2' })
    let fn: ((id: string, p: string | undefined) => void) | null = null
    await mount(<><HostSignInNotice /><SwitchHarness session={kept2} onReady={(f) => { fn = f }} /><SwitchAccountTabHost sessionId="tab-2" shown /></>)
    await act(async () => { fn!('tab-2', to) })
    await act(async () => { answerSwitchChoice(answer) })
    await settle()
    expect(dialog()).not.toBeNull()
  }
  /** The sign-in the notice asked for ends signed in there: the waiting tab goes on. */
  async function signInThere(profileId: string): Promise<void> {
    await click(byTest('switch-row-p2-action'))
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!.id
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await push({ kind: 'sign-in-ended', sessionId: signIn, did: DID, profileId, state: 'signed-in-here' })
  }
  /** Claude Code ends with its prompt on the screen. */
  async function endAtPrompt(): Promise<void> {
    await act(async () => { useSessionStore.getState().updateSession('tab-2', { ptyExited: true }) })
    await settle()
  }

  it('carry, sign in there, end at the prompt: the end note offers Switch back to the account it came from, and it goes', async () => {
    await switchThroughNotice('p2', 'carry')
    await signInThere('p2')
    expect(endTab).toHaveBeenCalledWith('tab-2', DID)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', carryConversation: true })
    expect(live()?.profileId).toBe('p2')
    expect(claudeSwitchBackTarget(live())).toEqual({ from: 'p1' })
    await endAtPrompt()
    expect(byTest('claude-account-prompt-end')?.textContent).toContain('Switch back to Work')
    expect(byTest('claude-account-prompt-switch-back')).not.toBeNull()
    restartSpy.mockClear()
    await click(byTest('claude-account-prompt-switch-back'))
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p1', carryConversation: true })
    expect(live()?.profileId).toBe('p1')
  })

  it('carry, a press on another account: the end note offers Switch back there too', async () => {
    useAccountProfilesStore.setState({ profiles: [...useAccountProfilesStore.getState().profiles, { id: 'p3', name: 'Spare', accountEmail: '', active: true } as never] })
    const there = { ...read('signed-in-here', 'not-signed-in'), accounts: [...read('signed-in-here', 'not-signed-in').accounts, { profileId: 'p3', state: 'signed-in-here' as never, facts: null, folder: true }] }
    ;(window as any).electronAPI.machines.remote.accounts.mockResolvedValue({ machines: [there] })
    useHostAccountsStore.getState().setAccounts({ machines: [there] })
    await switchThroughNotice('p2', 'carry')
    await click(byTest('switch-row-p3'))
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p3', carryConversation: true })
    expect(claudeSwitchBackTarget(live())).toEqual({ from: 'p1' })
    await endAtPrompt()
    expect(byTest('claude-account-prompt-end')?.textContent).toContain('Switch back to Work')
    expect(byTest('claude-account-prompt-switch-back')).not.toBeNull()
  })

  it('a new conversation is no carried switch: nothing is noted, and the end note offers no Switch back', async () => {
    await switchThroughNotice('p2', 'new')
    await signInThere('p2')
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', sshReachedClaudeRunning: false }, { freshConversation: true })
    expect(claudeSwitchBackTarget(live())).toBeNull()
    await endAtPrompt()
    expect(byTest('claude-account-prompt-end')).not.toBeNull()
    expect(byTest('claude-account-prompt-switch-back')).toBeNull()
  })

  it('the notice itself notes nothing: Cancel, and a tab that is on that account some other way has no Switch back', async () => {
    await switchThroughNotice('p2', 'carry')
    await closeList()
    expect(restartSpy).not.toHaveBeenCalled()
    expect(claudeSwitchBackTarget({ ...live()!, profileId: 'p2' })).toBeNull()
  })

  it('a start that carries nothing (a refused launch\'s other account on a new tab) notes nothing', async () => {
    await mount(<HostSignInNotice />)
    await push(refused('tab-1', 'not-signed-in'))
    await click(byTest('switch-row-p1'))
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p1' })
    expect(claudeSwitchBackTarget(useSessionStore.getState().getSession('tab-1'))).toBeNull()
  })

  it('a new conversation asked for outright (carry left at its default) notes nothing either', async () => {
    useSessionStore.setState({ sessions: [kept2] })
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await mount(<></>)
    expect(switchHelperTabNoted(kept2, 'p2', restartSpy, { newConversation: true })).toBe('switching')
    await settle()
    expect(claudeSwitchBackTarget({ ...kept2, profileId: 'p2' })).toBeNull()
  })

  it('a tab that is not a Claude Code tab notes nothing', async () => {
    const terminal = { ...kept2, shellOnly: true }
    useSessionStore.setState({ sessions: [terminal] })
    useHostAccountsStore.getState().setAccounts({ machines: [read('signed-in-here', 'signed-in-here')] })
    await mount(<></>)
    expect(switchHelperTabNoted(terminal, 'p2', restartSpy, {})).toBe('switching')
    await settle()
    expect(claudeSwitchBackTarget({ ...terminal, profileId: 'p2' })).toBeNull()
  })
})

// L5.2: the review's open point 3: a start that asked for a new
// conversation (TerminalView notes it) and that main then refuses for its
// account (the account is not signed in there) opens a notice whose ways on
// start a new conversation again: not the carry a kept tab's notice always had.
describe('a refused start that asked for a new conversation (L5.2)', () => {
  const kept3 = tab({ id: 'tab-3', profileId: 'p2', remoteVia: 'helper', remoteDid: DID })
  const refusedFor = (sessionId: string): HostAccountNotice => ({
    kind: 'launch-refused', sessionId,
    refusal: { did: DID, machineName: 'Rocky (dev@rocky.lan:22)', profileId: 'p2', state: 'not-signed-in', signedInThere: ['p1'], text: 'Personal is not signed in on Rocky, so this tab started nothing.' },
  })

  it('a kept tab\'s refused start that carried on keeps carrying it (as before); one that asked for a new conversation carries none and keeps the ask', async () => {
    useSessionStore.setState({ sessions: [kept3] })
    await mount(<HostSignInNotice />)
    noteStartCarried('tab-3', false)
    await push(refusedFor('tab-3'))
    expect(useHostAccountsStore.getState().notices[0]).toMatchObject({ kind: 'launch', carry: true })
    expect(useHostAccountsStore.getState().notices[0].newConversation).toBeUndefined()
    await closeList()
    noteStartCarried('tab-3', false, true)
    expect(startedFresh('tab-3')).toBe(true)
    await push(refusedFor('tab-3'))
    const notice = useHostAccountsStore.getState().notices[0]
    expect(notice).toMatchObject({ kind: 'launch', newConversation: true })
    expect(notice.carry).toBeUndefined()
  })

  it('Sign in on the machine, then: the tab starts again as a new conversation, with no reconnect', async () => {
    useSessionStore.setState({ sessions: [kept3] })
    await mount(<HostSignInNotice />)
    noteStartCarried('tab-3', false, true)
    await push(refusedFor('tab-3'))
    await click(byTest('switch-row-p2-action'))
    expect(useHostAccountsStore.getState().waiting[0]).toMatchObject({ sessionId: 'tab-3', mode: 'restart', newConversation: true })
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!.id
    await push({ kind: 'sign-in-ended', sessionId: signIn, did: DID, profileId: 'p2', state: 'signed-in-here' })
    expect(restartSpy).toHaveBeenCalledTimes(1)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', sshReachedClaudeRunning: false }, { freshConversation: true })
  })

  it('a press on another account: the tab starts on it as a new conversation too, and notes no Switch back', async () => {
    useSessionStore.setState({ sessions: [kept3] })
    await mount(<HostSignInNotice />)
    noteStartCarried('tab-3', false, true)
    await push(refusedFor('tab-3'))
    await click(byTest('switch-row-p1'))
    expect(endTab).toHaveBeenCalledWith('tab-3', DID)
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p1', sshReachedClaudeRunning: false }, { freshConversation: true })
    expect(claudeSwitchBackTarget(useSessionStore.getState().getSession('tab-3'))).toBeNull()
  })

  it('a start that did not ask, noted after one that did, no longer keeps the ask', async () => {
    useSessionStore.setState({ sessions: [kept3] })
    await mount(<HostSignInNotice />)
    noteStartCarried('tab-3', false, true)
    noteStartCarried('tab-3', false)
    expect(startedFresh('tab-3')).toBe(false)
    await push(refusedFor('tab-3'))
    expect(useHostAccountsStore.getState().notices[0]).toMatchObject({ kind: 'launch', carry: true })
    expect(useHostAccountsStore.getState().notices[0].newConversation).toBeUndefined()
  })
})

// The list a door asked for shares the host with the Adopt question and its
// messages: it steps aside while one of those shows, and comes back after.
describe('the Switch account list a door asked for', () => {
  it('steps aside while a message or the Adopt question shows, and comes back after', async () => {
    await mount(<HostSignInNotice />)
    await act(async () => { openSwitchMenu('tab-1', 'strip', null, false) })
    await settle()
    expect(dialog()).not.toBeNull()
    await act(async () => { useHostAccountsStore.getState().showMessage({ title: 'Switch account', text: 'x' }) })
    await settle()
    expect(dialog()).toBeNull()
    expect(byTest('host-signin-message')).not.toBeNull()
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'OK') ?? null)
    expect(dialog()).not.toBeNull()
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: DID, machineName: 'Rocky', profileIds: ['p2'] }) })
    await settle()
    expect(dialog()).toBeNull()
    await click(byTest('host-adopt-cancel'))
    expect(dialog()).not.toBeNull()
  })
})

describe('a Sign in the list started on a machine, for a tab of its own', () => {
  it('once it ends signed in, the tab goes on to that account as a pick of it would', async () => {
    useSessionStore.setState({ sessions: [tab({ id: 'tab-2', profileId: 'p1', remoteVia: 'helper', remoteDid: DID })], activeSessionId: 'tab-2' })
    await mount(<HostSignInNotice />)
    await act(async () => { openSwitchMenu('tab-2', 'strip', null, false) })
    await settle()
    await click(byTest('switch-row-p2-action'))
    const signIn = useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!
    expect(useHostAccountsStore.getState().waiting).toMatchObject([{ sessionId: 'tab-2', signInTabId: signIn.id, did: DID, profileId: 'p2', mode: 'pick' }])
    // Main reads the machine before it says the sign-in ended.
    there(read('signed-in-here', 'signed-in-here'))
    await push({ kind: 'sign-in-ended', sessionId: signIn.id, did: DID, profileId: 'p2', state: 'signed-in-here' })
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    // A tab that started is asked what a pick asks.
    expect(useSwitchChoiceStore.getState().request).toMatchObject({ sessionId: 'tab-2', toId: 'p2' })
    await act(async () => { answerSwitchChoice('carry') })
    await settle()
    expect(restartSpy).toHaveBeenCalledWith({ profileId: 'p2', carryConversation: true })
  })
})

describe('a sign-in tab on a machine for one of two accounts of one name', () => {
  it('is named by the account\'s address', async () => {
    useAccountProfilesStore.setState({ profiles: [
      { id: 'p1', name: 'Work', accountEmail: 'w@x.io', active: true } as never,
      { id: 'p2', name: 'Work', accountEmail: 'p@x.io', active: true } as never,
    ] })
    useSessionStore.setState({ sessions: [tab({ id: 'tab-2', profileId: 'p1', remoteVia: 'helper', remoteDid: DID })], activeSessionId: 'tab-2' })
    await mount(<HostSignInNotice />)
    await act(async () => { openSwitchMenu('tab-2', 'strip', null, false) })
    await settle()
    await click(byTest('switch-row-p2-action'))
    expect(useSessionStore.getState().sessions.find((s) => s.remoteAccountSignIn)!.label).toBe('Sign in on Rocky: p@x.io')
  })
})
