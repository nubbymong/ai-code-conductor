// A held Claude Code tab's Conductor tools on this computer: its per-session
// MCP config file, which the launch wrote just after the spawn, is switched to
// the session helper's relay (hooks/per-session-settings.ts).
import { getLocalSessionMcpConfigPath, switchMcpConfigToHelper } from '../../hooks/per-session-settings'
import type { SessionProvider } from '../types'

/** SessionProvider.useHelperTools. */
export const claudeUseHelperTools: NonNullable<SessionProvider['useHelperTools']> = (sessionId, relay, onSwitched) =>
  switchMcpConfigToHelper({
    configPath: getLocalSessionMcpConfigPath(sessionId),
    sessionId,
    relay,
    ...(onSwitched ? { onSwitched } : {}),
  })
