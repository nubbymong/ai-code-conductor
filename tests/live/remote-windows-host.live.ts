/**
 * A Windows machine as a host (plan 2.1.3-beta.30, section 5 and step L7.3;
 * aicc_planning#492, #519, #530): the Windows legs' own live file, short and
 * of their own (plan C9), not the POSIX device check forced through Windows.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e-windows` job of
 * ci.yml, after tests/live/windows-host-setup.ps1 and
 * tests/live/windows-host-accounts.mjs, against the runner's own sshd on
 * 127.0.0.1 (the job's windows-x64 entry on windows-2025, its windows-arm64
 * entry on windows-11-arm). It is not part of any other suite
 * (vitest.config.ts does not include tests/live), and it fails, never skips,
 * when what it needs is not given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-windows-host.live.ts --retry=0
 *
 * What it takes, from the environment (no secret anywhere: it signs in by
 * key only, with the key files the set-up made):
 *   REMOTE_HELPER_HOSTS   the set-up's hosts file (windows-hosts.json)
 *   REMOTE_HELPER_NEVER   hosts to refuse, beside the hosts file's "never" (./never-hosts.ts)
 *   REMOTE_HELPER_OUT     a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_TARGET
 *                         the Windows leg (tests/live/host-tools.ts windowsLegOf)
 *
 * What it checks today:
 *   1. The host is the leg's Windows system: each account the set-up gave a
 *      key signs in by key, and the host answers the leg's architecture.
 *   2. The Windows host tools answer there, in the plan's C1 wrapper: a
 *      file's SHA-256 and size, a folder's owner and access list, a process
 *      by its id; the command line of a process as the administrator account
 *      (a standard account's ssh logon is refused WMI, and the reading says
 *      so). The host is this runner, so each answer is compared with what
 *      this process reads itself.
 *   3. Only when the helper table has the leg's row (plan steps L1 and L3):
 *      the row is a Windows row that takes the host's answer. Before that it
 *      is not registered, and the readings say why.
 *
 * What it does not run yet, by design: #519's scenarios E1 to E8, E11 and
 * E12 on a Windows host (plan section 5). They need the Windows host of
 * plan steps L5 and L6; steps L7.4 (windows-x64) and L7.8 (windows-arm64)
 * add each one here as it can run. SCENARIOS below lists them, and the
 * readings name each as not run yet.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { readWindowsAnswer, windowsCommand, windowsLegOf, windowsTools } from './host-tools'
import { checkTarget } from './never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}

/** The Windows leg of this run (tests/live/host-tools.ts). */
const LEG = windowsLegOf()
const TOOLS = windowsTools()

/** #519's scenarios on a Windows host (plan section 5), and the steps that add each here. */
const SCENARIOS: ReadonlyArray<{ readonly id: string; readonly what: string }> = [
  { id: 'E1', what: 'add and check the machine' },
  { id: 'E2', what: 'start a session' },
  { id: 'E3', what: 'a dropped connection comes back' },
  { id: 'E4', what: 'keep through a quit' },
  { id: 'E5', what: 'a post-connect command' },
  { id: 'E6', what: 'the partner terminal' },
  { id: 'E7', what: 'remove, and nothing is left' },
  { id: 'E8', what: 'parity with the fake CLI: a status line field, one hook event, one tool call, the environment names the program sees' },
  { id: 'E11', what: 'the scrollback reading under the bundled console, the system console as the control' },
  { id: 'E12', what: 'a session ended on the machine reads as gone' },
]

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {
  leg: { id: LEG.id, arch: LEG.arch, target: LEG.target, row: LEG.row ? LEG.row.id : null },
  notRunYet: SCENARIOS.map((s) => `${s.id} ${s.what}: not run yet (plan steps L7.4 and L7.8 add it, on the Windows host of steps L5 and L6)`),
}
const note = (k: string, v: unknown) => { readings[k] = v }

interface Account { role: string; user: string; key: string; keyPlace: string | null }
interface HostsFile { host: string; port: number; ssh?: string | null; never?: unknown; accounts: Account[] }
let hosts: HostsFile

/** One tool over ssh, by key, in the C1 wrapper: what it printed and the closing step's status. */
function onHost(a: Account, body: readonly string[]): { status: number | null; ssh: number | null; out: Buffer; err: string } {
  const c = windowsCommand(body)
  const args = ['-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'PreferredAuthentications=publickey', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=20', '-i', a.key, '-p', String(hosts.port), '-l', a.user, '--', hosts.host, c.command]
  const r = spawnSync(hosts.ssh || 'ssh', args, { input: Buffer.alloc(0), timeout: 90_000, windowsHide: true })
  const err = Buffer.from(r.stderr ?? '')
  return { status: readWindowsAnswer(err, c.nonce).status, ssh: r.status, out: Buffer.from(r.stdout ?? ''), err: err.toString('utf8').slice(0, 600) }
}

const account = (role: string): Account => {
  const a = hosts.accounts.find((x) => x.role === role)
  if (!a) throw new Error(`the hosts file has no ${role} account`)
  return a
}

beforeAll(() => {
  if (process.platform !== 'win32') throw new Error('this check runs on a Windows runner only: its host is the runner itself')
  hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as HostsFile
  const never = checkTarget(String(hosts.host), { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  if (hosts.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
})

afterAll(() => {
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'windows-host-readings.json'), JSON.stringify(readings, null, 2))
  }
})

describe('a Windows machine as a host (plan 2.1.3-beta.30, section 5)', () => {
  it('1. is the leg\'s Windows system: each account with a key signs in by it, and the host answers the leg\'s architecture', () => {
    const seen: Record<string, unknown> = {}
    for (const a of hosts.accounts) {
      if (a.keyPlace === 'none yet') { seen[a.role] = 'no key placed by the set-up'; continue }
      const r = onHost(a, TOOLS.hostFacts)
      const facts = TOOLS.readHostFacts(r.out)
      seen[a.role] = { status: r.status, ssh: r.ssh, ...facts, err: r.status === 0 ? undefined : r.err }
      // The standard and administrator accounts must sign in; the accounts of
      // fact F16 are read (the accounts step says when one does not).
      if (a.role !== 'standard' && a.role !== 'administrator' && r.status !== 0) continue
      expect(r.status, `${a.role}: ${r.err}`).toBe(0)
      expect(facts.arch, a.role).toBe(LEG.arch)
      expect(facts.os, a.role).toMatch(/^Microsoft Windows NT \d+\.\d+\.\d+/)
      expect(facts.admin, a.role).toBe(a.role === 'administrator')
    }
    note('accounts', seen)
  }, 240_000)

  it('2. the Windows host tools answer there in the C1 wrapper: SHA-256, size, owner and access list, a process by its id, and a command line as the administrator', () => {
    const std = account('standard')
    const admin = account('administrator')
    // A file and a folder this process reads too: the host is this runner.
    const windir = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
    const file = path.win32.join(windir, 'win.ini')
    const bytes = fs.readFileSync(file)
    const sums = onHost(std, [...TOOLS.sha256([file]), ...TOOLS.size([file]), ...TOOLS.ownerAndAccess([windir, file])])
    expect(sums.status, sums.err).toBe(0)
    expect(TOOLS.readSha256(sums.out).get(file)).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(TOOLS.readSize(sums.out).get(file)).toBe(bytes.length)
    const acl = TOOLS.readOwnerAndAccess(sums.out)
    note('owner-and-access', Object.fromEntries(acl))
    for (const p of [windir, file]) {
      expect(acl.get(p)?.owner, p).toMatch(/\S/)
      expect(acl.get(p)?.sddl, p).toMatch(/^O:.+D:/)
    }
    // A process by its id: this one, which every account sees by name, and one that does not run.
    const gone = 2 ** 31 - 2
    const procs = onHost(std, [...TOOLS.process(process.pid), ...TOOLS.process(gone)])
    expect(procs.status, procs.err).toBe(0)
    const names = TOOLS.readProcess(procs.out)
    expect(names.get(process.pid)).toBe(path.win32.basename(process.execPath, '.exe'))
    expect(names.get(gone)).toBeNull()
    // A command line: the administrator's WMI read; the standard account's is a reading.
    const line = onHost(admin, TOOLS.commandLine(process.pid))
    expect(line.status, line.err).toBe(0)
    expect(TOOLS.readCommandLine(line.out).get(process.pid) ?? '').toContain(path.win32.basename(process.execPath))
    const asStandard = onHost(std, TOOLS.commandLine(process.pid))
    note('command-line-as-standard', { status: asStandard.status, answer: TOOLS.readCommandLine(asStandard.out).get(process.pid) ?? null, err: asStandard.err })
  }, 240_000)

  if (LEG.row) {
    const row = LEG.row
    it('3. the leg\'s row is a Windows row of the helper table that takes the host\'s answer (plan steps L1 and L3)', () => {
      expect(row.id).toBe(LEG.id)
      // By equality, as plan C8 selects a row (L1's HostSystem names it 'Windows').
      expect(row.os).toBe('Windows')
      expect(row.arches).toContain(LEG.arch)
    })
  } else {
    note('row', `not checked: the helper table has no ${LEG.id} row yet (plan steps L1 and L3 add it)`)
  }
})
