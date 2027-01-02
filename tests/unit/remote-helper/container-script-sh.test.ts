// HOST QUARANTINE: starts real processes (/bin/sh, running the machine-side container script against stand-in engines) and writes one small ticket file in a temporary folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The machine-side `container` script (scripts.ts, 2.1.3-beta.39), run on a real
 * sh against stand-in engines that behave as docker and podman do where it
 * matters here: a rootless store for the user and another for root (podman),
 * an engine the user may not reach, a sudo that asks for a password or none,
 * and a sudo ticket that the next sudo -n honours. The real engine's run, in a
 * real container, is the remote helper e2e job's
 * (tests/live/remote-container.live.ts, tests/live/remote-sudo.live.ts); the
 * stand-ins reach what a runner has only one engine's shape of.
 *
 * - The way the engine is run is chosen by the container being found under it,
 *   not by the engine answering `ps`: podman with sudo finds root's container
 *   where the user's own store has none, and never joins the user's container
 *   of the same name.
 * - Facts are read by the id the name gave, and a stopped container the entry
 *   starts is started by that id.
 * - A miss under every way says which it was: no engine (or no sudo) there, no
 *   container of that name, a sudo that did not take the saved password or
 *   has none to take, or a sudo that keeps no ticket between two commands.
 * - The saved sudo password is read from standard input once, whole (a blank
 *   at either end is part of it), given to sudo once in a start, and never
 *   printed.
 * - 2.1.3-beta.39 (PR 4): the engine's usual install folders are after the
 *   machine's own PATH (scripts.ts ENGINE_FOLDERS), because a Mac's non-login
 *   sh holds neither /usr/local/bin nor ~/.docker/bin: on a machine whose
 *   `uname -s` says Darwin an engine program that is only in
 *   `$HOME/.docker/bin` is found, one in no folder of the list is not, and the
 *   machine's own PATH still comes first; on a machine that says anything else,
 *   or has no uname, the folders are not looked in at all (a Linux machine's
 *   execs carry no folders, so its facts must not find an engine they could not
 *   run). A stand-in uname says which. (The cases above run with the folders'
 *   step taken out of the script's text, so that an engine a runner has in one
 *   of those folders cannot answer for them.)
 *
 * It runs on every system CI runs it on: dash on Ubuntu (the remote helper e2e
 * job's two Linux entries run it, ci.yml, and the pull request's unit job),
 * bash as sh on macOS (the pull request's unit job).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'child_process'
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync, writeFileSync, chmodSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { ENGINE_FOLDERS_STEP, scriptText } from '../../../src/main/remote-helper/scripts'

const NONCE = 'a'.repeat(32)
const DID = 'b'.repeat(32)
const INSTALL = 'c'.repeat(32)
const SECRET = 'correct horse battery'
const ID_USER = '1'.repeat(64)
const ID_ROOT = '2'.repeat(64)

interface Scene {
  /** `name:id:state:platform` entries, by store. */
  user: string[]
  root: string[]
  /** Whether the engine answers the user (a docker socket the user may not reach: 0), and root. */
  userEngine: 0 | 1
  rootEngine: 0 | 1
  /** `sudo -n` works with no ticket (NOPASSWD). */
  nopasswd: 0 | 1
  /** The password sudo asks for; none: sudo never asks. */
  password?: string
  /** No sudo at all. */
  noSudo?: boolean
  /** No engine program at all (not installed). */
  noEngineProgram?: boolean
  /** A sudo that takes the password but keeps no ticket between two commands (timestamp_timeout=0). */
  noTicket?: boolean
}

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'aicc-csh-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const FAKES = (bin: string): string => `
ticket="$AICC_DIR/ticket"; calls="$AICC_DIR/calls"
${bin}() {
  if [ "$AS_ROOT" = 1 ]; then store=$AICC_ROOT; ok=$AICC_ROOT_ENGINE; else store=$AICC_USER; ok=$AICC_USER_ENGINE; fi
  [ "$1" = --version ] && return 0
  [ "$ok" = 1 ] || return 1
  case "$1" in
    ps) return 0;;
    inspect)
      fmt=$5; want=$6
      for e in $store; do
        n=\${e%%:*}; r=\${e#*:}; i=\${r%%:*}; r=\${r#*:}; s=\${r%%:*}; p=\${r#*:}
        if [ "$n" = "$want" ] || [ "$i" = "$want" ]; then
          case "$fmt" in
            "{{.Id}}") echo "$i";;
            "{{.State.Status}}") echo "$s";;
            "{{.Platform}}") echo "$p";;
          esac
          return 0
        fi
      done
      return 1;;
    start) echo "start $2" >> "$calls"; return 0;;
  esac
  return 1
}
sudo() {
  n=0; S=0; V=0
  while [ "$#" -gt 0 ]; do case "$1" in -n) n=1; shift;; -S) S=1; shift;; -k) shift;; -v) V=1; shift;; -p) shift 2;; *) break;; esac; done
  given=
  [ "$S" = 1 ] && { IFS= read -r given || given=; echo auth >> "$AICC_DIR/auths"; }
  if [ "$n" = 1 ]; then
    [ "$AICC_NOPASSWD" = 1 ] || [ -e "$ticket" ] || return 1
  elif [ -n "$AICC_PASSWORD" ]; then
    [ "$given" = "$AICC_PASSWORD" ] || return 1
    [ "$AICC_NOTICKET" = 1 ] || : > "$ticket"
  fi
  [ "$V" = 1 ] && return 0
  ( AS_ROOT=1; "$@" )
}
[ "$AICC_NO_SUDO" = 1 ] && unset -f sudo
[ "$AICC_NO_ENGINE" = 1 ] && unset -f ${bin}
`

function run(scene: Scene, engine: 'docker' | 'podman', operation: 'inspect' | 'start', policy: 'plain' | 'n' | 'stdin', name: string, stdin = ''): { words: Map<string, string>; out: string; calls: string; auths: number } {
  const prefix = FAKES(engine)
  // The script runs on the shell's builtins and the stand-ins only: PATH is an empty folder, so no program of this system (a real docker, a real sudo) is ever found.
  const r = spawnSync('/bin/sh', ['-c', `${prefix}\n${scriptText('container').split(ENGINE_FOLDERS_STEP).join(':')}`, 'aicc', NONCE, DID, INSTALL, operation, engine, policy, name], {
    input: stdin,
    encoding: 'utf8',
    env: {
      PATH: dir.replace(/\\/g, '/'),
      AICC_DIR: dir.replace(/\\/g, '/'),
      AICC_USER: scene.user.join(' '),
      AICC_ROOT: scene.root.join(' '),
      AICC_USER_ENGINE: String(scene.userEngine),
      AICC_ROOT_ENGINE: String(scene.rootEngine),
      AICC_NOPASSWD: String(scene.nopasswd),
      ...(scene.password !== undefined ? { AICC_PASSWORD: scene.password } : {}),
      ...(scene.noSudo ? { AICC_NO_SUDO: '1' } : {}),
      ...(scene.noEngineProgram ? { AICC_NO_ENGINE: '1' } : {}),
      ...(scene.noTicket ? { AICC_NOTICKET: '1' } : {}),
    },
    timeout: 20_000,
  })
  const words = new Map<string, string>()
  for (const line of r.stdout.split('\n')) {
    const m = new RegExp(`^AICC-RESULT ${NONCE} (\\S+) ?(.*)$`).exec(line)
    if (m) words.set(m[1], m[2])
  }
  const calls = existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8') : ''
  const auths = existsSync(join(dir, 'auths')) ? readFileSync(join(dir, 'auths'), 'utf8').split('\n').filter((l) => l === 'auth').length : 0
  return { words, out: r.stdout + r.stderr, calls, auths }
}

const SCENE: Scene = { user: [], root: [], userEngine: 1, rootEngine: 1, nopasswd: 0 }

describe.skipIf(process.platform === 'win32')('the container script, on a real sh', () => {
  it('docker the user may run: the container is found by its name, its id and state read, the way is the user\'s own', () => {
    const r = run({ ...SCENE, user: [`box:${ID_USER}:running:linux`] }, 'docker', 'inspect', 'plain', 'box')
    expect(r.words.get('end')).toBe('ok')
    expect(r.words.get('id')).toBe(ID_USER)
    expect(r.words.get('state')).toBe('running')
    expect(r.words.get('platform')).toBe('linux')
    expect(r.words.get('sudo')).toBe('plain')
    // 2.1.3-beta.39 (lane CPC39): the machine's own kernel word as one more fixed fact; with no uname on the PATH (as here) it is 0, never a guess.
    expect(r.words.get('mac')).toBe('0')
  })

  it('podman with sudo on the entry: root\'s store has the container and the user\'s own has none: it is found there, by sudo -n (the engine answering ps as the user decides nothing)', () => {
    const r = run({ ...SCENE, root: [`box:${ID_ROOT}:running:linux`], nopasswd: 1 }, 'podman', 'inspect', 'n', 'box')
    expect(r.words.get('end'), r.out).toBe('ok')
    expect(r.words.get('id')).toBe(ID_ROOT)
    expect(r.words.get('sudo')).toBe('n')
  })

  it('podman with sudo on the entry and a rootless container of the same name: root\'s is the one joined, never the user\'s', () => {
    const r = run({ ...SCENE, user: [`box:${ID_USER}:running:linux`], root: [`box:${ID_ROOT}:running:linux`], nopasswd: 1 }, 'podman', 'inspect', 'n', 'box')
    expect(r.words.get('id'), r.out).toBe(ID_ROOT)
    expect(r.words.get('sudo')).toBe('n')
  })

  it('podman with no sudo on the entry: the user\'s own store, as ever', () => {
    const r = run({ ...SCENE, user: [`box:${ID_USER}:running:linux`], root: [`box:${ID_ROOT}:running:linux`], nopasswd: 1 }, 'podman', 'inspect', 'plain', 'box')
    expect(r.words.get('id')).toBe(ID_USER)
    expect(r.words.get('sudo')).toBe('plain')
  })

  it('docker whose socket the user may not reach: sudo -n is the way, and the one store is the same either way', () => {
    const r = run({ ...SCENE, userEngine: 0, root: [`box:${ID_ROOT}:running:linux`], nopasswd: 1 }, 'docker', 'inspect', 'n', 'box')
    expect(r.words.get('id')).toBe(ID_ROOT)
    expect(r.words.get('sudo')).toBe('n')
  })

  it('a sudo that asks for the password: it is read from standard input, authenticates once, and the engine then runs under sudo -n; the password is never printed', () => {
    const r = run({ ...SCENE, userEngine: 0, root: [`box:${ID_ROOT}:running:linux`], password: SECRET }, 'docker', 'inspect', 'stdin', 'box', `${SECRET}\n`)
    expect(r.words.get('end'), r.out).toBe('ok')
    expect(r.words.get('id')).toBe(ID_ROOT)
    expect(r.words.get('sudo')).toBe('stdin')
    expect(r.out).not.toContain(SECRET)
  })

  it('a wrong password under that policy is refused as a sudo password not taken, given to sudo once, and nothing is printed of it', () => {
    const r = run({ ...SCENE, userEngine: 0, root: [`box:${ID_ROOT}:running:linux`], password: SECRET }, 'docker', 'inspect', 'stdin', 'box', 'wrong\n')
    expect(r.words.get('end')).toBe('refused no-sudo')
    // One start gives sudo the password once: the step that finds the way, and no second try after a miss.
    expect(r.auths).toBe(1)
    expect(r.out).not.toContain(SECRET)
    expect(r.out).not.toContain('wrong')
  })

  it('a saved password with a blank at either end reaches sudo whole', () => {
    const blanky = ` ${SECRET} `
    const r = run({ ...SCENE, userEngine: 0, root: [`box:${ID_ROOT}:running:linux`], password: blanky }, 'docker', 'inspect', 'stdin', 'box', `${blanky}\n`)
    expect(r.words.get('end'), r.out).toBe('ok')
    expect(r.words.get('sudo')).toBe('stdin')
    expect(r.auths).toBeGreaterThan(0)
  })

  it('a sudo that takes the password but keeps no ticket (timestamp_timeout=0) is its own refusal, never "no container", and the password is given once', () => {
    const r = run({ ...SCENE, userEngine: 0, root: [`box:${ID_ROOT}:running:linux`], password: SECRET, noTicket: true }, 'docker', 'inspect', 'stdin', 'box', `${SECRET}\n`)
    expect(r.words.get('end')).toBe('refused no-ticket')
    expect(r.auths).toBe(1)
    expect(r.out).not.toContain(SECRET)
  })

  it('a container that is not there, under a sudo that takes the password, is no container, the password given once', () => {
    const r = run({ ...SCENE, userEngine: 0, root: [`other:${ID_ROOT}:running:linux`], password: SECRET }, 'docker', 'inspect', 'stdin', 'box', `${SECRET}\n`)
    expect(r.words.get('end')).toBe('refused no-container')
    expect(r.auths).toBe(1)
  })

  it('sudo on the entry, no saved password, and sudo -n refused: it needs a sudo password, which is not the engine being missing', () => {
    const r = run({ ...SCENE, userEngine: 0, root: [`box:${ID_ROOT}:running:linux`], password: SECRET }, 'docker', 'inspect', 'n', 'box')
    expect(r.words.get('end')).toBe('refused no-sudo')
  })

  it('an engine that is not installed is no engine, and never a sudo password asked for; so is a sudo that is not installed', () => {
    expect(run({ ...SCENE, noEngineProgram: true }, 'docker', 'inspect', 'n', 'box').words.get('end')).toBe('refused no-engine')
    expect(run({ ...SCENE, noEngineProgram: true }, 'docker', 'inspect', 'plain', 'box').words.get('end')).toBe('refused no-engine')
    expect(run({ ...SCENE, userEngine: 0, noSudo: true }, 'docker', 'inspect', 'n', 'box').words.get('end')).toBe('refused no-engine')
    expect(run({ ...SCENE, userEngine: 0, noSudo: true, password: SECRET }, 'docker', 'inspect', 'stdin', 'box', `${SECRET}\n`).words.get('end')).toBe('refused no-engine')
  })

  it('a name no store has is no-container when an engine answers, and no-engine when none does', () => {
    expect(run({ ...SCENE, user: [`other:${ID_USER}:running:linux`] }, 'docker', 'inspect', 'plain', 'box').words.get('end')).toBe('refused no-container')
    expect(run({ ...SCENE, userEngine: 0, rootEngine: 0, nopasswd: 1 }, 'docker', 'inspect', 'n', 'box').words.get('end')).toBe('refused no-engine')
    expect(run({ ...SCENE, userEngine: 0 }, 'docker', 'inspect', 'plain', 'box').words.get('end')).toBe('refused no-engine')
  })

  it('start: a stopped container is started by its id, never again by its name, then read by that id', () => {
    const r = run({ ...SCENE, user: [`box:${ID_USER}:exited:linux`] }, 'docker', 'start', 'plain', 'box')
    expect(r.words.get('end'), r.out).toBe('ok')
    expect(r.calls.trim()).toBe(`start ${ID_USER}`)
    expect(r.words.get('id')).toBe(ID_USER)
  })

  it('a Windows container reads as windows, and an unknown state is read as unknown', () => {
    expect(run({ ...SCENE, user: [`box:${ID_USER}:running:windows`] }, 'docker', 'inspect', 'plain', 'box').words.get('platform')).toBe('windows')
    expect(run({ ...SCENE, user: [`box:${ID_USER}:Run-ning!:linux`] }, 'docker', 'inspect', 'plain', 'box').words.get('state')).toBe('unknown')
  })

  it('a name the script\'s own check refuses is refused before any engine runs', () => {
    for (const bad of ['-x', '.x', 'a b', 'a;b', 'a$b']) {
      const r = run({ ...SCENE, user: [`box:${ID_USER}:running:linux`] }, 'docker', 'inspect', 'plain', bad)
      expect(r.words.get('end'), bad).toBe('refused bad-name')
    }
  })
})

/** An engine program as a file: it answers `ps` and an `inspect` of any name with `id`. */
function engineFile(file: string, id: string): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, `#!/bin/sh\ncase "$1" in\n  ps) exit 0;;\n  inspect) case "$5" in\n    "{{.Id}}") echo ${id};;\n    "{{.State.Status}}") echo running;;\n    "{{.Platform}}") echo linux;;\n  esac; exit 0;;\nesac\nexit 1\n`)
  chmodSync(file, 0o755)
}

/**
 * The container script as the machine runs it (its own text, the folders step in it), with `home` as the user's home and `path` as its
 * PATH, and a stand-in `uname` (last on the PATH) that says `kernel` (null: none, as a machine whose PATH has no uname).
 */
function runWithFolders(home: string, path: string, kernel: string | null = 'Darwin'): Map<string, string> {
  const sys = join(dir, 'sys')
  mkdirSync(sys, { recursive: true })
  rmSync(join(sys, 'uname'), { force: true })
  if (kernel !== null) {
    writeFileSync(join(sys, 'uname'), `#!/bin/sh\necho ${kernel}\n`)
    chmodSync(join(sys, 'uname'), 0o755)
  }
  const r = spawnSync('/bin/sh', ['-c', scriptText('container'), 'aicc', NONCE, DID, INSTALL, 'inspect', 'docker', 'plain', 'box'], { encoding: 'utf8', env: { PATH: `${path}:${sys}`, HOME: home }, timeout: 20_000 })
  const words = new Map<string, string>()
  for (const line of r.stdout.split('\n')) {
    const m = new RegExp(`^AICC-RESULT ${NONCE} (\\S+) ?(.*)$`).exec(line)
    if (m) words.set(m[1], m[2])
  }
  return words
}

describe.skipIf(process.platform === 'win32')('the container script finds the engine in its usual install folders (a Mac\'s non-login sh has neither on its PATH)', () => {
  it('an engine only in the home folder\'s .docker/bin is found, and read as it reads anywhere', () => {
    const home = join(dir, 'home')
    engineFile(join(home, '.docker', 'bin', 'docker'), ID_USER)
    const words = runWithFolders(home, join(dir, 'empty'))
    expect(words.get('end')).toBe('ok')
    expect(words.get('id')).toBe(ID_USER)
    expect(words.get('platform')).toBe('linux')
  })

  it('the same machine without that file has no engine; and a folder that is not on the list is not looked in', () => {
    const home = join(dir, 'home')
    mkdirSync(home, { recursive: true })
    expect(runWithFolders(home, join(dir, 'empty')).get('end')).toBe('refused no-engine')
    engineFile(join(home, 'bin', 'docker'), ID_USER)
    engineFile(join(home, '.local', 'bin', 'docker'), ID_USER)
    expect(runWithFolders(home, join(dir, 'empty')).get('end')).toBe('refused no-engine')
  })

  it('the machine\'s own PATH comes first: its engine is the one that answers, not the usual folder\'s', () => {
    const home = join(dir, 'home')
    engineFile(join(home, '.docker', 'bin', 'docker'), ID_USER)
    engineFile(join(dir, 'own', 'docker'), ID_ROOT)
    expect(runWithFolders(home, join(dir, 'own')).get('id')).toBe(ID_ROOT)
  })

  it('only where the machine says Darwin: a Linux machine\'s facts do not look in the folders, as its execs (which carry none) could not run what they found', () => {
    const home = join(dir, 'home')
    engineFile(join(home, '.docker', 'bin', 'docker'), ID_USER)
    expect(runWithFolders(home, join(dir, 'empty'), 'Darwin').get('end')).toBe('ok')
    expect(runWithFolders(home, join(dir, 'empty'), 'Linux').get('end')).toBe('refused no-engine')
    // The engine on the machine's own PATH is found on any machine, the folders or not.
    engineFile(join(dir, 'own', 'docker'), ID_ROOT)
    expect(runWithFolders(home, join(dir, 'own'), 'Linux').get('id')).toBe(ID_ROOT)
  })

  it('the script says what the machine is as one fixed fact, from its own uname test: 1 on Darwin, 0 on any other kernel and with no uname', () => {
    const home = join(dir, 'home')
    engineFile(join(home, '.docker', 'bin', 'docker'), ID_USER)
    // Darwin finds the engine in the folders; a kernel that is not Darwin (or no uname at all) finds none there, so those rows give the engine on the machine's own PATH.
    expect(runWithFolders(home, join(dir, 'empty'), 'Darwin').get('mac')).toBe('1')
    engineFile(join(dir, 'own', 'docker'), ID_ROOT)
    expect(runWithFolders(home, join(dir, 'own'), 'Darwin').get('mac')).toBe('1')
    expect(runWithFolders(home, join(dir, 'own'), 'Linux').get('mac')).toBe('0')
    expect(runWithFolders(home, join(dir, 'own'), 'darwin').get('mac')).toBe('0')
    expect(runWithFolders(home, join(dir, 'own'), null).get('mac')).toBe('0')
    // With no engine there is no fact: a refusal says its word alone.
    expect(runWithFolders(home, join(dir, 'empty'), 'Linux').has('mac')).toBe(false)
  })

  it('a machine whose PATH has no uname is not read as a Mac: the folders are not looked in', () => {
    const home = join(dir, 'home')
    engineFile(join(home, '.docker', 'bin', 'docker'), ID_USER)
    expect(runWithFolders(home, join(dir, 'empty'), null).get('end')).toBe('refused no-engine')
  })
})
