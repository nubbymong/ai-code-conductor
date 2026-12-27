// Sentinel service singleton (spec §5/§6): state, Trigger A observe, Trigger B
// startup check, and the user-action API consumed by IPC handlers.
//
// P3.9 (row 42): Codex as well, the same way. While Codex is on, the start-up
// check and a Re-run check the installed Codex CLI's version against the range
// the app supports (a finding when it is outside), compare the model registry
// with the model list that CLI offers (read from it: row 39), and, when the
// version is newer than the highest one checked (fixers 10 and 11: a lower
// one is not analysed at start, isUpdateAtStart), analyse Codex's release notes against
// the four surfaces the app relies on (its launch flags and its session files
// among them). A provider that is off is never checked, probed or analysed.
//
// 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577): each assistant's update is analysed on that
// assistant, on its own account: the one set for it in Settings, else Auto
// (its usable account with the most weekly room, shared/sentinel-account-pick.ts,
// from the readings the app already holds). An Auto check that fails for an
// account reason tries the next usable account once. Each assistant's last
// check is a record on the state (sentinel-state.ts setHarness), and a Re-run
// can check one assistant alone.
import * as fs from 'fs'
import * as path from 'path'
import { ownerOnlyThroughHandle, sweepStaleFolders } from '../stale-folder-sweep'
import { SentinelState } from './sentinel-state'
import { makeObserver, type Observation } from './sentinel-observe'
import { parseClaudeVersion } from './sentinel-version'
import { fetchChangelog, sliceChangelog } from './sentinel-changelog'
import { fetchCodexReleaseNotes } from './sentinel-codex-changelog'
import { runAnalysis, CLAUDE_ANALYSIS_ENV, createClaudeRetryWatch, claudeAnalysisOutcome, claudeSettingsTransportEnv, type HeadlessRunner } from './sentinel-analysis'
import { handledLogLine } from './sentinel-handled'
import { claudeAnalysisAccountLabel, codexAnalysisAccountLabel } from './sentinel-account'
import { validateProposal } from './sentinel-apply'
import {
  modelCoverageFindings, modelCheckFailedFinding, EXPECTED_MODEL_SET, codexModelCoverageFindings, CODEX_EXPECTED_MODEL_SET, type CodexLiveModelList,
  registryCoveredModelFindingIds, staleModelFindingIds, staleCodexModelFindingIds, CODEX_MODEL_CHECK_FAILED_ID, retiredModelNoticeIds,
} from './sentinel-models'
import { codexVersionFindings, retiredCodexVersionFindingIds, staleCodexVersionFindingIds } from './sentinel-codex'
import { supportedVersionsOf, testedVersionOf, versionCheckOf } from './supported-range'
import { machineVersionFindings, machineFindingsToGo, type MachineVersions } from './sentinel-machines'
import { fetchArticleModelIds } from './sentinel-model-article'
import { getRegistry, getBundledRegistry, applyOverlayEntry, removeOverlayEntry, loadOverlay, setOverlay } from '../model-registry-service'
import { readInstalledCodexModels, codexPickerListOf } from '../installed-codex-models'
import { reconcileOverlay, evaluateModelCoverage, evaluateCodexModelCoverage, withInstalledCodexModels, type ExpectedModelSet } from '../../shared/model-registry'
import { stripSpoofableText } from '../../shared/safe-text'
import { compareVersions } from '../../shared/version-order'
import { SENTINEL_PROVIDERS, type SentinelFailCode, type SentinelFinding, type SentinelHarnessRecord, type SentinelProvider } from '../../shared/sentinel-types'
import { isAccountFailure, versionStateOf } from '../../shared/sentinel-result'
import { judgedShare, sentinelAutoOrder, type SentinelPickCandidate } from '../../shared/sentinel-account-pick'
import { isAccountActive } from '../../shared/account-types'
import { sentinelCodexAccountOffered, type ProviderInstallationView } from '../../shared/providers'
import { logInfo } from '../debug-logger'

let state: SentinelState | null = null
let observer: ((obs: Observation) => void) | null = null
// The in-flight AI analysis, so a new run or a disable can abort it (kill tree).
let currentAnalysis: AbortController | null = null

/** Sentinel's own folder in the resources folder (its state file's). */
let sentinelDir: string | null = null

export function initSentinel(resourcesDir: string): SentinelState {
  state = new SentinelState(resourcesDir)
  // 2.1.3-beta.34 (TK, B1): the leftover findings this load closed, once.
  if (state.closedAtLoad > 0) logInfo(`[sentinel] closed ${state.closedAtLoad} old finding${state.closedAtLoad === 1 ? '' : 's'} the Sentinel panel does not list`)
  // 2.1.3-beta.39 (SENT39): the findings of a change the app is proven to handle this load closed, once.
  if (state.handledAtLoad > 0) logInfo(handledLogLine('closed', state.handledIdsAtLoad))
  // 2.1.3-beta.37 (SENTVER): a Codex newer than the newest tested raises
  // nothing now, as a newer Claude Code raises nothing; an open finding an
  // earlier version stored for one is closed here, at the start, whether or
  // not Codex is on, and a muted or dismissed one is kept (retireOpen).
  // #844: the same for a notice about the age of a shipped model list: no
  // build raises one now.
  try {
    const stored = state.snapshot().findings
    state.retireOpen([...retiredCodexVersionFindingIds(stored), ...retiredModelNoticeIds(stored)])
  } catch (err) {
    logInfo(`[sentinel] closing the findings no build raises now failed: ${(err as Error)?.message ?? err}`)
  }
  observer = makeObserver(state, getRegistry)
  sentinelDir = path.join(resourcesDir, 'sentinel')
  sentinelMachinesChanged()
  return state
}

/** The machines as their records hold them; given by the machine list's owner (main). */
let readMachines: (() => readonly MachineVersions[]) | null = null
export function setSentinelMachines(read: () => readonly MachineVersions[]): void {
  readMachines = read
  sentinelMachinesChanged()
}

/** 2.1.3-beta.44: the machine list changed (a Check, an add, a removal, a rename): each machine's versions, read from
 *  its record, go into the same comparison the local ones go into (sentinel-machines.ts). No read of a machine, no
 *  timer. Safe before initSentinel, and never throws. */
export function sentinelMachinesChanged(): void {
  if (!state || !readMachines) return
  try {
    const machines = readMachines()
    const current = machineVersionFindings(machines, versionCheckOf)
    const { gone, stale } = machineFindingsToGo(state.snapshot().findings, machines, current)
    state.forget(gone)
    state.retireOpen(stale)
    for (const f of current) state.upsertFinding(f)
  } catch (err) {
    logInfo(`[sentinel] the machines' versions were not compared: ${(err as Error)?.message ?? err}`)
  }
}
export function getSentinelState(): SentinelState | null { return state }
export function sentinelObserve(obs: Observation): void { observer?.(obs) }

/** First launch after a CCC update: retire overlay entries the new baseline
 *  covers. Housekeeping only — severe-breaking-only Sentinel no longer raises
 *  user-facing findings for registry reconciliation.
 *  The baseline here is the file shipped with the build alone, never the
 *  model data read from the network (2.1.3-beta.1): the overlay is the
 *  durable local record of a model, and the model data can change or go
 *  away, so only a release that carries the model retires its entry. */
export function reconcileOnUpdate(): void {
  if (!state) return
  const overlay = loadOverlay()
  if (!overlay?.models?.length) return
  const r = reconcileOverlay(getBundledRegistry(), overlay)
  if (r.autoRetired.length) setOverlay(r.overlay)
}

/** The model data read at start-up changed the registry (2.1.3-beta.1): a
 *  model it now carries is in the picker, so its "not in the model picker"
 *  notice is closed at once, from the registry alone (not at the next start).
 *  The overlay is left as it is (see reconcileOnUpdate). Nothing is raised
 *  here: the checks do that. Safe before initSentinel. */
export function sentinelModelDataChanged(): void {
  if (!state) return
  try {
    state.retireOpen(registryCoveredModelFindingIds(state.snapshot().findings, getRegistry()))
  } catch (err) {
    logInfo(`[sentinel] closing model notices after the model data changed failed: ${(err as Error)?.message ?? err}`)
  }
}

// Lazy: claude-headless imports the pty-manager graph (which reaches electron.app
// via update-watcher). Trigger A consumers (effort-tracker, the status fan-out)
// import THIS module at load — keep their import chains free of that weight.
async function headlessRunner(): Promise<typeof import('../claude-headless')> {
  return import('../claude-headless')
}

/** Sentinel's runs in flight, per provider, counted from the launch check to
 *  the end: Claude Code's version check and the analysis that may follow it;
 *  (P3.9) Codex's version check and model list read, and an analysis that
 *  runs on Codex. */
const runsInFlight = new Map<SentinelProvider, number>()
const countRun = (provider: SentinelProvider, by: 1 | -1) => { runsInFlight.set(provider, (runsInFlight.get(provider) ?? 0) + by) }

/** WP2: Sentinel's Claude runs in flight, which are Claude Code in use for
 *  the switch-off rule (provider-in-use.ts). */
export function sentinelClaudeRunsInFlight(): number {
  return runsInFlight.get('claude') ?? 0
}

/** P3.9: Sentinel's Codex runs in flight, which are Codex in use for the
 *  switch-off rule (provider-in-use.ts), as its Claude runs are Claude Code's. */
export function sentinelCodexRunsInFlight(): number {
  return runsInFlight.get('codex') ?? 0
}

/** WP2: main's one launch rule (provider-launch-gate.ts) for a Sentinel
 *  run of a provider's CLI, and, when it may run, the run counted as that
 *  provider in use in the same step, so a switch-off cannot slip between the
 *  check and the count. `probe`: a check nobody asked for (the start-up
 *  check), which is not logged when skipped. Lazy for the same reason as
 *  headlessRunner (the accounts graph is heavy). */
async function beginRun(provider: SentinelProvider, opts: { probe: boolean }): Promise<{ refused: string; gate: true } | { end: () => void }> {
  const gate = await import('../provider-launch-gate')
  const refusal = opts.probe ? gate.providerProbeRefusal(provider) : gate.providerLaunchRefusal(provider)
  // `gate` (owner answers review): the launch rule refused it (the provider
  // is off or not set up), a refusal and not a failed analysis.
  if (refusal) return { refused: refusal.message, gate: true }
  countRun(provider, 1)
  let ended = false
  return {
    end: () => {
      if (ended) return
      ended = true
      countRun(provider, -1)
    },
  }
}

/** The launch rule again, for a later step. A refusal is the reason, in
 *  plain words; null means the provider may run. `quiet`: the probe form. */
async function refusalOf(provider: SentinelProvider, quiet = false): Promise<string | null> {
  const gate = await import('../provider-launch-gate')
  return (quiet ? gate.providerProbeRefusal(provider) : gate.providerLaunchRefusal(provider))?.message ?? null
}

/** A Re-run the launch rule refused for an assistant. It was asked for, so
 *  when main could not read whether the assistant is on, its row says so
 *  (a check that could not run, with its reason) and keeps the time of the
 *  last check that ran. One that is off, or not set up, has no row and shows
 *  nothing, as before; a check it was running only stops. */
async function recordRefusal(h: SentinelProvider): Promise<void> {
  if (!state) return
  const gate = await import('../provider-launch-gate')
  if (gate.providerProbeRefusal(h)?.code === 'provider-state-unknown') state.setHarness(h, { running: false, failed: 'unreadable' })
  else if (state.harness(h)?.running === true) state.setHarness(h, { running: false })
}

/** The accounts service, lazily (its graph is heavy); null before it is up. */
async function accountsService(): Promise<ReturnType<typeof import('../provider-accounts')['getAccountsService']>> {
  try {
    const { getAccountsService } = await import('../provider-accounts')
    return getAccountsService()
  } catch {
    return null
  }
}

/** The saved settings, or null when they cannot be read. */
async function savedSettings(): Promise<Record<string, unknown> | null> {
  try {
    const { readConfig } = await import('../config-manager')
    const s = readConfig<Record<string, unknown>>('settings')
    return s && typeof s === 'object' ? s : null
  } catch {
    return null
  }
}

/**
 * Home for Sentinel's headless spawns, resolved FRESH per run so a Settings
 * change applies to the next analysis. User-selected analysis account
 * (sentinelAccountProfileId) → captured primary → bare global (single-account
 * installs). Never bare-global when profiles exist: the frozen global login
 * hangs at auth / carries stale rate-limit state (live repro: both analysis
 * attempts timed out at 180s on 2026-06-12).
 *
 * As a local launch does, it waits for the start's profile steps when they are
 * still to run (they may be making the primary account from the user's own
 * sign-in), and then for the chosen account's sign-in folders to have their
 * owner-only verdict in this run, so the headless run reads a verdict instead
 * of being refused for want of one. Each wait only when pending.
 */
async function analysisHome(account: AccountPick): Promise<{ home: string | null; accountLabel: string | null; profileId: string | null; switchedOff?: string }> {
  try {
    const {
      resolveHeadlessProfileHome, listProfiles, inactiveAccountRefusal,
      startProfileStepsPending, startProfileStepsSettled, profileCredentialFoldersChecked, checkProfileCredentialFolders,
    } = await import('../account-profiles')
    if (startProfileStepsPending()) await startProfileStepsSettled()
    // 2.1.3-beta.36 (lane SVS): the account is the caller's (accountChoice:
    // the one set in Settings, else Auto's); the fall-backs below are
    // resolveHeadlessProfileHome's own, unchanged.
    const { home, profileId } = resolveHeadlessProfileHome(account.id)
    const chosen = account.set ? account.id : null
    if (profileId && !profileCredentialFoldersChecked(profileId)) await checkProfileCredentialFolders(profileId)
    // Name the account the analysis actually ran under, and why it was that
    // one, so a failure message can say WHICH account to change (#430).
    // 2.1.3-beta.1: "auto-picked, your chosen analysis account is no longer
    // available" is said only when an account still chosen in Settings could
    // not be used; a saved choice whose account is gone shows as the default
    // there, and is the default here (sentinel-account.ts).
    const accountLabel = profileId ? claudeAnalysisAccountLabel({ chosen, used: profileId, profiles: listProfiles(), auto: account.set ? null : account.id }) : null
    // An account switched off runs no analysis, whichever way it was picked
    // (a saved choice, or the primary or first account as the default): the
    // run says so instead of running on it.
    const switchedOff = profileId ? inactiveAccountRefusal(profileId) : null
    return { home, accountLabel, profileId, ...(switchedOff ? { switchedOff } : {}) }
  } catch {
    return { home: null, accountLabel: null, profileId: null } // fail-open: bare global is still better than no analysis
  }
}

/** 2.1.3-beta.36 (lane SVS): what an assistant's check runs on: the account
 *  set for it in Settings, else Auto's usable accounts, best first (the
 *  first is Auto's; the next is tried once after an account failure). */
interface AccountChoice { set: string | null; auto: string[] }

/** Claude Code's: a set profile that is still listed, else Auto over the
 *  profiles, each judged by its last reading the app holds (lastKnownUsage:
 *  no credential file, no request). On a Mac, Auto is the primary sign-in
 *  only. Signed in, as far as the list says it: an account address read. */
async function claudeAccountChoice(): Promise<AccountChoice> {
  try {
    const { listProfiles, inactiveAccountRefusal } = await import('../account-profiles')
    const settings = await savedSettings()
    const profiles = listProfiles()
    const chosen = settings?.sentinelAccountProfileId
    if (typeof chosen === 'string' && chosen && profiles.some((p) => p.id === chosen)) return { set: chosen, auto: [] }
    const { lastKnownUsage } = await import('../usage/account-usage')
    const held = new Map(lastKnownUsage().map((u) => [u.profileId, u.buckets] as const))
    const now = Date.now()
    const candidates: SentinelPickCandidate[] = profiles.map((p, order) => ({
      id: p.id,
      active: isAccountActive(p) && !inactiveAccountRefusal(p.id),
      signedIn: !!p.accountEmail,
      ...judgedShare(held.get(p.id), now),
      order,
      primary: p.isPrimary === true,
    }))
    return { set: null, auto: sentinelAutoOrder(candidates, { primaryOnly: process.platform === 'darwin' }) }
  } catch {
    return { set: null, auto: [] }
  }
}

/** Codex's: a set account Settings still offers, else Auto over the
 *  accounts it offers, each judged by the reading the accounts service holds
 *  (readAccountUsage with `read: false`: never a fresh read). */
async function codexAccountChoice(): Promise<AccountChoice> {
  try {
    const svc = await accountsService()
    if (!svc) return { set: null, auto: [] }
    const saved = await savedSettings()
    const chosen = saved?.sentinelCodexAccountId
    // 2.1.3-beta.1: a saved choice counts only while Settings still offers
    // its account; one that is gone shows as Auto there, and is Auto here.
    if (typeof chosen === 'string' && chosen && codexChoiceOffered(svc, chosen)) return { set: chosen, auto: [] }
    const offered = svc.snapshot().accounts.filter((a) => sentinelCodexAccountOffered(a))
    const now = Date.now()
    const candidates: SentinelPickCandidate[] = await Promise.all(offered.map(async (a, order) => {
      let buckets = null
      try {
        const r = typeof svc.readAccountUsage === 'function' ? await svc.readAccountUsage({ accountId: a.id }, { read: false }) : null
        if (r && r.ok) buckets = r.usage.buckets
      } catch { /* no reading: ranked after every reading */ }
      const out = a.lastKnownAuthState === 'signed-out' || a.lastKnownAuthState === 'expired'
      return { id: a.id, active: true, ...(out ? { signedIn: false } : {}), ...judgedShare(buckets, now), order }
    }))
    return { set: null, auto: sentinelAutoOrder(candidates) }
  } catch {
    return { set: null, auto: [] }
  }
}

const ACCOUNT_CHOICES: Record<SentinelProvider, () => Promise<AccountChoice>> = { claude: claudeAccountChoice, codex: codexAccountChoice }

/** The account a run would take first: the set one, else Auto's first,
 *  else none (the default sign-in). */
function firstPick(choice: AccountChoice): AccountPick {
  return choice.set ? { id: choice.set, set: true } : { id: choice.auto[0] ?? null, set: false }
}

/** The account a check would run on now, for its record: the set one, else
 *  Auto's first; null when neither (the default sign-in then). */
function choiceAccount(choice: AccountChoice): SentinelHarnessRecord['account'] {
  const id = choice.set ?? choice.auto[0] ?? null
  return id ? { id, auto: choice.set === null } : null
}

/**
 * Model-registry coverage against Anthropic's list of models (#385, #844).
 *
 * The fetch fails soft to null (offline), which selects snapshot mode inside
 * modelCoverageFindings — an unread page is a degraded check, not an error.
 * A THROW is different: it means the guard did not run, so it raises a finding
 * of its own rather than disappearing into a log line (review Q5).
 */
async function runModelCoverageCheck(record: boolean): Promise<void> {
  if (!state) return
  try {
    // O8: a notice for a model this build's registry now covers is closed
    // before the model page is read (up to 10 s), from the registry alone, so
    // a start or a Re-run never shows it while the read is pending.
    state.retireOpen(registryCoveredModelFindingIds(state.snapshot().findings, getRegistry()))
    const liveIds = await fetchArticleModelIds()
    const registry = getRegistry()
    const current = modelCoverageFindings(registry, EXPECTED_MODEL_SET, Date.now(), liveIds)
    for (const f of current) state.upsertFinding(f)
    // 2.1.3-beta.36 (lane SVS): the Models check's figures for the record:
    // the models the page lists now and how many of them the registry knows,
    // or (#844) that the page could not be read. Only while Claude Code is in
    // use (`record`): the findings above are raised either way, but an
    // assistant never in use gets no record of its own.
    if (record) {
      const listed = liveIds && liveIds.length ? { ...EXPECTED_MODEL_SET, models: liveIds.map((id) => ({ id })) } : null
      state.setHarness('claude', modelsRecord(listed ? evaluateModelCoverage(registry, listed) : null))
    }
    // The check completed: every other model finding it no longer stands
    // behind is closed too (never on the failure path below), and (#844) a
    // notice about a list's age the user unmuted since the start.
    const stored = state.snapshot().findings
    state.retireOpen([...staleModelFindingIds(stored, registry, current, EXPECTED_MODEL_SET, liveIds), ...retiredModelNoticeIds(stored)])
  } catch (err) {
    const msg = (err as Error).message
    logInfo(`[sentinel] model coverage check failed: ${msg}`)
    state.upsertFinding(modelCheckFailedFinding(msg))
  }
}

/**
 * The Codex half of the model coverage check (P3.8, row 39): the registry's
 * Codex models against the list the installed Codex CLI offers when it could
 * be read (P3.9; the Codex picker then offers that list,
 * so no model notice is raised), else the list shipped with this build. A
 * throw is a finding of its own, as the Claude half's is.
 */
function runCodexModelCoverageCheck(live: CodexLiveModelList | null): void {
  if (!state) return
  try {
    const registry = getRegistry()
    const current = codexModelCoverageFindings(registry, CODEX_EXPECTED_MODEL_SET, Date.now(), live)
    for (const f of current) state.upsertFinding(f)
    // 2.1.3-beta.36 (lane SVS): the Models check's figures, of the list read
    // from the installed CLI (which the picker then offers), or (#844, the
    // same rule as Claude Code's) that it could not be read.
    const list = live && typeof live.version === 'string' && Array.isArray(live.models) && live.models.length > 0 ? live : null
    const listed: ExpectedModelSet | null = list ? { source: `the list bundled in the installed Codex ${list.version}`, models: list.models.map((m) => ({ id: m.id, label: m.label })) } : null
    state.setHarness('codex', modelsRecord(listed ? evaluateCodexModelCoverage(withInstalledCodexModels(registry, list!), listed) : null))
    // O8: the check completed, so the Codex model findings it no longer
    // stands behind are closed (never on the failure path below), by the
    // Claude half's rule for the notices about a list's age.
    const stored = state.snapshot().findings
    state.retireOpen([...staleCodexModelFindingIds(stored, registry, current, CODEX_EXPECTED_MODEL_SET, live), ...retiredModelNoticeIds(stored)])
  } catch (err) {
    const msg = (err as Error).message
    logInfo(`[sentinel] Codex model coverage check failed: ${msg}`)
    state.upsertFinding({
      id: CODEX_MODEL_CHECK_FAILED_ID,
      kind: 'compat',
      severity: 'warn',
      title: 'The Codex model list could not be verified',
      evidence: `The Codex model-registry check did not complete: ${msg}`,
      badgeText: 'Codex model list unverified',
      provider: 'codex',
      status: 'open',
      createdAt: Date.now(),
    })
  }
}

/** 2.1.3-beta.36 (lane SVS): a model check's figures: found is every model
 *  of the list it read (known or not), known those the registry covers; (#844)
 *  a list that could not be read (null) is said as such, never counted as
 *  nothing new. */
function modelsRecord(r: ReturnType<typeof evaluateModelCoverage> | null): Pick<SentinelHarnessRecord, 'modelsFound' | 'modelsKnown' | 'modelsUnread'> {
  return r
    ? { modelsFound: r.covered.length + r.missing.length, modelsKnown: r.covered.length, modelsUnread: undefined }
    : { modelsFound: null, modelsKnown: null, modelsUnread: true }
}

/** Said when the installed Codex could not be checked on a Re-run. */
export const CODEX_NOT_CHECKED = 'The installed Codex could not be checked, so its update was not analysed. Check it in Settings, Accounts, then use Re-run.'

/** Claude Code's id, as the accounts service names its provider (the registry door for its version backstop). */
const CLAUDE_ID: SentinelProvider = 'claude'

/** Codex's id, as the accounts service names its provider. */
const CODEX_ID: SentinelProvider = 'codex'

/** What the accounts service last found of the installed Codex, or null. */
function codexInstallationNow(svc: Awaited<ReturnType<typeof accountsService>>): ProviderInstallationView | null {
  try {
    if (!svc || typeof svc.snapshot !== 'function') return null
    return svc.snapshot().providers.find((p) => p.providerId === CODEX_ID) ?? null
  } catch {
    return null
  }
}

/**
 * P3.9 (rows 39, 42): the Codex checks, while Codex is on. Its version
 * against the minimum (2.1.3-beta.37: newer than the newest tested raises
 * nothing, as for Claude Code), then the model registry against the list the
 * installed CLI offers, read from it (no sign-in, no network, in no account's
 * folder; through installed-codex-models.ts, which hands it to the Codex
 * picker too: a Re-run reads it again, the start-up check takes the read the
 * app made when it found Codex), else the shipped list.
 * The version is the accounts service's
 * discovery (a `codex --version` in an empty folder): `fresh`, a new check,
 * as Claude's Re-run runs `claude --version` again; else (the start-up check,
 * round 1) the look the app already took at start, joined while it runs and
 * made only if none was (the model list read ensures it). Counted as Codex
 * in use from the launch check to the end of the read. Refused (and not
 * logged when `probe`) while Codex is off or not set up: then nothing about
 * Codex runs or is said.
 */
async function runCodexChecks(opts: { probe: boolean; fresh: boolean }): Promise<{ refused: string } | { version: string | null }> {
  const begun = await beginRun('codex', opts)
  if ('refused' in begun) return begun
  try {
    const svc = await accountsService()
    let installation: ProviderInstallationView | null = null
    if (opts.fresh && svc && typeof svc.discover === 'function') {
      try {
        const d = await svc.discover('codex')
        if (d && d.ok) installation = d.installation
      } catch { /* not checked: said below */ }
    }
    // CXF38 (2.1.3-beta.38, ADR-052): a Re-run reads a closed Codex
    // account's own model list first (an idle signed-in account only, under
    // the usage read's rule; waited for, bounded), which is kept and laid
    // over the bundled list below.
    if (opts.fresh && svc && typeof svc.readAccountModelList === 'function') {
      try { await svc.readAccountModelList('codex') } catch { /* the bundled list answers */ }
    }
    let live: CodexLiveModelList | null = null
    if (svc && typeof svc.readModelCatalogue === 'function') {
      try {
        // Runs nothing for a CLI not found or of a version the app cannot use.
        const r = await readInstalledCodexModels(svc, { fresh: opts.fresh })
        const picker = r && r.ok && r.catalogue.ok ? codexPickerListOf(r) : null
        if (picker) live = { version: picker.version, models: picker.models, accountReadAt: picker.accountReadAt }
        else logInfo(`[sentinel] the installed Codex's model list was not read (${r && r.ok ? (r.catalogue.ok ? 'ok' : r.catalogue.code) : r?.code ?? 'no answer'}); the list shipped with this build is used`)
      } catch { /* the shipped list answers */ }
    }
    if (!installation) installation = codexInstallationNow(svc)
    if (state) {
      const raised = codexVersionFindings(installation, supportedVersionsOf(CODEX_ID), Date.now())
      // An open finding an earlier release stored in other words (the app's former name among them) is raised
      // afresh with the words in hand, as a machine's finding is; a muted or dismissed one stays as it was left.
      const words = new Map(raised.map((f) => [f.id, f.title]))
      state.retireOpen(state.snapshot().findings.filter((f) => words.has(f.id) && words.get(f.id) !== f.title).map((f) => f.id))
      for (const f of raised) state.upsertFinding(f)
      // 2.1.3-beta.37 (SENTVER): a too-old finding closes once its cause is
      // gone, and a newer-than-tested one an earlier version stored (and the
      // user unmuted since the start) closes here too. Open ones only.
      const stored = state.snapshot().findings
      state.retireOpen([...staleCodexVersionFindingIds(stored, installation), ...retiredCodexVersionFindingIds(stored)])
    }
    runCodexModelCoverageCheck(live)
    const version = installation && installation.discoveryState === 'found' && typeof installation.version === 'string' ? installation.version : null
    if (!version) logInfo('[sentinel] the installed Codex could not be checked; skipping its update analysis (fail-open)')
    return { version }
  } finally {
    begun.end()
  }
}

/** One provider's update: the version last analysed (or seen) and the one
 *  installed now. */
interface Update { provider: SentinelProvider; last: string; version: string }

/** What an analysis runs on: the runner, the account it runs as (for a
 *  failure message), and the end of its run. `accountId` (2.1.3-beta.36):
 *  the account it runs on, for the assistant's record; null for the bare
 *  default sign-in. */
interface AnalysisRunner { run: HeadlessRunner; accountLabel: string | null; accountId: string | null; end: () => void }

/** Claude Code as the analysis runner: `claude -p` in the analysis account's
 *  home, counted as Claude Code in use while it runs. Round 2: in a fresh
 *  empty folder of its own in Sentinel's runs folder (never the app's own
 *  folder), with Claude Code's switches for the analysis
 *  (CLAUDE_ANALYSIS_ENV), the folder removed after. PR 4 (owner answers
 *  review): its stream is read as it arrives, and a run whose retries got no
 *  answer from the service, CLAUDE_UNANSWERED_RETRIES_STOP in a row, is
 *  stopped then (its tree, as a cancel) and said as unreachable. */
async function claudeAnalysisRunner(signal: AbortSignal, account: AccountPick): Promise<AnalysisRunner | RunnerRefusal> {
  const begun = await beginRun('claude', { probe: false })
  if ('refused' in begun) return begun
  let handedOver = false
  try {
    const { spawnClaudeHeadless } = await headlessRunner()
    const { home, accountLabel, profileId, switchedOff } = await analysisHome(account)
    if (switchedOff) return { refused: switchedOff, code: 'inactive', accountId: profileId }
    const transportEnv = await claudeSettingsTransportEnv(home)
    const parent = analysisParent()
    let cwd: string
    try {
      if (!parent) throw new Error('no runs folder')
      cwd = makeAnalysisFolder(parent, CLAUDE_ANALYSIS_DIR_PREFIX, false)
    } catch {
      return { refused: "Sentinel's analysis could not run on Claude Code: no empty folder could be made for it.", code: 'failed', accountId: profileId }
    }
    handedOver = true
    return {
      accountId: profileId,
      run: async (args, t, stdin) => {
        const watch = createClaudeRetryWatch()
        const stop = new AbortController()
        const res = await spawnClaudeHeadless(args, t, stdin, home, AbortSignal.any([signal, stop.signal]), {
          cwd, env: CLAUDE_ANALYSIS_ENV, transportEnv, onStdout: (chunk) => { if (watch.push(chunk)) stop.abort() },
        })
        return claudeAnalysisOutcome(res, watch.stopped())
      },
      accountLabel,
      end: () => {
        // Only the folder this run made: its own prefix, in the runs folder,
        // and only while the runs folder is still the one checked.
        try { if (isAnalysisFolder(cwd, parent!, CLAUDE_ANALYSIS_DIR_PREFIX) && runsFolderHolds(parent!)) fs.rmSync(cwd, { recursive: true, force: true }) } catch { /* a leftover is swept by a later run */ }
        begun.end()
      },
    }
  } finally {
    if (!handedOver) begun.end()
  }
}

/** A Codex account's name for a message: its identity's name, else its
 *  provider label; made prose-safe. */
function codexAccountLabel(svc: NonNullable<Awaited<ReturnType<typeof accountsService>>>, accountId: string): string {
  try {
    const snap = svc.snapshot()
    const a = snap.accounts.find((x) => x.id === accountId)
    const name = snap.identities.find((i) => i.id === a?.identityId)?.friendlyName?.trim() || a?.providerLabel?.trim() || ''
    const safe = stripSpoofableText(name, 80).trim()
    return safe || 'your Codex account'
  } catch {
    return 'your Codex account'
  }
}

/** Whether Settings offers this Codex account for the analysis (the rule its
 *  select lists by); false when the accounts cannot be read. */
function codexChoiceOffered(svc: NonNullable<Awaited<ReturnType<typeof accountsService>>>, accountId: string): boolean {
  try {
    return svc.snapshot().accounts.some((a) => a.id === accountId && sentinelCodexAccountOffered(a))
  } catch {
    return false
  }
}

let sentinelLaunchSeq = 0

/** Said when the Codex account an analysis would run on needs a
 *  confirmation at each launch (prepareLaunch answers
 *  acknowledgement-required). Names the real Settings labels: the Sentinel
 *  section's Codex Account (General tab, 2.1.3-beta.36), and Add Codex account in
 *  Settings, Accounts. */
export const CODEX_ANALYSIS_NEEDS_ACCOUNT = "Sentinel's analysis could not run on Codex: the Codex account it would use must be confirmed at each launch, and a background analysis has nobody to confirm it. Choose another Codex account under Account in Settings, General, Sentinel, or add a Codex account on the Accounts page with Add account, then choose it there."

/** The folder a Codex analysis runs in: made fresh for the run, with this
 *  prefix, in Sentinel's own runs folder, and removed after it. */
export const CODEX_ANALYSIS_DIR_PREFIX = 'ccc-sentinel-codex-'
/** The folder a Claude Code analysis runs in (round 2), likewise. */
export const CLAUDE_ANALYSIS_DIR_PREFIX = 'ccc-sentinel-claude-'
/** Sentinel's runs folder, inside its own folder in the resources folder. */
export const SENTINEL_RUNS_DIRNAME = 'runs'
/** An analysis folder older than this is a leftover (a crash or a quit
 *  mid-run; the longest run ends well inside it). */
export const STALE_ANALYSIS_FOLDER_MS = 60 * 60 * 1000

/** P3.9 round 1: the parent of every analysis folder, the app's own and this
 *  user's: Sentinel's folder in the resources folder, its `runs` folder made
 *  there, each a real folder (never a link) and, on POSIX, this user's and
 *  writable by no one else, not a shared temp folder another user can write
 *  into (runsFolderHolds). Sentinel's folder is readied first
 *  (sentinelDirReady), made alone when it is not there yet and readied
 *  again; then `runs` is made alone, and one made that does not hold is
 *  removed again (it is empty). Null when it cannot be. */
function analysisParent(): string | null {
  if (!sentinelDir) return null
  const parent = path.join(sentinelDir, SENTINEL_RUNS_DIRNAME)
  try {
    if (!sentinelDirReady(sentinelDir)) return null
    makeFolderAlone(sentinelDir)
    if (!sentinelDirReady(sentinelDir)) return null
    const made = makeFolderAlone(parent)
    if (runsFolderHolds(parent)) return parent
    if (made) { try { fs.rmdirSync(parent) } catch { /* not empty, or gone: leave it */ } }
    return null
  } catch {
    return null
  }
}

/** Makes `dir` alone (never its parents, never through what is at its
 *  name), owner-only (0700): true when it made it, false when something is
 *  there already. Throws on any other failure. */
function makeFolderAlone(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { mode: 0o700 })
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'EEXIST') return false
    throw e
  }
}

/** Sentinel's own folder, readied for its runs folder: one not there yet is
 *  left to the make after this (owner-only, 0700); a link, or not a folder,
 *  or on POSIX another user's, is refused before anything is made through
 *  it; on POSIX one of this user's that others can write to (made under a
 *  group-writable umask) is first made owner-only through a handle on the
 *  folder its lstat saw (ownerOnlyThroughHandle). runsFolderHolds checks the
 *  result. Never throws. */
function sentinelDirReady(dir: string): boolean {
  let st: fs.BigIntStats
  try { st = fs.lstatSync(dir, { bigint: true }) } catch (e) { return (e as NodeJS.ErrnoException)?.code === 'ENOENT' }
  if (st.isSymbolicLink() || !st.isDirectory()) return false
  if (typeof process.getuid === 'function') {
    if (Number(st.uid) !== process.getuid()) return false
    if ((Number(st.mode) & 0o022) !== 0) return ownerOnlyThroughHandle(dir, st)
  }
  return true
}

/** Whether `parent` is still Sentinel's runs folder as it was checked:
 *  `sentinel` and `runs` real folders (never links), on POSIX both this
 *  user's and both writable by no one else, and the real path of `runs`
 *  `<real resources>/sentinel/runs`. Asked when the runs folder is chosen,
 *  before the stale sweep lists it, before each folder that sweep removes,
 *  and before a run's own folder is removed: nothing is swept or removed
 *  through a runs folder that does not hold. Never throws. */
function runsFolderHolds(parent: string): boolean {
  try {
    if (!sentinelDir) return false
    if (!samePath(path.resolve(parent), path.resolve(sentinelDir, SENTINEL_RUNS_DIRNAME))) return false
    const posix = typeof process.getuid === 'function'
    for (const dir of [sentinelDir, parent]) {
      const st = fs.lstatSync(dir)
      if (st.isSymbolicLink() || !st.isDirectory()) return false
      if (posix && st.uid !== process.getuid!()) return false
      if (posix && (st.mode & 0o022) !== 0) return false
    }
    const expected = path.join(fs.realpathSync.native(path.dirname(sentinelDir)), path.basename(sentinelDir), SENTINEL_RUNS_DIRNAME)
    return samePath(fs.realpathSync.native(parent), expected)
  } catch {
    return false
  }
}

/** A folder this module made for an analysis, and nothing else: its name
 *  carries the prefix and its parent is Sentinel's runs folder. */
function isAnalysisFolder(dir: string, parent: string, prefix: string = CODEX_ANALYSIS_DIR_PREFIX): boolean {
  return path.basename(dir).startsWith(prefix) && path.basename(dir).length > prefix.length && path.dirname(dir) === path.resolve(parent)
}

/** Real paths compared as the platform does (Windows: case-insensitive). */
function samePath(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** A fresh, empty analysis folder. Leftovers of earlier runs go first.
 *  Round 2: once made, its real path must be `<resources>/sentinel/runs/<it>`
 *  under the resources folder's own real path, so neither `sentinel` nor
 *  `runs` became a link between the check and the make; one that did is
 *  removed (it is empty) and refused. `marker` (Codex): an empty `.git`
 *  file makes the folder a project root of its own (a Codex project root;
 *  git's own search, which an empty `.git` file ends at once with an
 *  error). */
function makeAnalysisFolder(parent: string, prefix: string = CODEX_ANALYSIS_DIR_PREFIX, marker = true): string {
  sweepStaleFolders(parent, prefix, { maxAgeMs: STALE_ANALYSIS_FOLDER_MS, parentHolds: () => runsFolderHolds(parent) })
  const dir = fs.mkdtempSync(path.join(parent, prefix))
  let where: string | null = null
  try {
    const expected = path.join(fs.realpathSync.native(path.dirname(sentinelDir!)), path.basename(sentinelDir!), SENTINEL_RUNS_DIRNAME, path.basename(dir))
    where = samePath(fs.realpathSync.native(dir), expected) ? dir : null
  } catch { where = null }
  if (!where) {
    try { fs.rmdirSync(dir) } catch { /* not empty, or gone: leave it */ }
    throw new Error('the runs folder is not where it was')
  }
  if (marker) fs.writeFileSync(path.join(dir, '.git'), '', { flag: 'wx' })
  return dir
}

/**
 * Codex as the analysis runner (P3.9): one non-interactive `codex exec`
 * through the package's reviewer, as its text-only analysis (round 1: no
 * tools, no user config, web search off, no project instructions, the
 * working folder its own project root; cli-runner.ts, `analysis`), the
 * prompt on stdin, never argv, from a launch the accounts service prepared
 * (the account leased, the executable setup proved, the account's own folder
 * with ambient credentials removed), in a fresh empty folder made for it in
 * Sentinel's own runs folder (never a project) and removed after. The
 * account is the one chosen for Sentinel in Settings, else the one Codex
 * reviews run on, as Claude's analysis account falls back to the primary;
 * a fallback is said in the account's label.
 * Counted as Codex in use while it runs; the lease and the folder go once
 * the run, and any kill still under way, has ended.
 */
async function codexAnalysisRunner(signal: AbortSignal, account: AccountPick): Promise<AnalysisRunner | RunnerRefusal> {
  const begun = await beginRun('codex', { probe: false })
  if ('refused' in begun) return begun
  let handedOver = false
  try {
    const svc = await accountsService()
    const { tryGetProviderPackage } = await import('../providers/core')
    const review = tryGetProviderPackage('codex')?.review
    if (!svc || typeof svc.prepareLaunch !== 'function' || !review) {
      return { refused: 'Sentinel could not start its analysis on Codex: accounts are not ready yet. Use Re-run in a moment.', code: 'failed', accountId: account.id }
    }
    // 2.1.3-beta.36 (lane SVS): the account is the caller's (accountChoice:
    // the one set in Settings, else Auto's; none: the account Codex reviews
    // run on). A set account that cannot run is said, never swapped for
    // another behind the user's back: the row offers the swap.
    const prepared = await svc.prepareLaunch({
      kind: 'review', providerId: 'codex', ownerId: `sentinel:${++sentinelLaunchSeq}`, remote: false,
      ...(account.id ? { providerAccountId: account.id } : {}),
    })
    // An account that must be confirmed at each launch (one 2.1.1-beta.2
    // registered for the Codex sign-in already on this computer, or an
    // unverified one) is never confirmed here: an analysis has nobody there
    // to confirm it, so the panel names the way forward instead of the
    // confirm text. The acknowledgement rule itself is unchanged.
    if (!prepared.ok) {
      const code: SentinelFailCode = prepared.code === 'not-signed-in' ? 'signed-out' : prepared.code === 'lifecycle' ? 'inactive' : 'failed'
      return { refused: prepared.code === 'acknowledgement-required' ? CODEX_ANALYSIS_NEEDS_ACCOUNT : `Sentinel's analysis could not run on Codex: ${prepared.message}`, code, accountId: account.id }
    }
    const launch = prepared
    const parent = analysisParent()
    let cwd: string
    try {
      if (!parent) throw new Error('no runs folder')
      cwd = makeAnalysisFolder(parent)
    } catch {
      launch.lease.release()
      return { refused: "Sentinel's analysis could not run on Codex: no empty folder could be made for it.", code: 'failed', accountId: launch.binding.providerAccountId }
    }
    const accountLabel = codexAnalysisAccountLabel(codexAccountLabel(svc, launch.binding.providerAccountId), account.set ? 'chosen' : account.id ? 'auto' : 'default')
    const kills: Promise<void>[] = []
    handedOver = true
    return {
      accountLabel,
      accountId: launch.binding.providerAccountId,
      run: async (_args, timeoutMs, stdin) => {
        // A text-only run (round 1): no tools and no project instructions. Codex
        // still reads the AGENTS.md of the account's own folder (#866).
        // Round 2: any git the CLI runs there stops at the runs folder, never
        // prompts, and takes no optional lock.
        const env = { ...launch.env, GIT_CEILING_DIRECTORIES: parent!, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
        const out = await review.run({ executable: launch.executable, env, cwd, prompt: stdin ?? '', timeoutMs, signal, purpose: 'analysis' })
        // Whatever the outcome: the lease and the folder are held until what
        // is left of the run has ended (within the runner's worst case).
        if (out.killSettled instanceof Promise) kills.push(out.killSettled)
        if (out.ok) return { code: 0, stdout: out.text, stderr: '' }
        if (out.code === 'timed-out') return { code: 1, stdout: '', stderr: `Timed out after ${Math.round(timeoutMs / 1000)}s` }
        // The reviewer's own message (already redacted), read as Claude's
        // error envelope is: a usage limit then stops the retry.
        return { code: 1, stdout: JSON.stringify({ is_error: true, result: out.message }), stderr: '' }
      },
      end: () => {
        const letGo = () => {
          try { launch.lease.release() } catch { /* a release never throws the analysis away */ }
          // Only the folder this run made: its own prefix, in the runs folder,
          // and only while the runs folder is still the one checked.
          try { if (isAnalysisFolder(cwd, parent!) && runsFolderHolds(parent!)) fs.rmSync(cwd, { recursive: true, force: true }) } catch { /* a leftover is swept by a later run */ }
          begun.end()
        }
        if (kills.length) void Promise.all(kills).then(letGo, letGo)
        else letGo()
      },
    }
  } finally {
    if (!handedOver) begun.end()
  }
}

/** A runner that could not start: why, and (`gate`) whether the launch rule
 *  refused it (the provider off or not set up) rather than a failure.
 *  `code` (2.1.3-beta.36): why, as a short code; `accountId`: the account it
 *  would have run on. */
type RunnerRefusal = { refused: string; gate?: true; code?: SentinelFailCode; accountId?: string | null }

/** 2.1.3-beta.36 (lane SVS): the account one run is on: its id (null: the
 *  default sign-in) and whether it is the one set in Settings. */
interface AccountPick { id: string | null; set: boolean }

/** Each provider's analysis runner. 2.1.3-beta.36 (lane SVS): each
 *  assistant's update is analysed on that assistant (before, one assistant
 *  analysed both, the one Ask Conductor runs on). */
const RUNNERS: Record<SentinelProvider, (signal: AbortSignal, account: AccountPick) => Promise<AnalysisRunner | RunnerRefusal>> = {
  claude: claudeAnalysisRunner, codex: codexAnalysisRunner,
}

const CLAUDE_CHANGELOG_UNAVAILABLE = 'Changelog unavailable (offline?). Use Re-run in the Sentinel panel.'
const CODEX_NOTES_UNAVAILABLE = "Codex's release notes could not be read from GitHub. Use Re-run in the Sentinel panel."

/** The notes an update's analysis reads, and what is said when not all of
 *  them could be read in full. */
interface UpdateNotes { text: string; cut: string | null }

/** What an update's analysis reads and records, per provider: its changelog
 *  (Claude Code's, the versions after the last one seen) or release notes
 *  (Codex's, read version by version; round 1), what is said when they
 *  cannot be read, and where the version analysed is kept. */
interface UpdateSubject {
  notes: (u: Update) => Promise<UpdateNotes | null>
  unavailable: string
  /** Fixer 12: `rerun`, the version was checked by a Re-run, the user's
   *  own act: it becomes the highest version checked, down as well as up. */
  recordSeen: (s: SentinelState, version: string, rerun: boolean) => void
  /** Round 3: the assistant's name and its notes' name, for what is said. */
  name: string
  notesName: string
}
const CLAUDE_UPDATE: UpdateSubject = {
  notes: async (u) => {
    const md = await fetchChangelog()
    return md ? { text: sliceChangelog(md, u.last, u.version), cut: null } : null
  },
  unavailable: CLAUDE_CHANGELOG_UNAVAILABLE,
  recordSeen: (s, v, rerun) => s.setLastSeenCcVersion(v, { rerun }),
  name: 'Claude Code',
  notesName: 'changelog',
}
const CODEX_UPDATE: UpdateSubject = {
  notes: async (u) => {
    const n = await fetchCodexReleaseNotes(u.last, u.version)
    return n ? { text: n.text, cut: n.cut } : null
  },
  unavailable: CODEX_NOTES_UNAVAILABLE,
  recordSeen: (s, v, rerun) => s.setLastSeenCodexVersion(v, { rerun }),
  name: 'Codex',
  notesName: 'release notes',
}
const SUBJECTS: Record<SentinelProvider, UpdateSubject> = { claude: CLAUDE_UPDATE, codex: CODEX_UPDATE }

/** One update's analysis: its changelog (Claude Code's) or release notes
 *  (Codex's) between the last version and this one, checked against that
 *  provider's surfaces on the runner that is on. `failed` (owner answers
 *  review): the analysis was attempted and did not complete (its notes
 *  unreadable, its runner unable to start for a reason other than the launch
 *  rule, or the run failed); a provider that is off is a refusal. */
type AnalyzeOutcome =
  | { ok: true; findings: SentinelFinding[]; unverified: number; handled: string[]; note: string | null; account: SentinelHarnessRecord['account'] }
  | { ok: false; error: string; failed: boolean; note?: string | null; code: SentinelFailCode | null; account: SentinelHarnessRecord['account'] }

async function analyzeOne(u: Update, signal: AbortSignal): Promise<AnalyzeOutcome> {
  const subject = SUBJECTS[u.provider]
  const notes = await subject.notes(u)
  // Analysis-unavailable is the degraded state, shown as a calm note -- not a
  // finding. Findings are reserved for actual severe breaking changes now.
  if (!notes) return { ok: false, error: subject.unavailable, failed: true, code: 'notes', account: null }
  if (signal.aborted) return { ok: false, error: '', failed: false, code: null, account: null }
  // The update's own provider, switched off while its notes were fetched, is
  // not analysed.
  const off = await refusalOf(u.provider)
  if (off) return { ok: false, error: off, failed: false, code: null, account: null }
  // 2.1.3-beta.36 (lane SVS): on the update's own assistant and account: the
  // one set in Settings, else Auto's; an Auto run that fails for an account
  // reason tries the next usable account once, then stops.
  const choice = await ACCOUNT_CHOICES[u.provider]()
  const picks: AccountPick[] = choice.set ? [{ id: choice.set, set: true }] : choice.auto.length ? choice.auto.slice(0, 2).map((id) => ({ id, set: false })) : [{ id: null, set: false }]
  let outcome: AnalyzeOutcome | null = null
  for (let i = 0; i < picks.length; i++) {
    if (signal.aborted) return { ok: false, error: '', failed: false, code: null, account: null }
    const pick = picks[i]
    const again = i + 1 < picks.length
    const runner = await RUNNERS[u.provider](signal, pick)
    // The account it ran on: the set one is said as set only while it is the
    // one that ran (a set Claude account whose folder is gone runs on the
    // one resolveHeadlessProfileHome falls back to, and its label says so).
    const ranOn = (id: string | null | undefined): SentinelHarnessRecord['account'] => (id ? { id, auto: !(pick.set && id === pick.id) } : null)
    if ('refused' in runner) {
      const account = ranOn(runner.accountId)
      outcome = { ok: false, error: runner.refused, failed: runner.gate !== true, code: runner.gate === true ? null : runner.code ?? 'failed', account }
      if (again && isAccountFailure(outcome.code)) continue
      return outcome
    }
    const account = ranOn(runner.accountId)
    try {
      const r = await runAnalysis({
        runner: runner.run,
        changelog: notes.text,
        from: u.last, to: u.version, accountLabel: runner.accountLabel, subject: u.provider,
      })
      // Round 2: what was cut is said whether or not the analysis completed.
      outcome = r.ok ? { ...r, note: notes.cut, account } : { ok: false, error: r.error, failed: true, note: notes.cut, code: r.code, account }
    } finally {
      runner.end()
    }
    if (!outcome.ok && again && isAccountFailure(outcome.code)) continue
    return outcome
  }
  return outcome ?? { ok: false, error: '', failed: false, code: null, account: null }
}

/** An assistant's version fields for its record: what is installed, the
 *  newest tested, and the Version check's word. Its changes were analysed
 *  when the highest version checked has reached the one installed. */
function versionFields(h: SentinelProvider, installed: string | null): Pick<SentinelHarnessRecord, 'installed' | 'tested' | 'versionState'> {
  if (!state || !installed) return { installed, tested: null, versionState: null }
  const checked = state.highestChecked(h)
  const analysed = checked !== null && compareVersions(checked, installed) >= 0
  // 2.1.3-beta.36 (lane SVS): the newest tested version is the package's, when it declares one (supported-range.ts);
  // else none, and the highest version Sentinel has checked stands in (no new constant: the Restart control's untested
  // flag is left as it is).
  const tested = testedVersionOf(h) ?? checked
  return { installed, tested, versionState: versionStateOf(installed, tested, analysed) }
}

/** An assistant's check has ended: its record says what it found. `failed`:
 *  why it could not run (null: it ran). Its time moves only when a check ran
 *  (the approved design: the time of the last check that ran); one that
 *  could not run keeps the earlier time, and its row says not checked. */
async function endCheck(h: SentinelProvider, installed: string | null, failed: SentinelFailCode | null, account: SentinelHarnessRecord['account'] | undefined): Promise<void> {
  if (!state) return
  const fields = versionFields(h, installed)
  state.setHarness(h, { ...fields, running: false, failed, ...(failed === null ? { checkedAt: Date.now() } : {}), ...(account !== undefined ? { account } : {}) })
}

/** The account an assistant's check would run on now, for a check that ran
 *  no analysis (its record still names its account). */
async function accountNow(h: SentinelProvider): Promise<SentinelHarnessRecord['account']> {
  try { return choiceAccount(await ACCOUNT_CHOICES[h]()) } catch { return null }
}

/** Said when some of an analysis's findings could not be matched to the
 *  notes it was sent (round 3). Fixer 13 (fixer 12 quality NIT 1):
 *  `onlyByRerun`, the analysis was a Re-run of a version no start analyses
 *  (at or below the highest version checked): it says to Re-run again, as
 *  the next check would not analyse it. */
export function unverifiedMessage(u: Update, count: number, onlyByRerun = false): string {
  const subject = SUBJECTS[u.provider]
  const what = count === 1 ? 'One finding' : `${count} findings`
  const lead = `${what} from the analysis of ${subject.name} ${u.version} could not be matched to its ${subject.notesName}, so ${count === 1 ? 'it is' : 'they are'} not shown`
  return onlyByRerun
    ? `${lead}. Use Re-run in the Sentinel panel to analyse it again.`
    : `${lead} and the update will be analysed again at the next check.`
}

/** How many analyses of one update may find nothing they can match before
 *  the update is recorded as checked anyway (round 4). */
export const UNVERIFIED_MAX_TRIES = 3

/** Said when an update is recorded as checked after UNVERIFIED_MAX_TRIES
 *  analyses whose findings could not all be matched (round 4). */
export function unverifiedRecordedMessage(u: Update, count: number, tries: number): string {
  const subject = SUBJECTS[u.provider]
  const what = count === 1 ? 'One finding' : `${count} findings`
  return `${what} from the analysis of ${subject.name} ${u.version} could not be matched to its ${subject.notesName} after ${tries} analyses, so ${count === 1 ? 'it is' : 'they are'} not shown and the update is recorded as checked.`
}

/** Analyse each update in turn. A new run supersedes any in-flight one
 *  (kills its process tree) so a stale analysis can't finish late and
 *  clobber state or leave `analyzing` stuck (2.1.3-beta.36: the start-up
 *  check and Re-runs come one at a time, oneAtATime; sentinelCancel is the
 *  one that cuts an analysis short). `carried`: problems met before
 *  the analysis (a provider that could not be checked), said with its own.
 *  Fixer 13 (X7): two callers, the start-up check (`rerun` unset) and
 *  sentinelRerun (`rerun`: true). A start's update is always above the
 *  highest version checked, so setting it there and raising it coincide;
 *  a third caller that analyses a version at or below it must decide. */
async function analyzeUpdates(updates: Update[], carried: string[] = [], opts: { rerun?: boolean } = {}): Promise<void> {
  if (!state || updates.length === 0) return
  currentAnalysis?.abort()
  const ac = new AbortController()
  currentAnalysis = ac
  const errors = [...carried]
  const notes: string[] = []
  // Owner answers review: whether an analysis attempted here failed (the
  // chip's "did not complete"), as against carried problems, refusals and
  // unmatched findings.
  let failed = false
  for (const u of updates) {
    if (ac.signal.aborted) break
    state.setAnalyzing(true, null, u.provider)
    state.setHarness(u.provider, { running: true })
    const r = await analyzeOne(u, ac.signal)
    if (ac.signal.aborted) break                      // superseded / cancelled: drop the result
    if (r.note) notes.push(r.note)
    if (r.ok) {
      for (const f of r.findings) state.upsertFinding(f)
      // 2.1.3-beta.39 (SENT39): findings of a change the app is proven to handle were not raised.
      if (r.handled.length > 0) logInfo(handledLogLine('not raised', r.handled))
      // Round 3: findings that could not be matched to the notes are not
      // shown, so the update is not checked yet: it is analysed again at the
      // next check, and the panel says why (never "no breaking changes").
      // Round 4: at most UNVERIFIED_MAX_TRIES times, so a start never runs an
      // analysis on the account for the same update forever: then the
      // version is recorded as checked, with a note that says so.
      const key = `${u.provider}:${u.version}`
      if (r.unverified > 0) {
        const tries = state.countUnverified(key)
        if (tries >= UNVERIFIED_MAX_TRIES) {
          SUBJECTS[u.provider].recordSeen(state, u.version, opts.rerun === true)
          state.clearUnverified(key)
          notes.push(unverifiedRecordedMessage(u, r.unverified, tries))
        } else {
          // Fixer 13: a Re-run of a version no start analyses says to Re-run
          // again (the next check would not analyse it).
          const checked = state.highestChecked(u.provider)
          errors.push(unverifiedMessage(u, r.unverified, opts.rerun === true && (checked === null || !isUpdateAtStart(u.version, checked))))
        }
      } else {
        SUBJECTS[u.provider].recordSeen(state, u.version, opts.rerun === true)
        state.clearUnverified(key)
      }
    } else if (r.error) {
      // 2.1.3-beta.1: said once per run (the same words for two updates are
      // said once).
      if (!errors.includes(r.error)) errors.push(r.error)
      if (r.failed) failed = true
    }
    // 2.1.3-beta.36 (lane SVS): the assistant's record: its check has ended,
    // on the account it ran on. One the launch rule refused (the assistant
    // switched off meanwhile) is no check: it only stops running.
    if (!r.ok && r.code === null) state.setHarness(u.provider, { running: false })
    else await endCheck(u.provider, u.version, r.ok ? null : r.code, r.account ?? await accountNow(u.provider))
  }
  if (currentAnalysis === ac) currentAnalysis = null
  if (ac.signal.aborted) return
  state.setAnalyzing(false, errors.length ? errors.join(' ') : null, null, notes.length ? notes.join(' ') : null, failed)
}

/** 2.1.3-beta.36 (lane SVS): the check in flight, the start-up check or a
 *  Re-run. Each assistant keeps a record of its own and a Re-run may check
 *  one alone, so a run never cuts another short (it would leave that one's
 *  update unanalysed and its record unended): a Re-run waits for the check
 *  in flight, then runs. One that threw does not hold up the next. */
let checkInFlight: Promise<void> | null = null
function oneAtATime(run: () => Promise<void>): Promise<void> {
  const before = checkInFlight
  const mine: Promise<void> = (before ? before.catch(() => undefined) : Promise.resolve()).then(run).finally(() => {
    if (checkInFlight === mine) checkInFlight = null
  })
  checkInFlight = mine
  return mine
}

/** Trigger B startup check (spec §5). Non-blocking — call fire-and-forget from bootstrap. */
export function sentinelStartupCheck(): Promise<void> {
  return oneAtATime(startupCheck)
}

async function startupCheck(): Promise<void> {
  if (!state) return
  // 2.1.3-beta.36 (lane SVS): each assistant in use shows checking from the
  // start, until its own check ends.
  const inUse = await assistantsInUse()
  for (const h of inUse) state.setHarness(h, { running: true })
  // Model-registry coverage (#385) runs FIRST and unconditionally: it does not
  // need a working `claude` binary, so it must not sit behind the --version
  // probe's fail-open return below. It reads the live model page when the
  // network allows and falls back to the shipped copy when it does not (review S1).
  await Promise.all(SENTINEL_PROVIDERS.map((h) => MODEL_CHECKS[h]?.(inUse.includes(h))))
  let run: { end: () => void } | null = null
  try {
    // P3.9: the two providers' checks run side by side. Nothing the Codex
    // half meets stops Claude Code's (its own failures end in the log,
    // fail-open), and (round 2) a Claude Code check that fails is said
    // while a Codex update is still analysed.
    const [codexSettled, claudeSettled] = await Promise.allSettled([codexUpdateAtStart(), claudeUpdateAtStart()])
    const codexUpdate = codexSettled.status === 'fulfilled' ? codexSettled.value : null
    const carried: string[] = []
    let claudeUpdate: Update | null = null
    if (claudeSettled.status === 'fulfilled') {
      run = claudeSettled.value.run
      claudeUpdate = claudeSettled.value.update
    } else {
      carried.push(String((claudeSettled.reason as Error)?.message ?? claudeSettled.reason))
      await endCheck('claude', null, 'failed', await accountNow('claude'))
    }
    const updates = [claudeUpdate, codexUpdate].filter((u): u is Update => u !== null)
    if (updates.length) await analyzeUpdates(updates, carried)
    else if (carried.length) state.setAnalyzing(false, carried.join(' '))
  } catch (err) {
    // Polish pass (E-S8): an unexpected error is a failed check (the chip says so).
    // A thrown value that is not an Error carries its own text (final nits, E-Q15).
    failRunning(inUse)
    state?.setAnalyzing(false, String((err as Error)?.message ?? err), null, null, true)         // fail-open, always
  } finally {
    run?.end()
  }
}

/** 2.1.3-beta.36 (lane SVS): the assistants Sentinel may check now (each
 *  one the launch rule lets run, asked as the probe it is). */
async function assistantsInUse(of: readonly SentinelProvider[] = SENTINEL_PROVIDERS): Promise<SentinelProvider[]> {
  const out: SentinelProvider[] = []
  for (const h of of) if (!(await refusalOf(h, true))) out.push(h)
  return out
}

/** A check that threw: each of these assistants still checking could not. */
function failRunning(of: readonly SentinelProvider[]): void {
  if (!state) return
  for (const h of of) if (state.harness(h)?.running) state.setHarness(h, { running: false, failed: 'failed' })
}

/**
 * Fixer 10 (gate 3 F9, ADR-009 C1 and D1, row 42): whether the version
 * installed now is an update the start-up check analyses, for both
 * providers: only one HIGHER than the highest version recorded as checked
 * (fixer 11: kept apart from the version the panel names, and lowered by no
 * start-up analysis, as fixer 13 words it; sentinel-state.ts). Fixer 12 (ADR-009 R3-1): a
 * Re-run's record, the user's own act, sets it to the version the Re-run
 * checked, so a highest stuck far ahead (a hand-edited file, a prerelease
 * once installed) can be undone; after a Re-run of a lower version, a higher
 * one taken in turn is an update again, at most UNVERIFIED_MAX_TRIES
 * analyses at start, a cost that comes only from that Re-run.
 *
 * The downgrade case, decided by what the check is for: it analyses what
 * changed since the last version checked, the changelog's entries after it
 * up to the one installed (sliceChangelog) or, for Codex, the release notes
 * of the versions since it. A lower version brings nothing past the highest
 * one checked: Claude Code's slice is then empty and falls back to the newest
 * sections, a fallback meant for a Re-run the user asked for (sentinelRerun),
 * and Codex's read gives the installed version's own notes only, a release
 * older than the one checked. So a downgrade, even to a version never seen,
 * is not analysed at start; it counts as checked, so the panel names it
 * (fixer 11, gate 3 F10), while the highest version checked stays where it
 * is. What can break with it is still said at every start (a Codex version
 * outside the supported range, Claude Code's minimum-version findings), and
 * a Re-run still analyses it. It is also what keeps versions installed in
 * turn (two installs, or two machines sharing one resources folder) within
 * the cap: once the higher one is recorded the lower one is never an update,
 * and a version's count of unmatched analyses is kept until a version at or
 * above it is recorded (sentinel-state.ts, which states the file's bound on
 * how many it keeps), so each is analysed at most UNVERIFIED_MAX_TRIES times
 * at start, until a Re-run of a lower version (above). Before, any other
 * version was an update at every start, and two installs taken
 * in turn were each analysed again after the other was recorded, without end.
 */
function isUpdateAtStart(version: string, checked: string): boolean {
  return compareVersions(version, checked) > 0
}

/** Fixer 11: the start-up decision for `provider` with `version` installed.
 *  The first check is a baseline (recorded, no analysis); a version above
 *  the highest one checked is an update, analysed from that one; any other
 *  is checked already, so it is recorded for the panel to name, with no
 *  analysis (the highest version checked does not go down). */
function updateAtStart(s: SentinelState, provider: SentinelProvider, version: string): Update | null {
  const checked = s.highestChecked(provider)
  const record = SUBJECTS[provider].recordSeen
  if (checked === null) { record(s, version, false); return null }
  if (isUpdateAtStart(version, checked)) return { provider, last: checked, version }
  if (s.shownVersion(provider) !== version) record(s, version, false)
  return null
}

/** P3.9: Codex's version and model list at start, while Codex is on
 *  (silently skipped when it is not), and its update when its version is
 *  newer than the highest one checked (updateAtStart). The first check is a
 *  baseline, as Claude Code's is. Never throws. */
async function codexUpdateAtStart(): Promise<Update | null> {
  try {
    const codex = await runCodexChecks({ probe: true, fresh: false })
    if (!state) return null
    // 2.1.3-beta.36 (lane SVS): its record, unless its analysis follows.
    if ('refused' in codex) { if (state.harness('codex')?.running) state.setHarness('codex', { running: false }); return null }
    if (!codex.version) { await endCheck('codex', null, 'failed', await accountNow('codex')); return null }
    const update = updateAtStart(state, 'codex', codex.version)
    if (!update) await endCheck('codex', codex.version, null, await accountNow('codex'))
    return update
  } catch (err) {
    logInfo(`[sentinel] the Codex check at start failed: ${(err as Error)?.message ?? err}`)
    await endCheck('codex', null, 'failed', await accountNow('codex'))
    return null
  }
}

/** Claude Code's version check at start and its update when its version is
 *  newer than the highest one checked (updateAtStart, fixers 10 and 11;
 *  before, any other version). The run it starts stays counted as Claude Code in use until the
 *  caller ends it (after the analysis). Claude Code switched off: nothing
 *  runs for it, not even the --version probe (no one asked for it, and a
 *  probe never runs for a provider that is off). */
async function claudeUpdateAtStart(): Promise<{ update: Update | null; run: { end: () => void } | null }> {
  const begun = await beginRun('claude', { probe: true })
  if ('refused' in begun) {
    logInfo('[sentinel] Claude Code may not run now; skipping the version check')
    if (state?.harness('claude')?.running) state.setHarness('claude', { running: false })
    return { update: null, run: null }
  }
  try {
    const { spawnClaudeHeadless } = await headlessRunner()
    const choice = await claudeAccountChoice()
    const res = await spawnClaudeHeadless(['--version'], 15000, undefined, (await analysisHome(firstPick(choice))).home)
    const version = res.code === 0 ? parseClaudeVersion(res.stdout) : null
    if (!version || !state) {
      logInfo('[sentinel] claude --version unavailable; skipping (fail-open)')
      await endCheck('claude', null, 'failed', choiceAccount(choice))
      return { update: null, run: begun }
    }
    // The package's own backstop (HDEF39 PR 2: `setup.versionCheck`), asked of the registry.
    const backstop = versionCheckOf(CLAUDE_ID)
    for (const f of backstop?.raised(version) ?? []) state.upsertFinding(f)
    // 2.1.3-beta.37 (SENTVER): a minimum finding closes once Claude Code is past it.
    state.retireOpen(backstop?.retired(state.snapshot().findings, version) ?? [])
    const update = updateAtStart(state, 'claude', version)
    // 2.1.3-beta.36 (lane SVS): its record, unless its analysis follows.
    if (!update) await endCheck('claude', version, null, choiceAccount(choice))
    return { update, run: begun }
  } catch (err) {
    begun.end()
    throw err
  }
}

/**
 * Manual Re-run from the panel: re-analyze to the CURRENT version even if already seen.
 * When last === version (typical re-run on an unchanged install), analyzeUpdates
 * calls sliceChangelog(md, version, version) which slices (v, v] = empty set → falls
 * back to the head-5 sections so the AI re-analyzes the most recent entries. Acceptable
 * UX: the user explicitly requested a fresh look.
 *
 * P3.9: each provider that is on is checked again and its update analysed;
 * one that is off is skipped without a word (a provider that is off shows
 * nothing). Only when neither may run does the panel say why, in Claude
 * Code's words as before.
 *
 * O8: the model-registry check runs again too, as it does at start, so a
 * Re-run pressed at a model notice whose cause is gone closes it (the Codex
 * half already ran again, in runCodexChecks). It runs beside the rest, so an
 * model-page read that hangs does not hold up the analysis; its registry-only
 * close happens at once, and the Re-run ends when it has finished.
 */
export function sentinelRerun(only?: SentinelProvider): Promise<void> {
  const of = SENTINEL_PROVIDERS.filter((h) => only === undefined || only === h)
  const waiting = queuedRerun
  if (waiting && of.every((h) => waiting.of.includes(h))) return waiting.done
  const entry: { of: readonly SentinelProvider[]; done: Promise<void> } = { of, done: Promise.resolve() }
  // O8: the model check runs beside the rest and the Re-run ends once it has
  // finished, but it holds no one's turn: a model-page read that hangs keeps
  // no later Re-run waiting once every record has ended.
  let models: Promise<unknown> = Promise.resolve()
  const turn = oneAtATime(async () => {
    if (queuedRerun === entry) queuedRerun = null
    models = (await rerunCheck(only)).models
  })
  entry.done = turn.then(() => models).then(() => undefined)
  queuedRerun = entry
  return entry.done
}

/** The last Re-run asked for, while it waits for the check in flight. A
 *  Re-run asked meanwhile that it covers joins it (it has read no account
 *  nor version yet, so it reads what the ask set); once it has begun, a new
 *  ask runs after it. A press as it begins finds Re-run busy: its first step
 *  marks its assistants checking, before the press is answered. */
let queuedRerun: { of: readonly SentinelProvider[]; done: Promise<void> } | null = null

async function rerunCheck(only?: SentinelProvider): Promise<{ models: Promise<unknown> }> {
  if (!state) return { models: Promise.resolve() }
  // 2.1.3-beta.36 (lane SVS): one assistant, or (none named) every one; a
  // Re-run of one leaves every other assistant's record as it is.
  const wanted = SENTINEL_PROVIDERS.filter((h) => only === undefined || only === h)
  // Checking from its first step, before anything is awaited: the window's
  // Re-run stays busy from the press on (sentinelRerun). Only an assistant
  // with a record (the start-up check makes one for each in use), so one
  // never in use gets none; one the launch rule refuses stops at once.
  for (const h of wanted) if (state.harness(h)) state.setHarness(h, { running: true })
  // Which of them are in use, asked once: for the version checks, and for the
  // model reads, which run beside them and record their figures only for an
  // assistant in use (their findings are raised either way). Never rejects.
  const inUse = assistantsInUse(wanted)
  const models = inUse.then((list) => Promise.all(wanted.map((h) => MODEL_CHECKS[h]?.(list.includes(h))))).catch(() => undefined)
  await rerunChecks(wanted, inUse)
  return { models }                                  // never rejects: a throw is a finding of its own
}

/** A Re-run's checks of these assistants: each one's version, then each
 *  one's update analysed. `inUse` is which of them the launch rule lets run,
 *  asked by the caller. Never rejects (a throw is a failed check). */
async function rerunChecks(wanted: readonly SentinelProvider[], inUse: Promise<SentinelProvider[]>): Promise<void> {
  if (!state) return
  let run: { end: () => void } | null = null
  let active: SentinelProvider[] = []
  // The assistants whose check has begun: a throw fails those, and one not
  // reached yet only stops checking (its record is left as it was).
  const reached: SentinelProvider[] = []
  try {
    active = await inUse
    for (const h of wanted) {
      const running = state.harness(h)?.running === true
      if (active.includes(h)) { if (!running) state.setHarness(h, { running: true }) }
      else await recordRefusal(h)
    }
    if (active.length === 0) {
      // Asked for by the user, and still refused while the assistant asked
      // for is off: the panel says why (WP2, provider-launch-gate.ts).
      state.setAnalyzing(false, await refusalOf(wanted[0]))
      return
    }
    const updates: Update[] = []
    const problems: string[] = []
    // One after the other: each assistant's version, then (analyzeUpdates)
    // each one's update in turn.
    for (const h of active) {
      reached.push(h)
      const checked = await RERUN_CHECKS[h]()
      if (checked.run) run = checked.run
      if (checked.problem) problems.push(checked.problem)
      if (checked.update) updates.push(checked.update)
    }
    if (updates.length === 0) { state.setAnalyzing(false, problems.join(' ') || null); return }
    // Fixer 12 (ADR-009 R3-1): what this Re-run records becomes the highest
    // version checked (the user's own act; sentinel-state.ts).
    await analyzeUpdates(updates, problems, { rerun: true })
  } catch (err) {
    failRunning(reached)
    state?.setAnalyzing(false, String((err as Error)?.message ?? err), null, null, true)   // a failed check (E-S8, E-Q15)
  } finally {
    run?.end()
  }
}

/** What a Re-run's version check of one assistant gives: its update (a Re-run
 *  analyses again even an unchanged version), what to say when it could not
 *  be checked, and a run to end after the analysis. Its record is ended here
 *  when no analysis follows. */
interface RerunCheck { update: Update | null; problem: string | null; run: { end: () => void } | null }

async function claudeRerunCheck(): Promise<RerunCheck> {
  if (!state) return { update: null, problem: null, run: null }
  const begun = await beginRun('claude', { probe: false })
  if ('refused' in begun) {
    state.setHarness('claude', { running: false })
    return { update: null, problem: begun.refused, run: null }
  }
  // The run is the caller's to end once returned; a throw before ends it here.
  try {
    const choice = await claudeAccountChoice()
    const { spawnClaudeHeadless } = await headlessRunner()
    const res = await spawnClaudeHeadless(['--version'], 15000, undefined, (await analysisHome(firstPick(choice))).home)
    const version = res.code === 0 ? parseClaudeVersion(res.stdout) : null
    if (!version) {
      await endCheck('claude', null, 'failed', choiceAccount(choice))
      return { update: null, problem: 'claude --version unavailable', run: begun }
    }
    return { update: { provider: 'claude', last: state.snapshot().lastSeenCcVersion ?? version, version }, problem: null, run: begun }
  } catch (err) {
    begun.end()
    throw err
  }
}

async function codexRerunCheck(): Promise<RerunCheck> {
  if (!state) return { update: null, problem: null, run: null }
  const codex = await runCodexChecks({ probe: false, fresh: true })
  if ('refused' in codex) {
    state.setHarness('codex', { running: false })
    return { update: null, problem: codex.refused, run: null }
  }
  if (!codex.version) {
    await endCheck('codex', null, 'failed', await accountNow('codex'))
    return { update: null, problem: CODEX_NOT_CHECKED, run: null }
  }
  return { update: { provider: 'codex', last: state.snapshot().lastSeenCodexVersion ?? codex.version, version: codex.version }, problem: null, run: null }
}

const RERUN_CHECKS: Record<SentinelProvider, () => Promise<RerunCheck>> = { claude: claudeRerunCheck, codex: codexRerunCheck }

/** The model check of an assistant, run at start and again by a Re-run
 *  beside the rest (O8), told whether the assistant is in use (its figures
 *  go in a record only then): Claude Code's; Codex's runs inside its own
 *  checks (runCodexChecks). */
const MODEL_CHECKS: Record<SentinelProvider, ((record: boolean) => Promise<void>) | null> = { claude: runModelCoverageCheck, codex: null }

/** Abort any in-flight analysis (kills its process tree) and clear `analyzing`.
 *  Wire to Sentinel-disable / analysis-account-change so a slow run can't linger.
 *  Safe to call when nothing is running. */
export function sentinelCancel(): void {
  currentAnalysis?.abort()
  currentAnalysis = null
  state?.setAnalyzing(false)
}

export function sentinelApply(findingId: string): { ok: boolean; error?: string } {
  if (!state) return { ok: false, error: 'sentinel not initialized' }
  const f = state.snapshot().findings.find((x) => x.id === findingId)
  if (!f?.proposedPatch) return { ok: false, error: 'no proposed patch on this finding' }
  const v = validateProposal(getRegistry(), f.proposedPatch)
  if (!v.ok) return v
  applyOverlayEntry(f.proposedPatch)
  state.setStatus(findingId, 'applied')
  return { ok: true }
}

export function sentinelRevert(findingId: string): void {
  if (!state) return
  const f = state.snapshot().findings.find((x) => x.id === findingId)
  if (f?.proposedPatch) { removeOverlayEntry(f.proposedPatch.id); state.setStatus(findingId, 'open') }
}

/** 2.1.3-beta.36 (lane SVS): 'open' is Unmute: it returns a muted finding
 *  to the count, and does nothing to any other (a dismissed or applied one
 *  stays as it is). */
export function sentinelSetStatus(findingId: string, status: 'dismissed' | 'muted' | 'open'): void {
  if (!state) return
  if (status === 'open' && state.snapshot().findings.find((f) => f.id === findingId)?.status !== 'muted') return
  state.setStatus(findingId, status)
}
