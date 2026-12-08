// @vitest-environment jsdom
//
// 2.1.3-beta.30 (lane L8 part 2, item F), kept by 2.1.3-beta.32 (lane L6,
// the Add panel of the approved mockup v3): the Machines page in front reads
// its machine list again when a config's password is saved from this window
// (the config editor beside it), without leaving the page, so a machine
// whose config keeps a password, and had none saved, shows in Add's "Fill
// from config" there and then, signing in with its saved password. A page
// that is not in front reads nothing then (it reads its list when it is
// opened), and a save that did not store reads nothing.
//
// PURE: the real page and the real save door (utils/passwordSaved.ts), a
// fake window.electronAPI, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'
import { saveConfigPassword } from '../../../src/renderer/utils/passwordSaved'
import { $, $$, click, flush, install, mount, remoteState, rerender, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')

const KEY = { target: 'dev@build-box.lan:22', host: 'build-box.lan', user: 'dev', port: 22, configs: [{ configId: 'cfg-key', label: 'Build box' }] }
const PASS = { target: 'pi@garden-pi.lan:22', host: 'garden-pi.lan', user: 'pi', port: 22, configs: [{ configId: 'cfg-pass', label: 'Garden Pi' }] }
const store = { saved: false, stores: true }
const state = (): RemoteMachinesState => remoteState([], { addMachines: store.saved ? [KEY, PASS] : [KEY] })

function setUp() {
  store.saved = false
  store.stores = true
  const f = install({ remote: state() })
  f.remote.state.mockImplementation(async () => state())
  const credentials = { save: vi.fn(async () => { if (store.stores) store.saved = true; return store.stores }) }
  ;(window as any).electronAPI.credentials = credentials
  return { remote: f.remote, credentials }
}
const fillNames = async (): Promise<string[]> => {
  // The bar opens on This computer by default: Add a machine takes it over.
  if ($('machines-bar')?.dataset.mode !== 'add-machine') await click($('remote-add'))
  await click($('machines-add-fill'))
  const names = $$('machines-add-fill-item').map((i) => i.dataset.config ?? '')
  await click($('machines-add-fill'))
  return names
}

beforeEach(() => {
  useConfigStore.setState({ configs: [
    { id: 'cfg-key', label: 'Build box', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { host: 'build-box.lan', port: 22, username: 'dev', remotePath: '~' } },
    { id: 'cfg-pass', label: 'Garden Pi', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { host: 'garden-pi.lan', port: 22, username: 'pi', remotePath: '~', hasPassword: true } },
  ] as never })
})
afterEach(() => {
  unmount()
  useConfigStore.setState({ configs: [] })
})

describe('the machine list after a password is saved', () => {
  it('the page in front reads its list again once the password is stored, and the machine shows in Fill from config, signing in with its password', async () => {
    const { remote, credentials } = setUp()
    await mount(<MachinesPage active />)
    expect(await fillNames()).toEqual(['cfg-key'])
    const before = remote.state.mock.calls.length
    expect(await saveConfigPassword('cfg-pass', 'a saved password 1')).toBe(true)
    await flush()
    expect(credentials.save).toHaveBeenCalledWith('cfg-pass', 'a saved password 1')
    expect(remote.state.mock.calls.length).toBe(before + 1)
    expect(await fillNames()).toEqual(['cfg-key', 'cfg-pass'])
    await click($('machines-add-fill'))
    await click($$('machines-add-fill-item')[1])
    expect($('machines-add-sign-in-password')?.getAttribute('aria-pressed')).toBe('true')
    expect(visible($('machines-add-address'))).toContain('pi@garden-pi.lan')
  })

  it('a save that did not store reads nothing again', async () => {
    const { remote } = setUp()
    await mount(<MachinesPage active />)
    store.stores = false
    const before = remote.state.mock.calls.length
    expect(await saveConfigPassword('cfg-pass', 'a saved password 1')).toBe(false)
    await flush()
    expect(remote.state.mock.calls.length).toBe(before)
    expect(await fillNames()).toEqual(['cfg-key'])
  })

  it('a page that is not in front reads nothing then; it reads its list when it is opened', async () => {
    const { remote } = setUp()
    await mount(<MachinesPage active={false} />)
    const before = remote.state.mock.calls.length
    await saveConfigPassword('cfg-pass', 'a saved password 1')
    await flush()
    expect(remote.state.mock.calls.length).toBe(before)
    await rerender(<MachinesPage active />)
    expect(remote.state.mock.calls.length).toBe(before + 1)
    expect(await fillNames()).toEqual(['cfg-key', 'cfg-pass'])
  })
})
