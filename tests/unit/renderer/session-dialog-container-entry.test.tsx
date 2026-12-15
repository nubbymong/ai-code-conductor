// @vitest-environment jsdom
/**
 * Containers under machines (2.1.3-beta.39): today's editor, the Runtime
 * section of the New and Edit session dialog, keeps working.
 *
 * Where the config's machine keeps an entry for the container named, the
 * section shows the entry's engine, mode, sudo and shell, and a save writes
 * what changed to the entry (the one save door) AND to the config's own
 * runtime, which the tab still starts from until it runs through the helper:
 * a setting the user changed is never one the dialog keeps and the launch
 * ignores. What the user did not touch stays as the config had it (its name,
 * its folder and what an older build saved there are never lost). Where the
 * machine is added and keeps no entry for the container named, the save makes
 * the entry too (the door makes an absent one). Where the machine is not on
 * the list, the config's runtime is saved as it always was and nothing is sent.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/configStore', () => ({
  useConfigStore: (sel: any) => sel({
    groups: [], addGroup: vi.fn(), sections: [], addSection: vi.fn(),
  }),
}))

const save = vi.fn()
if (typeof window !== 'undefined') {
  ;(window as any).electronAPI = {
    debug: { isEnabled: vi.fn().mockResolvedValue(false) },
    dialog: { openFolder: vi.fn().mockResolvedValue(null) },
    credentials: { save: vi.fn(), delete: vi.fn() },
    machines: { remote: { saveContainer: (...a: unknown[]) => save(...a) } },
  }
  ;(window as any).electronPlatform = 'win32'
}

import SessionDialog from '../../../src/renderer/components/SessionDialog'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { entryChange, entryMake, entryMode, entryOnMachine, formOfEntry, machineAt, mirrorRuntime } from '../../../src/renderer/components/config-editor/container-entry'

const DID = 'a'.repeat(32)
const ENTRY = { name: 'review', engine: 'docker', sudo: true, mode: 'start', shell: 'sh' }
const machine = (over: Record<string, unknown> = {}) => ({
  did: DID, label: 'Review box', name: 'Review box', target: 'root@10.0.0.5:22', checked: true, kind: 'linux', os: 'Linux', arch: 'x86-64',
  reachable: true, helperVersion: '0.1.0', inUse: 0, lastCheck: { at: 1, ok: true }, containers: [ENTRY], ...over,
})
const config = (runtime: Record<string, unknown> = {}) => ({
  id: 'cfgC', provider: 'claude' as const, sessionType: 'ssh' as const, label: 'review box', workingDirectory: '~',
  sshConfig: { host: '10.0.0.5', port: 22, username: 'root', remotePath: '~', runtime: { type: 'container', engine: 'podman', container: 'review', mode: 'exec', ...runtime } },
})

describe('the editor\'s pure parts', () => {
  const machines = [machine(), machine({ did: 'b'.repeat(32), target: 'root@10.0.0.6:22', containers: undefined })] as any[]

  it('finds the entry on the machine the config\'s address names, by the container\'s name', () => {
    expect(entryOnMachine(machines, '10.0.0.5', 22, 'root', 'review')).toEqual({ did: DID, entry: ENTRY })
    expect(entryOnMachine(machines, '10.0.0.5', 22, 'root', ' review ')).toEqual({ did: DID, entry: ENTRY })
  })
  it.each([
    ['another name', ['10.0.0.5', 22, 'root', 'other']],
    ['another user', ['10.0.0.5', 22, 'dev', 'review']],
    ['another port', ['10.0.0.5', 2222, 'root', 'review']],
    ['another host', ['10.0.0.7', 22, 'root', 'review']],
    ['a machine with no entries', ['10.0.0.6', 22, 'root', 'review']],
    ['no name', ['10.0.0.5', 22, 'root', '']],
  ] as Array<[string, [string, number, string, string]]>)('finds none for %s', (_w, a) => {
    expect(entryOnMachine(machines, ...a)).toBeNull()
  })
  it('join is the editor\'s exec, and back', () => {
    expect(entryMode('exec')).toBe('join')
    expect(entryMode('start')).toBe('start')
    expect(formOfEntry({ ...ENTRY, mode: 'join' } as any)).toEqual({ engine: 'docker', mode: 'exec', sudo: true, shell: 'sh' })
    expect(formOfEntry(ENTRY as any)).toEqual({ engine: 'docker', mode: 'start', sudo: true, shell: 'sh' })
  })
  it('a change is the request of exactly six fields, and none where the form is the entry', () => {
    const found = { did: DID, entry: ENTRY as any }
    expect(entryChange(found, { engine: 'docker', mode: 'start', sudo: true, shell: 'sh' })).toBeNull()
    const req = entryChange(found, { engine: 'podman', mode: 'exec', sudo: false, shell: 'bash' })
    expect(req).toEqual({ did: DID, name: 'review', engine: 'podman', mode: 'join', sudo: false, shell: 'bash' })
    expect(Object.keys(req!).sort()).toEqual(['did', 'engine', 'mode', 'name', 'shell', 'sudo'])
  })
})

describe('the editor\'s pure parts, for the config\'s own runtime and an entry the machine lacks', () => {
  const machines = [machine(), machine({ did: 'b'.repeat(32), target: 'root@10.0.0.6:22', containers: undefined })] as any[]
  const found = { did: DID, entry: { name: 'review', engine: 'docker', sudo: false, mode: 'join', shell: 'bash' } as any }

  it('finds the machine at the config\'s address, with or without an entry for the name', () => {
    expect(machineAt(machines, '10.0.0.5', 22, 'root')).toBe(DID)
    expect(machineAt(machines, '10.0.0.6', 22, 'root')).toBe('b'.repeat(32))
    expect(machineAt(machines, '10.0.0.7', 22, 'root')).toBeNull()
    expect(machineAt(machines, '10.0.0.5', 2222, 'root')).toBeNull()
    expect(machineAt(machines, '10.0.0.5', 22, 'dev')).toBeNull()
  })

  it('makes an entry from the form as exactly the six fields of the save request', () => {
    const req = entryMake(DID, 'fresh', { engine: 'podman', mode: 'start', sudo: true, shell: 'sh' })
    expect(req).toEqual({ did: DID, name: 'fresh', engine: 'podman', mode: 'start', sudo: true, shell: 'sh' })
    expect(Object.keys(req).sort()).toEqual(['did', 'engine', 'mode', 'name', 'shell', 'sudo'])
    expect(entryMake(DID, 'fresh', { engine: 'docker', mode: 'exec', sudo: false, shell: 'bash' }).mode).toBe('join')
  })

  it('the config\'s runtime takes what the form changed of the entry\'s four, and keeps the rest as it was', () => {
    const kept = { type: 'container', engine: 'podman', container: 'review', mode: 'exec', sudo: true, containerDir: '/w' } as any
    const shown = { engine: 'docker', mode: 'exec', sudo: false, shell: 'bash' } as const
    expect(mirrorRuntime(kept, found, shown)).toEqual(kept)
    expect(mirrorRuntime(kept, found, { ...shown, engine: 'podman' })).toEqual(kept)
    expect(mirrorRuntime(kept, found, { ...shown, mode: 'start' })).toEqual({ ...kept, mode: 'start' })
    expect(mirrorRuntime({ ...kept, sudo: undefined }, found, { ...shown, sudo: true })).toMatchObject({ sudo: true })
    expect(mirrorRuntime(kept, { did: DID, entry: { ...found.entry, sudo: true } }, { ...shown, sudo: false })).not.toHaveProperty('sudo')
    expect(mirrorRuntime(kept, found, { ...shown, shell: 'sh' })).toMatchObject({ shell: 'sh' })
    expect(mirrorRuntime({ ...kept, shell: 'sh' }, { did: DID, entry: { ...found.entry, shell: 'sh' } }, { ...shown, shell: 'bash' })).not.toHaveProperty('shell')
  })
})

describe('SessionDialog\'s Runtime section with an entry under the machine', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    save.mockReset()
    ;(window as any).electronAPI.credentials.delete.mockClear()
    save.mockResolvedValue({ ok: true, message: 'Saved.' })
    useHostAccountsStore.getState().setMachines({ available: true, machines: [machine()] } as any)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => { act(() => { root.unmount() }); container.remove() })

  const render = (initial: any) => {
    const onConfirm = vi.fn()
    act(() => { root.render(React.createElement(SessionDialog, { initial, onConfirm, onCancel: vi.fn() })) })
    return onConfirm
  }
  const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLInputElement & HTMLSelectElement
  const choose = (el: HTMLSelectElement, value: string) => act(() => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })) })
  const submit = async () => { await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) }
  const type = (el: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })

  it('shows the entry\'s engine, mode, sudo and shell, not the config\'s own copy', () => {
    render(config())
    expect(q('runtime-engine').value).toBe('docker')
    expect(q('runtime-mode').value).toBe('start')
    expect(q('runtime-sudo').checked).toBe(true)
  })

  it('an untouched save sends nothing to the machine and leaves the config\'s runtime as it was', async () => {
    const onConfirm = render(config({ containerDir: '/work/app' }))
    await submit()
    expect(save).not.toHaveBeenCalled()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual({ type: 'container', engine: 'podman', container: 'review', mode: 'exec', containerDir: '/work/app' })
  })

  it('a changed setting is saved to the entry, as exactly the six fields, and to the config\'s own runtime too, which the tab starts from: what was not touched stays as it was', async () => {
    const onConfirm = render(config({ engine: 'docker', mode: 'exec', containerDir: '/w' }))
    choose(q('runtime-engine'), 'podman')
    await submit()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith({ did: DID, name: 'review', engine: 'podman', mode: 'start', sudo: true, shell: 'sh' })
    expect(onConfirm).toHaveBeenCalledTimes(1)
    // the engine moved; the mode (the form showed the entry\'s start, untouched) stays the config\'s exec; sudo and shell were untouched and are not added
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual({ type: 'container', engine: 'podman', container: 'review', mode: 'exec', containerDir: '/w' })
  })

  it('a changed mode reaches the config\'s own runtime', async () => {
    useHostAccountsStore.getState().setMachines({ available: true, machines: [machine({ containers: [{ ...ENTRY, mode: 'join' }] })] } as any)
    const onConfirm = render(config({ engine: 'docker', mode: 'exec' }))
    choose(q('runtime-mode'), 'start')
    await submit()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ mode: 'start' }))
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime.mode).toBe('start')
  })

  it('a sudo turned on reaches the config\'s own runtime, and its saved sudo password is kept', async () => {
    useHostAccountsStore.getState().setMachines({ available: true, machines: [machine({ containers: [{ ...ENTRY, sudo: false }] })] } as any)
    const c = config({ engine: 'docker', mode: 'start' })
    ;(c.sshConfig as any).hasSudoPassword = true
    const onConfirm = render(c)
    act(() => { q('runtime-sudo').click() })
    await submit()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ sudo: true }))
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime.sudo).toBe(true)
    expect(onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
  })

  it('a sudo turned off leaves the config\'s own runtime without sudo', async () => {
    const c = config({ engine: 'docker', mode: 'start', sudo: true })
    ;(c.sshConfig as any).hasSudoPassword = true
    const onConfirm = render(c)
    act(() => { q('runtime-sudo').click() })
    await submit()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ sudo: false }))
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).not.toHaveProperty('sudo')
  })

  it('a shell changed to bash reaches the config\'s own runtime (an sh the config had is dropped)', async () => {
    useHostAccountsStore.getState().setMachines({ available: true, machines: [machine({ containers: [{ ...ENTRY, mode: 'join' }] })] } as any)
    const onConfirm = render(config({ engine: 'docker', mode: 'exec', shell: 'sh' }))
    choose(q('runtime-shell'), 'bash')
    await submit()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ shell: 'bash' }))
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).not.toHaveProperty('shell')
  })

  it('the sudo setting goes to the entry as a yes or no; the sudo password stays the config\'s own', async () => {
    const withPassword = config()
    ;(withPassword.sshConfig as any).hasSudoPassword = true
    const onConfirm = render(withPassword)
    act(() => { q('runtime-sudo').click() })
    await submit()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ sudo: false }))
    expect(JSON.stringify(save.mock.calls)).not.toMatch(/password|secret/i)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('the config\'s saved sudo password is never lost to the entry: the entry says no sudo, the config\'s own runtime says sudo, and an untouched save keeps its password', async () => {
    useHostAccountsStore.getState().setMachines({ available: true, machines: [machine({ containers: [{ ...ENTRY, sudo: false }] })] } as any)
    const keeps = config({ sudo: true })
    ;(keeps.sshConfig as any).hasSudoPassword = true
    const onConfirm = render(keeps)
    await submit()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime.sudo).toBe(true)
    expect((window as any).electronAPI.credentials.delete).not.toHaveBeenCalledWith('cfgC_sudo')
  })

  it('an entry the door refuses: the config is not saved and the refusal is said where the validation is', async () => {
    save.mockResolvedValue({ ok: false, message: 'That machine is not on this computer\'s list.', messageCode: 'machine-not-listed' })
    const onConfirm = render(config())
    choose(q('runtime-engine'), 'podman')
    await submit()
    expect(save).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(q('session-dialog-validation').textContent).toContain('not on this computer')
  })

  it('a container name the machine keeps an entry for fills the four from it', () => {
    render(config({ container: 'other', engine: 'podman', mode: 'exec' }))
    expect(q('runtime-engine').value).toBe('podman')
    type(q('runtime-container-name'), 'review')
    expect(q('runtime-engine').value).toBe('docker')
    expect(q('runtime-mode').value).toBe('start')
  })

  it('a config of another machine with the same container name has no entry: its runtime saves as it always did, and nothing is sent', async () => {
    const other = config({ engine: 'docker', mode: 'start' })
    ;(other.sshConfig as any).host = '10.0.0.9'
    const onConfirm = render(other)
    choose(q('runtime-engine'), 'podman')
    await submit()
    expect(save).not.toHaveBeenCalled()
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toMatchObject({ type: 'container', engine: 'podman', container: 'review', mode: 'start' })
  })

  it('a name the machine, which is added, keeps no entry for: the save makes the entry too (a config made or renamed after the update), and the runtime is saved from the form as it always was', async () => {
    const onConfirm = render(config({ container: 'fresh', engine: 'docker', mode: 'exec' }))
    choose(q('runtime-engine'), 'podman')
    await submit()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith({ did: DID, name: 'fresh', engine: 'podman', mode: 'join', sudo: false, shell: 'bash' })
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toMatchObject({ engine: 'podman', container: 'fresh', mode: 'exec' })
  })

  it('an entry the door refuses to make (a machine that keeps its 100 already): the config still saves, with its runtime from the form as it always was, and nothing is said against it', async () => {
    save.mockResolvedValue({ ok: false, message: 'That container was not saved: its details are not valid.', messageCode: 'refused' })
    const onConfirm = render(config({ container: 'fresh', engine: 'docker', mode: 'exec', containerDir: '/w' }))
    await submit()
    expect(save).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toMatchObject({ type: 'container', engine: 'docker', container: 'fresh', mode: 'exec', containerDir: '/w' })
    expect(container.textContent).not.toContain('not valid')
  })

  it('an entry the door refuses to change still holds the save: a change the entry did not take is not half saved', async () => {
    save.mockResolvedValue({ ok: false, message: 'That container was not saved: its details are not valid.', messageCode: 'refused' })
    const onConfirm = render(config())
    choose(q('runtime-engine'), 'podman')
    await submit()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(q('session-dialog-validation').textContent).toContain('not valid')
  })

  it('a container name over 255 characters holds Save, in the validation line (no entry is asked for)', async () => {
    const onConfirm = render(config({ container: 'a'.repeat(256) }))
    await submit()
    expect(save).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(q('session-dialog-validation').textContent).toMatch(/too long/i)
  })

  it('a config on the host (no container) sends nothing and saves no runtime', async () => {
    const host = config()
    delete (host.sshConfig as any).runtime
    const onConfirm = render(host)
    await submit()
    expect(save).not.toHaveBeenCalled()
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toBeUndefined()
  })

  // A 2.1.2 docker line: its own runtime is what the line says, and Convert must not swap it for the entry's.
  const lineConfig = (postCommand: string) => ({
    id: 'cfgL', provider: 'claude' as const, sessionType: 'ssh' as const, label: 'review box', workingDirectory: '~',
    sshConfig: { host: '10.0.0.5', port: 22, username: 'root', remotePath: '~', postCommand },
  })

  it('Convert keeps the line\'s own runtime where the machine\'s entry differs: no sudo, join and bash stay as the line had them, and nothing is sent to the machine', async () => {
    // the entry (ENTRY) is docker, sudo true, start, sh; the line is docker exec, no sudo, bash
    const onConfirm = render(lineConfig('docker exec -it review bash'))
    act(() => { container.querySelector<HTMLButtonElement>('[data-testid="runtime-convert-offer"] button')!.click() })
    await submit()
    expect(save).not.toHaveBeenCalled()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    const sent = onConfirm.mock.calls[0][0].sshConfig
    expect(sent.runtime).toEqual({ type: 'container', engine: 'docker', container: 'review', mode: 'exec' })
    expect(sent.runtime).not.toHaveProperty('sudo')
    expect(sent.runtime).not.toHaveProperty('shell')
    expect(sent.postCommand).toBeUndefined()
  })

  it('Convert keeps the line\'s sudo, folder and shell where the entry has none of them', async () => {
    useHostAccountsStore.getState().setMachines({ available: true, machines: [machine({ containers: [{ ...ENTRY, sudo: false, mode: 'join', shell: 'bash' }] })] } as any)
    const onConfirm = render(lineConfig('sudo docker exec -it -w /work review sh'))
    act(() => { container.querySelector<HTMLButtonElement>('[data-testid="runtime-convert-offer"] button')!.click() })
    await submit()
    expect(save).not.toHaveBeenCalled()
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual({ type: 'container', engine: 'docker', container: 'review', mode: 'exec', sudo: true, containerDir: '/work', shell: 'sh' })
  })

  it('after Convert, a setting the user changes reaches both the entry and the runtime, and the ones left alone stay as the line had them', async () => {
    const onConfirm = render(lineConfig('docker exec -it review bash'))
    act(() => { container.querySelector<HTMLButtonElement>('[data-testid="runtime-convert-offer"] button')!.click() })
    choose(q('runtime-engine'), 'podman')
    await submit()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith({ did: DID, name: 'review', engine: 'podman', mode: 'start', sudo: true, shell: 'sh' })
    expect(onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual({ type: 'container', engine: 'podman', container: 'review', mode: 'exec' })
  })
})
