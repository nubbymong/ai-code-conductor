// The session input module (2.1.3-beta.9 section A1; ADR-030 component row
// 3's submit): the one door through which main types into a session on its
// own initiative. Main decides here what goes in for the Watchdog's retry
// (submitRetry), an Agent Canvas marker (submitMarker) and Ask
// Conductor's question (askQuestion for a launch, handOffAskQuestion for a
// live tab), and nowhere else. A Claude Code marker is the one main does not type itself: the
// Claude Code package hands it to canvas/claude-marker-typing.ts, which has
// the renderer type it at main's request (in a tab through the session helper
// on its machine the renderer types the line alone, and the package types its
// Enter through the write port: 2.1.3-beta.19 section 6.1).
// tests/unit/main/session-input-ownership.test.ts holds every other place in
// main that types into a session to a shrinking allow-list.
//
// ONE SEAM (2.1.3-beta.18 section 4; ADR-030 component
// rows 3 and 14). Each door used to ask one question, "is it Codex?", and
// type Claude Code's way for every other session. Now it asks which provider
// runs the session (the port's providerOf) and types through that provider's
// run screen, by the package's rule for the door (SessionRunScreen's retry,
// prompt, marker and ask; since 2.1.3-beta.21 clipboard, and until its
// deletion in 2.1.3-beta.22 image): the Codex package's members are the Codex
// calls this module made (providers/codex/run-screen-doors.ts), and the
// Claude Code package's are the Claude Code rules this module typed
// (providers/claude/run-screen.ts), moved there unchanged. A provider with no
// member for a door takes nothing there and the door logs one line: no
// session is ever typed into by another provider's rule. What the doors
// still decide themselves is the same for every provider: the order of a
// session's presses and pastes, the repeat window, "Type it only", the
// clipboard door's checks, each door's waits (handed to the member), the dock's
// notices and the logs. Nothing typed into a Claude Code or Codex session
// changes by one byte, in order or in time. The sections below that say
// "Claude Code's" or "Codex's" describe those packages' members.
//
// Since 2.1.3-beta.9 section A2 it also pastes a channel message (pasteEnvelope) and types
// the quit keys into a CLI the app started (sendExitKeys, for the PTY
// manager's gracefulExitPty only, which decides which sessions get them).
//
// Since 2.1.3-beta.15 section B3 the quit keys are not
// this module's: each provider package names its own (SessionProvider.exitKeys),
// reached through the registry, and sendExitKeys types the session's. Claude
// Code's are the ones this module typed before; Codex's are Escape, Ctrl-C at
// 30 ms and Ctrl-C again at 1,500 ms, with no /exit. That changes what a Codex
// session's quit types, written at sendExitKeys, and nothing else said below.
//
// Since 2.1.3-beta.10 section A1 (#333) it also types a command bar prompt
// button's text (submitPrompt), asked by the renderer over pty:submitPrompt.
// That door is new, not moved: it has its own rule, order and delay, written
// at it. Everything said below about the moved bodies is about the others.
//
// Since 2.1.3-beta.21 phase 2 (ADR-032) every picture goes
// in through the CLI's own clipboard paste: a door, pasteFromClipboard, types
// the CLI's paste key as one write for the paste module (src/main/paste),
// then reads its placeholder and, for a press from outside the terminal and
// for Snap, types the sentence and Enter, through the run screen's
// `clipboard` member. No path. The image path door it replaced (submitImage,
// 2.1.3-beta.16 X1 and 2.1.3-beta.17 C6: a saved image's path as a
// bracketed paste, asked over pty:submitPrompt) stayed for one beta behind
// a test switch and was deleted in 2.1.3-beta.22.
//
// Since 2.1.3-beta.10 section A2 the Watchdog's retry comes in through one
// door, submitRetry: a Codex session's goes through the Codex package's
// submit primitive, as a canvas marker's does, instead of the raw writer
// (typeKeys, removed) the Watchdog typed it through by a rule of its own; a
// Claude Code session's is the tmux leave key on an SSH Persistent session,
// then the line and Enter in one write, unchanged (since 2.1.3-beta.18
// section 4 the Claude Code package's retry member). That changes how a Codex
// retry is typed, written at submitRetry, and nothing else said below. Since
// the 2.1.3-beta.18 fix round a tab through the session helper on its machine
// gets the retry's Enter as its own write (RunScreenTyping.wholeWrites),
// written at submitRetry too, and since PR 763 fix round 9 every Claude Code
// tab does.
//
// Each function's body moved here from the PTY manager as it was: nothing
// typed, its order or its timing changed, and no queue, delay or check added,
// but for what beta.9's A2 changed in sendExitKeys, described at that function: it
// writes each quit key only while the terminal it was handed is still the
// session's, and a key whose write fails is dropped rather than thrown. (Like
// every door that types through a port, pasteEnvelope also throws before the
// ports are registered.)
// The rules of WHEN to type stay where they were (the Watchdog's in
// watchdog/session-watchdog.ts, the Claude Code marker's in
// canvas/claude-marker-typing.ts, the Codex composer's in the Codex package);
// they type only through what this module hands them.
//
// ONE WAY ROUND. This module imports nothing from the PTY manager: the PTY
// manager registers its ports here when it loads (setSessionInputPorts), so
// the imports run one way. Every byte this module types into a terminal goes
// through the port's write (writePty, unchanged: its duplicate guard, its
// 256-byte chunking and its launch-pending buffer), whether a door writes it
// or a run screen's member writes it through the RunScreenTyping the door
// hands it, or through the Codex package's own submit primitive; a provider
// package is reached only through the provider registry, as the PTY manager
// reaches it (WP1 rule R4: no deep import into a provider package).
// The two beta.9 A2 doors are the exceptions, as they were in the PTY manager: a
// channel envelope and the quit keys are written to the session's terminal
// process itself, never through writePty's duplicate guard, and each only
// while that process is still the session's (for the quit keys, new in beta.9's A2).
import type { BrowserWindow } from 'electron'
import type { IPty } from 'node-pty'
import { getProvider } from '../providers'
import type { ExitKey, HeldScreenRows, RunScreenClipboardResult, RunScreenTyping, SessionRunScreen } from '../providers/types'
import type { ProviderId } from '../../shared/types'
import { PROVIDER_IDS } from '../../shared/providers'
import { IPC } from '../../shared/ipc-channels'
import { TMUX_WHEEL_EXIT_KEY } from '../../shared/tmux-wheel'
import type { SubmitTextResult, AskConductorNotice, PromptButtonResult } from '../../shared/types'
import { MARKER_FALLBACK_FLUSH_MS } from '../canvas/canvas-marker-queue'
import { typeLaunchFirstCommand } from './first-command'
import { logInfo } from '../debug-logger'
import { isAskConductorSession } from '../ask-conductor/ask-sessions'
import { PasteQueue } from '../paste-queue'
import { hold } from '../sessions/release-table'
import { runChunkedWrite, WRITE_CHUNK_SIZE, WRITE_CHUNK_DELAY } from '../pty-chunked-write'
import { isRemoteHelperTab, remoteTabScreen } from '../remote-helper'
import type { OwedWritesRun } from '../remote-helper/session'
import type { PictureKey } from '../session-helper/picture-press'
import { PROMPT_ENTER_DELAY_MS, REPEAT_WINDOW_MS } from './enter-delay'

/** What the PTY manager lends this module, registered when it loads. */
export interface SessionInputPorts {
  /** writePty, unchanged: every byte this module types into a terminal, but a channel envelope's and the quit keys, which go to the run itself (pasteEnvelope, sendExitKeys). */
  write: (sessionId: string, data: string) => void
  /** The session's current terminal process (its ptyProcess), or none. A
   *  restart is a new one. */
  run: (sessionId: string) => IPty | undefined
  /** Whether the session's launch wrapped its CLI in a tmux persistence
   *  session on the host (an SSH Persistent session). */
  tmuxWrapped: (sessionId: string) => boolean
  /** 2.1.3-beta.18 section 4: the provider whose CLI the session's terminal
   *  runs now (the one its live PTY was started for; for a Terminal only SSH
   *  tab whose launch line the app typed, the SSH surface's, as the quit keys
   *  read it), or null: a plain shell, or no session. Every door types
   *  through that provider's run screen, and only through it. */
  providerOf: (sessionId: string) => ProviderId | null
  /** Whether the session's own provider recorded the run as an Ask Conductor launch, so that its later questions are typed here (today a Codex session launched as Ask). A launch pty:spawn marked counts too (ask-conductor/ask-sessions.ts). */
  isAskSession: (sessionId: string) => boolean
}

/** L16.4: a run screen that can say whether its
 *  CLI's prompt is up to take typed text, and if not the answer that says
 *  why (null when up; the Claude Code package's, from 2.1.3-beta.31). Not yet
 *  a member of SessionRunScreen (providers/types.ts, a file no beta.31 lane
 *  that reaches it owns): read where a run screen has it, by its shape, never
 *  by a provider's name. Declared once, here, where it is read; the Claude
 *  Code package's run screen gives it (providers/claude/run-screen.ts). */
export type PromptRefusalReader = { promptRefusal?: (sessionId: string, typing: RunScreenTyping) => Promise<PromptButtonResult | null> }

let ports: SessionInputPorts | null = null

/** The PTY manager's registration, once, when it loads. A second one throws
 *  and leaves the first in place: nothing else may redirect what the doors
 *  type. */
export function setSessionInputPorts(p: SessionInputPorts): void {
  if (ports) throw new Error('session input: the ports are already registered')
  ports = p
}

function port(): SessionInputPorts {
  if (!ports) throw new Error('session input: the PTY manager has not registered its ports')
  return ports
}

/** 2.1.3-beta.18 section 4: the run screen of the
 *  provider that runs `sessionId` (the port's providerOf), from the registered
 *  provider: main reaches a provider package only through the registry,
 *  never by importing it, and never by a provider's name. Undefined for a
 *  session no provider runs, or whose provider is not registered or has no
 *  run screen. (It replaces codexRunScreen, which fetched the Codex package's
 *  by name for every session.) Throws before the PTY manager registers its
 *  ports, as every door does. */
function screenOf(sessionId: string): SessionRunScreen | undefined {
  const p = port()
  let id: ProviderId | null
  try { id = p.providerOf(sessionId) } catch { return undefined }
  if (!id) return undefined
  try { return getProvider(id).runScreen } catch { return undefined }
}

/** A door the session's provider has no member for: nothing is typed (never
 *  another provider's way), and one log line says so, by the session and the
 *  door only. */
function notTaken(sessionId: string, what: string): void {
  logInfo(`[session-input] ${sessionId}: ${what} was not taken: the session's provider has no rule for it, so nothing was typed`)
}

/** What a door hands a run screen's member (RunScreenTyping) for `run`, the
 *  session's terminal process when the door was asked: the write port, the
 *  tmux leave key on an SSH Persistent session (read now, when the door is
 *  asked), whether the session is a tab through the session helper on its
 *  machine (wholeWrites, read now too, from the remote helper's own record of
 *  the tabs it started), whether the run is still the session's, and
 *  textSettled; for such a tab whose connection reads its holder's screen,
 *  that read (heldScreen, 2.1.3-beta.21: Claude Code's clipboard paste reads
 *  its placeholder there, ADR-032). 2.1.3-beta.31 (plan
 *  section 3.4): a tab the session helper holds on this computer hands its
 *  own terminal's holder read too (HelperPty.screenRead, while its
 *  connection reads the holder's screen): the renderer's view may be hidden
 *  behind the canvas pane, or drawn at a size its holder is not at after
 *  restarts, and the holder's screen is the program's own.
 *  #85: the wheel opens tmux's scrollback view on an SSH Persistent session,
 *  and copy-mode swallows input, so a pane the user scrolled up in would take
 *  a retry or a prompt instead of the CLI. The leave key is given for every
 *  wrapped session because main cannot see copy-mode: outside it, tmux's root
 *  table binds that key to nothing (verified against tmux 3.4, 2026-09-20). */
function typingFor(sessionId: string, run: IPty | undefined): RunScreenTyping {
  const p = port()
  const helperTab = isRemoteHelperTab(sessionId)
  // 2.1.3-beta.31: a run the session helper holds on this
  // computer hands its holder's screen read (HelperPty.screenRead, read off
  // the run itself, as owedWritesOf reads its run); a run node-pty started, a
  // held run on the usual way, or one whose connection reads no screen now
  // hands none.
  const localRead = helperTab ? undefined : (run as { readonly screenRead?: unknown } | undefined)?.screenRead
  const heldScreen = helperTab
    ? remoteTabScreen(sessionId)
    : typeof localRead === 'function'
      ? (localRead as () => Promise<HeldScreenRows>)
      : undefined
  // 2.1.3-beta.25: a write owed to such a tab's session
  // goes through the write port while `run` is still the session's, and into
  // the holder while a kept tab, closed, restarted or quit, waits for it.
  const owed = helperTab ? owedWritesOf(run) : null
  return {
    leave: p.tmuxWrapped(sessionId) ? TMUX_WHEEL_EXIT_KEY : '',
    wholeWrites: helperTab,
    live: () => !!run && p.run(sessionId) === run,
    write: (data) => p.write(sessionId, data),
    settled: (data, delayMs) => textSettled(data, delayMs),
    ...(heldScreen ? { heldScreen } : {}),
    ...(owed
      ? {
          owedWrite: (data: string, after: Promise<void>) => owed.owedWrite(data, after, () => {
            if (p.run(sessionId) !== run) return false
            p.write(sessionId, data)
            return true
          }),
          lettingGo: () => owed.lettingGo,
        }
      : {}),
  }
}

/** #861: the read of a session's run's holder's screen now, as its doors are
 *  handed it; undefined where no session helper holds the run. Reads only. */
export function heldScreenFor(sessionId: string): (() => Promise<HeldScreenRows>) | undefined {
  return typingFor(sessionId, port().run(sessionId)).heldScreen
}

/** 2.1.3-beta.25: the run, when it takes writes owed to
 *  its session through a close, a Restart or a quit (a tab through the
 *  session helper on its machine: the remote helper's RemoteHelperPty), read
 *  off the run itself; null for every other. */
function owedWritesOf(run: IPty | undefined): OwedWritesRun | null {
  const r = run as Partial<OwedWritesRun> | undefined
  return r && typeof r.owedWrite === 'function' ? (r as OwedWritesRun) : null
}

/** Every registered provider's run screen, each handed to `each`. */
function eachRunScreen(each: (screen: SessionRunScreen) => void): void {
  for (const id of PROVIDER_IDS) {
    let screen: SessionRunScreen | undefined
    try { screen = getProvider(id).runScreen } catch { continue }
    if (screen) each(screen)
  }
}

/** 2.1.3-beta.18 section 4: a session's run ended or its session went (the
 *  PTY manager's launch failure and teardown): each registered provider's run
 *  screen closes its reading of it, if it has one (a submission still
 *  waiting on it reports the session gone and types nothing more). Every
 *  provider's, not the one providerOf names: by then the session's terminal
 *  may be gone. A run screen with nothing for the session does nothing. */
export function closeRunScreens(sessionId: string): void {
  eachRunScreen((screen) => screen.close(sessionId))
}

/** 2.1.3-beta.18 section 4: the PTY manager's resize of a session's terminal,
 *  for each registered provider's reading of it (a holder keeps its own size;
 *  a run screen with nothing for the session does nothing). */
export function resizeRunScreens(sessionId: string, cols: number, rows: number): void {
  eachRunScreen((screen) => screen.resize(sessionId, cols, rows))
}

/** 2.1.3-beta.10 section A2: how long the Watchdog's retry waits for a CLI's
 *  ready, empty composer, where its provider's rule reads one (Codex's),
 *  before it answers not delivered. */
export const RETRY_CODEX_READY_WAIT_MS = 5_000

/**
 * 2.1.3-beta.10 section A2: the Watchdog's retry into a
 * session, by its CLI's rule (since 2.1.3-beta.18 section 4 the retry member
 * of the run screen of the provider that runs it). The Watchdog decides when
 * to retry and what; this decides only how the retry is typed.
 *
 * - A Codex session's goes through the Codex package's submit primitive, as a
 *   canvas marker's and Ask Conductor's question do: typed only at Codex's
 *   ready, empty composer (ready on two reads 300 ms apart), its Enter only
 *   once the text is confirmed on screen, a text not confirmed taken back with
 *   Ctrl+U (only while the composer holds nothing but it), and only into the
 *   run whose screen it read. The answer says whether it was delivered, and why
 *   not. Its RETRY_CODEX_READY_WAIT_MS counts from this call (`readyBy`), so
 *   a retry queued behind another submission for the run is not typed later
 *   than that; and `stillWanted`, the Watchdog's "its incident is still the
 *   one it was sent for", is asked before each poll and just before the text
 *   is typed: an incident that is over leaves the retry untyped (PR #746
 *   review).
 * - A Claude Code session's (on this computer, held by the session helper,
 *   or over SSH) is the line, then Enter as its own write
 *   PROMPT_ENTER_DELAY_MS after the line's last slice, and only while the run
 *   is still the one the line went to, as a prompt button's Send goes; on an
 *   SSH Persistent session each write starts with the leave key. It answers
 *   nothing. It is typed at once, as the Watchdog decides, so `stillWanted`
 *   has nothing to guard there; the same text asked again within 300 ms is
 *   dropped. Claude Code takes a control character as a key only in a read
 *   shorter than 64 characters, so a line and its Enter in one write that
 *   reached it as one read stayed typed and unsent: first seen in a tab
 *   through the session helper on its machine (split in the 2.1.3-beta.18
 *   fix round), then on a local Windows tab (every tab split in PR 763 fix
 *   round 9).
 * - A session whose provider has no retry rule (or no provider, or none
 *   registered) gets nothing typed, one log line, and the answer not
 *   delivered (`session-gone`), so the Watchdog logs it.
 *
 * Throws before the PTY manager registers its ports, as every door does.
 */
export function submitRetry(sessionId: string, text: string, stillWanted?: () => boolean): void | Promise<SubmitTextResult> {
  const screen = screenOf(sessionId)
  if (!screen?.retry) {
    notTaken(sessionId, 'a Watchdog retry')
    return Promise.resolve({ delivered: false, reason: 'session-gone' })
  }
  return screen.retry(sessionId, text, {
    readyWaitMs: RETRY_CODEX_READY_WAIT_MS,
    readyBy: Date.now() + RETRY_CODEX_READY_WAIT_MS,
    ...(stillWanted ? { stillWanted } : {}),
    enterDelayMs: PROMPT_ENTER_DELAY_MS,
  }, typingFor(sessionId, port().run(sessionId)))
}

/** #333: how long a prompt button's Enter follows the last slice of its text. Set in
 *  ./enter-delay.ts, which the Claude Code and Codex packages' run screens
 *  read too (the wait their held terminals' queued lone Enter keeps). */
export { PROMPT_ENTER_DELAY_MS }
/** #333: the same text pressed again for a session within this long is
 *  dropped (the window of writePty's duplicate guard, which a write that does
 *  not end in Enter no longer reaches). Set in ./enter-delay.ts, the one
 *  value Claude Code's run screen drops a repeated retry by too. */
export const PROMPT_REPEAT_WINDOW_MS = REPEAT_WINDOW_MS
/** 2.1.3-beta.45 (#904): a prompt press with no answer for this long says it
 *  waits, whatever it waits for, so a text a program takes in slowly is not a
 *  press that seems to have done nothing. */
export const PROMPT_SLOW_SAID_MS = 3_000
/** #333: how long a Codex session's prompt button waits for Codex's ready,
 *  empty composer before it answers busy. */
export const PROMPT_CODEX_READY_WAIT_MS = 5_000
/** #333: the longest text a Codex session's prompt button hands the submit
 *  primitive, in code points: the most it is known to type and confirm
 *  (askConductor:handOff caps a question at 8,000). It types the text in one
 *  write, unsliced, and a missed confirm waits out a window that grows with
 *  the length before it takes the text back. A longer one is refused. */
export const PROMPT_CODEX_MAX_CODE_POINTS = 8_000

/** Send the prompt (the default), or type it only (Settings, Custom
 *  Commands): main reads which from the saved settings at each press. */
export type PromptButtonMode = 'send' | 'type'

/** Each session's prompt presses and clipboard pastes (pasteFromClipboard),
 *  one at a time in the order asked for: the tail of its chain, kept only
 *  while one is in hand. */
const promptChains = new Map<string, Promise<unknown>>()
/** Each session's last prompt press: kept until it has its answer (however
 *  long it waits or takes, #853, #904), and after it for the rest of the
 *  repeat window, so the same text is not queued to go twice. */
const lastPromptPress = new Map<string, PromptPress>()
/** One press: its text and time, whether it is still in hand (no answer yet), whether it waits, whether its caller still wants it, and its answer (a double of it takes that one). */
interface PromptPress { text: string; at: number; inHand: boolean; waiting?: boolean; wanted?: () => boolean; answer?: Promise<PromptButtonResult> }

const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })

/** Resolves `delayMs` (PROMPT_ENTER_DELAY_MS unless given) after the last
 *  slice writePty cuts `data` into has gone (a write over WRITE_CHUNK_SIZE units goes in slices
 *  WRITE_CHUNK_DELAY ms apart, pty-chunked-write.ts). The delay first, then
 *  one WRITE_CHUNK_DELAY wait per slice after the first. Counted from the
 *  slices, not from the call: a slice still to go when the delay ends (main
 *  was held up, or writePty held the text for a launch line and is replaying
 *  it) had its timer set before each of these waits is, and timers of one
 *  length run in the order they were set, so each wait ends only after one
 *  more slice went. */
async function textSettled(data: string, delayMs: number = PROMPT_ENTER_DELAY_MS): Promise<void> {
  await wait(delayMs)
  const slices = data.length > WRITE_CHUNK_SIZE ? Math.ceil(data.length / WRITE_CHUNK_SIZE) : 1
  for (let i = 1; i < slices; i++) await wait(WRITE_CHUNK_DELAY)
}

/**
 * One press, typed, into `pressedFor` only: the terminal process the session
 * had when the press was taken (submitPrompt). A press that waited behind
 * another while the session restarted types nothing into the new process.
 * Every typed outcome ends only once its text has settled (textSettled), so
 * the next press cannot land between its slices. Since 2.1.3-beta.18
 * section 4 a Send is the prompt member of the run screen of the provider
 * that runs the session, handed the door's waits and the run; "Type it only"
 * is this door's own, for any provider with that member, the text as its
 * `typedText` gives it where it has one; a provider without the prompt
 * member takes nothing (`session-gone`, and one log line). Never rejects: a
 * write that throws is the session gone.
 */
async function typePrompt(sessionId: string, text: string, mode: PromptButtonMode, pressedFor: IPty | undefined, onWaiting?: () => void, stillWanted?: (writing?: boolean) => boolean): Promise<PromptButtonResult> {
  const gone: PromptButtonResult = { outcome: 'not-sent', reason: 'session-gone' }
  try {
    const typing = typingFor(sessionId, pressedFor)
    // No process: writePty would hold the text for a later start. Taken back
    // by its caller while it waited behind another: not typed.
    if (!typing.live() || stillWanted?.() === false) return gone
    const screen = screenOf(sessionId)
    if (!screen?.prompt) {
      notTaken(sessionId, 'a prompt button\'s text')
      return gone
    }
    if (mode === 'send') {
      return await screen.prompt(sessionId, text, { readyWaitMs: PROMPT_CODEX_READY_WAIT_MS, maxCodePoints: PROMPT_CODEX_MAX_CODE_POINTS, enterDelayMs: PROMPT_ENTER_DELAY_MS, ...(onWaiting ? { onWaiting } : {}), ...(stillWanted ? { stillWanted } : {}) }, typing)
    }
    // L16.4: a run screen that can say whether
    // its CLI's prompt is up is asked first, so the text is never typed into
    // a question or a picker in its place, where a typed digit or y chooses
    // an option (Claude Code's development channels warning, a permission
    // question). A run screen without that reading types as before.
    const promptRefusal = (screen as SessionRunScreen & PromptRefusalReader).promptRefusal
    const refusal = typeof promptRefusal === 'function' ? await promptRefusal(sessionId, typing) : null
    if (refusal) return refusal
    const data = `${typing.leave}${screen.typedText?.(text) ?? text}`
    // The caller is told the text goes now (it can no longer be taken back).
    if (stillWanted?.(true) === false) return gone
    typing.write(data)
    await textSettled(data)
    return { outcome: 'typed' }
  } catch {
    return gone
  }
}

function promptOutcomeWords(result: PromptButtonResult): string {
  switch (result.outcome) {
    case 'sent': return 'sent'
    case 'typed': return result.reason ? `typed and not sent (${result.reason})` : 'typed only, as the setting says'
    case 'dropped': return 'pressed again within the repeat window, so dropped'
    default: return `not sent (${result.reason})`
  }
}

/**
 * #333 (2.1.3-beta.10 section A1): a command bar prompt button's text for the
 * agent in a session's main pane, by one rule for every session, on this
 * computer and over SSH. `mode` is the user's setting, which main reads.
 *
 * - Type: only where the run screen says its CLI's prompt is up, when it can
 *   (since 2.1.3-beta.31, L16.4: Claude Code's; otherwise nothing is typed and
 *   the answer is not sent, `prompt-on-screen`), the text through the write
 *   port (writePty: its 256-byte slices and
 *   its launch-pending buffer still apply), after the tmux leave key for an
 *   SSH Persistent session as the Watchdog's retry does, and no Enter.
 * - Send, a Claude Code session (on this computer, held by the session
 *   helper or over SSH; the Claude Code package's prompt member since
 *   2.1.3-beta.18 section 4): the text as above, then Enter as its own
 *   write PROMPT_ENTER_DELAY_MS after the text's last slice went (textSettled),
 *   and only while the session's terminal process is still the one the text
 *   went to; on an SSH Persistent session the Enter's write starts with the
 *   leave key too. The Enter never rides in the text's write: Codex takes one
 *   write of both as a paste and never submits it, and #333 reports a session
 *   on this computer where such a write was typed and not sent.
 * - Send, a Codex session (the Codex package's prompt member): the Codex
 *   package's submit primitive, as canvas
 *   notes and Ask Conductor use it, with PROMPT_CODEX_READY_WAIT_MS to wait
 *   for the ready, empty composer; its answer is the answer. A text it refuses
 *   before typing (since 2.1.3-beta.31, a control character other than a line
 *   break or a tab) is not typed at all, and the answer is not sent
 *   (`refused-text`). A text over PROMPT_CODEX_MAX_CODE_POINTS is not handed
 *   to it: nothing is typed, and the answer is not sent (`refused-text`).
 * - A session whose provider has no prompt member (or no provider): nothing
 *   is typed, in either mode, and the answer is not sent (`session-gone`).
 *
 * A press types only into the terminal process the session had when it was
 * pressed: none, or one replaced while the press waited, takes nothing
 * (`session-gone`). The same text pressed again for the session while the
 * press before it has no answer yet, or within PROMPT_REPEAT_WINDOW_MS of it,
 * is dropped, unless that one was refused with nothing typed. A session's presses go one at a time in
 * the order pressed: a second waits for the first one's Enter (or its answer,
 * on Codex), and for a typed one's text to settle. A press in the first
 * 300 ms of a local Claude Code launch, while writePty holds writes for the
 * launch line, gets its Enter after the held text too: the hold ends on a
 * 300 ms timer set when the session started, before this press's own 300 ms
 * wait was set, so the replay has started when that wait ends, and the slice
 * waits after it follow the replayed slices. The log
 * names a prompt by its length only. Throws before the PTY manager registers
 * its ports, as every door does; otherwise never rejects.
 *
 * Claude Code's rule lived here, in this module, until 2.1.3-beta.18
 * section 4 moved it, unchanged, into the Claude Code package's run screen
 * (providers/claude/run-screen.ts).
 */
export function submitPrompt(sessionId: string, text: string, mode: PromptButtonMode, onWaiting?: (canTakeBack: boolean) => void, stillWanted?: (writing?: boolean) => boolean): Promise<PromptButtonResult> {
  const pressedFor = port().run(sessionId)
  const chars = [...text].length
  const now = Date.now()
  const last = lastPromptPress.get(sessionId)
  // A press its caller took back is not one a new press repeats.
  if (last && last.text === text && last.wanted?.() !== false && (last.inHand || now - last.at < PROMPT_REPEAT_WINDOW_MS)) {
    const why = now - last.at < PROMPT_REPEAT_WINDOW_MS ? promptOutcomeWords({ outcome: 'dropped' }) : 'pressed again before the first had its answer, so dropped'
    logInfo(`[prompt-button] ${sessionId}: a prompt of ${chars} characters ${why}`)
    return Promise.resolve({ outcome: 'dropped' })
  }
  const press: PromptPress = { text, at: now, inHand: true, ...(stillWanted ? { wanted: stillWanted } : {}) }
  const forget = (): void => { if (lastPromptPress.get(sessionId) === press && !press.inHand) lastPromptPress.delete(sessionId) }
  // What the caller was last told of the wait: nothing yet, or whether the
  // text can still be taken back. A text being written cannot; one that waits
  // (for a turn, for the prompt, behind another press) can.
  let writing = false
  let said: boolean | undefined
  const say = (canTakeBack: boolean): void => {
    if (said === canTakeBack) return
    said = canTakeBack
    press.waiting = true
    try { onWaiting?.(canTakeBack) } catch { /* the caller's own */ }
  }
  const waits = (): void => say(true)
  // The run screen's asks of the caller, heard here too: `writing` true as it
  // writes the text, false once it took it back out to type it later.
  const wanted = stillWanted && ((now?: boolean): boolean => {
    if (now !== undefined) {
      writing = now
      if (said !== undefined) say(!now)
    }
    return stillWanted(now)
  })
  lastPromptPress.set(sessionId, press)
  setTimeout(forget, PROMPT_REPEAT_WINDOW_MS)
  // A press goes after the one before it, so it waits with one that waits.
  if (last?.waiting) waits()
  const slow = onWaiting ? setTimeout(() => { if (said === undefined && press.wanted?.() !== false) say(!writing) }, PROMPT_SLOW_SAID_MS) : undefined
  const before = promptChains.get(sessionId)
  const go = (): Promise<PromptButtonResult> => typePrompt(sessionId, text, mode, pressedFor, waits, wanted)
  const next = (before ? before.then(go, go) : go()).then((result) => {
    clearTimeout(slow)
    press.waiting = press.inHand = false
    // A refusal that typed nothing leaves nothing a new press could repeat.
    const nothingWent = result.outcome === 'not-sent' && result.typed !== true
    if (nothingWent || Date.now() - press.at >= PROMPT_REPEAT_WINDOW_MS) forget()
    logInfo(`[prompt-button] ${sessionId}: a prompt of ${chars} characters ${promptOutcomeWords(result)}`)
    return result
  })
  press.answer = next
  promptChains.set(sessionId, next)
  void next.then(() => { if (promptChains.get(sessionId) === next) promptChains.delete(sessionId) })
  return next
}

/** 2.1.3-beta.16 X1.2: the longest sentence typed after a picture. */
export const IMAGE_SENTENCE_MAX_CHARS = 1_000

/** Whether `text` holds a control character (C0, DEL or C1): in a sentence
 *  one could be read as keys. */
function hasControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) return true
  }
  return false
}

/** ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.3): how long the clipboard
 *  paste waits for the CLI's image placeholder after its key. The rule, fixed
 *  in PW1's header before it ran: PW1's worst case at 3 busy processes, for
 *  the key the app sends on Windows (ESC v), over both CLIs, times 2, at most
 *  10 s. Applied to every PW1 reading (review round 1, R1-1), so 10 s, the
 *  cap. Probe run 46128029706 (GitHub's Windows runner, 4 CPUs, the app's
 *  bundled ConPTY, the app on a fresh, empty PowerShell module analysis
 *  cache): Claude Code 2.1.332's own clipboard read (Windows PowerShell),
 *  for ESC v, showed no placeholder within PW1's 15 s bound at 0, 1, 2 and
 *  3 busy processes (4 of 4); the one placeholder seen, 13.7 s into the
 *  grade 1 Ctrl+V row, is most likely that grade's ESC v read ending late
 *  (Claude Code ignores Ctrl+V on Windows, run 46128921672). So its worst
 *  case is over 15 s and twice that is over the cap. On a warm cache (probe
 *  run 46128921672) it showed "[Image #1]" 926, 914, 1030 and 1250 ms after
 *  ESC v at 0, 1, 2 and 3 busy processes; Codex 0.157.1 31 to 76 ms there and
 *  31 to 120 ms on the cold cache (it reads the clipboard without
 *  PowerShell); every turn carried the picture by its decoded pixels. (Claude
 *  Code ignored Ctrl+V on Windows at every grade, as its table says.) The
 *  gate's presses (runs 46129823039 and 46130805592, at 2.5 s) stand: the
 *  poll stops at the placeholder, so the longer wait changes only a press
 *  whose CLI shows none, which then waits up to 10 s before it says so,
 *  instead of saying so while a slower computer's CLI is still reading the
 *  picture. */
export const CLIPBOARD_PLACEHOLDER_WAIT_MS = 10_000
/** ADR-032: how long the Enter follows the sentence typed after the picture.
 *  It is the wait probe P11 measured with (helper/probes/p11-probe.cjs; the
 *  Windows test machine, Claude Code 2.1.330, 2026-11-23), first used in
 *  2.1.3-beta.16 X1.2 by the image path door that 2.1.3-beta.22 deleted. */
export const CLIPBOARD_ENTER_DELAY_MS = 700
/** ADR-032: how long a press from outside the terminal, or Snap, waits for
 *  a CLI's ready, empty composer before its key, where the CLI's rule reads
 *  one (Codex's), as a prompt button does. */
export const CLIPBOARD_READY_WAIT_MS = PROMPT_CODEX_READY_WAIT_MS

/** What the clipboard paste door did (pasteFromClipboard): the run screen's
 *  answer, or `refused-key` (a key that is not one of the paste keys a
 *  provider table names, or a sentence it refuses: nothing typed), or
 *  `not-taken` (an SSH Persistent session, or a provider with no clipboard
 *  member: nothing typed). */
export type ClipboardPasteDoorResult = RunScreenClipboardResult | { outcome: 'refused-key' | 'not-taken' }

/** The keys the door types: one control byte (Ctrl and a letter), or ESC and
 *  one letter or control byte (Alt and a letter, Ctrl and Alt and a letter),
 *  the shapes the provider tables' chord table makes. Never a bracketed paste
 *  (ESC [ ...), never more than one key, and never Ctrl+C or Ctrl+D (which
 *  end a CLI) or a byte a terminal reads as Backspace, Tab, a new line or
 *  Enter. */
export function isPasteKeyBytes(key: string): boolean {
  return typeof key === 'string' && /^(?:\u001b?[\u0001\u0002\u0005-\u0007\u000b\u000c\u000e-\u001a]|\u001b[A-Za-z])$/.test(key)
}

/** The provider whose CLI runs `sessionId` now (the PTY manager's port), or
 *  null: a plain shell, or no session. For the paste module, which reads that
 *  provider's clipboard paste table (ADR-032 row 14) before it asks the door. */
export function providerOfSession(sessionId: string): ProviderId | null {
  try { return port().providerOf(sessionId) } catch { return null }
}

/**
 * ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.3): the CLI's
 * own clipboard image paste into a session. The paste module (src/main/paste)
 * has decided the press is an image paste and written this computer's
 * clipboard if it had to; this door types the key the session's provider
 * table names (`key`), as ONE write, never inside a bracketed paste, through
 * the run screen of the provider that runs the session (its `clipboard`
 * member): Codex's reads its placeholder on main's screen reading of the run,
 * Claude Code's on the session's terminal view. `sentence` (a press from
 * outside the terminal, and Snap) is typed after the placeholder, then Enter;
 * null (a press in the terminal) types nothing after the key. No path is
 * typed, and nothing is taken back.
 *
 * A key that is not a paste key's shape (isPasteKeyBytes), or a sentence over
 * IMAGE_SENTENCE_MAX_CHARS or holding a control character, is refused
 * (`refused-key`) and nothing is typed. An SSH Persistent session (tmux) and
 * a provider with no clipboard member take nothing (`not-taken`). A session
 * with no terminal process takes nothing (`session-gone`). Pastes and prompt
 * presses for one session go one at a time, in order (promptChains). The log
 * names no key, no picture and no path. Throws before
 * the PTY manager registers its ports, as every door does; otherwise never
 * rejects.
 */
export function pasteFromClipboard(sessionId: string, key: string, sentence: string | null, press?: PictureKey): Promise<ClipboardPasteDoorResult> {
  const p = port()
  const done = (result: ClipboardPasteDoorResult): ClipboardPasteDoorResult => {
    logInfo(`[clipboard-paste] ${sessionId}: ${sentence === null ? 'a press in the terminal' : 'a press from outside the terminal'}: ${result.outcome}`)
    return result
  }
  if (!isPasteKeyBytes(key) || (sentence !== null && (sentence.length > IMAGE_SENTENCE_MAX_CHARS || hasControlChar(sentence)))) {
    return Promise.resolve(done({ outcome: 'refused-key' }))
  }
  if (p.tmuxWrapped(sessionId)) return Promise.resolve(done({ outcome: 'not-taken' }))
  const pressedFor = p.run(sessionId)
  if (!pressedFor) return Promise.resolve(done({ outcome: 'session-gone' }))
  const screen = screenOf(sessionId)
  const go = async (): Promise<ClipboardPasteDoorResult> => {
    try {
      const base = typingFor(sessionId, pressedFor)
      // Lane MACP41 (stage 2): a picture into a tab on another machine presses its key through the picture's
      // one-use press (session-helper/picture-press.ts), never through the write port: that port queues
      // while the link is off and a reconnect carries its queue to the next connection.
      const typing: RunScreenTyping = press ? { ...base, pressKey: (k) => press.press(k) } : base
      if (!typing.live()) return done({ outcome: 'session-gone' })
      if (!screen?.clipboard) {
        notTaken(sessionId, 'a clipboard image paste')
        return done({ outcome: 'not-taken' })
      }
      return done(await screen.clipboard(sessionId, key, sentence, {
        readyWaitMs: CLIPBOARD_READY_WAIT_MS, placeholderWaitMs: CLIPBOARD_PLACEHOLDER_WAIT_MS, enterDelayMs: CLIPBOARD_ENTER_DELAY_MS,
      }, typing))
    } catch {
      return done({ outcome: 'session-gone' })
    }
  }
  const before = promptChains.get(sessionId)
  const next = before ? before.then(go, go) : go()
  promptChains.set(sessionId, next)
  void next.then(() => { if (promptChains.get(sessionId) === next) promptChains.delete(sessionId) })
  return next
}

/**
 * WP2 PR 4, P4.1: an Agent Canvas marker line into a session. A Codex
 * session's goes through the submit primitive (providers/codex/
 * composer-submit.ts), which types it only at Codex's ready, empty composer
 * (waiting, within the marker queue's own fallback bound, while a turn runs
 * or a prompt is up), submits it once it is confirmed on screen, and answers
 * whether it was delivered: Codex never submits one write of a line and its
 * Enter (PB3).
 *
 * A Claude Code session's is held, in the order handed in, and
 * typed only when the session's own screen reads Claude Code's ready, empty
 * prompt, by the same reading the status strip's controls type through
 * (canvas/claude-marker-typing.ts). Only into the run it was handed for, the
 * session's terminal process (a restart is a new run; a Claude Code started
 * again by hand in the same terminal is not). It answers nothing: a marker
 * the chain drops untyped (its run ended, or refused) is told to its canvas
 * by the chain itself; one held past its bound is not dropped, and is told
 * only to the decision record (2.1.3-beta.37). `canvasId`, the canvas the marker was
 * filed on when the caller named one, goes with the line, so the same words
 * filed on two canvases stay two markers. In a tab through the session
 * helper on its machine (RunScreenTyping.wholeWrites, 2.1.3-beta.19 section
 * 6.1) its Enter is its own write, PROMPT_ENTER_DELAY_MS after the line, and
 * only while the run is still the one the line went to, as the retry's is.
 *
 * Since 2.1.3-beta.18 section 4 each of those is the marker member of the
 * run screen of the provider that runs the session, handed the marker
 * queue's bound and the run. A session with no run takes nothing and answers
 * not delivered (the session gone), so its canvas is told; so does a session
 * whose provider has no marker member, with one log line, and nothing typed.
 */
export function submitMarker(sessionId: string, line: string, canvasId?: string, onWaiting?: () => void): void | Promise<SubmitTextResult> {
  const run = port().run(sessionId)
  if (!run) {
    logInfo(`[canvas-marker] ${sessionId}: no running session, so a marker was not typed`)
    return Promise.resolve({ delivered: false, reason: 'session-gone' })
  }
  const screen = screenOf(sessionId)
  if (!screen?.marker) {
    notTaken(sessionId, 'a canvas marker')
    return Promise.resolve({ delivered: false, reason: 'session-gone' })
  }
  return screen.marker(sessionId, line, { readyWaitMs: MARKER_FALLBACK_FLUSH_MS, ...(canvasId !== undefined ? { canvasId } : {}), ...(onWaiting ? { onWaiting } : {}) }, typingFor(sessionId, run))
}

/**
 * 2.1.3-beta.25 plan phase 3: a launch's command for its
 * CLI's first ready prompt (a Codex Plan mode launch's /plan, here and on
 * another machine), asked once that launch's CLI runs (first-command.ts). The
 * run screen of the provider that runs the session types it by its submit
 * primitive as one of the CLI's own commands (`command`: confirmed with its popup under it), at its ready,
 * empty composer only, within `readyWaitMs`, and only while `stillWanted`
 * says so (no prompt sent since the start, the tab still the same run), and
 * (fix round 1) at the FIRST ready prompt only: once the screen shows the
 * prompt taken first (the user's typing, a turn running), nothing is typed and
 * `interrupted` is told (`firstReady`). A session whose provider has no
 * submit member gets nothing typed, one log line, and the answer not
 * delivered (`session-gone`). Throws before the PTY manager registers its
 * ports, as every door does.
 */
export function submitFirstCommand(sessionId: string, command: string, opts: { readyWaitMs: number; stillWanted: () => boolean; interrupted?: () => void }): Promise<SubmitTextResult> {
  return submitCommandBy(sessionId, command, "a launch's command for the first prompt", {
    readyWaitMs: opts.readyWaitMs, stillWanted: opts.stillWanted, firstReady: { interrupted: () => opts.interrupted?.() }, explain: true,
  })
}

/** A launch here: its command for the CLI's first ready prompt, by the one
 *  rule a launch on another machine uses (first-command.ts), which says above
 *  the terminal why when it was not sent. `current`: the tab's terminal is
 *  still the one this launch started. */
export function typeFirstCommand(window: BrowserWindow, sessionId: string, command: string, current: () => boolean): void {
  typeLaunchFirstCommand({ sessionId, command, type: submitFirstCommand, current, window, log: (line) => logInfo(`[session-input] ${sessionId}: ${line}`) })
}

/** 2.1.3-beta.25 plan phase 3: how long a command from the status strip or
 *  the command bar waits for the CLI's ready, empty composer (two reads 300
 *  ms apart, over the connection to its machine) before it answers not
 *  delivered and the user is told why. */
export const CLI_COMMAND_READY_WAIT_MS = 2_000

/**
 * 2.1.3-beta.25 plan phase 3: one of the CLI's own
 * commands from the status strip (Compact) or the command bar (the model
 * pill, which opens Codex's own model and effort picker), for a Codex session
 * here or on another machine (pty:submitCommand). The run screen of the
 * provider that runs the session types it by its submit primitive as a
 * command; a screen another machine drew is read there with the stricter
 * check (session-screen.ts), within
 * CLI_COMMAND_READY_WAIT_MS. A session whose provider has no submit member
 * gets nothing typed, one log line, and the answer not delivered
 * (`session-gone`). Throws before the PTY manager registers its ports, as
 * every door does.
 */
export function submitCliCommand(sessionId: string, command: string, onWaiting?: () => void): Promise<SubmitTextResult> {
  const screen = screenOf(sessionId)
  // The CLI's own control lines only, by its package's list: this door is not
  // a way to type any text. A package with no list types none.
  const when = screen?.submit ? (screen.controlLine?.(command) ?? null) : null
  if (screen?.submit && when === null) return Promise.resolve({ delivered: false, reason: 'refused-text' })
  return submitCommandBy(sessionId, command, 'a command from the status strip or the command bar', {
    readyWaitMs: CLI_COMMAND_READY_WAIT_MS, explain: true,
    ...(when === 'take' ? { whileWorking: 'take' as const, ...(onWaiting ? { onWaiting } : {}) } : {}),
  })
}

/** One of the CLI's own commands by the submit member of the session's run
 *  screen (`command`: confirmed with its popup under it); `what` names the
 *  door in the log line of a provider with no such member. */
function submitCommandBy(sessionId: string, command: string, what: string, opts: { readyWaitMs: number; stillWanted?: () => boolean; firstReady?: { interrupted: () => void }; whileWorking?: 'take'; onWaiting?: () => void; explain?: boolean }): Promise<SubmitTextResult> {
  const screen = screenOf(sessionId)
  if (!screen?.submit) {
    notTaken(sessionId, what)
    return Promise.resolve({ delivered: false, reason: 'session-gone' })
  }
  return screen.submit(sessionId, command, { ...opts, command: true })
}

/** WP2 PR 4, P4.3: how long an Ask question waits for Codex's ready, empty
 *  composer. A first Ask in a fresh account folder shows folder trust and the
 *  sandbox setup first, which the user answers (PB4), and a live tab may be
 *  mid-answer. Past it the question is not sent, and the dock says so and
 *  keeps it. */
export const ASK_READY_WAIT_MS = 300_000

/** 2.1.3-beta.43: how long an Ask question refused for want of a prompt (Claude Code is still starting) is pressed again, once a second. */
export const ASK_STARTING_WAIT_MS = 20_000

export const ASK_WAITING_SAID_MS = 1_500

/** One of Ask Conductor's notice lines, to the dock (askConductor:notice). */
function sendAskNotice(win: BrowserWindow, notice: AskConductorNotice): void {
  try { if (!win.isDestroyed()) win.webContents.send(IPC.ASK_CONDUCTOR_NOTICE, notice) } catch { /* the window is going */ }
}

/**
 * WP2 PR 4, P4.3 (row 53): type an Ask question into a Codex session through
 * the run's screen (its pane, or its holder's) and its submit primitive,
 * never as the raw question and Enter (Codex submits no such write, PB3). The characters Codex's prompt
 * would drop are removed first and the dock told how many (section 10
 * question 6, default A); a question that is not sent is said, with why, and
 * the dock keeps it. The log names the question by its length only. Never
 * rejects. Since 2.1.3-beta.18 section 4 this is the ask member of the run
 * screen of the provider that runs the session (the Codex package's, which
 * logs it), handed ASK_READY_WAIT_MS and the dock's "removed" notice; the
 * door keeps the dock's "not delivered" notice. A session whose provider has
 * no ask member gets nothing typed, one log line, and that notice
 * (`session-gone`).
 *
 * It does NOT check that the session launched as Ask Conductor: it is for the
 * PTY manager's Ask launch only, which has just put the session among the Ask
 * sessions. Every other caller goes through handOffAskQuestion, which checks.
 * session-input-ownership.test.ts holds it to the PTY manager. A launch made
 * to start from a conversation's text takes this door too: only an Ask
 * session's notices name the question, and only it is told of a wait.
 * One longer than ASK_WAITING_SAID_MS is told as waiting and can be taken back.
 */
export function askQuestion(win: BrowserWindow, sessionId: string, question: string): Promise<SubmitTextResult> {
  return oneAsk(sessionId, question, (wanted) => askByMember(win, sessionId, question, wanted))
}

async function askByMember(win: BrowserWindow, sessionId: string, question: string, stillWanted: (writing?: boolean) => boolean): Promise<SubmitTextResult> {
  let result: SubmitTextResult = { delivered: false, reason: 'session-gone' }
  let about: { question?: string } = {}
  let waiting: ReturnType<typeof setTimeout> | undefined
  let saidWaiting = false
  try {
    const screen = screenOf(sessionId)
    const ask = isAsk(sessionId)
    if (ask) about = { question }
    if (!screen?.ask) {
      notTaken(sessionId, 'an Ask question')
    } else {
      if (ask) {
        waiting = setTimeout(() => { if (!stillWanted()) return; saidWaiting = true; sendAskNotice(win, { sessionId, kind: 'waiting', question, cancel: true }) }, ASK_WAITING_SAID_MS)
      }
      result = await screen.ask(sessionId, question, { readyWaitMs: ASK_READY_WAIT_MS, removed: (count) => sendAskNotice(win, { sessionId, kind: 'removed', count, ...about }), stillWanted })
    }
  } catch {
    result = { delivered: false, reason: 'session-gone' }
  }
  clearTimeout(waiting)
  // One taken back with nothing typed is not said again.
  if (!result.delivered) { if (stillWanted() || result.typed) sendAskNotice(win, { sessionId, kind: 'not-delivered', reason: result.reason, ...(result.typed ? { typed: true } : {}), ...about }) }
  else if (saidWaiting) sendAskNotice(win, { sessionId, kind: 'sent', question })
  return result
}

/**
 * WP2 PR 4, P4.3: a question for a LIVE Ask session (askConductor:handOff), of either assistant since 2.1.3-beta.43. Only a running
 * session that launched as Ask takes one; anything else is the session gone, and nothing is typed. A provider with an ask member takes it
 * through the same door as the launch's (askQuestion). Any other takes it through its prompt member, as a prompt button's Send goes
 * (submitPrompt: the text, then Enter as its own write, only while its prompt is up with nothing typed there), whatever "Type it only"
 * says; the answer is that press's, in SubmitTextResult's words. A provider with neither takes nothing. While there is no prompt yet, the
 * question is pressed again (pressAskQuestion) and the dock is told it is waiting.
 */
export function handOffAskQuestion(win: BrowserWindow, sessionId: string, question: string): Promise<SubmitTextResult> {
  if (!isAsk(sessionId)) return Promise.resolve({ delivered: false, reason: 'session-gone' })
  if (screenOf(sessionId)?.ask) return askQuestion(win, sessionId, question)
  const waiting = (): void => sendAskNotice(win, { sessionId, kind: 'waiting', question, cancel: true })
  return oneAsk(sessionId, question, (wanted) => pressAskQuestion(sessionId, question, wanted, waiting).then((answer) => answer.outcome !== 'not-sent'
    ? { delivered: true }
    : { delivered: false, reason: answer.reason, ...(answer.typed ? { typed: answer.typed } : {}) }))
}

/** One Ask question on its way, by session and text: the same one asked again meanwhile, of the same process, joins it, so it is
 *  never typed twice; one taken back (cancelAskQuestion) is not wanted any more, and may be asked anew. */
function oneAsk(sessionId: string, question: string, go: (wanted: (writing?: boolean) => boolean) => Promise<SubmitTextResult>): Promise<SubmitTextResult> {
  const key = `${sessionId}\n${question}`
  const run = port().run(sessionId)
  const held = asking.get(key)
  if (held && held.run === run && !held.cancelled) return held.answer
  const own = { run, cancelled: false, written: false } as AskInFlight
  own.answer = go((writing) => {
    if (writing !== undefined && !own.cancelled) own.written = writing
    return !own.cancelled
  }).finally(() => { if (asking.get(key) === own) asking.delete(key) })
  asking.set(key, own)
  return own.answer
}

/** A waiting question is taken back (askConductor:cancel): nothing more is typed for it. False where none waits, and while its
 *  text is written and not taken back out, so a Cancel that is accepted always means nothing of it is sent. */
export function cancelAskQuestion(sessionId: string, question: string): boolean {
  const held = asking.get(`${sessionId}\n${question}`)
  if (!held || held.cancelled || held.written) return false
  held.cancelled = true
  return true
}

const isAsk = (sessionId: string): boolean => port().isAskSession(sessionId) || isAskConductorSession(sessionId)

interface AskInFlight { run: IPty | undefined; cancelled: boolean; written: boolean; answer: Promise<SubmitTextResult> }
const asking = new Map<string, AskInFlight>()

/** A prompt's refusal that says it is not up yet: no prompt box, or no screen to read. */
const NOT_UP_YET: ReadonlySet<unknown> = new Set(['no-prompt-box', 'no-rows'])

/** An Ask question by the prompt member, pressed again once a second while its prompt is not up yet
 *  (ASK_STARTING_WAIT_MS), only into the same process of a session still Ask's. Only a press that typed nothing is repeated, and
 *  none after it was taken back. `waiting` is told once, when the first press finds no prompt. */
async function pressAskQuestion(sessionId: string, question: string, wanted: () => boolean, waiting: () => void): Promise<PromptButtonResult> {
  const until = Date.now() + ASK_STARTING_WAIT_MS
  const run = port().run(sessionId)
  const gone: PromptButtonResult = { outcome: 'not-sent', reason: 'session-gone' }
  let said = false
  for (;;) {
    const mine = submitPrompt(sessionId, question, 'send', undefined, wanted)
    // The press this one was dropped as a double of (its own where it was not dropped): that one's answer is this question's.
    const first = lastPromptPress.get(sessionId)?.answer
    let answer = await mine
    if (answer.outcome === 'dropped' && first) answer = await first
    if (!wanted() && answer.outcome === 'not-sent' && !answer.typed) return gone
    if (answer.outcome !== 'not-sent' || answer.typed || !NOT_UP_YET.has((answer as { why?: unknown }).why) || Date.now() >= until) return answer
    if (!said) { said = true; waiting() }
    await wait(1_000)
    if (!wanted() || port().run(sessionId) !== run || !isAsk(sessionId)) return gone
  }
}

// Per-session FIFO paste queues for channel envelopes (P3.1).
const pasteQueues = new Map<string, PasteQueue>()

// Guard-free chunked write (channel envelopes carry a unique ts: and must not
// be deduped). Mirrors the PTY manager's writeChunked: its 256-byte/12ms cadence.
function writeEnvelopeChunked(sessionId: string, data: string): Promise<void> {
  return new Promise<void>((resolve) => {
    // Capture THIS pty up front and route through the R-010-tested
    // runChunkedWrite with an identity-guarded isAlive, so a respawn (new PTY
    // under the same sessionId) can't receive the tail of a half-written
    // envelope (P1.5 — mirrors writeChunked). onDone resolves the queue's writer.
    const proc = port().run(sessionId)
    if (!proc) return resolve()
    runChunkedWrite(data, {
      write: (slice) => proc.write(slice),
      isAlive: () => port().run(sessionId) === proc,
      onDone: resolve,
    })
  })
}

/**
 * A channel message into a session, as a Tier 1 paste (channel-bus.ts): a
 * fully-wrapped envelope, queued behind the session's earlier ones. Returns
 * how many waiting envelopes the queue dropped to take it (more than 16
 * waiting drops the oldest; 0 normally). Moved from the PTY manager's
 * pastePty as it was. Before the PTY manager registers its ports it throws,
 * as every door does, rather than queue what could never be typed.
 */
export function pasteEnvelope(sessionId: string, envelope: string): number {
  port()
  let q = pasteQueues.get(sessionId)
  if (!q) {
    q = new PasteQueue((d) => writeEnvelopeChunked(sessionId, d), 16)
    pasteQueues.set(sessionId, q)
    hold(sessionId, 'pastes', cancelPastes) // S2.9: let go of at the tab's every cleanup walk (release-table.ts)
  }
  return q.enqueue(envelope)
}

/** The session's paste queue stopped and dropped, at the release table's
 *  pastes row (held since S2.9: every cleanup walk of a tab that holds one):
 *  what waits is dropped, and an envelope in flight stops at its next slice,
 *  its terminal no longer the session's. */
export function cancelPastes(sessionId: string): void {
  pasteQueues.get(sessionId)?.cancel() // stop draining + drop pending before dropping the ref (P1.5)
  pasteQueues.delete(sessionId)
}

/** 2.1.3-beta.15 B3: the quit keys `agent`'s provider package names, or none
 *  (no agent, or a provider not registered, or registered without keys). */
function exitKeysOf(agent: ProviderId | null | undefined): readonly ExitKey[] {
  if (!agent) return []
  try { return getProvider(agent).exitKeys ?? [] } catch { return [] }
}

/**
 * The quit keys into a CLI the app started, for the PTY manager's
 * gracefulExitPty only, which decides which sessions get them (a
 * tmux-persistent remote is detached and a terminal whose CLI the app did not
 * start is closed, both without them). Since 2.1.3-beta.15 B3 they are the
 * keys the session's provider package names (`agent`, the CLI the session
 * runs; SessionProvider.exitKeys), each at its time from this call, the first
 * at once, written to `proc` itself, as the PTY manager wrote them. Claude
 * Code's are Escape (cancel any pending input) at once, Ctrl-C (interrupt
 * anything) at 100 ms, then /exit and Enter at 300 ms, as before; Codex's are
 * Escape at once, Ctrl-C at 30 ms and Ctrl-C again at 1,500 ms, and no /exit
 * (providers/codex/index.ts says why). A session with no agent,
 * or whose provider names none, gets none: its quit ends at gracefulExitPty's
 * timeout. gracefulExitPty itself hands keys only to a session whose CLI the
 * app started on this computer (appStartedCli, which is false for a Terminal
 * only tab and for an SSH tab, whose localLaunch is null): those are closed at
 * once, with no keys, so no SSH tab is typed into.
 * Each key only while `proc` is still the session's terminal
 * process: one that ended, or was replaced by a new run, gets none of the
 * rest. (The PTY manager asked only whether the session still had a terminal,
 * so a replaced one got the rest.)
 * A key whose write fails (a process that has died, its exit not yet told) is
 * dropped, as the envelope writer's slices are (R-010): it never throws out
 * of a timer or out of gracefulExitPty, whose exit listener or timeout then
 * ends the quit. The next key is still tried, at its time. Throws before the
 * PTY manager registers its ports, as every door does, and types nothing.
 */
export function sendExitKeys(sessionId: string, proc: IPty, agent: ProviderId | null | undefined): void {
  const p = port()
  const live = (): boolean => p.run(sessionId) === proc
  const key = (data: string): void => {
    if (!live()) return
    try { proc.write(data) } catch { /* already gone */ }
  }
  for (const { data, atMs } of exitKeysOf(agent)) {
    if (atMs > 0) setTimeout(() => key(data), atMs)
    else key(data)
  }
}

/** beta.34 S2.1.2: whether each of this module's
 *  per-session stores holds `sessionId`, for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function inputStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return { pasteQueues: pasteQueues.has(sessionId) }
}
