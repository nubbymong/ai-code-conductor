// @vitest-environment jsdom
//
// 2.1.3-beta.30 (lane L8 part 2, item F): the Machines page in front reads its
// Add list again when a config's password is saved from this window (the
// config editor beside it), without leaving the page, so a machine whose
// config keeps a password and had none saved becomes addable there and then.
// A page that is not in front reads nothing then (it reads its list when it is
// opened), and a save that did not store reads nothing.
//
// PURE: the real section and the real save door (utils/passwordSaved.ts), a
// fake window.electronAPI, no IPC.
import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'
import { saveConfigPassword } from '../../../src/renderer/utils/passwordSaved'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: RemoteMachinesSection } = await import('../../../src/renderer/components/RemoteMachinesSection')

const NOT_SAVED = 'It signs in with a password, which the session helper cannot use from this app now: no password is saved for it on this computer; save one in the config.'
const state = (saved: boolean): RemoteMachinesState => ({
  available: true,
  switchOn: true,
  bundled: { ok: true, version: '0.1.0', files: [{ arch: 'x86_64', size: 3_000_000, sha12: 'abcdef012345' }] },
  machines: [],
  candidates: [
    { configId: 'cfg-key', label: 'Rocky', target: 'dev@rocky.lan:22', addable: true },
    saved
      ? { configId: 'cfg-pass', label: 'Pi', target: 'pi@pi.lan:22', addable: true }
      : { configId: 'cfg-pass', label: 'Pi', target: 'pi@pi.lan:22', addable: false, why: NOT_SAVED },
  ],
})

let container: HTMLDivElement
let root: Root
const store = { saved: false, stores: true }
function install() {
  store.saved = false
  store.stores = true
  const remote = { state: vi.fn(async () => state(store.saved)) }
  const credentials = { save: vi.fn(async () => { if (store.stores) store.saved = true; return store.stores }) }
  ;(window as any).electronAPI = { machines: { remote }, credentials }
  return { remote, credentials }
}
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() })
}
async function mount(active: boolean): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<RemoteMachinesSection active={active} />) })
  await settle()
}
const piOption = () => container.querySelector('option[value="cfg-pass"]') as HTMLOptionElement | null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  delete (window as any).electronAPI
})

describe('the Add list after a password is saved', () => {
  it('the page in front reads its Add list again once the password is stored, and the machine becomes addable there', async () => {
    const { remote, credentials } = install()
    await mount(true)
    expect(piOption()?.disabled).toBe(true)
    expect(piOption()?.textContent).toContain('no password is saved for it on this computer; save one in the config')
    const before = remote.state.mock.calls.length
    await act(async () => { expect(await saveConfigPassword('cfg-pass', 'a saved password 1')).toBe(true) })
    await settle()
    expect(credentials.save).toHaveBeenCalledWith('cfg-pass', 'a saved password 1')
    expect(remote.state.mock.calls.length).toBe(before + 1)
    expect(piOption()?.disabled).toBe(false)
  })

  it('a save that did not store reads nothing again', async () => {
    const { remote } = install()
    await mount(true)
    store.stores = false
    const before = remote.state.mock.calls.length
    await act(async () => { expect(await saveConfigPassword('cfg-pass', 'a saved password 1')).toBe(false) })
    await settle()
    expect(remote.state.mock.calls.length).toBe(before)
    expect(piOption()?.disabled).toBe(true)
  })

  it('a page that is not in front reads nothing then; it reads its list when it is opened', async () => {
    const { remote } = install()
    await mount(false)
    const before = remote.state.mock.calls.length
    await act(async () => { await saveConfigPassword('cfg-pass', 'a saved password 1') })
    await settle()
    expect(remote.state.mock.calls.length).toBe(before)
    await act(async () => { root.render(<RemoteMachinesSection active />) })
    await settle()
    expect(remote.state.mock.calls.length).toBe(before + 1)
    expect(piOption()?.disabled).toBe(false)
  })
})
