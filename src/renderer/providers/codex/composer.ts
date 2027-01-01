/**
 * What the window reads of a Codex session and what it saves for its next
 * start, and its words for what main types there. The window types nothing
 * into Codex: main does, here and on another machine, through the one door
 * (src/main/session-input), by one rule
 * (src/main/providers/codex/composer-submit.ts). sendCodexCommand asks that
 * door for one of Codex's own control lines: the strip's Compact, its Model
 * and Effort picks and its mode pill.
 */
import { useSessionStore, type Session } from '../../stores/sessionStore'
import { useRegistryStore } from '../../stores/registryStore'
import { codexModelNames, codexEffortRuns, type CodexModelSources, type ModelRegistry } from '../../../shared/model-registry'
import { CODEX_PERSISTENT_LEVEL, codexFooterModels, codexFooterReading, type CodexFooterModels, type CodexFooterReading } from '../../../shared/codex-screen'
import { readSessionScreen, type ScreenLine } from '../../components/terminal/screenRegistry'
import { tabRunsOnAMachine } from '../../hooks/useRunsOnAMachine'
import type { CliBarCommand, PlanModeWhy, SubmitTextResult } from '../../../shared/types'
import { IN_THE_WAY_WORDS } from '../../lib/tab-toast-words'

export type { CodexFooterReading } from '../../../shared/codex-screen'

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

/** CXF38: what a footer reading needs: the session's live screen, and the
 *  models its footer may name (none given: any model id, still followed by one
 *  of Codex's levels). */
export interface CodexFooterDeps {
  readScreen: (sessionId: string) => ScreenLine[] | null
  footerModels?: (sessionId: string) => CodexFooterModels | null
}

/** The models the session's footer may name: the one Codex reported, the
 *  one it was started on, and every name of the registry's Codex models (each
 *  row's id and display name: codexModelNames). The footer is matched against
 *  them in either case, a hyphen or a space alike (Codex 0.157.1 shows gpt-5.5
 *  as "GPT-5.5": shared/codex-screen.ts, footerRe). CXF38: a run on this
 *  computer also takes a name on no list, in the any-model shape, the rule
 *  main's own door types into the same terminal by (session-screen.ts,
 *  footerModelsOf), so a model Codex added after this app's list ("GPT-6.3-
 *  Astra") is read. A tab on another machine takes it only until Codex there
 *  has reported a model, as main's stricter check of a machine's screen does
 *  (remote-helper tabModels). */
function sessionFooterModels(sessionId: string): CodexFooterModels {
  const s = useSessionStore.getState().sessions.find((x) => x.id === sessionId)
  const own = [s?.modelName, s?.codexOptions?.model]
  let listed: string[] = []
  try { listed = codexModelNames(useRegistryStore.getState().registry) } catch { /* no registry: the session's own */ }
  const reported = typeof s?.modelName === 'string' && s.modelName.length > 0
  return codexFooterModels([...own, ...listed], { unlisted: !tabRunsOnAMachine(sessionId) || !reported })
}

export const defaultCodexFooterDeps: CodexFooterDeps = { readScreen: readSessionScreen, footerModels: sessionFooterModels }

/** CXF38: the session's footer reading (its model, its level, its Plan mode),
 *  from its live screen by the same footer rule as main's typing: the
 *  strip's one footer read, its Plan mode reading included. */
export function codexFooterShown(sessionId: string, deps: CodexFooterDeps = defaultCodexFooterDeps): CodexFooterReading | null {
  return codexFooterReading(deps.readScreen(sessionId), deps.footerModels?.(sessionId) ?? null)
}

const sameFooter = (a: CodexFooterReading | null | undefined, b: CodexFooterReading): boolean =>
  !!a && a.model === b.model && a.level === b.level && a.planMode === b.planMode

/** 2.1.3-beta.44: what a reading of a Codex session's screen puts on its record:
 *  its footer, when it says something new. With no footer on the screen (a
 *  popup or a prompt is up) the last reading holds. */
export function codexFooterPatch(lines: readonly ScreenLine[], sessionId: string, record: Pick<Session, 'codexFooter'>): Pick<Session, 'codexFooter'> | null {
  const now = codexFooterShown(sessionId, { readScreen: () => [...lines], footerModels: sessionFooterModels })
  if (now === null || sameFooter(record.codexFooter, now)) return null
  return { codexFooter: codexFooterAfter(record.codexFooter, now) }
}

/** #881: `now`, with the level the footer showed before Persistent took its
 *  place, carried from the last reading. Codex remembers it too, but only
 *  while it runs. */
export function codexFooterAfter(prior: CodexFooterReading | null | undefined, now: CodexFooterReading): CodexFooterReading {
  if (now.level !== CODEX_PERSISTENT_LEVEL) return now
  const before = prior?.level === CODEX_PERSISTENT_LEVEL ? prior.before : (prior?.level ?? undefined)
  return before === undefined ? now : { ...now, before }
}

/** The note a Plan mode launch shows when main could not type /plan, here or
 *  on another machine (pty:planModeNote): the real reason, that the session
 *  started read-only, and how to go on. */
export function planModeNote(why: PlanModeWhy): string {
  const cause = why === 'timeout' ? 'Codex did not reach its prompt in time'
    : why === 'interrupted' ? 'something was typed at the prompt, or a turn started, before /plan could be sent'
      : why === 'blocked' ? 'Codex asked a question before /plan could be sent'
        : why === 'unreadable' ? "/plan did not show at Codex's prompt"
          : why === 'starting' ? 'Codex was still starting (its MCP servers) each time /plan was tried'
            : '/plan could not be sent'
  return `Plan mode is not on: ${cause}. The session started read-only: type /plan to plan first, or /permissions to change what Codex may do.`
}

export const SENDING_ALREADY = 'A command is already on its way to Codex, so nothing more was sent.'

/** 2.1.3-beta.42 (#847, #853): what the strip says of a command main types,
 *  on this computer and on another machine alike: a state, in a few words. */
export const CODEX_COMMAND_WORDS = Object.freeze({
  waiting: 'Waiting for Codex',
  working: 'Codex is working',
  question: 'Question on screen',
  textAtPrompt: 'Text at the prompt',
  starting: 'Starting',
  list: 'A list is open',
  noPrompt: 'No prompt on screen',
  notShown: 'Not shown',
  notSent: 'Not sent',
  ended: 'Session ended',
})

/** #880: the strip's pill is narrow, so its note is short: what its hover says of it. */
export function codexCommandNoteTitle(note: string): string {
  const longer: Record<string, string> = {
    [CODEX_COMMAND_WORDS.question]: IN_THE_WAY_WORDS.question,
    [CODEX_COMMAND_WORDS.textAtPrompt]: IN_THE_WAY_WORDS.textAtPrompt,
    [CODEX_COMMAND_WORDS.starting]: IN_THE_WAY_WORDS.starting('Codex'),
    [CODEX_COMMAND_WORDS.list]: IN_THE_WAY_WORDS.list,
  }
  return longer[note] ?? note
}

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
        case 'list': return CODEX_COMMAND_WORDS.list
        case 'no-prompt': return CODEX_COMMAND_WORDS.noPrompt
        default: return CODEX_COMMAND_WORDS.working
      }
  }
}

export interface CodexCommandDeps {
  /** Main's door (pty:submitCommand). */
  submit: (args: { sessionId: string; command: CliBarCommand }, onWaiting?: () => void) => Promise<SubmitTextResult>
  /** Sessions with Compact on its way; the app's one set when not given. */
  pending?: Set<string>
}

/** The sessions with Compact on its way, app-wide. */
const pendingSessions = new Set<string>()

const defaultCommandDeps: CodexCommandDeps = {
  submit: (args, onWaiting) => (onWaiting ? window.electronAPI.pty.submitCommand(args, onWaiting) : window.electronAPI.pty.submitCommand(args)),
}

/** The latest line of each command on its way to main, by session. */
const latestLines = new Map<string, { command: CliBarCommand }>()

/**
 * 2.1.3-beta.25 plan phase 3, 2.1.3-beta.42: one of Codex's own control lines
 * typed by main (pty:submitCommand): Compact, the Model and Effort picks and
 * the mode, on this computer and on another machine alike. Resolves to what to
 * tell the user: null when it was sent; otherwise main's reason in words
 * (codexCommandNote). `onWaiting` is told the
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
