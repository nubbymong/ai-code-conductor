// When the one short setup is due, and whether it covers the window (2.1.3-beta.45). ONE rule: App, the sidebar and the
// shortcuts ask it. The setup is due only when no app of ours was ever in use here: it is never shown to a person who
// updates, and a later version walks nobody through a setup again.
import { newSetupUnderWay } from '../../shared/first-setup'
import { useAppMetaStore } from '../stores/appMetaStore'
import { useConfigStore } from '../stores/configStore'
import { configWritesLocked } from '../stores/configWriteLockStore'

/** `meta` is app-meta.json as loaded (an older version's marks included); `savedConfigs` is how many configs are saved. */
export function setupDue(meta: object, savedConfigs: number): boolean {
  const m = meta as Record<string, unknown>
  // Finished: this setup, or an older app's, which also showed what is new.
  if (m.setupDone || m.onboardingCompletedVersion || m.lastSeenVersion) return false
  // Started and not finished: it goes on where it was, even with the config its last page saved.
  if (newSetupUnderWay(m)) return true
  // What an older app left behind, or a saved config: in use.
  if (m.onboardingAppVersion || m.lastTrainingVersion !== undefined || m.hasCreatedFirstConfig) return false
  return savedConfigs === 0
}

/** Whether the setup covers the window: it is due, and the config could be read. A read that failed leaves every
 *  store empty, which says nothing about this computer: no setup then, and nothing is asked twice. */
export function setupCovers(meta: object, savedConfigs: number, writesLocked: boolean): boolean {
  return !writesLocked && setupDue(meta, savedConfigs)
}

/** As the stores say now: nothing under the setup takes a shortcut then. */
export function setupCoversWindow(): boolean {
  return setupCovers(useAppMetaStore.getState().meta, useConfigStore.getState().configs.length, configWritesLocked() !== null)
}
