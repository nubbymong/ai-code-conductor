/**
 * Finding the engine on a Mac (2.1.3-beta.39, containers under machines, PR 4). An exec to a Mac runs in sshd's
 * non-login `/bin/sh -c`, whose PATH is /usr/bin:/bin:/usr/sbin:/sbin; Docker Desktop keeps `docker` in
 * /usr/local/bin and in `.docker/bin` of the user's home, and podman in /opt/podman/bin or Homebrew's folder, none
 * of which that PATH holds, so a Mac with Docker Desktop said No engine. The engine is now also looked for in a fixed
 * list of those folders, appended to the end of PATH (the machine's own PATH still comes first):
 * - in the machine-side `container` script, as its first statement, behind a test that the machine says Darwin (the script is one
 *   text for every POSIX machine, and a Linux machine's execs do not carry the folders, so its facts must not find an engine its
 *   execs could not run);
 * - in each container exec of a Mac, as a head before the engine's words (`/bin/sh -c 'PATH="$PATH:..."; export PATH; exec "$@"' aicc
 *   docker exec -i ...`). The account's login shell reads the exec line (ssh runs `$SHELL -c <line>`), and a head the login shell
 *   passes through unchanged is the one form that reaches the engine under every login shell: a single-quoted word is literal in sh,
 *   csh, tcsh and fish alike, while `PATH=... docker` is sh's own form, and `env "PATH=$PATH:..."` is read by csh and tcsh, which take
 *   `$PATH:/` as a variable with a modifier and stop (Bad : modifier in $), and by PowerShell and nu, which read `$PATH` as their own.
 * Nothing in either holds text of a config, an entry or the machine's reading: the list is fixed, and `$HOME` is the
 * machine's own variable, expanded by the head's own /bin/sh inside double quotes.
 *
 * The scripts' run on a real sh with a stand-in engine in such a folder is container-script-sh.test.ts's (CI); this
 * file pins the words and what the app does with them. What is NOT shown: a real Mac with Docker Desktop (no runner
 * has the engine); the Mac legs run the stand-in through bash as sh.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { containerDidOf, openContainer, resetContainers, sweepContainers, type ContainerDeps } from '../../../src/main/remote-helper/container'
import { containerExecCommand, ENGINE_PATH_HEAD, ENGINE_PATH_WORDS, SUDO_STDIN_HEAD, hostScriptCommand, type ScriptContainer } from '../../../src/main/remote-helper/host-scripts'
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

/** What the account's login shell reads of an exec line itself: the text outside its single-quoted words (a single-quoted word is literal in sh, csh, tcsh and fish alike). */
function readByLoginShell(line: string): string { return line.replace(/'[^']*'/g, "''") }
/** A character a login shell may take as syntax of its own: a variable, a quote, a history, glob or brace mark, a separator, a redirection, an assignment. */
const LOGIN_SHELL_SPECIALS = /[$"`\\!*?[\]{}()<>|&;~#%^=]/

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

  it('make one head for an exec, with the same list: a /bin/sh whose one single-quoted word holds the assignment, then runs the engine\'s words', () => {
    expect(ENGINE_PATH_HEAD).toBe(`/bin/sh -c '${ENGINE_PATH_WORDS}; export PATH; exec "$@"' aicc `)
    // The login shell that reads the exec line passes a single-quoted word through unchanged, so the assignment (its $PATH, its double
    // quotes, its colons) is read by the head's own /bin/sh alone, as the sudo head's script is. Nothing else of the head is read by it.
    const inner = ENGINE_PATH_HEAD.slice('/bin/sh -c \''.length, ENGINE_PATH_HEAD.lastIndexOf('\''))
    expect(inner).not.toMatch(/['\\\r\n]/)
    expect(inner.startsWith('PATH="$PATH:')).toBe(true)
    expect(readByLoginShell(ENGINE_PATH_HEAD)).toBe('/bin/sh -c \'\' aicc ')
    expect(ENGINE_PATH_HEAD).toMatch(/^[\x20-\x7e]+$/)
  })

  it('leave nothing of an exec for the account\'s login shell to read but plain words, for every engine and every way the engine is run', () => {
    // Not a list of shells: ssh runs `$SHELL -c <line>`, and what a login shell reads of the line is what is outside its single-quoted
    // words. csh and tcsh read `$PATH:/` as a modifier and stop; PowerShell and nu read `$PATH` as their own; csh, tcsh and fish take no
    // `NAME=value command`; zsh expands `=cmd`. A word with none of these characters reads the same under all of them.
    for (const folders of [true, false] as const) {
      for (const engine of ['docker', 'podman'] as const) {
        for (const sudo of ['plain', 'n', 'stdin'] as const) {
          const c: ScriptContainer = { engine, id: ID, sudo, ...(folders ? { engineFolders: true as const } : {}) }
          const line = containerExecCommand(c, INNER)
          expect(readByLoginShell(line), `${engine} ${sudo} ${folders ? 'Mac' : 'other'}`).not.toMatch(LOGIN_SHELL_SPECIALS)
          expect(line.startsWith(ENGINE_PATH_HEAD), `${engine} ${sudo} ${folders ? 'Mac' : 'other'}`).toBe(folders)
        }
      }
    }
  })

  it('open the machine-side container script behind a test that the machine says Darwin, and nothing else of it changes', () => {
    // The script is one text for every POSIX machine, and a Linux machine's execs do not carry the folders (hostScriptCommand): the facts
    // must not find an engine in a folder that the execs could not run it from.
    // 2.1.3-beta.39 (lane CPC39): the same test says the machine is a Mac (the fact the execs' folders follow), so the fact and the folders cannot disagree.
    expect(ENGINE_FOLDERS_STEP).toBe(`case "$(uname -s 2>/dev/null)" in Darwin) mac=1; ${ENGINE_PATH_WORDS}; export PATH;; esac`)
    const text = scriptText('container')
    expect(text.startsWith(`mac=0; ${ENGINE_FOLDERS_STEP}; N=$1; `)).toBe(true)
    // One read of the kernel's name in the whole script: the folders step's own.
    expect(text.match(/uname/g)).toHaveLength(1)
    expect(text.match(/mac=1/g)).toHaveLength(1)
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
    expect(containerExecCommand(plain, INNER)).toBe(`${ENGINE_PATH_HEAD}docker exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ ...plain, engine: 'podman', sudo: 'n' }, INNER)).toBe(`${ENGINE_PATH_HEAD}sudo -n podman exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ ...plain, sudo: 'stdin', sudoLine: () => Buffer.from('x\n') }, INNER)).toBe(`${ENGINE_PATH_HEAD}${SUDO_STDIN_HEAD}docker exec -i ${ID} ${INNER}`)
  })

  it('leaves every other machine\'s exec exactly as it was', () => {
    expect(containerExecCommand({ engine: 'docker', id: ID, sudo: 'plain' }, INNER)).toBe(`docker exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ engine: 'podman', id: ID, sudo: 'n' }, INNER)).toBe(`sudo -n podman exec -i ${ID} ${INNER}`)
    expect(containerExecCommand({ engine: 'docker', id: ID, sudo: 'stdin', sudoLine: () => Buffer.from('x\n') }, INNER)).toBe(`${SUDO_STDIN_HEAD}docker exec -i ${ID} ${INNER}`)
  })

  it('takes the words through the host table the same way, and builds nothing from a name or an image', () => {
    const { command } = hostScriptCommand('probe', [N, D, I], { flavour: 'posix', container: plain })
    expect(command).toBe(`${ENGINE_PATH_HEAD}docker exec -i ${ID} ${INNER}`)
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
/** The machine's own answer to the script's `uname -s` test (the script's `mac` fact), whatever its record saved. */
let macFact: '0' | '1'
beforeEach(() => {
  resetContainers()
  macFact = '0'
  box = []
  let placed = false
  ssh = new FakeSsh({
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'container') return { stdout: result(n, { id: ID, state: 'running', platform: 'linux', sudo: 'plain', mac: macFact }) }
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

/** How a container exec's fixed script is run: the first contact's from its input (2.1.3-beta.43), every other's from the command. */
const sh = (script: string): string => (script === 'probe' ? '/bin/sh -s ' : "/bin/sh -c '")

describe('a tab\'s start from a Mac', () => {
  it('every exec in the container carries the folders; the machine-side facts script carries them in its own text', async () => {
    macFact = '1'
    const r = await openContainer(deps(), BOX('Darwin'), ENTRY)
    expect(r.ok).toBe(true)
    expect(box.length).toBeGreaterThan(0)
    for (const c of box) {
      expect(c.container?.folders, c.script).toBe(true)
      expect(c.command?.startsWith(`${ENGINE_PATH_HEAD}docker exec -i ${ID} ${sh(c.script)}`), c.script).toBe(true)
    }
    const facts = ssh.calls.find((c) => c.script === 'container')!
    expect(facts.container).toBeUndefined()
    expect(facts.command?.includes(ENGINE_FOLDERS_STEP)).toBe(true)
    if (r.ok) expect(r.machine.container).toMatchObject({ engine: 'docker', id: ID, sudo: 'plain', engineFolders: true })
    if (r.ok) expect(r.machine.did).toBe(containerDidOf(HOST_DID, 'maps-dev'))
  })

  it('a Check\'s sweep of a Mac\'s containers carries them too', async () => {
    macFact = '1'
    const s = await sweepContainers(deps(), BOX('Darwin'))
    expect(s.checked).toBe(1)
    expect(box.length).toBeGreaterThan(0)
    for (const c of box) expect(c.container?.folders, c.script).toBe(true)
  })

  // 2.1.3-beta.39 (lane CPC39): the execs follow what the machine says NOW, never the system its record saved (a record kept from
  // before a reinstall, or one whose Check never ran there, says Linux for a Mac).
  it('a machine whose record says Linux and whose uname says Darwin: its execs carry the folders', async () => {
    macFact = '1'
    const r = await openContainer(deps(), BOX('Linux'), ENTRY)
    expect(r.ok).toBe(true)
    expect(box.length).toBeGreaterThan(0)
    for (const c of box) {
      expect(c.container?.folders, c.script).toBe(true)
      expect(c.command?.startsWith(`${ENGINE_PATH_HEAD}docker exec -i ${ID} ${sh(c.script)}`), c.script).toBe(true)
    }
    if (r.ok) expect(r.machine.container).toMatchObject({ engine: 'docker', id: ID, sudo: 'plain', engineFolders: true })
  })

  it('a machine whose record says Darwin and whose uname says anything else: its execs are a Linux machine\'s', async () => {
    macFact = '0'
    const r = await openContainer(deps(), BOX('Darwin'), ENTRY)
    expect(r.ok).toBe(true)
    for (const c of box) {
      expect(c.container?.folders).toBeUndefined()
      expect(c.command?.startsWith(`docker exec -i ${ID} ${sh(c.script)}`), c.script).toBe(true)
    }
    if (r.ok) expect(r.machine.container?.engineFolders).toBeUndefined()
  })

  it('a Check\'s sweep follows the fact too, both ways', async () => {
    macFact = '1'
    await sweepContainers(deps(), BOX('Linux'))
    expect(box.length).toBeGreaterThan(0)
    for (const c of box) expect(c.container?.folders, c.script).toBe(true)
    box = []
    macFact = '0'
    await sweepContainers(deps(), BOX('Darwin'))
    expect(box.length).toBeGreaterThan(0)
    for (const c of box) expect(c.container?.folders, `${c.script} on a record that says Darwin`).toBeUndefined()
  })

  it('a script answer with no readable fact starts nothing in the container', async () => {
    ssh = new FakeSsh({ answer: (c) => (c.script === 'container' ? { stdout: result(c.values[0], { id: ID, state: 'running', platform: 'linux', sudo: 'plain' }) } : { code: 1 }) })
    await expect(openContainer(deps(), BOX('Darwin'), ENTRY)).rejects.toThrow(/did not answer about its container/)
    expect(ssh.calls.filter((c) => c.script !== 'container')).toHaveLength(0)
  })

  it('a Linux machine\'s execs are exactly what they were: no folders, no assignment', async () => {
    const r = await openContainer(deps(), BOX('Linux'), ENTRY)
    expect(r.ok).toBe(true)
    for (const c of box) {
      expect(c.container?.folders).toBeUndefined()
      expect(c.command?.startsWith(`docker exec -i ${ID} ${sh(c.script)}`), c.script).toBe(true)
    }
    if (r.ok) expect(r.machine.container?.engineFolders).toBeUndefined()
  })
})
