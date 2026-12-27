// @vitest-environment jsdom
// What the views of a machine's set-up read from its record (2.1.3-beta.45): that an answer was not taken, which
// waiting sessions are not back yet, and a set-up started from the tab itself, with no window.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { install, settle } from './update-mount'
import { resetMachineSetup, useMachineSetupStore } from '../../../src/renderer/stores/machineSetupStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { useRemoteSignInStore } from '../../../src/renderer/stores/remoteSignInStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { failedState } from '../../../src/renderer/setup/machine-setup'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))
const restart = vi.hoisted(() => vi.fn())
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ restartSessionNow: restart }))
const tabs = vi.hoisted(() => ({ read: {} as Record<string, string> }))
vi.mock('../../../src/renderer/lib/restore-run-app', () => ({ readTab: (id: string) => tabs.read[id] ?? 'coming' }))

const TARGET = 'dev@build.lan:22'
const CONFIG = { id: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev', remotePath: '/w' } } as never
let remote: Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  vi.useFakeTimers()
  restart.mockReset()
  tabs.read = {}
  remote = {
    prepare: vi.fn(async () => ({ ok: true, token: 't1' })),
    add: vi.fn(async () => ({ ok: true, message: '', did: 'm1' })),
    rename: vi.fn(async () => ({ ok: true, message: '' })),
    connect: vi.fn(async () => ({ ok: false, message: 'no', failure: { reach: 'sign-in' } })),
    signInAnswer: vi.fn(async () => undefined),
    state: vi.fn(async () => ({ available: true, machines: [] })),
  }
  install({ machines: { remote } })
  resetMachineSetup()
  useRemoteSignInStore.setState({ asks: [] })
  useHostAccountsStore.setState({ loaded: true, available: true, machines: [] })
  useConfigStore.setState({ configs: [CONFIG] as never })
  useSessionStore.setState({ sessions: [] })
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

describe('the sessions that come back', () => {
  it('are named one by one until every one is back', async () => {
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'c1', sessionType: 'ssh', ptyExited: true }, { id: 's2', configId: 'c1', sessionType: 'ssh', ptyExited: true }] as never })
    known()
    tabs.read = { s1: 'coming', s2: 'coming' }
    await act(async () => { await useMachineSetupStore.getState().run(TARGET) })
    await settle()
    expect(record().state).toEqual({ kind: 'done', did: 'm1' })
    expect(record().coming).toEqual(['s1', 's2'])
    tabs.read = { s1: 'ready', s2: 'coming' }
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(record().coming).toEqual(['s2'])
    expect(record().back).toBe(false)
    tabs.read = { s1: 'ready', s2: 'gone' }
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(record().coming).toEqual([])
    expect(record().back).toBe(true)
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

describe('a saved connection is set up at its own address', () => {
  const other = { did: 'other', target: 'dev@10.0.0.9:22' }
  it('the password road says so to main, and the set-up of the new machine is named and the tab starts once', async () => {
    useSessionStore.setState({ sessions: [{ id: 's1', configId: 'c1', sessionType: 'ssh', ptyExited: true }] as never })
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
