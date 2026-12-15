/**
 * Finding the engine on a Mac (2.1.3-beta.39, containers under machines, PR 4). An exec to a Mac runs in sshd's
 * non-login `/bin/sh -c`, whose PATH is /usr/bin:/bin:/usr/sbin:/sbin; Docker Desktop keeps `docker` in
 * /usr/local/bin and in `.docker/bin` of the user's home, and podman in /opt/podman/bin or Homebrew's folder, none
 * of which that PATH holds, so a Mac with Docker Desktop said No engine. The engine is now also looked for in a fixed
 * list of those folders, appended to the end of PATH (the machine's own PATH still comes first):
 * - in the machine-side `container` script, as its first statement, behind a test that the machine says Darwin (the script is one
 *   text for every POSIX machine, and a Linux machine's execs do not carry the folders, so its facts must not find an engine its
 *   execs could not run);
 * - in each container exec of a Mac, as words before the engine's (`env "PATH=$PATH:..." docker exec -i ...`: `env` is a program, so
 *   any login shell takes it, where a leading `PATH=... docker` is a sh form that csh, tcsh and an older fish do not take).
 * Nothing in either holds text of a config, an entry or the machine's reading: the list is fixed, and `$HOME` is the
 * machine's own variable, expanded by its shell inside double quotes.
 *
 * The scripts' run on a real sh with a stand-in engine in such a folder is container-script-sh.test.ts's (CI); this
 * file pins the words and what the app does with them. What is NOT shown: a real Mac with Docker Desktop (no runner
 * has the engine); the Mac legs run the stand-in through bash as sh.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { containerDidOf, openContainer, resetContainers, sweepContainers, type ContainerDeps } from '../../../src/main/remote-helper/container'
import { containerExecCommand, ENGINE_ENV_WORDS, ENGINE_PATH_WORDS, SUDO_STDIN_HEAD, hostScriptCommand, type ScriptContainer } from '../../../src/main/remote-helper/host-scripts'
import type { BundledHelpers, RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { hostHelperRow, type BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { ENGINE_FOLDERS, ENGINE_FOLDERS_STEP, scriptCommand, scriptText } from '../../../src/main/remote-helper/scripts'
import type { ContainerEntry } from '../../../src/shared/container-entries'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const ID = 'ab'.repeat(32)
const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const SHA = 'c'.repeat(64)
const HOST_DID = '0123456789abcdef0123456789abcdef'
const HELPER_BYTES = Buffer.from('not a real helper, only bytes')
const INNER = scriptCommand('probe', [N, D, I])

describe('the engine\'s usual folders', () => {
  it('are a fixed list: Docker Desktop\'s two, Homebrew\'s and podman\'s, absolute or under the machine\'s own $HOME', () => {
    expect([...ENGINE_FOLDERS]).toEqual(['/usr/local/bin', '/opt/homebrew/bin', '/opt/podman/bin', '$HOME/.docker/bin', '/Applications/Docker.app/Contents/Resources/bin'])
    for (const f of ENGINE_FOLDERS) {
      expect(f, f).toMatch(/^(\/|\$HOME\/)[A-Za-z0-9._/-]+$/)
      expect(f).not.toContain('..')
    }
  })

  it('make one assignment that appends to PATH, never replaces it, with no single quote or backslash', () => {
    expect(ENGINE_PATH_WORDS).toBe(`PATH="$PATH:${ENGINE_FOLDERS.join(':')}"`)
    expect(ENGINE_PATH_WORDS).not.toMatch(/['\\]/)
    expect(ENGINE_PATH_WORDS.startsWith('PATH="$PATH:')).toBe(true)
  })

  it('make one `env` word for an exec, with the same list: a program any login shell runs, no single quote or backslash', () => {
    expect(ENGINE_ENV_WORDS).toBe(`env "PATH=$PATH:${ENGINE_FOLDERS.join(':')}"`)
    expect(ENGINE_ENV_WORDS).not.toMatch(/['\\]/)
    // Not an assignment before the command: csh, tcsh and an older fish take no `NAME=value command`.
    expect(ENGINE_ENV_WORDS.startsWith('env ')).toBe(true)
    expect(ENGINE_ENV_WORDS).not.toMatch(/^[A-Z]+=/)
  })

  it('open the machine-side container script behind a test that the machine says Darwin, and nothing else of it changes', () => {
    // The script is one text for every POSIX machine, and a Linux machine's execs do not carry the folders (hostScriptCommand): the facts
    // must not find an engine in a folder that the execs could not run it from.
    expect(ENGINE_FOLDERS_STEP).toBe(`case "$(uname -s 2>/dev/null)" in Darwin) ${ENGINE_PATH_WORDS}; export PATH;; esac`)
    const text = scriptText('container')
    expect(text.startsWith(`${ENGINE_FOLDERS_STEP}; N=$1; `)).toBe(true)
    // The folders are named once in the script, inside that test: no PATH change outside it.
    expect(text.split(ENGINE_PATH_WORDS)).toHaveLength(2)
    expect(text.replace(ENGINE_FOLDERS_STEP, '')).not.toMatch(/\bPATH=|export PATH/)
    // The script's own text still passes the rules every script's does (scripts.ts scriptTextProblem), and still reads the engine by the entry's word.
    expect(text).not.toMatch(/['\\\r\n]/)
    expect(text).toContain('command -v "$E"')
  })
})

describe('a container exec on a Mac', () => {
  const plain: ScriptContainer = { engine: 'docker', id: ID, sudo: 'plain', engineFolders: true }
  it('puts the folders on PATH before the engine\'s words, for each way the engine is run', () => {
    expect(containerExecCommand(plain, INNER)).toBe(`${ENGINE_ENV_WORDS} docker exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ ...plain, engine: 'podman', sudo: 'n' }, INNER)).toBe(`${ENGINE_ENV_WORDS} sudo -n podman exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ ...plain, sudo: 'stdin', sudoLine: () => Buffer.from('x\n') }, INNER)).toBe(`${ENGINE_ENV_WORDS} ${SUDO_STDIN_HEAD}docker exec -i ${ID} ${INNER}`)
  })

  it('leaves every other machine\'s exec exactly as it was', () => {
    expect(containerExecCommand({ engine: 'docker', id: ID, sudo: 'plain' }, INNER)).toBe(`docker exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ engine: 'podman', id: ID, sudo: 'n' }, INNER)).toBe(`sudo -n podman exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ engine: 'docker', id: ID, sudo: 'stdin', sudoLine: () => Buffer.from('x\n') }, INNER)).toBe(`${SUDO_STDIN_HEAD}docker exec -i ${ID} ${INNER}`)
  })

  it('takes the words through the host table the same way, and builds nothing from a name or an image', () => {
    const { command } = hostScriptCommand('probe', [N, D, I], { flavour: 'posix', container: plain })
    expect(command).toBe(`${ENGINE_ENV_WORDS} docker exec -i ${ID} ${INNER}`)
    expect(command).not.toMatch(/maps-dev|maps-img/)
  })
})

// ── a tab's start from a Mac and from a Linux machine ───────────────────────

const ROW = hostHelperRow('Linux', 'x86_64')!
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
const helper: BundledHostHelper = { id: ROW.id, path: ROW.path, file: `/x/${ROW.path}`, version: '0.1.0', sha256: SHA, size: HELPER_BYTES.length, folder: FOLDER }
const BUNDLED: BundledHelpers = { ok: true, helpers: [helper] }
const ENTRY: ContainerEntry = { name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', image: 'registry.example/maps-img:3', addedAt: 5 }
const BOX = (os: 'Darwin' | 'Linux'): RemoteMachineRecord => ({
  did: HOST_DID, host: `${os === 'Darwin' ? 'mac' : 'linux'}-box.lan`, port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os, arch: os === 'Darwin' ? 'arm64' : 'x86_64', home: os === 'Darwin' ? '/Users/dev' : '/home/dev', shell: os === 'Darwin' ? '/bin/zsh' : '/bin/bash', shellIsSh: true, claudePath: null,
  path: '/usr/bin:/bin', lang: null, helper: { path: ROW.path, version: '0.1.0', sha256: SHA, folder: FOLDER }, check: { at: 1, ok: true }, containers: [ENTRY],
})

let ssh: FakeSsh
let box: ExecCall[]
beforeEach(() => {
  resetContainers()
  box = []
  let placed = false
  ssh = new FakeSsh({
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'container') return { stdout: result(n, { id: ID, state: 'running', platform: 'linux', sudo: 'plain' }) }
      box.push(c)
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', home: '/root', shell: '/bin/bash', path: '/usr/bin:/bin', 'il-path': '/usr/local/bin:/usr/bin:/bin', lang: 'C.UTF-8', 'il-claude': '/usr/local/bin/claude' }) }
        case 'version': return placed ? { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` } : { stdout: `AICC-HASH ${n} missing\n` }
        case 'install': return { stdout: result(n, { hash: SHA }) }
        case 'commit': placed = true; return { stdout: result(n, {}) }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} ${JSON.stringify({ ok: true, checks: [{ name: 'a', ok: true }] })}\n` }
        case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, {})}` }
        case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 0, skipped: 0 })}\n` }
        case 'remove': placed = false; return { stdout: result(n, {}) }
        default: return { code: 1 }
      }
    },
  })
})
afterEach(() => resetContainers())

const deps = (): ContainerDeps => ({ runner: ssh, installId: () => 'f'.repeat(32), bundled: async () => BUNDLED, log: () => {}, readFile: async () => HELPER_BYTES, now: () => 1_700_000_000_000, sleep: async () => {} })

describe('a tab\'s start from a Mac', () => {
  it('every exec in the container carries the folders; the machine-side facts script carries them in its own text', async () => {
    const r = await openContainer(deps(), BOX('Darwin'), ENTRY)
    expect(r.ok).toBe(true)
    expect(box.length).toBeGreaterThan(0)
    for (const c of box) {
      expect(c.container?.folders, c.script).toBe(true)
      expect(c.command?.startsWith(`${ENGINE_ENV_WORDS} docker exec -i ${ID} /bin/sh -c '`), c.script).toBe(true)
    }
    const facts = ssh.calls.find((c) => c.script === 'container')!
    expect(facts.container).toBeUndefined()
    expect(facts.command?.includes(ENGINE_FOLDERS_STEP)).toBe(true)
    if (r.ok) expect(r.machine.container).toMatchObject({ engine: 'docker', id: ID, sudo: 'plain', engineFolders: true })
    if (r.ok) expect(r.machine.did).toBe(containerDidOf(HOST_DID, 'maps-dev'))
  })

  it('a Check\'s sweep of a Mac\'s containers carries them too', async () => {
    const s = await sweepContainers(deps(), BOX('Darwin'))
    expect(s.checked).toBe(1)
    expect(box.length).toBeGreaterThan(0)
    for (const c of box) expect(c.container?.folders, c.script).toBe(true)
  })

  it('a Linux machine\'s execs are exactly what they were: no folders, no assignment', async () => {
    const r = await openContainer(deps(), BOX('Linux'), ENTRY)
    expect(r.ok).toBe(true)
    for (const c of box) {
      expect(c.container?.folders).toBeUndefined()
      expect(c.command?.startsWith(`docker exec -i ${ID} /bin/sh -c '`), c.script).toBe(true)
    }
    if (r.ok) expect(r.machine.container?.engineFolders).toBeUndefined()
  })
})
