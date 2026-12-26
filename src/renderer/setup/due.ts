// When the one short setup is due, and whether it covers the window (2.1.3-beta.45). ONE rule: App, the sidebar and the
// shortcuts ask it. The setup is due only when no app of ours was ever in use here: it is never shown to a person who
// updates, and a later version walks nobody through a setup again.
import { firstSetupMarks } from '../../shared/first-setup'
import { useAppMetaStore } from '../stores/appMetaStore'
import { useConfigStore } from '../stores/configStore'
import { configWritesLocked } from '../stores/configWriteLockStore'

/** `meta` is app-meta.json as loaded (an older version's marks included); `savedConfigs` is how many configs are saved. */
export function setupDue(meta: object, savedConfigs: number): boolean {
  const marks = firstSetupMarks(meta)
  // Started and not finished: it goes on where it was, even with the config its last page saved. Otherwise a computer
  // with none of an older app's marks and no saved config is one nothing was ever in use on.
  return marks === 'under-way' || (marks === 'none' && savedConfigs === 0)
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
