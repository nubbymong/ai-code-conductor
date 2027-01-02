// Kite, keeping its accounts' homes itself: the same made-up assistant (./main), stating that its accounts are its own
// (ProviderPackage.accountHome) where ./main's are the app's registry's. Its homes are the folders directly inside
// `homes`, and a start in one sets KITE_HOME to it. Nothing here starts a program or reads a disk.
import path from 'node:path'
import type { HarnessCell, HarnessClaim, HarnessPlacedCells } from '../../../src/shared/providers/harness'
import type { ProviderPackage } from '../../../src/main/providers/core/package'
import { kitePackage } from './main'

const everywhere = (cell: HarnessCell): HarnessPlacedCells => ({ local: cell, helperHere: cell, helperThere: cell })

export function kiteKeepingHomes(homes: string): ProviderPackage {
  const { realmFolders: _theRegistrysFolders, ...rest } = kitePackage
  const claim = kitePackage.harness as HarnessClaim
  return {
    ...rest,
    accountsManagedBy: 'package',
    accountHome: {
      keeps: (home) => path.dirname(path.resolve(home)) === path.resolve(homes),
      startEnv: (env, home) => ({ ...env, KITE_HOME: home }),
    },
    harness: {
      ...claim,
      items: {
        ...claim.items,
        accountIsolation: everywhere({ members: ['accountHome.startEnv'] }),
        // A conversation is carried between the registry's account folders, which this one has none of.
        switchCarry: everywhere({ gap: 'carryBetweenItsHomes' }),
      },
    },
  }
}
