/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D48): canvas work of a session on another machine carries the session's config, name and
 * account, as a local one's does. pty:spawn stamps the session's work identity for the canvas (canvas-session-link.ts
 * noteSessionSpawnForCanvas: labels for ordering, the resume list and the audit line, never a read) for an SSH start too, and
 * leaves the folder and the conversation out: a path on the machine is no folder of this computer's, and what finds work stranded
 * by a session of the same project (the folder) must not be given one that names another computer.
 *
 * Driven through the real handler on a fake ipcMain; pty-manager is faked, so nothing spawns.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
const spawnPty = vi.fn()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  beginSpawnPreparation: (win: unknown, sid: string) => ({ current: true, spawn: (o: unknown) => spawnPty(win, sid, o), abandon: vi.fn() }),
  isSessionLiveOrStarting: () => false,
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
const stamp = vi.hoisted(() => ({ calls: [] as Array<{ id: string; opts: Record<string, unknown> }> }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: (id: string, opts: Record<string, unknown>) => { stamp.calls.push({ id, opts }) } }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (key: string) => (key === 'configs' ? [{ id: 'cfgssh', sessionType: 'ssh', sshConfig: { host: 'build-box', port: 2222, username: 'dev', remotePath: '~/proj', hasPassword: true } }] : null) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => 'pw' }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    remoteLaunchRefusal: () => null,
    prepareLaunch: async () => ({ ok: false, code: 'unsupported', message: 'no launch is prepared in this test' }),
  }),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const SID = 'c1d2e3f4a5b6c1d2e3f4a5b6'
const SSH = { host: 'build-box', port: 2222, username: 'dev', remotePath: '~/proj' }

beforeEach(() => {
  spawnPty.mockClear()
  stamp.calls.length = 0
})

describe('D48: the canvas work of a session on a machine carries the config, name and account', () => {
  it('an SSH start is stamped with its config\'s name and id, and leaves the folder and the conversation out', async () => {
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgssh', configLabel: 'Build box', profileId: 'profile-ab12cd', ssh: { ...SSH }, resume: { uuid: '7399b534-0d3c-4b55-9f2a-0123456789ab', cwd: '/home/dev/proj' } })
    expect(stamp.calls).toHaveLength(1)
    expect(stamp.calls[0].id).toBe(SID)
    expect(stamp.calls[0].opts).toMatchObject({ configLabel: 'Build box', configId: 'cfgssh', profileId: 'profile-ab12cd' })
    expect(stamp.calls[0].opts).not.toHaveProperty('cwd')
    expect(stamp.calls[0].opts).not.toHaveProperty('resumeUuid')
    expect(Object.values(stamp.calls[0].opts)).not.toContain('C:/w')
    expect(Object.values(stamp.calls[0].opts)).not.toContain('/home/dev/proj')
  })

  it('a start on this computer is stamped as it was: the folder it resumes in and the conversation too', async () => {
    await spawn({}, SID, { cwd: 'C:/w', configLabel: 'Local box', shellOnly: true })
    expect(stamp.calls).toHaveLength(1)
    expect(stamp.calls[0].opts).toMatchObject({ cwd: 'C:/w', configLabel: 'Local box' })
  })
})
