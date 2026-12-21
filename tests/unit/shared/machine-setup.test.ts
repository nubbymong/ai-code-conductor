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
  idleActionOf,
  macSleepOf,
  readSetup,
  setupLogText,
  setupReadingsOf,
  setupStateOf,
  sshStartOf,
  windowsSleepOf,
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

describe('a Windows PC\'s ssh start: the sshd service\'s Start value', () => {
  // Measured on a Windows 2025 runner, for a standard and an administrator account: Start = 3 (Manual).
  it('2 (Automatic, also Automatic Delayed): fine', () => {
    expect(sshStartOf('2')).toBe('fine')
  })

  it('3 (Manual: the PC does not start it) and 4 (Disabled): missing', () => {
    expect(sshStartOf('3')).toBe('missing')
    expect(sshStartOf('4')).toBe('missing')
  })

  it('no value, a boot or system start (0, 1: a driver\'s), or anything else: not read', () => {
    for (const v of ['0', '1', '5', '9', '02', '2 ', ' 3', '3\n', '33', 'Automatic', 'Manual']) expect(sshStartOf(v), v).toBe('not-read')
  })
})

describe('a Windows PC\'s sleep: the sleep timeout\'s answer from `powercfg /query`', () => {
  // Measured on a Windows 2025 runner (the five values at the ends of powercfg's lines for SUB_SLEEP STANDBYIDLE):
  // minimum, maximum, increment, the AC index and the DC index. The words of the labels are the PC's language; the
  // values after the colon are not, so the script keeps those five and nothing else.
  const NEVER = '0x00000000 0xffffffff 0x00000001 0x00000000 0x00000000'
  it('the AC index 0 (never sleeps on the cable): fine, whatever the battery\'s', () => {
    expect(windowsSleepOf(NEVER)).toBe('fine')
    expect(windowsSleepOf('0x00000000 0xffffffff 0x00000001 0x00000000 0x00000384')).toBe('fine')
  })

  it('the AC index above 0 (seconds): missing', () => {
    expect(windowsSleepOf('0x00000000 0xffffffff 0x00000001 0x00000708 0x00000384')).toBe('missing')
    expect(windowsSleepOf('0x00000000 0xFFFFFFFF 0x00000001 0x0000000A 0x00000000')).toBe('missing')
  })

  it('not exactly five values of eight hex digits: not read', () => {
    const bad = ['', '0x00000000', '0x00000000 0xffffffff 0x00000001 0x00000000', `${NEVER} 0x00000000`, '0 0 0 0 0', '0x0 0xffffffff 0x1 0x0 0x0', '0x0000000g 0xffffffff 0x00000001 0x00000000 0x00000000', NEVER.replace(/ /g, ','), ` ${NEVER}`, `${NEVER} `, `${NEVER}\n`]
    for (const text of bad) expect(windowsSleepOf(text), JSON.stringify(text)).toBe('not-read')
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
    for (const w of ['Ignore', 'SUSPEND', 'sleep', 'suspend now', 'ignore suspend', 'ignored', 'none', 'yes']) expect(idleActionOf(w), w).toBe('not-read')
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
