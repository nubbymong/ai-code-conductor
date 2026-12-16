// @vitest-environment jsdom
/**
 * The review round of the container rows (2.1.3-beta.39, lane CFG39 PR 2).
 *
 * Each case here is a defect the independent review found in the container
 * rows, and each is red on the tip before the round's fixes:
 *  - a saved sudo password is not deleted while the editor does not know the
 *    entry of the container the config names;
 *  - the folder of a config that still stores its container as a Runtime is
 *    the folder inside the container (the Runtime's own), shown in Folder;
 *  - a stored container name is read exactly as the route reads it;
 *  - the machine's own row is a real choice beside a picked container row;
 *  - small things a user meets in the tray: the focus after Convert, the
 *    engine stamp of a Runtime with none, the whole name of a long row, the
 *    note that a container needs a sudo password nobody has saved.
 */
import React, { act } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { REMOTE_ROUTE_REASONS } from '../../../src/shared/remote-machines'
import { sentenceProblems } from '../../helpers/no-sentence'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, BUILD_BOX, type Mounted, type Bridge } from '../../helpers/config-editor'

composeRendererProviders()
let m: Mounted | null = null
let bridge: Bridge
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const remote = (over: Record<string, unknown> = {}, top: Record<string, unknown> = {}) => savedConfig({
  sessionType: 'ssh', workingDirectory: '~', machineName: 'Build box',
  sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', ...over },
  ...top,
} as never)

const MAPS = { name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash' }
const CLAUDE = { name: 'claude-dev', engine: 'podman', sudo: true, mode: 'start', shell: 'sh' }
const withBoxes = (...entries: Array<Record<string, unknown>>) => buildBox({ containers: entries as never })
const rowId = (name: string) => `machine-container-${BUILD_BOX.did}-${name}`
const STORED = { type: 'container', engine: 'podman', container: 'claude-dev', mode: 'exec', sudo: true, containerDir: '/work', shell: 'sh' }
const folderOf = (n: Mounted): string => (n.ux('field-folder')!.querySelector('input') as HTMLInputElement).value
const machinesNeverLoad = () => {
  ;(window as unknown as { electronAPI: { machines: { remote: { accounts: unknown } } } }).electronAPI.machines.remote.accounts = vi.fn(() => new Promise(() => undefined))
}
const arrow = (from: HTMLElement, key: 'ArrowUp' | 'ArrowDown') => act(() => { from.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) })

beforeEach(() => { bridge = stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('REVIEW: a saved sudo password stays while the entry of the container the config names is not known', () => {
  const named = { containerRef: 'gone-box', hasSudoPassword: true }

  it('the machine keeps no entry of that name (Not found): the row says Saved and Save keeps the password', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote(named) })
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    expect(bridge.credentialsDelete).not.toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('the config\'s target is no added machine: nothing is lost', async () => {
    const n = await mount({ machines: [], initial: remote(named) })
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    expect(bridge.credentialsDelete).not.toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('while the machines are still being read, a save does not take it away', async () => {
    machinesNeverLoad()
    const n = await mount({ machines: [], loaded: false, initial: remote(named) })
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    expect(bridge.credentialsDelete).not.toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('Remove still drops it, entry or none: what the user removed is gone', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote(named) })
    n.press('secret-sudo-remove')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('a stored Runtime that says sudo is off keeps a saved password on a machine that is not added (its entry is not known), and drops it on a machine that is read', async () => {
    const rt = { ...STORED, sudo: false }
    const away = await mount({ machines: [], initial: remote({ runtime: rt, hasSudoPassword: true }) })
    await away.save()
    expect(away.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    away.unmount()
    const read = await mount({ machines: [buildBox()], initial: remote({ runtime: rt, hasSudoPassword: true }) })
    await read.save()
    expect(read.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
  })

  it('an entry that needs none still drops a saved password (it is kept only while wanted)', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ containerRef: 'maps-dev', hasSudoPassword: true }) })
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
  })
})

describe('REVIEW: the folder of a config that stores its container as a Runtime is the folder inside the container', () => {
  const stored = (over: Record<string, unknown> = {}) => remote({ runtime: { ...STORED, ...over }, remotePath: '~/app' })

  it('Folder shows the Runtime\'s own directory, not the machine path the start ignores', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: stored() })
    expect(folderOf(n)).toBe('/work')
  })

  it('a typed folder is the Runtime\'s directory: the rest of the Runtime and the machine path are as stored', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: stored() })
    n.type('field-folder', '/srv/app')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.runtime).toEqual({ ...STORED, containerDir: '/srv/app' })
    expect(ssh.remotePath).toBe('~/app')
    expect(ssh.containerRef).toBeUndefined()
  })

  it('an emptied folder is the container\'s home: the Runtime then holds no directory', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: stored() })
    n.type('field-folder', '')
    await n.save()
    const { containerDir: _gone, ...rest } = STORED
    expect(n.onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual(rest)
    expect(n.onConfirm.mock.calls[0][0].sshConfig.runtime).not.toHaveProperty('containerDir')
  })

  it('a directory the container cannot take is refused under Folder when it is changed, and a stored one saves as it is', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: stored() })
    n.type('field-folder', '/work dir')
    expect(n.state('field-folder')).toBe('Folder refused')
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
    n.unmount()
    const odd = await mount({ machines: [withBoxes(CLAUDE)], initial: stored({ containerDir: '/work dir' }) })
    expect(odd.state('field-folder')).toBeNull()
    await odd.save()
    expect(odd.onConfirm).toHaveBeenCalledOnce()
    expect(odd.onConfirm.mock.calls[0][0].sshConfig.runtime.containerDir).toBe('/work dir')
  })

  it('the machine\'s own folder rule no longer reads a path the user cannot see or change here', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: remote({ runtime: STORED, remotePath: 'C:\\odd path' }) })
    expect(n.state('field-folder')).toBeNull()
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
  })

  it('a pick of another container carries that folder into Folder, so the named container starts where the Runtime did', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: stored() })
    n.press(rowId('maps-dev'))
    expect(folderOf(n)).toBe('/work')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.containerRef).toBe('maps-dev')
    expect(ssh.remotePath).toBe('/work')
    expect(ssh.runtime).toBeUndefined()
  })

  it('a Runtime with no directory is the container\'s home: a pick names it from `~`', async () => {
    const { containerDir: _gone, ...bare } = STORED
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ runtime: bare, remotePath: '~/app' }) })
    n.press(rowId('maps-dev'))
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.remotePath).toBe('~')
  })

  it('moving to the machine\'s own row shows the machine\'s folder again, and the container\'s is not written there', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: stored() })
    n.press(`machine-${BUILD_BOX.did}`)
    expect(folderOf(n)).toBe('~/app')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.runtime).toBeUndefined()
    expect(ssh.remotePath).toBe('~/app')
  })

  it('Folder says what it is while a container is picked, and the machine\'s again on the machine\'s row', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ containerRef: 'maps-dev' }) })
    expect(n.ux('field-folder')!.getAttribute('title')).toMatch(/inside the container/i)
    n.press(`machine-${BUILD_BOX.did}`)
    expect(n.ux('field-folder')!.getAttribute('title')).not.toMatch(/inside the container/i)
    n.unmount()
    const rt = await mount({ machines: [withBoxes(CLAUDE)], initial: stored() })
    expect(rt.ux('field-folder')!.getAttribute('title')).toMatch(/inside the container/i)
  })
})

describe('REVIEW: a stored container name is read as the route reads it', () => {
  it('a name with a space around it is not the listed container: its own row, Runtime not valid, saved as stored', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ containerRef: ' maps-dev' }) })
    const row = n.ux('machine-own-container')!
    expect(row.getAttribute('aria-checked')).toBe('true')
    expect(row.textContent).toContain('Runtime not valid')
    expect(n.ux(rowId('maps-dev'))!.getAttribute('aria-checked')).toBe('false')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBe(' maps-dev')
  })

  it('a value that is not text is kept as it is stored, not turned into an empty name', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ containerRef: 42 }) })
    expect(n.ux('machine-own-container')!.textContent).toContain('Runtime not valid')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBe(42)
  })

  it('a pick of a real container replaces it', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ containerRef: ' maps-dev' }) })
    n.press(rowId('maps-dev'))
    expect(n.ux('machine-own-container')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBe('maps-dev')
  })
})

describe('REVIEW: the machine\'s own row is a real choice beside a picked container row', () => {
  it('on a machine that is not added, a press of its own row takes the container away and keeps the target', async () => {
    const n = await mount({ machines: [], initial: remote({ containerRef: 'maps-dev' }) })
    expect(n.ux('machine-own-container')!.getAttribute('aria-checked')).toBe('true')
    n.press('machine-own')
    expect(n.ux('machine-own')!.getAttribute('aria-checked')).toBe('true')
    expect(n.ux('machine-own-container')).toBeNull()
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.containerRef).toBeUndefined()
    expect(ssh).toMatchObject({ host: 'build-box', port: 22, username: 'builder' })
  })

  it('Arrow Up from the container row picks the machine\'s own row, and the next Arrow Up This computer', async () => {
    const n = await mount({ machines: [], initial: remote({ containerRef: 'maps-dev' }) })
    arrow(n.ux('machine-own-container')!, 'ArrowUp')
    expect(n.ux('machine-own')!.getAttribute('aria-checked')).toBe('true')
    arrow(n.ux('machine-own')!, 'ArrowUp')
    expect(n.ux('machine-this')!.getAttribute('aria-checked')).toBe('true')
  })
})

describe('REVIEW: the tray after Convert, and the rows of a Runtime and of a long name', () => {
  it('Convert moves focus to the container row it picked, so a keyboard user is not dropped out of the tray', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: 'docker exec -it -w /work maps-dev sh' }) })
    n.press('container-convert')
    expect(document.activeElement).toBe(n.ux(rowId('maps-dev')))
  })

  it('a Runtime that names no engine is Docker, as every reader takes it, and its row says so', async () => {
    const { engine: _none, ...bare } = STORED
    const n = await mount({ machines: [buildBox()], initial: remote({ runtime: bare }) })
    expect(n.ux('machine-own-container')!.querySelector('[data-ux-id="container-kind"]')!.textContent).toBe('Docker')
  })

  it('a container row carries its whole "machine > container" as its hover, and the container\'s own name is its own piece', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote() })
    const row = n.ux(rowId('maps-dev'))!
    expect(row.getAttribute('title')).toBe('Build box \u203a maps-dev')
    expect(row.querySelector('.ce-child')!.textContent).toBe('maps-dev')
    const own = await mount({ machines: [buildBox()], initial: remote({ containerRef: 'gone-box' }) })
    expect(own.ux('machine-own-container')!.getAttribute('title')).toBe('Build box \u203a gone-box')
  })
})

describe('REVIEW: a container that needs a sudo password nobody has saved says so', () => {
  it('on the Sudo row, on the Secrets line and on the shut More line, and it holds nothing back', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)] })
    n.type('field-name', 'In a box')
    n.press(rowId('claude-dev'))
    expect(n.state('secret-sudo')).toBe('No sudo password')
    expect(n.ux('group-secrets-state')!.textContent).toBe('No sudo password')
    expect(n.ux('more-state')!.textContent).toBe('No sudo password')
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
  })

  it('goes once a password is typed, and is not said for a container that needs none', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)] })
    n.press(rowId('claude-dev'))
    expect(n.state('secret-sudo')).toBe('No sudo password')
    n.press('secret-sudo-add')
    n.type('secret-sudo-input', 'rootpw')
    expect(n.state('secret-sudo')).toBeNull()
    expect(n.ux('more-state')).toBeNull()
    n.unmount()
    const plain = await mount({ machines: [withBoxes(MAPS, CLAUDE)] })
    plain.press(rowId('maps-dev'))
    expect(plain.ux('more-state')).toBeNull()
  })

  it('is not said while a password is saved, nor for a container whose entry is not known', async () => {
    const saved = await mount({ machines: [withBoxes(CLAUDE)], initial: remote({ containerRef: 'claude-dev', hasSudoPassword: true }) })
    expect(saved.state('secret-sudo')).toBeNull()
    saved.unmount()
    const unknown = await mount({ machines: [buildBox()], initial: remote({ containerRef: 'gone-box' }) })
    expect(unknown.ux('secret-sudo')).toBeNull()
    expect(unknown.state('secret-sudo')).toBeNull()
  })
})

describe('REVIEW: the words of the command beside a container', () => {
  const machineFirstBuilt = !('containerPostCommand' in REMOTE_ROUTE_REASONS)

  it('the After connecting hover points at a container the machine lists, not at every container', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote() })
    const hover = n.ux('startup-after-connecting')!.getAttribute('title')!
    expect(hover).toMatch(/lists/)
    expect(hover).not.toMatch(/To enter a container, pick it/)
  })

  it.skipIf(machineFirstBuilt)('the held command is named After connecting for a screen reader and points at its state', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: 'source env.sh' }) })
    n.press(rowId('maps-dev'))
    const input = n.ux('post-command')!
    expect(input.getAttribute('aria-label')).toBe('After connecting')
    expect(input.getAttribute('aria-describedby')).toBe('ce-state-startup-after-connecting')
  })

  it.skipIf(machineFirstBuilt)('the hold\'s hover says what to do in plain words', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: 'source env.sh' }) })
    n.press(rowId('maps-dev'))
    const hover = n.ux('state-startup-after-connecting')!.getAttribute('title')!
    expect(hover).not.toMatch(/stores its container/)
    expect(hover).toMatch(/Remove the command/)
  })
})

describe('REVIEW: no sentence on the rows this round adds', () => {
  for (const [what, ssh] of [
    ['a stored name that does not read', { containerRef: ' maps-dev' }],
    ['a Runtime with its own folder', { runtime: STORED, remotePath: '~/app' }],
    ['a container that needs sudo with no password', { containerRef: 'claude-dev' }],
  ] as const) {
    it(`${what}, every group open`, async () => {
      const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote(ssh), liveSessionCount: 1 })
      for (const g of ['permissions', 'secrets', 'startup', 'session', 'organise']) { const d = n.ux(`group-${g}`); if (d) (d as HTMLDetailsElement).open = true }
      expect(sentenceProblems(n.el, { data: '[data-user-text]' })).toEqual([])
    })
  }
})
