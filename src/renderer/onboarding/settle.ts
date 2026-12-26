import { useAppMetaStore } from '../stores/appMetaStore'
import { markWhatsNewSeen } from './whats-new-gate'

declare const __APP_VERSION__: string

/** The end of a run of the release notes: they are stamped as seen. */
export function settleWhatsNewOnly(): void {
  useAppMetaStore.getState().update({ onboardingAppVersion: __APP_VERSION__ })
  markWhatsNewSeen()
}
