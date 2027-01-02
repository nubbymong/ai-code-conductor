/**
 * A tab in a container, through the session helper (2.1.3-beta.39, containers
 * under machines, PR 2): the machine's container facts, the helper placed
 * inside the container, the record a tab then runs from, and the helper taken
 * out again when the last session there ends.
 *
 * How it works, and the parts it does NOT add:
 * - Every exec of a container tab is one of today's fixed scripts, run
 *   through the engine's own exec (host-scripts.ts ScriptContainer: `[sudo ]
 *   <engine> exec -i <id> /bin/sh -c '<script>' aicc <values>`; the probe as
 *   `/bin/sh -s <values>`, its text on the input). No new
 *   program, no new protocol: the holder, the bridge and the helper are the
 *   ones a machine runs, here in the container, in a folder of their own
 *   under the container user's home (0700, checked as on a machine).
 * - The container's id is read FRESH at each start by the machine's own
 *   engine (the `container` script: name to id, state, platform, and how the
 *   engine was run), never saved; an entry keeps a name.
 * - The device id inside a container is derived from the machine's and the
 *   container's name (containerDidOf), so a container that shares the user's
 *   home with its machine (a bind mount) cannot collide with the machine's own
 *   folder, and two containers never share one.
 * - Nothing stays in a container between sessions (the decision for question
 *   3): the helper is placed at a start (a second tab in the same container
 *   finds it and uses it), and the device folder is removed when the last
 *   session there ends, after the sessions have ended (`list`, then
 *   `remove`), the app's skills in the CLI folders of its home going first.
 *   What a crash leaves is swept at the next start there and at a
 *   Check (sweepContainers); a container stopped before that keeps what was
 *   in it, named in the log and by leftoverContainers().
 * - The engine's sudo: the user's own rights first, then `sudo -n`, then (only
 *   where the config saves a sudo password) the password as the first line of
 *   the exec's input, which the machine's own shell reads and hands to an
 *   auth-only `sudo -S -v`, the exec itself running under `sudo -n` in the
 *   same shell (host-scripts.ts SUDO_STDIN_HEAD); the container reads only
 *   what follows that line. Each way is chosen by the container being found
 *   under it, never by the engine answering. When none finds it the machine's
 *   script says why in a word, and a state names it: no engine, the container
 *   not there, a sudo that took no password (Needs sudo password: the config
 *   saves none, or the saved one was refused; its mend is the config), or a
 *   sudo that keeps no ticket between two commands. The password is the
 *   config's, read at the start and held in memory by one closure that the
 *   tab's derived record points at (`container.sudoLine`, for the tab's
 *   life, never saved, serialised or sent over IPC); it is never a field of a
 *   saved machine record, never in a command, a log line or the container.
 *
 * Imports no Electron module: the caller gives the ssh runner and the helper
 * files.
 */
import { createHash } from 'crypto'
import * as fs from 'fs'
import type { ContainerEntry } from '../../shared/container-entries'
import { afterHashLine, newNonce, readHashLine, readScriptResult, runScript, sshFailure, type ExecResult, type SshRunner, type SshTarget } from './ssh-exec'
import type { ScriptContainer, ScriptHost } from './host-scripts'
import { hostHelperRow, type BundledHostHelper } from './manifest'
import { assistantPathsOf, hostPath, hostText, placeholderPlace, scriptHostOf as machineScriptHostOf, takeSkills, type BundledHelpers, type MachinesDeps, type RemoteMachineRecord } from './machines'
import { parseSelfTestResult, parseVersionLine, sudoSecretFits } from '../session-helper/protocol'
import { DID_RE } from './scripts'
import { hostFlavour } from './host-flavour'
import type { RemoteRouteReason } from '../../shared/remote-machines'

/** The reasons a start in a container refuses, each a reason key of the route's map (its state and action are REMOTE_ROUTE_STATES'). */
export type ContainerReason = Extract<RemoteRouteReason, 'containerNotFound' | 'containerStopped' | 'containerNotSupported' | 'containerNoEngine' | 'containerSudo' | 'containerCommandFailed'>

/**
 * A start in a container that cannot go on for a reason a state names, found after the container was opened (its
 * launch asks of the container's own record something the container does not have: the CLI the tab runs). The
 * session turns it into the same refusal an open's own `ok: false` makes: a route note, nothing started.
 */
export class ContainerRefusal extends Error {
  constructor(readonly reason: ContainerReason, readonly why: string) {
    super(why)
    this.name = 'ContainerRefusal'
  }
}

export type ContainerOpen =
  | {
      ok: true
      /** The record the tab runs from: the container's own system, home, shell, CLIs and helper; its `did` is the container's. Never saved. */
      machine: RemoteMachineRecord
      /** This tab's session there is over: the last one removes the helper (idempotent). */
      release: () => void
    }
  | { ok: false; reason: ContainerReason; why: string }

export interface ContainerDeps {
  runner: SshRunner
  installId: () => string
  /** This build's helper files, one per row (machines.ts RemoteMachines.bundledHelpers). */
  bundled: () => Promise<BundledHelpers>
  log: (line: string) => void
  /** As MachinesDeps.skillHomes: the CLI folders whose app skills go when the helper's folder does. */
  skillHomes?: MachinesDeps['skillHomes']
  /** Another entry on the machines list is the same computer as `m`, so the skills in a container's home are that
   *  entry's sessions' too: the sweep at a Check or a Remove of `m` leaves them. */
  sharedComputer?: (m: RemoteMachineRecord) => boolean
  /** Reads a helper file (tests); the file system's own by default. */
  readFile?: (file: string) => Promise<Buffer>
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/** How long the end of the last session waits for its holder to be gone before it leaves the folder to the next sweep. */
export const CONTAINER_END_WAIT_MS = 20_000
/** The pause between two looks at whether a session is still there. */
export const CONTAINER_END_POLL_MS = 1_000
/** The longest an upload of the helper into a container may take. */
const UPLOAD_MS = 180_000

/** The device id of the helper's folder inside container `name` of machine `hostDid`: 32 lower-case hex, derived, never random (the same container is the same folder at the next start, so a leftover is found). */
export function containerDidOf(hostDid: string, name: string): string {
  return createHash('sha256').update(`aicc-container\n${hostDid}\n${name}`).digest('hex').slice(0, 32)
}

/** How the engine is run for an entry: its own rights first; with sudo on the entry, `sudo -n`, and with the config's password also that. */
export function sudoPolicyOf(entry: Pick<ContainerEntry, 'sudo'>, password: string | undefined): 'plain' | 'n' | 'stdin' {
  if (!entry.sudo) return 'plain'
  return password !== undefined && sudoSecretFits(password) ? 'stdin' : 'n'
}

/** The machine-side facts of one container (the `container` script's answer). */
export interface ContainerFacts {
  id: string
  state: string
  /** The system its container reports (the script's `platform` word). */
  system: 'linux' | 'windows'
  sudo: 'plain' | 'n' | 'stdin'
  /** Whether the machine's own `uname -s` said Darwin (the script's `mac` fact, 2.1.3-beta.39, lane CPC39): a Mac's execs carry the engine's usual folders. */
  mac: boolean
}

const HEX64 = /^[0-9a-f]{64}$/

/** The `container` script's answer, read strictly: its facts, or the word it refused with. */
export function readContainerFacts(stdout: string, nonce: string): { ok: true; facts: ContainerFacts } | { ok: false; word: string | null } {
  const res = readScriptResult(stdout, nonce)
  if (!res) return { ok: false, word: null }
  if (!res.ok) return { ok: false, word: res.refused }
  const id = res.values.get('id') ?? ''
  const state = res.values.get('state') ?? ''
  const system = res.values.get('platform')
  const sudo = res.values.get('sudo')
  const mac = res.values.get('mac')
  if (!HEX64.test(id) || !/^[a-z]{1,32}$/.test(state) || (system !== 'linux' && system !== 'windows') || (sudo !== 'plain' && sudo !== 'n' && sudo !== 'stdin') || (mac !== '0' && mac !== '1')) return { ok: false, word: null }
  return { ok: true, facts: { id, state, system, sudo, mac: mac === '1' } }
}

/** What each container's open tabs hold: its device folder is removed when the last one lets go. */
const open = new Map<string, number>()
/** One start or end at a time in each container. */
const chains = new Map<string, Promise<unknown>>()
/** Containers that were not running when their last session ended: what may be left in them, by machine id. */
const left = new Map<string, Set<string>>()

const keyOf = (hostDid: string, name: string): string => `${hostDid}\n${name}`

function inLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prior = chains.get(key) ?? Promise.resolve()
  const run = prior.then(fn, fn)
  const tail = run.catch(() => undefined)
  chains.set(key, tail)
  void tail.then(() => { if (chains.get(key) === tail) chains.delete(key) })
  return run
}

/** The containers of machine `hostDid` that were not running when their last session ended (what the next start or Check there sweeps). */
export function leftoverContainers(hostDid: string): string[] {
  return [...(left.get(hostDid) ?? [])].sort()
}

/** For tests: forget every open count, lock and leftover. */
export function resetContainers(): void {
  open.clear()
  chains.clear()
  left.clear()
}

/** A failed exec, said in words (the ssh's own), or null. */
function failed(r: ExecResult): string | null {
  return sshFailure(r)
}

/** The helper's launch result: how its hash line read. */
function launchWord(stdout: string, nonce: string): 'ok' | 'missing' | 'other' {
  const h = readHashLine(stdout, nonce)
  if (h?.state === 'ok') return 'ok'
  if (h?.state === 'missing') return 'missing'
  return 'other'
}

interface Placed {
  helper: BundledHostHelper
  /** What the probe read inside the container. */
  values: Map<string, string>
}

/** One of the container's own execs. */
class Box {
  constructor(private readonly d: ContainerDeps, readonly target: SshTarget, readonly host: ScriptHost, readonly did: string, readonly install: string) {}
  run(script: Parameters<typeof runScript>[2], rest: string[], opts: { stdin?: Buffer; timeoutMs?: number } = {}): Promise<{ nonce: string; r: ExecResult }> {
    const nonce = newNonce()
    return runScript(this.d.runner, this.target, script, [nonce, this.did, this.install, ...rest], { host: this.host, ...opts }).then((r) => ({ nonce, r }))
  }
}

/** The container's own probe: its system, architecture, home, shell, path and CLIs, and the helper of this build that runs there. */
async function probeBox(d: ContainerDeps, box: Box): Promise<{ ok: true; placed: Placed } | { ok: false; reason: ContainerReason; why: string }> {
  const { nonce, r } = await box.run('probe', [])
  const bad = failed(r)
  if (bad) throw new Error(`the container could not be reached: ${bad}`)
  const res = readScriptResult(r.stdout, nonce)
  // No answer from a probe that ran: the container has no /bin/sh (a Windows container, a distroless image).
  if (!res) return { ok: false, reason: 'containerNotSupported', why: 'its container did not run the session helper\'s first read (it has no /bin/sh, or the engine refused to run it)' }
  if (!res.ok) return { ok: false, reason: 'containerNotSupported', why: `its container was not used: ${res.refused ?? 'refused'}` }
  const os = hostText(res.values.get('os'), 64) ?? 'unknown'
  const arch = hostText(res.values.get('arch'), 64) ?? 'unknown'
  const row = os === 'Linux' ? hostHelperRow(os, arch) : null
  if (!row) return { ok: false, reason: 'containerNotSupported', why: `no session helper of this build runs on ${os} ${arch}, the system its container reports` }
  const b = await d.bundled()
  if (!b.ok) throw new Error(b.why)
  const helper = b.helpers.find((h) => h.id === row.id && h.path === row.path)
  if (!helper) return { ok: false, reason: 'containerNotSupported', why: `this build carries no session helper for ${row.name}` }
  return { ok: true, placed: { helper, values: res.values } }
}

/** The helper there already (a second tab's start, or a crash's leftover): its launcher accepts the hash, the version is this build's. */
async function helperIsThere(box: Box, helper: BundledHostHelper): Promise<boolean> {
  const { nonce, r } = await box.run('version', [helper.folder, helper.sha256])
  if (failed(r) || launchWord(r.stdout, nonce) !== 'ok') return false
  return parseVersionLine(afterHashLine(r.stdout, nonce).split(/\r?\n/)[0] ?? '') === helper.version
}

/** Place the helper: upload, hash against the manifest, put in place, version, self-test. A failure says why in a sentence. */
async function placeHelper(d: ContainerDeps, box: Box, helper: BundledHostHelper): Promise<string | null> {
  const bytes = await (d.readFile ?? fs.promises.readFile)(helper.file)
  if (bytes.length !== helper.size) return 'the helper file of this build is not the size its manifest names'
  const up = await box.run('install', [String(helper.size)], { stdin: bytes, timeoutMs: UPLOAD_MS })
  const upBad = failed(up.r)
  if (upBad) return `its container could not be reached: ${upBad}`
  const res = readScriptResult(up.r.stdout, up.nonce)
  if (!res?.ok) return `nothing was installed in its container: ${res?.refused ?? 'no answer'}`
  // The container's hash against the installer's manifest, never against what the container says of itself.
  if ((res.values.get('hash') ?? 'none') !== helper.sha256) {
    await box.run('discard', [up.nonce]).catch(() => undefined)
    return 'the file that reached its container is not the one of this build'
  }
  const put = await box.run('commit', [helper.folder, up.nonce])
  const putBad = failed(put.r)
  if (putBad) return `its container could not be reached: ${putBad}`
  if (!readScriptResult(put.r.stdout, put.nonce)?.ok) return 'the helper could not be put in place in its container'
  const v = await box.run('version', [helper.folder, helper.sha256])
  const version = failed(v.r) ? null : parseVersionLine(afterHashLine(v.r.stdout, v.nonce).split(/\r?\n/)[0] ?? '')
  if (version !== helper.version) return `the helper in its container reports version ${version ?? 'nothing'}, not ${helper.version}`
  const s = await box.run('selftest', [helper.folder, helper.sha256])
  const report = failed(s.r) ? null : parseSelfTestResult(afterHashLine(s.r.stdout, s.nonce), s.nonce)
  if (!report?.ok) return 'the self-test of the helper failed in its container'
  return null
}

/** The sessions the helper keeps in the container, by `list`; null when it could not be read. */
async function sessionsIn(box: Box, helper: BundledHostHelper): Promise<number | null> {
  const { nonce, r } = await box.run('list', [helper.folder, helper.sha256])
  if (failed(r) || launchWord(r.stdout, nonce) !== 'ok') return null
  try {
    const line = afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.trim().startsWith('{'))
    const v = JSON.parse(line ?? '') as { sessions?: unknown }
    return Array.isArray(v.sessions) ? v.sessions.length : null
  } catch { return null }
}

/** The device folder taken out of the container, the app's skills first: only once `list` says no session is there. */
async function removeFrom(d: ContainerDeps, box: Box, helper: BundledHostHelper, log: string, keepSkills = false): Promise<'removed' | 'busy' | 'unread'> {
  const n = await sessionsIn(box, helper)
  // A list that could not be read while the helper IS there may be a holder of an earlier run's in the folder
  // (a crash left it): nothing is removed, and the next sweep reads it again. Only where the helper is not there
  // (it was never placed, or is already gone) is there no list to read, and remove answers for itself.
  if (n === null && await helperIsThere(box, helper)) return 'unread'
  if (n !== null && n > 0) return 'busy'
  // LEFT44 (c): the skills the app placed in the CLI folders of the container's home, by a machine's own script.
  await takeSkills((keepSkills ? [] : d.skillHomes?.() ?? []).map((s) => s.home), box.target.host, d.log, async (home) => {
    const { nonce, r } = await box.run('homeskills', [newNonce(), home, '-'])
    return { nonce, r, failed: failed(r) }
  })
  const { nonce, r } = await box.run('remove', [])
  const res = failed(r) ? null : readScriptResult(r.stdout, nonce)
  if (!res?.ok) return 'unread'
  d.log(log)
  return 'removed'
}

/** The machine's one `container` script, run on the MACHINE (never in a container). */
async function factsOf(d: ContainerDeps, target: SshTarget, entry: ContainerEntry, operation: 'inspect' | 'start', policy: 'plain' | 'n' | 'stdin', password: string | undefined, did: string, host?: ScriptHost): Promise<ReturnType<typeof readContainerFacts> | { ok: false; word: string | null; ssh: string }> {
  const nonce = newNonce()
  const stdin = policy === 'stdin' && password !== undefined ? Buffer.from(`${password}\n`, 'utf8') : undefined
  const r = await runScript(d.runner, target, 'container', [nonce, did, d.installId(), operation, entry.engine, policy, entry.name], { ...(stdin ? { stdin } : {}), ...(host ? { host } : {}), timeoutMs: 120_000 })
  const bad = failed(r)
  if (bad) return { ok: false, word: null, ssh: bad }
  return readContainerFacts(r.stdout, nonce)
}

/**
 * Open a container for a tab: read it, start it where its entry says to, place the helper in it, and give the
 * record the tab runs from. Serialised per container. Throws (an Error naming the cause) only where the
 * machine or the container could not be reached or the helper could not be placed; a container that cannot be
 * used for a reason a state names answers `ok: false` with that reason.
 *
 * `password`: the config's saved sudo password, used only where the entry says sudo and the engine asks for
 * it; never kept past this call except inside the closure the exec reads it from.
 */
export async function openContainer(d: ContainerDeps, host: RemoteMachineRecord, entry: ContainerEntry, password?: string): Promise<ContainerOpen> {
  const key = keyOf(host.did, entry.name)
  return inLock(key, async () => {
    const target: SshTarget = { host: host.host, port: host.port, user: host.user }
    const install = d.installId()
    const hostDid = host.did
    // 2.1.3-beta.39 (PR 4): a Windows machine runs its engine as its account (Docker Desktop has no sudo): the facts are the Windows table's,
    // the policy is plain whatever the entry says, and the saved sudo password is not read at all.
    const winHost = windowsHostOf(host)
    const asked = winHost ? 'plain' : sudoPolicyOf(entry, password)
    let facts = await factsOf(d, target, entry, 'inspect', asked, password, hostDid, winHost)
    if (!facts.ok) return refusedFacts(facts, asked)
    if (facts.facts.system !== 'linux') return { ok: false, reason: 'containerNotSupported', why: 'its container runs Windows, and the session helper runs in a Linux container' } as const
    if (facts.facts.state !== 'running') {
      // A container the entry only joins is not started for a tab; one it starts is, and read again.
      if (entry.mode !== 'start') return { ok: false, reason: 'containerStopped', why: `its container is ${facts.facts.state}, and its entry joins a running container` } as const
      facts = await factsOf(d, target, entry, 'start', asked, password, hostDid, winHost)
      if (!facts.ok) return refusedFacts(facts, asked)
      if (facts.facts.state !== 'running') return { ok: false, reason: 'containerStopped', why: `its container did not start (it is ${facts.facts.state})` } as const
    }
    const how = facts.facts
    const did = containerDidOf(hostDid, entry.name)
    if (!DID_RE.test(did)) throw new Error('the container device id could not be made')
    const container: ScriptContainer = {
      engine: entry.engine,
      id: how.id,
      sudo: how.sudo,
      ...(how.sudo === 'stdin' && password !== undefined && !winHost ? { sudoLine: () => Buffer.from(`${password}\n`, 'utf8') } : {}),
      ...containerWays(host, how.mac),
    }
    const box = new Box(d, target, { flavour: 'posix', container }, did, install)
    const probed = await probeBox(d, box)
    if (!probed.ok) return probed
    const { helper, values } = probed.placed
    if (await helperIsThere(box, helper)) {
      // A second tab's start, or a crash's leftover: the helper is used, and the sessions that ended are swept.
      await box.run('sweep', [helper.folder, helper.sha256]).catch(() => undefined)
    } else {
      const why = await placeHelper(d, box, helper)
      if (why !== null) {
        // What was made is taken out again, unless a tab still holds the container.
        if ((open.get(key) ?? 0) === 0) await removeFrom(d, box, helper, `[remote-helper] ${host.host}: removed the session helper's folder from a container it could not be placed in`).catch(() => undefined)
        throw new Error(why)
      }
    }
    const home = hostPath(values.get('home'))
    const execShell = hostPath(values.get('shell'), 4096)
    if (!home || !execShell) throw new Error('its container gave a home folder or a login shell the session helper does not take')
    const isSh = (s: string): boolean => /\/(bash|zsh|sh|dash|ksh|mksh|ash|yash)$/.test(s)
    // The entry says the shell the tab lands in: sh is the sh every container has; bash is the container user's login shell when it is of the sh family.
    const shell = entry.shell === 'sh' || !isSh(execShell) ? '/bin/sh' : execShell
    const assistants = assistantPathsOf(values)
    const lang = values.get('lang')
    const ilPath = hostText(values.get('il-path'), 32767)
    const execPath = hostText(values.get('path'), 32767) ?? '/usr/local/bin:/usr/bin:/bin'
    const at = (d.now ?? Date.now)()
    const machine: RemoteMachineRecord = {
      did, host: host.host, port: host.port, user: host.user, label: host.label, addedAt: host.addedAt,
      os: 'Linux', arch: hostText(values.get('arch'), 64) ?? 'unknown', home, shell, shellIsSh: isSh(shell), ...assistants,
      path: isSh(shell) && ilPath ? ilPath : execPath, lang: lang && /^[A-Za-z0-9_.@-]{1,64}$/.test(lang) ? lang : null,
      helper: { path: helper.path, version: helper.version, sha256: helper.sha256, folder: helper.folder },
      check: { at, ok: true },
      container,
    }
    open.set(key, (open.get(key) ?? 0) + 1)
    d.log(`[remote-helper] ${host.host}: a tab opens container ${entry.name} (${how.id.slice(0, 12)}), the engine run ${how.sudo === 'plain' ? 'by its user' : how.sudo === 'n' ? 'with sudo -n' : 'with sudo and the config\'s saved password'}`)
    let released = false
    return { ok: true, machine, release: () => { if (released) return; released = true; void tabEnded(d, host, entry, machine, helper).catch((e: unknown) => d.log(`[remote-helper] ${host.host}: the end of a container tab stopped (${(e as Error).message})`)) } } as const
  })
}

/** What an `ok: false` answer of the machine-side script says, as a refusal of the start (or an Error where nothing says a state). */
function refusedFacts(f: { ok: false; word: string | null; ssh?: string }, asked: 'plain' | 'n' | 'stdin'): ContainerOpen {
  if (f.ssh !== undefined) throw new Error(`the machine could not be reached: ${f.ssh}`)
  switch (f.word) {
    case 'no-container': return { ok: false, reason: 'containerNotFound', why: 'its machine\'s engine has no container of that name' }
    case 'no-engine': return { ok: false, reason: 'containerNoEngine', why: noEngineWhy(asked) }
    case 'no-sudo': return { ok: false, reason: 'containerSudo', why: noSudoWhy(asked) }
    case 'no-ticket': return { ok: false, reason: 'containerNoEngine', why: 'its machine\'s sudo keeps no ticket between two commands (its timestamp_timeout is 0), so a saved sudo password cannot start the engine there; give its user the engine\'s own rights, or a sudo rule that asks no password for the engine' }
    case 'cannot-start': return { ok: false, reason: 'containerStopped', why: 'its container could not be started' }
    default: throw new Error(`the machine did not answer about its container${f.word ? ` (${f.word})` : ''}`)
  }
}

/**
 * Why the machine has no container engine to run, in the words that name what to change: where the way asked for is sudo
 * (the entry says sudo, and the machine takes one), the engine or sudo is not installed there; where it is plain, the engine
 * is not installed or its user may not run it (the entry may need sudo). A daemon that is down reads the same way (the engine
 * is there and does not answer). It is the policy ASKED, not the entry's tick: a Windows machine has no sudo, so it asks
 * plain whatever the entry says, and its refusal does not blame a sudo it never ran.
 */
function noEngineWhy(asked: 'plain' | 'n' | 'stdin'): string {
  if (asked === 'plain') return 'its machine\'s container engine could not be run for it'
  return 'its machine\'s container engine, or its sudo, could not be run for it'
}

/**
 * Why the machine's sudo stood in the way: with no saved sudo password it asked and nothing could answer (the sign-in
 * dialog answers only an ssh prompt, so a sudo prompt is not asked of you, and this says so), and with one saved the
 * machine's sudo did not take it. The config is what to edit, in both.
 */
function noSudoWhy(asked: 'plain' | 'n' | 'stdin'): string {
  if (asked === 'stdin') return 'its machine\'s sudo did not take the config\'s saved sudo password'
  return 'its machine\'s container engine needs sudo here, and no sudo password is saved for this config'
}

/** One tab's session in a container is over: when it was the last, wait for its holder to go, then remove the helper's folder. */
async function tabEnded(d: ContainerDeps, host: RemoteMachineRecord, entry: ContainerEntry, machine: RemoteMachineRecord, helper: BundledHostHelper): Promise<void> {
  const key = keyOf(host.did, entry.name)
  const sleep = d.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)))
  const target: SshTarget = { host: host.host, port: host.port, user: host.user }
  const box = new Box(d, target, scriptHostOf(machine), machine.did, d.installId())
  const now = d.now ?? Date.now
  const dueAt = now() + CONTAINER_END_WAIT_MS
  let counted = false
  for (;;) {
    const outcome = await inLock(key, async (): Promise<'again' | 'done'> => {
      if (!counted) { counted = true; open.set(key, Math.max(0, (open.get(key) ?? 1) - 1)) }
      // Another tab opened meanwhile: the folder stays for it.
      if ((open.get(key) ?? 0) > 0) return 'done'
      const removedNow = await removeFrom(d, box, helper, `[remote-helper] ${host.host}: removed the session helper's folder from container ${entry.name}; its last session ended`)
      if (removedNow === 'removed') { open.delete(key); return 'done' }
      if (removedNow === 'busy') return 'again'
      // Its container is gone or stopped, or it did not answer: what is left is named and swept at the next start or Check.
      const set = left.get(host.did) ?? new Set<string>()
      set.add(entry.name)
      left.set(host.did, set)
      d.log(`[remote-helper] ${host.host}: the session helper's folder could not be removed from container ${entry.name}; it is swept at its next start or at a Check`)
      return 'done'
    })
    if (outcome === 'done') return
    if (now() >= dueAt) {
      const set = left.get(host.did) ?? new Set<string>()
      set.add(entry.name)
      left.set(host.did, set)
      d.log(`[remote-helper] ${host.host}: a session in container ${entry.name} was still there after ${CONTAINER_END_WAIT_MS / 1000} s; its folder is swept at its next start or at a Check`)
      return
    }
    await sleep(CONTAINER_END_POLL_MS)
  }
}

/**
 * 2.1.3-beta.39 (PR 4): the machine's own table for the machine-side `container` script when the machine is a Windows one (its ssh
 * shell's row gives the form and the status carrier), none (the sh table) otherwise. The machine's one definition (machines.ts
 * scriptHostOf) says which; this only leaves the sh table to the runner's default.
 */
function windowsHostOf(host: RemoteMachineRecord): ScriptHost | undefined {
  const h = machineScriptHostOf(host)
  return h.flavour === 'windows' ? h : undefined
}

/**
 * How a container's execs are made from this machine, besides the engine's sudo words: from a Windows machine through its own
 * table (the script's text is the exec's first input line: host-scripts.ts `via`), and from a Mac with the engine's usual folders
 * on PATH (`engineFolders`: a Mac's non-login sh does not hold /usr/local/bin or ~/.docker/bin). Whether it is a Mac is what the
 * machine said in the same read (`mac`, its own `uname -s`), never the system its record saved: a record kept from before a
 * reinstall, or one a Check has not read, would say Linux for a Mac and send its execs without the folders the script just found
 * the engine in.
 */
function containerWays(host: RemoteMachineRecord, mac: boolean): Pick<ScriptContainer, 'via' | 'engineFolders'> {
  if (hostFlavour(host) === 'windows') return { via: { ...(host.outerShell ? { outerShell: host.outerShell } : {}) } }
  return mac ? { engineFolders: true } : {}
}

/** The execs' table of a container's record (kept.ts scriptHostOf reads the same field). */
function scriptHostOf(m: Pick<RemoteMachineRecord, 'container'>): ScriptHost {
  return { flavour: 'posix', ...(m.container ? { container: m.container } : {}) }
}

/** What a sweep of a machine's containers did. */
export interface ContainerSweep {
  /** Containers read. */
  checked: number
  /** Containers whose helper folder was removed. */
  removed: number
  /** Containers a session is still in (or a tab holds): left. */
  kept: number
  /** Containers not running, or that could not be read: left, and named in the log. */
  unread: number
}

/**
 * The leftover sweep (at a Check, and at a Remove of the machine): for each entry of `host` whose container
 * runs, the sessions that ended are swept and, when none is left and no tab of this run holds it, the helper's
 * folder is removed. Reads only what the machine's own rights (or `sudo -n`) reach: the saved sudo password
 * belongs to a config, never to this sweep. Never throws; a container it cannot read is counted and left.
 */
export async function sweepContainers(d: ContainerDeps, host: RemoteMachineRecord): Promise<ContainerSweep> {
  const out: ContainerSweep = { checked: 0, removed: 0, kept: 0, unread: 0 }
  const target: SshTarget = { host: host.host, port: host.port, user: host.user }
  for (const entry of host.containers ?? []) {
    out.checked++
    const key = keyOf(host.did, entry.name)
    try {
      await inLock(key, async () => {
        if ((open.get(key) ?? 0) > 0) { out.kept++; return }
        const winHost = windowsHostOf(host)
        const f = await factsOf(d, target, entry, 'inspect', !winHost && entry.sudo ? 'n' : 'plain', undefined, host.did, winHost)
        if (!f.ok || f.facts.state !== 'running' || f.facts.system !== 'linux') { out.unread++; return }
        const container: ScriptContainer = { engine: entry.engine, id: f.facts.id, sudo: f.facts.sudo, ...containerWays(host, f.facts.mac) }
        const did = containerDidOf(host.did, entry.name)
        const box = new Box(d, target, { flavour: 'posix', container }, did, d.installId())
        const probed = await probeBox(d, box)
        if (!probed.ok) { out.unread++; return }
        const { helper } = probed.placed
        await box.run('sweep', [helper.folder, helper.sha256]).catch(() => undefined)
        const r = await removeFrom(d, box, helper, `[remote-helper] ${host.host}: removed a session helper folder a session left in container ${entry.name}`, d.sharedComputer?.(host) === true)
        if (r === 'removed') out.removed++
        else if (r === 'busy') out.kept++
        else out.unread++
      })
    } catch (err) {
      out.unread++
      d.log(`[remote-helper] ${host.host}: a container could not be swept (${(err as Error).message})`)
    }
  }
  const set = left.get(host.did)
  if (set && out.unread === 0 && out.checked > 0) left.delete(host.did)
  return out
}


/** How long a Remove waits for the sweep of its machine's containers before it lets go of it (the sweep goes on). */
export const CONTAINER_SWEEP_WAIT_MS = 90_000

/**
 * `sweepContainers`, but its answer is waited for no longer than `ms`: a sweep reads each container through the
 * machine's engine, which can take minutes where an engine does not answer, and a Remove's own window must not be
 * held by it. Past the bound the answer is `'late'`; the sweep keeps running (it never throws) and logs for itself.
 */
export async function sweepContainersWithin(d: ContainerDeps, host: RemoteMachineRecord, ms: number): Promise<ContainerSweep | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const bound = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), ms) })
  try {
    return await Promise.race([sweepContainers(d, host), bound])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * The record a container tab's launch is first made from, before its container was read: its machine's, with the
 * values a launch asks of a record set to ones that always hold (a Linux home, the sh every container has, a CLI
 * path). Nothing of it reaches the container: the start makes its launch again from the container's own record
 * (session.ts ContainerStart.rebuild). It exists so the launch's checks (a CLI there, a folder that reads) are
 * the same ones, and the tab's session handle can be made at once.
 */
export function provisionalRecord(host: RemoteMachineRecord): RemoteMachineRecord {
  // A Windows machine's own fields go too: the record is a Linux container's, whose execs are the sh table's (via the machine's, at the start).
  const { containers: _containers, container: _container, flavour: _flavour, outerShell: _outerShell, outerShellPath: _outerShellPath, jobReading: _jobReading, systemRoot: _systemRoot, local: _local, ...rest } = host
  return { ...rest, ...placeholderPlace() }
}
