// @vitest-environment jsdom
/**
 * The Machine field (2.1.3-beta.39, lane CFG39 PR 1): This computer and each
 * added machine as one radio tray, replacing the three connection cards and the
 * free-text host, port, user and machine name. A pick writes the SSH block; a
 * saved config whose target is no added machine opens with its own target drawn
 * as a picked row ("Needs helper") and saves unchanged. The container fields
 * (Runs on, Engine, Name, Mode, Directory, Shell, Needs sudo and the Convert
 * offer) stay inside it with the old dialog's values and rules; a machine's
 * containers are rows under it that fill them.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { REMOTE_STATE_WORDS } from '../../../src/renderer/components/machines/model'
import { OPEN_MACHINES_EVENT } from '../../../src/renderer/components/machines/useMachineFocus'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, makeMachine, BUILD_BOX, type Mounted, type Bridge } from '../../helpers/config-editor'

composeRendererProviders()
let m: Mounted | null = null
let bridge: Bridge
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const remote = (over: Record<string, unknown> = {}) => savedConfig({
  sessionType: 'ssh', workingDirectory: '~', machineName: 'Build box',
  sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', ...over },
} as never)

beforeEach(() => { bridge = stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('MACHINE: the tray', () => {
  it('draws This computer and each added machine, one picked', async () => {
    const n = await mount({ machines: [buildBox(), makeMachine({ did: 'dev-lab', target: 'ops@lab:2200', label: 'Lab' })] })
    expect(n.ux('machine-this')!.getAttribute('aria-checked')).toBe('true')
    expect(n.ux(`machine-${BUILD_BOX.did}`)).not.toBeNull()
    expect(n.ux('machine-dev-lab')).not.toBeNull()
  })

  it('shows a machine\'s host line, its state in the Machines page\'s words and an SSH chip while it keeps sessions', async () => {
    const n = await mount({ machines: [buildBox(), makeMachine({ did: 'dev-down', target: 'ops@lab:2200', label: 'Lab', reachable: false, persistentNote: 'Not kept' })] })
    const row = n.ux(`machine-${BUILD_BOX.did}`)!
    expect(row.textContent).toContain('builder@build-box')
    expect(row.textContent).toContain('22')
    expect(row.textContent).toContain(REMOTE_STATE_WORDS.reachable)
    expect(row.querySelector('[data-ux-id="machine-conn"]')!.getAttribute('data-conn')).toBe('pssh')
    const down = n.ux('machine-dev-down')!
    expect(down.textContent).toContain(REMOTE_STATE_WORDS.down)
    // A machine that does not keep sessions has the plain SSH chip.
    expect(down.querySelector('[data-ux-id="machine-conn"]')!.getAttribute('data-conn')).toBe('ssh')
  })

  it('a pick of a machine saves the address and, for a new config, the machine\'s own name', async () => {
    const n = await mount({ machines: [buildBox()] })
    n.type('field-name', 'Ops')
    n.press(`machine-${BUILD_BOX.did}`)
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.sessionType).toBe('ssh')
    expect(config.sshConfig).toMatchObject({ host: 'build-box', port: 22, username: 'builder', remotePath: '~' })
    expect(config.machineName).toBe('Build box')
  })

  it('a machine whose user holds a space (a Windows account such as "aicc sp") is a row, and a pick saves that user as it is', async () => {
    const n = await mount({ machines: [makeMachine({ did: 'win-sp', target: 'aicc sp@127.0.0.1:22', label: 'Win box' })] })
    const row = n.ux('machine-win-sp')
    expect(row, 'a user with a space was dropped from the tray').not.toBeNull()
    expect(row!.textContent).toContain('aicc sp@127.0.0.1')
    n.type('field-name', 'Ops')
    n.press('machine-win-sp')
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.sshConfig).toMatchObject({ host: '127.0.0.1', port: 22, username: 'aicc sp' })
  })

  it('a record ssh could read as an option, or holding a control character or a space in its host, is still no row', async () => {
    const n = await mount({ machines: [
      makeMachine({ did: 'bad-host-dash', target: 'ops@-oProxyCommand=x:22', label: 'A' }),
      makeMachine({ did: 'bad-user-dash', target: '-oX@lab:22', label: 'B' }),
      makeMachine({ did: 'bad-host-space', target: 'ops@lab host:22', label: 'C' }),
      makeMachine({ did: 'bad-control', target: 'ops@lab\u0007:22', label: 'D' }),
    ] })
    for (const did of ['bad-host-dash', 'bad-user-dash', 'bad-host-space', 'bad-control']) expect(n.ux(`machine-${did}`), did).toBeNull()
  })

  it('an edit keeps the machine name it was stored with, and a move to This computer drops the SSH block', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote() })
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].machineName).toBe('Build box')
    n.unmount()
    const b = await mount({ machines: [buildBox()], initial: remote() })
    b.press('machine-this')
    b.type('field-folder', 'C:\\work\\maps')
    await b.save()
    const [config] = b.onConfirm.mock.calls[0]
    expect(config.sessionType).toBe('local')
    expect(config.sshConfig).toBeUndefined()
    expect(config.machineName).toBeUndefined()
  })

  it('a saved config on a machine that is not added opens with its own target picked, as Needs helper, and saves unchanged', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ host: 'old-host', username: 'root' }) })
    const own = n.ux('machine-own')!
    expect(own.getAttribute('aria-checked')).toBe('true')
    expect(own.textContent).toContain('root@old-host')
    expect(own.textContent).toContain('Needs helper')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig).toMatchObject({ host: 'old-host', username: 'root', port: 22 })
  })
})

describe('MACHINE: Add machine', () => {
  it('with nothing changed, closes the editor and opens the Machines page', async () => {
    const opened = vi.fn()
    window.addEventListener(OPEN_MACHINES_EVENT, opened)
    const n = await mount({ initial: savedConfig() })
    n.press('btn-add-machine')
    expect(n.onCancel).toHaveBeenCalledOnce()
    expect(opened).toHaveBeenCalledOnce()
    window.removeEventListener(OPEN_MACHINES_EVENT, opened)
  })

  it('with a change made, is held and says Save first on its hover', async () => {
    const n = await mount({ initial: savedConfig() })
    n.type('field-name', 'Renamed')
    const b = n.ux('btn-add-machine') as HTMLButtonElement
    expect(b.disabled).toBe(true)
    expect(b.title).toBe('Save first')
  })
})

describe('MACHINE: containers', () => {
  const withContainers = () => buildBox({ containers: [{ name: 'claude-dev', engine: 'podman', sudo: true, mode: 'start', shell: 'sh' } as never] })

  it('draws a machine\'s containers as rows under it; a pick of one fills Runs on, Name, Engine, Mode, Sudo and Shell', async () => {
    const n = await mount({ machines: [withContainers()], initial: remote() })
    const row = n.ux(`machine-container-${BUILD_BOX.did}-claude-dev`)!
    expect(row).not.toBeNull()
    act(() => { (row as HTMLElement).click() })
    expect((n.ux('container-name')!.querySelector('input') as HTMLInputElement).value).toBe('claude-dev')
    expect((n.ux('container-engine')!.querySelector('select') as HTMLSelectElement).value).toBe('podman')
    expect((n.ux('container-mode')!.querySelector('select') as HTMLSelectElement).value).toBe('start')
    expect((n.ux('container-sudo')!.querySelector('input') as HTMLInputElement).checked).toBe(true)
  })

  it('has no container rows on This computer: containers are over SSH only', async () => {
    const n = await mount({ machines: [withContainers()] })
    expect(n.ux('container-runs')).toBeNull()
    expect(n.ux('container-name')).toBeNull()
  })

  it('Runs on: Container opens its fields, Host closes them; the container saves as the runtime, bash being the default shell', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote() })
    expect(n.ux('container-name')).toBeNull()
    n.press('container-runs-container')
    n.type('container-name', 'review')
    await n.save()
    const runtime = n.onConfirm.mock.calls[0][0].sshConfig.runtime
    expect(runtime).toMatchObject({ type: 'container', engine: 'docker', container: 'review', mode: 'exec' })
    expect(runtime.shell).toBeUndefined()
  })

  it('a container name that cannot be one holds Save under the name, and so does none', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ runtime: { type: 'container', engine: 'docker', container: 'ok', mode: 'exec' } }) })
    n.type('container-name', '')
    expect(n.state('container-name')).toBe('Name needed')
    n.type('container-name', 'bad name!')
    expect(n.state('container-name')).toBe('Name refused')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('offers Convert for an "after connecting" line that is a docker exec, and Convert fills the runtime and clears the line', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo docker exec -it -w /work review sh' }) })
    n.press('container-convert')
    expect((n.ux('container-name')!.querySelector('input') as HTMLInputElement).value).toBe('review')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.postCommand).toBeUndefined()
    expect(ssh.runtime).toMatchObject({ type: 'container', container: 'review', sudo: true, containerDir: '/work', shell: 'sh' })
  })
})

describe('MACHINE: the folder on a machine', () => {
  it('holds Save, under the folder, for a folder the machine\'s door refuses', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote() })
    n.type('field-folder', '/tmp/a;b')
    expect(n.state('field-folder')).toBe('Folder refused')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('a machine that is not added takes no drive path: it says so under the folder', async () => {
    const n = await mount({ machines: [], initial: remote() })
    n.type('field-folder', 'D:\\work')
    expect(n.state('field-folder')).toBe('Folder refused')
  })
})
