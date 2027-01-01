// What Claude Code does around a start of it on this computer, as the package's
// members give it (index.ts). The app asks the session's own package, or every
// package, and names none.
import type { ProviderSignInTab, ProviderStartAtBoot, ProviderStartWait } from '../types'
import { buildClaudeSignInLine, warmPickerNodeOnWindows } from './launch-command'
import { awaitClaudeStartLookup, claudeStartLookupPending, claudeStartLookupSettled, startClaudeAtBoot } from './start-lookup'
import { awaitClaudeLaunchWalk, claudeLaunchWalkPending } from './launch-walk'
import { profileReadWantedAtStart } from './direct-launch'
import { claudeOnWindowsKnown, claudeOnWindowsPathAsync, findClaudeOnWindowsAsync, recentClaudeOnWindows } from '../../claude-cli-probe'
import { claudeCliProbeAllowed, probeClaudeCliVersion } from '../../claude-cli-version'

/** SessionProvider.startAtBoot: the app's own look for Claude Code at its
 *  start (start-lookup.ts startClaudeAtBoot, which says what is done with what
 *  is handed to it). */
export function claudeStartAtBoot({ env, refreshPath }: ProviderStartAtBoot): void {
  startClaudeAtBoot({
    claudeOn: claudeCliProbeAllowed,
    env,
    walkPath: claudeOnWindowsPathAsync,
    refreshPath,
    findClaude: findClaudeOnWindowsAsync,
    versionProbe: () => probeClaudeCliVersion(),
  })
}

/** SessionProvider.primaryAccountByDefault, writesTokenFiles and takesAskMod:
 *  what pty:spawn makes ready before a start of Claude Code on this computer. */
export const CLAUDE_START_NEEDS = Object.freeze({ primaryAccountByDefault: true, writesTokenFiles: true, takesAskMod: true } as const)

/** SessionProvider.startWaits. First the app's own look for Claude Code at its
 *  start (start-lookup.ts), then the walk of PATH a later launch makes off the
 *  event loop when no recent answer is kept (launch-walk.ts): never side by
 *  side. */
export function claudeStartWaits({ resumeList }: { readonly resumeList: boolean }): readonly ProviderStartWait[] {
  return [
    {
      hold: "the start's look for Claude Code",
      pending: () => claudeStartLookupPending(),
      wait: () => awaitClaudeStartLookup(),
      // Without the version probe, which only a launch waits for.
      settled: (onBound) => claudeStartLookupSettled(undefined, onBound),
    },
    {
      hold: 'the walk of PATH',
      pending: () => claudeLaunchWalkPending(resumeList),
      wait: () => awaitClaudeLaunchWalk(resumeList),
      beforeAnyLaunch: true,
      // node.exe, which runs a fresh session's resume list, looked for the way
      // Claude Code is, so the next launch walks no PATH for it itself.
      lookAhead: () => { void warmPickerNodeOnWindows(process.env) },
    },
  ]
}

/** SessionProvider.startsWithoutShell, by the launch's own rule
 *  (direct-launch.ts): the switch "Start in PowerShell" off (the settings,
 *  read as the launch reads them), and a native claude.exe named by its full
 *  path. False for an npm install (claude.cmd, claude.bat) and with the switch
 *  on: those go through PowerShell whatever the profile's reading says.
 *  Undefined while that Claude Code is not known (the start's look for it, or
 *  the walk of PATH, has not answered). */
export function claudeStartsWithoutShell(settings: () => Readonly<Record<string, unknown>> | null): boolean | undefined {
  // Known first: asking for the answer starts nothing (claude-cli-probe.ts).
  const claudeBin = claudeOnWindowsKnown(process.env) ? recentClaudeOnWindows(process.env) : null
  if (!claudeBin) return undefined
  return profileReadWantedAtStart({ claudeBin, startInPowerShell: settings()?.startClaudeInPowerShell === true })
}

/** SessionProvider.signInTabLine: the line a sign-in tab types, a Claude tab's
 *  own with nothing of a session's in it. */
export function claudeSignInTabLine(tab: ProviderSignInTab): string {
  return buildClaudeSignInLine({ platform: tab.platform, cwd: tab.cwd, claudeBin: tab.program, leftOutFromEnv: tab.leftOutFromEnv })
}
