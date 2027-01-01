/**
 * The pty:spawn handler is the ONLY place command secrets are allowed to enter
 * the spawn options, and it builds them from disk + keychain, never from what
 * the renderer sent. This drives the real handler (registered through a fake
 * ipcMain) rather than the schema, because the property lives in the handler's
 * body: the zod parse result is discarded and `options` is forwarded, so a field
 * the schema does not know would otherwise flow straight through.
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
  // WP2: a spawn that awaits work in main registers for the wait; here it
  // always stays current and hands straight to spawnPty.
  beginSpawnPreparation: (win: unknown, sid: string) => ({ current: true, spawn: (o: unknown) => spawnPty(win, sid, o), abandon: vi.fn() }),
  holdsCodexLaunchLease: () => false,
  codexLaunchLeaseTaken: () => false,
  // P3.13: no session is held here (the one-at-a-time rule has its own files).
  isSessionLiveOrStarting: () => false,
  // P3.6: no conversation kept, so a Codex spawn carries nothing.
  getKeptCodexConversationSource: () => undefined,
  getKeptCodexConversation: () => undefined,
  codexRunEnded: async () => true,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))

let commandsOnDisk: unknown = null
let configsOnDisk: unknown = null
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => (key === 'commands' ? commandsOnDisk : key === 'configs' ? configsOnDisk : null),
}))
const vault: Record<string, string> = {}
/** Every keychain read the handler made, by key. */
const credentialReads: string[] = []
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: (k: string) => { credentialReads.push(k); return vault[k] ?? null } }))
// WP2: the accounts service a Codex spawn is prepared by; none unless a test sets one.
const acct = vi.hoisted(() => ({ service: null as null | Record<string, unknown> }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => acct.service }))
// Every provider is on here: main's launch rule has its own suite
// (pty-spawn-provider-off.test.ts); these tests are about the secrets.
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))

const { registerPtyHandlers, MAIN_INTERNAL_SPAWN_FIELDS } = await import('../../../src/main/ipc/pty-handlers')
const { registerProvider, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
registerPtyHandlers(() => ({} as never))
// pty:spawn asks the session's own package what its start takes: the app's packages, registered.
await (await import('../../helpers/app-packages')).registerAppPackages()
const spawn = handlers.get('pty:spawn')!
const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'

beforeEach(() => {
  spawnPty.mockClear()
  acct.service = null
  commandsOnDisk = null
  configsOnDisk = null
  for (const k of Object.keys(vault)) delete vault[k]
  credentialReads.length = 0
})

describe('pty:spawn and command secrets', () => {
  it('STRIPS commandSecrets the renderer sent -- a renderer cannot name its own secrets', async () => {
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1', commandSecrets: { evil: 'x' } })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2].commandSecrets).toBeUndefined()
  })

  it('STRIPS refreshAwaited too (rc.15 review R3): the flag that skips the profile-refresh wait is main-internal, never the renderer\'s to set', async () => {
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1', refreshAwaited: true })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2].refreshAwaited).toBeUndefined()
  })

  it('STRIPS projectGate: a renderer cannot hand the spawn a "clean" project-settings verdict and skip the gate', async () => {
    // The deferred re-entry carries the gate's verdict in `projectGate`, and
    // spawnPty runs the gate only when that field is undefined. refreshAwaited
    // was deleted here and projectGate was not, so a renderer that sent
    // `projectGate: { status: 'clean' }` launched a managed session in a
    // directory nobody had scanned (adversarial review, BLOCKER).
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1', profileId: 'p1', projectGate: { status: 'clean' }, projectGateDirs: ['C:/w'] })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2].projectGate).toBeUndefined()
    expect(spawnPty.mock.calls[0][2].projectGateDirs, 'the gated-directory set is main-internal too').toBeUndefined()
    expect(spawnPty.mock.calls[0][2].profileId, 'the strip removed more than the main-internal fields').toBe('p1')
  })

  it('...and EVERY main-internal field the manager reads is on the strip list, by name', () => {
    // The list is what the handler deletes; this pins its contents so a new
    // re-entry field added to SpawnPtyOptions without an entry here is a test
    // failure rather than a silent bypass.
    expect([...MAIN_INTERNAL_SPAWN_FIELDS].sort()).toEqual(['codexLaunch', 'projectGate', 'projectGateDirs', 'refreshAwaited'])
  })

  it('STRIPS codexLaunch (WP2): a renderer cannot hand a spawn its own executable, environment or account lease', async () => {
    const forged = { lease: { release: vi.fn() }, executable: 'C:/evil/codex.exe', env: { CODEX_HOME: 'C:/elsewhere' }, sessionsDir: 'C:/elsewhere/sessions' }
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1', codexLaunch: forged })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2].codexLaunch).toBeUndefined()
    // A Codex session builds its launch only from the accounts service: with
    // none ready it is refused, whatever launch the request carried.
    await expect(spawn({}, SID, {
      cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: forged,
    })).rejects.toThrow(/Codex session refused/)
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(forged.lease.release).not.toHaveBeenCalled()
    // ...and with one ready, the launch the service prepared is the one that
    // reaches the spawn, never the one the request carried.
    const lease = { release: vi.fn() }
    const prepareLaunch = vi.fn(async (_input: Record<string, unknown>) => ({ ok: true, lease, binding: {}, realmOnly: false, home: 'C:/res/r1', executable: 'C:/proven/codex.exe', env: { CODEX_HOME: 'C:/res/r1' }, sessionsDir: 'C:/res/r1/sessions' }))
    acct.service = { prepareLaunch }
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'read-only' }, codexLaunch: forged })
    expect(spawnPty).toHaveBeenCalledTimes(2)
    // WP2 PR 4, P4.1: with the realm's Codex folder the service prepared, for
    // the canvas skills.
    expect(spawnPty.mock.calls[1][2].codexLaunch).toEqual({ lease, executable: 'C:/proven/codex.exe', env: { CODEX_HOME: 'C:/res/r1' }, sessionsDir: 'C:/res/r1/sessions', home: 'C:/res/r1' })
    // P3.2: the lease names the session it runs for, so a refused
    // inactivate or archive can offer "Go to" that session.
    expect(prepareLaunch.mock.calls[0][0]).toMatchObject({ kind: 'session', providerId: 'codex', sessionId: SID })
  })

  it.each([
    ['an app-managed account', false, 'conductor-managed'],
    ["this computer's own sign-in", true, 'external-default'],
  ] as const)('[host] the launch carries the realm ownership of %s (P4.1 review A-2)', async (_name, external, ownership) => {
    const lease = { release: vi.fn(), accountId: 'acct-1' }
    const prepareLaunch = vi.fn(async () => ({ ok: true, lease, binding: {}, realmOnly: false, home: 'C:/res/r1', executable: 'C:/proven/codex.exe', env: {}, sessionsDir: 'C:/res/r1/sessions' }))
    acct.service = { prepareLaunch, snapshot: () => ({ providers: [], accounts: [{ id: 'acct-0', external: !external }, { id: 'acct-1', external }] }) }
    await spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions: { permissionsPreset: 'read-only' } })
    expect(spawnPty.mock.calls[spawnPty.mock.calls.length - 1][2].codexLaunch.ownership).toBe(ownership)
  })

  it('rebuilds them from the commands file on disk and the keychain, for a SHELL spawn with a config', async () => {
    commandsOnDisk = [
      { id: 'aaa111', hasSecretArg: true, scope: 'global' },
      { id: 'bbb222', hasSecretArg: true, scope: 'config', configId: 'other' },
    ]
    vault['aaa111_cmdsecret'] = 'tok-a'
    vault['bbb222_cmdsecret'] = 'tok-b'
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1', commandSecrets: { aaa111: 'renderer-lie' } })
    // The renderer's value for aaa111 is ignored; the keychain's is used. The
    // other-config command is not visible here.
    expect(spawnPty.mock.calls[0][2].commandSecrets).toEqual({ aaa111: 'tok-a' })
  })

  it('gives a SHELL spawn the secret of a Selected configs button that lists its config, read from the file on disk (2.1.3-beta.38)', async () => {
    commandsOnDisk = [
      { id: 'aaa111', hasSecretArg: true, scope: 'config', configId: 'other', configIds: ['other', 'cfg1'] },
      { id: 'bbb222', hasSecretArg: true, scope: 'config', configId: 'other', configIds: ['other', 'cfg9'] },
    ]
    vault['aaa111_cmdsecret'] = 'tok-a'
    vault['bbb222_cmdsecret'] = 'tok-b'
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1' })
    expect(spawnPty.mock.calls[0][2].commandSecrets).toEqual({ aaa111: 'tok-a' })
  })

  it('a list an older build left behind (its first entry is not configId) is not read from the file on disk: configId decides', async () => {
    // Dragged by a build that does not know the list into cfg3's band: configId
    // cfg3, the list it was given still naming cfg1 and cfg2.
    commandsOnDisk = [{ id: 'aaa111', hasSecretArg: true, scope: 'config', configId: 'cfg3', configIds: ['cfg1', 'cfg2'] }]
    vault['aaa111_cmdsecret'] = 'tok-a'
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1' })
    expect(spawnPty.mock.calls[0][2].commandSecrets).toBeUndefined()
    spawnPty.mockClear()
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg3' })
    expect(spawnPty.mock.calls[0][2].commandSecrets).toEqual({ aaa111: 'tok-a' })
  })

  it('gives a SHELL spawn each named secret of a visible button, read from the file on disk, beside its unnamed one (2.1.3-beta.38)', async () => {
    commandsOnDisk = [
      { id: 'aaa111', hasSecretArg: true, scope: 'global', secrets: [{ id: 'nnn001', name: 'API' }] },
      { id: 'bbb222', scope: 'config', configId: 'other', secrets: [{ id: 'nnn002', name: 'DB' }] },
    ]
    vault['aaa111_cmdsecret'] = 'tok-a'
    vault['nnn001_cmdsecret'] = 'tok-n1'
    vault['nnn002_cmdsecret'] = 'tok-n2'
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1', commandSecrets: { nnn002: 'renderer-lie' } })
    expect(spawnPty.mock.calls[0][2].commandSecrets).toEqual({ aaa111: 'tok-a', nnn001: 'tok-n1' })
    expect(credentialReads).not.toContain('nnn002_cmdsecret')
  })

  it('gives a CLAUDE spawn none, even with secrets on disk', async () => {
    commandsOnDisk = [{ id: 'aaa111', hasSecretArg: true, scope: 'global' }]
    vault['aaa111_cmdsecret'] = 'tok-a'
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: false, configId: 'cfg1' })
    expect(spawnPty.mock.calls[0][2].commandSecrets).toBeUndefined()
  })

  // Whose tab a sign-in tab can be is the provider registry's answer
  // (SessionProvider.localSignInTab, local-sign-in-tab.ts), so the Claude
  // Code provider is registered saying so; nothing else of it is asked.
  it('gives a sign-in tab on this computer none: the app starts Claude Code in it', async () => {
    _resetProviderRegistryForTest()
    registerProvider({ id: 'claude', localSignInTab: true } as never)
    try {
      commandsOnDisk = [{ id: 'aaa111', hasSecretArg: true, scope: 'global' }]
      vault['aaa111_cmdsecret'] = 'tok-a'
      await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, provider: 'claude', profileId: 'p1', localAccountSignIn: true })
      expect(spawnPty).toHaveBeenCalledTimes(1)
      expect(spawnPty.mock.calls[0][2].commandSecrets).toBeUndefined()
      expect(spawnPty.mock.calls[0][2].localAccountSignIn).toBe(true)
    } finally {
      _resetProviderRegistryForTest()
    }
  })

  it('gives the mark on a tab whose provider does not say its accounts sign in in such a tab the shell\'s secrets: it is no sign-in tab', async () => {
    _resetProviderRegistryForTest()
    registerProvider({ id: 'claude' } as never)
    try {
      commandsOnDisk = [{ id: 'aaa111', hasSecretArg: true, scope: 'global' }]
      vault['aaa111_cmdsecret'] = 'tok-a'
      await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, provider: 'claude', profileId: 'p1', localAccountSignIn: true })
      expect(spawnPty).toHaveBeenCalledTimes(1)
      expect(spawnPty.mock.calls[0][2].commandSecrets).toEqual({ aaa111: 'tok-a' })
    } finally {
      _resetProviderRegistryForTest()
    }
  })

  it('gives a shell spawn with NO config its GLOBAL secrets and nothing config-scoped -- a Global button runs in every session it can run in', async () => {
    // Ask Conductor's partner shell, a resumed folder: no config, but the
    // Global buttons are on its bar and may carry a secret. Before the ADR-009
    // pass on #386 this spawn got nothing and the button typed a reference to
    // an unset variable -- "runs with an empty credential unannounced".
    commandsOnDisk = [
      { id: 'aaa111', hasSecretArg: true, scope: 'global' },
      { id: 'bbb222', hasSecretArg: true, scope: 'config', configId: 'other' },
    ]
    vault['aaa111_cmdsecret'] = 'tok-a'
    vault['bbb222_cmdsecret'] = 'tok-b'
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true })
    expect(spawnPty.mock.calls[0][2].commandSecrets).toEqual({ aaa111: 'tok-a' })
  })

  it('gives an SSH shell spawn none -- the env never leaves this PC, so nothing is decrypted for it', async () => {
    commandsOnDisk = [{ id: 'aaa111', hasSecretArg: true, scope: 'global' }]
    vault['aaa111_cmdsecret'] = 'tok-a'
    // The spawn-credential binding refuses an SSH spawn whose block is not the
    // saved config's own, so the harness saves the config this spawn names.
    configsOnDisk = [{ id: 'cfg1', sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '~' } }]
    await spawn({}, SID, { cwd: 'C:/w', shellOnly: true, configId: 'cfg1', ssh: { host: 'box', port: 22, username: 'u', remotePath: '~' } })
    expect(spawnPty.mock.calls[0][2].commandSecrets).toBeUndefined()
  })
})

/**
 * Command buttons v1 (PART 1, ADR-040): a session on another machine can hold
 * a second partner terminal on this computer, `<id>-partner-here`. It is
 * spawned as a This computer tab's partner is (shell-only, the session's
 * config id, NO ssh block, NO folder), so main's rule above gives it the
 * Global and that config's secrets with no change to the rule. The same id
 * with an ssh block is refused at the door: nothing is spawned and no secret
 * is read.
 */
describe("pty:spawn and this computer's partner of a far session", () => {
  const sshConfig = { id: 'cfg1', sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'u', remotePath: '~/proj' } }
  const commands = [
    { id: 'aaa111', hasSecretArg: true, scope: 'global' },
    { id: 'bbb222', hasSecretArg: true, scope: 'config', configId: 'cfg1' },
    { id: 'ccc333', hasSecretArg: true, scope: 'config', configId: 'other' },
  ]

  it("gets the Global and its SSH config's secrets, and no folder (main starts it at home)", async () => {
    configsOnDisk = [sshConfig]
    commandsOnDisk = commands
    vault['aaa111_cmdsecret'] = 'tok-a'
    vault['bbb222_cmdsecret'] = 'tok-b'
    vault['ccc333_cmdsecret'] = 'tok-c'
    await spawn({}, `${SID}-partner-here`, { shellOnly: true, plainTerminal: true, configId: 'cfg1', cols: 80, rows: 24 })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    const opts = spawnPty.mock.calls[0][2]
    expect(opts.commandSecrets).toEqual({ aaa111: 'tok-a', bbb222: 'tok-b' })
    expect(opts.cwd).toBeUndefined()
    expect(opts.ssh).toBeUndefined()
    expect(opts.shellOnly).toBe(true)
    // With no folder, main starts a shell in the account's home folder.
    const { resolveCwd } = await import('../../../src/main/path-utils')
    const { homedir } = await import('node:os')
    expect(resolveCwd(undefined)).toBe(homedir())
  })

  it('with an ssh block nothing is spawned and no secret is read', async () => {
    configsOnDisk = [sshConfig]
    commandsOnDisk = commands
    vault['aaa111_cmdsecret'] = 'tok-a'
    vault['cfg1'] = 'pw'
    const ssh = { host: 'box', port: 22, username: 'u', remotePath: '~/proj', detachable: false }
    for (const configId of ['cfg1', undefined]) {
      const answer = await spawn({}, `${SID}-partner-here`, { shellOnly: true, configId, ssh })
      expect(answer).toEqual({ started: false, refused: { code: 'partner-needs-session', providerId: 'claude', message: "This computer's partner terminal runs on this computer only." } })
    }
    expect(spawnPty).not.toHaveBeenCalled()
    expect(credentialReads).toEqual([])
  })

  it('is refused at the door, before the request is even read: a block the schema would throw on is answered, not thrown', async () => {
    // The launch gate refuses the same shape (launch-one-at-a-time.ts); the
    // door comes first, so a malformed block never reaches the parse.
    const answer = await spawn({}, `${SID}-partner-here`, { shellOnly: true, configId: 'cfg1', ssh: { host: 'h' } })
    expect(answer).toMatchObject({ started: false, refused: { code: 'partner-needs-session' } })
    expect(spawnPty).not.toHaveBeenCalled()
    expect(credentialReads).toEqual([])
  })

  it("the session's machine partner keeps its own path: an ssh block is bound and gets no secrets", async () => {
    configsOnDisk = [sshConfig]
    commandsOnDisk = commands
    vault['aaa111_cmdsecret'] = 'tok-a'
    const ssh = { host: 'box', port: 22, username: 'u', remotePath: '~/proj' }
    const S2 = 'f6e5d4c3b2a1f6e5d4c3b2a1'
    await spawn({}, S2, { shellOnly: true, configId: 'cfg1', ssh }) // its session, accepted in this run
    await spawn({}, `${S2}-partner`, { shellOnly: true, configId: 'cfg1', ssh: { ...ssh, detachable: false } })
    expect(spawnPty).toHaveBeenCalledTimes(2)
    expect(spawnPty.mock.calls[1][1]).toBe(`${S2}-partner`)
    expect(spawnPty.mock.calls[1][2].ssh).toMatchObject({ host: 'box' })
    expect(spawnPty.mock.calls[1][2].commandSecrets).toBeUndefined()
    expect(credentialReads.some((k) => k.endsWith('_cmdsecret'))).toBe(false)
  })
})
