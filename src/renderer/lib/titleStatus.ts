/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): what the fold decides, pure.
 *
 * The title bar has groups (the app's own, then one for each provider that is on), each of parts. A group is DATA
 * here: an id, a label, whether it is on at all, its parts. The model names no group and compares to none; the title
 * bar says which there are.
 *
 *  - A pin is per group, with `'*'` for every group that has none: a pinned group sits on the bar as it always has.
 *  - A group that is not pinned shows a part on the bar only while that part is NEWS (a state worth looking up from the
 *    work for), and it goes back to the fly-out when it clears. A group is on the bar when it is pinned or a part of it
 *    is news; a group that is off never is.
 *  - Each part is in ONE place, the bar or the fly-out, never both: a part is on the bar when its group is pinned or it
 *    is news, and inside otherwise.
 *  - The Statuses button's dot is the worst state of what is still INSIDE: green when well. A part that is out on the
 *    bar is not counted (it says itself, there), and one that has gone back, still wrong, is (the dot is the state, the
 *    slide-out is the news). Opening the fly-out clears nothing.
 *  - The live region says each incident once: when it starts, never again while it lasts, again if it has cleared and
 *    comes back.
 */

import { harnessesInUse, type ProviderChoiceView } from '../onboarding/provider-choice'

/** A part's state, by its dot: fine, checking, needs a look, down, or off (a ring: nothing to be well or not). */
export type PartTone = 'ok' | 'wait' | 'warn' | 'down' | 'off'

export interface StatusPart {
  id: string
  tone: PartTone
  /** A state worth slipping out of the fold for. Not a state: a part can be amber and not news. */
  news: boolean
  /** What it says in a word ('Down', '1 breaking'), or null while it says nothing. */
  word: string | null
  /** What the live region says of it while it is news. */
  say?: string
  /** What one incident of it is, when its id and word are not enough ('Sentinel' keys on the findings). */
  key?: string
}

export interface StatusGroup {
  id: string
  label: string
  /** Whether it is on at all: a provider that is off has no group on the bar, in the fly-out or in the dot. */
  on: boolean
  parts: StatusPart[]
}

/** Per group, `'*'` for every group without a pin of its own. Absent: nothing is pinned. */
export type Pins = Readonly<Record<string, boolean>> | undefined

/** A group's pin, else the default's, else hidden. */
export function isPinned(pins: Pins, id: string): boolean {
  const own = pins?.[id]
  if (typeof own === 'boolean') return own
  const rest = pins?.['*']
  return typeof rest === 'boolean' ? rest : false
}

/** The id of the app's own group (the lost session, Services, Sentinel): the first on the bar, and always there. */
export const APP_STATUS_GROUP = 'aicc'

/**
 * The groups the bar has now, by id: the app's own, then one for each assistant in use, in the bar's order. The setup page and
 * the Settings row read the pins over these (choiceOfPins), and the title bar draws exactly these.
 */
export function statusGroupIdsOn(settings: ProviderChoiceView): string[] {
  return [APP_STATUS_GROUP, ...harnessesInUse(settings)]
}

/**
 * The two answers the setup page and the Settings row give (2.1.3-beta.40, PR 3): every group on the bar, or every group
 * folded into the Statuses button. Each is one default and no pin of a group (`pinsOfChoice`), so the pair names no group.
 */
export type PinsChoice = 'hidden' | 'shown'

/** What a choice writes: the default alone, which replaces any pin of a group. */
export function pinsOfChoice(choice: PinsChoice): Record<string, boolean> {
  return { '*': choice === 'shown' }
}

/**
 * Whether these pins are exactly what the choice writes: the default alone, no pin of a group. A row that reads a choice over
 * the groups that are on is not enough to say the default holds it: a group added later follows the default, not the pins.
 */
export function pinsAreChoice(pins: Pins, choice: PinsChoice): boolean {
  if (!pins) return false
  return Object.keys(pins).length === 1 && pins['*'] === pinsOfChoice(choice)['*']
}

/**
 * The choice these pins are over the groups the bar has (`groupIds`: statusGroupIdsOn), or null for a user's own mix. Each
 * group reads as the bar draws it (its own pin, else the default, else hidden): all on the bar is shown, none is hidden, and
 * anything else is neither. It is the groups that are read and not the keys the pins hold: the default is no group of its
 * own, and a pin kept for a group that is not on (an assistant since switched off) says nothing about the bar. A bar with no
 * group reads as its default alone.
 */
export function choiceOfPins(pins: Pins, groupIds: readonly string[]): PinsChoice | null {
  const pinned = (groupIds.length > 0 ? groupIds : ['*']).map((id) => isPinned(pins, id))
  if (pinned.every((p) => p)) return 'shown'
  if (pinned.every((p) => !p)) return 'hidden'
  return null
}

/** Whether `part` of `group` is on the bar. A group that is off draws nothing anywhere. */
export function partOnBar(group: StatusGroup, part: StatusPart, pins: Pins): boolean {
  return group.on && (isPinned(pins, group.id) || part.news)
}

/** Whether the group has a place on the bar: pinned, or one of its parts is news. */
export function groupOnBar(group: StatusGroup, pins: Pins): boolean {
  return group.on && (isPinned(pins, group.id) || group.parts.some((p) => p.news))
}

/** The parts the fly-out holds: every part of a group that is on and is not on the bar. */
export function insideParts(groups: readonly StatusGroup[], pins: Pins): StatusPart[] {
  return groups.flatMap((g) => (g.on ? g.parts.filter((p) => !partOnBar(g, p, pins)) : []))
}

// The worse a state, the higher. A part that is off says nothing either way, so it is not counted.
const RANK: Record<PartTone, number> = { off: 0, ok: 1, wait: 2, warn: 3, down: 4 }

/** The button's dot: the worst state still inside, and its word. Green, no word, when everything inside is well. */
export function dotOf(groups: readonly StatusGroup[], pins: Pins): { tone: PartTone; word: string | null } {
  let worst: StatusPart | null = null
  for (const p of insideParts(groups, pins)) {
    if (p.tone === 'off') continue
    if (worst === null || RANK[p.tone] > RANK[worst.tone]) worst = p
  }
  if (worst === null || worst.tone === 'ok') return { tone: 'ok', word: null }
  return { tone: worst.tone, word: worst.word }
}

/** The button's hover: its name, and the worst word when there is one. */
export function buttonTitle(dot: { word: string | null }): string {
  return dot.word ? `Statuses: ${dot.word}` : 'Statuses'
}

/**
 * A machine whose link is news, as a part of the app's group. Its live-region line is ONE incident for the whole outage while the machine
 * is tried again: Reconnecting, Checking and Unreachable change places at every try (the machine's owner holds each word back for a
 * second), and the first of them is said once, none again. Needs Check is a new line (the tries have stopped), and so is a new outage
 * (the part left the bar and came back).
 */
export function machineStatusPart(m: { key: string; name: string; word: string; state: string }): StatusPart {
  const incident = m.state === 'reconnecting' || m.state === 'checking' || m.state === 'unreachable' ? 'outage' : m.state
  return { id: `machine:${m.key}`, tone: m.state === 'unreachable' ? 'down' : 'warn', news: true, word: m.word, say: `${m.name} ${m.word}`, key: `machine:${m.key}|${incident}` }
}

export interface Announcement {
  key: string
  say: string
}

/** What the live region has to say now: each part that is news, of a group that is on, that has words for it. */
export function announcementsOf(groups: readonly StatusGroup[]): Announcement[] {
  const out: Announcement[] = []
  for (const g of groups) {
    if (!g.on) continue
    for (const p of g.parts) if (p.news && p.say) out.push({ key: p.key ?? `${p.id}|${p.word ?? ''}`, say: p.say })
  }
  return out
}

/** What to say now, and what has been said: an incident that is in `spoken` is not said again; one that is no longer
 *  there is let go, so it is said again when it comes back. */
export function newAnnouncements(spoken: ReadonlySet<string>, current: readonly Announcement[]): { say: Announcement[]; spoken: Set<string> } {
  return { say: current.filter((a) => !spoken.has(a.key)), spoken: new Set(current.map((a) => a.key)) }
}
