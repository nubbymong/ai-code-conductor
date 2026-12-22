// What the window's Codex package makes of a session's run and of the rights
// its record names (2.1.3-beta.42, #847): the rules its model, effort and mode
// controls share. Pure: the real-Codex cases read them too.

import type { Session } from '../../stores/sessionStore'
import type { CodexPermissionsPreset, RunRights } from '../../../shared/types'
import { CODEX_KEEPS_RIGHTS_ON_RESUME_VERSION, CODEX_MODEL_LINE_MIN_VERSION } from '../../../shared/codex-screen'
import { compareVersions } from '../../../shared/version-order'

/** A run that is going. */
export const liveRun = (s: Session): boolean => !s.ptyExited && !s.neverStarted

/** True when the run takes an inline line (`/model <slug>`, `/permissions :<mode>`): Codex 0.164.0 or later, the version it
 *  runs known (launchedCliVersion, here and on a machine). */
export function takesLine(s: Session): boolean {
  const v = s.launchedCliVersion
  return typeof v === 'string' && compareVersions(v, CODEX_MODEL_LINE_MIN_VERSION) >= 0
}

/** A resume of this run's conversation that names no rights keeps its full access: Codex 0.160.0 and later, and a version
 *  not known is read as one. */
export function resumeKeepsFullAccess(s: Session): boolean {
  const v = s.launchedCliVersion
  return typeof v !== 'string' || compareVersions(v, CODEX_KEEPS_RIGHTS_ON_RESUME_VERSION) >= 0
}

/** A mode the app names, or `custom` for anything else. */
export type CodexMode = Exclude<CodexPermissionsPreset, 'default'> | 'custom'

/** The mode these rights are. A name is given only to exactly its rights: a sandbox that reaches further, a policy not known
 *  or a mix the app has no name for is `custom`, never a safer name. Plan mode is named only over a read-only sandbox. */
export function codexModeOf(r: RunRights): CodexMode {
  if (r.sandbox === 'none') return r.asks === 'never' ? 'unrestricted' : 'custom'
  if (r.sandbox === 'other' || r.wider) return 'custom'
  if (r.sandbox === 'read-only') return r.asks === 'on-request' && r.reviewer === 'user' ? (r.plan ? 'plan' : 'read-only') : 'custom'
  if (r.asks === 'never') return 'auto'
  if (r.asks !== 'on-request') return 'custom'
  return r.reviewer === 'user' ? 'standard' : r.reviewer === 'assistant' ? 'approve-for-me' : 'custom'
}
