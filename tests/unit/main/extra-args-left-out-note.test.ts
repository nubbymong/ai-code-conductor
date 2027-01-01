/**
 * 2.1.3-beta.31 (lane L16, plan S34):
 * a start that leaves a Claude Code session's saved extra CLI
 * arguments out says why in its answer, so the tab can show it once in the
 * launch-note place above its terminal (the owner's rule: a fallback says
 * why on screen, not only in the log). The restore step drops what the rule
 * refuses on every spawn, before the strict parse; the rule reads the kind of
 * machine the launch runs on (a drive path is a folder of the session's own
 * on a Mac or Linux machine), resolved as the door resolves it.
 *
 * Driven through the real pty:spawn handler on a fake ipcMain, with the real
 * remote-helper module given a machines list (setRemoteHelperDeps), and
 * pty-manager, the configs file and the keychain mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { standMainOptionsParts } from '../../helpers/main-options-parts'

standMainOptionsParts()

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
const spawnPty = vi.fn()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  endSshRemoteDetailed: vi.fn(), probeTmuxLive: vi.fn(),
  isSessionLiveOrStarting: () => false,
  isSessionWritable: () => false,
}))
const logInfo = vi.hoisted(() => vi.fn())
vi.mock('../../../src/main/debug-logger', () => ({ logInfo, logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => [] }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ remoteLaunchRefusal: () => null }) }))

const { registerPtyHandlers, withExtraArgsLeftOut, withNotHeld } = await import('../../../src/main/ipc/pty-handlers')
const { setRemoteHelperDeps } = await import('../../../src/main/remote-helper')
const { LEFT_OUT_LEAD } = await import('../../../src/shared/extra-args-marks')
const { claudeExtraArgsProblem } = await import('../../../src/shared/extra-args')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!

const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
const SSH = { host: 'box.lan', port: 22, username: 'dev', remotePath: '/home/dev/w' }
const DRIVE = '--mcp-config=C:\\tools\\mcp.json'
let records: unknown[] = []
const record = (o: { flavour?: 'windows' } = {}) => ({ did: 'd'.repeat(32), user: 'dev', host: 'box.lan', port: 22, ...o })

beforeEach(() => {
  spawnPty.mockClear()
  logInfo.mockClear()
  records = []
  setRemoteHelperDeps({ machines: { list: () => records } } as never)
})
afterEach(() => { setRemoteHelperDeps(null) })

const sent = () => (spawnPty.mock.calls[0][2] as { extraArgs?: string })
const note = (why: string | null) => `${LEFT_OUT_LEAD} ${why}`

describe('withNotHeld: only an answer that started something carries the not-held note (2.1.3-beta.44)', () => {
  it('nothing to say: the answer as it is', () => {
    expect(withNotHeld(undefined, undefined)).toBeUndefined()
    const a = { started: true as const }
    expect(withNotHeld(a, undefined)).toBe(a)
  })
  it('a start with no answer of its own: started, with the note', () => {
    expect(withNotHeld(undefined, 'n')).toEqual({ started: true, notHeld: 'n' })
    expect(withNotHeld(null, 'n')).toEqual({ started: true, notHeld: 'n' })
  })
  it('a start with an answer carries it beside what it already says', () => {
    expect(withNotHeld({ started: true as const, carry: { code: 'c' } }, 'n')).toEqual({ started: true, carry: { code: 'c' }, notHeld: 'n' })
  })
  it('it stands beside the arguments a start left out', () => {
    expect(withNotHeld(withExtraArgsLeftOut(undefined, 'left'), 'n')).toEqual({ started: true, extraArgsLeftOut: 'left', notHeld: 'n' })
  })
  it('an answer that started nothing keeps its own refusal, and no note', () => {
    const refused = { started: false as const, refused: { code: 'already-running' } }
    expect(withNotHeld(refused, 'n')).toBe(refused)
  })
})

describe('withExtraArgsLeftOut: only an answer that started something carries the note', () => {
  it('nothing to say: the answer as it is', () => {
    expect(withExtraArgsLeftOut(undefined, undefined)).toBeUndefined()
    const a = { started: true as const, launched: { x: 1 } }
    expect(withExtraArgsLeftOut(a, undefined)).toBe(a)
  })
  it('a start with no answer of its own: started, with the note', () => {
    expect(withExtraArgsLeftOut(undefined, 'n')).toEqual({ started: true, extraArgsLeftOut: 'n' })
  })
  it('a start with an answer: the note beside what it says', () => {
    expect(withExtraArgsLeftOut({ started: true as const, carry: { code: 'c' } }, 'n')).toEqual({ started: true, carry: { code: 'c' }, extraArgsLeftOut: 'n' })
  })
  it('an answer that started nothing keeps its own refusal, and no note', () => {
    const refused = { started: false as const, refused: { code: 'already-running' } }
    expect(withExtraArgsLeftOut(refused, 'n')).toBe(refused)
  })
})

describe('pty:spawn says why a Claude Code session\'s saved arguments were left out', () => {
  it('a refused option: the session starts without them, and the answer says why in the rule\'s words', async () => {
    const result = await spawn({}, SID, { cwd: 'C:/w', extraArgs: '--verbose --model=x' })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(sent().extraArgs).toBeUndefined()
    expect(result).toEqual({ started: true, extraArgsLeftOut: note(claudeExtraArgsProblem('--verbose --model=x')) })
    expect(logInfo).toHaveBeenCalledWith(expect.stringContaining('dropping invalid persisted extraArgs'))
  })
  it('--restricted, refused again (review fix round 2): the same, in its own words', async () => {
    const result = await spawn({}, SID, { cwd: 'C:/w', permissionMode: 'plan', extraArgs: '--restricted' })
    expect(sent().extraArgs).toBeUndefined()
    expect(result).toEqual({ started: true, extraArgsLeftOut: note(claudeExtraArgsProblem('--restricted')) })
    expect((result as { extraArgsLeftOut: string }).extraArgsLeftOut).toMatch(/run claude --restricted in a Terminal only tab$/)
  })
  it('arguments the rule takes: kept, and nothing said', async () => {
    const result = await spawn({}, SID, { cwd: 'C:/w', extraArgs: '--verbose --agent=reviewer' })
    expect(sent().extraArgs).toBe('--verbose --agent=reviewer')
    expect(result).toBeUndefined()
  })
  it('a Terminal only tab never runs them, so it says nothing', async () => {
    const result = await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, extraArgs: '--model=x' })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(sent().extraArgs).toBeUndefined()
    expect(result).toBeUndefined()
  })
})

describe('the rule reads the machine the launch runs on', () => {
  it('a drive path on an SSH machine added as Windows (the config names no Remote OS): taken', async () => {
    records = [record({ flavour: 'windows' })]
    const result = await spawn({}, SID, { cwd: 'C:/w', ssh: { ...SSH, remotePath: 'C:/w' }, extraArgs: DRIVE })
    expect(sent().extraArgs).toBe(DRIVE)
    expect(result).toBeUndefined()
  })
  it('a drive path on a Mac or Linux machine: left out, saying it is a drive path there', async () => {
    records = [record()]
    const result = await spawn({}, SID, { cwd: 'C:/w', ssh: SSH, extraArgs: DRIVE }) as { extraArgsLeftOut?: string }
    expect(sent().extraArgs).toBeUndefined()
    expect(result.extraArgsLeftOut).toBe(note(claudeExtraArgsProblem(DRIVE, { host: 'posix' })))
    expect(result.extraArgsLeftOut).toMatch(/is a Windows drive path, and this session runs on a Mac or Linux machine/)
  })
  it('a drive path on this computer: by its own platform', async () => {
    const result = await spawn({}, SID, { cwd: 'C:/w', extraArgs: DRIVE })
    if (process.platform === 'win32') {
      expect(sent().extraArgs).toBe(DRIVE)
      expect(result).toBeUndefined()
    } else {
      expect(sent().extraArgs).toBeUndefined()
      expect((result as { extraArgsLeftOut?: string }).extraArgsLeftOut).toMatch(/is a Windows drive path/)
    }
  })
})
