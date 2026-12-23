// HOST QUARANTINE: starts real ssh sessions, the session helper and a real Claude Code sign-in against the CI runner's own sshd. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * Fact F11 of plan 2.1.3-beta.32 (section 3.8, decisions D49 and D50), lane
 * L11 step L11.1, the capture run: the bytes of the sign-in address in a
 * remote sign-in tab, and the exit code such a tab ends with when the sign-in
 * is left unfinished.
 *
 * The app's own remote-helper code, under Node, against the CI runner's key
 * sshd over real ssh, with the real helper and the real Claude Code the job
 * installed, launches a sign-in tab as the app does (remote-helper/index.ts
 * signInPty: remoteLaunchOf with the account's folder there and `signIn`,
 * a RemoteHelperPty of the `away` kind with the account marked as a sign-in),
 * so the CLI runs `claude auth login` with its method, in that folder,
 * through the session helper. Every chunk the tab's terminal would get is
 * recorded with its time, scrubbed (scripts/ci/b32-capture.cjs scrubChunks),
 * as hex. Three tabs, each left unfinished its own way once the address is on
 * the screen and has stood still for 3 s: Ctrl+C; Escape (then Ctrl+C,
 * should Escape not end it in 10 s); and Ctrl+C on a terminal of NARROW
 * columns, too narrow for the address's one row (79 characters in capture run
 * 48059149840), so whether the CLI or xterm breaks it is seen. Each records the exit code the tab's
 * onExit gave, which main's sign-in exit handler receives. A question the CLI
 * asks before its address (its theme, its sign-in method, a press of Enter)
 * is answered with Enter, as a user would, and recorded.
 *
 * Run by ci.yml's capture step on the remote helper e2e job's linux-x64 leg,
 * on a dispatch that sets b32_capture, under its own config (the live files'
 * settings: no home guard, as this drives real ssh with the run's own key):
 *   npx vitest run --config scripts/ci/b32-capture.vitest.config.ts --retry=0
 * It fails, never skips, when what it needs is not given. From the
 * environment (no secret anywhere): REMOTE_HELPER_HOSTS, REMOTE_HELPER_BIN,
 * REMOTE_HELPER_MANIFEST, the leg (REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH,
 * REMOTE_HELPER_RC_FILE: tests/live/host-tools.ts), B32_CAPTURE_CLAUDE (the
 * absolute path of the real Claude Code on the machine) and B32_CAPTURE_OUT.
 * The facts are read from what it writes by tests/integration/b32-capture-facts.capture.ts.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { createRequire } from 'module'
import { Terminal } from '@xterm/headless'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteSessionId } from '../../src/main/remote-helper/session'
import { remoteLaunchOf } from '../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { accountFolder } from '../../src/main/remote-helper/host-accounts'
import { legOf } from '../live/host-tools'
import { checkTarget } from '../live/never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this capture needs it (see the file's header)`)
  return v
}
const LEG = legOf()
const req = createRequire(__filename)
const cap = req('../../scripts/ci/b32-capture.cjs') as {
  FORMAT: string
  scrubSpec: (extra?: { words?: { label: string; value: string }[] }) => object
  scrubText: (t: string, s: object) => { text: string }
  scrubChunks: (c: { t: number; d: string }[], s: object) => { chunks: { t: number; hex: string }[]; found: Record<string, number> }
}
const COLS = 120
const ROWS = 40
/** Under the address's length: it cannot fit one row. */
const NARROW = 60
const PROFILE = 'b32-capture'
/** What a user answers with Enter before the address shows. */
const QUESTIONS: { label: string; re: RegExp }[] = [
  { label: 'theme picker', re: /text style|Dark mode/ },
  { label: 'sign-in method', re: /login method|Select (?:a )?(?:login|sign-in) method/i },
  { label: 'press Enter', re: /Press Enter to continue/i },
]

let target: SshTarget
let helper: BundledHostHelper
let runner: SshRunner
let machines: RemoteMachines
let machine: RemoteMachineRecord | undefined
let claude = ''
let out = ''
let inUse = 0
const logs: string[] = []
const log = (m: string) => { logs.push(m) }
const tabs: RemoteHelperPty[] = []
const readings: Record<string, unknown> = {}
/** The scrub (scripts/ci/b32-capture.cjs): the runner's user and host names, the
 *  loopback address, a sign-in address's one-time values, and the ssh account's name. */
let spec: object = cap.scrubSpec()

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

interface Ev { t: number; ev: string; label?: string; keys?: string; code?: number; signal?: number | null; screen?: string; hex?: string }

/** One sign-in tab of `cols` columns, launched as signInPty launches it, recorded until it ends. */
async function signInTab(name: string, leave: { keys: string; label: string }[], cols = COLS): Promise<{ exit: number | null; reached: boolean; why: string | null }> {
  if (!machine) throw new Error('no machine was added')
  const m: RemoteMachineRecord = { ...machine, claudePath: claude }
  const sid = remoteSessionId(`b32-${name}`)
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { provider: 'claude', ssh: { host: target.host, port: target.port, username: target.user, reconnect: false } } as never, null, () => true, sid, cols, ROWS, false, false, { configDir: accountFolder(m, PROFILE), signIn: {} })
  const pty = new RemoteHelperPty({ appPtyId: `b32-${name}`, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, kind: 'away', account: { profileId: PROFILE, via: claudeRemoteLaunch.accounts!(), signIn: true }, log })
  tabs.push(pty)
  inUse = tabs.length
  const t0 = Date.now()
  const now = () => Date.now() - t0
  const chunks: { t: number; d: string }[] = []
  const events: Ev[] = []
  const term = new Terminal({ cols, rows: ROWS, scrollback: 1000, allowProposedApi: true })
  let exit: number | null = null
  let ended = false
  let lastAt = Date.now()
  pty.onData((d) => { chunks.push({ t: now(), d }); lastAt = Date.now(); term.write(d) })
  // The terminal's answers to the CLI's queries go back, as the app's xterm sends them.
  term.onData((d) => { events.push({ t: now(), ev: 'answer', hex: Buffer.from(d, 'utf8').toString('hex') }); if (!ended) pty.write(d) })
  pty.onExit((e) => { ended = true; exit = e.exitCode; events.push({ t: now(), ev: 'exit', code: e.exitCode, signal: (e as { signal?: number }).signal ?? null }) })
  const screen = async () => {
    await new Promise<void>((r) => term.write('', r))
    const buf = term.buffer.active
    const rows: string[] = []
    for (let y = buf.viewportY; y < buf.viewportY + term.rows; y++) rows.push(buf.getLine(y)?.translateToString(true) ?? '')
    return rows.join('\n')
  }
  const type = (keys: string, label: string) => { events.push({ t: now(), ev: 'keys', keys, label }); if (!ended) pty.write(keys) }
  let reached = true
  let why: string | null = null
  try {
    // The address on the screen and its output still for 3 s (or, should the
    // screen keep moving, 10 s after the address first showed), or the tab's
    // end; Enter for a question before it.
    const until = Date.now() + 120_000
    const answered = new Map<string, number>()
    let shown = false
    let seenAt = 0
    while (Date.now() < until && !ended) {
      const text = await screen()
      const q = QUESTIONS.find((x) => x.re.test(text) && Date.now() - (answered.get(x.label) ?? 0) > 2000)
      if (q && !/https:\/\//.test(text)) { answered.set(q.label, Date.now()); events.push({ t: now(), ev: 'rule', label: q.label }); type('\r', 'Enter'); await sleep(500); continue }
      if (/https:\/\//.test(text)) {
        if (!seenAt) { seenAt = Date.now(); events.push({ t: now(), ev: 'mark', label: 'address-first-seen' }) }
        if (Date.now() - lastAt >= 3000 || Date.now() - seenAt >= 10_000) { shown = true; break }
      }
      await sleep(250)
    }
    events.push({ t: now(), ev: 'mark', label: shown ? 'address-shown' : 'no-address', screen: await screen() })
    if (!shown) { reached = false; why = ended ? 'the tab ended before an address showed' : 'no address showed in 120 s' }
    // Left unfinished, its own way.
    for (const step of leave) {
      if (ended) break
      type(step.keys, step.label)
      const by = Date.now() + 10_000
      while (!ended && Date.now() < by) await sleep(100)
    }
    if (!ended) {
      type('\u0003', 'Ctrl+C')
      const by = Date.now() + 20_000
      while (!ended && Date.now() < by) await sleep(100)
    }
    if (!ended) {
      events.push({ t: now(), ev: 'mark', label: 'still-running', screen: await screen() })
      reached = false
      why = why ?? 'the sign-in did not end on its keys in 40 s'
      try { await Promise.race([pty.end(), sleep(30_000)]) } catch { /* recorded below */ }
      await Promise.race([pty.ended, sleep(15_000)])
    }
    events.push({ t: now(), ev: 'mark', label: 'end', screen: await screen() })
  } finally {
    term.dispose()
    const s = cap.scrubChunks(chunks, spec)
    const rec = { format: cap.FORMAT, fact: 'F11', name: `f11-${name}`, program: `Claude Code ${plan.first.args.join(' ')}, through the session helper`, cols, rows: ROWS, t0, reached, why, chunks: s.chunks, events: JSON.parse(cap.scrubText(JSON.stringify(events), spec).text), scrubbed: s.found }
    fs.writeFileSync(path.join(out, `f11-${name}.json`), `${JSON.stringify(rec)}\n`)
  }
  return { exit, reached, why }
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown }
  target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
  spec = cap.scrubSpec({ words: [{ label: 'ssh account name', value: target.user }] })
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  readings.never = never.why
  if (target.host !== '127.0.0.1') throw new Error('this capture runs against the CI job\'s own sshd on 127.0.0.1 only')
  if (LEG.os === 'Windows') throw new Error('this capture runs on a Linux leg')
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  runner = nodeSshRunner(() => 'ssh', () => process.env)
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log })
  claude = need('B32_CAPTURE_CLAUDE')
  if (!path.posix.isAbsolute(claude)) throw new Error('B32_CAPTURE_CLAUDE is the absolute path of Claude Code on the machine')
  out = need('B32_CAPTURE_OUT')
  fs.mkdirSync(out, { recursive: true })
}, 60_000)

afterAll(async () => {
  for (const pty of tabs) {
    try { await Promise.race([pty.end(), sleep(30_000)]); await Promise.race([pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
  }
  inUse = 0
  if (machine) {
    try { readings.remove = await machines.remove(machine.did) } catch (err) { readings.remove = (err as Error).message }
  }
  if (out) fs.writeFileSync(path.join(out, 'f11-readings.json'), `${cap.scrubText(JSON.stringify({ leg: LEG.row?.id ?? null, readings, logs }, null, 2), spec).text}\n`)
}, 120_000)

describe('fact F11: a remote sign-in tab\'s address and its end (plan 2.1.3-beta.32, section 3.8)', () => {
  it('1. Add and Check the runner\'s own sshd', async () => {
    const configs = [{ id: 'b32-capture', label: 'Capture run', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }]
    const q = await machines.prepare(configs, 'b32-capture')
    if (!q.ok) throw new Error(q.message)
    const r = await machines.add(q.token)
    readings.add = r
    expect(r.ok, JSON.stringify(r)).toBe(true)
    machine = machines.list()[0]
    expect(machine.check.ok, machine.check.detail).toBe(true)
  }, 180_000)

  it('2. a sign-in tab left unfinished with Ctrl+C: its bytes and its exit code', async () => {
    const r = await signInTab('sign-in-ctrl-c', [{ keys: '\u0003', label: 'Ctrl+C' }])
    readings['ctrl-c'] = r
    expect(fs.existsSync(path.join(out, 'f11-sign-in-ctrl-c.json'))).toBe(true)
  }, 240_000)

  it('3. a sign-in tab left unfinished with Escape: its exit code', async () => {
    const r = await signInTab('sign-in-escape', [{ keys: '\u001b', label: 'Escape' }])
    readings.escape = r
    expect(fs.existsSync(path.join(out, 'f11-sign-in-escape.json'))).toBe(true)
  }, 240_000)

  it(`4. a sign-in tab of ${NARROW} columns, too narrow for the address's one row, left unfinished with Ctrl+C: its rows and its exit code`, async () => {
    const r = await signInTab('sign-in-narrow', [{ keys: '\u0003', label: 'Ctrl+C' }], NARROW)
    readings.narrow = r
    expect(fs.existsSync(path.join(out, 'f11-sign-in-narrow.json'))).toBe(true)
  }, 240_000)
})
