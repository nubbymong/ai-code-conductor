// @vitest-environment jsdom
/**
 * A config's secrets after Save (2.1.3-beta.39, lane CFG39 PR 1): the one
 * writer the three callers share (utils/configSecrets): the sidebar's New and
 * Edit, and the guided first config. A value goes after the config, under
 * its own key; a write the keychain refuses or that fails is answered, the
 * flag that says the secret is stored goes back to what the config held
 * before the save (none for a new config), and the tab says Secret not saved
 * once. Ids, hosts and values here are made up.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))

const credSave = vi.fn((_key: string, _value: string): Promise<boolean> => Promise.resolve(true))
const credDelete = vi.fn((_key: string): Promise<boolean> => Promise.resolve(true))
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, credentials: { save: credSave, delete: credDelete } }

const { saveConfigSecrets, tellSecretsNotSaved, tabToTell, secretFlagsOf, secretFlagsKept } = await import('../../../src/renderer/utils/configSecrets')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { SECRET_SAVE_WORDS } = await import('../../../src/renderer/lib/command-secret-save')

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)) }
const config = (over: Record<string, unknown> = {}) => ({
  id: 'cfg-1', label: 'Maps', workingDirectory: '~', color: '', sessionType: 'ssh', provider: 'claude',
  sshConfig: { host: 'build-box', port: 22, username: 'builder', remotePath: '~', hasPassword: true, hasSudoPassword: true },
  terminalOptions: { command: 'make', hasSecretArg: true },
  ...over,
}) as never
const stored = () => useConfigStore.getState().configs.find((c) => c.id === 'cfg-1')!
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  credSave.mockImplementation(() => Promise.resolve(true))
  useConfigStore.setState({ configs: [config()] } as never)
  usePasteHintStore.setState({ hints: {} } as never)
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { warn.mockRestore() })

describe('saveConfigSecrets: each value under its own key', () => {
  it('writes the password, the sudo password and the secret argument under <id>, <id>_sudo and <id>_argsecret, and answers none unsaved', async () => {
    const failed = await saveConfigSecrets('cfg-1', { password: 'pw-1', sudoPassword: 'pw-2', argSecret: 'pw-3' })
    expect(credSave.mock.calls).toEqual([['cfg-1', 'pw-1'], ['cfg-1_sudo', 'pw-2'], ['cfg-1_argsecret', 'pw-3']])
    expect(failed).toEqual([])
    expect(stored().sshConfig?.hasPassword).toBe(true)
  })

  it('writes only what was typed', async () => {
    await saveConfigSecrets('cfg-1', { sudoPassword: 'pw-2' })
    expect(credSave.mock.calls).toEqual([['cfg-1_sudo', 'pw-2']])
  })
})

describe('saveConfigSecrets: a value the keychain did not take', () => {
  it('a refused write is answered by its kind, and its flag goes back to what the config held (a new config: none)', async () => {
    credSave.mockImplementation((key) => Promise.resolve(key !== 'cfg-1'))
    const failed = await saveConfigSecrets('cfg-1', { password: 'pw-1', sudoPassword: 'pw-2' })
    expect(failed).toEqual(['password'])
    expect(stored().sshConfig?.hasPassword).toBe(false)
    expect(stored().sshConfig?.hasSudoPassword).toBe(true)
  })

  it('a write that throws is the same, and throws out of nothing', async () => {
    credSave.mockImplementation((key) => (key.endsWith('_argsecret') ? Promise.reject(new Error('keychain refused')) : Promise.resolve(true)))
    const failed = await saveConfigSecrets('cfg-1', { argSecret: 'pw-3' })
    expect(failed).toEqual(['argSecret'])
    expect(stored().terminalOptions?.hasSecretArg).toBeFalsy()
  })

  it('a value changed on an edit that was stored before keeps its flag: the old entry is still there', async () => {
    credSave.mockImplementation(() => Promise.resolve(false))
    const had = secretFlagsOf(stored())
    expect(had).toEqual({ password: true, sudoPassword: true, argSecret: true })
    await saveConfigSecrets('cfg-1', { password: 'pw-1' }, had)
    expect(stored().sshConfig?.hasPassword).toBe(true)
  })

  it('the warning names the key and never the value', async () => {
    credSave.mockImplementation(() => Promise.resolve(false))
    await saveConfigSecrets('cfg-1', { sudoPassword: 'made-up-value' })
    const lines = warn.mock.calls.map((c) => c.map(String).join(' '))
    expect(lines.some((l) => l.includes('cfg-1_sudo'))).toBe(true)
    expect(lines.join('\n')).not.toContain('made-up-value')
  })
})

describe('a failed write at a changed endpoint leaves nothing stored for the new one (rule 5.7)', () => {
  const moved = (over: Record<string, unknown> = {}) => ({
    label: 'Maps', workingDirectory: '~', color: '', sessionType: 'ssh', provider: 'claude',
    sshConfig: { host: 'other-box', port: 22, username: 'builder', remotePath: '~', hasPassword: true, hasSudoPassword: true },
    ...over,
  }) as never

  it('secretFlagsKept: the stored password and sudo password stay valid only for the same host, port and user', () => {
    expect(secretFlagsKept(stored(), moved())).toMatchObject({ password: false, sudoPassword: false })
    const same = moved({ sshConfig: { host: 'build-box', port: 22, username: 'builder', remotePath: '~', hasPassword: true, hasSudoPassword: true } })
    expect(secretFlagsKept(stored(), same)).toMatchObject({ password: true, sudoPassword: true })
    expect(secretFlagsKept(stored(), moved({ sshConfig: { host: 'build-box', port: 2222, username: 'builder', remotePath: '~' } }))).toMatchObject({ password: false })
    expect(secretFlagsKept(stored(), moved({ sshConfig: { host: 'build-box', port: 22, username: 'other', remotePath: '~' } }))).toMatchObject({ password: false })
  })

  it('secretFlagsKept: the secret argument stays valid only while the config is still a Terminal config here', () => {
    expect(secretFlagsKept(stored(), moved({ terminalOptions: undefined })).argSecret).toBe(false)
    expect(secretFlagsKept(stored(), moved({ terminalOptions: { command: 'make' } })).argSecret).toBe(true)
  })

  it('a new password for a new machine that the keychain refuses: its flag is false and the earlier machine\'s entry is deleted', async () => {
    credSave.mockImplementation(() => Promise.resolve(false))
    const had = secretFlagsKept(stored(), moved())
    const failed = await saveConfigSecrets('cfg-1', { password: 'pw-1' }, had)
    expect(failed).toEqual(['password'])
    expect(stored().sshConfig?.hasPassword).toBe(false)
    expect(credDelete).toHaveBeenCalledWith('cfg-1')
  })

  it('the same for the sudo password: its flag is false and <id>_sudo is deleted', async () => {
    credSave.mockImplementation(() => Promise.resolve(false))
    const had = secretFlagsKept(stored(), moved())
    await saveConfigSecrets('cfg-1', { sudoPassword: 'pw-2' }, had)
    expect(stored().sshConfig?.hasSudoPassword).toBe(false)
    expect(credDelete).toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('on the same machine a refused write keeps the earlier entry and deletes nothing', async () => {
    credSave.mockImplementation(() => Promise.resolve(false))
    const same = moved({ sshConfig: { host: 'build-box', port: 22, username: 'builder', remotePath: '~', hasPassword: true } })
    await saveConfigSecrets('cfg-1', { password: 'pw-1' }, secretFlagsKept(stored(), same))
    expect(stored().sshConfig?.hasPassword).toBe(true)
    expect(credDelete).not.toHaveBeenCalled()
  })
})

describe('tellSecretsNotSaved: the tab says it', () => {
  it('Secret not saved on the tab, once for the save', () => {
    tellSecretsNotSaved('s-1')
    expect(usePasteHintStore.getState().hints['s-1']).toBe(SECRET_SAVE_WORDS.notSaved)
  })

  it('an edit tells the tab in view, else a tab of the config, else any tab; none where no tab is open', () => {
    const tabs = [{ id: 'a', configId: 'other' }, { id: 'b', configId: 'cfg-1' }]
    expect(tabToTell('cfg-1', 'a', tabs)).toBe('a')
    expect(tabToTell('cfg-1', null, tabs)).toBe('b')
    expect(tabToTell('cfg-2', null, tabs)).toBe('a')
    expect(tabToTell('cfg-1', 'gone', tabs)).toBe('b')
    expect(tabToTell('cfg-1', null, [])).toBeNull()
  })

  it('no tab, no toast, no fault', () => {
    expect(() => tellSecretsNotSaved(null)).not.toThrow()
    expect(usePasteHintStore.getState().hints).toEqual({})
  })
})

describe('the three callers write through the one helper', () => {
  const src = (p: string) => readFileSync(p, 'utf8')
  const CALLERS = ['src/renderer/components/Sidebar.tsx', 'src/renderer/components/config-editor/create-config.ts']

  it('the sidebar (New and Edit) and the one way a first config is made import it and keep no credential write of their own', () => {
    for (const p of CALLERS) {
      const s = src(p)
      expect(s, p).toContain("utils/configSecrets'")
      expect(src('src/renderer/App.tsx')).toContain('createAndStartConfig(')
      expect(s, `${p}: a sudo or secret argument written outside the helper`).not.toMatch(/credentials\.save\([^)]*_(sudo|argsecret)/)
      expect(s, `${p}: the password written outside the helper`).not.toContain('saveConfigPassword(')
    }
    expect((src(CALLERS[0]).match(/saveConfigSecrets\(/g) ?? []).length).toBe(2)
    // The edit asks what this save keeps valid, not what the config held before it.
    expect(src(CALLERS[0])).toContain('secretFlagsKept(editingConfig, data)')
    expect((src(CALLERS[1]).match(/saveConfigSecrets\(/g) ?? []).length).toBe(1)
  })
})
