// What Claude Code does around a start of it on this computer, as the package's
// members give it (index.ts). The app asks the session's own package, or every
// package, and names none.
import type { ProviderSignInTab, ProviderStartWait } from '../types'
import { buildClaudeSignInLine, warmPickerNodeOnWindows } from './launch-command'
import { awaitClaudeStartLookup, claudeStartLookupPending, claudeStartLookupSettled } from './start-lookup'
import { awaitClaudeLaunchWalk, claudeLaunchWalkPending } from './launch-walk'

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

/** SessionProvider.signInTabLine: the line a sign-in tab types, a Claude tab's
 *  own with nothing of a session's in it. */
export function claudeSignInTabLine(tab: ProviderSignInTab): string {
  return buildClaudeSignInLine({ platform: tab.platform, cwd: tab.cwd, claudeBin: tab.program, leftOutFromEnv: tab.leftOutFromEnv })
}
