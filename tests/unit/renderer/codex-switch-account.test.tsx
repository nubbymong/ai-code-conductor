// @vitest-environment jsdom
// P3.6 (row 22; row 35's Switch half): Switch account for a Codex session, as
// Claude's works (settled by parity): the strip's account pill and the
// sidebar's right-click Switch Account list the provider's accounts (the
// current one marked, inactive ones greyed, this computer's own sign-in
// marked "confirm at launch"); a pick pins the new account and saves it, then
// restarts through the Restart path. Main's respawn of the session carries
// the conversation into the new account once the old process has ended and
// resumes it there by id (P3.5; tests/wp1/launch-handoff-pty.test.ts): the
// renderer asks for no carry. When it does not come along whole, the section
// 5 fallback: the terminal says why and what the session did (the note's
// words here; TerminalView writes it from the spawn's answer).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import '../../helpers/window-providers'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import { _resetSignInRunStoreForTest } from '../../../src/renderer/stores/signInRunStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const killSessionPtyMock = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: (...args: unknown[]) => killSessionPtyMock(...args),
  clearSpawned: vi.fn(),
  hasSpawned: vi.fn(() => false),
  markSpawned: vi.fn(),
}))
const markSessionForResumePickerMock = vi.fn()
vi.mock('../../../src/renderer/utils/resumePicker', () => ({
  markSessionForResumePicker: (...args: unknown[]) => markSessionForResumePickerMock(...args),
  shouldUseResumePicker: vi.fn(() => false),
}))

// Review F1: a restart the Multi Spawn rule refuses (useRestartSession's
// refuseRestart), when a test sets one.
const refusal = vi.hoisted(() => ({ next: undefined as string | undefined }))
vi.mock('../../../src/renderer/hooks/useLaunchConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/hooks/useLaunchConfig')>()),
  restartLaunchRefusal: () => refusal.next,
}))

const saveMock = vi.fn(async () => true)
const touched: string[] = []
const fetchOneMock = vi.fn(async () => null)
;(globalThis as any).window.electronAPI = {
  pty: { kill: vi.fn(), write: vi.fn() },
  session: { save: saveMock },
  accountUsage: { fetchOne: fetchOneMock },
  // Anything the switch reaches for here is recorded: it should reach nothing.
  providerAccounts: new Proxy({}, { get: (_t, prop) => { if (typeof prop === 'string') touched.push(prop); return undefined } }),
}

const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useProviderAccountsStore, accountDisplayName } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useSwitchAccount } = await import('../../../src/renderer/hooks/useSwitchAccount')
const { switchAccountItems } = await import('../../../src/renderer/utils/switchAccountItems')
const { canSwitchAccountForSession } = await import('../../../src/renderer/utils/sessionLaunch')
const { carryNote, terminalNoteLine } = await import('../../../src/renderer/utils/launchNote')
const { switchOrigin, noteSwitchOrigin, forgetSwitchOrigin } = await import('../../../src/renderer/utils/switchOrigin')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { default: SessionContextMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { SwitchMenuHost } = await import('../../../src/renderer/components/switch-account/SwitchMenu')
const { default: HostSignInNotice } = await import('../../../src/renderer/components/HostSignInNotice')
const { useSwitchMenuStore, openSwitchMenu } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { snapshot, work, personal, local, old, parked, gone } = await import('./accounts-snapshot-harness')
const { middleTruncateEmail } = await import('../../../src/shared/account-chip-color')

const codexSession = (over: Partial<Session> = {}): Session => ({
  id: 'sess-x', label: 'api', workingDirectory: 'C:/work', model: '', color: '', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'codex', providerAccountId: work.id, ...over,
}) as Session

beforeEach(() => {
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
  useAccountProfilesStore.setState({ profiles: [] })
  killSessionPtyMock.mockReset(); markSessionForResumePickerMock.mockReset(); saveMock.mockClear(); fetchOneMock.mockClear()
  touched.length = 0
  forgetSwitchOrigin('sess-x')
})
afterEach(() => { useProviderAccountsStore.setState({ snapshot: null, loaded: false }) })

describe('the Switch account list for a Codex session', () => {
  it('lists the provider\'s accounts: current marked, inactive and blocked greyed, this computer\'s sign-in marked confirm at launch, archived left out', () => {
    const snap = snapshot()
    const items = switchAccountItems(codexSession(), { profiles: [], aliases: {}, snapshot: snap })
    expect(items.map((i) => i.value).sort()).toEqual([work.id, personal.id, local.id, old.id, parked.id].sort())
    expect(items.some((i) => i.value === gone.id)).toBe(false)
    const by = (id: string) => items.find((i) => i.value === id)!
    expect(by(work.id)).toMatchObject({ label: 'Work', active: true, disabled: false })
    expect(by(personal.id)).toMatchObject({ label: 'Personal', active: false, disabled: false, detail: 'alex@home.example' })
    expect(by(parked.id)).toMatchObject({ state: 'inactive', disabled: true })
    expect(by(old.id)).toMatchObject({ state: 'needs attention', disabled: true })
    expect(by(local.id)).toMatchObject({ label: accountDisplayName(snap, local), state: 'confirm at launch', disabled: false })
    expect(by(local.id)).toMatchObject({ detail: 'alex@example.com', state: 'confirm at launch' })
    expect(by(personal.id)).toMatchObject({ detail: 'alex@home.example' })
    expect(by(personal.id).state).toBeUndefined()
  })

  it('a session on no named account is on the provider default; a current account stays selectable even if it has since gone inactive', () => {
    const items = switchAccountItems(codexSession({ providerAccountId: undefined }), { profiles: [], aliases: {}, snapshot: snapshot() })
    expect(items.find((i) => i.active)?.value).toBe(work.id)
    const onParked = switchAccountItems(codexSession({ providerAccountId: parked.id }), { profiles: [], aliases: {}, snapshot: snapshot() })
    expect(onParked.find((i) => i.value === parked.id)).toMatchObject({ active: true, disabled: false })
  })

  it('Claude\'s list reads exactly as before', () => {
    const profiles = [
      { id: 'p1', name: 'Main', accountEmail: 'main@x.com', createdAt: 0 },
      { id: 'p2', name: '', accountEmail: 'second-very-long-address@example-company.com', active: false, createdAt: 0 },
    ]
    const items = switchAccountItems({ provider: 'claude', profileId: 'p1' } as Session, { profiles, aliases: { 'second-very-long-address@example-company.com': 'Second' }, snapshot: null })
    expect(items).toEqual([
      { value: 'p1', label: 'Main', detail: 'main@x.com', title: 'main@x.com', active: true, disabled: false },
      { value: 'p2', label: 'Second', detail: middleTruncateEmail('second-very-long-address@example-company.com'), title: 'second-very-long-address@example-company.com', state: 'inactive', active: false, disabled: true },
    ])
  })

  // 2.1.3-beta.33 (#550, D47; the owner's report of 2026-12-08, item 6): the
  // session menu's list and the Switch Account dialog's list read each row's
  // item.detail and item.state, so on a helper tab a row draws no account's
  // sign-in on the machine and no machine's name, and no earlier-install
  // words, whatever the machine's read says.
  it('on a helper tab a row\'s item.detail is the address and its item.state the state only: no machine name, no sign-in there, no earlier-install words', () => {
    const profiles = [
      { id: 'p1', name: 'Main', accountEmail: 'main@x.com', createdAt: 0 },
      { id: 'p2', name: 'Second', accountEmail: 'second@x.com', createdAt: 0 },
      { id: 'p3', name: 'Third', accountEmail: 'third@x.com', createdAt: 0 },
      { id: 'p4', name: 'Fourth', accountEmail: 'fourth@x.com', createdAt: 0 },
    ]
    const read = {
      did: 'a'.repeat(32), readAt: 1, ok: true, own: null, others: [], elsewhere: ['p3'], mayBeEarlierInstall: true,
      accounts: [
        { profileId: 'p1', state: 'signed-in-here', facts: null, folder: true },
        { profileId: 'p2', state: 'someone-else', facts: null, folder: true },
        { profileId: 'p3', state: 'not-signed-in', facts: null, folder: true },
        { profileId: 'p4', state: 'not-signed-in', facts: null, folder: false },
      ],
    }
    const items = switchAccountItems({ provider: 'claude', profileId: 'p1' } as Session, { profiles, aliases: {}, snapshot: null }, { machineName: 'Rocky', accounts: read as never })
    expect(items.map((i) => i.detail)).toEqual(['main@x.com', 'second@x.com', 'third@x.com', 'fourth@x.com'])
    expect(items.some((i) => i.state)).toBe(false)
    expect(items.some((i) => 'machine' in i)).toBe(false)
    expect(JSON.stringify(items)).not.toMatch(/Rocky|signed in|earlier install|own on/i)
  })

  it('offered for a local Codex session with two or more accounts, on every platform, and (2.1.3-beta.25 plan phase 4) a Codex tab through the session helper; never on the usual SSH path or for a terminal-only tab', () => {
    expect(canSwitchAccountForSession({ provider: 'codex', profileCount: 0, providerAccountCount: 2 })).toBe(true)
    expect(canSwitchAccountForSession({ provider: 'codex', profileCount: 5, providerAccountCount: 1 })).toBe(false)
    expect(canSwitchAccountForSession({ provider: 'codex', isSsh: true, profileCount: 0, providerAccountCount: 3 })).toBe(false)
    // Its Codex accounts sign in on its machine, each in a folder of its own there.
    expect(canSwitchAccountForSession({ provider: 'codex', isSsh: true, viaHelper: true, profileCount: 0, providerAccountCount: 2 })).toBe(true)
    expect(canSwitchAccountForSession({ provider: 'codex', isSsh: true, viaHelper: true, profileCount: 5, providerAccountCount: 1 })).toBe(false)
    expect(canSwitchAccountForSession({ provider: 'codex', shellOnly: true, profileCount: 0, providerAccountCount: 3 })).toBe(false)
    const was = (window as any).electronPlatform
    ;(window as any).electronPlatform = 'darwin'
    try {
      expect(canSwitchAccountForSession({ provider: 'codex', profileCount: 0, providerAccountCount: 2 })).toBe(true)
      expect(canSwitchAccountForSession({ provider: 'claude', profileCount: 2 })).toBe(false)
    } finally { (window as any).electronPlatform = was }
  })
})

describe('switching a Codex session\'s account', () => {
  let container: HTMLDivElement
  let root: Root
  let switchFn: ((sessionId: string, next: string | undefined) => void) | null = null
  function Harness({ session }: { session: Session }) {
    const fn = useSwitchAccount(session)
    React.useEffect(() => { switchFn = fn }, [fn])
    return null
  }
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => { root.unmount() }); container.remove(); switchFn = null })
  const mount = (session: Session) => { useSessionStore.getState().addSession(session); act(() => { root.render(React.createElement(Harness, { session })) }) }
  const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() }) }
  const stored = () => useSessionStore.getState().sessions.find((s) => s.id === 'sess-x')!

  it('pins the new account and saves it, then restarts through the Restart path with it; the carry is main\'s, in the respawn', async () => {
    mount(codexSession())
    switchFn!('sess-x', personal.id)
    await settle()
    expect(saveMock).toHaveBeenCalled()
    expect(killSessionPtyMock).toHaveBeenCalledWith('sess-x', { restart: true })
    expect(saveMock.mock.invocationCallOrder[0]).toBeLessThan(killSessionPtyMock.mock.invocationCallOrder[0])
    expect(stored().providerAccountId).toBe(personal.id)
    // Codex's plain Restart carries on with the conversation (P3.5): no picker.
    expect(markSessionForResumePickerMock).not.toHaveBeenCalled()
    // The renderer names no conversation and asks for no carry (ADR-009
    // thesis 3): there is no such call to make. And no usage read either.
    expect(touched).toEqual([])
    expect(fetchOneMock).not.toHaveBeenCalled()
    // VM finding V3: where it came from, for a launch there that is declined.
    expect(switchOrigin('sess-x')).toEqual({ from: work.id, to: personal.id })
    forgetSwitchOrigin('sess-x')
  })

  // Review F1: nothing is left to take a tab back later: a switch whose
  // restart is refused moved nothing, and a closed tab keeps nothing.
  it('a switch whose restart is refused leaves no origin, an earlier one included, and the pin where it was; a closed tab keeps none', async () => {
    mount(codexSession())
    noteSwitchOrigin('sess-x', parked.id, work.id)
    refusal.next = 'Already running.'
    try {
      switchFn!('sess-x', personal.id)
      await settle()
    } finally {
      refusal.next = undefined
    }
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(switchOrigin('sess-x')).toBeNull()
    // Nothing moved, so the pin is back on the account the tab is on (review N1).
    expect(stored().providerAccountId).toBe(work.id)
    switchFn!('sess-x', local.id)
    await settle()
    expect(switchOrigin('sess-x')).toEqual({ from: work.id, to: local.id })
    useSessionStore.getState().removeSession('sess-x')
    expect(switchOrigin('sess-x')).toBeNull()
  })

  // Final nits (review of e170052d): the pin put back is the live one, and an
  // earlier switch's origin stays while that switch's launch is still asking.
  it('a refused switch puts back the pin as the store has it, and keeps an earlier origin whose launch is still asking', async () => {
    mount(codexSession())
    // The tab's record moved on since this view last rendered it.
    useSessionStore.getState().updateSession('sess-x', { providerAccountId: local.id })
    noteSwitchOrigin('sess-x', parked.id, local.id)
    void useLaunchAckStore.getState().request({ sessionId: 'sess-x', sessionLabel: 'api', accountName: 'External', external: true, unknown: false })
    refusal.next = 'Already running.'
    try {
      switchFn!('sess-x', personal.id)
      await settle()
    } finally {
      refusal.next = undefined
      useLaunchAckStore.getState().withdraw('sess-x')
    }
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(stored().providerAccountId).toBe(local.id)
    expect(switchOrigin('sess-x')).toEqual({ from: parked.id, to: local.id })
  })

  // Review F3 (ADR-009 lens B): a second switch before the first one's launch
  // is answered keeps the account the tab was really on.
  it('a second switch before the first one\'s launch is answered keeps the first origin, with the new target', async () => {
    mount(codexSession())
    switchFn!('sess-x', local.id)
    await settle()
    expect(switchOrigin('sess-x')).toEqual({ from: work.id, to: local.id })
    // The tab now shows the first switch's account; its launch is still asking.
    act(() => { root.render(React.createElement(Harness, { session: codexSession({ providerAccountId: local.id }) })) })
    switchFn!('sess-x', personal.id)
    await settle()
    expect(stored().providerAccountId).toBe(personal.id)
    expect(switchOrigin('sess-x')).toEqual({ from: work.id, to: personal.id })
    forgetSwitchOrigin('sess-x')
  })

  it('a save that fails still switches: the account is pinned on the session and the restart goes ahead', async () => {
    saveMock.mockRejectedValueOnce(new Error('disk'))
    mount(codexSession())
    switchFn!('sess-x', personal.id)
    await settle()
    expect(stored().providerAccountId).toBe(personal.id)
    expect(killSessionPtyMock).toHaveBeenCalledWith('sess-x', { restart: true })
  })

  it('refused before anything changes: the current account, one that is inactive, blocked, archived, another provider\'s or unknown; over SSH; a terminal-only tab', async () => {
    for (const target of [work.id, parked.id, old.id, gone.id, 'acc-claude-main', 'acc-nope', undefined]) {
      mount(codexSession())
      switchFn!('sess-x', target)
      await settle()
      act(() => { root.unmount() }); root = createRoot(container)
      useSessionStore.setState({ sessions: [] })
    }
    for (const over of [{ sshConfig: { host: 'h' } }, { shellOnly: true }] as Partial<Session>[]) {
      mount(codexSession(over))
      switchFn!('sess-x', personal.id)
      await settle()
      act(() => { root.unmount() }); root = createRoot(container)
      useSessionStore.setState({ sessions: [] })
    }
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(saveMock).not.toHaveBeenCalled()
  })

  it('a second pick while the first is still being saved is ignored', async () => {
    let release!: () => void
    saveMock.mockImplementationOnce(() => new Promise((r) => { release = () => r(true) }))
    mount(codexSession())
    switchFn!('sess-x', personal.id)
    await settle()
    switchFn!('sess-x', local.id)
    await settle()
    expect(saveMock).toHaveBeenCalledTimes(1)
    release()
    await settle()
    expect(killSessionPtyMock).toHaveBeenCalledTimes(1)
    expect(stored().providerAccountId).toBe(personal.id)
  })
})

// P3.6 (quality round 1; spec minor at useSwitchAccount:46): the words for a
// respawn whose conversation did not come along whole are true for what the
// launch did, main answering both why and whether it resumed.
describe('the note a Switch account\'s respawn says', () => {
  it('not resumed: a new conversation, in main\'s words for why', () => {
    expect(carryNote({ code: 'too-large', message: 'This conversation is larger than the app carries between Codex accounts, so it was not carried over.', resumed: false }, 'Personal'))
      .toBe('Switched to Personal. This conversation is larger than the app carries between Codex accounts, so it was not carried over. This is a new conversation.')
    expect(carryNote({ code: 'internal', message: '  ', resumed: false }, 'Personal')).toBe('Switched to Personal. The conversation could not be carried over. This is a new conversation.')
    // ADR-009 round 2 (C1): another open session on the conversation is
    // never resumed on the new account (main answers resumed: false), so the
    // line never speaks of the copy already in that account.
    const inUse = carryNote({ code: 'in-use', message: 'Another open session is on this conversation, so it was not carried over.', resumed: false }, 'Personal')
    expect(inUse).toBe('Switched to Personal. Another open session is on this conversation, so it was not carried over. This is a new conversation.')
    expect(inUse).not.toMatch(/already in that account/)
  })

  it('resumed from a copy that went its own way there: carries on from that copy, never called a new conversation', () => {
    const line = carryNote({ code: 'conversation-differs', message: 'x', resumed: true }, 'Personal')
    expect(line).toBe('Switched to Personal. That account already holds a copy of this conversation that went on differently there, which the app left as it is, so the session carries on from that copy.')
    expect(line).not.toMatch(/new conversation/)
  })

  it('resumed from an earlier copy for another reason (A -> B -> A with the carry refused): carries on from it, and says it may be behind', () => {
    const line = carryNote({ code: 'busy', message: "The session's previous run had not ended yet, so its conversation was not carried over.", resumed: true }, 'Personal')
    expect(line).toBe("Switched to Personal. The session's previous run had not ended yet, so its conversation was not carried over. The session carries on from the copy of this conversation already in that account, which may not have what was said since.")
    expect(line).not.toMatch(/new conversation/)
  })

  it('ADR-009 thesis 18: the line reaches the terminal with every control and spoofing character replaced, as the app treats every such line', () => {
    const RLO = String.fromCharCode(0x202e)
    const LRI = String.fromCharCode(0x2066)
    const ZWSP = String.fromCharCode(0x200b)
    const CSI = String.fromCharCode(0x9b)
    const LS = String.fromCharCode(0x2028)
    const line = terminalNoteLine(carryNote({ code: 'too-large', message: 'Too large.', resumed: false }, `Pers${RLO}lanos${LRI}x${ZWSP}y${CSI}2J\u001b]8;;http://e/\u0007z${LS}fake`))
    for (const c of [RLO, LRI, ZWSP, CSI, LS, '\u001b', '\u0007']) expect(line.includes(c), c.charCodeAt(0).toString(16)).toBe(false)
    expect(line.startsWith('Switched to Pers lanos x y 2J ]8;;http://e/ z fake.')).toBe(true)
    expect(terminalNoteLine('x'.repeat(5000)).length).toBe(1000)
  })
})

describe('the sidebar\'s right-click Switch Account lists them too', () => {
  let container: HTMLDivElement
  let root: Root
  // The app composes its providers at boot; the list asks the registry which
  // provider's accounts are the registry's (this file's last block, so no
  // case above runs with them composed).
  beforeAll(() => { composeRendererProviders() })
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => { root.unmount() }); container.remove() })

  // 2.1.3-beta.44 (the approved drawing "Switch account" v4): the card's menu
  // has one item, which opens the one list beside the card; the list holds the
  // provider's accounts, one that cannot be chosen with nothing to press.
  it('opens the list for a Codex session, which switches on a press; the current one and the greyed ones take none', async () => {
    const onDismiss = vi.fn()
    const items = switchAccountItems(codexSession(), { profiles: [], aliases: {}, snapshot: snapshot() })
    useSwitchMenuStore.getState().close()
    useSessionStore.setState({ sessions: [codexSession()], activeSessionId: 'sess-x' })
    await act(async () => {
      root.render(React.createElement(SessionContextMenu, {
        x: 0, y: 0, session: codexSession(), hasGroup: false,
        onRename: () => {}, onRemoveFromGroup: () => {}, onClose: () => {}, onDismiss,
        canSwitchAccount: true, switchItems: items,
      }))
    })
    const byTest = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    act(() => { byTest('session-ctx-switch')!.click() })
    expect(useSwitchMenuStore.getState().open).toMatchObject({ sessionId: 'sess-x', from: 'card' })
    expect(onDismiss).toHaveBeenCalledTimes(1)
    await act(async () => { root.render(React.createElement(SwitchMenuHost, { notice: null })) })
    for (let k = 0; k < 8; k++) await act(async () => { await Promise.resolve() })
    expect(byTest(`switch-row-${work.id}`)?.getAttribute('aria-current')).toBe('true')
    expect(byTest(`switch-row-${parked.id}`)?.getAttribute('aria-disabled')).toBe('true')
    expect(byTest(`switch-row-${gone.id}`)).toBeNull()
    // Past the moment presses are ignored for as the list appears.
    const later = Date.now() + 1000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later)
    try {
      act(() => { byTest(`switch-row-${work.id}`)!.click() })
      act(() => { byTest(`switch-row-${parked.id}`)!.click() })
      expect(killSessionPtyMock).not.toHaveBeenCalled()
      await act(async () => { byTest(`switch-row-${personal.id}`)!.click() })
    } finally { clock.mockRestore() }
    expect(useSessionStore.getState().getSession('sess-x')?.providerAccountId).toBe(personal.id)
    expect(killSessionPtyMock).toHaveBeenCalledTimes(1)
    expect(byTest('switch-list')).toBeNull()
  })

})

// The provider's own "Sign in again" dialog, the real one: it says how the
// sign-in ended, and only that decides. Main answers the sign-in first and
// publishes the snapshot after it (provider-accounts-handlers: setImmediate).
describe('Sign in from the list for a Codex account, through its own dialog', () => {
  let container: HTMLDivElement
  let root: Root
  let answer: (r: unknown) => void
  const byTest = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  const settle = async () => { for (let k = 0; k < 8; k++) await act(async () => { await Promise.resolve() }) }
  const press = async (id: string) => {
    expect(byTest(id), id).not.toBeNull()
    await act(async () => { byTest(id)!.click() })
    await settle()
  }
  const personalReads = (state: 'signed-out' | 'signed-in') => {
    const snap = snapshot()
    useProviderAccountsStore.setState({ snapshot: { ...snap, accounts: snap.accounts.map((a) => (a.id === personal.id ? { ...a, lastKnownAuthState: state } : a)) }, loaded: true })
  }
  const api = () => (window as any).electronAPI
  const before = (globalThis as any).window.electronAPI.providerAccounts
  const signInAgain = vi.fn()
  const cancelSignIn = vi.fn()
  const account = () => useSessionStore.getState().getSession('sess-x')?.providerAccountId

  beforeAll(() => { composeRendererProviders() })
  beforeEach(async () => {
    signInAgain.mockReset().mockImplementation(() => new Promise((r) => { answer = r }))
    cancelSignIn.mockReset().mockResolvedValue({ ok: true })
    api().providerAccounts = { signInAgain, cancelSignIn, onSignInOutput: () => () => {}, completeSetup: vi.fn() }
    resetHostAccountsStore()
    useSwitchMenuStore.getState().close()
    personalReads('signed-out')
    useSessionStore.setState({ sessions: [codexSession()], activeSessionId: 'sess-x' })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => { root.render(React.createElement(HostSignInNotice)) })
    await act(async () => { openSwitchMenu('sess-x', 'strip', null, false) })
    await settle()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000)
    try { await press(`switch-row-${personal.id}`) } finally { clock.mockRestore() }
    expect(byTest('switch-list')).toBeNull()
  })
  /** "The same account as before", then Sign in: main's sign-in runs. */
  const signInAsBefore = async () => {
    await press('sign-in-who-same')
    await press('sign-in-continue')
    expect(signInAgain).toHaveBeenCalledTimes(1)
  }
  afterEach(() => { act(() => { root.unmount() }); container.remove(); api().providerAccounts = before; _resetSignInRunStoreForTest() })

  it('signed in: the tab goes on to the account as the dialog says so, before the snapshot does', async () => {
    await signInAsBefore()
    expect(useHostAccountsStore.getState().waiting).toMatchObject([{ sessionId: 'sess-x', did: '', profileId: personal.id, mode: 'pick' }])
    await act(async () => { answer({ ok: true, state: 'signed-in' }) })
    await settle()
    expect(byTest('sign-in-window')).toBeNull()
    expect(account()).toBe(personal.id)
    expect(killSessionPtyMock).toHaveBeenCalledTimes(1)
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    await act(async () => { personalReads('signed-in') })
    await settle()
    expect(killSessionPtyMock).toHaveBeenCalledTimes(1)
  })

  it('a cancel never switches, also when the account turns signed in meanwhile', async () => {
    await signInAsBefore()
    cancelSignIn.mockImplementation(async () => { personalReads('signed-in'); answer({ ok: true, state: 'signed-in' }); return { ok: true } })
    await press('sign-in-cancel')
    expect(byTest('sign-in-window')).toBeNull()
    expect(account()).toBe(work.id)
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    expect(useHostAccountsStore.getState().runs).toEqual([])
  })

  it('a sign-in that fails, then closed: nothing changes', async () => {
    await signInAsBefore()
    await act(async () => { answer({ ok: false, code: 'failed', message: 'No.' }) })
    await settle()
    await act(async () => { personalReads('signed-in') })
    await press('sign-in-window-close')
    expect(account()).toBe(work.id)
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })

  it('signed in as someone else: the dialog for the new account stays up, and the tab goes on to nothing', async () => {
    await signInAsBefore()
    await act(async () => { answer({ ok: true, state: 'signed-in', separateAccountId: 'acc-sep' }) })
    await settle()
    // The window stays, now naming the account the other person's sign-in added.
    expect(byTest('sign-in-another')).not.toBeNull()
    expect(account()).toBe(work.id)
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })

  // While the dialog is open nothing takes it away, and nothing stands on top of it with the keys.
  const aMessage = () => act(async () => { useHostAccountsStore.getState().showMessage({ title: 'Switch account', text: 'That switch did not go ahead.' }) })
  /** Cancel, as main answers it: the sign-in under way ends too. */
  const cancelDialog = async () => {
    cancelSignIn.mockImplementation(async () => { answer({ ok: false, code: 'cancelled', message: 'Cancelled.' }); return { ok: true } })
    await press('sign-in-cancel')
  }

  it('a message that comes while the dialog is open waits behind it: the sign-in goes on, the message shows after, no Signing in is left', async () => {
    await signInAsBefore()
    await aMessage()
    await settle()
    expect(byTest('sign-in-window')).not.toBeNull()
    expect(byTest('host-signin-message')).toBeNull()
    expect(cancelSignIn).not.toHaveBeenCalled()
    await act(async () => { answer({ ok: true, state: 'signed-in' }) })
    await settle()
    expect(byTest('sign-in-window')).toBeNull()
    expect(account()).toBe(personal.id)
    expect(byTest('host-signin-message')).not.toBeNull()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })

  it('the Adopt question waits behind it too, and shows once the dialog is closed', async () => {
    await signInAsBefore()
    await act(async () => { useHostAccountsStore.getState().askAdopt({ did: 'd1', machineName: 'box', profileIds: [] }) })
    await settle()
    expect(byTest('sign-in-window')).not.toBeNull()
    expect(byTest('host-adopt-confirm')).toBeNull()
    await cancelDialog()
    expect(byTest('host-adopt-confirm')).not.toBeNull()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })

  it('a notice of another tab waits behind it too: its list is not drawn over the dialog', async () => {
    useSessionStore.setState({ sessions: [codexSession(), { ...codexSession(), id: 'sess-y' }] })
    await signInAsBefore()
    await act(async () => { useHostAccountsStore.getState().openNotice({ sessionId: 'sess-y', did: 'd1', machineName: 'box', profileId: personal.id, state: 'not-signed-in', signedInThere: [] }) })
    await settle()
    expect(byTest('sign-in-window')).not.toBeNull()
    expect(byTest('switch-list')).toBeNull()
    await cancelDialog()
    expect(byTest('switch-list')).not.toBeNull()
  })

  it('the dialog going away any other way (the screen taken from it) gives the wait up at once', async () => {
    await signInAsBefore()
    await act(async () => { root.render(React.createElement(HostSignInNotice, { suppressed: true })) })
    await settle()
    expect(byTest('sign-in-window')).toBeNull()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
  })

  it('an account that leaves while its dialog is open gives the wait up, and a message that waited shows', async () => {
    await signInAsBefore()
    await aMessage()
    await act(async () => {
      const snap = useProviderAccountsStore.getState().snapshot!
      useProviderAccountsStore.setState({ snapshot: { ...snap, accounts: snap.accounts.filter((a) => a.id !== personal.id) } })
    })
    await settle()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    expect(byTest('host-signin-message')).not.toBeNull()
  })

  it('"A different account": Add account takes over, and the wait for this one is given up', async () => {
    api().providerAccounts.beginSetup = vi.fn(async () => ({ ok: false, code: 'failed', message: 'No.' }))
    await press('sign-in-who-different')
    await press('sign-in-continue')
    expect(byTest('sign-in-again-form')).toBeNull()
    expect(byTest('sign-in-run')).not.toBeNull()
    expect(signInAgain).not.toHaveBeenCalled()
    expect(useHostAccountsStore.getState().waiting).toEqual([])
    expect(account()).toBe(work.id)
  })
})
