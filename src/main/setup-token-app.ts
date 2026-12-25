/**
 * The app's own setup tokens (setup-token.ts): where they are kept, which accounts have them, and the terminal that is not
 * shown. No default export.
 */
import { join } from 'node:path'
import { clipboard } from 'electron'
import * as pty from 'node-pty'
import { getConfigDir } from './config-manager'
import { SETUP_TOKENS_FILE } from './config-dir-files'
import { saveCredential, readCredential, deleteCredential } from './credential-store'
import { keyStoreKind } from './key-store'
import { listProfiles, profileLaunchRefusal, MAC_NON_PRIMARY_REFUSAL } from './account-profiles'
import { PROVIDER_IDS } from '../shared/providers/ids'
import { tryGetProvider } from './providers'
import { ownsFolder } from './remote-helper/host-accounts'
import { noteKilledOutside } from './sessions/process-gone'
import { guardPtyIo } from './pty-input-guard'
import { logInfo } from './debug-logger'
import type { ProviderSetupToken } from './providers/types'
import type { SetupTokenDeps } from './setup-token'

/** How long the approval in the browser may take. */
const APPROVAL_MS = 10 * 60_000

/** The setup token of the program whose accounts `profileId` is one of; none where it makes none. */
function setupTokenOf(profileId: string): ProviderSetupToken | null {
  for (const id of PROVIDER_IDS) {
    try {
      const launch = tryGetProvider(id)?.remoteLaunch
      const accounts = launch?.accounts?.()
      if (launch?.setupToken && accounts && ownsFolder(accounts, profileId)) return launch.setupToken
    } catch { /* a program that cannot say makes none */ }
  }
  return null
}

export function setupTokenDeps(): SetupTokenDeps {
  return {
    file: () => join(getConfigDir(), SETUP_TOKENS_FILE),
    keys: { save: saveCredential, read: readCredential, remove: deleteCredential },
    keyStore: () => keyStoreKind(),
    setupTokenOf,
    // On a Mac only the primary account can be run: said before a press.
    refusal: (profileId) => (profileLaunchRefusal(profileId) === MAC_NON_PRIMARY_REFUSAL ? MAC_NON_PRIMARY_REFUSAL : null),
    supported: () => {
      try { return listProfiles().filter((p) => setupTokenOf(p.id)).map((p) => p.id) } catch { return [] }
    },
    email: (profileId) => {
      try { return listProfiles().find((p) => p.id === profileId)?.accountEmail || null } catch { return null }
    },
    prepare: (profileId, token) => token.prepare(profileId),
    terminal: (start) => {
      const term = pty.spawn(start.file, start.args, { name: 'xterm-256color', cols: start.cols, rows: start.rows, cwd: start.cwd, env: start.env })
      // Its input and output never quit the app; only that they failed is said.
      guardPtyIo(term, (side) => logInfo(`[setup-token] terminal ${side} failed`))
      term.onData(start.onData)
      term.onExit(({ exitCode }) => start.onExit(exitCode))
      return {
        kill: () => {
          noteKilledOutside(term) // a quit waits for its end too
          try { term.kill() } catch { /* it is gone */ }
        },
      }
    },
    now: () => Date.now(),
    log: (message) => logInfo(message),
    clipboard: (text) => clipboard.writeText(text),
    timeoutMs: APPROVAL_MS,
  }
}
