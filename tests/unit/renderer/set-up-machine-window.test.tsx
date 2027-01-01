// @vitest-environment jsdom
// An older remote config at its first start: the window that sets its machine up, and the start that follows by itself.
import React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { $, click, install, mount, settle, text, type, unmount } from './update-mount'
import { SetUpMachineDialog } from '../../../src/renderer/setup/SetUpMachineDialog'
import { resetMachineSetup, useMachineSetupStore } from '../../../src/renderer/stores/machineSetupStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useRemoteSignInStore } from '../../../src/renderer/stores/remoteSignInStore'
import { useLaunchConfig } from '../../../src/renderer/hooks/useLaunchConfig'
import '../../helpers/window-providers'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))

const config = (id: string, ssh: Record<string, unknown> = {}) => ({ id, label: `Staging ${id}`, sessionType: 'ssh', sshConfig: { host: 'staging.lan', port: 22, username: 'dev', remotePath: '/w', ...ssh } }) as never
let remote: Record<string, ReturnType<typeof vi.fn>>
const ran: string[] = []

beforeEach(() => {
  ran.length = 0
  remote = {
    state: vi.fn(async () => ({ available: true, machines: [] })),
    prepare: vi.fn(async () => ({ ok: true, token: 't1' })),
    add: vi.fn(async () => ({ ok: true, message: '', did: 'm1' })),
    rename: vi.fn(async () => ({ ok: true, message: '' })),
    signInAnswer: vi.fn(async () => true),
  }
  install({ machines: { remote } })
  resetMachineSetup()
  useRemoteSignInStore.setState({ asks: [], claimed: [] })
  useHostAccountsStore.setState({ loaded: true, available: true, machines: [] })
  useConfigStore.setState({ configs: [] })
})
afterEach(unmount)

const ask = async (id: string) => {
  // A config asked about is a saved one.
  useConfigStore.setState((s) => ({ configs: [...s.configs.filter((c) => c.id !== id), config(id)] }))
  await act(async () => { useMachineSetupStore.getState().ask(config(id), () => { ran.push(id) }) })
  await settle()
}

describe('set up this machine', () => {
  it('nothing connects before the press; one press sets it up and every config that waited starts by itself', async () => {
    await mount(<SetUpMachineDialog />)
    expect($('look-machine-window')).toBeNull()
    await ask('a')
    await ask('b')
    expect(text()).toContain('Set up this machine')
    expect(text()).toContain('Adds a helper there that keeps your sessions running.')
    expect(remote.prepare).not.toHaveBeenCalled()
    await type($('look-machine-name'), 'Staging box')
    await click($('look-machine-act'))
    await settle()
    expect(remote.prepare).toHaveBeenCalledWith('a')
    expect(remote.rename).toHaveBeenCalledWith('m1', 'Staging box')
    expect(ran).toEqual(['a', 'b'])
    expect($('look-machine-window')).toBeNull()
  })

  it('Cancel starts nothing and asks no more', async () => {
    await mount(<SetUpMachineDialog />)
    await ask('a')
    await click($('look-window-cancel'))
    expect(ran).toEqual([])
    expect(useMachineSetupStore.getState().windows).toEqual([])
    expect(useMachineSetupStore.getState().records['dev@staging.lan:22'].starts).toEqual([])
    expect(remote.prepare).not.toHaveBeenCalled()
  })

  it('Escape does what Cancel does, a click beside it does nothing, and there is one backdrop', async () => {
    await mount(<SetUpMachineDialog />)
    await ask('a')
    expect(document.querySelectorAll('[data-dialog-overlay]')).toHaveLength(1)
    await click(document.querySelector('[data-dialog-overlay]'))
    expect(useMachineSetupStore.getState().windows).toEqual(['dev@staging.lan:22'])
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    await settle()
    expect(useMachineSetupStore.getState().windows).toEqual([])
    expect(ran).toEqual([])
    expect(remote.prepare).not.toHaveBeenCalled()
  })

  it('a set-up that runs goes on when the window is closed, and its starts happen when it is done', async () => {
    let done: (v: unknown) => void = () => {}
    remote.add.mockReturnValue(new Promise((res) => { done = res }))
    await mount(<SetUpMachineDialog />)
    await ask('a')
    await click($('look-machine-act'))
    expect($('look-window-cancel')).toBeNull()
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    await settle()
    expect($('look-machine-window')).toBeNull()
    await act(async () => { done({ ok: true, message: '', did: 'm1' }) })
    await settle()
    expect(ran).toEqual(['a'])
  })

  // A password given to ssh's own question and refused: ssh ends, and the refusal comes back with the step, not as a second question.
  const refusedAfter = async (given: string | null) => {
    let end: (v: unknown) => void = () => {}
    remote.add.mockReturnValue(new Promise((res) => { end = res }))
    await mount(<SetUpMachineDialog />)
    await ask('a')
    await click($('look-machine-act'))
    await act(async () => { useRemoteSignInStore.getState().add({ id: 'q1', kind: 'password', machine: 'dev@staging.lan:22', subject: 'dev@staging.lan', firstConnection: true, arrivedAt: Date.now() }) })
    await settle()
    if (given === null) await act(async () => { useRemoteSignInStore.getState().drop('q1') })
    else {
      await type($('look-machine-secret'), given)
      await click($('look-machine-act'))
      expect(remote.signInAnswer).toHaveBeenCalledWith({ id: 'q1', answer: given, keep: false })
    }
    await act(async () => { end({ ok: false, message: '', failure: { reach: 'sign-in', missed: given === null ? 'not-given' : 'password' } }) })
    await settle()
  }

  it('says a password given to the question was not taken', async () => {
    await refusedAfter('wrong one')
    expect($('look-machine-window')!.getAttribute('data-state')).toBe('badpw')
    expect(text()).toContain('That password was not taken. Type it again.')
  })

  it('says nothing was refused where the question went unanswered', async () => {
    await refusedAfter(null)
    expect(text()).not.toContain('was not taken. Type it again.')
  })

  it('a window that becomes a notice has the focus on Close, so Enter closes it and opens nothing', async () => {
    remote.add.mockResolvedValue({ ok: false, message: 'no row', failure: { unsupported: { system: 'FreeBSD', processor: 'x86-64' } } })
    await mount(<SetUpMachineDialog />)
    await ask('a')
    ;($('look-machine-act') as HTMLButtonElement).focus()
    await click($('look-machine-act'))
    await settle()
    expect($('look-window-title')!.textContent).toBe('This machine is not supported')
    expect(document.activeElement).toBe($('look-window-cancel'))
  })

  it('waits while another page stands', async () => {
    await mount(<SetUpMachineDialog suppressed />)
    await ask('a')
    expect($('look-machine-window')).toBeNull()
  })
})

describe('a saved remote config at its start', () => {
  let got = 'unset'
  function Start({ machines }: { machines: string[] }) {
    const launch = useLaunchConfig()
    void machines
    return <button type="button" data-testid="start" onClick={() => { got = launch(config('a')) }}>Start</button>
  }
  beforeEach(() => { got = 'unset'; useSessionStore.setState({ sessions: [], activeSessionId: null }) })

  it('asks to set the machine up first when it is not set up, and starts nothing', async () => {
    await mount(<Start machines={[]} />)
    await click($('start'))
    expect(got).toBe('')
    expect(useSessionStore.getState().sessions).toEqual([])
    expect(useMachineSetupStore.getState().windows).toEqual(['dev@staging.lan:22'])
  })

  // What is wrong with the config itself is said first, by the start's own door: no window for a config that cannot start.
  it.each([
    ['a folder the door refuses', { remotePath: '/w&x' }],
    ['a user name the door refuses', { username: 'dev\tops' }],
    ['a host the door refuses', { host: '-oProxyCommand=x' }],
    ['a port the door refuses', { port: 70000 }],
  ])('goes to the start itself for %s, and no window asks to set the machine up', async (_what, ssh) => {
    function Refused() {
      const launch = useLaunchConfig()
      return <button type="button" data-testid="start" onClick={() => { got = launch(config('a', ssh)) }}>Start</button>
    }
    await mount(<Refused />)
    await click($('start'))
    expect(useMachineSetupStore.getState().windows).toEqual([])
    expect(got).not.toBe('')
    expect(useSessionStore.getState().sessions).toHaveLength(1)
  })

  it('starts at once on a machine set up under that address, also when another config named it', async () => {
    useHostAccountsStore.setState({ machines: [{ did: 'm1', target: 'dev@staging.lan:22' }] as never })
    await mount(<Start machines={['m1']} />)
    await click($('start'))
    expect(got).not.toBe('')
    expect(useMachineSetupStore.getState().windows).toEqual([])
    expect(useSessionStore.getState().sessions).toHaveLength(1)
  })
})
