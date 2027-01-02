/**
 * #862: on a Linux machine an account's folder holds a link to itself under a name its CLI takes as its own
 * (RemoteAccounts.configLink), and a start on the account gives the CLI the folder by that name. One rule in core,
 * each package declaring only its name: held here for both packages and a made-up third one. The script that makes the link is held on a
 * real sh (account-config-link-sh.test.ts); that Claude Code then does not ask is held against the real CLI
 * (tests/integration/claude-account-folder.test.ts).
 */
import { describe, it, expect } from 'vitest'
import type { ProviderRemoteLaunch, RemoteAccounts, RemoteSpawnOptions } from '../../../src/main/providers/types'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CODEX_REMOTE_ACCOUNTS, codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { remoteConfigDir } from '../../../src/main/providers/remote-config-dir'
import { remoteLaunchOf } from '../../../src/main/remote-helper'
import { accountConfigLink, accountFolder, accountLaunchFolder } from '../../../src/main/remote-helper/host-accounts'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' },
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const MAC: RemoteMachineRecord = { ...LINUX, os: 'Darwin', arch: 'arm64', home: '/Users/dev' }
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const FOLDER = '.aicc/accounts/profile-work'
const PROFILE = 'profile-work'

interface Package { name: string; via: ProviderRemoteLaunch; accounts: RemoteAccounts; options: RemoteSpawnOptions; link: string | undefined }
/** A made-up third package that declares a second name: what core gives every package, and what the one shared rule
 *  (remoteConfigDir) puts in its own variable. */
const THIRD_ACCOUNTS: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, configVar: 'THIRD_HOME', configLink: '.third' }
const thirdRemoteLaunch = {
  hostReads: () => [],
  accounts: () => THIRD_ACCOUNTS,
  launch: (o: Parameters<typeof remoteConfigDir>[0]) => {
    const dir = remoteConfigDir(o)
    return { program: '/usr/local/bin/third', args: [], env: dir === undefined ? {} : { THIRD_HOME: dir }, files: [], statusKeep: [], hookKeep: [] }
  },
} as unknown as ProviderRemoteLaunch
const PACKAGES: readonly Package[] = [
  { name: 'Claude Code', via: claudeRemoteLaunch, accounts: CLAUDE_REMOTE_ACCOUNTS, options: { ssh: SSH_TAB }, link: '.claude' },
  { name: 'Codex', via: codexRemoteLaunch, accounts: CODEX_REMOTE_ACCOUNTS, options: { ssh: SSH_TAB, provider: 'codex', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' } }, link: undefined },
  { name: 'a third package', via: thirdRemoteLaunch, accounts: THIRD_ACCOUNTS, options: { ssh: SSH_TAB }, link: '.third' },
]

/** A start on the account's folder, given what the app's own two call sites give (accountLaunchFolder). */
const planOn = (p: Package, m: RemoteMachineRecord, signIn = false) =>
  remoteLaunchOf(p.via, m, p.options, null, () => true, remoteSessionId('t'), 100, 30, false, false, { ...accountLaunchFolder(p.accounts, m, PROFILE), ...(signIn ? { signIn: {} } : {}) })

describe('the folder a CLI is given on a machine (#862): one rule, each package declaring its own name', () => {
  for (const p of PACKAGES) {
    it(`${p.name}: ${p.link ? `on Linux the folder by its ${p.link} name, at a start and at a sign-in` : 'the folder itself, as it declares no name'}; on a Mac the folder itself`, () => {
      expect(p.accounts.configLink).toBe(p.link)
      for (const [m, named] of [[LINUX, p.link !== undefined], [MAC, false]] as const) {
        const folder = `${m.home}/${FOLDER}`
        const want = named ? `${folder}/${p.link}` : folder
        for (const signIn of [false, true]) {
          expect(accountFolder(m, PROFILE)).toBe(folder)
          const plan = planOn(p, m, signIn)
          expect(plan.spec.env?.[p.accounts.configVar], `${m.os} signIn=${signIn}`).toBe(want)
          // Every read the app makes of the folder stays on the folder: an older helper and a newer one read the same path.
          expect(plan.options.configDir).toBe(folder)
          // The launch asked again, once the host reads are in, names it the same.
          expect(p.via.launch(plan.options, m, plan.helper, plan.reads.map((r) => ({ from: r.from, path: r.path, content: null }))).env?.[p.accounts.configVar]).toBe(want)
        }
      }
    })
  }

  it('the rule: a package\'s name on Linux, none on a Mac or a Windows machine, and none for a package with none', () => {
    expect(accountConfigLink(CLAUDE_REMOTE_ACCOUNTS, { os: 'Linux' })).toBe('.claude')
    expect(accountConfigLink(CLAUDE_REMOTE_ACCOUNTS, { os: 'Darwin' })).toBeNull()
    expect(accountConfigLink(CLAUDE_REMOTE_ACCOUNTS, { os: 'Windows' })).toBeNull()
    expect(accountConfigLink(CODEX_REMOTE_ACCOUNTS, { os: 'Linux' })).toBeNull()
  })

  it('the one rule a package puts in its variable: the second name where core gives one, else the folder, and nothing on no folder', () => {
    expect(remoteConfigDir({ configDir: '/h/.aicc/accounts/p', cliConfigDir: '/h/.aicc/accounts/p/.third' })).toBe('/h/.aicc/accounts/p/.third')
    expect(remoteConfigDir({ configDir: '/h/.aicc/accounts/p' })).toBe('/h/.aicc/accounts/p')
    expect(remoteConfigDir({})).toBeUndefined()
    expect(remoteConfigDir({ cliConfigDir: '/h/.aicc/accounts/p/.third' })).toBeUndefined()
  })

  it('a folder handed to a start with no name is given as it is, on Linux too: no name without the link behind it', () => {
    for (const p of PACKAGES) {
      const folder = `${LINUX.home}/a-folder-the-account-script-never-saw`
      const plan = remoteLaunchOf(p.via, LINUX, p.options, null, () => true, remoteSessionId('t'), 100, 30, false, false, { configDir: folder })
      expect(plan.options.cliConfigDir).toBeUndefined()
      expect(plan.spec.env?.[p.accounts.configVar]).toBe(folder)
    }
  })

  it('a start on no account folder names none', () => {
    for (const p of PACKAGES) {
      const plan = remoteLaunchOf(p.via, LINUX, p.options, null, () => true, remoteSessionId('t'), 100, 30)
      expect(plan.options.cliConfigDir).toBeUndefined()
      expect(plan.spec.env).not.toHaveProperty(p.accounts.configVar)
    }
  })
})
