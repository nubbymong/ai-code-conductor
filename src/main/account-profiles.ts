// src/main/account-profiles.ts
// Per-session multi-account: each account has its own profile home. A managed
// launch removes any CLAUDE_CONFIG_DIR it inherited and makes the profile home
// Claude Code's home (USERPROFILE on Windows, HOME on Linux; not on macOS,
// where HOME stays the real home), so on Windows and Linux Claude Code's config
// folder is <profile home>/.claude (profileClaudeConfigDir). Identity
// files are private per profile; projects/memory/etc are junctioned back to the
// shared ~/.claude. SAFETY: this module only ever copies into / links from the shared
// root; it never moves or recursive-deletes through a junction. All path roots
// are injectable so tests never touch the live ~/.claude. Profile metadata is
// persisted as an atomic profiles.json under the profiles root (NOT via
// config-manager) so _setRootsForTest is a total seam.
import { execFile, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getResourcesDirectory } from './ipc/setup-handlers'
import { isValidProfileId, profileIdFromHome, PROFILES_ROOT_DIRNAME } from './profile-id'
import { atomicWriteFileSync } from './atomic-write'
import { secureSignInFoldersWindows, OWNER_ONLY_INSIDE_REASONS, OWNER_ONLY_INSIDE_FAILED_REASONS, SDDL_WELL_KNOWN, sddlMayNameUserLA, sidFromWhoami } from './owner-only-folders'
import type { OwnerOnlyFolderResult } from './owner-only-folders'
import { logInfo, logWarn } from './debug-logger'
import { noteMainThreadOp } from './main-thread-ops'
import { startWorkOffThreadOnly } from './start-off-thread'
import { recordAmbientStrip, clearSettingsSanitise } from './managed-launch-state'
import { recordManagedLaunchPreflight } from './managed-launch-diagnostics'
import { samePath, isSelfReferentialLink, resolvesInsideDir, isLink } from './path-checks'
import { bringAccountSettings } from './account-settings'
import { createOffThreadSaver, type SaveRequest } from './offthread-save'
import { defaultFileThreads, driveDidNotAnswer, type FileAnswer, type FileThreads } from './file-thread'
import { startProgramOnFileThread } from './run-on-file-thread'
// Via the neutral barrel, never a package entry point: the dependency boundary
// (tests/wp1/dependency-boundaries.test.ts, R3/R4) keeps provider knowledge
// behind the registry so a launch path cannot opt out of a provider's policy.
import { realmEnvForProvider, ambientAuthVariablesForProvider, settingsPartFor, homeLeftoverNames } from './providers'
import { canonicaliseEmail } from '../shared/account-chip-color'
import { lowerAsciiLetters } from '../shared/profile-id'
import type { AccountProfile } from '../shared/account-types'
import { isAccountActive, defaultAccountName, isCalendarDay, localDay, throwawayDayLifted, withActive, withPassedDayApplied, ACCOUNT_NAME_MAX } from '../shared/account-types'
import { MANAGED_LAUNCH_REFUSAL, launchRefusalText, refusalSentenceOrMessage } from './launch-refusal'
import type { ProjectGateResult } from '../shared/providers'
import { logNamesChanged } from './log-facts'
import { errorKind } from './log-marks'

// Shared-directory names junctioned from a profile back to the shared root.
// Identity files (.credentials.json, .claude.json, statsig, telemetry, caches)
// are deliberately NOT here -- they stay private per profile. One list for
// this computer and for the machines an account signs in on (2.1.3-beta.20
// section 3.1.3): it lives in shared/account-folder.ts.
import { SHARED_DIR_NAMES } from '../shared/account-folder'
export { SHARED_DIR_NAMES }

// Profile ids are CCC-generated, lowercase-alphanumeric + hyphen. Validating is
// the primary defense against a malicious/buggy renderer-supplied id (e.g.
// "..\\..\\.claude") escaping the profiles root in teardown. The predicate lives
// in profile-id.ts (dependency-free, so claude-headless can recover a profile
// id from a HOME path without importing this module's electron graph, #48) and
// is re-exported here so every existing import keeps working.
export { isValidProfileId } from './profile-id'

let rootsOverride: { resourcesDir: string; sharedRoot: string } | null = null
/** Test seam: inject temp roots so we never touch ~/.claude. */
export function _setRootsForTest(roots: { resourcesDir: string; sharedRoot: string } | null): void { rootsOverride = roots }

function resourcesDir(): string { return rootsOverride?.resourcesDir ?? getResourcesDirectory() }
/** The shared real config root (default account). Overridable in tests ONLY. */
export function sharedRoot(): string { return rootsOverride?.sharedRoot ?? path.join(os.homedir(), '.claude') }

export function getProfilesRoot(): string { return path.join(resourcesDir(), PROFILES_ROOT_DIRNAME) }

// The single choke point: every profile home in the app is built here, so the
// guard lives here rather than at each of the ~20 call sites. Three resolvers
// (insights, headless/sentinel, cloud agents) previously accepted a
// caller-supplied id and gated only on existsSync, which `path.join` will
// happily walk out of the profiles root with `..` segments — and the resolved
// path is then passed to setupProfileLinks (mkdir + junction creation) and used
// as a spawned process's HOME. Guarding the join itself bans the pattern instead
// of normalising one instance of it.
//
// This throws rather than returning a sentinel because there is no in-band
// "invalid" value for a path. It is unreachable from the app's own paths: every
// caller either passes an id from listProfiles()/createProfile() (always
// `profile-<base36>-<hex>`) or validates first. A future unguarded caller gets a
// loud failure instead of a silent traversal.
//
// Despite its name, this returns the profile HOME, not Claude Code's config
// folder: the files Claude Code reads (keybindings.json, settings.json) are in
// the folder profileClaudeConfigDir(id) names.
export function getProfileConfigDir(id: string): string {
  if (!isValidProfileId(id)) throw new Error('invalid profile id')
  return path.join(getProfilesRoot(), id)
}

// ── Credential file permissions (POSIX hardening) ──────────────────────────
// `.credentials.json` holds live OAuth access/refresh tokens. Claude Code's own
// copy is 0o600; CCC re-writes/copies it into each per-account home, and back to
// global. With the default umask (0o022) on macOS/
// Linux those copies would land 0o644 (world-readable), letting any other local
// user read the tokens. We chmod them to 0o600 (and credential dirs to 0o700).
// On Windows fs mode bits are ignored, so these are cheap no-ops there.
const IS_POSIX = process.platform !== 'win32'
const CRED_FILE_MODE = 0o600
const CRED_DIR_MODE = 0o700

/**
 * Credential-writer alias for the shared atomic write (#233). The exclusive
 * create and the unguessable staging name that GHSA-pwfw-2ggq-569x turned on now
 * live in `atomic-write.ts`, so every writer in the app gets them rather than
 * only the four credential paths -- and there is one implementation to keep
 * correct instead of two that can drift apart.
 *
 * Kept as a named export because the config/hooks credential writers and
 * `usage/account-usage.ts` import it, and because the name states the intent at
 * a credential call site.
 *
 * A write that fails forgets what was remembered about its folder's access
 * list (`forgetHardenedDir`), so the folder is read again before the next
 * write into it. Every writer that goes through here gets that; the error
 * goes on to the caller unchanged.
 */
export function atomicWriteSecure(file: string, data: string | Uint8Array, mode?: number, stillWanted?: () => boolean): boolean {
  try {
    return atomicWriteFileSync(file, data, { ...(mode != null ? { mode } : {}), ...(stillWanted ? { stillWanted } : {}) })
  } catch (e) {
    forgetHardenedDir(path.dirname(file))
    throw e
  }
}

/** chmod a just-written/copied credential FILE to 0o600 on POSIX (no-op on Win). */
export function hardenCredentialFile(file: string): void {
  if (!IS_POSIX) return
  try { fs.chmodSync(file, CRED_FILE_MODE) } catch { /* best-effort */ }
}
// ── The Windows half of the same policy ─────────────────────────────────────
// `chmod` is a no-op on Windows, so `hardenCredentialDir` used to be
// `if (!IS_POSIX) return` -- meaning that on this app's PRIMARY platform every
// directory it "hardened" simply kept whatever its parent's ACL granted. The
// resources directory is user-chosen, and an inherited ACE there reaches every
// tree below it, including ones whose integrity the app depends on rather than
// merely their secrecy (`canvas-plugin/`, whose SKILL.md is handed to every
// local agent session via `--plugin-dir`).
//
// Windows has no mode bits, so the same "owner only" policy the POSIX branch
// has enforced for releases is expressed the only way Windows can express it:
// drop inherited ACEs and grant Full Control to exactly the current user and
// SYSTEM. Measured on Windows 11 (2026-08-15); each measurement is load-bearing:
//
//   * icacls resolves EVERY principal before it applies ANY of them. A name
//     that will not resolve fails the whole invocation (exit 1332) and leaves
//     the DACL untouched -- verified directly: the inherited ACEs were still
//     present afterwards. That is why `/inheritance:r` ships in the SAME
//     invocation as its grants. The strip can never land without them, so there
//     is no window where the app locks itself out of its own data, and no need
//     for a two-step grant-then-strip.
//   * `/inheritance:r` removes INHERITED ACEs ONLY. Explicit ones survive it,
//     and `/grant:r` only replaces the principals it names -- so on a directory
//     whose broad grant is EXPLICIT rather than inherited, the strip-and-grant
//     that shipped left the broad grant exactly where it was. Measured: a dir
//     seeded with an explicit `Authenticated Users:(OI)(CI)F` still had it
//     afterwards, alongside the two ACEs we had just added. That is the whole
//     ACE this change exists to remove, so the DACL is now REPLACED, not added
//     to: every principal currently on it is `/remove`d in the same invocation,
//     ahead of the grants -- except the two being granted, known by the SIDs
//     a read names them by (aclEntriesFromSddl): `/grant:r` replaces their
//     entries that carry the grant's own flags, so those are not removed; a
//     deny entry of theirs is (`/remove:d`), and so are their allow entries
//     when one of them carries other flags, which `/grant:r` leaves in place
//     (`/remove:g`, only in a write that grants them, ahead of the grants;
//     2.1.1-beta.3; see `hardenDirAclWindows`).
//   * `/grant:r` replaces only the principal's entries with the same
//     inheritance flags as the grant. Measured on a Windows 11 VM
//     (2026-10-11): a folder made under a parent that hands nothing down
//     takes the creator's default list, whose `NT AUTHORITY\SYSTEM:(F)`
//     applies to the folder alone, and that entry stayed through
//     `/grant:r *S-1-5-18:(OI)(CI)F`, beside the `(OI)(CI)(F)` entry the grant
//     wrote. Such an entry grants nothing the grant does not, but a folder
//     carrying it never reads back as the two entries the skip below
//     recognises.
//   * Option order inside one invocation is honoured, and it is load-bearing:
//     remove-then-grant leaves exactly the two intended ACEs, while the same
//     options as grant-then-remove leave an EMPTY DACL. Both measured.
//   * A `/remove` naming a principal that is not on the DACL succeeds (it has
//     to: `/inheritance:r` runs first and may already have taken the inherited
//     ACEs the remove list was read from). `/remove` without `:g`/`:d` takes
//     deny ACEs too -- a planted deny would otherwise survive as a denial of
//     service. Both measured.
//   * A DACL can name a principal that icacls cannot resolve BACK, and that
//     fails the whole invocation (1332) rather than the one option:
//     `NT AUTHORITY\LogonSessionId_0_<n>` is in the creator token's default
//     DACL under some logon types and is un-nameable -- measured here, not
//     theorised. That is what the fallback below is for, and why it is a
//     fallback to the strip-and-grant rather than a retry removing principals
//     one at a time: a per-principal retry would leave the un-nameable one
//     behind ANYWAY, so the directory could never reach the shape the skip
//     recognises, and every later call would pay the whole sequence again. One
//     failed batch and a strip-and-grant is the cheaper end of the same
//     outcome. The grants that matter here all resolve -- `Everyone`,
//     `Authenticated Users` and `Users` are well-known SIDs -- so what survives
//     is the case that was never the exposure.
//   * 12-25ms per icacls call, read or write, across the two Windows 11 boxes
//     this has been measured on (10 reads: 126ms on one, 247ms on the other;
//     258ms for a strip-and-grant, 512ms for the read+replace pair). The "~7ms"
//     this comment once claimed was wrong by 2-3x and mattered, because these
//     calls sit on synchronous paths: a session spawn (~4 calls) and
//     `ensureConfigDir`, which runs on every config write and so on every
//     debounced UI save.
//   * A correctly hardened directory does NOT necessarily read back as two
//     entries, and assuming it does is what broke the saving above. Measured
//     2026-08-16, while reads still gave icacls' printed names: this box's
//     creator-token default DACL carries
//     `NT AUTHORITY\LogonSessionId_0_411756:(RX)`, and no `/remove` of that
//     printed name could take it off (exit 1332 every time), so a fully
//     hardened directory read back as THREE. A read now names that entry by
//     its SID, which icacls takes back (measured with
//     `/findsid` on a VM, 2026-12-01), so the single replace may remove it and
//     the folder settle at two; the un-removable memo still covers any SID
//     icacls refuses with 1332. At the other end, a process running as SYSTEM
//     settles on ONE: granting `S-1-5-18` twice in a single `/grant:r` yields
//     one ACE (measured). Recognition is therefore "the learned principals,
//     discounting the ones proven un-removable" -- never a count.
//
// Which is why the DACL is READ first and the write is skipped when it already
// says exactly what we would write. The steady state -- every call after the
// first on a given directory -- is then ONE call, the same cost as the single
// write that shipped, and the pair is paid only when something genuinely needs
// repairing.
//
// That is only true while the gate that LEARNS the pair and the gate that
// RECOGNISES it agree, and they did not: learning demanded exactly two entries
// while recognition already tolerated the un-removable ones. On the box above
// nothing was ever learned, so the skip never fired and every config write paid
// read + write + a read-back that could not succeed -- three calls, for the life
// of the process, on exactly the machine shape (no inheritable ACEs, the
// documented network-share resources configuration) this exists for. The two
// are now the same gate, and the read-back is not paid for at all when the
// caller can already see that it cannot match.
//
// The skip cannot mask an attacker's grant that a write would have
// removed: to hold a DACL in that shape they need WRITE_DAC, i.e. they own the
// directory, and an owner can re-grant themselves the instant any write of ours
// returns. Hardening is not a defence against the owner of the directory.
//
// The read itself is remembered, narrowly. The read-first skip still started
// icacls on every call, and under scanner load one start can take seconds: on
// `ensureConfigDir` that froze the window 1-5s at a time. So a folder a read
// PROVED owner-only is not read again for ten minutes (see
// `rememberedDirs`). A plain path-keyed memo would be wrong:
// `ensureCanvasPlugin` deletes and recreates its tree, so a recreated
// directory is back on its parent's ACL while the memo still calls it done.
// This one is tied to the folder's file identity, so a recreated directory is
// another folder, reads as unhardened and is repaired; only a read enters it
// (the owner-only list, or the pair with an entry that stays), never a write; it
// expires, so a list changed from outside is found again within those
// minutes; and a failed write into the folder drops it at once.
//   * Children need no pass of their own. Windows resolves inheritance live, so
//     existing and future subdirectories/files reflect the new DACL at once.
//
// Every read names its principals by SID. The read used
// to be icacls' printed list, and icacls prints in the console's OEM code
// page, which cannot hold most names. Measured on a Windows 11 VM (OEM code
// page 437, 2026-12-01), for a folder named with an e-acute, an L-stroke, a
// z-acute and two Japanese characters: the e-acute came out as byte 0x82,
// which a UTF-8 read turns into U+FFFD; the L-stroke and the z-acute came out
// as a plain L and z; the Japanese characters as `??`. Changing the console's
// code page first changed nothing. No decoder can bring those back, so an
// account or folder named with such a character never matched: not the
// user's own entry, not the path icacls echoes ahead of the first entry. So a
// read is `icacls <folder> /save <file>`, which writes the list as SDDL in
// UTF-16 (measured: the folder's name exactly, then `D:` and its entries),
// read back and deleted; the user's own entries are found by the SID
// whoami.exe gives (userSidStep; or by LA, which SDDL writes for the
// computer's built-in Administrator: userAclPrincipals), SYSTEM's by its
// fixed SID, and every principal is handed back to icacls with the `*` that
// makes it read a SID (measured: `*SY`, `*BA` and `*LA` are read as SYSTEM,
// the Administrators group and the built-in Administrator; a SID no account
// answers to is refused with 1332, as an unknown name was).
const IS_WINDOWS = process.platform === 'win32'
/** Absolute by intent. A step whose whole job is to REMOVE access must not be
 *  resolvable through PATH, where anything earlier on it would run instead. */
const ICACLS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe')
/** whoami.exe, absolute for the same reason: it says which entries are the
 *  user's own (userSidStep). */
const WHOAMI = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe')
/** SYSTEM by SID: the account NAME is localized, the SID never is. */
const SYSTEM_SID = '*S-1-5-18'
/** SYSTEM as a read names it (aclEntriesFromSddl). */
const SYSTEM_SID_READ = SYSTEM_SID.slice(1)
/** Best-effort has to mean bounded -- the resources dir may be a network share.
 *  Every icacls run has this limit, on the main thread or off it; a session
 *  start's wait for its folders is bounded from it (spawn-folders-ahead.ts). */
export const ICACLS_TIMEOUT_MS = 5000
/**
 * Every icacls invocation this module makes, reads included.
 *
 * Test seam, and the only honest one there is for the cost claim above: a
 * settled directory and a re-written one have IDENTICAL DACLs, so no assertion
 * about the result can tell whether the second call skipped its writes. The
 * "steady state is one call" claim survived being false on a real machine
 * precisely because nothing could see it.
 */
let icaclsCallsMade = 0
export function _icaclsCallsForTest(): number { return icaclsCallsMade }
/** What the `[jank]` line calls a folder being made owner-only
 *  (main-thread-ops.ts): the program, never the folder. One operation per
 *  `hardenDirAclWindows` call that starts icacls, however many runs it
 *  takes, so a session start that hardens several folders does not push the
 *  other tracked operations out of the detector's short list. */
const ICACLS_OP_LABEL = 'icacls.exe on one folder'
/** Characters that would change what icacls PARSES rather than merely fail to
 *  resolve: `:` and `()` are grant syntax, `,`/`;` separate entries, `/` starts
 *  an option, `*` marks a literal SID, `\` splits domain from account, and
 *  quotes/control bytes have no business in an account name. `execFileSync`
 *  passes argv with no shell, so this is not about command injection -- it is
 *  about one argument being read as a DIFFERENT grant than the intended one. */
const ACL_PRINCIPAL_BAD_RE = /[:()\\/*",;]|[\u0000-\u001F\u007F]/
function isAclPrincipalPart(s: string): boolean {
  return s.length > 0 && s.length <= 256 && !ACL_PRINCIPAL_BAD_RE.test(s)
}

/** As above, for a principal read back OUT of a DACL, where `\` and spaces are
 *  ordinary (`NT AUTHORITY\SYSTEM`) and only the control bytes are not. Written
 *  by char code so this file contains no control characters of its own. */
function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 || c === 0x7f) return true
  }
  return false
}

function currentUserName(): string {
  try { return os.userInfo().username } catch { return '' /* no identity available */ }
}

/**
 * The current user's account name as icacls would be given it: `DOMAIN\user`,
 * then the bare name. EMPTY when the name cannot be established or will not
 * survive icacls' own parsing (a parenthesis in it, for one).
 *
 * No write is made by these: the grants name the user by SID
 * (readThenHardenDirAcl). An empty answer says that the account name is one
 * icacls cannot take, which proveFolderOffThread treats on its own.
 *
 * `user`/`domain` are parameters rather than reads baked into the body so this
 * guard is exercised on every leg of the CI matrix instead of only the Windows
 * one -- the same reason `isTransientRenameError` takes `platform`.
 */
export function windowsAclPrincipals(user: string = currentUserName(), domain: string = process.env.USERDOMAIN ?? ''): string[] {
  if (!isAclPrincipalPart(user)) return []
  return isAclPrincipalPart(domain) ? [`${domain}\\${user}`, user] : [user]
}

/** The DACL entries of `target`, one `principal:(flags)` per entry, every
 *  principal by SID (aclEntriesFromSddl), telling a read that FAILED (null: the
 *  run did not end on its own with success, as when the drive does not answer
 *  or the time limit comes, or the file that holds its answer could not be
 *  read) from one that succeeded and gave no usable list ([]: no access list,
 *  one that cannot be read, a file that is not one read's answer). A null is a
 *  fallback signal and not an "it is empty" claim -- see `hardenDirAclWindows`.
 *  This is the one read (2.1.3-beta.40: there was a second, that answered [] for
 *  both, which only a test used).
 *
 *  icacls writes the list to a save file (aclReadArgs), not to what it
 *  prints: what it prints is in the console's OEM code page, which cannot
 *  hold most names (see the notes above). The file is read once and deleted
 *  whatever happened (takeAclSaveFile). */
export function windowsAclEntries(target: string): string[] | null {
  icaclsCallsMade++
  const saveFile = aclSaveFile()
  let ran = false
  try {
    // Nothing it prints is needed: an unreadable directory is a normal
    // outcome here (it falls back), not something to print on every config write.
    execFileSync(ICACLS, aclReadArgs(target, saveFile), { windowsHide: true, timeout: ICACLS_TIMEOUT_MS, stdio: 'ignore' })
    ran = true
  } catch { /* no entries: takeAclSaveFile reads nothing */ }
  return takeAclSaveFile(saveFile, ran)
}

/** A save file larger than this is not one read's answer: an access list is
 *  at most 64 KiB, which SDDL writes in well under this. */
const ACL_SAVE_MAX_BYTES = 1024 * 1024

/** The entries in a read's save file, read once and deleted, for both ways a
 *  read is started (windowsAclEntries, windowsAclEntriesOffThread). Read only
 *  when that read `succeeded`; deleted whatever happened. A small file in
 *  this user's temp folder, read in one go. Three answers, which the callers
 *  treat differently (2.1.3-beta.40, FRZ40 pull request 2):
 *   - the entries, when the read succeeded and the file is a list;
 *   - none ([]), when it succeeded and the file gave no usable list: too big
 *     to be one, or not the shape of one. That is "the list is not usable",
 *     which the sequence reads as another list;
 *   - null, when the read did not succeed, or the file that should hold its
 *     answer could not be looked at or read. That is a failed read: a
 *     fallback signal, never a claim that the list is empty (it answered []
 *     for a file it could not read, which the sequence acted on as a list
 *     with no entries).
 *  Never throws. */
export function takeAclSaveFile(saveFile: string, succeeded: boolean): string[] | null {
  try {
    if (!succeeded) return null
    if (fs.statSync(saveFile).size > ACL_SAVE_MAX_BYTES) return []
    const saved = fs.readFileSync(saveFile)
    try { return aclEntriesInSave(saved) } catch { return [] }
  } catch {
    return null
  } finally {
    try { fs.rmSync(saveFile, { force: true }) } catch { /* in this user's temp folder: nothing to report */ }
  }
}

/** Where one read's save file goes: this user's temp folder, under a name no
 *  other read uses. */
function aclSaveFile(): string {
  return path.join(os.tmpdir(), `aicc-acl-${process.pid}-${randomBytes(8).toString('hex')}.txt`)
}

/** The icacls arguments of a read of `target`: its list saved to `saveFile`
 *  (UTF-16 text: the folder's name, then the list as SDDL), quietly. The same
 *  on the main thread and off it. */
function aclReadArgs(target: string, saveFile: string): string[] {
  return [target, '/save', saveFile, '/Q']
}

/** The entries in a read's save file (windowsAclEntries), however the read
 *  was started: its second and last line is the list. None when the file is
 *  not that shape. */
function aclEntriesInSave(saved: Buffer): string[] {
  let text = saved.toString('utf16le')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  return lines.length === 2 ? aclEntriesFromSddl(lines[1]) : []
}

/** icacls' own markers for SDDL's entry flags, in the order it prints them. */
const SDDL_ENTRY_FLAGS: ReadonlyArray<readonly [string, string]> = [['ID', '(I)'], ['OI', '(OI)'], ['CI', '(CI)'], ['IO', '(IO)'], ['NP', '(NP)']]
/** The SDDL entry flags icacls has a marker of its own for (SDDL_ENTRY_FLAGS). */
const SDDL_MARKED_FLAGS: ReadonlySet<string> = new Set(SDDL_ENTRY_FLAGS.map(([k]) => k))

/**
 * An SDDL access list (`D:`, its flags, its entries; anything from `S:` on
 * is not read) as the entries the rest of this module reads, each written
 * the way icacls prints one: `principal:` then `(DENY)` for a deny entry,
 * `(I)` for an inherited one, how it is passed down (`(OI)(CI)`, `(IO)`,
 * `(NP)`), then its rights, `(F)` for full control. The principal is the SID,
 * or, for an account SDDL writes as an abbreviation relative to this machine
 * or its domain (`LA`, `DU`, ...), that abbreviation, which icacls also
 * reads after a `*`. An entry of another kind (a conditional or object
 * entry) keeps its account and carries its kind in place of `(DENY)`, so it
 * is named back like any other and is never read as the owner-only shape.
 *
 * None at all, as for a read that failed, when the text is not that shape or
 * any entry cannot be read: an access list with no entries, or none at all
 * (`D:NO_ACCESS_CONTROL`), reads the same way, and the caller writes.
 *
 * Exported so the parsing runs on every leg of the CI matrix.
 */
export function aclEntriesFromSddl(sddl: string): string[] {
  const aces = sddlAccessListEntries(String(sddl))
  if (!aces) return []
  const entries: string[] = []
  for (const ace of aces) {
    const entry = aclEntryFromSddl(ace)
    if (entry === null) return []
    entries.push(entry)
  }
  return entries
}

/** The text inside each top-level `(...)` of an SDDL access list, in order;
 *  null when it is not one. A conditional entry's condition may hold
 *  parentheses and quoted text, so the scan counts both. */
function sddlAccessListEntries(sddl: string): string[] | null {
  const head = /^D:[A-Z]*/.exec(sddl)
  if (!head) return null
  const aces: string[] = []
  let i = head[0].length
  while (i < sddl.length && sddl[i] === '(') {
    let depth = 0
    let quoted = false
    let end = i
    for (; end < sddl.length; end++) {
      const c = sddl[end]
      if (quoted) {
        if (c === '"') quoted = false
      } else if (c === '"') {
        quoted = true
      } else if (c === '(') {
        depth++
      } else if (c === ')' && --depth === 0) {
        break
      }
    }
    if (end >= sddl.length) return null
    aces.push(sddl.slice(i + 1, end))
    i = end + 1
  }
  return i === sddl.length || sddl.startsWith('S:', i) ? aces : null
}

/** The rights SDDL writes as two letters each (generic, standard, file,
 *  directory-service, registry and label rights). Only these are read, so
 *  no rights text can spell one of icacls' markers, such as `(DENY)`. */
const SDDL_RIGHT_TOKENS = new Set([
  'GA', 'GR', 'GW', 'GX', 'RC', 'SD', 'WD', 'WO', 'RP', 'WP', 'CC', 'DC', 'LC', 'SW', 'LO', 'DT', 'CR',
  'FA', 'FR', 'FW', 'FX', 'KA', 'KR', 'KW', 'KX', 'NR', 'NW', 'NX',
])

/** One SDDL entry (`type;flags;rights;object;inherited object;account[;...]`)
 *  as aclEntriesFromSddl writes it; null when it cannot be read. */
function aclEntryFromSddl(ace: string): string | null {
  const [type, flagText, rights, objectType, inheritedType, account, ...rest] = ace.split(';')
  if (account === undefined || !/^(?:A|D|[A-Z]{2})$/.test(type) || !/^(?:[A-Z]{2})*$/.test(flagText)) return null
  const rightTokens: string[] = /^(?:[A-Z]{2})+$/.test(rights) ? rights.match(/[A-Z]{2}/g) ?? [] : []
  if (!/^0x[0-9A-Fa-f]{1,8}$/.test(rights) && (rightTokens.length === 0 || !rightTokens.every((t) => SDDL_RIGHT_TOKENS.has(t)))) return null
  let principal: string
  if (/^S-1-\d+(?:-\d+)+$/.test(account)) principal = account
  else if (/^[A-Z]{2}$/.test(account)) principal = SDDL_WELL_KNOWN[account] ?? account
  else return null
  const flags: string[] = flagText.match(/[A-Z]{2}/g) ?? []
  const passed = SDDL_ENTRY_FLAGS.filter(([k]) => flags.includes(k)).map(([, t]) => t).join('')
    + flags.filter((k) => !SDDL_MARKED_FLAGS.has(k)).map((k) => `(${k})`).join('')
  const plain = (type === 'A' || type === 'D') && objectType === '' && inheritedType === '' && rest.length === 0
  const kind = !plain ? `(${type})` : type === 'D' ? '(DENY)' : ''
  const full = rights === 'FA' || /^0x0*1f01ff$/i.test(rights)
  return `${principal}:${kind}${passed}(${full ? 'F' : rights})`
}

/** An ACE's principal is everything ahead of its first `:(`. */
function aclEntryPrincipal(entry: string): string {
  return entry.slice(0, entry.indexOf(':('))
}

/** How many principals one invocation will name back. A DACL longer than this
 *  is not a directory this app made; bound the argv rather than grow it, and
 *  bound it by REFUSING the batch rather than truncating it -- a truncated
 *  remove list would leave whichever principals fell off the end in place while
 *  the grants below made the result look deliberate. */
const ACL_MAX_REMOVALS = 32

/**
 * `/remove <principal>` arguments for every principal on `entries`, each as a
 * read names it: a SID, or SDDL's two-letter abbreviation for an account
 * (aclEntriesFromSddl), handed back with the `*` prefix
 * that makes icacls read it as a SID instead of a name. icacls takes both
 * back that way (measured: `*SY`, `*BA` and `*LA` are read as their accounts;
 * a SID or abbreviation no account answers to is refused with 1332).
 *
 * Exported (with `windowsAclPrincipals`) so the parsing runs on every leg of the
 * CI matrix, not only the Windows one.
 *
 * An entry that cannot be named back SAFELY is skipped rather than failing the
 * batch: removing the other principals is still an improvement, and the caller
 * treats a partial result as a partial result. The rejects are the ones that
 * would be READ AS SOMETHING ELSE rather than merely fail to resolve -- a
 * leading `/` is an icacls option, a leading `*` makes icacls read what
 * follows as a SID, and `"` and control bytes have no business in a
 * principal. A principal that is neither a SID nor an abbreviation (none a
 * read gives) is handed back as it is, as an account name.
 *
 * `granted` names the principals the same call grants (upper-cased, as a
 * read names them; aclPrincipalKey): those are not removed outright
 * (2.1.1-beta.3). `/grant:r` replaces their entries that
 * carry the grant's flags, so all a removal of those could add is a moment
 * with no entry of theirs. A deny entry of theirs is still taken off, alone
 * (`/remove:d`). With `takeLeftInPlace`, an allow entry of theirs that
 * `/grant:r` leaves in place (entryGrantLeaves) is taken too, with
 * `/remove:g`: the single replace asks for that, and writes it in the same
 * invocation as the grants, so the write that takes it grants them again.
 * The one-at-a-time fallback does not ask: it never names a granted
 * principal's allow entries.
 */
export function windowsAclRemovalArgs(
  entries: string[],
  ignorable?: ReadonlySet<string>,
  granted?: ReadonlySet<string>,
  takeLeftInPlace = false,
): string[] {
  if (entries.length > ACL_MAX_REMOVALS) return []
  const args: string[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const raw = aclEntryPrincipal(entry)
    if (raw.length === 0 || raw.length > 256) continue
    if (/^[/*]/.test(raw) || raw.includes(String.fromCharCode(34)) || hasControlChar(raw)) continue
    // `ignorable` is keyed on the principal as a read NAMES it (`raw`), not as
    // it is handed back (`principal`, which stars it) -- the two differ for
    // exactly the orphaned-SID case the memo exists to remember.
    const principal = /^(?:S-1-[\d-]+|[A-Z]{2})$/.test(raw) ? `*${raw}` : raw
    if (seen.has(principal) || ignorable?.has(raw)) continue
    seen.add(principal)
    const key = aclPrincipalKey(raw)
    if (granted?.has(key)) {
      const theirs = entries.filter((e) => aclPrincipalKey(aclEntryPrincipal(e)) === key)
      if (theirs.some((e) => e.includes('(DENY)'))) args.push('/remove:d', principal)
      if (takeLeftInPlace && theirs.some(entryGrantLeaves)) args.push('/remove:g', principal)
      continue
    }
    args.push('/remove', principal)
  }
  return args
}

/** A principal as a read names it (a SID or an SDDL abbreviation), compared
 *  in any letter case, as Windows compares them. */
function aclPrincipalKey(named: string): string {
  return named.toUpperCase()
}

/** An entry a read gives as explicit Full Control passed to what is inside,
 *  allow, not inherited: exactly what `/grant:r <who>:(OI)(CI)F` writes. */
function isExplicitFullControl(entry: string): boolean {
  return entry === `${aclEntryPrincipal(entry)}:(OI)(CI)(F)`
}

/**
 * Whether `entry`, of a principal the step grants, is one that
 * `/grant:r <who>:(OI)(CI)F` leaves in place beside the entry it writes: an
 * explicit allow entry other than exactly that one. `/grant:r` replaces only
 * the entries with the grant's own inheritance flags (measured; see the notes
 * above), so one that applies to the folder alone, as the creator's default
 * list gives, stays. Inherited entries are not counted (`/inheritance:r`
 * takes them), nor deny entries (`/remove:d` does). An entry with the
 * grant's flags and narrower rights is counted too: taking it costs nothing,
 * since the same write grants full control.
 */
function entryGrantLeaves(entry: string): boolean {
  const flags = entry.slice(aclEntryPrincipal(entry).length)
  return !flags.includes('(I)') && !flags.includes('(DENY)') && !isExplicitFullControl(entry)
}

/**
 * Whether `entries` is ALREADY the DACL this module writes: one ACE per learned
 * principal, none inherited, all Full Control with the container/object inherit
 * flags, and their principals EXACTLY `expected`.
 *
 * `expected` normally holds two principals, but ONE is a legitimate settled
 * state and has to be accepted or the process that produces it can never settle:
 * a process running as SYSTEM grants the same SID twice, and icacls collapses
 * that to a single ACE (measured). It stays an EQUALITY either way -- a
 * one-principal `expected` licenses exactly one entry, not "at least the ones we
 * know", so nothing extra rides along.
 *
 * `expected` is observed, not reasoned about -- see `hardenedPrincipals`. An
 * earlier version of this tried to recognise the pair by shape instead: two
 * full-control entries, one of whose ACCOUNT name matched the current user. An
 * adversarial pass showed on a real machine that a DACL of
 * `[Everyone:(OI)(CI)(F), DEV_DESKTOP\dev:(OI)(CI)(F)]` satisfies that and
 * was reported hardened with the write skipped -- leaving Everyone in Full
 * Control of a credential directory, which is the exposure this whole branch
 * exists to remove. `[EVILPC\dev:(OI)(CI)(F), EVILPC\bob:(OI)(CI)(F)]` passed
 * it too: the account half is compared without its domain, so a same-named
 * principal from another machine (the resources dir is allowed to be a network
 * share) read as the current user. Nothing about the second entry was checked
 * at all, though the doc claimed SYSTEM was "matched structurally".
 *
 * `ignorable` names principals a previous call PROVED cannot be removed on this
 * machine; entries for those do not count against the answer, which is what
 * lets a directory carrying one still settle into a state this recognises
 * instead of paying the full sequence on every call forever.
 *
 * Both are parameters rather than reads baked into the body so this runs on
 * every leg of the CI matrix.
 */
export function windowsAclIsOwnerOnly(
  entries: string[],
  expected: ReadonlySet<string> | null,
  ignorable?: ReadonlySet<string>,
): boolean {
  if (!expected || expected.size < 1 || expected.size > 2) return false
  if (ignorable?.size) entries = entries.filter((e) => !ignorable.has(aclEntryPrincipal(e)))
  if (entries.length !== expected.size) return false
  if (!entries.every((e) => !e.includes('(I)') && e.endsWith(':(OI)(CI)(F)'))) return false
  const principals = entries.map(aclEntryPrincipal)
  return new Set(principals).size === expected.size && principals.every((p) => expected.has(p))
}

/**
 * icacls, reporting the exit code when it actually ran and exited.
 *
 * `null` means it never got that far -- killed on the timeout, failed to spawn,
 * or `child_process` mocked away -- and callers must NOT read that as evidence
 * about the arguments. Only a real exit code says anything about the DACL.
 */
function icaclsStatus(args: string[]): number | null {
  icaclsCallsMade++
  try {
    execFileSync(ICACLS, args, { stdio: 'ignore', windowsHide: true, timeout: ICACLS_TIMEOUT_MS })
    return 0
  } catch (err) {
    // `status` is a number only for a process that exited on its own; a timeout
    // kill leaves it null with `signal` set. Read through `?.` because this must
    // not throw for a caller that documents it never does -- a mocked
    // `child_process` can reject with anything at all, including a primitive.
    const status = (err as { status?: unknown } | null | undefined)?.status
    return typeof status === 'number' ? status : null
  }
}

// ── One sequence, two ways to start icacls ─────────────
// The hardening below is written ONCE, as a sequence that asks for icacls
// runs (AclStep) and is handed back what each one answered. hardenDirAclWindows
// runs it on the main thread with execFileSync, exactly as it always ran.
// hardenCredentialDirOffThread runs the SAME sequence with each run started by
// execFile and awaited, so the main thread is free while icacls runs: a
// session start used to hold it for fifteen runs back to back, 1.15-1.36 s
// under load. What is run, in what order, and what each answer means are the
// sequence's, so the two cannot drift apart; only how a run is started and
// waited for differs.

/** One run the sequence asks for: an icacls read of a folder's list, an
 *  icacls run whose exit code is the answer, or whoami.exe for the user's
 *  SID (userSidStep). */
type AclStep = { read: string } | { run: string[] } | { who: true }
/** The answer to a step: the entries of a read (null where it failed, [] where
 *  it gave no usable list), the exit code of a run (null where the run was
 *  ended), or the line of whoami.exe ('' for none). */
type AclAnswer = string[] | number | string | null
type AclSteps<T> = Generator<AclStep, T, AclAnswer>

/** The current user's SID, once whoami.exe gave it (userSidStep). Per
 *  process: it is the process's own account, which cannot change. */
let currentUserSid: string | null = null

/** What localAccountDomainFromWhoami read when currentUserSid was set: the
 *  account domain of this computer's own accounts, or null. Kept for the
 *  process. */
let localAccountDomain: string | null = null

/** The user's SID, which tells the user's entries in a read from any other:
 *  asked of whoami.exe until one answer holds it, then kept, with
 *  localAccountDomain from that same line. Null while there is none. */
function* userSidStep(): AclSteps<string | null> {
  if (currentUserSid !== null) return currentUserSid
  const answer = yield { who: true }
  const line = typeof answer === 'string' ? answer : ''
  const sid = sidFromWhoami(line)
  if (currentUserSid === null && sid !== '') {
    currentUserSid = sid
    localAccountDomain = localAccountDomainFromWhoami(line, process.env.COMPUTERNAME)
  }
  return currentUserSid
}

/** The names compared below: printable ASCII with no space. */
const PLAIN_ASCII_NAME_RE = /^[!-~]+$/

/** The account domain, `S-1-5-21-<a>-<b>-<c>`, of the SID in whoami.exe's user
 *  line `"<domain>\<name>","<SID>"` when <domain> is `computerName`, in any
 *  letter case, and both are plain ASCII; null otherwise. */
export function localAccountDomainFromWhoami(stdout: string, computerName: string | undefined): string | null {
  const lines = String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.length !== 1 || typeof computerName !== 'string') return null
  const m = /^"([^"\\]+)\\[^"]*","(S-1-5-21-\d+-\d+-\d+)-\d+"$/.exec(lines[0])
  if (!m || !PLAIN_ASCII_NAME_RE.test(m[1]) || !PLAIN_ASCII_NAME_RE.test(computerName)) return null
  return lowerAsciiLetters(m[1]) === lowerAsciiLetters(computerName) ? m[2] : null
}

/** Every principal a read may name the user's own entries by: the user's
 *  SID, and LA when the user is the computer's built-in Administrator, whose
 *  entries SDDL writes as LA rather than by SID (sddlMayNameUserLA, the rule
 *  owner-only-folders reads LA by too). The step grants, strips and proves
 *  the user's entries by these alone. */
function userAclPrincipals(userSid: string): string[] {
  return sddlMayNameUserLA(userSid) ? [userSid, 'LA'] : [userSid]
}

/**
 * What hardenDirAclWindows logs when whoami.exe gave no SID for the user, so
 * the call changed nothing: fixed words, never a path or a SID. Once per
 * process (logNoUserSid): every config and session folder asks, and a
 * machine where whoami.exe gives no answer gives none to any of them.
 */
export const ACL_NO_USER_SID_LOG =
  '[acl] folders were not narrowed to you alone: whoami.exe did not say which account the app runs as, so no folder\'s rights were changed'

/** Whether ACL_NO_USER_SID_LOG was written in this process. */
let noUserSidLogged = false

/** ACL_NO_USER_SID_LOG, at most once per process. */
function logNoUserSid(): void {
  if (noUserSidLogged) return
  noUserSidLogged = true
  logWarn(ACL_NO_USER_SID_LOG)
}

/** What makes whoami.exe print the user's name and SID as one quoted CSV
 *  line. The SID is plain ASCII (sidFromWhoami); the name is in the OEM code
 *  page, and only its domain half is read, where it is plain ASCII
 *  (localAccountDomainFromWhoami). */
const WHOAMI_ARGS = ['/user', '/fo', 'csv', '/nh']

/** The line whoami.exe prints for the user, by a run that holds this thread;
 *  '' where it failed. For userSidStep; never throws. */
function whoamiUserLine(): string {
  try {
    return String(execFileSync(WHOAMI, WHOAMI_ARGS, {
      encoding: 'latin1', windowsHide: true, timeout: ICACLS_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'],
    }))
  } catch { return '' }
}

/** whoamiUserLine with whoami.exe started on the file thread (2.1.3-beta.40:
 *  the start is not made on the main thread) and awaited: the same program,
 *  arguments, time limit and answer. When the thread cannot take the run it is
 *  started by execFile on this one, as it always was. Never rejects. */
async function whoamiUserLineOffThread(): Promise<string> {
  const taken = startProgramOnFileThread({ program: WHOAMI, args: WHOAMI_ARGS, at: WHOAMI, timeoutMs: ICACLS_TIMEOUT_MS, capture: 'latin1' })
  const ran = taken ? await taken : null
  if (ran) return ran.code === 0 ? String(ran.stdout) : ''
  return whoamiUserLineByExecFile()
}

function whoamiUserLineByExecFile(): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile(WHOAMI, WHOAMI_ARGS, { encoding: 'latin1', windowsHide: true, timeout: ICACLS_TIMEOUT_MS }, (err, stdout) => {
        resolve(err ? '' : String(stdout))
      })
    } catch { resolve('') }
  })
}

/** A read of `target`'s list, as the sequence asks for it. */
function* readAclStep(target: string): AclSteps<string[]> {
  return (yield* readAclStepOrNull(target)) ?? []
}

/** readAclStep, telling a run that FAILED (null) from a read that succeeded
 *  and gave no usable list ([]): see windowsAclEntries. */
function* readAclStepOrNull(target: string): AclSteps<string[] | null> {
  const answer = yield { read: target }
  return Array.isArray(answer) ? answer : null
}

/** An icacls run with `args`, as the sequence asks for it: its exit code. */
function* runAclStep(args: string[]): AclSteps<number | null> {
  const answer = yield { run: args }
  return typeof answer === 'number' ? answer : null
}

/** Run `steps` on this thread: each run holds it (execFileSync). */
function runAclStepsHere<T>(steps: AclSteps<T>): T {
  let r = steps.next()
  while (!r.done) {
    const step = r.value
    r = steps.next('read' in step ? windowsAclEntries(step.read) : 'run' in step ? icaclsStatus(step.run) : whoamiUserLine())
  }
  return r.value
}

/** Run `steps` with each run started on the file thread and awaited (by
 *  execFile here when that thread cannot take it): the main thread neither
 *  WAITS while one runs nor, since 2.1.3-beta.40, makes its start (see
 *  hardenCredentialDirOffThread). Rejects only if the sequence itself
 *  throws, which it does not. */
async function runAclStepsOffThread<T>(steps: AclSteps<T>): Promise<T> {
  let r = steps.next()
  while (!r.done) {
    const step = r.value
    r = steps.next('read' in step ? await windowsAclEntriesOffThread(step.read) : 'run' in step ? await icaclsStatusOffThread(step.run) : await whoamiUserLineOffThread())
  }
  return r.value
}

/** windowsAclEntries with icacls started on the file thread (2.1.3-beta.40:
 *  the start is not made on the main thread) and awaited: the same program,
 *  arguments and time limit, the same save file taken the same way
 *  (takeAclSaveFile, once the run has ended), and the same answer (null when
 *  the read failed in any way: a run that did not end on its own with success
 *  is never read, whatever its file holds). What it prints is one summary
 *  line, never near Node's limit. When the thread cannot take the run it is
 *  started by execFile on this one, as it always was. Never rejects. */
async function windowsAclEntriesOffThread(target: string): Promise<string[] | null> {
  icaclsCallsMade++
  const saveFile = aclSaveFile()
  const taken = startProgramOnFileThread({ program: ICACLS, args: aclReadArgs(target, saveFile), at: target, timeoutMs: ICACLS_TIMEOUT_MS, capture: null })
  const ran = taken ? await taken : null
  if (ran) return takeAclSaveFile(saveFile, ran.code === 0)
  return new Promise((resolve) => {
    try {
      execFile(ICACLS, aclReadArgs(target, saveFile), { windowsHide: true, timeout: ICACLS_TIMEOUT_MS }, (err) => {
        resolve(takeAclSaveFile(saveFile, !err))
      })
    } catch { resolve(takeAclSaveFile(saveFile, false)) }
  })
}

/** icaclsStatus with icacls started on the file thread (2.1.3-beta.40: the
 *  start is not made on the main thread) and awaited: 0 when it succeeded,
 *  its exit code when it exited on its own with another, and null when it
 *  never got that far (killed on the time limit, failed to start). The same
 *  program, arguments and time limit; the thread drops what icacls prints,
 *  as icaclsStatus does. When the thread cannot take the run it is started by
 *  execFile on this one, as it always was, and one difference remains there:
 *  execFile always pipes what icacls prints, where icaclsStatus discards it,
 *  and kills a run that prints past its limit. A write killed part-way would
 *  stop icacls part-way through its list of changes, so a run's output has
 *  no size limit there (`maxBuffer: Infinity`); the time limit bounds it, as
 *  it bounds the synchronous run. Never rejects. */
async function icaclsStatusOffThread(args: string[]): Promise<number | null> {
  icaclsCallsMade++
  const taken = startProgramOnFileThread({ program: ICACLS, args, at: typeof args[0] === 'string' && path.isAbsolute(args[0]) ? args[0] : ICACLS, timeoutMs: ICACLS_TIMEOUT_MS, capture: null })
  const ran = taken ? await taken : null
  if (ran) return ran.code
  return new Promise((resolve) => {
    try {
      execFile(ICACLS, args, { windowsHide: true, timeout: ICACLS_TIMEOUT_MS, maxBuffer: Infinity }, (err) => {
        if (!err) { resolve(0); return }
        // `code` is the exit code only for a process that exited on its own;
        // a kill on the time limit sets `killed`/`signal`, and a failed start
        // sets `code` to a string such as ENOENT. Read through `?.`, as
        // icaclsStatus does, for a mocked child_process.
        const e = err as { code?: unknown; killed?: unknown; signal?: unknown } | null | undefined
        resolve(e?.killed === true || (e?.signal ?? null) !== null || typeof e?.code !== 'number' ? null : e.code)
      })
    } catch { resolve(null) }
  })
}

/**
 * `ERROR_NONE_MAPPED` -- "No mapping between account names and security IDs was
 * done". The ONLY exit code that means what the un-removable memo below claims:
 * this string does not name a principal on this machine. Measured on Windows 11
 * (2026-08-16): an un-nameable `NT AUTHORITY\LogonSessionId_0_<n>` gives 1332
 * on every attempt, a nameable principal that is simply not on the DACL gives 0
 * (a success), and a directory that has gone away gives 2.
 */
const ERROR_NONE_MAPPED = 1332

/**
 * The accounts a removal of one alone showed icacls cannot name, kept for the
 * life of the process: their entries are left in place and count for nothing in
 * the owner-only check. Only one that can stand for no account that signs in
 * enters (aclRemovalProvesUnnameable).
 *
 * Only a SINGLE-principal removal failure adds to it. A failed BATCH proves
 * nothing about which of its principals was at fault, and memoising on that
 * would teach the app to stop removing a grant it could have removed.
 *
 * And only a failure that PROVES the name has no SID (`ERROR_NONE_MAPPED`)
 * adds to it, because an entry in here is never removed again for the life of
 * the process AND is discounted by the skip check -- so a broad grant that
 * landed in here by accident would be a permanently un-hardened directory
 * reporting itself hardened. `/remove` also fails when the call times out (the
 * resources dir may be a network share and the call is capped), when the
 * directory has gone away mid-loop (exit 2, measured), and on access denied;
 * none of those say anything about the principal, and all of them used to
 * memoise it.
 */
const unremovableAclPrincipals = new Set<string>()
const UNREMOVABLE_MEMO_MAX = 64

/**
 * Broad principals that must never reach the memo whatever icacls says about
 * them -- the grants this hardening exists to REMOVE.
 *
 * A principal is only reliably identified by SID: the display names are
 * localized (`Everyone` is `Jeder`, `Todos`, ...). A read names every
 * principal by SID (aclEntriesFromSddl), or by SDDL's abbreviation for an
 * account relative to this computer or its domain (`DU` for Domain Users,
 * ...), which never enters the memo (mayStandForAnotherAccount). The reachable
 * case of a SID is a DOMAIN group on a machine that has lost contact with its
 * DC: `S-1-5-21-<domain>-513` (Domain Users) and friends fail to resolve back.
 * mayStandForAnotherAccount refuses every SID of another domain; these RIDs
 * are refused in this computer's own as well.
 *
 * Local well-known SIDs (`S-1-1-0`, `S-1-5-11`, `S-1-5-32-545`) resolve in both
 * directions without a DC -- measured, `/remove *S-1-5-11` exits 0 even on a
 * DACL that does not carry it -- so they cannot reach the memo in the first
 * place. They are listed anyway: the cost is a set lookup, and the failure mode
 * of leaving them out is silent.
 */
const BROAD_WELL_KNOWN_SIDS = new Set([
  'S-1-1-0',      // Everyone
  'S-1-5-2',      // NETWORK
  'S-1-5-4',      // INTERACTIVE
  'S-1-5-7',      // Anonymous Logon
  'S-1-5-11',     // Authenticated Users
  'S-1-5-13',     // Terminal Server Users
  'S-1-5-113',    // Local account
  'S-1-5-114',    // Local account and member of Administrators group
  'S-1-5-32-544', // BUILTIN\Administrators
  'S-1-5-32-545', // BUILTIN\Users
  'S-1-5-32-546', // BUILTIN\Guests
  'S-1-5-32-547', // BUILTIN\Power Users
])
/** Domain-relative RIDs that name everybody, or every administrator, in a
 *  domain: Domain Admins/Users/Guests/Computers/Controllers, Schema Admins,
 *  Enterprise Admins, Group Policy Creator Owners. */
const BROAD_DOMAIN_RID_RE = /^S-1-5-21-[\d-]+-(512|513|514|515|516|518|519|520)$/

/**
 * Whether `named`, as a read names it, may be an account that signs in, so
 * that it is never set aside: yes for an account or group of a domain other
 * than this computer's own (`localDomain`, null where whoami.exe shows none),
 * of Entra ID (`S-1-12-`), for a Microsoft account (`S-1-11-`) and for one a
 * read gives by its SDDL abbreviation. No for any other.
 */
function mayStandForAnotherAccount(named: string, localDomain: string | null): boolean {
  if (/^[A-Z]{2}$/.test(named) || named.startsWith('S-1-11-') || named.startsWith('S-1-12-')) return true
  if (!named.startsWith('S-1-5-21-')) return false
  if (localDomain === null || !named.startsWith(`${localDomain}-`)) return true
  return !/^\d+$/.test(named.slice(localDomain.length + 1))
}

/** The abbreviations SDDL writes for the broad groups of a domain (BROAD_DOMAIN_RID_RE). */
const BROAD_DOMAIN_ABBREVIATIONS = new Set(['DA', 'DU', 'DG', 'DC', 'DD', 'SA', 'EA', 'PA'])

/** Whether `named`, as a read names it, is a group of many: a broad well-known
 *  SID, or a broad group of a domain. */
function isBroadPrincipal(named: string): boolean {
  return BROAD_WELL_KNOWN_SIDS.has(named) || BROAD_DOMAIN_RID_RE.test(named) || BROAD_DOMAIN_ABBREVIATIONS.has(named)
}

/**
 * Whether the entry of `named` stays: a single `/remove` of it answered 1332,
 * it is no group of many, and it may stand for an account that signs in, so it
 * is not set aside either (mayStandForAnotherAccount).
 */
function aclEntryStays(named: string, status: number | null, localDomain: string | null): boolean {
  return status === ERROR_NONE_MAPPED && !isBroadPrincipal(named) && mayStandForAnotherAccount(named, localDomain)
}

/**
 * Whether a single `/remove` of `named` that exited `status` PROVES the
 * principal cannot be named back, and `named` can stand for no account that
 * signs in (mayStandForAnotherAccount, with `localDomain` this computer's own
 * account domain, or null) -- the only thing that may enter the memo.
 *
 * Exported (with the parsing above) so it runs on every leg of the CI matrix
 * rather than only the Windows one; nothing else calls it.
 */
export function aclRemovalProvesUnnameable(named: string, status: number | null, localDomain: string | null): boolean {
  // Anything else is a failure of the CALL, not a fact about the principal: a
  // timeout (status null, the process was killed), a directory that went away
  // (2), access denied. Those used to memoise, which turned one blip into a
  // principal never removed again and discounted by the skip check for the life
  // of the process.
  if (status !== ERROR_NONE_MAPPED) return false
  if (isBroadPrincipal(named)) return false
  return !mayStandForAnotherAccount(named, localDomain)
}

/**
 * Record that a single `/remove` of `named` failed with `status`. Returns
 * whether the principal is now memoised as un-removable -- which is also the
 * answer to "will the skip check discount it", and so to "could a read-back of
 * this directory recognise anything". It is judged with
 * localAccountDomain, which userSidStep has set by the first removal.
 */
function noteUnremovableAclPrincipal(named: string, status: number | null): boolean {
  if (unremovableAclPrincipals.has(named)) return true
  if (!aclRemovalProvesUnnameable(named, status, localAccountDomain)) return false
  if (unremovableAclPrincipals.size >= UNREMOVABLE_MEMO_MAX) return false
  unremovableAclPrincipals.add(named)
  return true
}

/**
 * The principals a read gives for the pair this module grants -- two of them,
 * or one where both collapse to the same SID -- learned by reading a directory
 * back after a write that succeeded, and reused for every directory after that:
 * they are a property of the machine (this user, this machine's SYSTEM), not of
 * any one directory.
 *
 * It is LEARNED, read back rather than taken from the grant arguments: the
 * user is granted by SID, and a read gives that SID, or LA for the computer's
 * built-in Administrator (aclEntriesFromSddl). Until a write
 * has been read back, nothing is recognised and every call writes -- the
 * same cost the single strip-and-grant always paid, so the unlearned state
 * is never worse than what shipped.
 *
 * RESIDUAL: an attacker who can rewrite the DACL between our write and the read
 * back could teach this the wrong pair, and it is never re-learned. That takes
 * WRITE_DAC on a directory the app just hardened -- i.e. ownership of it -- plus
 * winning a ~25ms race, and an attacker holding WRITE_DAC can re-grant
 * themselves after any write of ours in any case. Hardening is not a defence
 * against the owner of the directory.
 */
let hardenedPrincipals: ReadonlySet<string> | null = null

/** The most read-backs one process spends on learning the pair. */
const LEARN_ATTEMPT_MAX = 4
let learnAttemptsLeft = LEARN_ATTEMPT_MAX

/**
 * Observe what a just-succeeded write produced, and become the template for
 * every directory after that.
 *
 * The gate here is the gate `windowsAclIsOwnerOnly` applies, and it has to be:
 * a learning rule stricter than the recognition rule means the module can never
 * recognise the state it just wrote. It demanded exactly two entries while
 * recognition discounted the un-removable ones, and measured on Windows 11
 * (2026-08-16) a correctly hardened directory on this box reads back as THREE
 * -- so nothing was ever learned, the skip never fired, and every config write
 * paid three icacls calls forever. One entry is a settled state too (a process
 * running as SYSTEM); see `windowsAclIsOwnerOnly`.
 *
 * Only ever called after a write of OURS returned success, which is what makes
 * observing safe: an unhardened DACL is never a template, so the shape-matching
 * this replaced -- which read `[Everyone:(OI)(CI)(F), <user>:(OI)(CI)(F)]` as
 * hardened -- cannot come back through here. A write made with no list to name
 * removals from (finishFromReadBack) teaches nothing: that folder is judged by
 * what is read after it.
 *
 * A step of the hardening sequence (runAclStepsHere / runAclStepsOffThread).
 * Run off the thread, another sequence can learn the pair while this read
 * runs; the pair is then kept as learned, never learned a second time.
 */
function* learnHardenedPrincipals(dir: string): AclSteps<void> {
  if (hardenedPrincipals || learnAttemptsLeft <= 0) return
  learnAttemptsLeft--
  const read = yield* readAclStep(dir)
  if (hardenedPrincipals) return
  const entries = read.filter((e) => !unremovableAclPrincipals.has(aclEntryPrincipal(e)))
  if (entries.length < 1 || entries.length > 2) return
  if (!entries.every((e) => !e.includes('(I)') && e.endsWith(':(OI)(CI)(F)'))) return
  const principals = new Set(entries.map(aclEntryPrincipal))
  if (principals.size === entries.length) hardenedPrincipals = principals
}

/** Test seam: clears what the module keeps for a process: the learned pair,
 *  the accounts set aside, the read-backs left for learning, the user's SID and
 *  this computer's account domain, the folders remembered and the log lines
 *  already written. */
export function _resetAclStateForTest(): void {
  hardenedPrincipals = null
  currentUserSid = null
  localAccountDomain = null
  noUserSidLogged = false
  unremovableAclPrincipals.clear()
  learnAttemptsLeft = LEARN_ATTEMPT_MAX
  fallbackUnprovenLogged.clear()
  readBackUnprovenLogged.clear()
  entryStaysLogged.clear()
  notShownForSuchName.clear()
  rememberedDirs.clear()
  hardeningOffThread.clear()
  reproofFailedLogged = false
}

/** How long a folder stays remembered (`rememberedDirs`). */
const HARDENED_DIR_TTL_MS = 10 * 60 * 1000
/** From this age a folder proven in this run is proved again, off the main
 *  thread, by the next write that asks (hardenCredentialDirForWrite): 8 of the
 *  10 minutes, so that write meets a proof that has not lapsed yet. */
const HARDENED_DIR_REPROVE_MS = 8 * 60 * 1000
/** How many proofs made again may get NO list back (the drive did not answer)
 *  before a write stops leaving the folder to a proof beside it and hardens it
 *  as it always did: the folder's `failed` count in the memo. */
const REPROOF_TRIES = 3
/** Past this many folders the one remembered longest ago goes: a long run
 *  hardens a few folders per session, and none of them needs to stay. */
const HARDENED_DIR_MEMO_MAX = 512
/**
 * The folders this run remembers, so the next call for one of them starts no
 * icacls at all: a folder's key (`folderKey`) -> its file identity when it was
 * read, when that was, and `staying`. `staying` is null for a folder a read
 * showed owner-only, and otherwise the accounts whose entries are written
 * beside the pair and stay (aclEntryStays). Such a folder is not owner-only:
 * the step answers for it that the grants were applied, and the proven answer
 * is no.
 *
 * `hardenCredentialDir` runs on every config write (`ensureConfigDir`), at
 * every session start and for each session's settings, MCP config and hooks,
 * and every one of those calls began with an icacls read. That read is a
 * program start on the main thread: 12-25ms idle, seconds while a scanner is
 * busy, which froze the window for 1-5s at a time.
 *
 * What may enter, and how it leaves:
 *   * One way in: an icacls read of the folder, that showed the owner-only list,
 *     or, after a removal alone answered 1332, the pair with nothing beside it
 *     but entries that stay. A write is never remembered, nor a `false` or any
 *     fallback outcome: the next call reads, and that read decides. So a folder
 *     that needed hardening costs a read and a write, then one read, then
 *     nothing. A read started off the main thread
 *     (hardenCredentialDirOffThread) is the same read and counts the same,
 *     except that one during which any folder was forgotten
 *     (`forgetHardenedDir`) is not remembered: the main thread runs on while
 *     it waits, and the write that failed may have been into this folder.
 *   * Keyed by the resolved path, compared as the file system compares names
 *     (`folderKey`), and tied to the folder's file identity (`realFolderId`,
 *     taken BEFORE the read that proves it and checked again after, so a
 *     folder swapped in during the read is not remembered). A folder removed
 *     and made again under the same name (`ensureCanvasPlugin` does that on
 *     every rebuild) is another folder, back on its parent's list: its file
 *     id differs, so it is read again and repaired. Checking the identity is
 *     one lstat, never a program start. A folder with no identity to read (a
 *     link, not a folder, or not there) is never remembered.
 *   * For ten minutes, counted on a clock that only moves forward
 *     (`performance.now()`), so a system clock set back cannot keep an entry
 *     longer. After that the next call reads again, so a list changed from
 *     outside is found within that time. Until then it is not seen; changing
 *     it takes the right to write the folder's list, which is its owner's or
 *     an administrator's, and this hardening is no defence against either
 *     (see the note on the skip above). A writer that goes on while the proof
 *     is made (hardenCredentialDirForWrite, the CONFIG folder's) does not wait
 *     for the lapse: from the 8th minute it proves the folder again off the
 *     main thread, and past the ten, for the SAME folder (its file identity
 *     unchanged) it lets the write go on and proves it beside the write. That
 *     is the only way an entry answers after its ten minutes; every other
 *     call reads again. A folder whose entry stays keeps what stays past them,
 *     so that read knows the list and no write is made (rememberedStaying).
 *   * A proof made again that gets NO list back (the read did not end: the
 *     drive did not answer, or the time limit came) says nothing about the
 *     folder's rights. The entry stays, with its `failed` count up by one, so
 *     the next write asks again beside itself, REPROOF_TRIES times in all;
 *     after that the next write hardens the folder on the main thread as it
 *     always did (inside the ten minutes the entry still answers, as it always
 *     did). A read that DOES end with a list, whatever it shows (another list, or
 *     none at all: D:NO_ACCESS_CONTROL gives everyone full access), ends the
 *     entry at once.
 *   * `forgetHardenedDir` drops one folder at once. `atomicWriteSecure` calls
 *     it for a write that failed, as do the two config writers that do not go
 *     through it (the session state and the saved price lists).
 */
const rememberedDirs = new Map<string, { id: string; at: number; failed: number; staying: ReadonlySet<string> | null }>()

/** How many times forgetHardenedDir has run: a read that began before the
 *  last one is not remembered (readAndProve). */
let forgetsSoFar = 0

/** What is remembered for `dir`, the same folder still and read within the last
 *  ten minutes: 'owner-only', or 'entry-stays' for one written where an entry
 *  stays; null for neither. Never throws. */
function rememberedAs(dir: string): 'owner-only' | 'entry-stays' | null {
  let key: string
  try { key = folderKey(dir) } catch { return null }
  const known = rememberedDirs.get(key)
  if (!known) return null
  const age = performance.now() - known.at
  const same = realFolderId(dir) === known.id
  if (same && age >= 0 && age < HARDENED_DIR_TTL_MS) return known.staying === null ? 'owner-only' : 'entry-stays'
  if (!same || known.staying === null) rememberedDirs.delete(key)
  return null
}

/** Whether a read showed `dir` owner-only within the last ten minutes. */
function isProvenOwnerOnly(dir: string): boolean {
  return rememberedAs(dir) === 'owner-only'
}

/** The accounts remembered as staying on `dir`, the folder of identity `id`,
 *  however long ago; null for none. Never throws. */
function rememberedStaying(dir: string, id: string | null): ReadonlySet<string> | null {
  try {
    const known = rememberedDirs.get(folderKey(dir))
    return known && known.id === id ? known.staying : null
  } catch { return null }
}

/** Remember what a read of `dir` has just shown: owner-only (`staying` null),
 *  or the pair and the entries of `staying`. `idBefore` is the folder's
 *  identity as taken before that read, and nothing is remembered unless it has
 *  one and still has the same one. Never throws. */
function remember(dir: string, idBefore: string | null, staying: ReadonlySet<string> | null): void {
  let key: string
  try { key = folderKey(dir) } catch { return }
  rememberedDirs.delete(key)
  if (idBefore === null || realFolderId(dir) !== idBefore) return
  notShownForSuchName.delete(key)
  if (rememberedDirs.size >= HARDENED_DIR_MEMO_MAX) {
    const oldest = rememberedDirs.keys().next()
    if (!oldest.done) rememberedDirs.delete(oldest.value)
  }
  rememberedDirs.set(key, { id: idBefore, at: performance.now(), failed: 0, staying })
}

/** Whether `entries` holds the user's and SYSTEM's explicit full control, and
 *  beside them at least one entry of an account of `staying` and no other
 *  entry but those set aside. */
function showsPairAndStaying(entries: readonly string[], staying: ReadonlySet<string>): boolean {
  if (currentUserSid === null) return false
  const mine = new Set(userAclPrincipals(currentUserSid).map(aclPrincipalKey))
  const system = aclPrincipalKey(SYSTEM_SID_READ)
  let holdsUser = false
  let holdsSystem = false
  let holdsStaying = false
  for (const e of entries) {
    const p = aclEntryPrincipal(e)
    if (unremovableAclPrincipals.has(p)) continue
    if (staying.has(p)) { holdsStaying = true; continue }
    const key = aclPrincipalKey(p)
    if (!isExplicitFullControl(e) || (!mine.has(key) && key !== system)) return false
    if (mine.has(key)) holdsUser = true
    if (key === system) holdsSystem = true
  }
  return holdsUser && holdsSystem && holdsStaying
}

/**
 * Forget what is remembered of `dir` this run, so the next
 * `hardenCredentialDir` / `hardenDirAclWindows` call for it reads its access
 * list again. For a write INTO a hardened folder that just failed: whatever
 * was proven about the folder, it is not serving the app now. The path is
 * taken as the hardening takes it (resolved, compared as the file system
 * compares names). Never throws.
 */
export function forgetHardenedDir(dir: string): void {
  forgetsSoFar++
  posixHardenedDirs.delete(dir)
  try {
    rememberedDirs.delete(folderKey(dir))
    notShownForSuchName.delete(folderKey(dir))
  } catch { /* not a path: nothing was remembered for it */ }
}

/** A read of `dir` whose run did not end with success, counted against the proof still remembered
 *  for it, if any (proofOfFolderForWrite stops leaving the folder to a proof
 *  beside the write after REPROOF_TRIES of them). Never throws. */
function noteProofReadFailed(dir: string): void {
  try {
    const known = rememberedDirs.get(folderKey(dir))
    if (known) known.failed++
  } catch { /* not a path: nothing was remembered for it */ }
}

/**
 * The read of `dir` that begins a hardening, and the one that shows what a
 * write left: its entries, null when it gave none to name (it did not end with
 * success, or its list holds no entry this module can read), whether they are
 * the owner-only list, and whether they are the pair with only entries that
 * stay: those of `found`, where the removals before this read answered so, or
 * those remembered for the folder. Either way the folder is remembered
 * (`rememberedDirs`) if it is still the folder the read began on and no folder
 * was forgotten while the read ran (the second can only happen to a read
 * started off the main thread).
 */
function* readAndProve(dir: string, found: ReadonlySet<string> | null = null): AclSteps<{ entries: string[] | null; ownerOnly: boolean; entryStays: boolean }> {
  // Before the read, so what is remembered is the folder the read saw.
  const idBefore = realFolderId(dir)
  const forgetsBefore = forgetsSoFar
  const read = yield* readAclStepOrNull(dir)
  const entries = read !== null && read.length > 0 ? read : null
  if (entries === null || !windowsAclIsOwnerOnly(entries, hardenedPrincipals, unremovableAclPrincipals)) {
    const staying = found ?? rememberedStaying(dir, idBefore)
    if (entries !== null && staying !== null && showsPairAndStaying(entries, staying)) {
      if (firstForFolder(entryStaysLogged, dir)) logWarn(ACL_ENTRY_STAYS_LOG)
      if (forgetsSoFar === forgetsBefore) remember(dir, idBefore, staying)
      return { entries, ownerOnly: false, entryStays: true }
    }
    if (read === null) {
      // The run did not end on its own with success (the drive did not answer,
      // the time limit): no list came back at all. That is not a list that
      // shows other rights, and it says nothing against a proof remembered for
      // the folder: it is counted against it (noteProofReadFailed) and the
      // folder stays remembered as due. Only this counts as a miss: a read that
      // SUCCEEDED and gave no usable list (no access list at all,
      // D:NO_ACCESS_CONTROL, which gives everyone full access, or one that
      // cannot be parsed) shows rights that are not owner-only, and ends the
      // proof like any other list below.
      noteProofReadFailed(dir)
    } else {
      // A read that shows another list ends any proof still remembered for the
      // folder (a proof made again before its ten minutes, hardenCredentialDirForWrite,
      // reads one that is): it holds again only after the read that shows the
      // owner-only list, as a folder that needed writing always did.
      try { rememberedDirs.delete(folderKey(dir)) } catch { /* not a path: nothing was remembered for it */ }
    }
    return { entries, ownerOnly: false, entryStays: false }
  }
  if (forgetsSoFar === forgetsBefore) remember(dir, idBefore, null)
  return { entries, ownerOnly: true, entryStays: false }
}

/**
 * What `hardenDirAclWindows` logs when its fallback stops before removing
 * anything (2.1.1-beta.3): fixed words, never a path. Once
 * per folder per process (logFallbackUnproven): the step runs on every config
 * write, and a folder that answers so once answers so every time.
 */
export const ACL_FALLBACK_UNPROVEN_LOG =
  "[acl] a folder was not narrowed to you alone: after granting you full control the app could not read that grant back as yours, so it removed no other entry and left the folder usable"

/**
 * What `hardenDirAclWindows` logs when it wrote a folder with no list to name
 * removals from and no read after that write showed it owner-only
 * (finishFromReadBack): fixed words, never a path. Once per folder per process
 * (logReadBackUnproven).
 */
export const ACL_READ_BACK_UNPROVEN_LOG =
  "[acl] a folder was not narrowed to you alone: the app granted you full control of it, and the app could not confirm from a read that it is yours alone, so it stays usable and is read again at its next write"

/**
 * What is logged when a folder was written and an entry stays on it
 * (aclEntryStays): fixed words, never a path or an account. Once per folder per
 * process.
 */
export const ACL_ENTRY_STAYS_LOG =
  '[acl] a folder is not shown as yours alone: the app granted you full control of it, and an entry Windows could not name for removal stays on it'

/** The folders ACL_FALLBACK_UNPROVEN_LOG was written for in this process, by
 *  their resolved path in lower case (only ever compared, never logged). */
const fallbackUnprovenLogged = new Set<string>()
/** The same for ACL_READ_BACK_UNPROVEN_LOG. */
const readBackUnprovenLogged = new Set<string>()
/** The same for ACL_ENTRY_STAYS_LOG. */
const entryStaysLogged = new Set<string>()
const FALLBACK_LOG_MEMO_MAX = 64

/** Whether a line is still to be written for `dir`: true once per folder per
 *  process (`logged` holds the folders it was written for), and for at most
 *  FALLBACK_LOG_MEMO_MAX folders: past that the log already says it. */
function firstForFolder(logged: Set<string>, dir: string): boolean {
  let key: string
  try { key = path.resolve(dir).toLowerCase() } catch { key = dir.toLowerCase() }
  if (logged.has(key) || logged.size >= FALLBACK_LOG_MEMO_MAX) return false
  logged.add(key)
  return true
}

/** ACL_FALLBACK_UNPROVEN_LOG, once per folder. */
function logFallbackUnproven(dir: string): void {
  if (firstForFolder(fallbackUnprovenLogged, dir)) logWarn(ACL_FALLBACK_UNPROVEN_LOG)
}

/** ACL_READ_BACK_UNPROVEN_LOG, once per folder. */
function logReadBackUnproven(dir: string): void {
  if (firstForFolder(readBackUnprovenLogged, dir)) logWarn(ACL_READ_BACK_UNPROVEN_LOG)
}

/**
 * The principal, as a read names it, of the user's own explicit full-control
 * entry in `now` -- a read-back taken just after a strip-and-grant that
 * granted the user -- or null when `now` holds none. The user is `userSid`
 * (userSidStep), and whatever else a read may name the user's entries by
 * (userAclPrincipals: LA, for the computer's built-in Administrator). Only
 * the entry the grant writes counts: an inherited, deny or narrower entry of
 * the user's does not, nor anyone else's.
 *
 * Exported so the matching runs on every leg of the CI matrix.
 */
export function grantedUserEntryPrincipal(now: readonly string[], userSid: string): string | null {
  const mine = new Set(userAclPrincipals(userSid).map(aclPrincipalKey))
  const hit = now.find((e) => isExplicitFullControl(e) && mine.has(aclPrincipalKey(aclEntryPrincipal(e))))
  return hit ? aclEntryPrincipal(hit) : null
}

/**
 * What the strip-and-grant writes ahead of its grants, read from the first
 * read (`entries`): `/remove:g` of each granted principal that may hold an
 * allow entry the grants leave in place (entryGrantLeaves), so that write
 * leaves each of them with the grant's entry alone.
 *
 * Each is named as the grants name it, by SID, so none adds a way for that
 * write to fail. Which entries are whose is read by SID too: the user's by
 * `userSid` (userSidStep) and whatever else a read may name the user by
 * (userAclPrincipals), SYSTEM's by its own.
 */
function stripAndGrantRemovals(entries: readonly string[], userSid: string): string[] {
  const left = new Set(entries.filter(entryGrantLeaves).map((e) => aclPrincipalKey(aclEntryPrincipal(e))))
  const mine = userAclPrincipals(userSid).map(aclPrincipalKey)
  const out: string[] = []
  if (mine.some((p) => left.has(p))) out.push('/remove:g', `*${userSid}`)
  if (left.has(aclPrincipalKey(SYSTEM_SID_READ)) && !mine.includes(aclPrincipalKey(SYSTEM_SID_READ))) out.push('/remove:g', SYSTEM_SID)
  return out
}

/**
 * Principals this call will leave on the DACL that the skip check will NOT
 * discount, and so proof that reading the result back cannot recognise
 * anything. `windowsAclRemovalArgs` refuses to hand back a principal it cannot
 * spell safely and drops the ones over its cap, and those stay exactly where
 * they are. A principal the call grants (`granted`) is one only through an
 * entry `/grant:r` leaves in place (entryGrantLeaves) that no removal of its
 * allow entries names: `/grant:r` replaces the rest. Counted BEFORE any
 * write, so a read-back that is already known to be pointless is never paid
 * for -- which is the other half of the cost bug: the un-nameable machine ran
 * `learnHardenedPrincipals` on every single call and it could not have
 * succeeded on any of them.
 */
function strandedPrincipals(entries: string[], removals: string[], granted: ReadonlySet<string>): number {
  const namedBack = new Set<string>()
  const allowNamedBack = new Set<string>()
  for (let i = 1; i < removals.length; i += 2) {
    const named = removals[i].startsWith('*') ? removals[i].slice(1) : removals[i]
    namedBack.add(named)
    if (removals[i - 1] !== '/remove:d') allowNamedBack.add(named)
  }
  return new Set(entries
    .filter((e) => {
      const p = aclEntryPrincipal(e)
      if (unremovableAclPrincipals.has(p)) return false
      if (granted.has(aclPrincipalKey(p))) return entryGrantLeaves(e) && !allowNamedBack.has(p)
      return !namedBack.has(p)
    })
    .map(aclEntryPrincipal)).size
}

/**
 * REPLACE `dir`'s Windows DACL with the current user + SYSTEM: drop every
 * inherited ACE, remove every explicit one, grant those two. Returns whether it
 * was applied.
 *
 * The grants name both by SID (the user's from whoami.exe, SYSTEM's fixed), as
 * nativeRightsArgs does (owner-only-folders.ts): no account name takes part in
 * a write, so a name icacls cannot take, or one two accounts share, makes no
 * difference to who is granted.
 *
 * Never an empty DACL, and never one without the user's own full control
 * (2.1.1-beta.3). Every removal is written in the same
 * invocation as the grants (remove, then grant). A principal the call grants
 * is not removed outright: the user and SYSTEM, each by SID (a read names
 * every principal by SID; the user's comes from whoami.exe,
 * and also by LA for the computer's built-in Administrator, userAclPrincipals).
 * Without the user's SID nothing is written: the call logs
 * ACL_NO_USER_SID_LOG (once per process) and answers false. A deny entry of
 * its is removed alone (`/remove:d`). Its allow entries are taken (`/remove:g`) only
 * by the two writes that grant it -- the single replace and the
 * strip-and-grant -- and only when one of them is an entry `/grant:r` leaves
 * in place (entryGrantLeaves); the one-at-a-time fallback never names a
 * granted principal's allow entries. The one-at-a-time fallback starts only
 * once a read-back shows the user's own explicit full-control entry
 * (grantedUserEntryPrincipal), and none of its calls removes that entry:
 * through it the process keeps WRITE_DAC for every later call, whoever owns
 * the folder. Without that read-back the fallback removes nothing, logs
 * ACL_FALLBACK_UNPROVEN_LOG (once per folder) and answers false; the folder
 * keeps the grants just written, and stays usable.
 *
 * Removals are named from the first read. When it gave no list (readAndProve),
 * the strip-and-grant is followed by a read, the rest is named from that one in
 * the same call, and the answer is true only when a read after the last write
 * shows the owner-only list, or the pair with only entries that stay
 * (finishFromReadBack).
 *
 * A folder this run remembers (`rememberedDirs`), the same folder still and
 * within the last ten minutes, is answered true with no icacls started at all. The first call for a
 * folder, and every call that is not such a hit, runs exactly the sequence
 * above, noted as one main-thread operation for the jank detector
 * (`execFileSync` holds the thread for every run of it).
 * hardenCredentialDirOffThread runs the same sequence without holding it.
 *
 * The answer is true when the grants were applied: a write that was made from a
 * list the first read gave is not read again here. hardenCredentialDirProven
 * asks the other question, whether a read showed the folder owner-only.
 *
 * Never throws. Every caller sits on a session-spawn or config-write path where
 * a permissions failure must not be fatal -- including the case where a mocked
 * or absent `child_process` makes `execFileSync` unusable.
 */
export function hardenDirAclWindows(dir: string): boolean {
  return hardenDirAclHere(dir, false)
}

/** Whether the account name is one icacls cannot take (windowsAclPrincipals). */
function nameIcaclsCannotTake(): boolean {
  return windowsAclPrincipals().length === 0
}

/**
 * For an account name icacls cannot take: the folders, by key (`folderKey`),
 * that a hardening off the main thread did not leave remembered, and when that
 * last was. For these the form on the main thread starts nothing and answers
 * false, and credentialDirHardeningStartsIcacls says so, so a writer that asks
 * first goes on to its own check of the folder. A later write asks the
 * off-thread hardening again beside itself (askAgainForSuchName), and
 * remembering the folder (remember) ends the note. Empty for every other name.
 */
const notShownForSuchName = new Map<string, number>()

/** Notes a folder, by key, that was not left remembered, where the account name
 *  is one icacls cannot take. */
function noteNotShownForSuchName(key: string): void {
  if (nameIcaclsCannotTake()) notShownForSuchName.set(key, performance.now())
}

/** Whether `dir` is noted in notShownForSuchName. Never throws. */
function isNotShownForSuchName(dir: string): boolean {
  try { return notShownForSuchName.size > 0 && notShownForSuchName.has(folderKey(dir)) } catch { return false }
}

/** For a noted folder, at a write: the off-thread hardening started beside it,
 *  no sooner than 8 minutes after the last one. Never throws. */
function askAgainForSuchName(dir: string): void {
  let key: string
  try { key = folderKey(dir) } catch { return }
  const last = notShownForSuchName.get(key)
  if (last === undefined || performance.now() - last < HARDENED_DIR_REPROVE_MS) return
  notShownForSuchName.set(key, performance.now())
  void hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
}

/** hardenDirAclWindows, and with `proven` the answer is proveAfterHardening's. */
function hardenDirAclHere(dir: string, proven: boolean): boolean {
  if (!IS_WINDOWS) return false
  const known = rememberedAs(dir)
  if (known !== null) return known === 'owner-only' || !proven
  if (isNotShownForSuchName(dir)) return false
  const end = noteMainThreadOp(ICACLS_OP_LABEL)
  try {
    const steps = readThenHardenDirAcl(dir)
    return runAclStepsHere(proven ? proveAfterHardening(dir, steps) : steps)
  } finally { end() }
}

/** The hardening `steps` of `dir`, answered by what a read showed: true only
 *  when the folder is remembered as owner-only at the end. A folder the steps
 *  wrote and did not read again is read once more for it. */
function* proveAfterHardening(dir: string, steps: AclSteps<boolean>): AclSteps<boolean> {
  if (!(yield* steps)) return false
  if (rememberedAs(dir) === null) yield* readAndProve(dir)
  return isProvenOwnerOnly(dir)
}

/** `hardenDirAclWindows` past its remembered-folder answer: the read, and the
 *  writes when the read does not show the owner-only list. The steps of one
 *  sequence, run here or off the thread (runAclStepsHere,
 *  runAclStepsOffThread). */
function* readThenHardenDirAcl(dir: string): AclSteps<boolean> {
  const first = yield* readAndProve(dir)
  if (first.ownerOnly || first.entryStays) return true
  const listed = first.entries !== null
  const entries = first.entries ?? []
  // Which entries are the user's: a read names them by SID, so the user's own
  // is needed before anything is written. Without it nothing is: a removal
  // could then name the user's own entry. Said once per process, in fixed
  // words, as every folder after this one meets the same.
  const userSid = yield* userSidStep()
  if (userSid === null) {
    logNoUserSid()
    return false
  }

  const grants = ['/inheritance:r', '/grant:r', `*${userSid}:(OI)(CI)F`, `${SYSTEM_SID}:(OI)(CI)F`]
  // The principals this call grants, as a read names them: the user (by
  // SID, and by LA for the built-in Administrator; userAclPrincipals),
  // SYSTEM by SID, and the pair a write already read back.
  const granted = new Set<string>([...userAclPrincipals(userSid), SYSTEM_SID_READ, ...(hardenedPrincipals ?? [])].map(aclPrincipalKey))
  const removals = windowsAclRemovalArgs(entries, unremovableAclPrincipals, granted, true)
  const strandedAtStart = strandedPrincipals(entries, removals, granted)

  // The replace, in one invocation: nothing is stripped unless every name in
  // it resolved, so there is no window in which the app has no access. A
  // granted principal's allow entry that `/grant:r` leaves in place is taken
  // here too (`/remove:g`), ahead of the grant that writes its entry again.
  if (removals.length > 0 && (yield* runAclStep([dir, ...removals, ...grants])) === 0) {
    if (strandedAtStart === 0) yield* learnHardenedPrincipals(dir)
    return true
  }

  // It did not: one of the removals does not resolve, or the run itself did
  // not end with success, and the exit code does not say which. Establish
  // the app's own access FIRST, with the strip-and-grant: if this fails too,
  // nothing has been removed. An allow entry of the user's
  // or SYSTEM's that `/grant:r` leaves in place goes in this same write
  // (`/remove:g`, then the grants; stripAndGrantRemovals), so the fallback
  // below never has to name either. Those removals name the two as the
  // grants do, so they add no way for this write to fail.
  if ((yield* runAclStep([dir, ...stripAndGrantRemovals(entries, userSid), ...grants])) !== 0) return false
  // With no first list nothing was named for removal: the folder is read
  // again, and both the rest and the answer come from what that read shows.
  if (!listed) return yield* finishFromReadBack(dir, userSid, granted, grants)
  if (removals.length === 0) {
    if (strandedAtStart === 0) yield* learnHardenedPrincipals(dir)
    return true
  }

  // Before anything is removed one at a time: the user's
  // own explicit full-control entry, read back, by the principals a read
  // names the user by (already in `granted`). None of the calls below
  // removes it, so through it the process keeps the right to write this
  // DACL (WRITE_DAC) for every one of them, whoever owns the folder. Without
  // that read-back nothing more is removed. SYSTEM's SID is fixed, so its
  // entries are known without one (when reads gave printed names, its
  // localized name had to be guessed from what this write made).
  const now = yield* readAclStep(dir)
  if (grantedUserEntryPrincipal(now, userSid) === null) {
    logFallbackUnproven(dir)
    return false
  }

  const { regranted, stranded, staying } = yield* removeEachAlone(dir, now, granted, grants)
  // A principal still on the DACL that the memo does not discount makes the
  // read-back unable to match, so it is not paid for.
  if (regranted && stranded === 0) yield* learnHardenedPrincipals(dir)
  // Where all that is left answered 1332 and is not set aside, the folder is
  // read once more, and remembered as written with an entry that stays.
  else if (regranted && staying !== null) yield* readAndProve(dir, staying)
  return regranted
}

/**
 * Removes from `dir`, one run each, what the read back `now` holds beside the
 * pair (with the user's own full control in it, grantedUserEntryPrincipal),
 * every run carrying `grants`, then writes the grants once more. Answers
 * whether those took (`regranted`), how many accounts that count remain
 * (`stranded`), and their names where each of them is an entry that stays
 * (`staying`, else null: aclEntryStays). A granted account is named only to
 * take off a deny entry of its.
 */
function* removeEachAlone(dir: string, now: string[], granted: ReadonlySet<string>, grants: string[]): AclSteps<{ regranted: boolean; stranded: number; staying: ReadonlySet<string> | null }> {
  // Remove the rest one at a time -- each is independent, and a failure
  // names the principal that caused it. Doing this rather than giving up on
  // the removals is the difference between an explicit `Authenticated
  // Users` being removed on such a machine and surviving. Each removal
  // carries the grants in the same invocation (remove, then grant), so no
  // write leaves the folder without them. A granted principal's allow
  // entries are never named here, only a deny entry of its; one that
  // `/grant:r` leaves in place and that turned up
  // after the strip-and-grant stays, counted as stranded, for the next
  // call's single replace. The list is the read-back's, so what is removed
  // and what counts as left is what the folder holds now (the inherited
  // entries are already gone, and an entry that turned up since the first
  // read is not passed over).
  const oneByOne = windowsAclRemovalArgs(now, unremovableAclPrincipals, granted)
  let stranded = strandedPrincipals(now, oneByOne, granted)
  const staying = new Set<string>()
  for (let i = 1; i < oneByOne.length; i += 2) {
    const option = oneByOne[i - 1]
    const target = oneByOne[i]
    const status = yield* runAclStep([dir, option, target, ...grants])
    if (status === 0) continue
    // Memoised as a read names it, which is what both the removal
    // builder and the skip check compare against -- a bare SID is handed to
    // `/remove` with a `*` prefix, and remembering that starred form instead
    // matched neither, so the memo silently did nothing and the directory
    // could never settle. `noteUnremovableAclPrincipal` refuses everything
    // that is not a proven name-resolution failure, and everything too broad
    // to give up on whatever the exit code says. A granted principal's deny
    // entry that stays is never memoised: it is no name the app cannot say.
    const named = target.startsWith('*') ? target.slice(1) : target
    if (option !== '/remove' || !noteUnremovableAclPrincipal(named, status)) {
      stranded++
      if (option === '/remove' && aclEntryStays(named, status, localAccountDomain)) staying.add(named)
    }
  }
  // The grants once more. Every call above carried them, so this repairs
  // nothing it did; its result is the answer -- reporting success after a
  // grant that did not land would report a folder the app cannot use as
  // hardened.
  const regranted = (yield* runAclStep([dir, ...grants])) === 0
  return { regranted, stranded, staying: staying.size > 0 && staying.size === stranded ? staying : null }
}

/**
 * Finishes a hardening of `dir` whose first read gave no list, after the grants
 * took: the folder is read, what that read names is removed where it holds the
 * user's own full control (all at once, else one at a time), and read again.
 * True when a read shows the owner-only list, or the pair with only entries that
 * stay; else false, with ACL_READ_BACK_UNPROVEN_LOG once per folder, and the
 * grants stay on the folder. Nothing is learned here.
 */
function* finishFromReadBack(dir: string, userSid: string, granted: ReadonlySet<string>, grants: string[]): AclSteps<boolean> {
  const back = yield* readAndProve(dir)
  if (back.ownerOnly || back.entryStays) return true
  const now = back.entries
  if (now !== null && grantedUserEntryPrincipal(now, userSid) !== null) {
    const removals = windowsAclRemovalArgs(now, unremovableAclPrincipals, granted, true)
    if (removals.length > 0) {
      let written: { regranted: boolean; stranded: number; staying: ReadonlySet<string> | null }
      if ((yield* runAclStep([dir, ...removals, ...grants])) === 0) written = { regranted: true, stranded: strandedPrincipals(now, removals, granted), staying: null }
      else written = yield* removeEachAlone(dir, now, granted, grants)
      if (written.regranted && (written.stranded === 0 || written.staying !== null)) {
        const last = yield* readAndProve(dir, written.staying)
        if (last.ownerOnly || last.entryStays) return true
      }
    }
  }
  logReadBackUnproven(dir)
  return false
}

/** Restrict a credential-containing dir (a `.claude/`) to its owner: 0700 on
 *  POSIX, an explicit user+SYSTEM DACL on Windows. Returns whether it took, so
 *  a caller that can report the failure may; the rest ignore it exactly as
 *  before and stay best-effort. */
export function hardenCredentialDir(dir: string): boolean {
  if (!IS_POSIX) return hardenDirAclWindows(dir)
  try { fs.chmodSync(dir, CRED_DIR_MODE) } catch { /* best-effort */ posixHardenedDirs.delete(dir); return false }
  // Newest last; one folder takes one place, and a full set lets its oldest go (that folder is simply
  // hardened again at its next use: the answer for a folder not here is "not proved", the main-thread path).
  posixHardenedDirs.delete(dir)
  while (posixHardenedDirs.size >= POSIX_HARDENED_DIRS_MAX) {
    const oldest = posixHardenedDirs.values().next()
    if (oldest.done) break
    posixHardenedDirs.delete(oldest.value)
  }
  posixHardenedDirs.add(dir)
  return true
}

/**
 * hardenCredentialDir for a caller that goes on by what the folder's list
 * shows, not by what was written: true on Windows only when a read showed the
 * owner-only list, in this call or remembered from one (proveAfterHardening),
 * so false where an entry stays; on POSIX the chmod having taken.
 */
export function hardenCredentialDirProven(dir: string): boolean {
  return IS_POSIX ? hardenCredentialDir(dir) : hardenDirAclHere(dir, true)
}

/** hardenCredentialDirProven without waiting on the main thread
 *  (hardenCredentialDirOffThread, with the read that proves a folder it
 *  wrote). Never rejects. */
export async function hardenCredentialDirProvenOffThread(dir: string): Promise<boolean> {
  const hardened = await hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
  return hardened && (IS_POSIX || isProvenOwnerOnly(dir))
}

/** The folders this run has made owner-only by chmod (POSIX), by path: what a save on the file
 *  thread needs before it may write there (provenFolderForOffThreadSave). Every hardenCredentialDir
 *  call adds one (each profile's .claude folder, each identity folder), so it is capped at
 *  POSIX_HARDENED_DIRS_MAX, and forgetHardenedDir deletes a folder from it as it does from the
 *  Windows proofs. */
const posixHardenedDirs = new Set<string>()
/** The most folders posixHardenedDirs holds: far more than a person has accounts and machines. */
export const POSIX_HARDENED_DIRS_MAX = 256

/** The folders being hardened off the main thread now, by key (`folderKey`),
 *  and whether that run ends with the read that proves a folder it wrote: a
 *  second call for one of them joins the first rather than running the
 *  sequence again beside it. */
const hardeningOffThread = new Map<string, { run: Promise<boolean>; readBack: boolean }>()

/**
 * hardenCredentialDir without WAITING on the main thread: on
 * Windows the same sequence hardenDirAclWindows runs, with every icacls run
 * started by execFile and awaited (runAclStepsOffThread), the same answer and
 * the same memo; on POSIX the same chmod, which starts nothing.
 *
 * What leaves the main thread is the wait for each run to END and, since
 * 2.1.3-beta.40, its START: execFile makes the process on the calling thread
 * (8.4 ms in the middle on a Windows 2025 CI runner, 13.1 ms on an arm one, 21
 * runs each), so each run is started by the file thread (run-on-file-thread.ts,
 * on a thread of its own per drive), and by execFile here only when that thread
 * cannot take it (a thread that is down), as every beta before this one did.
 *
 * For the work a caller does AHEAD of a step that asks the memo, so that the
 * step finds the folder proven: the config folder's last writes at an exit
 * (hardenDirsAheadOfExit), the Ask Conductor mod's and help folders, a
 * profile's folders at a session start, and the folder of the app's own that a
 * session's token files are made in (hooks/session-token-files.ts, which reads
 * the memo through credentialDirHardeningStartsIcacls and runs no icacls
 * itself). Since 2.1.3-beta.35 a session start's steps, once
 * main has armed them (start-off-thread.ts), never harden a folder on the main
 * thread: one this could not prove is not written through (the token files),
 * or goes without what it was for this once (the plugin, the mod), or is
 * hardened off the thread while the start goes on (a profile's folders,
 * hardenProfileFolder). ~/.claude itself is not made owner-only by anyone.
 * Nothing here writes into the folder.
 *
 * A write is not remembered (see `rememberedDirs`). With `readBackAfterWrite`,
 * which every caller in the app passes, a read follows here once the sequence
 * answered true and left the folder unremembered; without it, this asks icacls
 * exactly what hardenDirAclWindows asks.
 *
 * A call that joins one without the read, and wants it, waits for that run
 * and then makes the read itself; a later call joins the read too.
 *
 * With `again` a folder the memo still holds is proved once more rather than
 * answered true at once (hardenCredentialDirForWrite, from the 8th minute of
 * its ten): the sequence starts with the read, and if it does not end proven a
 * line says so (once per process). A read that ended with a list, whatever it
 * showed (another list, or none at all), has ended the memo's entry, so the
 * next write hardens the folder as it always did; a run that did not end on its
 * own with success leaves the entry, counted, and the next write asks again
 * (REPROOF_TRIES in all). Without it, a remembered folder is answered true.
 *
 * Never rejects.
 */
export function hardenCredentialDirOffThread(dir: string, opts: { readBackAfterWrite: boolean; again?: boolean }): Promise<boolean> {
  if (IS_POSIX) return Promise.resolve(hardenCredentialDir(dir))
  const again = opts.again === true
  if (!again && rememberedAs(dir) !== null) return Promise.resolve(true)
  let key: string
  try { key = folderKey(dir) } catch { return Promise.resolve(false) }
  const readBack = opts.readBackAfterWrite === true
  const running = hardeningOffThread.get(key)
  if (running && (running.readBack || !readBack)) return running.run
  const run = (async (): Promise<boolean> => {
    try {
      const hardened = running ? await running.run : await runAclStepsOffThread(readThenHardenDirAcl(dir))
      if (readBack && hardened && rememberedAs(dir) === null) await runAclStepsOffThread(readAndProve(dir))
      const remembered = hardened && rememberedAs(dir) !== null
      if (readBack && !remembered) noteNotShownForSuchName(key)
      // Said when the proof did not end remembered: the sequence answered false,
      // or it wrote and the read after the write showed neither list.
      if (again && !remembered) noteReproofFailed()
      return hardened
    } catch {
      if (again) noteReproofFailed()
      return false
    }
  })()
  const entry = { run, readBack }
  hardeningOffThread.set(key, entry)
  void run.then(() => { if (hardeningOffThread.get(key) === entry) hardeningOffThread.delete(key) })
  return run
}

/** Whether REPROOF_FAILED_LOG was written in this process. */
let reproofFailedLogged = false
/** What is logged when a folder proved owner-only earlier could not be proved
 *  again off the main thread: fixed words, never a path. Once per process: a
 *  folder that fails so fails at every write. */
export const REPROOF_FAILED_LOG =
  "[acl] a folder that was owner-only earlier could not be shown to be so again; the writes that follow ask again, and a folder that keeps failing is checked before its write"

/** A proof made again (hardenCredentialDirOffThread with `again`) that did not
 *  end proven: the line is written once. What the next write does depends on
 *  why (readAndProve): a read that ended with a list, whatever it showed (also
 *  none at all), ended the memo's entry, so it hardens the folder as it always
 *  did; a run that did not end on its own with success left the entry, counted,
 *  so it asks again beside itself until the count reaches REPROOF_TRIES. */
function noteReproofFailed(): void {
  if (reproofFailedLogged) return
  reproofFailedLogged = true
  logWarn(REPROOF_FAILED_LOG)
}

/**
 * hardenCredentialDir for a writer that goes on while the proof is made
 * (ensureConfigDir, before every config write). On Windows, by what the memo
 * holds for the folder:
 *   - proven in this run, still the same folder (one lstat, never a program
 *     start) and proved less than 8 minutes ago: nothing is started;
 *   - proven in this run, still the same folder, and 8 minutes or more ago
 *     (inside the ten, or past them): nothing is started on this thread and
 *     the write goes on; the folder is proved again off the thread beside it
 *     (hardenCredentialDirOffThread with `again`), so the writes that follow
 *     meet a fresh proof. A list loosened from outside in that time (it takes
 *     the owner's or an administrator's right) is seen just after the write,
 *     not before it;
 *   - never proven in this run, or another folder at the path now (removed
 *     and made again, a link): hardenCredentialDir, exactly as before, on
 *     this thread, before the write;
 *   - noted for an account name icacls cannot take (notShownForSuchName):
 *     false, nothing on this thread, and the off-thread hardening asked again
 *     beside the write.
 * A proof that does not end proven is said once (noteReproofFailed). If a read
 * ended with a list that is not owner-only (another list, or none at all) the
 * memo has dropped the folder, so at the next write it is hardened before the
 * write. If the run did not end on its own with success (the drive did not
 * answer) the folder stays, counted, and the next write is in the second case
 * again: it asks again beside itself, REPROOF_TRIES times in all, and only
 * after that is the folder hardened before the write, so a stall does not turn
 * each write into a wait on this thread while it lasts. Elsewhere (POSIX),
 * hardenCredentialDir: a chmod starts nothing. Never throws.
 *
 * The folder's proof is not limited in age by this: a write after a long quiet
 * goes on and proves beside itself, and a list loosened from outside in that
 * time is seen just after the write. That covers every file written to CONFIG,
 * the two secret ones among them (the Conductor's secret and the saved SSH
 * credentials).
 */
export function hardenCredentialDirForWrite(dir: string): boolean {
  const proof = IS_POSIX ? 'none' : proofOfFolderForWrite(dir)
  if (proof === 'fresh') return true
  if (proof === 'again') {
    void hardenCredentialDirOffThread(dir, { readBackAfterWrite: true, again: true })
    return true
  }
  if (!IS_POSIX && isNotShownForSuchName(dir)) {
    askAgainForSuchName(dir)
    return false
  }
  return hardenCredentialDir(dir)
}

/** What the memo holds for `dir`, as a write that goes on beside the proof
 *  needs it (hardenCredentialDirForWrite): 'fresh', remembered in this run and
 *  less than 8 minutes ago; 'again', remembered in this run, the same folder
 *  still, 8 minutes ago or more, inside the ten or past them, and fewer than
 *  REPROOF_TRIES proofs made again got no list back; else 'none'. A folder is
 *  the same one by its file identity (one lstat). Starts nothing. */
function proofOfFolderForWrite(dir: string): 'fresh' | 'again' | 'none' {
  let key: string
  try { key = folderKey(dir) } catch { return 'none' }
  const known = rememberedDirs.get(key)
  if (!known || realFolderId(dir) !== known.id) return 'none'
  const age = performance.now() - known.at
  if (age >= 0 && age < HARDENED_DIR_REPROVE_MS) return 'fresh'
  return known.failed >= REPROOF_TRIES ? 'none' : 'again'
}

/**
 * What a save made on the file thread (offthread-save.ts) needs to know of `dir`, taken from this
 * run's memory ALONE: no file call and no program start on the calling thread (2.1.3-beta.40, FRZ40
 * pull request 2). On Windows: the file identity recorded when a read last remembered the folder
 * (one never remembered in this run, or one whose proofs made again got no list back
 * REPROOF_TRIES times, has none: null, so the save takes today's path, which proves it). The thread
 * checks that identity against the folder at the path at the moment it writes, so another folder
 * there refuses the save. From the 8th minute the folder is proved again off the thread beside the
 * save (as a config write does: hardenCredentialDirForWrite), so the memo does not lapse under
 * writes that never go through it. On POSIX the memo is the folders this run has chmodded owner-only
 * (a chmod is not a program start), and the thread checks that the folder is a plain folder of ours
 * with no group or other bit.
 * Never throws.
 */
export function provenFolderForOffThreadSave(dir: string): { identity: string | null; ownerOnly: boolean } | null {
  try {
    if (IS_POSIX) return posixHardenedDirs.has(dir) ? { identity: null, ownerOnly: true } : null
    const known = rememberedDirs.get(folderKey(dir))
    if (!known || known.failed >= REPROOF_TRIES) return null
    const age = performance.now() - known.at
    if (!(age >= 0 && age < HARDENED_DIR_REPROVE_MS)) void hardenCredentialDirOffThread(dir, { readBackAfterWrite: true, again: true })
    return { identity: known.id, ownerOnly: false }
  } catch {
    return null
  }
}

/**
 * The account's identity folder (`getAccountIdentityDir`), made and proved
 * owner-only off the main thread, for the backup that follows to write into:
 * writeCanonicalIdentity then finds the folder proven and starts no icacls
 * (claude-account-identity's rotation follower, a timer's work). True when
 * the folder is owner-only now: on Windows the same read-back that proves it
 * (hardenCredentialDirOffThread), elsewhere the chmod having taken. True on
 * Windows too for a folder written where an entry stays (rememberedAs). Nothing is
 * written INTO the folder here, and a folder that cannot be made (a link
 * where it should be) is not proven. Never rejects.
 *
 * Also true: on Windows, for an account name icacls cannot take
 * (windowsAclPrincipals is empty: a parenthesis in the name, for one), the
 * folder is hardened by SID like any other, and the answer is true whether or
 * not a read could then show it owner-only. The backup that follows writes
 * only if the separate owner-only check every write into a sign-in folder
 * passes (guardCredentialFolder) allows it; a false here would stop the kept
 * copy of the sign-in state for such a name.
 */
export async function proveAccountIdentityFolder(id: string): Promise<boolean> {
  try {
    return isValidProfileId(id) && await proveFolderOffThread(getAccountIdentityDir(id))
  } catch {
    return false
  }
}

/** `dir` made owner-only and proven off the main thread, as proveAccountIdentityFolder
 *  says of an identity folder; also the one-time snapshot's folder (claude-backup.ts).
 *  Never rejects. */
export async function proveFolderOffThread(dir: string): Promise<boolean> {
  try {
    mkdirSecure(dir)
    const proven = await hardenCredentialDirProvenOffThread(dir)
    return proven || (!IS_POSIX && (rememberedAs(dir) === 'entry-stays' || nameIcaclsCannotTake()))
  } catch {
    return false
  }
}

/**
 * 2.1.3-beta.34 (freeze tracking, stall fix): `dirs` hardened ahead and off
 * the main thread (hardenCredentialDirOffThread, with the read that proves
 * a folder it wrote), for the last writes of an update's install and of a
 * quit: those writes run on the main thread and each harden their folder
 * first (config-manager ensureConfigDir), and a folder not proven within
 * the last ten minutes made them start icacls there, holding the window
 * while it closed. With the folders proven ahead they start nothing. Waits
 * at most `timeoutMs` ('late' then: what is still running goes on, and a
 * writer that comes first hardens its folder itself, as before). Never
 * rejects; nothing here writes into a folder.
 */
export async function hardenDirsAheadOfExit(
  dirs: readonly string[],
  timeoutMs: number,
  harden: (dir: string, opts: { readBackAfterWrite: boolean }) => Promise<boolean> = hardenCredentialDirOffThread,
): Promise<'done' | 'late'> {
  const runs = dirs.map((d) => {
    try { return harden(d, { readBackAfterWrite: true }).catch(() => false) } catch { return Promise.resolve(false) }
  })
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), timeoutMs)
    ;(timer as { unref?: () => void }).unref?.()
  })
  try {
    return await Promise.race([Promise.all(runs).then(() => 'done' as const), late])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Whether hardenCredentialDir(dir) would start icacls on the main thread
 *  if it ran now: on Windows, for a folder not remembered within the last ten
 *  minutes (rememberedAs), and not one isNotShownForSuchName answers for.
 *  Starts nothing. */
export function credentialDirHardeningStartsIcacls(dir: string): boolean {
  if (IS_POSIX) return false
  return rememberedAs(dir) === null && !isNotShownForSuchName(dir)
}

// ── Files with an access list of their own (2.1.3-beta.35) ──
// A session's token-bearing files sit in ~/.claude, the user's own Claude
// Code folder, whose access list the app no longer sets. A file there that
// takes its list from its folder takes whatever another tool later passes
// down from it (a sandbox's setup granting its group read on ~/.claude, with
// inheritance, rewrites the list of every file below that takes it). So each
// token file is written into a file that already has a list of its own, the
// user and SYSTEM, explicit and no longer passed down from any folder
// (protected): such a list stays as it is through a move within the volume
// and through any later grant passed down from the folder it is moved into
// (measured on Windows 11, 2026-12-11). Those files are made empty, ahead and
// off the main thread (hooks/session-token-files.ts), in a folder of the
// app's own already proven owner-only, so what they inherit is exactly that
// pair; icacls /inheritance:d then makes it their own, and a read of each
// proves it.

/** The entries of a list a read of a FILE gives when it is the user's and
 *  SYSTEM's alone: each exactly `<principal>:(F)` (allow, full control, not
 *  inherited, nothing passed down), its principal the user's (by SID, or LA
 *  for the computer's built-in Administrator) or SYSTEM's, the user's among
 *  them. */
function fileEntriesAreOwnerOnly(entries: readonly string[], userSid: string): boolean {
  if (entries.length === 0) return false
  const mine = new Set(userAclPrincipals(userSid).map(aclPrincipalKey))
  const allowed = new Set([...mine, aclPrincipalKey(SYSTEM_SID_READ)])
  let hasMine = false
  for (const e of entries) {
    const p = aclEntryPrincipal(e)
    if (e !== `${p}:(F)` || !allowed.has(aclPrincipalKey(p))) return false
    if (mine.has(aclPrincipalKey(p))) hasMine = true
  }
  return hasMine
}

/**
 * Whether `sddl`, a FILE's list as an icacls read saves it, is protected (its
 * `D:` flags hold P: nothing is passed down to it from its folder, now or
 * later) and holds the user's and SYSTEM's full control alone, explicit
 * (fileEntriesAreOwnerOnly). Anything else, a list that does not read
 * included, is false.
 *
 * Exported so the parsing runs on every leg of the CI matrix.
 */
export function fileAclIsOwnerOnlyProtected(sddl: string, userSid: string): boolean {
  const head = /^D:([A-Z]*)\(/.exec(String(sddl))
  if (!head) return false
  let flags = head[1]
  let isProtected = false
  while (flags.length > 0) {
    if (flags.startsWith('AI') || flags.startsWith('AR')) flags = flags.slice(2)
    else if (flags.startsWith('P')) { isProtected = true; flags = flags.slice(1) }
    else return false
  }
  return isProtected && fileEntriesAreOwnerOnly(aclEntriesFromSddl(sddl), userSid)
}

/** A read of several files' lists in one run saves, for each file, its name
 *  (no folder) on one line and its list on the next. The pairs, by name in
 *  lower case (as Windows compares names); null when the file is not that
 *  shape. */
function aclListingInSave(saved: Buffer): Map<string, string> | null {
  let text = saved.toString('utf16le')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  if (lines.length === 0 || lines.length % 2 !== 0) return null
  const out = new Map<string, string>()
  for (let i = 0; i < lines.length; i += 2) out.set(lowerAsciiLetters(lines[i]), lines[i + 1])
  return out
}

/** A read of the lists of every file `pattern` names (a folder, and a name
 *  with `*` in it), started on the file thread and awaited (by execFile on
 *  this one when the thread cannot take it): the same program, save file and
 *  time limit as windowsAclEntriesOffThread. Null when the read did not end
 *  on its own with success, or its file is not that shape. Never rejects. */
async function windowsAclListingOffThread(pattern: string): Promise<Map<string, string> | null> {
  icaclsCallsMade++
  const saveFile = aclSaveFile()
  const taken = startProgramOnFileThread({ program: ICACLS, args: aclReadArgs(pattern, saveFile), at: pattern, timeoutMs: ICACLS_TIMEOUT_MS, capture: null })
  const ran = taken ? await taken : null
  return new Promise((resolve) => {
    const take = (succeeded: boolean): void => {
      try {
        resolve(succeeded && fs.statSync(saveFile).size <= ACL_SAVE_MAX_BYTES ? aclListingInSave(fs.readFileSync(saveFile)) : null)
      } catch {
        resolve(null)
      } finally {
        try { fs.rmSync(saveFile, { force: true }) } catch { /* in this user's temp folder: nothing to report */ }
      }
    }
    if (ran) { take(ran.code === 0); return }
    try {
      execFile(ICACLS, aclReadArgs(pattern, saveFile), { windowsHide: true, timeout: ICACLS_TIMEOUT_MS }, (err) => { take(!err) })
    } catch { take(false) }
  })
}

/**
 * Give the files `pattern` names (a folder, and a name with `*` in it) a list
 * of their own, off the main thread: what each inherits made explicit and no
 * longer passed down from its folder (icacls /inheritance:d, one run for all
 * of them), then one read of them all. Answers the names (the file's name,
 * lower case) read back as the user's and SYSTEM's alone, protected
 * (fileAclIsOwnerOnlyProtected); none when the user's SID is not known, the
 * write did not end on its own with success, or the read did not. For files
 * the caller made empty in a folder proven owner-only, so what they inherit
 * is that pair. Windows only: elsewhere none. Never rejects.
 */
export async function protectFilesOwnerOnlyOffThread(pattern: string): Promise<Set<string>> {
  const out = new Set<string>()
  if (IS_POSIX) return out
  try {
    const userSid = await runAclStepsOffThread(userSidStep())
    if (userSid === null) { logNoUserSid(); return out }
    if ((await icaclsStatusOffThread([pattern, '/inheritance:d', '/Q'])) !== 0) return out
    const listing = await windowsAclListingOffThread(pattern)
    if (!listing) return out
    for (const [name, sddl] of listing) if (fileAclIsOwnerOnlyProtected(sddl, userSid)) out.add(name)
  } catch { /* none proven */ }
  return out
}

/** Whether `dir` has a passing verdict of the sign-in folder rule this run,
 *  for the folder it is now (credentialFoldersVerdict). Never throws. */
function hasPassingVerdict(dir: string): boolean {
  try {
    const id = realFolderId(dir)
    const v = id === null ? undefined : credentialFolderVerdicts.get(folderKey(dir))
    return v !== undefined && v.id === id && v.ok
  } catch { return false }
}

/**
 * hardenCredentialDir for a profile's own folders as a session start
 * refreshes them (setupProfileLinks, buildHomeLinks), with no icacls run on
 * the main thread once main has armed it (start-off-thread.ts, Windows).
 * A folder this run already knows owner-only (a passing
 * verdict of the sign-in folder rule, which a launch in the profile is gated
 * on, or the ten-minute memo) needs nothing; any other is made owner-only off
 * the thread (hardenCredentialDirOffThread, with its proving read), and the
 * refresh goes on meanwhile. Nothing it writes there carries a credential:
 * those writes are gated on the rule's verdict (guardCredentialFolder).
 * Unarmed, and off Windows, as hardenCredentialDir.
 */
export function hardenProfileFolder(dir: string): void {
  if (IS_POSIX || !startWorkOffThreadOnly()) { hardenCredentialDir(dir); return }
  if (hasPassingVerdict(dir) || !credentialDirHardeningStartsIcacls(dir)) return
  void hardenCredentialDirOffThread(dir, { readBackAfterWrite: true })
}

/** The app-managed roots below which every credential/identity/backup directory
 *  is created. Segments AT or BELOW one of these must be real directories the
 *  app itself made; the user's chosen path ABOVE them (a resources dir that may
 *  legitimately sit under a symlink, the home dir) is trusted and not inspected.
 *  Returns the DEEPEST matching root so the walk in `mkdirSecure` stops as tight
 *  as possible. */
function managedTrustRoot(target: string): string {
  const rp = path.resolve(target)
  let best: string | null = null
  // The user's chosen credential roots. The resources dir may legitimately live
  // on a symlink/junction (docs invite a network drive for portability) and
  // ~/.claude is commonly a dotfile symlink -- so these anchors are trusted and
  // NOT inspected; only the app-created tree BELOW them is. realHomeDir()/
  // sharedRoot() honour the _setRootsForTest seam. Each getter is guarded: at
  // early boot the resources dir may not be configured yet, and a throw there
  // must not sink a credential write.
  for (const get of [resourcesDir, sharedRoot, realHomeDir]) {
    let root: string
    try { root = get() } catch { continue }
    const r = path.resolve(root)
    if ((rp === r || rp.startsWith(r + path.sep)) && (best === null || r.length > best.length)) best = r
  }
  return best ?? path.dirname(rp)
}

/**
 * `mkdir -p` for a directory a credential or identity file is about to be
 * written into, refusing to build it THROUGH a pre-planted reparse point.
 *
 * `atomicWriteSecure` stops a link planted at the staging FILE, but it cannot
 * see a symlink/junction planted on a DIRECTORY above it: the leaf file is still
 * created fresh with O_EXCL -- just inside the attacker's directory, where on
 * Windows it inherits the attacker dir's ACL (the 0o600 hardening is a POSIX
 * no-op). An unprivileged Windows directory *junction* is enough, and it is not
 * a race: `mkdir -p` silently accepts a pre-existing junction. So after creating
 * the tree, walk every app-managed segment from `dir` up to its trust root and
 * reject any that is a reparse point. lstat reports a junction as a symbolic
 * link on Windows (verified on this platform), so one check covers POSIX
 * symlinks and Windows junctions alike. Throwing fails closed -- the credential
 * write never happens rather than happening in attacker space.
 */
export function mkdirSecure(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  const stop = managedTrustRoot(dir)
  let cur = path.resolve(dir)
  for (;;) {
    // Stop AT the trusted anchor without inspecting it: the anchor is the user's
    // own directory and may legitimately be a symlink; inspecting it would turn a
    // supported layout (resources on a network junction, symlinked ~/.claude) into
    // a permanent silent failure. Everything strictly below it is app-created and
    // must be real.
    if (cur === stop) break
    let st
    try { st = fs.lstatSync(cur) } catch { break }
    if (st.isSymbolicLink()) {
      throw new Error(`refusing to write credentials: ${cur} is a reparse point, not a real directory`)
    }
    const parent = path.dirname(cur)
    if (parent === cur) break
    cur = parent
  }
}

/**
 * Make `dir` itself, once: not its parents (a parent that is not there fails,
 * it is not made from here) and not over anything already there (that fails
 * too). For a tree made folder by folder, each under a parent the caller made
 * itself, once that parent's hardening has answered (the canvas plugin's
 * rebuild). Returns the new folder's file identity (`realFolderId`), for the
 * caller to ask later whether the folder at that path is still this one;
 * throws when it is not a real folder once made.
 */
export function mkdirOnce(dir: string): string {
  fs.mkdirSync(dir)
  const id = realFolderId(dir)
  if (id === null) throw new Error(`${dir} is not a folder once made`)
  return id
}
/** Atomic write of a credential file with a restrictive 0o600 mode (POSIX),
 *  creating parent dirs (subsumes the old plain atomicWriteFile). Into a
 *  profile's sign-in folder only once that folder is checked owner-only in
 *  this run (see the owner-only block below); otherwise it throws and writes
 *  nothing. `holdsNoCredential`: the empty object that signs a copy out, which
 *  may always replace what is there. */
function writeCredentialFile(file: string, data: string, opts?: { holdsNoCredential?: boolean }): void {
  mkdirSecure(path.dirname(file))
  if (opts?.holdsNoCredential !== true) guardCredentialFolder(path.dirname(file))
  atomicWriteSecure(file, data, IS_POSIX ? CRED_FILE_MODE : undefined)
  hardenCredentialFile(file)   // rename preserves the tmp's mode; re-assert to be safe
}
/** A profile home's `.claude.json` (the CLI's identity file, which can carry a
 *  token), owner-only on POSIX and, on Windows, only into a home checked
 *  owner-only in this run (as writeCredentialFile). */
function writeProfileHomeIdentity(home: string, data: string | Uint8Array, stillWanted?: () => boolean): boolean {
  mkdirSecure(home)
  guardCredentialFolder(home)
  return atomicWriteSecure(path.join(home, '.claude.json'), data, IS_POSIX ? CRED_FILE_MODE : undefined, stillWanted)
}

/** An account's own settings file here (`<home>/.claude.json`), as text; null when it has none. Throws when it cannot be read. */
export function readProfileSettingsText(id: string): string | null {
  try {
    // UTF-8 only, a byte order mark let go: other bytes throw, so a file that is not JSON is never read as one.
    return new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(path.join(getProfileConfigDir(id), '.claude.json')))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Writes that file as this module writes it (owner only, whole, then renamed), and only while it still holds `was`. False: it changed, and nothing was written. */
export function writeProfileSettingsText(id: string, text: string, was: string | null): boolean {
  return writeProfileHomeIdentity(getProfileConfigDir(id), text, () => readProfileSettingsText(id) === was)
}

// ── Owner-only sign-in folders (Windows) ────────────────────────────────────
// A profile's three sign-in folders -- its home (`<profiles>/<id>`, where the
// CLI keeps its `.claude.json`), the CLI's config folder (`<home>/.claude`,
// where it keeps `.credentials.json`) and the identity copy (`<home>/identity`)
// -- are written into by the app, and a session runs in the profile, only once
// each is made this user's and owner-only and read back by the app's
// owner-only folder rule (owner-only-folders.ts: owner the user; rights exactly
// the user and SYSTEM, passed to what is inside; nothing inherited from above;
// the Administrators group accepted beside them) in this run:
//
//   1. In place: the folder is given the rule and read back, and so is
//      every entry directly inside it (the sign-in files among them): one
//      another account owns is made this user's first (never a sign-in file
//      or a file with more than one name), then each one this user, the
//      Administrators group or SYSTEM owns takes the folder's rights (never a
//      link or a file with more than one name), and the folder passes only
//      when every such entry read back lets no other account in (the home's
//      links to the user's own dot-files are left out while each has more
//      than one name); how many were made this user's is logged. What is
//      deeper is not read: it keeps the rights Windows gives it when the
//      folder's rights are written. A sign-in file that is a link or that
//      another account owns, any other entry (a link among them) still
//      another account's, an entry that cannot be read or put right, or a
//      file with more than one name that is not owner-only refuses it; a
//      link's own rights are not judged, and it is never followed.
//   2. Where that is refused (its owner cannot be made this user, say), a new
//      folder is made beside it by the rule and read back, everything plain in
//      the old one is copied in as new files (each takes the new folder's
//      rights; times kept; links are made again afterwards, not copied), and
//      the new folder is swapped into place: a sign-in file rewritten during
//      the copy -- the folder's own or, for a profile folder, one in the
//      folders inside it -- is copied again first, and the old copy then goes,
//      every such sign-in file first (one newer than the copy in place is
//      carried in, never dropped). A failure at any step undoes that step and
//      falls to 3. The copy is complete before the swap begins, so a swap a
//      quit interrupted is settled by the next check. Once swapped in, the
//      new folder is read again with what it holds; if that read refuses it,
//      it stays in place (the old copy goes), no sign-in is written to it and
//      its account is refused as in 3.
//   3. Otherwise nothing is written there, a launch is refused with
//      CREDENTIAL_FOLDER_REFUSAL, the folder and what it holds stay exactly as
//      they were, and one log line says why, in fixed words (never a path).
//
// The check is asynchronous -- one Windows PowerShell call for the folders it
// asks about (where Constrained Language Mode leaves that call no read, the
// same rule with Windows' own programs: owner-only-folders.ts), off the main
// thread: at start for every profile, when a profile
// is made, and whenever a write or a launch finds a folder with no verdict for
// what it is now. A verdict, a pass or a refusal, holds for this run while the
// folder stays the same folder (its file identity). A call that gives no read
// at all (it could not run or end) is no verdict and no refusal: nothing is
// made anew, and the folders are asked again (once more at once at start, for
// the home kept ready and by a waiting launch, else by the next write or
// launch, which is told they could not be checked, CREDENTIAL_FOLDER_UNCHECKED). A check whose account
// was removed while it ran leaves nothing in that account's place. The write
// and launch paths are synchronous and only READ the verdict: with none yet
// they write nothing and refuse with CREDENTIAL_FOLDER_PENDING (the check
// they start then lets a retry through). A new profile takes a home already
// made and checked (one is kept ready in the profiles folder), so its first
// sign-in is written at once. The main process turns the rule on at start
// (startOwnerOnlyCredentialFolders), and what launches in a profile, launches
// naming no account (it runs on the primary one) or lists the profiles at
// start waits for the start's profile steps too (startProfileStepsSettled,
// startProfileStepsPending). POSIX keeps its 0700 folders and the rule is off
// there.

/** What a launch or a write is told when step 3 refused a folder. The remedy
 *  is the known issue's (app-knowledge.ts): the owner of the resources folder
 *  AND of everything in it (2.1.1-beta.3, F7: owning the top folder alone
 *  leaves the folders inside it as they were). */
export const CREDENTIAL_FOLDER_REFUSAL =
  "Windows did not let the app make this account's sign-in folders readable by you alone, so nothing was written there " +
  "and the account cannot be used until they are. Make your Windows user the owner of the app's resources folder (the folder chosen for its data when it was set up) " +
  'and of everything in it, or move that folder to an NTFS disk, then restart the app.'
/** What a launch or a write is told while its folders have no verdict yet. */
export const CREDENTIAL_FOLDER_PENDING =
  "The app is still checking that this account's sign-in folders are readable by you alone. Try again in a moment."
/** What a launch or a write is told when the last check of its folders gave no read (it could not run or end). */
export const CREDENTIAL_FOLDER_UNCHECKED =
  "The app could not check this account's sign-in folders just now, so nothing was written there. " +
  'Try again in a moment; if this keeps happening, restart the app.'
/** The sign-in folders inside a profile home. */
const SIGN_IN_FOLDER_NAMES = ['.claude', 'identity'] as const
/** The sign-in files: an old copy's go first, and are the ones copied again. */
const CREDENTIAL_FILE_NAMES = ['.credentials.json', '.claude.json']
const STAGED_SUFFIX = '.owner-only-new'
const ASIDE_SUFFIX = '.owner-only-old'
/** The checked home kept ready for the next new profile (never a profile id). */
const READY_HOME_NAME = '.owner-only-ready'
/** How much a remade folder carries over. */
const CARRY_MAX_ENTRIES = 20_000
const CARRY_MAX_BYTES = 256 * 1024 * 1024

type CredentialFolderRule = (dirs: readonly string[]) => Promise<OwnerOnlyFolderResult[]> | OwnerOnlyFolderResult[]
let enabledCredentialFolderRule: CredentialFolderRule | null = null
let credentialFolderRuleForTest: CredentialFolderRule | null = null
let credentialFolderRenameForTest: ((from: string, to: string) => void) | null = null
/** This run's verdicts: a folder's key -> its file identity then, and whether it passed. */
const credentialFolderVerdicts = new Map<string, { id: string; ok: boolean }>()
/** Checks running: a home's key -> the check that will give its folders a verdict. */
const credentialFolderChecks = new Map<string, Promise<void>>()
/** Homes whose last check gave no read for some folder: a home's key. */
const credentialChecksUnanswered = new Set<string>()
/** Profile homes removed this run: a home's key, recorded before the folder
 *  goes (removeProfileFolder). A check that began before the removal has the
 *  rule make the missing home again, and the folder it makes can report the
 *  file identity of the one removed (ext4 gives a freed inode number to the
 *  next folder made), so a removal is recorded here, never inferred from the
 *  identity alone. A key leaves when makeProfileHome makes a home there: a
 *  home just made is a new account's, not the removed one's (an id is new
 *  each time, so in practice none leaves). One short string per account
 *  removed this run; a listed account's home is never dropped whatever is
 *  recorded here (profileRemoved). */
const removedProfileHomes = new Set<string>()
let readyHomeCheck: Promise<void> | null = null
/** The start's profile steps while they are still to run. */
let startStepsPending: Promise<void> | null = null

/** The app's own rule for the sign-in folders (Windows): each folder made
 *  owner-only and read back with what is inside it, the home mirror's links
 *  to the user's own files left out of that read (homeMirrorLinks). */
const signInFolderRule: CredentialFolderRule = (dirs) => secureSignInFoldersWindows(dirs, homeMirrorLinks(dirs))

/** The home mirror's links to the user's own files (mirrorRealHome) in each
 *  profile home among `dirs`, by full path: the real home's dot-files, but
 *  never the private or sign-in ones. The rule leaves each out of its read of
 *  what is inside that home while it is a file with more than one name, so
 *  that read never resets the user's real files: they keep their own entries
 *  (what the home's own rights pass on still reaches them, as it reaches any
 *  file in the home; a copy made where a link could not be is the profile's
 *  own, and is read). Best-effort: none when the real home cannot be read. */
function homeMirrorLinks(dirs: readonly string[]): string[] {
  const homes = dirs.filter((d) => isProfileHome(d))
  if (homes.length === 0) return []
  let names: string[]
  try {
    names = fs.readdirSync(realHomeDir(), { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.startsWith('.') && !HOME_PRIVATE.has(e.name) && !CREDENTIAL_FILE_NAMES.includes(e.name))
      .map((e) => e.name)
  } catch { return [] }
  return homes.flatMap((home) => names.map((name) => path.join(home, name)))
}

/** Start (main process): turns the owner-only rule on for the sign-in folders
 *  (Windows), checks every profile's folders, THEN runs `steps` -- the
 *  start's profile steps that write a sign-in. The steps run once the check
 *  has ended, whatever it found: each write reads its own folder's verdict.
 *  The home kept ready for the next new profile is made and checked before
 *  the steps only when they may make an account (startStepsMayMakeAccount:
 *  the first-run capture writes the first account's sign-in into it), and
 *  otherwise once they have run, so what waits for the steps (a tab started
 *  at start, the account list) never waits for a check it does not use: on
 *  the GitHub Windows runner that check's Windows PowerShell call took 8.4 s
 *  and, in run 46028075097, ran to its 30 s limit and was asked once more,
 *  and the Snap check's first Claude Code tab, started on no account, waited
 *  for it. `rule` is the app's own owner-only rule unless a test brings one. */
export async function startOwnerOnlyCredentialFolders(
  steps: () => void | Promise<void>,
  rule: CredentialFolderRule = signInFolderRule,
): Promise<void> {
  enabledCredentialFolderRule = rule
  let settle!: () => void
  const settled = new Promise<void>((resolve) => { settle = resolve })
  startStepsPending = settled
  let readyAfterSteps: CredentialFolderRule | null = null
  try {
    try { readyAfterSteps = await checkFoldersBeforeSteps() } catch { /* no verdict: every write refuses as pending */ }
    await steps()
  } finally {
    if (startStepsPending === settled) startStepsPending = null
    settle()
    // Started after the wait has settled, so nothing waits for it; kept only
    // so a test can wait for it to end (_readyHomeAfterStepsSettledForTest).
    if (readyAfterSteps) {
      const after = readyAfterSteps
      const run = (async () => { try { await prepareReadyHome(after) } catch { /* no home ready: a new profile is checked after it is made */ } })()
      readyHomeAfterSteps = run
      void run.then(() => { if (readyHomeAfterSteps === run) readyHomeAfterSteps = null })
    }
  }
}

/** The start's checks before its profile steps: every listed profile's
 *  sign-in folders, and the ready home too when the steps may make an
 *  account. Answers the rule to check the ready home with after the steps,
 *  or null (no rule on, or the ready home already checked). An async
 *  function, so the steps always run after the start call has returned, also
 *  with no rule on (macOS, Linux), as they did when the start awaited the
 *  check of every profile and the ready home in one call
 *  (_checkEveryProfileCredentialFoldersForTest now). */
async function checkFoldersBeforeSteps(): Promise<CredentialFolderRule | null> {
  const active = credentialFolderRule()
  if (!active) return null
  await checkListedProfileHomes(active)
  if (startStepsMayMakeAccount()) { await prepareReadyHome(active); return null }
  return active
}

/** The start's check of the ready home made after its profile steps, while it runs. */
let readyHomeAfterSteps: Promise<void> | null = null

/** Test seam: resolves once the start's check of the ready home that runs
 *  after its profile steps has ended; at once when none runs. Never rejects.
 *  A suite whose next test reads every Windows PowerShell call waits for it,
 *  so none of that check's calls is read as the next test's. */
export function _readyHomeAfterStepsSettledForTest(): Promise<void> {
  return readyHomeAfterSteps ?? Promise.resolve()
}

/** Whether the start's profile steps may make an account: the first-run
 *  capture (first-run-accounts.ts runFirstRunCapture) makes one only when the
 *  account list reads, names no primary account (the first entry marked
 *  primary has an id, read as the capture reads it), and this computer's own
 *  sign-in names an account (readOwnSignIn, as captureGlobalLogin reads it).
 *  A list that does not read counts as may, so the home is made ready first
 *  as before: the capture then does nothing, so this only keeps the older,
 *  slower order for that rare start. */
function startStepsMayMakeAccount(): boolean {
  const top = readProfilesFile()
  if (!top) return true
  if (top.profiles.filter(isProfileRecord).find((p) => p.isPrimary)?.id) return false
  return readOwnSignIn() !== null
}

/** Every listed profile's sign-in folders checked (those without a verdict). */
async function checkListedProfileHomes(rule: CredentialFolderRule): Promise<void> {
  const homes: string[] = []
  try { for (const p of listProfiles()) if (isValidProfileId(p.id)) homes.push(getProfileConfigDir(p.id)) } catch { /* none listed */ }
  await checkHomesAnswering(homes, rule)
}

/** Resolves once the start's profile steps have run (or failed); at once when
 *  none are pending (the start never ran, or they are done). Never rejects.
 *  The steps make the first account from the user's own sign-in and move a
 *  kept sign-in in, so what lists the profiles or launches in one at start
 *  waits for this. */
export function startProfileStepsSettled(): Promise<void> {
  return startStepsPending ?? Promise.resolve()
}

/** Whether the start's profile steps are still to run (or running): a launch
 *  that may wait for them (one that names no account runs on the primary
 *  account the steps may still be making) asks this synchronously first. */
export function startProfileStepsPending(): boolean {
  return startStepsPending !== null
}

/** Test seam: every listed profile's sign-in folders checked (those without
 *  a verdict), then a checked home made ready for the next new profile.
 *  Never rejects. Nothing in the app calls it: the start checks the ready
 *  home after its profile steps when they make no account, and before them
 *  only when they may make one (startOwnerOnlyCredentialFolders), so a start
 *  path wired to this instead would hold a first tab for the ready home
 *  again. The tests that check every profile and the ready home in one call
 *  use it. */
export async function _checkEveryProfileCredentialFoldersForTest(): Promise<void> {
  const rule = credentialFolderRule()
  if (!rule) return
  await checkListedProfileHomes(rule)
  await prepareReadyHome(rule)
}

/** One profile's sign-in folders checked unless they have a verdict this run;
 *  resolves once they do (or the check ended without one, after asking once
 *  more when it gave no read). While the start's profile steps are pending it
 *  waits for them first. Never rejects. A launch that may run asynchronously
 *  waits for this before its synchronous part reads the verdict. */
export function checkProfileCredentialFolders(profileId: string): Promise<void> {
  const steps = startStepsPending
  if (steps) return steps.then(() => checkProfileCredentialFolders(profileId))
  const rule = credentialFolderRule()
  if (!rule || !isValidProfileId(profileId)) return Promise.resolve()
  return checkHomesAnswering([getProfileConfigDir(profileId)], rule)
}

/** Whether a launch in the profile can read a verdict at once: every one of
 *  its sign-in folders has one this run for what it is now (a pass or a
 *  refusal), and the start's profile steps are not pending; always true where
 *  the rule is off. Read only: it never starts a check. A launch that may run
 *  asynchronously awaits checkProfileCredentialFolders first only when this
 *  is false, so its common path stays synchronous up to its start. */
export function profileCredentialFoldersChecked(profileId: string): boolean {
  if (!credentialFolderRule()) return true
  if (startStepsPending) return false
  if (!isValidProfileId(profileId)) return true
  return credentialFoldersOfHome(getProfileConfigDir(profileId)).every((d) => hasVerdict(d) || (realFolderId(d) === null && existsAtAll(d)))
}

/** Test seam: the rule (on any platform; it may answer at once or later) and,
 *  optionally, the rename the swap uses; null puts both back and turns the
 *  app's own rule off. Forgets every verdict. */
export function _setCredentialFolderRuleForTest(rule: CredentialFolderRule | null, rename: ((from: string, to: string) => void) | null = null): void {
  credentialFolderRuleForTest = rule
  credentialFolderRenameForTest = rename
  enabledCredentialFolderRule = null
  credentialFolderVerdicts.clear()
  credentialFolderChecks.clear()
  credentialChecksUnanswered.clear()
  removedProfileHomes.clear()
  readyHomeCheck = null
  startStepsPending = null
}

function credentialFolderRule(): CredentialFolderRule | null {
  if (credentialFolderRuleForTest) return credentialFolderRuleForTest
  return IS_WINDOWS ? enabledCredentialFolderRule : null
}

const CASE_FOLDING_PATHS = IS_WINDOWS || process.platform === 'darwin'
const folderKey = (dir: string): string => { const r = path.resolve(dir); return CASE_FOLDING_PATHS ? lowerAsciiLetters(r) : r }

/** The folder's file identity when it is a real folder (never a link), else null. */
export function realFolderId(dir: string): string | null {
  try {
    const st = fs.lstatSync(dir, { bigint: true })
    return !st.isSymbolicLink() && st.isDirectory() ? `${st.dev}:${st.ino}` : null
  } catch { return null }
}

function existsAtAll(p: string): boolean {
  try { fs.lstatSync(p); return true } catch { return false }
}

/** Whether `dir` is a profile home: a valid profile id directly inside the
 *  profiles folder, compared as the file system compares names (so a path
 *  spelled in another case is still checked). */
function isProfileHome(dir: string): boolean {
  const name = path.basename(dir)
  const id = CASE_FOLDING_PATHS ? lowerAsciiLetters(name) : name
  if (!isValidProfileId(id)) return false
  try { return folderKey(dir) === folderKey(path.join(getProfilesRoot(), id)) } catch { return false }
}

/** Whether `dir` is one of a profile's sign-in folders. */
function isProfileCredentialFolder(dir: string): boolean {
  if (isProfileHome(dir)) return true
  const name = CASE_FOLDING_PATHS ? lowerAsciiLetters(path.basename(dir)) : path.basename(dir)
  return (SIGN_IN_FOLDER_NAMES as readonly string[]).includes(name) && isProfileHome(path.dirname(dir))
}

const homeOfFolder = (dir: string): string => (isProfileHome(dir) ? dir : path.dirname(dir))
/** The profile a sign-in folder belongs to, and the folder's name, for a log line (never a path). */
const profileOfFolder = (dir: string): string => path.basename(homeOfFolder(dir))
const folderLabel = (dir: string): string => (isProfileHome(dir) ? 'profile' : path.basename(dir))

/** A home's three sign-in folders, the home first. */
const signInFoldersOf = (home: string): string[] => [home, ...SIGN_IN_FOLDER_NAMES.map((n) => path.join(home, n))]

/** A profile home's sign-in folders that a launch checks: the home, its
 *  config folder, and its identity folder once there is one. None for any
 *  other home. */
function credentialFoldersOfHome(home: string): string[] {
  if (!isProfileHome(home)) return []
  const identity = path.join(home, 'identity')
  return existsAtAll(identity) ? signInFoldersOf(home) : signInFoldersOf(home).slice(0, 2)
}

/**
 * The verdict this run for each folder, read only (the rule never runs here,
 * so this is safe on any synchronous path). ok:false, with the message to
 * show, when any was refused (or is not a real folder), or when any has no
 * verdict for what it is now -- its check is then started, so a retry passes
 * once it ends (told the folders could not be checked when the last check
 * gave no read). Always ok where the rule is off (POSIX, or before the main
 * process turns it on).
 */
export function credentialFoldersVerdict(dirs: readonly string[]): { ok: true } | { ok: false; message: string } {
  const rule = credentialFolderRule()
  if (!rule) return { ok: true }
  let refused = false
  const unchecked = new Set<string>()
  for (const dir of dirs) {
    const id = realFolderId(dir)
    if (id === null && existsAtAll(dir)) { refused = true; continue }
    const v = id === null ? undefined : credentialFolderVerdicts.get(folderKey(dir))
    if (!v || v.id !== id) { unchecked.add(homeOfFolder(dir)); continue }
    if (!v.ok) refused = true
  }
  if (refused) return { ok: false, message: CREDENTIAL_FOLDER_REFUSAL }
  if (unchecked.size > 0) {
    const unanswered = [...unchecked].some((home) => credentialChecksUnanswered.has(folderKey(home)))
    void checkHomes([...unchecked], rule)
    return { ok: false, message: unanswered ? CREDENTIAL_FOLDER_UNCHECKED : CREDENTIAL_FOLDER_PENDING }
  }
  return { ok: true }
}

/** Throws (nothing written) when `dir` is a profile's sign-in folder without a
 *  passing verdict for what it is now. */
function guardCredentialFolder(dir: string): void {
  if (!isProfileCredentialFolder(dir)) return
  const v = credentialFoldersVerdict([dir])
  if (!v.ok) throw new Error(v.message)
}

function recordVerdict(dir: string, ok: boolean): void {
  credentialFolderVerdicts.set(folderKey(dir), { id: realFolderId(dir) ?? '', ok })
}

/** A folder read back owner-only: its verdict recorded, and the entries
 *  directly inside it that another account owned, which the rule made this
 *  user's (OwnerOnlyFolderResult.takenOver), logged in fixed words. */
function recordPass(dir: string, answers: RuleAnswers): void {
  recordVerdict(dir, true)
  const n = answers.get(dir)?.answer?.takenOver
  if (typeof n === 'number' && Number.isInteger(n) && n > 0) {
    logWarn(`[profiles] ${profileOfFolder(dir)}: ${n} ${n === 1 ? 'entry' : 'entries'} directly inside the ${folderLabel(dir)} folder ${n === 1 ? 'was' : 'were'} another account's and ${n === 1 ? 'is' : 'are'} now this Windows user's, owner-only (none of them a sign-in file)`)
  }
}

function hasVerdict(dir: string): boolean {
  const id = realFolderId(dir)
  return id !== null && credentialFolderVerdicts.get(folderKey(dir))?.id === id
}

/** The homes' folders checked, each home at most once at a time: a home with
 *  a check running waits for that one; one whose folders all have a verdict
 *  is not asked again. Never rejects. */
function checkHomes(homes: readonly string[], rule: CredentialFolderRule): Promise<void> {
  const waits: Promise<void>[] = []
  const fresh = new Map<string, string>()
  for (const home of homes) {
    if (!isProfileHome(home)) continue
    const key = folderKey(home)
    const running = credentialFolderChecks.get(key)
    if (running) { waits.push(running); continue }
    if (fresh.has(key)) continue
    if (signInFoldersOf(home).every((d) => hasVerdict(d))) continue
    fresh.set(key, home)
  }
  if (fresh.size > 0) {
    const run: Promise<void> = checkFolders([...fresh.values()], rule)
      .catch(() => { /* a check that failed leaves no verdict: writes stay pending */ })
      .finally(() => { for (const key of fresh.keys()) if (credentialFolderChecks.get(key) === run) credentialFolderChecks.delete(key) })
    for (const key of fresh.keys()) credentialFolderChecks.set(key, run)
    waits.push(run)
  }
  return Promise.all(waits).then(() => undefined)
}

/** The homes checked, then asked once more where that check gave no read (a
 *  cold Windows PowerShell can run past its bound once). Never rejects. */
async function checkHomesAnswering(homes: readonly string[], rule: CredentialFolderRule): Promise<void> {
  await checkHomes(homes, rule)
  const again = homes.filter((home) => credentialChecksUnanswered.has(folderKey(home)))
  if (again.length > 0) await checkHomes(again, rule)
}

/** The rule's answer for each folder asked, matched by place (none on any
 *  failure), with the folder's file identity when it was asked (null: the
 *  rule was to make it). */
type RuleAnswers = Map<string, { answer: OwnerOnlyFolderResult | undefined; asked: string | null }>
async function askRule(rule: CredentialFolderRule, dirs: readonly string[]): Promise<RuleAnswers> {
  const asked = dirs.map((dir) => realFolderId(dir))
  let answers: unknown
  try { answers = dirs.length > 0 ? await rule(dirs) : [] } catch { answers = [] }
  const out: RuleAnswers = new Map()
  dirs.forEach((dir, i) => { out.set(dir, { answer: Array.isArray(answers) ? answers[i] as OwnerOnlyFolderResult | undefined : undefined, asked: asked[i] }) })
  return out
}

/** Read back owner-only: the answer is for this folder and says so, and the
 *  folder is a real one -- the same one the rule was asked about. */
function passed(dir: string, answers: RuleAnswers): boolean {
  const r = answers.get(dir)
  const id = realFolderId(dir)
  return !!r?.answer && r.answer.ok === true && r.answer.dir === dir && id !== null && (r.asked === null || r.asked === id)
}

/** The rule's read of what is inside this folder failed (an entry gone while
 *  it was read can do that), as against an entry read and judged. */
function insideReadFailed(dir: string, answers: RuleAnswers): boolean {
  const a = answers.get(dir)?.answer
  return !!a && a.ok !== true && OWNER_ONLY_INSIDE_FAILED_REASONS.includes(String(a.detail))
}

/** `dirs` asked once more, as one call, when the read of what is inside any of
 *  them failed (insideReadFailed): a passing condition is not taken for a
 *  refusal and made anew, as a call that gave no read is not
 *  (checkHomesAnswering). Their answers are replaced by the new ones. */
async function askAgainWhereInsideFailed(rule: CredentialFolderRule, dirs: readonly string[], answers: RuleAnswers): Promise<void> {
  if (!dirs.some((d) => insideReadFailed(d, answers))) return
  const again = await askRule(rule, dirs)
  for (const d of dirs) answers.set(d, again.get(d)!)
}

/** The rule gave no read of this folder: no answer for it, an answer for
 *  another folder, or a call that could not run or end. No verdict, never a
 *  refusal: nothing is made anew for it. */
function unread(dir: string, answers: RuleAnswers): boolean {
  const a = answers.get(dir)?.answer
  return !a || a.dir !== dir || a.unread === true
}

/** Whether a profile home's account is no longer listed. A list that cannot
 *  be read never says so. */
function profileRemoved(home: string): boolean {
  const listed = readProfilesStrict()
  if (listed === null) return false
  const key = folderKey(home)
  return !listed.some((p) => {
    const id = (p as { id?: unknown } | null)?.id
    return isValidProfileId(id) && folderKey(getProfileConfigDir(id)) === key
  })
}

/** An account removed while its folders were checked (its removal recorded
 *  in removedProfileHomes, or its home another folder or none now): the folder
 *  now in its home's place, made after the check began (by the check, as the
 *  account's own was removed), goes -- links as links, never followed -- and
 *  nothing there keeps a verdict. */
function dropRemovedProfileHome(home: string): void {
  for (const dir of signInFoldersOf(home)) credentialFolderVerdicts.delete(folderKey(dir))
  credentialChecksUnanswered.delete(folderKey(home))
  if (realFolderId(home) === null) return
  try { safeTeardown(home) } catch {
    logWarn(`[profiles] ${path.basename(home)}: a folder made for an account removed meanwhile could not be removed yet`)
  }
}

/** The rule's refusals in the app's own words: a reason the rule wrote itself
 *  is kept; anything else (an error's text can name a path or a user) is
 *  given as a fixed phrase. */
const LOGGED_REASONS = new Set([
  'no answer', 'the user could not be named', 'its owner is not this user', 'it inherits rights from above',
  'an entry could not be read', 'an inherited entry', 'a deny entry', 'this user lacks full control over it and what is inside',
  'SYSTEM is missing', 'the folder cannot be named safely', 'a name in its path ends in a dot or a space',
  'the answer could not be read', 'the answer does not match what was asked',
  'its owner could not be read', 'it was replaced while it was checked',
  ...OWNER_ONLY_INSIDE_REASONS,
])
function loggedReason(a: { answer: OwnerOnlyFolderResult | undefined } | undefined): string {
  const detail = typeof a?.answer?.detail === 'string' ? a.answer.detail : 'no answer'
  if (LOGGED_REASONS.has(detail)) return detail
  if (/^an entry for S-1-[0-9-]+$/.test(detail)) return 'an entry for another account'
  return 'the rights could not be set or read'
}

/** Homes a check gave no read for: a home's folder key (however the home or a
 *  folder inside it was spelled) -> the home as first named, for its log line. */
type Unanswered = Map<string, string>
function markUnanswered(unanswered: Unanswered, home: string): void {
  const key = folderKey(home)
  if (!unanswered.has(key)) unanswered.set(key, home)
}

/** One check: the folders of each home with no verdict for what they are now
 *  asked in one call (a home before what is inside it), each refusal remade
 *  (step 2) or refused (step 3), every folder inside a remade home asked again
 *  there; then one log line per refused folder. */
async function checkFolders(homes: readonly string[], rule: CredentialFolderRule): Promise<void> {
  const refused: Array<[string, string]> = []
  const unanswered: Unanswered = new Map()
  const checks: Array<{ home: string; homeId: string; set: string[] }> = []
  const ask: string[] = []
  for (const home of homes) {
    for (const dir of signInFoldersOf(home)) {
      try { settleInterruptedRemake(dir) } catch { /* still in the way: its remake says so */ }
    }
    const homeId = realFolderId(home)
    if (homeId === null) {
      // A missing home is not made here; a link or a file is refused as it stands.
      if (existsAtAll(home)) refused.push([home, 'it is a link or not a folder'])
      continue
    }
    const set: string[] = []
    for (const dir of signInFoldersOf(home)) {
      if (realFolderId(dir) === null && existsAtAll(dir)) { refused.push([dir, 'it is a link or not a folder']); continue }
      if (!hasVerdict(dir)) set.push(dir)
    }
    if (set.length === 0) continue
    checks.push({ home, homeId, set })
    ask.push(...set)
  }
  const answers = await askRule(rule, ask)
  const again: string[] = []
  for (const { home, homeId, set } of checks) {
    // The home was removed this run (recorded: the folder made in its place
    // can report the removed one's file identity) or is another folder (or
    // none) now, and its account is not listed: what is in its place was made
    // after the check began.
    if ((removedProfileHomes.has(folderKey(home)) || realFolderId(home) !== homeId) && profileRemoved(home)) { dropRemovedProfileHome(home); continue }
    await askAgainWhereInsideFailed(rule, set, answers)
    for (const dir of set) {
      if (!isProfileHome(dir)) { await settleOne(dir, answers, rule, refused, unanswered); continue }
      if (passed(dir, answers)) { recordPass(dir, answers); clearAside(dir); continue }
      if (unread(dir, answers)) { markUnanswered(unanswered, home); continue }
      const was = realFolderId(dir)
      const made = await remakeOwnerOnly(dir, rule)
      if (made === UNREAD) markUnanswered(unanswered, home)
      else if (made !== null) { recordVerdict(dir, false); refused.push([dir, `${loggedReason(answers.get(dir))}; ${made}`]) }
      // Not made anew: the folders inside it keep their own answers.
      if (realFolderId(dir) === was) continue
      // The home is another folder now (whatever its new read said):
      // everything inside it is a new copy.
      for (const inside of signInFoldersOf(dir).slice(1)) if (realFolderId(inside) !== null) again.push(inside)
      break
    }
  }
  if (again.length > 0) {
    const second = await askRule(rule, again)
    await askAgainWhereInsideFailed(rule, again, second)
    for (const dir of again) await settleOne(dir, second, rule, refused, unanswered)
  }
  for (const { home } of checks) {
    if (unanswered.has(folderKey(home))) credentialChecksUnanswered.add(folderKey(home))
    else credentialChecksUnanswered.delete(folderKey(home))
  }
  for (const [dir, why] of refused) {
    logWarn(`[profiles] ${profileOfFolder(dir)}: the ${folderLabel(dir)} folder could not be made readable by this user alone (${why}); nothing was written to it`)
  }
  for (const home of unanswered.values()) {
    logWarn(`[profiles] ${path.basename(home)}: the sign-in folders could not be checked this time (the check gave no read); nothing was written to them, and the next write or launch checks them again`)
  }
}

/** One folder's verdict from its answer: passed in place, else remade, else
 *  refused; no read (of it, or of the folder made for it) is no verdict. */
async function settleOne(dir: string, answers: RuleAnswers, rule: CredentialFolderRule, refused: Array<[string, string]>, unanswered: Unanswered): Promise<void> {
  if (passed(dir, answers)) { recordPass(dir, answers); clearAside(dir); return }
  if (unread(dir, answers)) { markUnanswered(unanswered, homeOfFolder(dir)); return }
  const made = await remakeOwnerOnly(dir, rule)
  if (made === UNREAD) { markUnanswered(unanswered, homeOfFolder(dir)); return }
  if (made !== null) { recordVerdict(dir, false); refused.push([dir, `${loggedReason(answers.get(dir))}; ${made}`]) }
}

/** The old copy left beside a folder that has just passed (a quit came between
 *  a swap and its clearing): cleared, a newer sign-in file in it carried in. */
function clearAside(dir: string): void {
  const aside = dir + ASIDE_SUFFIX
  if (realFolderId(aside) === null) return
  try { clearOldCopy(aside, dir) } catch { logWarn(`[profiles] ${profileOfFolder(dir)}: the earlier ${folderLabel(dir)} folder could not be removed yet; the next check removes it`) }
}

/** A remade folder's sign-in files, by their path inside it: its own and,
 *  for a profile folder, those of the sign-in folders inside it. */
function signInFilesOf(dir: string): string[] {
  if (!isProfileHome(dir)) return [...CREDENTIAL_FILE_NAMES]
  return [...CREDENTIAL_FILE_NAMES, ...SIGN_IN_FOLDER_NAMES.flatMap((folder) => CREDENTIAL_FILE_NAMES.map((name) => path.join(folder, name)))]
}

/** Whether the folder holding `rel` inside `root` is a real one (or `root`
 *  itself): a sign-in file is never read or removed through a link. */
const inRealFolder = (root: string, rel: string): boolean =>
  path.dirname(rel) === '.' || realFolderId(path.join(root, path.dirname(rel))) !== null

/** The sign-in file an earlier version kept in the identity folder, by its path
 *  inside `dir` (null: `dir` holds no identity folder). The app keeps none, so an
 *  old folder's is removed with it and never carried back. */
function copyNotCarried(dir: string): string | null {
  if (isProfileHome(dir)) return path.join('identity', '.credentials.json')
  return folderLabel(dir) === 'identity' ? '.credentials.json' : null
}

/** The old folder's copy after a swap: every sign-in file in it first (the
 *  folder's own and, for a profile folder, those of the folders inside it) --
 *  one newer than the copy now in place is carried into the place first, so a
 *  sign-in is never lost (copyNotCarried's excepted) -- so none is left in it
 *  should the rest not go; then the rest (links removed as links, never followed). */
function clearOldCopy(aside: string, dir: string): void {
  const notCarried = copyNotCarried(dir)
  for (const rel of signInFilesOf(dir)) {
    if (!inRealFolder(aside, rel)) continue
    const old = path.join(aside, rel)
    let st: fs.Stats
    try { st = fs.lstatSync(old) } catch { continue }
    if (st.isFile() && rel !== notCarried) {
      if (!inRealFolder(dir, rel)) throw new Error('the folder for the sign-in in place is not a folder')
      const cur = path.join(dir, rel)
      let now: fs.Stats | null = null
      try { now = fs.lstatSync(cur) } catch { now = null }
      if (now && !now.isFile()) throw new Error('the sign-in in place is not a file')
      if (!now || st.mtimeMs > now.mtimeMs) {
        fs.writeFileSync(cur, fs.readFileSync(old), IS_POSIX ? { mode: CRED_FILE_MODE } : {})
        fs.utimesSync(cur, st.atime, st.mtime)
      }
    }
    fs.rmSync(old, { force: true })
  }
  safeTeardown(aside)
}

/** What an earlier remake that a quit interrupted left beside `dir`: between
 *  the two renames the new folder (its copy complete) goes into place, else the
 *  old one goes back, either without the identity folder's sign-in file, which
 *  the app no longer keeps; a new folder never swapped in goes. An old copy
 *  beside a folder in place is cleared once that folder passes (clearAside).
 *  Throws when it cannot settle. */
function settleInterruptedRemake(dir: string): void {
  const staged = dir + STAGED_SUFFIX
  const aside = dir + ASIDE_SUFFIX
  if (realFolderId(aside) !== null && !existsAtAll(dir)) {
    fs.renameSync(realFolderId(staged) !== null ? staged : aside, dir)
    removeProfileIdentityCredentials(profileOfFolder(dir), { quiet: true })
  }
  if (realFolderId(staged) !== null && realFolderId(dir) !== null) safeTeardown(staged)
}

/** Every plain file and folder below `from` copied into `to` as new files and
 *  folders, so each takes `to`'s rights; links and special files are left out
 *  (the profile's links are made again after the swap). Times kept. Bounded;
 *  throws past the bound or on any failure. Answers the size and time, as
 *  copied, of each file in `track` (paths inside `from`). */
async function carryFolder(from: string, to: string, budget: { entries: number; bytes: number }, track: readonly string[], stamps = new Map<string, string>(), rel = ''): Promise<Map<string, string>> {
  for (const name of await fs.promises.readdir(from)) {
    if (--budget.entries < 0) throw new Error('more than the app carries over')
    const src = path.join(from, name)
    const dest = path.join(to, name)
    const inside = rel ? path.join(rel, name) : name
    const st = await fs.promises.lstat(src)
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) {
      await fs.promises.mkdir(dest)
      await carryFolder(src, dest, budget, track, stamps, inside)
    } else if (st.isFile()) {
      budget.bytes -= st.size
      if (budget.bytes < 0) throw new Error('more than the app carries over')
      await fs.promises.writeFile(dest, await fs.promises.readFile(src), { flag: 'wx', ...(IS_POSIX ? { mode: CRED_FILE_MODE } : {}) })
      await fs.promises.utimes(dest, st.atime, st.mtime)
      if (track.includes(inside)) stamps.set(inside, `${st.size}:${st.mtimeMs}`)
    }
  }
  return stamps
}

/** After the old folder moved aside: each sign-in file (`files`, paths inside
 *  it) that changed there while the copy ran (rewritten, made or removed) is
 *  copied again, so the folder that goes into place holds it as it is now. */
function recarrySignInFiles(aside: string, staged: string, stamps: Map<string, string>, files: readonly string[]): void {
  for (const rel of files) {
    const old = path.join(aside, rel)
    const dest = path.join(staged, rel)
    let st: fs.Stats | null = null
    if (inRealFolder(aside, rel)) { try { st = fs.lstatSync(old) } catch { st = null } }
    if (!st || !st.isFile()) {
      if (stamps.has(rel)) fs.rmSync(dest, { force: true })
      continue
    }
    if (stamps.get(rel) === `${st.size}:${st.mtimeMs}`) continue
    // A sign-in folder made inside the old one during the copy is made in the new one too.
    if (!existsAtAll(path.dirname(dest))) fs.mkdirSync(path.dirname(dest))
    fs.writeFileSync(dest, fs.readFileSync(old), IS_POSIX ? { mode: CRED_FILE_MODE } : {})
    fs.utimesSync(dest, st.atime, st.mtime)
  }
}

/** A home's or its config folder's links made again after a remake: the
 *  config folder's shared folders and, for a home, the mirror of the real
 *  home. Best-effort: the next launch's setup makes them too. */
function relinkAfterRemake(dir: string): void {
  if (folderLabel(dir) === 'identity') return
  const home = homeOfFolder(dir)
  try {
    const claudeDir = path.join(home, '.claude')
    if (realFolderId(claudeDir) !== null) linkSharedDirs(claudeDir)
    if (dir === home) mirrorRealHome(home)
  } catch {
    logWarn(`[profiles] ${profileOfFolder(dir)}: the account's shared folders could not be linked again yet; its next launch links them`)
  }
}

/** remakeOwnerOnly's answer when the rule gave no read of the new folder. */
const UNREAD = Symbol('unread')

/** Step 2 for one folder the rule refused in place. Null when the new folder
 *  is in place and checked (its verdict recorded); UNREAD (no verdict) when
 *  the rule gave no read of the new folder; else why not. Every step before
 *  the swap is undone unless null. Once swapped in, the new folder is asked
 *  about again with what it now holds (the copy, its sign-in files and its
 *  links): it passes only when that read holds; a refusal is recorded, and
 *  no read leaves it without a verdict. The old copy goes either way: the
 *  new folder holds everything it held. */
async function remakeOwnerOnly(dir: string, rule: CredentialFolderRule): Promise<string | null | typeof UNREAD> {
  if (realFolderId(dir) === null) return 'it is missing'
  const staged = dir + STAGED_SUFFIX
  const aside = dir + ASIDE_SUFFIX
  if (existsAtAll(staged) || existsAtAll(aside)) return 'a folder from an earlier attempt is in the way'
  const stagedAnswers = await askRule(rule, [staged])
  const stagedId = realFolderId(staged)
  if (stagedId === null || !passed(staged, stagedAnswers)) {
    try { if (stagedId !== null) safeTeardown(staged) } catch { /* settled by the next check */ }
    return unread(staged, stagedAnswers) ? UNREAD : 'a new folder could not be made owner-only'
  }
  const files = signInFilesOf(dir)
  let stamps: Map<string, string>
  try {
    stamps = await carryFolder(dir, staged, { entries: CARRY_MAX_ENTRIES, bytes: CARRY_MAX_BYTES }, files)
  } catch {
    try { safeTeardown(staged) } catch { /* settled by the next check */ }
    return 'what it holds could not be copied'
  }
  // From here to the swap nothing waits: no other step of the app runs in
  // between. The read of the new folder once it is in place does wait; the
  // old copy is cleared when that read is done, whatever it says.
  const rename = credentialFolderRenameForTest ?? fs.renameSync
  try {
    rename(dir, aside)
  } catch {
    try { safeTeardown(staged) } catch { /* settled by the next check */ }
    return 'it is in use'
  }
  try {
    recarrySignInFiles(aside, staged, stamps, files)
  } catch {
    try { rename(aside, dir) } catch { /* the next check puts it back */ }
    try { if (realFolderId(dir) !== null) safeTeardown(staged) } catch { /* settled by the next check */ }
    return 'a sign-in file changed during the copy and could not be copied again'
  }
  try {
    rename(staged, dir)
  } catch {
    try { rename(aside, dir) } catch { /* the next check puts it back */ }
    try { if (realFolderId(dir) !== null) safeTeardown(staged) } catch { /* settled by the next check */ }
    return 'the new folder could not be put in its place'
  }
  if (realFolderId(dir) !== stagedId) return 'the new folder could not be put in its place'
  relinkAfterRemake(dir)
  const answers = await askRule(rule, [dir])
  await askAgainWhereInsideFailed(rule, [dir], answers)
  const ok = passed(dir, answers) && realFolderId(dir) === stagedId
  if (ok) recordPass(dir, answers)
  else if (!unread(dir, answers)) recordVerdict(dir, false)
  clearAside(dir)
  if (ok) return null
  return unread(dir, answers) ? UNREAD : 'the new folder did not read back owner-only with what it holds'
}

/** The checked home kept ready for the next new profile: made by the rule with
 *  its two sign-in folders, all read back owner-only. One at a time; one this
 *  run has not read back owner-only (an earlier run's, or one found already
 *  there) is taken away first and made anew; one whose check gave no read is
 *  asked once more; a refused one goes. */
function readyHomePath(): string { return path.join(getProfilesRoot(), READY_HOME_NAME) }

/** A ready home holds only its two sign-in folders, both empty real folders. */
function readyHomeIsEmpty(ready: string): boolean {
  try {
    if (realFolderId(ready) === null) return false
    const names = fs.readdirSync(ready)
    return names.every((n) => (SIGN_IN_FOLDER_NAMES as readonly string[]).includes(n) && realFolderId(path.join(ready, n)) !== null && fs.readdirSync(path.join(ready, n)).length === 0)
  } catch { return false }
}

function prepareReadyHome(rule: CredentialFolderRule): Promise<void> {
  const ready = readyHomePath()
  if (signInFoldersOf(ready).every((d) => hasVerdict(d) && credentialFolderVerdicts.get(folderKey(d))?.ok === true) && readyHomeIsEmpty(ready)) return Promise.resolve()
  if (readyHomeCheck) return readyHomeCheck
  const run: Promise<void> = (async () => {
    fs.mkdirSync(getProfilesRoot(), { recursive: true })
    // Whatever is there has no passing verdict from this run (see the early
    // answer above), so the rule makes the home anew rather than taking over
    // a folder it did not make. A link or a file is left as it is: no home
    // is ready.
    if (existsAtAll(ready)) {
      if (realFolderId(ready) === null) return
      for (const d of signInFoldersOf(ready)) credentialFolderVerdicts.delete(folderKey(d))
      safeTeardown(ready)
    }
    const set = signInFoldersOf(ready)
    let answers = await askRule(rule, set)
    // A call that gave no read is no refusal: asked once more at once, as a
    // profile's folders are (checkHomesAnswering). On a first run this is the
    // run's first, coldest call, and the first account is made in this home.
    if (set.some((d) => unread(d, answers))) answers = await askRule(rule, set)
    if (set.every((d) => passed(d, answers))) { for (const d of set) recordVerdict(d, true); return }
    if (realFolderId(ready) !== null) safeTeardown(ready)
  })().catch(() => { /* no home ready: a new profile is checked after it is made */ })
    .finally(() => { if (readyHomeCheck === run) readyHomeCheck = null })
  readyHomeCheck = run
  return run
}

/** A new profile's home taken from the ready one (Windows, rule on): renamed
 *  into place, its folders keeping the verdicts they were checked with. False
 *  when none is ready. */
function takeReadyHome(home: string): boolean {
  if (!credentialFolderRule()) return false
  const ready = readyHomePath()
  const from = signInFoldersOf(ready)
  const ids = from.map((d) => realFolderId(d))
  if (!from.every((d, i) => ids[i] !== null && credentialFolderVerdicts.get(folderKey(d))?.id === ids[i] && credentialFolderVerdicts.get(folderKey(d))?.ok === true)) return false
  if (!readyHomeIsEmpty(ready) || existsAtAll(home)) return false
  try { fs.renameSync(ready, home) } catch { return false }
  for (const d of from) credentialFolderVerdicts.delete(folderKey(d))
  signInFoldersOf(home).forEach((d, i) => { if (realFolderId(d) === ids[i]) credentialFolderVerdicts.set(folderKey(d), { id: ids[i]!, ok: true }) })
  return true
}

function profilesMetaFile(): string { return path.join(getProfilesRoot(), 'profiles.json') }

/** What the user is told when the accounts list did not read: the file's
 *  name, never its path. */
export const PROFILES_UNREADABLE = 'The accounts list (profiles.json) could not be read, so nothing was changed.'

/**
 * profiles.json is there but did not read completely (it could not be opened,
 * is not JSON, or holds no profiles list), so nothing was written.
 *
 * `listProfiles` answers such a read with an empty list, and the three writers
 * (upsertProfile, deleteProfileMeta, setPrimaryProfile) used to save what it
 * gave them: one read that failed while another program held the file, and
 * the next account edit replaced every saved account with the one being
 * edited. The account handlers answer a user's action with its sentence; a
 * start-up step skips its work for that start and logs it.
 */
export class ProfilesUnreadableError extends Error {
  constructor() { super(PROFILES_UNREADABLE) }
}

const isProfileRecord = (v: unknown): v is AccountProfile => !!v && typeof v === 'object' && !Array.isArray(v)

/** profiles.json's top level as it parsed: the list, and every other key. */
type ProfilesFile = Record<string, unknown> & { profiles: unknown[] }

/**
 * The one read of profiles.json, which every reader and writer below goes
 * through: its whole top level, or null when it did not read completely
 * (unreadable, not JSON, no profiles list). No file reads as `whenMissing`,
 * an empty list unless the caller says otherwise (the first write makes the
 * file). A byte-order mark an editor put before the text is passed over. An
 * entry of the list may be anything; only the list itself is checked.
 */
function readProfilesFile(whenMissing: ProfilesFile | null = { profiles: [] }): ProfilesFile | null {
  let raw: string
  try { raw = fs.readFileSync(profilesMetaFile(), 'utf8') } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === 'ENOENT' ? whenMissing : null
  }
  try {
    const parsed = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray((parsed as { profiles?: unknown }).profiles)) return null
    return parsed as ProfilesFile
  } catch { return null }
}

/** The saved accounts, for callers that only READ: the entries of the list
 *  that are profile objects, and a file that did not read completely is an
 *  empty list here. A writer never saves this list back; it edits the file as
 *  `readProfilesFile` gave it, every other entry included. */
export function listProfiles(): AccountProfile[] {
  return (readProfilesFile()?.profiles ?? []).filter(isProfileRecord)
}

/** The file as a write would use it, or ProfilesUnreadableError. A caller
 *  with a step it could not take back (making an account's folder, removing
 *  one) asks this first and hands the answer to its write, so the list is
 *  read once and nothing can stop reading between the step and the write. */
function assertProfilesReadable(): ProfilesFile {
  const top = readProfilesFile()
  if (!top) throw new ProfilesUnreadableError()
  return top
}

/** The one write every edit of the list shares: the list is edited only when
 *  the file read completely (or is not there yet), every other top-level key
 *  and every entry that is not a profile object goes back exactly as it was,
 *  and a file that did not read is left untouched (ProfilesUnreadableError).
 *  `top` is the file a caller already read; the file as written is returned,
 *  for a caller with another edit to make from it. */
function rewriteProfiles(edit: (entries: unknown[]) => unknown[], top: ProfilesFile = assertProfilesReadable()): ProfilesFile {
  const next = { ...top, profiles: edit(top.profiles) }
  const file = profilesMetaFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  atomicWriteSecure(file, JSON.stringify(next, null, 2))
  logNamesChanged()
  return next
}

/** The list with `p` in it. An account that is listed already is replaced
 *  where it stands, so an edit (made inactive or active, renamed, a sign-in
 *  refreshed) never moves it; one that is not listed goes on the end. A second
 *  record with the same id (a hand-edited file) is dropped, so one is left,
 *  at the first one's place. Entries that are not profile objects stay where
 *  they were. */
const withProfile = (p: AccountProfile) => (all: unknown[]): unknown[] => {
  const next: unknown[] = []
  let placed = false
  for (const x of all) {
    if (!(isProfileRecord(x) && x.id === p.id)) next.push(x)
    else if (!placed) { next.push(p); placed = true }
  }
  if (!placed) next.push(p)
  return next
}
const withoutProfile = (id: string) => (all: unknown[]): unknown[] => all.filter((x) => !(isProfileRecord(x) && x.id === id))

/** Write one account's record where it stands (withProfile). 2.1.3-beta.31
 *  (#534): a record whose name changes (a rename, ACCOUNT_PROFILES_RENAME) is
 *  no longer marked `nameIsDefault`: the mark holds only for the name the
 *  app gave the account. */
export function upsertProfile(p: AccountProfile): void {
  rewriteProfiles((entries) => {
    const was = entries.find((x): x is AccountProfile => isProfileRecord(x) && x.id === p.id)
    return withProfile(was && p.nameIsDefault !== undefined && was.name !== p.name ? renamedProfile(p, p.name) : p)(entries)
  })
}
export function deleteProfileMeta(id: string): void { rewriteProfiles(withoutProfile(id)) }

/** profiles.json read strictly: no file is an empty list, and a file that did
 *  not read completely is null. Never the `[]` listProfiles returns, which a
 *  caller would read as "every account was removed". */
export function readProfilesStrict(): AccountProfile[] | null {
  return (readProfilesFile()?.profiles as AccountProfile[] | undefined) ?? null
}

/** Edit profiles.json in place, and only when it read completely. `edit`
 *  gets copies of the profile OBJECTS and returns whether it changed any;
 *  anything else in the list, and every other key of the file, is written
 *  back exactly as it was. Returns false when there is no file or it could
 *  not be read (nothing is written then). */
export function updateProfilesStrict(edit: (profiles: AccountProfile[]) => boolean): boolean {
  const top = readProfilesFile(null)
  if (!top) return false
  const entries = top.profiles.map((v) => (isProfileRecord(v) ? { ...v } : v))
  if (!edit(entries.filter(isProfileRecord))) return true
  atomicWriteSecure(profilesMetaFile(), JSON.stringify({ ...top, profiles: entries }, null, 2))
  logNamesChanged()
  return true
}

/** The captured-global "primary" account, or null if none is marked yet. */
export function getPrimaryProfileId(): string | null {
  return listProfiles().find((p) => p.isPrimary)?.id ?? null
}

/** Mark exactly one profile as primary (clears the flag on all others). */
export function setPrimaryProfile(id: string): void {
  rewriteProfiles((all) => all.map((x) => (isProfileRecord(x) ? { ...x, isPrimary: x.id === id } : x)))
}

/**
 * Resolve the home dir for a HEADLESS claude spawn (Sentinel analysis, insights):
 * preferred profile (when its dir exists) → captured primary → first signed-in
 * profile (else first profile whose dir exists) → null (bare global, single-
 * account installs only). Under capture-all the bare global login is frozen at
 * capture time and never refreshes, so headless runs against it hang at auth /
 * hit stale rate-limit state — hence "never bare-global when profiles exist",
 * the same rule PTY spawns follow. Picking a per-account home when no primary is
 * set is what keeps Sentinel from hanging on a fresh multi-account install where
 * the user never marked a primary. Refreshes the profile's shared links before
 * returning, like the PTY/cloud-agent paths.
 */
export function resolveHeadlessProfileHome(preferredProfileId?: string | null): {
  home: string | null
  profileId: string | null
} {
  // Validate before the join: an invalid id reports "no home", so a crafted
  // preferredProfileId takes the existing fall-back-to-primary branch instead of
  // reaching getProfileConfigDir's throw.
  const homeExists = (pid: string): boolean => isValidProfileId(pid) && fs.existsSync(getProfileConfigDir(pid))
  let id: string | null = null
  if (preferredProfileId && homeExists(preferredProfileId)) {
    id = preferredProfileId
  } else {
    const primary = getPrimaryProfileId()
    if (primary && homeExists(primary)) {
      id = primary
    } else {
      // No chosen/primary account: never fall through to the frozen bare global
      // login when profiles exist. Prefer a signed-in profile (has accountEmail,
      // so it can actually authenticate headlessly), else the first profile that
      // still has a home on disk.
      const existing = listProfiles().filter((p) => homeExists(p.id))
      id = (existing.find((p) => p.accountEmail) ?? existing[0])?.id ?? null
    }
  }
  if (!id) return { home: null, profileId: null }
  try { setupProfileLinks(id) } catch { /* stale links are non-fatal; spawn proceeds */ }
  return { home: getProfileConfigDir(id), profileId: id }
}

/** A new account's folder and shared junctions, and the record for it. The
 *  record is not on the list yet: the caller writes it. */
function makeProfileHome(name?: string): AccountProfile {
  const id = `profile-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
  // The home made here is a new account's, whatever was removed at its path
  // this run: a check never drops it as a removed one (removedProfileHomes).
  removedProfileHomes.delete(folderKey(getProfileConfigDir(id)))
  // Windows: a new profile takes the home kept ready, made and checked
  // owner-only, so its first sign-in can be written at once; without one its
  // folders are checked now (a write before that ends is refused as pending).
  // Either way the next new profile's home is made ready.
  const tookReady = takeReadyHome(getProfileConfigDir(id))
  setupProfileLinks(id)
  const rule = credentialFolderRule()
  if (rule) {
    if (!tookReady) void checkHomes([getProfileConfigDir(id)], rule)
    void prepareReadyHome(rule)
  }
  const trimmed = name?.trim()
  return {
    id,
    // The name given, or none here. An account the user ADDS takes the
    // default name when it is given none (withDefaultName, createProfile and
    // captureDetectedAccount; 2.1.3-beta.31, #534). That reverses the
    // 2026-07-03 request ("no auto-name", the email shown until a name is
    // set): the owner's note of 6 Dec 2026 is the newer word. The user's own
    // sign-in taken in at start (captureGlobalLogin) keeps no name, and so
    // does every account that has none today: its email shows.
    name: trimmed ? trimmed.slice(0, ACCOUNT_NAME_MAX) : '',
    accountEmail: '',
    createdAt: Date.now(),
  }
}

/** The name the app's own accounts take when added with none: their
 *  provider's name (#534), as "Claude Code 10". */
export const PROFILES_PROVIDER_NAME = 'Claude Code'

/**
 * A new account (#534): given no name, or the default name itself unchanged
 * (the Add bar fills it in for the user to replace), it takes the default
 * name, the provider's name and the next number among the accounts listed in
 * `top`, marked `nameIsDefault` so the details bar can ask for a better one.
 * A name of the user's own is kept as it is.
 */
export function withDefaultName(profile: AccountProfile, top: { profiles: unknown[] }): AccountProfile {
  const fallback = defaultAccountName(PROFILES_PROVIDER_NAME, top.profiles.filter(isProfileRecord).map((p) => p.name))
  if (profile.name && profile.name !== fallback) return profile
  return { ...profile, name: fallback, nameIsDefault: true }
}

/** Create a fresh, EMPTY profile dir + shared junctions + metadata. The account
 *  email is filled in later by readProfileAccountEmail once the user runs /login
 *  in a session on this profile (the profile is its home on Windows and Linux;
 *  no CLAUDE_CONFIG_DIR is set). Never copies credentials; never touches the
 *  default ~/.claude. Given no name, it takes the default one (withDefaultName). */
export function createProfile(name?: string): AccountProfile {
  // The list is read before anything is made, and the write uses that read:
  // with a list that cannot be read no folder is made for the account.
  const top = assertProfilesReadable()
  const profile = withDefaultName(makeProfileHome(name), top)
  rewriteProfiles(withProfile(profile), top)
  return profile
}

/** What ACCOUNTS_SET_THROWAWAY writes on an account: a throwaway, with the
 *  day it drops to the free plan when one is entered, or not one. */
export type ThrowawayMark = { throwaway: true; throwawayUntil?: string } | { throwaway: false }

/**
 * Mark one of the app's own accounts a throwaway, with its day, or clear the
 * mark (2.1.3-beta.31, #534), written beside the rename and the active
 * switch: the list read strictly, the account's record replaced where it
 * stands, every other entry and key as it was. A day must be a calendar day
 * (isCalendarDay) and goes only with `throwaway`; clearing the mark clears
 * the day too. Once the day no longer stands (#910, throwawayDayLifted) the
 * applied day is dropped and an account it made inactive is active again, in
 * the same write; one the user made inactive stays so. False when there is no
 * such account (nothing is written); ProfilesUnreadableError when the list
 * cannot be read.
 */
export function setProfileThrowaway(id: string, mark: ThrowawayMark, today: string = localDay(Date.now())): boolean {
  if (!isValidProfileId(id)) return false
  if (mark.throwaway && mark.throwawayUntil !== undefined && !isCalendarDay(mark.throwawayUntil)) return false
  const top = assertProfilesReadable()
  const prof = top.profiles.find((x): x is AccountProfile => isProfileRecord(x) && x.id === id)
  if (!prof) return false
  const { throwaway: _t, throwawayUntil: _u, ...rest } = prof
  const next: AccountProfile = mark.throwaway
    ? { ...rest, throwaway: true, ...(mark.throwawayUntil !== undefined ? { throwawayUntil: mark.throwawayUntil } : {}) }
    : rest
  const lifted = throwawayDayLifted(prof, mark, today)
  if (lifted) delete next.throwawayExpiredOn
  rewriteProfiles(withProfile(lifted && !isAccountActive(prof) ? withActive(next, true) : next), top)
  return true
}

/** Make one of the app's own accounts active where its record stands (#910, a
 *  sign-in to it). True when it was inactive and is active now. One that is
 *  active and whose throwaway day has passed keeps that day as applied, so the
 *  next pass leaves it active; the answer is false, as when there was nothing
 *  to change. ProfilesUnreadableError when the list cannot be read. */
export function makeProfileActive(id: string, today: string = localDay(Date.now())): boolean {
  if (!isValidProfileId(id)) return false
  const top = assertProfilesReadable()
  const prof = top.profiles.find((x): x is AccountProfile => isProfileRecord(x) && x.id === id)
  if (!prof) return false
  const made = !isAccountActive(prof)
  const next = withPassedDayApplied(made ? withActive(prof, true) : prof, today)
  if (next !== prof) rewriteProfiles(withProfile(next), top)
  return made
}

/** The account's record after a rename (#534): the new name, and no longer
 *  marked as the default one (a rename clears `nameIsDefault`). */
export function renamedProfile(prof: AccountProfile, name: string): AccountProfile {
  const { nameIsDefault: _d, ...rest } = prof
  return { ...rest, name }
}


const isWin = process.platform === 'win32'

/** The real user home (parent of the shared ~/.claude). Test-overridable seam. */
function realHomeDir(): string {
  return rootsOverride ? path.dirname(rootsOverride.sharedRoot) : os.homedir()
}

// Home-root entries that stay PRIVATE per account -- never mirrored from the real
// home. The Claude identity (.claude.json) + config dir (.claude) are isolated;
// everything else mirrors the real home so tools behave identically.
const HOME_PRIVATE = new Set(['.claude', '.claude.json'])

/**
 * Union-move the contents of an orphaned REAL dir (inside a fake home) into the
 * app-shared target so nothing is orphaned; the caller then replaces the drained
 * dir with a junction. Reads only from `src` (a fake home) and writes only into
 * `dest` (the shared ~/.claude store) -- NEVER the real home. On a filename
 * collision keeps the LARGER file: a session transcript only grows, so the larger
 * copy is the more complete one and conversation history is never lost.
 */
function mergeTreeInto(src: string, dest: string): void {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(src, { withFileTypes: true }) } catch { return }
  fs.mkdirSync(dest, { recursive: true })
  for (const e of entries) {
    const s = path.join(src, e.name)
    const d = path.join(dest, e.name)
    let st: fs.Stats
    try { st = fs.lstatSync(s) } catch { continue }
    if (st.isSymbolicLink()) continue          // never chase a link out of the fake home
    if (st.isDirectory()) { mergeTreeInto(s, d); continue }
    try {
      let dstat: fs.Stats | null = null
      try { dstat = fs.statSync(d) } catch { /* absent */ }
      if (!dstat) {
        try { fs.renameSync(s, d) }             // fast move (same volume)
        catch { fs.copyFileSync(s, d); fs.rmSync(s, { force: true }) } // cross-volume
      } else if (st.size > dstat.size) {
        fs.rmSync(d, { force: true })
        try { fs.renameSync(s, d) } catch { fs.copyFileSync(s, d); fs.rmSync(s, { force: true }) }
      } else {
        fs.rmSync(s, { force: true })           // dest is >= complete; drop the dominated dup
      }
    } catch { /* leave un-drained; removeTreeIfDrained preserves it and skips junctioning */ }
  }
}

/**
 * Remove `dir` (a drained fake-home dir) bottom-up. Returns true only if the whole
 * tree was empty/removed; if any file survived the merge (e.g. a cross-volume copy
 * failed), it is LEFT in place and false is returned so the caller does NOT junction
 * over it -- preserving data beats establishing the junction (retried next spawn).
 */
function removeTreeIfDrained(dir: string): boolean {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return true }
  let drained = true
  for (const e of entries) {
    const full = path.join(dir, e.name)
    let st: fs.Stats
    try { st = fs.lstatSync(full) } catch { drained = false; continue }
    if (st.isDirectory() && !st.isSymbolicLink()) {
      if (!removeTreeIfDrained(full)) drained = false
    } else {
      drained = false                           // a leftover file/link -> preserve, not drained
    }
  }
  if (drained) { try { fs.rmdirSync(dir) } catch { drained = false } }
  return drained
}

/**
 * Point `link` at `target` as a junction/symlink. `link` is ALWAYS inside a fake
 * home; we only replace our own link there, never the target.
 *
 * `mergeOrphans` (used for the shared `projects` store): if `link` is a pre-existing
 * REAL directory -- e.g. Claude wrote transcripts there before the junction was ever
 * established, orphaning them from every other account (#131) -- union-merge its
 * contents into the shared `target` first, then junction. A non-empty real dir would
 * otherwise block symlinkSync (EEXIST) forever, and those sessions would never be
 * discoverable cross-account. If the dir can't be fully drained, we skip junctioning
 * this pass rather than lose data.
 */
function ensureLink(target: string, link: string, mergeOrphans = false): void {
  // A junction/symlink pointing at ITSELF is catastrophic: it is an ELOOP that
  // wedges every traversal INTO `link` -- Claude's memory/projects recall, the
  // shared agents/skills/commands/plugins config, `--continue`/resume reading a
  // transcript. It arises when `sharedRoot()` resolves to the profile's OWN
  // `.claude` -- i.e. os.homedir() read a REDIRECTED profile USERPROFILE rather
  // than the real home (CCC spawns child sessions with USERPROFILE=<profileDir>,
  // so any junction (re)built under that env self-references). Refuse it and
  // leave any existing (correct) link untouched -- deleting a good junction to
  // plant a self-referential one is strictly worse (adversarial review,
  // 2026-08-18; the field incident that wedged one profile's memory recall).
  if (isSelfReferentialLink(target, link)) {
    logWarn(`[profiles] refusing to create a self-referential junction at ${link} (target resolves to the link itself) -- the shared root resolved to a profile home; leaving the existing entry intact`)
    return
  }
  // Replace any existing entry at `link` (safely: never recurse a junction).
  try {
    const st = fs.lstatSync(link)
    if (st.isSymbolicLink()) { try { fs.rmdirSync(link) } catch { fs.unlinkSync(link) } }
    else if (st.isDirectory()) {
      if (mergeOrphans) {
        mergeTreeInto(link, target)
        if (!removeTreeIfDrained(link)) return  // couldn't drain -> preserve data, don't junction
      } else {
        fs.rmdirSync(link) // only if empty; a real dir we created
      }
    }
    else fs.unlinkSync(link)
  // NOTE (non-merge path): a pre-existing REAL non-empty dir at `link` throws ENOTEMPTY
  // here (swallowed) then EEXIST at symlinkSync. That is safe (rmdirSync never deletes
  // non-empty dirs). The `projects` junction passes mergeOrphans=true to recover instead.
  } catch { /* not present */ }
  fs.mkdirSync(path.dirname(link), { recursive: true })
  fs.symlinkSync(target, link, isWin ? 'junction' : 'dir')
}

/** Hard-link a FILE from the real home into the fake home (same data, no admin
 *  on Windows). `link` is ALWAYS inside the fake home; we only replace our own
 *  link/file there, never the target. Cross-volume falls back to a copy. */
function ensureHardLink(target: string, link: string): void {
  try {
    const st = fs.lstatSync(link)
    if (st.isSymbolicLink()) { try { fs.rmdirSync(link) } catch { fs.unlinkSync(link) } }
    else if (st.isDirectory()) return // never clobber a real dir with a file link
    else fs.unlinkSync(link)
  } catch { /* not present */ }
  try {
    fs.linkSync(target, link)
  } catch {
    // Different volume / permission: a one-way copy is a safe best-effort fallback.
    try { fs.copyFileSync(target, link) } catch { /* skip this entry */ }
  }
}

/** Whether an entry of the real home belongs in an account home: a dot entry (that is where tools keep their settings)
 *  that is not one of Claude's private two, and not a file a program left there when a write of its own did not finish
 *  (2.1.3-beta.43: each would be linked, or across drives copied, into every account home). */
export function mirrorsHomeEntry(name: string): boolean {
  return name.startsWith('.') && !HOME_PRIVATE.has(name) && !homeLeftoverNames().some((re) => re.test(name))
}

/**
 * Mirror every DOT-entry of the real home into the fake home so git, ssh, npm,
 * gh and friends resolve to the real config: directories via junctions, files
 * via hard links. Skips the private Claude files. SAFETY: only ever writes UNDER
 * `home`; refuses to run if `home` resolves to the real home; best-effort per
 * entry so one bad item never aborts the spawn.
 */
function mirrorRealHome(home: string): void {
  const real = realHomeDir()
  if (path.resolve(home) === path.resolve(real)) return // never mirror onto self
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(real, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (!mirrorsHomeEntry(e.name)) continue
    const target = path.join(real, e.name)
    const link = path.join(home, e.name)
    try {
      const st = fs.lstatSync(target)
      if (st.isDirectory()) ensureLink(target, link)
      else if (st.isFile()) ensureHardLink(target, link)
      // symlinks / special files at the real root are skipped (don't chain links)
    } catch { /* best-effort: skip entries we can't stat or link */ }
  }
}

/** Remove OLD-layout direct junctions (`<home>/<sharedName>`) left by the prior
 *  CLAUDE_CONFIG_DIR model so they don't linger beside the new `.claude/` ones.
 *  Removes LINKS only -- never their targets. */
function migrateOldLayout(home: string): void {
  for (const name of SHARED_DIR_NAMES) {
    const p = path.join(home, name)
    try {
      if (fs.lstatSync(p).isSymbolicLink()) { try { fs.rmdirSync(p) } catch { fs.unlinkSync(p) } }
    } catch { /* absent */ }
  }
}

/**
 * Inner: build the shared-junction structure + dot-entry mirror inside a given
 * home dir. Extracted so both profile homes and session homes can reuse the same
 * logic without duplicating it. NEVER touches the real home.
 */
/** Read a UTF-8 file, or null if it is absent/unreadable. */
function readTextOrNull(p: string): string | null {
  try { return fs.readFileSync(p, 'utf8') } catch { return null }
}

const CLAUDEMD_HEADER =
  '<!-- Generated by AI Code Conductor from ~/.claude/CLAUDE.md' +
  ' (+ this profile\'s CLAUDE.overlay.md). Do not edit here; edit the source. -->'
const CLAUDEMD_OVERLAY_SEP = '---\n\n<!-- Account overlay (CLAUDE.overlay.md) -->'

/**
 * Generate `<profile>/.claude/CLAUDE.md` (#170).
 *
 * Claude Code reads USER-SCOPE instructions from `<home>/.claude/CLAUDE.md`, and
 * a CCC session runs with `USERPROFILE=<profileDir>`, so that resolves into this
 * private dir — which nothing populated. Sessions therefore got NO user-scope
 * instructions, appearing to work only when the cwd happened to sit under a
 * project-scope CLAUDE.md. Build it from the shared `~/.claude/CLAUDE.md` plus an
 * optional per-profile `CLAUDE.overlay.md`, rewritten on every spawn (this
 * function is idempotent and re-runs per spawn) so shared edits always propagate.
 *
 * Two hazards drive the shape:
 *   - The existing on-disk entry may be a HARDLINK to the real `~/.claude/CLAUDE.md`
 *     (created outside CCC). Writing through it corrupts the real file for every
 *     account, so we `rm` first to break the link, then write a fresh file.
 *   - Absent shared file AND absent overlay is normal — never create an empty
 *     file; leave whatever is there untouched.
 */
function writeUserScopeClaudeMd(claudeDir: string, shared: string): void {
  const dest = path.join(claudeDir, 'CLAUDE.md')
  const sharedSrc = path.join(shared, 'CLAUDE.md')
  // SELF-REFERENCE GUARD (mirrors ensureLink's, for the same reachable case).
  // buildHomeLinks runs on every spawn, and a CCC session sets
  // USERPROFILE=<profileDir>, so sharedRoot() can resolve to THIS
  // <profileDir>/.claude — making the shared source and the dest one file.
  // Without this, each spawn read the file and rewrote it wrapping a fresh header
  // around the entire prior content, growing it without bound. (#170)
  if (samePath(dest, sharedSrc)) return

  const sharedText = readTextOrNull(sharedSrc)
  const overlayText = readTextOrNull(path.join(claudeDir, 'CLAUDE.overlay.md'))
  if (sharedText === null && overlayText === null) {
    // Both sources gone: remove a file WE generated so a deleted shared
    // CLAUDE.md stops being served — but only ours. A hand-authored file (no
    // generated header) is left alone.
    const existing = readTextOrNull(dest)
    if (existing !== null && existing.startsWith(CLAUDEMD_HEADER)) {
      try { fs.rmSync(dest, { force: true }) } catch { /* ignore */ }
    }
    return
  }

  const parts = [CLAUDEMD_HEADER]
  if (sharedText !== null) parts.push(sharedText.trimEnd())
  if (overlayText !== null) parts.push(CLAUDEMD_OVERLAY_SEP, overlayText.trimEnd())
  const next = parts.join('\n\n') + '\n'

  // Skip an identical rewrite so a spawn does not churn the file's mtime. A real
  // content change still rewrites, and that path unlinks (below) — so the
  // write-through hazard is only ever avoided by NOT writing, never by writing.
  if (readTextOrNull(dest) === next) return

  // MANDATORY before write: break any pre-existing hardlink so the real
  // ~/.claude/CLAUDE.md is never written through.
  try { fs.rmSync(dest, { force: true }) } catch { /* absent */ }
  fs.writeFileSync(dest, next)
}

// What the sanitiser removed from a profile's settings copy, and what the
// ambient pass removed from its launch environment, both live in
// `./managed-launch-state`. They are re-exported here because every existing
// caller imports them from this module, and because the preflight recorder --
// which this module now calls from the choke point -- has to read them without
// importing this module back (see that file's header).
export { lastSettingsSanitiseFor, lastAmbientStripFor } from './managed-launch-state'

/** A config folder's shared folders, each linked to the shared one. */
function linkSharedDirs(claudeDir: string): void {
  const shared = sharedRoot()
  for (const name of SHARED_DIR_NAMES) {
    const target = path.join(shared, name)
    if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true })
    // `projects` (session transcripts, uuid filenames -> union-safe) recovers an
    // orphaned real dir into the shared store before junctioning (#131). Other
    // shared dirs keep the plain replace-if-empty behavior: `memory` has a curated
    // MEMORY.md index that is NOT union-safe, and the rest are synced config.
    ensureLink(target, path.join(claudeDir, name), name === 'projects')
  }
}

/** The standard folders of a Windows profile folder: programs expect them. */
const WINDOWS_PROFILE_FOLDERS = ['AppData/Roaming', 'AppData/Local'] as const

/** Make the ones an account home is missing (Windows only): real folders, with
 *  nothing copied or linked into them and no rights changed. An error never
 *  stops a start: one line with its code. */
export function makeStandardProfileFolders(home: string, platform: NodeJS.Platform = process.platform): void {
  if (platform !== 'win32') return
  let failed: string | null = null
  for (const folder of WINDOWS_PROFILE_FOLDERS) {
    try { fs.mkdirSync(path.join(home, folder), { recursive: true }) } catch (e) { failed ??= errorKind(e) }
  }
  if (failed !== null) logWarn(`[profiles] a standard folder of an account home could not be made (${failed})`)
}

function buildHomeLinks(home: string): void {
  // This build's verdict starts empty. Anything that throws between here and
  // the settings block then reports `'not-evaluated'` -- the truth -- instead of
  // reusing the verdict of whichever launch last got that far. See
  // clearSettingsSanitise.
  clearSettingsSanitise(home)
  migrateOldLayout(home)

  // Private Claude config dir: shared junctions + a one-way settings copy.
  const claudeDir = path.join(home, '.claude')
  fs.mkdirSync(claudeDir, { recursive: true })
  // 0700 (POSIX): it holds .credentials.json + the settings copy; the umask
  // default (0755) left the credential filenames enumerable by other local users.
  // On Windows, once main has armed it, never on the main thread at a session
  // start (hardenProfileFolder).
  hardenProfileFolder(claudeDir)
  // The per-realm Anthropic profile store (profileRealmConfigRoot). Created
  // eagerly, and AFTER the harden above, for one reason: it then sits under a
  // 0700 .claude from the moment it exists, rather than being created later by
  // the CLI under whatever umask it runs with. It is NOT created because the
  // CLI needs it to exist -- measured against the pinned binary, a nonexistent
  // store and an empty one behave identically. (The secure-storage root needs
  // no line of its own: it IS .claude.)
  const realmConfigRoot = profileRealmConfigRoot(home)
  if (realmConfigRoot) fs.mkdirSync(realmConfigRoot, { recursive: true })
  const shared = sharedRoot()
  linkSharedDirs(claudeDir)
  // The user's own settings, as this account takes them (account-settings.ts): the account's program says which
  // file and what it holds.
  bringAccountSettings(settingsPartFor('claude'), shared, home)

  // #170: user-scope CLAUDE.md, generated beside the settings copy.
  writeUserScopeClaudeMd(claudeDir, shared)

  makeStandardProfileFolders(home)

  // Seamless tool state: mirror the real home's dot-entries (git/ssh/npm/...).
  mirrorRealHome(home)
}

/**
 * Build the per-account fake HOME: a private `.claude/` (credentials + a one-way
 * settings copy + junctions to the shared ~/.claude dirs) plus a dot-entry mirror
 * of the real home so every other tool behaves identically. Idempotent -- safe to
 * re-run at every spawn to keep the mirror current. NEVER touches the real home.
 */
export function setupProfileLinks(id: string): void {
  const home = getProfileConfigDir(id)
  fs.mkdirSync(home, { recursive: true })
  // The per-account fake HOME holds the token-bearing .claude.json; keep it
  // owner-only (POSIX) rather than the 0755 umask default. On Windows, once
  // main has armed it, never on the main thread at a session start
  // (hardenProfileFolder).
  hardenProfileFolder(home)
  buildHomeLinks(home)
}

/**
 * Startup self-heal of the per-profile shared junctions, over EVERY profile and
 * EVERY shared dir (projects/memory/agents/skills/commands/plugins). Two failure
 * modes are repaired:
 *  1. #131 orphaned REAL dir -- `.claude/<name>` is a real directory (the junction
 *     never established, e.g. Claude wrote transcripts there first): merge into the
 *     shared store (projects only -- union-safe transcripts) / replace-if-empty,
 *     then junction. So orphans are visible cross-account at launch, not only when
 *     that account is next spawned.
 *  2. BROKEN junction -- `.claude/<name>` is a junction whose target is NOT the
 *     correct shared dir, most importantly a SELF-REFERENTIAL one (target === link),
 *     an ELOOP that wedges memory/projects recall and resume. Seen in the field
 *     when a junction was (re)built under a redirected profile USERPROFILE, so
 *     sharedRoot() resolved to the profile's own `.claude` (adversarial review,
 *     2026-08-18). The earlier version SKIPPED anything already a junction, so it
 *     could never heal this.
 * Idempotent (a correct junction is left alone), best-effort (a per-entry failure
 * never aborts the sweep), and fail-closed (never creates a self-reference itself).
 * Only ever touches a profile's own `.claude/<name>` links and the shared store.
 */
export function repairSharedProjectJunctions(): void {
  for (const p of listProfiles()) {
    if (!isValidProfileId(p.id)) continue
    const home = getProfileConfigDir(p.id)
    // A home that is there also gets the standard folders it is missing; a missing one is not made here.
    if (realFolderId(home) !== null) makeStandardProfileFolders(home)
    const claudeDir = path.join(home, '.claude')
    for (const name of SHARED_DIR_NAMES) {
      const link = path.join(claudeDir, name)
      const target = path.join(sharedRoot(), name)
      // Fail closed: NEVER heal into a self-reference. If the correct target
      // resolves to the link, the shared root itself resolved to this profile's
      // home (redirected USERPROFILE) -- skip rather than re-plant the ELOOP.
      if (isSelfReferentialLink(target, link)) continue
      let st: fs.Stats
      try { st = fs.lstatSync(link) } catch { continue }  // absent -> nothing to repair
      if (st.isSymbolicLink()) {
        // A junction/symlink. Repair ONLY if it does NOT already point at the
        // correct shared target -- i.e. self-referential (the field ELOOP),
        // stale, or otherwise wrong; an unreadable/looping link counts as broken.
        // A correct junction is left alone (idempotent).
        let cur: string | null = null
        try { cur = fs.readlinkSync(link) } catch { cur = null }
        if (cur !== null && samePath(cur, target)) continue
        try {
          fs.mkdirSync(target, { recursive: true })
          ensureLink(target, link, name === 'projects')  // rebuild -> correct target
        } catch { /* best-effort; retried next launch/spawn */ }
      } else if (st.isDirectory()) {
        // #131 orphaned REAL dir (the junction never established, e.g. Claude
        // wrote transcripts here first): merge into the shared store (projects
        // only -- union-safe transcripts) or replace-if-empty, then junction.
        try {
          fs.mkdirSync(target, { recursive: true })
          ensureLink(target, link, name === 'projects')
        } catch { /* best-effort */ }
      }
      // A real FILE at `link` is unexpected -- leave it (never clobber user data).
    }
  }
}

/**
 * One-time migration to the USERPROFILE fake-home layout. A profile is on the OLD
 * layout when it has no `<home>/.claude/` dir. For each such profile we drop the
 * now-ambiguous identity + credentials (the old model polluted them with the
 * global account), rebuild the new layout, and reset accountEmail so the user
 * re-runs /login once. Only ever touches files UNDER the profile dir.
 */
export function migrateProfilesToHomeLayout(): void {
  // The list is read once, before any sign-in file is removed, and every
  // email reset below is written from that read. With a list that cannot be
  // read nothing is migrated: every profile keeps its old layout for this
  // start and the next start migrates it.
  let top = readProfilesFile()
  if (!top) {
    logWarn(`[profiles] home-layout migration skipped: ${PROFILES_UNREADABLE}`)
    return
  }
  for (const p of top.profiles as AccountProfile[]) {
    if (!isValidProfileId(p?.id)) continue // also an entry that is not a profile object
    const home = getProfileConfigDir(p.id)
    if (!fs.existsSync(home)) continue
    if (fs.existsSync(path.join(home, '.claude'))) continue // already new layout
    // Drop the polluted identity + creds so re-login is clean (profile dir only).
    for (const f of ['.claude.json', '.credentials.json']) {
      try { fs.unlinkSync(path.join(home, f)) } catch { /* absent */ }
    }
    try { setupProfileLinks(p.id) } catch { /* best-effort; leaves it setup-incomplete */ }
    top = rewriteProfiles(withProfile({ ...p, accountEmail: '' }), top)
  }
}

/** Recursive teardown that removes junction LINKS only, never their targets. */
function safeTeardown(dir: string): void {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    const st = fs.lstatSync(full)
    if (st.isSymbolicLink()) {
      // junction/symlink: remove the reparse point ONLY, never its target.
      try { fs.rmdirSync(full) } catch { fs.unlinkSync(full) }
    } else if (st.isDirectory()) {
      safeTeardown(full)
    } else {
      fs.unlinkSync(full)
    }
  }
  fs.rmdirSync(dir)
}

/** One account's folder, checked: exactly <profilesRoot>/<id>, or a throw. */
function profileDirForTeardown(id: string): string {
  if (!isValidProfileId(id)) throw new Error(`refusing teardown: invalid profile id ${JSON.stringify(id)}`)
  const dir = getProfileConfigDir(id)
  // Defense-in-depth: the dir MUST be exactly <profilesRoot>/<id>. A validated
  // id can't contain separators or "..", but assert containment anyway.
  if (path.resolve(dir) !== path.resolve(getProfilesRoot(), id)) {
    throw new Error('refusing teardown: path escapes the profiles root')
  }
  return dir
}

/** Remove an account's folder (junction links only, never their targets).
 *  The list is not touched. The removal is recorded first, so a check of the
 *  folder that is running now drops whatever it makes in its place
 *  (removedProfileHomes). */
function removeProfileFolder(dir: string): void {
  removedProfileHomes.add(folderKey(dir))
  // A backup save still out on the file thread must not be replayed into the folder (it is refused there
  // once the folder is gone; nothing of it is kept either way).
  forgetIdentitySavesIn(path.join(dir, 'identity'))
  if (!fs.existsSync(dir)) return
  // Never recurse a reparse point AS THE ROOT (would walk into a junction target).
  if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('refusing teardown: profile dir is a reparse point')
  safeTeardown(dir)
}

export function safeTeardownProfile(id: string): void {
  const dir = profileDirForTeardown(id)
  // The list is read before the folder is removed, and the write uses that
  // read: with a list that cannot be read the account stays whole, folder and
  // entry, to be removed again.
  const top = assertProfilesReadable()
  removeProfileFolder(dir)
  rewriteProfiles(withoutProfile(id), top)
}

// ---------------------------------------------------------------------------
// Per-session working home
// ---------------------------------------------------------------------------

export function getSessionHomesRoot(): string { return path.join(resourcesDir(), 'account-homes') }

/** Read the OAuth expiry (ms) from a credentials JSON; 0 when absent/unparseable.
 *  Used to pick the freshest live token when migrating off the per-session homes. */
function credentialExpiry(raw: string | undefined): number {
  if (!raw) return 0
  try {
    const c = JSON.parse(raw) as { claudeAiOauth?: { expiresAt?: unknown }; expiresAt?: unknown }
    const e = c.claudeAiOauth?.expiresAt ?? c.expiresAt
    return typeof e === 'number' ? e : 0
  } catch { return 0 }
}

/**
 * One-time migration OFF the per-session-home model (Bug 2). Each account's sessions
 * used to get a private COPY of its credentials under account-homes/<sessionId>/.
 * Rotating OAuth refresh tokens can't survive being copied across N homes (the first
 * session to refresh invalidates every other copy), which forced a re-auth on resume.
 * Every session of an account now shares the account's profile home instead.
 *
 * We SALVAGE the freshest live token for each account (the profile home's is
 * typically the stale, dead seed) into the profile home, so the user does not
 * re-auth even once after upgrading; the account's identity copy takes its
 * `.claude.json` too. Then -- crucially -- we do NOT
 * delete the retired session homes: a long-running or later-resumed session may still
 * name an `account-homes\<sessionId>` path in its durable transcript. We strip the
 * private credential copies and re-point each home's shared dirs (projects/memory/...)
 * at the canonical store so those paths keep resolving to the same shared memory (see
 * UPGRADE GUARD below). Only ever writes under account-homes / profile dirs; never the
 * real home.
 */
export function cleanupSessionHomes(): void {
  const root = getSessionHomesRoot()
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch { return } // absent -> nothing to do

  const profiles = listProfiles()
  type Cand = { claudeJson: string; credentials: string | undefined; exp: number; fromSession: boolean; dir: string }
  const best = new Map<string, Cand>() // profileId -> freshest candidate

  const consider = (profileId: string, dir: string, fromSession: boolean): void => {
    let claudeJson: string
    try { claudeJson = fs.readFileSync(path.join(dir, '.claude.json'), 'utf8') } catch { return }
    let credentials: string | undefined
    try { credentials = fs.readFileSync(path.join(dir, '.claude', '.credentials.json'), 'utf8') } catch { credentials = undefined }
    const exp = credentialExpiry(credentials)
    const cur = best.get(profileId)
    if (!cur || exp > cur.exp) best.set(profileId, { claudeJson, credentials, exp, fromSession, dir })
  }

  // Seed candidates with each profile's CURRENT home so we never downgrade it.
  for (const p of profiles) consider(p.id, getProfileConfigDir(p.id), false)
  // Add the retiring session homes, matched to a profile by account email.
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const email = readEmailFromFile(path.join(root, e.name, '.claude.json'))
    if (!email) continue
    const prof = profiles.find((p) => p.accountEmail && normEmail(p.accountEmail) === normEmail(email))
    if (prof) consider(prof.id, path.join(root, e.name), true)
  }
  // Apply only when a session home was fresher than the profile home. A
  // session home whose sign-in did not land in its profile's home (a write
  // refused -- on Windows, a profile folder not checked owner-only -- or
  // failed) keeps its own copies below, so the next start tries again and the
  // freshest sign-in is never dropped.
  const unsalvaged = new Set<string>()
  for (const [profileId, cand] of best) {
    if (!cand.fromSession) continue
    // Per-item: a reparse-point plant (or any fs error) on ONE profile's dir must
    // not abort salvaging the others, nor the shared-dir repair pass further down.
    try { writeCanonicalIdentity(profileId, { claudeJson: cand.claudeJson }) } catch { /* best-effort */ }
    const home = getProfileConfigDir(profileId)
    let landed = true
    // Token-bearing .claude.json — owner-only atomic write, not a bare 0644 one,
    // and on Windows only into a home checked owner-only.
    try { writeProfileHomeIdentity(home, cand.claudeJson) } catch { landed = false }
    if (cand.credentials != null) {
      try { const cd = path.join(home, '.claude'); fs.mkdirSync(cd, { recursive: true }); hardenCredentialDir(cd); writeCredentialFile(path.join(cd, '.credentials.json'), cand.credentials) } catch { landed = false }
    }
    if (!landed) unsalvaged.add(path.resolve(cand.dir))
  }

  // UPGRADE GUARD -- do NOT delete the retired session homes. A session created
  // under the old per-session-home build baked the literal path
  // `account-homes\<sessionId>\.claude\projects\...\memory` into its DURABLE
  // conversation transcript. A prior build DELETED this tree on upgrade, so
  // resuming such a session afterwards pointed it at a now-missing path -- the
  // memory-divergence incident (no data was lost because the dirs were junctions
  // to the shared store, but the path looked dead). Instead we KEEP each home and
  // re-point its shared dirs (projects/memory/...) at the canonical store, after
  // stripping the now-superseded PRIVATE credential copies (salvaged above) so the
  // Bug-2 stale-token problem cannot recur. Net: any lingering account-homes path
  // resolves to the SAME shared memory a current per-account session sees, so
  // resuming or switching an account across an upgrade never disrupts memory.
  const shared = sharedRoot()
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const home = path.join(root, e.name)
    try {
      // Drop the private per-session identity copies (freshest token already
      // salvaged into the profile home above) -- unless that salvage did
      // not land, when they stay for the next start.
      const claudeDir = path.join(home, '.claude')
      if (!unsalvaged.has(path.resolve(home))) {
        try { fs.unlinkSync(path.join(home, '.claude.json')) } catch { /* absent */ }
        try { fs.unlinkSync(path.join(claudeDir, '.credentials.json')) } catch { /* absent */ }
      }
      // Re-point the shared dirs to canonical (self-heals a missing/old junction).
      fs.mkdirSync(claudeDir, { recursive: true })
      for (const name of SHARED_DIR_NAMES) {
        const target = path.join(shared, name)
        if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true })
        ensureLink(target, path.join(claudeDir, name))
      }
    } catch { /* best-effort: a redirect we couldn't rebuild just leaves that one old session on a stale path */ }
  }
  // NOTE: intentionally NOT removing the account-homes root -- see UPGRADE GUARD above.
}

/** The account's identity folder: its name, email and Claude Code state, kept inside the account's folder. It holds no sign-in; it is never used directly as a process HOME/CLAUDE_CONFIG_DIR. */
export function getAccountIdentityDir(id: string): string {
  return path.join(getProfileConfigDir(id), 'identity')
}

/** Write the identity copy (atomic-ish: write then rename): the account's
 *  `.claude.json` with every token field removed (stripIdentityTokens). The
 *  sign-in is not copied: Claude Code keeps it in the account's own folder. */
export function writeCanonicalIdentity(
  id: string,
  files: { claudeJson?: string },
): void {
  const dir = getAccountIdentityDir(id)
  // mkdirSecure, not a bare mkdir: this folder is restored from, and a
  // symlink/junction pre-planted on it (or an ancestor) would redirect that
  // write into attacker space before the leaf-file O_EXCL guard ever applied.
  mkdirSecure(dir)
  // It was also being created at the umask default (0755 observed), leaving its
  // file names enumerable by any other local user even though their contents
  // are 0600.
  hardenCredentialDir(dir)
  // Windows: nothing is written here until the folder is checked owner-only.
  guardCredentialFolder(dir)
  if (files.claudeJson != null) {
    const f = path.join(dir, '.claude.json')
    const text = stripIdentityTokens(files.claudeJson)
    const mode = IS_POSIX ? CRED_FILE_MODE : undefined
    // A rotation's backup may have a save of this file out on the file thread (identitySaves): what is
    // written here is the newer text, so nothing it holds is replayed, and a job that lands after this
    // write is followed by this write again (an older text must never be the last one on the disk).
    forgetIdentitySave(f, () => atomicWriteSecure(f, text, mode))
    // Owner-only, not at the umask default (0644 observed): it names the account.
    atomicWriteSecure(f, text, mode)
  }
}

/** This computer's own sign-in, as the first-run capture reads it: the home
 *  root's .claude.json and the account it names; null when the file does not
 *  read or names no account. */
function readOwnSignIn(): { claudeJson: string; email: string } | null {
  const homeRoot = path.dirname(sharedRoot())
  let claudeJson: string
  try { claudeJson = fs.readFileSync(path.join(homeRoot, '.claude.json'), 'utf8') } catch { return null }
  const email = (() => {
    try { return (JSON.parse(claudeJson) as { oauthAccount?: { emailAddress?: unknown } })?.oauthAccount?.emailAddress }
    catch { return undefined }
  })()
  if (typeof email !== 'string' || !email) return null
  return { claudeJson, email }
}

/** Capture the CURRENT global login (~/.claude.json + ~/.claude/.credentials.json)
 *  into a fresh canonical profile. Read-only on the real home. Returns the new
 *  profile, or null if there is no global login to capture. */
export function captureGlobalLogin(name?: string): AccountProfile | null {
  const own = readOwnSignIn()
  if (!own) return null
  const { claudeJson, email } = own
  let credentials: string | undefined
  try { credentials = fs.readFileSync(path.join(sharedRoot(), '.credentials.json'), 'utf8') } catch { credentials = undefined }

  // The folder and the copies first, the list once at the end, written from
  // the read made here. A list that cannot be read throws before anything is
  // made (ProfilesUnreadableError).
  const top = assertProfilesReadable()
  const profile = makeProfileHome(name)
  try {
    writeCanonicalIdentity(profile.id, { claudeJson })
    // Also seed the per-account-home layout the spawn reads (USERPROFILE=<profileDir>):
    const home = getProfileConfigDir(profile.id)
    writeProfileHomeIdentity(home, claudeJson)
    if (credentials != null) {
      const claudeDir = path.join(home, '.claude')
      fs.mkdirSync(claudeDir, { recursive: true })
      hardenCredentialDir(claudeDir)
      writeCredentialFile(path.join(claudeDir, '.credentials.json'), credentials)
    }
    const updated: AccountProfile = { ...profile, accountEmail: email, name: name?.trim() || '' }
    rewriteProfiles(withProfile(updated), top)
    return updated
  } catch {
    // The account never reached the list, so only the folder made above (and
    // the copy of the sign-in in it) is removed.
    try { removeProfileFolder(profileDirForTeardown(profile.id)) } catch { /* best-effort */ }
    return null
  }
}

/** One-time: move each profile's live-home identity into its canonical identity/.
 *  Idempotent (skips profiles already having identity/.claude.json). Profile dir
 *  files only; never touches the real home. */
export function migrateProfilesToCanonicalLayout(): void {
  for (const p of listProfiles()) {
    if (!isValidProfileId(p.id)) continue
    const idDir = getAccountIdentityDir(p.id)
    if (fs.existsSync(path.join(idDir, '.claude.json'))) continue // already migrated
    const home = getProfileConfigDir(p.id)
    let claudeJson: string | undefined
    try { claudeJson = fs.readFileSync(path.join(home, '.claude.json'), 'utf8') } catch { /* none */ }
    // Per-item: one profile throwing must not halt migration of the rest.
    if (claudeJson) {
      try { writeCanonicalIdentity(p.id, { claudeJson }) } catch { /* best-effort */ }
    }
  }
}

/** A captured/completed profile left with the placeholder name "New account"
 *  should display its email instead. Clears that placeholder on profiles that
 *  have a real account email (an in-progress add-account with no email keeps it). */
export function healPlaceholderNames(): void {
  // Read once, and each heal is written from that read. A list that cannot
  // be read is left alone; a later start heals the names.
  let top = readProfilesFile()
  if (!top) return
  for (const p of top.profiles as AccountProfile[]) {
    if (p?.accountEmail && p.name === 'New account') top = rewriteProfiles(withProfile({ ...p, name: '' }), top)
  }
}

/** Read oauthAccount.emailAddress from a Claude identity JSON file. Never throws. */
function readEmailFromFile(filePath: string): string | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    const email = (JSON.parse(raw) as { oauthAccount?: { emailAddress?: unknown } })?.oauthAccount?.emailAddress
    return typeof email === 'string' && email ? email : null
  } catch { return null }
}

/** Read the account email from the canonical .claude.json (source of truth). */
export function readCanonicalIdentityEmail(id: string): string | null {
  return readEmailFromFile(path.join(getAccountIdentityDir(id), '.claude.json'))
}

function normEmail(email: string): string { return email.toLowerCase().trim() }

/** Reliable per-session identity: each profile has its OWN .claude.json.
 *  (The v1.5.9 alias attempt failed because it read the GLOBAL last-login.) */
export function readProfileAccountEmail(id: string): string | null {
  return readEmailFromFile(path.join(getProfileConfigDir(id), '.claude.json'))
}

/** The keys of a `.claude.json` that can carry a credential. The CLI's identity
 *  file is mostly state (projects, tips, the oauthAccount's email and uuids),
 *  but it has carried token material in some versions, so an identity-only
 *  restore strips by NAME rather than trusting a shape. */
const IDENTITY_TOKEN_KEY_RE = /token|secret|credential|apikey|api_key|claudeAiOauth/i

/** The canonical `.claude.json` with every token-bearing key removed, at EVERY
 *  depth. Unparseable input yields an empty object: an identity that cannot be
 *  read cannot be sanitised, and nothing token-bearing may go back.
 *
 *  ADR-009 adversarial review (Lens B, R4): the earlier version stripped only
 *  the top level and one level under `oauthAccount`, so a secret nested deeper
 *  -- `mcpServers.<name>.env.GITHUB_PERSONAL_ACCESS_TOKEN` is a shape the CLI
 *  itself writes -- rode straight back into the "token-free" home, falsifying
 *  this function's own guarantee. It now recurses through every object and
 *  array, dropping a token-bearing FIELD name at any depth -- but NOT the keys
 *  of a data map (`projects`, `mcpServers`), which are user paths / names that
 *  may themselves contain "secret" (round 2). Exported for its tests. */
export function stripIdentityTokens(claudeJson: string): string {
  let parsed: unknown
  try { parsed = JSON.parse(claudeJson) } catch { return '{}' }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '{}'
  // ADR-009 round 2 (Lens A2): the key-name test applies to credential FIELD
  // names, not to DATA-MAP keys. `projects` is keyed by absolute paths and
  // `mcpServers` by server names -- user strings that legitimately contain
  // "secret"/"token" (`C:\work\secret-santa`, an MCP server named
  // "my-secret-store"). A blanket key test at every depth dropped those whole
  // entries, losing the folder-trust + allowedTools/history that key held. So
  // the immediate children of a data-map container are never dropped by name;
  // recursion still reaches token FIELDS deeper (an mcpServers `env.<VAR>` token
  // is stripped).
  const strip = (value: unknown, dataMapKeys: boolean): unknown => {
    if (Array.isArray(value)) return value.map((v) => strip(v, false))
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (!dataMapKeys && IDENTITY_TOKEN_KEY_RE.test(k)) continue
        out[k] = strip(v, k === 'projects' || k === 'mcpServers')
      }
      return out
    }
    return value
  }
  return JSON.stringify(strip(parsed, false))
}

/**
 * rc.15 review R4: the restore the CAPTURE path runs after
 * another account was captured out of this profile's shared home. IDENTITY
 * ONLY: the app keeps no copy of a sign-in, and nothing token-bearing goes
 * back: the identity copy's
 * `.claude.json` is written with its token keys stripped, and the home's
 * `.credentials.json` is removed (or, if it cannot be removed, emptied). The
 * account then reads as Sign in -- needs-login, no usable credentials at all --
 * never as signed in on a token that may be dead. Returns false when there is
 * no canonical identity to restore from.
 */
export function restoreProfileIdentityFromCanonical(id: string): boolean {
  const idDir = getAccountIdentityDir(id)
  try {
    if (fs.lstatSync(idDir).isSymbolicLink()) throw new Error(`refusing restore: ${idDir} is a reparse point`)
  } catch (e) {
    if (e instanceof Error && e.message.includes('reparse point')) throw e
    return false // idDir absent -> nothing to restore
  }
  const srcJson = path.join(idDir, '.claude.json')
  if (!fs.existsSync(srcJson)) return false
  const home = getProfileConfigDir(id)
  mkdirSecure(home)
  // Credentials FIRST (review): if the token file cannot be cleared, nothing
  // is written -- writing A's identity over B's token would pass the backup's
  // email guard, and A would show as signed in on B's token.
  // rmSync on a symlink removes the link itself, never its target.
  const cred = path.join(home, '.claude', '.credentials.json')
  // `recursive` so a DIRECTORY planted at the credentials path (ADR-009 Lens B:
  // a failed-clear repro) is removed rather than throwing, and the account
  // still ends signed out. rmSync on a symlink removes the link, not its target.
  try { fs.rmSync(cred, { force: true, recursive: true }) } catch { /* fall through to the overwrite */ }
  if (fs.existsSync(cred)) {
    try {
      writeCredentialFile(cred, '{}', { holdsNoCredential: true })
    } catch (e) {
      // ADR-009 adversarial review (Lens B, round 2): the token file cannot be
      // neutralised here (a reparse point, or an OS lock held by a live session
      // on Windows). The security invariant still holds -- A's identity is never
      // written next to a live token -- and we remove A's identity so the home
      // can never show the SOURCE account signed in on the CAPTURED token. What
      // survives is the captured account's own token file with no identity, which
      // the very next successful restore/backup clears; we do NOT overclaim it as
      // a clean "Sign in" here. Reported as a failed restore.
      logWarn(`[profiles] restore ${id}: could not clear .credentials.json (${(e as Error)?.message ?? e}); removed the identity so the source account is not shown on the captured token`)
      try { fs.rmSync(path.join(home, '.claude.json'), { force: true }) } catch { /* best-effort */ }
      return false
    }
  }
  // Windows: the identity goes back only into a home checked owner-only;
  // otherwise the home keeps no identity (as when the sign-in cannot be cleared).
  const homeFolder = credentialFoldersVerdict(isProfileHome(home) ? [home] : [])
  if (!homeFolder.ok) {
    logWarn(`[profiles] restore ${id}: the profile folder is not checked readable by this user alone; its identity was removed instead`)
    try { fs.rmSync(path.join(home, '.claude.json'), { force: true }) } catch { /* best-effort */ }
    return false
  }
  atomicWriteSecure(path.join(home, '.claude.json'), stripIdentityTokens(fs.readFileSync(srcJson, 'utf8')), IS_POSIX ? CRED_FILE_MODE : undefined)
  return true
}

/** Remove the sign-in copy an earlier version kept in a profile's identity
 *  folder (`<profile>/identity/.credentials.json`): after a sign-out of the
 *  profile ran (WP2 PR 4), for every account at start (removeStoredSignInCopies)
 *  and when a folder a quit left behind goes back. The rest of the identity
 *  (its `.claude.json`) stays, so the account's name and email still show. Link-safe, as
 *  restoreProfileIdentityFromCanonical is: the profile folder and the identity
 *  folder are app-created, so a link or junction at either is refused and
 *  nothing is removed; a link AT the file is removed as the link, never its
 *  target. True when no copy is left. `quiet`: no line of its own (the caller
 *  says one for all). */
export function removeProfileIdentityCredentials(id: string, opts?: { quiet?: boolean }): boolean {
  if (!isValidProfileId(id)) return false
  const home = getProfileConfigDir(id)
  const idDir = getAccountIdentityDir(id)
  for (const dir of [home, idDir]) {
    let st: fs.Stats
    try { st = fs.lstatSync(dir) } catch { return true } // absent: no copy to remove
    if (st.isSymbolicLink() || !st.isDirectory()) {
      if (!opts?.quiet) logWarn(`[profiles] ${id}: the identity folder is not a plain folder; its credential copy was left in place`)
      return false
    }
  }
  const cred = path.join(idDir, '.credentials.json')
  // `recursive` so a folder planted at the file's name goes too; rmSync on a link removes the link itself.
  try { fs.rmSync(cred, { force: true, recursive: true }) } catch { /* reported below */ }
  let left = false
  try { fs.lstatSync(cred); left = true } catch { left = false }
  if (left && !opts?.quiet) logWarn(`[profiles] ${id}: the identity credential copy could not be removed`)
  return !left
}

/** What to write an identity copy again as, when it still holds a token field (an
 *  earlier version kept the file as Claude Code had it): stripIdentityTokens' text,
 *  else null. Read off the calling thread and never through a link (a plain folder,
 *  a plain file). A file that is not JSON is written again as `{}`. */
async function identityCopyToRewrite(dir: string): Promise<string | null> {
  const file = path.join(dir, '.claude.json')
  let text: string
  try {
    if (!(await fs.promises.lstat(dir)).isDirectory() || !(await fs.promises.lstat(file)).isFile()) return null
    text = await fs.promises.readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
  let held = ''
  try { held = JSON.stringify(JSON.parse(text)) } catch { /* not JSON */ }
  const kept = stripIdentityTokens(text)
  return held === kept ? null : kept
}

/** Dependencies of the start's removal; a test passes its own. */
export interface StoredSignInCleanup {
  /** The identity folder made owner-only and proven, off the main thread. */
  prove?: (id: string) => Promise<boolean>
  /** Hands a file to be saved: true once written or handed on. */
  save?: (request: SaveRequest) => boolean
  /** What else kept a sign-in: the one-time snapshot (claude-backup.ts). */
  alsoRemove?: () => Promise<{ removed: number; rewritten: number; left: number }>
}

/** The `.claude.json` in `dir` written again without its token fields, where it holds
 *  one: an account's identity copy, and the one-time snapshot's (claude-backup.ts).
 *  Nothing is proven or written for one that holds none, and nothing goes through a
 *  link at the folder or the file. `prove` makes the folder owner-only off the main
 *  thread and the write is a job of the file thread; `now` is the write on this
 *  thread, taken only where no proof can be had. */
export async function rewriteWithoutTokenFields(dir: string, steps: {
  prove: () => Promise<boolean>
  now: (text: string) => void
  save?: (request: SaveRequest) => boolean
}): Promise<'none' | 'rewritten' | 'left'> {
  const save = steps.save ?? ((r: SaveRequest) => identitySaves.save(r))
  try {
    if ((await identityCopyToRewrite(dir)) === null) return 'none'
    if (!(await steps.prove())) return 'left'
    // Read again: the file may have been written while the folder was proven (a session's backup).
    const text = await identityCopyToRewrite(dir)
    if (text === null) return 'none'
    let taken = true
    const written = save({
      file: path.join(dir, '.claude.json'), text, mode: IS_POSIX ? CRED_FILE_MODE : null, keep: false,
      lost: () => { taken = false },
      now: (t) => { steps.now(t); return true },
    })
    return written && taken ? 'rewritten' : 'left'
  } catch {
    return 'left'
  }
}

/** One account's identity copy (rewriteWithoutTokenFields). */
async function rewriteIdentityCopy(id: string, prove: (id: string) => Promise<boolean>, save?: (r: SaveRequest) => boolean): Promise<'none' | 'rewritten' | 'left'> {
  return rewriteWithoutTokenFields(getAccountIdentityDir(id), {
    save,
    prove: async () => {
      // The folder's own check (Windows), as before any write into it. Asked straight:
      // checkProfileCredentialFolders waits for the start's steps, which this runs among.
      const rule = credentialFolderRule()
      if (rule) await checkHomesAnswering([getProfileConfigDir(id)], rule)
      return prove(id)
    },
    now: (claudeJson) => writeCanonicalIdentity(id, { claudeJson }),
  })
}

/** At start, after the folder checks: what earlier versions kept of a sign-in in
 *  the identity folders goes. The app keeps no second copy: Claude Code keeps each
 *  account's sign-in in the account's own folder. Every account folder under the
 *  profiles root is looked at, listed or not (a link in the place of one is passed
 *  over):
 *   - the sign-in file is removed (removeProfileIdentityCredentials), every one
 *     before anything here waits;
 *   - an identity `.claude.json` that still holds a token field is written again
 *     without it (rewriteIdentityCopy);
 *   - what else kept a sign-in (`alsoRemove`) has it taken out.
 *  What cannot be done is tried again at the next start. One log line, with counts
 *  only. The start does not wait for it. */
export async function removeStoredSignInCopies(opts: StoredSignInCleanup = {}): Promise<{ removed: number; rewritten: number; left: number }> {
  const prove = opts.prove ?? proveAccountIdentityFolder
  let removed = 0
  let rewritten = 0
  let left = 0
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(getProfilesRoot(), { withFileTypes: true }) } catch { /* no accounts folder yet */ }
  const ids = entries.filter((e) => e.isDirectory() && isValidProfileId(e.name)).map((e) => e.name)
  for (const id of ids) {
    try { fs.lstatSync(path.join(getAccountIdentityDir(id), '.credentials.json')) } catch { continue }
    if (removeProfileIdentityCredentials(id, { quiet: true })) removed++
    else left++
  }
  for (const id of ids) {
    const done = await rewriteIdentityCopy(id, prove, opts.save)
    if (done === 'rewritten') rewritten++
    else if (done === 'left') left++
  }
  const other = await opts.alsoRemove?.()
  removed += other?.removed ?? 0
  rewritten += other?.rewritten ?? 0
  left += other?.left ?? 0
  if (removed > 0 || rewritten > 0 || left > 0) {
    const log = left > 0 ? logWarn : logInfo
    log(`[profiles] removed ${removed} stored sign-in copies the app no longer keeps and rewrote ${rewritten} identity files without token fields; ${left} could not be done and will be tried at the next start`)
  }
  return { removed, rewritten, left }
}

/** Snapshot a profile's CURRENT per-account-home identity into its canonical
 *  backup, so it can be restored later. Best-effort; no-op if the home has no
 *  identity yet. Only reads/writes under the profile dir.
 *
 *  EMAIL-GUARDED: canonical is the recovery source of truth, so a /login that
 *  switched this shared home to a DIFFERENT account must never overwrite it. We
 *  back up only when the home identity still matches the profile's known account
 *  (a token refresh keeps the email; only an account switch changes it). A profile
 *  with no accountEmail yet is a first capture -- nothing to protect, so allow it. */
export function backupProfileHomeToCanonical(id: string): void {
  if (!isValidProfileId(id)) return
  const home = getProfileConfigDir(id)
  let claudeJson: string
  try { claudeJson = fs.readFileSync(path.join(home, '.claude.json'), 'utf8') } catch { return }
  // A null homeEmail (a .claude.json with no parseable oauthAccount -- a corrupt /
  // in-progress login) counts as "does not match", so an identity-less home can
  // never overwrite a profile that already has a known account.
  const homeEmail = readEmailFromFile(path.join(home, '.claude.json'))
  const prof = listProfiles().find((p) => p.id === id)
  if (prof?.accountEmail && canonicaliseEmail(prof.accountEmail) !== canonicaliseEmail(homeEmail ?? '')) return
  writeCanonicalIdentity(id, { claudeJson })
}

// ── The rotation backup, off the main thread (2.1.3-beta.40, FRZ40 pull request 2) ──
// The follower of a credential rotation (claude-account-identity.ts followCredentialRotation) runs
// from a 5 s poll. Its backup read the profile's .claude.json twice and the accounts list, then
// wrote into the identity folder, every call on the main thread; one poll waited 22.9 s on 15 Dec
// 2026 for that folder's rights check, which has been off the thread since, and these calls were
// what was left. backupProfileHomeToCanonicalOffThread makes the same backup with the same rules:
// its reads are read jobs of the file thread, its write is a save job (offthread-save.ts: staged
// beside the file, exclusive, owner-only, renamed; the newest text of a file wins), into the
// identity folder the main process proved, whose file identity the thread checks again at the
// moment it writes.

/** The identity copy is saved by its own saver: the proof it asks is the identity folder's. */
let identityProofForTest: ((dir: string) => { identity: string | null; ownerOnly: boolean } | null) | null = null
const identitySaves = createOffThreadSaver({
  proof: (dir) => (identityProofForTest ?? provenIdentityFolderForOffThreadSave)(dir),
})

/**
 * The saves of this file are READINGS (SaveRequest.keep false): the exit-time backup, a capture and a
 * refresh of the identity write the same file on this thread, and the saver holds nothing it could put
 * over them. A synchronous writer calls forgetIdentitySave, so what the saver holds is dropped and a job
 * already on the thread is followed by the writer's own write again.
 */
function forgetIdentitySave(file: string, after?: () => void): void {
  try {
    identitySaves.forget(file, after ? (landed: FileAnswer) => { if (landed.kind === 'saved') after() } : undefined)
  } catch { /* never stops the writer */ }
}
function forgetIdentitySavesIn(identityDir: string): void {
  forgetIdentitySave(path.join(identityDir, '.claude.json'))
}

/** The quit: nothing of a backup's reading is written (the exit-time backups run from the current files); it is dropped. */
export function flushIdentitySavesAtQuit(): number {
  return identitySaves.quit()
}

/** Test seam: the identity saver forgets everything. */
export function _resetIdentitySavesForTest(): void {
  identitySaves.reset()
  identityProofForTest = null
}

/** Test seam: what the identity saver may rely on, in place of the memory of proofs (null: the real one). */
export function _setIdentityProofForTest(proof: ((dir: string) => { identity: string | null; ownerOnly: boolean } | null) | null): void {
  identityProofForTest = proof
}

/**
 * What a save into an account's identity folder may rely on, from this run's memory alone: the
 * folder's proof (provenFolderForOffThreadSave) and, where the owner-only folder rule is on, a
 * passing verdict for the same folder (the one guardCredentialFolder asks before a write). No proof,
 * or no verdict (none yet, one that refused, or one for another folder), gives null: the save takes
 * today's path, which starts the check or refuses as it always did.
 */
function provenIdentityFolderForOffThreadSave(dir: string): { identity: string | null; ownerOnly: boolean } | null {
  try {
    const proof = provenFolderForOffThreadSave(dir)
    if (!proof) return null
    if (credentialFolderRule() && isProfileCredentialFolder(dir)) {
      const verdict = credentialFolderVerdicts.get(folderKey(dir))
      if (!verdict || !verdict.ok || verdict.id === '') return null
      if (proof.identity !== null && verdict.id !== proof.identity) return null
    }
    return proof
  } catch {
    return null
  }
}

const BACKUP_READ_MAX_BYTES = 8 * 1024 * 1024
const BACKUP_READ_TIMEOUT_MS = 30_000

/**
 * One read of the backup: its text; absent (the drive ANSWERED and the file cannot be given: not there,
 * not a file, not ours to read, a name that is none; `name` is the errno it said); too long (the drive
 * answered and the file is bigger than the backup takes); or unknown (the thread did not take the job, an
 * I/O error, no answer in time: the drive or the thread did not answer, which says nothing about the file).
 * Only a missing file (ENOENT) says the file is not there: any other absent says something is there that
 * this app cannot read, and a caller that needs the file asks again rather than go on without it.
 */
type BackupRead = { kind: 'text'; text: string } | { kind: 'absent'; name: string } | { kind: 'toolong' } | { kind: 'unknown' }

/** One whole small file read on the file thread (see BackupRead). Never rejects. */
function readOnFileThread(file: string, threads: () => FileThreads): Promise<BackupRead> {
  return new Promise<BackupRead>((resolve) => {
    let done = false
    const finish = (r: BackupRead): void => { if (done) return; done = true; clearTimeout(timer); resolve(r) }
    const timer = setTimeout(() => finish({ kind: 'unknown' }), BACKUP_READ_TIMEOUT_MS)
    ;(timer as { unref?: () => void }).unref?.()
    try {
      const sent = threads().submit({ kind: 'read', file, max: BACKUP_READ_MAX_BYTES }, (a) => {
        if (a.kind === 'text') finish({ kind: 'text', text: a.bytes.toString('utf8') })
        else if (a.kind === 'toolong') finish({ kind: 'toolong' })
        else if (a.kind === 'error' && !driveDidNotAnswer(a.name)) finish({ kind: 'absent', name: a.name })
        else finish({ kind: 'unknown' })
      })
      if (!sent) finish({ kind: 'unknown' })
    } catch {
      finish({ kind: 'unknown' })
    }
  })
}

/** What the backup says once about a file it will not take (one line per process; fixed words, no path). */
let backupTooLongSaid = false

/** Dependencies of the off-thread backup; a test passes its own. */
export interface RotationBackupDeps {
  /** Whether hardening the identity folder would start a program now (a proof that lapsed). */
  startsIcacls?: (dir: string) => boolean
  /** Hands a file to be saved: true once written or handed on. */
  save?: (request: SaveRequest) => boolean
  /**
   * Asked once, after the reads and before anything is handed over: does the watch that asked still
   * go on? Answers false when it has ended (an account removed meanwhile is not written back); the
   * backup then writes nothing and answers 'later'.
   */
  confirm?: () => Promise<boolean>
  /** A save of the backup ended without being written (not taken, an error, a refusal, no answer, the quit): the caller asks again. */
  lost?: () => void
  threads?: () => FileThreads
}

/**
 * backupProfileHomeToCanonical with no file call on the calling thread. Answers 'done' (handed to be
 * written), 'nothing' (the home has no identity, or names another account than the profile's: the email
 * guard; or a file the backup will not take), 'later' (the watch ended while the files were read, or
 * the identity folder's proof lapsed: nothing was written and the caller asks again at its next poll) or
 * 'unanswered' (the drive or the thread did not answer a read, or answered that the accounts list could
 * not be read: nothing was written, and NOTHING was done the old way on this thread, which would only
 * have waited for the drive: the caller asks again, not at the poll's own pace).
 *
 * The email guard is the one of backupProfileHomeToCanonical: a home that names another account than the
 * profile's is never backed up, an identity-less home never overwrites a profile that has an account, a
 * profile with no account yet is a first capture. The identity file is read ONCE, and its text and its
 * email are the same read. An accounts list that is not there (ENOENT), or whose text does not parse,
 * names no profile (listProfiles reads it so). One that is there and cannot be read (denied, a folder, a
 * loop) is not that: the guard cannot be applied, so the answer is 'unanswered'.
 *
 * The reads are separate jobs and can be a stall apart, so the caller is asked again after them
 * (`confirm`: has the watch ended?), and nothing awaits between that answer and the hand-over.
 */
export async function backupProfileHomeToCanonicalOffThread(id: string, deps: RotationBackupDeps = {}): Promise<'done' | 'nothing' | 'later' | 'unanswered'> {
  if (!isValidProfileId(id)) return 'nothing'
  const threads = deps.threads ?? defaultFileThreads
  const save = deps.save ?? ((r: SaveRequest) => identitySaves.save(r))
  const startsAProgram = deps.startsIcacls ?? credentialDirHardeningStartsIcacls
  const tooLong = (): 'nothing' => {
    if (!backupTooLongSaid) {
      backupTooLongSaid = true
      logWarn('[profiles] the backup of a signed-in account was not made: one of its files is larger than the backup takes')
    }
    return 'nothing'
  }
  const home = getProfileConfigDir(id)
  const identityRead = await readOnFileThread(path.join(home, '.claude.json'), threads)
  if (identityRead.kind === 'absent') return 'nothing'
  if (identityRead.kind === 'toolong') return tooLong()
  if (identityRead.kind === 'unknown') return 'unanswered'
  const claudeJson = identityRead.text
  // A null homeEmail (no parseable oauthAccount: a corrupt or in-progress login) counts as "does not
  // match", so an identity-less home never overwrites a profile that already has a known account.
  const homeEmail = (() => {
    try {
      const email = (JSON.parse(claudeJson) as { oauthAccount?: { emailAddress?: unknown } })?.oauthAccount?.emailAddress
      return typeof email === 'string' && email ? email : null
    } catch { return null }
  })()
  const listRead = await readOnFileThread(profilesMetaFile(), threads)
  if (listRead.kind === 'unknown') return 'unanswered'
  if (listRead.kind === 'toolong') return tooLong()
  // Only a list that is not there names no profile. One the drive answered about with anything else
  // (EACCES, EPERM, a loop, a folder) leaves the email guard with nothing to go on: a home that was
  // switched to another account would be saved into this profile's identity folder. Asked again.
  if (listRead.kind === 'absent' && listRead.name !== 'ENOENT') return 'unanswered'
  let profile: AccountProfile | undefined
  if (listRead.kind === 'text') {
    try {
      const parsed = JSON.parse(listRead.text.charCodeAt(0) === 0xfeff ? listRead.text.slice(1) : listRead.text) as { profiles?: unknown }
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.profiles)) {
        profile = (parsed.profiles.filter(isProfileRecord) as AccountProfile[]).find((p) => p.id === id)
      }
    } catch { /* a list that did not parse names no profile, as listProfiles reads it */ }
  }
  if (profile?.accountEmail && canonicaliseEmail(profile.accountEmail) !== canonicaliseEmail(homeEmail ?? '')) return 'nothing'
  // The files were read a stall apart: the watch is checked again.
  if (deps.confirm && !(await deps.confirm())) return 'later'
  // The proof is good for ten minutes and the reads above can last as long as a stall does: a proof that
  // lapsed meanwhile would make the write start a program and wait for it. Nothing awaits between this
  // look and the hand-over below.
  const dir = getAccountIdentityDir(id)
  if (startsAProgram(dir)) return 'later'
  const mode = IS_POSIX ? CRED_FILE_MODE : null
  // A reading, not kept: see forgetIdentitySave.
  save({ file: path.join(dir, '.claude.json'), text: stripIdentityTokens(claudeJson), mode, keep: false, lost: deps.lost, now: (text) => { writeCanonicalIdentity(id, { claudeJson: text }); return true } })
  return 'done'
}

export type PrimaryCredentialSyncResult = 'none' | 'profile->global' | 'global->profile'

function readFileMaybe(file: string): string | undefined {
  try { return fs.readFileSync(file, 'utf8') } catch { return undefined }
}

/**
 * Keep the user's REAL global Claude login (`~/.claude/.credentials.json`) in
 * lockstep with the PRIMARY account's profile home, so an OAuth token rotation
 * inside a CCC session never leaves an external `claude -p` on a stale, dead
 * refresh token -- and a `/login` OUTSIDE CCC is picked up by the next session.
 * (Root cause: capture COPIES the global creds into the primary profile home;
 * sessions then rotate the token there, silently invalidating the global copy.)
 *
 * Deliberately minimal + safe:
 *  - Syncs ONLY the small `.credentials.json` token file. NEVER writes the large
 *    `~/.claude.json` identity/state file (it only READS the email from it).
 *  - FRESHEST-WINS on the OAuth expiry: whichever side holds the newer token
 *    wins; we never downgrade a live token to an older one.
 *  - EMAIL-GUARDED on BOTH sides: the primary profile home AND the real global
 *    must CURRENTLY be the primary account. A `/login` to a DIFFERENT account on
 *    either side aborts the sync, so a wrong account's token can never be written
 *    across. Primary-only; no-op without a captured primary profile + email.
 *  - Atomic write; best-effort; never throws.
 *
 * Returns what it did (for logging/tests).
 */
/**
 * A profile's credential GENERATION, for the re-auth poll (rc.14 review F7):
 * `stamp` changes whenever `.credentials.json` is rewritten (a /login, a
 * rotation, another entry saved beside the sign-in), `signedIn` says whether
 * it currently holds an access or refresh token, and `expiresAt` is when that
 * sign-in lapses (ms; null when the file gives none), which tells a new
 * sign-in from a rewrite around the one it held. A time is no secret; no
 * token, email or other value of the file leaves this function, so it is safe
 * to expose over IPC. Absent file: null stamp, not signed in.
 */
export function readProfileCredentialStamp(id: string): { stamp: string | null; signedIn: boolean; expiresAt: number | null } {
  const file = path.join(getProfileConfigDir(id), '.claude', '.credentials.json')
  let st: fs.Stats
  try { st = fs.statSync(file) } catch { return { stamp: null, signedIn: false, expiresAt: null } }
  let signedIn = false
  let expiresAt: number | null = null
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { claudeAiOauth?: { accessToken?: unknown; refreshToken?: unknown; expiresAt?: unknown } }
    const o = raw?.claudeAiOauth
    signedIn = !!(o && ((typeof o.accessToken === 'string' && o.accessToken) || (typeof o.refreshToken === 'string' && o.refreshToken)))
    // Only a number is answered: whatever else the file holds there stays in it.
    if (signedIn && typeof o?.expiresAt === 'number' && Number.isFinite(o.expiresAt)) expiresAt = o.expiresAt
  } catch { signedIn = false }
  return { stamp: `${Math.round(st.mtimeMs)}:${st.size}`, signedIn, expiresAt }
}

export function syncPrimaryCredentialsWithGlobal(): PrimaryCredentialSyncResult {
  try {
    const primaryId = getPrimaryProfileId()
    if (!primaryId || !isValidProfileId(primaryId)) return 'none'
    const prof = listProfiles().find((p) => p.id === primaryId)
    if (!prof?.accountEmail) return 'none' // no known account -> cannot guard
    const want = canonicaliseEmail(prof.accountEmail)

    const home = getProfileConfigDir(primaryId)
    // Guard A: the primary profile home must STILL be the primary account. A
    // mid-session /login may have switched it -> let detection handle that, not us.
    if (canonicaliseEmail(readEmailFromFile(path.join(home, '.claude.json')) ?? '') !== want) return 'none'
    // Guard B: the real global must ALSO be the primary account. The user may have
    // logged a DIFFERENT account globally -> never cross-contaminate either store.
    if (canonicaliseEmail(readEmailFromFile(path.join(realHomeDir(), '.claude.json')) ?? '') !== want) return 'none'

    const profCredPath = path.join(home, '.claude', '.credentials.json')
    const globalCredPath = path.join(sharedRoot(), '.credentials.json')
    const profCred = readFileMaybe(profCredPath)
    const globalCred = readFileMaybe(globalCredPath)
    const profExp = credentialExpiry(profCred)
    const globalExp = credentialExpiry(globalCred)

    if (profCred != null && profExp > globalExp) {
      writeCredentialFile(globalCredPath, profCred)
      return 'profile->global'
    }
    if (globalCred != null && globalExp > profExp) {
      writeCredentialFile(profCredPath, globalCred)
      return 'global->profile'
    }
    return 'none'
  } catch { return 'none' }
}

/** A /login switched a session to a new account, written into the account's SHARED
 *  profile home. Capture it as a NEW named profile from that home. The caller is
 *  responsible for restoring the source profile home from canonical afterwards so
 *  the source account's other sessions recover. Returns the new profile, or null if
 *  there is nothing to capture / the profile id is invalid. */
export function captureDetectedAccount(profileId: string, name?: string): AccountProfile | null {
  if (!isValidProfileId(profileId)) return null
  const home = getProfileConfigDir(profileId)
  let claudeJson: string
  try { claudeJson = fs.readFileSync(path.join(home, '.claude.json'), 'utf8') } catch { return null }
  const email = readEmailFromFile(path.join(home, '.claude.json'))
  if (!email) return null
  let credentials: string | undefined
  try { credentials = fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf8') } catch { credentials = undefined }
  // As captureGlobalLogin: folder and copies first, the list once at the end.
  // An account added this way is named as createProfile names one (#534).
  const top = assertProfilesReadable()
  const np = withDefaultName(makeProfileHome(name), top)
  try {
    writeCanonicalIdentity(np.id, { claudeJson })
    const npHome = getProfileConfigDir(np.id)
    writeProfileHomeIdentity(npHome, claudeJson)
    if (credentials != null) {
      const cd = path.join(npHome, '.claude'); fs.mkdirSync(cd, { recursive: true })
      hardenCredentialDir(cd)
      writeCredentialFile(path.join(cd, '.credentials.json'), credentials)
    }
    const updated: AccountProfile = { ...np, accountEmail: email }
    rewriteProfiles(withProfile(updated), top)
    return updated
  } catch {
    // Never listed, so only the folder made above is removed.
    try { removeProfileFolder(profileDirForTeardown(np.id)) } catch { /* best-effort */ }
    return null
  }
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
/** MANAGED_LAUNCH_REFUSAL, the prefix every managed-launch refusal carries, and
 *  launchRefusalText and refusalSentenceOrMessage live in launch-refusal.ts (no
 *  imports, so claude-headless can use them too). */
export { MANAGED_LAUNCH_REFUSAL, launchRefusalText, refusalSentenceOrMessage }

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
export interface ManagedLaunchContext {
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
 * The per-realm Anthropic PROFILE STORE for a profile home, or null on a
 * platform where the realm is not redirected.
 *
 * Redirecting USERPROFILE (win32) or HOME (linux) is not enough on its own. The
 * bundled Anthropic SDK does not resolve its config root from the home
 * directory first. In Claude Code 2.1.278, win32-x64, binary digest
 * 006ea5c8638f67f10a5ae66bb232fd267c9f6af294e3f03f4cfcf1fd3f2cced8, it resolves:
 *
 *     ANTHROPIC_CONFIG_DIR                                  <- checked FIRST, returns immediately
 *       Windows: %APPDATA%\Anthropic
 *                then %USERPROFILE%\AppData\Roaming\Anthropic
 *       else:    $XDG_CONFIG_HOME/anthropic
 *                then $HOME/.config/anthropic
 *
 * APPDATA and XDG_CONFIG_HOME therefore OUTRANK the variable this app
 * redirects, and both carried `ambient: 'replace'` -- "the fake-home mechanism
 * sets this deliberately" -- while nothing set either. Every managed profile
 * resolved that identity store to the SAME real-user directory whichever
 * profile was selected (adversarial round 4).
 *
 * WHY THIS SETS THE FIRST KEY RATHER THAN OWNING THE SECOND. Owning APPDATA
 * would isolate the store and break everything else that reads it: `gh` keeps
 * its OAuth tokens under %APPDATA%\GitHub CLI, npm its cache and global prefix,
 * git its XDG-style config -- all tools Claude's Bash tool is meant to run
 * against the DEVELOPER's real configuration (D3, terminal-wrapper fidelity).
 * Stripping APPDATA is worse again. Because ANTHROPIC_CONFIG_DIR is consulted
 * first and returns immediately, setting it isolates the Anthropic identity
 * store completely while leaving APPDATA and XDG_CONFIG_HOME at the user's own
 * values. Both properties hold; neither is traded for the other.
 *
 * SCOPE: this is a statement about the pinned binary above and nothing else. A
 * CLI whose resolution order changed would need revalidating BY A MAINTAINER --
 * nothing at runtime does it. The manifest's digest covers the manifest's own
 * entries, never the installed binary, and the only runtime gate is a version
 * FLOOR, so a newer auto-updated CLI reports "supported" with this order
 * unverified. That is a known limit of a pinned-binary claim, stated here
 * rather than implied away (adversarial round 5).
 *
 * WHY IT LIVES UNDER `.claude`. The obvious choices mirror the SDK's own
 * layout -- `<home>/AppData/Roaming/Anthropic` on Windows, `<home>/.config/anthropic`
 * elsewhere -- and the second is a NO-OP. `mirrorRealHome` links every dot-entry
 * of the real home into the profile home, and `HOME_PRIVATE` excludes only
 * `.claude` and `.claude.json`, so `<profileHome>/.config` IS a symlink to the
 * developer's real `~/.config`: every profile would resolve to one shared store,
 * which is the exact defect this function exists to fix. Proven by execution
 * against the pinned binary, not reasoned (adversarial round 5, BLOCKER).
 *
 * `.claude` is mirror-private and `anthropic` is not a SHARED_DIR_NAME, so this
 * path is per-profile on every platform and the two platforms stop differing.
 *
 * macOS returns null deliberately: HOME is not redirected there either (the
 * keychain reason withProfileHome documents), multi-account is disabled in the
 * UI, and a half-redirected realm is worse than an honest single one.
 */
export function profileRealmConfigRoot(home: string): string | null {
  if (process.platform === 'darwin') return null
  return path.join(home, '.claude', 'anthropic')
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

/**
 * The folder Claude Code reads its own files from (keybindings.json,
 * settings.json) under the variables a launch sets, as Claude Code finds it:
 * CLAUDE_CONFIG_DIR when the launch sets one, else `.claude` in the home the
 * launch gives it (USERPROFILE on Windows, HOME elsewhere), else in this
 * computer's own home when the launch leaves that variable as it was.
 */
export function claudeConfigDirOfLaunch(
  set: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform = process.platform,
): string {
  const configDir = set.CLAUDE_CONFIG_DIR
  if (configDir && configDir.trim() !== '') return configDir
  const home = platform === 'win32' ? set.USERPROFILE : set.HOME
  return path.join(home && home.trim() !== '' ? home : os.homedir(), '.claude')
}

/**
 * The folder Claude Code reads its own files from in a session on this
 * profile: `<profile home>/.claude` on Windows and Linux,
 * the real `~/.claude` on macOS, where HOME is not redirected. It is worked
 * out from the realm selector a launch under the profile applies last
 * (profileRealmSet, through withProfileHome and profileRealmLaunch), after
 * the launch has removed any CLAUDE_CONFIG_DIR it inherited, so it follows
 * the launch rather than a second copy of its rule. Not the profile home
 * itself: Claude Code reads no keybindings or settings file there.
 */
export function profileClaudeConfigDir(profileId: string): string {
  return claudeConfigDirOfLaunch(profileRealmSet(getProfileConfigDir(profileId)))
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

/** Why this profile cannot run Claude reviews on this platform, or null when
 *  it can. The one rule, read by the reviewer launch below and, through the
 *  Claude package's ports, by the accounts service (the tool is not offered,
 *  the profile cannot be made the reviewer, and the snapshot says why).
 *
 *  macOS: Claude has one account there, the normal sign-in, which is the
 *  primary profile (see profileRealmLaunch); every other profile is refused.
 *  THROWS when it cannot tell (profiles.json unreadable, or no primary
 *  recorded): a caller must not read that as "not the primary" -- nothing is
 *  offered on it, and nothing already chosen is cleared because of it. */
export function profileReviewRefusal(profileId: string, platform: NodeJS.Platform = process.platform): string | null {
  return macNotPrimary(profileId, platform, readProfilesStrict) ? 'On macOS only your normal Claude sign-in can run Claude reviews.' : null
}

/** The macOS rule both refusals share: true when this profile is not the
 *  primary one. False off macOS. THROWS when it cannot tell (see
 *  profileReviewRefusal). `read` is the strict profile list, a parameter so
 *  the rule tests on any OS without a profiles file. */
function macNotPrimary(
  profileId: string,
  platform: NodeJS.Platform,
  read: () => AccountProfile[] | null,
  whenNoPrimary: 'throw' | 'allow' = 'throw',
): boolean {
  if (platform !== 'darwin') return false
  const all = read()
  if (all === null) throw new Error('the profile list could not be read')
  const primary = all.find((p) => p && p.isPrimary)?.id
  if (!primary) {
    if (whenNoPrimary === 'throw') throw new Error('no primary profile is recorded')
    noteMacNoPrimary()
    return false
  }
  return primary !== profileId
}

let macNoPrimaryLogged = false
/** A readable list with no primary recorded is a normal state (first-run
 *  capture only marks one when a normal sign-in exists, and an older or fresh
 *  install may have none), so a launch there goes on as it did before the
 *  rule. Said once per run, so a busy launcher does not repeat it. */
function noteMacNoPrimary(): void {
  if (macNoPrimaryLogged) return
  macNoPrimaryLogged = true
  logWarn('[profiles] no account is marked as the normal sign-in on this Mac, so launches on Claude accounts are not restricted to it')
}
/** Test hook: say the no-primary notice again. */
export function _resetMacNoPrimaryLogForTest(): void { macNoPrimaryLogged = false }

/** What a macOS session on a Claude account other than the primary one is
 *  told. A session cannot run as that account there (the login keychain is
 *  found through $HOME and is shared, so the CLI would run as the Mac's own
 *  sign-in under the other account's name), so it starts nothing. */
export const MAC_NON_PRIMARY_REFUSAL = 'On a Mac, only your normal Claude sign-in can be used, so this account cannot start it. Choose your primary account and try again.'

/** What the account's sign-in check says on a Mac for an account other than
 *  the primary one: an expected state, not a fault and not "signed out". */
export const MAC_NOT_CHECKABLE = 'On a Mac, only your normal Claude sign-in can be checked here, so this account is not checked.'

/** What a macOS launch is told when it cannot tell which account is the
 *  normal sign-in because profiles.json could not be read. */
export const MAC_PRIMARY_UNKNOWN_REFUSAL = 'This app could not tell which Claude account is your normal sign-in on this Mac, so it did not start. Check the Accounts page, then try again.'

/** Why a session in this profile home must not start on this platform, or
 *  null when it may. The launch counterpart of profileReviewRefusal, reading
 *  the same rule (`macNotPrimary`): on macOS a session on a profile that is
 *  definitely not the primary account is refused. A list that cannot be read
 *  is a refusal too (a session on the wrong account is the harm; a refused one
 *  only waits). A readable list with NO primary recorded is not: that is a
 *  real state (no normal sign-in was there to capture, an older config, a
 *  single account), and refusing there would stop every account's launch, so
 *  the launch goes on as it did before the rule, and says so once in the log. */
export function profileLaunchRefusal(
  profileId: string,
  platform: NodeJS.Platform = process.platform,
  read: () => AccountProfile[] | null = readProfilesStrict,
): string | null {
  try {
    return macNotPrimary(profileId, platform, read, 'allow') ? MAC_NON_PRIMARY_REFUSAL : null
  } catch {
    return MAC_PRIMARY_UNKNOWN_REFUSAL
  }
}

/** Why a Claude session may not start on this account because it has been
 *  switched off, or null when it may. The picker already hides an inactive
 *  account; this is the main-side check for an id that arrives some other
 *  way (a restored tab or a saved session that names an account switched off
 *  since). It names the account and how to move the tab to another. An
 *  account that is not in the list, or a list that did not read, is not
 *  refused here (the missing-account refusal and the launch checks cover
 *  those): only an account that is there and switched off is. */
export function inactiveAccountRefusal(profileId: string, list: () => AccountProfile[] = listProfiles): string | null {
  const w = inactiveAccountWords(profileId, list)
  if (w === null) return null
  return `${w.opening} is inactive, so nothing was started on it. Choose another account (for a tab, use Switch account in its right-click menu), or use Make active on ${w.name} on the Accounts page.`
}

/** How a refusal names an account that is in the list and switched off:
 *  `opening` starts the sentence and `name` is the account later in it.
 *  The account is called what its row in Settings, Accounts is titled: its
 *  name, else its email (a new account has no name until one is set, by
 *  design: makeProfileHome), in quotes. With neither, the sentence opens
 *  "This Claude account" and calls it "this account". Null when it is not
 *  refused: it is active (the primary always is), or it is not in the list.
 *  The one rule behind a Claude session's refusal (inactiveAccountRefusal)
 *  and a sign-in tab's (local-sign-in-tab.ts signInTabInactiveRefusal). */
export function inactiveAccountWords(profileId: string, list: () => AccountProfile[] = listProfiles): { opening: string; name: string } | null {
  const p = list().find((x) => x && x.id === profileId)
  if (!p || isAccountActive(p)) return null
  const named = typeof p.name === 'string' ? p.name.trim() : ''
  const shown = named || (typeof p.accountEmail === 'string' ? p.accountEmail.trim() : '')
  if (!shown) return { opening: 'This Claude account', name: 'this account' }
  return { opening: `The Claude account "${shown}"`, name: `"${shown}"` }
}

/** The one call a launch makes to refuse a switched-off account: logs the
 *  refusal and throws the sentence. Applies to a Claude session wherever its
 *  account id arrives from (a restored tab, a saved session; the picker only
 *  hides the account). A launch that names no account session has nothing to
 *  refuse, so its caller does not ask. */
export function assertAccountActive(profileId: string, sessionId: string): void {
  const why = inactiveAccountRefusal(profileId)
  if (!why) return
  logWarn(`[profiles] session ${sessionId}: the account it names is switched off; the session is not started`)
  throw new Error(why)
}

/** The profile-home composition of withProfileHome, for a reviewer launch the
 *  accounts service prepares and hardens (WP2 commit 5b). The ONLY other place
 *  a profile home's USERPROFILE/HOME is composed (the managed-launch source
 *  guard allows this module alone): the Claude package receives this through
 *  its injected ports and never imports this module (rule R2).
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

/** Record the preflight of a reviewer launch (WP2 commit 5b) on the env the
 *  accounts service hardened. A diagnostic: it never refuses. There is no
 *  project gate verdict to report: the reviewer reads no project settings. */
export function recordProfileReviewPreflight(profileId: string, env: Readonly<Record<string, string>>): void {
  try {
    if (!isValidProfileId(profileId)) return
    const home = process.platform === 'darwin' ? os.homedir() : getProfileConfigDir(profileId)
    recordManagedLaunchPreflight('review', profileId, home, env, null, 'probe')
  } catch { /* diagnostic only */ }
}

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
