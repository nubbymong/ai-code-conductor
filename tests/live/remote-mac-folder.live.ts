/**
 * The private-folder check on a Mac (2.1.3-beta.29 plan, decision D13 and
 * section 5.7, step L5.8; aicc_planning#490, #519): the app's own
 * remote-helper code, under Node, over real ssh with key sign-in only,
 * against a Mac host's real file system, as
 * tests/live/remote-helper-device.live.ts runs it.
 *
 * macOS's `ls -l` writes `@` after the mode of a folder with extended
 * attributes, and then no `+` for an access list, so an `@` can hide an
 * access list. The scripts' private-folder check (src/main/remote-helper/
 * scripts.ts `pv`) takes `@` only when `ls -lde` on the folder prints one
 * line (no access list), and still refuses `+`. This file is that rule's
 * proof on a real Mac file system, and it answers the plan's fact F11: that
 * `ls -lde` prints one line for a folder with no access list, and more with
 * one.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e-macos` job of ci.yml,
 * on every entry, against the job's own sshd on 127.0.0.1, after the device
 * check (never beside it: both use the account's ~/.aicc). Never the owner's
 * production server: the run refuses the hosts it is given to refuse
 * (./never-hosts.ts). Run as
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-mac-folder.live.ts --retry=0
 * It fails, never skips, when what it needs is not given.
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS, REMOTE_HELPER_BIN, REMOTE_HELPER_MANIFEST
 *                            as the device check takes them
 *   REMOTE_HELPER_NEVER      hosts to refuse, beside the hosts file's "never"
 *                            (not needed on a GitHub-hosted runner checking its
 *                            own sshd)
 *   REMOTE_HELPER_OUT        a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                            the leg: its row of the helper table (a Mac row)
 *                            and the host's expected answers
 *                            (tests/live/host-tools.ts)
 *
 * In order:
 *   1. Add: the machine is added, its helper uploaded and read, and its
 *      Check passes.
 *   2. An extended attribute of the run's own on ~/.aicc: `ls -l` shows `@`
 *      after the mode, `ls -lde` prints one line (F11, no access list), and
 *      the next Check passes.
 *   3. An access list entry added to ~/.aicc while the attribute is still
 *      there: `ls -l` still shows `@` and no `+`, `ls -lde` prints more than
 *      one line (F11, an access list), the script a Check runs there refuses
 *      with the private-folder word, and the next Check is refused with the
 *      private-folder reason (machines.ts refusalText, the script's own word).
 *   4. The access list taken off: `ls -lde` prints one line again, and the
 *      next Check passes.
 *   5. Remove: its folder in ~/.aicc goes, no helper process of it is left,
 *      and ~/.aicc holds as many entries as it did before the Add. The
 *      attribute and any access list are taken off ~/.aicc whatever happened.
 *
 * The readings (remote-mac-folder.json in REMOTE_HELPER_OUT): the commit of
 * this checkout, the leg, the artifact's helper as checked against its
 * manifest, each `ls` line read, each answer and record, and F11's line.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteMachines, refusalText, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, execArgv, newNonce, readHashLine, readScriptResult, runScript, sshEnv, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { hostTools, legOf } from './host-tools'
import { checkTarget } from './never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: a Mac row, and the host's expected answers
 *  (tests/live/host-tools.ts). */
const LEG = legOf()
const TOOLS = hostTools(LEG)

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }

/** The extended attribute this run puts on ~/.aicc, and takes off again. */
const MARK = 'com.aicc.e2e.folder-check'
/** The access list entry this run adds to ~/.aicc, and takes off again: one
 *  that changes nothing the run does there (it denies removing the folder). */
const ENTRY = 'everyone deny delete'
/** The script's word for this refusal, as a sentence (machines.ts). */
const NOT_PRIVATE = refusalText('aicc-folder-not-private')

/** The commit of the checkout this file runs from, read with a few named
 *  variables (never this process's whole environment); the reason when it
 *  does not read. */
function commitUnderTest(): string {
  const pathName = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  const env: Record<string, string> = { PATH: process.env[pathName] ?? '' }
  for (const k of ['HOME', 'USERPROFILE', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP']) if (process.env[k]) env[k] = process.env[k] as string
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..', '..'), env, encoding: 'utf8', timeout: 30_000 })
  const head = String(r.stdout ?? '').trim()
  if (r.status === 0 && /^[0-9a-f]{40}$/.test(head)) return head
  return `not read (${r.error?.message ?? (String(r.stderr ?? '').trim().slice(0, 300) || `git exited ${String(r.status)}`)})`
}

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

/** The line the test's own execs print before their command (an rc file prints first). */
const OWN = 'AICC-E2E-OWN'

let target: SshTarget
let helper: BundledHostHelper
const runner = nodeSshRunner(() => 'ssh')
let machines: RemoteMachines
let machine: RemoteMachineRecord | undefined
const logs: string[] = []
/** How many entries ~/.aicc held before the Add. */
let aiccBefore = ''
/** What `ls -lde` printed for ~/.aicc with no access list and with one (F11). */
const f11: { without?: number; with?: number } = {}

/** One plain ssh exec for the test's own steps (not the app's). */
function sshRun(command: string): { code: number | null; out: string; err: string } {
  const args = execArgv(target, { version: null }, `echo ${OWN}; ${command}`)
  const r = spawnSync('ssh', args, { input: Buffer.alloc(0), env: sshEnv(process.env), timeout: 120_000, maxBuffer: 4 * 1024 * 1024 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '', err: String(r.stderr ?? '') }
}

/** ~/.aicc as `ls` sees it: the mode field of `ls -ldn`, and every line of `ls -lde`. */
function aiccAsLsSeesIt(): { mode: string; lde: string[] } {
  const r = sshRun('set -- $(ls -ldn "$HOME/.aicc"); echo "MODE $1"; ls -lde "$HOME/.aicc"')
  const lines = r.out.split('\n').filter((l) => l.trim() !== '')
  const mode = (lines.find((l) => l.startsWith('MODE ')) ?? '').slice('MODE '.length)
  return { mode, lde: lines.filter((l) => !l.startsWith('MODE ')) }
}

beforeAll(async () => {
  note('commit', commitUnderTest())
  note('leg', { row: LEG.row.id, os: LEG.os, arch: LEG.arch, rcFile: LEG.rcFile })
  if (LEG.os !== 'Darwin') throw new Error(`this check is for a Mac host; the leg's row is ${LEG.row.id}`)
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown }
  target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  note('target', `${target.user}@${target.host}:${target.port}`)
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id.
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  note('artifact-helper', { id: helper.id, path: helper.path, version: helper.version, sha256: helper.sha256, size: helper.size })
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => 0, log: (l) => { logs.push(l) } })
  aiccBefore = sshRun('ls -A "$HOME/.aicc" 2>/dev/null | wc -l').out.trim() || '0'
  note('aicc-before', aiccBefore)
}, 120_000)

afterAll(async () => {
  if (target) {
    // Whatever happened: the run's attribute and any access list off ~/.aicc.
    const r = sshRun(`if [ -d "$HOME/.aicc" ]; then chmod -N "$HOME/.aicc"; xattr -d ${MARK} "$HOME/.aicc" 2>/dev/null; fi; true`)
    note('folder-put-back', { code: r.code, err: r.err.trim().slice(0, 300) })
  }
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  const line = f11.without !== undefined && f11.with !== undefined
    ? `F11: ${f11.without === 1 && f11.with > 1 ? 'true' : 'false'} (ls -lde printed ${f11.without} line(s) for ~/.aicc with no access list and ${f11.with} with one)`
    : 'F11: not read (the run stopped before both readings)'
  note('F11', line)
  console.log(line)
  note('logs', logs)
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'remote-mac-folder.json'), `${JSON.stringify({ at: new Date().toISOString(), host: os.hostname(), readings }, null, 2)}\n`)
  }
})

describe('the private-folder check on a Mac file system: an extended attribute, and an access list it could hide', () => {
  it('1. Add: the machine is added, and its Check passes', async () => {
    const q = await machines.prepare([{ id: 'macfolder', label: 'Mac folder host', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }], 'macfolder')
    note('prepare', q)
    expect(q.ok, JSON.stringify(q)).toBe(true)
    if (!q.ok) return
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, r.message).toBe(true)
    ;[machine] = machines.list()
    note('record-after-add', machine)
    expect(machine, 'Add kept no record').toBeDefined()
    expect(machine!.os).toBe(LEG.os)
    expect(machine!.arch).toBe(LEG.arch)
    expect(machine!.check.ok, machine!.check.detail).toBe(true)
  })

  it('2. an extended attribute on ~/.aicc: `ls -l` shows `@`, `ls -lde` one line, and the next Check passes', async () => {
    expect(machine, 'step 1 added no machine').toBeDefined()
    const put = sshRun(`xattr -w ${MARK} e2e "$HOME/.aicc" && xattr "$HOME/.aicc"`)
    note('xattr-put', { code: put.code, out: put.out.trim(), err: put.err.trim().slice(0, 300) })
    expect(put.code, put.err).toBe(0)
    expect(put.out.split('\n').map((l) => l.trim())).toContain(MARK)
    const seen = aiccAsLsSeesIt()
    note('ls-with-attribute', seen)
    expect(seen.mode).toBe('drwx------@')
    f11.without = seen.lde.length
    expect(seen.lde, 'ls -lde printed more than one line for a folder with no access list (fact F11)').toHaveLength(1)
    const c = await machines.check(machine!.did)
    note('check-with-attribute', c)
    expect(c.ok, c.message).toBe(true)
  })

  it('3. an access list entry while the attribute is there: still `@` and no `+`, `ls -lde` more than one line, and the next Check is refused as not private', async () => {
    expect(machine, 'step 1 added no machine').toBeDefined()
    const add = sshRun(`chmod +a "${ENTRY}" "$HOME/.aicc"`)
    note('acl-add', { code: add.code, err: add.err.trim().slice(0, 300) })
    expect(add.code, add.err).toBe(0)
    const seen = aiccAsLsSeesIt()
    note('ls-with-attribute-and-access-list', seen)
    // The `@` hides the access list from `ls -l`: the reason the rule reads `ls -lde`.
    expect(seen.mode).toBe('drwx------@')
    f11.with = seen.lde.length
    expect(seen.lde.length, 'ls -lde printed one line for a folder with an access list (fact F11)').toBeGreaterThan(1)
    // The script's own answer (D13's rule): the launcher's version script, the
    // one a Check that uploads nothing runs first there, refuses with the
    // private-folder word.
    const nonce = newNonce()
    const said = await runScript(runner, target, 'version', [nonce, machine!.did, machines.installId(), machine!.helper.folder, machine!.helper.sha256])
    const res = readScriptResult(said.stdout, nonce)
    note('script-with-access-list', { code: said.code, refused: res?.refused ?? null, hash: readHashLine(said.stdout, nonce) })
    expect(res?.refused, said.stdout.slice(0, 600)).toBe('aicc-folder-not-private')
    const c = await machines.check(machine!.did)
    note('check-with-access-list', c)
    expect(c.ok, c.message).toBe(false)
    const rec = machines.list().find((m) => m.did === machine!.did)
    note('record-after-refusal', rec)
    expect(rec?.check.ok).toBe(false)
    expect(rec?.check.unreachable).toBeUndefined()
    // The Check's answer names that reason, as the user reads it.
    expect(c.message).toContain(NOT_PRIVATE)
    expect(rec?.check.detail ?? '').toContain(NOT_PRIVATE)
  })

  it('4. the access list taken off: `ls -lde` one line again, and the next Check passes', async () => {
    expect(machine, 'step 1 added no machine').toBeDefined()
    const off = sshRun('chmod -N "$HOME/.aicc"')
    note('acl-off', { code: off.code, err: off.err.trim().slice(0, 300) })
    expect(off.code, off.err).toBe(0)
    const seen = aiccAsLsSeesIt()
    note('ls-after-access-list-off', seen)
    expect(seen.mode).toBe('drwx------@')
    expect(seen.lde).toHaveLength(1)
    const c = await machines.check(machine!.did)
    note('check-after-access-list-off', c)
    expect(c.ok, c.message).toBe(true)
  })

  it('5. Remove: its folder goes, no helper process of it is left, and ~/.aicc holds what it held before', async () => {
    expect(machine, 'step 1 added no machine').toBeDefined()
    const did = machine!.did
    const r = await machines.remove(did)
    note('remove', r)
    expect(r.ok, r.message).toBe(true)
    machine = undefined
    expect(machines.list()).toEqual([])
    const left = sshRun(`D=${did}; ls -A "$HOME/.aicc" 2>/dev/null | wc -l; test -e "$HOME/.aicc/$D" && echo there || echo gone; ${TOOLS.processList} -- "[.]aicc/$D" || true`)
    const lines = left.out.split('\n').map((l) => l.trim()).filter(Boolean)
    note('left', lines)
    expect(lines[0]).toBe(aiccBefore)
    expect(lines[1]).toBe('gone')
    expect(lines.slice(2)).toEqual([])
  })
})
