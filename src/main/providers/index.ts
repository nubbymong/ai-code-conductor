// The session-provider registry lives in provider core since WP1. This module
// keeps the import path the runtime already uses (`getProvider`,
// `registerProvider`, `tryGetProvider`) and re-exports the core entry point.
// It imports no concrete provider; registration happens only in `./compose`.
//
// It is also the ONLY route by which a shared main module (the launch paths,
// the profile-home builder) reaches provider knowledge: the dependency
// boundary forbids importing a package entry point from anywhere but the
// composition root, so "which variables are stripped", "which host control is
// applied" and "how the app-owned settings copy is sanitised" all arrive here
// from the registered package rather than being restated at each call site.
export { registerProvider, getProvider, tryGetProvider } from './core'
// Each registered provider's member, for a step any provider may offer (the
// start's script deploys and its sweep), so the caller names no provider.
export { providerMembers } from './core'
// What each harness does at the app's start, for main. (The waits before a run
// outside a tab are imported from ./start directly.)
export { startHarnessesAtBoot, discoverAfterStarts } from './start'
// The files a provider's program leaves in a home folder, for the home builder and the clean-up of leftovers.
export { homeLeftoverNames } from './core'
// What a registered provider declares it can do, for a launch path that asks
// before it starts one (a local session: `session.launch`).
export { providerCapability } from './core'
// A launch's harness part: the door's check of a request's own fields and the
// variables a terminal tab carries. (The one adapter from today's flat fields,
// foldFlatSpawn, is ./spawn-part: it reads no registry, so its callers import it
// directly.)
export { requestPartProblems, terminalTabEnvOf, terminalTabKeepsOf } from './core'
// What each registered provider gives main of its own options, for the
// restored start's checks and the saved files' migration.
export { harnessOptionsParts, earlierOptionFields } from './core'
export {
  realmEnvForProvider, ambientAuthVariablesForProvider,
  settingsPartFor, authoritySettingsKeysFor, managedLaunchPreflightFor, minimumManagedCliVersionFor,
} from './core'
