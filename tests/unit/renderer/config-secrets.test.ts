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
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, credentials: { save: credSave, delete: vi.fn(() => Promise.resolve(true)) } }

const { saveConfigSecrets, tellSecretsNotSaved, secretFlagsOf } = await import('../../../src/renderer/utils/configSecrets')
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

describe('tellSecretsNotSaved: the tab says it', () => {
  it('Secret not saved on the tab, once for the save', () => {
    tellSecretsNotSaved('s-1')
    expect(usePasteHintStore.getState().hints['s-1']).toBe(SECRET_SAVE_WORDS.notSaved)
  })

  it('no tab, no toast, no fault', () => {
    expect(() => tellSecretsNotSaved(null)).not.toThrow()
    expect(usePasteHintStore.getState().hints).toEqual({})
  })
})

describe('the three callers write through the one helper', () => {
  const src = (p: string) => readFileSync(p, 'utf8')
  const CALLERS = ['src/renderer/components/Sidebar.tsx', 'src/renderer/App.tsx']

  it('the sidebar (New and Edit) and the guided first config import it and keep no credential write of their own', () => {
    for (const p of CALLERS) {
      const s = src(p)
      expect(s, p).toContain("utils/configSecrets'")
      expect(s, `${p}: a sudo or secret argument written outside the helper`).not.toMatch(/credentials\.save\([^)]*_(sudo|argsecret)/)
      expect(s, `${p}: the password written outside the helper`).not.toContain('saveConfigPassword(')
    }
    expect((src(CALLERS[0]).match(/saveConfigSecrets\(/g) ?? []).length).toBe(2)
    expect((src(CALLERS[1]).match(/saveConfigSecrets\(/g) ?? []).length).toBe(1)
  })
})
