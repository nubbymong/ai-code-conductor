import { useCallback } from 'react'
import { create } from 'zustand'
import { Session, useSessionStore } from '../stores/sessionStore'
import { persistLastUsedAccount, persistSessionProviderAccount } from '../session-persistence'
import { useRestartSession, type RestartOptions } from './useRestartSession'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { isAccountActive } from '../../shared/account-types'
import { stripSpoofableText } from '../../shared/safe-text'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useLaunchAckStore } from '../stores/launchAckStore'
import { sessionProviderAccount } from '../utils/accountChip'
import { noteSwitchOrigin, switchOrigin, forgetSwitchOrigin } from '../utils/switchOrigin'
import { useThroughHelper } from './useThroughHelper'
import { isHelperTab } from '../utils/sessionLaunch'
import { helperSwitchAsks, switchHelperTabAccount } from '../utils/helperSwitch'
import { markRestarting, useTabLinkStore } from '../stores/tabLinkStore'
import { tabStanding } from '../stores/reachStore'
import { endedAtLimit, useActiveStore } from '../stores/activeStore'
import { atWork, readSign, SIGN_READ_MS, type SessionSign } from '../lib/sessionSign'
import { forgetConfigAccount, useConfigAccountsStore } from '../stores/configAccountsStore'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { tryGetRendererProvider } from '../providers/core'

/**
 * Guard for the mid-session account switch. A switch is only meaningful when
 * the chosen profile differs from the session's current one. `undefined` on
 * either side means "the default account" (no CLAUDE_CONFIG_DIR profile), so
 * undefined<->undefined is a no-op, and a real id replacing undefined (or
 * vice-versa) is a genuine switch.
 */
export function shouldSwitch(
  current: string | undefined,
  next: string | undefined,
): boolean {
  return (current ?? undefined) !== (next ?? undefined)
}

/** Sessions whose new account (P3.6) is still being saved: a second pick
 *  meanwhile is ignored. The guard ends as the restart begins; a pick after
 *  that is a switch of its own. */
const switching = new Set<string>()

/** A tab's restart, as useRestartSession gives it. */
type Restart = (overrides?: Partial<Session>, options?: RestartOptions) => boolean

/** A switch's restart as the app shows it (2.1.3-beta.44): the tab's status
 *  line reads restarting until the new run answers, and a new conversation
 *  reads 0 until its first figures. What the restart does is unchanged. */
function shownRestart(sessionId: string, restart: Restart): Restart {
  return (...args) => {
    const went = restart(...args)
    if (went) {
      markRestarting(sessionId)
      if (args[1]?.freshConversation === true) useSessionStore.getState().updateSession(sessionId, { contextPercent: 0, inputTokens: 0 })
    }
    return went
  }
}

/** A Claude Code session (not a terminal): the one kind whose screen may
 *  show Claude Code's "This session belongs to another account" prompt, and
 *  whose card and tab carry Claude Code's own marks. The switch itself asks
 *  what kind of account the tab's package has (switchesProfiles). */
export function isClaudeCodeTab(session: Pick<Session, 'provider' | 'shellOnly'> | null | undefined): boolean {
  return !!session && !session.shellOnly && (session.provider ?? 'claude') === 'claude'
}

/** Whether this tab's switch is between account profiles (Claude Code's);
 *  otherwise it is between its provider's accounts in the app's list. */
function switchesProfiles(session: Pick<Session, 'provider' | 'shellOnly'>): boolean {
  return !session.shellOnly && !!tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)?.accountProfiles
}

/** An account as the switch's dialog and notes name it (a profile id;
 *  undefined: the default account). */
export function claudeAccountName(profileId: string | undefined): string {
  if (!profileId) return 'the default account'
  const p = useAccountProfilesStore.getState().profiles.find((x) => x.id === profileId)
  // The user's own text: no direction or control characters reach the words.
  const name = stripSpoofableText(p?.name ?? '', 120).trim() || stripSpoofableText(p?.accountEmail ?? '', 120).trim()
  return name || 'the other account'
}

/**
 * L5.1: the question a Switch Account asks before anything
 * is killed, for a Claude Code tab that is on a conversation: carry the
 * conversation to the other account, or start a new one there. `proceed`
 * runs the switch the way the hook that asked would have (its own restart),
 * carrying the conversation or not; Cancel (`clear`) changes nothing. One
 * question at a time; none is remembered (plan D23).
 */
export interface SwitchChoiceRequest {
  sessionId: string
  /** The account it would switch to, by its profile id (undefined: the
   *  default account): the question's dot is looked up by it, since two
   *  accounts can share a name. */
  toId?: string
  /** Asked once a sign-in the list started ended: the status line says where it goes. */
  afterSignIn?: true
  proceed: (carry: boolean) => void
}

/** 2.1.3-beta.44: the question before a switch ends running work, or the
 *  assistant's own open question: the state's chips, and the switch it asked
 *  about. The list's one panel draws it, with what happens to the
 *  conversation beside it (`talk`). */
export interface SwitchWorkQuestion {
  sessionId: string
  /** The assistant's open question is the only sign: the panel says so. */
  questionOnly?: true
  /** How many background tasks it keeps running. */
  background?: number
  /** The account it would switch to. */
  toId?: string
  /** As SwitchChoiceRequest's. */
  afterSignIn?: true
  /** Whether the switch also asks what happens to the conversation (absent:
   *  still being read). */
  talk?: boolean
  /** The work ended while the question stood: its part about the work went. */
  ended?: true
  /** Going on without the conversation's answer may still ask about it. */
  asks?: true
  /** The turn ended because the account ran out, and more than a shell or a
   *  monitor runs: going at once is what the panel offers first. */
  ranOut?: true
  /** Runs the switch; `carry`: the conversation's answer, given with this one. */
  go: (carry?: boolean) => void
}

interface SwitchChoiceState {
  request: SwitchChoiceRequest | null
  ask: (request: SwitchChoiceRequest) => void
  clear: () => void
  work: SwitchWorkQuestion | null
  /** The tabs whose switch waits for their work to end, each with the account
   *  it goes to ('': the default account). */
  waiting: Readonly<Record<string, string>>
  /** By tab: what its waiting switch waits for, as last read. */
  waitingFor: Readonly<Record<string, SwitchHold>>
}

/** What a waiting switch waits for: how many background tasks, a turn, an open question, a link that is not up, or the
 *  question of another tab's switch. */
export type SwitchHold = number | 'turn' | 'question' | 'link' | 'switch'

export const useSwitchChoiceStore = create<SwitchChoiceState>((set) => ({
  request: null,
  ask: (request) => set({ request }),
  clear: () => set({ request: null }),
  work: null,
  waiting: {},
  waitingFor: {},
}))

// 2.1.3-beta.44: while a tab's turn runs, or its assistant keeps background
// work running, a switch of account asks first: Wait for it, Switch now or
// Cancel. A wait is held in memory only: closing the tab, or the app, ends it.
// What runs in a tab is read by the one reader Restart's warning uses
// (lib/sessionSign.ts), so which assistant keeps background work is its
// package's word.

const waits = new Map<string, { timer: ReturnType<typeof setInterval>; go: () => void }>()
/** Sessions whose "is it on a conversation?" read is out, each with that read:
 *  it resolves once its answer has been acted on. */
const reading = new Map<string, Promise<void>>()

/** The tab's wait ends and nothing switches. */
export function cancelSwitchWait(sessionId: string): void {
  clearInterval(waits.get(sessionId)?.timer)
  waits.delete(sessionId)
  useSwitchChoiceStore.setState((s) => {
    const waiting = { ...s.waiting }
    delete waiting[sessionId]
    const waitingFor = { ...s.waitingFor }
    delete waitingFor[sessionId]
    return { waiting, waitingFor }
  })
}

/** "Switch now" of a switch that waits: it goes at once, with the answer it was given. One never asked about the
 *  tab's conversation asks then: the answer resolves once what it asks is up, which a read of the conversation
 *  comes before. */
export function goWaitingSwitch(sessionId: string): Promise<void> {
  const go = waits.get(sessionId)?.go
  cancelSwitchWait(sessionId)
  if (go && useSessionStore.getState().getSession(sessionId)) go()
  return reading.get(sessionId) ?? Promise.resolve()
}

/** A tab has at most one switch question or wait: a new switch asked for on it
 *  ends the earlier wait, and takes the place of its question and of a read
 *  still out. */
export function endTabSwitch(sessionId: string): void {
  cancelSwitchWait(sessionId)
  reading.delete(sessionId)
  useSwitchChoiceStore.setState((s) => ({
    request: s.request?.sessionId === sessionId ? null : s.request,
    work: s.work?.sessionId === sessionId ? null : s.work,
  }))
}

/** Whether a switch question of an open tab is up, or on its way (main is still
 *  asked about that tab's conversation): another asked now would take its place
 *  under the mouse. */
function switchQuestionUp(): boolean {
  const { request, work } = useSwitchChoiceStore.getState()
  return [request?.sessionId, work?.sessionId, ...reading.keys()].some((id) => !!id && !!useSessionStore.getState().getSession(id))
}

/** Reads a tab's work, once a call: ended once it has read quiet twice
 *  running, so a pause between two steps of a turn is not taken for its end,
 *  and `hold`, what says it is at work now; null when the tab is gone. A tab
 *  with no link, whose machine is not reached, or whose connection to another
 *  machine ended, cannot say that its work ended, and reads as at work; so
 *  does a tab with a question open (its turn is not over, though its screen
 *  shows none at work). */
function quietReader(sessionId: string): () => { ended: boolean; hold?: SwitchHold } | null {
  let last: SessionSign | undefined
  let quiet = 0
  return () => {
    const tab = useSessionStore.getState().getSession(sessionId)
    if (!tab) return null
    const unread = !!useTabLinkStore.getState().links[sessionId] || tabStanding(sessionId) !== null || (tab.sessionType === 'ssh' && tab.ptyExited === true)
    last = readSign(tab, { prev: last })
    const hold: SwitchHold | undefined = unread ? 'link' : tab.openQuestion === true ? 'question' : !atWork(last) ? undefined : last.background > 0 ? last.background : 'turn'
    quiet = hold === undefined ? quiet + 1 : 0
    return { ended: quiet >= 2, hold }
  }
}

/** Holds `go` until the tab's work has ended (quietReader), and, where going on
 *  would ask a question of its own (`mayAsk`), while another switch question is
 *  up. It looks at once, so what it waits for is said from the start. */
function waitThenGo(sessionId: string, go: () => void, toId = '', mayAsk = false): void {
  const read = quietReader(sessionId)
  const look = (): void => {
    const now = read()
    if (!now) { cancelSwitchWait(sessionId); return }
    const behind = mayAsk && switchQuestionUp()
    const hold = now.hold ?? (behind ? 'switch' as const : undefined)
    if (hold !== undefined && hold !== useSwitchChoiceStore.getState().waitingFor[sessionId]) {
      useSwitchChoiceStore.setState((s) => ({ waitingFor: { ...s.waitingFor, [sessionId]: hold } }))
    }
    if (!now.ended || behind) return
    cancelSwitchWait(sessionId)
    go()
  }
  waits.set(sessionId, { timer: setInterval(look, SIGN_READ_MS), go })
  useSwitchChoiceStore.setState((s) => ({ waiting: { ...s.waiting, [sessionId]: toId } }))
  look()
}

/** What a switch would end in the tab now: running work, or else only an open
 *  question (no turn shows on the screen then); null: nothing. */
function workToEnd(sessionId: string): Pick<SwitchWorkQuestion, 'questionOnly' | 'background' | 'ranOut'> | null {
  const tab = useSessionStore.getState().getSession(sessionId)
  const sign = tab ? readSign(tab) : undefined
  const work = atWork(sign) ? sign : null
  if (!tab || (!work && tab.openQuestion !== true)) return null
  const held = useActiveStore.getState().running[sessionId]
  // A shell or a monitor goes on whatever the account does: still worth a wait.
  const onlyShells = !!held && held.agents === 0 && !held.tasks
  const ranOut = endedAtLimit(sessionId) && !onlyShells
  return { ...(work ? {} : { questionOnly: true as const }), background: work?.background ?? 0, ...(ranOut ? { ranOut: true as const } : {}) }
}

/** While the panel asks about running work, the same reads, for as long as the
 *  question stands: `onEnd` when the work ends, and `onAgain` when work started
 *  again and its part came back. What it says of the work, and whether it offers
 *  to go at once, are read again as they change. Returns the stop. */
export function watchSwitchWork(sessionId: string, onEnd: () => void, onAgain: () => void): () => void {
  const read = quietReader(sessionId)
  const timer = setInterval(() => {
    const now = read()
    if (!now) { clearInterval(timer); return }
    const q = useSwitchChoiceStore.getState().work
    if (q?.sessionId !== sessionId) return
    if (now.ended) { if (!q.ended) onEnd(); return }
    // As a new question would read it: agents counted as stopped leave fewer, and a
    // new turn since the account ran out makes it an ordinary question.
    const again = workToEnd(sessionId)
    if (q.ended) {
      if (!again) return
      const { ended: _, questionOnly: __, ranOut: ___, ...rest } = q
      useSwitchChoiceStore.setState({ work: { ...rest, ...again } })
      onAgain()
      return
    }
    // With nothing readable at work (a link down) the number stays, and the mark of the limit alone is looked at.
    const background = again ? again.background : q.background
    const ranOut = again ? again.ranOut : endedAtLimit(sessionId) ? q.ranOut : undefined
    const questionOnly = again ? again.questionOnly : q.questionOnly
    if (background === q.background && ranOut === q.ranOut && questionOnly === q.questionOnly) return
    const { ranOut: _, questionOnly: __, ...rest } = q
    useSwitchChoiceStore.setState({ work: { ...rest, background, ...(ranOut ? { ranOut } : {}), ...(questionOnly ? { questionOnly } : {}) } })
  }, SIGN_READ_MS)
  return () => clearInterval(timer)
}

/** The work ended while its question stood: the part about the work goes, and
 *  with nothing else to ask the switch runs. */
export function endSwitchWork(sessionId: string): void {
  const q = useSwitchChoiceStore.getState().work
  if (!q || q.sessionId !== sessionId) return
  if (q.talk === false) { useSwitchChoiceStore.setState({ work: null }); q.go(); return }
  useSwitchChoiceStore.setState({ work: { ...q, ended: true } })
}

/** Runs the switch `go` at once where nothing is at work in the tab and its
 *  assistant has no question open, else asks first. `talk`: whether the switch
 *  also asks about the conversation, so that one panel asks both. */
function afterRunningWork(sessionId: string, go: (carry?: boolean) => void, about: { toId?: string; talk?: () => boolean | Promise<boolean>; afterSignIn?: true } = {}): void {
  const ends = workToEnd(sessionId)
  if (!ends) { go(); return }
  const talk = about.talk ? about.talk() : false
  // Going on asks about the conversation, or may once main has answered: not where the switch never does.
  const asks = talk !== false
  // Another tab's switch question is up: this switch waits, ending nothing.
  if (switchQuestionUp()) { waitThenGo(sessionId, () => go(), about.toId, asks); return }
  useSwitchChoiceStore.setState({ work: { sessionId, ...ends, toId: about.toId, ...(about.afterSignIn ? { afterSignIn: true as const } : {}), ...(typeof talk === 'boolean' ? { talk } : {}), ...(asks ? { asks: true as const } : {}), go } })
  if (typeof talk === 'boolean') return
  void talk.then((on) => {
    const q = useSwitchChoiceStore.getState().work
    // Answered, or another question in its place, while main was asked.
    if (q?.go !== go) return
    useSwitchChoiceStore.setState({ work: { ...q, talk: on } })
    if (!on && q.ended) endSwitchWork(sessionId)
  })
}

/** That question's answer. Every answer ends the tab's wait before it acts;
 *  Cancel changes nothing else. `carry`: the conversation's answer, when the
 *  panel asked for both. */
export function answerSwitchWork(choice: 'wait' | 'now' | 'cancel', carry?: boolean): void {
  const q = useSwitchChoiceStore.getState().work
  useSwitchChoiceStore.setState({ work: null })
  if (!q) return
  cancelSwitchWait(q.sessionId)
  if (choice === 'cancel' || !useSessionStore.getState().getSession(q.sessionId)) return
  if (choice === 'now') q.go(carry)
  else waitThenGo(q.sessionId, () => q.go(carry), q.toId, carry === undefined && q.asks === true)
}

/** The dialog's answer. Cancel changes nothing; the other two
 *  run the switch, once, while its tab is still open. */
export function answerSwitchChoice(choice: 'carry' | 'new' | 'cancel'): void {
  const request = useSwitchChoiceStore.getState().request
  useSwitchChoiceStore.getState().clear()
  if (!request) return
  cancelSwitchWait(request.sessionId)
  if (choice === 'cancel') return
  if (!useSessionStore.getState().getSession(request.sessionId)) return
  request.proceed(choice === 'carry')
}

/** L5.4: the account each tab was last switched from by a
 *  carried switch (undefined: the default account), and the one it went to,
 *  so the end note can offer to switch back. A switch from no account is noted
 *  when it starts a new conversation too: such a tab has a way back
 *  (offersSwitchBackToNone). */
const switchedFrom = new Map<string, { from: string | undefined; to: string | undefined }>()

/** The account to switch back to for the end note, while the tab is still on
 *  the account it was switched to and the switch back could go; null when
 *  the app did not switch it, it has moved since, or that account cannot be
 *  switched to now: removed or marked inactive since (the switch's own
 *  backstop), or, for a tab through the session helper, the machine's own
 *  sign-in, which its switch never goes to (utils/helperSwitch.ts). */
export function claudeSwitchBackTarget(session: Pick<Session, 'id' | 'profileId' | 'sshConfig'> | null | undefined): { from: string | undefined } | null {
  if (!session) return null
  const s = switchedFrom.get(session.id)
  if (!s || (s.to ?? undefined) !== (session.profileId ?? undefined)) return null
  if (!shouldSwitch(session.profileId, s.from)) return null
  if (s.from === undefined) {
    if (session.sshConfig) return null
  } else {
    const p = useAccountProfilesStore.getState().profiles.find((x) => x.id === s.from)
    if (!p || !isAccountActive(p)) return null
  }
  return { from: s.from }
}

/** Whether a session that names `profileId` runs on none of the app's accounts:
 *  it names none and there is no primary one for it to run on. */
function onNoAccount(profileId: string | undefined): boolean {
  return profileId === undefined && !useAccountProfilesStore.getState().profiles.some((p) => p.isPrimary)
}

/** Whether `session`, once it has ended, is offered the way back to no account:
 *  the app moved it from none to an account it still names. Not Ask Conductor;
 *  claudeSwitchBackTarget refuses a tab on a machine. */
export function offersSwitchBackToNone(session: Pick<Session, 'id' | 'profileId' | 'sshConfig' | 'kind'> | null | undefined): boolean {
  const back = session && session.kind !== 'ask' ? claudeSwitchBackTarget(session) : null
  return !!back && onNoAccount(back.from)
}

/** That card's Dismiss: where the tab came from is let go for good. */
export function forgetSwitchBack(sessionId: string): void {
  switchedFrom.delete(sessionId)
}

/** L5.4: Switch Account of helper tab `session` to `to`
 *  (utils/helperSwitch.ts switchHelperTabAccount), noting where the tab came
 *  from when the switch carries the conversation of a Claude Code tab, so the
 *  end note can offer Switch back. Every route that switches such a tab with
 *  its conversation goes through here: the direct switch, and the
 *  not-signed-in notice's two ways on (the switch after a sign-in there, and
 *  a press on another account in its list), so the offer does not depend on
 *  the route. Noted only once the switch is under way (`switching`: not the
 *  notice, not nothing). */
export function switchHelperTabNoted(
  session: Session,
  to: string | undefined,
  restart: Parameters<typeof switchHelperTabAccount>[2],
  opts: Parameters<typeof switchHelperTabAccount>[3] = {},
): ReturnType<typeof switchHelperTabAccount> {
  const from = session.profileId
  const went = switchHelperTabAccount(session, to, restart, opts)
  if (went === 'switching' && opts.carry !== false && opts.newConversation !== true && switchesProfiles(session)) switchedFrom.set(session.id, { from, to })
  return went
}

/** A closed tab's switch goes with it (SwitchAccountTabHost, as it unmounts):
 *  its wait, its question and its Switch back record, so none of them meets a
 *  tab that comes back with the same id. */
export function forgetClosedTabSwitch(sessionId: string): void {
  endTabSwitch(sessionId)
  switchedFrom.delete(sessionId)
}

/** A tab gone back to no account: its config's remembered account on this
 *  computer is let go, while it is still the one the tab left (another tab of
 *  the config may have started on another account since). */
function forgetLeftAccount(session: Session): void {
  const providerId = session.provider ?? DEFAULT_PROVIDER_ID
  const held = useConfigAccountsStore.getState().entries.find((e) => e.configId === session.configId && e.providerId === providerId && e.machineId === undefined)
  if (held && held.accountId === session.profileId) void forgetConfigAccount(held.configId, providerId, true)
}

/** A conversation to resume, as main names it. */
type Conversation = { uuid: string; cwd: string }

/** L5.4: "Switch back": the tab starts again on the account
 *  it was switched from, carrying its conversation (which never left it),
 *  through the checks a switch makes (claudeSwitchBackTarget). False when
 *  there is nothing to switch back to, or the switch back did not go (the
 *  record stays, so it can be pressed again). `on`, for a tab on this
 *  computer: the conversation to open, null for a new one; left out, main
 *  finds it as for any Restart. */
export function switchClaudeTabBack(session: Session, restart: Restart, on?: Conversation | null): boolean {
  const back = claudeSwitchBackTarget(session)
  if (!back) return false
  endTabSwitch(session.id)
  let went: boolean
  if (session.sshConfig) {
    went = back.from !== undefined && switchHelperTabAccount(session, back.from, restart) !== 'none'
  } else {
    void persistLastUsedAccount(session.id, back.from)
    went = restart(
      { profileId: back.from, ...(on ? { resumeUuid: on.uuid, resumeCwd: on.cwd } : {}) },
      on === null ? { freshConversation: true } : { keepConversation: true },
    )
    // It did not go: the tab stays on the account it names.
    if (!went) void persistLastUsedAccount(session.id, session.profileId, { recordMostRecent: false })
  }
  if (went) {
    switchedFrom.delete(session.id)
    if (back.from === undefined) forgetLeftAccount(session)
  }
  return went
}

/** Tabs whose way back is being read: a second press meanwhile does nothing. */
const goingBack = new Set<string>()

/** Switch back of the card a tab moved from no account shows once it has ended
 *  (offersSwitchBackToNone). Nothing runs to take the conversation from, so it
 *  is named here: the one the record still keeps for the tab's next start
 *  (nothing has started since), else the one main knows the tab was last on.
 *  With neither, a start refused at once (Not started) began none, so a new
 *  one; any other end, also of a start the project's settings refused, and
 *  where main cannot be asked, as for any Restart, which lists the folder's
 *  conversations. False when it did not go. */
export async function switchClaudeTabBackToNone(session: Session, restart: Restart): Promise<boolean> {
  if (goingBack.has(session.id)) return true
  goingBack.add(session.id)
  try {
    const read = window.electronAPI?.logsdb?.getResumeTarget
    const on = typeof read !== 'function' ? undefined : await Promise.resolve()
      .then(() => read(session.id))
      .then((t) => (t?.uuid && t.cwd ? { uuid: t.uuid, cwd: t.cwd } : null), () => undefined)
    const live = useSessionStore.getState().getSession(session.id)
    // Closed, or started again by other means, while main was asked.
    if (!live || live.createdAt !== session.createdAt || !hasEnded(live)) return false
    const kept = live.resumeUuid && live.resumeCwd ? { uuid: live.resumeUuid, cwd: live.resumeCwd } : undefined
    const named = kept ?? on
    return switchClaudeTabBack(live, restart, named === null && !live.neverStarted ? undefined : named)
  } finally {
    goingBack.delete(session.id)
  }
}

/** Whether a tab has ended: its program is gone, or its last start started nothing. */
export function hasEnded(session: Pick<Session, 'ptyExited' | 'neverStarted'>): boolean {
  return session.ptyExited === true || session.neverStarted === true
}

/** L5.4: "Start a new conversation" on the account the tab is
 *  on now: no resume (useRestartSession's freshConversation). An SSH tab's
 *  next start would reconnect to the conversation it ran (the latch a run
 *  that reached its CLI sets), so the latch is let go as well, as the helper
 *  switch's new conversation does: the usual SSH path then starts its CLI
 *  with no --continue, and a helper tab's launch resumes none (and never the newest). */
export function startClaudeTabAfresh(session: Session, restart: Restart): boolean {
  const went = restart(session.sshConfig ? { sshReachedClaudeRunning: false } : undefined, { freshConversation: true })
  if (went) switchedFrom.delete(session.id)
  return went
}

/** L5.1: whether a local Claude Code tab is on a
 *  conversation: main's read of the conversation it would resume (the
 *  exact bind, else its durable record). Undefined when the app has no such
 *  read (the switch then goes on as before). */
function readsConversation(sessionId: string): Promise<boolean> | undefined {
  const read = window.electronAPI?.logsdb?.getResumeTarget
  if (typeof read !== 'function') return undefined
  return Promise.resolve()
    .then(() => read(sessionId))
    .then((t) => !!t && typeof t.uuid === 'string' && t.uuid !== '', () => false)
}

/** switchHelperTabNoted for the not-signed-in notice's two ways on, which come
 *  a while after the press: running work is asked about first. */
export function switchHelperTabAfterWork(...args: Parameters<typeof switchHelperTabNoted>): void {
  const [session, to, restart, opts] = args
  endTabSwitch(session.id)
  const shown = shownRestart(session.id, restart)
  afterRunningWork(session.id, () => { switchHelperTabNoted(useSessionStore.getState().getSession(session.id) ?? session, to, shown, opts) }, { toId: to })
}

/** Whether the pick would restart the tab on another account (the
 *  not-signed-in notice's ways on too): only then is running work, or an open
 *  question, asked about. */
function switchWouldGo(session: Session, next: string | undefined, throughHelper: boolean): boolean {
  if (session.shellOnly) return false
  if (session.sshConfig) return isHelperTab(session, throughHelper) && helperSwitchAsks(session, next)
  if (!switchesProfiles(session)) return !!providerSwitchTarget(session, next)
  if (!shouldSwitch(session.profileId, next)) return false
  const target = next ? useAccountProfilesStore.getState().profiles.find((p) => p.id === next) : undefined
  return !target || isAccountActive(target)
}

/** Whether a switch of this tab asks what happens to its conversation: the
 *  switch asks it (switchNow), and so does the panel about running work, early,
 *  so that one panel holds both questions. A tab through the helper that
 *  started carries on with the conversation it is on there (or the newest in
 *  its folder), so it asks, for a switch that would go ahead now or once the
 *  account is signed in there (the notice keeps the answer). */
function conversationQuestion(session: Session, next: string | undefined, throughHelper: boolean): boolean | Promise<boolean> {
  if (!switchesProfiles(session)) return false
  if (isHelperTab(session, throughHelper)) return session.neverStarted !== true && helperSwitchAsks(session, next)
  // A restored tab not started yet is on the conversation it was saved on.
  if (session.resumeUuid && session.resumeCwd) return true
  return readsConversation(session.id) ?? false
}

/**
 * Mid-session account switch (locked design: switch = respawn + resume).
 *
 * `CLAUDE_CONFIG_DIR` is read once at process start, so changing account on a
 * live session means: pin the new `profileId` on the session, then RESTART it
 * via the SAME path the Restart control uses. The respawn (TerminalView ->
 * pty.spawn) reads `session.profileId` and exports the matching config dir, and
 * the normal restart resume-picker flow brings the transcript back -- now under
 * the new account. No bespoke PTY teardown or resume logic here.
 *
 * Order matters: updateSession(profileId) MUST precede restart() so the
 * respawn sees the new id. We also pass `{ profileId }` through restart() as an
 * explicit override so the remove/re-add can never race the store update back
 * to the old value.
 *
 * P3.6 (row 22): a session of a provider whose sessions run under a registry
 * account (Codex) switches the same way, by parity: pin the new account
 * (`providerAccountId`) and save it, then Restart on it. Main's respawn of
 * the session carries the conversation it is on into the new account once
 * the old process has ended (kill, carry, spawn: pty:spawn, from main's own
 * record of this session, both accounts held for the copy) and resumes it
 * there by id (P3.5). When it did not come along whole, the section 5
 * fallback: the terminal says why and what the session did instead
 * (TerminalView, utils/launchNote).
 */
export function useSwitchAccount(
  session: Session | null | undefined,
): (sessionId: string, newProfileId: string | undefined, afterSignIn?: boolean) => void {
  const { restart } = useRestartSession(session, false)
  // 2.1.3-beta.20 section 5: whether main says this SSH tab runs through the
  // session helper now (a tab the helper keeps says so by its saved mark too).
  const throughHelper = useThroughHelper(session?.id ?? '', session?.sessionType === 'ssh' && !!session?.sshConfig)

  const switchNow = useCallback(
    (sessionId: string, newProfileId: string | undefined, answered?: boolean, afterSignIn?: true) => {
      if (!session || session.id !== sessionId) return
      // Shell-only panes are refused: the add-account /login shell is pinned
      // to its new profile, and a switch would redirect the /login elsewhere.
      if (session.shellOnly) return
      // Defense-in-depth (BUG-13): today's SSH path runs under the remote
      // host's login, so it never switches a local account. A Claude tab
      // through the session helper does (2.1.3-beta.20 section 5): each
      // account signs in on that machine in a folder of its own.
      if (session.sshConfig && !isHelperTab(session, throughHelper)) return
      const shown = shownRestart(sessionId, restart)
      if (!switchesProfiles(session)) {
        // 2.1.3-beta.25 plan phase 4: a Codex session on another machine switches
        // to a Codex account signed in on that machine (utils/helperSwitch.ts),
        // as a Claude Code tab there does.
        if (session.sshConfig) switchHelperTabAccount(session, newProfileId, shown)
        else switchProviderAccount(session, newProfileId, shown)
        return
      }
      // L5.1: Claude Code now stops a conversation resumed
      // on another account at its own prompt ("This session belongs to
      // another account", Exit selected). So before anything is killed, a
      // tab that is on a conversation asks: carry it (Claude Code then asks
      // to copy it, which shares its history with that account) or start a
      // new one there. Cancel changes nothing. The app never answers Claude
      // Code's prompt.
      const ask = (proceed: (carry: boolean) => void): void => {
        useSwitchChoiceStore.getState().ask({ sessionId, toId: newProfileId, ...(afterSignIn ? { afterSignIn } : {}), proceed })
      }
      // Runs the switch, asking about the conversation first where one does.
      const settle = (run: (carry: boolean) => void): void => {
        // The panel that asked about running work asked about the conversation too.
        if (answered !== undefined) { run(answered); return }
        const asks = conversationQuestion(session, newProfileId, throughHelper)
        if (typeof asks === 'boolean') {
          if (asks) ask(run)
          else run(true)
          return
        }
        const read: Promise<void> = asks.then((on) => {
          // A newer pick took this one's place while main was asked.
          if (reading.get(sessionId) !== read) return
          reading.delete(sessionId)
          // The tab was closed, or switched by other means, while main was asked.
          const live = useSessionStore.getState().getSession(sessionId)
          if (!live || !shouldSwitch(live.profileId, newProfileId)) return
          if (on) ask(run)
          else run(true)
        })
        reading.set(sessionId, read)
      }
      if (session.sshConfig) {
        settle((carry) => {
          // The tab as it is now (the question may have been open a while).
          const live = useSessionStore.getState().getSession(sessionId) ?? session
          switchHelperTabNoted(live, newProfileId, shown, carry ? {} : { carry: false, newConversation: true })
        })
        return
      }
      // 1. No-op when the chosen account is already the active one.
      if (!shouldSwitch(session.profileId, newProfileId)) return
      // 1b. Backstop: never switch TO an account that has been marked inactive.
      //     The switch surfaces already hide/disable it; this guards the hook so
      //     a stale menu or a programmatic call can't slip past. (undefined =>
      //     the default account, which has no profile row and is always allowed.)
      if (newProfileId) {
        const target = useAccountProfilesStore.getState().profiles.find((p) => p.id === newProfileId)
        if (target && !isAccountActive(target)) return
      }
      const from = session.profileId
      const run = (carry: boolean): void => {
        // 2. Pin the new profile (undefined => default account) AND flush it to disk
        //    eagerly so a crash can't lose the switch. updateSession runs
        //    synchronously inside, before restart() reads session.profileId.
        void persistLastUsedAccount(sessionId, newProfileId)
        // (#447's usage read of the picked account is gone:
        // the respawned session reads that account
        // live on its own status line, and nothing the renderer asks reads usage.)
        // 3. Respawn via the existing Restart path, forcing the new profileId so
        //    the remount reads the new account; resume is inherited from Restart,
        //    or none at all for a new conversation.
        if (carry) {
          if (shown({ profileId: newProfileId }, { keepConversation: true })) switchedFrom.set(sessionId, { from, to: newProfileId })
        } else if (shown({ profileId: newProfileId }, { freshConversation: true })) {
          if (onNoAccount(from) && session.kind !== 'ask') switchedFrom.set(sessionId, { from, to: newProfileId })
          else switchedFrom.delete(sessionId)
        }
      }
      settle(run)
    },
    [session, restart, throughHelper],
  )

  // A switch that would end running work, or an open question, asks first.
  return useCallback(
    (sessionId, newProfileId, afterSignIn) => {
      if (session?.id !== sessionId) return
      endTabSwitch(sessionId)
      const after = afterSignIn ? true as const : undefined
      const go = (carry?: boolean): void => switchNow(sessionId, newProfileId, carry, after)
      if (switchWouldGo(session, newProfileId, throughHelper)) afterRunningWork(sessionId, go, { toId: newProfileId, talk: () => conversationQuestion(session, newProfileId, throughHelper), ...(after ? { afterSignIn: after } : {}) })
      else go()
    },
    [session, switchNow, throughHelper],
  )
}

/** The account of its own provider a registry account's tab would switch to:
 *  another one that a launch could use now (active, not blocked). */
function providerSwitchTarget(session: Session, nextId: string | undefined) {
  const provider = session.provider ?? DEFAULT_PROVIDER_ID
  const snapshot = useProviderAccountsStore.getState().snapshot
  if (!nextId || !snapshot) return undefined
  const current = sessionProviderAccount({ provider, providerAccountId: session.providerAccountId }, snapshot)
  if (current && current.id === nextId) return undefined
  const target = snapshot.accounts.find((a) => a.id === nextId && a.providerId === provider)
  return target && target.lifecycle === 'active' && target.operationalState !== 'blocked' ? target : undefined
}

/**
 * P3.6 (row 22): the switch for a session that runs under a registry account.
 * Refused before anything changes unless the target is another account of
 * the session's own provider that a launch could use now (active, not
 * blocked); the surfaces grey the rest, and main checks again. No usage read
 * is started for the pick: an account's allowance is read afresh only on the
 * Usage page's own asks (ADR-022), and the session reports its own.
 */
function switchProviderAccount(
  session: Session,
  nextId: string | undefined,
  restart: Restart,
): void {
  const target = providerSwitchTarget(session, nextId)
  if (!target || switching.has(session.id)) return
  const sessionId = session.id
  switching.add(sessionId)
  void (async () => {
    try {
      // The pin as it is now, read live (a captured session may be stale):
      // what a refused restart puts back.
      const pinned = useSessionStore.getState().getSession(sessionId)?.providerAccountId
      // 1. Pin the new account and save it.
      await persistSessionProviderAccount(sessionId, target.id)
      // The account the tab is really on: an earlier switch's origin while
      // that switch's launch is still unanswered (ADR-009 lens B), else the
      // one it is on now. Taken before the restart, which forgets it.
      const earlier = switchOrigin(sessionId)
      const from = earlier ? earlier.from : session.providerAccountId
      // 2. Restart there. Main's respawn carries the conversation into it
      //    once the old process has ended, then resumes it by id (P3.5). A
      //    launch there that asks and is declined takes the tab back (VM
      //    finding V3; utils/switchOrigin).
      if (restart({ providerAccountId: target.id }, { keepConversation: true })) {
        noteSwitchOrigin(sessionId, from, target.id)
      } else {
        // Refused (the Multi Spawn rule): nothing moved, so the pin goes
        // back to what it was. An earlier switch's origin stays while that
        // switch's launch is still asking; any other is spent.
        if (!(earlier && useLaunchAckStore.getState().isPending(sessionId))) forgetSwitchOrigin(sessionId)
        await persistSessionProviderAccount(sessionId, pinned)
      }
    } finally {
      switching.delete(sessionId)
    }
  })()
}
