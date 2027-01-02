// WP1 provider core (main): public entry point. Provider-neutral only; the
// dependency-boundary test fails this package on any concrete-provider import.
export type {
  ProviderPackage, ProviderPackageFactory, ProviderSetupOperations, ProviderVersionCheck, ProviderAuthOperations, ProviderRealmOperations,
  ProviderManagedLaunchOperations, ProviderSettingsPart, ProviderInstructionsFile, ComposedSettings, SettingsChoice, ProviderRealmFolderOperations, ProviderLaunchOperations, LaunchPreparation, ProviderReviewOperations, ProviderRemoteReview, ReviewRunInput, ReviewRunResult, ReviewUsage, RealmFolderResult, RealmFolderFailureCode, ExternalDefaultRealmSpec, ProviderEnablementSpec,
  ProviderBackgroundOperations, BackgroundRunInput, BackgroundRunResult,
  ProviderInsightsOperations, InsightsRunInput, InsightsRunResult,
  DiscoveryResult, InstallRecipe, InstalledCli, ProviderInstallFolder, ProviderHomeThrowaway, FirstSignInCommand, FirstSignInRun, FirstSignInResult, ProviderLocalUpdate, RealmRef, AuthOperationResult, AuthLoginInput, AuthLogoutOptions, AuthStatusOptions, AuthFailureCode, AuthCredentialKind,
  ModelCatalogueEntry, ModelCatalogueFailureCode, ModelCatalogueResult,
  ProviderUsageOperations, TabUsageSession, UsageReading, UsageLookup, UsageReadOutcome, UsageReadResult, UsageReadOptions, ModelListReadResult,
  ProviderPricingOperations, ModelPrice,
} from './package'
// A package that keeps its accounts' homes itself (ProviderPackage.accountHome).
export type { AccountStartContext, ProviderAccountHomeOperations } from './account-home'
export {
  registerProvider, getProvider, tryGetProvider, providerMembers,
  registerProviderPackage, packageRegistrationProblem, getProviderPackage, tryGetProviderPackage, listProviderPackages,
  providerCapability, realmEnvForProvider, _resetProviderRegistryForTest,
  ambientAuthVariablesForProvider,
  settingsPartFor, authoritySettingsKeysFor, managedLaunchPreflightFor, minimumManagedCliVersionFor,
  homeLeftoverNames,
} from './registry'

// The launch part of a harness: what a launch shares, the one field a harness's own part rides in, and the door's check of it.
export { requestPartProblems, requestSlot, slotEntryProblem, SLOT_ENTRY_LIMITS, terminalTabEnvOf, terminalTabKeepsOf, windowPartOf, harnessOptionsParts, harnessOptionsPartOf, earlierOptionFields } from './spawn-part'
export type { HarnessOptionsPart, SpawnPartWithOptions, RestoredSpawnLaunch } from './spawn-part'

// S2.7.3, the harness contract: the one judge of a package's harness claim (only the tests call it in 2.1.3).
export { harnessProblems, claimCells, memberProblem } from './harness'
export type { HarnessJudged, HarnessClaimCell } from './harness'

// WP2: the account registry store (persistence behind an injected port).
export { AccountRegistryStore, deterministicOpaqueId, REGISTRY_BACKUPS_KEPT } from './account-registry-store'
export type {
  RegistryFsPort, LegacyAccountsPort, RegistryStatus, StoreResult, StoreFailureCode, LegacyReconcileOutcome, AccountRegistryStoreOptions,
} from './account-registry-store'

// The user's on/off for a provider, as the accounts service reads it.
export type { ProviderPreference } from '../../../shared/providers'

// WP2 commit 3: consumer leases, the one-shot secret channel and the
// accounts service (design 9.2, 9.3, 11; plan A6, A11).
export { ConsumerLeaseRegistry, LAUNCH_LEASE_KINDS } from './consumer-leases'
export type { LeaseKind, LaunchLeaseKind, LeaseOwner, AccountLease, LeaseAddResult } from './consumer-leases'
export { SecretHandleStore, SECRET_HANDLE_TTL_MS, SECRET_HANDLES_PER_RENDERER } from './secret-handles'
export { AccountsService, USAGE_READ_GAP_MS, USAGE_READ_REUSE_MS, USAGE_READ_TRANSIENT_LIMIT, USAGE_READ_SETTLE_MAX_MS } from './accounts-service'
export type { AccountsServiceDeps, LaunchLeaseResult, PreparedLaunchResult } from './accounts-service'
// WP2 commit 6e: the shell line a terminal tab types for a recipe main allows to run;
// ADR-024: a vendor's installer script too, and the recipe as the renderer sees it.
export { recipeRunLine, vendorScriptHost, installRecipeView, endedRunLine, VENDOR_SCRIPT_SHAPES, WINDOWS_RUN_LINE_START, WINDOWS_RUN_LINE_END, POSIX_RUN_LINE_END } from './recipe-run-line'
// WP2 PR 4, P4.6: work registered at start that runs before an account is archived.
export { onBeforeAccountArchive, prepareAccountArchive, _resetAccountArchiveHooksForTest } from './archive-hooks'
export type { BeforeAccountArchive } from './archive-hooks'
