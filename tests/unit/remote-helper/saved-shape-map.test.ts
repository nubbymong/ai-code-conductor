/**
 * The remote cutover (2.1.3-beta.38, lane CUT38): every saved SSH shape,
 * mapped by one table. Each row is a saved config as the app stores it
 * (and as 2.1.2 stored it: a legacy docker post-connect command, no
 * Connection saved), a tab kind, a machine and the tab's standing, with its
 * outcome written BY HAND: through the session helper (its holder's kind,
 * anchored, no re-attach, another helper to update first), nothing started
 * (its reason), or a start on the old path (its reason).
 *
 * The saved config goes through main's own reader (update-handover.ts
 * savedSshOf: the block a tab's start is bound to), then the real
 * routeSshTab. Rows that start nothing or start on the old path are started
 * too, through remoteHelperPty with stand-in deps: the old path is a null
 * answer, nothing started is a note, and neither makes an exec (a machine
 * that is not added is never connected to).
 *
 * The shapes come from tests/live/master-connectivity-cases.csv by the rule
 * tests/live/seed-matrix-configs.mjs uses (Standard or Tmux, key or
 * password, a container with or without sudo, a Windows, Mac or Linux
 * host), the cases of the route tests, and the legacy forms.
 *
 * PURE but for remoteHelperPty's stand-in deps: no machine, no process.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperFlowState, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { HELPER_ONLY_WHY, ROUTE_WHY, routeSshTab, type PersistentStanding, type Route, type RouteInput } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { ASKPASS_TEXT } from '../../../src/main/remote-helper/askpass'
import { savedSshOf } from '../../../src/main/update-handover'
import { partnerSshOf } from '../../../src/shared/multi-spawn-rule'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { REMOTE_NOT_YET, REMOTE_ROUTE_REASONS, type RemoteRouteReason } from '../../../src/shared/remote-machines'
import { SAVED, type Saved, type SavedName } from '../../fixtures/upgrade/shapes'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh } from './fake-ssh'

type Key = keyof typeof ROUTE_WHY

// ── The saved configs, as configs.json keeps them ───────────────────────────

// The shapes live in one list with the upgrade migration's seeds (tests/fixtures/upgrade/shapes.ts).

/** The block a tab's start is bound to, by main's own reader. */
function sshOf(name: SavedName): SSHOptions {
  const s: Saved = SAVED[name]
  const ssh = savedSshOf('cfg1', {
    configs: () => [{ id: 'cfg1', label: 'Box', sessionType: 'ssh', sshConfig: s.cfg }],
    saved: (key) => (key === 'cfg1' ? s.password === true : key === 'cfg1_sudo' ? s.sudo === true : false),
    systems: () => [],
  })
  if (!ssh) throw new Error(`${name}: no SSH block`)
  return ssh
}

// ── The machines ────────────────────────────────────────────────────────────

const SHA = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const WINDOWS: RemoteMachineRecord = {
  ...LINUX, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', logind: undefined,
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows', local: 'C:\\Users\\dev\\AppData\\Local\\aicc',
}

interface MachineCase {
  record: RemoteMachineRecord | undefined
  /** This build carries a helper for it. */
  bundled?: false
  /** Its helper update failed for this start (index.ts gives it only to a tab not kept and not helper-only). */
  updateFailed?: true
  /** This run read its ssh shell already (index.ts: helper-update.ts shellReadThisRun). */
  shellRead?: true
}

const MACHINES = {
  /** Not added on the Machines page. */
  none: { record: undefined },
  /** Linux, logind does not end the user's processes at logout. */
  linuxOff: { record: LINUX },
  /** Linux, logind ends them. */
  linuxOn: { record: { ...LINUX, logind: { kill: 'yes', exclude: 'root', linger: 'no' } } },
  /** Linux, logind gave the Check no answer. */
  linuxUnread: { record: { ...LINUX, logind: { kill: '', exclude: '', linger: '' } } },
  /** Linux, a record no Check of this build wrote (no logind read). */
  linuxUnknown: { record: { ...LINUX, logind: undefined } },
  /** Linux, zsh as the login shell (2.1.3-beta.39, lane CPC39: a container config's command runs in it as a step). */
  zsh: { record: { ...LINUX, shell: '/usr/bin/zsh' } },
  /** Linux, ksh as the login shell. */
  ksh: { record: { ...LINUX, shell: '/usr/bin/ksh' } },
  /** Linux, fish as the login shell (2.1.3-beta.39, lane LEG39 PR 2: a post-connect command runs in it through the helper). */
  fish: { record: { ...LINUX, shell: '/usr/bin/fish', shellIsSh: false } },
  /** Linux, tcsh as the login shell (the csh family: its own wrapper). */
  tcsh: { record: { ...LINUX, shell: '/bin/tcsh', shellIsSh: false } },
  /** Linux, a login shell outside sh, fish and the csh family (the machine's sh runs the command). */
  nu: { record: { ...LINUX, shell: '/usr/bin/nu', shellIsSh: false } },
  /** macOS. */
  mac: { record: { ...LINUX, os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', logind: undefined } },
  /** Windows, cmd.exe, a holder outlives its connection. */
  winCmd: { record: WINDOWS },
  /** Windows, cmd.exe, a holder ends with its connection. */
  winCmdOn: { record: { ...WINDOWS, jobReading: undefined } },
  /** Windows PowerShell. */
  winPs: { record: { ...WINDOWS, outerShell: 'powershell' } },
  /** PowerShell 7, its program kept. */
  winPwsh: { record: { ...WINDOWS, outerShell: 'pwsh', outerShellPath: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' } },
  /** PowerShell 7 on a record of an earlier build (its program not kept). */
  winPwshOld: { record: { ...WINDOWS, outerShell: 'pwsh' } },
  /** The same, read once this run and still not named (2.1.3-beta.39, LEG39 PR 3). */
  winPwshOldRead: { record: { ...WINDOWS, outerShell: 'pwsh' }, shellRead: true },
  /** Git Bash. */
  winGitBash: { record: { ...WINDOWS, outerShell: 'git-bash', outerShellPath: 'C:\\Program Files\\Git\\bin\\bash.exe' } },
  /** A Check that failed. */
  failed: { record: { ...LINUX, check: { at: 1, ok: false, detail: 'the self-test failed' } } },
  /** Not reachable at its last Check, this build's helper there. */
  unreachable: { record: { ...LINUX, check: { at: 1, ok: false, unreachable: true } } },
  /** Not reachable at its last Check, another helper there. */
  unreachableOther: { record: { ...LINUX, check: { at: 1, ok: false, unreachable: true }, helper: { ...LINUX.helper, sha256: OTHER } } },
  /** No helper in this build for its system. */
  noBuild: { record: LINUX, bundled: false },
  /** Another helper file there: updated first. */
  otherHelper: { record: { ...LINUX, helper: { ...LINUX.helper, sha256: OTHER } } },
  /** Another helper file there, and its update failed. */
  otherFailed: { record: { ...LINUX, helper: { ...LINUX.helper, sha256: OTHER } }, updateFailed: true },
} satisfies Record<string, MachineCase>
type MachineName = keyof typeof MACHINES

// ── The tab kinds and standings ─────────────────────────────────────────────

/** `cli`: a Claude Code tab. `second`: the other assistant's tab, whose
 *  provider runs on another machine through the session helper only.
 *  `terminal`: a Terminal only tab. `partner`: the partner terminal beside
 *  any SSH tab. `signIn`: a sign-in tab (Sign in on this machine). */
type Kind = 'cli' | 'second' | 'terminal' | 'partner' | 'signIn'

const STANDINGS = {
  new: undefined,
  kept: { marked: true, sessionUnderTmux: false, configUnderTmux: false },
  tmux: { marked: false, sessionUnderTmux: true, configUnderTmux: false },
  restored: { marked: false, sessionUnderTmux: false, restoredUnmarked: true, configUnderTmux: false },
  cfgTmux: { marked: false, sessionUnderTmux: false, configUnderTmux: true },
} satisfies Record<string, PersistentStanding | undefined>
type StandingName = keyof typeof STANDINGS

/** How the app can sign in with a saved password now: `ok` (it can),
 *  `app` (its own problem: no helper program), `oldSsh` (its ssh is older than
 *  8.4 where the older askpass rule is not used: a Windows ssh, not probed), `config` (the saved
 *  password's own: none saved on this computer), `absent` (no password
 *  sign-in plugged in at all). */
type PasswordCase = 'ok' | 'app' | 'oldSsh' | 'config' | 'absent'

// ── The outcomes ────────────────────────────────────────────────────────────

type Want =
  | { via: 'helper'; kind: 'away' | 'until-ended'; anchored?: true; noReattach?: true; otherHelper?: true; readShell?: true; tmux?: Key; container?: string; step?: string }
  | { via: 'today'; reason: Key }
  | { via: 'nothing'; reason: Key }

const H = (kind: 'away' | 'until-ended', more: { anchored?: true; noReattach?: true; otherHelper?: true; readShell?: true; tmux?: Key; container?: string; step?: string } = {}): Want => ({ via: 'helper', kind, ...more })
/** 2.1.3-beta.39 (lane CPC39): a tab in container `name` whose config's own command runs first on the machine, as a step in `shell` (`+anchored`: where logind ends processes at logout). */
const STEP = (name: string, shell: string, more: { otherHelper?: true } = {}): Want => H('away', { container: name, step: shell, ...more })
/** 2.1.3-beta.39 (lane LEG39, PR 1): a session under tmux, attached to through the helper, not kept. */
const TMUX = (tmux: Key, more: { anchored?: true; otherHelper?: true } = {}): Want => H('away', { noReattach: true, tmux, ...more })
const NONE = (reason: Key): Want => ({ via: 'nothing', reason })

interface Row {
  saved: SavedName
  kind: Kind
  machine: MachineName
  standing?: StandingName
  password?: PasswordCase
  want: Want
}

const r = (saved: SavedName, kind: Kind, machine: MachineName, want: Want, more: { standing?: StandingName; password?: PasswordCase } = {}): Row => ({ saved, kind, machine, want, ...more })

/** Every row, its outcome written by hand. */
const ROWS: Row[] = [
  // The machine's own state, a Standard key config.
  r('key', 'cli', 'none', NONE('notAdded')),
  r('key', 'cli', 'failed', NONE('notChecked')),
  r('key', 'cli', 'unreachable', NONE('notChecked')),
  r('key', 'cli', 'unreachableOther', H('away', { otherHelper: true })),
  r('key', 'cli', 'noBuild', NONE('noHelper')),
  r('key', 'cli', 'otherHelper', H('away', { otherHelper: true })),
  r('key', 'cli', 'otherFailed', NONE('oldHelper')),
  r('key', 'cli', 'linuxOff', H('away')),
  r('key', 'cli', 'linuxOn', H('away', { anchored: true })),
  r('key', 'cli', 'linuxUnread', H('away')),
  r('key', 'cli', 'linuxUnknown', H('away')),
  r('key', 'cli', 'mac', H('away')),
  r('key', 'cli', 'winCmd', H('away')),
  r('key', 'cli', 'winCmdOn', H('away', { anchored: true })),
  r('key', 'second', 'none', NONE('notAdded')),
  r('key', 'second', 'failed', NONE('notChecked')),
  r('key', 'second', 'noBuild', NONE('noHelper')),
  r('key', 'second', 'otherFailed', H('away', { otherHelper: true })),
  r('key', 'second', 'linuxOff', H('away')),
  r('key', 'terminal', 'none', NONE('notAdded')),
  r('key', 'terminal', 'failed', NONE('notChecked')),
  r('key', 'terminal', 'linuxOff', H('away')),
  r('key', 'partner', 'none', NONE('notAdded')),
  r('key', 'partner', 'linuxOff', H('away')),
  r('key', 'signIn', 'none', NONE('notAdded')),
  r('key', 'signIn', 'noBuild', NONE('noHelper')),
  r('key', 'signIn', 'linuxOff', H('away')),
  r('winOs', 'cli', 'none', NONE('notAdded')),
  r('winOs', 'cli', 'winCmd', H('away')),

  // SSH Persistent: logind, the tmux standing, a kept tab.
  r('persistent', 'cli', 'linuxOff', H('until-ended')),
  r('persistentChosen', 'cli', 'linuxOff', H('until-ended')),
  r('persistent', 'cli', 'linuxOn', H('away', { anchored: true, noReattach: true })),
  r('persistent', 'cli', 'linuxUnread', H('away', { noReattach: true })),
  r('persistent', 'cli', 'linuxUnknown', NONE('cleanUpUnknown')),
  r('persistent', 'cli', 'mac', H('until-ended')),
  r('persistent', 'cli', 'winCmd', H('until-ended')),
  r('persistent', 'cli', 'winCmdOn', H('away', { anchored: true, noReattach: true })),
  r('persistent', 'cli', 'none', NONE('notAdded')),
  r('persistent', 'cli', 'failed', NONE('notChecked')),
  // 2.1.3-beta.39 (lane LEG39, PR 1): a session under tmux is attached to through the helper, not kept.
  r('persistent', 'cli', 'linuxOff', TMUX('sessionUnderTmux'), { standing: 'tmux' }),
  r('persistent', 'cli', 'linuxOff', TMUX('restoredUnmarked'), { standing: 'restored' }),
  r('persistent', 'cli', 'linuxOn', H('away', { anchored: true, noReattach: true }), { standing: 'restored' }),
  r('persistent', 'cli', 'linuxOff', TMUX('configUnderTmux'), { standing: 'cfgTmux' }),
  r('persistent', 'cli', 'linuxOn', TMUX('sessionUnderTmux', { anchored: true }), { standing: 'tmux' }),
  r('persistent', 'cli', 'linuxOn', TMUX('configUnderTmux', { anchored: true }), { standing: 'cfgTmux' }),
  r('persistent', 'cli', 'linuxUnread', TMUX('restoredUnmarked'), { standing: 'restored' }),
  r('persistent', 'cli', 'linuxUnknown', TMUX('configUnderTmux'), { standing: 'cfgTmux' }),
  r('persistent', 'cli', 'mac', TMUX('sessionUnderTmux'), { standing: 'tmux' }),
  r('persistent', 'cli', 'otherHelper', TMUX('configUnderTmux', { otherHelper: true }), { standing: 'cfgTmux' }),
  // A Windows machine has no tmux: no standing holds a tab there.
  r('persistent', 'cli', 'winCmd', H('until-ended'), { standing: 'tmux' }),
  r('persistent', 'cli', 'none', NONE('notAdded'), { standing: 'cfgTmux' }),
  r('persistent', 'cli', 'linuxOff', H('until-ended'), { standing: 'kept' }),
  r('persistent', 'cli', 'linuxUnread', H('until-ended'), { standing: 'kept' }),
  r('persistent', 'cli', 'otherHelper', H('until-ended', { otherHelper: true }), { standing: 'kept' }),
  r('persistent', 'cli', 'otherFailed', H('until-ended', { otherHelper: true }), { standing: 'kept' }),
  r('persistent', 'cli', 'failed', NONE('notChecked'), { standing: 'kept' }),
  r('persistent', 'cli', 'none', NONE('notAdded'), { standing: 'kept' }),
  r('persistent', 'cli', 'noBuild', NONE('noHelper'), { standing: 'kept' }),
  r('persistent', 'second', 'linuxUnread', H('away', { noReattach: true })),
  r('persistent', 'second', 'linuxUnknown', NONE('cleanUpUnknown')),
  r('persistent', 'second', 'linuxOff', H('until-ended'), { standing: 'tmux' }),
  r('persistent', 'second', 'linuxOff', H('until-ended'), { standing: 'restored' }),
  r('persistent', 'second', 'linuxOff', H('until-ended'), { standing: 'cfgTmux' }),
  r('persistent', 'terminal', 'linuxUnread', H('away')),
  r('persistent', 'terminal', 'linuxUnknown', H('away')),
  r('persistent', 'partner', 'linuxOn', H('away', { anchored: true })),
  r('persistent', 'signIn', 'linuxUnread', H('away')),
  r('persistent', 'signIn', 'linuxUnknown', H('away')),

  // Password sign-in.
  r('password', 'cli', 'linuxOff', H('away'), { password: 'ok' }),
  // 2.1.3-beta.39 (lane LEG39, PR 5): lifted. The app's own problem starts nothing (No password sign-in), and the ssh's version has its own state (Update ssh).
  r('password', 'cli', 'linuxOff', NONE('password'), { password: 'app' }),
  r('password', 'cli', 'linuxOff', NONE('oldSsh'), { password: 'oldSsh' }),
  r('password', 'cli', 'linuxOff', NONE('passwordSaved'), { password: 'config' }),
  r('password', 'cli', 'linuxOff', NONE('password'), { password: 'absent' }),
  r('password', 'cli', 'none', NONE('notAdded'), { password: 'ok' }),
  r('password', 'second', 'linuxOff', NONE('password'), { password: 'app' }),
  r('password', 'second', 'linuxOff', NONE('oldSsh'), { password: 'oldSsh' }),
  r('password', 'second', 'linuxOff', NONE('passwordSaved'), { password: 'config' }),
  r('password', 'terminal', 'linuxOff', NONE('password'), { password: 'app' }),
  r('password', 'terminal', 'linuxOff', NONE('oldSsh'), { password: 'oldSsh' }),
  r('password', 'terminal', 'linuxOff', NONE('passwordSaved'), { password: 'config' }),
  r('password', 'signIn', 'linuxOff', NONE('password'), { password: 'app' }),
  r('password', 'signIn', 'linuxOff', NONE('oldSsh'), { password: 'oldSsh' }),

  // A post-connect command.
  r('cd', 'cli', 'linuxOff', H('away')),
  r('cd', 'cli', 'mac', H('away')),
  // 2.1.3-beta.39 (lane LEG39, PR 2): a login shell outside the sh family runs the command through the helper, each kind of tab on each kind of shell.
  r('cd', 'cli', 'fish', H('away')),
  r('cd', 'terminal', 'fish', H('away')),
  r('cd', 'second', 'fish', H('away')),
  r('cd', 'signIn', 'fish', H('away')),
  r('cd', 'cli', 'tcsh', H('away')),
  r('cd', 'terminal', 'tcsh', H('away')),
  r('cd', 'second', 'tcsh', H('away')),
  r('cd', 'cli', 'nu', H('away')),
  r('cd', 'terminal', 'nu', H('away')),
  r('cd', 'second', 'nu', H('away')),
  r('winCd', 'cli', 'winCmd', H('away')),
  r('winCd', 'cli', 'winPs', H('away')),
  r('winCd', 'cli', 'winPwsh', H('away')),
  // 2.1.3-beta.39 (lane LEG39, PR 3): the four Windows post-connect shapes are on the helper. A record whose ssh shell this build
  // does not name is read first (readShell), and Shell not supported once it was read this run and still names none.
  r('winCd', 'cli', 'winPwshOld', H('away', { readShell: true })),
  r('winCd', 'second', 'winPwshOld', H('away', { readShell: true })),
  r('winCd', 'terminal', 'winPwshOld', H('away', { readShell: true })),
  r('winCd', 'cli', 'winPwshOldRead', NONE('windowsShell')),
  r('winCd', 'second', 'winPwshOldRead', NONE('windowsShell')),
  r('winCd', 'terminal', 'winPwshOldRead', NONE('windowsShell')),
  r('winCd', 'cli', 'winGitBash', H('away')),
  r('winCd', 'second', 'winGitBash', H('away')),
  r('winCd', 'terminal', 'winGitBash', H('away')),
  r('cmdRem', 'cli', 'winCmd', H('away')),
  r('cmdRem', 'second', 'winCmd', H('away')),
  r('cmdRem', 'terminal', 'winCmd', H('away')),
  r('percent', 'cli', 'winCmd', H('away')),
  r('percent', 'terminal', 'winCmd', H('away')),
  r('percent', 'second', 'winCmd', H('away')),
  r('percent', 'cli', 'winPs', H('away')),
  r('opens', 'cli', 'linuxOff', NONE('postCommandOpens')),
  r('opens', 'second', 'linuxOff', NONE('postCommandOpens')),
  r('opens', 'terminal', 'linuxOff', H('away')),
  r('opens', 'signIn', 'linuxOff', H('away')),
  // 2.1.3-beta.39 (lane LEG39, PR 4): a command that ends in a shell of the same user has the CLI start inside it, for each assistant.
  r('nixDevelop', 'cli', 'linuxOff', H('away')),
  r('nixDevelop', 'second', 'linuxOff', H('away')),
  r('nixDevelop', 'terminal', 'linuxOff', H('away')),
  r('nixDevelop', 'signIn', 'linuxOff', H('away')),
  r('nixDevelop', 'cli', 'linuxOn', H('away', { anchored: true })),
  r('nixDevelop', 'cli', 'mac', H('away')),
  // A login shell outside the sh family (PR 2) with a command that opens a shell: where an sh runs the command (any login shell but fish and the csh
  // family: nu here, the machine's own sh) a shell of the table is carried as on the sh family; fish and the csh family read the command as their own
  // text and have no wrapper that gives the CLI to a shell it opens, so a shell of the table is refused there as any other. A Terminal only tab's command is not read.
  r('nixDevelop', 'cli', 'fish', NONE('postCommandOpens')),
  r('nixDevelop', 'second', 'fish', NONE('postCommandOpens')),
  r('nixDevelop', 'terminal', 'fish', H('away')),
  r('nixDevelop', 'cli', 'tcsh', NONE('postCommandOpens')),
  r('nixDevelop', 'second', 'tcsh', NONE('postCommandOpens')),
  r('nixDevelop', 'terminal', 'tcsh', H('away')),
  r('nixDevelop', 'cli', 'nu', H('away')),
  r('nixDevelop', 'second', 'nu', H('away')),
  r('nixDevelop', 'terminal', 'nu', H('away')),
  r('opens', 'cli', 'fish', NONE('postCommandOpens')),
  r('opens', 'cli', 'tcsh', NONE('postCommandOpens')),
  r('opens', 'cli', 'nu', NONE('postCommandOpens')),

  // A saved sudo password.
  r('sudoNamed', 'cli', 'linuxOff', H('away')),
  r('sudoScript', 'cli', 'linuxOff', H('away')),
  r('sudoScript', 'terminal', 'linuxOff', H('away')),
  r('sudoScript', 'second', 'linuxOff', H('away')),
  r('winSudo', 'cli', 'winCmd', H('away')),
  r('winSudo', 'terminal', 'winCmd', H('away')),
  r('winSudo', 'second', 'winCmd', H('away')),

  // A container.
  // 2.1.3-beta.39 (containers under machines): a tab in a container, a CLI tab, the other assistant's and a Terminal only tab alike, goes
  // through the session helper placed in the container (`container` is the entry's name); a partner terminal beside it stays on the machine (its
  // ssh block has no Runtime and no command); a machine's own state still comes first; a Windows machine's container goes the same way (PR 4: Docker Desktop, Linux containers).
  r('runtime', 'cli', 'linuxOff', H('away', { container: 'web' })),
  r('runtime', 'cli', 'mac', H('away', { container: 'web' })),
  r('runtime', 'cli', 'none', NONE('notAdded')),
  r('runtime', 'cli', 'failed', NONE('notChecked')),
  r('runtime', 'cli', 'noBuild', NONE('noHelper')),
  r('runtime', 'cli', 'otherHelper', H('away', { container: 'web' })),
  r('runtime', 'cli', 'winCmd', H('away', { container: 'web' })),
  r('runtime', 'second', 'linuxOff', H('away', { container: 'web' })),
  r('runtime', 'terminal', 'linuxOff', H('away', { container: 'web' })),
  r('runtime', 'partner', 'linuxOff', H('away')),
  r('runtime', 'terminal', 'fish', H('away', { container: 'web' })),
  r('runtime', 'terminal', 'winCmd', H('away', { container: 'web' })),
  r('runtime', 'second', 'winCmd', H('away', { container: 'web' })),
  r('runtime', 'signIn', 'linuxOff', H('away')),
  // A container Runtime beside a command of its own (2.1.2's prep, which ran on the machine before the container step): 2.1.3-beta.39 (lane CPC39) runs it on the machine as a
  // step of its own, in the machine's login shell, and the tab enters the container when it succeeds; the other assistant's tab takes the same route; a partner terminal and
  // a sign-in tab are the machine's. Where logind ends processes at logout the step is anchored; the container's own holder never is. A machine with another helper file
  // is updated first (the step runs through the machine's helper); a login shell outside the sh family runs the step in itself (fish; csh and tcsh) or in the machine's own sh (any other, as nu).
  r('runtimeCmd', 'cli', 'linuxOff', STEP('web', 'sh')),
  r('runtimeCmd', 'cli', 'linuxOn', STEP('web', 'sh+anchored')),
  r('runtimeCmd', 'cli', 'zsh', STEP('web', 'sh')),
  r('runtimeCmd', 'cli', 'ksh', STEP('web', 'sh')),
  r('runtimeCmd', 'cli', 'mac', STEP('web', 'sh')),
  r('runtimeCmd', 'terminal', 'linuxOff', STEP('web', 'sh')),
  r('runtimeCmd', 'terminal', 'zsh', STEP('web', 'sh')),
  r('runtimeCmd', 'terminal', 'ksh', STEP('web', 'sh')),
  r('runtimeCmd', 'second', 'linuxOff', STEP('web', 'sh')),
  r('runtimeCmd', 'partner', 'linuxOff', H('away')),
  r('runtimeCmd', 'signIn', 'linuxOff', H('away')),
  r('runtimeCmd', 'cli', 'none', NONE('notAdded')),
  r('runtimeCmd', 'cli', 'failed', NONE('notChecked')),
  r('runtimeCmd', 'cli', 'noBuild', NONE('noHelper')),
  r('runtimeCmd', 'cli', 'otherHelper', STEP('web', 'sh', { otherHelper: true })),
  r('runtimeCmd', 'cli', 'winCmd', STEP('web', 'cmd')),
  r('runtimeCmd', 'cli', 'winPs', STEP('web', 'powershell')),
  r('runtimeCmd', 'cli', 'winPwsh', STEP('web', 'pwsh')),
  r('runtimeCmd', 'cli', 'winGitBash', STEP('web', 'git-bash')),
  r('runtimeCmd', 'cli', 'winCmdOn', STEP('web', 'cmd+anchored')),
  r('runtimeCmd', 'cli', 'winPwshOld', H('away', { readShell: true })),
  r('runtimeCmd', 'cli', 'winPwshOldRead', NONE('windowsShell')),
  r('runtimeCmd', 'cli', 'fish', STEP('web', 'fish')),
  r('runtimeCmd', 'second', 'fish', STEP('web', 'fish')),
  r('runtimeCmd', 'terminal', 'fish', STEP('web', 'fish')),
  r('runtimeCmd', 'cli', 'tcsh', STEP('web', 'csh')),
  r('runtimeCmd', 'terminal', 'tcsh', STEP('web', 'csh')),
  r('runtimeCmd', 'cli', 'nu', STEP('web', 'other')),
  r('runtimeCmd', 'terminal', 'nu', STEP('web', 'other')),
  r('runtimeBad', 'cli', 'linuxOff', NONE('containerUnread')),
  r('runtimeBad', 'terminal', 'linuxOff', NONE('containerUnread')),
  r('runtimeBad', 'second', 'linuxOff', NONE('containerUnread')),
  r('docker', 'cli', 'linuxOff', H('away', { container: 'ccc-test' })),
  r('docker', 'cli', 'mac', H('away', { container: 'ccc-test' })),
  r('docker', 'cli', 'winCmd', H('away', { container: 'ccc-test' })),
  r('docker', 'terminal', 'linuxOff', H('away', { container: 'ccc-test' })),
  r('docker', 'second', 'linuxOff', H('away', { container: 'ccc-test' })),
  r('docker', 'signIn', 'linuxOff', H('away')),
  r('docker', 'partner', 'linuxOff', H('away')),
  // The Tmux docker with sudo: a container tab is not kept by a logout, so it is never re-attached.
  r('dockerSudo', 'cli', 'linuxOff', H('away', { noReattach: true, container: 'ccc-test' })),
  r('dockerSudo', 'cli', 'linuxOff', H('away', { noReattach: true, container: 'ccc-test' }), { standing: 'kept' }),
  r('dockerSudo', 'terminal', 'linuxOff', H('away', { container: 'ccc-test' })),
  r('dockerSudo', 'cli', 'linuxOn', H('away', { noReattach: true, container: 'ccc-test' })),
]

// ── Asking the route as the app asks it ─────────────────────────────────────

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)
if (!SECOND) throw new Error('no second provider id')

/** What the app's askpass answers for a target (askpass.ts SshSignIn.problem). */
function signInOf(p: PasswordCase): { problem: (target?: unknown) => string | null; sshTooOld: () => boolean } | undefined {
  if (p === 'absent') return undefined
  const app = p === 'oldSsh' ? ASKPASS_TEXT.oldSsh([8, 1]) : p === 'app' ? ASKPASS_TEXT.noProgram : null
  return { problem: (target) => app ?? (target !== undefined && p === 'config' ? ASKPASS_TEXT.notSaved : null), sshTooOld: () => p === 'oldSsh' }
}

/** The route input for a row, as remoteHelperPty (and, for a sign-in tab, signInPty) builds it. */
function inputOf(row: Row): RouteInput {
  const m: MachineCase = MACHINES[row.machine]
  const ssh = sshOf(row.saved)
  const standing = STANDINGS[row.standing ?? 'new']
  const helperOnly = row.kind === 'second'
  const marked = standing?.marked === true
  const signIn = signInOf(row.password ?? 'ok')
  // As index.ts passwordSignInOf asks it: the app's own problem (no target), then the saved password's (its target).
  const app = signIn?.problem() ?? null
  const saved = signIn && app === null ? signIn.problem({ host: ssh.host, port: ssh.port, user: ssh.username }) : null
  const password = signIn ? { passwordSignIn: app, ...(app !== null && signIn.sshTooOld() ? { oldSsh: true as const } : {}), ...(saved !== null ? { savedPassword: saved } : {}) } : {}
  const common = { platform: 'win32' as const, machine: m.record, bundledSha256: () => (m.bundled === false ? null : SHA), ...password }
  if (row.kind === 'signIn') {
    // signInPty: as a plain SSH tab, never its post-connect command, and on the machine itself: a sign-in is the machine's account, never a container's.
    return { ...common, ssh: { ...ssh, detachable: false, postCommand: undefined, runtime: undefined, containerRef: undefined }, shellOnly: false }
  }
  return {
    ...common,
    // A partner terminal's block is the session's with no command, no Runtime, no container name and persistence off (multi-spawn-rule.ts).
    ssh: row.kind === 'partner' ? (partnerSshOf(ssh) as SSHOptions) : ssh,
    shellOnly: row.kind === 'terminal' || row.kind === 'partner',
    ...(standing ? { standing } : {}),
    ...(helperOnly ? { helperOnly: true } : {}),
    ...(m.updateFailed && !marked && !helperOnly ? { otherHelperFailed: true as const } : {}),
    ...(m.shellRead ? { shellRead: true as const } : {}),
  }
}

/** A route as a row's outcome reads it. */
function outcomeOf(route: Route, helperOnly: boolean): Want {
  if (route.via === 'helper') {
    return {
      via: 'helper',
      kind: route.kind,
      ...(route.anchored ? { anchored: true as const } : {}),
      ...(route.noReattach ? { noReattach: true as const } : {}),
      ...(route.otherHelper ? { otherHelper: true as const } : {}),
      ...(route.readShell ? { readShell: true as const } : {}),
      ...(route.tmux ? { tmux: route.tmux.reason } : {}),
      ...(route.container ? { container: route.container.entry.name } : {}),
      ...(route.step ? { step: `${route.step.shell}${route.step.anchored ? '+anchored' : ''}` } : {}),
    }
  }
  // 2.1.3-beta.38 (the remote cutover): the route carries its key; its words
  // are that key's (a helper-only tab's own where it has them), with any
  // detail after a colon.
  const words = (helperOnly ? HELPER_ONLY_WHY[route.reason] : undefined) ?? ROUTE_WHY[route.reason]
  if (route.why !== words && !route.why.startsWith(`${words}: `)) throw new Error(`a reason whose words are not its key's: ${route.reason}: ${route.why}`)
  return { via: route.via, reason: route.reason }
}

/** The outcome a sign-in tab reads: it never takes the old path, so a route that would starts nothing. */
function signInOutcome(w: Want): Want {
  return w.via === 'today' ? { via: 'nothing', reason: w.reason } : w
}

const label = (row: Row): string => `${row.saved} ${row.kind} on ${row.machine}${row.standing ? ` (${row.standing})` : ''}${row.password ? ` password ${row.password}` : ''}`

// ── The closed lists ────────────────────────────────────────────────────────

/** Reasons no route rule gives, each with why: the start gives `launch`
 *  (index.ts, a launch through the helper it could not make); and from the cutover the three the old path
 *  once took go through the helper all the same. (`windowsShell` is given from 2.1.3-beta.39, LEG39 PR 3.) */
// 2.1.3-beta.39: a container that is stopped, one the helper cannot run in and an engine that cannot be run are read at the START (container.ts),
// not by a route rule; the one Not found row waits for a saved shape that writes a container name (the Add container page, PR 3), and
// route-container-ref.test.ts has its rows.
// 2.1.3-beta.39 (lane CPC39): `containerCommandFailed` is read at the START too: the step on the machine ended with a status other than 0, so the container is not entered.
const GIVEN_BY_NO_RULE: readonly Key[] = ['launch', 'sudoNotByName', 'windowsSudo', 'cleanUpUnread', 'containerNotFound', 'containerStopped', 'containerNotSupported', 'containerNoEngine', 'containerSudo', 'containerCommandFailed']

/** The NOT-YET list, by hand, with the shape that hits each key: it can only
 *  shrink (a lane that lifts a key takes it off here and off the map). */
const NOT_YET_BY_HAND: Record<string, string> = {
  // 2.1.3-beta.39 (lane LEG39, PR 4 and PR 5): the last two keys left, so nothing is on the list: no saved shape starts on the old path from the route.
}

describe('the closed lists', () => {
  const keys = Object.keys(ROUTE_WHY) as Key[]

  it('every reason has exactly one class, and the map names no other', () => {
    expect([...keys].sort()).toEqual(Object.keys(REMOTE_ROUTE_REASONS).sort())
    for (const k of keys) expect(['machine', 'helper', 'refused', 'notYet'], k).toContain(REMOTE_ROUTE_REASONS[k as RemoteRouteReason].class)
  })

  it('every reason is the outcome of a row, or on the list of reasons no rule gives', () => {
    const outcomes = new Set(ROWS.flatMap((row) => (row.want.via === 'helper' ? (row.want.tmux ? [row.want.tmux] : []) : [row.want.reason])))
    for (const k of keys) expect(outcomes.has(k) !== GIVEN_BY_NO_RULE.includes(k), k).toBe(true)
  })

  it('the NOT-YET list is the one by hand, which is empty: no row starts on the old path, and no key ever does', () => {
    expect([...REMOTE_NOT_YET].sort()).toEqual(Object.keys(NOT_YET_BY_HAND).sort())
    // Neither of the last two is on the list: a command that opens a shell and a password sign-in the app cannot run start through the helper or start nothing.
    expect(REMOTE_NOT_YET).not.toContain('postCommandOpens')
    expect(REMOTE_NOT_YET).not.toContain('password')
    // 0 (2.1.3-beta.39, lane LEG39, PR 4 and PR 5: the last two keys left the list: `postCommandOpens` (a shell of the closed table has the CLI start inside it, any other starts nothing) and `password` (a password sign-in the app cannot run starts nothing, and says No password sign-in or Update ssh)). Before it: 1 (2.1.3-beta.39, lane LEG39, PR 4: `postCommandOpens` left the list: a shell of the closed table has the CLI start inside it, any other starts nothing). Before it: 2 (2.1.3-beta.39, lane LEG39 PR 2: `postCommandShell` left the list: a post-connect command on a login shell outside the sh family runs through the helper, in fish and the csh family by wrappers of their own, in any other through the machine's sh). Earlier: 3 (2.1.3-beta.39, lane CPC39: `containerPostCommand` left the list, a container config's own command runs on the machine as a step of its own before the container). Earlier: 4: the tmux lane took the list from 12 to 9 (its three standings left it); `container` then left it (CON39 PR 2 lifts a container tab onto the helper) and `containerPostCommand` entered it (a container config's own command keeps the usual path until its lift), so it stayed 9; `windowsContainer` then left it (CON39 PR 4 lifts a container on a Windows machine onto the helper), so it is 8; LEG39 PR 3 lifted the four Windows post-connect shapes (`windowsPostCommandShell`, `windowsGitBashCli`, `windowsCmdLine`, `windowsCmdPercent`), so it is 4.
    expect(REMOTE_NOT_YET).toHaveLength(0)
    // No row starts on the old path: nothing in the route gives that answer now (the `today` class stays in route.ts until the deletion lane).
    for (const row of ROWS) expect(row.want.via, label(row)).not.toBe('today')
  })

  // The old path's deletion waits for the NOT-YET list to be empty, so each key names the PR that lifts it ("a later step" gives it no owner).
  it('each container key on the NOT-YET list names the PR that lifts it; containerPostCommand is lifted (CPC39), and its replacement is a machine reason with a Retry', () => {
    for (const k of REMOTE_NOT_YET) {
      const lift = REMOTE_ROUTE_REASONS[k].lift ?? ''
      if (lift.startsWith('CON39:')) expect(lift, k).toMatch(/\bPR [0-9]+\b/)
    }
    expect(Object.keys(REMOTE_ROUTE_REASONS)).not.toContain('containerPostCommand')
    expect(REMOTE_ROUTE_REASONS.containerCommandFailed).toMatchObject({ class: 'machine' })
  })

  it('a reason no rule gives is never a NOT-YET one; the three the old path once took are of the helper class', () => {
    for (const k of GIVEN_BY_NO_RULE) expect(REMOTE_ROUTE_REASONS[k as RemoteRouteReason].class, k).not.toBe('notYet')
    for (const k of ['sudoNotByName', 'windowsSudo', 'cleanUpUnread'] as const) expect(REMOTE_ROUTE_REASONS[k].class, k).toBe('helper')
  })

  // 2.1.3-beta.39 (lane LEG39, PR 1): a session under tmux is attached to by the helper; the route gives these three, in its `tmux`, so each is a row's outcome.
  it('the three keys of a session under tmux are of the helper class, given by a rule (a row names each), and no row sends one to the old path', () => {
    for (const k of ['sessionUnderTmux', 'restoredUnmarked', 'configUnderTmux'] as const) {
      expect(REMOTE_ROUTE_REASONS[k].class, k).toBe('helper')
      expect(GIVEN_BY_NO_RULE, k).not.toContain(k)
      expect(ROWS.some((row) => row.want.via === 'helper' && row.want.tmux === k), k).toBe(true)
      expect(ROWS.some((row) => row.want.via !== 'helper' && row.want.reason === k), k).toBe(false)
    }
  })

  it('prints the counts by class', () => {
    const by = keys.reduce<Record<string, number>>((n, k) => ({ ...n, [REMOTE_ROUTE_REASONS[k as RemoteRouteReason].class]: (n[REMOTE_ROUTE_REASONS[k as RemoteRouteReason].class] ?? 0) + 1 }), {})
    console.log(`[saved-shape-map] reasons ${keys.length}; by class ${JSON.stringify(by)}; not yet ${REMOTE_NOT_YET.length}; given by no rule ${GIVEN_BY_NO_RULE.length}`)
    expect(keys.length).toBeGreaterThan(0)
  })
})

describe('every saved SSH shape, mapped by hand', () => {
  it.each(ROWS.map((row) => [label(row), row] as const))('%s', (_name, row) => {
    const got = outcomeOf(routeSshTab(inputOf(row)), row.kind === 'second')
    expect(row.kind === 'signIn' ? signInOutcome(got) : got).toEqual(row.want)
  })

  it('the table is not empty, and every row is a different case', () => {
    expect(ROWS.length).toBeGreaterThan(100)
    expect(new Set(ROWS.map(label)).size).toBe(ROWS.length)
  })

  it('a shape as 2.1.2 stored it has its rows (the legacy docker command, no Connection saved, the Windows remote OS)', () => {
    for (const [name, s] of Object.entries(SAVED) as Array<[SavedName, Saved]>) {
      if (s.v212) expect(ROWS.some((row) => row.saved === name), name).toBe(true)
    }
  })

  it('prints the counts', () => {
    const by = (f: (row: Row) => string): Record<string, number> => ROWS.reduce<Record<string, number>>((n, row) => ({ ...n, [f(row)]: (n[f(row)] ?? 0) + 1 }), {})
    console.log(`[saved-shape-map] rows ${ROWS.length}; by outcome ${JSON.stringify(by((row) => row.want.via))}; by kind ${JSON.stringify(by((row) => row.kind))}`)
    expect(ROWS.length).toBeGreaterThan(0)
  })
})

// ── The start itself: nothing started or the old path, with stand-in deps ──

let logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false } as never

function plugIn(row: Row): FakeSsh {
  const m: MachineCase = MACHINES[row.machine]
  const runner = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  const signIn = signInOf(row.password ?? 'ok')
  if (signIn) runner.signIn = signIn as never
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => m.record, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner,
    bundledSha256: () => (m.bundled === false ? null : SHA),
    systemPrefersDark: () => true,
    log: (line) => logs.push(line),
    registry: () => [],
  })
  return runner
}

/** The rows a start can be made for with stand-in deps alone: a new or kept
 *  tab (the tmux standings are the app's own memory of earlier starts), not
 *  a sign-in tab (its own door), not one whose update failed earlier (the
 *  update module's memory). */
const STARTED = ROWS.filter((row) => row.want.via !== 'helper' && (row.standing ?? 'new') !== 'tmux' && row.standing !== 'restored' && row.standing !== 'cfgTmux' && row.kind !== 'signIn' && MACHINES[row.machine].updateFailed !== true)

describe('the start itself: the old path is a null answer, nothing started is a note, and neither makes an exec', () => {
  beforeEach(() => {
    logs = []
    registerProvider({
      id: DEFAULT_PROVIDER_ID, displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
      detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
      resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
    } as unknown as SessionProvider)
    registerProvider({
      id: SECOND, displayName: 'Second', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
      detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
      resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: { ...claudeRemoteLaunch, helperOnly: true },
    } as unknown as SessionProvider)
  })
  afterEach(() => setRemoteHelperDeps(null))

  it('has rows to start', () => {
    expect(STARTED.length).toBeGreaterThan(30)
  })

  it.each(STARTED.map((row, i) => [label(row), row, i] as const))('%s', (_name, row, i) => {
    const id = row.kind === 'partner' ? `ssm-${i}-partner` : `ssm-${i}`
    forgetRemoteHelperTab(id)
    const runner = plugIn(row)
    const kept = row.standing === 'kept'
    const pty = remoteHelperPty(win, id, {
      ssh: sshOf(row.saved),
      ...(row.kind === 'second' ? { provider: SECOND } : {}),
      ...(row.kind === 'terminal' || row.kind === 'partner' ? { shellOnly: true } : {}),
      ...(kept ? { remoteVia: 'helper' } : {}),
      configId: 'cfg1',
    } as never, 100, 30)
    if (row.want.via === 'today') expect(pty).toBeNull()
    else expect(remoteHelperFlowState(id)).toMatchObject({ nothing: true })
    expect(runner.calls).toHaveLength(0)
    pty?.kill()
    forgetRemoteHelperTab(id)
  })
})
