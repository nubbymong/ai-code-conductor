/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4, D5, D7):
 * main's side of the status line's one Restart
 * (src/main/ipc/program-update-handlers.ts).
 *
 * - The reading names, by provider, the newest release read (only for a
 *   harness that is on and set up; anything but a plain release is not
 *   kept), the harnesses whose install step builds here for the install
 *   discovery resolved (one it has no updater for is left out, so its
 *   update is never advertised), those whose session ends before it, the
 *   newest tested release, and the kinds of machine its step there always
 *   refuses. It is pushed again when a discovery changes it.
 * - A run names the tab, its harness and, for an SSH tab on the usual path,
 *   its machine; anything else is refused, and one tab runs one step at a
 *   time. A tab on another machine runs the step there; any other runs the
 *   provider's argv here for the install discovery resolved, with main's own
 *   version, and discovery runs again once it passed.
 * - Both answer only the app's own window.
 *
 * Mutants this must catch: a renderer-named version or path reaching the
 * argv; a step here for a remote tab; no discovery after a local step; a
 * reading kept from a harness that is off; a second step for a tab that runs
 * one; an IPC answer to another sender.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...a: any[]) => any>())
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: any) => handlers.set(ch, fn) } }))
const pkgs = vi.hoisted(() => ({ list: [] as any[], remote: {} as Record<string, any> }))
vi.mock('../../../src/main/providers/core', () => ({
  listProviderPackages: () => pkgs.list,
  tryGetProviderPackage: (id: string) => pkgs.list.find((p) => p.id === id) ?? null,
  tryGetProvider: (id: string) => (pkgs.remote[id] ? { remoteLaunch: pkgs.remote[id] } : null),
}))
const remote = vi.hoisted(() => ({ through: false, run: vi.fn() }))
vi.mock('../../../src/main/remote-helper', () => ({
  runsThroughRemoteHelper: () => remote.through,
  updateRemoteProgram: (...a: unknown[]) => remote.run(...a),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn() }))

const { ProgramUpdates, registerProgramUpdateHandlers } = await import('../../../src/main/ipc/program-update-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

const argv = vi.fn((_p: string, installed: { executable?: string }, version: string) => (installed.executable ? [installed.executable.replace(/tool$/, 'npm'), 'install', '-g', `tool@${version}`] : { refused: 'Unknown install' }))
const latest = vi.fn(async () => '1.4.0')
const tool = { id: 'tool', displayName: 'Tool', setup: { supportedVersions: { minimum: '1.0.0', maximumTested: '1.3.0' }, update: { latestRelease: latest, argv, endsFirst: (p: string) => p === 'win32' } } }
const selfUpdating = { id: 'self', displayName: 'Self' }
const service = {
  launchRefusal: vi.fn((_id: string) => null as unknown),
  installedCli: vi.fn(() => ({ executable: '/opt/n/bin/tool' })),
  checkAgain: vi.fn(async () => ({ ok: true, installation: { version: '1.4.0' } })),
}
const SID = 'tab-1'
const runLocal = vi.fn(async () => ({ ok: true as const }))
const make = (platform: NodeJS.Platform = 'linux') => new ProgramUpdates({ getWindow: () => null, getService: () => service as any, platform, runLocal })

beforeEach(() => {
  pkgs.list = [tool, selfUpdating]
  pkgs.remote = { tool: { updateNotOn: ['windows'] } }
  service.installedCli.mockImplementation(() => ({ executable: '/opt/n/bin/tool' }))
  remote.through = false
  remote.run = vi.fn(async () => ({ ok: true, machine: 'Pi' }))
  argv.mockClear(); latest.mockClear(); runLocal.mockClear(); service.checkAgain.mockClear()
  service.launchRefusal.mockImplementation(() => null)
})

describe('the reading', () => {
  it('names the harnesses with a step here and those that end first, and the release read', async () => {
    const u = make('win32')
    expect(u.reading()).toEqual({ latest: {}, localInstall: ['tool'], localEndsFirst: ['tool'], maxTested: { tool: '1.3.0' }, remoteNoInstall: { tool: ['windows'] } })
    expect(await u.readLatest()).toBe(true)
    expect(u.reading().latest).toEqual({ tool: '1.4.0' })
    expect(await u.readLatest()).toBe(false)
    expect(make('linux').reading().localEndsFirst).toEqual([])
  })

  it('leaves out a harness whose install step does not build for the install discovery resolved', async () => {
    // An install it has no updater for (OpenAI's own installer, say): its
    // update would fail on every press, so it is not advertised at all.
    service.installedCli.mockImplementation(() => ({}) as any)
    const u = make()
    await u.readLatest()
    expect(u.reading().localInstall).toEqual([])
    expect(u.reading().latest).toEqual({ tool: '1.4.0' })
  })

  it('reads nothing for a harness that is off or not set up, and keeps no version that is not a plain release', async () => {
    service.launchRefusal.mockImplementation(() => ({ reason: 'off' }))
    const u = make()
    expect(await u.readLatest()).toBe(false)
    expect(latest).not.toHaveBeenCalled()
    service.launchRefusal.mockImplementation(() => null)
    latest.mockResolvedValueOnce('1.4.0; rm -rf ~')
    expect(await u.readLatest()).toBe(false)
    expect(u.reading().latest).toEqual({})
  })
})

describe('a run', () => {
  it('refuses anything but a tab, a known harness and (optionally) a machine id', async () => {
    const u = make()
    for (const bad of [null, 'x', [], { sessionId: '../x', providerId: 'tool' }, { sessionId: SID, providerId: 'nope' }, { sessionId: SID, providerId: 'tool', did: 'not-a-did' }]) {
      expect(await u.run(bad), JSON.stringify(bad)).toEqual({ ok: false, reason: 'Not allowed', line: 'Not allowed' })
    }
    expect(runLocal).not.toHaveBeenCalled()
    expect(remote.run).not.toHaveBeenCalled()
  })

  it('a tab here: the provider\'s argv for the install discovery resolved, main\'s own version; discovery runs again', async () => {
    const u = make()
    await u.readLatest()
    const r = await u.run({ sessionId: SID, providerId: 'tool', version: '9.9.9; id', path: '/evil' })
    expect(r).toEqual({ ok: true, version: '1.4.0' })
    expect(argv).toHaveBeenCalledWith('linux', { executable: '/opt/n/bin/tool' }, '1.4.0')
    expect(runLocal).toHaveBeenCalledWith(['/opt/n/bin/npm', 'install', '-g', 'tool@1.4.0'], 'linux')
    expect(service.checkAgain).toHaveBeenCalledWith('tool')
    expect(remote.run).not.toHaveBeenCalled()
  })

  it('a tab here with no release read: No release read, nothing runs', async () => {
    expect(await make().run({ sessionId: SID, providerId: 'tool' })).toEqual({ ok: false, reason: 'No release read', line: 'No release read' })
    expect(runLocal).not.toHaveBeenCalled()
  })

  it('a harness that updates itself here: skipped, nothing runs', async () => {
    expect(await make().run({ sessionId: SID, providerId: 'self' })).toEqual({ ok: true, skipped: true })
    expect(runLocal).not.toHaveBeenCalled()
  })

  it('a failed step here ends nothing and runs no discovery', async () => {
    const u = make()
    await u.readLatest()
    runLocal.mockResolvedValueOnce({ ok: false, reason: 'Permission denied', line: 'EACCES' } as any)
    expect(await u.run({ sessionId: SID, providerId: 'tool' })).toEqual({ ok: false, reason: 'Permission denied', line: 'EACCES' })
    expect(service.checkAgain).not.toHaveBeenCalled()
  })

  it('a tab through the session helper, or an SSH tab naming its machine, runs the step there', async () => {
    const u = make()
    await u.readLatest()
    remote.through = true
    expect(await u.run({ sessionId: SID, providerId: 'tool' })).toEqual({ ok: true, machine: 'Pi' })
    expect(remote.run).toHaveBeenLastCalledWith(SID, 'tool', undefined, '1.4.0')
    remote.through = false
    const did = 'c'.repeat(32)
    await u.run({ sessionId: SID, providerId: 'self', did })
    expect(remote.run).toHaveBeenLastCalledWith(SID, 'self', did, null)
    expect(runLocal).not.toHaveBeenCalled()
  })

  it('one step at a time per tab', async () => {
    const u = make()
    await u.readLatest()
    let release!: () => void
    runLocal.mockImplementationOnce(() => new Promise((res) => { release = () => res({ ok: true }) }))
    const first = u.run({ sessionId: SID, providerId: 'tool' })
    await Promise.resolve()
    expect(await u.run({ sessionId: SID, providerId: 'tool' })).toEqual({ ok: false, reason: 'Not allowed', line: 'Not allowed' })
    release()
    await first
    expect(runLocal).toHaveBeenCalledTimes(1)
  })
})

describe('the reading is pushed again when it changes', () => {
  it('a discovery that changes the install pushes it; one that changes nothing pushes nothing', () => {
    const listeners: Array<() => void> = []
    const svc = { ...service, subscribe: vi.fn((l: () => void) => { listeners.push(l); return () => {} }) }
    const send = vi.fn()
    const own: any = { mainFrame: {}, isDestroyed: () => false, send }
    const win = { isDestroyed: () => false, webContents: own } as any
    registerProgramUpdateHandlers(() => win, () => svc as any, 'linux')
    const first = handlers.get(IPC.PROGRAM_UPDATE_READING)!({ sender: own, senderFrame: own.mainFrame })
    expect(first.localInstall).toEqual(['tool'])
    expect(svc.subscribe).toHaveBeenCalledTimes(1)
    listeners.forEach((l) => l())
    expect(send).not.toHaveBeenCalled()
    service.installedCli.mockImplementation(() => ({}) as any)
    listeners.forEach((l) => l())
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toBe(IPC.PROGRAM_UPDATE_CHANGED)
    expect(send.mock.calls[0][1].localInstall).toEqual([])
  })
})

describe('the IPC handlers answer only the app\'s window', () => {
  it('another sender gets no reading and no step', async () => {
    const win = { isDestroyed: () => false, webContents: { send: vi.fn() } } as any
    const own = { mainFrame: {}, isDestroyed: () => false }
    win.webContents = Object.assign(own, { send: vi.fn() })
    registerProgramUpdateHandlers(() => win, () => service as any, 'linux')
    const reading = handlers.get(IPC.PROGRAM_UPDATE_READING)!
    const run = handlers.get(IPC.PROGRAM_UPDATE_RUN)!
    const stranger = { sender: {}, senderFrame: {} }
    expect(reading(stranger)).toBeNull()
    expect(await run(stranger, { sessionId: SID, providerId: 'tool' })).toEqual({ ok: false, reason: 'Not allowed', line: 'Not allowed' })
    expect(runLocal).not.toHaveBeenCalled()
  })
})
