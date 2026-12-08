/**
 * 2.1.3-beta.32 lane L5 (plan D34, D38, D39, D55, F12; planning #535, #551):
 * a machine added by its address alone, on each host leg's own system.
 *
 * Through the app's own remote-helper code under Node, real ssh and the leg's
 * real helper: Connect with the address, user and port and no saved config
 * (D38); what the probe read names the machine (F12: each system's own answer
 * for its name, written to the readings and printed as one `[F12]` line);
 * Add; Rename, then the machine's own name back (D39); Check, which stores a
 * tools reading where the helper has the tools mode (D34, printed as one
 * `[tools]` line); Remove.
 *
 * Where it runs: the host legs of ci.yml's dispatch-only remote helper jobs,
 * against the runner's own sshd (a POSIX leg: remote-helper-e2e and
 * remote-helper-e2e-macos; a Windows leg: remote-helper-e2e-windows, after
 * its set-up). It is not part of any other suite (vitest.config.ts does not
 * include tests/live), and it fails, never skips, when what it needs is not
 * given:
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-machine-tools.live.ts --retry=0
 *
 * What it takes, from the environment (no secret anywhere: key sign-in only):
 *   REMOTE_HELPER_HOSTS     a POSIX leg's { "host", "user", "port" }, or a
 *                           Windows leg's set-up file (its standard account's key)
 *   REMOTE_HELPER_NEVER     hosts to refuse, beside the hosts file's "never" (./never-hosts.ts)
 *   REMOTE_HELPER_BIN       the leg's helper
 *   REMOTE_HELPER_MANIFEST  a POSIX leg's manifest (a Windows leg's is written here, ./windows-bundle.ts)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH (and on a Windows leg REMOTE_HELPER_TARGET)
 *                           the leg (./host-tools.ts)
 *   REMOTE_HELPER_OUT       a folder for the readings (optional)
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteMachines, helperHasTools, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { toolsSystemOf } from '../../src/main/machine-tools'
import { MACHINE_TOOLS_BY_SYSTEM } from '../../src/shared/machine-tools'
import { REMOTE_MACHINE_NAME_MAX } from '../../src/shared/remote-machines'
import { legOf, windowsLegOf } from './host-tools'
import { checkTarget } from './never-hosts'
import { makeWindowsBundle } from './windows-bundle'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }
const logs: string[] = []

/** A Windows leg (its row is one of the Windows legs), else a POSIX one. */
const WINDOWS = process.env.REMOTE_HELPER_ROW === 'windows-x64' || process.env.REMOTE_HELPER_ROW === 'windows-arm64'
const LEG_ID = String(process.env.REMOTE_HELPER_ROW ?? '')

interface WindowsAccount { role: string; user: string; key: string }

let target: SshTarget
let helper: BundledHostHelper
let os_ = ''
let dropBundle: (() => void) | null = null
/** A Windows leg: this account's ssh config as found, put back after the file. */
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')
let configAsFound: Buffer | null | undefined

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

let machines: RemoteMachines
let did = ''
let ownName = ''

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; ssh?: unknown; accounts?: WindowsAccount[] }
  const never = checkTarget(String(hosts.host), { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  if (WINDOWS) {
    if (process.platform !== 'win32') throw new Error('a Windows leg runs on its Windows runner only: its host is the runner itself')
    const leg = windowsLegOf()
    if (!leg.row) throw new Error(`the ${leg.id} leg has no row of the helper table`)
    const a = (hosts.accounts ?? []).find((x) => x.role === 'standard')
    if (!a) throw new Error('the Windows set-up file names no standard account')
    const key = a.key.split('\\').join('/')
    if (/["\r\n]/.test(key)) throw new Error('the key file\'s path cannot go in an ssh config')
    // The app's ssh names no key itself: this account's ssh config gives the standard account's.
    configAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
    fs.mkdirSync(path.dirname(SSH_CONFIG), { recursive: true })
    fs.writeFileSync(SSH_CONFIG, `# tests/live/remote-machine-tools.live.ts: the standard account's key, for the app's own ssh\nHost ${String(hosts.host)}\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
    target = { host: String(hosts.host), user: a.user, port: Number(hosts.port ?? 22) }
    const bundle = await makeWindowsBundle(leg.id, leg.row, need('REMOTE_HELPER_BIN'))
    dropBundle = bundle.drop
    helper = bundle.helper
    os_ = 'Windows'
  } else {
    const leg = legOf()
    target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
    const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, leg.row)
    if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
    helper = bundled.helper
    os_ = leg.os
  }
  note('leg', { row: LEG_ID, os: os_, helper: helper.version, target: `${target.user}@${target.host}:${target.port}` })
  const runner = nodeSshRunner(() => (typeof hosts.ssh === 'string' && hosts.ssh ? hosts.ssh : 'ssh'))
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => 0, log: (l) => { logs.push(l) } })
})

afterAll(() => {
  if (configAsFound !== undefined) {
    if (configAsFound) fs.writeFileSync(SSH_CONFIG, configAsFound)
    else if (fs.existsSync(SSH_CONFIG)) fs.rmSync(SSH_CONFIG)
  }
  dropBundle?.()
  note('logs', logs)
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'remote-machine-tools.json'), `${JSON.stringify({ at: new Date().toISOString(), readings }, null, 2)}\n`)
  }
})

const record = (): RemoteMachineRecord => {
  const m = machines.list().find((x) => x.did === did)
  if (!m) throw new Error('the machine is not on the list')
  return m
}

describe('a machine by its address alone, on the leg\'s own system (plan D38, D39, D34)', () => {
  it('Connect with no saved config: the probe alone, and the machine\'s own name (F12)', async () => {
    const a = await machines.connect({ host: target.host, user: target.user, port: target.port, signIn: 'key' })
    note('connect', a)
    expect(a.ok, JSON.stringify(a)).toBe(true)
    if (!a.ok || a.kind !== 'new') throw new Error(`not a new machine: ${JSON.stringify(a)}`)
    // F12: what the system answers for its own name (Linux: hostname; macOS:
    // its LocalHostName; Windows: COMPUTERNAME), bounded and on one line.
    const name = a.seen.hostName ?? ''
    // One line for the run's log, read by the report: [F12] <leg>: <name> (this runner calls itself <name>).
    console.log(`[F12] ${LEG_ID}: ${JSON.stringify(name)} (the runner calls itself ${JSON.stringify(os.hostname())})`)
    note('F12', { leg: LEG_ID, system: os_, name, runnerHostname: os.hostname(), same: name.toLowerCase() === os.hostname().toLowerCase().split('.')[0] })
    expect(name.length).toBeGreaterThan(0)
    expect(name.length).toBeLessThanOrEqual(REMOTE_MACHINE_NAME_MAX)
    expect(name).not.toMatch(/[\p{Cc}\p{Cf}]/u)
    expect(a.seen.os).toBe(os_)
    // Nothing is kept until Add.
    expect(machines.list()).toEqual([])
    const added = await machines.add(a.ask.token)
    note('add', added)
    expect(added.ok, added.message).toBe(true)
    did = machines.list()[0].did
    ownName = name
    // Named after itself, with no config's label anywhere.
    expect(record()).toMatchObject({ hostName: name, label: name, signIn: 'key', host: target.host, port: target.port, user: target.user })
    expect(record()).not.toHaveProperty('customName')
  }, 240_000)

  it('Rename takes a name of the user\'s, and an empty one gives the machine its own back (D39); nothing reaches the machine', () => {
    const renamed = machines.rename(did, 'aicc e2e renamed')
    expect(renamed.ok, renamed.message).toBe(true)
    expect(record()).toMatchObject({ label: 'aicc e2e renamed', customName: true, hostName: ownName })
    const back = machines.rename(did, '')
    expect(back.ok, back.message).toBe(true)
    expect(record()).toMatchObject({ label: ownName, hostName: ownName })
    expect(record()).not.toHaveProperty('customName')
  })

  it('Check passes, keeps the name, and stores the tools reading where the helper has the tools mode (D34)', async () => {
    const r = await machines.check(did)
    note('check', r)
    expect(r.ok, r.message).toBe(true)
    const m = record()
    expect(m.hostName).toBe(ownName)
    const system = toolsSystemOf(m.os)
    expect(system).not.toBeNull()
    const has = helperHasTools(helper.version)
    // One line for the run's log, read by the report: [tools] <leg>: <reading>.
    console.log(`[tools] ${LEG_ID}: ${has ? JSON.stringify(m.tools ?? null) : `the helper ${helper.version} has no tools mode`}`)
    note('tools', { helper: helper.version, hasMode: has, reading: m.tools ?? null })
    if (!has) {
      expect(m.tools).toBeUndefined()
      return
    }
    expect(m.tools, 'a Check with the tools mode stores its reading').toBeDefined()
    const known = MACHINE_TOOLS_BY_SYSTEM[system!] as readonly string[]
    for (const s of m.tools!.tools) {
      expect(known).toContain(s.tool)
      if (s.count !== undefined && s.runningCount !== undefined) expect(s.runningCount).toBeLessThanOrEqual(s.count)
    }
    expect(m.tools!.at).toBeGreaterThan(0)
  }, 240_000)

  it('Remove takes it off the list', async () => {
    const r = await machines.remove(did)
    note('remove', r)
    expect(r.ok, r.message).toBe(true)
    expect(machines.list()).toEqual([])
  }, 240_000)
})
