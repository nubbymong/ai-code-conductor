/**
 * The config editor checks the host and user name when you save.
 */
import { describe, it, expect, vi } from 'vitest'
import { problems, openDraft, type Draft } from '../../../src/renderer/components/config-editor/draft'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { PROVIDER_IDS } from '../../../src/shared/providers'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
const spawnPty = vi.fn()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(),
  isSessionLiveOrStarting: () => false,
  isSessionWritable: () => false,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => [] }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ remoteLaunchRefusal: () => null }) }))

const { registerPtyHandlers, spawnOptionsSchema } = await import('../../../src/main/ipc/pty-handlers')
composeRendererProviders()
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
const SSH = { host: 'box.lan', port: 22, username: 'builder', remotePath: '~' }

const refusal = async (ssh: Record<string, unknown>): Promise<string> => {
  const err = await Promise.resolve(spawn({}, SID, { cwd: 'C:/w', ssh })).then(() => null, (e: Error) => e)
  expect(err, 'the start was taken').toBeInstanceOf(Error)
  expect(spawnPty).not.toHaveBeenCalled()
  return (err as Error).message
}

describe('the start names the field in one line', () => {
  it('the host', async () => {
    const said = await refusal({ ...SSH, host: '-oSomething=quite-odd' })
    expect(said.split('\n')).toHaveLength(1)
    expect(said).toBe('Invalid parameters: ssh.host: host has invalid characters')
    expect(said).not.toContain('quite-odd')
  })

  it('the user name', async () => {
    const said = await refusal({ ...SSH, username: '-oddname' })
    expect(said).toBe('Invalid parameters: ssh.username: username has invalid characters: it starts with a dash')
    expect(said).not.toContain('oddname')
  })

  it('another field', async () => {
    const said = await refusal({ ...SSH, remoteOs: 'a-made-up-system' })
    expect(said.split('\n')).toHaveLength(1)
    expect(said).toMatch(/^Invalid parameters: ssh\.remoteOs: Invalid option/)
    expect(said).not.toContain('a-made-up-system')
  })

  it('two fields', async () => {
    const said = await refusal({ ...SSH, host: '-x', username: '-y' })
    expect(said.split('\n')).toHaveLength(1)
    expect(said).toContain('ssh.host: ')
    expect(said).toContain('ssh.username: ')
  })

  it('any other error', async () => {
    registerPtyHandlers(() => null as never)
    const noWindow = handlers.get('pty:spawn')!
    registerPtyHandlers(() => ({} as never))
    await expect(Promise.resolve(noWindow({}, SID, { cwd: 'C:/w' }))).rejects.toThrow(/^No window available$/)
  })
})

describe('the config editor and the start: host and user name', () => {
  const draft = (over: Partial<Draft>): Draft => ({
    ...openDraft(undefined, { registry: { models: [], families: [], schemaVersion: 1 } as never, firstChoosable: PROVIDER_IDS[0] }),
    where: 'machine', label: 'Maps', ...over,
  })
  const editorHolds = (d: Draft): boolean =>
    problems(d, { registry: { models: [], families: [], schemaVersion: 1 } as never, isEdit: false, platform: 'win32', systems: [], account: null })
      .some((p) => p.row === 'field-machine')
  const startTakes = (host: string, user: string): boolean =>
    spawnOptionsSchema.safeParse({ ssh: { host, port: 22, username: user || 'root', remotePath: '~' } }).success

  it('agree', () => {
    for (const host of ['box', 'box.lan', '[::1]', '10.0.0.5', '-box', 'a box', 'box\tx']) {
      expect(editorHolds(draft({ host, user: 'builder' })), JSON.stringify(host)).toBe(!startTakes(host, 'builder'))
    }
    for (const user of ['', 'builder', 'CORP+jdoe', 'sam o', '-x', 'a -b', 'bad\u0007name']) {
      expect(editorHolds(draft({ host: 'box', user })), JSON.stringify(user)).toBe(!startTakes('box', user.trim()))
    }
  })
})
