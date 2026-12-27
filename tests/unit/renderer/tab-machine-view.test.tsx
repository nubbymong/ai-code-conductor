// @vitest-environment jsdom
// The pane of a tab whose machine is not set up (2.1.3-beta.45): it says what is missing with the button that goes on,
// only while its start came to nothing and the tab is mounted in front; no notice says it beside it.
import React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { $, click, install, mount, settle, text, type, unmount } from './update-mount'
import { TabMachineView } from '../../../src/renderer/setup/TabMachineView'
import { resetMachineSetup, useMachineSetupStore } from '../../../src/renderer/stores/machineSetupStore'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useTabLinkStore } from '../../../src/renderer/stores/tabLinkStore'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { useRemoteSignInStore } from '../../../src/renderer/stores/remoteSignInStore'
import { sayRouteNote, appRouteActionDeps } from '../../../src/renderer/lib/routeStateToast'
import { routeNoteOf } from '../../../src/shared/remote-machines'
import * as W from '../../../src/renderer/setup/update-words'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))
const restarted: string[] = []
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  restartSessionNow: (tab: { id: string }) => { restarted.push(tab.id); return true },
  restartPartnerNow: () => true,
}))

const TARGET = 'dev@build.lan:22'
const SSH = { host: 'build.lan', port: 22, username: 'dev', remotePath: '/w' }
const CONFIG = { id: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: SSH }
const TAB = { id: 's1', configId: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: SSH, color: '', status: 'idle', createdAt: 1, ptyExited: true, provider: 'claude' }
let remote: Record<string, ReturnType<typeof vi.fn>>
let notices: string[]
let resolved: string[]

beforeEach(() => {
  restarted.length = 0
  remote = {
    state: vi.fn(async () => ({ available: true, machines: [] })),
    prepare: vi.fn(async () => ({ ok: true, token: 't1' })),
    add: vi.fn(async () => ({ ok: true, message: '', did: 'm1' })),
    rename: vi.fn(async () => ({ ok: true, message: '' })),
    signInAnswer: vi.fn(async () => undefined),
  }
  install({ machines: { remote } })
  resetMachineSetup()
  useRemoteSignInStore.setState({ asks: [], claimed: [] })
  useConfigStore.setState({ configs: [CONFIG] as never })
  useSessionStore.setState({ sessions: [TAB] as never, activeSessionId: 's1' })
  useHostAccountsStore.setState({ loaded: true, available: true, machines: [] })
  useTabLinkStore.setState({ nothing: { s1: 'refused' } })
  notices = []
  resolved = []
  usePasteHintStore.setState({
    notify: (_tab: string, n: { text: string }) => { notices.push(n.text) },
    resolve: (tab: string) => { resolved.push(tab) },
  } as never)
})
afterEach(unmount)

const open = () => mount(<TabMachineView sessionId="s1" />)
const state = () => useMachineSetupStore.getState()

describe('the pane of a tab whose machine is not set up', () => {
  it('says the machine is not set up, with the one button, and connects to nothing', async () => {
    await open()
    expect($('look-need-title')!.textContent).toBe(W.notSetUp('build'))
    expect($('look-machine-act')!.textContent).toBe(W.SET_UP_AND_START)
    expect(remote.prepare).not.toHaveBeenCalled()
    expect(resolved).toContain('s1')
  })

  it('a session the machine keeps says it may still be running there', async () => {
    useConfigStore.setState({ configs: [{ ...CONFIG, sshConfig: { ...SSH, persistent: true } }] as never })
    await open()
    expect($('look-machine-line')!.textContent).toBe(W.MAY_STILL_RUN)
  })

  it('is not there before the tab has started, nor for a machine that is set up', async () => {
    useTabLinkStore.setState({ nothing: {} })
    await open()
    expect($('look-not-set-up')).toBeNull()
    unmount()
    useTabLinkStore.setState({ nothing: { s1: 'refused' } })
    useHostAccountsStore.setState({ loaded: true, available: true, machines: [{ did: 'm1', name: 'build', label: 'build', target: TARGET }] as never })
    await open()
    expect($('look-not-set-up')).toBeNull()
  })

  it('nothing done yet: the button opens the window, where the name and what is added are', async () => {
    await open()
    await click($('look-machine-act'))
    expect(state().windows).toEqual([TARGET])
    expect(state().records[TARGET].starts.map((s) => [s.config.id, s.tabId])).toEqual([['c1', 's1']])
    expect(remote.prepare).not.toHaveBeenCalled()
  })

  it('set up from the window: the tab starts again by itself, once', async () => {
    await open()
    await act(async () => { await state().run(TARGET) })
    await settle()
    expect(remote.prepare).toHaveBeenCalledWith('c1')
    expect(restarted).toEqual(['s1'])
  })

  it('a step that failed is gone on with in the pane, with no window', async () => {
    remote.add.mockResolvedValueOnce({ ok: false, message: 'ssh: timed out', failure: { reach: 'silent' } })
    await open()
    await act(async () => { await state().run(TARGET) })
    await settle()
    expect($('look-machine-act')!.textContent).toBe(W.TRY_AGAIN)
    await click($('look-machine-act'))
    await settle()
    expect(remote.add).toHaveBeenCalledTimes(2)
    expect(state().windows).toEqual([])
    expect(restarted).toEqual(['s1'])
  })

  it('the question of ssh stands in the pane and its answer goes to ssh; the field has the keyboard', async () => {
    let done: (v: unknown) => void = () => {}
    remote.add.mockReturnValue(new Promise((res) => { done = res }))
    await open()
    await act(async () => { void state().run(TARGET) })
    await settle()
    await act(async () => { useRemoteSignInStore.getState().add({ id: 'q1', kind: 'password', subject: 'dev@build.lan', machine: TARGET } as never) })
    await settle()
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(undefined)))) })
    expect(document.activeElement).toBe($('look-machine-secret'))
    expect(useRemoteSignInStore.getState().claimed).toContain(TARGET)
    await type($('look-machine-secret'), 'correct horse')
    await click($('look-machine-act'))
    expect(remote.signInAnswer).toHaveBeenCalledWith({ id: 'q1', answer: 'correct horse', keep: false })
    await act(async () => { unmount() })
    expect(useRemoteSignInStore.getState().claimed).not.toContain(TARGET)
    done({ ok: true, message: '', did: 'm1' })
  })

  it('takes no key while the window of its machine is over it', async () => {
    await open()
    await click($('look-machine-act'))
    expect($('look-not-set-up')!.closest('[inert]')).not.toBeNull()
  })
})

describe('the notices of such a tab', () => {
  it('the route note raises none beside the pane, and takes down one that stood', () => {
    expect(sayRouteNote('s1', routeNoteOf('notAdded', 'its machine is not added on the Machines page'), appRouteActionDeps())).toBe(true)
    expect(notices).toEqual([])
    expect(resolved).toEqual(['s1'])
  })

  it('a partner terminal of the tab, which has no pane of its own, still says it', () => {
    sayRouteNote('s1-partner', routeNoteOf('notAdded', 'its machine is not added on the Machines page'), appRouteActionDeps())
    expect(notices).toEqual([W.notSetUp('build')])
  })

  it('a set-up that changes says nothing beside the pane', async () => {
    remote.add.mockResolvedValueOnce({ ok: false, message: 'ssh: timed out', failure: { reach: 'silent' } })
    await open()
    await act(async () => { await state().run(TARGET) })
    await settle()
    expect(notices).toEqual([])
    expect(text()).toContain(W.TRY_AGAIN)
  })
})

describe('the keyboard of the pane', () => {
  /** A question of ssh in the pane, the keyboard held where `at` is. */
  async function asked(at: HTMLElement) {
    let done: (v: unknown) => void = () => {}
    remote.add.mockReturnValue(new Promise((res) => { done = res }))
    await open()
    document.body.appendChild(at)
    at.focus()
    await act(async () => { void state().run(TARGET) })
    await settle()
    await act(async () => { useRemoteSignInStore.getState().add({ id: 'q1', kind: 'password', subject: 'dev@build.lan', machine: TARGET } as never) })
    await settle()
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(undefined)))) })
    done({ ok: false, message: 'no' })
  }

  it('stays in a field that is typed in elsewhere', async () => {
    const field = document.createElement('input')
    await asked(field)
    expect(document.activeElement).toBe(field)
  })

  it('goes to the pane\'s field from the terminal it covers', async () => {
    const terminal = document.createElement('textarea')
    terminal.className = 'xterm-helper-textarea'
    await asked(terminal)
    expect(document.activeElement).toBe($('look-machine-secret'))
  })
})
