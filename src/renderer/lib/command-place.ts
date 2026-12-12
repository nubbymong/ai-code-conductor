/**
 * Command buttons v1 (approved 2026-12-11, canvas b02fbd20; ADR-040, PR 2):
 * where a command button runs, and the words that say it.
 *
 * A button that types a line into a partner terminal holds a place:
 *
 *   - absent or 'session': the tab's own partner, on the session's machine.
 *     That is what every button stored before this build means, so nothing
 *     is written at load (no migration, no version bump).
 *   - 'here': this computer's partner. On a tab whose session runs on
 *     another machine (a "far" tab: its partner has an ssh block) that is the
 *     second partner, `<id>-partner-here`; on a tab on this computer there is
 *     one partner, and every button runs in it, whichever place it holds.
 *   - any other value (a named machine, in a later build): not known here.
 *     Fail closed: the button is not run and sits greyed in "N more", so a
 *     third place can be added later with no migration.
 *
 * Pure: no store, no React. The bar (CommandBar.tsx), its plan
 * (command-bar/layout.ts), its chips and the dialog read these rules.
 */
import type { CustomCommand } from '../stores/commandStore'
import type { SessionCapabilities } from './session-capabilities'
import type { PartnerPlace } from '../../shared/multi-spawn-rule'

/** The places this build knows. */
export type CommandPlace = 'session' | 'here'
export const COMMAND_PLACES: readonly CommandPlace[] = Object.freeze(['session', 'here'] as const)

/** The words of a place, all of them. */
export const PLACE_WORDS = Object.freeze({
  thisComputer: 'This computer',
  sessionMachine: "Session's machine",
  /** The note beside the machine's row of a Global button. */
  sessionMachineNote: "session's machine",
  agent: 'Agent',
  /** A terminal-only tab's own shell (its main pane). */
  thisTerminal: 'This terminal',
  /** Why a place this build does not know cannot run. */
  unknown: 'Unknown place',
  /** Why a secret cannot reach a shell on another machine. */
  secretHereOnly: 'this computer only',
})

type PlaceSource = Pick<CustomCommand, 'kind' | 'target'> & { place?: unknown }

/** Whether a button's place matters: a line typed into a partner terminal
 *  (a prompt and a page have none, nor a terminal-only tab's own shell). */
export function placeApplies(cmd: PlaceSource): boolean {
  return cmd.kind !== 'page' && cmd.target === 'partner'
}

/** The place a stored button holds: absent is 'session'; a value this build
 *  does not know is null (fail closed). */
export function placeOf(cmd: { place?: unknown }): CommandPlace | null {
  if (cmd.place === undefined) return 'session'
  return cmd.place === 'session' || cmd.place === 'here' ? cmd.place : null
}

/** Whether a button can be run by this build: its place, where it has one,
 *  is one it knows. */
export function placeKnown(cmd: PlaceSource): boolean {
  return !placeApplies(cmd) || placeOf(cmd) !== null
}

/** Whether a tab's session runs on another machine: its partner has an ssh
 *  block (partnerShell.partnerIsFar; the same as partnerRunsOn 'remote').
 *  Only such a tab has two partners. */
export function tabIsFar(caps: Pick<SessionCapabilities, 'partnerRunsOn'>): boolean {
  return caps.partnerRunsOn === 'remote'
}

/** The partner a press of this button types into on this tab, or null when
 *  it cannot run (a place this build does not know). On a far tab 'here' is
 *  this computer's partner and anything else the session's; on a tab on
 *  this computer the one partner, whichever place the button holds. */
export function partnerFor(cmd: { place?: unknown }, caps: Pick<SessionCapabilities, 'partnerRunsOn'>): PartnerPlace | null {
  const place = placeOf(cmd)
  if (place === null) return null
  return place === 'here' && tabIsFar(caps) ? 'here' : 'session'
}

/** Whether a press of this partner button on this tab types into a shell on
 *  this computer: any partner of a tab on this computer, this computer's
 *  partner of a far tab. */
export function partnerRunsHere(cmd: { place?: unknown }, caps: Pick<SessionCapabilities, 'partnerRunsOn'>): boolean {
  const partner = partnerFor(cmd, caps)
  return partner !== null && (partner === 'here' || !tabIsFar(caps))
}

/** The machine's name for a far tab's words: its given name, else the words
 *  for it (never the raw address the caller has not resolved). */
export function machineWord(caps: Pick<SessionCapabilities, 'machineName'>): string {
  return caps.machineName?.trim() || PLACE_WORDS.sessionMachine
}

/** The place word of a button on THIS tab: Agent for a prompt; for a line
 *  typed into a partner, This computer or the machine's name on a far tab,
 *  This computer on a tab on this computer (its one partner); for a
 *  terminal-only tab's own line, the machine's name on a far tab, else This
 *  terminal; Unknown place for a place this build does not know. A page has
 *  none. */
export function tabPlaceWord(
  cmd: PlaceSource,
  caps: Pick<SessionCapabilities, 'partnerRunsOn' | 'machineName'>,
  kind: 'prompt' | 'shell' | 'page',
): string | undefined {
  if (kind === 'page') return undefined
  if (kind === 'prompt') return PLACE_WORDS.agent
  const far = tabIsFar(caps)
  if (!placeApplies(cmd)) return far ? machineWord(caps) : PLACE_WORDS.thisTerminal
  const partner = partnerFor(cmd, caps)
  if (partner === null) return PLACE_WORDS.unknown
  return far && partner === 'session' ? machineWord(caps) : PLACE_WORDS.thisComputer
}

/** A command chip's hover (Command buttons v1, question 8): on a far tab its
 *  place and nothing else, This computer or the machine's name; nothing on a
 *  tab on this computer, and nothing for a prompt or a page. */
export function chipPlaceWord(
  cmd: PlaceSource,
  caps: Pick<SessionCapabilities, 'partnerRunsOn' | 'machineName'>,
  kind: 'prompt' | 'shell' | 'page',
): string | undefined {
  if (kind !== 'shell' || !tabIsFar(caps)) return undefined
  const word = tabPlaceWord(cmd, caps, kind)
  return word === PLACE_WORDS.unknown ? undefined : word
}

/** Whether a chip wears the this-computer mark: a partner button that runs
 *  on this computer, on a far tab only (on a tab on this computer every
 *  button runs here, so none does). */
export function chipShowsHere(cmd: PlaceSource, caps: Pick<SessionCapabilities, 'partnerRunsOn'>): boolean {
  return tabIsFar(caps) && placeApplies(cmd) && partnerFor(cmd, caps) === 'here'
}

/** The place word of a stored button, for a list with no tab in front of it
 *  (Settings > Custom Commands; `caps` are its config's, or none for a Global
 *  button): Agent for a prompt; This terminal for a terminal-only tab's own
 *  line; for a partner line, This computer when it says 'here', else, for a
 *  Global button, Session's machine (it follows the tab it is pressed on),
 *  and for a Session button its config's machine by its given name, or This
 *  computer for a config on this computer. A page has none. */
export function storedPlaceWord(
  cmd: PlaceSource & Pick<CustomCommand, 'scope'>,
  kind: 'prompt' | 'shell' | 'page',
  caps: Pick<SessionCapabilities, 'partnerRunsOn' | 'machineName'>,
): string | undefined {
  if (kind === 'page') return undefined
  if (kind === 'prompt') return PLACE_WORDS.agent
  if (!placeApplies(cmd)) return PLACE_WORDS.thisTerminal
  const place = placeOf(cmd)
  if (place === null) return PLACE_WORDS.unknown
  if (place === 'here') return PLACE_WORDS.thisComputer
  if (cmd.scope === 'global') return PLACE_WORDS.sessionMachine
  return tabIsFar(caps) ? machineWord(caps) : PLACE_WORDS.thisComputer
}
