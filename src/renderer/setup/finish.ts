// What the end of the setup writes (2.1.3-beta.45): the notice that conversations are indexed as seen (page four said
// it), the setup as done, the marks an earlier version reads, so that going back to one opens no setup there, and, in
// main, the folders in use.
import type { ProviderId } from '../../shared/providers'
import { useAppMetaStore } from '../stores/appMetaStore'
import { PROVIDER_ANSWERED_SETTING } from '../stores/providerAccountsStore'
import { useSettingsStore } from '../stores/settingsStore'
import { LOGGING_CONSENT_VERSION } from '../utils/logging-consent'

/** The pages of the setup before this one, as it marked them walked (completedSteps). An earlier version reads them. */
export const EARLIER_SETUP_STEPS = [
  'whatsNewV2', 'machinesMove', 'welcome', 'assistants', 'commandBar', 'statuses', 'findClaude', 'compatibility',
  'accounts', 'codexSetup', 'helloCodex', 'github', 'statusline', 'builtinTools', 'transparency', 'finish',
] as const

export async function finishShortSetup(version: string, unanswered: ReadonlySet<ProviderId> = new Set()): Promise<void> {
  const { settings, updateSettings } = useSettingsStore.getState()
  // The one assistant a later start would ask about, where its look has not answered: no answer is made up for it.
  const heldBack = [...unanswered].some((id) => PROVIDER_ANSWERED_SETTING[id] === 'codexAnswered')
  await updateSettings({
    loggingConsentSeen: true,
    loggingConsentVersion: LOGGING_CONSENT_VERSION,
    // No assistant was switched on or off on the way (the page was passed with none ready): an earlier version would
    // ask about it, so the answer is no.
    ...(settings.codexAnswered === true || heldBack ? {} : { codexEnabled: false, codexAnswered: true }),
  })
  useAppMetaStore.getState().update({
    setupDone: version,
    lastSeenVersion: version,
    setupVersion: version,
    completedSteps: Object.fromEntries(EARLIER_SETUP_STEPS.map((id) => [id, version])),
  })
  await window.electronAPI.firstSetup.finished().catch(() => undefined)
}
