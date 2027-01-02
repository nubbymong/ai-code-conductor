/**
 * #399 (2.1.3-beta.16, plan section B4): a Global prompt button can send to
 * every open agent session, not only to the tab it was pressed in.
 *
 * A button's scope decides only where it SHOWS (Global: on every config's
 * bar); a press types into its own tab. A broadcast press hands the same text
 * to each open agent session through that session's own prompt path,
 * `pty.submitPrompt`, the path a single press already takes (#333): main types
 * it by one rule for every session, the agent's own submit rule and the "Type
 * it only" setting hold, and main decides per session whether it can take it
 * now. Main already takes any session's id there (pty-handlers.ts), so
 * nothing in main changes.
 *
 * The owner's answers (chat, 2026-11-23):
 *  - who: every open agent tab, SSH and background tabs included; never a
 *    terminal-only tab, Ask Conductor, a tab whose process has ended, or a tab
 *    whose last launch started nothing (`broadcastTargets`);
 *  - a tab that cannot take it: its own path decides, as a single press does,
 *    and the pressed tab shows one note with the count (`broadcastNote`);
 *  - which buttons: "Broadcasty should onlly be for simple prompts": a Global
 *    prompt for the agent with no arguments, no remembered Ctrl+click
 *    arguments and no secret (`broadcastBlocker`). Shell lines never go to
 *    every session: one press would run a command in every terminal.
 *
 * 2.1.3-beta.17, plan section C2: every broadcast press
 * asks first. A press of a button with the option, and a Shift+click on any
 * other simple Global prompt, open one chooser (command-bar/BroadcastChooser):
 * All, or the sessions the user ticks. The owner (chat, 2026-11-24): "when the
 * user clicks a broadcast button they should be given the option of all or
 * select session". The chooser lists `broadcastChoices`; its answer is
 * filtered again by `liveBroadcastPick` at the press, so a session that ended
 * while it was up gets nothing.
 *
 * 2.1.3-beta.21, plan block 7: any send-a-prompt button
 * that is not a broadcast button can go to all sessions once, from its
 * right-click menu ("Broadcast…"): the same chooser, send path and
 * note, by `oneOffBroadcastBlocker`, the rule below without its Global line.
 * The button's own option does not change.
 *
 * 2.1.3-beta.31: Announce sends a message written on the
 * spot, not a saved button, by the same chooser, send path and note
 * (`announcementText`, `ANNOUNCE_MAX_CODE_POINTS`). Its gate is "is there an
 * open agent session" (`broadcastTargets`), not "is this tab an agent", so it
 * works from a terminal-only tab too.
 *
 * 2.1.3-beta.32 (lane L19): the note is the tab's toast
 * (components/TabToast.tsx), in its words (lib/tab-toast-words.ts): "Sent to
 * 8 sessions" when every session took it, else how many did not get it and
 * why ("Not delivered to 2 sessions", "1 busy, 1 question on screen"), which
 * stays with Send again, to the sessions it can help, until it is answered
 * (`broadcastNote`, `resendIdsOf`).
 *
 * 2.1.3-beta.42 (lane ASKS41, #819): a broadcast goes to all, local or remote
 * sessions. A session is REMOTE when its agent runs on another machine
 * (`sessionCapabilities(s).mainRunsOn`, the reading the chooser's machine badge
 * already uses), LOCAL otherwise: `sessionSide` is the one place that says it,
 * and every other rule below asks it. The side only picks which sessions get a
 * broadcast: what a session receives, and how, is the same for both (the
 * owner, 2026-12-20: a remote session does exactly what a local one does).
 * A saved button names its side in `broadcastTo` (`savedBroadcastSide`); the
 * answer is filtered again at the press by the sessions picked AND the side
 * chosen (`liveBroadcastPick`), so a session that changed side or ended in
 * between gets nothing, and a side is never widened to all.
 *
 * 2.1.3-beta.42 (#853): a session whose assistant takes no text just now
 * (its turn runs, and this text cannot go into it) keeps the text and sends it
 * when the turn ends. It is not a miss: it is counted as waiting, what the
 * other sessions did is said at once, and the whole count is said again once
 * every session has answered (`broadcastPrompt`'s `later`).
 *
 * No React and no store here, so the rules are testable on their own.
 */
import type { Session } from '../stores/sessionStore'
import type { CustomCommand } from '../stores/commandStore'
import type { PromptButtonResult, SubmitNotSentWhy } from '../../shared/types'
import { claudeNotReadyWhyOf, type ClaudeNotReadyWhy } from '../../shared/claude-screen'
import { sessionCapabilities } from './session-capabilities'
import {
  RESENDABLE_CAUSES, TOAST_WORDS, alreadySent, missHint, notDeliveredTo, notDeliveredToName, sessionsWord, sentAndTyped, sentTo, someSentWithout, typedInto, waitingFor, waitingForMany,
  type MissCause, type ToastTone,
} from './tab-toast-words'
import { PROVIDER_NAMES } from '../provider-names'
import { SHOWS_IN_WORDS } from './shows-in-words'
import { tabMachine, type WhereTab } from '../utils/tabWhere'
import type { HostMachineRef } from '../utils/hostAccounts'
import { stripSpoofableText } from '../../shared/safe-text'

/** The option's name in the button's edit dialog (the row's name, since
 *  2.1.3-beta.42: it was "Send to every open session"). */
export const BROADCAST_OPTION_LABEL = 'Broadcast'

/** What the pill on a broadcast button says to a tooltip and a screen reader:
 *  a press asks, All or the sessions you pick (#413). */
export const BROADCAST_PILL_LABEL = 'Sends to every open session, or the ones you pick'

/** The same for a button saved for one side (#819): on this computer, or on
 *  another machine. */
export function broadcastPillLabel(side: BroadcastSide): string {
  return side === 'local' ? 'Sends to every open session on this computer, or the ones you pick'
    : side === 'remote' ? 'Sends to every open session on another machine, or the ones you pick'
      : BROADCAST_PILL_LABEL
}

/** The fields of a session that decide whether a broadcast reaches it. */
export type BroadcastSession = Pick<Session, 'id' | 'provider' | 'sessionType' | 'shellOnly' | 'configId' | 'sshConfig' | 'kind' | 'ptyExited' | 'neverStarted'>

/**
 * Whether a broadcast reaches this session: an open agent tab, local or SSH,
 * shown or in the background. Not a terminal-only tab (its main pane is a
 * shell: the add-account and install tabs are too), not Ask Conductor (a help
 * session, not a workspace), not a tab whose process ended (`ptyExited`), not
 * a tab whose last launch started nothing (`neverStarted`).
 */
export function isBroadcastTarget(session: BroadcastSession): boolean {
  if (session.ptyExited || session.neverStarted) return false
  const caps = sessionCapabilities(session)
  return caps.agent !== null && !caps.isAsk
}

/** The sessions one broadcast press goes to, by id, in tab order, each once. */
export function broadcastTargets(sessions: readonly BroadcastSession[]): string[] {
  const seen = new Set<string>()
  const ids: string[] = []
  for (const s of sessions) {
    if (!s || typeof s.id !== 'string' || seen.has(s.id) || !isBroadcastTarget(s)) continue
    seen.add(s.id)
    ids.push(s.id)
  }
  return ids
}

/** Which sessions a broadcast covers: every one, the ones whose agent runs on
 *  this computer, or the ones whose agent runs on another machine. */
export type BroadcastSide = 'all' | 'local' | 'remote'

/** The sides, in the order the switch draws them. */
export const BROADCAST_SIDES: readonly BroadcastSide[] = Object.freeze(['all', 'local', 'remote'] as const)

/** The two halves a session is on. */
export type SessionSide = Exclude<BroadcastSide, 'all'>

/** The side words, as the switch and the button dialog say them. */
export const BROADCAST_SIDE_WORDS: Readonly<Record<BroadcastSide, string>> = Object.freeze({ all: 'All', local: 'Local', remote: 'Remote' })

/** The side a session is on: where its agent runs. THE one place that says it:
 *  nothing else decides local or remote for a broadcast. */
export function sessionSide(session: Pick<BroadcastSession, 'provider' | 'sessionType' | 'shellOnly' | 'configId' | 'sshConfig' | 'kind'>): SessionSide {
  return sessionCapabilities(session).mainRunsOn
}

/** Whether `side` covers a session on `on`. */
function covers(side: BroadcastSide, on: SessionSide): boolean {
  return side === 'all' || side === on
}

/** The sessions one broadcast press goes to on `side`, by id, in tab order,
 *  each once: `broadcastTargets` kept to the side. */
export function broadcastTargetsOn(sessions: readonly BroadcastSession[], side: BroadcastSide): string[] {
  const byId = new Map<string, BroadcastSession>()
  for (const s of sessions) if (s && typeof s.id === 'string' && !byId.has(s.id)) byId.set(s.id, s)
  return broadcastTargets(sessions).filter((id) => covers(side, sessionSide(byId.get(id)!)))
}

/** How many sessions each side covers now. `listed`: only those the chooser
 *  listed when it opened, so a tab opened since is not counted. */
export function broadcastCounts(sessions: readonly BroadcastSession[], listed?: readonly string[]): Record<BroadcastSide, number> {
  const wanted = listed ? new Set(listed) : null
  const byId = new Map<string, BroadcastSession>()
  for (const s of sessions) if (s && typeof s.id === 'string' && !byId.has(s.id)) byId.set(s.id, s)
  const counts: Record<BroadcastSide, number> = { all: 0, local: 0, remote: 0 }
  for (const id of broadcastTargets(sessions)) {
    if (wanted && !wanted.has(id)) continue
    counts.all += 1
    counts[sessionSide(byId.get(id)!)] += 1
  }
  return counts
}

/** #413: one line of the broadcast chooser's list. */
export interface BroadcastChoice {
  id: string
  /** The tab's name, as the tab strip shows it: its work name, else its config's. */
  name: string
  /** What the session's agent is called on screen (provider-names.ts). */
  agent: string
  /** The machine an SSH session runs on, by the name the user gave it (else
   *  its address), or null for a session on this computer. */
  machine: string | null
  /** Which side the session is on (`sessionSide`). */
  side: SessionSide
}

/** The fields of a session the chooser shows. */
export type BroadcastChoiceSession = BroadcastSession & Partial<Pick<Session, 'label' | 'customName' | 'remoteDid'>>

/**
 * #413: the chooser's list. Of the sessions it listed when it opened
 * (`listed`), those a broadcast still reaches now, in tab order, each once. A
 * session that ends while the chooser is up drops out of it; one opened since
 * is not added, so All answers what the chooser showed. A terminal-only tab,
 * Ask Conductor and an ended tab are never listed (`isBroadcastTarget`).
 * #819: a session on another machine is named by the machine's own name, the
 * name the user gave it, as the Memory page and the Transcripts button name it
 * (`tabMachine`); the address only for a machine not added.
 */
export function broadcastChoices(sessions: readonly BroadcastChoiceSession[], listed: readonly string[], machines: readonly HostMachineRef[] = []): BroadcastChoice[] {
  const wanted = new Set(listed)
  const byId = new Map<string, BroadcastChoiceSession>()
  for (const s of sessions) if (s && typeof s.id === 'string' && !byId.has(s.id)) byId.set(s.id, s)
  const choices: BroadcastChoice[] = []
  for (const id of broadcastTargets(sessions)) {
    const s = byId.get(id)
    if (!s || !wanted.has(id)) continue
    const caps = sessionCapabilities(s)
    choices.push({
      id,
      name: s.customName?.trim() || s.label || id,
      agent: caps.agent ? PROVIDER_NAMES[caps.agent] : '',
      machine: caps.mainRunsOn === 'remote' ? (stripSpoofableText(tabMachine(s as unknown as WhereTab, machines), 120) || 'SSH') : null,
      side: caps.mainRunsOn,
    })
  }
  return choices
}

/** The rows of the chooser's list that `side` covers, in the order given. */
export function choicesOnSide(choices: readonly BroadcastChoice[], side: BroadcastSide): BroadcastChoice[] {
  return choices.filter((c) => covers(side, c.side))
}

/**
 * #413, design point 1 (put to the owner 2026-11-24; built on its default
 * until answered): Choose sessions starts with every listed session ticked,
 * so a pick is "untick the ones to skip". Design point 2 (the same, its
 * default): every press starts here; a button keeps no pick from its last
 * press.
 */
export function chooserStartPick(listed: readonly string[]): string[] {
  return [...listed]
}

/**
 * #413: the sessions a chooser's answer goes to, read at the press: of the
 * ids picked, those a broadcast still reaches now, in tab order, each once.
 * A session that ended, or stopped being an agent tab, while the chooser was
 * up gets nothing. #819: nor does one that is no longer on the side chosen
 * (`side`, All when none is given): the side is read again here, never taken
 * from the answer alone.
 */
export function liveBroadcastPick(sessions: readonly BroadcastSession[], picked: readonly string[], side: BroadcastSide = 'all'): string[] {
  const wanted = new Set(picked)
  return broadcastTargetsOn(sessions, side).filter((id) => wanted.has(id))
}

/** The fields of a button that decide whether it can go to every session. */
export type BroadcastFields = Pick<CustomCommand, 'scope' | 'kind' | 'target' | 'defaultArgs' | 'lastCustomArgs' | 'hasSecretArg'>

const NOT_A_PROMPT = 'Only a prompt can go to every open session.'
const NOT_GLOBAL = `Only a button that shows in ${SHOWS_IN_WORDS.global} can go to every open session.`
const HAS_ARGUMENTS = 'Only a prompt with no arguments can go to every open session.'

/** The reasons broadcastBlocker gives, by name, so a caller that says one
 *  in its own words (the button dialog's one-to-three-word refusal) keys on
 *  the reason, not on its sentence's wording. */
export const BROADCAST_BLOCKED = Object.freeze({ notAPrompt: NOT_A_PROMPT, notGlobal: NOT_GLOBAL, hasArguments: HAS_ARGUMENTS } as const)
export type BroadcastBlocked = (typeof BROADCAST_BLOCKED)[keyof typeof BROADCAST_BLOCKED]

/** Broadcast's refusal in words, by the reason broadcastBlocker names (its
 *  sentence is the hover): the button dialog's hint and the right-click menu's
 *  refused item say it in these words, once. Keyed on the reason, never on its
 *  wording. */
export const BROADCAST_WHY: Readonly<Record<BroadcastBlocked, string>> = Object.freeze({
  [BROADCAST_BLOCKED.notAPrompt]: 'Prompt only',
  [BROADCAST_BLOCKED.notGlobal]: SHOWS_IN_WORDS.globalOnly,
  // A state, not a requirement: it sits under Broadcast… beside
  // a live Run with arguments…, where No arguments would read as untrue.
  [BROADCAST_BLOCKED.hasArguments]: 'Has arguments',
})

/** A prompt for the agent. An old record with no stored kind is one unless
 *  it aims at the partner shell or carries a secret, as layout.ts's
 *  effectiveKind reads it on a Global button, or on any button in an agent
 *  session. */
function isAgentPrompt(cmd: BroadcastFields): boolean {
  const prompt = cmd.kind ? cmd.kind === 'prompt' : !cmd.hasSecretArg
  return prompt && cmd.target !== 'partner'
}

/** Arguments, remembered Ctrl+click arguments, or a secret argument. */
function hasArguments(cmd: BroadcastFields): boolean {
  return !!(cmd.hasSecretArg || cmd.defaultArgs?.length || cmd.lastCustomArgs?.length)
}

/**
 * Why this button cannot go to every open session, in one line for the edit
 * dialog, or null when it can. Only a simple prompt can (#399 Q4): a prompt
 * for the agent (isAgentPrompt), shown on every config's bar, with no
 * arguments, no remembered Ctrl+click arguments and no secret argument.
 */
export function broadcastBlocker(cmd: BroadcastFields): BroadcastBlocked | null {
  if (!isAgentPrompt(cmd)) return NOT_A_PROMPT
  if (cmd.scope !== 'global') return NOT_GLOBAL
  if (hasArguments(cmd)) return HAS_ARGUMENTS
  return null
}

/**
 * 2.1.3-beta.21, plan block 7: why this button's prompt
 * cannot go to all sessions ONCE, from its right-click menu's "Broadcast…",
 * or null when it can. broadcastBlocker without its Global line,
 * so a Session prompt can go too: nothing is stored, and the bar the button
 * shows on does not change. The button's own option is neither read nor
 * changed here.
 */
export function oneOffBroadcastBlocker(cmd: BroadcastFields): BroadcastBlocked | null {
  if (!isAgentPrompt(cmd)) return NOT_A_PROMPT
  if (hasArguments(cmd)) return HAS_ARGUMENTS
  return null
}

/** #819: the side a saved button sends to, read off the record as it is on
 *  disk (`broadcastTo`): Local or Remote when the button names it, else All,
 *  for any other value, for a button saved before, and for a button that does
 *  not broadcast (a record with the option off, or that is no longer a simple
 *  prompt, is not read). A press never writes it back. */
export function savedBroadcastSide(cmd: BroadcastFields & Pick<CustomCommand, 'broadcast'> & { broadcastTo?: unknown }): BroadcastSide {
  if (!isBroadcastButton(cmd)) return 'all'
  return cmd.broadcastTo === 'local' || cmd.broadcastTo === 'remote' ? cmd.broadcastTo : 'all'
}

/** Whether a plain press of this button is a broadcast press (it asks, All or
 *  the sessions picked: #413): its option is on and it is a simple prompt. A
 *  record that has the option but is no longer one (hand-edited, say)
 *  presses as a single button. */
export function isBroadcastButton(cmd: BroadcastFields & Pick<CustomCommand, 'broadcast'>): boolean {
  return cmd.broadcast === true && broadcastBlocker(cmd) === null
}

/** What one broadcast press did, counted from each session's own answer. */
export interface BroadcastTally {
  /** The sessions the press went to. */
  total: number
  /** Typed and submitted. */
  sent: number
  /** Typed and left in the prompt: the "Type it only" setting, or a text that
   *  session's prompt cannot take. */
  typed: number
  /** Nothing typed because the same text had just gone to it (main drops a
   *  repeat within 300 ms). */
  repeats: number
  /** Plan D24: of those `sent`, the sessions whose prompt
   *  could not take some of the text's characters (an emoji, say) and was
   *  sent the rest without them. */
  leftOut: number
  /** The most characters one of those sessions left out. */
  leftOutChars: number
  /** Lane L18's hand-over: of those that got nothing, how
   *  many for each cause, by each answer's reason and, for a screen that was
   *  not the prompt, its why word (`missCauseOf`): a question on the screen,
   *  the prompt not found and vim mode are counted apart from busy and
   *  ended. */
  /** `maybe-sent` is there only once a session's answer was that. */
  missed: Record<Exclude<MissCause, 'maybe-sent'>, number> & { 'maybe-sent'?: number }
  /** The sessions that got nothing, each with its cause, in the order sent:
   *  Send again reaches those whose cause it can change (`resendIdsOf`). */
  misses: BroadcastMiss[]
  /** #853: the sessions whose text waits for their turn to end. */
  waits: string[]
}

/** What a session has answered so far: its answer, or that it waits. */
export type BroadcastAnswer = PromptButtonResult | 'waiting'

/** #853: one broadcast, session by session. Send again writes its answers into
 *  the same record; its toast is its own (`origin`), and `told` is what that
 *  last said. */
export interface Broadcast { origin: string; answers: Map<string, BroadcastAnswer>; told: string }
let broadcasts = 0
export const newBroadcast = (): Broadcast => ({ origin: `broadcast:${++broadcasts}`, answers: new Map(), told: '' })

/** One session that got nothing, and why. */
export interface BroadcastMiss {
  id: string
  cause: MissCause
}

/** No session missed yet. */
const noMisses = (): BroadcastTally['missed'] => ({
  busy: 0, working: 0, ended: 0, question: 0, list: 0, 'not-found': 0, starting: 0, 'vim-mode': 0, 'scrolled-back': 0, 'text-at-prompt': 0, 'too-tall': 0, 'not-drawn': 0, refused: 0,
})

/** #853: what was in the way of a text not sent, by the why word of a
 *  session that takes a text into a running turn. */
const WHY_CAUSE: Readonly<Record<SubmitNotSentWhy, MissCause>> = {
  working: 'working', 'text-at-prompt': 'text-at-prompt', starting: 'starting', list: 'list', 'no-prompt': 'not-found',
}

/** The why word of an answer, or null for none this window knows. */
export function submitNotSentWhyOf(result: unknown): SubmitNotSentWhy | null {
  const why = !!result && typeof result === 'object' ? (result as { why?: unknown }).why : null
  return typeof why === 'string' && Object.prototype.hasOwnProperty.call(WHY_CAUSE, why) ? why as SubmitNotSentWhy : null
}

/** A Claude Code screen that was not its prompt, by its why word. */
const SCREEN_CAUSE: Readonly<Record<ClaudeNotReadyWhy, MissCause>> = {
  'blocking-words': 'question',
  'blocking-row': 'question',
  'no-rows': 'not-found',
  'no-prompt-box': 'not-found',
  'footer-too-tall': 'not-found',
  'not-footer-row': 'not-found',
  'vim-mode': 'vim-mode',
  'scrolled-back': 'scrolled-back',
  busy: 'busy',
  'text-at-prompt': 'text-at-prompt',
}

/** Why a session got nothing, by its answer, or null for an answer that
 *  typed or sent (a repeat dropped is not a miss either). An answer the bar
 *  cannot read is the session gone, as a single press reads a failed bridge.
 *  A screen that was not the prompt with no why word (another harness's
 *  answer) is a question on the screen, as a single press says. */
export function missCauseOf(result: PromptButtonResult): MissCause | null {
  if (result && (result.outcome === 'sent' || result.outcome === 'typed' || result.outcome === 'dropped')) return null
  if (!result || result.outcome !== 'not-sent') return 'ended'
  // Written before the answer: whatever stopped it, it may be there already.
  if (result.typed === true) return 'maybe-sent'
  switch (result.reason) {
    case 'busy-timeout': {
      const why = submitNotSentWhyOf(result)
      return why ? WHY_CAUSE[why] : 'busy'
    }
    case 'session-gone': return 'ended'
    case 'prompt-on-screen': {
      const why = claudeNotReadyWhyOf((result as { why?: unknown }).why)
      return why ? SCREEN_CAUSE[why] : 'question'
    }
    // Each named as it is (review MINOR, fix round 1): a text too tall for
    // the prompt, and one the app could not read back in it, are not a text
    // main refused.
    case 'too-tall': return 'too-tall'
    case 'not-drawn': return 'not-drawn'
    case 'refused-text': return 'refused'
    default: return 'ended'
  }
}

/**
 * 2.1.3-beta.31, plan D24: how many characters a session
 * was sent the text without, because its prompt could not take them (an
 * emoji, say), from main's answer; 0 for none. Main's prompt door counts them
 * on a sent answer (`leftOut`) for a harness whose prompt drops them; the
 * shared answer type names no count, so it is read here, and anything but a
 * whole positive number is none.
 */
export function leftOutOf(result: PromptButtonResult): number {
  if (!result || typeof result !== 'object' || result.outcome !== 'sent' || !('leftOut' in result)) return 0
  const n = (result as { leftOut?: unknown }).leftOut
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0
}

/** Count each session's answer. An answer the bar cannot read counts as the
 *  session gone, as a single press reads a failed bridge. `ids`: the session
 *  each answer is from, in the same order, for `misses`. */
export function tallyBroadcast(results: readonly BroadcastAnswer[], ids: readonly string[] = []): BroadcastTally {
  const t: BroadcastTally = { total: results.length, sent: 0, typed: 0, repeats: 0, leftOut: 0, leftOutChars: 0, missed: noMisses(), misses: [], waits: [] }
  results.forEach((r, i) => {
    if (r === 'waiting') { t.waits.push(ids[i] ?? ''); return }
    const cause = missCauseOf(r)
    if (cause !== null) {
      t.missed[cause] = (t.missed[cause] ?? 0) + 1
      if (ids[i] !== undefined) t.misses.push({ id: ids[i], cause })
      return
    }
    if (r.outcome === 'sent') {
      t.sent += 1
      const n = leftOutOf(r)
      if (n > 0) { t.leftOut += 1; t.leftOutChars = Math.max(t.leftOutChars, n) }
    } else if (r.outcome === 'typed') t.typed += 1
    else t.repeats += 1
  })
  return t
}

/** The sessions Send again reaches: those that missed for a cause an answer
 *  on their screen can change (tab-toast-words RESENDABLE_CAUSES), each once,
 *  in the order sent. An ended session, a text refused or too tall, and a
 *  prompt the app could not read back are not sent again. */
export function resendIdsOf(t: Pick<BroadcastTally, 'misses'>): string[] {
  return [...new Set(t.misses.filter((m) => RESENDABLE_CAUSES.has(m.cause)).map((m) => m.id))]
}

/** A broadcast's note, as the toast draws it. */
export interface BroadcastNote {
  text: string
  /** The few words after its hairline. */
  hint?: string
  tone: ToastTone
}

/** How many sessions got nothing. */
export function missedCount(t: Pick<BroadcastTally, 'missed'>): number {
  return Object.values(t.missed).reduce((a, b) => a + (b ?? 0), 0)
}

/** The general word for the assistants of sessions that do not all run one. */
export const ANY_AGENTS = 'agents'

/** #853: the assistant the waiting sessions run, by its name, or "agents"
 *  where they are not all the same one. */
export function waitingName(sessions: readonly BroadcastSession[], ids: readonly string[]): string {
  const names = new Set<string>()
  for (const s of sessions) {
    const agent = s && ids.includes(s.id) ? sessionCapabilities(s).agent : null
    if (agent) names.add(PROVIDER_NAMES[agent])
  }
  return names.size === 1 ? [...names][0]! : ANY_AGENTS
}

/** #888: the name on the tab of the one session a send did not reach, or none where it was not exactly one (one that
 *  may already have it is not counted) or the session is gone from the list. */
export function loneMissName(sessions: readonly BroadcastChoiceSession[], t: Pick<BroadcastTally, 'misses'>): string | undefined {
  const none = t.misses.filter((m) => m.cause !== 'maybe-sent')
  if (none.length !== 1) return undefined
  const s = sessions.find((x) => x.id === none[0]!.id)
  return s?.customName?.trim() || s?.label || undefined
}

/**
 * The one note the pressed tab shows (#399 Q3), in the toast's words.
 * Every session took it: "Sent to 8 sessions" (tone ok),
 * "Typed into 2 sessions" under "Type it only", with a few words beside it
 * for sessions sent it without characters their prompt could not take (plan
 * D24: "1 sent without 1 character") or that had just been sent it ("1
 * already sent"). A session got nothing: how many did not get it, as a
 * count ("Not delivered to 3 sessions"), and each cause apart ("1 busy, 1
 * question on screen"), with plan D24's "1 sent without 2 characters" for
 * the ones that did get it without some (review MINOR, fix round 1: it was
 * dropped whenever one missed). Tone needs when Send again can help one of
 * them (RESENDABLE_CAUSES), else error: nothing on their screens can change
 * it. No session to send to: "No open agent session". Null when there is
 * nothing to say: every session dropped the press as a repeat, as a single
 * press says nothing then. #853: while a session's text waits for its turn
 * to end, "Waiting for <name>" with what the others did beside it, or, beside
 * a miss, how many wait. `name`: the waiting sessions' assistant.
 * `missedName` (#888, loneMissName): the one session that got nothing, named
 * in place of the count.
 */
export function broadcastNote(t: BroadcastTally, name = 'agents', missedName?: string): BroadcastNote | null {
  if (t.total === 0) return { text: TOAST_WORDS.noSession, tone: 'info' }
  if (t.repeats === t.total) return null
  const missed = missedCount(t)
  const waiting = t.waits.length
  if (missed > 0) {
    const hint = [missHint(t.missed)]
    if (waiting) hint.push(`${waiting} waiting`)
    if (t.leftOut) hint.push(someSentWithout(t.leftOut, t.leftOutChars))
    const resendable = (Object.keys(t.missed) as MissCause[]).some((c) => (t.missed[c] ?? 0) > 0 && RESENDABLE_CAUSES.has(c))
    // A session that may already have it is not one it was "not delivered" to.
    const none = missed - (t.missed['maybe-sent'] ?? 0)
    if (none === 0 && !waiting && !t.leftOut) return { text: TOAST_WORDS.mayBeSent, hint: sessionsWord(missed), tone: 'error' }
    const notReached = none === 1 && missedName ? notDeliveredToName(missedName) : notDeliveredTo(none)
    return { text: none === 0 ? TOAST_WORDS.mayBeSent : notReached, hint: hint.join(', '), tone: resendable ? 'needs' : 'error' }
  }
  if (waiting) {
    const done: string[] = []
    if (t.sent) done.push(`${t.sent} sent`)
    if (t.typed) done.push(`${t.typed} typed`)
    const words = waiting === 1 ? waitingFor(name) : waitingForMany(waiting, name)
    return done.length ? { text: words, hint: done.join(', '), tone: 'info' } : { text: words, tone: 'info' }
  }
  const text = t.sent > 0 && t.typed > 0 ? sentAndTyped(t.sent, t.typed) : t.typed > 0 ? typedInto(t.typed) : sentTo(t.sent)
  const beside: string[] = []
  if (t.leftOut) beside.push(someSentWithout(t.leftOut, t.leftOutChars))
  if (t.repeats) beside.push(alreadySent(t.repeats))
  return beside.length ? { text, hint: beside.join(', '), tone: 'ok' } : { text, tone: 'ok' }
}

/**
 * Change 2: the most an announcement holds, in code
 * points: the most main's prompt door (src/main/session-input/index.ts)
 * takes for one press of any agent session, which a unit test keeps equal
 * to this, so no session refuses one for its length.
 */
export const ANNOUNCE_MAX_CODE_POINTS = 8000

/** `text` cut to ANNOUNCE_MAX_CODE_POINTS code points (a pair of UTF-16
 *  units that makes one character is never split). */
export function capAnnouncement(text: string): string {
  const points = [...text]
  return points.length <= ANNOUNCE_MAX_CODE_POINTS ? text : points.slice(0, ANNOUNCE_MAX_CODE_POINTS).join('')
}

/** Whether a UTF-16 unit is a control character an announcement never
 *  carries: C0 but the line feed and the tab, DEL, and C1. */
function droppedControl(c: number): boolean {
  return (c < 0x20 && c !== 0x0a && c !== 0x09) || (c >= 0x7f && c <= 0x9f)
}

/** What an announcement sends: the draft within the cap, its line breaks as
 *  line feeds (a CRLF or a lone CR becomes one), every other control
 *  character dropped (plan section 7, A11: the escape character with them,
 *  so no sequence inside a message can reach a terminal as keys, in any
 *  harness), and its leading and trailing blank lines and its trailing spaces
 *  dropped (a last Enter's line break is not a line of the message, nor is a
 *  first one; the first line's own indent stays); null while there is nothing
 *  but white space, when it cannot be sent. */
export function announcementText(draft: string): string | null {
  const lines = capAnnouncement(draft).replace(/\r\n?/g, '\n')
  let clean = ''
  for (let i = 0; i < lines.length; i++) if (!droppedControl(lines.charCodeAt(i))) clean += lines[i]
  const text = clean.replace(/^(?:[^\S\n]*\n)+/, '').replace(/\s+$/, '')
  return text.trim() === '' ? null : text
}

/** Main's prompt path for one session, as the preload exposes it. */
export type SubmitPrompt = (args: { sessionId: string; text: string }, onWaiting?: () => void) => Promise<PromptButtonResult>

const GONE: PromptButtonResult = { outcome: 'not-sent', reason: 'session-gone' }

/**
 * Send `text` to each session once, through `submit` (main's prompt path), all
 * at once: main keeps one queue per session, so one busy session holds up only
 * itself. `before` runs for each session just before its send (the bar drops
 * the wheel's tmux scrollback belief there: main leaves copy-mode itself).
 * Answers with the count of what each session's own path did. #853: with
 * `later`, a session whose text waits for its turn to end is counted as
 * waiting at once, and `later` gets the whole count when every one has
 * answered; without it the answer waits for them all. Both counts are read
 * from `answers`, the broadcast's record, as it is then.
 */
export async function broadcastPrompt(
  text: string,
  sessionIds: readonly string[],
  submit: SubmitPrompt,
  before?: (sessionId: string) => void,
  later?: (tally: BroadcastTally) => void,
  answers: Map<string, BroadcastAnswer> = new Map(),
): Promise<BroadcastTally> {
  const ids = Array.from(new Set(sessionIds))
  const tally = (): BroadcastTally => tallyBroadcast([...answers.values()], [...answers.keys()])
  const sends = ids.map((sessionId) => {
    answers.set(sessionId, 'waiting')
    let waits = (): void => {}
    const waiting = new Promise<'waiting'>((resolve) => { waits = () => resolve('waiting') })
    let answer: Promise<PromptButtonResult>
    try {
      before?.(sessionId)
      answer = Promise.resolve(later ? submit({ sessionId, text }, waits) : submit({ sessionId, text })).catch(() => GONE)
    } catch {
      answer = Promise.resolve(GONE)
    }
    void answer.then((a) => answers.set(sessionId, a))
    return { answer, first: Promise.race<BroadcastAnswer>([answer, waiting]) }
  })
  await Promise.all(sends.map((s) => s.first))
  const now = tally()
  if (later && now.waits.length) void Promise.all(sends.map((s) => s.answer)).then(() => later(tally()))
  return now
}
