/**
 * A machine with no assistant CLI on it (2.1.3-beta.29 plan, decision D7 and
 * section 5.7, steps L5.5 and L5.10; aicc_planning#490, #519). The app's own
 * remote-helper code under Node, over real ssh with key sign-in only, as
 * tests/live/remote-helper-device.live.ts runs it, against a host whose
 * login shell finds neither vendor CLI on its PATH.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, on
 * every leg, against the runner's localhost sshd, before the rc step puts the
 * fake CLI and the stand-in on the account's login PATH, so the Check's
 * lookup finds no CLI there. Never the owner's production server: the run
 * refuses the hosts it is given to refuse (./never-hosts.ts).
 * Run as
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-no-cli.live.ts --retry=0
 * It fails, never skips, when what it needs is not given.
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS, REMOTE_HELPER_BIN, REMOTE_HELPER_MANIFEST
 *                            as the device check takes them
 *   REMOTE_NO_CLI_EXPECT     what the leg's row gives such a machine (plan
 *                            decision D7, machines.ts): `not-checked` on a row
 *                            with a vendor CLI build (its Check does not pass,
 *                            for the reason NO_CLI_FOUND); `checked` on a row
 *                            with none (its Check passes on the helper's
 *                            self-test, and its card says REMOTE_NO_CLI_NOTE).
 *                            Any other value is refused.
 *   REMOTE_HELPER_NEVER      hosts to refuse, beside the hosts file's "never"
 *                            (not needed on a GitHub-hosted runner checking its
 *                            own sshd)
 *   REMOTE_HELPER_OUT        a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                            the leg: its row of the helper table and the
 *                            host's expected answers (tests/live/host-tools.ts)
 *
 * In order:
 *   1. No CLI there: an interactive login shell of the account finds no
 *      command of either assistant (the provider ids, which are their
 *      commands), so the run tests what it says.
 *   2. Add: the machine is added, its helper uploaded and read, and the
 *      machine was reached. `not-checked`: its Check does not pass, the
 *      record is kept with `check.ok` false and the reason NO_CLI_FOUND
 *      (machines.ts, plan step L4.4), and Add's answer says it is not
 *      checked. `checked`: its Check passes, and its card carries
 *      REMOTE_NO_CLI_NOTE (src/shared/remote-machines.ts).
 *   3. Check again: the same.
 *   4. Remove: its folder in ~/.aicc goes, no helper process of it is left,
 *      and ~/.aicc holds as many entries as it did before the Add.
 *
 * The readings (remote-no-cli.json in REMOTE_HELPER_OUT): the commit of this
 * checkout, the leg, the artifact's helper as checked against its manifest,
 * each answer and record as read, before it is checked.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { NO_CLI_FOUND, RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { REMOTE_NO_CLI_NOTE } from '../../src/shared/remote-machines'
import { nodeSshRunner, execArgv, sshEnv, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { PROVIDER_IDS } from '../../src/shared/providers/ids'
import { hostTools, legOf } from './host-tools'
import { checkTarget } from './never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the host's
 *  expected answers (tests/live/host-tools.ts). */
const LEG = legOf()
const TOOLS = hostTools(LEG)

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }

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
/** What the leg's row gives a machine with no CLI (REMOTE_NO_CLI_EXPECT). */
let checked = false
let machines: RemoteMachines
let machine: RemoteMachineRecord | undefined
const logs: string[] = []
/** How many entries ~/.aicc held before the Add. */
let aiccBefore = ''

/** One plain ssh exec for the test's own steps (not the app's). */
function sshRun(command: string): { code: number | null; out: string; err: string } {
  const args = execArgv(target, { version: null }, `echo ${OWN}; ${command}`)
  const r = spawnSync('ssh', args, { input: Buffer.alloc(0), env: sshEnv(process.env), timeout: 120_000, maxBuffer: 4 * 1024 * 1024 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '', err: String(r.stderr ?? '') }
}

beforeAll(async () => {
  note('commit', commitUnderTest())
  note('leg', { row: LEG.row.id, os: LEG.os, arch: LEG.arch, rcFile: LEG.rcFile })
  const expect_ = need('REMOTE_NO_CLI_EXPECT')
  if (expect_ !== 'not-checked' && expect_ !== 'checked') throw new Error(`REMOTE_NO_CLI_EXPECT is \`not-checked\` or \`checked\`, not \`${expect_}\``)
  checked = expect_ === 'checked'
  note('expect', expect_)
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
  machines = new RemoteMachines({ runner: nodeSshRunner(() => 'ssh'), store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => 0, log: (l) => { logs.push(l) } })
  aiccBefore = sshRun('ls -A "$HOME/.aicc" 2>/dev/null | wc -l').out.trim() || '0'
  note('aicc-before', aiccBefore)
}, 120_000)

afterAll(async () => {
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  note('logs', logs)
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'remote-no-cli.json'), `${JSON.stringify({ at: new Date().toISOString(), host: os.hostname(), readings }, null, 2)}\n`)
  }
})

/** What the leg's row gives a machine with no CLI, after an Add or a Check
 *  (`answer` is its answer): not checked, for NO_CLI_FOUND; or checked, and
 *  the card's note (plan decision D7). */
function expectWhatTheRowGives(what: 'add' | 'check', answer: { ok: boolean; message: string }): void {
  const m = machines.list().find((x) => x.did === machine?.did)
  const view = machines.views(() => helper.sha256).find((v) => v.did === machine?.did)
  note(`card-after-${what}`, view)
  if (checked) {
    expect(m?.check.ok, m?.check.detail).toBe(true)
    expect(answer.ok, answer.message).toBe(true)
    expect(answer.message).not.toContain('not checked')
    expect(view?.noCliNote).toBe(REMOTE_NO_CLI_NOTE)
  } else {
    expect(m?.check.ok).toBe(false)
    expect(m?.check.detail).toBe(NO_CLI_FOUND)
    if (what === 'add') {
      expect(answer.ok, answer.message).toBe(true)
      expect(answer.message).toContain('not checked')
    } else {
      expect(answer.ok, answer.message).toBe(false)
      expect(answer.message).toContain(NO_CLI_FOUND)
    }
    expect(view?.noCliNote).toBeUndefined()
  }
}

describe('a machine with no assistant CLI on it', () => {
  it('1. no command of either assistant is found by an interactive login shell there', () => {
    const r = sshRun(`exec "$SHELL" -ilc 'for c in ${PROVIDER_IDS.join(' ')}; do command -v "$c" || echo "none:$c"; done' </dev/null 2>/dev/null`)
    const found = r.out.split('\n').map((l) => l.trim()).filter(Boolean)
    note('login-shell-finds', found)
    expect(found.slice(-PROVIDER_IDS.length)).toEqual(PROVIDER_IDS.map((id) => `none:${id}`))
  })

  it('2. Add: the machine is added and reached, and its Check gives what its row gives a machine with no CLI', async () => {
    const q = await machines.prepare([{ id: 'nocli', label: 'no-CLI host', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }], 'nocli')
    note('prepare', q)
    expect(q.ok, JSON.stringify(q)).toBe(true)
    if (!q.ok) return
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, r.message).toBe(true)
    ;[machine] = machines.list()
    note('record-after-add', machine)
    expect(machine, 'Add kept no record').toBeDefined()
    expect(machine!.check.unreachable, 'the machine was not reached').toBeUndefined()
    expect(machine!.os).toBe(LEG.os)
    expect(machine!.arch).toBe(LEG.arch)
    expectWhatTheRowGives('add', r)
  })

  it('3. Check again: the same', async () => {
    expect(machine, 'step 2 added no machine').toBeDefined()
    const c = await machines.check(machine!.did)
    note('check', c)
    machine = machines.list().find((m) => m.did === machine!.did)
    note('record-after-check', machine)
    expect(machine?.check.unreachable).toBeUndefined()
    expectWhatTheRowGives('check', c)
  })

  it('4. Remove: its folder goes, no helper process of it is left, and ~/.aicc holds what it held before', async () => {
    expect(machine, 'step 2 added no machine').toBeDefined()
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
