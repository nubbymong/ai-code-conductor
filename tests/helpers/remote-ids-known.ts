/**
 * The helper's ids of the open remote tabs, which the Services page needs to show their sessions under the tabs' names
 * (useRemoteHeldIds). They are hashes made on another thread: no number of microtask turns is sure to see them, so a
 * test that reads such a name waits for them here, inside act. The list is that of `sshIds` in ConductorServicesPanel:
 * change both together.
 */
import { remoteHeldId } from '../../src/renderer/components/services/useUsageRead'
import { useSessionStore } from '../../src/renderer/stores/sessionStore'
import { partnerPtyIdOf } from '../../src/shared/multi-spawn-rule'

export async function remoteIdsKnown(): Promise<void> {
  const tabs = useSessionStore.getState().sessions.filter((s) => s.sessionType === 'ssh')
  await Promise.all(tabs.flatMap((s) => [s.id, partnerPtyIdOf(s.id, 'session')]).map(remoteHeldId))
}
