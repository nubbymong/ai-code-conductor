// What the app asks Claude Code's package of a session's hooks on this
// computer: its per-session settings file switched to the session helper's
// hook mode, and the app's hooks taken out of one. Each over the one settings
// writer (hooks/session-hooks-writer.ts).
import { removeHooks, switchHooksToHelper } from '../../hooks/session-hooks-writer'
import { getLocalSessionSettingsPath } from '../../hooks/per-session-settings'
import type { SessionProvider } from '../types'

/** SessionProvider.useHelperHooks: the tab's own settings file, switched. */
export const claudeUseHelperHooks: NonNullable<SessionProvider['useHelperHooks']> = (sessionId, target, onSwitched, cliVersion) =>
  switchHooksToHelper({
    settingsPath: getLocalSessionSettingsPath(sessionId),
    sessionId,
    target,
    ...(cliVersion !== undefined ? { claudeVersion: cliVersion } : {}),
    ...(onSwitched ? { onSwitched } : {}),
  })

/** SessionProvider.removeSessionHooks. */
export const claudeRemoveSessionHooks: NonNullable<SessionProvider['removeSessionHooks']> = (settingsPath) => removeHooks({ settingsPath })
