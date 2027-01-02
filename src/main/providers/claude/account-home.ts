// Claude Code's accounts each have a home of their own on this computer (a profile home under the app's accounts'
// folder; account-profiles.ts holds the list, the folders, their links and their checks). This file composes what a
// start in one of them runs with: the only place in the app that puts an account's home into an environment.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  setupProfileLinks, getProfileConfigDir, credentialFoldersOfHome, credentialFoldersVerdict, profileRealmConfigRoot,
  profileReviewRefusal, profileLaunchRefusal, MAC_PRIMARY_UNKNOWN_REFUSAL,
} from '../../account-profiles'
import { isValidProfileId, profileIdFromHome } from '../../profile-id'
import { realmEnvForProvider, ambientAuthVariablesForProvider } from '../index'
import type { AccountStartContext } from '../core'
import { recordAmbientStrip } from '../../managed-launch-state'
import { recordManagedLaunchPreflight } from '../../managed-launch-diagnostics'
import { logWarn } from '../../debug-logger'
import { MANAGED_LAUNCH_REFUSAL } from '../../launch-refusal'
import type { ProjectGateResult } from '../../../shared/providers'

/** Who is launching, for the preflight report.
 *
 *  `launchId` is what the Accounts panel shows beside a finding, so it is the
 *  PTY session id where there is one and a stable name for the four background
 *  paths that have no session (`headless`, `insights`, ...). `cwd` is the
 *  directory the launch runs in; `projectGate` is what `gateManagedLaunch`
 *  decided about that directory's own settings files, awaited by the caller
 *  BEFORE this synchronous function runs -- a refusal is enforced here, so
 *  every launch path refuses the same way, and a caller that has a directory
 *  but no verdict is a caller that skipped the gate.
 *
 *  Optional in the TYPE and mandatory in PRACTICE: every call site in `src/` is
 *  required to pass one by the source guard in tests/wp1/managed-launch.test.ts,
 *  which is what stops a sixth launch path being added without a report. It
 *  stays optional so a caller composing an environment for something that is
 *  not a launch does not have to invent one. */
export interface ManagedLaunchContext extends AccountStartContext {
  launchId: string
  cwd?: string | null
  /** The project gate's verdict for `cwd`. Required whenever `cwd` is given:
   *  `withProfileHome` refuses a launch that names a directory and no verdict,
   *  because that is a launch that skipped the gate, and the source guard
   *  checks every call site states it. `null` says "this launch has no
   *  directory to gate" and is only honest when `cwd` is absent. */
  projectGate?: ProjectGateResult | null
  /** True for a launch THIS APP started by itself rather than one the user
   *  asked for -- the `claude auth status` probe behind the Accounts panel. It
   *  is a real managed launch and gets the full hardening; it is flagged so the
   *  panel cannot mistake it for the newest thing the user ran. */
  probe?: boolean
  /** A PINNED legacy CLI this launch runs instead of the installed one, and
   *  whether it is installed yet (a cloud agent installs its pin after this
   *  record). The preflight checks the CLI floor against it: a session pinned
   *  to 2.0.x must not be reported as the installed CLI's 2.1.280 "at or above
   *  the verified version". Absent = the launch runs the installed CLI. */
  pinnedCli?: { version: string; installed: boolean }
}

/**
 * The per-realm SECURE-STORAGE root, or null where the realm is not redirected.
 *
 * Claude Code's own OAuth store has a second backend that neither
 * ANTHROPIC_CONFIG_DIR nor USERPROFILE outranks: a Windows Credential Manager
 * entry whose service name is built as
 * `Claude Code-credentials` + (a directory hash, ONLY when
 * CLAUDE_SECURESTORAGE_CONFIG_DIR or CLAUDE_CONFIG_DIR is set). With neither
 * set the suffix is empty, so the target is a per-OS-USER CONSTANT -- identical
 * for every managed profile -- and the credman backend is selected by a
 * server-side feature flag (`tengu_windows_credman`), not by anything this app
 * or the user controls. The flag is off in this build, which makes the collapse
 * LATENT rather than absent: the trigger belongs to someone else (adversarial
 * round 5, MAJOR).
 *
 * Setting this keys both backends on the profile home -- the credman service
 * name by its hash, and the plaintext fallback by the same directory -- so the
 * store is isolated whichever backend the flag selects. Nothing outside Claude
 * Code reads this variable, so D3 fidelity is untouched.
 */
export function profileSecureStorageRoot(home: string): string | null {
  if (process.platform === 'darwin') return null
  return path.join(home, '.claude')
}

/**
 * The git and npm config files a managed launch pins to the REAL home, so a
 * profile home cannot hide the user's own settings.
 *
 * Git ignores the XDG file (`$XDG_CONFIG_HOME/git/config`, or
 * `~/.config/git/config`) whenever GIT_CONFIG_GLOBAL is set, so a pin to
 * `~/.gitconfig` hid a config kept only in the XDG place. The pin is made
 * only when `~/.gitconfig` is there and no XDG git config is: with neither
 * file, or only the XDG one, or both, the variable is left alone and git reads
 * what a normal terminal reads (through the profile home's mirror of the real
 * home, or the real home itself). The npm pin follows the same existence rule
 * for `~/.npmrc`, which is the one place npm looks.
 *
 * One layout needs more. `mirrorRealHome` skips a symlink at the root of the
 * real home, so when `~/.gitconfig` is a symlink AND an XDG git config exists,
 * the profile home has no `.gitconfig` and git would read only the XDG file.
 * Git's per-process config variables (`GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_n`,
 * `GIT_CONFIG_VALUE_n`) add an include of the real `~/.gitconfig` on top, and
 * leave the XDG lookup alone, so both files are read. An existing count in
 * `source` is continued, not replaced. A regular `~/.gitconfig` needs none of
 * this: the mirror hard-links it, and an include would read it twice.
 *
 * A pure function over `existsFile` and `isLink`, so it tests with a temp
 * home. `source` is the environment the child will have (XDG_CONFIG_HOME and
 * GIT_CONFIG_COUNT are read from it).
 */
export function sharedConfigPins(
  realHome: string,
  source: Readonly<Record<string, string | undefined>> = process.env,
  existsFile: (p: string) => boolean = (p) => fs.existsSync(p),
  isLink: (p: string) => boolean = (p) => fs.lstatSync(p).isSymbolicLink(),
): Record<string, string> {
  const exists = (p: string): boolean => { try { return existsFile(p) } catch { return false } }
  const linked = (p: string): boolean => { try { return isLink(p) } catch { return false } }
  const pins: Record<string, string> = {}
  const gitrc = path.join(realHome, '.gitconfig')
  const xdgBase = source.XDG_CONFIG_HOME
  const xdgFiles = [path.join(realHome, '.config', 'git', 'config')]
  if (xdgBase) xdgFiles.unshift(path.join(xdgBase, 'git', 'config'))
  if (exists(gitrc)) {
    if (!xdgFiles.some((p) => exists(p))) pins.GIT_CONFIG_GLOBAL = gitrc
    else if (linked(gitrc)) {
      const raw = source.GIT_CONFIG_COUNT
      const count = raw === undefined || raw === '' ? 0 : /^\d+$/.test(raw) ? Number(raw) : -1
      // An unreadable count is left alone: appending to it could hide the user's own entries.
      if (count >= 0) {
        pins.GIT_CONFIG_COUNT = String(count + 1)
        pins[`GIT_CONFIG_KEY_${count}`] = 'include.path'
        pins[`GIT_CONFIG_VALUE_${count}`] = gitrc
      }
    }
  }
  const npmrc = path.join(realHome, '.npmrc')
  if (exists(npmrc)) pins.npm_config_userconfig = npmrc
  return pins
}

/** What a profile-home launch composes BEFORE its realm patch, for a session
 *  (withProfileHome) and a reviewer (profileRealmLaunch) alike. */
function profileHomeLaunchBase(env: Record<string, string>, home: string): Record<string, string> {
  const realHome = os.homedir()
  const next: Record<string, string> = {
    ...env,
    // Belt-and-suspenders: keep git/npm reading the real shared config even if a
    // hard-linked dotfile ever desyncs (the mirror also links these through).
    // Only where it does not hide a config the user keeps elsewhere.
    ...sharedConfigPins(realHome, env),
  }
  // Claude's native install lives at `$HOME/.local/bin`. With the home redirected,
  // CC computes that as `<home>/.local/bin` (a junction to the real ~/.local) but
  // PATH still carries the *real* home's `.local/bin`, so `/doctor` falsely warns
  // "Native installation ... is not in your PATH". Add the redirected bin dir
  // (deduped, under the env's existing path key) so the self-check passes. The
  // real entry stays first, so which `claude` actually resolves is unchanged.
  const localBin = path.join(home, '.local', 'bin')
  const pathKey = Object.keys(next).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  const curPath = next[pathKey] ?? ''
  const already = curPath.split(path.delimiter).some((p) => p.toLowerCase() === localBin.toLowerCase())
  if (!already) next[pathKey] = curPath ? `${curPath}${path.delimiter}${localBin}` : localBin
  return next
}

/** A profile home's realm selector, applied last through the Claude package's
 *  own policy (see withProfileHome for why each variable is here). */
function profileRealmSet(home: string): Record<string, string> {
  const realmSet: Record<string, string> =
    process.platform === 'linux' ? { USERPROFILE: home, HOME: home } : { USERPROFILE: home }
  const realmConfigRoot = profileRealmConfigRoot(home)
  if (realmConfigRoot) realmSet.ANTHROPIC_CONFIG_DIR = realmConfigRoot
  const secureStorageRoot = profileSecureStorageRoot(home)
  if (secureStorageRoot) realmSet.CLAUDE_SECURESTORAGE_CONFIG_DIR = secureStorageRoot
  return realmSet
}

/** A reviewer launch in a Claude account's home (WP2 commit 5b). */
export interface ProfileRealmLaunch {
  /** The profile home; on macOS the real home (the normal sign-in). */
  home: string
  /** The environment before the realm patch: this process's, with git and
   *  npm reading the real home's config and the home's `.local/bin` on PATH. */
  baseEnv: Record<string, string>
  /** The realm selector. The accounts service applies it through the Claude
   *  package's policy, which removes the ambient authority variables first. */
  realmEnv: { set: Record<string, string> }
  /** Where Claude writes this home's transcripts. */
  sessionsDir: string
}

/** The profile-home composition of withProfileHome, for a reviewer launch the
 *  accounts service prepares and hardens (WP2 commit 5b). With withProfileHome,
 *  all that composes a profile home's USERPROFILE/HOME (the managed-launch
 *  source guard allows this file alone). The accounts service reaches it through
 *  the package's injected ports.
 *
 *  It refreshes the home's links first (setupProfileLinks), as every launch
 *  under a profile home does. Session-only work is NOT done: no CCC_*
 *  variables, no primary-credential sync, no project-settings gate (the
 *  reviewer runs `--restricted`, which reads no user, project or local
 *  settings file).
 *
 *  macOS: Claude has one account there, the normal sign-in (multi-account is
 *  off, D2: the login keychain is found through $HOME and is shared), which
 *  is the primary profile first-run capture made of it. The review runs on
 *  that sign-in with no redirect -- nothing is patched -- and only for the
 *  primary: any other profile would be named while the primary's sign-in
 *  was used.
 *
 *  `source` is the environment to start from (this process's by default). */
export function profileRealmLaunch(
  profileId: string,
  source: Readonly<Record<string, string | undefined>> = process.env,
): ProfileRealmLaunch | { refused: string } {
  if (!isValidProfileId(profileId)) throw new Error('invalid profile id')
  const env: Record<string, string> = {}
  for (const k of Object.keys(source)) { const v = source[k]; if (typeof v === 'string') env[k] = v }
  if (process.platform === 'darwin') {
    // A launch must fail with a reason either way, so "could not tell" is a
    // refusal here (it matters only to offering and clearing).
    let refused: string | null
    try {
      refused = profileReviewRefusal(profileId, 'darwin')
    } catch {
      refused = 'This app could not tell which Claude account is your normal sign-in on this Mac.'
    }
    if (refused) return { refused }
    const realHome = os.homedir()
    return { home: realHome, baseEnv: env, realmEnv: { set: {} }, sessionsDir: path.join(realHome, '.claude', 'projects') }
  }
  setupProfileLinks(profileId)
  const home = getProfileConfigDir(profileId)
  // Windows: the account's sign-in folders are checked owner-only before
  // anything runs in them (see credentialFoldersVerdict).
  const folders = credentialFoldersVerdict(credentialFoldersOfHome(home))
  if (!folders.ok) return { refused: folders.message }
  const baseEnv = profileHomeLaunchBase(env, home)
  // Diagnostic, as withProfileHome records it: the ambient variables the
  // accounts service's hardening will remove, for the launch's preflight.
  try {
    const ambient = new Set(ambientAuthVariablesForProvider('claude').map((k) => k.toLowerCase()))
    recordAmbientStrip(home, Object.keys(baseEnv).filter((k) => ambient.has(k.toLowerCase())))
  } catch { /* never let a diagnostic refuse a launch */ }
  return { home, baseEnv, realmEnv: { set: profileRealmSet(home) }, sessionsDir: path.join(home, '.claude', 'projects') }
}

/**
 * Per-process account isolation: run Claude under a per-account fake HOME so the
 * account identity (~/.claude.json, which follows USERPROFILE on Windows / HOME
 * on Unix) is private. CLAUDE_CONFIG_DIR alone does NOT isolate identity. Git/npm
 * are pointed back at the real home so shared dev tooling is unaffected.
 *
 * THIS IS THE MANAGED-LAUNCH CHOKE POINT for local Claude. Every path that runs
 * the CLI against an app-managed account comes through here -- the interactive
 * PTY, shell-only sessions pinned to an account, the headless runner, the
 * insights runner, the cloud-agent env, and `claude auth status`. So this is
 * where the realm is applied and the launch is gated, in one place, rather
 * than restated at six call sites where the seventh would be the one that
 * forgot:
 *
 *   - ambient authority variables the developer's environment might carry are
 *     REMOVED (the package's `ambientAuthVariables`);
 *   - the realm is set: USERPROFILE (and HOME on Linux) to the profile home,
 *     plus the two realm roots the CLI reads outside the home;
 *   - the project gate's verdict is enforced: a working directory whose own
 *     settings files carry an override REFUSES the launch here, after the
 *     report that says so has been recorded (owner decision, 2026-09-22).
 *
 * There is no host-side control any more. The flag slice 2 first applied made
 * the CLI read no stored login at all (evidence Part 7), and the Claude Desktop
 * entrypoint that was probed instead was rejected (Part 8). This app sets
 * nothing the CLI reads as "managed by a host", owns no token and refreshes
 * none.
 *
 * `home == null` is the UNMANAGED case -- the Default account, or a plain shell
 * that is not pinned to a profile -- and returns the environment untouched. The
 * user's own machine, their own settings, their own credentials: the gate is
 * for realms this app manages, and refusing a shell the app does not own would
 * be refusing the user their own machine.
 *
 * The PREFLIGHT is recorded here too, for the same reason the hardening is.
 * It used to be a separate call in `pty-manager`, which is one of FIVE paths
 * through this function -- so a stale CLI or a refused settings copy on a
 * profile only ever used headlessly, for insights or for cloud agents produced
 * no report at all, and the Accounts panel said nothing was wrong because it
 * had never been told (adversarial review, MAJOR 9). Recording it from the
 * choke point makes "every managed launch is reported" the same kind of fact as
 * "every managed launch is hardened".
 */
export function withProfileHome(
  env: Record<string, string>,
  home: string | null,
  context?: ManagedLaunchContext,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  if (!home) return env
  // macOS: only the primary account can run a session there. HOME stays the
  // real home (the login keychain is found through it), so any other
  // profile's session would run as the Mac's own sign-in under that
  // account's name. Refused before anything else is composed. The profile is
  // the one this home belongs to; a home outside the profiles root has no
  // account to judge.
  // Only macOS has a rule to apply, so only there is the id derived at all: on
  // any other platform nothing here can refuse, and a failing derivation must
  // never reach a launch that is already hardened (it is a diagnostic helper
  // everywhere but here). On macOS an id that cannot be derived is "cannot
  // tell", which is a refusal (the same stance as an unreadable profile list).
  if (platform === 'darwin') {
    let launchProfileId: string | null
    try {
      launchProfileId = profileIdFromHome(home)
    } catch {
      throw new Error(`${MANAGED_LAUNCH_REFUSAL}: ${MAC_PRIMARY_UNKNOWN_REFUSAL}`)
    }
    if (launchProfileId) {
      const macRefusal = profileLaunchRefusal(launchProfileId, platform)
      if (macRefusal) throw new Error(`${MANAGED_LAUNCH_REFUSAL}: ${macRefusal}`)
    }
  }
  // Windows: the account's sign-in folders are checked owner-only before
  // anything runs in them -- the CLI writes its sign-in into the home and its
  // config folder (see credentialFoldersVerdict). Refused, as an isolation
  // fault, otherwise.
  const folders = credentialFoldersVerdict(credentialFoldersOfHome(home))
  if (!folders.ok) throw new Error(`${MANAGED_LAUNCH_REFUSAL}: ${folders.message}`)
  const next = profileHomeLaunchBase({ ...env, USERPROFILE: home }, home)
  // macOS locates the login keychain via $HOME (~/Library/Keychains/login.keychain-db).
  // Pointing HOME at the fake profile home — which mirrors only dot-entries, never
  // ~/Library (see mirrorRealHome) — leaves the spawned `claude` with no keychain to
  // resolve, surfacing the macOS "A keychain cannot be found to store ..." dialog (#117).
  // Multi-account is disabled on macOS anyway (see the Accounts page), so HOME-based identity
  // isolation buys nothing there; leaving HOME at the real home restores keychain access
  // and resolves the single global account correctly. Linux keychains (Secret Service /
  // D-Bus) are not HOME-path-based, so keep the redirect there for multi-account isolation.
  if (process.platform === 'linux') next.HOME = home

  // One call does the ambient removal, the realm patch and the host control,
  // in that order, from the REGISTERED package's own policy. It is deliberately
  // not three calls: a launch path that can apply them separately is a launch
  // path that can apply two of the three.
  //
  // The patch re-states USERPROFILE/HOME that `next` already carries. That is
  // not redundant -- those are the only two variables the Claude package is
  // allowed to own, so routing them through the patch is what makes the realm
  // selector subject to the same validation as everything else. PATH,
  // GIT_CONFIG_GLOBAL and npm_config_userconfig stay composed above, because a
  // realm patch may not own a variable that decides what the child EXECUTES.
  // Any failure to HARDEN is itself a refusal, and must be marked as one.
  //
  // With the provider registry uncomposed, `realmEnvForProvider` throws
  // `ProviderPackage "claude" not registered` -- which fails closed correctly,
  // but carries none of the marker a caller keys on, so `claude-cli-auth`'s
  // catch would log nothing and fall back to the credential file in silence.
  // That is the same MAJOR 7 defect one layer up, and it is why this wrap
  // exists rather than only the assertion below.
  // The realm selector, and with it the Anthropic profile store -- because the
  // SDK resolves that store BEFORE consulting the home directory, so the
  // selector alone did not move it (profileRealmConfigRoot). Both go through
  // the patch for the same reason: they are the variables the Claude package is
  // allowed to own, so routing them here subjects them to the same validation
  // as everything else.
  //
  // APPDATA and XDG_CONFIG_HOME are deliberately NOT set. They outrank the home
  // selector too, but they are also where `gh`, npm and git keep the
  // developer's own configuration, which D3 says a managed session inherits.
  // ANTHROPIC_CONFIG_DIR outranks THEM, so isolating the store costs nothing
  // here.
  const realmSet = profileRealmSet(home)
  let hardened: Record<string, string>
  try {
    hardened = realmEnvForProvider('claude', next, { set: realmSet })
  } catch (e) {
    throw new Error(`${MANAGED_LAUNCH_REFUSAL}: the launch environment could not be hardened (${(e as Error)?.message ?? String(e)})`)
  }

  // A launch that names a working directory but carries no gate verdict skipped
  // the gate. That is refused rather than tolerated: the gate is the one thing
  // that stands between a repository's settings file and the account this
  // session runs as, and "the caller forgot" must not look like "clean".
  if (context?.cwd && context.projectGate === undefined) {
    throw new Error(`${MANAGED_LAUNCH_REFUSAL}: launch ${context.launchId} names a working directory but did not run the project-settings gate`)
  }
  // Record what the AMBIENT pass removed, so the preflight can report it.
  //
  // The difference between the two key sets is not the answer on its own:
  // applyRealmEnvPatch also drops keys an environment object cannot carry (an
  // '=' , NUL, CR or LF in the name) and keys whose value is not a string.
  // Reporting those under "authority variables were removed" would be a label
  // the data does not support, so the difference is intersected with the
  // provider's OWN declared list -- read from the registry, never restated
  // here, because a second copy of that list is a list that drifts.
  // EVERYTHING DIAGNOSTIC FROM HERE DOWN IS INSIDE ONE GUARD, and the guard
  // starts HERE rather than three lines further on. The ambient-strip record is
  // diagnostic too, and it calls the registry -- the same registry read that is
  // wrapped a few lines above precisely because an uncomposed one throws. An
  // earlier version of this comment claimed "the whole block is guarded" while
  // the block began below these two lines (adversarial review, MINOR).
  //
  // Layer 4 is recorded from the choke point rather than from one of the five
  // callers. Diagnostics only: nothing in this block can refuse a launch. A
  // home outside the profiles root has no account to attribute a report to --
  // that is a fault worth saying out loud rather than a report worth inventing.
  try {
    const kept = new Set(Object.keys(hardened).map((k) => k.toLowerCase()))
    const ambient = new Set(ambientAuthVariablesForProvider('claude').map((k) => k.toLowerCase()))
    recordAmbientStrip(home, Object.keys(next).filter((k) => !kept.has(k.toLowerCase()) && ambient.has(k.toLowerCase())))

    if (context) {
      const profileId = profileIdFromHome(home)
      if (profileId) {
        recordManagedLaunchPreflight(
          context.launchId, profileId, home, hardened,
          context.projectGate ?? null,
          context.probe ? 'probe' : 'launch',
          context.pinnedCli ? { pinnedCli: context.pinnedCli } : {},
        )
      } else {
        logWarn(`[managed-launch] ${context.launchId}: no profile id resolves from this launch home, so no preflight was recorded`)
      }
    }
  } catch { /* never let a diagnostic refuse a launch */ }

  // THE REFUSAL, after the record that explains it and before any caller sees
  // an environment. The gate found a credential helper, an account pin, a
  // provider switch or an endpoint redirect in the working directory's own
  // settings files. Those files are not this app's to change, and there is no
  // control that makes a managed session safe to start under them, so the
  // session does not start. File and key are named; a value never is (the gate
  // produces names only, and the terminal line that shows this strips control
  // and spoofing characters -- see emitDeferredSpawnFailure).
  if (context?.projectGate?.status === 'refused') {
    throw new Error(
      `${MANAGED_LAUNCH_REFUSAL}: the project's own settings could redirect this account -- ${context.projectGate.keys.join(', ')}. ` +
      'Remove those keys from .claude/settings.json or settings.local.json in that directory (the app never edits them), then start the session again.',
    )
  }
  return hardened
}
