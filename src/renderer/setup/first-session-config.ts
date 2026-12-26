// The saved config the setup's first session is: a session on this computer, in the folder chosen, with the assistant
// chosen and the account the setup named for it, named after the folder. Built by the config editor's own two steps, so
// it is what New config would have saved with the same choices.
import { registryForAccount } from '../../shared/model-registry'
import type { ProviderId } from '../../shared/providers'
import { openDraft, toConfig, type SaveOut } from '../components/config-editor/draft'
import { selectProviderAccounts, useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useRegistryStore } from '../stores/registryStore'
import { sessionServedModels } from '../utils/accountChip'
import { defaultAccountId } from '../utils/launchAccount'
import { signedInAccount } from './session-account'

/** The last folder of a path, or the path itself where it names none (a drive's root). */
export function folderName(path: string): string {
  return path.split(/[\\/]+/).filter((part) => part && !part.endsWith(':')).pop() ?? path
}

/** The config to save, and the profile its first start names: for an assistant whose configs hold no account, where the
 *  account list mirrors the package's own profiles and there is more than one to choose from. The saved config names
 *  none, as New config leaves it. */
export function firstSessionConfig(choice: { folder: string; providerId: ProviderId; accountId?: string }): SaveOut & { profileId?: string } {
  const registry = useRegistryStore.getState().registry
  const snapshot = useProviderAccountsStore.getState().snapshot
  const registryOf = (id: ProviderId) => registryForAccount(registry, sessionServedModels(id, {}, snapshot))
  const draft = openDraft(undefined, { registry, registryOf, firstChoosable: choice.providerId, defaultFolder: choice.folder })
  const accountId = choice.accountId ?? signedInAccount(snapshot, choice.providerId)?.id ?? defaultAccountId(snapshot, choice.providerId) ?? ''
  const out = toConfig({ ...draft, label: folderName(choice.folder) }, {
    registry, isEdit: false, platform: window.electronPlatform, systems: [], account: null,
    accountId, machineAccountId: '', entry: null, ackAccountId: undefined,
  })
  const mine = selectProviderAccounts(snapshot, choice.providerId)
  const profileId = !out.config.providerAccountId && mine.length > 1 ? mine.find((a) => a.id === accountId)?.legacyId : undefined
  return profileId ? { ...out, profileId } : out
}
