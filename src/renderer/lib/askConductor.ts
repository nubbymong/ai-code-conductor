import { create } from 'zustand'
import { generateId } from '../utils/id'
import { NEW_RUN_CLEARED, useSessionStore, type Session } from '../stores/sessionStore'
import { useAccountGateStore } from '../stores/accountGateStore'
import { clearSpawned } from '../ptyTracker'
import { ASK_CLAUDE_OFF, askConductorProviderNow, askProviderIsOn, askTabProviderOff, isAskConductorBlocked } from './askConductorGate'
import { ASK_HELP_FOLDER_FAILED, type AskConductorProvider } from '../../shared/ask-conductor-provider'
import { NOT_SENT_WORDS, TOAST_WORDS, waitingFor } from './tab-toast-words'
import type { AskConductorNotice, CodexOptions, SubmitNotDeliveredReason } from '../../shared/types'
import { unavailableAssistantOf } from '../../shared/providers/ids'

/**
 * Ask Conductor — the in-app help session.
 *
 * It is a REAL interactive session, not a modal: a modal has nowhere to
 * host the TUI, so it would have to shell out to `claude -p`, which is one-shot
 * with no resume, no history and no account identity. A bare positional prompt
 * (`claude "…"`) starts the ordinary interactive session with that prompt
 * already submitted, so resume/history/account switching all come for free.
 *
 * It runs on the assistant that is on; with Claude Code and Codex both on, on
 * the one Settings, General, "Ask Conductor runs on" names, Claude Code by
 * default (askConductorGate.ts; WP2 PR 4, P4.3). An open tab keeps the
 * assistant it started on; a revive of a closed one reads the choice again.
 *
 * What separates it from a project session is presentational and structural:
 *  - it carries `kind: 'ask'`, so the sidebar docks it at the bottom instead of
 *    filing it with project sessions, the tab wears the app monogram, and the
 *    pane gets a banded header;
 *  - it has NO saved config. The old path created and PERSISTED one called
 *    "Ask Conductor" into the user's Saved Configs, which is not something they
 *    filed and should never have been there.
 *
 * The opening question never becomes command text: it rides `pty.spawn`, and
 * main carries it. On Claude Code it goes into the spawn environment as
 * CCC_ASK_PROMPT and the launch line holds only the env reference
 * (spawn-claude-command.ts / terminal-launch-line.ts). On Codex it is a launch
 * argument after `--` on the direct route, the logged line naming only its
 * length, and elsewhere main types it at Codex's first ready, empty prompt
 * (WP2 PR 4, P4.3).
 */

/** Tab/pill label. Also the label an older persisted config may still carry. */
export const ASK_LABEL = 'Ask Conductor'
/** The pre-rename label; some installs still have a saved config under it. */
export const ASK_LEGACY_LABEL = 'Ask Command Center'

/** Matches the `askPrompt` bound in the pty:spawn zod schema (pty-handlers.ts).
 *  Capping here rather than letting main reject the spawn keeps an over-long
 *  paste working (truncated) instead of failing the launch outright. */
const MAX_QUESTION = 8000

/** Control, format and separator characters. `\s` is not this set: it covers
 *  CR/LF/TAB/VT/FF and Unicode spaces, and lets ESC, BEL, NUL, DEL and the bidi
 *  overrides through untouched. */
const CONTROLS_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

/**
 * One line, bounded, and free of control characters. Newlines are collapsed
 * rather than preserved because the same question has to work down two very
 * different paths: as a positional argument on a fresh spawn, and as keystrokes
 * typed into an ALREADY-RUNNING session.
 *
 * On that second path the question is not text, it is KEY INPUT — main types
 * it at the prompt and submits it. Collapsing whitespace alone left every
 * other control character intact, so a pasted question could carry ESC (which
 * the TUI reads as interrupt/clear), CSI sequences like back-tab that drive its
 * mode chords, `\x03`, or a bracketed-paste terminator. `<input>` strips CR and
 * LF from a paste and nothing else, so "paste a question you copied from a web
 * page" was the whole exploit. Stripping the class here fixes both paths, which
 * is what the old comment claimed and did not do.
 */
export function normaliseQuestion(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const one = raw.replace(CONTROLS_RE, ' ').replace(/\s+/g, ' ').trim()
  if (!one) return undefined
  if (one.length <= MAX_QUESTION) return one
  // Cut between two characters, never inside an emoji's surrogate pair: half
  // of one is not Unicode, and Codex refuses it on argv (review RASK-3).
  const last = one.charCodeAt(MAX_QUESTION - 1)
  return one.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_QUESTION - 1 : MAX_QUESTION)
}

/** The Ask session, if one is open: the one find the launch, the hand-over and the sidebar all use. One of an assistant this version does not
 *  have is left as it is and is not it (2.1.3-beta.43). */
export function findAskSession(sessions: readonly Session[]): Session | undefined {
  return sessions.find((s) => s.kind === 'ask' && unavailableAssistantOf(s) === undefined)
}

/**
 * Is this Ask session's process still there to talk to?
 *
 * A session object outlives its PTY: main deletes the PTY and sends
 * `pty:exit`, the renderer prints "[Process exited]" into the terminal, and
 * the session stays in the list looking exactly like a live one. Writing a
 * question to that id does not fail -- `pty.write` is `ipcRenderer.send`, so it
 * cannot report anything -- main drops it: a tab with no process holds no
 * write (a run holds its own, only while its launch line is pending). The question is
 * not delayed, it is destroyed, and the box it was typed into is emptied as
 * though it had been sent.
 */
// Plain boolean, NOT a `session is Session` type predicate: with a non-optional
// argument the predicate narrows the false branch to `never`, which is exactly
// the branch the revive lives in.
export function askSessionIsLive(session: Session | undefined): boolean {
  // One whose start was refused never had a process.
  return !!session && !session.ptyExited && !session.neverStarted
}

/**
 * Transient launch failure, surfaced in the sidebar dock (the one place that is
 * always on screen for every entry point). `help:workspace` fails closed to
 * `null` when the help folder cannot be made exactly the app's own (main logs
 * a failed rebuild); the old code returned silently there, so the button
 * simply did nothing.
 */
interface AskErrorState {
  error: string | null
  setError: (message: string | null) => void
}
export const useAskErrorStore = create<AskErrorState>((set) => ({
  error: null,
  setError: (message) => set({ error: message }),
}))

/** With the folder rebuilt before every start (help-workspace.ts), the likely
 *  failure is an entry the app cannot remove, such as a file a program Codex
 *  started there still holds open, rather than an unwritable resources
 *  directory; the line names both, and the way out. The Ask tab says the same
 *  when main refuses a Restart for it (ASK_HELP_FOLDER_FAILED). */
const WORKSPACE_FAILED = ASK_HELP_FOLDER_FAILED

/** The permission preset a Codex Ask session starts on: the one matching
 *  Claude's Ask launch (parity, P4.3). Claude's Ask passes no permission mode
 *  (its session carries none, so no --permission-mode reaches the launch), so
 *  it runs in Claude's default mode, the session dialog's "Ask permissions"
 *  ("Claude asks before most actions"). P4.1 pairs the Codex presets with
 *  Claude's modes by their words: Read Only with Ask permissions, Standard
 *  with Accept edits, Plan with Plan mode. So Read Only, whatever a new
 *  session of the user's starts on (2.1.3-beta.42: Default). Nothing relies
 *  on it to keep the help folder read-only: that folder is rebuilt before
 *  every Ask launch instead (help-workspace.ts). */
export const ASK_CODEX_PRESET: CodexOptions['permissionsPreset'] = 'read-only'

/** The provider fields of an Ask session on `provider`. A Codex session needs
 *  its `codexOptions` (main refuses a Codex spawn without them). */
function askProviderFields(provider: AskConductorProvider): Pick<Session, 'provider' | 'codexOptions'> {
  return provider === 'codex'
    ? { provider: 'codex', codexOptions: { permissionsPreset: ASK_CODEX_PRESET } }
    : { provider: 'claude', codexOptions: undefined }
}

// -- The notice lines (P4.3) --------------------------------------------------

/** A notice as the dock shows it, without the question it is about.
 *  `starting`: main had no running Ask session for the question while the tab
 *  was open and not ended, so the session was still starting, not closed
 *  (review RASK-5). `went`: a Cancel came after the question was sent. */
export type ShownAskNotice = (WithoutQuestion<Exclude<AskConductorNotice, { kind: 'sent' }>> & { starting?: true }) | { sessionId: string; kind: 'went' }
type WithoutQuestion<N> = N extends unknown ? Omit<N, 'question'> : never

/** A question and the Ask session it was handed to. */
export interface AskKept { sessionId: string; question: string }
/** An earlier question there is still something to say of. */
interface AskHeld { kept: AskKept; notice: ShownAskNotice }
/** How many questions not sent are kept at once: the one on show and those behind it. */
const ASK_KEPT_MAX = 5

/**
 * Ask Conductor's one-line notices, drawn in the dock (AskConductorDock), and
 * the questions they are about. The one place a question's state is kept: it
 * waits (the notice `waiting`), it was not sent (`not-delivered`), or it went
 * (nothing is said of it). The card, the rail's tooltip and the Ask tab's
 * notice all read it through shownAsk.
 *
 * Main raises the notices (askConductor:notice) when it hands a question to a
 * prompt. A question not sent is KEPT, in memory only and never saved, so the
 * user can send it again or copy it instead of losing it; a second one does
 * not replace it but waits its turn behind it.
 */
interface AskNoticeState {
  /** The last question handed to an Ask session. */
  kept: AskKept | null
  /** What there is to say of it, or nothing. */
  notice: ShownAskNotice | null
  /** A removal note the waiting line stands over, shown again once the question went. */
  under: ShownAskNotice | null
  /** Earlier questions still waiting or not sent, oldest first. */
  behind: AskHeld[]
  keep: (sessionId: string, question: string) => void
  /** `question`: the one the notice is about, where that is not the last. */
  show: (notice: ShownAskNotice, question?: string) => void
  /** A question went. */
  sent: (sessionId: string, question: string) => void
  /** A question was taken back. */
  drop: (sessionId: string, question: string) => void
  /** Done with the one on show. */
  dismiss: () => void
}

const sameAsk = (k: AskKept | null, sessionId: string, question: string): boolean => k?.sessionId === sessionId && k.question === question

/** The question on show and what is said of it: one that waits first (it can
 *  be taken back), else the last one's note, else the oldest not sent. */
export function shownAsk(s: Pick<AskNoticeState, 'kept' | 'notice' | 'behind'>): { kept: AskKept | null; notice: ShownAskNotice | null } {
  const last = s.notice ? { kept: s.kept, notice: s.notice } : null
  const waits = last?.notice.kind === 'waiting' ? undefined : s.behind.find((h) => h.notice.kind === 'waiting')
  return waits ?? last ?? s.behind[0] ?? { kept: s.kept, notice: null }
}

/** Past ASK_KEPT_MAX not sent, the oldest goes; one that waits is never dropped. */
function fewerUnsent(s: Pick<AskNoticeState, 'notice' | 'behind'>): AskHeld[] {
  const unsent = s.behind.filter((h) => h.notice.kind === 'not-delivered')
  const over = unsent.length + (s.notice?.kind === 'not-delivered' ? 1 : 0) - ASK_KEPT_MAX
  if (over <= 0) return s.behind
  const gone = new Set(unsent.slice(0, over))
  return s.behind.filter((h) => !gone.has(h))
}

export const useAskNoticeStore = create<AskNoticeState>((set, get) => ({
  kept: null,
  notice: null,
  under: null,
  behind: [],
  // A new question takes the front. What was said about the last one no longer
  // applies to it; one still waiting or not sent goes behind.
  keep: (sessionId, question) => set((s) => {
    const held = sameAsk(s.kept, sessionId, question) ? s.notice : s.behind.find((h) => sameAsk(h.kept, sessionId, question))?.notice
    // The same question asked again while it waits: its line, and Cancel, stay.
    if (held?.kind === 'waiting') return {}
    let behind = s.behind.filter((h) => !sameAsk(h.kept, sessionId, question))
    if (s.kept && (s.notice?.kind === 'waiting' || s.notice?.kind === 'not-delivered') && !sameAsk(s.kept, sessionId, question)) behind = [...behind, { kept: s.kept, notice: s.notice }]
    return { kept: { sessionId, question }, notice: null, under: null, behind }
  }),
  show: (notice, question) => {
    const s = get()
    if (question !== undefined && !sameAsk(s.kept, notice.sessionId, question)) {
      const at = s.behind.findIndex((h) => sameAsk(h.kept, notice.sessionId, question))
      // A removal note about an earlier question is not shown.
      if (notice.kind === 'removed') return
      if (at >= 0) { set({ behind: s.behind.map((h, i) => (i === at ? { kept: h.kept, notice } : h)) }); set((now) => ({ behind: fewerUnsent(now) })); return }
      s.keep(notice.sessionId, question)
    }
    set((now) => ({ notice, under: notice.kind !== 'waiting' ? null : now.notice?.kind === 'removed' ? now.notice : now.under }))
    set((now) => ({ behind: fewerUnsent(now) }))
  },
  sent: (sessionId, question) => set((s) => {
    if (sameAsk(s.kept, sessionId, question)) return s.notice?.kind === 'waiting' ? { notice: s.under, under: null } : {}
    return { behind: s.behind.filter((h) => !sameAsk(h.kept, sessionId, question)) }
  }),
  drop: (sessionId, question) => set((s) => ({
    ...(sameAsk(s.kept, sessionId, question) ? { notice: null, under: null } : {}),
    behind: s.behind.filter((h) => !sameAsk(h.kept, sessionId, question)),
  })),
  dismiss: () => set((s) => {
    const on = shownAsk(s).notice
    if (!on) return {}
    return on === s.notice ? { notice: null, under: null } : { behind: s.behind.filter((h) => h.notice !== on) }
  }),
}))

/** Why a question was not sent, in words true of either assistant. */
const NOT_DELIVERED: Record<SubmitNotDeliveredReason, string> = {
  'busy-timeout': 'the assistant was still working, and its prompt did not come free in time.',
  'prompt-on-screen': 'the prompt was not ready, so nothing was typed. In the Ask tab, answer any question on the screen and send or clear any text at the prompt first.',
  'too-tall': 'it is too long to check in the prompt at this pane size. Make the pane taller, or the question shorter.',
  'not-drawn': 'the app could not confirm it in the prompt. If it is still there, send it or clear it in the Ask tab.',
  'refused-text': 'it holds characters the prompt cannot take.',
  'session-gone': 'the Ask session closed before it could be typed.',
}

function isNotDeliveredReason(v: unknown): v is SubmitNotDeliveredReason {
  return typeof v === 'string' && Object.hasOwn(NOT_DELIVERED, v)
}

/** A notice as main sends it, checked: anything else is not drawn. */
export function parseAskNotice(raw: unknown): AskConductorNotice | null {
  if (!raw || typeof raw !== 'object') return null
  const n = raw as Record<string, unknown>
  if (typeof n.sessionId !== 'string' || !n.sessionId) return null
  const question = typeof n.question === 'string' && n.question ? n.question : undefined
  const about = question ? { question } : {}
  if (n.kind === 'removed' && typeof n.count === 'number' && Number.isInteger(n.count) && n.count > 0) {
    return { sessionId: n.sessionId, kind: 'removed', count: n.count, ...about }
  }
  if (n.kind === 'not-delivered' && isNotDeliveredReason(n.reason)) {
    return { sessionId: n.sessionId, kind: 'not-delivered', reason: n.reason, ...(n.typed === true ? { typed: true } : {}), ...about }
  }
  if (n.kind === 'waiting' && question) return { sessionId: n.sessionId, kind: 'waiting', question, ...(n.cancel === true ? { cancel: true } : {}) }
  if (n.kind === 'sent' && question) return { sessionId: n.sessionId, kind: 'sent', question }
  return null
}

/** What a question handed to an Ask tab that is still starting is told
 *  (review RASK-5): it is kept, and Send again then reaches the session. */
const STILL_STARTING = 'the Ask session was still starting. Send it again in a moment.'

/** The line the dock shows for a notice. `assistant`: the name of the one a waiting question waits for. */
export function askNoticeText(notice: ShownAskNotice, assistant = 'the assistant'): string {
  if (notice.kind === 'waiting') return waitingFor(assistant)
  if (notice.kind === 'went') return 'Your question was already sent.'
  if (notice.kind === 'removed') {
    return `Codex cannot take emoji or some rare characters typed into its prompt; ${notice.count} removed from your question.`
  }
  // #853: written before the answer, so it may be there: the bar's words.
  if (notice.typed === true) return TOAST_WORDS.mayBeSent
  return `Your question was not sent: ${notice.starting === true && notice.reason === 'session-gone' ? STILL_STARTING : NOT_DELIVERED[notice.reason]}`
}

/** The few words the Ask tab's notice gives a question not sent. */
export function askNoticeShort(notice: ShownAskNotice & { kind: 'not-delivered' | 'went' }): string {
  if (notice.kind === 'went') return TOAST_WORDS.alreadySent
  if (notice.typed === true) return TOAST_WORDS.mayBeSent
  if (notice.starting === true && notice.reason === 'session-gone') return TOAST_WORDS.stillStarting
  return notice.reason === 'prompt-on-screen' ? TOAST_WORDS.promptNotReady : NOT_SENT_WORDS[notice.reason]
}

/** Raise a notice for the dock (main's, through the listener below, or a
 *  hand-off's own answer). */
export function showAskNotice(raw: unknown): void {
  const notice = parseAskNotice(raw)
  if (!notice) return
  if (notice.kind === 'sent') { saidSent(notice.sessionId, notice.question); return }
  if (notice.kind === 'not-delivered' && notice.question) takenBack.delete(askKey(notice.sessionId, notice.question))
  const { question, ...shown } = notice
  useAskNoticeStore.getState().show(shown, question)
}

let stopNotices: (() => void) | null = null

/** Listen for main's notices, once for the renderer's life. Every Ask launch
 *  starts it (a notice only ever follows a question handed to Ask), and so
 *  does the dock. */
export function listenForAskNotices(): void {
  if (stopNotices) return
  const subscribe = window.electronAPI?.askConductor?.onNotice
  if (typeof subscribe !== 'function') return
  stopNotices = subscribe((notice) => showAskNotice(notice))
}

/** Stop listening and forget the notice state. Tests only. */
export function _resetAskNoticesForTest(): void {
  stopNotices?.()
  stopNotices = null
  lastHandOff.clear()
  takenBack.clear()
  useAskNoticeStore.setState({ kept: null, notice: null, under: null, behind: [] })
}

/** The last hand-off of each question, by session and text. An answer of an
 *  earlier one, or of one taken back, says nothing more about it. */
const lastHandOff = new Map<string, number>()
let handOffCount = 0
const askKey = (sessionId: string, question: string): string => `${sessionId}\n${question}`
/** Questions taken back with no word yet on whether they went. */
const takenBack = new Set<string>()

/** A question went: said, where it was taken back too late. */
function saidSent(sessionId: string, question: string): void {
  if (takenBack.delete(askKey(sessionId, question))) useAskNoticeStore.getState().show({ sessionId, kind: 'went' }, question)
  else useAskNoticeStore.getState().sent(sessionId, question)
}

/** Take back a question that waits: main types nothing for it from now on. Where main had nothing left to take back, it went. */
export function cancelAsk(sessionId: string, question: string): void {
  const key = askKey(sessionId, question)
  lastHandOff.delete(key)
  takenBack.add(key)
  useAskNoticeStore.getState().drop(sessionId, question)
  void window.electronAPI?.askConductor?.cancel?.({ sessionId, question })
    ?.then((taken) => { if (taken === false && takenBack.has(key)) saidSent(sessionId, question) })
    .catch(() => {})
}

/**
 * Hand a question to the RUNNING Ask session `id`, kept for the dock first.
 *
 * Main types it (askConductor:handOff, WP2 PR 4, P4.3), by the running assistant's own rule, never as the question and Enter in
 * one write: Codex submits no such write (PB3), and Claude Code takes an Enter as a key only in a read under 64 characters. It types
 * only at a ready prompt, never into a question's screen. Main removes the characters Codex's prompt would drop and says so, and says
 * when the question was not sent; the answer is shown here too, so a notice main could not push still lands. The answer is about THIS
 * question, so a not-delivered one keeps it again: Send again and Copy then offer the question that was not sent, not one handed over
 * while it was being typed.
 */
function handQuestionToRunning(id: string, question: string): void {
  useAskNoticeStore.getState().keep(id, question)
  const own = ++handOffCount
  lastHandOff.set(askKey(id, question), own)
  takenBack.delete(askKey(id, question))
  const notDelivered = (reason: SubmitNotDeliveredReason, mainAnswered = false, typed = false): void => {
    // Taken back, or handed over again since. One already written still says so.
    if (!typed && lastHandOff.get(askKey(id, question)) !== own) return
    useAskNoticeStore.getState().keep(id, question)
    // Main answered that it has no such running session while the tab is
    // open and has not ended: its process is still starting (a second click,
    // or a question handed over in its first moments), not closed (review
    // RASK-5).
    const tab = useSessionStore.getState().sessions.find((s) => s.id === id)
    if (mainAnswered && !typed && reason === 'session-gone' && askSessionIsLive(tab)) {
      useAskNoticeStore.getState().show({ sessionId: id, kind: 'not-delivered', reason, starting: true }, question)
      return
    }
    showAskNotice({ sessionId: id, kind: 'not-delivered', reason, typed })
  }
  const handOff = window.electronAPI?.askConductor?.handOff
  if (typeof handOff !== 'function') { notDelivered('session-gone'); return }
  void Promise.resolve()
    .then(() => handOff({ sessionId: id, question }))
    .then((answer) => {
      if (answer?.delivered === true) { saidSent(id, question); return }
      takenBack.delete(askKey(id, question))
      const said = (answer as { reason?: unknown } | null | undefined)?.reason
      notDelivered(isNotDeliveredReason(said) ? said : 'session-gone', isNotDeliveredReason(said), (answer as { typed?: unknown } | null | undefined)?.typed === true)
    })
    .catch(() => notDelivered('session-gone'))
}

/**
 * Open Ask Conductor, optionally with an opening question.
 *
 * If an Ask session is already open it is focused rather than duplicated — the
 * docked pill is a single affordance, not a session factory — and any question
 * is typed into that running session instead. Returns the session id, or '' if
 * the help workspace could not be staged or no assistant is on (the reason
 * lands in useAskErrorStore).
 */
/**
 * In-flight launch, so a second click while the first is still staging the help
 * workspace joins it instead of starting a second session.
 *
 * The guard below reads the session list BEFORE `await help.workspace()`, which
 * checks the help folder file by file in the main process and rebuilds it when
 * it is not exactly the app's own -- comfortably wider than a double-click. Two clicks therefore both saw "no ask session" and both
 * called addSession. That is not a cosmetic duplicate: `Sidebar` filters
 * `kind !== 'ask'` out of the session list and `AskConductorDock` binds to the
 * FIRST ask session, so the second is unreachable from either -- while still
 * being persisted by `buildSessionState` and restored on every launch. The only
 * way to reach it was the tab bar.
 */
let inFlightLaunch: Promise<string> | null = null

export function launchAskConductor(question?: string): Promise<string> {
  listenForAskNotices()
  // The backstop for every entry point (the dock, the command dialog, the
  // Feature Guide, the tip card, anything added later): with neither
  // assistant on, Ask starts nothing, revives nothing and types into nothing.
  // Each entry point shows itself disabled with the reason (askConductorGate);
  // the reason is also recorded here, for a caller that reads the error store.
  if (isAskConductorBlocked()) {
    useAskErrorStore.getState().setError(ASK_CLAUDE_OFF)
    return Promise.resolve('')
  }
  if (inFlightLaunch) {
    // Join the launch already running. A question typed on the second click
    // still has to land, and the session it belongs to is the one being staged,
    // so hand it over once that resolves -- the same hand-over the
    // already-running branch does (through main).
    const askPrompt = normaliseQuestion(question)
    return inFlightLaunch.then((id) => {
      if (id && askPrompt) handQuestionToRunning(id, askPrompt)
      return id
    })
  }
  inFlightLaunch = doLaunchAskConductor(question).finally(() => { inFlightLaunch = null })
  return inFlightLaunch
}

/** Reset the in-flight latch. Tests only. */
export function _resetAskLaunchForTest(): void {
  inFlightLaunch = null
}

/**
 * Hand a question to the Ask session that is running (handQuestionToRunning):
 * the spawn route is spawn-time only, so mid-session main types it.
 *
 * The tab keeps the assistant it started on. When that assistant has been
 * switched off since, nothing is typed into it (nothing is typed into an
 * assistant that is off) and the dock says why; going to the tab, with no
 * question, still works.
 */
function handOverToLive(existing: Session, askPrompt: string | undefined): string {
  const store = useSessionStore.getState()
  const provider: AskConductorProvider = existing.provider === 'codex' ? 'codex' : 'claude'
  if (askPrompt && !askProviderIsOn(provider)) {
    useAskErrorStore.getState().setError(askTabProviderOff(provider))
    return ''
  }
  useAskErrorStore.getState().setError(null)
  store.setActiveSession(existing.id)
  if (askPrompt) handQuestionToRunning(existing.id, askPrompt)
  return existing.id
}

/**
 * REVIVE an Ask session whose process has exited, rather than write into the
 * void. Bumping `createdAt` changes the TerminalView key, so the pane remounts
 * and respawns, and `askPrompt` then rides that spawn -- the same mechanism a
 * first launch uses, so the question is delivered by the path that is already
 * tested rather than by a second one. The id is deliberately KEPT: the tab,
 * its place in the strip and anything holding a reference to it all survive,
 * and the user gets their question answered in the tab they asked it from.
 *
 * A revive is a new start, so it reads the provider again (P4.3): when the
 * choice, or which assistants are on, changed since the tab last ran, it
 * starts on the assistant Ask starts on now. The previous assistant's account
 * and conversation fields do not come along, and the new one's account is
 * decided as on a first launch; on the same assistant the account was decided
 * when the session was first opened, and the revive must not re-pop the
 * picker over it, which is what restart does too. Either way the previous
 * run's live state is cleared by the one list a restart clears too
 * (sessionStore NEW_RUN_CLEARED; the revive sets its own askPrompt after it).
 * `dir` is the help folder just rebuilt for this start.
 */
function revive(existing: Session, askPrompt: string | undefined, dir: string, provider: AskConductorProvider): string {
  const store = useSessionStore.getState()
  const sameProvider = (existing.provider === 'codex' ? 'codex' : 'claude') === provider
  const providerFields = sameProvider
    ? (provider === 'codex' && !existing.codexOptions ? askProviderFields('codex') : {})
    : {
        ...askProviderFields(provider),
        model: '',
        profileId: undefined,
        providerAccountId: undefined,
        accountEmail: undefined,
        accountColour: undefined,
        resumeUuid: undefined,
        resumeCwd: undefined,
        reasoningEffort: undefined,
      }
  clearSpawned(existing.id)
  store.removeSession(existing.id)
  store.addSession({
    ...existing,
    ...providerFields,
    ...NEW_RUN_CLEARED,
    id: existing.id,
    askPrompt,
    // It is being started again, so it reads as live: a second press hands over and does not replace the question.
    neverStarted: undefined,
    workingDirectory: dir,
    status: 'idle',
    createdAt: Date.now(),
  })
  if (sameProvider) useAccountGateStore.getState().markPredetermined(existing.id)
  store.setActiveSession(existing.id)
  if (askPrompt) useAskNoticeStore.getState().keep(existing.id, askPrompt)
  return existing.id
}

async function doLaunchAskConductor(question?: string): Promise<string> {
  const askPrompt = normaliseQuestion(question)

  const existing = findAskSession(useSessionStore.getState().sessions)
  if (existing && askSessionIsLive(existing)) return handOverToLive(existing, askPrompt)

  // A first launch and a revive both start a process in the help folder, so
  // both have it rebuilt to exactly the app's own files first: nothing a
  // session wrote there may reach the next one (help-workspace.ts).
  let dir: string | null = null
  try {
    dir = await window.electronAPI.help.workspace()
  } catch {
    dir = null
  }
  if (!dir) {
    useAskErrorStore.getState().setError(WORKSPACE_FAILED)
    return ''
  }

  // Read AFTER the await: the switches may have flipped meanwhile.
  const provider = askConductorProviderNow()
  if (!provider) {
    useAskErrorStore.getState().setError(ASK_CLAUDE_OFF)
    return ''
  }
  useAskErrorStore.getState().setError(null)

  // Re-read AFTER the await. The latch above covers the ordinary double-click,
  // but the store is a live singleton and this function is not the only thing
  // that can add (or restart) a session while the folder is checked. Cheap, and
  // it makes the "one ask session" claim true by construction rather than by
  // timing.
  const now = findAskSession(useSessionStore.getState().sessions)
  if (now) return askSessionIsLive(now) ? handOverToLive(now, askPrompt) : revive(now, askPrompt, dir, provider)

  const store = useSessionStore.getState()
  const id = generateId()
  store.addSession({
    id,
    // Deliberately NO configId: this session is not a launched saved config,
    // and nothing must file it as one.
    kind: 'ask',
    askPrompt,
    label: ASK_LABEL,
    workingDirectory: dir,
    model: '',
    // The identity blue, so the tab tint reads as the brand mark it carries.
    color: '#5d8bf0',
    identityColorKey: 'lavender',
    status: 'idle',
    createdAt: Date.now(),
    // Pinned local: SSH never carries the opening question.
    sessionType: 'local',
    ...askProviderFields(provider),
  })
  if (askPrompt) useAskNoticeStore.getState().keep(id, askPrompt)
  // NOTE: markSessionForResumePicker is deliberately NOT called. Both resume-
  // picker branches of buildClaudeLaunchCommand return before the positional
  // prompt is appended, so routing a first launch through the picker would drop
  // the question with no error. "Past discussions" restarts the session and
  // asks for the picker instead, which takes the ordinary picker path.
  return id
}
