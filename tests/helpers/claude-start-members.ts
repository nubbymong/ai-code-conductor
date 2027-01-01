/**
 * Claude Code's real members around a start (providers/claude/start.ts) on a
 * stand-in session provider, in the real registry: for a test that drives what
 * the app asks of the session's own package and mocks too much to load the
 * whole package. Register after the test's mocks, at its top level.
 */
import { registerProvider } from '../../src/main/providers/core'
import type { SessionProvider } from '../../src/main/providers/types'
import { CLAUDE_START_NEEDS, claudeSignInTabLine, claudeStartWaits, claudeStartsWithoutShell } from '../../src/main/providers/claude/start'

export function registerClaudeStartMembers(more: Partial<SessionProvider> = {}): void {
  registerProvider({
    ...CLAUDE_START_NEEDS,
    ...more,
    id: 'claude',
    signInTabLine: claudeSignInTabLine,
    startWaits: claudeStartWaits,
    startsWithoutShell: claudeStartsWithoutShell,
  } as unknown as SessionProvider)
}
