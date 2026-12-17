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
import fs from 'node:fs'
import path from 'node:path'
import type { SshConfig } from '../../../src/shared/types'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers/ids'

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
  /** A command that ends in a shell of the same user (2.1.3-beta.39, lane LEG39, PR 4): the helper starts the CLI inside it. */
  nixDevelop: { cfg: { ...BASE, detachable: false, postCommand: 'cd /srv/app && nix develop' } },
  /** A cmd.exe command that takes the rest of its line. */
  cmdRem: { cfg: { ...BASE, detachable: false, postCommand: 'rem setup' } },
  /** A command that holds %. */
  percent: { cfg: { ...BASE, detachable: false, postCommand: 'set APP=%USERPROFILE%' } },
  /** The structured container Runtime. */
  runtime: { cfg: { ...BASE, detachable: false, runtime: { type: 'container', container: 'web' } } },
  /** 2.1.2's container Runtime beside a free-text command of its own ("prep": run on the machine, then the container step). */
  runtimeCmd: { cfg: { ...BASE, detachable: false, postCommand: 'cd /srv/app && docker compose up -d', runtime: { type: 'container', container: 'web' } }, v212: true },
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

// ── The upgrade seeds (tests/fixtures/upgrade/stable-2.1.2, beta-latest) ────
//
// Each seed folder is a CONFIG folder as a build left it: configs.json,
// session-state.json, settings.json and app-meta.json, and for the latest
// beta the machines it added (remote-machines.json, which the app keeps
// beside its data, not in CONFIG). Every SSH config of the seeds is one of
// the shapes above on one made-up machine, listed here by hand; the tables
// read this list, and a test holds the seed files and it to each other.
//
// The second assistant's configs are added by seedFolder, with its id read
// from the provider list, never written into a fixture file.

/** The made-up machines the seeds reach, and the case each stands for. */
export const SEED_MACHINES = {
  /** Linux; Install given. Added already in the beta seed. */
  l1: { host: 'linux1.example', system: 'linux' },
  /** macOS; Install given. Added with an older helper file in the beta seed. */
  mac: { host: 'mac1.example', system: 'mac' },
  /** A Windows machine its configs do not say is Windows: asked again for its own files. */
  win: { host: 'win1.example', system: 'windows' },
  /** A Windows machine its config says is Windows. */
  wos: { host: 'win2.example', system: 'windows' },
  /** Skipped. */
  skip: { host: 'linux2.example', system: 'linux' },
  /** Not reached. */
  gone: { host: 'linux3.example', system: 'linux' },
  /** A saved password the app's askpass signs in with. */
  pw: { host: 'linux4.example', system: 'linux' },
  /** A saved password the app cannot use here: Add refuses it. */
  pwbad: { host: 'linux5.example', system: 'linux' },
  /** An address Add refuses (it holds a space). */
  bad: { host: 'bad host.example', system: 'linux' },
} as const
export type SeedMachine = keyof typeof SEED_MACHINES

/** `cli`: a Claude Code tab's config; `second`: the other assistant's;
 *  `terminal`: Terminal only. */
export type SeedKind = 'cli' | 'second' | 'terminal'

export interface SeedSsh { machine: SeedMachine; shape: SavedName; kind: SeedKind }

/** Every SSH config of both seeds, by id, by hand. */
export const SEED_SSH: Readonly<Record<string, SeedSsh>> = {
  'cfg-l1-key': { machine: 'l1', shape: 'key', kind: 'cli' },
  'cfg-l1-persistent': { machine: 'l1', shape: 'persistent', kind: 'cli' },
  'cfg-l1-persistent-chosen': { machine: 'l1', shape: 'persistentChosen', kind: 'cli' },
  'cfg-l1-cd': { machine: 'l1', shape: 'cd', kind: 'cli' },
  'cfg-l1-sudo-named': { machine: 'l1', shape: 'sudoNamed', kind: 'cli' },
  'cfg-l1-sudo-script': { machine: 'l1', shape: 'sudoScript', kind: 'cli' },
  'cfg-l1-opens': { machine: 'l1', shape: 'opens', kind: 'cli' },
  'cfg-l1-runtime': { machine: 'l1', shape: 'runtime', kind: 'cli' },
  'cfg-l1-runtime-cmd': { machine: 'l1', shape: 'runtimeCmd', kind: 'cli' },
  'cfg-l1-runtime-bad': { machine: 'l1', shape: 'runtimeBad', kind: 'cli' },
  'cfg-l1-docker': { machine: 'l1', shape: 'docker', kind: 'cli' },
  'cfg-l1-docker-sudo': { machine: 'l1', shape: 'dockerSudo', kind: 'cli' },
  'cfg-l1-term': { machine: 'l1', shape: 'key', kind: 'terminal' },
  'cfg-l1-docker-term': { machine: 'l1', shape: 'docker', kind: 'terminal' },
  'cfg-l1-second': { machine: 'l1', shape: 'key', kind: 'second' },
  'cfg-mac-persistent': { machine: 'mac', shape: 'persistent', kind: 'cli' },
  'cfg-win-cd': { machine: 'win', shape: 'winCd', kind: 'cli' },
  'cfg-win-sudo': { machine: 'win', shape: 'winSudo', kind: 'cli' },
  'cfg-win-rem': { machine: 'win', shape: 'cmdRem', kind: 'cli' },
  'cfg-win-percent': { machine: 'win', shape: 'percent', kind: 'cli' },
  'cfg-wos-key': { machine: 'wos', shape: 'winOs', kind: 'cli' },
  'cfg-skip-key': { machine: 'skip', shape: 'key', kind: 'cli' },
  'cfg-gone-persistent': { machine: 'gone', shape: 'persistent', kind: 'cli' },
  'cfg-pw-password': { machine: 'pw', shape: 'password', kind: 'cli' },
  'cfg-pwbad-password': { machine: 'pwbad', shape: 'password', kind: 'cli' },
  'cfg-bad-key': { machine: 'bad', shape: 'key', kind: 'cli' },
}

/** The local configs of both seeds: Claude Code, the other assistant (added
 *  by seedFolder), Terminal only. */
export const SEED_LOCAL: Readonly<Record<string, SeedKind>> = {
  'cfg-local-claude': 'cli',
  'cfg-local-second': 'second',
  'cfg-local-term': 'terminal',
}

export type SeedName = 'stable-2.1.2' | 'beta-latest'
export const SEED_DIR = (name: SeedName): string => path.join(__dirname, name)

/** The files a seed holds in its CONFIG folder, and the one it keeps beside it. */
export const SEED_CONFIG_FILES = ['configs.json', 'session-state.json', 'settings.json', 'app-meta.json'] as const
export const SEED_MACHINES_FILE = 'remote-machines.json'

/** The second assistant's id: the provider list's other entry. */
export function secondProviderId(): string {
  const id = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)
  if (!id) throw new Error('no second provider id')
  return id
}

/**
 * A seed's files as text, the second assistant's two configs added (one on
 * this computer, one on the Linux machine, as the other configs are kept).
 * `null` for a file the seed does not hold.
 */
export function seedFolder(name: SeedName): Record<(typeof SEED_CONFIG_FILES)[number] | typeof SEED_MACHINES_FILE, string | null> {
  const dir = SEED_DIR(name)
  const read = (f: string): string | null => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null)
  const configs = JSON.parse(read('configs.json') ?? '[]') as Array<Record<string, unknown>>
  const second = secondProviderId()
  const local = configs.find((c) => c.id === 'cfg-local-claude')!
  const key = configs.find((c) => c.id === 'cfg-l1-key')!
  const added = [
    { ...local, id: 'cfg-local-second', label: 'Local second', provider: second, claudeOptions: undefined },
    { ...key, id: 'cfg-l1-second', label: 'l1-second', provider: second, claudeOptions: undefined, profileId: undefined },
  ].map((c) => JSON.parse(JSON.stringify(c)) as Record<string, unknown>)
  return {
    'configs.json': JSON.stringify([...configs, ...added], null, 2),
    'session-state.json': read('session-state.json'),
    'settings.json': read('settings.json'),
    'app-meta.json': read('app-meta.json'),
    'remote-machines.json': read(SEED_MACHINES_FILE),
  }
}
