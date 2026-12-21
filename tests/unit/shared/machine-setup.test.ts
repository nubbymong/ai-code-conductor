/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): the Check reads what the machine needs.
 *
 * Five readings, each kept in the machine's record as fine, missing or not read
 * (src/shared/machine-setup.ts), and shown nowhere yet (stages 8 and 9):
 *   - a Mac's desktop sign-in      (exit status of `launchctl print gui/<uid>`)
 *   - a Mac's sleep                (the `sleep` line of `pmset -g`)
 *   - a Windows PC's ssh start     (the sshd service's start type in the registry)
 *   - a Windows PC's sleep         (`powercfg /query` of the sleep timeout)
 *   - a Linux machine's idle action (logind's IdleAction)
 * A Linux laptop's lid setting is NOT a reading.
 *
 * Each answer is parsed here from the text the machine itself printed when it
 * was measured (a Mac, a Windows 2025 runner and an Ubuntu runner), or, where
 * no measured text of the whole answer exists, from the format the tool's own
 * documentation gives; the test names which. A read that fails or runs out of
 * time is NOT READ, never MISSING: the junk list below goes through every parser.
 */
import { describe, it, expect } from 'vitest'
import {
  SETUP_READINGS,
  SETUP_STATES,
  desktopOf,
  desktopSessionsOf,
  idleActionOf,
  idleReadOf,
  linuxSleepOf,
  linuxSleepSecondsOf,
  macSleepOf,
  macSleepSecondsOf,
  readSetup,
  setupLogText,
  setupReadingsOf,
  setupStateOf,
  SLEEP_SECONDS_MAX,
  sleepTargetsMaskedOf,
  sleepTargetsOf,
  sshStartOf,
  systemdSecondsOf,
  windowsSleepOf,
  windowsSleepSecondsOf,
} from '../../../src/shared/machine-setup'

/** What a failed, cut-short or garbled read gives: none of these may read as missing. */
const JUNK: Array<string | undefined> = [undefined, '', ' ', '\n', 'error', 'timeout', 'null', 'undefined', 'maybe', '-1', '1.5', '1e3', '0x', '??', 'Could not print domain', 'ignore; rm -rf /', '\u0000', 'a'.repeat(5000)]

describe('the states and the readings are closed lists', () => {
  it('three states, in the order fine, missing, not-read', () => {
    expect([...SETUP_STATES]).toEqual(['fine', 'missing', 'not-read'])
  })

  it('three readings in the record: desktop, sleep and sshStart', () => {
    expect([...SETUP_READINGS]).toEqual(['desktop', 'sleep', 'sshStart'])
  })

  it('a Mac has desktop and sleep; Windows has sshStart and sleep; Linux has sleep alone; nothing else has any', () => {
    expect([...setupReadingsOf('Darwin')]).toEqual(['desktop', 'sleep'])
    expect([...setupReadingsOf('Windows')]).toEqual(['sshStart', 'sleep'])
    expect([...setupReadingsOf('Linux')]).toEqual(['sleep'])
    for (const other of [undefined, '', 'FreeBSD', 'darwin', 'windows', 'Linux ']) expect([...setupReadingsOf(other)], String(other)).toEqual([])
  })
})

describe('a Mac\'s desktop sign-in: the exit status of `launchctl print gui/<uid>`', () => {
  // Measured on a Mac with its desktop signed in: exit 0, first line `gui/501 = {`.
  // Measured on a Mac with no desktop sign-in: exit 125, `Could not print domain: 125: Domain does not support specified action`.
  it('exit 0 (the desktop domain prints): fine', () => {
    expect(desktopOf('0')).toBe('fine')
  })

  it('exit 125 (the domain does not support the action: no desktop is signed in): missing', () => {
    expect(desktopOf('125')).toBe('missing')
  })

  it('any other exit is not read: launchctl not found (127), cut short (124, 137, 143), refused (1), or no number at all', () => {
    for (const code of ['1', '2', '64', '113', '124', '126', '127', '137', '143', '255', '00', '0125', '+0', '125 ', ' 0', '0\n', '12', '1250']) expect(desktopOf(code), code).toBe('not-read')
  })
})

describe('a Mac\'s sleep: the `sleep` line of `pmset -g`', () => {
  // Measured (`pmset -g custom`, a Mac set never to sleep on a power cable): ` sleep                0`.
  // Documented format of `pmset -g` for a Mac that does sleep: ` sleep                1 (sleep prevented by powerd, sharingd)`.
  it('sleep 0 (never): fine', () => {
    expect(macSleepOf(' sleep                0')).toBe('fine')
    expect(macSleepOf('sleep 0')).toBe('fine')
  })

  it('sleep 0 followed by a note: fine, the number is what counts', () => {
    expect(macSleepOf(' sleep                0 (sleep prevented by powerd)')).toBe('fine')
  })

  it('a number of minutes above 0: missing', () => {
    expect(macSleepOf(' sleep                1 (sleep prevented by powerd, sharingd)')).toBe('missing')
    expect(macSleepOf(' sleep                10')).toBe('missing')
    expect(macSleepOf('\tsleep\t180')).toBe('missing')
  })

  it('a line that is not the sleep line, or has no number, is not read', () => {
    for (const line of [' displaysleep         0', ' disksleep            10', ' Sleep On Power Button 1', ' sleep', ' sleep                abc', ' sleep                -1', ' sleep                0x10', ' sleep                1234567', ' sleepy 1']) expect(macSleepOf(line), line).toBe('not-read')
  })
})

describe('a Windows PC\'s ssh start: the sshd service\'s Start value, when the service is running', () => {
  // Measured on a Windows 2025 runner, for a standard and an administrator account: Start = 3 (Manual), and the service Running.
  it('2 (Automatic, also Automatic Delayed): fine', () => {
    expect(sshStartOf('2', '1')).toBe('fine')
  })

  it('3 (Manual: the PC does not start it) and 4 (Disabled): missing', () => {
    expect(sshStartOf('3', '1')).toBe('missing')
    expect(sshStartOf('4', '1')).toBe('missing')
  })

  it('no value, a boot or system start (0, 1: a driver\'s), or anything else: not read', () => {
    for (const v of ['0', '1', '5', '9', '02', '2 ', ' 3', '3\n', '33', 'Automatic', 'Manual']) expect(sshStartOf(v, '1'), v).toBe('not-read')
  })

  // Review of stage 7, NIT: the service is read whichever ssh server answered. With no sshd process there (a count of 0, or no count), the
  // connection may be another server's, and a start that says manual or disabled says nothing about it.
  it('with no sshd process running, or none read, the start is not read, whatever it says', () => {
    for (const running of [undefined, '', '0', '-1', '01', 'x', '1.5', ' 1', '1 ', '1000']) for (const start of ['2', '3', '4']) expect(sshStartOf(start, running), `${start} / ${running}`).toBe('not-read')
  })

  it('one or more sshd processes (a count of one to three digits, no zero first) read the start', () => {
    for (const running of ['1', '2', '9', '10', '999']) expect(sshStartOf('3', running), running).toBe('missing')
  })
})

describe('a Windows PC\'s sleep: the sleep timeout\'s answer from `powercfg /query`', () => {
  // Measured on a Windows 2025 runner (the five values at the ends of powercfg's lines for SUB_SLEEP STANDBYIDLE):
  // minimum, maximum, increment, the AC index and the DC index. The words of the labels are the PC's language; the
  // values after the colon are not, so the script keeps those five and nothing else.
  const NEVER = '0x00000000 0xffffffff 0x00000001 0x00000000 0x00000000'
  it('the AC index 0 (never sleeps on the cable) with the hibernate timer off too: fine, whatever the battery\'s', () => {
    expect(windowsSleepOf(NEVER, NEVER)).toBe('fine')
    expect(windowsSleepOf('0x00000000 0xffffffff 0x00000001 0x00000000 0x00000384', NEVER)).toBe('fine')
    expect(windowsSleepOf(NEVER, '0x00000000 0xffffffff 0x00000001 0x00000000 0x00004650')).toBe('fine')
  })

  it('the AC index above 0 (seconds): missing, whatever the hibernate timer says or does not', () => {
    expect(windowsSleepOf('0x00000000 0xffffffff 0x00000001 0x00000708 0x00000384', NEVER)).toBe('missing')
    expect(windowsSleepOf('0x00000000 0xFFFFFFFF 0x00000001 0x0000000A 0x00000000', undefined)).toBe('missing')
    expect(windowsSleepOf('0x00000000 0xFFFFFFFF 0x00000001 0x0000000A 0x00000000', 'junk')).toBe('missing')
  })

  // Review of stage 7, NIT: the place the row names is "Screen, sleep, & hibernate timeouts". A PC set never to sleep that hibernates after N
  // minutes on its cable is not fine. Whether hibernation is on is not read, so such a PC is not read (it may be inert), and never missing.
  it('never sleeps but hibernates after a time on its cable: not read; and with no hibernate answer at all: not read', () => {
    expect(windowsSleepOf(NEVER, '0x00000000 0xffffffff 0x00000001 0x00000708 0x00000000')).toBe('not-read')
    expect(windowsSleepOf(NEVER, undefined)).toBe('not-read')
    expect(windowsSleepOf(NEVER)).toBe('not-read')
    for (const bad of ['', 'junk', '0x00000000', NEVER.replace(/ /g, ',')]) expect(windowsSleepOf(NEVER, bad), JSON.stringify(bad)).toBe('not-read')
  })

  it('not exactly five values of eight hex digits: not read', () => {
    const bad = ['', '0x00000000', '0x00000000 0xffffffff 0x00000001 0x00000000', `${NEVER} 0x00000000`, '0 0 0 0 0', '0x0 0xffffffff 0x1 0x0 0x0', '0x0000000g 0xffffffff 0x00000001 0x00000000 0x00000000', NEVER.replace(/ /g, ','), ` ${NEVER}`, `${NEVER} `, `${NEVER}\n`]
    for (const text of bad) expect(windowsSleepOf(text, NEVER), JSON.stringify(text)).toBe('not-read')
  })
})

describe('a Linux machine\'s idle action: logind\'s IdleAction', () => {
  // Measured on an Ubuntu runner: `loginctl show-session -p IdleAction --value` printed `ignore` (and IdleActionUSec 30min).
  it('ignore, and lock (which only locks the screen): fine', () => {
    expect(idleActionOf('ignore')).toBe('fine')
    expect(idleActionOf('lock')).toBe('fine')
  })

  it('an idle action that suspends, hibernates or ends the machine: missing', () => {
    for (const w of ['suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'poweroff', 'halt', 'reboot', 'kexec']) expect(idleActionOf(w), w).toBe('missing')
  })

  it('the word with its line end or spaces round it is read, as the host prints it', () => {
    expect(idleActionOf('ignore\n')).toBe('fine')
    expect(idleActionOf(' suspend ')).toBe('missing')
  })

  it('any other word is not read: a new logind\'s, a different case, or a word with more in it', () => {
    for (const w of ['Ignore', 'SUSPEND', 'suspend now', 'ignore suspend', 'ignored', 'none', 'yes']) expect(idleActionOf(w), w).toBe('not-read')
  })

  // Review of stage 7, NIT: `sleep` is a documented IdleAction value (logind.conf, with SleepOperation=, systemd 256 and later; the
  // Ubuntu 26.04 runner is that new). A machine set to it does sleep.
  it('the word `sleep` (systemd 256 and later) sleeps the machine: missing', () => {
    expect(idleActionOf('sleep')).toBe('missing')
  })
})

// Review of stage 7, finding 2: logind's IdleAction is only logind. A machine set to IdleAction=suspend whose sleep targets are masked cannot
// sleep, and a desktop's own automatic suspend (GNOME's setting, which no reading sees) still sleeps a machine whose logind says ignore. The
// reading is fine only with proof: the sleep targets masked, or no desktop session on the machine to do it.
describe('a Linux machine\'s sleep: logind\'s idle action, the sleep targets, and whether a desktop session is there', () => {
  const IGN = 'IdleAction=ignore\nIdleActionUSec=30min\n'
  const SUSP = 'IdleAction=suspend\nIdleActionUSec=30min\n'
  const MASKED = 'masked\nmasked\n'
  const OPEN = 'static\nstatic\n'
  const NONE = 'ok\n'
  const TTY = 'ok\nType=tty\n'
  const DESK = 'ok\nType=tty\nType=wayland\n'

  it('the two properties of the manager are read in either order, with or without a line end, and nothing else is', () => {
    expect(idleReadOf(IGN)).toEqual({ action: 'ignore', after: '30min' })
    expect(idleReadOf('IdleActionUSec=1h 30min\nIdleAction=suspend')).toEqual({ action: 'suspend', after: '1h 30min' })
    expect(idleReadOf('IdleAction=lock\r\nIdleActionUSec=infinity\r\n')).toEqual({ action: 'lock', after: 'infinity' })
    for (const bad of [undefined, '', 'ignore', 'ignore\n', 'IdleAction=\n', 'IdleActionUSec=30min\n', 'IdleAction=ignore\nIdleAction=suspend\n', 'IdleAction=ignore\nIdleActionUSec=30min\nHandleLidSwitch=suspend\n', 'idleaction=ignore\n', ' IdleAction=ignore\n']) expect(idleReadOf(bad), JSON.stringify(bad)).toBeNull()
  })

  it('the sleep targets are masked only when both are, as the word masked (a runtime mask, an enabled or a static unit is not)', () => {
    expect(sleepTargetsMaskedOf(MASKED)).toBe(true)
    expect(sleepTargetsMaskedOf('masked\nmasked')).toBe(true)
    for (const no of [undefined, '', OPEN, 'masked\n', 'masked\nstatic\n', 'static\nmasked\n', 'masked-runtime\nmasked-runtime\n', 'masked\nmasked\nmasked\n', 'Masked\nMasked\n', 'masked masked\n', 'Failed to connect to bus']) expect(sleepTargetsMaskedOf(no), JSON.stringify(no)).toBe(false)
  })

  it('a desktop session is one of Type x11, wayland or mir; every other type, and no session at all, is none; no answer is not known', () => {
    expect(desktopSessionsOf(NONE)).toBe('no')
    expect(desktopSessionsOf(TTY)).toBe('no')
    expect(desktopSessionsOf('ok\nType=tty\nType=unspecified\nType=web\n')).toBe('no')
    for (const t of ['x11', 'wayland', 'mir']) expect(desktopSessionsOf(`ok\nType=${t}\n`), t).toBe('yes')
    expect(desktopSessionsOf(DESK)).toBe('yes')
    for (const unknown of [undefined, '', 'Type=tty\n', 'ok', 'okay\nType=tty\n', 'ok\nType=\n', 'ok\nType=tty\nsomething else\n', 'ok\nType=X11\n']) expect(desktopSessionsOf(unknown), JSON.stringify(unknown)).toBe('unknown')
  })

  it('ignore or lock is fine only when the targets are masked or no desktop session is there', () => {
    expect(linuxSleepOf(IGN, MASKED, DESK)).toBe('fine')
    expect(linuxSleepOf(IGN, OPEN, TTY)).toBe('fine')
    expect(linuxSleepOf(IGN, OPEN, NONE)).toBe('fine')
    expect(linuxSleepOf('IdleAction=lock\nIdleActionUSec=30min\n', '', TTY)).toBe('fine')
  })

  it('ignore with a desktop session there, or with no answer about sessions, is not read: the desktop\'s own automatic suspend is not seen', () => {
    expect(linuxSleepOf(IGN, OPEN, DESK)).toBe('not-read')
    expect(linuxSleepOf(IGN, undefined, DESK)).toBe('not-read')
    for (const sessions of [undefined, '', 'Type=tty\n', 'ok\nType=\n']) expect(linuxSleepOf(IGN, OPEN, sessions), JSON.stringify(sessions)).toBe('not-read')
  })

  it('an idle action that sleeps the machine is missing, unless the sleep targets are masked (then it cannot)', () => {
    for (const w of ['suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'sleep']) {
      const idle = `IdleAction=${w}\nIdleActionUSec=30min\n`
      expect(linuxSleepOf(idle, OPEN, TTY), w).toBe('missing')
      expect(linuxSleepOf(idle, OPEN, DESK), w).toBe('missing')
      // no systemctl there (exit 127: an elogind machine) is a machine whose targets cannot be masked; a systemctl that gave no answer is not read (below)
      expect(linuxSleepOf(idle, '', undefined, { systemctl: '127' }), w).toBe('missing')
      expect(linuxSleepOf(idle, MASKED, DESK), w).toBe('fine')
    }
  })

  it('an idle action that ends the machine is missing whatever the targets are: masking sleep does not stop a power off', () => {
    for (const w of ['poweroff', 'halt', 'reboot', 'kexec']) expect(linuxSleepOf(`IdleAction=${w}\nIdleActionUSec=30min\n`, MASKED, TTY), w).toBe('missing')
  })

  it('no idle action read, or a word this build does not know, is not read, masked targets or not', () => {
    for (const idle of [undefined, '', 'ignore\n', 'IdleAction=future\nIdleActionUSec=30min\n', 'IdleAction=Ignore\nIdleActionUSec=30min\n']) {
      expect(linuxSleepOf(idle, MASKED, TTY), JSON.stringify(idle)).toBe('not-read')
      expect(linuxSleepOf(idle, OPEN, TTY), JSON.stringify(idle)).toBe('not-read')
    }
  })
})

// Review of stage 7, finding 3: the approved page says "Sleeps after 10 min" and only what was read, so the record keeps the time beside a sleep
// that reads missing: a Mac's minutes, a Windows PC's AC seconds and a Linux machine's IdleActionUSec, in whole seconds, never more than a year.
describe('how long the machine waits before it sleeps, in seconds', () => {
  it('a Mac: the minutes of the sleep line, times sixty; none for never, a note is not read, and none past a year', () => {
    expect(macSleepSecondsOf(' sleep                10')).toBe(600)
    expect(macSleepSecondsOf(' sleep                1 (sleep prevented by powerd, sharingd)\n')).toBe(60)
    expect(macSleepSecondsOf('sleep 525600')).toBe(SLEEP_SECONDS_MAX)
    for (const none of [' sleep                0', ' sleep 999999', ' sleep 525601', ' displaysleep 10', ' sleep abc', undefined, '', 'sleep 5\n\n']) expect(macSleepSecondsOf(none), String(none)).toBeUndefined()
  })

  it('a Windows PC: the AC index of powercfg\'s five values, in seconds; none for never, for the battery\'s alone and past a year', () => {
    expect(windowsSleepSecondsOf('0x00000000 0xffffffff 0x00000001 0x00000708 0x00000384')).toBe(1800)
    expect(windowsSleepSecondsOf('0x00000000 0xffffffff 0x00000001 0x00000258 0x00000000')).toBe(600)
    expect(windowsSleepSecondsOf('0x00000000 0xffffffff 0x00000001 0x00000000 0x00000384')).toBeUndefined()
    expect(windowsSleepSecondsOf('0x00000000 0xffffffff 0x00000001 0xffffffff 0x00000000')).toBeUndefined()
    for (const none of [undefined, '', '0x00000000', 'junk', '0x00000000 0xffffffff 0x00000001 0x00000708']) expect(windowsSleepSecondsOf(none), String(none)).toBeUndefined()
  })

  it('a systemd timespan, as logind prints it: whole numbers with a unit, one space between; no other form', () => {
    expect(systemdSecondsOf('30min')).toBe(1800)
    expect(systemdSecondsOf('1h 30min')).toBe(5400)
    expect(systemdSecondsOf('45s')).toBe(45)
    expect(systemdSecondsOf('1d')).toBe(86_400)
    expect(systemdSecondsOf('1min 30s')).toBe(90)
    expect(systemdSecondsOf('2w')).toBe(1_209_600)
    for (const none of [undefined, '', 'infinity', '30 min', '30', 'min', '1.5s', '1h  30min', ' 30min', '30min ', '30MIN', '-5s', '500ms', '0s', '2y', '1h;rm', 'a'.repeat(300)]) expect(systemdSecondsOf(none), String(none)).toBeUndefined()
  })

  it('a Linux machine: IdleActionUSec, when its idle action sleeps or ends the machine; none for ignore or lock or no answer', () => {
    expect(linuxSleepSecondsOf('IdleAction=suspend\nIdleActionUSec=30min')).toBe(1800)
    expect(linuxSleepSecondsOf('IdleActionUSec=1h\nIdleAction=poweroff\n')).toBe(3600)
    for (const none of ['IdleAction=ignore\nIdleActionUSec=30min', 'IdleAction=lock\nIdleActionUSec=30min', 'IdleAction=suspend\nIdleActionUSec=infinity', 'IdleAction=suspend', 'IdleAction=future\nIdleActionUSec=30min', 'junk', '', undefined]) expect(linuxSleepSecondsOf(none), String(none)).toBeUndefined()
  })

  it('the record keeps the number only beside a sleep that reads missing, and only a whole number of seconds from one to a year', () => {
    for (const system of ['Darwin', 'Windows', 'Linux']) expect(readSetup({ sleep: 'missing', sleepSeconds: 600 }, system), system).toEqual({ sleep: 'missing', sleepSeconds: 600 })
    expect(readSetup({ sleep: 'missing', sleepSeconds: SLEEP_SECONDS_MAX }, 'Linux')).toEqual({ sleep: 'missing', sleepSeconds: SLEEP_SECONDS_MAX })
    for (const state of ['fine', 'not-read', 'nonsense']) expect(readSetup({ sleep: state, sleepSeconds: 600 }, 'Linux'), state).toEqual({ sleep: state === 'nonsense' ? 'not-read' : state })
    expect(readSetup({ sleepSeconds: 600 }, 'Linux')).toEqual({})
    for (const bad of [0, -1, 1.5, SLEEP_SECONDS_MAX + 1, Number.NaN, Number.POSITIVE_INFINITY, '600', null, [600], { n: 600 }, true, 2 ** 60]) expect(readSetup({ sleep: 'missing', sleepSeconds: bad }, 'Linux'), String(bad)).toEqual({ sleep: 'missing' })
  })

  it('the number of a machine whose system has no sleep reading is not kept, and an inherited name gives nothing', () => {
    expect(readSetup({ sleep: 'missing', sleepSeconds: 600 }, 'FreeBSD')).toBeUndefined()
    const raw = JSON.parse('{"sleep":"missing","__proto__":{"sleepSeconds":600}}') as unknown
    expect(readSetup(raw, 'Linux')).toEqual({ sleep: 'missing' })
  })

  it('what is logged still holds the three states only: no number', () => {
    expect(setupLogText({ desktop: 'fine', sleep: 'missing', sleepSeconds: 600 }, 'Darwin')).toBe('desktop fine, sleep missing')
  })
})

describe('a read that fails or runs out of time is not read, never missing', () => {
  const parsers: Array<[string, (v: string | undefined) => string]> = [
    ['desktopOf', desktopOf], ['macSleepOf', macSleepOf], ['sshStartOf', sshStartOf], ['windowsSleepOf', windowsSleepOf], ['idleActionOf', idleActionOf],
  ]
  for (const [name, parse] of parsers) {
    it(`${name}: every junk answer reads as not read`, () => {
      for (const junk of JUNK) expect(parse(junk), `${name}(${JSON.stringify(junk)?.slice(0, 40)})`).toBe('not-read')
    })
  }

  it('linuxSleepOf: every junk answer, in any of its three places, reads as not read', () => {
    for (const junk of JUNK) {
      expect(linuxSleepOf(junk, junk, junk), JSON.stringify(junk)?.slice(0, 40)).toBe('not-read')
      expect(linuxSleepOf(junk, 'masked\nmasked\n', 'ok\nType=tty\n'), JSON.stringify(junk)?.slice(0, 40)).toBe('not-read')
    }
  })
})

describe('the record\'s field is read strictly, for the machine\'s own system', () => {
  it('a field with valid states keeps them, for the readings of its system only', () => {
    expect(readSetup({ desktop: 'fine', sleep: 'missing' }, 'Darwin')).toEqual({ desktop: 'fine', sleep: 'missing' })
    expect(readSetup({ sshStart: 'missing', sleep: 'fine' }, 'Windows')).toEqual({ sshStart: 'missing', sleep: 'fine' })
    expect(readSetup({ sleep: 'missing' }, 'Linux')).toEqual({ sleep: 'missing' })
  })

  it('a reading its system has no use for is dropped (a Linux record with a desktop, a Mac with an ssh start)', () => {
    expect(readSetup({ desktop: 'fine', sleep: 'fine', sshStart: 'fine' }, 'Linux')).toEqual({ sleep: 'fine' })
    expect(readSetup({ desktop: 'fine', sleep: 'fine', sshStart: 'fine' }, 'Darwin')).toEqual({ desktop: 'fine', sleep: 'fine' })
    expect(readSetup({ desktop: 'fine', sleep: 'fine', sshStart: 'fine' }, 'Windows')).toEqual({ sshStart: 'fine', sleep: 'fine' })
  })

  it('a state that is not one of the three reads as not read, and an unknown key is dropped', () => {
    expect(readSetup({ desktop: 'yes', sleep: 7, extra: 'fine' }, 'Darwin')).toEqual({ desktop: 'not-read', sleep: 'not-read' })
    expect(readSetup({ sleep: null }, 'Linux')).toEqual({ sleep: 'not-read' })
    expect(readSetup({ sleep: ' fine' }, 'Linux')).toEqual({ sleep: 'not-read' })
    expect(readSetup({ sleep: 'FINE' }, 'Linux')).toEqual({ sleep: 'not-read' })
  })

  it('a reading the field leaves out is left out, not filled in', () => {
    expect(readSetup({ sleep: 'fine' }, 'Darwin')).toEqual({ sleep: 'fine' })
    expect(readSetup({}, 'Darwin')).toEqual({})
  })

  it('a field that is no object (or none) reads as none; a system with no readings reads as none', () => {
    for (const raw of [undefined, null, 'fine', 7, true, [], ['fine']]) expect(readSetup(raw, 'Darwin'), JSON.stringify(raw)).toBeUndefined()
    expect(readSetup({ sleep: 'fine' }, 'FreeBSD')).toBeUndefined()
    expect(readSetup({ sleep: 'fine' }, undefined)).toBeUndefined()
  })

  it('a field with an inherited name (toString, __proto__) gets nothing from it', () => {
    const raw = JSON.parse('{"__proto__":{"sleep":"fine"},"constructor":"fine"}') as unknown
    expect(readSetup(raw, 'Linux')).toEqual({})
    expect(({} as Record<string, unknown>).sleep).toBeUndefined()
  })
})

describe('an old record, with no field, reads as not read', () => {
  it('every reading of every system is not read when the record has none', () => {
    for (const reading of SETUP_READINGS) expect(setupStateOf(undefined, reading), reading).toBe('not-read')
  })

  it('a record that has the field but not this reading reads as not read for it', () => {
    expect(setupStateOf({ sleep: 'fine' }, 'desktop')).toBe('not-read')
    expect(setupStateOf({ sleep: 'fine' }, 'sleep')).toBe('fine')
    expect(setupStateOf({ sleep: 'missing' }, 'sleep')).toBe('missing')
  })
})

describe('what is logged of a reading: the three states and nothing else', () => {
  it('one line of the readings of the system, each with its state', () => {
    expect(setupLogText({ desktop: 'fine', sleep: 'missing' }, 'Darwin')).toBe('desktop fine, sleep missing')
    expect(setupLogText({ sshStart: 'missing', sleep: 'not-read' }, 'Windows')).toBe('ssh start missing, sleep not-read')
    expect(setupLogText({ sleep: 'fine' }, 'Linux')).toBe('sleep fine')
  })

  it('a reading the setup leaves out is logged as not read', () => {
    expect(setupLogText({}, 'Darwin')).toBe('desktop not-read, sleep not-read')
  })

  it('it holds only the words of the readings and the three states', () => {
    const allowed = /^(desktop|sleep|ssh start|fine|missing|not-read|,| )+$/
    for (const system of ['Darwin', 'Windows', 'Linux']) expect(setupLogText({}, system)).toMatch(allowed)
  })
})

describe('a Mac\'s sleep line as the script prints it: the line end `head -n 1` keeps is the line\'s, not the text\'s', () => {
  // Measured on a macOS 15 runner of the live job (F25, run 50741198477): `pmset -g` printed
  // ` sleep                0 (sleep prevented by powerd, addonsd)`, and the script's answer, decoded, is that line with its line end.
  // The first reading of this build read it as not read: the line end sat before the end of the text.
  it('the runner\'s own line, with its line end: fine', () => {
    expect(macSleepOf(' sleep                0 (sleep prevented by powerd, addonsd)\n')).toBe('fine')
  })

  it('a line end as a Windows host prints it, with a number above 0: missing', () => {
    expect(macSleepOf(' sleep                1 (sleep prevented by powerd)\r\n')).toBe('missing')
    expect(macSleepOf(' sleep                10\n')).toBe('missing')
  })

  it('only one line end, and only at the end: two, or a second line, or one in the middle, is not read', () => {
    for (const text of [' sleep                0\n\n', ' sleep                0\n sleep 5', '\n sleep                0', ' sleep \n 0', ' sleep                0\r\r\n']) expect(macSleepOf(text), JSON.stringify(text)).toBe('not-read')
  })
})

// Review of stage 7 recheck, NIT 5 (and third round, MINOR): logind takes its idle action only after IdleActionUSec has gone by, and
// returns at once when that is 0 or less (manager_dispatch_idle_action in systemd's src/login/logind.c: `idle_action_usec <= 0` returns).
// An idle action of 0 is never taken, so it reads as the machine with no idle action does ("ignore"): fine when no desktop session of
// its own sleeps it (or the targets are masked), else not read; never missing. (Infinity is NOT the same: it is below.)
describe('an idle action that logind never takes (IdleActionUSec 0)', () => {
  const OPEN = 'static\nstatic\n'
  const MASKED = 'masked\nmasked\n'
  const TTY = 'ok\nType=tty\n'
  const DESK = 'ok\nType=tty\nType=wayland\n'
  const every = ['suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'sleep', 'poweroff', 'halt', 'reboot', 'kexec']

  for (const never of ['0']) {
    it(`IdleActionUSec=${never}: every idle action reads fine on a machine with no desktop session, whatever the targets are`, () => {
      for (const w of every) {
        const idle = `IdleAction=${w}\nIdleActionUSec=${never}\n`
        expect(linuxSleepOf(idle, OPEN, TTY), `${w} ${never}`).toBe('fine')
        expect(linuxSleepOf(idle, MASKED, TTY), `${w} ${never}`).toBe('fine')
      }
    })

    it(`IdleActionUSec=${never} with a desktop session: not read (its own automatic suspend is not seen), fine with the targets masked, never missing`, () => {
      for (const w of every) {
        const idle = `IdleAction=${w}\nIdleActionUSec=${never}\n`
        expect(linuxSleepOf(idle, OPEN, DESK), `${w} ${never}`).toBe('not-read')
        expect(linuxSleepOf(idle, OPEN, undefined), `${w} ${never}`).toBe('not-read')
        expect(linuxSleepOf(idle, MASKED, DESK), `${w} ${never}`).toBe('fine')
      }
    })

    it(`IdleActionUSec=${never} keeps no number: its seconds are none`, () => {
      for (const w of every) expect(linuxSleepSecondsOf(`IdleAction=${w}\nIdleActionUSec=${never}\n`), w).toBeUndefined()
    })
  }

  it('any other time still leaves the action as it was: 1s and 30min suspend or power off the machine, missing', () => {
    for (const after of ['1s', '30min', '1h 30min']) {
      expect(linuxSleepOf(`IdleAction=suspend\nIdleActionUSec=${after}\n`, OPEN, TTY), after).toBe('missing')
      expect(linuxSleepOf(`IdleAction=poweroff\nIdleActionUSec=${after}\n`, MASKED, TTY), after).toBe('missing')
    }
  })

  it('only the exact word 0 is never: 0s, 00, 0min, Infinity, 0.0, an empty value or none at all are not', () => {
    for (const after of ['0s', '00', '0min', 'Infinity', 'infinity ', '0.0', '', '-1']) {
      const state = linuxSleepOf(`IdleAction=suspend\nIdleActionUSec=${after}\n`, OPEN, TTY)
      expect(state, JSON.stringify(after)).toBe('missing')
    }
    expect(linuxSleepOf('IdleAction=suspend\n', OPEN, TTY)).toBe('missing')
  })
})

// Review of stage 7 recheck 2, MINOR 1 (the main session's ruling of the third round): IdleActionUSec=infinity is NOT "never acts".
// manager_dispatch_idle_action (src/login/logind.c) returns early only for a value of 0 or less, and otherwise adds the value to the
// time the manager went idle with plain unsigned `+` (USEC_INFINITY appears nowhere in that file): infinity is UINT64_MAX, so the sum
// wraps to one less than the idle time and the action is taken AT ONCE when the manager is idle (a desktop session whose idle hint is
// set, on every version; nobody logged in, on systemd main), and it may be never, for example while a text-login session is active and
// StopIdleSessionSec is not set (systemd computes a tty session's idle wait as the smaller of IdleActionUSec and StopIdleSessionSec
// when the latter is set). The Check reads neither the version nor a desktop's idle hint, so it cannot tell which, and it says so:
//  - an action that sleeps (suspend, hibernate, hybrid-sleep, suspend-then-hibernate, sleep): not read, except with both sleep targets
//    masked, which stays fine (nothing can sleep it, taken at once or never);
//  - an action that ends the machine (poweroff, halt, reboot, kexec): not read always (masked sleep targets do not stop it);
//  - never missing, and never fine except the masked-sleep case.
describe('IdleActionUSec=infinity: logind may take the action at once or never, and the Check cannot tell which', () => {
  const OPEN = 'static\nstatic\n'
  const MASKED = 'masked\nmasked\n'
  const NONE = 'ok\n'
  const TTY = 'ok\nType=tty\n'
  const DESK = 'ok\nType=tty\nType=wayland\n'
  const sleeps = ['suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'sleep']
  const ends = ['poweroff', 'halt', 'reboot', 'kexec']
  const inf = (w: string): string => `IdleAction=${w}\nIdleActionUSec=infinity\n`
  /** The ways the sessions' read can have gone: none, a text login, a desktop, a text login beside a desktop, no answer. */
  const SESSIONS: Array<[string, string | undefined]> = [['no session', NONE], ['tty', TTY], ['desktop', DESK], ['no answer', undefined]]
  /** The ways the targets' read can have gone: both masked (fine), open, no systemctl there (127), no answer. */
  const OPENISH: Array<[string, string | undefined, string | undefined]> = [['open', OPEN, '0'], ['no systemctl', '', '127'], ['no answer', '', '124'], ['no exit line', undefined, undefined]]

  it('a sleeping action with the sleep targets open: not read, with or without a desktop session (never missing)', () => {
    for (const w of sleeps) {
      for (const [sname, sessions] of SESSIONS) {
        for (const [tname, text, exit] of OPENISH) expect(linuxSleepOf(inf(w), text, sessions, { systemctl: exit }), `${w} ${tname} ${sname}`).toBe('not-read')
      }
    }
  })

  it('a sleeping action with both sleep targets masked stays fine: nothing can sleep the machine, at once or never', () => {
    for (const w of sleeps) for (const [sname, sessions] of SESSIONS) expect(linuxSleepOf(inf(w), MASKED, sessions, { systemctl: '1' }), `${w} ${sname}`).toBe('fine')
  })

  it('an action that ends the machine with the sleep targets masked: not read, with or without a desktop session (masking sleep does not stop it)', () => {
    for (const w of ends) for (const [sname, sessions] of SESSIONS) expect(linuxSleepOf(inf(w), MASKED, sessions, { systemctl: '1' }), `${w} ${sname}`).toBe('not-read')
  })

  it('an action that ends the machine with the sleep targets open: not read, with or without a desktop session', () => {
    for (const w of ends) {
      for (const [sname, sessions] of SESSIONS) {
        for (const [tname, text, exit] of OPENISH) expect(linuxSleepOf(inf(w), text, sessions, { systemctl: exit }), `${w} ${tname} ${sname}`).toBe('not-read')
      }
    }
  })

  it('across every action, every targets answer and every sessions answer: never missing, and fine only for a sleeping action with both targets masked', () => {
    const targets: Array<[string, string | undefined, string | undefined]> = [['masked', MASKED, '1'], ...OPENISH]
    for (const w of [...sleeps, ...ends]) {
      for (const [tname, text, exit] of targets) {
        for (const [sname, sessions] of SESSIONS) {
          const state = linuxSleepOf(inf(w), text, sessions, { systemctl: exit })
          const why = `${w} ${tname} ${sname}`
          expect(state, why).not.toBe('missing')
          expect(state === 'fine', why).toBe(sleeps.includes(w) && tname === 'masked')
        }
      }
    }
  })

  it('a machine that is a container or a WSL distribution is still not read, infinity or not; ignore and lock do not look at the wait', () => {
    expect(linuxSleepOf(inf('suspend'), MASKED, TTY, { container: '0' })).toBe('not-read')
    expect(linuxSleepOf(inf('poweroff'), OPEN, TTY, { wsl: true })).toBe('not-read')
    for (const w of ['ignore', 'lock']) {
      expect(linuxSleepOf(inf(w), OPEN, TTY), w).toBe('fine')
      expect(linuxSleepOf(inf(w), OPEN, DESK), w).toBe('not-read')
      expect(linuxSleepOf(inf(w), MASKED, DESK), w).toBe('fine')
    }
  })

  it('infinity keeps no number: its seconds are none', () => {
    for (const w of [...sleeps, ...ends]) expect(linuxSleepSecondsOf(inf(w)), w).toBeUndefined()
  })
})

// Review of stage 7 recheck, NIT 6: a Linux machine's `systemctl is-enabled` that is not there (an elogind machine has loginctl and no
// systemctl) is a machine that cannot have its sleep targets masked, so a suspend there is missing. A systemctl that is there and gave no
// answer (cut, out of time, an error, a bus it could not reach) is a read that failed: the targets are not known, so a suspend is not read.
describe('the sleep targets\' answer: masked, open, no systemctl there, or no answer', () => {
  const OPEN = 'static\nstatic\n'
  const MASKED = 'masked\nmasked\n'
  const TTY = 'ok\nType=tty\n'
  const SUSP = 'IdleAction=suspend\nIdleActionUSec=30min\n'

  it('two words of the unit states systemd prints: open, whatever the exit; both masked: masked', () => {
    expect(sleepTargetsOf(MASKED, '1')).toBe('masked')
    expect(sleepTargetsOf('masked\nmasked', undefined)).toBe('masked')
    for (const text of [OPEN, 'enabled\nstatic', 'static\nmasked\n', 'masked\nstatic\n', 'masked-runtime\nmasked-runtime\n', 'disabled\nindirect\n', 'enabled-runtime\nlinked\n', 'alias\ngenerated\n']) {
      for (const exit of ['0', '1', '4', undefined]) expect(sleepTargetsOf(text, exit), `${JSON.stringify(text)} ${exit}`).toBe('open')
    }
  })

  it('exit 127 with nothing printed is no systemctl there (an elogind machine)', () => {
    expect(sleepTargetsOf('', '127')).toBe('absent')
    expect(sleepTargetsOf(undefined, '127')).toBe('absent')
  })

  it('every other no-answer is unknown: no words, one word, a cut word, an error line, an exit that is not 127, no exit', () => {
    const cases: Array<[string | undefined, string | undefined]> = [
      ['', '0'], ['', '1'], ['', '124'], ['', '126'], ['', undefined], [undefined, undefined], [undefined, '1'], [undefined, '124'], ['', '12'], ['', '127 '], ['', 'x'],
      ['static', '0'], ['static\n', '124'], ['masked', '1'], ['sta', '124'], ['static\nsta', '124'], ['static\nstatic\nstatic', '0'], ['Failed to connect to bus', '1'],
      ['Static\nStatic', '0'], ['static static', '0'], ['static\n\nstatic', '0'], ['static\n\n', '0'], ['static\nmasked-runtim', '0'],
      ['masked', '127'], ['static', '127'],
    ]
    for (const [text, exit] of cases) expect(sleepTargetsOf(text, exit), `${JSON.stringify(text)} ${exit}`).toBe('unknown')
  })

  it('an idle action that sleeps the machine: missing with the targets open, or with no systemctl there; not read with a systemctl that gave no answer; fine when both are masked', () => {
    for (const w of ['suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'sleep']) {
      const idle = `IdleAction=${w}\nIdleActionUSec=30min\n`
      expect(linuxSleepOf(idle, OPEN, TTY), w).toBe('missing')
      expect(linuxSleepOf(idle, '', undefined, { systemctl: '127' }), w).toBe('missing')
      expect(linuxSleepOf(idle, undefined, undefined, { systemctl: '127' }), w).toBe('missing')
      expect(linuxSleepOf(idle, MASKED, undefined, { systemctl: '1' }), w).toBe('fine')
      for (const [text, exit] of [['', '0'], ['', '1'], ['', '124'], ['', undefined], [undefined, undefined], ['static', '0'], ['sta', '124'], ['Failed to connect to bus', '1']] as const) {
        expect(linuxSleepOf(idle, text, TTY, { systemctl: exit }), `${w} ${JSON.stringify(text)} ${exit}`).toBe('not-read')
        expect(linuxSleepOf(idle, text, undefined, { systemctl: exit }), `${w} ${JSON.stringify(text)} ${exit}`).toBe('not-read')
      }
    }
  })

  it('an idle action that ends the machine is missing whatever the systemctl answer is, and ignore needs no answer when no desktop session is there', () => {
    for (const w of ['poweroff', 'halt', 'reboot', 'kexec']) for (const exit of ['127', '124', '1', undefined]) expect(linuxSleepOf(`IdleAction=${w}\nIdleActionUSec=30min\n`, '', TTY, { systemctl: exit }), `${w} ${exit}`).toBe('missing')
    for (const exit of ['127', '124', '1', undefined]) expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', '', TTY, { systemctl: exit }), String(exit)).toBe('fine')
    // with a desktop session, ignore needs the targets masked, and with none to show it is not read, as before
    expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', '', 'ok\nType=wayland\n', { systemctl: '127' })).toBe('not-read')
    expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', MASKED, 'ok\nType=wayland\n', { systemctl: '1' })).toBe('fine')
  })

  it('the word of an old call (no options): the answer\'s words alone say it, as before', () => {
    expect(linuxSleepOf(SUSP, OPEN, TTY)).toBe('missing')
    expect(linuxSleepOf(SUSP, MASKED, TTY)).toBe('fine')
    expect(linuxSleepOf(SUSP, '', TTY)).toBe('not-read')
  })
})

// Review of stage 7 recheck, MINOR 3: the script asks about sixteen sessions at the most and prints no `ok` for a longer list, so the app
// never reads "no desktop session" from a part of the list. A longer answer, if one ever came, is not known either.
describe('the sessions\' answer is whole, or it is not known', () => {
  const OPEN = 'static\nstatic\n'
  const types = (n: number, last = 'tty'): string => `ok\n${Array.from({ length: n }, (_, i) => `Type=${i === n - 1 ? last : 'tty'}\n`).join('')}`

  it('sixteen types are read; more than sixteen are not known, whatever they are', () => {
    expect(desktopSessionsOf(types(16))).toBe('no')
    expect(desktopSessionsOf(types(16, 'wayland'))).toBe('yes')
    expect(desktopSessionsOf(types(17))).toBe('unknown')
    expect(desktopSessionsOf(types(17, 'wayland'))).toBe('unknown')
    expect(desktopSessionsOf(types(40))).toBe('unknown')
  })

  it('the answer the script prints for a list it cannot ask about whole is nothing: the sleep is not read, with an idle action of ignore', () => {
    for (const none of ['', undefined]) expect(desktopSessionsOf(none)).toBe('unknown')
    expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', OPEN, '')).toBe('not-read')
    expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', OPEN, types(17))).toBe('not-read')
    expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', OPEN, types(16))).toBe('fine')
  })
})

// Review of stage 7 recheck, MINOR 2: logind's answer is only the answer of the machine that has it. A WSL distribution added through its
// own ssh server, and a container with its own systemd (LXC, nspawn), answer IdleAction=ignore and read fine, while the machine that
// sleeps is the Windows host or the container's host. Such a machine reads sleep as not read, never fine and never missing. A detect read
// that failed or is absent (no systemd-detect-virt, an out-of-time exit, any exit but 0) changes nothing: the machine is read as before.
describe('a WSL distribution or a container does not govern its own sleep', () => {
  const OPEN = 'static\nstatic\n'
  const MASKED = 'masked\nmasked\n'
  const TTY = 'ok\nType=tty\n'
  const DESK = 'ok\nType=wayland\n'
  const idles = ['ignore', 'lock', 'suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'sleep', 'poweroff', 'halt', 'reboot', 'kexec'].map((w) => `IdleAction=${w}\nIdleActionUSec=30min\n`)

  it('a WSL distribution (the probe says it is reached by its own ssh server): not read for every idle action, whatever the targets and sessions say', () => {
    for (const idle of idles) {
      for (const [masked, sessions] of [[OPEN, TTY], [MASKED, TTY], [OPEN, DESK], [MASKED, DESK], ['', undefined]] as const) expect(linuxSleepOf(idle, masked, sessions, { systemctl: '0', wsl: true }), `${idle} ${masked}`).toBe('not-read')
    }
    expect(linuxSleepOf('IdleAction=suspend\nIdleActionUSec=infinity\n', OPEN, TTY, { wsl: true })).toBe('not-read')
  })

  it('a container (systemd-detect-virt --container exits 0): not read for every idle action, the same way', () => {
    for (const idle of idles) {
      for (const [masked, sessions] of [[OPEN, TTY], [MASKED, TTY], [OPEN, DESK], [MASKED, DESK], ['', undefined]] as const) expect(linuxSleepOf(idle, masked, sessions, { systemctl: '0', container: '0' }), `${idle} ${masked}`).toBe('not-read')
    }
  })

  it('a detect read that failed or is absent changes nothing: exit 1 (no container), 127 (no systemd-detect-virt), 124 (out of time), none, or any other word', () => {
    for (const container of ['1', '127', '124', '126', '', undefined, '00', '0 ', 'x', '2']) {
      expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', OPEN, TTY, { container }), String(container)).toBe('fine')
      expect(linuxSleepOf('IdleAction=suspend\nIdleActionUSec=30min\n', OPEN, TTY, { container }), String(container)).toBe('missing')
      expect(linuxSleepOf('IdleAction=suspend\nIdleActionUSec=30min\n', MASKED, TTY, { container }), String(container)).toBe('fine')
      expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', OPEN, DESK, { container }), String(container)).toBe('not-read')
    }
    expect(linuxSleepOf('IdleAction=ignore\nIdleActionUSec=30min\n', OPEN, TTY, { wsl: false })).toBe('fine')
  })

  it('no idle action read is not read in a container as everywhere else (nothing turns not read into a state)', () => {
    for (const junk of [undefined, '', 'ignore\n', 'IdleAction=future\nIdleActionUSec=30min\n']) expect(linuxSleepOf(junk, OPEN, TTY, { container: '0' }), JSON.stringify(junk)).toBe('not-read')
  })
})
