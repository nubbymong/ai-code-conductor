/**
 * F25 (2.1.3-beta.42, lane MACP41, stage 7): what the Check's `setup` script
 * reads on each system, run as the app runs it, on a real runner.
 *
 * Run only by the dispatch-only remote-host-facts jobs of ci.yml, on GitHub's
 * own runners (a Mac, a Windows PC and an Ubuntu machine), through
 * `node tests/live/remote-host-facts.mjs setup` (which runs this file under
 * vitest and puts each reading in the journal). Never on a person's computer,
 * and never against a machine that is not the runner itself: it asks the runner
 * what the runner needs, and changes nothing there.
 *
 * Two routes, each with the app's own script text and the app's own reader
 * (src/main/remote-helper/setup-reads.ts):
 *   direct  the script run as a process of the job, in the runner's own
 *           session (what the runner's console would give);
 *   ssh     the script run through the runner's own sshd, as a Check runs it
 *           (a session of sshd, which may not be the desktop's: that is
 *           the point of the desktop reading). Skipped, and said so, where no
 *           sshd of the runner's own was given (REACH_HOSTS).
 * Each reading records the answer lines the script printed, the state the app
 * reads from them, and the time. Beside them, the raw text of each underlying
 * tool (its exit status and its first lines, the user's id left out), so that
 * a state can be explained from what the tool said and a later change of the
 * parser can be checked against what the runner printed. A runner with no
 * desktop sign-in must read missing or not read, never fine, and the file
 * fails when a state is fine without the raw text to show it.
 *
 * Then the time: three probe execs and three setup execs through the sshd, so
 * that the Check's extra step can be set beside the probe it follows.
 */
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { scriptText } from '../../src/main/remote-helper/scripts'
import { windowsScriptCommand } from '../../src/main/remote-helper/scripts-windows'
import { newNonce, nodeSshRunner, readScriptResult, runScript, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { REMOTE_SETUP_TIMEOUT_MS, setupFromAnswer } from '../../src/main/remote-helper/setup-reads'
import { WINDOWS_PROBE_CLIS } from '../../src/main/remote-helper/machines'
import { setupLogText, type MachineSetup } from '../../src/shared/machine-setup'

interface Reading {
  scenario: string
  system: string
  route: 'direct' | 'ssh'
  shell?: string
  end: string | null
  exit: number | string | null
  ms: number
  lines: Record<string, string>
  states: MachineSetup
  log: string
  stderr: string
}

const platform = process.platform
const SYSTEM = platform === 'darwin' ? 'Darwin' : platform === 'win32' ? 'Windows' : 'Linux'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const readings: Reading[] = []
const evidence: Array<{ what: string; exit: number | null; text: string }> = []
const times: Array<{ exec: string; ms: number }> = []
const clip = (s: unknown, n = 1500): string => String(s ?? '').replace(/\r/g, '').trim().slice(0, n)

/** The answer lines (`setup-*`) of a script's output, raw. */
function setupLines(stdout: string, nonce: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of stdout.replace(/\r/g, '').split('\n')) {
    const m = new RegExp(`^AICC-RESULT ${nonce} (setup-[a-z]+) ?(.*)$`).exec(l)
    if (m && !(m[1] in out)) out[m[1]] = m[2]
  }
  return out
}

function readingOf(scenario: string, route: 'direct' | 'ssh', stdout: string, stderr: string, exit: number | string | null, ms: number, nonce: string, shell?: string): Reading {
  const res = readScriptResult(stdout, nonce)
  const states = setupFromAnswer(SYSTEM, res?.ok ? res.values : undefined)
  const endLine = stdout.replace(/\r/g, '').split('\n').find((l) => l.startsWith(`AICC-RESULT ${nonce} end`))
  return { scenario, system: SYSTEM, route, ...(shell ? { shell } : {}), end: endLine ? endLine.slice(`AICC-RESULT ${nonce} end `.length) : null, exit, ms, lines: setupLines(stdout, nonce), states, log: setupLogText(states, SYSTEM), stderr: clip(stderr, 400) }
}

/** The tool itself, for the evidence: a command of the system's own shell, its exit status and its output. The user's id is left out. */
function tool(what: string, command: string): void {
  const r = platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
    : spawnSync('/bin/sh', ['-c', command], { encoding: 'utf8', timeout: 30_000 })
  const uid = typeof process.getuid === 'function' ? String(process.getuid()) : ''
  const text = clip(`${r.stdout ?? ''}\n${r.stderr ?? ''}`).split('\n').map((l) => (uid ? l.split(`gui/${uid}`).join('gui/<uid>') : l)).join('\n')
  evidence.push({ what, exit: r.status, text })
}

describe('F25: what the setup script reads on this system', () => {
  it('direct: the app\'s script, run as a process of the job, and each tool\'s own words', () => {
    const nonce = newNonce()
    const t0 = Date.now()
    const r = platform === 'win32'
      ? spawnSync(windowsScriptCommand('setup', [nonce, D, I]), { shell: true, encoding: 'utf8', timeout: 60_000, windowsHide: true })
      : spawnSync('/bin/sh', ['-c', scriptText('setup'), 'aicc', nonce, D, I], { encoding: 'utf8', timeout: 60_000 })
    readings.push(readingOf('direct', 'direct', String(r.stdout ?? ''), String(r.stderr ?? ''), r.status, Date.now() - t0, nonce))
    if (platform === 'darwin') {
      tool('launchctl print gui/<uid> (its first lines)', 'launchctl print "gui/$(id -u)" 2>&1 | head -n 3')
      tool('launchctl print gui/<uid> (its exit status)', 'launchctl print "gui/$(id -u)" >/dev/null 2>&1; echo "exit $?"')
      tool('pmset -g', 'pmset -g 2>&1')
      tool('pmset -g custom (the sleep line of each power source)', 'pmset -g custom 2>&1 | grep -E "^[A-Za-z]|^ *sleep "')
    } else if (platform === 'linux') {
      tool('loginctl show-session -p IdleAction -p IdleActionUSec (the manager\'s two properties)', 'loginctl show-session -p IdleAction -p IdleActionUSec; echo "exit $?"')
      tool('the state of the two sleep targets', 'systemctl is-enabled sleep.target suspend.target 2>&1; echo "exit $?"')
      tool('whether the machine is a container (systemd-detect-virt)', 'systemd-detect-virt --container --quiet; echo "exit $?"')
      tool('loginctl list-sessions --no-legend', 'loginctl list-sessions --no-legend 2>&1; echo "exit $?"')
      tool('the type of each session', 'for s in $(loginctl list-sessions --no-legend 2>/dev/null | while read -r a b; do echo "$a"; done); do loginctl show-session "$s" -p Type 2>&1; done; echo "exit $?"')
    } else {
      tool('the sshd service\'s Start value', "[Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\sshd', 'Start', 'none')")
      tool('the sshd service\'s state and start type', "Get-Service sshd | Select-Object Status, StartType | Format-List | Out-String")
      tool('the processes named sshd (a count)', "@(Get-Process -Name sshd -ErrorAction SilentlyContinue).Count")
      tool('powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE', '& "$env:SystemRoot\\System32\\powercfg.exe" /query SCHEME_CURRENT 238c9fa8-0aad-41ed-83f4-97be242c8f20 29f6c1db-86da-48c5-9fdb-f2b67b1f44da 2>&1 | Out-String')
      tool('powercfg /query SCHEME_CURRENT SUB_SLEEP HIBERNATEIDLE', '& "$env:SystemRoot\\System32\\powercfg.exe" /query SCHEME_CURRENT 238c9fa8-0aad-41ed-83f4-97be242c8f20 9d7815a6-7ee4-497e-8888-515a05f02364 2>&1 | Out-String')
    }
    const d = readings[readings.length - 1]
    // The script must have ended ok: a refusal or a crash is a fault to read, not a state.
    expect(d.end, `the direct run ended with ${d.end} (exit ${d.exit}): ${d.stderr}`).toBe('ok')
  }, 180_000)

  it('ssh: the same script through the runner\'s own sshd, as a Check runs it', async () => {
    const file = process.env.REACH_HOSTS ?? process.env.FACTS_HOSTS
    if (!file || !existsSync(file)) {
      readings.push({ scenario: 'ssh-not-made', system: SYSTEM, route: 'ssh', end: null, exit: 'not made', ms: 0, lines: {}, states: {}, log: '', stderr: 'no sshd of the runner\'s own was given (REACH_HOSTS)' })
      return
    }
    const hosts = JSON.parse(readFileSync(file, 'utf8')) as { host: string; port: number; ssh?: string; accounts?: Array<{ role: string; user: string; key: string }> }
    const account = hosts.accounts?.find((a) => a.role === 'standard') ?? hosts.accounts?.[0]
    if (!account) {
      readings.push({ scenario: 'ssh-not-made', system: SYSTEM, route: 'ssh', end: null, exit: 'not made', ms: 0, lines: {}, states: {}, log: '', stderr: 'the hosts file names no account' })
      return
    }
    const target: SshTarget = { host: hosts.host, port: hosts.port, user: account.user }
    const runner: SshRunner = nodeSshRunner(() => hosts.ssh ?? 'ssh', () => process.env, undefined, () => account.key)
    const shells: Array<'cmd' | 'powershell' | undefined> = SYSTEM === 'Windows' ? ['cmd', 'powershell'] : [undefined]
    let answered: Reading | null = null
    for (const shell of shells) {
      const nonce = newNonce()
      const t0 = Date.now()
      const r = await runScript(runner, target, 'setup', [nonce, D, I], { timeoutMs: REMOTE_SETUP_TIMEOUT_MS, ...(shell ? { host: { flavour: 'windows' as const, outerShell: shell } } : {}) })
      const got = readingOf(`ssh${shell ? `-${shell}` : ''}`, 'ssh', r.stdout, r.stderr, r.code, Date.now() - t0, nonce, shell)
      readings.push(got)
      if (got.end === 'ok') { answered = got; break }
    }
    // The route is a fact to record, not a rule: a runner whose sshd gave no answer is read from the readings, and the direct route holds the assertion.
    if (!answered) return
    const direct = readings.find((x) => x.route === 'direct')
    expect(answered.end).toBe('ok')
    expect(direct?.end).toBe('ok')

    // The time: three probe execs and three setup execs, as a Check makes them.
    const shell = answered.shell as 'cmd' | 'powershell' | undefined
    const host = shell ? { host: { flavour: 'windows' as const, outerShell: shell } } : {}
    for (let i = 0; i < 3; i++) {
      for (const exec of ['probe', 'setup'] as const) {
        const nonce = newNonce()
        const t0 = Date.now()
        const values = exec === 'probe' && SYSTEM === 'Windows' ? [nonce, D, I, WINDOWS_PROBE_CLIS] : [nonce, D, I]
        await runScript(runner, target, exec, values, { timeoutMs: 60_000, ...host })
        times.push({ exec, ms: Date.now() - t0 })
      }
    }
  }, 300_000)

  /** The raw text of one tool's evidence (the first whose name starts so), or none. */
  const evidenceOf = (what: string): string => evidence.find((e) => e.what.startsWith(what))?.text ?? ''
  /**
   * powercfg's five values (the lowest, the highest, the step, then the AC and the DC index) of one tool's evidence, by their place at the
   * ends of its lines, whatever language its labels are in. A check that matched "0x00000000" at any line end would pass on the line
   * "Minimum Possible Setting: 0x00000000", which every PC prints (review of stage 7).
   */
  const fiveValues = (what: string): string[] => [...evidenceOf(what).matchAll(/0x[0-9a-fA-F]{8}(?=[ \t]*$)/gm)].map((m) => m[0].toLowerCase())

  it('a state is fine only with the tool\'s own words to show it', () => {
    for (const r of readings.filter((x) => x.route === 'direct')) {
      const text = evidence.map((e) => `${e.what}\n${e.text}`).join('\n')
      if (SYSTEM === 'Darwin' && r.states.desktop === 'fine') expect(text).toMatch(/exit 0/)
      // The AC Power block's own sleep line of `pmset -g custom` (the evidence keeps each block's header and its sleep line).
      if (SYSTEM === 'Darwin' && r.states.sleep === 'fine') expect(evidenceOf('pmset -g custom')).toMatch(/AC Power:\s*\n\s*sleep\s+0\b/)
      // The Start value tool's own words (review of stage 7 recheck, NIT 4): the evidence of the sshd count tool, which prints 1 or 2 on a runner, must not satisfy it.
      if (SYSTEM === 'Windows' && r.states.sshStart === 'fine') expect(evidenceOf('the sshd service\'s Start value'), 'the Start value').toMatch(/^2\s*$/m)
      if (SYSTEM === 'Windows' && r.states.sshStart === 'missing') expect(evidenceOf('the sshd service\'s Start value'), 'the Start value').toMatch(/^[34]\s*$/m)
      // A start only counts with an sshd process there: the count the tool printed is a number above 0.
      if (SYSTEM === 'Windows' && r.states.sshStart !== undefined && r.states.sshStart !== 'not-read') expect(evidenceOf('the processes named sshd'), 'an sshd process').toMatch(/^[1-9]\d*\s*$/)
      // The AC index of the sleep timer (the fourth of the five values) and of the hibernate timer are both 0.
      if (SYSTEM === 'Windows' && r.states.sleep === 'fine') {
        expect(fiveValues('powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE'), 'sleep timer, five values').toHaveLength(5)
        expect(fiveValues('powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE')[3], 'sleep timer, AC index').toBe('0x00000000')
        expect(fiveValues('powercfg /query SCHEME_CURRENT SUB_SLEEP HIBERNATEIDLE')[3], 'hibernate timer, AC index').toBe('0x00000000')
      }
      // Linux: fine needs logind's own word AND (both sleep targets masked, or the types of the sessions with no desktop among them).
      if (SYSTEM === 'Linux' && r.states.sleep === 'fine') {
        expect(text).toMatch(/IdleAction=(ignore|lock|suspend|hibernate|hybrid-sleep|suspend-then-hibernate|sleep)\b/)
        const masked = /^masked\nmasked$/m.test(evidenceOf('the state of the two sleep targets'))
        const desktop = /^Type=(x11|wayland|mir)$/m.test(evidenceOf('the type of each session'))
        expect(masked || !desktop, 'both sleep targets masked, or no desktop session').toBe(true)
        // A list of more than sixteen sessions is not read whole (review of stage 7 recheck, MINOR 3), and a container's logind says nothing of its host (MINOR 2).
        const listed = evidenceOf('loginctl list-sessions --no-legend').split('\n').filter((l) => /^\s*\S+\s+\d+\s/.test(l)).length
        expect(masked || listed <= 16, `fine with ${listed} sessions listed, and the sleep targets not masked`).toBe(true)
        expect(evidenceOf('whether the machine is a container'), 'a container').not.toMatch(/exit 0\s*$/m)
      }
      // A container reads not read, never fine or missing.
      if (SYSTEM === 'Linux' && /exit 0\s*$/m.test(evidenceOf('whether the machine is a container'))) expect(r.states.sleep, 'a container').toBe('not-read')
    }
  })

  it('writes the readings', () => {
    const out = process.env.FACTS_SETUP_FILE
    if (!out) throw new Error('FACTS_SETUP_FILE is not set (this file runs through remote-host-facts.mjs setup only)')
    writeFileSync(out, JSON.stringify({ readings, evidence, times }, null, 2))
  })
})
