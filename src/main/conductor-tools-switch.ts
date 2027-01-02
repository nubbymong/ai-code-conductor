// The built-in tools switches (the Agent tools page), read the
// one way every reader of them reads them: from a CHECKED read of the saved
// settings, so a settings file that is there but cannot be read or parsed is
// told apart from a fresh install that has no file yet.
//
//  - no settings file (a fresh install): the built-in tools are on, every
//    group on;
//  - settings read and parsed: the master is on unless it is saved off, and a
//    group is on unless it is saved off (an absent key is on, so settings
//    saved before the switches existed keep them on);
//  - settings that are there but cannot be read or parsed, or that hold
//    something other than an object: the built-in tools are OFF and no group
//    is known, until a later read succeeds. Said once per run in the log.
//
// The file is never moved aside from here (quarantineUnparseable: false):
// what happens to a settings file that does not parse is the settings load's
// call, not a tools reader's.
import { readConfigChecked, type ConfigReadOutcome } from './config-manager'
import { logInfo, logWarn } from './debug-logger'
import { conductorToolGroupSwitches } from './conductor-tools-groups'
import { TOOLS_OFF_REASON, visionBrowserOffReason } from '../shared/agent-tools'
import { PLUGIN_SKILLS, VISION_SKILL } from './canvas/canvas-plugin-text'

export interface ConductorToolSwitchState {
  /** The master switch: whether the built-in tools reach a session at all. */
  master: boolean
  /** The per-group switches as saved (a group absent here is on); null when
   *  the settings could not be read, and the master is then off. */
  switches: Record<string, boolean> | null
}

let unreadableLogged = false

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** The switches a checked settings read gives. Pure but for the one log line
 *  per run when the read gave nothing usable. The group switches are read by
 *  the one rule a launch on another machine reads them by too
 *  (conductor-tools-groups.ts). */
export function conductorToolSwitchesOf(read: { outcome: ConfigReadOutcome; value: unknown }): ConductorToolSwitchState {
  if (read.outcome === 'absent') return { master: true, switches: {} }
  if (read.outcome === 'ok' && isPlainObject(read.value)) {
    return { master: read.value.conductorToolsEnabled !== false, switches: conductorToolGroupSwitches(read.value.conductorTools) }
  }
  if (!unreadableLogged) {
    unreadableLogged = true
    const why = read.outcome === 'ok' ? 'not a settings object' : read.outcome
    logWarn(`[conductor-tools] the saved settings could not be used (${why}): the built-in tools stay off until they can be read`)
  }
  return { master: false, switches: null }
}

/** The switches a settings value its caller has already read gives: an
 *  object reads as above; anything else is settings that cannot be used. */
export function conductorToolSwitchesOfSettings(settings: unknown): ConductorToolSwitchState {
  return conductorToolSwitchesOf({ outcome: 'ok', value: settings })
}

/** One checked read of the saved settings: the switches it gives, and the
 *  settings themselves for a reader that needs another saved value from the
 *  same read (null unless the read gave a settings object). */
export function readConductorToolSettings(): { tools: ConductorToolSwitchState; settings: Record<string, unknown> | null } {
  let read: { outcome: ConfigReadOutcome; value: unknown }
  try {
    read = readConfigChecked<unknown>('settings', { quarantineUnparseable: false, kept: true })
  } catch {
    // A reader that throws has not read anything: no answer is not "on".
    read = { outcome: 'failed', value: null }
  }
  const tools = conductorToolSwitchesOf(read)
  return { tools, settings: tools.switches !== null && isPlainObject(read.value) ? read.value : null }
}

/** The built-in tools switches, read now. */
export function readConductorToolSwitches(): ConductorToolSwitchState {
  return readConductorToolSettings().tools
}

/** Whether Vision's browser is wanted (2.1.3-beta.39): the master on and
 *  Vision not saved off, by the one rule the Services menu draws its refusal
 *  by (shared/agent-tools.ts). Settings that cannot be read leave the master
 *  off, so the browser is not wanted until a later read succeeds. */
export function visionBrowserWanted(state: ConductorToolSwitchState): boolean {
  return visionBrowserOffReasonOf(state) === null
}

/** Why it is not wanted, in the words of the switch that is off (Vision, or
 *  Agent tools: the master); null while it is wanted. Settings that cannot be
 *  read read as the master off. A dev run held off reads as Vision off. */
export function visionBrowserOffReasonOf(state: ConductorToolSwitchState): string | null {
  if (visionHeldOff) return visionBrowserOffReason(true, false)
  return state.switches === null ? TOOLS_OFF_REASON : visionBrowserOffReason(state.master, state.switches.vision)
}

let visionHeldOff = false

/** The app's skills the switches keep from a start, by folder name: all of them while Agent tools is off, conductor-vision while
 *  Vision is off (or a dev run holds it off). None while the settings cannot be read: nothing was switched off. */
export function skillsSwitchedOff(state: ConductorToolSwitchState = readConductorToolSwitches()): readonly string[] {
  if (state.switches === null) return []
  if (!state.master) return PLUGIN_SKILLS.map(([, name]) => name)
  return visionHeldOff || state.switches.vision === false ? [VISION_SKILL] : []
}

/** `ccc --no-vision` (CCC_DISABLE_VISION=1) holds Vision off for a dev run. A packaged app never reads it, and the
 *  switch the user saved is not changed. main calls this once at its start. */
export function holdVisionOffForDevRun(env: Readonly<Record<string, string | undefined>>, isPackaged: boolean): void {
  visionHeldOff = !isPackaged && env.CCC_DISABLE_VISION === '1'
  if (visionHeldOff) logInfo('[vision] This dev run holds Vision off (CCC_DISABLE_VISION): the switch you saved is not changed')
}

/** Whether the built-in tools are on now: off while the settings cannot be read. */
export function conductorToolsMasterOn(): boolean {
  return readConductorToolSwitches().master
}
