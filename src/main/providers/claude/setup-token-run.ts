/**
 * `claude setup-token` for one account of this computer, ready to run in that account's folder: a managed launch like its
 * sign-in check (account-web/claude-cli-auth.ts), with the account held for the run. It reads no sign-in and writes none: the
 * browser decides which account approves. No default export.
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  getProfilesRoot, withProfileHome, checkProfileCredentialFolders, profileCredentialFoldersChecked, profileLaunchRefusal,
  MAC_NON_PRIMARY_REFUSAL, MAC_NOT_CHECKABLE,
} from '../../account-profiles'
import { acquireProfileConsumer, pendingProfileRefresh } from '../../profile-consumers'
import { gateManagedLaunch } from '../../managed-launch-diagnostics'
import { withLoginShellFolders } from '../../login-shell'
import { providerLaunchRefusal } from '../../provider-launch-gate'
import { warmFirstStart } from '../../first-start-warmup'
import { claudeLaunchWalkPending, awaitClaudeLaunchWalk } from '../../claude-launch-walk'
import { quitHold } from '../../quit-hold'
import { logWarn } from '../../debug-logger'
import { PROFILE_ID_RE } from '../../../shared/account-web-session'
import { claudeVersionRunEnv } from '../review-support'
import { resolveClaudeBinary } from './spawn'
import type { ProviderSetupCommand } from '../types'

/** The longest the account is held for the run: the approval's own limit and a grace. */
const HOLD_MS = 11 * 60_000

export async function prepareSetupToken(profileId: string, args: readonly string[]): Promise<ProviderSetupCommand> {
  if (!PROFILE_ID_RE.test(profileId)) return { refused: 'No such account.' }
  const home = join(getProfilesRoot(), profileId)
  if (!(await stat(home).then((s) => s.isDirectory(), () => false))) return { refused: 'Sign this account in on this computer first.' }
  const off = providerLaunchRefusal('claude')
  if (off) return { refused: off.message }
  const release = acquireProfileConsumer(profileId, { maxAgeMs: HOLD_MS })
  let kept = false
  try {
    // On a Mac only the primary account can be run at all.
    if (profileLaunchRefusal(profileId) === MAC_NON_PRIMARY_REFUSAL) return { refused: MAC_NOT_CHECKABLE }
    const rotation = pendingProfileRefresh(profileId)
    if (rotation) await rotation
    const projectGate = await gateManagedLaunch(home)
    if (!profileCredentialFoldersChecked(profileId)) await checkProfileCredentialFolders(profileId)
    const env = withLoginShellFolders(Object.assign(withProfileHome({ ...process.env } as Record<string, string>, home, { launchId: 'setup-token', cwd: home, probe: true, projectGate }), process.platform === 'darwin' ? {} : { HOME: home }))
    if (claudeLaunchWalkPending(false)) await awaitClaudeLaunchWalk(false)
    const { cmd } = resolveClaudeBinary(undefined, env)
    if (process.platform === 'win32' && /\\claude\.exe$/i.test(cmd)) await warmFirstStart(cmd, () => ({ env: claudeVersionRunEnv(process.env, 'win32') }))
    // Once the before-quit teardown has run, nothing starts (quit-hold.ts): the call is never answered.
    const held = quitHold<ProviderSetupCommand>('claude setup-token')
    if (held) return held
    // Asked again in the step that starts it: it may have been switched off during the waits.
    const offNow = providerLaunchRefusal('claude')
    if (offNow) return { refused: offNow.message }
    kept = true
    return { file: cmd, args: [...args], env, cwd: home, release }
  } catch (err) {
    const why = (err as Error)?.message ?? ''
    logWarn(`[setup-token] the command was not prepared for ${profileId}: ${why}`)
    return { refused: why.includes(MAC_NON_PRIMARY_REFUSAL) ? MAC_NOT_CHECKABLE : 'Claude Code could not be started for this account.' }
  } finally {
    if (!kept) release()
  }
}
