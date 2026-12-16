// @vitest-environment jsdom
/**
 * The container rows of the config editor (2.1.3-beta.39, lane CFG39 PR 2).
 *
 * A container is chosen in the Machine tray only: each container a machine
 * keeps is an indented "machine > container" row under it, and a pick writes
 * what the machine record's model says a config holds for one, the container's
 * name (`sshConfig.containerRef`) and nothing else. Its engine, mode, sudo and
 * shell live on the entry under the machine, so the seven rows the editor drew
 * for them (Runs on, Engine, Name, Mode, Directory, Shell, Needs sudo) are
 * gone, and so is the editor's second write of those settings to the entry and
 * to the config's own runtime.
 *
 * A config saved before the move opens with its container shown and saves
 * unchanged: its stored Runtime is carried as it was until the user picks
 * another row. Nothing here reaches a machine.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { REMOTE_ROUTE_REASONS } from '../../../src/shared/remote-machines'
import { sentenceProblems } from '../../helpers/no-sentence'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, makeMachine, BUILD_BOX, type Mounted, type Bridge } from '../../helpers/config-editor'
import { placeTable, ROWS, FIELDS, rowsFor } from '../../../src/renderer/components/config-editor/places'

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
const SEVEN = ['container-runs', 'container-engine', 'container-name', 'container-mode', 'container-directory', 'container-shell', 'container-sudo']

beforeEach(() => { bridge = stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('CONTAINERS: the tray draws each container under its machine', () => {
  it('an entry is an indented row "machine > container" with its engine stamp, under its machine, in the order the machine keeps them', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote() })
    const rows = [...n.el.querySelectorAll('[aria-label="Machine"] [role="radio"]')].map((r) => r.getAttribute('data-ux-id'))
    expect(rows).toEqual(['machine-this', `machine-${BUILD_BOX.did}`, rowId('maps-dev'), rowId('claude-dev')])
    const row = n.ux(rowId('claude-dev'))!
    expect(row.className).toContain('nd-row--sub')
    expect(row.querySelector('.ce-parent')!.textContent).toBe('Build box \u203a')
    expect(row.querySelector('[data-ux-id="container-kind"]')!.textContent).toBe('Podman')
    expect(n.ux(rowId('maps-dev'))!.querySelector('[data-ux-id="container-kind"]')!.textContent).toBe('Docker')
  })

  it('is drawn on every harness tab, Terminal included', async () => {
    for (const key of [...PROVIDER_IDS, 'terminal'] as const) {
      const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({}, { provider: key === 'terminal' ? undefined : key, shellOnly: key === 'terminal' }) })
      expect(n.ux(rowId('maps-dev')), key).not.toBeNull()
      n.unmount(); m = null
    }
  })

  it('draws no run state while none is known: the machine record keeps none, and the editor never guesses one (the approved mockup draws Running)', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote() })
    const row = n.ux(rowId('maps-dev'))!
    expect(row.textContent).not.toMatch(/running|stopped/i)
    expect(row.querySelector('[data-ux-id="machine-state"]')).toBeNull()
  })
})

describe('CONTAINERS: the seven rows are gone, so a container is chosen in the tray only', () => {
  it('draws none of Runs on, Engine, Name, Mode, Directory, Shell and Needs sudo, on any harness, with every group open', async () => {
    for (const key of [...PROVIDER_IDS, 'terminal'] as const) {
      for (const initial of [remote({}, { provider: key === 'terminal' ? undefined : key, shellOnly: key === 'terminal' }), remote({ containerRef: 'maps-dev' }, { provider: key === 'terminal' ? undefined : key, shellOnly: key === 'terminal' }), remote({ runtime: STORED }, { provider: key === 'terminal' ? undefined : key, shellOnly: key === 'terminal' })]) {
        const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial })
        for (const id of SEVEN) expect(n.ux(id), `${key} ${id}`).toBeNull()
        for (const id of ['runtime-engine', 'runtime-container-name', 'runtime-mode', 'runtime-directory', 'runtime-shell', 'runtime-sudo']) expect(n.ux(id), `${key} ${id}`).toBeNull()
        for (const id of n.uxIds()) expect(id, key).not.toMatch(/^container-(runs|engine|name|mode|directory|shell|sudo)/)
        n.unmount(); m = null
      }
    }
  })

  it('the table says the same: none of the seven is a row; the pick names the container, Folder is its folder, and the rest are its entry\'s, set by no row here', () => {
    for (const id of SEVEN) expect(Object.keys(ROWS), id).not.toContain(id)
    for (const name of ['Runtime', 'Container name']) expect(FIELDS.find((f) => f.name === name)?.row, name).toBe('field-machine')
    expect(FIELDS.find((f) => f.name === 'Container directory')?.row).toBe('field-folder')
    for (const name of ['Engine', 'Container mode', 'Container shell', 'Container needs sudo']) {
      const f = FIELDS.find((x) => x.name === name)!
      expect(f.row, name).toBeNull()
      expect('entry' in f && f.entry, name).toBe(true)
    }
    for (const h of [...PROVIDER_IDS, 'terminal'] as const) for (const w of ['local', 'machine'] as const) for (const id of SEVEN) expect(rowsFor(h, w).has(id), `${h} ${w} ${id}`).toBe(false)
  })

  it('a container is named by the tray row: containerRef is set there; the Runtime\'s folder is Folder\'s, and its other leaves are carried, not set by any row', () => {
    const table = placeTable()
    expect(table.get('sshConfig.containerRef')).toEqual({ row: 'field-machine' })
    expect(table.get('sshConfig.runtime.containerDir')).toEqual({ row: 'field-folder' })
    for (const leaf of ['type', 'engine', 'container', 'mode', 'sudo', 'shell']) {
      const place = table.get(`sshConfig.runtime.${leaf}`)
      expect(place && 'carried' in place, leaf).toBe(true)
    }
  })
})

describe('CONTAINERS: a pick writes the container\'s name and nothing else', () => {
  it('a pick of a container row saves containerRef under the machine\'s address, with no Runtime and no container field of its own', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)] })
    n.type('field-name', 'In a box')
    n.press(rowId('claude-dev'))
    expect(n.ux(rowId('claude-dev'))!.getAttribute('aria-checked')).toBe('true')
    expect(n.ux(`machine-${BUILD_BOX.did}`)!.getAttribute('aria-checked')).toBe('false')
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.sessionType).toBe('ssh')
    expect(config.machineName).toBe('Build box')
    expect(config.sshConfig).toMatchObject({ host: 'build-box', port: 22, username: 'builder', containerRef: 'claude-dev' })
    expect(config.sshConfig.runtime).toBeUndefined()
    for (const k of ['engine', 'mode', 'shell', 'containerDir', 'dockerContainer']) expect(config.sshConfig, k).not.toHaveProperty(k)
    expect(JSON.stringify(config.sshConfig)).not.toContain('podman')
  })

  it('a pick of the machine\'s own row after a container row takes the container away', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ containerRef: 'maps-dev' }) })
    expect(n.ux(rowId('maps-dev'))!.getAttribute('aria-checked')).toBe('true')
    n.press(`machine-${BUILD_BOX.did}`)
    expect(n.ux(`machine-${BUILD_BOX.did}`)!.getAttribute('aria-checked')).toBe('true')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.containerRef).toBeUndefined()
    expect(ssh.runtime).toBeUndefined()
  })

  it('a pick of another machine, or of This computer, does not carry the container along', async () => {
    const lab = makeMachine({ did: 'dev-lab', target: 'ops@lab:2200', label: 'Lab', name: 'Lab' } as never)
    const n = await mount({ machines: [withBoxes(MAPS), lab], initial: remote({ containerRef: 'maps-dev' }) })
    n.press('machine-dev-lab')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig).toMatchObject({ host: 'lab', port: 2200, username: 'ops' })
    expect(n.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBeUndefined()
    n.unmount()
    const back = await mount({ machines: [withBoxes(MAPS), lab], initial: remote({ containerRef: 'maps-dev' }) })
    back.press('machine-this')
    back.type('field-folder', 'C:\\work\\maps')
    back.press(`machine-${BUILD_BOX.did}`)
    await back.save()
    expect(back.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBeUndefined()
  })

  it('a pick of a container on another machine moves the address to that machine and names the container', async () => {
    const lab = makeMachine({ did: 'dev-lab', target: 'ops@lab:2200', label: 'Lab', name: 'Lab', containers: [{ name: 'lab-box', engine: 'docker', sudo: false, mode: 'join', shell: 'bash' }] } as never)
    const n = await mount({ machines: [withBoxes(MAPS), lab], initial: remote() })
    n.press('machine-container-dev-lab-lab-box')
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.sshConfig).toMatchObject({ host: 'lab', port: 2200, username: 'ops', containerRef: 'lab-box' })
    expect(config.machineName).toBe('Lab')
  })

  it('the editor writes no entry to a machine: a save never calls the container save door', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ runtime: { type: 'container', engine: 'docker', container: 'fresh', mode: 'start', sudo: true } }) })
    n.press(rowId('maps-dev'))
    await n.save()
    expect(bridge.saveContainer).not.toHaveBeenCalled()
    expect(n.ux('state-container-save')).toBeNull()
    // Nor does an unchanged save of a Runtime whose container the machine keeps no entry for make one.
    n.unmount()
    const kept = await mount({ machines: [withBoxes(MAPS)], initial: remote({ runtime: { type: 'container', engine: 'docker', container: 'fresh', mode: 'start', sudo: true } }) })
    await kept.save()
    expect(kept.onConfirm).toHaveBeenCalledOnce()
    expect(bridge.saveContainer).not.toHaveBeenCalled()
  })

  it('a config that names a container saves its folder as the folder inside the container, and nothing of the machine\'s home', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)] })
    n.type('field-name', 'In a box')
    n.press(rowId('maps-dev'))
    n.type('field-folder', '/work/maps')
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.sshConfig.remotePath).toBe('/work/maps')
    expect(config.workingDirectory).toBe('/work/maps')
  })
})

describe('CONTAINERS: a config that names its container opens with it picked and saves unchanged', () => {
  it('a containerRef config opens on its container row and saves the same containerRef, folder and flags', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ containerRef: 'claude-dev', remotePath: '/srv/app', hasSudoPassword: true }) })
    expect(n.ux(rowId('claude-dev'))!.getAttribute('aria-checked')).toBe('true')
    expect(n.ux(`machine-${BUILD_BOX.did}`)!.getAttribute('aria-checked')).toBe('false')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh).toMatchObject({ containerRef: 'claude-dev', remotePath: '/srv/app', hasSudoPassword: true })
    expect(ssh.runtime).toBeUndefined()
  })

  it('a containerRef config whose machine keeps no entry for it says Not found on its own row, still picked, and saves unchanged', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ containerRef: 'gone-box' }) })
    const row = n.ux('machine-own-container')!
    expect(row.getAttribute('aria-checked')).toBe('true')
    expect(row.className).toContain('nd-row--sub')
    expect(row.textContent).toContain('gone-box')
    expect(row.textContent).toContain('Not found')
    expect(n.ux(`machine-${BUILD_BOX.did}`)!.getAttribute('aria-checked')).toBe('false')
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBe('gone-box')
  })

  it('while the machines load the same row says Checking, never Not found', async () => {
    ;(window as unknown as { electronAPI: { machines: { remote: { accounts: unknown } } } }).electronAPI.machines.remote.accounts = vi.fn(() => new Promise(() => undefined))
    const n = await mount({ machines: [], loaded: false, initial: remote({ containerRef: 'gone-box' }) })
    const row = n.ux('machine-own-container')!
    expect(row.textContent).toContain('Checking')
    expect(row.textContent).not.toContain('Not found')
  })

  it('a Runtime saved before the move, whose container has an entry, opens on that entry\'s row and saves exactly the Runtime it had', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ runtime: STORED, hasSudoPassword: true }) })
    expect(n.ux(rowId('claude-dev'))!.getAttribute('aria-checked')).toBe('true')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.runtime).toEqual(STORED)
    expect(ssh.containerRef).toBeUndefined()
    expect(bridge.saveContainer).not.toHaveBeenCalled()
  })

  it('a pick of the row it already shows changes nothing: the stored Runtime stays', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ runtime: STORED }) })
    n.press(rowId('claude-dev'))
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual(STORED)
    expect(n.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBeUndefined()
  })

  it('a Runtime whose container the machine keeps no entry for opens on a row of its own with its engine\'s stamp, no state, and saves unchanged', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ runtime: STORED }) })
    const row = n.ux('machine-own-container')!
    expect(row.getAttribute('aria-checked')).toBe('true')
    expect(row.textContent).toContain('claude-dev')
    expect(row.querySelector('[data-ux-id="container-kind"]')!.textContent).toBe('Podman')
    expect(row.textContent).not.toContain('Not found')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual(STORED)
  })

  it('a stored Runtime goes only when another row is picked: a container row swaps it for the name, the machine\'s row drops it', async () => {
    const n = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ runtime: STORED }) })
    n.press(rowId('maps-dev'))
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.containerRef).toBe('maps-dev')
    expect(ssh.runtime).toBeUndefined()
    n.unmount()
    const host = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ runtime: STORED }) })
    host.press(`machine-${BUILD_BOX.did}`)
    await host.save()
    expect(host.onConfirm.mock.calls[0][0].sshConfig.runtime).toBeUndefined()
    expect(host.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBeUndefined()
  })

  it('what a Runtime held and the editor never set (its folder in the container) is not lost on an unchanged save, whatever the entry says', async () => {
    const n = await mount({ machines: [withBoxes({ ...CLAUDE, engine: 'docker', mode: 'join', sudo: false, shell: 'bash' })], initial: remote({ runtime: STORED }) })
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.runtime).toEqual(STORED)
  })
})

describe('CONTAINERS: the folder', () => {
  it('a container\'s folder follows the Linux rule even on a Windows machine, where the machine\'s own folder takes a drive', async () => {
    const win = makeMachine({ did: BUILD_BOX.did, target: 'builder@build-box:22', label: 'Build box', name: 'Build box', kind: 'windows', shell: 'cmd.exe', containers: [MAPS] } as never)
    const n = await mount({ machines: [win], initial: remote() })
    n.type('field-folder', 'D:\\work')
    expect(n.state('field-folder')).toBeNull()
    n.press(rowId('maps-dev'))
    expect(n.state('field-folder')).toBe('Folder refused')
    n.type('field-folder', '/work/maps')
    expect(n.state('field-folder')).toBeNull()
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
  })
})

describe('CONTAINERS: a command of its own beside a container', () => {
  const machineFirstBuilt = !('containerPostCommand' in REMOTE_ROUTE_REASONS)

  it.skipIf(machineFirstBuilt)('a container picked by name with an After connecting command holds Save, says why under the command and on Startup, and releases it when the command goes', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: 'source env.sh' }) })
    n.press(rowId('maps-dev'))
    expect(n.state('startup-after-connecting')).toBe('Not with a container')
    expect(n.ux('state-startup-after-connecting')!.getAttribute('title')).toMatch(/machine/)
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
    n.type('startup-after-connecting', '')
    expect(n.state('startup-after-connecting')).toBeNull()
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.containerRef).toBe('maps-dev')
  })

  it.skipIf(machineFirstBuilt)('a stored Runtime with a command keeps working as it was: it saves unchanged, held by nothing', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: remote({ runtime: STORED, postCommand: 'source env.sh' }) })
    expect(n.state('startup-after-connecting')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig).toMatchObject({ runtime: STORED, postCommand: 'source env.sh' })
  })

  it.skipIf(machineFirstBuilt)('a config saved with both holds nothing back until one of them is changed', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ containerRef: 'maps-dev', postCommand: 'source env.sh' }) })
    expect(n.state('startup-after-connecting')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig).toMatchObject({ containerRef: 'maps-dev', postCommand: 'source env.sh' })
    n.type('startup-after-connecting', 'source other.sh')
    expect(n.state('startup-after-connecting')).toBe('Not with a container')
  })

  it.skipIf(!machineFirstBuilt)('once the command runs on the machine first, a container picked by name takes a command with no hold', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: 'source env.sh' }) })
    n.press(rowId('maps-dev'))
    expect(n.state('startup-after-connecting')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig).toMatchObject({ containerRef: 'maps-dev', postCommand: 'source env.sh' })
  })
})

describe('CONTAINERS: Convert', () => {
  const line = 'sudo docker exec -it -w /work maps-dev sh'

  it('a docker exec line for a container the machine keeps is offered as Convert, and Convert names the container, takes its folder from -w and clears the line', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: line, remotePath: '~/app' }) })
    expect(n.ux('container-convert')).not.toBeNull()
    n.press('container-convert')
    expect(n.ux(rowId('maps-dev'))!.getAttribute('aria-checked')).toBe('true')
    expect(n.ux('container-convert')).toBeNull()
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.postCommand).toBeUndefined()
    expect(ssh.containerRef).toBe('maps-dev')
    expect(ssh.remotePath).toBe('/work')
    expect(ssh.runtime).toBeUndefined()
    expect(bridge.saveContainer).not.toHaveBeenCalled()
  })

  it('a line with no -w starts in the container\'s home: Convert does not carry the machine\'s folder in', async () => {
    const n = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: 'docker exec -it maps-dev bash', remotePath: '~/app' }) })
    n.press('container-convert')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.remotePath).toBe('~')
  })

  it('is not offered for a container the machine keeps no entry for: the line stays as it is and saves unchanged', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: remote({ postCommand: line }) })
    expect(n.ux('container-convert')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.postCommand).toBe(line)
  })

  it('is not offered for a command that is not a docker exec line, or on a config that already names its container', async () => {
    const plain = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: 'source env.sh' }) })
    expect(plain.ux('container-convert')).toBeNull()
    plain.unmount()
    const named = await mount({ machines: [withBoxes(MAPS)], initial: remote({ postCommand: line, containerRef: 'maps-dev' }) })
    expect(named.ux('container-convert')).toBeNull()
  })
})

describe('CONTAINERS: sudo stays the config\'s own password, wanted by the entry', () => {
  it('the Sudo password row is drawn while the picked container\'s entry needs sudo, and not while it does not', async () => {
    const needs = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ containerRef: 'claude-dev' }) })
    expect(needs.ux('secret-sudo')).not.toBeNull()
    needs.unmount()
    const plain = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ containerRef: 'maps-dev' }) })
    expect(plain.ux('secret-sudo')).toBeNull()
    plain.press(rowId('claude-dev'))
    expect(plain.ux('secret-sudo')).not.toBeNull()
    plain.press(`machine-${BUILD_BOX.did}`)
    expect(plain.ux('secret-sudo')).toBeNull()
  })

  it('a typed sudo password for a container that needs one is handed over and flagged; the container\'s own sudo is not read from the config', async () => {
    const n = await mount({ machines: [withBoxes(CLAUDE)], initial: remote({ containerRef: 'claude-dev' }) })
    n.press('secret-sudo-add'); n.type('secret-sudo-input', 'rootpw')
    await n.save()
    expect(n.onConfirm.mock.calls[0][2]).toBe('rootpw')
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
  })

  it('a stored sudo password is dropped with the container that wanted it, and kept while it is wanted', async () => {
    const kept = await mount({ machines: [withBoxes(CLAUDE)], initial: remote({ containerRef: 'claude-dev', hasSudoPassword: true }) })
    await kept.save()
    expect(kept.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    kept.unmount()
    const dropped = await mount({ machines: [withBoxes(MAPS, CLAUDE)], initial: remote({ containerRef: 'claude-dev', hasSudoPassword: true }) })
    dropped.press(`machine-${BUILD_BOX.did}`)
    await dropped.save()
    expect(dropped.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('a stored Runtime that needs sudo keeps its row, entry or none', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ runtime: STORED }) })
    expect(n.ux('secret-sudo')).not.toBeNull()
  })
})

describe('CONTAINERS: no sentence', () => {
  const OPEN = (n: Mounted) => { if (n.ux('more')?.getAttribute('aria-expanded') !== 'true') n.press('more'); for (const g of ['permissions', 'secrets', 'startup', 'session', 'organise']) { const d = n.ux(`group-${g}`); if (d) (d as HTMLDetailsElement).open = true } }
  for (const key of [...PROVIDER_IDS, 'terminal'] as const) {
    for (const [what, ssh] of [
      ['a container picked by name', { containerRef: 'claude-dev', hasSudoPassword: true }],
      ['a container not found', { containerRef: 'gone-box' }],
      ['a stored Runtime, with a docker line beside it', { runtime: STORED, postCommand: 'source env.sh' }],
      ['a docker exec line the editor offers to convert', { postCommand: 'docker exec -it -w /work claude-dev sh' }],
    ] as const) {
      it(`${key} with ${what}, every group open`, async () => {
        const n = await mount({
          machines: [withBoxes(MAPS, CLAUDE)],
          initial: remote(ssh, { provider: key === 'terminal' ? undefined : key, shellOnly: key === 'terminal' }),
          liveSessionCount: 1,
        })
        OPEN(n)
        expect(sentenceProblems(n.el, { data: '[data-user-text]' })).toEqual([])
      })
    }
  }
})
