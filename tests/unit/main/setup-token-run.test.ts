// 2.1.3-beta.44: how `claude setup-token` is started for one account of this computer: in that account's folder, as a managed
// launch, held for the run and let go when nothing starts. Nothing is started here.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ folder: true, off: null as { message: string } | null, refusal: null as string | null, released: 0 }))
vi.mock('node:fs/promises', () => ({ stat: async () => { if (!h.folder) throw new Error('none'); return { isDirectory: () => true } } }))
vi.mock('../../../src/main/account-profiles', () => ({
  getProfilesRoot: () => 'root',
  checkProfileCredentialFolders: async () => {},
  profileCredentialFoldersChecked: () => true,
  profileLaunchRefusal: () => h.refusal,
  MAC_NON_PRIMARY_REFUSAL: 'primary only',
}))
vi.mock('../../../src/main/providers/claude/account-home', () => ({
  withProfileHome: (env: Record<string, string>, home: string) => ({ ...env, CLAUDE_CONFIG_DIR: `${home}/.claude` }),
}))
vi.mock('../../../src/main/profile-consumers', () => ({ acquireProfileConsumer: () => () => { h.released++ }, pendingProfileRefresh: () => null }))
vi.mock('../../../src/main/managed-launch-diagnostics', () => ({ gateManagedLaunch: async () => ({}) }))
vi.mock('../../../src/main/login-shell', () => ({ withLoginShellFolders: (env: Record<string, string>) => env }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => h.off }))
vi.mock('../../../src/main/providers/claude/launch-walk', () => ({ claudeLaunchWalkPending: () => false, awaitClaudeLaunchWalk: async () => {} }))
vi.mock('../../../src/main/quit-hold', () => ({ quitHold: () => null }))
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {} }))
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: '/bin/claude', args: [] }) }))

const { prepareSetupToken } = await import('../../../src/main/providers/claude/setup-token-run')

const ID = 'profile-made-up'
const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
const on = (p: NodeJS.Platform) => Object.defineProperty(process, 'platform', { ...platform, value: p })
beforeEach(() => { Object.assign(h, { folder: true, off: null, refusal: null, released: 0 }) })
afterEach(() => { Object.defineProperty(process, 'platform', platform) })

describe('claude setup-token for one account', () => {
  it.each(['win32', 'darwin', 'linux'] as const)('starts in the account\'s folder with its own Claude folder (%s)', async (p) => {
    on(p)
    const made = await prepareSetupToken(ID, ['setup-token'])
    if ('refused' in made) throw new Error(made.refused)
    expect(made.file).toBe('/bin/claude')
    expect(made.args).toEqual(['setup-token'])
    expect(made.cwd).toContain(ID)
    expect(made.env.CLAUDE_CONFIG_DIR).toContain(ID)
    // On a Mac the home stays the user's own: the keychain is found under it.
    expect(made.env.HOME).toBe(p === 'darwin' ? process.env.HOME : made.cwd)
    // The account stays held until the run lets it go.
    expect(h.released).toBe(0)
    made.release()
    expect(h.released).toBe(1)
  })

  it('refuses an account with no folder, a switched off assistant and, on a Mac, a second account', async () => {
    h.folder = false
    expect(await prepareSetupToken(ID, ['setup-token'])).toEqual({ refused: 'Sign this account in on this computer first.' })
    h.folder = true
    h.off = { message: 'Claude Code is off.' }
    expect(await prepareSetupToken(ID, ['setup-token'])).toEqual({ refused: 'Claude Code is off.' })
    expect(await prepareSetupToken('../elsewhere', ['setup-token'])).toEqual({ refused: 'No such account.' })
    h.off = null
    h.refusal = 'primary only'
    // Said in the words the app has for what a Mac allows.
    expect(await prepareSetupToken(ID, ['setup-token'])).toEqual({ refused: 'primary only' })
    expect(h.released).toBe(1)
  })
})
