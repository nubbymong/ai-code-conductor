// What the end of the setup writes (2.1.3-beta.45): the notice that conversations are indexed as seen (page four said
// it), the setup as done, the marks an earlier version reads, so that going back to one opens no setup there, and, in
// main, the folders in use.
import type { ProviderId } from '../../shared/providers'
import { listRendererProviders } from '../providers/core'
import { useAppMetaStore } from '../stores/appMetaStore'
import { answeredSettingOf, enabledSettingOf } from '../stores/providerAccountsStore'
import { useSettingsStore, type AppSettings } from '../stores/settingsStore'
import { LOGGING_CONSENT_VERSION } from '../utils/logging-consent'

/** The pages of the setup before this one, as it marked them walked (completedSteps). An earlier version reads them. */
export const EARLIER_SETUP_STEPS = [
  'whatsNewV2', 'machinesMove', 'welcome', 'assistants', 'commandBar', 'statuses', 'findClaude', 'compatibility',
  'accounts', 'codexSetup', 'helloCodex', 'github', 'statusline', 'builtinTools', 'transparency', 'finish',
] as const

export async function finishShortSetup(version: string, unanswered: ReadonlySet<ProviderId> = new Set()): Promise<void> {
  const { settings, updateSettings } = useSettingsStore.getState()
  // No assistant was switched on or off on the way (the page was passed with none ready): an earlier version would ask
  // about one whose switch counts only once answered, so the answer is no. Not one whose look has not answered: a later
  // start asks about it, and no answer is made up for it.
  const declined: Partial<AppSettings> = {}
  for (const { id } of listRendererProviders()) {
    const enabled = enabledSettingOf(id)
    const answered = answeredSettingOf(id)
    if (enabled && answered && settings[answered] !== true && !unanswered.has(id)) Object.assign(declined, { [enabled]: false, [answered]: true })
  }
  await updateSettings({
    loggingConsentSeen: true,
    loggingConsentVersion: LOGGING_CONSENT_VERSION,
    ...declined,
  })
  useAppMetaStore.getState().update({
    setupDone: version,
    lastSeenVersion: version,
    setupVersion: version,
    completedSteps: Object.fromEntries(EARLIER_SETUP_STEPS.map((id) => [id, version])),
  })
  await window.electronAPI.firstSetup.finished().catch(() => undefined)
}
