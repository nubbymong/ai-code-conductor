// @vitest-environment jsdom
/**
 * A command button's secrets after a Save (2.1.3-beta.38): the one writer
 * the command bar and Settings share (lib/command-secret-save). A keychain
 * write that is refused or fails says Secret not saved on the tab's toast,
 * once per save, and its console line names the key only, never the value.
 * Ids and values here are made up.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const credSave = vi.fn((_key: string, _value: string): Promise<boolean> => Promise.resolve(true))
const credDelete = vi.fn((_key: string) => Promise.resolve(true))
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, credentials: { save: credSave, delete: credDelete } }

const { writeButtonSecrets, SECRET_SAVE_WORDS } = await import('../../../src/renderer/lib/command-secret-save')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)) }
const BTN = { id: 'aa11', hasSecretArg: true, secrets: [{ id: 'bb22', name: 'API' }] }
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  credSave.mockImplementation(() => Promise.resolve(true))
  usePasteHintStore.setState({ hints: {} } as never)
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { warn.mockRestore() })

describe('a failed keychain write says Secret not saved on the toast', () => {
  it('the words', () => {
    expect(SECRET_SAVE_WORDS.notSaved).toBe('Secret not saved')
  })

  it('a write the keychain refuses: the toast on the tab, once for the save; the warning names the key, never the value', async () => {
    credSave.mockImplementation(() => Promise.resolve(false))
    writeButtonSecrets(undefined, BTN, { aa11: 'made-up-own', bb22: 'made-up-api' }, { who: 'CommandBar', sessionId: 's-1' })
    await settle()
    expect(usePasteHintStore.getState().hints['s-1']).toBe('Secret not saved')
    const lines = warn.mock.calls.map((c) => c.map(String).join(' '))
    expect(lines.some((l) => l.includes('aa11_cmdsecret'))).toBe(true)
    for (const l of lines) {
      expect(l).not.toContain('made-up-own')
      expect(l).not.toContain('made-up-api')
    }
  })

  it('a write that throws: the same', async () => {
    credSave.mockImplementation(() => Promise.reject(new Error('keychain gone')))
    writeButtonSecrets(undefined, BTN, { bb22: 'made-up-api' }, { who: 'CustomCommands', sessionId: 's-2' })
    await settle()
    expect(usePasteHintStore.getState().hints['s-2']).toBe('Secret not saved')
    for (const l of warn.mock.calls.map((c) => c.map(String).join(' '))) expect(l).not.toContain('made-up-api')
  })

  it('a write that lands says nothing; with no tab to say it on, only the console line', async () => {
    writeButtonSecrets(undefined, BTN, { bb22: 'made-up-api' }, { who: 'CommandBar', sessionId: 's-1' })
    await settle()
    expect(usePasteHintStore.getState().hints['s-1']).toBeUndefined()
    expect(warn).not.toHaveBeenCalled()
    credSave.mockImplementation(() => Promise.resolve(false))
    writeButtonSecrets(undefined, BTN, { bb22: 'made-up-api' }, { who: 'CustomCommands', sessionId: null })
    await settle()
    expect(Object.keys(usePasteHintStore.getState().hints)).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
