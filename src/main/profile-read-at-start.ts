// Beta.36 lane SNAPD1: whether the app reads the user's PowerShell profile at
// its start (index.ts hands login-env.ts startClaudeProfileRead this).
//
// The reading has one consumer, a direct start of a native claude.exe
// (claude-direct-launch.ts claudeStartWay; ipc/pty-handlers.ts waits for it
// only for such a start). Where the Claude Code the app found is an npm
// claude.cmd, or the switch "Start in PowerShell" is on, no start uses it,
// and the Windows PowerShell that reads it only runs beside the tab's own: on
// a fresh computer, with three cold PowerShells started together, that cost
// the Snap e2e's first tab 24 s or more in 3 of 27 runs.
//
// So the question is asked once the start's look for Claude Code is over
// (claude-start-lookup.ts claudeStartLookupSettled: the walk of PATH and, when
// it found none, the refresh and the first lookup, bounded), of the answer
// that look kept (claude-cli-probe.ts), by the launch's own rule
// (claude-direct-launch.ts profileReadWantedAtStart). Claude Code not found:
// yes, as before (it may be a native one by the time a start asks). The
// functions are read when the question is asked, and this process's
// environment as it is then (the refresh changes its PATH). A "no" leaves the
// read for the first start that asks (login-env.ts profileForLaunch).
//
// Its wait for the look has the look's own bound; when that ends it, the
// question says so in its own [login-env] line (profileQuestionBoundLine), not
// in the line of the look for each provider's CLI, which waits beside it and
// says its own.
import { claudeStartLookupSettled } from './providers/claude/start-lookup'
import { claudeOnWindowsKnown, recentClaudeOnWindows } from './claude-cli-probe'
import { profileReadWantedAtStart } from './providers/claude/direct-launch'
import { readConfig } from './config-manager'
import { logInfo } from './debug-logger'

/** What the log says when the start's look for Claude Code has not answered within the question's wait (a fixed sentence: never a path or a value). */
export function profileQuestionBoundLine(waitMs: number): string {
  return `[login-env] the look for Claude Code at start still running after ${waitMs / 1000} s; whether the PowerShell profile is read at start is answered on what is known`
}

/** Whether the profile is worth a Windows PowerShell at the app's start. Asked once, after the start's look for Claude Code. Never rejects. */
export async function profileReadWantedAfterStartLookup(): Promise<boolean> {
  try {
    await claudeStartLookupSettled(undefined, (waitMs) => { logInfo(profileQuestionBoundLine(waitMs)) })
    const env = process.env
    // Known first, as the launch's own check does (pty-handlers.ts claudeStartWouldGoDirect): asking for the answer starts nothing.
    const claudeBin = claudeOnWindowsKnown(env) ? recentClaudeOnWindows(env) : null
    const startInPowerShell = readConfig<{ startClaudeInPowerShell?: boolean }>('settings')?.startClaudeInPowerShell === true
    return profileReadWantedAtStart({ claudeBin, startInPowerShell })
  } catch {
    // Not known: the profile is read, as before this question was asked.
    return true
  }
}
