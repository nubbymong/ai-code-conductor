// What a start on this computer does before its program runs: the two waits it may be held for (a sign-in being
// renewed, the project's settings being checked) and the account's home in its variables; and a terminal tab's whole
// preparation. It names no assistant: a package that prepares its own start (SessionProvider.localLaunch.prepare)
// takes the shared steps from here. The PTY manager holds and starts; it does not know why.
import * as path from 'path'
import { nativeTheme } from 'electron'
import { logInfo, logWarn } from './debug-logger'
import { readConfig, getConfigDir } from './config-manager'
import { resolveHostColorScheme } from './providers/host-color-scheme'
import { terminalTabEnvOf, terminalTabKeepsOf, tryGetProvider } from './providers'
import { buildTerminalShell } from './terminal-tab'
import { assertSignInTabAccountActive, signInTabAccountRefusal } from './local-sign-in-tab'
import { getProfileConfigDir, setupProfileLinks, syncPrimaryCredentialsWithGlobal, checkProfileCredentialFolders, MANAGED_LAUNCH_REFUSAL } from './account-profiles'
import { withAccountHome } from './providers/account-start'
import { gateManagedLaunchDirs, gatePickerSiblingDirs, recordManagedLaunchPreflight, displayPath } from './managed-launch-diagnostics'
import { pendingProfileRefresh } from './profile-consumers'
import { describePathForLog } from '../shared/safe-text'
import type { ProjectGateResult, ProviderId } from '../shared/providers'
import type { TerminalShellOptions } from './terminal-tab'
import type { LocalLaunchCore, LocalLaunchHeldOptions, LocalLaunchHold, LocalLaunchPreparation } from './providers/types'

/**
 * A package's answer before its start (SessionProvider.localLaunch.prepare), checked before anything of it is read:
 * ready, or a hold with its account, its words for the log and something to wait on, and, for a session that names an
 * account (`named`), that account. A package is taken at no other word: anything else throws, and nothing is started.
 */
export function preparationAnswer(answer: LocalLaunchPreparation, named: string | undefined): LocalLaunchPreparation {
  const said = answer as { readonly kind?: unknown; readonly account?: unknown; readonly why?: unknown; readonly until?: { readonly then?: unknown } } | null | undefined
  const known = said?.kind === 'ready' || (said?.kind === 'hold' && typeof said.account === 'string' && said.account !== ''
    && typeof said.why === 'string' && typeof said.until?.then === 'function')
  if (known && (!named || said?.account === named)) return answer
  // Nothing waits on a refused answer: a promise it is, or holds, must not reject unheard.
  for (const unheard of [answer, said?.until]) void Promise.resolve(unheard).catch(() => {})
  throw new Error(known
    ? 'This session\'s assistant answered its start for another account than the one the session names. Nothing was started.'
    : 'This session\'s assistant gave an answer about its start that this app does not know. Nothing was started.')
}

/** What a hold may set on the options it is asked again with: that the account's sign-in was waited for, and the project
 *  check's verdict with the folders it is for. Whatever else a hold's promise settles with is left out. A hold goes on
 *  only when it sets one the start was not yet asked with (`asked`), so a start is held three times at most. */
export function heldOptions(held: LocalLaunchHeldOptions, asked: Partial<Record<keyof LocalLaunchHeldOptions, unknown>> | undefined): Partial<LocalLaunchHeldOptions> {
  const kept: Record<string, unknown> = {}
  for (const key of ['refreshAwaited', 'projectGate', 'projectGateDirs'] as const) if (held?.[key] !== undefined) kept[key] = held[key]
  if (!Object.keys(kept).some((key) => asked?.[key as keyof LocalLaunchHeldOptions] === undefined)) {
    throw new Error('This session\'s assistant held its start again with nothing new. Nothing was started.')
  }
  return kept
}

/** What a start reads of the app's settings for its shell, read anew for each start. */
export interface StartSettings {
  readonly classicTerminalCopyPaste?: boolean
  readonly theme?: string
  readonly clickableQuestions?: boolean
  readonly disableBackgroundTasks?: boolean
}

/** The app's settings as a start reads them, and the colour scheme they give its terminal: the theme drives COLORFGBG
 *  so the program's own theme detection matches the app; 'system' follows the computer. */
export function startSettings(): { settings: (StartSettings & Record<string, unknown>) | null; hostColorScheme: ReturnType<typeof resolveHostColorScheme> } {
  const settings = readConfig<StartSettings & Record<string, unknown>>('settings')
  return { settings, hostColorScheme: resolveHostColorScheme(settings?.theme, nativeTheme.shouldUseDarkColors) }
}

/** The wait while the account's token is being renewed: a process started now would read the sign-in being replaced.
 *  Null when no renewal is under way, or when this start has already been held for it. */
export function refreshHold(account: string | undefined, refreshAwaited: boolean | undefined): LocalLaunchHold | null {
  if (!account || refreshAwaited) return null
  const pending = pendingProfileRefresh(account)
  if (!pending) return null
  return { kind: 'hold', account, why: `profile ${account} is mid-refresh -- holding the spawn until it settles`, until: pending.then(() => ({ refreshAwaited: true as const })) }
}

/**
 * THE PROJECT GATE (managed launches, layer 3). Before a program runs in a managed account's realm, its working
 * directory's own settings files are checked for a credential helper, an account pin, a provider switch or an endpoint
 * redirect. The check is asynchronous and bounded (it must never block the main thread on a dead share -- see
 * managed-launch-diagnostics), so the start is HELD exactly as it is for a renewal, and asked again with the verdict.
 * The start's composition then enforces it: a refusal throws, and on a held start the throw is what the tab is told, file and
 * key named. The verdict is main-internal: pty:spawn never copies it from the renderer.
 *
 * EVERY directory the start can land in is gated, not just the configured one (`gateDirs`), and every worktree a resume
 * list may open (`listed`, asked now): each of those is gated on its own, and only a clean one joins the set.
 */
export function projectCheckHold(account: string, gateDirs: string[], listed: (() => Promise<string[]>) | null): LocalLaunchHold {
  const until = (listed ? listed() : Promise.resolve<string[]>([]))
    .then(async (candidates) => {
      // Windows: the account's sign-in folders are checked owner-only (once a run, asynchronously) while the start is
      // held here, so the launch reads their verdict instead of finding none (account-profiles). The project scans run
      // alongside that check: the start's own folders first, then each listed one, one scan slot throughout. A refused
      // start starts nothing, so the listed ones are not worth a scan. The start's own folders go into the set as
      // gatePickerSiblingDirs hands them back (`launch`): the configured folder always, a resume target's only when a
      // folder is there once the gate has answered, so a folder made at an absent target later is outside the set and a
      // launch into it is refused (assertGatedDirectory).
      const [{ verdict, handed }] = await Promise.all([
        gateManagedLaunchDirs(gateDirs).then(async (v) => ({
          verdict: v,
          handed: v.status === 'refused' ? { launch: gateDirs, clean: [] as string[] } : await gatePickerSiblingDirs(gateDirs, candidates),
        })),
        checkProfileCredentialFolders(account),
      ])
      const dirs = [...new Set([...handed.launch, ...handed.clean])]
      return { verdict, dirs }
    })
    .then(({ verdict, dirs }) => ({ refreshAwaited: true as const, projectGate: verdict, projectGateDirs: dirs }))
  return {
    kind: 'hold',
    account,
    why: `checking the project settings in ${gateDirs.map(describePathForLog).join(' and ')}${listed ? ' and every worktree the resume picker may open' : ''} before the managed launch`,
    until,
  }
}

/** The verdict a start carries, as it reads it. */
export interface GatedStart {
  readonly projectGate?: ProjectGateResult
  readonly projectGateDirs?: string[]
}

/**
 * The verdict a managed start carries is a verdict FOR the directories the gate scanned -- and nothing else. The held
 * pass recomputes its working directory from disk (`resolveCwd` collapses a missing path to the home directory), and a
 * resume may relaunch in the conversation's directory; a directory that appeared or vanished between the gate and the
 * start therefore ran under a verdict formed for a different one, with the choke point's own "named a directory but no
 * verdict" guard satisfied because a verdict WAS present. So the directory actually used, at both points, must be one
 * of the gated set, or the start is refused in the same words as any other refusal.
 */
export function assertGatedDirectory(
  options: unknown,
  actual: string,
  what: string,
  /** Records the refusal as a preflight finding before it is thrown, so the Accounts panel shows it as it shows every
   *  other refusal. */
  record: (directory: string) => void,
): void {
  const gate = options as GatedStart | undefined
  if (gate?.projectGate === undefined) return
  const gated = gate.projectGateDirs ?? []
  const same = (a: string, b: string): boolean => path.resolve(a) === path.resolve(b)
  if (gated.some((d) => same(d, actual))) return
  const shown = displayPath(actual)
  try { record(shown) } catch { /* a diagnostic never decides a launch */ }
  throw new Error(`${MANAGED_LAUNCH_REFUSAL}: the ${what} (${shown}) is not a directory the project-settings gate checked for this launch -- it changed while the launch was being checked; start the session again`)
}

/**
 * The account's home in a start's variables. EVERY start of an account -- a plain terminal, the add-account sign-in and
 * an assistant's session -- runs in the account's one shared profile home, so sessions of one account share one
 * rotating sign-in store and coordinate its renewals as a single install does. With no account, the real home.
 */
export function accountHomeEnv(start: {
  readonly sessionId: string
  readonly account: string | undefined
  readonly env: Record<string, string>
  readonly options: GatedStart | undefined
  readonly cwd: string
}): { home: string | null; env: Record<string, string>; recordUnverifiedDirectory: (directory: string) => void } {
  const { sessionId, account, options, cwd } = start
  // Before a start reads the primary account's profile home, a newer sign-in made outside the app is pulled into it.
  // Primary only and email-guarded; nothing otherwise.
  try { syncPrimaryCredentialsWithGlobal() } catch { /* best-effort */ }
  let home: string | null = null
  if (account) {
    try { setupProfileLinks(account) } catch (e) { logWarn(`[profiles] session ${sessionId}: home refresh failed: ${e}`) }
    home = getProfileConfigDir(account)
  }
  // Layer 4 (the preflight report on this launch) is recorded by the composition itself, from the launch context passed
  // here: `cwd` so the report can name project-owned settings the host control is suppressing; the files themselves are
  // never read for anything else and never modified.
  const recordUnverifiedDirectory = (directory: string): void => {
    if (home && account) recordManagedLaunchPreflight(sessionId, account, home, start.env, options?.projectGate ?? null, 'launch', { launchDirectoryUnverified: directory })
  }
  assertGatedDirectory(options, cwd, 'working directory', recordUnverifiedDirectory)
  const env = withAccountHome(start.env, home, { launchId: sessionId, cwd, probe: false, projectGate: options?.projectGate ?? null })
  // The config folder, for the resume list run inside this terminal: it labels conversations with their work names.
  // Read-only, best-effort -- never blocks the start (#130).
  try { env.CCC_CONFIG_DIR = getConfigDir() } catch { /* best-effort */ }
  return { home, env, recordUnverifiedDirectory }
}

/**
 * The two variables a start sets for what runs inside it, or takes away so a value the app inherited never reaches it
 * (an app started from inside one of its own sessions inherits them).
 */
export function setStartFolders(env: Record<string, string>, gated: readonly string[] | undefined, worktree: string | null): void {
  // The directories this start's verdict covers, for the resume list: it relaunches in the chosen conversation's
  // worktree and must not step outside them. Only a managed start carries one.
  if (gated) env.CCC_GATED_DIRS = JSON.stringify(gated)
  else delete env.CCC_GATED_DIRS
  // Session isolation + Agent Canvas (ADR-016): the worktree the app designates for this session's guard.
  if (worktree) env.CCC_SESSION_WORKTREE = worktree
  else delete env.CCC_SESSION_WORKTREE
}

/** The line each start on this computer says of its account. */
export function logAccountStart(sessionId: string, named: string | undefined, account: string | undefined, shellOnly: boolean | undefined, home: string | null): void {
  logInfo(`[profiles] session ${sessionId} account spawn: requestedProfileId=${named ?? '(none)'} resolvedProfileId=${account ?? '(none/bare-global)'} shellOnly=${shellOnly} USERPROFILE=${home ?? '(real home)'}`)
}

/** What a terminal tab's start is asked with: what its shell is built from, and what it reads of the account. */
export interface TerminalTabStart {
  readonly sessionId: string
  readonly options: (GatedStart & Pick<TerminalShellOptions, 'elevated' | 'terminalSecret' | 'commandSecrets'> & {
    readonly shellOnly?: boolean
    readonly profileId?: string
    readonly refreshAwaited?: boolean
    readonly disableAutoMemory?: boolean
    readonly terminalOptions?: { readonly elevated?: boolean; readonly noCommandSecrets?: boolean }
  }) | undefined
  readonly resolvedCwd: string
  /** The assistant a sign-in tab starts, or null for any other terminal tab. */
  readonly signInProvider: ProviderId | null
}

/** A terminal tab's start: held, or ready with its shell and the account's home. */
export type TerminalTabPreparation =
  | LocalLaunchHold
  | {
    readonly kind: 'ready'
    readonly account: string | undefined
    readonly designatedWorktree: null
    readonly home: string | null
    readonly shell: { readonly cmd: string; readonly args: string[]; readonly env: Record<string, string> }
  }

/**
 * A terminal tab's preparation: its shell (terminal-tab.ts, with what the registered packages say every tab carries),
 * its account and the two waits. It starts no assistant, so it runs on the account it names or on none.
 */
export function prepareTerminalTab({ sessionId, options, resolvedCwd, signInProvider }: TerminalTabStart, core: Pick<LocalLaunchCore, 'accountSetUpHere'>): TerminalTabPreparation {
  const signInTab = signInProvider !== null
  const { settings, hostColorScheme } = startSettings()
  const { cmd, args, env: shellEnv } = buildTerminalShell({
    sessionId, elevated: options?.elevated ?? options?.terminalOptions?.elevated,
    // The install or update tab finds what its line starts only in the folders PATH names in full on Windows.
    fullyQualifiedLookup: options?.shellOnly === true && options?.terminalOptions?.noCommandSecrets === true,
    signIn: signInTab, terminalSecret: options?.terminalSecret, commandSecrets: options?.commandSecrets, hostColorScheme,
  }, {
    env: terminalTabEnvOf(settings, { disableAutoMemory: options?.disableAutoMemory }),
    keeps: terminalTabKeepsOf,
    signInPath: (source, platform) => (signInProvider ? tryGetProvider(signInProvider)?.signInTabPath?.(source, platform) : null) ?? null,
  })
  const named = options?.profileId
  let account: string | undefined
  if (named && core.accountSetUpHere(named)) {
    if (signInTab) assertSignInTabAccountActive(named, sessionId)
    account = named
  } else if (signInTab) {
    // A sign-in tab whose account is not set up here, or that names none, starts nothing: never on another account,
    // nor on this computer's own sign-in (local-sign-in-tab.ts signInTabAccountRefusal).
    throw new Error(signInTabAccountRefusal(sessionId, named))
  } else if (named) {
    logWarn(`[profiles] session ${sessionId}: profile dir missing or invalid for profileId=${named}; the terminal opens without an account`)
  }
  const wait = refreshHold(account, options?.refreshAwaited)
  if (wait) return wait
  if (account && options?.projectGate === undefined) return projectCheckHold(account, [resolvedCwd], null)
  const { home, env } = accountHomeEnv({ sessionId, account, env: shellEnv, options, cwd: resolvedCwd })
  setStartFolders(env, options?.projectGateDirs, null)
  logAccountStart(sessionId, named, account, options?.shellOnly, home)
  return { kind: 'ready', account, designatedWorktree: null, home, shell: { cmd, args, env } }
}
