/**
 * Typing a Codex command into Codex's composer (P3.8 rounds 1 and 2): the
 * strip's Compact (/compact) on this computer and Plan mode at launch
 * (/plan). Since 2.1.3-beta.42 (#847, #853) the Model and Effort controls
 * have main type their line (sendCodexCommand, at the end of this module). (The P3.15
 * line naming a saved image's path, sendImagePathToCodex, went with the path
 * route in 2.1.3-beta.22: ADR-032.)
 *
 * A command is typed only into Codex's READY, EMPTY composer, and its Enter is
 * pressed only when the screen then shows exactly that command typed, in the
 * same run, with nothing in the way. Evidence (the P3.8 VM probe of the real
 * 0.153.4 and 0.155.1 TUIs, and the strings of their binaries):
 *  - ready: the screen's last line is the footer "<model> <effort> . <folder>"
 *    (the effort one of Codex's levels, or "default" when the model's own
 *    applies), and the line above it (blank lines aside) is the composer. The
 *    placeholder is drawn before the folder-trust prompt, so it is not a
 *    marker; the trust prompt, Codex's own pickers and its hint lines draw no
 *    such footer;
 *  - the composer's placeholder is one of two dim texts; anything else in it,
 *    dim or not (a paste marker), is content;
 *  - the composer takes a fast burst of typed characters ending in Enter as a
 *    paste (its `disable_paste_burst` handling): the Enter would be a newline.
 *    Typed, then Enter 300 ms later, submits; one write of the command and
 *    Enter together does not;
 *  - once a command is typed its popup replaces the footer, so the Enter's
 *    check reads the composer row and the rows under it instead;
 *  - `/model <slug>` and `/model <slug> <effort>` are sent as a message, and
 *    there is no `/effort`: only a bare `/model` opens the picker. From
 *    0.164.0 `/model <slug> --reasoning=<level>` (and `/model
 *    --reasoning=<level>`) applies at once (2.1.3-beta.38, lane PICKM38:
 *    shared/codex-screen.ts codexModelLine, the strip's Model and Effort).
 */
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useRegistryStore } from '../stores/registryStore'
import { codexModelNames, codexEffortRuns, type CodexModelSources, type ModelRegistry } from '../../shared/model-registry'
import { currentSpawnToken } from '../ptyTracker'
import { readSessionScreen, readSessionTitle, type ScreenLine } from '../components/terminal/screenRegistry'
import { writeSessionInput } from '../components/terminal/tmuxWheelScroll'
import type { CliBarCommand, SubmitTextResult } from '../../shared/types'

export type { ScreenLine }

/** How long after typing a command its Enter follows (the burst is over). */
export const CODEX_SUBMIT_DELAY_MS = 300
/** How often a wait for the ready composer looks at the screen. */
export const CODEX_READY_POLL_MS = 250
/** How long a Plan mode launch waits for the ready composer (the user may be
 *  answering the folder-trust prompt, or choosing in the resume picker). */
export const CODEX_PLAN_MODE_WAIT_MS = 120_000

// P3.10: the pure screen reading lives in src/shared/codex-screen.ts, shared
// with the Watchdog's Codex send gate in main; re-exported here unchanged.
import {
  readCodexScreen, codexComposerState, codexComposerText, codexCommandTyped, codexTextTyped, codexPlanModeOnScreen,
  codexTitleBusy, codexFooterModels, codexFooterReading, type CodexFooterModels, type CodexFooterReading, type CodexScreenKind,
} from '../../shared/codex-screen'
export { readCodexScreen, codexComposerState, codexComposerText, codexCommandTyped, codexTextTyped, codexPlanModeOnScreen }
export type { CodexComposerState, CodexFooterModels, CodexFooterReading, CodexScreenKind } from '../../shared/codex-screen'

/** CXF38: what a Codex session knows of its model, for codexModelShown (the
 *  strip's Model pill and the sidebar card): the footer reading on its record,
 *  its run's report and its config's. */
export function codexModelSources(s: Pick<Session, 'codexFooter' | 'modelName' | 'reasoningEffort' | 'codexOptions'> | null | undefined): CodexModelSources {
  return {
    footer: s?.codexFooter ?? null,
    reported: s?.modelName ?? null,
    reportedLevel: s?.reasoningEffort ?? null,
    configured: s?.codexOptions?.model ?? null,
    configuredLevel: s?.codexOptions?.reasoningEffort ?? null,
  }
}

/**
 * 2.1.3-beta.38 (lane PICKM38; ADR-053): what a Model or Effort pick saves on
 * a Codex session with no live run, for its next start (the strip's controls;
 * the session dialog's rule): a model ('' = Default, Codex's own), with a
 * saved level the new model cannot run going back to Default; or a level
 * ('' = Default). The choice's other fields stay as they are.
 */
export function codexNextStartPatch(
  s: Pick<Session, 'codexOptions'>,
  registry: ModelRegistry,
  pick: { model: string } | { level: string },
): Partial<Session> {
  const saved = { permissionsPreset: 'standard' as const, ...s.codexOptions }
  if ('model' in pick) {
    const keep = codexEffortRuns(registry, pick.model || null, saved.reasoningEffort)
    return { codexOptions: { ...saved, model: pick.model || undefined, ...(keep ? {} : { reasoningEffort: undefined }) } }
  }
  return { codexOptions: { ...saved, reasoningEffort: (pick.level || undefined) as NonNullable<Session['codexOptions']>['reasoningEffort'] } }
}

/** CXF38: the session's footer reading (its model, its level, its Plan mode),
 *  from its live screen by the same footer rule as the typing gate: the
 *  strip's one footer read, its Plan mode reading included. */
export function codexFooterShown(sessionId: string, deps: CodexComposerDeps = defaultCodexComposerDeps): CodexFooterReading | null {
  return codexFooterReading(deps.readScreen(sessionId), deps.footerModels?.(sessionId) ?? null)
}

export const NOT_AT_PROMPT = 'Codex is not at its prompt, so nothing was sent.'
export const BUSY_NOW = 'Codex is busy with a turn, so nothing was sent.'
export const TEXT_IN_PROMPT = 'Something is already typed at the Codex prompt, so nothing was added.'
export const UNREADABLE_PROMPT = "Codex's prompt could not be read (a narrow window can wrap its status line), so nothing was sent."
export const SENDING_ALREADY = 'A command is already on its way to Codex, so nothing more was sent.'
export const STARTING_NOW = 'Codex is still starting (its MCP servers), so nothing was sent.'

/** The run a command is typed into: its session record's start and its PTY's
 *  spawn token (a Restart bumps the first, a new PTY the second). */
export interface CodexRun { createdAt: number; spawnToken: number }

export interface CodexComposerDeps {
  readScreen: (sessionId: string) => ScreenLine[] | null
  /** 2.1.3-beta.13 B2: the session's window title, read
   *  with each screen (while a turn runs Codex puts a braille spinner at the
   *  start of it: codexTitleBusy). Absent or null: the screen alone is read. */
  readTitle?: (sessionId: string) => string | null
  currentRun: (sessionId: string) => CodexRun | null
  write: (sessionId: string, data: string) => void
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
  /** The models the session's footer may name (round 2, FT); none given: any
   *  model id, still followed by one of Codex's levels. */
  footerModels?: (sessionId: string) => CodexFooterModels | null
  /** Sessions with a command typed and its Enter pending (round 2, DP); the
   *  app's one set when not given. */
  pending?: Set<string>
  /** Runs past their start-up (round 4, E3): a turn was seen, or a command
   *  sent; the app's one record when not given. */
  startupDone?: StartupDoneRuns
}

/** At most this many sessions' runs are kept past their start-up. */
export const STARTUP_DONE_MAX = 256

/**
 * The runs past their start-up (round 4, E3; bounded in round 5): one per
 * session, its latest run (an earlier run of the session has ended once a
 * later one is recorded); a session seen with no live run is let go; at most
 * STARTUP_DONE_MAX sessions are held, the oldest let go first.
 */
export class StartupDoneRuns {
  private bySession = new Map<string, string>()
  get size(): number { return this.bySession.size }
  has(sessionId: string, key: string): boolean { return this.bySession.get(sessionId) === key }
  add(sessionId: string, key: string): void {
    this.bySession.delete(sessionId)
    this.bySession.set(sessionId, key)
    while (this.bySession.size > STARTUP_DONE_MAX) {
      const oldest = this.bySession.keys().next().value
      if (oldest === undefined) break
      this.bySession.delete(oldest)
    }
  }
  forget(sessionId: string): void { this.bySession.delete(sessionId) }
}

/** A run's key: its session, its start and its PTY. */
const runKey = (sessionId: string, run: CodexRun): string => `${sessionId}|${run.createdAt}|${run.spawnToken}`

/** The session's current run, read from the store (not a component's copy):
 *  null when it has no live PTY. */
function liveRun(sessionId: string): CodexRun | null {
  const s = useSessionStore.getState().sessions.find((x) => x.id === sessionId)
  if (!s || s.ptyExited || s.neverStarted) return null
  const spawnToken = currentSpawnToken(sessionId)
  if (spawnToken === undefined) return null
  return { createdAt: s.createdAt, spawnToken }
}

/** The models the session's footer may name: the one Codex reported, the
 *  one it was started on, and every name of the registry's Codex models (each
 *  row's id and display name: codexModelNames). The footer is matched against
 *  them in either case, a hyphen or a space alike (Codex 0.157.1 shows gpt-5.5
 *  as "GPT-5.5": shared/codex-screen.ts, footerRe). CXF38: a run on this
 *  computer also takes a name on no list, in the any-model shape, the rule
 *  main's own door types into the same terminal by (session-screen.ts,
 *  footerModelsOf), so a model Codex added after this app's list ("GPT-6.3-
 *  Astra") is typed into. A tab on another machine (whose screen this window
 *  only reads, for Plan mode: main types there) takes it only until Codex
 *  there has reported a model, as main's stricter check does (remote-helper
 *  tabModels). */
function sessionFooterModels(sessionId: string): CodexFooterModels {
  const s = useSessionStore.getState().sessions.find((x) => x.id === sessionId)
  const own = [s?.modelName, s?.codexOptions?.model]
  let listed: string[] = []
  try { listed = codexModelNames(useRegistryStore.getState().registry) } catch { /* no registry: the session's own */ }
  const reported = typeof s?.modelName === 'string' && s.modelName.length > 0
  return codexFooterModels([...own, ...listed], { unlisted: !codexOnAnotherMachine(s) || !reported })
}

/** The sessions with a command's Enter pending, app-wide (the strip, the pill
 *  and the Plan mode launch share it). */
const pendingSessions = new Set<string>()
/** The runs past their start-up, app-wide. */
const startupDoneRuns = new StartupDoneRuns()

export const defaultCodexComposerDeps: CodexComposerDeps = {
  readScreen: readSessionScreen,
  readTitle: readSessionTitle,
  currentRun: liveRun,
  write: writeSessionInput,
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  footerModels: sessionFooterModels,
  pending: pendingSessions,
  startupDone: startupDoneRuns,
}

const sameRun = (a: CodexRun | null, b: CodexRun | null): boolean =>
  !!a && !!b && a.createdAt === b.createdAt && a.spawnToken === b.spawnToken

/** B2: the session's screen now, read with its window
 *  title. `turn`: busy by the screen itself (a status row, the queue hint),
 *  not by the title alone. Codex spins the title while a turn runs, and also
 *  for a moment as it starts (1 to 27 ms in the corpus), so the title alone
 *  never marks a run past its start-up, and the Plan mode wait waits through
 *  it as through Codex's start-up row. */
function readRun(sessionId: string, deps: CodexComposerDeps, models: CodexFooterModels | null, startup: boolean): { screen: CodexScreenKind; text: string; lines: ScreenLine[] | null; title: string | null; turn: boolean } {
  const lines = deps.readScreen(sessionId)
  let title: string | null = null
  try { title = deps.readTitle?.(sessionId) ?? null } catch { title = null }
  const read = readCodexScreen(lines, models, { startup, title })
  const turn = read.screen === 'busy' && (!codexTitleBusy(title) || readCodexScreen(lines, models, { startup }).screen === 'busy')
  return { ...read, lines, title, turn }
}

export interface CodexTyping {
  /** Whether the command was typed. */
  typed: boolean
  /** Why it was not, in words for the user. */
  reason?: string
  /** Drop a pending Enter (or a pending wait). Safe to call twice. */
  cancel: () => void
}

/** Why a typed command's Enter was not pressed (round 3, V1): the typing was
 *  cancelled; the run changed; the composer holds something other than the
 *  command ('text'); a prompt is up ('blocked'); a turn is running; Codex is
 *  still starting; or the screen could not be read. */
export type CodexWithheld = 'cancelled' | 'run-changed' | 'text' | 'blocked' | 'busy' | 'starting' | 'unreadable'
export interface CodexSettled {
  /** Why the Enter was withheld; absent when it was sent. */
  reason?: CodexWithheld
  /** Whether what the app typed was erased again (only its own characters). */
  erased: boolean
}

/** CXSB (2.1.3-beta.35): a screen whose keys are Codex's own, where nothing
 *  of the app's is typed or erased: a prompt of its own up ('blocked'), or
 *  its sandbox setup under way ('sandbox-setup'). */
const heldByCodex = (screen: CodexScreenKind): boolean => screen === 'blocked' || screen === 'sandbox-setup'

/** One Backspace (DEL), as a terminal sends the key. */
const BACKSPACE = String.fromCharCode(0x7f)

/**
 * Type `command` into the session's composer, then press Enter on its own
 * CODEX_SUBMIT_DELAY_MS later. Types nothing (and says why) unless the
 * composer is ready and empty, the session has a live run, and no other
 * command's Enter is pending for it. The Enter is pressed only if, by then,
 * the run is the same one (same session start, same PTY) and the screen shows
 * exactly `command` typed with nothing in the way. When it is withheld, what
 * the app typed is erased (round 3, V1) so nothing is left behind, but only
 * in the same run, only while the composer holds exactly the command (text
 * the user typed is never touched) and never while a prompt is up (its keys
 * are the prompt's). The erase waits one poll and reads again (round 4,
 * E1): the user's keys echoed late are never erased with it; when the
 * composer then holds anything but exactly the command, nothing is erased.
 * `onSettled` hears whether the Enter was sent, and why not. A write that
 * throws still settles the typing (round 3, Q1). (The `wrapped` option, for
 * the P3.15 image line that could wrap onto further composer rows, went with
 * that line in 2.1.3-beta.22.)
 */
export function typeIntoCodexComposer(
  sessionId: string,
  command: string,
  deps: CodexComposerDeps = defaultCodexComposerDeps,
  opts: { onSettled?: (sent: boolean, how: CodexSettled) => void } = {},
): CodexTyping {
  const none = (reason: string): CodexTyping => ({ typed: false, reason, cancel: () => {} })
  const pending = deps.pending ?? pendingSessions
  const startupDone = deps.startupDone ?? startupDoneRuns
  if (pending.has(sessionId)) return none(SENDING_ALREADY)
  const run = deps.currentRun(sessionId)
  if (!run) {
    // The session's run has ended: its start-up record goes with it.
    startupDone.forget(sessionId)
    return none(NOT_AT_PROMPT)
  }
  const key = runKey(sessionId, run)
  const read = readRun(sessionId, deps, deps.footerModels?.(sessionId) ?? null, !startupDone.has(sessionId, key))
  if (read.turn) startupDone.add(sessionId, key)
  if (read.screen === 'starting') return none(STARTING_NOW)
  if (read.screen === 'busy') return none(BUSY_NOW)
  if (read.screen === 'unrecognised') return none(UNREADABLE_PROMPT)
  if (read.screen !== 'ready') return none(NOT_AT_PROMPT)
  if (read.text !== '') return none(TEXT_IN_PROMPT)
  pending.add(sessionId)
  deps.write(sessionId, command)
  let settled = false
  const settle = (sent: boolean, how: CodexSettled): void => {
    if (settled) return
    settled = true
    pending.delete(sessionId)
    opts.onSettled?.(sent, how)
  }
  /** Round 4 (E1): the erase, after reading the screen again one poll later:
   *  only when the composer still holds exactly the command, in the same
   *  run, with no prompt up. */
  const eraseAfterSecondRead = (reason: CodexWithheld, models: CodexFooterModels | null): void => {
    handle = deps.setTimeout(() => {
      handle = null
      let how: CodexSettled = { reason: 'run-changed', erased: false }
      try {
        if (!sameRun(run, deps.currentRun(sessionId))) return
        const again = readRun(sessionId, deps, models, !startupDone.has(sessionId, key))
        const now = again.screen
        if (!heldByCodex(now) && codexComposerText(again.lines) === command) {
          deps.write(sessionId, BACKSPACE.repeat(command.length))
          how = { reason, erased: true }
        } else {
          how = { reason: heldByCodex(now) ? 'blocked' : 'text', erased: false }
        }
      } finally {
        settle(false, how)
      }
    }, CODEX_READY_POLL_MS)
  }
  let handle: unknown = deps.setTimeout(() => {
    handle = null
    let sent = false
    let how: CodexSettled = { reason: 'run-changed', erased: false }
    let erasing = false
    try {
      if (!sameRun(run, deps.currentRun(sessionId))) return
      const models = deps.footerModels?.(sessionId) ?? null
      const read = readRun(sessionId, deps, models, !startupDone.has(sessionId, key))
      const screen = read.lines
      if (codexCommandTyped(screen, command, models, read.title)) {
        deps.write(sessionId, '\r')
        startupDone.add(sessionId, key)
        sent = true
        how = { erased: false }
        return
      }
      const now = read.screen
      if (read.turn) startupDone.add(sessionId, key)
      const own = codexComposerText(screen) === command
      const reason: CodexWithheld = heldByCodex(now) ? 'blocked'
        : !own ? 'text'
          : now === 'starting' ? 'starting'
            : now === 'busy' ? 'busy'
              : 'unreadable'
      how = { reason, erased: false }
      if (own && !heldByCodex(now)) {
        erasing = true
        eraseAfterSecondRead(reason, models)
      }
    } finally {
      if (!erasing) settle(sent, how)
    }
  }, CODEX_SUBMIT_DELAY_MS)
  return {
    typed: true,
    cancel: () => {
      if (handle !== null) deps.clearTimeout(handle)
      handle = null
      settle(false, { reason: 'cancelled', erased: false })
    },
  }
}

/** Why a Plan mode launch's /plan was not sent (rounds 2 and 3): the prompt
 *  never came in time; something was typed, or a turn ran, first; Codex put
 *  up a prompt; its prompt could not be read; it kept starting (its MCP
 *  servers) through every try; or it could not be sent at all. */
export type CodexWaitEnd = 'timeout' | 'interrupted' | 'blocked' | 'unreadable' | 'starting' | 'not-sent'

/** How often a Plan mode launch types /plan again after Codex's start-up row
 *  came up under it (round 3, V1); each try is erased when it is withheld. */
export const CODEX_PLAN_MODE_TRIES = 4

/** The note a Plan mode launch shows when /plan was not sent (rounds 2 and
 *  3): the real reason, that the session started read-only, and how to go
 *  on. */
export function planModeNote(why: CodexWaitEnd): string {
  const cause = why === 'timeout' ? 'Codex did not reach its prompt in time'
    : why === 'interrupted' ? 'something was typed at the prompt, or a turn started, before /plan could be sent'
      : why === 'blocked' ? 'Codex asked a question before /plan could be sent'
        : why === 'unreadable' ? "Codex's prompt could not be read (a narrow window can wrap its status line)"
          : why === 'starting' ? 'Codex was still starting (its MCP servers) each time /plan was tried'
            : '/plan could not be sent'
  return `Plan mode is not on: ${cause}. The session started read-only: type /plan to plan first, or /permissions to change what Codex may do.`
}

/**
 * Plan mode at launch (rounds 2 and 3; PM1, V1): type `command` into the
 * run's FIRST ready screen only. Waits while Codex loads, asks to trust the
 * folder, offers a picker or is still starting (its MCP servers); types when
 * the composer is first ready and empty. When Codex's start-up row comes up
 * after the command was typed, its Enter is withheld and what was typed is
 * erased, and the wait goes on (at most CODEX_PLAN_MODE_TRIES tries). Gives
 * up (`onGiveUp` told the real reason; nothing left typed) when that first
 * ready screen already holds text, a turn is seen running on screen (its
 * status row or the queue hint), a prompt or the user's text stops the Enter,
 * or `timeoutMs` passes. A turn shown only by the window title's spinner
 * (2.1.3-beta.13 B2) is waited out instead: Codex also spins it for a moment
 * as it starts (readRun). Stops silently when the run it started with ends or
 * is replaced, and on cancel(). Never types into the trust prompt or a picker:
 * they are not the ready composer.
 */
export function typeWhenCodexComposerReady(
  sessionId: string,
  command: string,
  opts: { timeoutMs: number; onGiveUp: (why: CodexWaitEnd) => void },
  deps: CodexComposerDeps = defaultCodexComposerDeps,
): { cancel: () => void } {
  const run = deps.currentRun(sessionId)
  let waited = 0
  let tries = 0
  let handle: unknown = null
  let typing: CodexTyping | null = null
  let cancelled = false
  let done = !run
  const giveUp = (why: CodexWaitEnd): void => { if (!cancelled) opts.onGiveUp(why) }
  const withheld = (sent: boolean, how: CodexSettled): void => {
    if (sent || cancelled || how.reason === 'cancelled' || how.reason === 'run-changed') return
    if (how.reason === 'starting' && how.erased && tries < CODEX_PLAN_MODE_TRIES) {
      // Codex's start-up row came up under what was typed; it is erased:
      // wait for the prompt again, within the same time.
      done = false
      typing = null
      handle = deps.setTimeout(poll, CODEX_READY_POLL_MS)
      return
    }
    giveUp(how.reason === 'text' || how.reason === 'busy' ? 'interrupted'
      : how.reason === 'blocked' ? 'blocked'
        : how.reason === 'starting' ? 'starting'
          : 'unreadable')
  }
  const poll = (): void => {
    handle = null
    if (done) return
    const startupDone = deps.startupDone ?? startupDoneRuns
    const now = deps.currentRun(sessionId)
    if (!sameRun(run, now)) {
      if (!now) startupDone.forget(sessionId) // the run ended: its record goes with it
      done = true
      return
    }
    const key = runKey(sessionId, run!)
    const read = readRun(sessionId, deps, deps.footerModels?.(sessionId) ?? null, !startupDone.has(sessionId, key))
    if (read.turn) startupDone.add(sessionId, key)
    // B2: busy by the title alone waits (readRun), as Codex's start-up does.
    if (read.turn || (read.screen === 'ready' && read.text !== '')) {
      done = true
      giveUp('interrupted')
      return
    }
    if (read.screen === 'ready') {
      done = true
      tries++
      typing = typeIntoCodexComposer(sessionId, command, deps, { onSettled: withheld })
      if (!typing.typed) giveUp('not-sent')
      return
    }
    waited += CODEX_READY_POLL_MS
    if (waited >= opts.timeoutMs) {
      done = true
      giveUp('timeout')
      return
    }
    handle = deps.setTimeout(poll, CODEX_READY_POLL_MS)
  }
  if (!done) handle = deps.setTimeout(poll, 0)
  return {
    cancel: () => {
      cancelled = true
      done = true
      if (handle !== null) deps.clearTimeout(handle)
      handle = null
      typing?.cancel()
    },
  }
}

/**
 * 2.1.3-beta.25 plan phase 3: whether a Codex session runs
 * on another machine. A Codex session reaches another machine only through
 * the session helper there (its SSH configs run nowhere else), so an SSH
 * Codex session is one. Its terminal's screen here is one that machine drew:
 * Compact then has main type its command by the run screen's rule, reading
 * the holder's screen there with the stricter check for a screen a remote
 * machine drew (sendCodexCommand), never this computer's copy of it.
 */
export function codexOnAnotherMachine(session: { sessionType?: string; sshConfig?: unknown } | null | undefined): boolean {
  return !!session && session.sessionType === 'ssh' && !!session.sshConfig
}

/** 2.1.3-beta.42 (#847, #853): what the strip says of a command main types,
 *  on this computer and on another machine alike: a state, in a few words. */
export const CODEX_COMMAND_WORDS = Object.freeze({
  waiting: 'Waiting for Codex',
  working: 'Codex is working',
  question: 'Question on screen',
  textAtPrompt: 'Text at the prompt',
  starting: 'Starting',
  unreadable: 'Prompt not readable',
  notShown: 'Not shown',
  notSent: 'Not sent',
  ended: 'Session ended',
})

/** What main's answer for a command says to the user: null when it was sent;
 *  otherwise what was in the way. */
export function codexCommandNote(result: SubmitTextResult): string | null {
  if (result.delivered) return null
  switch (result.reason) {
    case 'prompt-on-screen': return CODEX_COMMAND_WORDS.question
    case 'not-drawn':
    case 'too-tall': return CODEX_COMMAND_WORDS.notShown
    case 'refused-text': return CODEX_COMMAND_WORDS.notSent
    case 'session-gone': return CODEX_COMMAND_WORDS.ended
    default:
      switch (result.why) {
        case 'text-at-prompt': return CODEX_COMMAND_WORDS.textAtPrompt
        case 'starting': return CODEX_COMMAND_WORDS.starting
        case 'unreadable': return CODEX_COMMAND_WORDS.unreadable
        default: return CODEX_COMMAND_WORDS.working
      }
  }
}

export interface CodexCommandDeps {
  /** Main's door (pty:submitCommand). */
  submit: (args: { sessionId: string; command: CliBarCommand }, onWaiting?: () => void) => Promise<SubmitTextResult>
  /** Sessions with a command on its way; the app's one set (shared with the
   *  local typing) when not given. */
  pending?: Set<string>
}

const defaultCommandDeps: CodexCommandDeps = {
  submit: (args, onWaiting) => (onWaiting ? window.electronAPI.pty.submitCommand(args, onWaiting) : window.electronAPI.pty.submitCommand(args)),
}

/** The latest line of each command on its way to main, by session. */
const latestLines = new Map<string, { command: CliBarCommand }>()

/**
 * 2.1.3-beta.25 plan phase 3, 2.1.3-beta.42: one of Codex's own control lines
 * typed by main (pty:submitCommand): the Model and Effort picks and the
 * picker, on this computer and on another machine, and Compact on another
 * machine. Resolves to what to tell the user: null when it was sent;
 * otherwise main's reason in words (codexCommandNote). `onWaiting` is told the
 * words when the line waits for the turn to end. The latest line on its way,
 * pressed again, is SENDING_ALREADY, and so is any while Compact is typed; any
 * other pick goes to main, where the last one takes the place of one still
 * waiting. Never rejects: a door that fails says it was not sent.
 */
export function sendCodexCommand(sessionId: string, command: CliBarCommand, deps: CodexCommandDeps = defaultCommandDeps, onWaiting?: (note: string) => void): Promise<string | null> {
  const pending = deps.pending ?? pendingSessions
  const name = `${sessionId}\n${command.split(' ')[0]}`
  if (pending.has(sessionId) || latestLines.get(name)?.command === command) return Promise.resolve(SENDING_ALREADY)
  const mine = { command }
  latestLines.set(name, mine)
  if (command === '/compact') pending.add(sessionId)
  let asked: Promise<SubmitTextResult>
  try {
    asked = onWaiting
      ? deps.submit({ sessionId, command }, () => onWaiting(CODEX_COMMAND_WORDS.waiting))
      : deps.submit({ sessionId, command })
  } catch (err) { asked = Promise.reject(err) }
  return asked.then(
    (result) => codexCommandNote(result),
    () => CODEX_COMMAND_WORDS.notSent,
  ).finally(() => {
    if (latestLines.get(name) === mine) latestLines.delete(name)
    if (command === '/compact') pending.delete(sessionId)
  })
}
