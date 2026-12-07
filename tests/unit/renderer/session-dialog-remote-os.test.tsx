// @vitest-environment jsdom
/**
 * 2.1.3-beta.31 (plan steps L10.3 and L10.4, planning #543): the New Session
 * dialog's folder rule reads the machine at the user, host and port typed in
 * the form, from the machines added on the Machines page (their cards'
 * kind), not only the saved config's own Remote OS, which nothing in the app
 * sets. A config for an added Windows machine takes a drive path under a
 * user folder with a space, an accent and an apostrophe (the owner's rule of
 * 6 Dec 2026); the narrow symbol set is still refused in the door's
 * sentence; a drive path for a machine not added yet is held with one
 * sentence that says to add it first (decision D25), and an added Linux or
 * Mac machine keeps the door's colon sentence.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/configStore', () => ({
  useConfigStore: (sel: any) => sel({ groups: [], addGroup: vi.fn(), sections: [], addSection: vi.fn() }),
}))

;(window as any).electronAPI = {
  debug: { isEnabled: vi.fn().mockResolvedValue(false) },
  dialog: { openFolder: vi.fn().mockResolvedValue(null) },
  credentials: { save: vi.fn(), delete: vi.fn() },
}
;(window as any).electronPlatform = 'win32'

import SessionDialog from '../../../src/renderer/components/SessionDialog'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { DRIVE_PATH_NEEDS_MACHINE } from '../../../src/shared/remote-os'
import { remoteFolderRefusal } from '../../../src/shared/remote-names'

const FOLDER = 'C:\\Users\\Zoë O\'Neil\\My Work'
/** A config made in this dialog for a Windows machine: no Remote OS. */
const sshInitial = (over: Record<string, unknown> = {}) => ({
  id: 'c1', label: 'Win work', workingDirectory: '', color: '', sessionType: 'ssh', provider: 'claude',
  sshConfig: { host: 'winbox.lan', port: 22, username: 'zoe', remotePath: FOLDER, ...over },
})
/** A machine's card as the Machines page holds it: only the fields the rule reads. */
const view = (target: string, kind: string) => ({ did: 'd'.repeat(32), target, kind }) as never

function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set
  act(() => {
    setter!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('SessionDialog: the folder rule reads the machine the form names (planning #543)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    useHostAccountsStore.setState({ machines: [view('zoe@winbox.lan:22', 'windows'), view('dev@rocky.lan:22', 'linux')] })
  })
  afterEach(() => { act(() => root.unmount()); container.remove(); useHostAccountsStore.setState({ machines: [] }) })

  const render = (initial: Record<string, unknown>) => {
    act(() => { root.render(React.createElement(SessionDialog, { initial, onConfirm: vi.fn(), onCancel: vi.fn() } as any)) })
  }
  const validation = () => container.querySelector('[data-testid="session-dialog-validation"]')!.textContent
  const saveDisabled = () => (container.querySelector('[data-testid="session-dialog-submit"]') as HTMLButtonElement).disabled
  const field = (placeholder: string) => container.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement

  it('a dialog-made config for an added Windows machine takes a drive path with a space, an accent and an apostrophe', () => {
    render(sshInitial())
    expect(validation()).toBe('')
    expect(saveDisabled()).toBe(false)
    setValue(field('~'), 'C:/Users/Zoë O\'Neil/My Work')
    expect(validation()).toBe('')
  })

  it('it still refuses the narrow symbol set, in the door\'s sentence', () => {
    render(sshInitial({ remotePath: 'C:\\Work&x' }))
    expect(validation()).toBe(remoteFolderRefusal('C:\\Work&x', true))
    expect(validation()).toContain('& (U+0026)')
    expect(saveDisabled()).toBe(true)
  })

  it('the target typed in the form decides, not the one saved: another port is not that machine', () => {
    render(sshInitial())
    const port = container.querySelector('input[type="number"]') as HTMLInputElement
    setValue(port, '2222')
    expect(validation()).toBe(DRIVE_PATH_NEEDS_MACHINE)
    setValue(port, '22')
    expect(validation()).toBe('')
    // A new config: typed host and user reach the added Windows machine.
    act(() => root.unmount()); root = createRoot(container)
    render(sshInitial({ host: 'newbox.lan', username: 'me' }))
    expect(validation()).toBe(DRIVE_PATH_NEEDS_MACHINE)
    setValue(field('192.168.1.100'), 'winbox.lan')
    setValue(field('root'), 'zoe')
    expect(validation()).toBe('')
  })

  it('a drive path for a machine not added yet gets the one sentence to add it first, and Save is held', () => {
    useHostAccountsStore.setState({ machines: [] })
    render(sshInitial())
    expect(validation()).toBe(DRIVE_PATH_NEEDS_MACHINE)
    expect(saveDisabled()).toBe(true)
    // The sentence's own way out: a folder under ~ is taken until the machine is added.
    setValue(field('~'), '~/My Work')
    expect(validation()).toBe('')
  })

  it('the control: an added Linux machine keeps the door\'s colon sentence, not the add-it-first one', () => {
    render(sshInitial({ host: 'rocky.lan', username: 'dev' }))
    expect(validation()).toBe(remoteFolderRefusal(FOLDER, false))
    expect(validation()).toMatch(/cannot hold : \(U\+003A\)/)
  })

  it('a config marked Windows by hand takes a drive path with no machine added, as before', () => {
    useHostAccountsStore.setState({ machines: [] })
    render(sshInitial({ remoteOs: 'windows' }))
    expect(validation()).toBe('')
  })
})
