// The programs of an assistant's that main runs in a terminal it owns for the setup (2.1.3-beta.45): an installer, and
// an assistant's own sign-in.
//
// One installer run, for the window that asked: ONE recipe of ONE assistant's package, named by the
// assistant's id, the recipe's id and its method, never by a line or a program the window names. Main builds the line
// (providers/core/recipe-run-line.ts), runs it in a pseudo terminal it owns, hands cleaned lines to that window alone
// and answers only the questions the recipe itself names, each once. Whether it worked is told by looking for the
// program again (the package's discovery), never by the exit code; an update is judged by the version found, so that
// version is read before its installer starts.
//
// A sign-in's program is the one its package built (ProviderSetupOperations.firstSignIn); nothing is typed into it, and
// its end says nothing of who is signed in, which the package asks the assistant.
//
// No line of either is written to the log: a program may print an address or a code.
import { execFile } from 'child_process'
import * as os from 'os'
import * as pty from 'node-pty'
import type { IPty } from 'node-pty'
import type { ProviderId, CapabilityPlatform } from '../shared/providers'
import { stripSpoofableText } from '../shared/safe-text'
import { tryGetProviderPackage, recipeRunLine } from './providers/core'
import type { FirstSignInCommand, InstallRecipe, ProviderPackage } from './providers/core'
import { stripCompleteAnsi } from './ansi-strip'
import { logInfo, logWarn } from './debug-logger'
import { shFamilyLoginShell, withLoginShellFolders, WINDOWS_POWERSHELL } from './login-shell'
import { systemTool, withFullyQualifiedProgramLookup } from './windows-programs'
import { guardPtyIo } from './pty-input-guard'
import { watchPtyStart, ptyStartFailure, startFailureWords } from './pty-start-failure'
import { timedStart } from './main-thread-ops'
import { noteKilledOutside } from './sessions/process-gone'
import { quitHold } from './quit-hold'
import { refreshWindowsPath } from './windows-path-refresh'
import { addToolFolderToPath } from './install-folder-path'

/** What the window asks for: which assistant, which of its recipes, and that recipe's method. */
export interface AssistantRunRequest {
  providerId: ProviderId
  recipeId: string
  method: InstallRecipe['method']
}
/** not-updated: an update after which the same version is there, still too old. */
export type AssistantRunOutcome = 'installed' | 'not-found' | 'not-updated' | 'stopped'
export type AssistantRunStart =
  | { started: true }
  /** busy: a run is under way. unknown: no such assistant or recipe. not-allowed: the app only shows this one. */
  | { started: false; reason: 'busy' | 'unknown' | 'not-allowed' | 'not-started' }
/** Who hears of one run: the window that asked, and no other. */
export interface AssistantRunListener {
  line(text: string): void
  ended(outcome: AssistantRunOutcome): void
}

/** The terminal of one run, as this module uses it. */
export interface RunTerminal {
  onData(listener: (data: string) => void): void
  onExit(listener: () => void): void
  /** The answer to a question of the installer's. */
  answer(text: string): void
  /** Ends the terminal and every process below it; `now`: by force at once, for a quit. Resolves once the tree is
   *  gone, or has been ended by force. */
  end(now?: boolean): Promise<void>
}
export interface RunCommand { file: string; args: readonly string[] | string; env: Record<string, string>; cwd: string; assistant: ProviderId; cols?: number }

export interface AssistantRunPorts {
  platform: NodeJS.Platform
  env(): Record<string, string>
  packageOf(id: ProviderId): Pick<ProviderPackage, 'setup'> | undefined
  open(command: RunCommand): RunTerminal
  /** Windows: this process's PATH, brought up to date from the registry. */
  refreshPath(): Promise<unknown>
  /** Windows: the installer's folder added to the user's PATH; nothing where the program is not in it. */
  addToPath(id: ProviderId): Promise<unknown>
  /** The recipes the accounts service lists for the install it last found (the one sessions run). An update runs
   *  only where this lists it. */
  offeredUpdates(id: ProviderId): ReadonlyArray<{ id: string }>
}

/** How long a stopped run is waited for before it is told as stopped all the same. */
export const STOPPED_WAIT_MS = 10_000
/** How long what ignored the first signal has before it is ended by force (macOS and Linux). */
const FORCE_AFTER_MS = 2_000
/** The longest line handed on, and the most unfinished text kept. */
const LINE_MAX = 500
const REST_MAX = 4_000
/** Unfinished text that has stood still this long is shown, so a question or a progress line is not held back. */
const STILL_MS = 2_000
/** How long a sign-in waits for the person before its program is ended. */
export const SIGN_IN_WAIT_MS = 16 * 60_000
/** A sign-in prints an address to open: kept whole, in a terminal wide enough for it. */
const SIGN_IN_LINE_MAX = 2_000
const SIGN_IN_COLS = 500
/** A terminal that repaints moves the cursor where a program ended a line, and may write a space as a move to the
 *  right: the first ends a line here, the second is the spaces it stands for. */
// eslint-disable-next-line no-control-regex
const CURSOR_MOVE = /\x1b\[[0-9;]*[HfE]/g
// eslint-disable-next-line no-control-regex
const CURSOR_RIGHT = /\x1b\[([0-9]*)C/g
const repainted = (text: string): string => text
  .replace(CURSOR_MOVE, '\n')
  .replace(CURSOR_RIGHT, (_, n: string) => ' '.repeat(Math.min(Number(n) || 1, 80)))

/** The program and arguments that run `line`: Windows PowerShell by its full path on Windows, the sh-family login
 *  shell elsewhere. The line ends its own shell when its command ends (recipeRunLine). */
export function installerCommand(line: string, platform: NodeJS.Platform, env: Record<string, string>): { file: string; args: string[]; env: Record<string, string> } {
  if (platform === 'win32') {
    return { file: systemTool(WINDOWS_POWERSHELL, env), args: ['-NoLogo', '-Command', line], env: withFullyQualifiedProgramLookup(env) }
  }
  // Not an interactive shell: everything it starts stays in its process group, which is what Stop ends.
  return { file: shFamilyLoginShell(env, platform), args: ['-l', '-c', line], env: withLoginShellFolders(env, platform) }
}

function cleaned(text: string, max = LINE_MAX): string {
  // eslint-disable-next-line no-control-regex
  return stripSpoofableText(stripCompleteAnsi(text).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''), max).trimEnd()
}

/** A terminal's output as lines: cleaned, a repaint read as a line's end, a line said once, and an unfinished one shown
 *  once it has stood still. `whole` hears every whole line, for a question an installer asks. */
function lineReader(hand: (text: string) => void, max: number, whole?: (line: string) => void) {
  let rest = ''
  let last = ''
  /** The unfinished line as it stands, and what of it has been shown already. */
  let pending = ''
  let shown = ''
  let still: ReturnType<typeof setTimeout> | undefined
  let closed = false

  /** Hands on what of a line has not been shown yet. */
  const show = (text: string, sent: string): void => {
    const more = sent && text.startsWith(sent) ? text.slice(sent.length).trimStart() : text
    if (more) hand(more)
  }
  const say = (part: string): void => {
    const text = cleaned(part, max)
    const sent = shown
    shown = ''
    if (!text || text === last) return
    last = text
    whole?.(text)
    show(text, sent)
  }
  /** The unfinished text is watched: unchanged for STILL_MS, it is shown once. */
  const watchRest = (): void => {
    const now = cleaned(rest, max)
    if (now === pending) return
    pending = now
    clearTimeout(still)
    if (!now) return
    still = setTimeout(() => {
      if (closed) return
      show(now, shown)
      shown = now
    }, STILL_MS)
  }
  return {
    feed(data: string): void {
      const parts = repainted(rest + data).split(/\r\n|\n|\r/)
      rest = parts.pop() ?? ''
      parts.forEach(say)
      if (rest.length > REST_MAX) { say(rest); rest = '' }
      watchRest()
    },
    unfinished: (): string => cleaned(rest, max),
    /** The program ended: what is left is a line. */
    end(): void {
      clearTimeout(still)
      say(rest)
      rest = ''
    },
    close(): void {
      closed = true
      clearTimeout(still)
    },
  }
}

/** SIGTERM to the process group `pid` leads, then SIGKILL for what is still in it after the grace, or SIGKILL at
 *  once. Resolves when nothing is left in the group, or SIGKILL has gone to it. */
function endGroup(pid: number, now: boolean): Promise<void> {
  const there = (signal: NodeJS.Signals | 0): boolean => {
    try { process.kill(-pid, signal); return true } catch (err) { return (err as NodeJS.ErrnoException).code !== 'ESRCH' }
  }
  there(now ? 'SIGKILL' : 'SIGTERM')
  if (now) return Promise.resolve()
  const force = Date.now() + FORCE_AFTER_MS
  return new Promise((resolve) => {
    const look = (): void => {
      const left = there(0)
      if (left && Date.now() < force) { setTimeout(look, 100); return }
      if (left) there('SIGKILL')
      resolve()
    }
    look()
  })
}

/** Ends the terminal's whole tree. Windows: taskkill /T /F by its full path, which no program can ignore, then the
 *  terminal. Elsewhere the terminal's process group, which its shell leads (endGroup). */
export function endTree(proc: IPty, platform: NodeJS.Platform, now = false): Promise<void> {
  noteKilledOutside(proc) // a quit waits for its end too
  const close = (): void => { try { proc.kill() } catch { /* already gone */ } }
  const pid = proc.pid
  if (platform === 'win32') {
    let taskkill: string | null = null
    try { taskkill = systemTool('taskkill.exe') } catch { /* no plain system folder */ }
    if (!taskkill || !pid) { close(); return Promise.resolve() }
    return new Promise((resolve) => {
      execFile(taskkill, ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5_000 }, () => { close(); resolve() })
    })
  }
  const gone = pid ? endGroup(pid, now) : Promise.resolve()
  close()
  return gone
}

/** The one thing written into an installer's terminal: the answer its recipe names. It is no session's terminal. */
function answerInstaller(proc: IPty, text: string): void {
  try { proc.write(text) } catch { /* it ended */ }
}

/** The real ones. */
export const REAL_PORTS: AssistantRunPorts = {
  platform: process.platform,
  env: () => ({ ...process.env }) as Record<string, string>,
  packageOf: (id) => tryGetProviderPackage(id) ?? undefined,
  open: ({ file, args, env, cwd, assistant, cols }) => {
    const proc = timedStart(file, () => watchPtyStart({ start: 'run', assistant }, () => pty.spawn(file, typeof args === 'string' ? args : [...args], { name: 'xterm-256color', cols: cols ?? 100, rows: 30, cwd, env })))
    guardPtyIo(proc, (side, err) => logWarn(`[setup] assistant run: the installer's terminal ${side} failed: ${err.code ?? err.message}`))
    let heard: (data: string) => void = () => {}
    return {
      onData: (listener) => { heard = listener; proc.onData(listener) },
      onExit: (listener) => {
        proc.onExit(() => {
          const failed = ptyStartFailure(proc)
          if (failed) heard(`${startFailureWords(failed, 'Try again.')}\n`)
          listener()
        })
      },
      answer: (text) => answerInstaller(proc, text),
      end: (now) => endTree(proc, process.platform, now),
    }
  },
  refreshPath: () => refreshWindowsPath(),
  addToPath: (id) => addToolFolderToPath(id),
  // Without the accounts service's list (first-setup-handlers.ts hands it in), no update is run.
  offeredUpdates: () => [],
}

interface Run { stop(now: boolean): void }
let current: Run | null = null

/** The run under way is stopped, its whole tree with it; its listener is told when it has ended. `now`: the app is
 *  quitting, so the tree is ended by force at once. */
export function stopAssistantRun(now = false): void {
  current?.stop(now)
}

export function assistantRunUnderWay(): boolean {
  return current !== null
}

/** What the run came to, by looking for the program again: the package's discovery. On Windows PATH is read again
 *  first, and the installer's folder added to it the way the app already does, for an installer that left PATH alone.
 *  `update`, with the version there before: it worked when another version answers, or the one there is no longer too
 *  old. */
async function cameTo(id: ProviderId, ports: AssistantRunPorts, update: { before: string | undefined } | undefined): Promise<AssistantRunOutcome> {
  if (ports.platform === 'win32') {
    try { await ports.refreshPath() } catch { /* the look runs on the PATH there is */ }
    try { await ports.addToPath(id) } catch (err) {
      logWarn(`[setup] assistant run: ${id}: its folder was not added to PATH: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  const now = await ports.packageOf(id)?.setup?.discover()
  if (now?.state !== 'found') return 'not-found'
  if (!update) return 'installed'
  const changed = !!now.version && !!update.before && now.version !== update.before
  const noLongerTooOld = now.compatibility !== 'too-old' && now.compatibility !== 'unknown'
  return changed || noLongerTooOld ? 'installed' : 'not-updated'
}

/** Starts one recipe of a package's, to install or to update, for `listener` alone. */
export function startAssistantRun(request: AssistantRunRequest, listener: AssistantRunListener, ports: AssistantRunPorts = REAL_PORTS): AssistantRunStart {
  if (current) return { started: false, reason: 'busy' }
  const platform = ports.platform as CapabilityPlatform
  const recipe = ports.packageOf(request.providerId)?.setup?.installRecipes(platform)
    .find((r) => r.id === request.recipeId && r.method === request.method)
  if (!recipe) return { started: false, reason: 'unknown' }
  if (recipe.purpose === 'update' && !ports.offeredUpdates(request.providerId).some((r) => r.id === recipe.id)) return { started: false, reason: 'unknown' }
  const runLine = recipeRunLine(recipe, platform)
  if (runLine === undefined) return { started: false, reason: 'not-allowed' }
  if (quitHold<never>('an assistant installer')) return { started: false, reason: 'not-started' }

  const what = `${request.providerId} ${recipe.id}`
  let terminal: RunTerminal | undefined
  const update = recipe.purpose === 'update' ? { before: undefined as string | undefined } : undefined
  const answers = [...(recipe.answers ?? [])]
  let seen = ''
  const lines = lineReader((text) => listener.line(text), LINE_MAX, (text) => { seen = `${seen}${text}\n`.slice(-REST_MAX) })
  let stopped = false
  let exited = false
  let told = false
  let stopTimer: ReturnType<typeof setTimeout> | undefined
  /** Settles when the tree a Stop ended is gone. */
  let gone: Promise<void> = Promise.resolve()

  const reply = (): void => {
    if (!answers.length || exited || stopped) return
    const shown = seen + lines.unfinished()
    for (const answer of [...answers]) {
      if (!shown.includes(answer.when)) continue
      answers.splice(answers.indexOf(answer), 1)
      seen = ''
      terminal?.answer(answer.send)
    }
  }
  const tell = (outcome: AssistantRunOutcome): void => {
    if (told) return
    told = true
    if (stopTimer) clearTimeout(stopTimer)
    lines.close()
    if (current === run) current = null
    logInfo(`[setup] assistant run: ${what}: ${outcome}`)
    listener.ended(outcome)
  }
  const run: Run = {
    stop: (now) => {
      if (told) return
      if (stopped) {
        // A quit inside the grace: the force goes out at once.
        if (now && (!exited || ports.platform !== 'win32')) void terminal?.end(true)
        return
      }
      stopped = true
      // An update whose installer has not started has nothing to end.
      if (!terminal) { tell('stopped'); return }
      // A terminal that never reports its end does not hold the next run.
      stopTimer = setTimeout(() => tell('stopped'), STOPPED_WAIT_MS)
      if (!exited) gone = terminal.end(now)
    },
  }

  const listen = (running: RunTerminal): void => {
    running.onData((data) => {
      if (told) return
      lines.feed(data)
      reply()
    })
    running.onExit(() => {
      if (exited) return
      exited = true
      lines.end()
      if (stopped) { void gone.then(() => tell('stopped')); return }
      void cameTo(request.providerId, ports, update).then(
        (outcome) => tell(stopped ? 'stopped' : outcome),
        (err) => {
          logWarn(`[setup] assistant run: ${what}: the program could not be looked for: ${err instanceof Error ? err.message : String(err)}`)
          tell('not-found')
        },
      )
    })
  }
  const open = (): boolean => {
    try {
      terminal = ports.open({ ...installerCommand(runLine, ports.platform, ports.env()), cwd: os.homedir(), assistant: request.providerId })
    } catch (err) {
      logWarn(`[setup] assistant run: ${what}: not started: ${err instanceof Error ? err.message : String(err)}`)
      return false
    }
    logInfo(`[setup] assistant run: ${what}: started`)
    listen(terminal)
    return true
  }
  /** An update: the version there now is read first, then the installer starts. */
  const openAfterTheLook = async (): Promise<void> => {
    try { update!.before = (await ports.packageOf(request.providerId)?.setup?.discover())?.version } catch { /* unread */ }
    if (!stopped && !quitHold<never>('an assistant installer') && !open()) tell('not-updated')
  }

  current = run
  if (update) void openAfterTheLook()
  else if (!open()) {
    current = null
    return { started: false, reason: 'not-started' }
  }
  return { started: true }
}

export type SignInTerminalEnd = 'ended' | 'stopped' | 'not-started'

/** The sign-in terminals open now, for a quit. */
const signIns = new Set<(now: boolean) => void>()

/** Every sign-in terminal is ended, its whole tree with it. `now`: the app is quitting, so by force at once. */
export function stopSignInTerminals(now = false): void {
  for (const stop of [...signIns]) stop(now)
}

/** An assistant's own sign-in, in a terminal of the app's: its lines to `onLine` alone, nothing typed into it, ended by
 *  `signal`, by a quit, or after SIGN_IN_WAIT_MS. 'stopped': the person gave up. */
export function runSignInTerminal(
  command: FirstSignInCommand,
  assistant: ProviderId,
  opts: { signal: AbortSignal; onLine: (line: string) => void },
  ports: Pick<AssistantRunPorts, 'open'> = REAL_PORTS,
): Promise<SignInTerminalEnd> {
  if (opts.signal.aborted) return Promise.resolve('stopped')
  if (quitHold<never>('an assistant sign-in')) return Promise.resolve('not-started')
  const what = `[setup] sign-in: ${assistant}`
  let terminal: RunTerminal
  try {
    terminal = ports.open({ file: command.file, args: command.args, env: { ...command.env }, cwd: os.homedir(), assistant, cols: SIGN_IN_COLS })
  } catch (err) {
    logWarn(`${what}: not started: ${err instanceof Error ? err.message : String(err)}`)
    return Promise.resolve('not-started')
  }
  logInfo(`${what}: started`)
  return new Promise((resolve) => {
    const lines = lineReader((text) => opts.onLine(text), SIGN_IN_LINE_MAX)
    let stopping: SignInTerminalEnd | undefined
    let exited = false
    let done = false
    let unheard: ReturnType<typeof setTimeout> | undefined
    const finish = (end: SignInTerminalEnd): void => {
      if (done) return
      done = true
      clearTimeout(tooLong)
      clearTimeout(unheard)
      lines.close()
      signIns.delete(quit)
      opts.signal.removeEventListener('abort', giveUp)
      logInfo(`${what}: ${end}`)
      resolve(end)
    }
    const stop = (as: SignInTerminalEnd, now: boolean): void => {
      if (done) return
      if (stopping) {
        if (now && !exited) void terminal.end(true)
        return
      }
      stopping = as
      if (exited) { finish(as); return }
      // A terminal that never reports its end does not hold the sign-in.
      unheard = setTimeout(() => finish(as), STOPPED_WAIT_MS)
      void terminal.end(now).then(() => finish(as))
    }
    const giveUp = (): void => stop('stopped', false)
    const quit = (now: boolean): void => stop('stopped', now)
    const tooLong = setTimeout(() => stop('ended', false), SIGN_IN_WAIT_MS)
    signIns.add(quit)
    opts.signal.addEventListener('abort', giveUp, { once: true })
    terminal.onData((data) => { if (!done) lines.feed(data) })
    terminal.onExit(() => {
      if (exited) return
      exited = true
      lines.end()
      if (!stopping) finish('ended')
    })
  })
}

/** Test seam: forget a run a case left under way. */
export function _resetAssistantRunForTest(): void {
  current = null
  signIns.clear()
}
