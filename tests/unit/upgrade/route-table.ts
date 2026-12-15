/**
 * The REAL route of a saved config after the upgrade page (2.1.3-beta.38),
 * asked as the window's first start of a new tab asks it (remote-helper
 * index.ts): main's own reader of the config (update-handover.ts
 * savedSshOf), its machine by the one matcher (findByTarget), this build's
 * helper, and the standing a session left running under tmux gives its
 * config (index.ts configUnderTmux: a registry entry not kept by the
 * helper, by config id). The outcome: 'helper', or the route's reason key;
 * 2.1.3-beta.39 (lane LEG39, PR 1): a tab the helper attaches to under tmux
 * reads the key the route names in `tmux` (the helper takes it, not kept).
 */
import { routeSshTab } from '../../../src/main/remote-helper/route'
import type { RemoteMachines } from '../../../src/main/remote-helper/machines'
import { savedSshOf } from '../../../src/main/update-handover'
import type { RemoteRouteReason } from '../../../src/shared/remote-machines'
import type { OldData } from '../../../src/shared/upgrade/old-data'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { SHA } from './harness'

export type Outcome = 'helper' | RemoteRouteReason

export function routeOf(configId: string, configs: unknown, old: OldData, m: RemoteMachines): Outcome {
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
  const underTmux = old.leftRunning.some((e) => e.mux !== 'helper' && e.configId === configId)
  const route = routeSshTab({
    platform: 'win32',
    ssh,
    shellOnly: config.terminalOnly,
    machine,
    bundledSha256: () => SHA,
    standing: { marked: false, sessionUnderTmux: false, restoredUnmarked: false, configUnderTmux: !noTmux && underTmux },
    ...(config.provider !== DEFAULT_PROVIDER_ID ? { helperOnly: true } : {}),
    passwordSignIn: null,
  })
  return route.via === 'helper' ? (route.tmux?.reason ?? 'helper') : route.reason
}
