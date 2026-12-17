/**
 * The REAL route of a saved config after the upgrade page (2.1.3-beta.38),
 * asked as the window's start of a tab asks it (remote-helper index.ts):
 * main's own reader of the config (update-handover.ts savedSshOf), its
 * machine by the one matcher (findByTarget), this build's helper, and the
 * standing of the tab asked about. The outcome: 'helper', or the route's
 * reason key.
 *
 * 2.1.3-beta.39 (lane LEG39, PR 1): a tab attaches to the tmux session of its
 * OWN id (index.ts sessionLeftUnderTmux), never to any session of its config,
 * so the three tabs a config can have after the upgrade read differently:
 * `new` (a tab the user opens: no session of its own was left, so it is kept
 * as any new tab is: 'helper'), `restored` (a tab the restore brought back
 * with no mark: the helper attaches to its session, 'restoredUnmarked') and
 * `reattach` (the resumable list's Re-attach of an entry left running under
 * tmux, not the helper's: 'configUnderTmux'). A tab the helper attaches to
 * reads the key the route names in `tmux` (the helper takes it, not kept).
 */
import { routeSshTab } from '../../../src/main/remote-helper/route'
import type { RemoteMachines } from '../../../src/main/remote-helper/machines'
import { savedSshOf } from '../../../src/main/update-handover'
import type { RemoteRouteReason } from '../../../src/shared/remote-machines'
import type { OldData } from '../../../src/shared/upgrade/old-data'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { SHA } from './harness'

/** `containerStep` (2.1.3-beta.39, lane CPC39): through the helper placed in a container, its config's own command run first on the machine as a step of its own. */
export type Outcome = 'helper' | 'containerStep' | RemoteRouteReason

export type TabKind = 'new' | 'restored' | 'reattach'

export function routeOf(configId: string, configs: unknown, old: OldData, m: RemoteMachines, tab: TabKind = 'new'): Outcome {
  const config = old.configs.find((c) => c.id === configId)
  if (!config?.ssh) throw new Error(`${configId}: not an SSH config`)
  const ssh = savedSshOf(configId, {
    configs: () => configs,
    saved: (key) => (key === configId ? config.ssh!.password : key === `${configId}_sudo` ? config.ssh!.sudoPassword : false),
    systems: () => [],
  })
  if (!ssh) throw new Error(`${configId}: no SSH block`)
  const machine = m.findByTarget(ssh)
  const noTmux = machine?.flavour === 'windows'
  const left = old.leftRunning.some((e) => e.mux !== 'helper' && e.configId === configId)
  if (tab === 'reattach' && !left) throw new Error(`${configId}: no tmux entry was left running to re-attach`)
  const route = routeSshTab({
    platform: 'win32',
    ssh,
    shellOnly: config.terminalOnly,
    machine,
    bundledSha256: () => SHA,
    standing: { marked: false, sessionUnderTmux: false, restoredUnmarked: !noTmux && tab === 'restored', configUnderTmux: !noTmux && tab === 'reattach' },
    ...(config.provider !== DEFAULT_PROVIDER_ID ? { helperOnly: true } : {}),
    passwordSignIn: null,
  })
  return route.via === 'helper' ? (route.tmux?.reason ?? (route.step ? 'containerStep' : 'helper')) : route.reason
}
