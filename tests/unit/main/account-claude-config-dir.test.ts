// The folder Claude Code reads its own files from in a session on an
// app-managed account (src/main/account-profiles.ts, claudeConfigDirOfLaunch
// and profileClaudeConfigDir). Claude Code finds it as
// CLAUDE_CONFIG_DIR when its launch sets one, else `.claude` in its home
// (USERPROFILE on Windows, HOME elsewhere). A managed launch removes the
// CLAUDE_CONFIG_DIR it inherits and makes the profile its home on Windows and
// Linux; on macOS HOME is not redirected.
//  - The rule per OS, a set CLAUDE_CONFIG_DIR first.
//  - A profile's folder: `<profile home>/.claude` on Windows and Linux, the
//    real ~/.claude on macOS; never the profile home itself.
//  - It is the folder the real launch environment names (withProfileHome,
//    providers/claude/account-home.ts), read the same way, on each platform,
//    so the two cannot drift; an inherited CLAUDE_CONFIG_DIR is not it.
// This computer's own home is a made-up folder the test sets (os.homedir),
// and the profile id is made up, so nothing comes from the machine that runs
// the suite.
// Red on 82c146fd (2.1.3-beta.22): no such helpers; the paste read the
// profile home itself (paste-keybindings-folder.test.ts holds that path).
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  claudeConfigDirOfLaunch, profileClaudeConfigDir, getProfileConfigDir, _setRootsForTest, upsertProfile,
} from '../../../src/main/account-profiles'
import { withProfileHome } from '../../../src/main/providers/claude/account-home'
import { composeProviders } from '../../../src/main/providers/compose'

// withProfileHome takes the Claude package's own policy from the registry,
// as boot composes it before anything spawns.
beforeAll(() => { composeProviders() })

const PROFILE = 'profile-test0001-abc123'
const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const runsOn = (p: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: p, configurable: true })

let sandbox = ''
/** This computer's own home, as the code under test sees it (os.homedir). */
let ownHome = ''
beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-claude-config-dir-'))
  ownHome = path.join(sandbox, 'own-home')
  vi.spyOn(os, 'homedir').mockReturnValue(ownHome)
  _setRootsForTest({ resourcesDir: path.join(sandbox, 'resources'), sharedRoot: path.join(sandbox, 'home', '.claude') })
  // On macOS a launch on a profile asks which account is the primary one.
  upsertProfile({ id: PROFILE, name: 'Work', accountEmail: 'a@example.test', createdAt: 0, isPrimary: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  Object.defineProperty(process, 'platform', PLATFORM)
  _setRootsForTest(null)
  fs.rmSync(sandbox, { recursive: true, force: true })
})

describe('the folder Claude Code reads under a launch\'s variables', () => {
  const home = path.join(path.parse(process.cwd()).root, 'acct', 'one')
  const other = path.join(path.parse(process.cwd()).root, 'other')

  it('Windows: .claude in USERPROFILE, whatever HOME says', () => {
    expect(claudeConfigDirOfLaunch({ USERPROFILE: home, HOME: other }, 'win32')).toBe(path.join(home, '.claude'))
  })

  it('Linux and macOS: .claude in HOME, whatever USERPROFILE says', () => {
    for (const p of ['linux', 'darwin'] as const) {
      expect(claudeConfigDirOfLaunch({ USERPROFILE: other, HOME: home }, p), p).toBe(path.join(home, '.claude'))
    }
  })

  it('a CLAUDE_CONFIG_DIR the launch sets comes first; an empty one does not count', () => {
    expect(claudeConfigDirOfLaunch({ CLAUDE_CONFIG_DIR: other, USERPROFILE: home, HOME: home }, 'win32')).toBe(other)
    expect(claudeConfigDirOfLaunch({ CLAUDE_CONFIG_DIR: '  ', USERPROFILE: home }, 'win32')).toBe(path.join(home, '.claude'))
  })

  it('a home the launch leaves as it was: this computer\'s own', () => {
    expect(claudeConfigDirOfLaunch({ USERPROFILE: home }, 'darwin')).toBe(path.join(ownHome, '.claude'))
    expect(claudeConfigDirOfLaunch({}, 'win32')).toBe(path.join(ownHome, '.claude'))
  })
})

describe('a managed account\'s folder', () => {
  it('Windows and Linux: <profile home>/.claude, not the profile home; macOS: the real ~/.claude', () => {
    for (const p of ['win32', 'linux'] as const) {
      runsOn(p)
      expect(profileClaudeConfigDir(PROFILE), p).toBe(path.join(getProfileConfigDir(PROFILE), '.claude'))
      expect(profileClaudeConfigDir(PROFILE), p).not.toBe(getProfileConfigDir(PROFILE))
    }
    runsOn('darwin')
    expect(profileClaudeConfigDir(PROFILE)).toBe(path.join(ownHome, '.claude'))
  })

  it('is the folder the launch environment itself names on this OS, read as Claude Code reads it; an inherited CLAUDE_CONFIG_DIR is not it', () => {
    const inherited = { PATH: '/x', USERPROFILE: ownHome, HOME: ownHome, CLAUDE_CONFIG_DIR: path.join(sandbox, 'elsewhere') }
    const launch = withProfileHome(inherited, getProfileConfigDir(PROFILE))
    expect(launch.CLAUDE_CONFIG_DIR).toBeUndefined()
    expect(claudeConfigDirOfLaunch(launch)).toBe(profileClaudeConfigDir(PROFILE))
  })

  // Mutation to prove this can fail: move the platform rule of profileClaudeConfigDir, or the home the composition
  // redirects, for one of these and not the other.
  it.each(['win32', 'linux', 'darwin', 'freebsd'] as const)('%s: the two name the same folder', (p) => {
    runsOn(p)
    vi.stubEnv('SystemRoot', 'C:\\Windows')
    const inherited = { PATH: '/x', SystemRoot: 'C:\\Windows', USERPROFILE: ownHome, HOME: ownHome }
    const launch = withProfileHome(inherited, getProfileConfigDir(PROFILE))
    expect(claudeConfigDirOfLaunch(launch, p)).toBe(profileClaudeConfigDir(PROFILE))
  })
})
