// What the one short setup asks of main, and what main answers (2.1.3-beta.45), with the one rule main and the window
// share: whether the new setup of this install is under way.
import type { InstallRecipeView, ProviderId } from './providers'

/** What the window asks to have run: which assistant, which of its recipes, and that recipe's method. */
export interface AssistantRunRequest {
  providerId: ProviderId
  recipeId: string
  method: InstallRecipeView['method']
}
/** not-updated: an update after which the same version is there, still too old. */
export type AssistantRunOutcome = 'installed' | 'not-found' | 'not-updated' | 'stopped'
export type AssistantRunStart =
  | { started: true }
  /** busy: a run is under way. unknown: no such assistant or recipe. not-allowed: the app only shows this one. */
  | { started: false; reason: 'busy' | 'unknown' | 'not-allowed' | 'not-started' }

/** Who an assistant's first sign-in on this computer signed in, as read after it. A browser the program opens by itself
 *  can hold another account's sign-in, so the answer names the account, or says that it was not read. */
export type SignedInAs = { checked: true; name: string } | { checked: false }

/** How the first sign-in on this computer ended. */
export type FirstSignInAnswer =
  | { outcome: 'signed-in'; who: SignedInAs }
  | { outcome: 'given-up' }
  | { outcome: 'failed' }

/** Why a waiting move of the first run's data folder was not made (first-run-folder.ts). */
export type FolderMoveFailure =
  | 'not-in-setup' | 'nothing-to-move' | 'folder-refused' | 'not-empty' | 'unknown-entry' | 'not-private' | 'copy-failed' | 'changed' | 'record-failed'

/** Screen Recording, as the Mac's permissions page shows it. `older`: macOS 13, which names the pane Screen Recording
 *  and asks nothing for the local network. */
export interface FirstSetupScreen {
  state: 'allowed' | 'none' | 'asked' | 'blocked'
  older: boolean
}

/** The app's data folder, as the setup shows it. */
export interface FirstSetupFolder {
  dir: string
  /** The app's own default folder. */
  isDefault: boolean
  /** Whether the setup can move it: the setup is under way, and the folder is the default one with its resources
   *  folder inside it. A person who chose two folders keeps two. */
  canChange: boolean
  /** Why the folder chosen before this start was not moved to. */
  notMoved?: FolderMoveFailure
}

export type FolderChoiceProblem = 'not-in-setup' | 'not-full-path' | 'not-usable' | 'not-empty' | 'not-saved'

/** `restart`: the app starts again and moves the first run's folder there; false when nothing changes. */
export type FolderChoiceAnswer = { ok: true; restart: boolean } | { ok: false; why: FolderChoiceProblem }

/** Whether the new setup of this install is under way, from app-meta.json: it has named the page it is on and has not
 *  finished, and no earlier setup or release was ever finished here. Anything else is no. */
export function newSetupUnderWay(appMeta: unknown): boolean {
  if (!appMeta || typeof appMeta !== 'object' || Array.isArray(appMeta)) return false
  const m = appMeta as { setupPage?: unknown; setupDone?: unknown; onboardingCompletedVersion?: unknown; lastSeenVersion?: unknown }
  const onAPage = (typeof m.setupPage === 'string' && m.setupPage !== '') || (typeof m.setupPage === 'number' && Number.isFinite(m.setupPage))
  return onAPage && !m.setupDone && !m.onboardingCompletedVersion && !m.lastSeenVersion
}

/** What app-meta.json says of this install: a setup or a release was finished here (this setup, or an older app's, which
 *  also showed what is new), the new setup is under way, an older app left its marks without finishing, or nothing. */
export function firstSetupMarks(appMeta: unknown): 'finished' | 'under-way' | 'in-use' | 'none' {
  const m = (appMeta && typeof appMeta === 'object' && !Array.isArray(appMeta) ? appMeta : {}) as Record<string, unknown>
  if (m.setupDone || m.onboardingCompletedVersion || m.lastSeenVersion) return 'finished'
  if (newSetupUnderWay(m)) return 'under-way'
  return m.onboardingAppVersion || m.lastTrainingVersion !== undefined || m.hasCreatedFirstConfig ? 'in-use' : 'none'
}

/** Main's answer to "is this computer still in its first setup?", from one read of app-meta.json: no file yet is yes
 *  (nothing was ever in use here), and a file that does not read is no. */
export function firstSetupAsks(read: { outcome: string; value?: unknown }): boolean {
  if (read.outcome === 'absent') return true
  if (read.outcome !== 'ok') return false
  const marks = firstSetupMarks(read.value)
  return marks === 'under-way' || marks === 'none'
}
