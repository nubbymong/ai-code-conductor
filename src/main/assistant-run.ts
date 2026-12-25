// One installer run, for the window that asked (2.1.3-beta.45): ONE recipe of ONE assistant's package, named by the
// assistant's id, the recipe's id and its method, never by a line or a program the window names. Main builds the line
// (providers/core/recipe-run-line.ts), runs it in a pseudo terminal it owns, hands cleaned lines to that window alone
// and answers only the questions the recipe itself names, each once. Whether it worked is told by looking for the
// program again (the package's discovery), never by the exit code. No line of output is written to the log: an
// installer may print an address or a code.
import type { ProviderId, CapabilityPlatform } from '../shared/providers'
import type { InstallRecipe, ProviderPackage } from './providers/core'
import { shFamilyLoginShell, withLoginShellFolders, WINDOWS_POWERSHELL } from './login-shell'
import { systemTool, withFullyQualifiedProgramLookup } from './windows-programs'

/** What the window asks for: which assistant, which of its recipes, and that recipe's method. */
export interface AssistantRunRequest {
  providerId: ProviderId
  recipeId: string
  method: InstallRecipe['method']
}
export type AssistantRunOutcome = 'installed' | 'not-found' | 'stopped'
export type AssistantRunStart =
  | { started: true }
  /** busy: a run is under way. unknown: no such assistant or install recipe. not-allowed: the app only shows this one. */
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
  /** Ends the terminal and every process below it. */
  end(): void
}
export interface RunCommand { file: string; args: string[]; env: Record<string, string>; cwd: string; assistant: ProviderId }

export interface AssistantRunPorts {
  platform: NodeJS.Platform
  env(): Record<string, string>
  packageOf(id: ProviderId): Pick<ProviderPackage, 'setup'> | undefined
  open(command: RunCommand): RunTerminal
  /** Windows: this process's PATH, brought up to date from the registry. */
  refreshPath(): Promise<unknown>
  /** Windows: the installer's folder added to the user's PATH; true when it is on it now. */
  addToPath(id: ProviderId): Promise<boolean>
}

/** How long a stopped run is waited for before it is told as stopped all the same. */
export const STOPPED_WAIT_MS = 10_000
/** The longest line handed on, and the most unfinished text kept. */
const LINE_MAX = 500
const REST_MAX = 4_000
/** A terminal that repaints moves the cursor where a program ended a line: each move ends a line here. */
// eslint-disable-next-line no-control-regex
const CURSOR_MOVE = /\x1b\[[0-9;]*[HfE]/g

/** The program and arguments that run `line`: Windows PowerShell by its full path on Windows, the sh-family login
 *  shell elsewhere. The line ends its own shell when its command ends (recipeRunLine). */
export function installerCommand(line: string, platform: NodeJS.Platform, env: Record<string, string>): { file: string; args: string[]; env: Record<string, string> } {
  if (platform === 'win32') {
    return { file: systemTool(WINDOWS_POWERSHELL, env), args: ['-NoLogo', '-Command', line], env: withFullyQualifiedProgramLookup(env) }
  }
  // Not an interactive shell: everything it starts stays in its process group, which is what Stop ends.
  return { file: shFamilyLoginShell(env, platform), args: ['-l', '-c', line], env: withLoginShellFolders(env, platform) }
}

export const REAL_PORTS = {} as AssistantRunPorts

interface Run { stop(): void }
let current: Run | null = null

export function stopAssistantRun(): void {
  current?.stop()
}

export function assistantRunUnderWay(): boolean {
  return current !== null
}

/** Starts one install recipe, for `listener` alone. */
export function startAssistantRun(_request: AssistantRunRequest, _listener: AssistantRunListener, _ports: AssistantRunPorts = REAL_PORTS): AssistantRunStart {
  return { started: false, reason: 'unknown' }
}

/** Test seam: forget a run a case left under way. */
export function _resetAssistantRunForTest(): void {
  current = null
}
