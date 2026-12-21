/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): what a machine needs, as the Check
 * reads it. Five readings, each kept in the machine's record as one of three
 * states, and shown nowhere yet (stages 8 and 9 put words to them):
 *
 *   system   reading   fine                          missing
 *   Mac      desktop   a desktop is signed in        none is (nothing to paste into)
 *   Mac      sleep     the Mac never sleeps          it sleeps after some minutes
 *   Windows  sshStart  the ssh server starts itself  it starts only when someone starts it, or never
 *   Windows  sleep     the PC never sleeps (on AC)   it sleeps after some seconds
 *   Linux    sleep     logind does nothing when idle logind suspends or ends the machine when idle
 *
 * NOT READ is the third state, and it is not a failure of the Check: the read
 * did not run, ran out of time, was refused, or printed something that is none
 * of the answers below. A read that did not read is never MISSING: a machine
 * that was not asked is not a machine that lacks something. A record written
 * before this build has no field at all, and every reading of it is not read.
 *
 * Each parser takes the machine's own text, decoded, and answers from its
 * exact form only (a number with spaces round it, an answer with more in it,
 * and a word in another case are all not read): a form this build does not
 * know is a build to mend, not a machine to blame. A Linux laptop's lid
 * setting is not a reading (it is a policy of the person at the lid).
 *
 * Nothing here imports Node or Electron: the window reads the same file.
 */

export const SETUP_STATES = ['fine', 'missing', 'not-read'] as const
export type SetupState = (typeof SETUP_STATES)[number]

/** The readings a record may keep, in the order its log line names them. */
export const SETUP_READINGS = ['desktop', 'sleep', 'sshStart'] as const
export type SetupReading = (typeof SETUP_READINGS)[number]

/** A machine's readings. A reading it has no use for is never kept, and one it has but was not given is left out (read as not read). */
export type MachineSetup = Partial<Record<SetupReading, SetupState>>

/** The readings a system has, in the order of its log line. Any system this build knows nothing of has none. */
export function setupReadingsOf(system: string | undefined): readonly SetupReading[] {
  if (system === 'Darwin') return ['desktop', 'sleep']
  if (system === 'Windows') return ['sshStart', 'sleep']
  if (system === 'Linux') return ['sleep']
  return []
}

const isState = (v: unknown): v is SetupState => typeof v === 'string' && (SETUP_STATES as readonly string[]).includes(v)

/**
 * A Mac's desktop sign-in: the exit status of `launchctl print gui/<uid>`.
 * 0, the desktop's domain printed; 125, "Domain does not support specified
 * action", the user has no desktop domain. Every other status (the program not
 * found, a refusal, a read cut short, a signal) is not read.
 */
export function desktopOf(exitStatus: string | undefined): SetupState {
  if (exitStatus === '0') return 'fine'
  if (exitStatus === '125') return 'missing'
  return 'not-read'
}

const PMSET_SLEEP = /^[ \t]*sleep[ \t]+(\d{1,6})(?:[ \t][^\r\n]*)?(?:\r?\n)?$/

/**
 * A Mac's sleep: the `sleep` line of the AC Power block of `pmset -g custom`
 * (the adapter's setting, which is the one the row's place names; `pmset -g` gives the power
 * source in use now, so a laptop checked on its battery read the battery's), minutes before the Mac
 * sleeps (` sleep                1 (sleep prevented by powerd)`: the number is
 * what counts, the note is not read). 0 is never. Not the display's sleep, the
 * disk's or the power button's, which are other lines. The line may end with
 * its own line end (one, and only at its end): the script takes the line with
 * `head -n 1`, which keeps it, and a real Mac's answer came with it (the first
 * reading of this build read that as not read).
 */
export function macSleepOf(line: string | undefined): SetupState {
  const m = typeof line === 'string' ? PMSET_SLEEP.exec(line) : null
  if (!m) return 'not-read'
  return Number(m[1]) === 0 ? 'fine' : 'missing'
}

/** What logind may do when every session is idle (logind.conf IdleAction): these do nothing to the machine. */
const IDLE_NO_SLEEP: readonly string[] = ['ignore', 'lock']
/** ... and these suspend, hibernate or end it, after which nothing reaches it. */
const IDLE_SLEEPS: readonly string[] = ['suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'poweroff', 'halt', 'reboot', 'kexec']

/**
 * A Linux machine's sleep: logind's IdleAction, the one word
 * `loginctl show-session -p IdleAction --value` prints. Any word this build
 * does not list is not read (a newer logind's), never missing.
 */
export function idleActionOf(word: string | undefined): SetupState {
  const w = typeof word === 'string' ? word.trim() : ''
  if (IDLE_NO_SLEEP.includes(w)) return 'fine'
  if (IDLE_SLEEPS.includes(w)) return 'missing'
  return 'not-read'
}

/**
 * A Windows PC's ssh start: the sshd service's `Start` value in the registry.
 * 2, Automatic (delayed or not): the PC starts it. 3, Manual, and 4,
 * Disabled: it is started only by someone, or never. 0 and 1 are a driver's
 * starts and mean nothing for a service: not read.
 */
export function sshStartOf(start: string | undefined): SetupState {
  if (start === '2') return 'fine'
  if (start === '3' || start === '4') return 'missing'
  return 'not-read'
}

const POWERCFG_FIVE = /^0x[0-9a-fA-F]{8}(?: 0x[0-9a-fA-F]{8}){4}$/

/**
 * A Windows PC's sleep: the five values that end the lines of
 * `powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE` (the labels are the
 * PC's language and are not read): the lowest, the highest and the step the
 * setting may take, then its current value on AC power and on battery, in
 * seconds. The AC value 0 is never (the battery's is not a PC left on its
 * cable); any other is missing. Not exactly five values is not read.
 */
export function windowsSleepOf(values: string | undefined): SetupState {
  if (typeof values !== 'string' || !POWERCFG_FIVE.test(values)) return 'not-read'
  return Number.parseInt(values.split(' ')[3], 16) === 0 ? 'fine' : 'missing'
}

/**
 * A saved record's field, read strictly for the machine's own system: the
 * readings that system has, each one of the three states (anything else reads
 * as not read), and no other. None (undefined) for a field that is no object
 * and for a system with no readings; a reading the field leaves out stays out.
 */
export function readSetup(raw: unknown, system: string | undefined): MachineSetup | undefined {
  const readings = setupReadingsOf(system)
  if (readings.length === 0 || typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const out: MachineSetup = {}
  for (const reading of readings) {
    if (!Object.prototype.hasOwnProperty.call(raw, reading)) continue
    const v = (raw as Record<string, unknown>)[reading]
    out[reading] = isState(v) ? v : 'not-read'
  }
  return out
}

/** One reading of a record's field: not read when the record has no field or no such reading (a record from before this build). */
export function setupStateOf(setup: MachineSetup | undefined, reading: SetupReading): SetupState {
  if (!setup || !Object.prototype.hasOwnProperty.call(setup, reading)) return 'not-read'
  const v = setup[reading]
  return isState(v) ? v : 'not-read'
}

/** The readings' words in the log, which names nothing the machine printed. */
const LOG_WORDS: Readonly<Record<SetupReading, string>> = { desktop: 'desktop', sleep: 'sleep', sshStart: 'ssh start' }

/** The log's one line of a Check's readings: each of the system's readings and its state, and nothing else. */
export function setupLogText(setup: MachineSetup | undefined, system: string | undefined): string {
  return setupReadingsOf(system).map((r) => `${LOG_WORDS[r]} ${setupStateOf(setup, r)}`).join(', ')
}
