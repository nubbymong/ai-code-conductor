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

/** The longest sleep time a record keeps, in seconds (a year): a longer one is a setting nobody meant, and is not kept. */
export const SLEEP_SECONDS_MAX = 31_536_000

/**
 * A machine's readings. A reading it has no use for is never kept, and one it
 * has but was not given is left out (read as not read). `sleepSeconds` is how
 * long the machine waits before it sleeps, in whole seconds, kept only beside
 * a sleep that reads missing and only when the machine said it: a Mac's
 * minutes, a Windows PC's AC seconds, a Linux machine's IdleActionUSec. The
 * page (stage 8) words it as what was read ("Sleeps after 10 min") for a
 * Windows PC and a Linux machine, and leaves the number out where there is
 * none and for a Mac (its pmset sleep is the system's idle timer, which macOS
 * keeps at 1 minute while the display decides, so it is not when the Mac sleeps).
 */
export type MachineSetup = Partial<Record<SetupReading, SetupState>> & { sleepSeconds?: number }

/** A time kept: a whole number of seconds from one to a year, else none. */
const keptSeconds = (n: number): number | undefined => (Number.isSafeInteger(n) && n >= 1 && n <= SLEEP_SECONDS_MAX ? n : undefined)

/** The readings a system has, in the order of its log line. Any system this build knows nothing of has none. */
export function setupReadingsOf(system: string | undefined): readonly SetupReading[] {
  if (system === 'Darwin') return ['desktop', 'sleep']
  if (system === 'Windows') return ['sshStart', 'sleep']
  if (system === 'Linux') return ['sleep']
  return []
}

/** 2.1.3-beta.44: what the last picture sent to a machine showed, as its record keeps it: stored there, or refused by its system. */
export type LastPicture = 'put' | 'refused'

/** macOS 15.4 and later ask, on the Mac's own screen, before a program may use what was copied. A version that did not read is none of them. */
export function macAsksFirst(version: string | undefined): boolean {
  const m = /^(\d{1,3})(?:\.(\d{1,3}))?/.exec(version ?? '')
  return !!m && (Number(m[1]) > 15 || (Number(m[1]) === 15 && Number(m[2] ?? 0) >= 4))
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

/** The same line's minutes, as seconds: none for a sleep of 0 (never) or a line that is not read, and none past a year. */
export function macSleepSecondsOf(line: string | undefined): number | undefined {
  const m = typeof line === 'string' ? PMSET_SLEEP.exec(line) : null
  return m ? keptSeconds(Number(m[1]) * 60) : undefined
}

/** What logind may do when every session is idle (logind.conf IdleAction): these do nothing to the machine. */
const IDLE_NO_SLEEP: readonly string[] = ['ignore', 'lock']
/** ... these suspend or hibernate it (`sleep` is systemd 256's, with SleepOperation=): masking the sleep targets stops every one of them. */
const IDLE_SLEEPS: readonly string[] = ['suspend', 'hibernate', 'hybrid-sleep', 'suspend-then-hibernate', 'sleep']
/** ... and these end it, which no mask on the sleep targets stops. */
const IDLE_ENDS: readonly string[] = ['poweroff', 'halt', 'reboot', 'kexec']

/**
 * What logind alone says of a Linux machine's sleep: its IdleAction word, as
 * `loginctl show-session -p IdleAction` prints it. Any word this build does not
 * list is not read (a newer logind's), never missing. Not the machine's whole
 * answer: linuxSleepOf adds the sleep targets and the sessions.
 */
export function idleActionOf(word: string | undefined): SetupState {
  const w = typeof word === 'string' ? word.trim() : ''
  if (IDLE_NO_SLEEP.includes(w)) return 'fine'
  if (IDLE_SLEEPS.includes(w) || IDLE_ENDS.includes(w)) return 'missing'
  return 'not-read'
}

/**
 * The two manager properties `loginctl show-session -p IdleAction -p IdleActionUSec`
 * prints (no session is named, so these are logind's own), one `Key=value` line
 * each, in either order. Exactly these two keys, each at most once, and the
 * action not empty; any other line makes the whole answer none. `after` is the
 * timespan as systemd prints it (`30min`; idleNeverActs, idleWaitIsInfinite and systemdSecondsOf read it).
 */
export function idleReadOf(text: string | undefined): { action: string; after?: string } | null {
  if (typeof text !== 'string') return null
  let action: string | undefined
  let after: string | undefined
  for (const line of text.split(/\r?\n/)) {
    if (line === '') continue
    const m = /^(IdleAction|IdleActionUSec)=(.*)$/.exec(line)
    if (!m) return null
    if (m[1] === 'IdleAction') {
      if (action !== undefined) return null
      action = m[2]
    } else {
      if (after !== undefined) return null
      after = m[2]
    }
  }
  if (!action) return null
  return after === undefined ? { action } : { action, after }
}

/**
 * Whether both sleep targets are masked: `systemctl is-enabled sleep.target
 * suspend.target` printed the word `masked` once for each, and nothing else.
 * A masked unit cannot be started, so nothing suspends or hibernates the
 * machine (logind's idle action, a desktop's own setting or a lid alike). A
 * runtime mask, a unit that is static or enabled, or no answer is not masked.
 */
export function sleepTargetsMaskedOf(text: string | undefined): boolean {
  if (typeof text !== 'string') return false
  const lines = text.split(/\r?\n/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines.length === 2 && lines.every((l) => l === 'masked')
}

/** The words `systemctl is-enabled` prints for a unit's file state (systemd's UnitFileState). */
const UNIT_FILE_STATES: readonly string[] = ['enabled', 'enabled-runtime', 'linked', 'linked-runtime', 'alias', 'masked', 'masked-runtime', 'static', 'disabled', 'indirect', 'generated', 'transient', 'bad']

export type SleepTargets = 'masked' | 'open' | 'absent' | 'unknown'

/**
 * What the sleep targets' read says: `systemctl is-enabled sleep.target suspend.target`, its words and its exit status.
 *  - masked: both targets are (sleepTargetsMaskedOf);
 *  - open: it answered both, one known unit state each, and they are not both masked: the targets can be started;
 *  - absent: exit 127 and nothing printed: there is no systemctl on the machine (an elogind machine has loginctl and none),
 *    so nothing masks the targets;
 *  - unknown: anything else (no words, one word, a cut word, an error, an out-of-time exit of 124, no exit line): the read
 *    failed, and a failed read is not an answer.
 * The exit status says nothing of the words (a masked unit exits 1); it is used only for 127.
 */
export function sleepTargetsOf(text: string | undefined, exit: string | undefined): SleepTargets {
  if (sleepTargetsMaskedOf(text)) return 'masked'
  if (typeof text === 'string') {
    const lines = text.split(/\r?\n/)
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    if (lines.length === 2 && lines.every((l) => UNIT_FILE_STATES.includes(l))) return 'open'
  }
  if (exit === '127' && (text === undefined || text === '')) return 'absent'
  return 'unknown'
}

export type DesktopSessions = 'yes' | 'no' | 'unknown'
/** The most sessions the script asks the type of (scripts.ts SETUP_READS): with more, it gives no answer. */
export const SESSIONS_ASKED_MAX = 16
const SESSION_TYPES: readonly string[] = ['unspecified', 'tty', 'x11', 'wayland', 'mir', 'web']
const DESKTOP_TYPES: readonly string[] = ['x11', 'wayland', 'mir']

/**
 * Whether the machine has a desktop session (logind's `Type` of any of its
 * sessions is x11, wayland or mir: a person's, or a login screen's). The script
 * prints `ok` when it could list the sessions, the list was no more than sixteen
 * ids and each was letters and digits, and it could read every one's type, then
 * one `Type=<word>` line for each, every line ended by its line end. Anything
 * else (no `ok`, a type this build does not know, a line cut short, another
 * line) is unknown, not none: a machine that could not be asked has no
 * desktop session only by that machine's say.
 */
export function desktopSessionsOf(text: string | undefined): DesktopSessions {
  if (typeof text !== 'string' || !text.endsWith('\n')) return 'unknown'
  const lines = text.slice(0, -1).split('\n')
  if (lines[0] !== 'ok') return 'unknown'
  // The script asks about sixteen sessions at the most and prints no `ok` for more: a longer answer is not the script's, so not known.
  if (lines.length > 1 + SESSIONS_ASKED_MAX) return 'unknown'
  let desktop = false
  for (const line of lines.slice(1)) {
    const m = /^Type=(.*)$/.exec(line)
    if (!m || !SESSION_TYPES.includes(m[1])) return 'unknown'
    if (DESKTOP_TYPES.includes(m[1])) desktop = true
  }
  return desktop ? 'yes' : 'no'
}

const SPAN_PART = /^(\d{1,9})(y|month|w|d|h|min|s|ms|us)$/
const SPAN_SECONDS: Readonly<Record<string, number>> = { y: 31_557_600, month: 2_629_800, w: 604_800, d: 86_400, h: 3_600, min: 60, s: 1, ms: 0.001, us: 0.000001 }

/**
 * A timespan as systemd prints it (`30min`, `1h 30min`, `45s`: whole numbers
 * with a unit, one space between), in whole seconds. `infinity`, a number
 * with a fraction or no unit, any other word or spacing, a span under one
 * second and one over a year are none.
 */
export function systemdSecondsOf(text: string | undefined): number | undefined {
  if (typeof text !== 'string' || text === '') return undefined
  let total = 0
  for (const part of text.split(' ')) {
    const m = SPAN_PART.exec(part)
    if (!m) return undefined
    total += Number(m[1]) * SPAN_SECONDS[m[2]]
  }
  return total < 1 ? undefined : keptSeconds(Math.round(total))
}

/**
 * Whether logind never takes its idle action: IdleActionUSec is exactly `0`, the word systemd prints for it.
 * manager_dispatch_idle_action (systemd's src/login/logind.c) returns at once for a value of 0 or less, as it does
 * for ignore. Any other value, and none, is a wait that ends. NOT `infinity`: that function adds the wait to the
 * time the manager went idle with plain unsigned `+` (USEC_INFINITY is nowhere in that file), so infinity wraps
 * and the action is taken at once when the manager is idle (an idle desktop session, on every version; nobody
 * logged in, on systemd main), and it may be never, for example while a text-login session is active and
 * StopIdleSessionSec is not set (systemd computes a tty session's idle wait as the smaller of IdleActionUSec and
 * StopIdleSessionSec when the latter is set). See idleWaitIsInfinite.
 */
function idleNeverActs(after: string | undefined): boolean {
  return after === '0'
}

/**
 * Whether IdleActionUSec is exactly `infinity`: logind may take the action at once or never (idleNeverActs says why),
 * and the Check reads neither the systemd version nor a desktop's idle hint, so it cannot tell which.
 */
function idleWaitIsInfinite(after: string | undefined): boolean {
  return after === 'infinity'
}

/** A Linux machine's idle time, in seconds: logind's IdleActionUSec, when its idle action is one that sleeps or ends the machine. None for ignore and lock, and where it is not read. */
export function linuxSleepSecondsOf(idle: string | undefined): number | undefined {
  const read = idleReadOf(idle)
  if (!read || !(IDLE_SLEEPS.includes(read.action) || IDLE_ENDS.includes(read.action))) return undefined
  return systemdSecondsOf(read.after)
}

/** What else a Linux sleep reading needs besides the three texts: the exit status of the sleep targets' read (sleepTargetsOf), that of the container read (containerOf), and whether the probe found a WSL distribution reached by its own ssh server. */
export interface LinuxSleepMore {
  systemctl?: string | undefined
  container?: string | undefined
  wsl?: boolean | undefined
}

/**
 * Whether the machine is a container: the exit status of `systemd-detect-virt --container --quiet`, which is 0 when one is
 * detected (a WSL distribution with systemd among them). Any other status (1, no container; 127, no such program; 124, out of
 * time; none) says nothing, and the machine is read as it would be with no such read.
 */
export function containerOf(exitStatus: string | undefined): boolean {
  return exitStatus === '0'
}

/**
 * A Linux machine's sleep, from three reads: logind's idle action, the two
 * sleep targets and the sessions. logind alone says only what logind does:
 *  - an idle action that ends the machine (power off, halt, reboot, kexec) is
 *    missing, whatever the targets are;
 *  - one that suspends or hibernates it is missing, unless both sleep targets
 *    are masked (then nothing can, and it is fine); and not read when the
 *    targets' read gave no answer (sleepTargetsOf: a systemctl that is not
 *    there, as on an elogind machine, is an answer; one that failed is not);
 *  - an action of either kind with an IdleActionUSec of `0` is never taken by logind (idleNeverActs), and reads as ignore does (next);
 *  - an action of either kind with an IdleActionUSec of `infinity` may be taken at once or never (idleNeverActs): an action that
 *    sleeps is not read, except with both sleep targets masked, which is fine; one that ends the machine is not read, masked or not.
 *    Never missing for infinity, and never fine but for the masked-sleep case;
 *  - ignore or lock is fine when the targets are masked, or when no desktop
 *    session is there to sleep the machine by its own setting (GNOME's
 *    Automatic Suspend, which no reading sees); with one there, or with no
 *    answer about sessions, it is not read: fine would be a claim with no proof.
 * No idle action read, or a word this build does not know, is not read.
 * A WSL distribution added through its own ssh server, and a machine that is
 * a container (its systemd is its own, and says nothing of the machine it runs
 * on), are not read at all: never fine and never missing.
 */
export function linuxSleepOf(idle: string | undefined, masked: string | undefined, sessions: string | undefined, more: LinuxSleepMore = {}): SetupState {
  // logind's answer is the answer of the machine that has it: a WSL distribution or a container sleeps with the machine it runs on.
  if (more.wsl === true || containerOf(more.container)) return 'not-read'
  const read = idleReadOf(idle)
  if (!read) return 'not-read'
  const w = read.action
  const ends = IDLE_ENDS.includes(w)
  const sleeps = IDLE_SLEEPS.includes(w)
  if (!ends && !sleeps && !IDLE_NO_SLEEP.includes(w)) return 'not-read'
  // An action logind never takes (its wait is 0) is as good as ignore: nothing of logind's sleeps or ends the machine.
  const acts = (ends || sleeps) && !idleNeverActs(read.after)
  const infinite = (ends || sleeps) && idleWaitIsInfinite(read.after)
  const targets = sleepTargetsOf(masked, more.systemctl)
  // An infinite wait: logind may take the action at once or never, and nothing read says which (idleNeverActs). Ending the machine
  // is not stopped by masked sleep targets, so it is not read; a sleep is stopped by them, and is not read without them.
  if (ends && infinite) return 'not-read'
  if (ends && acts) return 'missing'
  if (targets === 'masked') return 'fine'
  if (sleeps && infinite) return 'not-read'
  // A machine whose systemctl answered, or has none, can be slept by its targets; one whose systemctl gave no answer is not known to.
  if (sleeps && acts) return targets === 'unknown' ? 'not-read' : 'missing'
  return desktopSessionsOf(sessions) === 'no' ? 'fine' : 'not-read'
}

/** A count of running processes, as the script prints it: one to three digits, no zero first (zero is not a count that reads). */
const RUNNING_COUNT = /^[1-9]\d{0,2}$/

/**
 * A Windows PC's ssh start: the sshd service's `Start` value in the registry.
 * 2, Automatic (delayed or not): the PC starts it. 3, Manual, and 4,
 * Disabled: it is started only by someone, or never. 0 and 1 are a driver's
 * starts and mean nothing for a service: not read.
 *
 * The Start value is the service's, whichever ssh server answered the Check.
 * It counts only when a process named sshd is running (`running`, the count
 * the script prints): with none, or no count, the connection may be another
 * server's (Disabled, or Manual and stopped, says nothing of it), so not read.
 */
export function sshStartOf(start: string | undefined, running?: string | undefined): SetupState {
  if (typeof running !== 'string' || !RUNNING_COUNT.test(running)) return 'not-read'
  if (start === '2') return 'fine'
  if (start === '3' || start === '4') return 'missing'
  return 'not-read'
}

const POWERCFG_FIVE = /^0x[0-9a-fA-F]{8}(?: 0x[0-9a-fA-F]{8}){4}$/

/** The AC index of powercfg's five values (the fourth), in seconds, or none when the text is not exactly those five. */
function acIndexOf(values: string | undefined): number | undefined {
  if (typeof values !== 'string' || !POWERCFG_FIVE.test(values)) return undefined
  return Number.parseInt(values.split(' ')[3], 16)
}

/**
 * A Windows PC's sleep: the five values that end the lines of
 * `powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE` (the labels are the
 * PC's language and are not read): the lowest, the highest and the step the
 * setting may take, then its current value on AC power and on battery, in
 * seconds. The AC value 0 is never (the battery's is not a PC left on its
 * cable); any other is missing. Not exactly five values is not read.
 *
 * The row's place is "Screen, sleep, & hibernate timeouts", so the same five
 * values of HIBERNATEIDLE (`hibernate`) are read: a PC that never sleeps but
 * hibernates after a time on its cable is not fine. Whether hibernation is on
 * is not read, so such a PC is not read (the timer may be inert), never fine
 * and never missing; a PC that never sleeps with no hibernate answer is not
 * read either. A PC that sleeps is missing whatever the hibernate timer says.
 */
export function windowsSleepOf(values: string | undefined, hibernate?: string | undefined): SetupState {
  const sleep = acIndexOf(values)
  if (sleep === undefined) return 'not-read'
  if (sleep > 0) return 'missing'
  return acIndexOf(hibernate) === 0 ? 'fine' : 'not-read'
}

/** The sleep timer's AC index, in seconds: none for 0 (never), for values that are not read, and past a year. */
export function windowsSleepSecondsOf(values: string | undefined): number | undefined {
  const sleep = acIndexOf(values)
  return sleep === undefined ? undefined : keptSeconds(sleep)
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
  // The time is kept only beside a sleep that reads missing, as a whole number of seconds within a year.
  const seconds = (raw as Record<string, unknown>).sleepSeconds
  if (out.sleep === 'missing' && typeof seconds === 'number' && Object.prototype.hasOwnProperty.call(raw, 'sleepSeconds')) {
    const kept = keptSeconds(seconds)
    if (kept !== undefined) out.sleepSeconds = kept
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
