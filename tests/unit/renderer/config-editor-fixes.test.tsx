// @vitest-environment jsdom
/**
 * Four faults the old session dialog carried, fixed with the config editor
 * (2.1.3-beta.39, lane CFG39 PR 1), each pinned by its own cases:
 *
 *  1. a config moved off a Terminal config on This computer kept the flag
 *     that says a secret argument is stored, with nothing stored under it;
 *  2. Duplicate copied the flags that say a password, a sudo password or a
 *     secret argument is stored, with nothing stored under the copy's id;
 *  3. the three callers that create or edit a config wrote each flag with the
 *     config and ignored a failed credential save (tests/unit/renderer/
 *     config-secrets.test.ts);
 *  4. Settings' Default Working Directory was saved and read by nothing: a new
 *     config's Folder starts with it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, BUILD_BOX, type Mounted, type Bridge } from '../../helpers/config-editor'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { PROVIDER_IDS } from '../../../src/shared/providers'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))

composeRendererProviders()
let m: Mounted | null = null
let bridge: Bridge
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const term = (over: Record<string, unknown> = {}) => savedConfig({ shellOnly: true, terminalOptions: { command: 'deploy {secret}', hasSecretArg: true, ...over } } as never)

beforeEach(() => { bridge = stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('FIX: a config moved off a Terminal config on This computer keeps no secret flag', () => {
  it('moved to a machine: the entry is deleted and the flag goes with it', async () => {
    const n = await mount({ machines: [buildBox()], initial: term() })
    n.press(`machine-${BUILD_BOX.did}`)
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_argsecret')
    expect(config.terminalOptions?.hasSecretArg).toBeUndefined()
  })

  it('moved to a harness tab: the entry is deleted and the flag goes with it', async () => {
    const n = await mount({ initial: term() })
    n.press(`tab-${PROVIDER_IDS[0]}`)
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_argsecret')
    expect(config.terminalOptions?.hasSecretArg).toBeUndefined()
  })

  it('what else the Terminal config held (its command) stays as stored', async () => {
    const n = await mount({ machines: [buildBox()], initial: term({ command: 'make' }) })
    n.press(`machine-${BUILD_BOX.did}`)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].terminalOptions).toMatchObject({ command: 'make' })
  })
})

describe('FIX: Duplicate starts with no stored password, sudo password or secret argument', () => {
  const stored = savedConfig({
    sessionType: 'ssh',
    sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', hasPassword: true, hasSudoPassword: true },
    terminalOptions: { command: 'make', hasSecretArg: true },
  } as never) as never
  const copy = () => {
    useConfigStore.setState({ configs: [stored] } as never)
    return useConfigStore.getState().duplicateConfig('cfg-1')!
  }

  it('the copy holds none of the three flags, and its id is its own', () => {
    const c = copy()
    expect(c.id).not.toBe('cfg-1')
    expect(c.sshConfig?.hasPassword).toBeFalsy()
    expect(c.sshConfig?.hasSudoPassword).toBeFalsy()
    expect(c.terminalOptions?.hasSecretArg).toBeFalsy()
  })

  it('the rest of the record is copied as it was, and the original keeps its flags', () => {
    const c = copy()
    expect(c.sshConfig).toMatchObject({ host: BUILD_BOX.host, username: BUILD_BOX.user })
    expect(c.terminalOptions?.command).toBe('make')
    const original = useConfigStore.getState().configs.find((x) => x.id === 'cfg-1')!
    expect(original.sshConfig?.hasPassword).toBe(true)
    expect(original.terminalOptions?.hasSecretArg).toBe(true)
  })
})

describe('FIX: Settings\' Default Working Directory is a new config\'s Folder', () => {
  const folderOf = (n: Mounted) => (n.el.querySelector('#config-editor-folder') as HTMLInputElement).value
  const setDefault = (dir: string) => useSettingsStore.setState((s) => ({ settings: { ...s.settings, defaultWorkingDirectory: dir } }))
  beforeEach(() => setDefault('C:\\work\\default'))
  afterEach(() => setDefault(''))

  it('a new config opens on it, and saves it as typed', async () => {
    const n = await mount()
    expect(folderOf(n)).toBe('C:\\work\\default')
    n.type('field-name', 'Maps')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].workingDirectory).toBe('C:\\work\\default')
  })

  it('a new Terminal config opens on it too', async () => {
    const n = await mount({ initialProvider: 'terminal' })
    n.press('tab-terminal')
    expect(folderOf(n)).toBe('C:\\work\\default')
  })

  it('an edit keeps its own folder, blank or not', async () => {
    const n = await mount({ initial: savedConfig({ workingDirectory: '' }) })
    expect(folderOf(n)).toBe('')
    n.unmount()
    const k = await mount({ initial: savedConfig({ workingDirectory: 'C:\\work\\maps' }) })
    expect(folderOf(k)).toBe('C:\\work\\maps')
  })

  it('with no default set a new config\'s Folder is empty', async () => {
    setDefault('')
    const n = await mount()
    expect(folderOf(n)).toBe('')
  })
})
