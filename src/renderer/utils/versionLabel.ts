import type { UpdateChannel } from '../stores/settingsStore'
import { releaseLine as sharedReleaseLine, isPrerelease } from '../../shared/version-order'
import { channelForVersion } from '../../shared/build-identity'

// "current installed version + channel" label for the update UI -- the Settings
// Check-for-Updates field and the BottomBar update-pill tooltip (#250). Pure so
// it can be unit-tested without a renderer; callers pass the build-time
// __APP_VERSION__ (full tag, incl. any prerelease suffix) and the reactive
// settings.updateChannel.
export function formatInstalledVersion(version: string, channel: UpdateChannel): string {
  return `v${version} (${channel})`
}

/**
 * "Update available", with the offered version when main has said which:
 * `2.1.3-beta.11` -> "Update available -- v2.1.3-beta.11". Main sends the
 * offered version with its prerelease part (update:getVersion), so a beta or
 * an rc offer never reads as the stable release (aicc_planning#369). Settings,
 * General, Check for Updates and the footer's Update pill both use this.
 */
export function formatUpdateOffer(offered: string | null | undefined): string {
  return offered ? `Update available -- v${offered}` : 'Update available'
}

/**
 * The release LINE a version belongs to: `2.1.0-beta.9` -> `2.1`.
 *
 * The upgrade-cohort onboarding page hard-coded "2.0", so every 2.1 beta
 * greeted testers with "What's new in 2.0". Deriving it from the build-time
 * __APP_VERSION__ means it cannot go stale again. Falls back to the input when
 * it does not parse, so a malformed define degrades to something harmless
 * rather than throwing during first-run.
 */
export function releaseLine(version: string): string {
  // Delegates to the shared parser so there is ONE definition of what a release
  // line is, while keeping this one's forgiving contract: callers here put the
  // result straight into a heading, so an unparseable build degrades to the raw
  // string rather than to null.
  return sharedReleaseLine(String(version || '')) ?? String(version || '')
}

/**
 * Does this build carry a prerelease suffix -- `2.1.0-beta.10`, `2.2.0-rc.1`?
 *
 * Anything that does not parse as semver (an empty/absent __APP_VERSION__ in a
 * test or dev context) is treated as NOT a prerelease, so the caller's default
 * stays the conservative one.
 */
export function isPrereleaseVersion(version: string): boolean {
  return isPrerelease(String(version || ''))
}

/**
 * The update channel a build should arrive on: beta for a beta or rc build,
 * stable otherwise.
 *
 * The channel in effect is effectiveUpdateChannel (src/shared/build-identity.ts):
 * the user's own choice when they made one, else a saved 'beta', else this. The
 * settings store applies that rule when settings load and main's updater applies
 * the same one (aicc_planning#469), so a beta build checks the beta channel from
 * its first update check. The onboarding Review page shows it and lets the user
 * choose.
 */
export function defaultUpdateChannelForVersion(version: string): UpdateChannel {
  // One definition of "which channel is this build on" (#384): the splash and
  // Settings → About derive it the same way via the shared helper.
  return channelForVersion(version)
}
