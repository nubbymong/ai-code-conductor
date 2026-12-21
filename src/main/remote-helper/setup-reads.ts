/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): the main side of what a Check reads of
 * what a machine needs (src/shared/machine-setup.ts holds the states and the
 * parsers). The `setup` script is one more exec of a Check whose self-test
 * passed (machines.ts readSetup); this file turns its answer into the record's
 * field and says how long the exec may take.
 *
 * Why the script is its own exec, not lines of the probe: the Windows probe's
 * command has 19 characters of room under WINDOWS_SCRIPT_MAX, and a Mac has no
 * `timeout` to bound a read inside the probe, so a read that hung there would
 * end the probe, and with it the Check. Here a read that hangs ends this exec
 * alone, and every reading is not read.
 */
import { desktopOf, linuxSleepOf, linuxSleepSecondsOf, macSleepOf, macSleepSecondsOf, setupReadingsOf, sshStartOf, windowsSleepOf, windowsSleepSecondsOf, type MachineSetup, type SetupState } from '../../shared/machine-setup'
import { hexText } from './os-release'

/**
 * How long the setup exec may take before it is ended, in ms: the script's own
 * bound is `timeout 3` on each read where `timeout` is there (a Linux machine,
 * which makes five reads: 15 seconds at the most), and two reads make a Mac's,
 * with the ssh connection before them (the limit leaves it at least 5 seconds
 * on a Linux machine). A Windows PC bounds each powercfg inside the script.
 */
export const REMOTE_SETUP_TIMEOUT_MS = 20_000

/** The longest line the script prints of one read, in bytes (it cuts them at these), as hex. */
const PMSET_MAX = 200
const IDLE_MAX = 128
const MASKED_MAX = 64
const SESSIONS_MAX = 300
const START_MAX = 16

/**
 * The readings of `system` from the script's answer: its result lines
 * (`setup-desktop`, `setup-pmset`, `setup-idle`, `setup-masked`, `setup-maskexit`, `setup-container`, `setup-sessions`, `setup-start`,
 * `setup-sshd`, `setup-sleep`, `setup-hibernate`),
 * or none (an exec that failed, was refused or was cut). Every reading the
 * system has is in the answer, each one not read where its line is missing or
 * is not the form the script prints. `probe.wsl` is the probe's own word that the
 * machine is a WSL distribution reached by its own ssh server, for which the
 * Linux sleep is not read.
 */
export function setupFromAnswer(system: string | undefined, values: ReadonlyMap<string, string> | undefined, probe: { wsl?: boolean } = {}): MachineSetup {
  const out: MachineSetup = {}
  const hex = (key: string, max: number): string | undefined => hexText(values?.get(key), max) ?? undefined
  /** The sleep's state and, beside a state of missing, the seconds the machine said it waits. */
  const sleep = (state: SetupState, seconds: number | undefined): void => {
    out.sleep = state
    if (state === 'missing' && seconds !== undefined) out.sleepSeconds = seconds
  }
  for (const reading of setupReadingsOf(system)) {
    if (system === 'Darwin' && reading === 'desktop') out.desktop = desktopOf(values?.get('setup-desktop'))
    else if (system === 'Darwin' && reading === 'sleep') sleep(macSleepOf(hex('setup-pmset', PMSET_MAX)), macSleepSecondsOf(hex('setup-pmset', PMSET_MAX)))
    else if (system === 'Linux' && reading === 'sleep') {
      const idle = hex('setup-idle', IDLE_MAX)
      sleep(linuxSleepOf(idle, hex('setup-masked', MASKED_MAX), hex('setup-sessions', SESSIONS_MAX), { systemctl: values?.get('setup-maskexit'), container: values?.get('setup-container'), wsl: probe.wsl }), linuxSleepSecondsOf(idle))
    } else if (system === 'Windows' && reading === 'sshStart') out.sshStart = sshStartOf(hex('setup-start', START_MAX), values?.get('setup-sshd'))
    else if (system === 'Windows' && reading === 'sleep') sleep(windowsSleepOf(values?.get('setup-sleep'), values?.get('setup-hibernate')), windowsSleepSecondsOf(values?.get('setup-sleep')))
  }
  return out
}
