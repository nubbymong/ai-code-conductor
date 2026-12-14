/**
 * The pure plan of the one-row command bar (ADR-018 D1, D3, D4, D5, D9):
 * which band each user command sits in, which target cluster inside the band,
 * which section group inside the cluster, and whether it can run here at all.
 * No React in this file so the rules are testable on their own.
 */
import type { CustomCommand, CommandSection } from '../../stores/commandStore'
import { bandMembers, type CommandBand } from '../../lib/command-bands'
import type { SessionCapabilities, CommandTarget } from '../../lib/session-capabilities'
import { placeApplies, placeOf, chipPlaceWord, tabPlaceWord, PLACE_WORDS } from '../../lib/command-place'
import { isBroadcastButton, oneOffBroadcastBlocker, BROADCAST_BLOCKED, type BroadcastBlocked } from '../../lib/commandBroadcast'
import { SHOWS_IN_WORDS, showsInWord } from '../../lib/shows-in-words'

/** Where a button's text goes. 'agent' = the agent in the main pane; 'main-shell' =
 *  the main pane when it IS a shell; 'partner' = the partner shell; 'page' = the browser. */
export type ClusterKind = 'agent' | 'main-shell' | 'partner' | 'page'

export type EffectiveKind = 'prompt' | 'shell' | 'page'

/**
 * What a button DOES, for records old and new. New records store `kind`; an
 * old record is read off `target` (partner = a shell line) and, for a
 * claude-target button, off its scope: a Session button of a terminal-only
 * config is that shell's own line, anything else is a prompt. (ADR-018 D6)
 */
export function effectiveKind(cmd: Pick<CustomCommand, 'kind' | 'target' | 'scope' | 'hasSecretArg'>, caps: SessionCapabilities): EffectiveKind {
  if (cmd.kind === 'page' || cmd.kind === 'shell' || cmd.kind === 'prompt') return cmd.kind
  if (cmd.target === 'partner') return 'shell'
  // A secret argument only ever existed on a shell line (beta.16 allowed one on
  // a Global main-shell button of a terminal-only session): reading such a
  // record as a prompt would let the next save delete its keychain value.
  if (cmd.hasSecretArg) return 'shell'
  return caps.mainPaneIsShell && cmd.scope === 'config' ? 'shell' : 'prompt'
}

export function clusterOf(cmd: CustomCommand, caps: SessionCapabilities): ClusterKind {
  const kind = effectiveKind(cmd, caps)
  if (kind === 'page') return 'page'
  if (cmd.target === 'partner') return 'partner'
  // A shell line aimed at the main pane (a terminal-only session's own shell).
  if (kind === 'shell') return 'main-shell'
  return 'agent'
}

/** The order clusters appear inside a band. 2.1.3-beta.31 (aicc_planning#538
 *  change 6): pages come before the shell clusters. Only a shell cluster
 *  opens with a mark now, so nothing unmarked sits after a shell mark and
 *  reads as a shell line. */
export const CLUSTER_ORDER: readonly ClusterKind[] = ['agent', 'page', 'main-shell', 'partner']

/** The clusters that open with a mark: the two shells (aicc_planning#539).
 *  A prompt is the same prompt in every agent, and a page button wears its
 *  own globe, so neither has one. */
export type ShellClusterKind = Extract<ClusterKind, 'main-shell' | 'partner'>
export function isShellCluster(kind: ClusterKind): kind is ShellClusterKind {
  return kind === 'main-shell' || kind === 'partner'
}

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export interface Inapplicable {
  /** The sentence (a hover, a greyed row's line in "N more"). */
  reason: string
  /** The same, as a menu refuses its item: a few words (2.1.3-beta.38). */
  why: string
}

/**
 * Can this button run in THIS session? Computed, never stored (D5). A button that
 * cannot run leaves the row and sits greyed in its band's overflow with the
 * reason, so nothing is ever hidden silently and old data is untouched.
 */
export function inapplicability(cmd: CustomCommand, caps: SessionCapabilities): Inapplicable | null {
  const kind = effectiveKind(cmd, caps)
  if (kind === 'page') return null
  const target: CommandTarget = cmd.target === 'partner' ? 'partner' : 'claude'
  if (kind === 'prompt' && !caps.agent) return { reason: 'No agent in this session to read a prompt', why: 'No agent' }
  if (kind === 'shell' && target === 'claude' && !caps.mainPaneIsShell) return { reason: 'This shell line was made for a terminal-only session; here the main pane is an agent', why: 'Terminal only' }
  // Command buttons v1 (ADR-040, PR 2): a place this build does not know (a
  // named machine, later) fails closed: the button is not run, and sits
  // greyed here with its reason.
  const place = placeApplies(cmd) ? placeOf(cmd) : undefined
  if (place === null) return { reason: PLACE_WORDS.unknown, why: PLACE_WORDS.unknown }
  // A secret reaches a shell on this computer only: any partner of a tab on
  // this computer, and this computer's partner of a far tab ('here').
  if (cmd.hasSecretArg && !caps.canDeliverSecret(target, place)) return { reason: PLACE_WORDS.secretHereOnly, why: sentenceCase(PLACE_WORDS.secretHereOnly) }
  return null
}

/** Send to all sessions… refused, in a few words, by the reason the broadcast
 *  rule names (its sentence is the item's hover). Keyed on the reason. */
const SEND_TO_ALL_WHY: Readonly<Record<BroadcastBlocked, string>> = Object.freeze({
  [BROADCAST_BLOCKED.notAPrompt]: 'Prompt only',
  [BROADCAST_BLOCKED.notGlobal]: SHOWS_IN_WORDS.globalOnly,
  [BROADCAST_BLOCKED.hasArguments]: 'Has arguments',
})

/** aicc_planning#450: what the right-click menu's "Send to all sessions…" offers. */
export interface SendToAllOffer {
  /** Why it cannot be chosen in this session, or null when it can. */
  blockedBy: string | null
  /** The same in a few words, as the menu refuses the item (2.1.3-beta.38). */
  why: string | null
}

/**
 * aicc_planning#450 (2.1.3-beta.21, plan block 7): the right-click menu's
 * "Send to all sessions…" for this button in THIS session, a one-off
 * broadcast through the same chooser, send path and note as a broadcast
 * press; the button's own option does not change. Null when the menu does
 * not offer it: not a send-a-prompt button (a shell line, a page), or a
 * broadcast button, whose own press already asks. Else why it cannot be
 * chosen here, as the Run item says why a button cannot run: Ask Conductor
 * and a terminal-only tab send to no other session, and only a prompt with no
 * arguments goes (oneOffBroadcastBlocker, so a Session prompt goes too). Its
 * enabled state matches CommandBar's canBroadcastOnce, the check at the
 * chooser's answer; keep the two in step. This one also hides the item on a
 * broadcast button, a shell line and a page.
 */
export function sendToAllOffer(cmd: CustomCommand, caps: SessionCapabilities): SendToAllOffer | null {
  if (effectiveKind(cmd, caps) !== 'prompt' || cmd.target === 'partner' || isBroadcastButton(cmd)) return null
  if (caps.isAsk) return { blockedBy: 'Ask Conductor cannot send to other sessions.', why: 'Not from Ask Conductor' }
  if (!caps.agent) return { blockedBy: 'Only an agent session can send to other sessions.', why: 'No agent' }
  const blockedBy = oneOffBroadcastBlocker(cmd)
  return { blockedBy, why: blockedBy ? SEND_TO_ALL_WHY[blockedBy] : null }
}

export interface SectionGroup {
  section: CommandSection | null   // null = unsectioned (always first)
  chips: CustomCommand[]
}
export interface Cluster {
  kind: ClusterKind
  groups: SectionGroup[]
  /** Every applicable chip of the cluster in row order (pinned first). */
  chips: CustomCommand[]
}
export interface BandPlan {
  band: CommandBand
  label: string
  clusters: Cluster[]
  /** Applicable chips of the whole band, in row order (pinned first, then order). */
  chips: CustomCommand[]
  /** Buttons that cannot run here, with the reason, for the overflow list. */
  inapplicable: Array<{ cmd: CustomCommand; reason: string }>
  sections: CommandSection[]
}

/** Pinned chips form the leading run of a band; the rest keep their order. */
export function pinnedFirst(cmds: readonly CustomCommand[]): CustomCommand[] {
  return [...cmds.filter((c) => c.pinned), ...cmds.filter((c) => !c.pinned)]
}

function sectionsForBand(sections: readonly CommandSection[], band: CommandBand, configId?: string): CommandSection[] {
  // A section is bound to its scope band, not to a pane (the old `target`
  // field is ignored as a filter -- D6).
  return sections.filter((s) => band === 'global' ? s.scope === 'global' : (s.scope === 'config' && s.configId === configId))
}

export function planBand(
  band: CommandBand,
  all: readonly CustomCommand[],
  sections: readonly CommandSection[],
  caps: SessionCapabilities,
  configId?: string,
): BandPlan {
  const members = bandMembers(all, band, configId)
  const bandSections = sectionsForBand(sections, band, configId)
  const sectionIds = new Set(bandSections.map((s) => s.id))
  const applicable: CustomCommand[] = []
  const inapplicable: BandPlan['inapplicable'] = []
  for (const c of members) {
    const why = inapplicability(c, caps)
    if (why) inapplicable.push({ cmd: c, reason: why.reason })
    else applicable.push(c)
  }
  const ordered = pinnedFirst(applicable)
  const clusters: Cluster[] = []
  for (const kind of CLUSTER_ORDER) {
    const chips = ordered.filter((c) => clusterOf(c, caps) === kind)
    if (chips.length === 0) continue
    // Unsectioned first, then sections in the order the user keeps them. A
    // command whose section is not visible in this band (orphan) is unsectioned.
    const groups: SectionGroup[] = []
    const loose = chips.filter((c) => !c.sectionId || !sectionIds.has(c.sectionId))
    if (loose.length) groups.push({ section: null, chips: loose })
    for (const s of bandSections) {
      const mine = chips.filter((c) => c.sectionId === s.id)
      if (mine.length) groups.push({ section: s, chips: mine })
    }
    clusters.push({ kind, groups, chips })
  }
  return {
    band,
    label: band === 'global' ? 'Global' : 'Session',
    clusters,
    chips: clusters.flatMap((c) => c.chips),
    inapplicable,
    sections: bandSections,
  }
}

export function planBar(
  all: readonly CustomCommand[],
  sections: readonly CommandSection[],
  caps: SessionCapabilities,
  configId?: string,
): BandPlan[] {
  const plans = [planBand('global', all, sections, caps)]
  // A session with no saved config has no Session band (Ask Conductor, a resumed folder).
  if (configId) plans.push(planBand('config', all, sections, caps, configId))
  return plans
}

/** The name of the mark before a shell cluster (Command buttons v1): the
 *  partner's cluster is Partner terminal, whichever partner each of its
 *  buttons types into (session's machine and this computer share it); a
 *  terminal-only tab's own shell is This terminal. */
export function clusterTitle(kind: ShellClusterKind): string {
  return kind === 'partner' ? 'Partner terminal' : PLACE_WORDS.thisTerminal
}

/** A chip's hover (Command buttons v1, question 8): on a far tab a command
 *  chip's place and nothing else (This computer, or the machine's name); no
 *  hover on a tab on this computer, nor for a prompt or a page. */
export function chipHover(cmd: CustomCommand, caps: SessionCapabilities): string | undefined {
  return chipPlaceWord(cmd, caps, effectiveKind(cmd, caps))
}

/** The one string a chip's menu header says (D4): its label, then a word for
 *  each fact, no sentence: its kind (Prompt, Command, Page), its place (the
 *  agent, This computer or the machine; a page's address), and where it
 *  shows; then the rest it holds. */
export function chipTitle(cmd: CustomCommand, caps: SessionCapabilities, sectionName?: string): string {
  const kind = effectiveKind(cmd, caps)
  const kindWord = kind === 'page' ? 'Page' : kind === 'shell' ? 'Command' : 'Prompt'
  const where = kind === 'page' ? (cmd.pageUrl ?? '') : tabPlaceWord(cmd, caps, kind)
  const parts = [`${cmd.label} — ${kindWord}`, where, showsInWord(cmd)]
  // A broadcast press goes to every open session, or the ones picked.
  if (isBroadcastButton(cmd)) parts.push('Send to all')
  if (sectionName) parts.push(sectionName)
  if (cmd.kind !== 'page' && cmd.defaultArgs?.length) parts.push(cmd.defaultArgs.join(' '))
  return parts.filter(Boolean).join(' · ')
}
