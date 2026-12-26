// The saved config the setup's first session is: a session on this computer, in the folder chosen, with the assistant
// chosen and its default account, named after the folder. Built by the config editor's own two steps, so it is what
// New config would have saved with the same choices.
import { registryForAccount } from '../../shared/model-registry'
import type { ProviderId } from '../../shared/providers'
import { openDraft, toConfig, type SaveOut } from '../components/config-editor/draft'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useRegistryStore } from '../stores/registryStore'
import { sessionServedModels } from '../utils/accountChip'
import { defaultAccountId } from '../utils/launchAccount'

/** The last folder of a path, or the path itself where it names none (a drive's root). */
export function folderName(path: string): string {
  return path.split(/[\\/]+/).filter((part) => part && !part.endsWith(':')).pop() ?? path
}

export function firstSessionConfig(choice: { folder: string; providerId: ProviderId }): SaveOut {
  const registry = useRegistryStore.getState().registry
  const snapshot = useProviderAccountsStore.getState().snapshot
  const registryOf = (id: ProviderId) => registryForAccount(registry, sessionServedModels(id, {}, snapshot))
  const draft = openDraft(undefined, { registry, registryOf, firstChoosable: choice.providerId, defaultFolder: choice.folder })
  return toConfig({ ...draft, label: folderName(choice.folder) }, {
    registry, isEdit: false, platform: window.electronPlatform, systems: [], account: null,
    accountId: defaultAccountId(snapshot, choice.providerId) ?? '', machineAccountId: '', entry: null, ackAccountId: undefined,
  })
}
