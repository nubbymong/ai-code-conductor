/**
 * The session helper inside a container (2.1.3-beta.39, containers under
 * machines, PR 2): the probes that come BEFORE any product code, run against
 * the CI runner's key sshd over real ssh, with the real engine and the real
 * helper, in an alpine container (sh only, no bash).
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, on every
 * Linux leg, after the sudo and container check. Its provisioning step makes
 * one running container and one stopped one. It is not part of any other suite
 * (vitest.config.ts does not include tests/live), and it fails, never skips,
 * when what it needs is not given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-container.live.ts --retry=0
 *
 * What it takes, from the environment:
 *   REMOTE_HELPER_HOSTS       the job's hosts file ({ "host": "127.0.0.1", "user": ..., "port": ... })
 *   REMOTE_HELPER_BIN         the static Linux helper of the leg
 *   REMOTE_HELPER_MANIFEST    its manifest, as for the installer
 *   REMOTE_CONTAINER_RUNNING  the running container's name
 *   REMOTE_CONTAINER_STOPPED  the stopped container's name (created, never started)
 *   REMOTE_HELPER_OUT         a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE   the leg (tests/live/host-tools.ts)
 *
 * The probes, each a test that is read as a verdict on the design before the
 * product is built on it (the fixed scripts are today's, run through
 * `<engine> exec -i <id>`; nothing here is product code):
 *   (a) a fixed script places the helper in the container, in a folder of its
 *       own that only its user can enter (0700), and the placed helper passes
 *       its self-test there; the fixed probe script reads the container;
 *   (b) a stream through exec carries 1 MB both ways intact;
 *   (c) the holder outlives the exec that started it and an ssh drop, and a
 *       new exec attaches to it again;
 *   (d) after the last session in that container ends, the folder is gone;
 *   (e) the seconds a start takes with placing, on the running container and
 *       on the stopped one (start, then place), measured;
 *   (f) the host-side facts by id: the name to its id, then the state, the
 *       system and the architecture, on both containers;
 *   (g) 2.1.3-beta.39 (PR 4): the container half of a Windows machine's exec:
 *       the engine's own exec with the fixed frame (`IFS= read -r t; eval
 *       "$t"`) as the script and the fixed script's text as the first input
 *       line, which the frame reads and runs, the rest of the input (the
 *       helper's bytes) reaching the script intact. The Windows machine's own
 *       half (PowerShell starting the engine) is windows-container-real-ps.test.ts
 *       (CI), against a stand-in engine; no runner has Docker Desktop.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { afterHashLine, execArgv, newNonce, readScriptResult, sshEnv, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { scriptCommand, scriptText, type ScriptName } from '../../src/main/remote-helper/scripts'
import { hostScriptCommand } from '../../src/main/remote-helper/host-scripts'
import { WINDOWS_CONTAINER_FRAME } from '../../src/main/remote-helper/scripts-windows'
import { parseSelfTestResult, parseVersionLine } from '../../src/main/session-helper/protocol'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { legOf } from './host-tools'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the host's expected answers (tests/live/host-tools.ts). */
const LEG = legOf()

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }

let target: SshTarget
let helper: BundledHostHelper
let running = ''
let stopped = ''
/** A device id and an install id of this run's own, 32 lower-case hex each (scripts.ts DID_RE, INSTALL_ID_RE). */
const did = randomBytes(16).toString('hex')
const install = randomBytes(16).toString('hex')

/** A line of this file's own before the command's output: the rc file's line is dropped. */
const OWN = 'AICC-CONTAINER-PROBE-OUTPUT'

interface Ran { code: number | null; raw: Buffer; out: string; err: string; ms: number }

/** One ssh exec of `command` on the machine, `input` on its standard input. */
function viaHost(command: string, input?: Buffer, timeoutMs = 240_000): Ran {
  const t = Date.now()
  const r = spawnSync('ssh', execArgv(target, { version: null }, `echo ${OWN}; ${command}`), { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024 })
  const all = Buffer.isBuffer(r.stdout) ? r.stdout : Buffer.alloc(0)
  const mark = Buffer.from(`${OWN}\n`)
  const at = all.indexOf(mark)
  const raw = at >= 0 ? all.subarray(at + mark.length) : Buffer.alloc(0)
  return { code: r.status, raw, out: raw.toString('utf8').replace(/\r\n/g, '\n'), err: String(r.stderr ?? ''), ms: Date.now() - t }
}

/** One fixed script of today's list, run inside container `id` through the engine's exec, as the app sends it: its command, and on
 *  the input whatever the app puts before the script's own (the first contact's text). */
function inBox(id: string, script: ScriptName, values: string[], input?: Buffer, timeoutMs?: number): Ran {
  const { command, stdinHead } = hostScriptCommand(script, values, { flavour: 'posix', container: { engine: 'docker', id, sudo: 'plain' } })
  return viaHost(command, stdinHead ? Buffer.concat([stdinHead, input ?? Buffer.alloc(0)]) : input, timeoutMs)
}

/** The container's id by its name: the engine's own answer on the machine, read before anything runs in it. */
function idOf(name: string): string {
  const r = viaHost(`docker inspect --type container --format '{{.Id}}' ${name}`)
  const id = r.out.trim().split('\n')[0] ?? ''
  if (!/^[0-9a-f]{64}$/.test(id)) throw new Error(`the engine gave no container id for ${name}: ${r.out} ${r.err}`)
  return id
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Run `fn` and answer how many seconds it took, one decimal. */
async function timed<T>(fn: () => Promise<T> | T): Promise<{ value: T; seconds: number }> {
  const t = Date.now()
  const value = await fn()
  return { value, seconds: Math.round((Date.now() - t) / 100) / 10 }
}

/** The whole of a start with placing, on container `id`, under device id `d`:
 *  the machine-side facts, the probe, the upload, the commit, the version and
 *  the self-test, and the hold. Answers the holder's record. */
function placeAndHold(id: string, d: string, sid: string): { record: { session: string; pid: number }; steps: Record<string, number> } {
  const steps: Record<string, number> = {}
  const facts = viaHost(`docker inspect --type container --format '{{.Id}} {{.State.Status}} {{.Platform}}' ${id}`)
  steps.inspect = facts.ms
  const np = newNonce()
  const probe = inBox(id, 'probe', [np, d, install])
  steps.probe = probe.ms
  const pr = readScriptResult(probe.out, np)
  expect(pr?.ok, `the probe in the container: ${probe.out} ${probe.err}`).toBe(true)
  const bytes = fs.readFileSync(helper.file)
  const n1 = newNonce()
  const up = inBox(id, 'install', [n1, d, install, String(helper.size)], bytes)
  steps.install = up.ms
  const ur = readScriptResult(up.out, n1)
  expect(ur?.ok, `the install in the container: ${up.out} ${up.err}`).toBe(true)
  expect(ur?.values.get('hash')).toBe(helper.sha256)
  const n2 = newNonce()
  const put = inBox(id, 'commit', [n2, d, install, helper.folder, n1])
  steps.commit = put.ms
  expect(readScriptResult(put.out, n2)?.ok, `the commit: ${put.out} ${put.err}`).toBe(true)
  const n3 = newNonce()
  const v = inBox(id, 'version', [n3, d, install, helper.folder, helper.sha256])
  steps.version = v.ms
  expect(parseVersionLine(afterHashLine(v.out, n3).split('\n')[0] ?? ''), `the version: ${v.out} ${v.err}`).toBe(helper.version)
  const n4 = newNonce()
  const s = inBox(id, 'selftest', [n4, d, install, helper.folder, helper.sha256])
  steps.selftest = s.ms
  const report = parseSelfTestResult(afterHashLine(s.out, n4), n4)
  expect(report?.ok, `the self-test: ${s.out} ${s.err}`).toBe(true)
  const n5 = newNonce()
  const held = inBox(id, 'hold', [n5, d, install, helper.folder, helper.sha256, sid, 'probe', 'away'])
  steps.hold = held.ms
  const line = afterHashLine(held.out, n5).split('\n')[0] ?? ''
  const record = JSON.parse(line) as { session: string; pid: number }
  expect(record.session, `the hold: ${held.out} ${held.err}`).toBe(sid)
  return { record, steps }
}

/** The sessions the helper keeps in container `id` under device id `d`, by their ids. */
function listed(id: string, d: string): string[] {
  const n = newNonce()
  const r = inBox(id, 'list', [n, d, install, helper.folder, helper.sha256])
  const line = afterHashLine(r.out, n).split('\n')[0] ?? ''
  const v = JSON.parse(line) as { sessions: Array<{ session: string }> }
  return v.sessions.map((x) => x.session)
}

/** `ssh ... docker exec -i <id> <bridge>`, as the app's stream opens it; it answers once the holder's hello line is on its output. */
async function attach(id: string, d: string, sid: string): Promise<{ child: ChildProcess; drop: () => void }> {
  const n = newNonce()
  const command = `docker exec -i ${id} ${scriptCommand('bridge', [n, d, install, helper.folder, helper.sha256, sid])}`
  const child = spawn('ssh', execArgv(target, { version: null }, command), { env: sshEnv(process.env), stdio: ['pipe', 'pipe', 'pipe'] })
  let seen = ''
  child.stdout?.on('data', (c: Buffer) => { seen += c.toString('utf8') })
  const start = Date.now()
  while (!seen.includes('AICC-HELLO')) {
    if (Date.now() - start > 30_000) { child.kill('SIGKILL'); throw new Error(`no hello from the holder through exec within 30 s: ${seen.slice(0, 400)}`) }
    await sleep(100)
  }
  return { child, drop: () => child.kill('SIGKILL') }
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host: string; user: string; port: number }
  target = { host: hosts.host, port: Number(hosts.port ?? 22), user: hosts.user }
  // The containers are the job's own: the job's runner only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
  running = need('REMOTE_CONTAINER_RUNNING')
  stopped = need('REMOTE_CONTAINER_STOPPED')
  // The leg's row (plan section 5.8): a bundled helper is matched by its row's id.
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
})

afterAll(() => {
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'container-readings.json'), JSON.stringify({ readings }, null, 2))
  }
})

describe('the session helper inside a container (probes)', () => {
  it('(f) the machine-side facts by id: the name to its id, then the state, the system and the architecture, of a running and of a stopped container', () => {
    const rid = idOf(running)
    const sid = idOf(stopped)
    expect(rid).not.toBe(sid)
    const read = (id: string) => viaHost(`docker inspect --type container --format '{{.State.Status}} {{.Platform}} {{.Image}}' ${id}`)
    const r = read(rid)
    const s = read(sid)
    note('facts-running', r.out.trim())
    note('facts-stopped', s.out.trim())
    expect(r.out.trim().split(' ').slice(0, 2)).toEqual(['running', 'linux'])
    expect(['created', 'exited']).toContain(s.out.trim().split(' ')[0])
    expect(s.out.trim().split(' ')[1]).toBe('linux')
    // The architecture, from the container's image by its id.
    const image = r.out.trim().split(' ')[2] ?? ''
    expect(image).toMatch(/^sha256:[0-9a-f]{64}$/)
    const arch = viaHost(`docker image inspect --format '{{.Os}} {{.Architecture}}' ${image}`)
    note('image-arch', arch.out.trim())
    expect(arch.out.trim().split(' ')[0]).toBe('linux')
    expect(['amd64', 'arm64']).toContain(arch.out.trim().split(' ')[1])
    // A name the engine does not know has no id: the machine-side answer is a failure the app reads as Not found.
    const none = viaHost('docker inspect --type container --format "{{.Id}}" aicc-no-such-container')
    expect(none.out.trim()).toBe('')
  })

  it('(a) the fixed probe script reads the container: its system, its architecture, its home folder and its user', () => {
    const id = idOf(running)
    const np = newNonce()
    const probe = inBox(id, 'probe', [np, did, install])
    const pr = readScriptResult(probe.out, np)
    note('probe-in-container', { out: probe.out.slice(0, 1500), err: probe.err.slice(0, 300) })
    expect(pr?.ok, `${probe.out} ${probe.err}`).toBe(true)
    expect(pr?.values.get('os')).toBe(LEG.os)
    expect(pr?.values.get('arch')).toBeTruthy()
    expect(pr?.values.get('home')).toMatch(/^\//)
    expect(pr?.values.get('user')).toBeTruthy()
  })

  it('(a) the helper is placed through exec in a private folder of its own and passes its self-test there', () => {
    const id = idOf(running)
    const bytes = fs.readFileSync(helper.file)
    const n1 = newNonce()
    const up = inBox(id, 'install', [n1, did, install, String(helper.size)], bytes)
    const ur = readScriptResult(up.out, n1)
    expect(ur?.ok, `${up.out} ${up.err}`).toBe(true)
    expect(ur?.values.get('hash')).toBe(helper.sha256)
    const n2 = newNonce()
    const put = inBox(id, 'commit', [n2, did, install, helper.folder, n1])
    expect(readScriptResult(put.out, n2)?.ok, `${put.out} ${put.err}`).toBe(true)
    const n3 = newNonce()
    const v = inBox(id, 'version', [n3, did, install, helper.folder, helper.sha256])
    expect(parseVersionLine(afterHashLine(v.out, n3).split('\n')[0] ?? ''), `${v.out} ${v.err}`).toBe(helper.version)
    const n4 = newNonce()
    const s = inBox(id, 'selftest', [n4, did, install, helper.folder, helper.sha256])
    const report = parseSelfTestResult(afterHashLine(s.out, n4), n4)
    note('selftest-in-container', report)
    expect(report?.ok, `${s.out} ${s.err}`).toBe(true)
    // The folders are the container user's own and only theirs.
    const modes = viaHost(`docker exec ${id} sh -c 'ls -ldn "$HOME/.aicc" "$HOME/.aicc/${did}" "$HOME/.aicc/${did}/helper"'`)
    note('folder-modes', modes.out.trim())
    const lines = modes.out.trim().split('\n')
    expect(lines.length).toBe(3)
    for (const l of lines) expect(l.startsWith('drwx------'), l).toBe(true)
  })

  it('(b) a stream through exec carries 1 MB both ways intact', () => {
    const id = idOf(running)
    const payload = randomBytes(1_048_576)
    const r = viaHost(`docker exec -i ${id} /bin/sh -c 'cat'`, payload)
    note('stream-1mb', { code: r.code, bytes: r.raw.length, ms: r.ms })
    expect(r.raw.length).toBe(payload.length)
    expect(r.raw.equals(payload)).toBe(true)
  })

  it('(g) the frame: the fixed script\'s text is the first input line, run by the container\'s shell, and the bytes after it reach the script intact', () => {
    const id = idOf(running)
    const framed = (script: ScriptName, values: string[], rest?: Buffer): Ran => viaHost(`docker exec -i ${id} /bin/sh -c '${WINDOWS_CONTAINER_FRAME}' aicc ${values.join(' ')}`, Buffer.concat([Buffer.from(`${scriptText(script)}\n`, 'ascii'), rest ?? Buffer.alloc(0)]))
    const np = newNonce()
    const probe = framed('probe', [np, did, install])
    const pr = readScriptResult(probe.out, np)
    note('frame-probe', { out: probe.out.slice(0, 600), err: probe.err.slice(0, 300) })
    expect(pr?.ok, `${probe.out} ${probe.err}`).toBe(true)
    expect(pr?.values.get('os')).toBe(LEG.os)
    // The upload: the helper's own bytes follow the text line, and the script's `head -c` takes exactly them.
    const bytes = fs.readFileSync(helper.file)
    const n1 = newNonce()
    const up = framed('install', [n1, did, install, String(helper.size)], bytes)
    const ur = readScriptResult(up.out, n1)
    expect(ur?.ok, `${up.out} ${up.err}`).toBe(true)
    expect(ur?.values.get('hash')).toBe(helper.sha256)
    // What was staged is taken out again (the folder goes with the container's last session, as in (d)).
    const nd = newNonce()
    const gone = framed('discard', [nd, did, install, n1])
    expect(readScriptResult(gone.out, nd)?.ok, `${gone.out} ${gone.err}`).toBe(true)
  })

  it('(c) the holder outlives the exec that started it and an ssh drop, and a new exec attaches to it again', async () => {
    const id = idOf(running)
    const sid = `probe${randomBytes(6).toString('hex')}`
    const n5 = newNonce()
    const held = inBox(id, 'hold', [n5, did, install, helper.folder, helper.sha256, sid, 'probe', 'away'])
    const record = JSON.parse(afterHashLine(held.out, n5).split('\n')[0] ?? '') as { session: string; pid: number }
    expect(record.session, `${held.out} ${held.err}`).toBe(sid)
    // The exec that started it has ended (the call returned); the holder stays.
    expect(listed(id, did)).toContain(sid)
    // Attach through the bridge, then drop the ssh under it.
    const first = await attach(id, did, sid)
    first.drop()
    await sleep(4000)
    expect(listed(id, did), 'the holder is gone after the ssh drop').toContain(sid)
    // And attach again.
    const second = await attach(id, did, sid)
    second.drop()
    await sleep(2000)
    expect(listed(id, did)).toContain(sid)
    note('holder-pid', record.pid)
    // The holder is ended here for the next probe: its own process, in the container.
    const killed = viaHost(`docker exec ${id} kill ${record.pid}`)
    expect(killed.code, killed.err).toBe(0)
  })

  it('(d) after the last session in the container ends, the folder is gone', async () => {
    const id = idOf(running)
    // The holder of (c) was ended: its record goes at the next list.
    let left: string[] = ['x']
    for (let i = 0; i < 20 && left.length > 0; i++) { left = listed(id, did); if (left.length > 0) await sleep(500) }
    expect(left).toEqual([])
    const n = newNonce()
    const gone = inBox(id, 'remove', [n, did, install])
    expect(readScriptResult(gone.out, n)?.ok, `${gone.out} ${gone.err}`).toBe(true)
    const check = viaHost(`docker exec ${id} sh -c 'test ! -e "$HOME/.aicc" && echo NO-AICC-FOLDER; ls -A /tmp | grep -c aicc; true'`)
    note('after-remove', check.out.trim())
    expect(check.out).toContain('NO-AICC-FOLDER')
    expect(check.out.trim().split('\n').pop()).toBe('0')
  })

  it('(e) the seconds a start takes with placing, on the running container and on the stopped one (start, then place)', async () => {
    const idRunning = idOf(running)
    const d1 = randomBytes(16).toString('hex')
    const sid1 = `probe${randomBytes(6).toString('hex')}`
    const a = await timed(() => placeAndHold(idRunning, d1, sid1))
    note('start-running-steps-ms', a.value.steps)
    // Ended and removed again, so nothing of this probe stays.
    viaHost(`docker exec ${idRunning} kill ${a.value.record.pid}`)
    await sleep(1500)
    listed(idRunning, d1)
    const n1 = newNonce()
    expect(readScriptResult(inBox(idRunning, 'remove', [n1, d1, install]).out, n1)?.ok).toBe(true)

    const idStopped = idOf(stopped)
    const d2 = randomBytes(16).toString('hex')
    const sid2 = `probe${randomBytes(6).toString('hex')}`
    const b = await timed(async () => {
      const st = viaHost(`docker start ${idStopped}`)
      expect(st.code, `docker start: ${st.out} ${st.err}`).toBe(0)
      return placeAndHold(idStopped, d2, sid2)
    })
    note('start-stopped-steps-ms', b.value.steps)
    viaHost(`docker exec ${idStopped} kill ${b.value.record.pid}`)
    await sleep(1500)
    listed(idStopped, d2)
    const n2 = newNonce()
    expect(readScriptResult(inBox(idStopped, 'remove', [n2, d2, install]).out, n2)?.ok).toBe(true)
    note('start-seconds', { running: a.seconds, stopped: b.seconds })
    // One line a reader of the job's log finds as it is.
    console.log(`CONTAINER-PROBE seconds: running ${a.seconds} stopped-then-started ${b.seconds} (helper ${helper.size} bytes)`)
    expect(a.seconds).toBeGreaterThan(0)
    expect(b.seconds).toBeGreaterThan(0)
  })
})
