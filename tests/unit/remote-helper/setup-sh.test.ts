// HOST QUARANTINE: starts real processes (/bin/sh running the setup script, with stand-in launchctl, pmset, loginctl, systemctl, systemd-detect-virt and uname first on PATH, one of them held open for a minute). [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): the POSIX `setup` script on a real
 * /bin/sh, as the Check runs it (`/bin/sh -c '<text>' aicc <N> <D> <I>`), with
 * stand-ins for the five programs it asks. The stand-ins print the texts the
 * real ones printed when measured, so what is proven here is the script's own
 * work (which program it runs, with which words, what it prints of the answer,
 * how it ends a read that hangs) and that the app's reader takes what it prints;
 * what the real programs print on real machines is the live job's (F25).
 *
 * Each run has only PATH (stand-ins first, then /usr/bin and /bin), HOME (the
 * runner's own, which the script's first checks accept) and the case's words.
 * Skipped where there is no /bin/sh (Windows).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { readScriptResult } from '../../../src/main/remote-helper/ssh-exec'
import { setupFromAnswer } from '../../../src/main/remote-helper/setup-reads'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const HAS_TIMEOUT = POSIX && spawnSync('/bin/sh', ['-c', 'command -v timeout'], { encoding: 'utf8' }).status === 0

/**
 * `pmset -g custom` as a Mac prints it: one block for each power source, the sleep line of each (the live job printed
 * "AC Power:" and ` sleep                0` for a Mac with no battery). The other lines that hold the word sleep are there too.
 */
const POWER_BLOCK = (title: string, sleep: string): string[] => [
  `${title}:`,
  ' Sleep On Power Button 1',
  ' disksleep            10',
  ` sleep                ${sleep}`,
  ' displaysleep         2',
  ' lowpowermode         0',
]
/** A desktop Mac: the AC block alone. */
const desktop = (ac: string): string => POWER_BLOCK('AC Power', ac).join('\n')
/** A laptop: the battery's block, then the adapter's. */
const laptop = (battery: string, ac: string): string => [...POWER_BLOCK('Battery Power', battery), ...POWER_BLOCK('AC Power', ac)].join('\n')
const PMSET_SLEEPS = desktop('1')
const PMSET_NEVER = desktop('0')

/**
 * The script's reads, without the home checks every script makes first (scripts.ts CHECKS): those refuse a home under /tmp, which
 * any folder this file could make is, and run for real in the live job (F25). The text is the script's own from the `hx` function
 * on, after the first definitions CHECKS makes (the three values, `set -f`, `nt`, the user's id and `r`), which the text must start with.
 */
const CHECKS_HEAD = 'N=$1; D=$2; I=$3; set -f; nt="! "; nt="${nt% }"; u=$(id -u); r() { echo "AICC-RESULT $N $*"; }; '
function readsText(): string {
  const text = scriptText('setup')
  const at = text.indexOf('hx() {')
  if (!text.startsWith(CHECKS_HEAD) || at < 0) throw new Error('the setup script no longer starts as this file reads it')
  return CHECKS_HEAD + text.slice(at)
}

describe.skipIf(!POSIX)('the setup script on a real sh', () => {
  let root = ''
  let bin = ''
  let log = ''
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-setup-sh-'))
    bin = path.join(root, 'bin')
    log = path.join(root, 'asked')
    fs.mkdirSync(bin)
    const stub = (name: string, body: string[]) => fs.writeFileSync(path.join(bin, name), ['#!/bin/sh', `echo "${name} $*" >> "$STUB_LOG"`, ...body, ''].join('\n'), { mode: 0o755 })
    // uname: the case's system. launchctl: the case's exit and words, or held open. pmset: the case's text. loginctl: logind's two idle
    // properties, the sessions' list and their types, each the case's text. systemctl: the two sleep targets' state, which a masked unit
    // prints with an exit of 1 (is-enabled's own answer for a unit that is not enabled).
    fs.writeFileSync(path.join(bin, 'uname'), '#!/bin/sh\n[ "$1" = -s ] && { echo "$STUB_OS"; exit 0; }\nexec /usr/bin/uname "$@"\n', { mode: 0o755 })
    stub('launchctl', ['[ -z "$STUB_HANG" ] || exec sleep 60', 'printf "%s\\n" "$STUB_LAUNCHCTL_TEXT"', 'exit "${STUB_LAUNCHCTL_EXIT:-0}"'])
    stub('pmset', ['[ "$*" = "-g custom" ] || exit 2', '[ -z "$STUB_HANG" ] || exec sleep 60', 'echo "Warning: Idle sleep timer is not set (stand-in)" >&2', 'printf "%s\\n" "$STUB_PMSET_TEXT"', 'exit "${STUB_PMSET_EXIT:-0}"'])
    stub('loginctl', [
      '[ -z "$STUB_HANG" ] || exec sleep 60',
      'case "$*" in',
      '  "show-session -p IdleAction -p IdleActionUSec") printf "%s\\n" "$STUB_IDLE"; exit "${STUB_IDLE_EXIT:-0}";;',
      '  "list-sessions --no-legend") printf "%s\\n" "$STUB_LIST"; exit "${STUB_LIST_EXIT:-0}";;',
      '  "show-session "*" -p Type") printf "%s\\n" "$STUB_TYPES"; exit "${STUB_TYPES_EXIT:-0}";;',
      'esac',
      'exit 2',
    ])
    // systemd-detect-virt: only `--container --quiet` is answered, with the case's exit (no container: 1, the real answer for none).
    stub('systemd-detect-virt', ['[ "$*" = "--container --quiet" ] || exit 2', '[ -z "$STUB_HANG" ] || exec sleep 60', 'case " $STUB_HANG_ONLY " in (*" systemd-detect-virt "*) exec sleep 60;; esac', 'exit "${STUB_VIRT_EXIT:-1}"'])
    stub('systemctl', ['[ "$*" = "is-enabled sleep.target suspend.target" ] || exit 2', '[ -z "$STUB_HANG" ] || exec sleep 60', 'case " $STUB_HANG_ONLY " in (*" systemctl "*) exec sleep 60;; esac', 'printf "%s\\n" "$STUB_MASKED"', 'exit "${STUB_MASKED_EXIT:-0}"'])
  })
  afterAll(() => { if (root.startsWith(path.join(os.tmpdir(), 'aicc-setup-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  function run(env: Record<string, string>, timeoutMs = 20_000, whole = false) {
    fs.rmSync(log, { force: true })
    const t0 = Date.now()
    const r = spawnSync('/bin/sh', ['-c', whole ? scriptText('setup') : readsText(), 'aicc', N, D, I], {
      encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: os.homedir(), STUB_LOG: log, ...env },
    })
    const asked = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
    return { stdout: r.stdout, stderr: r.stderr, code: r.status, ms: Date.now() - t0, asked, res: readScriptResult(r.stdout, N) }
  }
  const MAC = { STUB_OS: 'Darwin', STUB_LAUNCHCTL_TEXT: 'gui/501 = {', STUB_LAUNCHCTL_EXIT: '0', STUB_PMSET_TEXT: PMSET_NEVER }

  it('a Mac with its desktop signed in and sleep 0: asks launchctl for gui/<its uid> and pmset -g custom, and the app reads fine and fine', () => {
    const r = run(MAC)
    expect(r.code).toBe(0)
    expect(r.res?.ok, `${r.stdout}|${r.stderr}`).toBe(true)
    expect(r.asked).toEqual([`launchctl print gui/${process.getuid?.()}`, 'pmset -g custom'])
    expect(setupFromAnswer('Darwin', r.res!.values)).toEqual({ desktop: 'fine', sleep: 'fine' })
  })

  it('a Mac with no desktop (launchctl exits 125 with its words) and a sleep of 1 minute: missing and missing', () => {
    const r = run({ ...MAC, STUB_LAUNCHCTL_EXIT: '125', STUB_LAUNCHCTL_TEXT: 'Could not print domain: 125: Domain does not support specified action', STUB_PMSET_TEXT: PMSET_SLEEPS })
    expect(setupFromAnswer('Darwin', r.res!.values)).toEqual({ desktop: 'missing', sleep: 'missing', sleepSeconds: 60 })
  })

  it('the sleep line is the `sleep` line only: not displaysleep, not disksleep, not Sleep On Power Button', () => {
    const r = run({ ...MAC, STUB_PMSET_TEXT: PMSET_SLEEPS.replace(' sleep                1', ' hibernatemode        3') })
    expect(setupFromAnswer('Darwin', r.res!.values).sleep).toBe('not-read')
  })

  // Review of stage 7, finding 1: the sleep is the AC block's, not the power source in use now.
  it('a laptop: the adapter\'s sleep is read, not the battery\'s (battery 1 minute and adapter never: fine; the other way round: missing)', () => {
    expect(setupFromAnswer('Darwin', run({ ...MAC, STUB_PMSET_TEXT: laptop('1', '0') }).res!.values).sleep).toBe('fine')
    expect(setupFromAnswer('Darwin', run({ ...MAC, STUB_PMSET_TEXT: laptop('0', '10') }).res!.values)).toMatchObject({ sleep: 'missing', sleepSeconds: 600 })
  })

  it('a Mac whose output has no AC Power block (a battery block alone, or none): not read, never fine or missing', () => {
    expect(setupFromAnswer('Darwin', run({ ...MAC, STUB_PMSET_TEXT: POWER_BLOCK('Battery Power', '0').join('\n') }).res!.values).sleep).toBe('not-read')
    expect(setupFromAnswer('Darwin', run({ ...MAC, STUB_PMSET_TEXT: ' sleep                0' }).res!.values).sleep).toBe('not-read')
  })

  it('the AC block\'s own sleep line only: a sleep line of the block after it is not taken when the AC block has none', () => {
    const text = ['AC Power:', ' displaysleep         10', 'Battery Power:', ' sleep                1'].join('\n')
    expect(setupFromAnswer('Darwin', run({ ...MAC, STUB_PMSET_TEXT: text }).res!.values).sleep).toBe('not-read')
  })

  it('launchctl or pmset that fail with any other exit: not read, never missing', () => {
    const r = run({ ...MAC, STUB_LAUNCHCTL_EXIT: '127', STUB_PMSET_EXIT: '1', STUB_PMSET_TEXT: PMSET_SLEEPS })
    expect(r.res?.ok, `${r.stdout}|${r.stderr}`).toBe(true)
    expect(setupFromAnswer('Darwin', r.res!.values)).toEqual({ desktop: 'not-read', sleep: 'not-read' })
  })

  /** A Linux server: logind ignores idleness, the sleep targets are open (is-enabled prints static and exits 0), one tty session. */
  const SERVER = {
    STUB_OS: 'Linux', STUB_IDLE: 'IdleAction=ignore\nIdleActionUSec=30min', STUB_MASKED: 'static\nstatic', STUB_MASKED_EXIT: '0',
    STUB_LIST: '      3 1000 runner     seat0 tty1', STUB_TYPES: 'Type=tty',
  }
  const LINUX_ASKED = ['loginctl show-session -p IdleAction -p IdleActionUSec', 'systemctl is-enabled sleep.target suspend.target', 'systemd-detect-virt --container --quiet', 'loginctl list-sessions --no-legend', 'loginctl show-session 3 -p Type']

  it('a Linux server: asks logind\'s two idle properties, the two sleep targets and the sessions, nothing of launchctl or pmset, and the app reads fine', () => {
    const a = run(SERVER)
    expect(a.asked).toEqual(LINUX_ASKED)
    expect(setupFromAnswer('Linux', a.res!.values)).toEqual({ sleep: 'fine' })
  })

  // Review of stage 7, finding 2.
  it('a Linux desktop (a wayland session) with IdleAction ignore: not read; with the sleep targets masked (is-enabled prints masked, exit 1): fine', () => {
    const desk = { ...SERVER, STUB_LIST: '      3 1000 runner     seat0 tty1\n     c1  120 gdm        seat0 tty1', STUB_TYPES: 'Type=tty\n\nType=wayland' }
    expect(setupFromAnswer('Linux', run(desk).res!.values)).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Linux', run({ ...desk, STUB_MASKED: 'masked\nmasked', STUB_MASKED_EXIT: '1' }).res!.values)).toEqual({ sleep: 'fine' })
  })

  it('a machine set to suspend: missing with the sleep targets open, fine with both masked', () => {
    const susp = { ...SERVER, STUB_IDLE: 'IdleAction=suspend\nIdleActionUSec=30min' }
    expect(setupFromAnswer('Linux', run(susp).res!.values)).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
    expect(setupFromAnswer('Linux', run({ ...susp, STUB_MASKED: 'masked\nmasked', STUB_MASKED_EXIT: '1' }).res!.values)).toEqual({ sleep: 'fine' })
  })

  // Review of stage 7 recheck, NIT 6: no systemctl (exit 127) is not a systemctl that gave no answer.
  const SUSPEND = { ...SERVER, STUB_IDLE: 'IdleAction=suspend\nIdleActionUSec=30min' }

  it('a machine with no systemctl (it exits 127, and prints nothing) set to suspend: missing, as before', () => {
    const r = run({ ...SUSPEND, STUB_MASKED: '', STUB_MASKED_EXIT: '127' })
    expect(r.res?.values.get('setup-maskexit')).toBe('127')
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
  })

  it('a systemctl that gave no answer (nothing printed, or one word, with its exit) set to suspend: not read, never missing', () => {
    for (const env of [{ STUB_MASKED: '', STUB_MASKED_EXIT: '1' }, { STUB_MASKED: '', STUB_MASKED_EXIT: '0' }, { STUB_MASKED: 'static', STUB_MASKED_EXIT: '0' }, { STUB_MASKED: 'Failed to connect to bus', STUB_MASKED_EXIT: '1' }]) {
      const r = run({ ...SUSPEND, ...env })
      expect(setupFromAnswer('Linux', r.res!.values), JSON.stringify(env)).toEqual({ sleep: 'not-read' })
    }
  })

  it('the script prints the systemctl\'s exit as digits beside its words, and the two targets masked (exit 1) are still fine', () => {
    const r = run({ ...SUSPEND, STUB_MASKED: 'masked\nmasked', STUB_MASKED_EXIT: '1' })
    expect(r.res?.values.get('setup-maskexit')).toBe('1')
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'fine' })
  })

  it.skipIf(!HAS_TIMEOUT)('a systemctl that never answers (ended at timeout 3) set to suspend: not read, never missing, and the other reads are not held up', () => {
    const r = run({ ...SUSPEND, STUB_HANG_ONLY: 'systemctl' }, 40_000)
    expect(r.ms).toBeLessThan(15_000)
    expect(r.res?.values.get('setup-maskexit')).toBe('124')
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'not-read' })
  })

  // Review of stage 7 recheck, MINOR 2: a container (a WSL distribution among them, where its systemd is its own) does not govern the sleep
  // of the machine it runs on: one read, the exit status of `systemd-detect-virt --container --quiet`, printed as digits.
  it('a Linux machine inside a container (the detect read exits 0): the script prints that exit, and the sleep is not read, whatever logind says', () => {
    for (const idle of ['IdleAction=ignore\nIdleActionUSec=30min', 'IdleAction=suspend\nIdleActionUSec=30min', 'IdleAction=poweroff\nIdleActionUSec=30min']) {
      const r = run({ ...SERVER, STUB_IDLE: idle, STUB_VIRT_EXIT: '0' })
      expect(r.res?.values.get('setup-container'), idle).toBe('0')
      expect(setupFromAnswer('Linux', r.res!.values), idle).toEqual({ sleep: 'not-read' })
    }
  })

  it('no container (exit 1), no systemd-detect-virt (exit 127) or one that never answers (124): read as before, the readings not changed', () => {
    for (const exit of ['1', '127', '124']) {
      const r = run({ ...SERVER, STUB_VIRT_EXIT: exit })
      expect(r.res?.values.get('setup-container'), exit).toBe(exit)
      expect(setupFromAnswer('Linux', r.res!.values), exit).toEqual({ sleep: 'fine' })
      expect(setupFromAnswer('Linux', run({ ...SERVER, STUB_IDLE: 'IdleAction=suspend\nIdleActionUSec=30min', STUB_VIRT_EXIT: exit }).res!.values), exit).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
    }
  })

  it('the detect read is made on a Linux machine only: a Mac asks nothing of it', () => {
    expect(run(MAC).asked.join('\n')).not.toContain('systemd-detect-virt')
  })

  it.skipIf(!HAS_TIMEOUT)('a detect read that never ends is ended at timeout 3, prints 124, and changes nothing of the other readings', () => {
    const r = run({ ...SERVER, STUB_HANG_ONLY: 'systemd-detect-virt' }, 40_000)
    expect(r.ms).toBeLessThan(15_000)
    expect(r.res?.values.get('setup-container')).toBe('124')
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'fine' })
  })

  // Review of stage 7 recheck, MINOR 3: a list the script cannot ask about whole gives no `ok`, so the sessions are not known: with a list of
  // more than sixteen, or an id the filter would drop, "no desktop session" would be a claim from a part of the list.
  const sessionsList = (n: number): string => Array.from({ length: n }, (_, i) => `     ${i + 1} 1000 u seat0 tty1`).join('\n')
  const typesList = (n: number): string => Array.from({ length: n }, () => 'Type=tty').join('\n\n')
  const askedTypes = (r: { asked: string[] }): string => r.asked.find((l) => l.startsWith('loginctl show-session ') && l.endsWith(' -p Type')) ?? ''

  it('exactly sixteen sessions are all asked about, and read: no desktop among them is fine', () => {
    const r = run({ ...SERVER, STUB_LIST: sessionsList(16), STUB_TYPES: typesList(16) })
    expect(askedTypes(r)).toBe(`loginctl show-session ${Array.from({ length: 16 }, (_, i) => i + 1).join(' ')} -p Type`)
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'fine' })
  })

  it('seventeen sessions, a wayland one the seventeenth: no `ok`, no type is asked of any, and the sleep is not read (never fine from a part of the list)', () => {
    const r = run({ ...SERVER, STUB_LIST: sessionsList(17), STUB_TYPES: `${typesList(16)}\n\nType=wayland` })
    expect(askedTypes(r), 'no type is asked when the list is more than the script asks about').toBe('')
    expect(r.res?.values.get('setup-sessions')).toBe('')
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'not-read' })
  })

  it('twenty-two sessions (a machine that has had many tabs): not read, with the other readings unaffected (a suspend with its targets masked is still fine)', () => {
    const many = { ...SERVER, STUB_LIST: sessionsList(22), STUB_TYPES: typesList(22) }
    expect(setupFromAnswer('Linux', run(many).res!.values)).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Linux', run({ ...many, STUB_IDLE: 'IdleAction=suspend\nIdleActionUSec=30min', STUB_MASKED: 'masked\nmasked', STUB_MASKED_EXIT: '1' }).res!.values)).toEqual({ sleep: 'fine' })
  })

  // A list line is the host's text: a user name of a directory service is `DOMAIN\user`, and an echo that reads backslash escapes (dash's, and
  // macOS's sh) would end the list at `\c`, or break a line at `\n`, before the script has read it. The whole list is asked about, as printed.
  it('a user column that holds a backslash (CORP\\carol, CORP\\nick) does not end or split the list: every id on it is asked about', () => {
    const list = ['  3 1000 CORP\\carol seat0 tty1', '  4 1001 CORP\\nick seat0 tty1', '  5 1002 plain seat0 tty1', '  6 1003 CORP\\tom seat0 tty1'].join('\n')
    const r = run({ ...SERVER, STUB_LIST: list, STUB_TYPES: 'Type=tty\n\nType=tty\n\nType=wayland\n\nType=tty' })
    expect(askedTypes(r)).toBe('loginctl show-session 3 4 5 6 -p Type')
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'not-read' })
  })

  it('a session id that is not letters and digits is not handed to loginctl, and the sessions are then not known: not read', () => {
    for (const bad of ['3;touch-x', '`id`', '$(id)', '-p', 'a/b', '\u00e9']) {
      const r = run({ ...SERVER, STUB_LIST: `  ${bad} 1000 u seat0 tty1\n${sessionsList(2)}` })
      expect(askedTypes(r), bad).toBe('')
      expect(r.asked.join('\n'), bad).not.toMatch(/touch|`|;|\$\(/)
      expect(setupFromAnswer('Linux', r.res!.values), bad).toEqual({ sleep: 'not-read' })
    }
  })

  it('no logind answer (an empty reply, an exit of 1 that still printed a word, a list or a type read that fails): not read, never fine or missing', () => {
    expect(setupFromAnswer('Linux', run({ ...SERVER, STUB_IDLE: '' }).res!.values)).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Linux', run({ ...SERVER, STUB_IDLE: 'IdleAction=suspend\nIdleActionUSec=30min', STUB_IDLE_EXIT: '1' }).res!.values)).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Linux', run({ ...SERVER, STUB_LIST_EXIT: '1' }).res!.values)).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Linux', run({ ...SERVER, STUB_TYPES_EXIT: '1' }).res!.values)).toEqual({ sleep: 'not-read' })
  })

  it('a machine with no session at all (the list is empty and exits 0): no desktop session, fine', () => {
    const r = run({ ...SERVER, STUB_LIST: '' })
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'fine' })
    expect(r.asked, 'no session, so no type is asked').toEqual(LINUX_ASKED.slice(0, 4))
  })

  // This case proves the whole text is a script that parses and ends, with its first checks in front. What a runner's own home does with
  // those checks, and what the real programs print, is the live job's (F25), which runs this script as the Check runs it: there it must
  // end ok. Here the end is ok, or a refusal of the home's own checks (a runner's home may not be private), and nothing else.
  it('the whole script, with this runner\'s own home: it ends ok, or with the refusal of one of its home checks', () => {
    const r = run(MAC, 20_000, true)
    expect(r.res, `no end line; exit ${r.code}; stdout ${r.stdout}; stderr ${r.stderr}`).not.toBeNull()
    expect(r.stdout, `end: ${r.stdout}`).toMatch(/AICC-RESULT [0-9a-f]{32} end (ok|refused home-[a-z-]+)\b/)
  })

  it('another system (FreeBSD): nothing is asked, and the script still ends ok', () => {
    const r = run({ STUB_OS: 'FreeBSD' })
    expect(r.asked).toEqual([])
    expect(r.res?.ok, `${r.stdout}|${r.stderr}`).toBe(true)
  })

  it('nothing the programs print reaches the output as text: every host value is hex or the exit number', () => {
    const r = run({ ...MAC, STUB_LAUNCHCTL_TEXT: 'SECRET-LAUNCHCTL-WORDS', STUB_PMSET_TEXT: ` sleep 1 (SECRET-PMSET-WORDS /Users/someone)` })
    expect(r.stdout).not.toMatch(/SECRET|someone|gui\//)
    for (const line of r.stdout.split('\n').filter((l) => /^AICC-RESULT \S+ setup-/.test(l))) expect(line, line).toMatch(/^AICC-RESULT [0-9a-f]{32} setup-(desktop \d{1,3}|pmset [0-9a-f]*|idle [0-9a-f]*|masked [0-9a-f]*|maskexit \d{1,3}|container \d{1,3}|sessions [0-9a-f]*)$/)
    expect(r.stderr).toBe('')
  })

  it.skipIf(!HAS_TIMEOUT)('a read that never ends is ended at the script\'s own bound (timeout 3), and is not read, never missing', () => {
    const r = run({ ...MAC, STUB_HANG: '1' }, 40_000)
    expect(r.ms).toBeLessThan(15_000)
    expect(r.res?.ok, `${r.stdout}|${r.stderr}`).toBe(true)
    expect(setupFromAnswer('Darwin', r.res!.values)).toEqual({ desktop: 'not-read', sleep: 'not-read' })
  })

  it.skipIf(!HAS_TIMEOUT)('on a Linux machine whose every read hangs, the four of them end inside the exec\'s limit, with the exec\'s own end line', () => {
    const r = run({ ...SERVER, STUB_HANG: '1' }, 40_000)
    expect(r.ms).toBeLessThan(15_000)
    expect(r.res?.ok, `${r.stdout}|${r.stderr}`).toBe(true)
    expect(setupFromAnswer('Linux', r.res!.values)).toEqual({ sleep: 'not-read' })
  })
})
