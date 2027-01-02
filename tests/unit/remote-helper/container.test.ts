/**
 * Containers under machines (2.1.3-beta.39, PR 2): a container tab's start
 * and end, as src/main/remote-helper/container.ts does them, against a fake
 * ssh that answers each fixed script as a machine and a Linux container
 * would. The real scripts' run on sh, in a real container, is the remote
 * helper e2e job's (tests/live/remote-container.live.ts and
 * tests/live/remote-sudo.live.ts); this file pins what the app asks and what
 * it keeps.
 *
 * What each case proves, by the requirement it covers:
 * - the exec line holds the container's id and the fixed script's own words,
 *   never its name, its image or the config's text;
 * - a stopped container is Stopped (join) or started (start), a name the
 *   engine has not is Not found, an engine that cannot be run is No engine,
 *   a Windows container or a system with no helper build is Not supported;
 * - the engine's sudo order: its user's own rights, then `sudo -n`, then the
 *   config's saved password as the first line of the exec's input, and the
 *   password is never in a command, a log line, a record or the container;
 * - nothing stays in a container between sessions: the last session's end
 *   removes the helper's folder (after `list` says none is left), a second
 *   tab keeps it, a helper found there is swept at a start, a container
 *   that stopped keeps its leftover named until a Check sweeps it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CONTAINER_END_POLL_MS, containerDidOf, leftoverContainers, openContainer, readContainerFacts, resetContainers, sudoPolicyOf, sweepContainers, sweepContainersWithin, type ContainerDeps, type ContainerOpen } from '../../../src/main/remote-helper/container'
import { SUDO_STDIN_HEAD } from '../../../src/main/remote-helper/host-scripts'
import { RemoteMachines, type BundledHelpers, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { hostHelperRow, type BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import type { ContainerEntry } from '../../../src/shared/container-entries'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const SHA = 'c'.repeat(64)
const HOST_DID = '0123456789abcdef0123456789abcdef'
const ID = 'ab'.repeat(32)
const SECRET = 'correct horse battery'
const HELPER_BYTES = Buffer.from('not a real helper, only bytes')

const ROW = hostHelperRow('Linux', 'x86_64')!
const ROW_ARM = hostHelperRow('Linux', 'aarch64')!
const helperOf = (row: { id: BundledHostHelper['id']; path: string }): BundledHostHelper => ({ id: row.id, path: row.path, file: `/x/${row.path}`, version: '0.1.0', sha256: SHA, size: HELPER_BYTES.length, folder: `0.1.0-${SHA.slice(0, 12)}` })
const BUNDLED: BundledHelpers = { ok: true, helpers: [helperOf(ROW), helperOf(ROW_ARM)] }

const HOST: RemoteMachineRecord = {
  did: HOST_DID, host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null,
  path: '/usr/bin:/bin', lang: null, helper: { path: ROW.path, version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const ENTRY: ContainerEntry = { name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', image: 'registry.example/maps-img:3', addedAt: 5 }
const HOST_WITH = (...containers: ContainerEntry[]): RemoteMachineRecord => ({ ...HOST, containers })

/** What the scenario's machine and container are, and what happened to them. */
interface Scene {
  /** The engine's answer for the container: exited, running. */
  state: string
  platform: 'linux' | 'windows'
  /** The machine's own `uname -s` as the script's `mac` fact says it (1 on Darwin), whatever the record saved (2.1.3-beta.39, lane CPC39). */
  mac: '0' | '1'
  /** How the machine runs its engine: the policy the app asked is answered when it can; `need` is the weakest one that works. */
  need: 'plain' | 'n' | 'stdin'
  noEngine: boolean
  noContainer: boolean
  cannotStart: boolean
  /** The container's own system and architecture, as its probe says. */
  os: string
  arch: string
  /** The helper is in the container already (a second tab's, or a crash's leftover). */
  placed: boolean
  /** The sessions its helper keeps there, as `list` counts them, one answer per call (the last repeats). */
  sessions: number[]
  /** The container does not answer its first read (no /bin/sh). */
  silent: boolean
  /** The container is gone or stopped: every exec in it fails. */
  dead: boolean
  /** The helper's list exec fails (its answer cannot be read), the helper being there. */
  listFails: boolean
  /** The `homeskills` script refuses (the app's skills cannot be taken out). */
  skillsRefused?: boolean
  /** The password sudo would take, when it asks. */
  password?: string
  /** A refusal word the machine's script answers with, whatever is asked (a sudo that keeps no ticket: no-ticket). */
  word?: string
  hostCalls: ExecCall[]
  boxCalls: ExecCall[]
}
let scene: Scene
let ssh: FakeSsh
let logs: string[]

const fresh = (over: Partial<Scene> = {}): Scene => ({ state: 'running', platform: 'linux', mac: '0', need: 'plain', noEngine: false, noContainer: false, cannotStart: false, os: 'Linux', arch: 'x86_64', placed: false, sessions: [0], silent: false, dead: false, listFails: false, hostCalls: [], boxCalls: [], ...over })

const RANK = { plain: 0, n: 1, stdin: 2 } as const

/** What a container exec answers, by script. */
function inBox(c: ExecCall): { stdout?: string; code?: number } {
  const n = c.values[0]
  switch (c.script) {
    case 'probe':
      if (scene.silent) return { code: 127, stdout: '' }
      return { stdout: result(n, { os: scene.os, arch: scene.arch, home: '/root', shell: '/bin/bash', path: '/usr/bin:/bin', 'il-path': '/usr/local/bin:/usr/bin:/bin', lang: 'C.UTF-8', 'il-claude': '/usr/local/bin/claude' }) }
    case 'version':
      return scene.placed ? { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` } : { stdout: `AICC-HASH ${n} missing\n` }
    case 'install':
      return { stdout: result(n, { hash: SHA }) }
    case 'commit':
      scene.placed = true
      return { stdout: result(n, {}) }
    case 'selftest':
      return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} ${JSON.stringify({ ok: true, checks: [{ name: 'a', ok: true }] })}\n` }
    case 'sweep':
      return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, {})}` }
    case 'list': {
      if (scene.listFails) return { code: 1, stdout: '' }
      const k = scene.boxCalls.filter((x) => x.script === 'list').length - 1
      const sessions = Array.from({ length: scene.sessions[Math.min(k, scene.sessions.length - 1)] }, (_, i) => ({ sid: `s${i}` }))
      return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
    }
    case 'homeskills':
      return { stdout: scene.skillsRefused ? `AICC-RESULT ${n} end refused home-open-to-others\n` : result(n, {}) }
    case 'remove':
      scene.placed = false
      return { stdout: result(n, {}) }
    default:
      return { code: 1 }
  }
}

function onHost(c: ExecCall): { stdout?: string; code?: number } {
  const [n, , , operation, engine, policy, name] = c.values
  if (scene.word) return { stdout: `AICC-RESULT ${n} end refused ${scene.word}\n` }
  if (scene.noEngine) return { stdout: `AICC-RESULT ${n} end refused no-engine\n` }
  if (scene.noContainer || name !== ENTRY.name) return { stdout: `AICC-RESULT ${n} end refused no-container\n` }
  // The weakest policy that works, from the ones the app tried in order (the script tries plain, then sudo -n, then the password).
  // A way the entry does not allow is No engine (no sudo asked for); where sudo is allowed, what stands in the way is the sudo's password.
  const works = RANK[policy as keyof typeof RANK] >= RANK[scene.need]
  if (!works) return { stdout: `AICC-RESULT ${n} end refused ${policy === 'plain' ? 'no-engine' : 'no-sudo'}\n` }
  const used: 'plain' | 'n' | 'stdin' = scene.need
  if (used === 'stdin' && c.stdin.toString().split('\n')[0] !== scene.password) return { stdout: `AICC-RESULT ${n} end refused no-sudo\n` }
  if (scene.state !== 'running' && operation === 'start') {
    if (scene.cannotStart) return { stdout: `AICC-RESULT ${n} end refused cannot-start\n` }
    scene.state = 'running'
  }
  void engine
  return { stdout: result(n, { id: ID, state: scene.state, platform: scene.platform, sudo: used, mac: scene.mac }) }
}

function deps(over: Partial<ContainerDeps> = {}): ContainerDeps {
  return {
    runner: ssh,
    installId: () => 'f'.repeat(32),
    bundled: async () => BUNDLED,
    log: (line) => logs.push(line),
    readFile: async () => HELPER_BYTES,
    now: () => 1_700_000_000_000,
    sleep: async () => {},
    ...over,
  }
}

beforeEach(() => {
  resetContainers()
  logs = []
  scene = fresh()
  ssh = new FakeSsh({
    answer: (c) => {
      if (c.script === 'container') { scene.hostCalls.push(c); return onHost(c) }
      if (c.container) { scene.boxCalls.push(c); return scene.dead ? { code: 126 } : inBox(c) }
      return { code: 1 }
    },
  })
})
afterEach(() => resetContainers())

async function opened(entry: ContainerEntry = ENTRY, password?: string, host: RemoteMachineRecord = HOST_WITH(entry)): Promise<Extract<ContainerOpen, { ok: true }>> {
  const r = await openContainer(deps(), host, entry, password)
  if (!r.ok) throw new Error(`not opened: ${r.reason}: ${r.why}`)
  return r
}

const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }

// 2.1.3-beta.39 (lane CPC39): a Mac's container execs are made from what the machine says it is NOW (`uname -s`, the script's `mac` fact), never
// from the system the record saved; the reader takes the fact strictly, as it takes every other one.
describe('the container script\'s `mac` fact', () => {
  const N = '0123456789abcdef0123456789abcdef'
  const FACTS = { id: ID, state: 'running', platform: 'linux', sudo: 'plain' }
  it.each([['0', false], ['1', true]])('mac %s is read as %s, and kept with the other facts', (word, mac) => {
    const r = readContainerFacts(result(N, { ...FACTS, mac: word }), N)
    expect(r).toEqual({ ok: true, facts: { id: ID, state: 'running', system: 'linux', sudo: 'plain', mac } })
  })

  it.each([['2'], ['yes'], ['darwin'], [''], ['01'], ['1 1']])('mac %j is not a fact: nothing is read', (word) => {
    expect(readContainerFacts(result(N, { ...FACTS, mac: word }), N)).toEqual({ ok: false, word: null })
  })

  it('a script answer with no mac line (a script of an earlier build) is not read: nothing is made from a guess', () => {
    expect(readContainerFacts(result(N, FACTS), N)).toEqual({ ok: false, word: null })
  })

  it('a refusal still says its word, with or without the fact', () => {
    expect(readContainerFacts(result(N, {}, 'refused no-engine'), N)).toEqual({ ok: false, word: 'no-engine' })
  })
})

describe('containerDidOf and the sudo policy', () => {
  it('a container\'s device id is 32 lower-case hex, the same each time, and differs by machine and by container', () => {
    const a = containerDidOf(HOST_DID, 'maps-dev')
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(containerDidOf(HOST_DID, 'maps-dev')).toBe(a)
    expect(containerDidOf(HOST_DID, 'other')).not.toBe(a)
    expect(containerDidOf('f'.repeat(32), 'maps-dev')).not.toBe(a)
    expect(a).not.toBe(HOST_DID)
  })

  it('no sudo on the entry: the user\'s own rights only; sudo with no saved password: sudo -n; with one that fits: the password', () => {
    expect(sudoPolicyOf({ sudo: false }, SECRET)).toBe('plain')
    expect(sudoPolicyOf({ sudo: true }, undefined)).toBe('n')
    expect(sudoPolicyOf({ sudo: true }, SECRET)).toBe('stdin')
    // A password the helper cannot take as one line is not used.
    expect(sudoPolicyOf({ sudo: true }, 'two\nlines')).toBe('n')
  })
})

describe('opening a container', () => {
  it('a running container: its facts are read on the machine, the helper is placed in it through the engine\'s exec, and the tab\'s record is the container\'s', async () => {
    const r = await opened()
    expect(scene.hostCalls).toHaveLength(1)
    expect(scene.hostCalls[0].container).toBeUndefined()
    expect(scene.hostCalls[0].values.slice(3)).toEqual(['inspect', 'docker', 'plain', 'maps-dev'])
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['probe', 'version', 'install', 'commit', 'version', 'selftest'])
    // The helper's bytes go in through the exec's input, hash-checked against the manifest's, then committed.
    expect(scene.boxCalls[2].stdin.equals(HELPER_BYTES)).toBe(true)
    expect(r.machine).toMatchObject({ os: 'Linux', arch: 'x86_64', home: '/root', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude', path: '/usr/local/bin:/usr/bin:/bin', host: 'linux-box.lan', user: 'dev', port: 22 })
    expect(r.machine.did).toBe(containerDidOf(HOST_DID, 'maps-dev'))
    expect(r.machine.helper).toEqual({ path: ROW.path, version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` })
    expect(r.machine.container).toMatchObject({ engine: 'docker', id: ID, sudo: 'plain' })
    expect(r.machine.check.ok).toBe(true)
    // The entries are the host's, never the container's own.
    expect(r.machine).not.toHaveProperty('containers')
  })

  it('every exec in the container holds the id and the fixed script\'s words, and nothing of the entry, the image or the config', async () => {
    await opened()
    for (const c of scene.boxCalls) {
      expect(c.container).toEqual({ engine: 'docker', id: ID, sudo: 'plain' })
      // The first contact's script is on the input (2.1.3-beta.43); every other's is in the command.
      expect(c.command).toMatch(c.script === 'probe' ? /^docker exec -i [0-9a-f]{64} \/bin\/sh -s( [0-9a-f]{32}){3}$/ : /^docker exec -i [0-9a-f]{64} \/bin\/sh -c '[^']*' aicc [0-9a-f]{32} [0-9a-f]{32} [0-9a-f]{32}( [^ ]*)*$/)
      expect(c.command).not.toContain('maps-dev')
      expect(c.command).not.toContain('maps-img')
      expect(c.values.join(' ')).not.toContain('maps-img')
      expect(c.values.join(' ')).not.toContain('maps-dev')
    }
    // The device folder's id inside the container is the derived one, not the machine's.
    expect(scene.boxCalls.every((c) => c.values[1] === containerDidOf(HOST_DID, 'maps-dev'))).toBe(true)
  })

  it('a second tab finds the helper in place: nothing uploaded, the sessions that ended swept, the folder kept for both', async () => {
    await opened()
    scene.boxCalls.length = 0
    await opened()
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['probe', 'version', 'sweep'])
  })

  it('a stopped container its entry joins is Stopped: no start, nothing placed', async () => {
    scene.state = 'exited'
    const r = await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)
    expect(r).toMatchObject({ ok: false, reason: 'containerStopped' })
    expect(scene.hostCalls.map((c) => c.values[3])).toEqual(['inspect'])
    expect(scene.boxCalls).toHaveLength(0)
    expect(scene.state).toBe('exited')
  })

  it('a stopped container its entry starts is started, then joined', async () => {
    scene.state = 'exited'
    const entry: ContainerEntry = { ...ENTRY, mode: 'start' }
    const r = await openContainer(deps(), HOST_WITH(entry), entry)
    expect(r.ok).toBe(true)
    expect(scene.hostCalls.map((c) => c.values[3])).toEqual(['inspect', 'start'])
    expect(scene.state).toBe('running')
    expect(scene.boxCalls.length).toBeGreaterThan(0)
  })

  it('a stopped container that will not start is Stopped', async () => {
    scene.state = 'exited'
    scene.cannotStart = true
    const entry: ContainerEntry = { ...ENTRY, mode: 'start' }
    expect(await openContainer(deps(), HOST_WITH(entry), entry)).toMatchObject({ ok: false, reason: 'containerStopped' })
    expect(scene.boxCalls).toHaveLength(0)
  })

  it('a name the engine has no container for is Not found; an engine that cannot be run is No engine', async () => {
    scene.noContainer = true
    expect(await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)).toMatchObject({ ok: false, reason: 'containerNotFound' })
    scene.noContainer = false
    scene.noEngine = true
    expect(await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)).toMatchObject({ ok: false, reason: 'containerNoEngine' })
    expect(scene.boxCalls).toHaveLength(0)
  })

  it('a Windows container is Not supported, and nothing is exec\'d in it', async () => {
    scene.platform = 'windows'
    expect(await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)).toMatchObject({ ok: false, reason: 'containerNotSupported' })
    expect(scene.boxCalls).toHaveLength(0)
  })

  it('a container of a system or an architecture this build carries no helper for is Not supported, nothing uploaded', async () => {
    for (const [os, arch] of [['Linux', 'riscv64'], ['FreeBSD', 'x86_64'], ['Linux', 'unknown']]) {
      scene = fresh({ os, arch })
      const r = await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)
      expect(r, `${os} ${arch}`).toMatchObject({ ok: false, reason: 'containerNotSupported' })
      expect(scene.boxCalls.map((c) => c.script), `${os} ${arch}`).toEqual(['probe'])
    }
  })

  it('an arm64 container takes the arm64 helper of this build', async () => {
    scene = fresh({ arch: 'aarch64' })
    const r = await opened()
    expect(r.machine.helper.path).toBe(ROW_ARM.path)
    expect(r.machine.arch).toBe('aarch64')
  })

  it('a container that does not run the first read (no /bin/sh) is Not supported', async () => {
    scene.silent = true
    expect(await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)).toMatchObject({ ok: false, reason: 'containerNotSupported' })
  })

  it('a helper file that is not the size its manifest names, or a hash the container reports other than the manifest\'s, places nothing and says so', async () => {
    await expect(openContainer(deps({ readFile: async () => Buffer.from('short') }), HOST_WITH(ENTRY), ENTRY)).rejects.toThrow(/not the size its manifest names/)
    scene = fresh()
    ssh = new FakeSsh({ answer: (c) => (c.script === 'container' ? onHost(c) : c.container ? (c.script === 'install' ? { stdout: result(c.values[0], { hash: 'd'.repeat(64) }) } : inBox(c)) : { code: 1 }) })
    await expect(openContainer(deps(), HOST_WITH(ENTRY), ENTRY)).rejects.toThrow(/not the one of this build/)
    expect(ssh.calls.map((c) => c.script)).toContain('discard')
  })
})

describe('the engine\'s sudo', () => {
  it('no sudo on the entry: the engine runs by its user\'s own rights, and nothing is typed to it', async () => {
    const r = await opened()
    expect(scene.hostCalls[0].values[5]).toBe('plain')
    expect(scene.hostCalls[0].stdin.length).toBe(0)
    expect(r.machine.container?.sudo).toBe('plain')
  })

  it('sudo with no saved password: sudo -n is what runs the engine, in the host read and in every exec', async () => {
    scene.need = 'n'
    const entry: ContainerEntry = { ...ENTRY, sudo: true }
    const r = await openContainer(deps(), HOST_WITH(entry), entry)
    expect(r.ok).toBe(true)
    expect(scene.hostCalls[0].values[5]).toBe('n')
    expect(scene.boxCalls.length).toBeGreaterThan(0)
    for (const c of scene.boxCalls) {
      expect(c.container?.sudo).toBe('n')
      expect(c.command).toMatch(/^sudo -n docker exec -i /)
    }
  })

  it('sudo that asks for a password with none saved is Needs sudo password (Edit config mends it), never a prompt, and says why in words: the engine needs sudo here and no sudo password is saved for this config', async () => {
    scene.need = 'stdin'
    scene.password = SECRET
    const entry: ContainerEntry = { ...ENTRY, sudo: true }
    const r = await openContainer(deps(), HOST_WITH(entry), entry)
    expect(r).toMatchObject({ ok: false, reason: 'containerSudo' })
    if (r.ok) return
    expect(r.why).toMatch(/needs sudo/)
    expect(r.why).toMatch(/no sudo password is saved/)
    // A start that never needed sudo keeps the plain words.
    scene.noEngine = true
    const plain = await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)
    expect(plain).toMatchObject({ ok: false, reason: 'containerNoEngine' })
    if (!plain.ok) expect(plain.why).not.toMatch(/sudo/)
    // An entry that says sudo names it with the engine: where the engine is not there, its sudo may be the one that is not.
    const withSudo = await openContainer(deps(), HOST_WITH(entry), entry)
    expect(withSudo).toMatchObject({ ok: false, reason: 'containerNoEngine' })
    if (!withSudo.ok) expect(withSudo.why).toMatch(/container engine, or its sudo, could not be run for it/)
  })

  it('a saved password the machine\'s sudo does not take is Needs sudo password too (Edit config), and says the saved password was not taken', async () => {
    scene.need = 'stdin'
    scene.password = 'another'
    const entry: ContainerEntry = { ...ENTRY, sudo: true }
    const r = await openContainer(deps(), HOST_WITH(entry), entry, SECRET)
    expect(r).toMatchObject({ ok: false, reason: 'containerSudo' })
    if (!r.ok) {
      expect(r.why).toMatch(/saved sudo password/)
      expect(r.why).not.toContain(SECRET)
    }
  })

  it('a sudo that takes the password and keeps no ticket between two commands is No engine, and says so in the words of the machine\'s sudo (not Not found, not a password to save)', async () => {
    scene.word = 'no-ticket'
    const entry: ContainerEntry = { ...ENTRY, sudo: true }
    const r = await openContainer(deps(), HOST_WITH(entry), entry, SECRET)
    expect(r).toMatchObject({ ok: false, reason: 'containerNoEngine' })
    if (!r.ok) {
      expect(r.why).toMatch(/keeps no ticket/)
      expect(r.why).not.toContain(SECRET)
    }
    expect(scene.boxCalls).toHaveLength(0)
  })

  it('an entry that says no sudo, on a machine where its user cannot run the engine, is No engine and names no sudo password', async () => {
    scene.need = 'n'
    const r = await openContainer(deps(), HOST_WITH(ENTRY), ENTRY)
    expect(r).toMatchObject({ ok: false, reason: 'containerNoEngine' })
    if (!r.ok) expect(r.why).not.toMatch(/sudo password/)
  })

  it('the saved sudo password is the first line of the engine exec\'s input, and nowhere else: not in a command, a log line, the record or the container', async () => {
    scene.need = 'stdin'
    scene.password = SECRET
    const entry: ContainerEntry = { ...ENTRY, sudo: true }
    const r = await openContainer(deps(), HOST_WITH(entry), entry, SECRET)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // The host read takes it as its input's first line; every container exec does, for sudo to read.
    expect(scene.hostCalls[0].values[5]).toBe('stdin')
    expect(scene.hostCalls[0].stdin.toString()).toBe(`${SECRET}\n`)
    for (const c of scene.boxCalls) {
      expect(c.command?.startsWith(`${SUDO_STDIN_HEAD}docker exec -i `)).toBe(true)
      expect(c.stdin.toString().startsWith(`${SECRET}\n`)).toBe(true)
    }
    // What the container's own program gets after that line is only the script's input: the helper's bytes for the upload, nothing for the rest.
    const install = scene.boxCalls.find((c) => c.script === 'install')!
    expect(install.stdin.subarray(SECRET.length + 1).equals(HELPER_BYTES)).toBe(true)
    const everything = [...ssh.calls.map((c) => c.command ?? ''), ...ssh.calls.flatMap((c) => c.args), ...ssh.calls.flatMap((c) => c.values), ...logs, JSON.stringify(r.machine), ...Object.keys(r.machine), ...Object.keys(r.machine.container ?? {})].join('\n')
    expect(everything).not.toContain(SECRET)
    // The record carries a way to ask for the line, never the password as data.
    expect(Object.values(r.machine).some((v) => v === SECRET)).toBe(false)
    expect(typeof r.machine.container?.sudoLine).toBe('function')
    expect(r.machine).not.toHaveProperty('sudoPassword')
    expect(Object.keys(HOST)).not.toContain('sudoPassword')
  })

  it('a password that does not fit one line is not used: the policy falls to sudo -n', async () => {
    scene.need = 'n'
    const entry: ContainerEntry = { ...ENTRY, sudo: true }
    await openContainer(deps(), HOST_WITH(entry), entry, 'a\nb')
    expect(scene.hostCalls[0].values[5]).toBe('n')
    expect(scene.hostCalls[0].stdin.length).toBe(0)
  })
})

describe('nothing stays in a container between sessions', () => {
  it('the last session\'s end removes the helper\'s folder, after `list` says none is left', async () => {
    const r = await opened()
    scene.boxCalls.length = 0
    r.release()
    await settle()
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['list', 'remove'])
    expect(scene.placed).toBe(false)
    expect(logs.some((l) => l.includes('removed the session helper\'s folder from container maps-dev'))).toBe(true)
  })

  it('a session still there waits: the folder is removed only once `list` counts none', async () => {
    scene.sessions = [2, 1, 0]
    const r = await opened()
    scene.boxCalls.length = 0
    r.release()
    await settle()
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['list', 'list', 'list', 'remove'])
    expect(scene.placed).toBe(false)
  })

  it('a session that never ends leaves the folder, named for the next start or Check to sweep', async () => {
    scene.sessions = [1]
    let t = 1_700_000_000_000
    const r = await openContainer(deps({ now: () => t, sleep: async () => { t += CONTAINER_END_POLL_MS * 5 } }), HOST_WITH(ENTRY), ENTRY)
    if (!r.ok) throw new Error('not opened')
    r.release()
    await settle()
    expect(scene.boxCalls.filter((c) => c.script === 'remove')).toHaveLength(0)
    expect(scene.placed).toBe(true)
    expect(leftoverContainers(HOST_DID)).toEqual(['maps-dev'])
  })

  it('two tabs: the first one\'s end leaves the folder for the second; the second one\'s end removes it', async () => {
    const one = await opened()
    const two = await opened()
    scene.boxCalls.length = 0
    one.release()
    await settle()
    expect(scene.boxCalls).toHaveLength(0)
    expect(scene.placed).toBe(true)
    two.release()
    await settle()
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['list', 'remove'])
    expect(scene.placed).toBe(false)
  })

  it('a release is idempotent: a tab that ends twice lets go once', async () => {
    const one = await opened()
    const two = await opened()
    scene.boxCalls.length = 0
    one.release()
    one.release()
    await settle()
    expect(scene.boxCalls).toHaveLength(0)
    two.release()
    await settle()
    expect(scene.boxCalls.filter((c) => c.script === 'remove')).toHaveLength(1)
  })

  it('a container that cannot be read at the end (stopped, gone) is named as left, and nothing is removed from this computer', async () => {
    const r = await opened()
    scene.dead = true
    r.release()
    await settle()
    expect(leftoverContainers(HOST_DID)).toEqual(['maps-dev'])
    expect(logs.some((l) => l.includes('could not be removed from container maps-dev'))).toBe(true)
  })

  it('a list that cannot be read while the helper is there leaves the folder to the next sweep: a holder of an earlier run may be in it, so nothing is removed', async () => {
    const r = await opened()
    scene.listFails = true
    scene.boxCalls.length = 0
    r.release()
    await settle()
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['list', 'version'])
    expect(scene.boxCalls.some((c) => c.script === 'remove')).toBe(false)
    expect(scene.placed).toBe(true)
    expect(leftoverContainers(HOST_DID)).toEqual(['maps-dev'])
  })

  it('no helper there at the end (it was never placed, or is gone): the folder is asked to go anyway, and its answer says there was none', async () => {
    const r = await opened()
    scene.placed = false
    scene.listFails = true
    scene.boxCalls.length = 0
    r.release()
    await settle()
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['list', 'version', 'remove'])
    expect(leftoverContainers(HOST_DID)).toEqual([])
  })

  it('a start that could not place the helper removes what it made and says why', async () => {
    ssh = new FakeSsh({ answer: (c) => (c.script === 'container' ? onHost(c) : c.container ? (c.script === 'selftest' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\nnothing\n` } : inBox(c)) : { code: 1 }) })
    await expect(openContainer(deps(), HOST_WITH(ENTRY), ENTRY)).rejects.toThrow(/self-test/)
    expect(ssh.calls.map((c) => c.script)).toContain('remove')
  })
})

describe('the leftover sweep at a Check and a Remove', () => {
  it('a running container of an entry: its ended sessions are swept, and with none left its folder is removed', async () => {
    scene.placed = true
    const host = HOST_WITH(ENTRY, { ...ENTRY, name: 'other' })
    const out = await sweepContainers(deps(), host)
    expect(out).toEqual({ checked: 2, removed: 1, kept: 0, unread: 1 })
    expect(scene.boxCalls.map((c) => c.script)).toEqual(['probe', 'sweep', 'list', 'remove'])
    expect(scene.placed).toBe(false)
  })

  it('a container a tab holds is left alone; one a session is in is kept; one that is stopped is counted unread', async () => {
    const r = await opened()
    scene.boxCalls.length = 0
    expect(await sweepContainers(deps(), HOST_WITH(ENTRY))).toEqual({ checked: 1, removed: 0, kept: 1, unread: 0 })
    expect(scene.boxCalls).toHaveLength(0)
    r.release()
    await settle()
    scene.placed = true
    scene.sessions = [1]
    expect(await sweepContainers(deps(), HOST_WITH(ENTRY))).toMatchObject({ removed: 0, kept: 1 })
    scene.state = 'exited'
    expect(await sweepContainers(deps(), HOST_WITH(ENTRY))).toMatchObject({ unread: 1 })
  })

  it('a sweep never uses the saved sudo password (it belongs to a config): an entry that needs sudo is read by sudo -n only', async () => {
    scene.need = 'n'
    scene.placed = true
    const entry: ContainerEntry = { ...ENTRY, sudo: true }
    await sweepContainers(deps(), HOST_WITH(entry))
    expect(scene.hostCalls[0].values[5]).toBe('n')
    expect(ssh.calls.every((c) => c.stdin.length === 0 || c.script === 'install')).toBe(true)
  })

  it('sweepContainersWithin gives its answer when the sweep ends first, and says it is late when it does not (the sweep keeps running, never throws)', async () => {
    scene.placed = true
    const soon = await sweepContainersWithin(deps(), HOST_WITH(ENTRY), 5_000)
    expect(soon).toMatchObject({ checked: 1, removed: 1 })
    // A sweep that hangs (an engine that does not answer) is let go of at the bound; the Remove it rides on goes on.
    const t0 = Date.now()
    const late = await sweepContainersWithin(deps({ bundled: () => new Promise(() => {}) }), HOST_WITH(ENTRY), 25)
    expect(late).toBe('late')
    expect(Date.now() - t0).toBeLessThan(2_000)
  })

  it('a machine with no entries is no work', async () => {
    expect(await sweepContainers(deps(), HOST)).toEqual({ checked: 0, removed: 0, kept: 0, unread: 0 })
    expect(ssh.calls).toHaveLength(0)
  })
})

// LEFT44 (c): the skills a CLI lists from its own folder in a container are taken out again when the app's own folder is (the
// last tab's end, the sweep at a Check, the Remove of the machine), by the script a machine's Remove runs, with no names.
describe('the app\'s skills leave a container with the helper\'s folder', () => {
  const HOMES = [{ home: '.codex', on: true }, { home: '.other', on: false }]
  const withSkills = (): ContainerDeps => deps({ skillHomes: () => HOMES })
  const scripts = (): string[] => scene.boxCalls.map((c) => c.script)
  const taken = (): string[][] => scene.boxCalls.filter((c) => c.script === 'homeskills').map((c) => c.values.slice(4))
  const BOTH = [['.codex', '-'], ['.other', '-']]
  const openedWithSkills = async (): Promise<Extract<ContainerOpen, { ok: true }>> => {
    const r = await openContainer(withSkills(), HOST_WITH(ENTRY), ENTRY)
    if (!r.ok) throw new Error(`not opened: ${r.why}`)
    return r
  }

  it('the last tab\'s end takes them out of every such folder before the helper\'s folder goes', async () => {
    const r = await openedWithSkills()
    scene.boxCalls.length = 0
    r.release()
    await settle()
    expect(scripts()).toEqual(['list', 'homeskills', 'homeskills', 'remove'])
    expect(taken()).toEqual(BOTH)
    expect(logs.filter((l) => l.includes('the app\'s skills'))).toEqual([])
  })

  it('a second tab still running keeps them; its own end takes them', async () => {
    const one = await openedWithSkills()
    const two = await openedWithSkills()
    scene.boxCalls.length = 0
    one.release()
    await settle()
    expect(scripts()).toEqual([])
    two.release()
    await settle()
    expect(taken()).toEqual(BOTH)
  })

  it('a Check\'s sweep takes them with a folder a session left, and leaves them where a session is still there', async () => {
    scene.placed = true
    scene.sessions = [1]
    await sweepContainers(withSkills(), HOST_WITH(ENTRY))
    expect(taken()).toEqual([])
    scene.sessions = [0]
    scene.boxCalls.length = 0
    await sweepContainers(withSkills(), HOST_WITH(ENTRY))
    expect(scripts()).toEqual(['probe', 'sweep', 'list', 'homeskills', 'homeskills', 'remove'])
    expect(taken()).toEqual(BOTH)
  })

  it('a Remove of the machine takes them by what the machines list gives its containers', async () => {
    let stored: unknown = { v: 1, installId: 'f'.repeat(32), machines: [] }
    const m = new RemoteMachines({ runner: ssh, store: { read: () => stored, write: (f) => { stored = f } }, bundled: async () => BUNDLED, inUse: () => 0, log: (l) => { logs.push(l) }, skillHomes: () => HOMES })
    scene.placed = true
    expect(await sweepContainersWithin(m.containerDeps(), HOST_WITH(ENTRY), 5_000)).toMatchObject({ checked: 1, removed: 1 })
    expect(taken()).toEqual(BOTH)
  })

  it('where another entry on the list is the same computer, the sweep at a Check or a Remove leaves them and still removes the folder', async () => {
    scene.placed = true
    await sweepContainers({ ...withSkills(), sharedComputer: () => true }, HOST_WITH(ENTRY))
    expect(scripts()).toEqual(['probe', 'sweep', 'list', 'remove'])
    expect(scene.placed).toBe(false)
  })

  it('the machines list tells its containers where another entry is the same computer', async () => {
    const other = { ...HOST, did: 'b'.repeat(32), host: '10.0.0.9', hostKeys: ['SHA256:' + 'k'.repeat(43)] }
    let stored: unknown = { v: 1, installId: 'f'.repeat(32), machines: [{ ...HOST, hostKeys: other.hostKeys }, other] }
    const m = new RemoteMachines({ runner: ssh, store: { read: () => stored, write: (f) => { stored = f } }, bundled: async () => BUNDLED, inUse: () => 0, log: (l) => { logs.push(l) }, skillHomes: () => HOMES })
    scene.placed = true
    expect(await sweepContainersWithin(m.containerDeps(), m.get(HOST_DID)!, 5_000)).toMatchObject({ checked: 0 })
    expect(await sweepContainersWithin(m.containerDeps(), { ...m.get(HOST_DID)!, containers: [ENTRY] }, 5_000)).toMatchObject({ checked: 1, removed: 1 })
    expect(taken()).toEqual([])
  })

  it('a script that refuses is logged in one line with no path, and the helper\'s folder still goes', async () => {
    const r = await openedWithSkills()
    scene.skillsRefused = true
    r.release()
    await settle()
    expect(scene.placed).toBe(false)
    expect(logs.filter((l) => l.includes('the app\'s skills in its .codex folder there were not all taken away'))).toHaveLength(1)
    expect(leftoverContainers(HOST_DID)).toEqual([])
  })
})

