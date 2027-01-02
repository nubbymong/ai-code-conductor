/**
 * The machines added on the Machines page (2.1.3-beta.17, plan section A2;
 * ADR-030 S24 and S25, plan v3's R3 in part and R6's provisioning half): Linux
 * machines, and from 2.1.3-beta.29 Macs too, one row of
 * the fixed host table each (its 32-bit ARM Linux row is on HOLD: plan step
 * L5.11).
 *
 * Add, on a saved SSH config that signs in by key (or, from 2.1.3-beta.26,
 * with its saved password through the app's askpass, where
 * the app can run that: ./askpass.ts), in this order, each step only once
 * the one before it passed:
 *   1. prepare: nothing reaches the machine. The app checks its own host
 *      helpers against the installer's manifest and hands the renderer the
 *      question to ask (each file it may send, one per row it carries, with
 *      its size and SHA-256, and where it goes) with a one-time token that
 *      holds those hashes, by row. No token, no upload: Add takes only a
 *      token prepare made, once, within ten minutes.
 *   2. probe: what the host is (its system and architecture, which must be a
 *      row of the table), its home and
 *      login shell, and where `claude` is, through one `-il` lookup (P6's
 *      fallback). Its `uname -s` and `uname -m` answers together only select
 *      a row of the fixed table (manifest.ts HOST_HELPER_ROWS; 2.1.3-beta.29,
 *      plan section 5.2: a row is its id, never an architecture alone) and
 *      never form a path; the file of that row is the one sent, and on Add it
 *      must be the one the question named for that row.
 *   3. install: the file goes on standard input into a new temporary folder,
 *      is set 0700 and hashed there; the app compares that hash with the
 *      manifest's. Equal: commit moves it into its folder. Not equal (or no
 *      hash tool on the host): discard removes it, and the device folder this
 *      Add made is removed too, so a failed Add leaves nothing.
 *   4. `version` and `selftest --nonce`, through the launcher, which hashes
 *      the file again before each start.
 *   5. the record: OS, architecture, home, login shell, the CLI's path and
 *      the PATH from the `-il` lookup, the helper's file (its manifest path),
 *      version, hash and folder, and the check. A failed self-test leaves the
 *      machine added but not checked: no tab goes through the helper there
 *      until a Check passes.
 *
 * Check runs the probe, version and self-test again (and installs this
 * build's helper for the machine's row first when the machine has another).
 * Every compare of a machine's helper with this build's uses the manifest
 * entry of that machine's row: its system and architecture together, never
 * the architecture alone (2.1.3-beta.29, plan section 5.2). A Check that passed its
 * self-test then removes the earlier builds' helper folders there that no
 * kept session uses, over its own connection, and its answer names how many
 * it removed (with their size) and kept (2.1.3-beta.24);
 * then the folders of sessions whose holder is gone (at most
 * SWEEP_SESSIONS_MAX a Check), and its answer names how many it removed, with
 * their size (2.1.3-beta.25). Nothing else ever connects
 * to a machine to clean up, and no list of kept sessions removes a session
 * folder or a helper copy (kept.ts; the helper's list mode drops only its
 * store's records of holders that have ended, with their socket files, and
 * the store's old temporary files). Remove is refused while
 * a tab runs through the helper there or the helper lists a session; then one
 * fixed script deletes `~/.aicc/<did>` after reading its owner marker
 * (scripts.ts).
 *
 * The records live in one JSON file in this install's own data folder (not
 * the shared resources folder), with this install's id; a dev or test run
 * keeps its own. Only a missing file is made; one that is there but does not
 * read is left as it is, and every use of it fails (RECORDS_UNREAD).
 *
 * This file imports nothing of Electron.
 */
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import { dropKept, keepText, keptText, type KeptIo } from '../config-kept'
import * as path from 'path'
import { HELPER_FOLDER_RE, RESULT_PREFIX, SHA256_RE, SID_RE, parseSelfTestResult, parseVersionLine, readListing } from '../session-helper/protocol'
import { CLI_READ_MAX, DID_RE, HOST_KEY_TYPES, INSTALL_ID_RE, SWEEP_SESSIONS_MAX } from './scripts'
import { isCodexModelId, type InstalledCodexModels } from '../../shared/model-registry'
import { CONTAINER_ENTRIES_MAX, containerEntryView, readContainerEntries, type ContainerEntry } from '../../shared/container-entries'
import { CONTAINER_SAVE_REFUSED, readContainerSave } from '../../shared/container-save'
import { containerMap } from '../../shared/upgrade/container-map'
import { readOldData } from '../../shared/upgrade/old-data'
import type { ProviderRemoteReview } from '../providers/core'
import {
  SSH_NOT_CONNECTED, afterHashLine, hostKeyNotKnown, isFinalSshFailure, keyFileProblem, localSshEnd, newNonce, reachOf, notStartedLogLine, readHashLine, readScriptLines, readScriptResult, runScript, sshBeforeSessionLine, sshConnectionLine, sshCut, sshEndUnexplained, sshFailure, sshUserProblem, targetProblem,
  type ExecResult, type ScriptResult, type SshRunner, type SshTarget,
} from './ssh-exec'
import { HOST_HELPER_ROWS, hostHelperRow, hostHelperRowById, readBundledHostHelpers, type BundledHostHelper, type HostPair, type HostRowId, type HostSystem } from './manifest'
import { hostFlavour, hostHelperOs, hostPathIsAbsolute, isHostFlavour, isWindowsJobReading, isWindowsOuterShell, type HostFlavour, type WindowsJobReading, type WindowsOuterShell } from './host-flavour'
import { hexText, readProbeRelease, readRecordRelease } from './os-release'
import { isIpAddressText, readCheckReach, sameAddress, type CheckReach } from '../../shared/machine-reach'
import { REMOTE_TOOLS_TIMEOUT_MS, readStoredTools, readToolsLine, toolsSystemOf } from '../machine-tools'
import { readSetup, setupLogText, setupReadingsOf, type MachineSetup } from '../../shared/machine-setup'
import { setupViewOf } from '../../shared/machine-setup-rows'
import { REMOTE_SETUP_TIMEOUT_MS, setupFromAnswer } from './setup-reads'
import type { MachineToolsReading } from '../../shared/machine-tools'
import { REMOTE_MEMORY_TIMEOUT_MS, readMemoryLine } from '../memory-remote'
import type { RemoteMemoryAnswer } from '../../shared/memory-map'
import { persistentReasonCode, reasonDataText, type MachineReasonCode } from '../../shared/machine-reason-words'
import { PASSWORD_SIGN_IN_ABSENT, type SavedPasswordRead, type SshSignIn } from './askpass'
import { signInAnswerProblem } from '../../shared/remote-sign-in'
import { archName, boardName, machineKind, systemName, type HostRelease } from '../../shared/machine-kinds'
import type { RemoteActionResult, RemoteAddCandidate, RemoteAddMachine, RemoteConnectAnswer, RemoteConnectSeen, RemoteConsent, RemoteConsentAsk, RemoteFailure, RemoteMachineView, RemoteRemoveOptions, RemoteSignInKind } from '../../shared/remote-machines'
import { unsupportedSystemOf, type UnsupportedSystem } from '../../shared/unsupported-machine'
import { REMOTE_ADDRESS_MAX, REMOTE_MACHINE_NAME_MAX, REMOTE_NO_CLAUDE_NOTE, REMOTE_PORT_MAX, REMOTE_NO_CLAUDE_NOTE_WINDOWS, REMOTE_NO_CLI_NOTE, REMOTE_OTHER_HELPER, REMOTE_TOKEN_RE, REMOTE_WSL_NOTE, WINDOWS_CONSENT_LEAD, WINDOWS_REMOTE_OS_SET, remoteAiccFolder, windowsShellName } from '../../shared/remote-machines'
import type { ScriptContainer, ScriptHost } from './host-scripts'
import type { ContainerDeps } from './container'
import { WINDOWS_HELPER_FILES, windowsLaunchHash, windowsScriptInput, windowsUploadLines } from './scripts-windows'
import { firstProbe, readPosixProbe, readWindowsAnswer, readWindowsProbe, windowsLanguageOf, windowsShellOf, type WindowsLanguageMode } from './windows-probe'
// review.ts imports this file too; both use the other's only inside functions.
import { hostRunRequest, parseRunResult } from './review'

/** What the app keeps of one added machine. */
export interface RemoteMachineRecord {
  did: string
  host: string
  port: number
  user: string
  /** The name the machine is shown by (2.1.3-beta.32, plan D39, D43):
   *  the user's own (`customName`), else its own name
   *  (`hostName`), else `user@host`. A record from before this beta holds the
   *  saved config's name it was added from, until its next Check that passes
   *  and reads the machine's own name. */
  label: string
  /** 2.1.3-beta.32 (plan D39, D43): the machine's own name, as its Add or
   *  its last Check that passed read it (readHostName). Absent until then. */
  hostName?: string
  /** 2.1.3-beta.32 (plan D39): `label` is the name the user gave it
   *  (rename): a Check never replaces it. */
  customName?: true
  /** 2.1.3-beta.32 (plan D40): the SHA-256 fingerprints of the
   *  ssh host keys its probe read there (readHostKeys), at most
   *  HOST_KEYS_MAX: how Connect tells this machine at another address. The
   *  machine's own claim, not the key ssh checked. Absent until read. */
  hostKeys?: string[]
  /** 2.1.3-beta.32 (plan D41, D56): how a machine added by Connect signs in,
   *  as its first contact did (step L5.5: a password, typed or a saved
   *  config's, or none). `password`: one typed at Connect is kept in the
   *  credential store under its id (never here); a saved config's stays the
   *  config's, read from the store at each ssh. Absent: a record from before
   *  step L5.5, or an Add (from a saved config) whose askpass gave no reading
   *  of how its ssh signed in; it signs in as the saved config does. */
  signIn?: RemoteSignInKind
  /** 2.1.3-beta.32 (step L5.5): the key file it was added with,
   *  a path on this computer (ssh-exec.ts keyFileProblem): every ssh to it is
   *  given `-i <path>` and `IdentitiesOnly=yes` (keyFileFor). A path, not a
   *  secret; the app never opens or reads the file. Absent (every record
   *  before this step): the user's own keys and agent. */
  keyFile?: string
  /** 2.1.3-beta.32 (plan D34): its tools reading, as its last
   *  Check that passed read it (the helper's `tools` mode). Absent where its
   *  helper has no such mode, or the mode failed (the Check still passed). */
  tools?: MachineToolsReading
  addedAt: number
  os: string
  arch: string
  home: string
  shell: string
  /** The login shell is of the sh family: the CLI starts through it (`-il`). */
  shellIsSh: boolean
  /** Where `claude` is: from the `-il` lookup, else the exec's PATH; null: not found. */
  claudePath: string | null
  /** 2.1.3-beta.25 plan phase 4, fix round 1: Claude Code's version there, as
   *  its last Check read it from the lookup its path came from; absent: not
   *  read (a Claude review there is refused until a Check reads it). */
  claudeVersion?: string
  /** The PATH a session's CLI starts with: the `-il` lookup's, else the exec's. */
  path: string
  lang: string | null
  /** The helper installed there: its file (its manifest path, the row of the
   *  machine's system and architecture), version, SHA-256 and folder.
   *  2.1.3-beta.30 (plan step L5.3), Windows only: `hashes`, the SHA-256 of
   *  the row's three files in WINDOWS_HELPER_FILES' order (the helper's
   *  first), from which its launchers' one hash is made (launchHash). */
  helper: { path: string; version: string; sha256: string; folder: string; hashes?: string[] }
  /** 2.1.3-beta.30 (plan C4): a Linux distribution of WSL reached through
   *  its own ssh server; its card says a session there lasts only while
   *  Windows keeps the distribution running. */
  wslOwnServer?: true
  /** The last Add or Check: when, whether it passed, why not, and (from
   *  2.1.3-beta.23) `unreachable` when its ssh could not
   *  reach the machine at all (no answer, no route, refused, a name not
   *  found, a connection lost): the card reads Unreachable. A sign-in it
   *  refused, a stop at the user's own ssh configuration, or a probe that
   *  answered, is not that. */
  check: { at: number; ok: boolean; detail?: string; unreachable?: true; reach?: CheckReach }
  /** 2.1.3-beta.32 (lane L15): how many earlier helper
   *  copies its last sweep kept there because a session kept there may still
   *  use one (scripts.ts SWEEP_EARLIER_HELPERS). While it is set, the end of
   *  a session there sweeps again (sweepEarlier), with no user step; the
   *  sweep itself keeps any copy a kept session still names. Absent: none. */
  earlierKept?: number
  /**
   * 2.1.3-beta.42 (lane REACH41, PR 6): the address THIS computer reached the machine from at its last success, as text (an IP
   * address, at most 45 characters: shared/machine-reach.ts isIpAddressText). Kept only in this computer's own records file, never the shared resources
   * folder, and shown only in the app's own window (the Machines page's hint "Address changed", while the machine is out). Read
   * strictly: anything that is not an address is dropped. Written after a success, and only when it differs (noteSeenFrom).
   * Absent: none remembered yet.
   */
  seenFrom?: string
  /** 2.1.3-beta.23: what the last probe that answered
   *  read of the machine's system (os-release.ts), for its card's mark and
   *  name, kept so the card shows it while the machine is off. Absent on a
   *  record no Check of this build wrote: its next Check fills it. */
  release?: HostRelease
  /** 2.1.3-beta.23: when an Add or a Check last had an answer from the
   *  machine (its probe answered), ms since the epoch. A record no Check of
   *  this build wrote reads its last passed check's time, else its Add's. */
  seenAt?: number
  /** What the last Check read of logind (2.1.3-beta.19 section 1.2): its
   *  KillUserProcesses and the user's Linger (`yes`, `no`, or '' when it did
   *  not read) and its KillExcludeUsers (user names). Absent on a record no
   *  Check of this build wrote: read as not known (logoutCleanUp). */
  logind?: { kill: string; exclude: string; linger: string }
  /** 2.1.3-beta.42 (lane MACP41, stage 7): what the machine needs, as its last
   *  Check that passed read it (src/shared/machine-setup.ts): fine, missing or
   *  not read, for the readings its system has. Absent on a record no Check of
   *  this build wrote: every reading reads as not read. Shown nowhere yet. */
  setup?: MachineSetup
  /** 2.1.3-beta.44: a picture has shown in a session there (notePictureShown). */
  pictureShown?: true
  /** 2.1.3-beta.21: where `codex` is there, from the
   *  same `-il` lookup as Claude Code's (else the exec's PATH), its version
   *  (`codex --version`; null when it did not read), and the models its own
   *  picker lists there, read at the Check (absent when that read gave no
   *  list). Absent: Codex was not found there, or no Check of this build
   *  wrote the record (a machine added before 2.1.3-beta.21 gets it at its
   *  next Check). A review on the machine runs this Codex. */
  codex?: { path: string; version: string | null; models?: HostCodexModels }
  /** The exec's git there, its version (`2.43.0`); absent when it did not read. */
  git?: string
  /** 2.1.3-beta.30 (plan lane L1; ADR-030 D10): `windows`
   *  for a Windows machine; absent: a POSIX one (Linux or a Mac), as every
   *  record before. A Windows record's system (`os`) is `Windows`, and no
   *  other record's is, so neither kind can reach the other's row of the
   *  host table. Its host paths (home, shell, the CLIs, systemRoot) are
   *  Windows paths (host-flavour.ts), and it keeps no Path: its `path` is
   *  '' (plan C11: the program a session starts there gets the host
   *  account's own environment, built on the machine). host-flavour.ts reads
   *  it (hostFlavour, hostHelperOs). */
  flavour?: HostFlavour
  /** 2.1.3-beta.30, Windows only (plan C1): the ssh shell an exec there runs
   *  in, its OpenSSH DefaultShell (none set: cmd.exe), as its last Check
   *  read it. Always there on a Windows record. */
  outerShell?: WindowsOuterShell
  /** 2.1.3-beta.30, Windows only (plan step L4.4): whether a holder started
   *  from an exec there left the ssh logon's job, as its last Check read it;
   *  absent: not read. */
  jobReading?: WindowsJobReading
  /** 2.1.3-beta.30, Windows only (plan C11): its Windows folder (its
   *  SystemRoot), as its last Check read it, a Windows path: cmd.exe for a
   *  CLI's .cmd file there is `<systemRoot>\System32\cmd.exe`, never its
   *  ComSpec. The one host value a Windows record keeps for its launches.
   *  Always there on a Windows record. */
  systemRoot?: string
  /** 2.1.3-beta.30, Windows only (lane L6's second fix round): the
   *  account's local application data folder, as its last Check's probe
   *  read it (GetFolderPath, windows-probe.ts `local`), a Windows path: the
   *  folder the Windows scripts make `aicc\<did>\` in, which a machine's
   *  User Shell Folders may move off `<home>\AppData\Local`. A launch names
   *  the helper, its store and the session's folder from it
   *  (session.ts remoteHelperCommands). Absent on a record no Check of this
   *  build wrote: its next Check fills it, and until then a launch that
   *  names those paths there is refused before it starts
   *  (session.ts windowsStartGap). */
  local?: string
  /** 2.1.3-beta.30, Windows only (lane L6's second fix round, review MAJOR
   *  F5(b)): the program of its ssh shell when that is PowerShell 7 or Git
   *  Bash, the two not under SystemRoot: its OpenSSH DefaultShell, as its
   *  last Check's probe read it (windows-probe.ts shellPath), a Windows path
   *  that names that shell (windowsShellOf). A terminal there starts it, and
   *  a post-connect command runs in it (session.ts windowsOuterShellProgram,
   *  route.ts postConnectShell). Absent for cmd.exe and Windows PowerShell,
   *  and on a record no Check of this build wrote: its next Check fills it,
   *  and until then such a terminal, and a post-connect command, start
   *  nothing and say to press Check. */
  outerShellPath?: string
  /** 2.1.3-beta.39 (containers under machines): the containers the user runs
   *  sessions in on this machine, one entry each (shared/container-entries.ts):
   *  name, engine, sudo, mode, shell, image and when it was added; never an
   *  id, a folder or a secret. Read strictly: an entry that does not read is
   *  dropped and logged. Absent: none. A Check keeps them (withContainersOf). */
  containers?: ContainerEntry[]
  /** 2.1.3-beta.39 (containers under machines): set ONLY on the record a container tab runs from (container.ts
   *  derives it from the machine's and the container's own probe), never saved, never read from a file, and
   *  never holding a secret as data: the container its execs run in (host-scripts.ts ScriptContainer). */
  container?: ScriptContainer
}

/** The model list a machine's Codex offers (installed-codex-models.ts's shape). */
export type HostCodexModels = InstalledCodexModels

/** A version as the record keeps it. */
const RECORD_VERSION_RE = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,40})?$/
/** A reasoning level's name, as the catalogue gives it (model-catalogue.ts). */
const LEVEL_NAME_RE = /^[a-z][a-z0-9_-]{0,31}$/

/** A model list as the record keeps it, read strictly; null when anything is off. */
function readHostCodexModels(v: unknown): HostCodexModels | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.version !== 'string' || !RECORD_VERSION_RE.test(o.version) || !Array.isArray(o.models) || o.models.length === 0 || o.models.length > 256) return null
  const models: Array<{ id: string; label: string; efforts?: string[] }> = []
  for (const m of o.models as unknown[]) {
    if (!m || typeof m !== 'object') return null
    const e = m as Record<string, unknown>
    if (!isCodexModelId(e.id)) return null
    const label = hostText(e.label, 64) ?? e.id
    if (e.efforts !== undefined && (!Array.isArray(e.efforts) || e.efforts.length > 16 || !e.efforts.every((x) => typeof x === 'string' && LEVEL_NAME_RE.test(x)))) return null
    models.push({ id: e.id, label, ...(Array.isArray(e.efforts) ? { efforts: [...(e.efforts as string[])] } : {}) })
  }
  return { version: o.version, models }
}

/** The record's Codex, read strictly; null when it names none or is off.
 *  Its path is a host path of the record's flavour (2.1.3-beta.30). */
function readHostCodex(v: unknown, flavour: HostFlavour): RemoteMachineRecord['codex'] | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const p = hostPath(o.path, 4096, flavour)
  if (!p) return null
  const version = typeof o.version === 'string' && RECORD_VERSION_RE.test(o.version) ? o.version : null
  const models = o.models === undefined ? null : readHostCodexModels(o.models)
  return { path: p, version, ...(models ? { models } : {}) }
}

/** `git --version`'s first line (`git version 2.43.0`) as the record keeps it. */
export function gitVersionOf(line: string | undefined): string | null {
  const m = /^git version (\d{1,6}\.\d{1,6}(?:\.\d{1,6}){0,2})(?:[ .][\x21-\x7e ]{0,80})?$/.exec((line ?? '').trim())
  return m ? m[1] : null
}

/** Whether a machine's logind ends the user's processes at logout, as its
 *  last Check read it (2.1.3-beta.19 section 1.2): `on` when KillUserProcesses
 *  is yes and the user is not in KillExcludeUsers; `off` when it is no, or the
 *  user is excluded; `unknown` on a record no Check of this build wrote (no
 *  logind field: a Check mends it); `unread` when this build's Check read
 *  nothing (no loginctl there, or no logind). Only `off` lets an SSH
 *  Persistent tab's session outlive its connection there (route.ts); now
 *  such a tab goes through the helper not kept on an `on`
 *  machine, and every tab's holder there starts from an exec kept open for
 *  it. An `unread` machine kept what it had before 2.1.3-beta.38:
 *  the one-shot hold, and the usual path for an SSH Persistent tab
 *  (a Codex one went through the helper not kept); since then it takes every
 *  such tab through the helper, not kept (below). The Check reads the
 *  logind manager's own settings (scripts.ts LOGIND_READS), not the ssh
 *  login's session, so how the machine's sshd makes logins (its UsePAM)
 *  changes nothing here: a login that is no logind session, on a machine
 *  whose logind reads `on`, still reads `on`, and its anchored holder, which
 *  then sits in no session scope, outlives its exec, which does no harm.
 *  The user's Linger is read and shown, and decides nothing: a holder runs
 *  in the login's own scope, which KillUserProcesses ends whatever Linger
 *  says. 2.1.3-beta.29 (plan decision D8): a Mac has no logind and no
 *  loginctl, and a holder there outlives the login that started it (probe
 *  P3, and the CI leg's keep-through-a-quit run on every aggregate), so a
 *  Darwin record reads `off` whatever its Check read. 2.1.3-beta.30 (plan
 *  step L5.6): a Windows machine has no logind; what decides there is
 *  whether a holder its Check started left the ssh logon's job (its
 *  `jobReading`): `left` reads `off`, as it outlives the connection that
 *  started it; `stayed`, or no reading, reads `on`, so every holder there
 *  starts from an exec kept open for it and no SSH Persistent tab is kept. */
export type LogoutCleanUp = 'on' | 'off' | 'unknown' | 'unread'
export function logoutCleanUp(m: Pick<RemoteMachineRecord, 'logind' | 'user' | 'os' | 'jobReading'>): LogoutCleanUp {
  if (m.os === 'Darwin') return 'off'
  if (m.os === WINDOWS_SYSTEM) return m.jobReading === 'left' ? 'off' : 'on'
  const l = m.logind
  if (!l) return 'unknown'
  if (l.kill === 'no') return 'off'
  if (l.kill === 'yes') return l.exclude.split(/\s+/).includes(m.user) ? 'off' : 'on'
  return 'unread'
}

/** A Windows card's line where its SSH Persistent tabs are kept (screen S3). */
export const WINDOWS_KEPT_NOTE = 'SSH Persistent tabs are kept here after a disconnect, until you end them.'
/** A Windows card's line where they are not (screen S3): its machine ends
 *  a holder with the connection that started it. The line is this short
 *  sentence alone; why, and what a tab does next, is WINDOWS_NOT_KEPT_MORE,
 *  in its tooltip and for a screen reader (the approved page). */
export const WINDOWS_NOT_KEPT_NOTE = 'SSH Persistent tabs are not kept here (no re-attach).'
/** The rest of the not-kept line (screen S3): its title and its screen-reader text. */
export const WINDOWS_NOT_KEPT_MORE = 'This machine ends a session when its connection closes. A tab\'s next start carries on its conversation.'
/** 2.1.3-beta.30 (screens S3 and S5): where a Windows machine's folder is,
 *  in the words its card and its answers use (shared remoteAiccFolder, which
 *  the card's Remove question uses too); `~/.aicc` on any other. */
export const WINDOWS_AICC_FOLDER = remoteAiccFolder(true)
export function aiccFolderOf(m: Pick<RemoteMachineRecord, 'flavour'>): string {
  return remoteAiccFolder(m.flavour === 'windows')
}

/** The card's line for a machine where SSH Persistent tabs are not kept
 *  until ended by the helper (logind), or undefined where they are.
 *  An `on` machine takes them through the helper not kept ("no
 *  re-attach"); an `unread` one kept them on the usual path,
 *  but for a Codex session, which has none and went through the
 *  helper not kept, and an `unknown` one kept them on the usual path until a
 *  Check. 2.1.3-beta.38 (the remote cutover, ADR-046; its fix round): an
 *  `unread` one takes every one through the helper not kept, and an
 *  `unknown` one starts none until a Check, as the route does (route.ts
 *  cleanUpUnread, cleanUpUnknown). A Mac reads `off` (D8), so its card has no line.
 *  2.1.3-beta.30 (plan step L5.6, screen S3): a Windows card always has one,
 *  which names no logind: kept (muted) or not kept (a warning). */
export function persistentNote(m: Pick<RemoteMachineRecord, 'logind' | 'user' | 'os' | 'jobReading'>): string | undefined {
  const c = logoutCleanUp(m)
  if (m.os === WINDOWS_SYSTEM) return c === 'off' ? WINDOWS_KEPT_NOTE : WINDOWS_NOT_KEPT_NOTE
  if (c === 'off') return undefined
  const linger = m.logind?.linger === 'yes' || m.logind?.linger === 'no' ? `, Linger ${m.logind.linger}` : ''
  if (c === 'on') return `SSH Persistent tabs are not kept here (no re-attach): a session ends with its tab, a quit or a lost connection, and its next start carries on its conversation. Its logind ends your processes when you log out (KillUserProcesses yes${linger}).`
  if (c === 'unread') return 'SSH Persistent tabs are not kept here (no re-attach): they go through the session helper, and a session ends with its tab, a quit or a lost connection. Its last check got no answer from logind (no loginctl there, or no logind).'
  return 'SSH Persistent tabs start nothing here: its last check did not read whether logind ends your processes when you log out. Press Check.'
}

/** A card's persistent line, its tone and (the not-kept Windows line) its
 *  rest, as views() gives them; nothing where the card has no line. */
function persistentFields(m: Pick<RemoteMachineRecord, 'logind' | 'user' | 'os' | 'jobReading'>): Pick<RemoteMachineView, 'persistentNote' | 'persistentTone' | 'persistentMore' | 'persistentCode'> {
  const note = persistentNote(m)
  if (!note) return {}
  // 2.1.3-beta.32 (plan D57): the SSH Persistent row's code, from the same reading as the note.
  const code = persistentReasonCode(m.os === WINDOWS_SYSTEM, logoutCleanUp(m))
  const coded = code ? { persistentCode: code } : {}
  if (note === WINDOWS_KEPT_NOTE) return { persistentNote: note, persistentTone: 'none', ...coded }
  return { persistentNote: note, persistentTone: 'warn', ...(note === WINDOWS_NOT_KEPT_NOTE ? { persistentMore: WINDOWS_NOT_KEPT_MORE } : {}), ...coded }
}

/** 2.1.3-beta.29 (plan decision D7): whether a machine's row of the host
 *  table is one with no vendor CLI build. No row of the table is one while
 *  the 32-bit ARM Linux row is on HOLD (plan step L5.11); the rule stays for
 *  its return. */
function noCliRow(m: Pick<RemoteMachineRecord, 'os' | 'arch'>): boolean {
  return hostHelperRow(m.os, m.arch)?.vendorCli === false
}

/** A machine as its card names it (2.1.3-beta.19 release smoke): its label,
 *  then user@host:port. The notices of an Add, a Check, a Remove and an End
 *  name it so, not by its bare address, and so does its card's Remove
 *  question (the view's name, PR 763 fix round 9). */
export function machineName(m: Pick<RemoteMachineRecord, 'label' | 'user' | 'host' | 'port'>): string {
  return `${hostText(m.label, 200) ?? `${m.user}@${m.host}`} (${m.user}@${m.host}:${m.port})`
}

/**
 * Another entry of `list` that is the computer `m` describes: the same user
 * and a host key in common (2.1.3-beta.32, plan D40), never `m`'s own entry
 * (`did`; a look not added yet has none). Connect's rule once it has looked,
 * and Remove's: what that user keeps there outside an entry's own folder (the
 * accounts signed in, the app's skills) serves the other entry too. An entry
 * with no host key on record matches nothing.
 */
function sameComputer(list: readonly RemoteMachineRecord[], m: { did?: string; user: string; hostKeys?: readonly string[] }): RemoteMachineRecord | undefined {
  const keys = m.hostKeys ?? []
  return list.find((o) => o.did !== m.did && o.user === m.user && (o.hostKeys ?? []).some((k) => keys.includes(k)))
}

const LOGIND_WORD = /^(yes|no)$/
const LOGIND_USERS = /^[A-Za-z0-9_.@ -]{0,1024}$/
/** What a probe or a saved record says of logind, read strictly. */
function readLogind(kill: unknown, exclude: unknown, linger: unknown): { kill: string; exclude: string; linger: string } {
  return {
    kill: typeof kill === 'string' && LOGIND_WORD.test(kill) ? kill : '',
    exclude: typeof exclude === 'string' && LOGIND_USERS.test(exclude) ? exclude.trim() : '',
    linger: typeof linger === 'string' && LOGIND_WORD.test(linger) ? linger : '',
  }
}

interface RecordsFile {
  v: 1
  installId: string
  machines: RemoteMachineRecord[]
}

/** Where the records are kept. Tests hand one in memory. */
export interface MachineStore {
  /** The records as stored; null only when there are none yet (no file).
   *  Throws when they are there but do not read. A write still on its way
   *  reads as written. `fresh`: from the file, not from what a store kept in
   *  memory remembers (the read a WRITE is built on: it writes the whole list,
   *  so a machine added by another copy since the last check must be in it). */
  read(opts?: { fresh?: boolean }): unknown
  /** Keep `value`. The file's write settles once it is on the disk
   *  (2.1.3-beta.34: its flush off the main thread); one in memory may
   *  answer at once. */
  write(value: RecordsFile): void | Promise<void>
}

/** The name config-kept.ts keeps the records' text under (and says in its log lines). */
const KEPT_RECORDS_KEY = 'remote-machines'

/** What every use of records that are there but do not read throws: they are
 *  never written over, so no added machine and no install id is lost. */
export const RECORDS_UNREAD = 'the remote machines file does not read; it was left as it is'

/** The records file: written whole (a temporary file, flushed, then a rename),
 *  owner-only. A missing file reads as null, on every system (ENOENT, or
 *  ENOTDIR below something that is not a folder); any other failure (a busy
 *  file, a file that does not parse) throws.
 *
 *  2.1.3-beta.34 (freeze tracking, stall fix): the write, its flush and the
 *  rename run off the main thread (fs.promises), one at a time in the order
 *  given; the promise settles once the file is on the disk, or rejects as the
 *  write did. Until the newest one is on the disk, a read answers it, so no
 *  reader sees records older than the last write. A write that failed is
 *  forgotten: a read answers the file again.
 *
 *  2.1.3-beta.40 (FRZ40 pull request 2): with `kept` (the reader of a store kept in
 *  memory: config-kept.ts, kept-file-io.ts) the records are answered from the text the
 *  last good read or the last write that landed left, so a read makes no file call (66 an
 *  hour on the main thread). Only text that parsed is kept; a file gone is dropped; a
 *  change made by another copy of the app is seen after the check config-kept.ts (d)
 *  describes. What the caller gets is a fresh parse of the text each time. Without `kept`
 *  it is as it was: the file is read at every call. The only writer of the file is this
 *  store, but a copy of the app run beside this one on the same data folder, a hand edit
 *  or a restore may change it, and RemoteMachines writes the whole list: the read a write
 *  is built on is `fresh` (it reads the file and keeps what it read), so no machine added
 *  that way is lost by the next rename, add or check. */
export function fileStore(file: string, kept?: KeptIo): MachineStore {
  let pending: { text: string } | null = null
  let chain: Promise<void> = Promise.resolve()
  const writeNow = async (text: string): Promise<void> => {
    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    const fh = await fs.promises.open(tmp, 'w', 0o600)
    try {
      await fh.writeFile(text)
      await fh.sync()
    } finally {
      await fh.close()
    }
    await fs.promises.rename(tmp, file)
  }
  return {
    read: (opts) => {
      if (pending) return JSON.parse(pending.text)
      if (kept && !opts?.fresh) {
        const text = keptText(KEPT_RECORDS_KEY, file, kept)
        if (text !== null) {
          try {
            return JSON.parse(text)
          } catch {
            dropKept(KEPT_RECORDS_KEY) // only text that parsed is kept: read the file as a first read does
          }
        }
      }
      let text: string
      try {
        text = fs.readFileSync(file, 'utf8')
      } catch (err) {
        // Not there: no file (ENOENT), or one below something that is not a
        // folder, which macOS and Linux answer with ENOTDIR and Windows with
        // ENOENT (2.1.3-beta.34: until then ENOTDIR threw, so macOS and Linux
        // read "does not read" where Windows read "none yet").
        const code = (err as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          if (kept) dropKept(KEPT_RECORDS_KEY)
          return null
        }
        throw err
      }
      const parsed = JSON.parse(text)
      if (kept) keepText(KEPT_RECORDS_KEY, file, text, kept)
      return parsed
    },
    write: (value) => {
      const mine = { text: `${JSON.stringify(value, null, 2)}\n` }
      pending = mine
      // The text that landed is the one kept (never one that failed).
      const run = () => writeNow(mine.text).then(() => { if (kept) keepText(KEPT_RECORDS_KEY, file, mine.text, kept) })
      const done = chain.then(run, run).finally(() => { if (pending === mine) pending = null })
      chain = done.catch(() => { /* the caller has its own answer */ })
      return done
    },
  }
}

const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
/** Host text: at most `max` characters, no control or format character. */
export function hostText(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= max && !CONTROL.test(v) ? v : null
}
/** A host path: absolute, at most `max` bytes, no control or format character.
 *  2.1.3-beta.30 (plan lane L1): absolute as its machine's flavour reads it
 *  (host-flavour.ts hostPathIsAbsolute): a POSIX one starts with `/`, as
 *  before; a Windows one is a drive path in its one strict form. */
export function hostPath(v: unknown, max = 1024, flavour: HostFlavour = 'posix'): string | null {
  const s = hostText(v, max)
  return s && hostPathIsAbsolute(s, flavour) && Buffer.byteLength(s, 'utf8') <= max ? s : null
}
const LANG_RE = /^[A-Za-z0-9_.@-]{1,64}$/

/**
 * 2.1.3-beta.39 (containers under machines): the assistants' paths a container's own probe reads, for the
 * record its tab runs from: each from the login shell's lookup first, else the plain PATH's, as the
 * machine's own probe reads them. No version is read there (a tab in a container takes the paths).
 */
export function assistantPathsOf(values: ReadonlyMap<string, string>): Pick<RemoteMachineRecord, 'claudePath' | 'codex'> {
  const claudePath = hostPath(values.get('il-claude'), 4096) ?? hostPath(values.get('claude'), 4096)
  const codexPath = hostPath(values.get('il-codex'), 4096) ?? hostPath(values.get('codex'), 4096)
  return { claudePath, ...(codexPath ? { codex: { path: codexPath, version: null } } : {}) }
}

/**
 * What a record has before its container was read (container.ts provisionalRecord): the system, folder, shell and
 * search path every Linux container has, and an absolute path that always holds for each assistant (none is its own).
 */
export function placeholderPlace(): Pick<RemoteMachineRecord, 'os' | 'home' | 'shell' | 'shellIsSh' | 'path' | 'lang' | 'claudePath' | 'codex'> {
  const any = '/usr/bin/env'
  return { os: 'Linux', home: '/', shell: '/bin/sh', shellIsSh: true, path: '/usr/local/bin:/usr/bin:/bin', lang: null, claudePath: any, codex: { path: any, version: null } }
}

/** The most bytes of a machine's own name the app reads (the probes print
 *  at most 256, HOST_NAME_READS). */
export const HOST_NAME_READ_MAX = 256
const REPLACEMENT = String.fromCharCode(0xfffd)

/** Text cut to REMOTE_MACHINE_NAME_MAX characters, counted as code points,
 *  so no character is cut in two. */
function cutName(text: string): string {
  const chars = Array.from(text)
  return chars.length <= REMOTE_MACHINE_NAME_MAX ? text : chars.slice(0, REMOTE_MACHINE_NAME_MAX).join('').trimEnd()
}

/**
 * 2.1.3-beta.32 (plan D39, D43, A7): the machine's own name as
 * its probe printed it (hex, HOST_NAME_READS and the Windows probe's
 * `host-name`), read as text from another machine: its first line, trimmed,
 * cut to REMOTE_MACHINE_NAME_MAX characters. Null for none, for text that is
 * not hex or not UTF-8, and for a name that holds a control or format
 * character (one that could reorder or hide what the page shows).
 */
export function readHostName(hex: string | undefined): string | null {
  const text = hexText(hex, HOST_NAME_READ_MAX)
  if (text === null || text.includes(REPLACEMENT)) return null
  const line = text.split(/\r?\n/)[0].trim()
  if (!line || CONTROL.test(line)) return null
  return cutName(line)
}

/** 2.1.3-beta.32 (plan D39, A8): why a name the user gives a machine is not
 *  taken, or null: a string of one line, no control or format character, at
 *  most REMOTE_MACHINE_NAME_MAX characters once trimmed. '' is taken: it
 *  returns the machine to its own name. */
export function machineNameProblem(name: unknown): string | null {
  if (typeof name !== 'string') return 'it is not text'
  const t = name.trim()
  if (CONTROL.test(t)) return 'it holds a control character'
  if (Array.from(t).length > REMOTE_MACHINE_NAME_MAX) return `it is over ${REMOTE_MACHINE_NAME_MAX} characters`
  return null
}

/** The name a machine is shown by when the user gave it none (D39): its own
 *  name, else `user@host`. Never a saved config's name. */
export function ownName(m: Pick<RemoteMachineRecord, 'hostName' | 'user' | 'host'>): string {
  return m.hostName ?? `${m.user}@${m.host}`
}

/** A stored name, read back: one line, no control character, at most
 *  REMOTE_MACHINE_NAME_MAX characters (a longer label from before this beta
 *  keeps its 200, as it was read then). */
function storedName(v: unknown): string | null {
  const s = hostText(v, 4 * REMOTE_MACHINE_NAME_MAX)
  return s !== null && Array.from(s).length <= REMOTE_MACHINE_NAME_MAX ? s : null
}

/** A record's own name and its custom-name flag, read strictly: a flag whose
 *  label is not a name the user could have given reads as no flag. */
function readNameFields(r: Record<string, unknown>): Pick<RemoteMachineRecord, 'hostName' | 'customName'> {
  const hostName = storedName(r.hostName)
  return { ...(hostName ? { hostName } : {}), ...(r.customName === true && storedName(r.label) ? { customName: true as const } : {}) }
}

/** 2.1.3-beta.32 (plan D40): the most host keys a record keeps, one per type the probes read. */
export const HOST_KEYS_MAX = HOST_KEY_TYPES.length
const FINGERPRINT_RE = /^SHA256:[A-Za-z0-9+/]{43}$/
const HOST_KEY_LINE_RE = /^(ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|ssh-rsa) ([A-Za-z0-9+/]{1,5460}={0,2})(?:[ \t][^\r\n]*)?$/

/** 2.1.3-beta.32 (plan D40): an OpenSSH public key line's SHA-256
 *  fingerprint, as `ssh-keygen -l` shows it (`SHA256:` and the unpadded
 *  base64 of the key blob's hash); null for a line that is not one of the
 *  three types whose blob names that type. */
export function hostKeyFingerprint(line: string): string | null {
  const m = HOST_KEY_LINE_RE.exec(line.trim())
  if (!m) return null
  const blob = Buffer.from(m[2], 'base64')
  if (blob.length < 8 || blob.length > 4096) return null
  const n = blob.readUInt32BE(0)
  if (n !== m[1].length || blob.subarray(4, 4 + n).toString('latin1') !== m[1]) return null
  return `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}`
}

/** 2.1.3-beta.32 (plan D40): the fingerprints of the host keys a probe read
 *  (`host-key-<type>`, HOST_KEY_READS and the Windows probe's), each once. */
export function readHostKeys(values: ReadonlyMap<string, string>): string[] {
  const out: string[] = []
  for (const t of HOST_KEY_TYPES) {
    const text = hexText(values.get(`host-key-${t}`), 4096)
    const f = text ? hostKeyFingerprint(text.split(/\r?\n/)[0]) : null
    if (f && !out.includes(f)) out.push(f)
  }
  return out
}

/** A record's host keys, sign-in and key file, read strictly: each drops alone
 *  when off. A key file that breaks its rule (keyFileProblem) reads as none:
 *  the user's own keys and agent, as a record from before step L5.5. */
function readConnectFields(r: Record<string, unknown>): Pick<RemoteMachineRecord, 'hostKeys' | 'signIn' | 'keyFile'> {
  const k = r.hostKeys
  const keys = Array.isArray(k) && k.length > 0 && k.length <= HOST_KEYS_MAX && k.every((x) => typeof x === 'string' && FINGERPRINT_RE.test(x)) ? [...new Set(k as string[])] : null
  return {
    ...(keys ? { hostKeys: keys } : {}),
    ...(r.signIn === 'key' || r.signIn === 'password' ? { signIn: r.signIn } : {}),
    ...(typeof r.keyFile === 'string' && keyFileProblem(r.keyFile) === null ? { keyFile: r.keyFile } : {}),
  }
}

/** One record, read strictly; null when any field is off. `log` hears each
 *  container entry it drops (the record is kept without it). */
function readRecord(v: unknown, log?: (line: string) => void): RemoteMachineRecord | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const helper = r.helper as Record<string, unknown> | undefined
  const check = r.check as Record<string, unknown> | undefined
  if (typeof r.did !== 'string' || !DID_RE.test(r.did)) return null
  if (targetProblem({ host: r.host, port: r.port, user: r.user })) return null
  if (!helper || typeof helper.version !== 'string' || typeof helper.sha256 !== 'string' || typeof helper.folder !== 'string') return null
  if (!/^[0-9a-f]{64}$/.test(helper.sha256) || !/^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?-[0-9a-f]{12}$/.test(helper.folder)) return null
  if (!check || typeof check.at !== 'number' || typeof check.ok !== 'boolean') return null
  // 2.1.3-beta.30 (plan lane L1): a record with no flavour is a POSIX
  // machine's, as every record before; a flavour this build does not know
  // does not read.
  const flavour: HostFlavour | null = r.flavour === undefined ? 'posix' : isHostFlavour(r.flavour) ? r.flavour : null
  if (!flavour) return null
  const windows = flavour === 'windows'
  const home = hostPath(r.home, 1024, flavour)
  const shell = hostPath(r.shell, 4096, flavour)
  // A Windows record keeps no Path (plan C11): whatever its file holds there reads as ''.
  const p = windows ? '' : hostText(r.path, 32767)
  if (!home || !shell || p === null) return null
  // A record from before 2.1.3-beta.19 has no architecture's file named: its
  // system and architecture (Linux and x86_64 when it has none) give the row
  // (2.1.3-beta.29, plan section 5.2: both answers, never the architecture
  // alone).
  const os = hostText(r.os, 64) ?? 'Linux'
  const arch = hostText(r.arch, 64) ?? 'x86_64'
  // 2.1.3-beta.30: a Windows record is a Windows machine's and only it, so
  // neither kind of record can select the other's row of the host table.
  if (windows !== (os === WINDOWS_SYSTEM)) return null
  const own = windows ? readWindowsFields(r) : {}
  if (!own) return null
  // A Windows record names a Windows row's file, or none ('') where this
  // build has no row for it (lane L3 adds them): never a POSIX row's.
  const file = windows
    ? ((HOST_HELPER_ROWS.find((row) => row.os === WINDOWS_SYSTEM && row.path === helper.path) ?? hostHelperRow(os, arch))?.path ?? '')
    : HOST_HELPER_ROWS.find((row) => row.path === helper.path)?.path ?? hostHelperRow(os, arch)?.path ?? HOST_HELPER_ROWS[0].path
  return {
    did: r.did, host: r.host as string, port: r.port as number, user: r.user as string,
    label: hostText(r.label, 200) ?? `${r.user}@${r.host}`,
    // 2.1.3-beta.32 (plan D39, D43): its own name and whether the user named
    // it; a record from before this beta has neither and reads as before.
    ...readNameFields(r),
    // 2.1.3-beta.32 (plan D40, D41): its host keys and how it signs in.
    ...readConnectFields(r),
    // 2.1.3-beta.32 (plan D34): its tools reading, read strictly for its system.
    ...((): Pick<RemoteMachineRecord, 'tools'> => { const t = readStoredTools(r.tools, toolsSystemOf(os)); return t ? { tools: t } : {} })(),
    addedAt: typeof r.addedAt === 'number' ? r.addedAt : 0,
    os, arch,
    home, shell, shellIsSh: r.shellIsSh === true,
    claudePath: r.claudePath === null ? null : hostPath(r.claudePath, 4096, flavour),
    ...(r.claudePath !== null && typeof r.claudeVersion === 'string' && RECORD_VERSION_RE.test(r.claudeVersion) ? { claudeVersion: r.claudeVersion } : {}),
    path: p, lang: typeof r.lang === 'string' && LANG_RE.test(r.lang) ? r.lang : null,
    helper: { path: file, version: helper.version, sha256: helper.sha256, folder: helper.folder, ...(windows ? readHelperHashes(helper.hashes, helper.sha256) : {}) },
    ...(!windows && r.wslOwnServer === true ? { wslOwnServer: true as const } : {}),
    check: { at: check.at, ok: check.ok, ...(typeof check.detail === 'string' ? { detail: check.detail.slice(0, 300) } : {}), ...(check.unreachable === true ? { unreachable: true as const } : {}), ...(readCheckReach(check.reach) ? { reach: readCheckReach(check.reach) } : {}) },
    ...(typeof r.earlierKept === 'number' && Number.isInteger(r.earlierKept) && r.earlierKept > 0 && r.earlierKept <= EARLIER_COPIES_MAX ? { earlierKept: r.earlierKept } : {}),
    ...(isIpAddressText(r.seenFrom) ? { seenFrom: r.seenFrom } : {}),
    ...readSystemFields(r, check.at, check.ok),
    ...(r.logind && typeof r.logind === 'object' ? { logind: readLogind((r.logind as Record<string, unknown>).kill, (r.logind as Record<string, unknown>).exclude, (r.logind as Record<string, unknown>).linger) } : {}),
    ...((): Pick<RemoteMachineRecord, 'setup'> => { const t = readSetup(r.setup, os); return t ? { setup: t } : {} })(),
    ...(r.pictureShown === true ? { pictureShown: true as const } : {}),
    ...readReviewFields(r, flavour),
    ...readContainersField(r, log),
    ...own,
  }
}

/** 2.1.3-beta.39: a record's container entries, read strictly (shared/container-entries.ts):
 *  the ones that read, none as no field. */
function readContainersField(r: Record<string, unknown>, log?: (line: string) => void): Pick<RemoteMachineRecord, 'containers'> {
  const containers = readContainerEntries(r.containers, log)
  return containers.length > 0 ? { containers } : {}
}

/** The system a Windows record names (manifest.ts HostSystem). */
const WINDOWS_SYSTEM: HostSystem = 'Windows'

/** 2.1.3-beta.30 (plan step L5.3): a Windows record's three file hashes,
 *  read strictly: three SHA-256s, the helper's first; else none (its
 *  launchers then report a mismatch, and its next Check installs again). */
function readHelperHashes(v: unknown, sha256: string): { hashes?: string[] } {
  if (!Array.isArray(v) || v.length !== WINDOWS_HELPER_FILES.length || v[0] !== sha256) return {}
  return v.every((h) => typeof h === 'string' && SHA256_RE.test(h)) ? { hashes: [...(v as string[])] } : {}
}

/** 2.1.3-beta.30 (plan step L5.5): the one hash a machine's launchers check
 *  before every start: its helper's SHA-256 on a POSIX machine; on a Windows
 *  one, the launch hash of its three files (scripts-windows.ts
 *  windowsLaunchHash). Every caller that runs a launcher on a machine passes
 *  this, never `helper.sha256` alone. */
export function launchHash(m: Pick<RemoteMachineRecord, 'flavour' | 'helper'>): string {
  return m.flavour === 'windows' && m.helper.hashes?.length === WINDOWS_HELPER_FILES.length ? windowsLaunchHash(m.helper.hashes) : m.helper.sha256
}

/** 2.1.3-beta.30 (plan step L5.3): a Windows row's files in the order of
 *  WINDOWS_HELPER_FILES, each found by its manifest path (`<row>/<file>`,
 *  the helper first, then its console files), never by the order its
 *  extras were listed in; each with the name the install script takes. Null
 *  when a file of the three is not there exactly once. */
export interface WindowsHelperFile { file: string; size: number; sha256: string; part: string; name: string }
export function windowsFilesOf(h: BundledHostHelper): WindowsHelperFile[] | null {
  const all = [{ path: h.path, file: h.file, size: h.size, sha256: h.sha256 }, ...(h.extras ?? [])]
  if (all.length !== WINDOWS_HELPER_FILES.length) return null
  const out: WindowsHelperFile[] = []
  for (const name of WINDOWS_HELPER_FILES) {
    const tail = `/${name.replace(/\\/g, '/')}`
    const found = all.filter((f) => f.path.endsWith(tail))
    if (found.length !== 1) return null
    out.push({ file: found[0].file, size: found[0].size, sha256: found[0].sha256, part: name.slice(name.lastIndexOf('\\') + 1), name })
  }
  return out
}

/** The same for one of this build's helpers: a row with files beside its
 *  helper (a Windows row) by all of its files, in WINDOWS_HELPER_FILES'
 *  order. A Windows row whose files do not read gives its helper's hash
 *  alone, which no launcher there takes (its add stops at noArchHelper). */
function bundledLaunchHash(h: BundledHostHelper): string {
  if (!h.extras) return h.sha256
  const files = windowsFilesOf(h)
  return files ? windowsLaunchHash(files.map((f) => f.sha256)) : h.sha256
}

/** The script host a machine's execs name (host-scripts.ts): its flavour
 *  and, on a Windows machine, its outer shell, so a Windows machine runs
 *  the Windows table's script, never the sh one. Lane L6's second fix round
 *  (review NIT F12): the one definition; kept.ts re-exports it for the
 *  execs of a tab, the kept list, the host reads and the accounts (it
 *  imports this file already, so this file does not import it back). */
export function scriptHostOf(m: Pick<RemoteMachineRecord, 'flavour' | 'outerShell' | 'container'>): ScriptHost {
  return m.flavour === 'windows' ? { flavour: 'windows', ...(m.outerShell ? { outerShell: m.outerShell } : {}) } : { flavour: 'posix', ...(m.container ? { container: m.container } : {}) }
}

/** The CLI names the Windows probe looks for (its `L` value, plan C4).
 *  Lane L8 part 2 (part 1's open point 1, item G4): and git, found the same
 *  way (the probe's own lookup, no change to its script), whose version a
 *  Windows Check then reads (WINDOWS_GIT_VERSION_READ). */
export const WINDOWS_PROBE_CLIS = 'claude,codex,git'

/** Lane L8 part 2 (item G4): a Windows Check's read of git's version, the
 *  POSIX probe's own command (scripts.ts: `git --version`): the words after
 *  the path the probe found, and the variable `cliread` names its fresh,
 *  empty folder by. The command is written whole, as the probe's line is,
 *  and its words split from it, because of the guard in
 *  remote-launch.test.ts ("src/main/remote-helper names no flag or variable
 *  of a CLI"): it refuses any string in this folder that is exactly one
 *  flag, by shape, so a provider CLI's flags stay in that provider's
 *  package. git is not a provider CLI and its version words are not a
 *  provider's flag; the guard cannot tell whose flag a lone string is, so
 *  this folder never holds one, git's included. `git --version` reads no
 *  config; XDG_CONFIG_HOME is a config folder git reads only for a command
 *  that does, so pointing it there changes nothing else, and no
 *  profile-home variable is named (the WP1 guard in managed-launch.test.ts). */
const GIT_VERSION_COMMAND = 'git --version'
export const WINDOWS_GIT_VERSION_READ = Object.freeze({ words: Object.freeze(GIT_VERSION_COMMAND.split(' ').slice(1)), configVariable: 'XDG_CONFIG_HOME' })

/** The first Windows build the session helper runs on: Windows 10 version
 *  1809 and Windows Server 2019, the first with the pseudo console and an
 *  OpenSSH server of Windows' own. */
export const WINDOWS_MIN_BUILD = 17763

/** 2.1.3-beta.30 (plan step L5.6, screen S5): why a Windows machine is not
 *  added, in short plain words. Each is the Add's or the Check's whole
 *  answer, on its card. */
export const WINDOWS_TEXT = {
  oldWindows: (build: number) => `It runs Windows build ${build}. The session helper needs Windows 10 version 1809 (build ${WINDOWS_MIN_BUILD}) or later, or Windows Server 2019 or later.`,
  language: (mode: WindowsLanguageMode | null) => `PowerShell there runs in ${mode ?? 'a restricted language mode'} (a policy there sets it), and the session helper needs FullLanguage.`,
  unknownShell: (path: string) => `Its OpenSSH DefaultShell is ${path}, a shell the session helper does not know. Set it to cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash, then Add again.`,
  wslShell: (path: string) => `Its OpenSSH DefaultShell starts WSL (${path}), and a session there would end when Windows stops WSL. Set the DefaultShell to cmd.exe or PowerShell to add Windows itself, or add the Linux distribution through its own ssh server.`,
  wslFronted: 'It is WSL behind the Windows ssh server, and a session there would end when Windows stops WSL. Set the DefaultShell to cmd.exe or PowerShell to add Windows itself, or add the Linux distribution through its own ssh server.',
  missing: (names: readonly string[]) => `Its Windows sign-in over SSH has no ${names.join(', ')} set, which the session helper needs.`,
  posixLayer: (os: string) => `It answers as ${os}, a POSIX layer on Windows, and PowerShell there did not answer, so the session helper cannot run there.`,
  blocked: (why: string) => `Windows there did not start the session helper from your local application data folder; a policy there may block programs in it (${why})`,
  otherSystem: 'It is not the system it was when it was added. Remove it and add it again.',
  unread: (key: string, why: 'missing' | 'not-hex' | 'off') => `It gave an answer the session helper does not read (its ${key} line ${why === 'missing' ? 'is missing' : why === 'not-hex' ? 'is not hex' : 'is not in its form'}).`,
}

/** The selftest result's job reading (helper selftest.rs: `outside`, it
 *  left the ssh logon's job; `inside`, it stayed), as a record keeps it
 *  (host-flavour.ts WindowsJobReading); undefined for none or another word. */
export function selfTestJob(text: string, nonce: string): WindowsJobReading | undefined {
  const prefix = `${RESULT_PREFIX} ${nonce} `
  const line = text.split(/\r?\n/).find((l) => l.startsWith(prefix))
  if (!line) return undefined
  try {
    const job = (JSON.parse(line.slice(prefix.length)) as { job?: unknown }).job
    return job === 'outside' ? 'left' : job === 'inside' ? 'stayed' : undefined
  } catch {
    return undefined
  }
}

/** 2.1.3-beta.30 (plan lane L1): a Windows record's own fields, read
 *  strictly: its outer shell and its Windows folder must read, or the
 *  record does not (null); a job reading that does not read is left out,
 *  as one not read. A POSIX record's are never read. Lane L6's second fix
 *  round: its local application data folder (`local`), when it reads as a
 *  Windows path, else left out, as one not read (a record of an earlier
 *  build has none: no migration); and (review MAJOR F5(b)) its ssh shell's
 *  program (`outerShellPath`), only for PowerShell 7 or Git Bash and only
 *  when it is a Windows path that names that very shell, else left out the
 *  same way. */
function readWindowsFields(r: Record<string, unknown>): Pick<RemoteMachineRecord, 'flavour' | 'outerShell' | 'jobReading' | 'systemRoot' | 'local' | 'outerShellPath'> | null {
  if (!isWindowsOuterShell(r.outerShell)) return null
  const systemRoot = hostPath(r.systemRoot, 260, 'windows')
  if (!systemRoot) return null
  const local = hostPath(r.local, 1024, 'windows')
  const outerShellPath = keptShellPath(r.outerShell, r.outerShellPath, systemRoot)
  return { flavour: 'windows', outerShell: r.outerShell, ...(isWindowsJobReading(r.jobReading) ? { jobReading: r.jobReading } : {}), systemRoot, ...(local ? { local } : {}), ...(outerShellPath ? { outerShellPath } : {}) }
}

/** Lane L6's second fix round (review MAJOR F5(b)): the ssh shell's program
 *  a Windows record keeps (`outerShellPath`), for PowerShell 7 or Git Bash:
 *  `path` when it is a Windows path the probe's own reader names as that
 *  shell (windows-probe.ts windowsShellOf), else null. None for cmd.exe or
 *  Windows PowerShell, whose programs a launch takes from SystemRoot. */
export function keptShellPath(shell: WindowsOuterShell, path: unknown, systemRoot: string): string | null {
  if (shell !== 'pwsh' && shell !== 'git-bash') return null
  const p = hostPath(path, 1024, 'windows')
  if (!p) return null
  const read = windowsShellOf(p, systemRoot)
  return read.kind === 'shell' && read.shell === shell ? p : null
}

/** A time a record keeps: a whole number of ms after the epoch. */
function recordTime(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null
}

/** 2.1.3-beta.23: a record's system and when the machine
 *  last answered, read strictly. A record no Check of this build wrote has
 *  neither: its system is not known until its next Check, and it was last
 *  seen at its last passed check, else at its Add (both had an answer from
 *  it). */
function readSystemFields(r: Record<string, unknown>, checkAt: number, checkOk: boolean): Pick<RemoteMachineRecord, 'release' | 'seenAt'> {
  const release = readRecordRelease(r.release)
  const seenAt = recordTime(r.seenAt) ?? (checkOk ? recordTime(checkAt) : null) ?? recordTime(r.addedAt)
  return { ...(release ? { release } : {}), ...(seenAt !== null ? { seenAt } : {}) }
}

/** 2.1.3-beta.21: a record's Codex and git fields, read strictly; each one
 *  off is left out. */
function readReviewFields(r: Record<string, unknown>, flavour: HostFlavour): Pick<RemoteMachineRecord, 'codex' | 'git'> {
  const codex = readHostCodex(r.codex, flavour)
  const git = typeof r.git === 'string' && /^\d{1,6}\.\d{1,6}(?:\.\d{1,6}){0,2}$/.test(r.git) ? r.git : null
  return { ...(codex ? { codex } : {}), ...(git ? { git } : {}) }
}

/** A saved session config, as much of it as Add reads. */
export interface SavedConfigLike {
  id?: unknown
  label?: unknown
  sessionType?: unknown
  sshConfig?: {
    host?: unknown
    port?: unknown
    username?: unknown
    hasPassword?: unknown
    remoteOs?: unknown
  }
}

/** A saved config's id, as Connect's `fromConfig` takes it (the prepare door's shape). */
const CONFIG_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

/**
 * 2.1.3-beta.32 (step L5.5): whether saved config `id` is an
 * SSH config of this computer that keeps a password for exactly `target`:
 * its address, user and port (22 where it names none, as the askpass reads
 * it, askpass.ts savedPasswordFor). Only then may Connect's first contact
 * take a saved password (ownPassword), which the askpass releases to this
 * target alone; the password itself is read from the credential store at
 * the ssh, never here.
 */
export function configKeepsPassword(configs: unknown, id: string, target: SshTarget): boolean {
  if (!Array.isArray(configs)) return false
  const c = (configs as SavedConfigLike[]).find((x) => !!x && x.id === id)
  const s = c && c.sessionType === 'ssh' ? c.sshConfig : undefined
  return !!s && s.hasPassword === true && s.host === target.host && (s.port ?? 22) === target.port && s.username === target.user
}

/** How the last ssh to `target` that its machine let in signed in, as the
 *  askpass saw it (SshSignIn.signedInBy), or null where it cannot say. */
function signedInByOf(sign: SshSignIn | undefined, target: SshTarget): RemoteSignInKind | null {
  if (!sign?.signedInBy) return null
  try {
    const by = sign.signedInBy(target)
    return by === 'key' || by === 'password' ? by : null
  } catch { return null }
}

/** A Check's sentence for a machine where neither CLI was found (2.1.3-beta.25
 *  phase 2), exported so a live test compares against it (2.1.3-beta.29, plan
 *  steps L4.4 and L5.10). A machine of a host table row with no vendor CLI
 *  build (D7) is never told it. */
export const NO_CLI_FOUND = 'Neither Claude Code nor Codex was found on it (not on the PATH of its login shell)'
/** 2.1.3-beta.30: the same on a Windows machine, whose probe looks on the
 *  logon's Path and in the usual install folders (scripts-windows.ts probe). */
export const WINDOWS_NO_CLI_FOUND = NO_CLI_FOUND.replace('the PATH of its login shell', 'its Path or in the usual places')

/** Plain sentences of the flow. */
export const MACHINE_TEXT = {
  noConsent: 'Nothing was sent: the question was not answered, or it was asked more than ten minutes ago. Press Add again.',
  notFound: 'That machine is not on this computer\'s list.',
  // 2.1.3-beta.32 (plan D39): a name Rename does not take, and why.
  nameRefused: (why: string) => `That name was not taken: ${why}.`,
  // 2.1.3-beta.32 (plan D38, D56): Connect's refusals before contact.
  connectRefused: (why: string) => `It cannot be added: ${why}.`,
  passwordNoStore: 'A password cannot be kept on this computer: its credential store is not available.',
  passwordNotUsable: (why: string) => `It signs in with a password, which the session helper cannot use from this app now: ${why}.`,
  // 2.1.3-beta.32 step L5.5: what Connect does not take from the Add panel,
  // and why (never the password itself).
  keyFileRefused: (why: string) => `That key file cannot be given to ssh: ${why}.`,
  passwordRefused: (why: string) => `That password cannot be given to ssh: ${why}.`,
  // 2.1.3-beta.32 lane L5's fix round (plan D57): the Add flow's and an
  // action's sentences, each with its code (MACHINE_TEXT_CODES).
  addedAlready: 'Added already.',
  addedUseCheck: 'That machine is added already. Use Check.',
  beingAdded: 'That machine is being added already.',
  // 2.1.3-beta.45: Stop, while an Add runs.
  stopped: 'The Add was stopped.',
  busy: 'That machine is busy with another action.',
  configNotFound: 'That saved config is not an SSH config this computer has.',
  noWindowsHelper: 'This build of the app carries no session helper for a Windows machine, so its remote OS set to Windows cannot be added from it.',
  noPosixHelper: 'This build of the app carries no session helper for a Linux machine or a Mac.',
  // 2.1.3-beta.30 (screen S5): Remove on a Windows machine with a file in use in its folder there.
  removeInUse: (host: string) => `Not everything was removed from ${host}: a file in the helper's folder there is in use. Close what is using it, or wait a moment, then press Remove again.`,
  // 2.1.3-beta.29 (plan section 5.1): a host whose two answers select no row
  // of the fixed table, then the rows this build carries a helper for, by
  // their names (a semicolon between two, as a name may hold a comma).
  noRow: (os: string, arch: string, carried: readonly string[]) => `It is ${os} on ${arch}. This build of the app adds only these machines: ${carried.join('; ')}.`,
  // `name`: the row's whole name (manifest.ts HostHelperRow.name), in brackets,
  // as a name may hold a comma ("Mac, Apple silicon").
  noArchHelper: (name: string) => `This build of the app carries no session helper for this kind of machine (${name}), so nothing was installed on it.`,
  changed: 'The app\'s session helper changed after the question was asked, so nothing was sent. Press Add again.',
  // The app's helper file changed while an Add or a Check read it to send it.
  readChanged: 'The app\'s session helper changed while it was being read. Try again.',
  noHashTool: 'The machine has no sha256sum, shasum or openssl, so the helper file cannot be checked there. Nothing was left on it.',
  hashMismatch: (hex: string) => `The file on the machine did not match the installer's (SHA-256 ${hex.slice(0, 12)}), so it was removed and nothing was left on it.`,
  inUse: (n: number) => `${n === 1 ? 'A tab runs' : `${n} tabs run`} through the session helper on this machine. Close ${n === 1 ? 'it' : 'them'} first.`,
  holds: (n: number) => `The session helper on this machine still holds ${n === 1 ? 'a session' : `${n} sessions`}. End ${n === 1 ? 'it' : 'them'} first: a session kept until it is ended is listed on this machine's card, with End; a plain SSH tab's ends when you close the tab, or two minutes after a lost connection.`,
  // 2.1.3-beta.24: what a Check adds about the earlier
  // builds' helper folders there, each sentence after a space.
  earlierRemoved: (n: number, size: string) => ` Removed ${n} earlier ${n === 1 ? 'copy' : 'copies'} of the session helper there (${size}).`,
  earlierKept: (n: number) => ` Kept ${n} earlier ${n === 1 ? 'copy' : 'copies'} that a session kept there may still use; a Check after that session ends removes ${n === 1 ? 'it' : 'them'}.`,
  // 2.1.3-beta.25: the folders of sessions that ended
  // there (a quit or a dropped connection left them), after a space.
  endedRemoved: (n: number, size: string) => ` Removed the files of ${n === 1 ? 'an ended session' : `${n} ended sessions`} there (${size}).`,
  // 2.1.3-beta.31 (lane L18): Add's or Check's probes got no answer from a
  // machine that was reached: the two shells in the order asked, and its ssh
  // shell when what it printed says which (shellNamedBy).
  noAnswer: (host: string, windowsFirst: boolean, shell: string | null) => `${host} was reached, but neither ${windowsFirst ? 'PowerShell nor /bin/sh' : '/bin/sh nor PowerShell'} answered the session helper's questions there${shell ? ` (its ssh shell is ${shell})` : ''}.`,
  // And where each probe's ssh ended with 255 and nothing was printed at all.
  silent: (host: string) => `${host} did not answer the session helper's questions: ssh ended with exit 255 each time and said nothing of why.`,
  // And where nothing shows that anything ran there (an exit but ssh's own 255,
  // anything printed on standard output, a shell's words), so no word is said of
  // whether the machine was reached: ssh printed nothing the app knows.
  unknownEnd: (host: string) => `${host} did not answer the session helper's questions: ssh ended without an answer, and nothing it printed says why in words the app knows.`,
}

/**
 * 2.1.3-beta.32 (plan D57): the short code beside each of MACHINE_TEXT's
 * sentences, whose line the page draws (machine-reason-words.ts). null: no
 * code has that meaning yet, and the page draws the sentence as data (lane
 * L10 words them; the CONTEXT.d fragment lists them).
 */
export const MACHINE_TEXT_CODES: Readonly<Record<keyof typeof MACHINE_TEXT, MachineReasonCode | null>> = Object.freeze({
  noConsent: 'question-expired',
  notFound: 'machine-not-listed',
  nameRefused: 'name-refused',
  connectRefused: 'target-refused',
  passwordNoStore: 'password-no-store',
  passwordNotUsable: 'password-not-usable',
  keyFileRefused: 'key-file-refused',
  passwordRefused: 'password-refused',
  addedAlready: 'added-already',
  addedUseCheck: 'added-already',
  beingAdded: 'being-added',
  stopped: null,
  busy: 'machine-busy',
  configNotFound: 'config-not-found',
  noWindowsHelper: 'no-system-helper',
  noPosixHelper: 'no-system-helper',
  removeInUse: null,
  noRow: null,
  noArchHelper: null,
  changed: null,
  readChanged: null,
  noHashTool: null,
  hashMismatch: null,
  inUse: null,
  holds: null,
  earlierRemoved: null,
  earlierKept: null,
  endedRemoved: null,
  noAnswer: null,
  silent: null,
  unknownEnd: null,
})

const TEXT_MARK = String.fromCharCode(0)
/** The code, and the data after its line, of a sentence of MACHINE_TEXT that has one (plan D57); null for any other. */
export function machineTextCode(message: string): { code: MachineReasonCode; data?: string } | null {
  for (const [k, v] of Object.entries(MACHINE_TEXT) as Array<[keyof typeof MACHINE_TEXT, unknown]>) {
    const code = MACHINE_TEXT_CODES[k]
    if (!code) continue
    if (typeof v === 'string') { if (v === message) return { code }; continue }
    // A sentence made from data: its fixed start and end, and the data between them.
    const probe = (v as (x: string) => string)(TEXT_MARK)
    const [head, tail] = probe.split(TEXT_MARK)
    if (message.length > head.length + tail.length && message.startsWith(head) && message.endsWith(tail)) return { code, data: message.slice(head.length, message.length - tail.length) }
  }
  return null
}

/**
 * 2.1.3-beta.31 (lane L18): the ssh shell a machine's probes ran in, when
 * what they printed holds one of Windows' two shells' own words (in English)
 * for a program they did not find: cmd.exe's "is not recognized as an
 * internal or external command", or PowerShell's "is not recognized as the
 * name of a cmdlet" (Windows PowerShell) or "as a name of a cmdlet"
 * (PowerShell 7). 2.1.3-beta.43: also cmd.exe's line for a path it does not
 * find, "The system cannot find the path specified.", which is what the first
 * contact's /bin/sh leaves there now that no piece of its text is run: as the
 * whole line only, never as part of another program's sentence, and only after
 * the two shells' words above. Null for anything else: no shell is guessed.
 * A Windows in another language says these in its own words, so none of them
 * is read there: the sentence about a machine that was reached then names no
 * ssh shell, and a link lost just after such words reads as ssh not connecting
 * ("could not be reached").
 */
export function shellNamedBy(results: readonly Pick<ExecResult, 'stdout' | 'stderr'>[]): string | null {
  const text = results.map((r) => `${r.stdout}\n${r.stderr}`).join('\n')
  if (/is not recognized as an internal or external command/i.test(text)) return 'cmd.exe'
  if (/is not recognized as (?:the|a) name of a cmdlet/i.test(text)) return 'PowerShell'
  if (/^The system cannot find the path specified\.\r?$/m.test(text)) return 'cmd.exe'
  return null
}

/** This build's host helpers, each checked against its manifest
 *  (manifest.ts readBundledHostHelpers), or why there is none. */
export type BundledHelpers = { ok: true; helpers: BundledHostHelper[] } | { ok: false; why: string }

/** This build's host helpers as Add and the Machines state read them: the
 *  manifest reader's answer (manifest.ts readBundledHostHelpers), its
 *  sentences as it says them (2.1.3-beta.29: a build with no usable helper,
 *  or a changed one, is named without a system, as Add takes more than
 *  Linux machines). */
export async function readBuildHelpers(where: Parameters<typeof readBundledHostHelpers>[0]): Promise<BundledHelpers> {
  return readBundledHostHelpers(where)
}

/** A helper's row as Add's sentences and its question name it: the row's
 *  whole name ("Linux x86-64", "Mac, Apple silicon"), found by its id, never
 *  by an architecture. */
function rowName(h: BundledHostHelper): string {
  return hostHelperRowById(h.id)?.name ?? h.id
}

/** What a Check's sweep did with one kind of folder on a machine: each folder
 *  it removed, with its size, and each it kept. The earlier builds' helper
 *  folders (2.1.3-beta.24: kept while a session kept there
 *  may still use one), and the sessions' own folders (2.1.3-beta.25,
 *  kept while the session's holder has a record). */
interface SweptFolders {
  removed: Array<{ name: string; bytes: number }>
  kept: string[]
}

/** Both kinds, as a Check's answer names them. */
interface Swept {
  copies: SweptFolders
  ended: SweptFolders
  /** 2.1.3-beta.32 (lane L15): the sweep's script answered to its end, so
   *  its kept copies are all it kept. Absent: it did not run, or was cut. */
  answered?: true
}

const NO_SWEEP: Swept = { copies: { removed: [], kept: [] }, ended: { removed: [], kept: [] } }
/** The most helper folders one answer is read for: a sweep names a handful. */
const EARLIER_COPIES_MAX = 64
/** A removed folder as the sweep prints it: `<name>:<bytes>`. */
const REMOVED_COPY_RE = /^([^:]{1,80}):(0|[1-9][0-9]{0,9})$/

/** One kind's `<key>-removed` and `<key>-kept` lines (scripts.ts
 *  SWEEP_EARLIER_HELPERS, `helpers`; SWEEP_GONE_FOLDERS, `sessions`), read
 *  strictly: a folder is named only when its name passes `name` (the
 *  helper's HELPER_FOLDER_RE, or the session id's SID_RE) and its size is
 *  plain digits; `unread` counts the words that are not. At most `max` of
 *  each line are named; `more` counts the well-formed words past that (the
 *  session folders' sweep stops at that many, scripts.ts SWEEP_SESSIONS_MAX,
 *  so only an answer this build's script does not give has any). Nothing
 *  read here is used again on the machine. */
function readSwept(values: ReadonlyMap<string, string>, key: 'helpers' | 'sessions', name: RegExp, max: number): SweptFolders & { unread: number; more: number } {
  const words = (k: string): string[] => (values.get(k) ?? '').split(' ').filter((w) => w !== '')
  const out: SweptFolders & { unread: number; more: number } = { removed: [], kept: [], unread: 0, more: 0 }
  for (const w of words(`${key}-removed`)) {
    const m = REMOVED_COPY_RE.exec(w)
    if (!m || !name.test(m[1])) out.unread++
    else if (out.removed.length < max) out.removed.push({ name: m[1], bytes: Number(m[2]) })
    else out.more++
  }
  for (const w of words(`${key}-kept`)) {
    if (!name.test(w)) out.unread++
    else if (out.kept.length < max) out.kept.push(w)
    else out.more++
  }
  return out
}

/** A folder's size as a log line gives it. */
function bytesText(n: number): string {
  return n === 1 ? '1 byte' : `${n} bytes`
}

/** What the log says of a Check's sweep that did not end `end ok`, by how far
 *  its answer came (2.1.3-beta.25). The script
 *  removes each folder inside its loop and prints the kind's lines only after
 *  it, and a link that drops does not stop it on the machine: so an answer
 *  that ends after the launcher started it, before a kind's removed line, may
 *  leave removals unnamed, and the log says so. `end` is the end line read
 *  (null when none came), `ran` whether the launcher's hash line said ok.
 *  Null when the whole answer came (ssh failed after it: all is named). */
function sweepCutText(end: string | null, lines: ReadonlyMap<string, string>, ran: boolean, why: string): string | null {
  if (end === 'ok') return null
  // A refusal (each comes before the session folders' loop), or a launcher that ran nothing.
  if (end !== null || !ran) return `its session folders were not checked (${why})`
  if (lines.has('sessions-removed')) return `its answer ended before its last line (${why})`
  if (lines.has('helpers-removed')) return `its answer ended before it named the session folders it went through (${why}); any it removed are not named`
  return `its answer ended before it named the earlier helper folders and session folders it went through (${why}); any it removed are not named`
}

/** A size as a Check's answer says it: MB with one decimal, or KB under 0.1 MB
 *  (exported for its own boundary test in machines.test.ts). */
export function sizeText(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  return mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`
}

/** What a Check's answer adds about its sweep: the earlier copies it removed
 *  and kept, then the ended sessions' folders it removed ('' for none). A
 *  session folder kept is a running session's own: the log names it, and the
 *  answer does not. */
function sweptText(s: Swept): string {
  const total = (f: SweptFolders): string => sizeText(f.removed.reduce((n, x) => n + x.bytes, 0))
  const removed = s.copies.removed.length > 0 ? MACHINE_TEXT.earlierRemoved(s.copies.removed.length, total(s.copies)) : ''
  const kept = s.copies.kept.length > 0 ? MACHINE_TEXT.earlierKept(s.copies.kept.length) : ''
  const ended = s.ended.removed.length > 0 ? MACHINE_TEXT.endedRemoved(s.ended.removed.length, total(s.ended)) : ''
  return `${removed}${kept}${ended}`
}

/** The refusal words a script prints, as sentences. */
const REFUSED: Record<string, string> = {
  'home-not-absolute': 'its home folder is not an absolute path',
  'home-is-root': 'its home folder is /',
  'home-not-a-folder': 'its home folder is not a real folder',
  'home-not-yours': 'its home folder belongs to another user',
  'home-open-to-others': 'its home folder, or a folder above it, can be written by other users',
  'home-folder-owner': 'a folder above its home belongs to another user',
  'aicc-folder-not-private': '~/.aicc there is not a private folder of yours',
  'device-folder-not-private': 'the helper\'s folder there is not a private folder of yours',
  'not-this-install': 'the helper\'s folder there belongs to another install of the app',
  'cannot-make-aicc-folder': '~/.aicc could not be made there',
  'cannot-make-device-folder': 'the helper\'s folder could not be made there',
  'cannot-write-owner': 'the helper\'s folder could not be marked as this install\'s',
  'cannot-make-helper-folder': 'the helper\'s folder could not be made there',
  'helper-folder-not-private': 'the helper\'s folder there is not private',
  busy: 'another upload to it is under way',
  'short-upload': 'the upload did not arrive whole',
  'cannot-set-mode': 'the helper file\'s mode could not be set',
  'nothing-staged': 'the uploaded file was not there to put in place',
  'cannot-replace': 'an older copy could not be replaced',
  // The sh table's commit (scripts.ts): its helper folder is a link or not a folder.
  'helper-folder-not-a-folder': 'the helper\'s folder there is not a real folder',
  'cannot-place': 'the file could not be put in place',
  'cannot-remove': 'its folder could not be removed',
  'still-there': 'its folder is still there',
  // A session's own files (2.1.3-beta.18 section 3.2: the files, unsession and sweep scripts).
  'bad-session': 'the session id is not one the helper takes',
  'cannot-make-sessions-folder': 'the sessions folder could not be made there',
  'sessions-folder-not-private': 'the sessions folder there is not a private folder of yours',
  'cannot-make-session-folder': 'the session\'s folder could not be made there',
  'session-folder-not-private': 'the session\'s folder there is not a private folder of yours',
  'short-file': 'a file did not arrive whole',
  'file-is-a-folder': 'a folder there has the name of one of the session\'s files',
  held: 'its holder still runs',
  // An account's own folder (2.1.3-beta.20 section 3: the accounts, account and signout scripts).
  'accounts-folder-not-private': '~/.aicc/accounts there is not a private folder of yours',
  'cannot-make-accounts-folder': '~/.aicc/accounts could not be made there',
  'cannot-make-account-folder': 'the account\'s folder could not be made there',
  'account-folder-not-the-apps': 'a folder there has the account\'s name but was not made by the app',
  'account-folder-elsewhere': 'the account\'s folder there was made by the app on another computer, which signs it in and out itself',
  'account-folder-not-private': 'the account\'s folder there is not a private folder of yours',
  'cannot-write-marker': 'the account\'s folder could not be marked as the app\'s',
  'cannot-make-shared-folder': 'a shared folder in ~/.claude could not be made there',
  'shared-folder-not-a-folder': '~/.claude there is not a folder',
  'shared-folder-not-yours': '~/.claude there belongs to another user',
  'cannot-relink': 'a link in the account\'s folder could not be replaced',
  'cannot-link': 'a link in the account\'s folder could not be made',
  // Lane L8 part 2's NIT round: a Windows account's copy of a shared file (scripts-windows.ts `account`), not a link.
  'cannot-copy': 'a shared file could not be read, or its copy in the account\'s folder could not be written',
  'settings-is-a-folder': 'a folder there has the name of the account\'s settings file',
  'bad-profile': 'the account\'s id is not one the app makes',
  // 2.1.3-beta.30 (plan steps L5.3 and L5.5): the Windows table's own words (scripts-windows.ts).
  'local-folder': 'its local application data folder is not on a drive',
  'folder-not-private': 'the helper\'s folder there is not a private folder of yours',
  'cannot-make-folder': 'the helper\'s folder could not be made there',
  'no-stdin-reader': 'PowerShell there gave no way to read the upload',
  'file-in-use': 'a file in the helper\'s folder there is in use',
  'language-mode': 'PowerShell there does not run in FullLanguage',
  // Lane L8 part 1's fix round: a loaded script's text that did not match its hash (C3).
  'bad-text': 'the script did not arrive whole there',
}

/** A refusal word a script printed, as a sentence. */
export function refusalText(word: string | null): string {
  return (word && REFUSED[word]) || `it refused (${word ?? 'no reason given'})`
}

/** What a `homeskills` run that ended well left as it was there, by kind, for one log line with no path; '' when nothing. */
export function homeSkillsLeft(said: ReadonlyMap<string, string>): string {
  return [
    said.get('skills') === 'linked' ? 'the skills folder there is a link, so nothing was changed' : '',
    said.has('linked') ? 'a linked skill folder was left as it is' : '',
    said.has('own') ? 'a skill of your own with the same name was left as it is' : '',
    said.has('left') ? 'a skill folder of the app could not be removed' : '',
  ].filter(Boolean).join('; ')
}

/** `homeskills` with no names, in each of `homes`, where `run` runs it (a machine, or a container of one): never through a
 *  link, never a folder without the app's mark. Best effort: what stays is logged in one line with no path, and nothing
 *  is thrown. */
export async function takeSkills(homes: readonly string[], host: string, log: (line: string) => void, run: (home: string) => Promise<{ nonce: string; r: ExecResult; failed: string | null }>): Promise<void> {
  for (const home of homes) {
    const left = (why: string): void => log(`[remote-helper] ${host}: the app's skills in its ${home} folder there were not all taken away (${why})`)
    try {
      const { nonce, r, failed } = await run(home)
      const said = failed ? null : readScriptResult(r.stdout, nonce)
      const why = failed ?? (!said ? 'no answer' : said.ok ? homeSkillsLeft(said.values) : refusalText(said.refused))
      if (why) left(why)
    } catch (err) {
      left((err as Error).message)
    }
  }
}

/** How one reader of a launcher's answer says that it started no helper
 *  (launchFailure): a hash line that is not `ok` (`hash`, given its state),
 *  the script's refusal (`refused`, given refusalText's sentence for it), or
 *  an answer with neither (`noAnswer`). */
export interface LaunchWords {
  hash: (state: string) => string
  refused: (why: string) => string
  noAnswer: string
}

/** A Check's words (selfCheck): the reason alone, after "did not pass its check: ". */
const CHECK_LAUNCH_WORDS: LaunchWords = {
  hash: (state) => `the helper file there did not pass its hash check (${state})`,
  refused: (why) => why,
  noAnswer: 'the helper file there did not pass its hash check (no answer)',
}

/** Why a launcher script's answer (scripts.ts LAUNCH) started no helper, in
 *  `words`, or null when its hash line read `ok`. The hash line is read
 *  first, so a hash that failed reads as one. The launcher's first checks
 *  (scripts.ts EXISTING: ~/.aicc and the device folder private, the marker
 *  this install's) refuse before it prints any hash line, and that refusal
 *  is named in the script's own words. 2.1.3-beta.29 (plan step L4.10): an
 *  access list on a Mac's ~/.aicc was refused there, and the Check said the
 *  helper file had not passed its hash check (no answer). Such a refusal is
 *  read here, each in its own words: the Check (selfCheck), a tab's start
 *  (session.ts startHolder), the kept-session list (kept.ts listKept), a
 *  review's run (review.ts runOnHost) and the account read at a start
 *  (host-reads.ts readAccountField). Two other readers of a launcher's
 *  answer name a refusal their own way: the accounts read (host-accounts.ts
 *  runAccountsRead) reads its script's result before the hash line, as that
 *  script also refuses after it, and the bridge's stream (ssh-exec.ts
 *  ExecStream) reads the launcher's lines as they come and carries the
 *  refusal's word on its error, which session.ts connectOnce says. The
 *  Check's sweep names a refusal through its script's result
 *  (sweepCutText). Remove's list step and session.ts leftover read the hash
 *  line only to know whether the helper ran, and give no reason of their
 *  own. */
export function launchFailure(stdout: string, nonce: string, words: LaunchWords): string | null {
  const hash = readHashLine(stdout, nonce)
  if (hash?.state === 'ok') return null
  if (hash) return words.hash(hash.state)
  const res = readScriptResult(stdout, nonce)
  return res && !res.ok ? words.refused(refusalText(res.refused)) : words.noAnswer
}

export interface MachinesDeps {
  runner: SshRunner
  store: MachineStore
  /** This build's host helpers, one per row of the table it carries, each
   *  checked against its manifest (manifest.ts readBundledHostHelpers). */
  bundled: () => Promise<BundledHelpers>
  /** The helper file's bytes, for the upload. */
  readFile?: (file: string) => Promise<Buffer>
  /** How many open tabs go through the helper on this machine. */
  inUse: (did: string) => number
  /** 2.1.3-beta.20 section 3.1.8: Remove signs out each account signed in on
   *  the machine (each account folder there) once its holders are listed,
   *  before the helper goes; a sign-out that fails stops Remove. Absent:
   *  none. */
  signOutAccounts?: (m: RemoteMachineRecord) => Promise<{ ok: boolean; message: string }>
  /** For a machine that does not answer: the accounts still signed in there
   *  and where to end each, as a sentence that starts with a space ('' for
   *  none). Absent: none. */
  accountsLeft?: (m: RemoteMachineRecord) => Promise<string>
  /** A machine Remove took off the list: what the app keeps of it for the
   *  run goes (its accounts' last read). */
  forgotten?: (did: string) => void
  /** 2.1.3-beta.42 (lane REACH41, PR 2): a Check (or the helper update a tab's start runs) of this machine ended, `passed` or not:
   *  the app's one owner of the tries for it lets go of the answer it kept for askers, and of what it kept when it passed
   *  (remote-helper/reach.ts `stale`, `checked`). Absent: none. */
  checked?: (did: string, passed: boolean) => void
  /** 2.1.3-beta.21: the reviewing package's review on
   *  another machine (core's ProviderRemoteReview: how its CLI's version and
   *  model list read). A Check reads the version of Codex there and its model
   *  list by it; absent or undefined, the version reads as not read, and a
   *  review there is refused until a Check with it. */
  reviewer?: () => ProviderRemoteReview | undefined
  /** 2.1.3-beta.25 plan phase 4, fix round 1: the Claude Code package's
   *  review on another machine, by which a Check reads the version of Claude
   *  Code there; absent or undefined, it reads as not read. */
  claudeReviewer?: () => ProviderRemoteReview | undefined
  /** 2.1.3-beta.32 (plan D41, D56): a machine's own password,
   *  in the credential store under its id (credential-store.ts
   *  saveMachineCredential): whether the store can keep one now, its read,
   *  and its save and removal. Absent: no machine password (Connect refuses
   *  Password with its reason). */
  machinePassword?: {
    available: () => boolean
    read: (did: string) => SavedPasswordRead
    save: (did: string, password: string) => boolean
    remove: (did: string) => boolean
  }
  /** The folders in a home from which an assistant lists the app's skills (ProviderRemoteLaunch.skillsHome), each with
   *  whether that assistant is on in the app. Remove takes the app's copies out of every one; a Check, of those off; a
   *  container's go with the helper's folder there (container.ts). */
  skillHomes?: () => ReadonlyArray<{ home: string; on: boolean }>
  log: (message: string) => void
  now?: () => number
  random?: () => string
}

/** A prepared Add: what the user was asked about, until its token is used.
 *  `offered`: the SHA-256 of each file the question named, by its row's id. */
interface Pending {
  target: SshTarget
  label: string
  offered: Partial<Record<HostRowId, string>>
  expires: number
  /** 2.1.3-beta.26: the config keeps a password itself; else
   *  the Add's first connection signs in by key as before (askpass.ts). */
  ownPassword: boolean
  /** 2.1.3-beta.30 (plan C12): the system the question was for, and so the
   *  probe that goes first (windows-probe.ts firstProbe). `offered` holds
   *  only that system's rows. */
  system: HostFlavour
  /** 2.1.3-beta.32 (plan D38, D41): from Connect: the id its look used, which
   *  Add gives the machine; how it signs in; and the password the user typed
   *  at Connect, held here in memory only until the token is used or expires
   *  (a timer drops the question at its expiry, RemoteMachines.hold). */
  did?: string
  signIn?: RemoteSignInKind
  password?: string
  /** 2.1.3-beta.32 (step L5.5): the key file Connect was given, which Add's
   *  ssh takes (keyFileFor) and the record keeps. */
  keyFile?: string
  /** 2.1.3-beta.39 (containers under machines): the entries the saved configs
   *  that reach this machine name (containersFor), written into its record in
   *  the same step as the record. Records only: nothing is run in a container. */
  containers?: ContainerEntry[]
}

/** 2.1.3-beta.32 lane L5's recheck (NIT): an Add list entry as candidates()
 *  makes it. One that cannot be added always says why, with its code, so
 *  prepare sends that and no fixed sentence of its own. */
type AddCandidate = Omit<RemoteAddCandidate, 'addable' | 'why' | 'whyCode' | 'whyData'> & (
  | { addable: true }
  | { addable: false; why: string; whyCode: MachineReasonCode; whyData?: string }
)

/** 2.1.3-beta.30 (plan C12): whether a helper is for a Windows row. */
function isWindowsHelper(h: BundledHostHelper): boolean {
  return hostHelperRowById(h.id)?.os === WINDOWS_SYSTEM
}

/** The question asked before anything is sent, as the card of the machine
 *  being added shows it under Details (2.1.3-beta.23; the
 *  card's question names the machine by its config's name): each file this
 *  build may send, with its size and the first 12 of its SHA-256; the
 *  machine's own answer picks one. 2.1.3-beta.30 (plan C12, screen S4): a
 *  question for a Windows machine names the helper with its two console
 *  files, and the folder under AppData\Local, in the approved page's two
 *  paragraphs. `again`: the question asked again once the machine turned
 *  out to be the other system; its one helper is the one for that machine,
 *  whatever else the build carries. */
export function consentDetails(helpers: readonly BundledHostHelper[], system: HostFlavour = 'posix', again = false): string[] {
  const size = (h: BundledHostHelper) => `${rowName(h)} (${(h.size / (1024 * 1024)).toFixed(1)} MB)`
  if (system === 'windows') {
    return [
      helpers.length > 1
        ? `The session helper, ${helpers.map(size).join(' or ')}, whichever the machine says it is, and its two console files, conpty.dll and OpenConsole.exe.`
        : `The session helper for ${size(helpers[0])}, and its two console files, conpty.dll and OpenConsole.exe.`,
      'The folder is under AppData\\Local there.',
      'No administrator rights, no service: nothing runs when no session uses it. Remove takes them away.',
      `SHA-256 ${helpers.map((h) => `${h.sha256.slice(0, 12)} (${rowName(h)})`).join(' · ')}`,
    ]
  }
  const which = helpers.length > 1
    ? `${helpers.map(size).join(' or ')}, whichever the machine says it is`
    : again
      ? `${size(helpers[0])}, the one for this machine`
      : `${size(helpers[0])}; this build carries no other, so only a machine of that kind can be added`
  return [
    `One file into ~/.aicc in your account there: ${which}.`,
    'No root, no service: nothing runs when no session uses it. Remove takes it away.',
    `SHA-256 ${helpers.map((h) => `${h.sha256.slice(0, 12)} (${rowName(h)})`).join(' · ')}`,
  ]
}

/** The SHA-256 of each helper, by its row's id: from 2.1.3-beta.30 its
 *  launch hash, which for a Windows row covers its three files. */
function hashesOf(helpers: readonly BundledHostHelper[]): Partial<Record<HostRowId, string>> {
  const out: Partial<Record<HostRowId, string>> = {}
  for (const h of helpers) out[h.id] = bundledLaunchHash(h)
  return out
}

/** 2.1.3-beta.30 (plan C12, screen S4): the sentence a question asked again
 *  leads with, once a machine turned out to be the other system. */
export function askAgainText(label: string, os: string): string {
  const kind = os === WINDOWS_SYSTEM ? 'a Windows machine' : os === 'Darwin' ? 'a Mac' : 'a Linux machine'
  return `${label} is ${kind}, so different files go there. Nothing was installed yet.`
}

export const CONSENT_TTL_MS = 10 * 60_000

/** When a probe last answered, and (when it was not refused) what it read of the machine's system. */
interface ProvisionSeen { at: number; release?: HostRelease }
/** A provision that did not pass: why; `unreachable` when its ssh reached
 *  nothing; `seen` once the machine's probe answered (2.1.3-beta.23).
 *  `again` (2.1.3-beta.30, plan C12): an Add whose machine is not the
 *  system its question was for, before anything was sent: the helper of the
 *  machine's row, and what the probe read, for the question asked again. */
interface ProvisionRefused { ok: false; message: string; unreachable?: true; reach?: CheckReach; hostKeyUnknown?: true; seen?: ProvisionSeen; again?: { system: HostFlavour; helper: BundledHostHelper; os: string; arch: string; release?: HostRelease; hostName?: string; hostKeys?: string[] }; looked?: true; unsupported?: UnsupportedSystem }
/** `swept`: what a Check's sweep removed and kept there, of the earlier
 *  builds' helper folders and of the sessions' own folders (none at an Add,
 *  or when the sweep did not run). */
type Provisioned = { ok: true; record: RemoteMachineRecord; installed: boolean; swept: Swept } | ProvisionRefused

/** 2.1.3-beta.32 (lane L15): a Check's run: its answer, the record it wrote
 *  (absent when nothing was written), whether it put this build's helper
 *  there, and, when it did not pass, why (`failure`: its detail, and whether
 *  the machine could not be reached). */
interface CheckRun { result: RemoteActionResult; record?: RemoteMachineRecord; installed?: boolean; failure?: { detail: string; unreachable?: true } }

/** 2.1.3-beta.32 (lane L15 review, BLOCKER): what a helper update that did
 *  not pass leaves of the record `cur`: all of it, its last Check's answer
 *  included, so the route still sees a checked machine with another helper
 *  (Route `otherHelper`) and the next connection, or Retry, runs the update
 *  again; only when the machine last answered (`seen`) is new. A Check the
 *  user pressed writes its own failure (checkBody), as before. */
function keptAfterFailedUpdate(cur: RemoteMachineRecord, seen: ProvisionSeen | undefined): RemoteMachineRecord {
  return seen ? { ...cur, seenAt: seen.at, ...(seen.release ? { release: seen.release } : {}) } : cur
}

/** 2.1.3-beta.32 (lane L15): a helper update's answer
 *  (RemoteMachines.updateHelper): a state and its reason by the D57 codes
 *  (`code`, else the machine's own words in one line, `data`), never a
 *  sentence. `earlierKept`: earlier copies its sweep kept for a session there. */
export type HelperUpdateResult =
  | { ok: true; installed: boolean; earlierKept?: number }
  | { ok: false; code?: MachineReasonCode; data?: string; unreachable?: true }

/** `rec` saying `kept` earlier helper copies are kept there (none: no field). */
function withEarlierKept(rec: RemoteMachineRecord, kept: number): RemoteMachineRecord {
  const out: RemoteMachineRecord = { ...rec }
  delete out.earlierKept
  return kept > 0 ? { ...out, earlierKept: Math.min(kept, EARLIER_COPIES_MAX) } : out
}

/** A failed Check's words as a reason: its D57 code where MACHINE_TEXT has
 *  one (machineTextCode), else its own words in one line. */
function failureOf(message: string): { code?: MachineReasonCode; data?: string } {
  const c = machineTextCode(message)
  if (c) return { code: c.code, ...(c.data ? { data: reasonDataText(c.data) } : {}) }
  const data = reasonDataText(message)
  return data ? { data } : {}
}

/** `rec` with the name, own name and custom-name flag of `from`. */
function withNameOf(rec: RemoteMachineRecord, from: Pick<RemoteMachineRecord, 'label' | 'hostName' | 'customName'>): RemoteMachineRecord {
  const out: RemoteMachineRecord = { ...rec, label: from.label }
  delete out.hostName
  delete out.customName
  return { ...out, ...(from.hostName ? { hostName: from.hostName } : {}), ...(from.customName ? { customName: true as const } : {}) }
}

/**
 * 2.1.3-beta.32 (plan D39, D43): a record's name once its probe
 * answered. `rec` is what the probe made, its `hostName` the machine's own
 * name it read (if any). `cur` is the record as it is now, read again after
 * the probe so a rename made meanwhile counts (null at an Add). At an Add the
 * machine takes its own name, else `user@host`, never a saved config's. Later,
 * a name the user set stays whatever the Check read; a Check that passed and
 * read the machine's own name takes it; any other keeps the name and own name
 * it had.
 */
export function namedRecord(rec: RemoteMachineRecord, cur: RemoteMachineRecord | null): RemoteMachineRecord {
  const read = rec.hostName
  if (!cur) return withNameOf(rec, { label: read ?? `${rec.user}@${rec.host}`, ...(read ? { hostName: read } : {}) })
  if (!rec.check.ok || !read) return withNameOf(rec, cur)
  return withNameOf(rec, cur.customName ? { label: cur.label, hostName: read, customName: true } : { label: read, hostName: read })
}

/** 2.1.3-beta.32 (plan D34): whether a helper of `version` has the `tools`
 *  mode (helper 0.2.0 on; one before it answers a usage error). */
export function helperHasTools(version: string): boolean {
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})/.exec(version)
  if (!m) return false
  const [maj, min] = [Number(m[1]), Number(m[2])]
  return maj > 0 || min >= 2
}

/** 2.1.3-beta.32 (plan D40, D41): what a Check keeps of the record as it is
 *  now, past what the probe made: how it signs in, its key file (step
 *  L5.5), and its host keys where this Check read none. */
function withConnectOf(rec: RemoteMachineRecord, cur: RemoteMachineRecord): RemoteMachineRecord {
  // 2.1.3-beta.42: and the address it was last reached from (a Check makes its record afresh from its probe).
  return { ...rec, ...(cur.signIn ? { signIn: cur.signIn } : {}), ...(cur.keyFile ? { keyFile: cur.keyFile } : {}), ...(!rec.hostKeys && cur.hostKeys ? { hostKeys: cur.hostKeys } : {}), ...(cur.seenFrom ? { seenFrom: cur.seenFrom } : {}) }
}

/** 2.1.3-beta.39: `rec` with the container entries of `from` (a Check makes its
 *  record afresh from its probe, and the entries are the user's, not the probe's). */
function withContainersOf(rec: RemoteMachineRecord, from: Pick<RemoteMachineRecord, 'containers'>): RemoteMachineRecord {
  const out: RemoteMachineRecord = { ...rec }
  delete out.containers
  return from.containers && from.containers.length > 0 ? { ...out, containers: from.containers } : out
}

/** 2.1.3-beta.45: a refused Add's or Connect's kind of failure, for the page to say what to press next. */
function failureKind(made: ProvisionRefused): { failure?: RemoteFailure } {
  const failure: RemoteFailure = {
    ...(made.reach ? { reach: made.reach.how, ...(made.reach.missed ? { missed: made.reach.missed } : {}) } : {}),
    ...(made.unsupported ? { unsupported: made.unsupported } : {}),
  }
  return Object.keys(failure).length > 0 ? { failure } : {}
}

export class RemoteMachines {
  private readonly pending = new Map<string, Pending>()
  /** 2.1.3-beta.32 lane L5's fix round (plan A9): for each question that
   *  holds a password typed at Connect, the timer that drops it at its
   *  expiry, so the password does not stay in memory until some later Add,
   *  Connect or question happens to purge it. */
  private readonly expiry = new Map<string, ReturnType<typeof setTimeout>>()
  private busy = new Set<string>()
  /** 2.1.3-beta.32 (lane L15): each Check running, by `user@host:port`, for an update to wait on. */
  private checking = new Map<string, Promise<CheckRun>>()
  /** 2.1.3-beta.32 (lane L15 review, MINOR): each sweep of earlier copies
   *  running (sweepEarlier), by `user@host:port`, for an update to wait on
   *  rather than fail as busy. */
  private sweeping = new Map<string, Promise<unknown>>()
  /** 2.1.3-beta.32 (plan D41): the password typed at Connect, by
   *  `user@host:port`, while that machine's Add runs (machinePasswordFor). */
  private readonly adding = new Map<string, string>()
  /** 2.1.3-beta.32 (step L5.5): the key file given at Connect, by
   *  `user@host:port`, while that machine's Connect and Add run (keyFileFor). */
  private readonly keyFiles = new Map<string, string>()
  /** 2.1.3-beta.45: the Adds under way, by the token each was asked with, so Stop can cut one. */
  private readonly cuts = new Map<string, AbortController>()
  /** 2.1.3-beta.45: the id a stopped Add had, by `user@host:port`: the next Add of it goes on under the same one. */
  private readonly cutDids = new Map<string, string>()
  /** 2.1.3-beta.39: the lines droppedLog has said this run. */
  private readonly droppedSeen = new Set<string>()

  constructor(private readonly deps: MachinesDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now() }

  /** A question, on its one-time token, after the expired ones are dropped;
   *  it expires CONSENT_TTL_MS from now. One that holds a password is dropped
   *  at its expiry by a timer of its own, which keeps no run alive (unref).
   *  Lane L5's recheck (plan A9): the clock is read once, so the expiry and
   *  the timer's delay cannot drift apart. */
  private hold(token: string, q: Omit<Pending, 'expires'>): void {
    const now = this.now()
    for (const [k, old] of this.pending) if (old.expires <= now) this.drop(k)
    this.pending.set(token, { ...q, expires: now + CONSENT_TTL_MS })
    if (!q.password) return
    const t = setTimeout(() => this.drop(token), CONSENT_TTL_MS)
    t.unref?.()
    this.expiry.set(token, t)
  }

  /** A question gone: used, expired or dropped, with its timer. */
  private drop(token: string): void {
    this.pending.delete(token)
    const t = this.expiry.get(token)
    if (t !== undefined) {
      clearTimeout(t)
      this.expiry.delete(token)
    }
  }
  private rand(): string { return this.deps.random?.() ?? randomBytes(16).toString('hex') }

  /** The records. Only none at all (null) makes this install's id and writes
   *  it; records that are there but do not read, or hold no valid install id or
   *  list, throw and are left as they are. */
  private load(fresh = false): RecordsFile {
    const raw = this.deps.store.read(fresh ? { fresh: true } : undefined)
    if (raw === null) {
      const made: RecordsFile = { v: 1, installId: this.rand(), machines: [] }
      this.saveSoon(made, 'the new install id')
      return made
    }
    const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RecordsFile>
    if (typeof r.installId !== 'string' || !INSTALL_ID_RE.test(r.installId) || !Array.isArray(r.machines)) throw new Error(RECORDS_UNREAD)
    return { v: 1, installId: r.installId, machines: r.machines.map((m) => readRecord(m, this.droppedLog(m))).filter((m): m is RemoteMachineRecord => m !== null) }
  }

  /** The container entries a record drops, each logged once for the run (the
   *  records are read at every use), with the machine's short id. */
  private droppedLog(raw: unknown): (line: string) => void {
    const did = raw && typeof raw === 'object' ? (raw as { did?: unknown }).did : undefined
    const who = typeof did === 'string' && DID_RE.test(did) ? did.slice(0, 8) : 'unread record'
    return (line) => {
      const text = `${line} (${who})`
      if (this.droppedSeen.has(text)) return
      this.droppedSeen.add(text)
      this.deps.log(text)
    }
  }

  /** Keep the records: settles once they are on the disk (a store in
   *  memory may throw at once, as before). */
  private save(f: RecordsFile): Promise<void> {
    const done = this.deps.store.write(f)
    return done instanceof Promise ? done : Promise.resolve()
  }

  /** Keep the records from a caller that cannot wait: a failure is logged. */
  private saveSoon(f: RecordsFile, what: string): void {
    void this.saveLogged(f, what)
  }

  /** saveSoon, and whether the records landed (false: a failure, logged). */
  private saveLogged(f: RecordsFile, what: string): Promise<boolean> {
    return this.save(f).then(() => true, (err) => {
      this.deps.log(`[remote-helper] ${what} was not written to the remote machines file: ${(err as Error)?.message ?? err}`)
      return false
    })
  }

  /** This install's id (section 1's marker holds it), made once. */
  installId(): string { return this.load().installId }

  list(): RemoteMachineRecord[] { return this.load().machines }

  get(did: string): RemoteMachineRecord | undefined { return this.list().find((m) => m.did === did) }

  /** Every machine the records name, whether or not its own record reads; null where there are no records that read. */
  recordedDids(): string[] | null {
    try {
      const raw = this.deps.store.read() as RecordsFile | null
      return raw && this.load() ? raw.machines.map((m) => String((m as { did?: unknown } | null)?.did)).filter((did) => DID_RE.test(did)) : null
    } catch { return null }
  }

  /**
   * 2.1.3-beta.30 (plan step L6.6; lane L6's second fix round, review MAJOR
   * F5(a)): a Windows hold's own job reading that disagrees with machine
   * `did`'s record (session.ts jobReadingChange: that start was ended and
   * its tab said Press Check), written into the record, so the machine's
   * next start routes by it (route.ts, logoutCleanUp) and its card says it
   * (persistentNote) without waiting for a Check. One log line names the
   * change. Nothing is written for a POSIX record, a record not there, a
   * reading that is not one, or the one it has. Throws only as load does.
   */
  noteJobReading(did: string, reading: WindowsJobReading): void {
    if (!isWindowsJobReading(reading)) return
    const f = this.load(true)
    const m = f.machines.find((x) => x.did === did)
    if (!m || m.flavour !== 'windows' || m.jobReading === reading) return
    f.machines = f.machines.map((x) => (x.did === did ? { ...x, jobReading: reading } : x))
    this.saveSoon(f, `${did.slice(0, 8)}'s job reading`)
    this.deps.log(`[remote-helper] ${m.user}@${m.host}:${m.port} (${did.slice(0, 8)}): a session started there read its job reading as ${reading}, not the record's (${m.jobReading ?? 'none'}); the record now keeps ${reading}`)
  }

  /**
   * 2.1.3-beta.42 (lane REACH41, PR 2): a look at this machine listed its sessions (the app's one owner of the tries,
   * remote-helper/reach.ts), so it answered and its helper ran: a record whose last Check only did not reach it (`unreachable`)
   * reads reachable again, with the Check's own time. Any other record (a Check that failed for another reason, one that
   * passed, none by that id) is left as it is, and so is a machine that is not reached. Writes the record only.
   */
  noteLookAnswered(did: string): void {
    if (typeof did !== 'string' || !DID_RE.test(did)) return
    const f = this.load(true)
    const m = f.machines.find((x) => x.did === did)
    if (!m || m.check.ok || m.check.unreachable !== true) return
    f.machines = f.machines.map((x) => (x.did === did ? { ...x, check: { at: x.check.at, ok: true } } : x))
    this.saveSoon(f, `${did.slice(0, 8)}'s reachability`)
    this.deps.log(`[remote-helper] ${m.user}@${m.host}:${m.port} (${did.slice(0, 8)}): a look listed its sessions there, so its last Check's "not reached" no longer stands`)
  }

  /**
   * 2.1.3-beta.42 (lane REACH41, PR 6): a try of this machine succeeded, from `address` (this computer's address towards it, read
   * by reach-address.ts): the record keeps it, so a later outage can say whether this computer's address has changed since.
   * Written only when it differs (the same address, or the same first 64 bits of an IPv6 one, is the same place), so a machine
   * that answers all day makes no write. Nothing is written for a value that is no address or a machine that is not added. The
   * log line names the machine and never the address: the address goes to this computer's own record and the app's own window only.
   */
  noteSeenFrom(did: string, address: string): void {
    if (typeof did !== 'string' || !DID_RE.test(did) || !isIpAddressText(address)) return
    const f = this.load(true)
    const m = f.machines.find((x) => x.did === did)
    if (!m || (m.seenFrom !== undefined && sameAddress(m.seenFrom, address))) return
    f.machines = f.machines.map((x) => (x.did === did ? { ...x, seenFrom: address } : x))
    this.saveSoon(f, `${did.slice(0, 8)}'s address`)
    this.deps.log(`[remote-helper] ${m.user}@${m.host}:${m.port} (${did.slice(0, 8)}): the record keeps the address this computer reached it from, ${m.seenFrom === undefined ? 'the first' : 'a new one'}`)
  }

  /** 2.1.3-beta.44: a picture has shown in a session on this machine (its page then says no more of what a Mac may ask).
   *  Written once. */
  notePictureShown(did: string): void {
    const f = this.load(true)
    const m = f.machines.find((x) => x.did === did)
    if (!m || m.pictureShown) return
    f.machines = f.machines.map((x) => (x.did === did ? { ...x, pictureShown: true as const } : x))
    this.saveSoon(f, `${did.slice(0, 8)}'s first picture`)
    this.deps.log(`[remote-helper] ${did.slice(0, 8)}: a picture showed in a session there`)
  }

  /** The machine added for this host, port and user. */
  findByTarget(t: { host: string; port: number; username: string }): RemoteMachineRecord | undefined {
    return this.list().find((m) => m.host === t.host && m.port === t.port && m.user === t.username)
  }

  /**
   * 2.1.3-beta.39 (containers under machines): the entries the saved configs
   * that reach `target` name, by the update's field map (the old-data
   * reader's output and shared/upgrade/container-map.ts: one rule for the
   * update page, a tab's Install and Connect). They are written into the
   * machine's record as it is added, never before, and reach nothing: no exec,
   * nothing placed or started in a container. None when the configs are not a
   * list or name no container there.
   */
  containersFor(configs: unknown, target: { host: string; port: number; user: string }): ContainerEntry[] {
    if (!Array.isArray(configs)) return []
    try {
      const map = containerMap(readOldData({ configs, sessionState: null, settings: null }).configs, this.now())
      return map.machines.find((m) => m.target === `${target.user}@${target.host}:${target.port}`)?.entries ?? []
    } catch {
      return []
    }
  }

  /** `containersFor` as a question's held field: none, no field. */
  private containersHeld(configs: unknown, target: { host: string; port: number; user: string }): Pick<Pending, 'containers'> {
    const containers = this.containersFor(configs, target)
    return containers.length > 0 ? { containers } : {}
  }

  /**
   * 2.1.3-beta.39: entries added to machine `did`'s record: those whose names
   * it lacks, each read again by the strict reader, up to the most a machine
   * keeps; an entry it has is never written over. How many were added, and
   * `saved`: whether the write landed (true at once where none was queued; false
   * where it failed, which is logged). The record only: nothing reaches the
   * machine. The write is queued, as a job reading's is (noteJobReading); a caller
   * that records "done" (the update's mark) waits for `saved` first.
   */
  addContainers(did: string, entries: readonly ContainerEntry[]): { added: number; saved: Promise<boolean> } {
    const none = { added: 0, saved: Promise.resolve(true) }
    if (entries.length === 0) return none
    const f = this.load(true)
    const m = f.machines.find((x) => x.did === did)
    if (!m) return none
    const have = m.containers ?? []
    const room = Math.max(0, CONTAINER_ENTRIES_MAX - have.length)
    const fresh = readContainerEntries(entries).filter((e) => !have.some((h) => h.name === e.name)).slice(0, room)
    if (fresh.length === 0) return none
    f.machines = f.machines.map((x) => (x.did === did ? { ...x, containers: [...have, ...fresh] } : x))
    return { added: fresh.length, saved: this.saveLogged(f, `${did.slice(0, 8)}'s container entries`) }
  }

  /** The cards. `bundledSha256`: the SHA-256 of this build's helper for a
   *  host's row (null: none for it), asked with each machine's own system and
   *  architecture. A machine holding another reads not checked, and says
   *  Check updates it, as the routing sends its tabs the usual way (route.ts). */
  views(bundledSha256: (host: HostPair) => string | null): RemoteMachineView[] {
    const all = this.list()
    return all.map((m) => {
      const want = bundledSha256(m)
      const other = want !== null && m.helper.sha256 !== want
      const lastCheck = other ? { at: m.check.at, ok: false, detail: REMOTE_OTHER_HELPER } : m.check
      // 2.1.3-beta.32 (plan D57): another helper's Needs Check is its code's
      // line; a failed Check's detail (an ssh error, the machine's own words)
      // crosses as data, bounded to one line.
      const checkReason = other ? { lastCheckCode: 'other-helper' as const }
        : !lastCheck.ok && lastCheck.detail ? { lastCheckData: reasonDataText(lastCheck.detail) } : {}
      // 2.1.3-beta.23: its mark, its system by name and
      // version, its board, and when it last answered, as its record keeps them.
      const board = m.release?.board ? boardName(m.release.board) : ''
      const setupView = setupViewOf(m.os, m.setup, m.release?.version)
      return {
        did: m.did, label: m.label, name: machineName(m), target: `${m.user}@${m.host}:${m.port}`, checked: lastCheck.ok, lastCheck, ...checkReason,
        // 2.1.3-beta.32 (plan D39, D43): its own name, and whether the user named it.
        ...(m.hostName ? { hostName: m.hostName } : {}),
        ...(m.customName ? { customName: true } : {}),
        // 2.1.3-beta.32 (plan D41): how a machine added by Connect signs in.
        ...(m.signIn ? { signIn: m.signIn } : {}),
        // 2.1.3-beta.32 (plan D34): its tools reading, as old as its last Check.
        ...(m.tools ? { tools: m.tools } : {}),
        helperVersion: m.helper.version, inUse: this.deps.inUse(m.did),
        // 2.1.3-beta.39 (containers under machines): its saved containers, without the time they were added.
        ...(m.containers && m.containers.length > 0 ? { containers: m.containers.map(containerEntryView) } : {}),
        // The CLIs' versions its last Check found there.
        ...(m.claudeVersion ? { claudeVersion: m.claudeVersion } : {}),
        ...(m.codex?.version ? { codexVersion: m.codex.version } : {}),
        kind: machineKind(m.os, m.release), os: systemName(m.os, m.release), arch: archName(m.arch),
        ...(board ? { board } : {}),
        ...(m.seenAt !== undefined ? { lastSeen: m.seenAt } : {}),
        reachable: m.check.unreachable !== true,
        // 2.1.3-beta.30 (screen S3): its tone by what it says (a Windows kept
        // line is quiet, every other line a warning), and the not-kept line's rest.
        ...persistentFields(m),
        // 2.1.3-beta.30 (screen S3): a Windows machine's ssh shell, on its system line.
        ...(m.flavour === 'windows' && m.outerShell ? { shell: windowsShellName(m.outerShell) } : {}),
        // 2.1.3-beta.30 (plan C4): a WSL distribution through its own ssh server.
        ...(m.wslOwnServer ? { wslNote: REMOTE_WSL_NOTE } : {}),
        // Only while its last Check passed and this build holds a file for it:
        // the line says its Terminal only tabs run through the helper, which
        // route.ts does for a checked machine holding this build's file and no
        // other (`lastCheck` is not ok for a failed Check, an unreachable machine
        // or another file; `want` is null when this build carries no file for the
        // row, and route.ts then sends its tabs the usual way, as 'noHelper').
        ...(want !== null && lastCheck.ok && noCliRow(m) && !m.claudePath && !m.codex ? { noCliNote: REMOTE_NO_CLI_NOTE } : {}),
        // 2.1.3-beta.30: a Check that passed with no Claude
        // Code found says so, as its tabs then do not go through the helper.
        ...(want !== null && lastCheck.ok && !noCliRow(m) && !m.claudePath ? { noClaudeNote: m.flavour === 'windows' ? REMOTE_NO_CLAUDE_NOTE_WINDOWS : REMOTE_NO_CLAUDE_NOTE } : {}),
        // 2.1.3-beta.42 (lane MACP41, stage 8): what its last Check read of what the machine needs (its own system's readings and a
        // sleep's time), for the Setup section of its bar and the count on its card. Never anything the machine printed.
        ...(setupView ? { setup: setupView } : {}),
        ...(m.pictureShown ? { pictureShown: true as const } : {}),
        // Another entry on the list is the same computer, so Remove signs no account out there.
        ...(sameComputer(all, m) ? { sameComputerListed: true as const } : {}),
      }
    })
  }

  /** The saved SSH configs Add offers, each with whether it can be added. */
  candidates(configs: unknown): AddCandidate[] {
    if (!Array.isArray(configs)) return []
    const added = this.list()
    const out: AddCandidate[] = []
    for (const c of configs as SavedConfigLike[]) {
      if (!c || c.sessionType !== 'ssh' || !c.sshConfig || typeof c.id !== 'string') continue
      const s = c.sshConfig
      const target = { host: s.host, port: s.port, user: s.username }
      const label = typeof c.label === 'string' && c.label ? c.label.slice(0, 200) : `${String(s.username)}@${String(s.host)}`
      const shown = `${String(s.username)}@${String(s.host)}:${String(s.port)}`
      const problem = targetProblem(target)
      // 2.1.3-beta.26: a saved password signs in through the
      // app's askpass, where the app can run it now (askpass.ts).
      // A target that breaks its patterns has its own reason first.
      const password = s.hasPassword === true && !problem ? this.passwordProblem(target as SshTarget) : null
      // 2.1.3-beta.32 (plan D57): each reason with its code, and its problem as data.
      const why: { why: string; whyCode: MachineReasonCode; whyData?: string } | null = problem ? { why: MACHINE_TEXT.connectRefused(problem), whyCode: 'target-refused', whyData: reasonDataText(problem) }
        : password !== null ? { why: MACHINE_TEXT.passwordNotUsable(password), whyCode: 'password-not-usable', whyData: reasonDataText(password) }
          // 2.1.3-beta.30 (plan step L5.4): a config whose remote OS is Windows is added as any other.
          : added.some((m) => m.host === s.host && m.port === s.port && m.user === s.username) ? { why: MACHINE_TEXT.addedAlready, whyCode: 'added-already' }
            : null
      out.push(why ? { configId: c.id, label, target: shown, addable: false, ...why } : { configId: c.id, label, target: shown, addable: true })
    }
    return out
  }

  /**
   * 2.1.3-beta.32 (plan D40): the Add list by machine.
   * One entry per user, address and port the saved SSH configs reach, never
   * one per config: every saved SSH config is read, inactive ones included,
   * and each is listed under its machine as the entry's quiet second part,
   * in the configs' own order. The machine added already at that user,
   * address and port gives its id (`did`), for Open. Only a target that
   * passes Add's patterns (targetProblem) makes an entry, as picking one
   * fills Connect's form in, and Connect checks it again.
   */
  addMachines(configs: unknown): RemoteAddMachine[] {
    if (!Array.isArray(configs)) return []
    const added = this.list()
    const out = new Map<string, RemoteAddMachine>()
    for (const c of configs as SavedConfigLike[]) {
      if (!c || c.sessionType !== 'ssh' || !c.sshConfig || typeof c.id !== 'string') continue
      const s = c.sshConfig
      if (targetProblem({ host: s.host, port: s.port, user: s.username }) !== null) continue
      const host = s.host as string
      const port = s.port as number
      const user = s.username as string
      const target = `${user}@${host}:${port}`
      let entry = out.get(target)
      if (!entry) {
        const m = added.find((x) => x.host === host && x.port === port && x.user === user)
        entry = { target, host, user, port, configs: [], ...(m ? { did: m.did } : {}) }
        out.set(target, entry)
      }
      entry.configs.push({ configId: c.id, label: typeof c.label === 'string' && c.label ? c.label.slice(0, 200) : `${user}@${host}` })
    }
    return [...out.values()]
  }

  /** 2.1.3-beta.26: why a config that keeps a password cannot
   *  sign in through the helper from this app now, or null when it can: the
   *  app's reasons, and its machine's (configs that keep different
   *  passwords, one that does not read or is too long). */
  private passwordProblem(target: SshTarget): string | null {
    const signIn = this.deps.runner.signIn
    if (!signIn) return PASSWORD_SIGN_IN_ABSENT
    try { return signIn.problem(target) } catch (err) { return (err as Error).message }
  }

  /** 2.1.3-beta.39 (containers under machines): what a container's open and its leftover sweep need of this
   *  store (container.ts): the runner, this install's id, this build's helper files (read at each call, as the Add
   *  and the Check read them), the log and the CLI folders whose app skills go with the helper's folder. */
  containerDeps(): ContainerDeps {
    return { runner: this.deps.runner, installId: () => this.installId(), bundled: () => this.deps.bundled(), log: (line) => this.deps.log(line), sharedComputer: (m) => !!sameComputer(this.list(), m), ...(this.deps.readFile ? { readFile: this.deps.readFile } : {}), ...(this.deps.skillHomes ? { skillHomes: this.deps.skillHomes } : {}) }
  }

  /**
   * 2.1.3-beta.39 (lane LEG39, PR 5, fix round): where the app's only problem with a password sign-in is this computer's ssh being too
   * old (a Windows ssh older than 8.4), the ssh is read again and its version handed to the sign-in before an Add list is built or
   * a question asked: the version is otherwise read again only by an ssh the app runs for a machine, and a config not added yet has no
   * machine to press Check on. Nothing is read where the ssh is not the problem; a read that fails keeps the old reading.
   */
  async refreshSshVersion(): Promise<void> {
    try {
      const signIn = this.deps.runner.signIn
      if (!signIn || signIn.sshTooOld?.() !== true) return
      signIn.noteVersion?.(await this.deps.runner.version())
    } catch { /* the next ask reads it again */ }
  }

  /** Step 1: the question, with a one-time token. Nothing reaches the machine. */
  async prepare(configs: unknown, configId: string): Promise<RemoteConsent> {
    await this.refreshSshVersion()
    const cand = this.candidates(configs).find((c) => c.configId === configId)
    if (!cand) return { ok: false, message: MACHINE_TEXT.configNotFound, messageCode: 'config-not-found' }
    // 2.1.3-beta.32 (plan D57): the Add list's own code and data beside its reason.
    if (!cand.addable) return { ok: false, message: cand.why, messageCode: cand.whyCode, ...(cand.whyData !== undefined ? { messageData: cand.whyData } : {}) }
    const b = await this.deps.bundled()
    // Its code (no-host-helper, changed-host-helper) is set at the door (remote-machines-handlers.ts codedConsent).
    if (!b.ok) return { ok: false, message: b.why }
    const s = (configs as SavedConfigLike[]).find((c) => c && c.id === configId)!.sshConfig!
    const target: SshTarget = { host: s.host as string, port: s.port as number, user: s.username as string }
    // 2.1.3-beta.30 (C14; lane L7 parts 2f and 2g): the ssh on this computer
    // may not take its user name (ssh-exec.ts sshUserProblem: OpenSSH 10.0 and
    // a name it refuses, or one the app cannot write in a configuration file);
    // the question is not asked then.
    const userProblem = sshUserProblem(target.user, await this.deps.runner.version())
    if (userProblem) return { ok: false, message: MACHINE_TEXT.connectRefused(userProblem), messageCode: 'target-refused', messageData: reasonDataText(userProblem) }
    // 2.1.3-beta.30 (plan C12): the question is for the system the config
    // names (its remote OS set to Windows, or not), and names only that
    // system's files; a machine that turns out to be the other system is
    // asked again before anything is sent (add).
    const system = firstProbe(s.remoteOs)
    const helpers = b.helpers.filter((h) => isWindowsHelper(h) === (system === 'windows'))
    if (helpers.length === 0) return { ok: false, message: system === 'windows' ? MACHINE_TEXT.noWindowsHelper : MACHINE_TEXT.noPosixHelper, messageCode: 'no-system-helper' }
    const token = this.rand()
    // 2.1.3-beta.32 (plan D39): the machine is named
    // `user@host` until its probe answers with its own name; never after the
    // saved config it was picked from.
    this.hold(token, { target, label: `${target.user}@${target.host}`, offered: hashesOf(helpers), ownPassword: s.hasPassword === true, system, ...this.containersHeld(configs, target) })
    return { ok: true, token, target: cand.target, details: consentDetails(helpers, system), ...(system === 'windows' ? { system, lead: [...WINDOWS_CONSENT_LEAD], systemNote: WINDOWS_REMOTE_OS_SET } : {}) }
  }

  /** 2.1.3-beta.30 (plan C12, screen S4): the question asked again for a
   *  machine that is not the system its first question was for: a new
   *  one-time token for the files of the machine's own row alone. */
  private askAgain(p: Pending, again: NonNullable<ProvisionRefused['again']>): RemoteConsentAsk {
    const token = this.rand()
    this.hold(token, { target: p.target, label: p.label, offered: hashesOf([again.helper]), ownPassword: p.ownPassword, system: again.system, ...(p.did ? { did: p.did } : {}), ...(p.signIn ? { signIn: p.signIn } : {}), ...(p.password ? { password: p.password } : {}), ...(p.keyFile ? { keyFile: p.keyFile } : {}), ...(p.containers ? { containers: p.containers } : {}) })
    return {
      ok: true, token, target: `${p.target.user}@${p.target.host}:${p.target.port}`,
      details: consentDetails([again.helper], again.system, true),
      ...(again.system === 'windows' ? { system: 'windows' as const, lead: [...WINDOWS_CONSENT_LEAD] } : {}),
      seen: { kind: machineKind(again.os, again.release), os: systemName(again.os, again.release), arch: archName(again.arch) },
      // 2.1.3-beta.32 (plan D39): by the machine's own name once its probe read one.
      again: askAgainText(again.hostName ?? p.label, again.os),
      // 2.1.3-beta.32 (plan D57): its code; the question's `seen` names the system.
      againCode: 'other-system',
    }
  }

  /** 2.1.3-beta.45: Stop, while an Add runs, or a Connect given a name (stopToken): its ssh ends and no other is started,
   *  so the machine is left as by a lost link. False when none runs under `token`. */
  stopAdd(token: unknown): boolean {
    const cut = typeof token === 'string' ? this.cuts.get(token) : undefined
    cut?.abort()
    return !!cut
  }

  /** Steps 2 to 5, on the token prepare made (the user's yes). */
  async add(token: unknown): Promise<RemoteActionResult> {
    const p = typeof token === 'string' && REMOTE_TOKEN_RE.test(token) ? this.pending.get(token) : undefined
    if (typeof token === 'string') this.drop(token)
    if (!p || p.expires <= this.now()) return { ok: false, message: MACHINE_TEXT.noConsent, messageCode: 'question-expired' }
    const key = `${p.target.user}@${p.target.host}:${p.target.port}`
    if (this.busy.has(key)) return { ok: false, message: MACHINE_TEXT.beingAdded, messageCode: 'being-added' }
    if (this.findByTarget({ host: p.target.host, port: p.target.port, username: p.target.user })) return { ok: false, message: MACHINE_TEXT.addedUseCheck, messageCode: 'added-already' }
    // The user's own press: a saved password the machine refused earlier this run is tried again (askpass.ts).
    this.deps.runner.signIn?.retry(p.target)
    this.busy.add(key)
    const cut = new AbortController()
    this.cuts.set(token as string, cut)
    // 2.1.3-beta.32 (plan D41): the password typed at Connect signs in this
    // Add's ssh (machinePasswordFor), for this Add only.
    if (p.password) this.adding.set(key, p.password)
    // Step L5.5: and the key file given at Connect (keyFileFor).
    if (p.keyFile) this.keyFiles.set(key, p.keyFile)
    try {
      const b = await this.deps.bundled()
      if (!b.ok) return { ok: false, message: b.why }
      // Every file the question named must still be this build's, before the
      // machine is reached; the one sent is then the probe's row's (provision).
      const now = hashesOf(b.helpers)
      for (const [id, sha256] of Object.entries(p.offered)) if (now[id as HostRowId] !== sha256) return { ok: false, message: MACHINE_TEXT.changed }
      // 2.1.3-beta.32 (plan D38): a machine from Connect keeps the id its look used.
      const did = p.did && DID_RE.test(p.did) ? p.did : this.cutDids.get(key) ?? this.rand()
      const made = await sshCut.run(cut.signal, () => this.provision({ did, target: p.target, label: p.label, helpers: b.helpers, offered: p.offered, system: p.system, first: true, ownPassword: p.ownPassword || !!p.password, addedAt: this.now() }))
      // 2.1.3-beta.45: stopped, so nothing is recorded, whatever the steps already done say.
      if (cut.signal.aborted) {
        this.cutDids.set(key, did)
        this.deps.log(`[remote-helper] ${key}: its Add was stopped`)
        return { ok: false, message: MACHINE_TEXT.stopped }
      }
      // 2.1.3-beta.30 (plan C12): the other system's machine: nothing was sent; the question again, for its own files.
      if (!made.ok && made.again) {
        const ask = this.askAgain(p, made.again)
        this.deps.log(`[remote-helper] ${key} is ${made.again.os}, not the system its question was for; asked again`)
        return { ok: false, message: ask.again ?? '', messageCode: 'other-system', again: ask }
      }
      // Its sentence and its kind of failure only: what the probe read stays here (an Add that did not pass keeps no record).
      if (!made.ok) return { ok: false, message: made.message, ...failureKind(made) }
      // From here the machine is recorded: there is nothing left to stop, and a Stop says so.
      this.cuts.delete(token as string)
      // 2.1.3-beta.32 (plan D39): named after the machine itself, else `user@host`.
      const named = namedRecord(made.record, null)
      // 2.1.3-beta.32 (plan D41, D56): a machine from Connect signs in as its
      // first contact did; a password typed there goes into the credential
      // store under its id. Step L5.5: the record says the sign-in that let
      // this Add in, as the askpass saw it (a saved config's password is a
      // password, never "key"), else Connect's; and it keeps the key file.
      const method = signedInByOf(this.deps.runner.signIn, p.target) ?? p.signIn
      const added: RemoteMachineRecord = { ...named, ...(method ? { signIn: method } : {}), ...(p.keyFile ? { keyFile: p.keyFile } : {}), ...(p.containers ? { containers: p.containers } : {}) }
      // A password the machine did not need at this Add (its own reading is a key) is not kept.
      // Connect checks the credential store only on the Password side: on the
      // Key side, an answer to ssh's question can meet a store that cannot keep
      // it (no keyring). The record still reads password, as that is what let
      // the machine in; the log says so below and the machine asks at each press.
      if (p.password && method === 'password') {
        let kept = false
        try { kept = this.deps.machinePassword?.save(did, p.password) === true } catch { kept = false }
        if (!kept) this.deps.log(`[remote-helper] ${key} (${did.slice(0, 8)}): its password could not be kept in the credential store; its next sign-in asks for it`)
      }
      const f = this.load(true)
      f.machines = [...f.machines.filter((m) => m.did !== did), added]
      await this.save(f)
      this.cutDids.delete(key)
      this.deps.log(`[remote-helper] added ${key} (${did.slice(0, 8)}): ${added.check.ok ? 'checked' : `not checked: ${added.check.detail ?? ''}`}`)
      const name = machineName(added)
      return { ok: true, did, message: added.check.ok ? `Added ${name}. Its self-test passed.` : `Added ${name}, but it is not checked: ${added.check.detail}. Press Check to try again, or Remove.` }
    } finally {
      this.cuts.delete(token as string)
      this.busy.delete(key)
      this.adding.delete(key)
      this.keyFiles.delete(key)
    }
  }

  /** Check: probe, version and self-test again (and this build's helper for its row first, when the machine has another). */
  async check(did: unknown): Promise<RemoteActionResult> {
    const m = typeof did === 'string' && DID_RE.test(did) ? this.get(did) : undefined
    if (!m) return { ok: false, message: MACHINE_TEXT.notFound }
    const key = `${m.user}@${m.host}:${m.port}`
    if (this.busy.has(key)) return { ok: false, message: MACHINE_TEXT.busy, messageCode: 'machine-busy' }
    // The user's own press: a saved password the machine refused earlier this run is tried again (askpass.ts).
    this.deps.runner.signIn?.retry({ host: m.host, port: m.port, user: m.user })
    return (await this.checkNow(m, key)).result
  }

  /** A Check of `m` (busy under `key` while it runs, which the caller has
   *  seen free): its answer, and the record it wrote (absent when the
   *  bundle could not be read, and nothing was written). `auto`: a helper
   *  update a tab's start runs (updateHelper), not the user's Check. */
  private checkNow(m: RemoteMachineRecord, key: string, auto = false): Promise<CheckRun> {
    this.busy.add(key)
    const run = this.checkBody(m, key, auto).finally(() => {
      this.busy.delete(key)
      if (this.checking.get(key) === run) this.checking.delete(key)
    })
    this.checking.set(key, run)
    return run
  }

  private async checkBody(m: RemoteMachineRecord, key: string, auto: boolean): Promise<CheckRun> {
    {
      const b = await this.deps.bundled()
      if (!b.ok) return { result: { ok: false, message: b.why } }
      const made = await this.provision({ did: m.did, target: { host: m.host, port: m.port, user: m.user }, label: m.label, helpers: b.helpers, first: false, addedAt: m.addedAt, known: m })
      // LEFT44 (c): the app's skills go from the folders of the assistants that are off in the app.
      if (made.ok) await this.takeSkillsAway(made.record, 'off')
      const f = this.load(true)
      // 2.1.3-beta.32 (plan D39, D43): its name as it is now (a rename made
      // while the Check ran counts), then what the Check read (namedRecord).
      const cur = f.machines.find((x) => x.did === m.did) ?? m
      // 2.1.3-beta.23: a Check that did not pass still
      // says when the machine last answered, and whether it could be reached.
      // 2.1.3-beta.32 (lane L15): the earlier copies its sweep
      // kept for a session there, swept again when a session there ends.
      // A sweep that did not answer to its end (or did not run) leaves the
      // count as it was, and one more where this Check put a new helper there.
      const kept = !made.ok ? 0 : made.swept.answered ? made.swept.copies.kept.length : made.installed ? Math.max(1, cur.earlierKept ?? 0) : cur.earlierKept ?? 0
      // Why it did not pass, if it did not: its provision's refusal, or the
      // self-test or check its record failed (made.record.check).
      const failure = !made.ok
        ? { detail: made.message, ...(made.unreachable ? { unreachable: true as const } : {}) }
        : made.record.check.ok ? undefined : { detail: made.record.check.detail ?? '' }
      // 2.1.3-beta.32 (lane L15 review, BLOCKER): a helper update that did
      // not pass leaves the record as it was, its last Check's answer
      // included (keptAfterFailedUpdate), so its tabs are sent to the update
      // again at their next connection or Retry, never to "press Check".
      const record: RemoteMachineRecord = auto && failure
        ? keptAfterFailedUpdate(cur, made.ok ? (typeof made.record.seenAt === 'number' ? { at: made.record.seenAt, ...(made.record.release ? { release: made.record.release } : {}) } : undefined) : made.seen)
        : made.ok ? withEarlierKept(withConnectOf(namedRecord(made.record, cur), cur), kept) : withNameOf({
          ...m,
          ...(made.seen ? { seenAt: made.seen.at, ...(made.seen.release ? { release: made.seen.release } : {}) } : {}),
          check: { at: this.now(), ok: false, detail: made.message, ...(made.unreachable ? { unreachable: true as const } : {}), ...(made.reach ? { reach: made.reach } : {}) },
        }, cur)
      // 2.1.3-beta.39: the entries as they are now (one saved while the Check ran counts).
      f.machines = f.machines.map((x) => (x.did === m.did ? withContainersOf(record, cur) : x))
      await this.save(f)
      try { this.deps.checked?.(m.did, !failure) } catch { /* the owner's own */ }
      if (auto && failure) this.deps.log(`[remote-helper] ${key} (${m.did.slice(0, 8)}): its helper update did not pass (${failure.detail}); its record and its last Check stand`)
      else this.deps.log(`[remote-helper] checked ${key} (${m.did.slice(0, 8)}): ${record.check.ok ? 'passed' : `failed: ${record.check.detail ?? ''}`}`)
      // 2.1.3-beta.19 text smoke (#33): a Check that put this build's helper there says so.
      // 2.1.3-beta.24: and names each earlier copy it
      // removed there, and those it kept, whether or not it then passed;
      // from 2.1.3-beta.25 also the ended sessions'
      // folders it removed.
      const name = machineName(m)
      const sweptNote = made.ok ? sweptText(made.swept) : ''
      const installed = made.ok && made.installed
      if (!failure) return { result: { ok: true, message: `${installed ? `${name}: this build's session helper is installed there, and it passed its check.` : `${name} passed its check.`}${sweptNote}` }, record, installed }
      return { result: { ok: false, message: `${name} did not pass its check: ${failure.detail}${sweptNote ? `.${sweptNote}` : ''}` }, record, installed, failure }
    }
  }

  /**
   * 2.1.3-beta.32 (lane L15; the automatic slice of #532; the
   * owner: "if the helper needs upgrading it should happen seamlessly"): the
   * Check's own install, run by a tab's first connection to a machine whose
   * helper is not this build's (`want`, the SHA-256 this build carries for
   * its row), with no user step. The same probe, hash check, self-test and
   * sweep as a Check, and nothing a Check does not do: not the user's own
   * retry of a refused saved password (that is the Check's press). One at a
   * time per machine: a Check already running there is waited for, and a
   * record it left with this build's helper, checked, needs nothing more; so
   * is a sweep of earlier copies running there (sweepEarlier). Only an Add
   * or a Connect of that target answers busy. One that does not pass leaves
   * the record as it was (checkBody, keptAfterFailedUpdate), so the next
   * connection or Retry tries again. The answer is a state and its reason,
   * never a sentence for the user.
   */
  async updateHelper(did: unknown, want: (m: RemoteMachineRecord) => string | null, readShell = false): Promise<HelperUpdateResult> {
    const first = typeof did === 'string' && DID_RE.test(did) ? this.get(did) : undefined
    if (!first) return { ok: false, code: 'machine-not-listed' }
    const key = `${first.user}@${first.host}:${first.port}`
    // A Check or a sweep there, then any that started meanwhile (each ends:
    // a sweep and a Check are bounded by their scripts' own timeouts).
    for (let running = this.checking.get(key) ?? this.sweeping.get(key); running; running = this.checking.get(key) ?? this.sweeping.get(key)) {
      await running.catch(() => undefined)
    }
    const m = this.get(first.did)
    if (!m) return { ok: false, code: 'machine-not-listed' }
    // 2.1.3-beta.39 (lane LEG39, PR 3): `readShell`: a tab's post-connect command needs the ssh shell its record does not name; the Check reads it.
    if (!readShell && m.check.ok && m.helper.sha256 === want(m)) return { ok: true, installed: false }
    if (this.busy.has(key)) return { ok: false, code: 'machine-busy' }
    let run: CheckRun
    try {
      run = await this.checkNow(m, key, true)
    } catch (err) {
      this.deps.log(`[remote-helper] ${key} (${m.did.slice(0, 8)}): its helper update stopped (${(err as Error).message})`)
      return { ok: false, data: reasonDataText((err as Error).message) }
    }
    const r = run.record
    const passed = !!r && !run.failure && r.check.ok && r.helper.sha256 === want(r)
    this.deps.log(`[remote-helper] ${key} (${m.did.slice(0, 8)}): its helper update by a tab's start ${passed ? (run.installed ? 'installed this build\'s helper' : 'found this build\'s helper') : 'failed'}`)
    if (!r) return { ok: false, ...failureOf(run.result.message) }
    if (run.failure) return run.failure.unreachable ? { ok: false, unreachable: true } : { ok: false, ...failureOf(run.failure.detail) }
    if (passed) return { ok: true, installed: run.installed === true, ...(r.earlierKept ? { earlierKept: r.earlierKept } : {}) }
    return { ok: false, code: 'other-helper' }
  }

  /**
   * 2.1.3-beta.32 (lane L15): the earlier helper copies a
   * session kept there may have used, removed once no kept session names
   * them, with no user step: the Check's own sweep (scripts.ts
   * SWEEP_EARLIER_HELPERS, which keeps every copy a kept session's files
   * still name, so a copy in use is never removed). Run when a session there
   * ends, only while the record says a copy was kept; skipped while a Check
   * or another action runs there (a helper update waits for it instead).
   * Its answer is how many copies it kept. Async, so a records file that does
   * not read (a busy file, one that does not parse) is a rejection its caller
   * handles, never a throw out of a timer (helper-update.ts sweepEarlierSoon);
   * what runs before its first await (the busy mark and `sweeping`) still
   * runs at the call, which an update's wait on a sweep needs.
   */
  async sweepEarlier(did: unknown): Promise<{ swept: boolean; kept: number }> {
    const m = typeof did === 'string' && DID_RE.test(did) ? this.get(did) : undefined
    if (!m || !m.earlierKept) return { swept: false, kept: 0 }
    const key = `${m.user}@${m.host}:${m.port}`
    if (this.busy.has(key)) return { swept: false, kept: m.earlierKept }
    this.busy.add(key)
    const run = this.sweepEarlierBody(m).finally(() => {
      this.busy.delete(key)
      if (this.sweeping.get(key) === run) this.sweeping.delete(key)
    })
    this.sweeping.set(key, run)
    return run
  }

  private async sweepEarlierBody(m: RemoteMachineRecord): Promise<{ swept: boolean; kept: number }> {
    {
      const swept = await this.sweep({ host: m.host, port: m.port, user: m.user }, m.did, this.installId(), m.helper, launchHash(m), scriptHostOf(m))
      const kept = swept.copies.kept.length
      const f = this.load(true)
      const cur = f.machines.find((x) => x.did === m.did)
      // A copy it removed is named in the log (sweep); a sweep cut short keeps the count.
      const answered = swept.answered === true
      if (cur && answered) {
        f.machines = f.machines.map((x) => (x.did === m.did ? withEarlierKept(cur, kept) : x))
        await this.save(f)
      }
      return { swept: answered, kept: answered ? kept : m.earlierKept ?? 0 }
    }
  }

  /**
   * 2.1.3-beta.32 (plan D39, A8): Rename, in place. `name` is
   * the user's (one line, no control character, at most
   * REMOTE_MACHINE_NAME_MAX characters, machineNameProblem), and a Check never
   * replaces it; '' returns the machine to its own name (ownName). Nothing
   * reaches the machine. Not refused while a Check runs: that Check reads the
   * record again before it writes (namedRecord), so the rename stays.
   */
  async rename(did: unknown, name: unknown): Promise<RemoteActionResult> {
    const m = typeof did === 'string' && DID_RE.test(did) ? this.get(did) : undefined
    if (!m) return { ok: false, message: MACHINE_TEXT.notFound, messageCode: 'machine-not-listed' }
    const problem = machineNameProblem(name)
    if (problem) return { ok: false, message: MACHINE_TEXT.nameRefused(problem), messageCode: 'name-refused', messageData: reasonDataText(problem) }
    const n = (name as string).trim()
    const f = this.load(true)
    const cur = f.machines.find((x) => x.did === m.did)
    if (!cur) return { ok: false, message: MACHINE_TEXT.notFound, messageCode: 'machine-not-listed' }
    const named = n ? withNameOf(cur, { label: n, hostName: cur.hostName, customName: true }) : withNameOf(cur, { label: ownName(cur), hostName: cur.hostName })
    f.machines = f.machines.map((x) => (x.did === m.did ? named : x))
    await this.save(f)
    this.deps.log(`[remote-helper] ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)}): ${n ? 'renamed by the user' : 'named after itself again'}`)
    return { ok: true, did: m.did, message: `Renamed it ${named.label}.` }
  }

  /**
   * 2.1.3-beta.39 (containers under machines): save one container's entry on
   * its machine: the entry the request names is made, or, where the machine
   * has one by that name, its engine, mode, sudo and shell are changed (its
   * image, its time added and its place among the others stay). The request is
   * read again by the strict reader (shared/container-save.ts): anything but
   * the machine's id, the name and the four settings is refused whole. At most
   * CONTAINER_ENTRIES_MAX entries; a name over that is refused. Writes the
   * record; nothing reaches the machine (no ssh, no exec).
   */
  async saveContainer(req: unknown): Promise<RemoteActionResult> {
    const r = readContainerSave(req)
    if (!r) return { ok: false, message: CONTAINER_SAVE_REFUSED, messageCode: 'refused' }
    const f = this.load(true)
    const cur = f.machines.find((x) => x.did === r.did)
    if (!cur) return { ok: false, message: MACHINE_TEXT.notFound, messageCode: 'machine-not-listed' }
    const have = cur.containers ?? []
    const mine = have.find((e) => e.name === r.name)
    if (!mine && have.length >= CONTAINER_ENTRIES_MAX) return { ok: false, message: CONTAINER_SAVE_REFUSED, messageCode: 'refused' }
    const next: ContainerEntry = mine
      ? { ...mine, engine: r.engine, mode: r.mode, sudo: r.sudo, shell: r.shell }
      : { name: r.name, engine: r.engine, sudo: r.sudo, mode: r.mode, shell: r.shell, addedAt: this.now() }
    const containers = mine ? have.map((e) => (e.name === r.name ? next : e)) : [...have, next]
    f.machines = f.machines.map((x) => (x.did === r.did ? { ...x, containers } : x))
    await this.save(f)
    this.deps.log(`[remote-helper] ${cur.user}@${cur.host}:${cur.port} (${cur.did.slice(0, 8)}): a container entry ${mine ? 'was changed' : 'was added'} by the user`)
    return { ok: true, did: cur.did, message: 'Saved.' }
  }

  /** Remove: refused while a tab or a held session runs there; then (2.1.3-beta.20
   *  section 3.1.8) each account signed in there is signed out, then the one
   *  fixed removal script, then the app's skills go. `forget` (the machine did
   *  not answer, and the user chose to remove it anyway): the app forgets it
   *  without reaching it, and the answer names the accounts still signed in
   *  there and where to end each. With another entry that is the same computer
   *  (sameComputer) no account is signed out and no skill is taken: this
   *  entry's own folder, record and password go, and the answer says why the
   *  accounts stay. Where that entry has gone by the time this folder is
   *  removed (two Removes at once), the app's skills go and the answer names
   *  what is still signed in there. */
  async remove(did: unknown, opts: RemoteRemoveOptions = {}): Promise<RemoteActionResult> {
    const m = typeof did === 'string' && DID_RE.test(did) ? this.get(did) : undefined
    if (!m) return { ok: false, message: MACHINE_TEXT.notFound }
    const n = this.deps.inUse(m.did)
    if (n > 0) return { ok: false, message: MACHINE_TEXT.inUse(n) }
    const left = async (): Promise<string> => {
      try { return (await this.deps.accountsLeft?.(m)) ?? '' } catch { return '' }
    }
    const stays = (other: RemoteMachineRecord): string => ` The accounts stay signed in there, because ${machineName(other)} on the list is the same computer.`
    if (opts.forget === true) {
      const other = sameComputer(this.list(), m)
      const text = other ? stays(other) : await left()
      await this.forget(m)
      this.deps.log(`[remote-helper] forgot ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)}) without reaching it`)
      return { ok: true, message: `The app forgot ${machineName(m)}; its folder in ${aiccFolderOf(m)} there stays.${text}` }
    }
    const target = { host: m.host, port: m.port, user: m.user }
    // The user's own press (the recheck at the lane merge, F5): its ssh may
    // ask them for a key's passphrase or a typed password, as a Check's and a
    // tab's may (askpass.ts asking). Not retry: a saved password the machine
    // refused stays held back, so a Remove does not send it again.
    this.deps.runner.signIn?.asking?.(target)
    const install = this.installId()
    // The holders first: a session still held there keeps the folder.
    const nonce = newNonce()
    const listed = await runScript(this.deps.runner, target, 'list', [nonce, m.did, install, m.helper.folder, launchHash(m)], { host: scriptHostOf(m) })
    const failed = this.sshFailed(m.host, listed)
    // 2.1.3-beta.20 section 5: marked, so the card asks again in the
    // not-answering words, with Remove anyway (`forget`).
    if (failed) return { ok: false, notAnswering: true, message: `${m.host} could not be reached: ${failed}.${await left()}` }
    const hash = readHashLine(listed.stdout, nonce)
    if (hash?.state === 'ok') {
      const line = afterHashLine(listed.stdout, nonce).split(/\r?\n/).find((l) => l.startsWith('{'))
      const listing = line ? readListing(line, hostHelperOs(m)) : null
      if (!listing) return { ok: false, message: `The session helper on ${m.host} did not list its sessions, so nothing was removed.` }
      if (listing.sessions.length > 0) return { ok: false, message: MACHINE_TEXT.holds(listing.sessions.length) }
    }
    // 2.1.3-beta.20 section 3.1.8: the accounts signed in there, signed out first.
    // 2.1.3-beta.30 (lane L8 part 2, step L8.1): on a Windows machine too,
    // by the Windows table's own sign-out (scripts-windows.ts `signout`).
    // Not where another entry is the same computer: they serve it too.
    const other = sameComputer(this.list(), m)
    let signedOut = ''
    if (!other && this.deps.signOutAccounts) {
      const s = await this.deps.signOutAccounts(m)
      if (!s.ok) return { ok: false, message: s.message }
      signedOut = s.message ? ` ${s.message}` : ''
    }
    const removed = await this.runRemove(target, m.did, install, scriptHostOf(m))
    if (!removed.ok) return signedOut ? { ok: false, message: `${removed.message}${signedOut}` } : removed
    // Read again: with two Removes at once the other entry can have gone while this one ran, and then this is the
    // last of the two, as with one after the other: the app's skills go. A sign-out needs this entry's folder there
    // (scripts.ts `signout`), which has just gone, so the answer names what is still signed in instead.
    const still = other ? sameComputer(this.list(), m) : undefined
    if (still) signedOut = stays(still)
    else {
      if (other) signedOut = await left()
      await this.takeSkillsAway(m, 'every')
    }
    await this.forget(m)
    this.deps.log(`[remote-helper] removed ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)})`)
    return { ok: true, message: `Removed the session helper from ${machineName(m)}.${signedOut}` }
  }

  /** The machine off the list, and what the app keeps of it for the run. */
  private async forget(m: RemoteMachineRecord): Promise<void> {
    const f = this.load(true)
    f.machines = f.machines.filter((x) => x.did !== m.did)
    await this.save(f)
    try { this.deps.forgotten?.(m.did) } catch { /* the app's own */ }
    // 2.1.3-beta.32 (plan D41): its own password goes with it.
    if (m.signIn === 'password') {
      let gone = false
      try { gone = this.deps.machinePassword?.remove(m.did) !== false } catch { gone = false }
      if (!gone) this.deps.log(`[remote-helper] ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)}): its password could not be removed from the credential store`)
    }
  }

  /**
   * 2.1.3-beta.32 (plan D41, D56): the password a machine signs in with, for
   * the askpass (remote-machines-handlers.ts, before the configs'): the one
   * typed at Connect while its Add runs, else the one the credential store
   * keeps under the id of the machine added at `target` that signs in by
   * password. Null: none of its own (the configs' then, as before).
   */
  machinePasswordFor(target: SshTarget): SavedPasswordRead {
    const key = `${target.user}@${target.host}:${target.port}`
    const typed = this.adding.get(key)
    if (typed) return { password: typed }
    const m = this.findByTarget({ host: target.host, port: target.port, username: target.user })
    if (!m || m.signIn !== 'password' || !this.deps.machinePassword) return null
    try { return this.deps.machinePassword.read(m.did) } catch { return { failed: true } }
  }

  /**
   * 2.1.3-beta.32 (step L5.5): the key file every ssh to
   * `target` is given (the runner's keyFile, remote-machines-handlers.ts):
   * the one given at Connect while that machine's Connect and Add run, else
   * the record's of the machine added at `target`. Null: the user's own keys
   * and agent (a machine added without one, every record before this step,
   * a target no machine is added at). Only the path: nothing here opens or
   * reads the file.
   */
  keyFileFor(target: SshTarget): string | null {
    const given = this.keyFiles.get(`${target.user}@${target.host}:${target.port}`)
    if (given) return given
    return this.findByTarget({ host: target.host, port: target.port, username: target.user })?.keyFile ?? null
  }

  /**
   * 2.1.3-beta.32 (plan D38, D40, D41): Connect, Add by the
   * machine itself. The address, user, port and sign-in, checked by the
   * patterns Add uses (targetProblem, sshUserProblem); a machine added
   * already at that user, address and port answers as itself (D40, before
   * contact). Then the first connection, as Add's (a host key not known yet
   * is kept), and the probe alone: nothing is written there. A machine whose
   * probe reads a host key of a machine added already, with the same user,
   * answers as that one (D40, after contact). Else what it read, and the
   * install question on a one-time token that Add takes as today. Where the
   * credential store is not available, Password is refused before contact
   * (D56).
   *
   * Step L5.5 (the approved mockup's Add panel). Key may name a
   * key file (`keyFile`, keyFileProblem): Connect's ssh and Add's are given
   * it (keyFileFor), and the record keeps it for every later one; nothing
   * here opens or reads it. Password may carry the password typed in the
   * panel (`password`, signInAnswerProblem): it goes to the askpass as the
   * user's own answer for this machine (SshSignIn.give), so ssh's password
   * prompt takes it with no question, and Add keeps it in the credential
   * store under the machine's id; it is never logged nor answered back. With
   * none typed and the form filled from a saved config that keeps a password
   * for exactly this user, address and port (`fromConfig`, `configs`), the
   * first contact takes that saved password, as an Add from that config
   * always did (ownPassword: only on a host key already known); with neither,
   * ssh's question comes up as before. The record says how the look signed
   * in (SshSignIn.signedInBy): a password, typed or saved, or none.
   */
  async connect(req: unknown, configs?: unknown): Promise<RemoteConnectAnswer> {
    const r = req && typeof req === 'object' ? (req as Record<string, unknown>) : {}
    // A Stop (stopAdd, by the window's own name for this Connect) works from the first moment: the cut is named before
    // anything is awaited, and let go of on every way out.
    const name = typeof r.stopToken === 'string' && REMOTE_TOKEN_RE.test(r.stopToken) ? r.stopToken : undefined
    if (name !== undefined && this.cuts.has(name)) return { ok: false, message: MACHINE_TEXT.beingAdded, messageCode: 'being-added' }
    const cut = new AbortController()
    if (name !== undefined) this.cuts.set(name, cut)
    try {
      return await this.connectUnder(cut, r, configs)
    } finally {
      if (name !== undefined) this.cuts.delete(name)
    }
  }

  /** connect's steps, under the `cut` a Stop aborts: after each thing awaited, a Connect that was stopped goes no further. */
  private async connectUnder(cut: AbortController, r: Record<string, unknown>, configs: unknown): Promise<RemoteConnectAnswer> {
    const { host, user, port, signIn, keyFile, password, fromConfig, stopToken } = r
    const stopped = { ok: false as const, message: MACHINE_TEXT.stopped }
    if (typeof host !== 'string' || host.length > REMOTE_ADDRESS_MAX || typeof user !== 'string' || typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > REMOTE_PORT_MAX || (signIn !== 'key' && signIn !== 'password')
      || (fromConfig !== undefined && (typeof fromConfig !== 'string' || !CONFIG_ID_RE.test(fromConfig)))
      || (stopToken !== undefined && (typeof stopToken !== 'string' || !REMOTE_TOKEN_RE.test(stopToken)))
      || (keyFile !== undefined && signIn !== 'key') || (password !== undefined && signIn !== 'password')) {
      const why = 'that is not an address, a user, a port and a sign-in the app takes'
      return { ok: false, message: MACHINE_TEXT.connectRefused(why), messageCode: 'target-refused', messageData: reasonDataText(why) }
    }
    // Step L5.5: the panel's key file and password, each by its own rule, before contact.
    const keyProblem = keyFile !== undefined ? keyFileProblem(keyFile) : null
    if (keyProblem) return { ok: false, message: MACHINE_TEXT.keyFileRefused(keyProblem), messageCode: 'key-file-refused', messageData: reasonDataText(keyProblem) }
    const passwordProblem = password !== undefined ? signInAnswerProblem(password) : null
    if (passwordProblem) return { ok: false, message: MACHINE_TEXT.passwordRefused(passwordProblem), messageCode: 'password-refused', messageData: reasonDataText(passwordProblem) }
    const problem = targetProblem({ host, port, user })
    if (problem) return { ok: false, message: MACHINE_TEXT.connectRefused(problem), messageCode: 'target-refused', messageData: reasonDataText(problem) }
    const target: SshTarget = { host, port, user }
    const before = this.findByTarget({ host, port, username: user })
    if (before) return { ok: true, kind: 'existing', existing: { did: before.did, name: machineName(before) } }
    const version = await this.deps.runner.version()
    if (cut.signal.aborted) return stopped
    const userProblem = sshUserProblem(user, version)
    if (userProblem) return { ok: false, message: MACHINE_TEXT.connectRefused(userProblem), messageCode: 'target-refused', messageData: reasonDataText(userProblem) }
    if (signIn === 'password') {
      // 2.1.3-beta.39 (lane LEG39, PR 5, round 2): an ssh updated since the sign-in last noted its version is seen by this press too.
      await this.refreshSshVersion()
      if (cut.signal.aborted) return stopped
      const sign = this.deps.runner.signIn
      let why: string | null = sign ? null : PASSWORD_SIGN_IN_ABSENT
      if (sign) { try { why = sign.problem() } catch (err) { why = (err as Error).message } }
      if (why) return { ok: false, message: MACHINE_TEXT.passwordNotUsable(why), messageCode: 'password-not-usable', messageData: reasonDataText(why) }
      let store = false
      try { store = this.deps.machinePassword?.available() === true } catch { store = false }
      if (!store) return { ok: false, message: MACHINE_TEXT.passwordNoStore, messageCode: 'password-no-store' }
    }
    const b = await this.deps.bundled()
    if (cut.signal.aborted) return stopped
    // Its code (no-host-helper, changed-host-helper) is set at the door (remote-machines-handlers.ts codedConnect).
    if (!b.ok) return { ok: false, message: b.why }
    const key = `${user}@${host}:${port}`
    if (this.busy.has(key)) return { ok: false, message: MACHINE_TEXT.beingAdded, messageCode: 'being-added' }
    // The user's own press: its ssh may ask them (askpass.ts asking).
    const sign = this.deps.runner.signIn
    sign?.retry(target)
    // Step L5.5: the password typed in the panel answers ssh's prompt as the
    // user's own (no question); none typed, the filled config's saved one
    // where it keeps one for exactly this machine (only on a known host key).
    let given = false
    if (typeof password === 'string') { try { given = sign?.give?.(target, password) === true } catch { given = false } }
    let ownPassword = signIn === 'password' && !given && typeof fromConfig === 'string' && configKeepsPassword(configs, fromConfig, target)
    this.busy.add(key)
    if (typeof keyFile === 'string') this.keyFiles.set(key, keyFile)
    // From here a Stop ends its ssh and frees the address at once, so a press after it is not turned away.
    const free = (): void => { this.busy.delete(key); this.keyFiles.delete(key) }
    cut.signal.addEventListener('abort', free, { once: true })
    const looked = <T>(run: () => Promise<T>): Promise<T> => sshCut.run(cut.signal, run)
    try {
      // The id of an Add of this address that was stopped, so the machine keeps one folder on both roads (add, above).
      const did = this.cutDids.get(key) ?? this.rand()
      const look1 = { did, target, label: `${user}@${host}`, helpers: b.helpers, first: true, look: true as const, addedAt: this.now() }
      let made = await looked(() => this.provision({ ...look1, ...(ownPassword ? { ownPassword: true } : {}) }))
      if (cut.signal.aborted) return stopped
      // Fix round (finding 3): the saved password is sent only on a host key
      // ssh already knows (strict checking). A machine this computer has not
      // met is looked at again as an Add with no saved password is: accept-new,
      // and ssh's own question (with its first-connection note) or the
      // password typed in the panel. A key that CHANGED is not asked again.
      if (ownPassword && !made.ok && made.hostKeyUnknown) {
        this.deps.log(`[remote-helper] ${key}: its host key is not known yet, so the saved password was not sent; looking again as ssh asks`)
        ownPassword = false
        made = await looked(() => this.provision(look1))
        if (cut.signal.aborted) return stopped
      }
      // A refusal from the look (an ssh error, another machine's answer) crosses as data, bounded at the door.
      if (made.ok || !made.looked || !made.again) return made.ok ? { ok: false, message: MACHINE_TEXT.noConsent, messageCode: 'question-expired' } : { ok: false, message: made.message, ...failureKind(made) }
      const look = made.again
      const seen: RemoteConnectSeen = { target: key, ...(look.hostName ? { hostName: look.hostName } : {}), kind: machineKind(look.os, look.release), os: systemName(look.os, look.release), arch: archName(look.arch) }
      // D40, after contact: the same host key and the same user.
      const same = sameComputer(this.list(), { user, hostKeys: look.hostKeys })
      // The set-up of a saved connection asks for its own address: a machine at another one is not it.
      if (same && !(r.thisAddress === true && (same.host !== host || same.port !== port))) {
        this.deps.log(`[remote-helper] ${key}: its host key is that of ${same.user}@${same.host}:${same.port} (${same.did.slice(0, 8)}), added already`)
        return { ok: true, kind: 'existing', existing: { did: same.did, name: machineName(same) }, seen }
      }
      // The password the user typed for this look (in the panel, or in ssh's
      // question), whichever side they chose.
      let typed: string | null = null
      try { typed = sign?.typed?.(target) ?? null } catch { typed = null }
      // Step L5.5: the sign-in that let the look in, as the askpass saw it
      // (signedInBy): a password, typed or a saved config's, or none. A
      // sign-in that reads none at all (a jump host, a proxy command, or an
      // ssh configuration `ssh -G` did not read: no lease, so no password went
      // to the machine) reads key, whatever is held, as it was never sent. A
      // sign-in with no such reading (no signedInBy) keeps the rule before it:
      // what was typed, else none.
      const read = signedInByOf(sign, target)
      const method: RemoteSignInKind = sign?.signedInBy ? (read ?? 'key') : (typed ? 'password' : 'key')
      // Only a password that let the look in is kept. The user's answer is the
      // machine's as soon as it is what signed in, Key chosen or not (a key
      // that failed, then ssh's question answered): a password machine never
      // has none under its id, so no step of it asks again.
      const keep = method === 'password' ? typed : null
      const token = this.rand()
      this.hold(token, {
        target, label: look.hostName ?? `${user}@${host}`, offered: hashesOf([look.helper]),
        ownPassword, system: look.system, did, signIn: method, ...(keep ? { password: keep } : {}), ...(typeof keyFile === 'string' ? { keyFile } : {}), ...this.containersHeld(configs, target),
      })
      this.deps.log(`[remote-helper] ${key}: connected (${look.os} ${look.arch}); asked to install`)
      const ask: RemoteConsentAsk = {
        ok: true, token, target: key, details: consentDetails([look.helper], look.system, true),
        ...(look.system === 'windows' ? { system: 'windows' as const, lead: [...WINDOWS_CONSENT_LEAD] } : {}),
        seen: { kind: seen.kind, os: seen.os, arch: seen.arch },
      }
      return { ok: true, kind: 'new', seen, ask }
    } finally {
      // A stopped one freed them as it was stopped; a later press may hold them now.
      if (!cut.signal.aborted) free()
    }
  }

  /** The app's own skills out of the folders in the machine's home from which a CLI lists them (takeSkills): `every` such
   *  folder, or those whose assistant is `off` in the app. Nothing waits on what stays or fails for it. */
  private async takeSkillsAway(m: RemoteMachineRecord, which: 'every' | 'off'): Promise<void> {
    const homes = (this.deps.skillHomes?.() ?? []).filter((s) => which === 'every' || !s.on).map((s) => s.home)
    await takeSkills(homes, m.host, this.deps.log, async (home) => {
      const nonce = newNonce()
      // (The session id a start places for; taking away asks for no session.)
      const values = [nonce, m.did, this.installId(), nonce, home, '-']
      const text = hostFlavour(m) === 'windows' ? { stdin: windowsScriptInput('homeskills', values) } : {}
      const r = await runScript(this.deps.runner, { host: m.host, port: m.port, user: m.user }, 'homeskills', values, { ...text, host: scriptHostOf(m) })
      return { nonce, r, failed: this.sshFailed(m.host, r) }
    })
  }

  private async runRemove(target: SshTarget, did: string, install: string, host?: ScriptHost): Promise<RemoteActionResult> {
    const nonce = newNonce()
    const r = await runScript(this.deps.runner, target, 'remove', [nonce, did, install], host ? { host } : {})
    const failed = this.sshFailed(target.host, r)
    if (failed) return { ok: false, message: `${target.host} could not be reached: ${failed}.` }
    const res = readScriptResult(r.stdout, nonce)
    if (!res) return { ok: false, message: `${target.host} did not say whether the helper's folder was removed.` }
    // 2.1.3-beta.30 (screen S5): a Windows machine's Remove waited once for a
    // file in use there and then stopped, keeping the folder's owner file,
    // so Remove can be pressed again.
    if (!res.ok && res.refused === 'file-in-use') return { ok: false, message: MACHINE_TEXT.removeInUse(target.host) }
    if (!res.ok) return { ok: false, message: `Nothing was removed: ${refusalText(res.refused)}.` }
    return { ok: true, message: 'removed' }
  }

  /**
   * Probe, install when the machine lacks this build's helper for its row,
   * version and self-test. `helpers`: this build's, one per row it carries;
   * the probe's two answers pick one through the fixed table. `offered`: on
   * Add, the hashes the question named, by row id (the file sent must be the
   * one named for its row). `first`: the machine's first connection (a host
   * key not known yet is kept); a failure then removes what this Add made.
   */
  private async provision(a: { did: string; target: SshTarget; label: string; helpers: readonly BundledHostHelper[]; offered?: Partial<Record<HostRowId, string>>; system?: HostFlavour; first: boolean; ownPassword?: boolean; addedAt: number; known?: RemoteMachineRecord; look?: true }): Promise<Provisioned> {
    const { did, target } = a
    const install = this.installId()
    // 2.1.3-beta.23: set once the probe answered, so every refusal after it
    // says when the machine last answered, and what it read of its system.
    let seen: ProvisionSeen | undefined
    // 2.1.3-beta.30: the scripts' table once the machine is known to be Windows.
    let host: ScriptHost | undefined
    const no = (message: string): ProvisionRefused => ({ ok: false, message, ...(seen ? { seen } : {}) })
    const fail = async (message: string, cleanUp: boolean): Promise<ProvisionRefused> => {
      if (cleanUp) {
        const gone = await this.runRemove(target, did, install, host).catch(() => ({ ok: false, message: '' }))
        if (!gone.ok) this.deps.log(`[remote-helper] ${target.host}: what the failed Add made could not be removed (${gone.message})`)
      }
      return no(message)
    }
    // 2.1.3-beta.30 (C14; lane L7 parts 2f and 2g): a Check whose ssh on this
    // computer does not take its user name (sshUserProblem; as after an update
    // to OpenSSH 10.0) says so, in the app's words.
    const userProblem = sshUserProblem(target.user, await this.deps.runner.version())
    if (userProblem) return { ok: false, message: `${target.host} could not be reached: ${userProblem}.` }
    // 2. probe, in the C4 order (2.1.3-beta.30, plan step L5.4;
    // windows-probe.ts): the sh probe first, unless the question was for a
    // Windows machine or the record is one. A second probe reuses the first
    // one's sign-in and the host key it kept: it is never a first connection,
    // but after a first one whose ssh ended unexplained (below).
    let nonce = newNonce()
    // 2.1.3-beta.26: an Add's first connection takes a saved
    // password only from the config it is from (askpass.ts LeaseOptions).
    const firstOpts = { firstConnection: a.first, ...(a.first && a.ownPassword ? { ownPassword: true } : {}) }
    const againOpts = a.first && a.ownPassword ? { ownPassword: true } : {}
    const probeAs = async (system: HostFlavour, opts: { firstConnection?: boolean; ownPassword?: boolean }): Promise<{ r: ExecResult; res: ScriptResult | null }> => {
      const n = newNonce()
      const r = system === 'windows'
        ? await runScript(this.deps.runner, target, 'probe', [n, did, install, WINDOWS_PROBE_CLIS], { ...opts, host: { flavour: 'windows' } })
        : await runScript(this.deps.runner, target, 'probe', [n, did, install], opts)
      return { r, res: sshFailure(r) ? null : readScriptResult(r.stdout, n) }
    }
    const startWindows = (a.system ?? a.known?.flavour ?? 'posix') === 'windows'
    const probed = await probeAs(startWindows ? 'windows' : 'posix', firstOpts)
    // 2.1.3-beta.31 (lane L18): a first probe whose ssh ended with 255 and
    // said none of the reasons sshFailure names (ssh-exec.ts
    // sshEndUnexplained) may be the machine's own end, ssh having connected:
    // Windows' cmd.exe ended the sh probe's command so up to 2.1.3-beta.42,
    // while the probe's text was in it (run 47769726818); it ends it with 1
    // now. A 255 of the machine's own side still comes here, and an ssh that
    // says nothing sshFailure names. It is read as no answer, so the other
    // system's probe runs before anything is said. That one runs with the
    // first one's own options: the same
    // sign-in (a password typed for the first is held for the next steps of
    // the Add, askpass.ts, so it is not asked again), and the same host key
    // rule, as the first may have ended before it kept a key (a key kept by
    // the first is the only one either takes). Not so where that 255 holds
    // one of ssh's own lines for a connection it could not make or keep
    // (sshConnectionLine; fix round): that is ssh's own end, not the
    // machine's, said at once, with no second ssh to a machine ssh has just
    // said it could not reach. Two kinds of line, told by when ssh prints
    // them (third round). One it prints only before any session exists
    // (sshBeforeSessionLine: a connect() error, a key exchange or banner cut
    // short, no algorithm in common) stops at once whatever else the result
    // holds, as nothing on the machine can have run before it: a shell's
    // words beside it (a ProxyCommand through cmd.exe or PowerShell that
    // cannot find its program) came from this computer. One it can also
    // print for a connection it LOST after it had one (closed or reset, a
    // disconnect, a server not answering) stops at once only where nothing
    // shows that anything ran there (nothing on standard output, no shell's
    // own words); a shell's words or output beside it show that something
    // did, so it stays no answer, and the end branch's evidence rule (below)
    // words the outcome.
    // A probe's own ssh failure (but an unexplained one), said as itself. Its
    // ssh reached nothing (no answer, no route, refused, a name not found,
    // a connection lost): the card reads Unreachable. One this computer
    // could not start, a sign-in or host key the machine refused, or a file
    // of this computer's own ssh configuration that stopped ssh, had an
    // answer or none to have.
    // 2.1.3-beta.31 (lane L18): the second probe's too, where the first got
    // no answer at all, so nothing else is there to say; it was read as no
    // answer before (so a sign-in refused there said the machine did not
    // answer the questions). Where the first answered (a home folder check
    // refused, Git Bash's MINGW), its own reason stands, as before.
    const unreached = (r: ExecResult): ProvisionRefused | null => {
      const f = sshEndUnexplained(r)
        ? (sshBeforeSessionLine(r.stderr) || (sshConnectionLine(r.stderr) && r.stdout === '' && shellNamedBy([r]) === null) ? SSH_NOT_CONNECTED : null)
        : this.sshFailed(target.host, r)
      // Step L5.5 (fix round): a host key ssh does not know yet, which a first look
      // that took a saved password (ownPassword, strict checking) is asked again for.
      const how = reachOf(r)
      return f ? { ok: false, message: `${target.host} could not be reached: ${f}.`, ...(how ? { reach: { how, ...(r.signInMissed ? { missed: r.signInMissed } : {}) } } : {}), ...(!r.notStarted && !isFinalSshFailure(r) ? { unreachable: true as const } : {}), ...(hostKeyNotKnown(r) ? { hostKeyUnknown: true as const } : {}) } : null
    }
    const pf = unreached(probed.r)
    if (pf) return pf
    const nextOpts = sshEndUnexplained(probed.r) ? firstOpts : againOpts
    let second: ExecResult | null = null
    let probe: ScriptResult | null = null
    let windows: ScriptResult | null = null
    let wsl = false
    if (!startWindows) {
      const reading = readPosixProbe(probed.res)
      if (reading.next === 'refuse') { seen = { at: this.now() }; return no(WINDOWS_TEXT.wslFronted) }
      if (reading.next === 'posix') {
        probe = probed.res
        wsl = reading.wsl === 'own-server'
      } else {
        const w = await probeAs('windows', nextOpts)
        second = w.r
        const wf = probed.res ? null : unreached(w.r)
        if (wf) return wf
        if (readWindowsAnswer(w.res).next === 'windows') windows = w.res
        else if (reading.why === 'posix-layer') { seen = { at: this.now() }; return no(WINDOWS_TEXT.posixLayer(hostText(probed.res?.values.get('os'), 64) ?? 'MINGW')) }
        // The sh probe's own refusal stands (a home folder check), or there was no answer at all.
        else probe = probed.res
      }
    } else if (readWindowsAnswer(probed.res).next === 'windows') {
      windows = probed.res
    } else {
      const sh = await probeAs('posix', nextOpts)
      second = sh.r
      const sf = probed.res ? null : unreached(sh.r)
      if (sf) return sf
      const reading = readPosixProbe(sh.res)
      if (reading.next === 'refuse') { seen = { at: this.now() }; return no(WINDOWS_TEXT.wslFronted) }
      if (reading.next === 'windows' && reading.why === 'posix-layer') { seen = { at: this.now() }; return no(WINDOWS_TEXT.posixLayer(hostText(sh.res?.values.get('os'), 64) ?? 'MINGW')) }
      probe = sh.res
      wsl = reading.next === 'posix' && reading.wsl === 'own-server'
    }
    if (a.known && (a.known.flavour === 'windows') !== (windows !== null) && (windows !== null || probe?.ok === true)) { seen = { at: this.now() }; return no(WINDOWS_TEXT.otherSystem) }
    if (windows) {
      // 2.1.3-beta.30 (plan steps L5.3 to L5.6): a Windows machine.
      const w = windows
      seen = w.ok ? { at: this.now(), release: readProbeRelease(w.values) } : { at: this.now() }
      if (!w.ok) return no(w.refused === 'language-mode' ? WINDOWS_TEXT.language(windowsLanguageOf(w.values)) : `${target.host} was not used: ${refusalText(w.refused)}.`)
      const build = Number(hexText(w.values.get('CurrentBuildNumber'), 16) ?? '')
      if (Number.isSafeInteger(build) && build > 0 && build < WINDOWS_MIN_BUILD) return no(WINDOWS_TEXT.oldWindows(build))
      const read = readWindowsProbe(w.values, WINDOWS_PROBE_CLIS)
      if (!read.ok) return no(WINDOWS_TEXT.unread(read.key, read.why))
      const p = read.probe
      if (p.shell.kind === 'wsl') return no(WINDOWS_TEXT.wslShell(p.shell.path))
      if (p.shell.kind === 'unknown') return no(WINDOWS_TEXT.unknownShell(p.shell.path))
      if (p.missing.length > 0) return no(WINDOWS_TEXT.missing(p.missing))
      // C8: the process's own architecture answer selects a row by equality.
      // An x64 ssh server on an arm64 machine (run under emulation) answers
      // AMD64 for itself and ARM64 for the machine; it gets the x64 files, as
      // every exec there runs under that server's x64 PowerShell. The
      // machine's answer is logged when it differs.
      const arch = p.arch
      if (p.archMachine && p.archMachine !== p.arch) this.deps.log(`[remote-helper] ${target.host}: PowerShell there answers ${p.arch} for itself and ${p.archMachine} for the machine; the ${p.arch} files go there`)
      const row = hostHelperRow(WINDOWS_SYSTEM, arch)
      if (!row) return { ...no(MACHINE_TEXT.noRow(WINDOWS_SYSTEM, arch, a.helpers.map(rowName))), unsupported: unsupportedSystemOf(WINDOWS_SYSTEM, arch) }
      const helper = a.helpers.find((h) => h.id === row.id && h.path === row.path)
      if (!helper) return no(MACHINE_TEXT.noArchHelper(row.name))
      // 2.1.3-beta.32 (plan D38): Connect's look ends here, before anything is sent.
      if (a.look) {
        const named = readHostName(w.values.get('host-name'))
        const keys = readHostKeys(w.values)
        return { ok: false, message: '', seen, looked: true, again: { system: 'windows', helper, os: WINDOWS_SYSTEM, arch, ...(seen.release ? { release: seen.release } : {}), ...(named ? { hostName: named } : {}), ...(keys.length > 0 ? { hostKeys: keys } : {}) } }
      }
      if (a.offered && a.system !== undefined && a.system !== 'windows') {
        const named = readHostName(w.values.get('host-name'))
        return { ok: false, message: '', seen, again: { system: 'windows', helper, os: WINDOWS_SYSTEM, arch, ...(seen.release ? { release: seen.release } : {}), ...(named ? { hostName: named } : {}) } }
      }
      if (a.offered && a.offered[row.id] !== bundledLaunchHash(helper)) return no(MACHINE_TEXT.changed)
      if (a.known && a.known.home.toLowerCase() !== p.home.toLowerCase()) return no(`Its home folder is not the one it had when it was added (${a.known.home}). Remove it and add it again.`)
      // Each file by its manifest path, in WINDOWS_HELPER_FILES' order: the name
      // the install takes, the hash checked and the launch hash all follow it.
      const files = windowsFilesOf(helper)
      if (!files) return no(MACHINE_TEXT.noArchHelper(row.name))
      const hashes = files.map((f) => f.sha256)
      const launch = windowsLaunchHash(hashes)
      host = { flavour: 'windows', outerShell: p.shell.shell }
      const outerShellPath = keptShellPath(p.shell.shell, p.shellPath, p.systemRoot)
      // 3. install the three files, unless they are there already
      const known = a.known
      const inPlace = !!known && known.helper.sha256 === helper.sha256 && known.helper.hashes?.join(',') === hashes.join(',') && known.check.ok
      if (!inPlace) {
        let staged = ''
        for (let i = 0; i < files.length; i++) {
          nonce = newNonce()
          if (i === 0) staged = nonce
          const f = files[i]
          const bytes = await (this.deps.readFile ?? fs.promises.readFile)(f.file)
          const gone = async (message: string): Promise<ProvisionRefused> => {
            if (i > 0) await this.discard(target, did, install, staged, host)
            return fail(message, a.first)
          }
          if (bytes.length !== f.size) return gone(MACHINE_TEXT.readChanged)
          // Its file's own name, from its manifest path: the script puts a console file under conpty\ itself (scripts-windows.ts install).
          const up = await runScript(this.deps.runner, target, 'install', [nonce, did, install, String(f.size), f.part, staged], { stdin: windowsUploadLines(bytes), timeoutMs: 180_000, host })
          const uf = this.sshFailed(target.host, up)
          if (uf) return gone(`${target.host} could not be reached: ${uf}.`)
          const res = readScriptResult(up.stdout, nonce)
          if (!res) return gone(`${target.host} did not say whether the upload arrived.`)
          if (!res.ok) {
            // A staging folder this upload did not make (busy) is never removed.
            if (res.refused !== 'busy') await this.discard(target, did, install, staged, host)
            return fail(`Nothing was installed: ${refusalText(res.refused)}.`, a.first)
          }
          const reported = res.values.get('hash') ?? 'none'
          // Each file's hash against the installer's manifest for that file: never against host data.
          if (reported !== f.sha256) {
            await this.discard(target, did, install, staged, host)
            this.deps.log(`[remote-helper] ${target.host}: the uploaded ${f.name}'s hash was ${reported.slice(0, 12)}, not the manifest's ${f.sha256.slice(0, 12)}; removed`)
            return fail(MACHINE_TEXT.hashMismatch(reported), a.first)
          }
        }
        nonce = newNonce()
        const put = await runScript(this.deps.runner, target, 'commit', [nonce, did, install, helper.folder, staged], { host })
        const cf = this.sshFailed(target.host, put)
        if (cf) return fail(`${target.host} could not be reached: ${cf}.`, a.first)
        const cr = readScriptResult(put.stdout, nonce)
        if (!cr?.ok) return fail(`The files could not be put in place: ${refusalText(cr?.refused ?? null)}.`, a.first)
      }
      // 4. version and self-test, through the launcher (which hashes the three files first)
      const checked = await this.selfCheck(target, did, install, helper, launch, host)
      // 5. at a Check, the earlier builds' folders and the ended sessions' (after `list`)
      const swept = checked.ok && !a.first ? await this.sweep(target, did, install, helper, launch, host) : NO_SWEEP
      const claudePath = p.clis.get('claude') ?? null
      const codexPath = p.clis.get('codex') ?? null
      const job = checked.ok ? checked.job : undefined
      // 2.1.3-beta.32 (plan D39, D43): its own name, its ComputerName.
      const winHostName = readHostName(w.values.get('host-name'))
      // 2.1.3-beta.32 (plan D40): its ssh server's host keys.
      const winKeys = readHostKeys(w.values)
      // 2.1.3-beta.32 (plan D34): its tools reading, once its self-test passed.
      const winTools = checked.ok ? await this.readTools(target, did, install, helper, launch, WINDOWS_SYSTEM, host) : null
      // 2.1.3-beta.42 (lane MACP41, stage 7): what the PC needs, once its self-test passed; a Check that did not pass keeps the earlier reading.
      const winSetup = checked.ok ? await this.readSetup(target, did, install, WINDOWS_SYSTEM, host) : null
      const record: RemoteMachineRecord = {
        did, host: target.host, port: target.port, user: target.user, label: a.label, addedAt: a.addedAt,
        ...(winHostName ? { hostName: winHostName } : {}),
        ...(winKeys.length > 0 ? { hostKeys: winKeys } : {}),
        ...(winTools ? { tools: winTools } : {}),
        ...(winSetup ? { setup: winSetup } : !checked.ok && known?.setup ? { setup: known.setup } : {}),
        os: WINDOWS_SYSTEM, arch, home: p.home,
        // The shell every script and launch there runs in (C1), under any outer shell.
        shell: `${p.systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, shellIsSh: false, claudePath,
        ...(seen.release ? { release: seen.release } : {}), seenAt: seen.at,
        // C11: a Windows record keeps no Path; a session there gets the account's own environment.
        path: '', lang: null,
        helper: { path: helper.path, version: helper.version, sha256: helper.sha256, folder: helper.folder, hashes },
        check: { at: this.now(), ok: checked.ok, ...(checked.ok ? {} : { detail: checked.why }) },
        ...(codexPath ? { codex: { path: codexPath, version: null } } : {}),
        flavour: 'windows', outerShell: p.shell.shell, systemRoot: p.systemRoot,
        // Lane L6's second fix round: the folder the scripts make aicc\<did>\ in, as the probe read it.
        local: p.local,
        // And (review MAJOR F5(b)) the program of a PowerShell 7 or Git Bash ssh shell, as the probe read it.
        ...(outerShellPath ? { outerShellPath } : {}),
        // The job reading of a Check that did not pass is not this build's: an earlier one's stays.
        ...(job ? { jobReading: job } : !checked.ok && known?.jobReading ? { jobReading: known.jobReading } : {}),
      }
      // Lane L8 part 1's fix round (review MINOR 4): the probe there reads no
      // CLI version, so the reviewing CLI the Check found is asked for its
      // own (its package's version words, through the helper's run mode), and
      // its model list is read, as on a POSIX machine, only for a version the
      // app runs. Before this the Windows Check's model read had no caller.
      if (codexPath && checked.ok) record.codex = await this.readWindowsReviewer(target, record, install, codexPath)
      // Lane L8 part 2 (part 1's open point 4): and Claude Code's version, as
      // a POSIX Check reads it, by the same run-mode read.
      if (claudePath && checked.ok) {
        const claudeVersion = await this.readWindowsClaudeVersion(target, record, install, claudePath)
        if (claudeVersion !== null) record.claudeVersion = claudeVersion
      }
      // Lane L8 part 2 (part 1's open point 1, item G4): git, which a review
      // of a working tree or a range needs there (the record's `git`), found
      // by the probe and its version read by the same run-mode read.
      const gitPath = p.clis.get('git') ?? null
      if (gitPath && checked.ok) {
        const git = await this.readWindowsGitVersion(target, record, install, gitPath)
        if (git !== null) record.git = git
      }
      if (checked.ok && !claudePath && !codexPath && row.vendorCli) record.check = { at: record.check.at, ok: false, detail: NO_CLI_FOUND }
      // A Windows machine has no login shell: its probe looked on the Path and in the usual folders.
      if (record.check.detail === NO_CLI_FOUND) record.check = { ...record.check, detail: WINDOWS_NO_CLI_FOUND }
      return { ok: true, record, installed: !inPlace, swept }
    }
    // 2.1.3-beta.31 (lane L18): neither probe got an answer (before, one
    // sentence asked whether the first probe's shell was there). A line ssh
    // prints only before any session exists was said above, at once, whatever
    // else the result holds; so was a connection it could not keep, with
    // nothing to show that anything ran there. Ends that all gave nothing at
    // all are said as they are. The machine is said to be reached only on
    // evidence that something ran there: anything printed on standard output
    // (a probe's own answer is some), an exit but ssh's 255 or one of its own
    // ends (a remote command's own), or a shell's own words; its ssh shell is
    // named when what it printed says which. Else nothing is said of whether
    // it was reached.
    if (!probe) {
      const results = second ? [probed.r, second] : [probed.r]
      if (results.every((r) => sshEndUnexplained(r) && r.stdout === '' && r.stderr === '')) return no(MACHINE_TEXT.silent(target.host))
      const shell = shellNamedBy(results)
      const reached = shell !== null || results.some((r) => r.stdout !== '' || (r.code !== null && r.code !== 255 && localSshEnd(r) === null))
      return no(reached ? MACHINE_TEXT.noAnswer(target.host, startWindows, shell) : MACHINE_TEXT.unknownEnd(target.host))
    }
    // A refused probe stops at its first checks, before its system reads: what the record had stays.
    seen = probe.ok ? { at: this.now(), release: readProbeRelease(probe.values) } : { at: this.now() }
    if (!probe.ok) return no(`${target.host} was not used: ${refusalText(probe.refused)}.`)
    const os = hostText(probe.values.get('os'), 64) ?? 'unknown'
    const arch = hostText(probe.values.get('arch'), 64) ?? 'unknown'
    // The host's two answers only select a row of the fixed table, each by
    // equality; the file is the row's (by its id), never a path made from an
    // answer.
    // 2.1.3-beta.29 (plan step L4.1): every row of the table is taken; a host
    // with no row is refused with the rows this build carries. With the 32-bit
    // ARM Linux row on HOLD (plan step L5.11), armv6l, armv7l and armv8l are
    // such hosts, each refused with that one sentence.
    const row = hostHelperRow(os, arch)
    if (!row) return { ...no(MACHINE_TEXT.noRow(os, arch, a.helpers.map(rowName))), unsupported: unsupportedSystemOf(os, arch) }
    const helper = a.helpers.find((h) => h.id === row.id && h.path === row.path)
    if (!helper) return no(MACHINE_TEXT.noArchHelper(row.name))
    // 2.1.3-beta.30 (plan C12): a question for a Windows machine, and this is not one: asked again, nothing sent.
    // 2.1.3-beta.32 (plan D38): Connect's look ends here, before anything is sent.
    if (a.look) {
      const named = readHostName(probe.values.get('host-name'))
      const keys = readHostKeys(probe.values)
      return { ok: false, message: '', seen, looked: true, again: { system: 'posix', helper, os, arch, ...(seen.release ? { release: seen.release } : {}), ...(named ? { hostName: named } : {}), ...(keys.length > 0 ? { hostKeys: keys } : {}) } }
    }
    if (a.offered && a.system === 'windows') {
      const named = readHostName(probe.values.get('host-name'))
      return { ok: false, message: '', seen, again: { system: 'posix', helper, os, arch, ...(seen.release ? { release: seen.release } : {}), ...(named ? { hostName: named } : {}) } }
    }
    if (a.offered && a.offered[row.id] !== bundledLaunchHash(helper)) return no(MACHINE_TEXT.changed)
    const home = hostPath(probe.values.get('home'))
    const shell = hostPath(probe.values.get('shell'), 4096)
    if (!home || !shell) return no(`${target.host} gave a home folder or login shell the session helper does not take.`)
    if (a.known && a.known.home !== home) return no(`Its home folder is not the one it had when it was added (${a.known.home}). Remove it and add it again.`)
    const shellIsSh = /\/(bash|zsh|sh|dash|ksh|mksh|ash|yash)$/.test(shell)
    const ilPath = hostText(probe.values.get('il-path'), 32767)
    const execPath = hostText(probe.values.get('path'), 32767) ?? '/usr/local/bin:/usr/bin:/bin'
    const ilClaude = hostPath(probe.values.get('il-claude'), 4096)
    const claudePath = ilClaude ?? hostPath(probe.values.get('claude'), 4096)
    // Fix round 1: Claude Code's version, from the lookup its path came from, as Codex's is.
    let claudeReviewer: ProviderRemoteReview | undefined
    try { claudeReviewer = this.deps.claudeReviewer?.() } catch { claudeReviewer = undefined }
    const claudeVersion = claudePath && claudeReviewer ? claudeReviewer.parseVersion((ilClaude ? probe.values.get('il-claude-version') : probe.values.get('claude-version')) ?? '') : null
    // 2.1.3-beta.21: Codex there, by the same lookup, and
    // its version; the exec's git. The version is read from the lookup the
    // path came from: the `-il` one's when its answer is the path, else the
    // exec's, never one lookup's path with the other's version.
    const ilCodex = hostPath(probe.values.get('il-codex'), 4096)
    const codexPath = ilCodex ?? hostPath(probe.values.get('codex'), 4096)
    let reviewer: ProviderRemoteReview | undefined
    try { reviewer = this.deps.reviewer?.() } catch { reviewer = undefined }
    const codexVersion = reviewer ? reviewer.parseVersion((ilCodex ? probe.values.get('il-codex-version') : probe.values.get('codex-version')) ?? '') : null
    const git = gitVersionOf(probe.values.get('git'))
    const lang = probe.values.get('lang')
    // 3. install, unless the machine has this helper already in place
    const inPlace = a.known && a.known.helper.sha256 === helper.sha256 && a.known.check.ok
    if (!inPlace) {
      nonce = newNonce()
      const bytes = await (this.deps.readFile ?? fs.promises.readFile)(helper.file)
      if (bytes.length !== helper.size) return no(MACHINE_TEXT.readChanged)
      const up = await runScript(this.deps.runner, target, 'install', [nonce, did, install, String(helper.size)], { stdin: bytes, timeoutMs: 180_000 })
      const uf = this.sshFailed(target.host, up)
      if (uf) return fail(`${target.host} could not be reached: ${uf}.`, a.first)
      const res = readScriptResult(up.stdout, nonce)
      if (!res) return fail(`${target.host} did not say whether the upload arrived.`, a.first)
      if (!res.ok) return fail(`Nothing was installed: ${refusalText(res.refused)}.`, a.first)
      const staged = nonce
      const reported = res.values.get('hash') ?? 'none'
      // The host's hash against the installer's manifest: never against host data.
      if (reported !== helper.sha256) {
        await this.discard(target, did, install, staged)
        this.deps.log(`[remote-helper] ${target.host}: the uploaded file's hash was ${reported === 'none' ? 'not read (no hash tool)' : reported.slice(0, 12)}, not the manifest's ${helper.sha256.slice(0, 12)}; removed`)
        return fail(reported === 'none' ? MACHINE_TEXT.noHashTool : MACHINE_TEXT.hashMismatch(reported), a.first)
      }
      nonce = newNonce()
      const put = await runScript(this.deps.runner, target, 'commit', [nonce, did, install, helper.folder, staged])
      const cf = this.sshFailed(target.host, put)
      if (cf) return fail(`${target.host} could not be reached: ${cf}.`, a.first)
      const cr = readScriptResult(put.stdout, nonce)
      if (!cr?.ok) return fail(`The file could not be put in place: ${refusalText(cr?.refused ?? null)}.`, a.first)
    }
    // 4. version and self-test, through the launcher
    const checked = await this.selfCheck(target, did, install, helper, helper.sha256)
    // 5. at a Check, the session folders whose holder is gone (2.1.3-beta.18
    // section 3.2; named, per folder, from 2.1.3-beta.25), and the earlier
    // builds' helper folders that no kept session uses (2.1.3-beta.19; named,
    // per folder, from 2.1.3-beta.24)
    const swept = checked.ok && !a.first ? await this.sweep(target, did, install, helper, helper.sha256) : NO_SWEEP
    // 2.1.3-beta.32 (plan D39, D43): its own name (HOST_NAME_READS).
    const hostName = readHostName(probe.values.get('host-name'))
    // 2.1.3-beta.32 (plan D40): its ssh host keys (HOST_KEY_READS).
    const hostKeys = readHostKeys(probe.values)
    // 2.1.3-beta.32 (plan D34): its tools reading, once its self-test passed.
    const tools = checked.ok ? await this.readTools(target, did, install, helper, helper.sha256, os) : null
    // 2.1.3-beta.42 (lane MACP41, stage 7): what the machine needs, once its self-test passed; a Check that did not pass keeps the earlier reading.
    const setup = checked.ok ? await this.readSetup(target, did, install, os, undefined, wsl) : null
    const record: RemoteMachineRecord = {
      did, host: target.host, port: target.port, user: target.user, label: a.label, addedAt: a.addedAt,
      ...(hostName ? { hostName } : {}),
      ...(hostKeys.length > 0 ? { hostKeys } : {}),
      ...(tools ? { tools } : {}),
      ...(setup ? { setup } : !checked.ok && a.known?.setup ? { setup: a.known.setup } : {}),
      // That a picture has shown there once is kept across a Check.
      ...(a.known?.pictureShown ? { pictureShown: true as const } : {}),
      os, arch, home, shell, shellIsSh, claudePath,
      ...(claudeVersion ? { claudeVersion } : {}),
      ...(seen.release ? { release: seen.release } : {}), seenAt: seen.at,
      path: shellIsSh && ilPath ? ilPath : execPath,
      lang: typeof lang === 'string' && LANG_RE.test(lang) ? lang : null,
      helper: { path: helper.path, version: helper.version, sha256: helper.sha256, folder: helper.folder },
      check: { at: this.now(), ok: checked.ok, ...(checked.ok ? {} : { detail: checked.why }) },
      logind: readLogind(probe.values.get('logind-kill'), probe.values.get('logind-exclude'), probe.values.get('linger')),
      ...(git ? { git } : {}),
      ...(wsl ? { wslOwnServer: true as const } : {}),
    }
    if (codexPath) {
      // The model list is read only from a Codex this app can use, with the helper checked there.
      const usable = reviewer !== undefined && codexVersion !== null && !reviewer.tooOld(codexVersion)
      const models = checked.ok && usable && reviewer ? await this.readCodexModels(target, record, install, codexVersion, reviewer, codexPath) : null
      record.codex = { path: codexPath, version: codexVersion, ...(models ? { models } : {}) }
    }
    // 2.1.3-beta.25 phase 2 (fix round 1): either assistant passes it. A
    // machine with Codex alone runs Codex tabs through the helper; a tab of
    // the assistant its Check did not find is refused by that assistant's
    // own launch, saying to install it there (providers/*/remote-launch.ts).
    // 2.1.3-beta.29 (plan decision D7): a row with no vendor CLI build passes
    // on the helper's self-test alone, and its card says what runs there.
    if (checked.ok && !claudePath && !codexPath && row.vendorCli) record.check = { at: record.check.at, ok: false, detail: NO_CLI_FOUND }
    return { ok: true, record, installed: !inPlace, swept }
  }

  /**
   * 2.1.3-beta.21: the models Codex's own picker lists on
   * the machine (the `cliread` script, with the package's read: its list in a
   * fresh, empty config folder there), read by the package's own reader
   * (ProviderRemoteReview.parseModelList), for `version`. Null, with one log
   * line, when it gives no list: a review there then takes no model by name.
   * Never throws. Lane L6's second fix round (review MINOR F6): run from
   * machine `m`'s own table (scriptHostOf), never sent the other table's
   * text. On a POSIX machine it starts the CLI, not the helper, so it names
   * no launch hash. On a Windows machine (2.1.3-beta.30, plan step L8.2) the
   * read runs through the helper's run mode (readWindowsCliOutput), so it
   * does.
   */
  private async readCodexModels(target: SshTarget, m: RemoteMachineRecord, install: string, version: string, reviewer: ProviderRemoteReview, codexPath: string): Promise<HostCodexModels | null> {
    const nonce = newNonce()
    const no = (why: string): null => {
      this.deps.log(`[remote-helper] ${target.host}: the Codex model list there was not read (${why}); a review there takes no model by name until a Check reads it`)
      return null
    }
    const read = reviewer.modelListRead
    const parseList = reviewer.parseModelList
    if (!read || !parseList) return no('this CLI lists no models to read')
    if (m.flavour === 'windows') {
      const out = await this.readWindowsCliOutput(target, m, install, codexPath, read.words, read.configVariable)
      if ('why' in out) return no(out.why)
      const listed = parseList(out.text)
      if (!listed) return no('Codex did not print a model list this app reads')
      return { version, models: listed.map((x) => ({ id: x.id, label: x.label, ...(x.efforts ? { efforts: [...x.efforts] } : {}) })) }
    }
    let r: ExecResult
    try {
      r = await runScript(this.deps.runner, target, 'cliread', [nonce, m.did, install, reviewer.program, read.words.join(','), read.configVariable], { stdoutMax: 2 * CLI_READ_MAX + 64 * 1024, host: scriptHostOf(m) })
    } catch (err) {
      return no((err as Error).message)
    }
    const failed = this.sshFailed(target.host, r)
    if (failed) return no(failed)
    const res = readScriptResult(r.stdout, nonce)
    if (!res) return no('no answer')
    if (!res.ok) return no(refusalText(res.refused))
    const hex = res.values.get('out') ?? ''
    if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/.test(hex)) return no('its output does not read')
    const text = Buffer.from(hex, 'hex').toString('utf8')
    const marker = `AICC-CLI ${nonce}\n`
    const at = text.indexOf(marker)
    if (at < 0) return no('Codex did not start through the login shell there')
    const models = parseList(text.slice(at + marker.length))
    if (!models) return no('Codex did not print a model list this app reads')
    return { version, models: models.map((m) => ({ id: m.id, label: m.label, ...(m.efforts ? { efforts: [...m.efforts] } : {}) })) }
  }

  /**
   * Lane L8 part 1's fix round (review MINOR 4): the reviewing CLI at
   * `program` on Windows machine `m`, as a Check records it: its version,
   * read from the line its package's version words print
   * (ProviderRemoteReview.versionWords) through the helper
   * (readWindowsCliOutput: the probe there runs no CLI), then its model list
   * (the class's model read) when that version is one the app runs (not
   * tooOld), as the POSIX Check reads it. A package with no version words,
   * or a read that does not answer, leaves the version unknown (with one log
   * line for the read), and a review there is refused until a Check reads
   * it. Never throws.
   */
  private async readWindowsReviewer(target: SshTarget, m: RemoteMachineRecord, install: string, program: string): Promise<NonNullable<RemoteMachineRecord['codex']>> {
    let reviewer: ProviderRemoteReview | undefined
    try { reviewer = this.deps.reviewer?.() } catch { reviewer = undefined }
    const read = reviewer?.modelListRead
    if (!reviewer || !read || !reviewer.versionWords) return { path: program, version: null }
    const out = await this.readWindowsCliOutput(target, m, install, program, reviewer.versionWords, read.configVariable)
    if ('why' in out) this.deps.log(`[remote-helper] ${target.host}: the reviewing CLI's version there was not read (${out.why}); a review there is refused until a Check reads it`)
    const version = 'why' in out ? null : reviewer.parseVersion(out.text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '')
    const models = version !== null && !reviewer.tooOld(version) ? await this.readCodexModels(target, m, install, version, reviewer, program) : null
    return { path: program, version, ...(models ? { models } : {}) }
  }

  /**
   * Lane L8 part 2 (part 1's open point 4): Claude Code's version at
   * `program` on Windows machine `m`, as a Check records it: the line its
   * package's version words print (ProviderRemoteReview.versionWords), read
   * through the helper's run mode in a fresh config folder named by the
   * package's versionConfigVariable (readWindowsCliOutput), as the reviewing
   * CLI's is. Null when the package names no such words or variable, or the
   * read does not answer (with one log line): the card then names no
   * version, and a review by it there stays refused, as before. Never throws.
   */
  private async readWindowsClaudeVersion(target: SshTarget, m: RemoteMachineRecord, install: string, program: string): Promise<string | null> {
    let reviewer: ProviderRemoteReview | undefined
    try { reviewer = this.deps.claudeReviewer?.() } catch { reviewer = undefined }
    if (!reviewer?.versionWords || !reviewer.versionConfigVariable) return null
    const out = await this.readWindowsCliOutput(target, m, install, program, reviewer.versionWords, reviewer.versionConfigVariable)
    if ('why' in out) {
      this.deps.log(`[remote-helper] ${target.host}: Claude Code's version there was not read (${out.why}); its card names none until a Check reads it`)
      return null
    }
    const version = reviewer.parseVersion(out.text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '')
    return version !== null && RECORD_VERSION_RE.test(version) ? version : null
  }

  /**
   * Lane L8 part 2 (part 1's open point 1, item G4): git's version at
   * `program` on Windows machine `m`, as the POSIX probe reads it from
   * `git --version` (gitVersionOf): through the helper's run mode
   * (readWindowsCliOutput, WINDOWS_GIT_VERSION_READ). Null when the read
   * does not answer (with one log line) or names no version: the record
   * then keeps no `git`, and a review of a change there is refused, as
   * before. Never throws.
   */
  private async readWindowsGitVersion(target: SshTarget, m: RemoteMachineRecord, install: string, program: string): Promise<string | null> {
    const out = await this.readWindowsCliOutput(target, m, install, program, WINDOWS_GIT_VERSION_READ.words, WINDOWS_GIT_VERSION_READ.configVariable)
    if ('why' in out) {
      this.deps.log(`[remote-helper] ${target.host}: git's version there was not read (${out.why}); a review of a change there is refused until a Check reads it`)
      return null
    }
    return gitVersionOf(out.text.split(/\r?\n/).find((l) => l.trim() !== ''))
  }

  /**
   * 2.1.3-beta.30 (plan step L8.2): a CLI read on a Windows machine, the
   * Windows table's `cliread`: through the launcher, the helper's run mode
   * starts the CLI the Check found (`program`; a command file through
   * cmd.exe's exact line, review.ts hostRunRequest) with its `words`, in the
   * home folder, the config variable naming a fresh, empty folder the script
   * made. Its output (`text`) is what the program printed before the run
   * mode's result line, taken only when it exited 0; else why not.
   */
  private async readWindowsCliOutput(target: SshTarget, m: RemoteMachineRecord, install: string, program: string, words: readonly string[], variable: string): Promise<{ text: string } | { why: string }> {
    const nonce = newNonce()
    let r: ExecResult
    try {
      const head = `${JSON.stringify({ ...hostRunRequest(m, [program, ...words]), cwd: m.home, env: {} })}\n`
      r = await runScript(this.deps.runner, target, 'cliread', [nonce, m.did, install, m.helper.folder, launchHash(m), variable], { stdin: Buffer.from(head, 'utf8'), stdoutMax: 2 * CLI_READ_MAX + 64 * 1024, host: scriptHostOf(m) })
    } catch (err) {
      return { why: (err as Error).message }
    }
    const failed = this.sshFailed(target.host, r)
    if (failed) return { why: failed }
    const launch = launchFailure(r.stdout, nonce, CHECK_LAUNCH_WORDS)
    if (launch) return { why: launch }
    // Lane L8 part 1's fix round (review MINOR 5): the script's own refusal
    // after the hash line (another read of it under way, `busy`; a folder
    // that is not private) is named, never read as a missing result line.
    const refused = readScriptResult(afterHashLine(r.stdout, nonce), nonce)
    if (refused && !refused.ok) return { why: refused.refused === 'busy' ? 'another read of it there is under way' : refusalText(refused.refused) }
    const run = r.code === 0 ? parseRunResult(afterHashLine(r.stdout, nonce), nonce) : null
    if (!run) return { why: `the session helper's run mode gave no result line (exit ${r.code ?? 'none'})` }
    if (run.outcome.code !== 0) return { why: run.outcome.timeout ? 'it did not answer in time' : `it exited ${run.outcome.code ?? 'by a signal'}` }
    return { text: run.output }
  }

  /** sshFailure; an ssh that never started also logs the error its start got. */
  private sshFailed(host: string, r: ExecResult): string | null {
    if (r.notStarted) this.deps.log(notStartedLogLine(host, r.stderr))
    return sshFailure(r)
  }

  private async discard(target: SshTarget, did: string, install: string, staged: string, host?: ScriptHost): Promise<void> {
    const nonce = newNonce()
    const r = await runScript(this.deps.runner, target, 'discard', [nonce, did, install, staged], host ? { host } : {}).catch((): ExecResult => ({ code: null, stdout: '', stderr: '', timedOut: false }))
    const res = readScriptResult(r.stdout, nonce)
    if (!res?.ok) this.deps.log(`[remote-helper] ${target.host}: the upload that did not match could not be removed (${refusalText(res?.refused ?? null)})`)
  }

  /** The session folders a tab's end could not remove (its link was down, the
   *  app quit first): each one whose holder is gone goes, after list mode
   *  removes the records of holders that are gone, and one whose holder has a
   *  record stays (scripts.ts SWEEP_GONE_FOLDERS). From 2.1.3-beta.19 the
   *  earlier builds' helper folders go first; from 2.1.3-beta.24
   *  each one that no kept session's files name, and the
   *  others stay (scripts.ts SWEEP_EARLIER_HELPERS); this build's folder
   *  never. It runs inside a Check (the user's, or from 2.1.3-beta.32, lane
   *  L15, a helper update a tab's start runs: updateHelper), and on its own
   *  only once a session there ends while the record says an earlier copy
   *  was kept for one (sweepEarlier), with no user step and nothing asked of
   *  the user (outside an asking window ssh signs in by key alone,
   *  askpass.ts); never at a listing or a start that is not an update. One log line for
   *  each folder removed or kept, of either kind (the session folders' from
   *  2.1.3-beta.25, at most SWEEP_SESSIONS_MAX a Check);
   *  it answers both, for the Check's answer to name. An answer cut short
   *  says in the log how far it came (sweepCutText). A failure changes
   *  nothing else of the Check's answer. */
  private async sweep(target: SshTarget, did: string, install: string, helper: Pick<BundledHostHelper, 'folder'>, launch: string, host?: ScriptHost): Promise<Swept> {
    // 2.1.3-beta.30 (plan step L5.5): a Windows machine's sweep starts no
    // program, so `list` runs first, through the launcher, to drop the
    // records of holders that are gone; its answer is not read here.
    if (host?.flavour === 'windows') {
      const ln = newNonce()
      await runScript(this.deps.runner, target, 'list', [ln, did, install, helper.folder, launch], { host }).catch(() => null)
    }
    const nonce = newNonce()
    const values = host?.flavour === 'windows' ? [nonce, did, install, helper.folder] : [nonce, did, install, helper.folder, launch]
    const r = await runScript(this.deps.runner, target, 'sweep', values, host ? { host } : {}).catch((): ExecResult => ({ code: null, stdout: '', stderr: '', timedOut: false }))
    const failed = sshFailure(r)
    const res = failed ? null : readScriptResult(r.stdout, nonce)
    // What it removed is named even from an answer cut short after it (a link
    // that dropped before the end line): those folders are gone all the same.
    // A last line that no line end follows is not read: it may be cut inside
    // a word, and a cut size would be named wrong.
    const read = readScriptLines(r.stdout, nonce, { endedOnly: true })
    const lines = read.values
    const copies = readSwept(lines, 'helpers', HELPER_FOLDER_RE, EARLIER_COPIES_MAX)
    for (const c of copies.removed) this.deps.log(`[remote-helper] ${target.host}: removed the earlier session helper folder helper/${c.name} (${bytesText(c.bytes)}); no session kept there uses it`)
    for (const k of copies.kept) this.deps.log(`[remote-helper] ${target.host}: kept the earlier session helper folder helper/${k}; a session kept there may still use it`)
    if (copies.unread > 0) this.deps.log(`[remote-helper] ${target.host}: its answer named ${copies.unread} earlier helper folder(s) in a form this app does not read`)
    if (copies.more > 0) this.deps.log(`[remote-helper] ${target.host}: its answer listed ${copies.more} more earlier helper folder(s) than this app names from one Check`)
    const ended = readSwept(lines, 'sessions', SID_RE, SWEEP_SESSIONS_MAX)
    for (const c of ended.removed) this.deps.log(`[remote-helper] ${target.host}: removed the session folder sessions/${c.name} (${bytesText(c.bytes)}); its session has ended`)
    for (const k of ended.kept) this.deps.log(`[remote-helper] ${target.host}: kept the session folder sessions/${k}; its session is still running there`)
    if (ended.unread > 0) this.deps.log(`[remote-helper] ${target.host}: its answer named ${ended.unread} session folder(s) in a form this app does not read`)
    if (ended.more > 0) this.deps.log(`[remote-helper] ${target.host}: its answer listed ${ended.more} more session folder(s) than this app names from one Check`)
    if (!res?.ok) {
      const cut = sweepCutText(read.end, lines, readHashLine(r.stdout, nonce)?.state === 'ok', failed ?? (res ? refusalText(res.refused) : 'no answer'))
      if (cut) this.deps.log(`[remote-helper] ${target.host}: ${cut}`)
    }
    return { copies: { removed: copies.removed, kept: copies.kept }, ended: { removed: ended.removed, kept: ended.kept }, ...(res?.ok ? { answered: true as const } : {}) }
  }

  /**
   * 2.1.3-beta.42 (lane MACP41, stage 7): what the machine needs (src/shared/
   * machine-setup.ts), by the `setup` script, as the last exec of a Check
   * whose self-test passed. It only asks (scripts.ts SETUP_READS, scripts-
   * windows.ts setup) and changes nothing there. Its time is bounded by
   * REMOTE_SETUP_TIMEOUT_MS. Null for a system with no readings. A read that
   * did not run, ran out of time, was refused or printed no answer reads as
   * not read: the Check passes either way. One log line, of the three states
   * and the first eight characters of the machine's id, and nothing the
   * machine printed (no host, user, path or id of its own). Never throws.
   * `wsl` is the probe's word that the machine is a WSL distribution reached
   * by its own ssh server: its Linux sleep is not read (the PC that sleeps is
   * the Windows host).
   */
  private async readSetup(target: SshTarget, did: string, install: string, os: string, host?: ScriptHost, wsl = false): Promise<MachineSetup | null> {
    if (setupReadingsOf(os).length === 0) return null
    const nonce = newNonce()
    let values: ReadonlyMap<string, string> | undefined
    try {
      const r = await runScript(this.deps.runner, target, 'setup', [nonce, did, install], { timeoutMs: REMOTE_SETUP_TIMEOUT_MS, ...(host ? { host } : {}) })
      const res = sshFailure(r) ? null : readScriptResult(r.stdout, nonce)
      if (res?.ok) values = res.values
    } catch { /* an ssh that did not start: not read */ }
    const setup = setupFromAnswer(os, values, { wsl })
    this.deps.log(`[remote-helper] setup ${did.slice(0, 8)}: ${setupLogText(setup, os)}`)
    return setup
  }

  /**
   * 2.1.3-beta.32 (plan D34): the helper's `tools` mode there,
   * through the launcher, as one more step of a Check whose self-test passed.
   * A helper before 0.2.0 has no such mode, and is not asked. Its line is read
   * strictly for the machine's system (machine-tools.ts readToolsLine). Null,
   * with one log line, where it is not read (an ssh or launch failure, a mode
   * that failed or ran out of time, a line that does not read): the Check
   * still passes, with no reading.
   */
  private async readTools(target: SshTarget, did: string, install: string, helper: BundledHostHelper, launch: string, os: string, host?: ScriptHost): Promise<MachineToolsReading | null> {
    const system = toolsSystemOf(os)
    if (!system || !helperHasTools(helper.version)) return null
    const nonce = newNonce()
    let r: ExecResult
    try {
      r = await runScript(this.deps.runner, target, 'tools', [nonce, did, install, helper.folder, launch], { timeoutMs: REMOTE_TOOLS_TIMEOUT_MS, ...(host ? { host } : {}) })
    } catch {
      return null
    }
    const why = this.sshFailed(target.host, r) ?? launchFailure(r.stdout, nonce, CHECK_LAUNCH_WORDS)
    const line = why ? undefined : afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.trim().startsWith('{'))
    const reading = line ? readToolsLine(line, system, this.now()) : null
    if (!reading) this.deps.log(`[remote-helper] ${target.host}: its tools were not read (${why ?? (line ? 'its line did not read' : `no line; exit ${r.code ?? 'none'}`)})`)
    return reading
  }

  /**
   * 2.1.3-beta.34 (lane MB): the helper's `memory` mode there, through the
   * launcher, for the Memory page: Claude Code's memory and rules on the
   * machine as counts and sizes (memory-remote.ts readMemoryLine). Asked only
   * of a machine whose last Check passed (`not-connected` otherwise, with no
   * ssh); `not-read`, with one log line, where the ssh, the launch or the
   * line fails (a helper from before this mode answers a usage error). It
   * only reads. Never throws.
   */
  async readMemory(did: unknown): Promise<RemoteMemoryAnswer> {
    const m = typeof did === 'string' && DID_RE.test(did) ? this.get(did) : undefined
    if (!m || !m.check.ok) return { ok: false, why: 'not-connected' }
    const target: SshTarget = { host: m.host, port: m.port, user: m.user }
    const nonce = newNonce()
    let r: ExecResult
    try {
      r = await runScript(this.deps.runner, target, 'memory', [nonce, m.did, this.installId(), m.helper.folder, launchHash(m)], { timeoutMs: REMOTE_MEMORY_TIMEOUT_MS, host: scriptHostOf(m) })
    } catch {
      return { ok: false, why: 'not-read' }
    }
    const why = this.sshFailed(target.host, r) ?? launchFailure(r.stdout, nonce, CHECK_LAUNCH_WORDS)
    const line = why ? undefined : afterHashLine(r.stdout, nonce).split(/\r?\n/).find((l) => l.trim().startsWith('{'))
    const read = line ? readMemoryLine(line.trim(), this.now()) : null
    if (!read) {
      this.deps.log(`[remote-helper] ${target.host}: its memory was not read (${why ?? (line ? 'its line did not read' : `no line; exit ${r.code ?? 'none'}`)})`)
      return { ok: false, why: 'not-read' }
    }
    return { ok: true, read }
  }

  /** `version` then `selftest`, both through the launcher's checks
   *  (launchFailure), each given the machine's launch hash (`launch`).
   *  2.1.3-beta.30: on a Windows machine (`host`), the self-test's job
   *  reading (selfTestJob), and a launch Windows refused (a trap after a hash
   *  that passed, with no version) said as a policy there may block it. */
  private async selfCheck(target: SshTarget, did: string, install: string, helper: BundledHostHelper, launch: string, host?: ScriptHost): Promise<{ ok: true; job?: WindowsJobReading } | { ok: false; why: string }> {
    let nonce = newNonce()
    const opts = host ? { host } : {}
    const v = await runScript(this.deps.runner, target, 'version', [nonce, did, install, helper.folder, launch], opts)
    const vf = this.sshFailed(target.host, v)
    if (vf) return { ok: false, why: `it could not be reached (${vf})` }
    const vl = launchFailure(v.stdout, nonce, CHECK_LAUNCH_WORDS)
    if (vl) return { ok: false, why: vl }
    const version = parseVersionLine(afterHashLine(v.stdout, nonce).split(/\r?\n/)[0] ?? '')
    const trap = host?.flavour === 'windows' && version === null ? v.stderr.split(/\r?\n/).find((l) => l.startsWith('AICC-TRAP ')) : undefined
    if (trap) return { ok: false, why: WINDOWS_TEXT.blocked(trap.slice('AICC-TRAP '.length, 200).replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()) }
    if (version !== helper.version) return { ok: false, why: `the helper there reports version ${version ?? 'nothing'}, not ${helper.version}` }
    nonce = newNonce()
    const s = await runScript(this.deps.runner, target, 'selftest', [nonce, did, install, helper.folder, launch], opts)
    const sf = this.sshFailed(target.host, s)
    if (sf) return { ok: false, why: `it could not be reached (${sf})` }
    const sl = launchFailure(s.stdout, nonce, CHECK_LAUNCH_WORDS)
    if (sl) return { ok: false, why: sl }
    const report = parseSelfTestResult(afterHashLine(s.stdout, nonce), nonce)
    if (!report) return { ok: false, why: 'its self-test gave no result' }
    if (!report.ok) {
      const bad = report.checks.filter((c) => !c.ok).map((c) => c.name).join(', ')
      return { ok: false, why: `its self-test failed (${bad || 'no check named'})` }
    }
    const job = host?.flavour === 'windows' ? selfTestJob(afterHashLine(s.stdout, nonce), nonce) : undefined
    return { ok: true, ...(job ? { job } : {}) }
  }
}
