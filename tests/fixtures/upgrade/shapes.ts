/**
 * Every saved SSH shape, ONE list (2.1.3-beta.38): the remote cutover's table
 * (tests/unit/remote-helper/saved-shape-map.test.ts) and the upgrade
 * migration's seeds and tables (tests/unit/upgrade/) read the same shapes
 * from here, so the seed and the table cannot drift. Each is a saved config's
 * SSH block as configs.json keeps it, and as 2.1.2 kept it where a field was
 * renamed or defaulted since (`v212`).
 *
 * Made-up names only: no real host, no account, no secret. A saved password
 * is a flag here.
 */
import type { SshConfig } from '../../../src/shared/types'

export interface Saved {
  /** The config's SSH block as stored. */
  cfg: SshConfig
  /** Whether a password and a sudo password are saved for it. */
  password?: true
  sudo?: true
  /** As 2.1.2 stored it (a field renamed or defaulted since gets a row). */
  v212?: true
}

export const BASE: SshConfig = { host: 'box.lan', port: 22, username: 'dev', remotePath: '~/work' }

export const SAVED = {
  /** Standard (Connection SSH), key sign-in. */
  key: { cfg: { ...BASE, detachable: false } },
  /** SSH Persistent as every config that never chose a Connection: 2.1.2's default. */
  persistent: { cfg: { ...BASE }, v212: true },
  /** SSH Persistent chosen in the editor. */
  persistentChosen: { cfg: { ...BASE, detachable: true } },
  /** Standard, password sign-in. */
  password: { cfg: { ...BASE, detachable: false, hasPassword: true }, password: true },
  /** A post-connect command that ends (a cd, an environment). */
  cd: { cfg: { ...BASE, detachable: false, postCommand: 'cd /srv/app && export APP_ENV=dev' } },
  /** The same on a Windows machine. */
  winCd: { cfg: { ...BASE, detachable: false, postCommand: 'cd C:\\work' } },
  /** A sudo the command calls by that name, with the sudo password saved. */
  sudoNamed: { cfg: { ...BASE, detachable: false, postCommand: 'sudo systemctl start app', hasSudoPassword: true }, sudo: true },
  /** A sudo inside a script it runs, with the sudo password saved. */
  sudoScript: { cfg: { ...BASE, detachable: false, postCommand: './start.sh', hasSudoPassword: true }, sudo: true },
  /** A Windows command with the sudo password saved. */
  winSudo: { cfg: { ...BASE, detachable: false, postCommand: 'cd C:\\work', hasSudoPassword: true }, sudo: true },
  /** A command that opens a shell of its own. */
  opens: { cfg: { ...BASE, detachable: false, postCommand: 'su - app' } },
  /** A cmd.exe command that takes the rest of its line. */
  cmdRem: { cfg: { ...BASE, detachable: false, postCommand: 'rem setup' } },
  /** A command that holds %. */
  percent: { cfg: { ...BASE, detachable: false, postCommand: 'set APP=%USERPROFILE%' } },
  /** The structured container Runtime. */
  runtime: { cfg: { ...BASE, detachable: false, runtime: { type: 'container', container: 'web' } } },
  /** A Runtime the app does not compose (a name it refuses). */
  runtimeBad: { cfg: { ...BASE, detachable: false, runtime: { type: 'container', container: 'web;rm -rf' } } },
  /** 2.1.2's container: the legacy docker post-connect command and its badge (the seed's Standard docker). */
  docker: { cfg: { ...BASE, detachable: false, postCommand: 'docker exec -it ccc-test bash', dockerContainer: 'ccc-test' }, v212: true },
  /** The seed's Tmux docker with sudo, as 2.1.2 stored it. */
  dockerSudo: { cfg: { ...BASE, detachable: true, postCommand: 'sudo docker exec -it ccc-test bash', dockerContainer: 'ccc-test', hasSudoPassword: true }, sudo: true, v212: true },
  /** A config whose remote OS says Windows (2.1.2's prototype field). */
  winOs: { cfg: { ...BASE, detachable: false, remoteOs: 'windows' }, v212: true },
} satisfies Record<string, Saved>

export type SavedName = keyof typeof SAVED
