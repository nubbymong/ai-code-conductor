// What a start on another machine holds the project's own settings to, for a tab that names one of the user's
// accounts: the question managed-launch-diagnostics.ts asks of a folder on this computer, asked of the files on that
// machine. Core reads them there through its followed reads (a link followed, no owner asked, up to
// MAX_PROJECT_SETTINGS_BYTES); this names what is asked and judges what came back. Pure.
import { APP_NAME } from '../../../shared/app-name'
import { boundNames } from '../../../shared/providers'
import { MANAGED_LAUNCH_REFUSAL } from '../../launch-refusal'
import { remoteConfigDir } from '../remote-config-dir'
import type { RemoteHostFile, RemoteHostRead, RemoteLaunchMachine, RemoteLaunchOptions } from '../types'
import { claudeAuthoritySettingsKeys } from './managed-launch'

/** A start on the machine's own sign-in (no account folder) whose session folder is the home folder there: the settings
 *  files under it are that sign-in's own. The folder is compared as written, a trailing separator apart, and on Windows
 *  without regard to case. */
function ownSignInAtHome(o: RemoteLaunchOptions, m: RemoteLaunchMachine): boolean {
  if (remoteConfigDir(o) !== undefined) return false
  const windows = m.flavour === 'windows'
  const written = (folder: string): string => {
    const bare = folder.replace(windows ? /\\+$/ : /\/+$/, '')
    return windows ? bare.toLowerCase() : bare
  }
  return written(o.cwd) === written(m.home)
}

/** What a start asks to be read for the check: the session folder's two settings files, and the repository root's local
 *  one, which Claude Code reads on macOS and Linux alone. None for a sign-in tab, for a tab that names no account, nor
 *  for the machine's own sign-in started in its home folder (ownSignInAtHome). */
export function claudeProjectCheckReads(o: RemoteLaunchOptions, m: RemoteLaunchMachine): readonly RemoteHostRead[] {
  if (!o.accountChosen || o.signIn || ownSignInAtHome(o, m)) return []
  const reads: RemoteHostRead[] = [
    { from: 'cwd-followed', path: '.claude/settings.json' },
    { from: 'cwd-followed', path: '.claude/settings.local.json' },
  ]
  if (m.flavour !== 'windows') reads.push({ from: 'checkout-followed', path: '.claude/settings.local.json' })
  return reads
}

/** The refusal of a start whose project settings name another address or key, naming each file and setting, never a
 *  value; null when none does. A file that was not read is not held against the start (core's log says so). */
export function claudeProjectRefusal(o: RemoteLaunchOptions, m: RemoteLaunchMachine, reads: readonly RemoteHostFile[]): string | null {
  const found: string[] = []
  for (const want of claudeProjectCheckReads(o, m)) {
    const text = reads.find((r) => r.from === want.from && r.path === want.path)?.content
    if (!text) continue
    const name = want.path.slice('.claude/'.length)
    const label = want.from === 'checkout-followed' ? `${name} (repository root)` : name
    for (const key of claudeAuthoritySettingsKeys(text)) found.push(`${label}: ${key}`)
  }
  if (found.length === 0) return null
  return `${MANAGED_LAUNCH_REFUSAL}: the project's own settings on ${o.machineName ?? 'that machine'} could redirect this account: ${boundNames(found).join(', ')}. ` +
    `Remove those keys from .claude/settings.json or settings.local.json in that folder on that machine (${APP_NAME} never edits them), then start the session again.`
}
