/**
 * Every config type after the upgrade migration, by hand (2.1.3-beta.38):
 * each saved SSH shape of the shared list (tests/fixtures/upgrade/shapes.ts)
 * as its tab starts once the page is passed, on a machine the page added
 * (Linux, macOS, Windows), on one it did not add (skipped, not reached,
 * refused: Needs helper with Install), and under a session an older build
 * left running under tmux (2.1.3-beta.39: attached to through the helper, not
 * kept, until it is ended; its outcome here is the key the route names in
 * `tmux`). The REAL route decides (route.ts), fed as the window's start
 * feeds it.
 *
 * Fails: a shape of the list with no row, a shape of a seed with no row,
 * and a NOT-YET reason that is no row's outcome (the deletion's list).
 *
 * And the accounts: a config tied to no account signs in as the machine's
 * own sign-in; one tied to an account keeps the existing rule
 * (host-accounts.ts accountBinding): its folder where that account is
 * signed in there, the machine's own sign-in where it is that, and
 * otherwise nothing starts and the tab says why. The page signs nothing in.
 */
import { describe, it, expect } from 'vitest'
import { routeSshTab, type PersistentStanding, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { ASKPASS_TEXT } from '../../../src/main/remote-helper/askpass'
import { accountBinding } from '../../../src/main/remote-helper/host-accounts'
import { tabAccountId } from '../../../src/main/remote-helper'
import { savedSshOf } from '../../../src/main/update-handover'
import { REMOTE_NOT_YET, REMOTE_ROUTE_REASONS, REMOTE_ROUTE_STATES, type RemoteRouteReason } from '../../../src/shared/remote-machines'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import { ACCOUNT_ACTION_WORDS, ACCOUNT_STATE_WORDS } from '../../../src/shared/account-state-words'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { SAVED, SEED_SSH, seedFolder, type SavedName } from '../../fixtures/upgrade/shapes'
import { SHA } from './harness'

const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const MAC: RemoteMachineRecord = { ...LINUX, os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', logind: undefined }
const WINDOWS: RemoteMachineRecord = {
  ...LINUX, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', logind: undefined,
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows', local: 'C:\\Users\\dev\\AppData\\Local\\aicc',
}

/** Where the page left the machine. */
const WHERE = { linux: LINUX, mac: MAC, windows: WINDOWS, zsh: { ...LINUX, shell: '/usr/bin/zsh' }, ksh: { ...LINUX, shell: '/usr/bin/ksh' }, fish: { ...LINUX, shell: '/usr/bin/fish', shellIsSh: false }, tcsh: { ...LINUX, shell: '/bin/tcsh', shellIsSh: false }, nu: { ...LINUX, shell: '/usr/bin/nu', shellIsSh: false }, gitBash: { ...WINDOWS, outerShell: 'git-bash', outerShellPath: 'C:\\Program Files\\Git\\bin\\bash.exe' }, pwshOld: { ...WINDOWS, outerShell: 'pwsh' }, notAdded: undefined } as const
type Where = keyof typeof WHERE

/** The tab's standing: new; its config with a session left under tmux;
 *  restored with no mark of the helper; this run's earlier start on the old path. */
const STANDING: Record<'new' | 'leftUnderTmux' | 'restored' | 'thisRun', PersistentStanding | undefined> = {
  new: undefined,
  leftUnderTmux: { marked: false, sessionUnderTmux: false, configUnderTmux: true },
  restored: { marked: false, sessionUnderTmux: false, restoredUnmarked: true, configUnderTmux: false },
  thisRun: { marked: false, sessionUnderTmux: true, configUnderTmux: false },
}
type Standing = keyof typeof STANDING
type Kind = 'cli' | 'terminal' | 'second'
/** `containerStep` (2.1.3-beta.39, lane CPC39): through the helper placed in a container, after the config's own command ran on the machine as a step of its own. */
type Outcome = 'helper' | 'readShell' | 'containerStep' | RemoteRouteReason

interface Row { shape: SavedName; kind: Kind; where: Where; want: Outcome; standing?: Standing; oldSsh?: true; noProgram?: true }
const r = (shape: SavedName, kind: Kind, where: Where, want: Outcome, more: { standing?: Standing; oldSsh?: true; noProgram?: true } = {}): Row => ({ shape, kind, where, want, ...more })

/** By hand. */
const ROWS: Row[] = [
  // Plain SSH and SSH Persistent, key or saved password, on each system the page adds.
  r('key', 'cli', 'linux', 'helper'), r('key', 'cli', 'mac', 'helper'), r('winOs', 'cli', 'windows', 'helper'),
  r('persistent', 'cli', 'linux', 'helper'), r('persistent', 'cli', 'mac', 'helper'), r('persistentChosen', 'cli', 'linux', 'helper'),
  r('password', 'cli', 'linux', 'helper'), r('password', 'cli', 'mac', 'helper'),
  r('key', 'terminal', 'linux', 'helper'), r('key', 'second', 'linux', 'helper'), r('winOs', 'terminal', 'windows', 'helper'),
  r('cd', 'cli', 'linux', 'helper'), r('winCd', 'cli', 'windows', 'helper'),
  r('sudoNamed', 'cli', 'linux', 'helper'), r('sudoScript', 'cli', 'linux', 'helper'), r('winSudo', 'cli', 'windows', 'helper'),
  // NOT-YET shapes: the machine is added; Terminal only (and the partner) through the helper; the CLI on today's code, named on the tab.
  // 2.1.3-beta.39 (containers under machines): a container tab, a CLI tab (either assistant) and a Terminal only tab alike, goes through the helper placed in the container, on a Linux machine, a Mac and (PR 4: Docker Desktop, Linux containers) a Windows machine.
  r('docker', 'cli', 'linux', 'helper'), r('dockerSudo', 'cli', 'linux', 'helper'), r('runtime', 'cli', 'linux', 'helper'),
  r('docker', 'terminal', 'linux', 'helper'), r('dockerSudo', 'terminal', 'linux', 'helper'), r('runtime', 'terminal', 'linux', 'helper'),
  r('runtime', 'second', 'linux', 'helper'), r('docker', 'cli', 'mac', 'helper'), r('runtime', 'cli', 'mac', 'helper'),
  r('runtime', 'terminal', 'windows', 'helper'), r('runtime', 'cli', 'windows', 'helper'),
  // A container Runtime beside a command of its own (2.1.2's prep): through the helper placed in the container, the command first, on the machine, as a step of its own
  // (2.1.3-beta.39, lane CPC39), on a Linux machine (its login shell bash, zsh or ksh), a Mac and a Windows machine.
  r('runtimeCmd', 'cli', 'linux', 'containerStep'), r('runtimeCmd', 'terminal', 'linux', 'containerStep'), r('runtimeCmd', 'second', 'linux', 'containerStep'),
  r('runtimeCmd', 'cli', 'zsh', 'containerStep'), r('runtimeCmd', 'cli', 'ksh', 'containerStep'),
  r('runtimeCmd', 'cli', 'mac', 'containerStep'), r('runtimeCmd', 'cli', 'windows', 'containerStep'), r('runtimeCmd', 'cli', 'notAdded', 'notAdded'),
  // 2.1.3-beta.39 (lane LEG39, PR 2): a login shell outside the sh family runs a command through the helper (fish and the csh family
  // by wrappers of their own, any other through the machine's sh), a container config's command as the step in that shell.
  r('runtimeCmd', 'cli', 'fish', 'containerStep'), r('runtimeCmd', 'cli', 'tcsh', 'containerStep'), r('runtimeCmd', 'cli', 'nu', 'containerStep'),
  r('cd', 'cli', 'fish', 'helper'), r('cd', 'terminal', 'fish', 'helper'), r('cd', 'second', 'fish', 'helper'),
  r('cd', 'cli', 'tcsh', 'helper'), r('cd', 'terminal', 'tcsh', 'helper'), r('cd', 'cli', 'nu', 'helper'),
  // 2.1.3-beta.39 (lane LEG39, PR 3): the four Windows post-connect shapes are lifted onto the helper. A record that names no ssh
  // shell this build runs a command in is read first (readShell), then the tab starts again; every other shape just starts.
  r('winCd', 'cli', 'pwshOld', 'readShell'), r('winCd', 'terminal', 'pwshOld', 'readShell'), r('winCd', 'second', 'pwshOld', 'readShell'),
  r('winCd', 'cli', 'gitBash', 'helper'), r('winCd', 'terminal', 'gitBash', 'helper'), r('winCd', 'second', 'gitBash', 'helper'),
  r('cmdRem', 'cli', 'windows', 'helper'), r('cmdRem', 'terminal', 'windows', 'helper'), r('cmdRem', 'second', 'windows', 'helper'),
  r('percent', 'cli', 'windows', 'helper'), r('percent', 'terminal', 'windows', 'helper'), r('percent', 'second', 'windows', 'helper'),
  // 2.1.3-beta.39 (lane LEG39, PR 4): a command that opens a shell of another user is refused (Opens a shell, Edit config); one that ends in a shell of the same user (nix develop) has the CLI start inside it.
  r('opens', 'cli', 'linux', 'postCommandOpens'), r('opens', 'terminal', 'linux', 'helper'),
  r('nixDevelop', 'cli', 'linux', 'helper'), r('nixDevelop', 'terminal', 'linux', 'helper'), r('nixDevelop', 'second', 'linux', 'helper'),
  // 2.1.3-beta.39 (lane LEG39, PR 5): a password sign-in the app cannot run starts nothing and says its state: Update ssh (the ssh is older than 8.4 where the older askpass rule is not used: a Windows ssh, not probed), or No password sign-in.
  r('password', 'cli', 'linux', 'oldSsh', { oldSsh: true }), r('password', 'terminal', 'linux', 'oldSsh', { oldSsh: true }), r('password', 'second', 'linux', 'oldSsh', { oldSsh: true }),
  r('password', 'cli', 'linux', 'password', { noProgram: true }), r('password', 'terminal', 'linux', 'password', { noProgram: true }), r('password', 'second', 'linux', 'password', { noProgram: true }),
  // A runtime the app does not compose: refused, its config to edit.
  r('runtimeBad', 'cli', 'linux', 'containerUnread'),
  // Skipped, not reached, refused on the page: Needs helper with Install.
  r('key', 'cli', 'notAdded', 'notAdded'), r('persistent', 'cli', 'notAdded', 'notAdded'), r('password', 'cli', 'notAdded', 'notAdded'),
  r('winOs', 'cli', 'notAdded', 'notAdded'), r('docker', 'cli', 'notAdded', 'notAdded'), r('key', 'terminal', 'notAdded', 'notAdded'),
  // A session left under tmux: attached to through the helper, not kept, until it is ended (the page's End; the tab's own).
  r('persistent', 'cli', 'linux', 'configUnderTmux', { standing: 'leftUnderTmux' }),
  r('persistent', 'cli', 'linux', 'restoredUnmarked', { standing: 'restored' }),
  r('persistent', 'cli', 'linux', 'sessionUnderTmux', { standing: 'thisRun' }),
  // Ended: the next start goes through the helper.
  r('persistent', 'cli', 'linux', 'helper', { standing: 'new' }),
]

function outcome(row: Row): Outcome {
  const s = SAVED[row.shape]
  const ssh = savedSshOf('cfg1', {
    configs: () => [{ id: 'cfg1', label: 'Box', sessionType: 'ssh', sshConfig: s.cfg }],
    saved: (key) => (key === 'cfg1' ? s.password === true : key === 'cfg1_sudo' ? s.sudo === true : false),
    systems: () => [],
  })
  if (!ssh) throw new Error(`${row.shape}: no SSH block`)
  const standing = STANDING[row.standing ?? 'new']
  const input: RouteInput = {
    platform: 'win32', ssh, machine: WHERE[row.where], bundledSha256: () => SHA,
    shellOnly: row.kind === 'terminal',
    ...(standing ? { standing } : {}),
    ...(row.kind === 'second' ? { helperOnly: true } : {}),
    passwordSignIn: row.oldSsh ? ASKPASS_TEXT.oldSsh([8, 1]) : row.noProgram ? ASKPASS_TEXT.noProgram : null,
    ...(row.oldSsh ? { oldSsh: true as const } : {}),
  }
  const route = routeSshTab(input)
  return route.via === 'helper' ? (route.tmux?.reason ?? (route.readShell ? 'readShell' : route.step ? 'containerStep' : 'helper')) : route.reason
}

describe('every config type after the page, by hand', () => {
  it.each(ROWS.map((row) => [`${row.shape} ${row.kind} on ${row.where}${row.standing ? ` (${row.standing})` : ''}${row.oldSsh ? ' (ssh older than 8.4)' : row.noProgram ? ' (no helper program)' : ''}`, row] as const))('%s', (_label, row) => {
    expect(outcome(row)).toBe(row.want)
  })

  it('a shape of the list with no row fails', () => {
    const shown = new Set(ROWS.map((row) => row.shape))
    expect(Object.keys(SAVED).filter((s) => !shown.has(s as SavedName))).toEqual([])
  })

  it('a shape of a seed with no row fails (every seed config\'s shape is in the table)', () => {
    const shown = new Set(ROWS.map((row) => row.shape))
    expect(Object.entries(SEED_SSH).filter(([, s]) => !shown.has(s.shape)).map(([id]) => id)).toEqual([])
  })

  // The list is empty (LEG39, PR 4 and PR 5): this holds for any key that is put on it again.
  it('every NOT-YET reason is some row\'s outcome, and says the usual path', () => {
    const got = new Set(ROWS.map((row) => row.want))
    expect(REMOTE_NOT_YET.filter((k) => !got.has(k))).toEqual([])
    for (const k of REMOTE_NOT_YET) expect(REMOTE_ROUTE_STATES[k]).toEqual({ state: 'Usual SSH path', action: null })
  })

  it('the NOT-YET list by hand: each of its shapes reads NOT YET, never as through the helper', () => {
    // 2.1.3-beta.39 (lane LEG39, PR 4 and PR 5): postCommandOpens is refused (it starts nothing) and password starts nothing or goes through the helper, so the list is empty.
    const notYet: string[] = []
    expect([...REMOTE_NOT_YET].sort()).toEqual(notYet)
    for (const row of ROWS) if (notYet.includes(row.want)) expect(REMOTE_ROUTE_REASONS[row.want as RemoteRouteReason].class, row.shape).toBe('notYet')
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): lifted. Nothing starts: the state and its one action are the tab's.
  it('a password sign-in the app cannot run is lifted: of the machine class, with No password sign-in and Edit config, or Update ssh and Check', () => {
    expect(REMOTE_ROUTE_REASONS.password).toEqual({ class: 'machine' })
    expect(REMOTE_ROUTE_REASONS.oldSsh).toEqual({ class: 'machine' })
    expect(REMOTE_ROUTE_STATES.password).toEqual({ state: 'No password sign-in', action: 'editConfig' })
    expect(REMOTE_ROUTE_STATES.oldSsh).toEqual({ state: 'Update ssh', action: 'check' })
  })

  it('the three tmux keys are lifted: of the helper class with no lift, their tab says Under tmux with End (the page\'s End ends such a session too)', () => {
    for (const k of ['sessionUnderTmux', 'restoredUnmarked', 'configUnderTmux'] as const) {
      expect(REMOTE_ROUTE_REASONS[k]).toEqual({ class: 'helper' })
      expect(REMOTE_ROUTE_STATES[k]).toEqual({ state: 'Under tmux', action: 'end' })
    }
  })

  it('a machine the page did not add says Needs helper, with Install', () => {
    expect(REMOTE_ROUTE_STATES.notAdded).toEqual({ state: 'Needs helper', action: 'install' })
  })
})

describe('the accounts, as before the page: it signs nothing in', () => {
  const accounts = (state: 'signed-in-here' | 'machine-own' | 'not-signed-in'): HostMachineAccounts => ({
    did: LINUX.did, readAt: 1, ok: true, own: null, others: [],
    accounts: [{ profileId: 'prof-a', state, facts: null, folder: state === 'signed-in-here' }],
  } as HostMachineAccounts)
  const profiles = [{ id: 'prof-a', name: 'Work' }]

  it('tied to an account signed in there: its folder', () => {
    expect(accountBinding(accounts('signed-in-here'), 'prof-a', LINUX, 'Box', profiles)).toMatchObject({ via: 'folder' })
  })

  it('tied to the account that is the machine\'s own sign-in: the machine\'s own folder', () => {
    expect(accountBinding(accounts('machine-own'), 'prof-a', LINUX, 'Box', profiles)).toEqual({ via: 'own' })
  })

  it('tied to an account not signed in there: nothing starts, and the tab says why', () => {
    const b = accountBinding(accounts('not-signed-in'), 'prof-a', LINUX, 'Box', profiles)
    expect(b).toMatchObject({ refused: { state: 'not-signed-in', profileId: 'prof-a' } })
  })

  it('tied to no account: no account reaches the start, so it runs on the machine\'s own sign-in (each seed config, by its fields)', () => {
    const claude = {} as Parameters<typeof tabAccountId>[0]
    for (const name of ['stable-2.1.2', 'beta-latest'] as const) {
      const configs = JSON.parse(seedFolder(name)['configs.json']!) as Array<{ id: string; sessionType?: string; profileId?: string }>
      const ssh = configs.filter((c) => c.sessionType === 'ssh')
      // The seeds hold both: one config tied to an account, and the rest tied to none.
      expect(ssh.filter((c) => c.profileId).map((c) => c.id), name).toEqual(['cfg-l1-key'])
      for (const c of ssh) expect(tabAccountId(claude, c), `${name} ${c.id}`).toBe(c.profileId ?? undefined)
    }
    expect(tabAccountId(claude, {})).toBeUndefined()
  })

  it('the refusal\'s state and action on the tab, from the closed map: Not signed in, with Sign in', () => {
    const b = accountBinding(accounts('not-signed-in'), 'prof-a', LINUX, 'Box', profiles)
    if (!('refused' in b) || 'stopped' in b.refused) throw new Error('not refused')
    const words = ACCOUNT_STATE_WORDS[b.refused.state]
    expect(words.label).toBe('Not signed in')
    expect(words.action.dialog).toBe('sign-in')
    expect(ACCOUNT_ACTION_WORDS[words.action.dialog!]).toBe('Sign in')
    expect(b.refused.text).toContain('started nothing')
  })

  it('the Feature Guide\'s known issue says the same: such a config starts nothing after the update, with Sign in; one tied to no account runs on the machine\'s own sign-in', () => {
    const issues = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n').split('\n').filter((l) => l.startsWith('The update\'s Machines page (from 2.1.3-beta.38): Install adds the machine'))
    expect(issues).toHaveLength(1)
    const [issue] = issues
    expect(issue).toContain('starts nothing after the update')
    expect(issue).toContain(ACCOUNT_ACTION_WORDS['sign-in'])
    expect(issue).toContain('machine\'s own sign-in')
    expect(issue).not.toMatch(/as it did before the update/)
  })
})
