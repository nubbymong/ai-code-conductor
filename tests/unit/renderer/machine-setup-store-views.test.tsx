// @vitest-environment jsdom
// What the views of a machine's set-up read from its record (2.1.3-beta.45): that an answer was not taken, which
// waiting sessions are not back yet, and a set-up started from the tab itself, with no window.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { $, all, install, mount, settle, unmount } from './update-mount'
import { useMachineLooks } from '../../../src/renderer/setup/machine-look'
import { machineSays } from '../../../src/renderer/setup/look/machine-says'
import { WaitCards } from '../../../src/renderer/setup/look/MachineParts'
import * as W from '../../../src/renderer/setup/update-words'
import { clearSpawned, markSpawned } from '../../../src/renderer/ptyTracker'
import { noteStartAnswered, noteStartIssued, useTabLinkStore } from '../../../src/renderer/stores/tabLinkStore'
import { resetMachineSetup, useMachineSetupStore } from '../../../src/renderer/stores/machineSetupStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { useRemoteSignInStore } from '../../../src/renderer/stores/remoteSignInStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { failedState } from '../../../src/renderer/setup/machine-setup'
import { useActiveStore } from '../../../src/renderer/stores/activeStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import '../../helpers/window-providers'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))
const restart = vi.hoisted(() => vi.fn())
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: restart }))

const TARGET = 'dev@build.lan:22'
const CONFIG = { id: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev', remotePath: '/w' } } as never
let remote: Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  vi.useFakeTimers()
  restart.mockReset()
  remote = {
    prepare: vi.fn(async () => ({ ok: true, token: 't1' })),
    add: vi.fn(async () => ({ ok: true, message: '', did: 'm1' })),
    rename: vi.fn(async () => ({ ok: true, message: '' })),
    connect: vi.fn(async () => ({ ok: false, message: 'no', failure: { reach: 'sign-in' } })),
    signInAnswer: vi.fn(async () => true),
    addStop: vi.fn(async () => true),
    state: vi.fn(async () => ({ available: true, machines: [] })),
  }
  install({ machines: { remote } })
  resetMachineSetup()
  useRemoteSignInStore.setState({ asks: [] })
  useHostAccountsStore.setState({ loaded: true, available: true, machines: [] })
  useConfigStore.setState({ configs: [CONFIG] as never })
  useSessionStore.setState({ sessions: [] })
  useTabLinkStore.setState({ links: {}, nothing: {} })
})
afterEach(() => { vi.useRealTimers() })

const record = () => useMachineSetupStore.getState().records[TARGET]!
const known = () => useMachineSetupStore.getState().know([{ target: TARGET, user: 'dev', host: 'build.lan', port: 22, configId: 'c1', name: 'build', sessions: [{ id: 's1', label: 'API tests', configId: 'c1' }, { id: 's2', label: 'Soak', configId: 'c1' }] }])
const ask = (id: string, kind: 'password' | 'passphrase', subject: string) => ({ id, kind, subject, machine: TARGET, firstConnection: false, waitMs: 90_000 })

describe('an answer that was not taken', () => {
  it('a password tried and refused is asked for again, and says so', () => {
    expect(failedState({ failure: { reach: 'sign-in' } }, true)).toEqual({ kind: 'password', again: true })
    expect(failedState({ failure: { reach: 'sign-in', missed: 'password' } }, false)).toEqual({ kind: 'password' })
  })

  it('ssh asking again for the same thing is an answer not taken; a first question of another kind is not', async () => {
    let done: (v: unknown) => void = () => {}
    remote.prepare.mockReturnValue(new Promise((res) => { done = res }))
    known()
    void useMachineSetupStore.getState().run(TARGET)
    const put = (a: ReturnType<typeof ask>) => act(() => { useRemoteSignInStore.setState({ asks: [a] }) })
    put(ask('q1', 'passphrase', '~/.ssh/id_rack'))
    expect(record().question).toMatchObject({ kind: 'passphrase', again: false })
    put(ask('q2', 'passphrase', '~/.ssh/id_rack'))
    expect(record().question).toMatchObject({ kind: 'passphrase', again: true })
    put(ask('q3', 'password', 'dev@build.lan'))
    expect(record().question).toMatchObject({ kind: 'password', again: false })
    done({ ok: false, message: 'no' })
    await settle()
  })
})

describe('the answer given to ssh', () => {
  const SIGN_IN_REFUSED = { ok: false, message: 'no', failure: { reach: 'sign-in' } }
  /** A set-up whose Add stands open while ssh asks; `end` answers it. */
  async function asking(kind: 'password' | 'passphrase') {
    let end: (v: unknown) => void = () => {}
    remote.add.mockReturnValueOnce(new Promise((res) => { end = res }))
    known()
    void useMachineSetupStore.getState().run(TARGET)
    await settle()
    await act(async () => { useRemoteSignInStore.setState({ asks: [ask('q1', kind, 'the thing asked for')] }) })
    expect(record().question).toMatchObject({ id: 'q1' })
    return { end: async (v: unknown) => { await act(async () => { end(v) }); await settle() } }
  }
  const give = (value: string) => act(async () => { useMachineSetupStore.getState().answer(TARGET, value) })

  it('the question goes once main has taken the answer, not before', async () => {
    let took: (v: boolean) => void = () => {}
    remote.signInAnswer.mockReturnValueOnce(new Promise((res) => { took = res }))
    const a = await asking('password')
    await give('p')
    await give('p')
    expect(remote.signInAnswer).toHaveBeenCalledTimes(1)
    expect(useRemoteSignInStore.getState().asks).toHaveLength(1)
    await act(async () => { took(true) })
    expect(useRemoteSignInStore.getState().asks).toHaveLength(0)
    await a.end(SIGN_IN_REFUSED)
    expect(record().state).toEqual({ kind: 'password', again: true })
  })

  it('an answer main did not take keeps the question, and no password counts as tried', async () => {
    remote.signInAnswer.mockResolvedValueOnce(false)
    const a = await asking('password')
    await give('p')
    await settle()
    expect(record().question).toMatchObject({ id: 'q1' })
    await a.end(SIGN_IN_REFUSED)
    expect(record().state).toEqual({ kind: 'key' })
    // Main has no such question any more: it is not left to be asked at the next press.
    expect(useRemoteSignInStore.getState().asks).toHaveLength(0)
  })

  it('a passphrase the machine then took no key with is said not taken, and a press asks for it again: no key file is asked for', async () => {
    const a = await asking('passphrase')
    await give('open sesame')
    await a.end(SIGN_IN_REFUSED)
    expect(record().state).toEqual({ kind: 'passphrase' })
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    expect(remote.prepare).toHaveBeenCalledTimes(2)
  })

  it('with no passphrase given, a machine that took no key asks for a key file as before', async () => {
    remote.add.mockResolvedValueOnce(SIGN_IN_REFUSED)
    known()
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    await settle()
    expect(record().state).toEqual({ kind: 'key' })
  })

  it('the key file typed goes again with the press that asks for its passphrase again', async () => {
    let end: (v: unknown) => void = () => {}
    remote.connect.mockReturnValueOnce(new Promise((res) => { end = res }))
    known()
    void useMachineSetupStore.getState().run(TARGET, { keyFile: 'C:/keys/rack' })
    await settle()
    await act(async () => { useRemoteSignInStore.setState({ asks: [ask('q1', 'passphrase', 'C:/keys/rack')] }) })
    await give('open sesame')
    await act(async () => { end(SIGN_IN_REFUSED) })
    await settle()
    expect(record().state).toEqual({ kind: 'passphrase', keyFile: 'C:/keys/rack' })
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    expect(remote.connect).toHaveBeenLastCalledWith(expect.objectContaining({ signIn: 'key', keyFile: 'C:/keys/rack' }))
  })

  it('the row says it, with Try again and no field', () => {
    const says = machineSays({ id: TARGET, name: 'build', user: 'dev', address: 'build.lan', state: { kind: 'passphrase' }, sessions: [] } as never, false)
    expect(says).toMatchObject({ state: 'badpw', line: W.BAD_PASSPHRASE, button: W.TRY_AGAIN, field: null })
  })
})

describe('the sessions that come back', () => {
  /** The cards of page 2 as they stand, from the live tabs. */
  function Cards() {
    const { looks } = useMachineLooks([TARGET])
    const m = looks[0]
    return m ? <WaitCards m={m} says={machineSays(m, false)} /> : null
  }
  const label = () => $('look-machine-sessions-label')!.textContent
  const ticked = () => all('setup-card-part').map((c) => c.hasAttribute('data-tick'))
  /** What the app does for a tab it starts again: a start issued, then answered. */
  const starts = async (id: string) => act(async () => {
    useSessionStore.getState().updateSession(id, { ptyExited: undefined, neverStarted: undefined })
    const token = markSpawned(id)
    noteStartIssued(id, token)
    noteStartAnswered(id, token, true)
  })

  async function setUp() {
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'c1', sessionType: 'ssh', ptyExited: true }, { id: 's2', configId: 'c1', sessionType: 'ssh', ptyExited: true }] as never })
    restart.mockImplementation((tab: { id: string }) => { useSessionStore.getState().updateSession(tab.id, { ptyExited: undefined }) })
    // Both tabs' starts came to nothing: their machine was not set up.
    useTabLinkStore.setState({ nothing: { s1: 'refused', s2: 'refused' } })
    known()
    await mount(<Cards />)
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    await settle()
    expect(record().state).toEqual({ kind: 'done', did: 'm1' })
  }
  beforeEach(() => { clearSpawned('s1'); clearSpawned('s2'); useTabLinkStore.setState({ links: {}, nothing: {} }) })
  afterEach(unmount)

  it('reads "Coming back:" until a tab runs, and "Back:" once each does, however long that takes', async () => {
    await setUp()
    expect(label()).toBe(W.COMING_BACK)
    expect(ticked()).toEqual([false, false])
    await starts('s1')
    expect(ticked()).toEqual([true, false])
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(label()).toBe(W.COMING_BACK)
    await starts('s2')
    expect(label()).toBe(W.BACK_LABEL)
    expect(ticked()).toEqual([true, true])
  })

  it('a start that is on its way is coming back, until it is answered', async () => {
    await setUp()
    await starts('s1')
    let token = 0
    await act(async () => {
      useSessionStore.getState().updateSession('s2', { ptyExited: undefined })
      token = markSpawned('s2')
      noteStartIssued('s2', token)
    })
    expect(label()).toBe(W.COMING_BACK)
    expect(ticked()).toEqual([true, false])
    await act(async () => { noteStartAnswered('s2', token, true) })
    expect(label()).toBe(W.BACK_LABEL)
    expect(ticked()).toEqual([true, true])
  })

  it('does not say a tab is coming back once it ended or could not start', async () => {
    await setUp()
    await starts('s1')
    await act(async () => { useSessionStore.getState().updateSession('s2', { neverStarted: true }) })
    expect(label()).toBe(W.BACK_LABEL)
    expect(ticked()).toEqual([true, false])
    await act(async () => { useSessionStore.getState().updateSession('s1', { ptyExited: true }) })
    expect(label()).toBe('')
    expect(ticked()).toEqual([false, false])
  })

  it('shows on a card that is back what the app knows of its tab, as the sidebar does', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Jane', accountEmail: 'jane@example.com', createdAt: 1 }] as never })
    await setUp()
    const cards = () => all('setup-card-part')
    const pill = (card: HTMLElement) => card.querySelector('.hpill')!.getAttribute('aria-label')
    await act(async () => { useSessionStore.getState().updateSession('s1', { contextPercent: 47, modelName: 'claude-sonnet-4-5', effortLive: true, effortLevel: 'high', accountEmail: 'jane@example.com' }) })
    await starts('s1')
    await act(async () => { useActiveStore.setState({ activeIds: new Set(['s1']) }) })
    const [one, two] = cards()
    expect(one.getAttribute('data-state')).toBe('working')
    expect(one.querySelector('.cd-pct')!.textContent).toBe('47%')
    expect(one.querySelector('.cd-acct-n')!.textContent).toBe('Jane')
    expect(pill(one)).toContain('Sonnet 4.5')
    expect(pill(one)).toContain('effort high')
    // What still waits shows none of it.
    expect(two.getAttribute('data-state')).toBe('sleeping')
    expect(two.querySelector('.cd-pct')!.textContent).toBe('')
    expect(two.querySelector('.cd-acct-n')).toBeNull()
    await act(async () => { useActiveStore.setState({ activeIds: new Set<string>() }) })
    expect(cards()[0].getAttribute('data-state')).toBe('idle')
  })

  it('keeps no timer of its own', async () => {
    await setUp()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a set-up started from the tab itself', () => {
  it('registers the start and opens no window; the start happens when the machine is set up', async () => {
    const then = vi.fn()
    expect(useMachineSetupStore.getState().ask(CONFIG, then, 's1', { window: false })).toBe(true)
    expect(useMachineSetupStore.getState().windows).toEqual([])
    expect(record().windowOpen).toBe(false)
    expect(record().starts.map((s) => s.tabId)).toEqual(['s1'])
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    await settle()
    expect(then).toHaveBeenCalledTimes(1)
  })
})

describe('the tabs a set-up starts again', () => {
  it('starts the tab whose start came to nothing, and leaves a tab the person ended as it is', async () => {
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'c1', sessionType: 'ssh', neverStarted: true }, { id: 's2', configId: 'c1', sessionType: 'ssh', ptyExited: true }] as never })
    useTabLinkStore.setState({ links: {}, nothing: { s1: 'refused' } })
    known()
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    await settle()
    expect(record().state).toEqual({ kind: 'done', did: 'm1' })
    expect(restart.mock.calls.map((c) => (c[0] as { id: string }).id)).toEqual(['s1'])
  })
})

describe('a saved connection is set up at its own address', () => {
  const other = { did: 'other', target: 'dev@10.0.0.9:22' }
  it('the password road says so to main, and the set-up of the new machine is named and the tab starts once', async () => {
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'c1', sessionType: 'ssh', ptyExited: true }] as never })
    // The tab's start came to nothing: its machine was not set up.
    useTabLinkStore.setState({ nothing: { s1: 'refused' } })
    known()
    remote.connect.mockResolvedValue({ ok: true, kind: 'new', seen: {}, ask: { ok: true, token: 't2' } })
    remote.state.mockResolvedValue({ available: true, machines: [other, { did: 'm1', target: TARGET }] })
    await act(async () => { await useMachineSetupStore.getState().run(TARGET, { password: 'p' }) })
    await settle()
    expect(remote.connect).toHaveBeenCalledWith(expect.objectContaining({ thisAddress: true }))
    expect(record().state).toEqual({ kind: 'done', did: 'm1' })
    expect(remote.rename).toHaveBeenCalledWith('m1', 'build')
    expect(restart).toHaveBeenCalledTimes(1)
  })

  it('a machine of another address is never renamed or shown done for this one', async () => {
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'c1', sessionType: 'ssh', ptyExited: true }] as never })
    known()
    remote.connect.mockResolvedValue({ ok: true, kind: 'existing', existing: { did: 'other', name: 'x' } })
    remote.state.mockResolvedValue({ available: true, machines: [other] })
    await act(async () => { await useMachineSetupStore.getState().run(TARGET, { password: 'p' }) })
    await settle()
    expect(record().state).toMatchObject({ kind: 'helper' })
    expect(remote.rename).not.toHaveBeenCalled()
    expect(restart).not.toHaveBeenCalled()
  })
})

describe('a set-up uses a saved config whose address is this machine\'s now', () => {
  const moved = { ...(CONFIG as object), sshConfig: { host: 'other.lan', port: 22, username: 'dev', remotePath: '/w' } }
  const second = { ...(CONFIG as object), id: 'c2', label: 'Soak' }

  it('takes the config that asked second when the first was moved to another address since', async () => {
    known()
    useConfigStore.setState({ configs: [moved, second] as never })
    useMachineSetupStore.getState().ask(second as never, vi.fn(), undefined, { window: false })
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    await settle()
    expect(remote.prepare).toHaveBeenCalledWith('c2')
  })

  it('says so, and sends nothing, when no saved config has this address any more', async () => {
    known()
    useConfigStore.setState({ configs: [moved] as never })
    await act(async () => { await useMachineSetupStore.getState().run(TARGET, { password: 'p' }) })
    await settle()
    expect(record().state).toMatchObject({ kind: 'helper', reason: 'Saved config not found' })
    expect(remote.prepare).not.toHaveBeenCalled()
    expect(remote.connect).not.toHaveBeenCalled()
  })
})

describe('Stop while a password or a key file is checked', () => {
  it.each([['a password', { password: 'p' }], ['a key file', { keyFile: 'C:/k' }]])('%s: the row is stopped at once, main ends that connection, its late answer is dropped, and a new press works', async (_what, typed) => {
    let answer: (v: unknown) => void = () => {}
    remote.connect.mockReturnValueOnce(new Promise((res) => { answer = res }))
    known()
    await act(async () => { void useMachineSetupStore.getState().run(TARGET, typed) })
    const name = remote.connect.mock.calls[0][0].stopToken
    expect(name).toMatch(/^[0-9a-f]{32}$/)
    act(() => { useMachineSetupStore.getState().stop(TARGET) })
    expect(record().state).toEqual({ kind: 'ready', stopped: true })
    expect(remote.addStop).toHaveBeenCalledWith(name)
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    await settle()
    expect(record().state).toEqual({ kind: 'done', did: 'm1' })
    await act(async () => { answer({ ok: false, message: 'late', failure: { reach: 'sign-in' } }) })
    await settle()
    expect(record().state).toEqual({ kind: 'done', did: 'm1' })
  })
})
