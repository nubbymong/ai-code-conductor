import { app, dialog, ipcMain, nativeTheme } from 'electron'
import type { BrowserWindow } from 'electron'
import { execFile } from 'child_process'
import { readFileSync } from 'fs'
import * as os from 'os'
import { IPC } from '../../shared/ipc-channels'
import { MACHINES_NO_ANSWER } from '../../shared/machines'
import {
  REMOTE_DID_RE,
  REMOTE_MACHINE_NAME_MAX,
  REMOTE_TOKEN_RE,
  type RemoteActionResult,
  type RemoteConnectAnswer,
  type RemoteConsent,
  type RemoteMachinesState,
  type RemoteSessionsState,
} from '../../shared/remote-machines'
import { readConfig } from '../config-manager'
import { logInfo, logWarn } from '../debug-logger'
import { sshProgram } from '../ssh-program'
import { instanceRecordPath } from '../session-helper/install'
import { getConductorMcpPort, recordHeldToolSession, serveToolStream } from '../conductor-mcp-server'
import { conductorToolsMasterOn, skillsSwitchedOff } from '../conductor-tools-switch'
import { beginHelperHooks, endHelperHooks, helperHookEvent } from '../session-signals/hooks'
import { dispatchHelperStatus, endHelperAccount, moveHelperAccount, noteHelperLimits, noteHelperNoReading, noteHelperSignInMethod, noteHelperRelinked, noteHelperRunFacts, noteHelperStart, setHelperAccount } from '../session-signals/helper-status'
import { forgetMachineReach, noteMachineChecked, setRemoteHelperDeps, setRemoteMachinesUnavailable, remoteTabsOn, listRemoteSessions, endRemoteSession, endRemoteTab, restartRemoteProgram, type RemoteSignalDeps } from '../remote-helper'
import { accountsLeftText, adoptRemoteAccounts, readRemoteAccounts, remoteAccountsState, signOutForRemove, signOutRemoteAccount } from '../remote-helper'
import { REMOVE_SIGN_OUT_EXEC_MS, SIGN_OUT_EXEC_MS, forgetHostAccounts, setHostAccountsListener } from '../remote-helper/host-accounts'
import { listProfiles } from '../account-profiles'
import { listProviderPackages } from '../providers/core'
import { providerOnNow } from '../provider-accounts'
import { logNamesChanged, type LogMachine } from '../log-facts'
import { sentinelMachinesChanged, setSentinelMachines } from '../sentinel'
import { getAuthMethod } from '../account-web/session-store'
import { isValidProfileId } from '../../shared/profile-id'
import { forgetAccountSettingsPlace } from '../managed-launch-state'
import type { HostAccountsState, HostAdoptResult, HostSignOutResult } from '../../shared/host-accounts'
import type { RemoteMemoryAnswer } from '../../shared/memory-map'
import { REMOTE_MEMORY_TIMEOUT_MS } from '../memory-remote'
import { remoteHelperWatchdog } from '../watchdog/remote-helper-tab'
import { submitFirstCommand } from '../session-input'
import { appMachineConversations } from '../logging/machine-conversations'
import { readDetachedRemotesRegistry } from '../session-state'
import { forgetMachineSessions } from '../session-accounts'
import { appSetupTokens } from '../setup-token'
import { CONTAINER_SWEEP_WAIT_MS, sweepContainers, sweepContainersWithin } from '../remote-helper/container'
import { MACHINE_TEXT, RemoteMachines, fileStore, machineTextCode, readBuildHelpers } from '../remote-helper/machines'
import { reasonDataText, type MachineReasonCode } from '../../shared/machine-reason-words'
import { CHANGED_HOST_HELPER, HOST_HELPER_ROWS, NO_HOST_HELPER, bundledHostHelperPaths, hostHelperRow, hostHelperRowById, manifestSha256ForHost, type HostPair } from '../remote-helper/manifest'
import { EXEC_TIMEOUT_MS, nodeSshRunner, sshEnv } from '../remote-helper/ssh-exec'
import { pingOnce } from '../host-ping'
import { addressToward } from '../remote-helper/reach-address'
import { AskpassBroker, machineThenConfigsPassword, sshConfigReader, windowsShortPath } from '../remote-helper/askpass'
import { askpassCopyFolder, askpassCopyMaker } from '../remote-helper/askpass-copy'
import { secureScriptFoldersRule } from '../owner-only-folders'
import { SignInDialogs } from '../remote-helper/sign-in-dialog'
import * as path from 'path'
import { deleteMachineCredential, machineCredentialStoreAvailable, readCredential, readMachineCredential, saveMachineCredential } from '../credential-store'
import { keyStoreKind } from '../key-store'
import { bundledHelperPath } from '../session-helper/install'
import { readHostReviewMaterial, runOnHost } from '../remote-helper/review'
import { hostRunEnv } from '../remote-helper/session'
import { codexRemoteReview, registeredClaudeRemoteReview, setRemoteReviewDeps } from '../codex-review-mcp-tool'
import { registerUpgradeMoveHandlers } from './upgrade-move-handlers'
import { CONTAINER_SAVE_REFUSED, readContainerSave } from '../../shared/container-save'
import { MACHINES_NOT_APP, answer } from './machines-handlers'
import { appWindowSender } from './trusted-sender'
import { keptFileIo } from '../kept-file-io'
import { beforeLocalNetwork } from '../mac-permission'
import { findSavedConfig } from '../spawn-credential-binding'

/**
 * The Machines page's doors for remote machines (2.1.3-beta.17, plan section
 * A2; ADR-030 S24 and S25): the list and Add's candidates (state), the
 * question asked before anything is sent (prepare), Add on the answer's token,
 * Check and Remove. Each door answers only the app's own window and checks
 * what it is given; a door that throws or stays silent answers in a plain
 * sentence, as the This computer doors do (machines-handlers.ts `answer`).
 *
 * registerRemoteMachinesHandlers also plugs remote step 1 into the PTY
 * manager (setRemoteHelperDeps): the machine records, the ssh runner and the
 * installer's helpers (one per machine architecture from 2.1.3-beta.19; from
 * 2.1.3-beta.29, one per row of the host table, each machine compared with
 * its own row), and (2.1.3-beta.18, plan section 3.2) where a
 * tab's status line, hook events and tool streams go: the status strip's
 * ingest, the session signals module, and the tool host, which serves a
 * tab's tool streams as its session with no credential. On Windows, macOS
 * and Linux alike from 2.1.3-beta.30 (until then on Windows
 * only). A run with no folder for the machine records (a dev or end-to-end
 * data root that is not a full path: session-helper/install.ts
 * instanceRecordPath) plugs in none of it: there the state says so, every
 * action is refused, and no SSH tab of that run starts.
 */

/** A tab through the helper: its status line, hook events and tool streams. */
const remoteSignals: RemoteSignalDeps = {
  toolsServed: () => conductorToolsMasterOn() && getConductorMcpPort() > 0,
  skillsOff: () => skillsSwitchedOff(),
  status: (appPtyId, line) => dispatchHelperStatus(appPtyId, line),
  runFacts: (appPtyId, facts) => noteHelperRunFacts(appPtyId, facts),
  began: (appPtyId) => beginHelperHooks(appPtyId),
  letGo: (appPtyId) => endHelperHooks(appPtyId),
  event: (appPtyId, e) => helperHookEvent(appPtyId, e, { remote: true }),
  serve: (appPtyId, provider, link, opts) => {
    // The record a credential would make, with none made or handed out: the
    // stream comes through the tab's holder, and serveToolStream checks no credential.
    recordHeldToolSession(appPtyId, provider)
    return opts?.toolsChanged === true ? serveToolStream(appPtyId, link, { toolsChanged: true }) : serveToolStream(appPtyId, link)
  },
  // 2.1.3-beta.19 section 3: the account each start read
  // on the host: the tab's label, and its weekly bars and extra usage from
  // this computer's own reading of that account, through the provider
  // package's usage source (none: nothing is looked up).
  account: (appPtyId, read, usage, binding) => setHelperAccount(appPtyId, read, usage, binding),
  // PARI42 PR 8: the machine's saved copy of the limits, for the tab's strip and its account's filing.
  limits: (appPtyId, report, receivedAt) => noteHelperLimits(appPtyId, report, receivedAt),
  signInMethod: (appPtyId, method) => noteHelperSignInMethod(appPtyId, method),
  // 2.1.3-beta.42 (PARI42 PR 5, D8): the account a /login inside the session signed the tab in as, once its machine was read
  // (remote-helper/sign-in-notice.ts): the tab and its kept launch take it.
  moved: (appPtyId, read, usage, machineId) => moveHelperAccount(appPtyId, read, usage, machineId),
  // Launch or attach, on which machine: a launch keeps the account it read
  // as the tab's; an attach files under the account kept for its launch.
  started: (appPtyId, kind, machineId) => noteHelperStart(appPtyId, kind, machineId),
  // A link that came back: the windows its holder sends again are held back
  // as an attach's are, until a status with other windows comes.
  relinked: (appPtyId) => noteHelperRelinked(appPtyId),
  noReading: (appPtyId) => noteHelperNoReading(appPtyId),
  // The tab's run is over: its hook state goes, as a held session's does
  // (session-helper/app-wiring.ts), so a Restart's feed starts empty; and its
  // account and usage source (the account its launch was on stays kept while
  // its holder runs on, for a Restart's attach).
  ended: (appPtyId, runsOn) => { endHelperHooks(appPtyId); endHelperAccount(appPtyId, runsOn === true) },
}

/** How long main waits on each door: an Add uploads a file of a few MB and
 *  runs five more execs; a Check may upload too. */
export const REMOTE_STATE_TIMEOUT_MS = 10_000
export const REMOTE_ACTION_TIMEOUT_MS = 300_000
/**
 * 2.1.3-beta.39 (containers under machines): the leftover sweep of one machine's containers (container.ts
 * sweepContainers); never throws, never fails the Check or the Remove it rides on. Each container is read through the
 * machine's own engine, which can take minutes where an engine does not answer, so neither door waits for it inside its
 * answer window: a Check does not wait at all (it answers, and the sweep goes on after it), and a Remove waits no
 * longer than `within` (CONTAINER_SWEEP_WAIT_MS), after which the sweep is let go of (it keeps running and logs for itself).
 */
async function sweepContainersOf(m: RemoteMachines, did: string, within?: number): Promise<void> {
  const record = m.get(did)
  if (!record?.containers?.length) return
  try {
    const s = within === undefined ? await sweepContainers(m.containerDeps(), record) : await sweepContainersWithin(m.containerDeps(), record, within)
    if (s === 'late') { logWarn(`[remote-helper] the containers of ${record.host} were still being read after ${within! / 1000} s; they are let go of, and swept at a later Check`); return }
    if (s.removed > 0 || s.unread > 0) logInfo(`[remote-helper] containers of ${record.host}: ${s.checked} read, ${s.removed} swept, ${s.kept} in use, ${s.unread} not read`)
  } catch (err) {
    logWarn(`[remote-helper] the containers of ${record.host} were not swept (${(err as Error).message})`)
  }
}

/** 2.1.3-beta.20 fix round (NIT-10): Remove waits for its list exec, one
 *  sign-out exec (REMOVE_SIGN_OUT_EXEC_MS) and its removal. Since 2.1.3-beta.25
 *  (phase 4) its sign-outs are one such exec per provider (signOutForRemove),
 *  so a Remove that is slow at more than one provider's can outlive this wait:
 *  the answer says "no answer" while Remove still runs, and the machine list
 *  forgets the machine as that Remove ends (its `forgotten` hook, wired below,
 *  which takes what the app keeps of the machine with it; lane L12a). Since
 *  2.1.3-beta.39 it also waits for the sweep of the machine's containers, for
 *  CONTAINER_SWEEP_WAIT_MS at most. */
export const REMOTE_REMOVE_TIMEOUT_MS = EXEC_TIMEOUT_MS + REMOVE_SIGN_OUT_EXEC_MS + EXEC_TIMEOUT_MS + 60_000 + CONTAINER_SWEEP_WAIT_MS
/** A sign-out waits for its list of kept sessions, its read before, its one
 *  or two sign-outs (the machine's own sign-in and a folder left there) and
 *  its read after. */
export const REMOTE_SIGN_OUT_TIMEOUT_MS = 3 * EXEC_TIMEOUT_MS + 2 * SIGN_OUT_EXEC_MS + 60_000
/** The doors' answer in a run with no folder for the machine records (until
 *  2.1.3-beta.30: off Windows), where none of it is plugged in. */
export const REMOTE_NOT_AVAILABLE = 'Remote sessions through the session helper are not available in this run of the app: it has no folder to keep the list of other machines in.'
/** 2.1.3-beta.38 fix round (the remote cutover): why an SSH tab of such a run
 *  starts nothing, as its toast's title says it after the launch's words. */
export const REMOTE_UNAVAILABLE_TAB_WHY = 'this run of the app has no folder to keep the list of other machines in'
/** The state's answer when the list did not load (its records file
 *  does not read, or no answer in time): the section stays, lists nothing and
 *  offers no Add, and says so. */
export const REMOTE_STATE_UNREAD = 'The list of other machines did not load. Nothing on it was changed; the app\'s log says why.'
const NOT_LISTED = 'That machine is not on this computer\'s list.'
/** 2.1.3-beta.32 lane L5's fix round (plan D57): each door's refusal of a
 *  request it does not take, as a sentence of its own, so each has its code. */
const NOT_A_CONFIG = 'That is not a saved config this computer has.'
const NOT_ASKED = 'Nothing was sent: the question was not answered.'
const NOT_A_SESSION = 'That is not a session the helper keeps.'
const NOT_A_TAB = 'That is not a tab of this app.'
const NOT_ACCOUNTS = 'Those are not accounts of this computer.'
const NOT_AN_ACCOUNT = 'That is not an account of this computer.'
const NOT_ASKED_SIGN_OUT = 'That sign-out was not asked for as the app asks it.'

/** 2.1.3-beta.32 (plan D57): the short code beside each sentence this file
 *  sends, and the two of the build's helper files (manifest.ts) the list and
 *  an Add say, whose line the page draws (machine-reason-words.ts). */
export const REMOTE_SENTENCE_CODES: Readonly<Record<string, MachineReasonCode>> = Object.freeze({
  [REMOTE_NOT_AVAILABLE]: 'remote-not-available',
  [REMOTE_STATE_UNREAD]: 'remote-state-unread',
  [NOT_LISTED]: 'machine-not-listed',
  [MACHINES_NOT_APP]: 'refused',
  [MACHINES_NO_ANSWER]: 'no-answer',
  [NO_HOST_HELPER]: 'no-host-helper',
  [CHANGED_HOST_HELPER]: 'changed-host-helper',
  [NOT_A_CONFIG]: 'config-not-found',
  [NOT_ASKED]: 'refused',
  [NOT_A_SESSION]: 'refused',
  [NOT_A_TAB]: 'refused',
  [NOT_ACCOUNTS]: 'refused',
  [NOT_AN_ACCOUNT]: 'refused',
  [NOT_ASKED_SIGN_OUT]: 'refused',
  // 2.1.3-beta.39 (containers under machines): a request to save a container's entry outside its schema.
  [CONTAINER_SAVE_REFUSED]: 'refused',
})

/** The code beside one of main's sentences, and the part of it that is data
 *  (plan D57): this file's and the build's own (REMOTE_SENTENCE_CODES), then
 *  the machine list's (machineTextCode). Null for any other text. */
export function remoteTextCode(message: string): { code: MachineReasonCode; data?: string } | null {
  if (Object.prototype.hasOwnProperty.call(REMOTE_SENTENCE_CODES, message)) return { code: REMOTE_SENTENCE_CODES[message] }
  return machineTextCode(message)
}

/** The code and data fields beside a message (plan D57, A16): its code where
 *  it has one, with the data after its line; else the whole message as data.
 *  Data crosses bounded and on one line either way (reasonDataText:
 *  MACHINE_REASON_DATA_MAX), as the page draws it; `message` stays as main
 *  wrote it, for the log and for older readers. */
function codedFields(message: string, code?: MachineReasonCode, data?: string): { messageCode?: MachineReasonCode; messageData?: string } {
  if (code) return { messageCode: code, ...(data !== undefined ? { messageData: reasonDataText(data) } : {}) }
  const t = remoteTextCode(message)
  if (t) return { messageCode: t.code, ...(t.data !== undefined ? { messageData: reasonDataText(t.data) } : {}) }
  return { messageData: reasonDataText(message) }
}

/** An action's answer with its code beside its sentence (plan D57), or its sentence as bounded data. */
export function codedRemote(r: RemoteActionResult): RemoteActionResult {
  if (!r.message) return r
  return { ...r, ...codedFields(r.message, r.messageCode, r.messageData) }
}
/** The install question's refusal likewise. */
export function codedConsent(r: RemoteConsent): RemoteConsent {
  if (r.ok || !r.message) return r
  return { ...r, ...codedFields(r.message, r.messageCode, r.messageData) }
}
/** Connect's refusal likewise. */
export function codedConnect(r: RemoteConnectAnswer): RemoteConnectAnswer {
  if (r.ok || !r.message) return r
  return { ...r, ...codedFields(r.message, r.messageCode, r.messageData) }
}
/** The code beside the list's state above the machines (`bundled.why`). */
function bundledCodeOf(why: string): MachineReasonCode | undefined {
  return remoteTextCode(why)?.code
}
/** A helper session id, as End takes it. */
const HELPER_SID_RE = /^rm[0-9a-f]{30}$/
/** An app session id, as a tab's End takes it. */
const APP_SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
/** How long after start-up the first list of kept sessions waits (2.1.3-beta.19
 *  section 1.2): past the start's own work, never on its way. */
export const STARTUP_SESSIONS_DELAY_MS = 5_000

/** A machine's password is also kept from an answer to ssh's own question, which asks nothing about how it is kept. Where this
 *  computer has no key store, it is kept only once the person has said so. */
export function keepMachinePassword(did: string, password: string): boolean {
  if (keyStoreKind() === 'none' && savedSettings()?.noKeyStoreAccepted !== true) return false
  return saveMachineCredential(did, password)
}

/** The saved settings; null when they do not read. */
function savedSettings(): Record<string, unknown> | null {
  try {
    return readConfig<Record<string, unknown>>('settings')
  } catch {
    return null
  }
}

let listMachines: (() => readonly LogMachine[]) | null = null
let recordedDids: (() => string[] | null) | null = null
/** Every machine the records name; null where they could not be read. */
export const recordedMachineDids = (): string[] | null => recordedDids?.() ?? null
/** The added machines, for the names the app log says (#849). */
export function logMachines(): readonly LogMachine[] {
  return listMachines?.() ?? []
}

export function registerRemoteMachinesHandlers(getWindow: () => BrowserWindow | null, platform: NodeJS.Platform = process.platform): void {
  const trusted = appWindowSender(getWindow)
  const where = { isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }
  const recordsFile = instanceRecordPath('remote-machines.json', { isPackaged: app.isPackaged, userData: () => app.getPath('userData') })
  let machines: RemoteMachines | null = null
  // 2.1.3-beta.26: a key passphrase or a password the
  // session helper's ssh asks the user for, shown in the app window and
  // answered from it only (IPC.REMOTE_SIGN_IN_ANSWER below).
  const signInDialogs = new SignInDialogs({
    send: (ask) => {
      const win = getWindow()
      if (!win || win.isDestroyed()) return false
      win.webContents.send(IPC.REMOTE_SIGN_IN_ASK, ask)
      return true
    },
  })
  if (!recordsFile) {
    logWarn('[machines] remote machines are not available in this run: its dev or end-to-end data root is not a full path')
    // 2.1.3-beta.38 fix round (the remote cutover, ADR-046): so an SSH tab of
    // this run starts nothing and says so, never the old path (remote-helper
    // index.ts machinesUnavailable).
    setRemoteMachinesUnavailable(REMOTE_UNAVAILABLE_TAB_WHY)
  }
  // 2.1.3-beta.30 (plan step L2.2): on every system; until
  // then on Windows only.
  if (recordsFile) {
    // 2.1.3-beta.26: a machine whose saved config keeps a
    // password signs in with it through the app's askpass: this computer's
    // own session helper program, asked by ssh, answered by this run's
    // askpass server (remote-helper/askpass.ts: a named pipe on Windows, a
    // socket in a private folder on macOS and Linux). The password is read
    // from the credential store at each ssh and never put on a command line,
    // in a variable or in a file. A passphrase or a password no config keeps
    // is asked in the app window (signInDialogs), on every system.
    // One `ssh -G` per machine gives its names and whether it is reached through a jump host (no askpass then).
    const sshG = sshConfigReader((file, args, o, cb) => { execFile(file, args, o, (err, stdout) => cb(err, String(stdout ?? ''))) }, () => sshProgram(), () => sshEnv(process.env))
    const signIn = new AskpassBroker({
      platform,
      program: () => bundledHelperPath(where),
      // 2.1.3-beta.30 (lane L8 part 2, item E): none saved is not unreadable.
      // 2.1.3-beta.32 (plan D41, D56): the machine's own password first
      // (one added by Connect with Password), then its configs'.
      password: (t) => machineThenConfigsPassword(machines?.machinePasswordFor(t) ?? null, readConfig('configs'), t, readCredential),
      names: sshG.names,
      jump: sshG.jump,
      // Probe P2, Windows only: an app folder whose name has a letter outside
      // ASCII is given to ssh by its short (8.3) name, which cmd.exe looks up.
      ...(platform === 'win32'
        ? {
            shortPath: windowsShortPath((shell, args, o, cb) => { execFile(shell, args, o, (err, stdout) => cb(err, String(stdout ?? ''))) }, () => {
              const root = process.env.SystemRoot
              return root && /^[A-Za-z]:\\/.test(root) ? path.win32.join(root, 'System32', 'cmd.exe') : null
            }),
            // 2.1.3-beta.39 (lane LEG39, PR 5): where Windows keeps no plain short name for that folder, an owner-only copy of the program
            // in this account's folder under ProgramData (askpass-copy.ts), made owner-only by the app's own rule for folders of programs, which
            // reads its rights back and also what is directly inside it (an entry another account made there first is taken over, or refuses the folder).
            copyProgram: askpassCopyMaker({
              folder: () => askpassCopyFolder({ env: process.env, user: os.userInfo().username, home: os.homedir() }),
              secure: async (dir) => {
                try {
                  const r = await secureScriptFoldersRule([dir])
                  return r.length === 1 && r[0].ok
                } catch {
                  return false
                }
              },
              log: logInfo,
            }),
          }
        : {}),
      ask: (q) => signInDialogs.ask(q),
      log: logInfo,
    })
    void signIn.warm().catch(() => { /* problem() says why */ })
    // 2.1.3-beta.32 (step L5.5): every ssh to a machine added
    // with a key file of its own is given it (-i and IdentitiesOnly), read
    // from its record by user, address and port at each ssh: only the path,
    // never the file.
    const runner = nodeSshRunner(() => sshProgram(), undefined, signIn, (t) => machines?.keyFileFor(t) ?? null)
    // The local ssh's version for the route's first tab (2.1.3-beta.38, the
    // remote cutover: every start, with no switch to wait for). Asked after
    // this returns, and never able to fail the doors' registration.
    void Promise.resolve().then(() => runner.version()).then((v) => signIn.noteVersion(v), () => { /* read again at the first exec */ })
    // #849: a change of the list is a change of the names the app log says.
    const records = fileStore(recordsFile, keptFileIo('remote-machines'))
    recordedDids = () => machines?.recordedDids() ?? null
    listMachines = () => machines?.list().map((m) => ({ did: m.did, name: m.label, user: m.user, host: m.host, port: m.port })) ?? []
    machines = new RemoteMachines({
      runner, store: { ...records, write: (f) => { const done = records.write(f); logNamesChanged(); sentinelMachinesChanged(); return done } },
      bundled: () => readBuildHelpers(where), inUse: remoteTabsOn, log: logInfo,
      // 2.1.3-beta.20 section 3.1.8: Remove signs out each account signed in there first, or names where to end each.
      signOutAccounts: signOutForRemove, accountsLeft: accountsLeftText,
      // LEFT44 (c): where each assistant that takes the app's skills from a folder of its own there lists them, and whether
      // it is on in the app.
      skillHomes: () => listProviderPackages().flatMap((p) => {
        const home = p.session.remoteLaunch?.skillsHome
        return home ? [{ home, on: providerOnNow(p.id) }] : []
      }),
      // A machine off the list goes with what the app keeps of it: its
      // accounts' last read, the lines its starts left on an account's
      // details (2.1.3-beta.42), and (2.1.3-beta.31) the app's
      // record of the sessions it ran there, so a session left running there
      // stops counting its account as In use. The list calls this as it
      // forgets the machine, on Remove and on Remove anyway, so a Remove that
      // outlives the door's wait (REMOTE_REMOVE_TIMEOUT_MS) is covered too.
      // 2.1.3-beta.42: and the waits on it end (the owner of the tries); a passed Check lets the owner go of what it kept.
      // 2.1.3-beta.44: and the copies of its conversations (what Transcripts and Tokenomics hold of them stays).
      forgotten: (did) => { forgetHostAccounts(did); forgetMachineSessions(did); forgetMachineReach(did); forgetAccountSettingsPlace(did); void appSetupTokens()?.forgetMachine(did); void appMachineConversations()?.removed(did) },
      checked: noteMachineChecked,
      // 2.1.3-beta.21: a Check reads the machine's Codex
      // version and model list by the Codex package's own rules.
      reviewer: codexRemoteReview,
      // 2.1.3-beta.25 plan phase 4, fix round 1: and Claude Code's version, for a Claude review there.
      claudeReviewer: registeredClaudeRemoteReview,
      // 2.1.3-beta.32 (plan D41, D56): a machine's own password, under its id.
      machinePassword: { available: machineCredentialStoreAvailable, read: readMachineCredential, save: keepMachinePassword, remove: deleteMachineCredential },
    })
    // A line written before this read the list as empty: the names are read again now that it is there.
    logNamesChanged()
    // 2.1.3-beta.44: the versions its last Check read go into Sentinel's own comparison, now and at every change of the list.
    setSentinelMachines(() => machines?.list().map((m) => ({ did: m.did, name: m.label, versions: { claude: m.claudeVersion, codex: m.codex?.version ?? undefined } })) ?? [])
    registerUpgradeMoveHandlers({ trusted, machines: () => machines, recordsFile, version: () => app.getVersion(), log: logInfo })
    // 2.1.3-beta.20 section 3.1.6: each read of a machine's accounts reaches the renderer as it lands.
    setHostAccountsListener((m) => {
      const win = getWindow()
      if (win && !win.isDestroyed()) win.webContents.send(IPC.MACHINES_REMOTE_ACCOUNTS_CHANGED, m)
    })
    // The manifest, read once: the routing compares each machine's helper with
    // the entry of that machine's own row (2.1.3-beta.19; from 2.1.3-beta.29,
    // plan section 5.2, its system and architecture together).
    let manifest: { json: unknown } | undefined
    const bundledSha256 = (host: HostPair): string | null => {
      if (manifest === undefined) {
        try {
          manifest = { json: JSON.parse(readFileSync(bundledHostHelperPaths(where, HOST_HELPER_ROWS[0]).manifest, 'utf8')) }
        } catch {
          manifest = { json: null }
        }
      }
      return manifestSha256ForHost(manifest.json, host)
    }
    setRemoteHelperDeps({
      platform, settings: savedSettings, machines, runner, bundledSha256,
      systemPrefersDark: () => nativeTheme.shouldUseDarkColors,
      // (What a tab through the helper is sent is counted and fed to its
      // Watchdog by the one output pipeline, session-output.ts, as every tab's is.)
      log: logInfo,
      signals: remoteSignals,
      // 2.1.3-beta.19 fix round: its Session Watchdog, armed once its CLI runs in the holder.
      watchdog: remoteHelperWatchdog,
      // 2.1.3-beta.25 plan phase 3: a launch's command for its CLI's first
      // ready prompt (a Codex Plan mode launch's /plan), through the session
      // input module's door.
      typeFirstCommand: (id, command, o) => submitFirstCommand(id, command, o),
      // 2.1.3-beta.44: what a tab's session says is copied here (made by src/main/index.ts, once its services are there).
      conversations: {
        watch: (signals, tab) => appMachineConversations()?.watch(signals, tab) ?? signals,
        attached: (id) => appMachineConversations()?.attached(id),
        full: (id) => appMachineConversations()?.full(id) === true,
        reads: (id) => appMachineConversations()?.reads(id),
      },
      registry: readDetachedRemotesRegistry,
      // 2.1.3-beta.42 (REACH41 PR 6): the one echo of an outage and this computer's address towards a machine: the app's own wiring gives
      // them, so no test that plugs the remote helper in starts a process or resolves a name (remote-helper/index.ts).
      reachPing: pingOnce,
      reachAddress: addressToward,
      // 2.1.3-beta.20 section 3.1.4: a sign-in tab names its account's email to the
      // CLI's sign-in, by the account's own method (fix round, MINOR-5), as a sign-in
      // on this computer does (account-web/claude-cli-auth.ts claudeAuthCommand).
      profileSignIn: (id) => {
        if (!isValidProfileId(id)) return {}
        const email = listProfiles().find((p) => p.id === id)?.accountEmail || undefined
        return { ...(email ? { email } : {}), method: getAuthMethod(id) }
      },
      // 2.1.3-beta.44: a ticked machine's start takes the account's setup token.
      setupTokenFor: async (profileId, did) => await appSetupTokens()?.forStart(profileId, did) ?? null,
    })
    // 2.1.3-beta.21: a remote tab's codex_review runs on
    // its machine: its record, the read of the change there and the run there.
    const reviewMachines = machines
    const reviewCtx = () => ({ runner, installId: reviewMachines.installId(), log: logInfo })
    setRemoteReviewDeps({
      machine: (did) => { try { return reviewMachines.get(did) ?? null } catch { return null } },
      read: (rec, input) => readHostReviewMaterial(reviewCtx(), rec, input),
      run: (rec, spec, input, timeoutMs, signal) => runOnHost(reviewCtx(), rec, spec, input, timeoutMs, signal),
      env: hostRunEnv,
    })
    // At start-up, once: list mode on each machine added (no daemon, no
    // polling). 2.1.3-beta.38 (the remote cutover): every added machine, as
    // with the remote sessions switch on until then.
    const first = setTimeout(() => {
      void listRemoteSessions().then((all) => {
        for (const a of all) logInfo(a.ok ? `[remote-helper] start-up: ${a.sessions.length} session(s) on ${a.did.slice(0, 8)}` : `[remote-helper] start-up: the sessions on ${a.did.slice(0, 8)} were not listed (${a.why})`)
      }).catch((err: Error) => logWarn(`[remote-helper] start-up: the sessions were not listed (${err.message})`))
      // 2.1.3-beta.20 section 3.1.6: the start-up list reads each machine's accounts too (one exec per machine).
      void readRemoteAccounts().catch((err: Error) => logWarn(`[remote-helper] start-up: the machines' accounts were not read (${err.message})`))
    }, STARTUP_SESSIONS_DELAY_MS)
    first.unref?.()
  }
  const refuse = (message: string): RemoteActionResult => codedRemote({ ok: false, message })

  // 2.1.3-beta.26: the user's answer to one sign-in question, from the app window only.
  ipcMain.handle(IPC.REMOTE_SIGN_IN_ANSWER, (event, a: unknown): boolean => {
    if (!trusted(event)) { logWarn('[machines] a sign-in answer refused: not the app window'); return false }
    return signInDialogs.answer(a)
  })

  ipcMain.handle(IPC.MACHINES_REMOTE_STATE, async (event): Promise<RemoteMachinesState> => {
    // 2.1.3-beta.32 (plan D57): each state above the list with its code.
    const none: RemoteMachinesState = { available: false, bundled: { ok: false, why: REMOTE_NOT_AVAILABLE }, bundledCode: 'remote-not-available', machines: [], candidates: [] }
    if (!trusted(event)) { logWarn('[machines] remote state refused: not the app window'); return none }
    const m = machines
    if (!m) return none
    return answer('remote state', REMOTE_STATE_TIMEOUT_MS, async (): Promise<RemoteMachinesState> => {
      const b = await readBuildHelpers(where)
      const shaFor = (host: HostPair): string | null => {
        const row = hostHelperRow(host.os, host.arch)
        return b.ok && row ? (b.helpers.find((h) => h.id === row.id)?.sha256 ?? null) : null
      }
      const configs = readConfig('configs')
      const bundledCode = b.ok ? undefined : bundledCodeOf(b.why)
      // 2.1.3-beta.39 (lane LEG39, PR 5, fix round): an ssh updated since the Add list last said Update ssh is seen when the page opens it.
      await m.refreshSshVersion()
      return {
        available: true,
        bundled: b.ok
          ? { ok: true, version: b.helpers[0].version, files: b.helpers.map((h) => ({ id: h.id, name: hostHelperRowById(h.id)?.name ?? h.id, size: h.size, sha12: h.sha256.slice(0, 12) })) }
          : { ok: false, why: b.why },
        ...(bundledCode ? { bundledCode } : {}),
        machines: m.views(shaFor),
        candidates: m.candidates(configs),
        // 2.1.3-beta.32 (plan D40): the Add list by machine.
        addMachines: m.addMachines(configs),
      }
    }, (): RemoteMachinesState => ({ available: true, bundled: { ok: false, why: REMOTE_STATE_UNREAD }, bundledCode: 'remote-state-unread', machines: [], candidates: [] }))
  })

  // On a Mac, before a user's press reaches a machine on the local network, the notice, once (mac-permission.ts).
  const toldBeforeReaching = async (host: unknown): Promise<void> => {
    const notice = beforeLocalNetwork(host, getWindow())
    if (notice) await notice
  }

  ipcMain.handle(IPC.MACHINES_REMOTE_PREPARE, async (event, configId: unknown): Promise<RemoteConsent> => {
    // 2.1.3-beta.32 (plan D57): every refusal with its code, or bounded as data.
    if (!trusted(event)) { logWarn('[machines] remote add refused: not the app window'); return codedConsent({ ok: false, message: MACHINES_NOT_APP }) }
    const m = machines
    if (!m) return codedConsent({ ok: false, message: REMOTE_NOT_AVAILABLE })
    if (typeof configId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(configId)) return codedConsent({ ok: false, message: NOT_A_CONFIG })
    await toldBeforeReaching(findSavedConfig(readConfig('configs'), configId)?.sshConfig?.host)
    return codedConsent(await answer('remote prepare', REMOTE_STATE_TIMEOUT_MS, () => m.prepare(readConfig('configs'), configId), (): RemoteConsent => ({ ok: false, message: MACHINES_NO_ANSWER })))
  })

  // 2.1.3-beta.32 (plan D38, D40, D41): Connect, Add by the
  // machine itself, from the app window only. Step L5.5 (plan A8, A9): the
  // Add panel's key file path and the password typed there cross too, each
  // checked by its own rule in RemoteMachines.connect; the password goes to
  // the askpass and the credential store only, never to a log line or an
  // answer. The saved configs are read here for Fill from config's
  // (`fromConfig`) saved password, which is read from the store at the ssh.
  ipcMain.handle(IPC.MACHINES_REMOTE_CONNECT, async (event, req: unknown): Promise<RemoteConnectAnswer> => {
    // 2.1.3-beta.32 (plan D57): every refusal with its code, or bounded as data.
    if (!trusted(event)) { logWarn('[machines] remote connect refused: not the app window'); return codedConnect({ ok: false, message: MACHINES_NOT_APP }) }
    const m = machines
    if (!m) return codedConnect({ ok: false, message: REMOTE_NOT_AVAILABLE })
    await toldBeforeReaching((req as { host?: unknown } | null)?.host)
    return codedConnect(await answer('remote connect', REMOTE_ACTION_TIMEOUT_MS, () => m.connect(req, readConfig('configs')), (): RemoteConnectAnswer => ({ ok: false, message: MACHINES_NO_ANSWER })))
  })

  // 2.1.3-beta.32 (step L5.5): Browse for the Add panel's key
  // file, from the app window only. The system's own file picker, over the
  // app window, opening in ~/.ssh with hidden files shown; the answer is the
  // path picked, or null. The app never opens or reads the file: Connect
  // checks the path's text (keyFileProblem) and gives it to ssh.
  ipcMain.handle(IPC.MACHINES_REMOTE_PICK_KEY_FILE, async (event): Promise<string | null> => {
    if (!trusted(event)) { logWarn('[machines] key file pick refused: not the app window'); return null }
    const win = getWindow()
    if (!win || win.isDestroyed()) return null
    try {
      const picked = await dialog.showOpenDialog(win, {
        title: 'Key file',
        defaultPath: path.join(app.getPath('home'), '.ssh'),
        properties: ['openFile', 'showHiddenFiles', 'dontAddToRecent'],
      })
      return picked.canceled || picked.filePaths.length === 0 ? null : picked.filePaths[0]
    } catch (err) {
      logWarn(`[machines] key file pick failed: ${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  })

  ipcMain.handle(IPC.MACHINES_REMOTE_ADD, async (event, token: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote add refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    const m = machines
    if (!m) return refuse(REMOTE_NOT_AVAILABLE)
    if (typeof token !== 'string' || !REMOTE_TOKEN_RE.test(token)) return refuse(NOT_ASKED)
    return codedRemote(await answer('remote add', REMOTE_ACTION_TIMEOUT_MS, async () => {
      const r = await m.add(token)
      // 2.1.3-beta.45: a machine just added has its accounts read once, as a passed Check does, or it says 0 signed in until one.
      if (r.ok && r.did) void readRemoteAccounts([r.did]).catch((err: Error) => logWarn(`[remote-helper] the accounts after an Add were not read (${err.message})`))
      return r
    }, () => refuse(MACHINES_NO_ANSWER)))
  })

  // 2.1.3-beta.45: Stop, while an Add runs (machines.ts stopAdd): the Add itself answers that it was stopped.
  ipcMain.handle(IPC.MACHINES_REMOTE_ADD_STOP, async (event, token: unknown): Promise<boolean> => {
    if (!trusted(event)) { logWarn('[machines] remote add stop refused: not the app window'); return false }
    return typeof token === 'string' && REMOTE_TOKEN_RE.test(token) && machines ? machines.stopAdd(token) : false
  })

  ipcMain.handle(IPC.MACHINES_REMOTE_CHECK, async (event, did: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote check refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    const m = machines
    if (!m) return refuse(REMOTE_NOT_AVAILABLE)
    if (typeof did !== 'string' || !REMOTE_DID_RE.test(did)) return refuse(NOT_LISTED)
    // A records file that does not read is said by the Check itself.
    let host: string | undefined
    try { host = m.get(did)?.host } catch { host = undefined }
    await toldBeforeReaching(host)
    return codedRemote(await answer('remote check', REMOTE_ACTION_TIMEOUT_MS, async () => {
      const r = await m.check(did)
      // 2.1.3-beta.39 (containers under machines): a Check that passed also sweeps what a session left in a running container of the machine's entries, after its answer (it logs for itself).
      if (r.ok) void sweepContainersOf(m, did)
      // 2.1.3-beta.20 section 3.1.6: a Check that passed reads the machine's accounts (the push carries them).
      if (r.ok) void readRemoteAccounts([did]).catch((err: Error) => logWarn(`[remote-helper] the accounts after a Check were not read (${err.message})`))
      return r
    }, () => refuse(MACHINES_NO_ANSWER)))
  })

  // 2.1.3-beta.32 (plan D39, A8): Rename in place, from the app
  // window only: a device id and a name the list bounds (machineNameProblem);
  // '' returns the machine to its own name. Nothing reaches the machine.
  ipcMain.handle(IPC.MACHINES_REMOTE_RENAME, async (event, did: unknown, name: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote rename refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    const m = machines
    if (!m) return refuse(REMOTE_NOT_AVAILABLE)
    if (typeof did !== 'string' || !REMOTE_DID_RE.test(did)) return refuse(NOT_LISTED)
    // A string far past the bound is refused before it is read further.
    if (typeof name !== 'string' || name.length > 4 * REMOTE_MACHINE_NAME_MAX) return refuse(MACHINE_TEXT.nameRefused(`it is over ${REMOTE_MACHINE_NAME_MAX} characters`))
    return codedRemote(await answer('remote rename', REMOTE_STATE_TIMEOUT_MS, async () => m.rename(did, name), () => refuse(MACHINES_NO_ANSWER)))
  })

  // 2.1.3-beta.39 (containers under machines): save one container's entry on its machine, from the app
  // window only. The request is exactly the machine's id, the container's name and its engine, mode,
  // sudo and shell; any other field, or a value outside its set, is refused whole before the machine
  // list is asked. Writes the machine's record; nothing reaches the machine.
  ipcMain.handle(IPC.MACHINES_REMOTE_SAVE_CONTAINER, async (event, req: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote container save refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    const m = machines
    if (!m) return refuse(REMOTE_NOT_AVAILABLE)
    const save = readContainerSave(req)
    if (!save) return refuse(CONTAINER_SAVE_REFUSED)
    return codedRemote(await answer('remote container save', REMOTE_STATE_TIMEOUT_MS, () => m.saveContainer(save), () => refuse(MACHINES_NO_ANSWER)))
  })

  // 2.1.3-beta.20 section 3: each machine's accounts as its last read found them (no exec).
  ipcMain.handle(IPC.MACHINES_REMOTE_ACCOUNTS, async (event): Promise<HostAccountsState> => {
    if (!trusted(event)) { logWarn('[machines] remote accounts refused: not the app window'); return { machines: [] } }
    if (!machines) return { machines: [] }
    return answer('remote accounts', REMOTE_STATE_TIMEOUT_MS, () => remoteAccountsState(), (): HostAccountsState => ({ machines: [] }))
  })

  // 2.1.3-beta.34 (lane MB): one machine's memory for the Memory page,
  // through its session helper's `memory` mode (counts and sizes; machines.ts
  // readMemory). A device id only; a machine whose last Check did not pass is
  // not asked (`not-connected`).
  ipcMain.handle(IPC.MACHINES_REMOTE_MEMORY, async (event, did: unknown): Promise<RemoteMemoryAnswer> => {
    if (!trusted(event)) { logWarn('[machines] remote memory refused: not the app window'); return { ok: false, why: 'not-read' } }
    const m = machines
    if (!m || typeof did !== 'string' || !REMOTE_DID_RE.test(did)) return { ok: false, why: 'not-read' }
    return answer('remote memory', REMOTE_MEMORY_TIMEOUT_MS + 5_000, () => m.readMemory(did), (): RemoteMemoryAnswer => ({ ok: false, why: 'not-read' }))
  })

  // 2.1.3-beta.20 section 3.1.8: Sign out of one account on one machine (the machine's own sign-in only once confirmed).
  // Round 2 (R1): Adopt, the user's own choice in an account's Machines row on the Accounts page: a device id and 1 to 64
  // profile ids of this computer's shape, nothing else.
  ipcMain.handle(IPC.MACHINES_REMOTE_ACCOUNTS_ADOPT, async (event, req: unknown): Promise<HostAdoptResult> => {
    const no = (message: string): HostAdoptResult => ({ ok: false, message, adopted: [] })
    if (!trusted(event)) { logWarn('[machines] remote adopt refused: not the app window'); return no(MACHINES_NOT_APP) }
    if (!machines) return no(REMOTE_NOT_AVAILABLE)
    const r = (req && typeof req === 'object' ? req : {}) as Record<string, unknown>
    if (typeof r.did !== 'string' || !REMOTE_DID_RE.test(r.did)) return no(NOT_LISTED)
    const ids = r.profileIds
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 64 || !ids.every((id) => isValidProfileId(id))) return no(NOT_ACCOUNTS)
    const ask = { did: r.did, profileIds: ids as string[] }
    return answer('remote adopt', REMOTE_ACTION_TIMEOUT_MS, () => adoptRemoteAccounts(ask), () => no(MACHINES_NO_ANSWER))
  })

  ipcMain.handle(IPC.MACHINES_REMOTE_ACCOUNT_SIGN_OUT, async (event, req: unknown): Promise<HostSignOutResult> => {
    if (!trusted(event)) { logWarn('[machines] remote sign-out refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    if (!machines) return refuse(REMOTE_NOT_AVAILABLE)
    const r = (req && typeof req === 'object' ? req : {}) as Record<string, unknown>
    if (typeof r.did !== 'string' || !REMOTE_DID_RE.test(r.did)) return refuse(NOT_LISTED)
    if (!isValidProfileId(r.profileId)) return refuse(NOT_AN_ACCOUNT)
    if (r.confirmMachineOwn !== undefined && typeof r.confirmMachineOwn !== 'boolean') return refuse(NOT_ASKED_SIGN_OUT)
    const ask = { did: r.did, profileId: r.profileId, ...(r.confirmMachineOwn === true ? { confirmMachineOwn: true } : {}) }
    return answer('remote sign-out', REMOTE_SIGN_OUT_TIMEOUT_MS, () => signOutRemoteAccount(ask), () => refuse(MACHINES_NO_ANSWER))
  })

  // 2.1.3-beta.19 section 1.2: the sessions the helper keeps, one list exec per
  // machine added (2.1.3-beta.38, the remote cutover: every added one, with no
  // switch to narrow it).
  ipcMain.handle(IPC.MACHINES_REMOTE_SESSIONS, async (event): Promise<RemoteSessionsState> => {
    if (!trusted(event)) { logWarn('[machines] remote sessions refused: not the app window'); return { machines: [] } }
    if (!machines) return { machines: [] }
    return answer('remote sessions', REMOTE_STATE_TIMEOUT_MS * 3, async (): Promise<RemoteSessionsState> => {
      return { machines: await listRemoteSessions() }
    }, (): RemoteSessionsState => ({ machines: [] }))
  })

  // End on a machine's card: one kept session no open tab shows.
  ipcMain.handle(IPC.MACHINES_REMOTE_END_SESSION, async (event, did: unknown, sid: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote end refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    if (!machines) return refuse(REMOTE_NOT_AVAILABLE)
    if (typeof did !== 'string' || !REMOTE_DID_RE.test(did)) return refuse(NOT_LISTED)
    if (typeof sid !== 'string' || !HELPER_SID_RE.test(sid)) return refuse(NOT_A_SESSION)
    // 2.1.3-beta.32 (plan D57): its answer with its code, or bounded as data.
    return codedRemote(await answer('remote end', REMOTE_STATE_TIMEOUT_MS * 6, () => endRemoteSession(did, sid), () => refuse(MACHINES_NO_ANSWER)))
  })

  // End of a tab's own kept session (the close question's End, or Remove of a
  // session left running): the open tab's, else the one machine `did` keeps.
  ipcMain.handle(IPC.MACHINES_REMOTE_END_TAB, async (event, sessionId: unknown, did: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote end refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    if (!machines) return refuse(REMOTE_NOT_AVAILABLE)
    if (typeof sessionId !== 'string' || !APP_SESSION_ID_RE.test(sessionId)) return refuse(NOT_A_TAB)
    if (did !== undefined && (typeof did !== 'string' || !REMOTE_DID_RE.test(did))) return refuse(NOT_LISTED)
    return codedRemote(await answer('remote end', REMOTE_STATE_TIMEOUT_MS * 6, () => endRemoteTab(sessionId, did as string | undefined), () => refuse(MACHINES_NO_ANSWER)))
  })

  // Restart Claude Code, or Codex, on its machine: the tab's
  // next Restart ends its CLI there and launches it again on its conversation.
  // Nothing is ended here; the renderer's Restart follows an ok.
  // 2.1.3-beta.42 (PARI42 PR 4, D5): `mark` only as `false` takes the mark back (the Restart did not go); anything else is the action.
  ipcMain.handle(IPC.MACHINES_REMOTE_RESTART_PROGRAM, async (event, sessionId: unknown, mark?: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote restart refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    if (!machines) return refuse(REMOTE_NOT_AVAILABLE)
    if (typeof sessionId !== 'string' || !APP_SESSION_ID_RE.test(sessionId)) return refuse(NOT_A_TAB)
    return codedRemote(restartRemoteProgram(sessionId, mark !== false))
  })

  ipcMain.handle(IPC.MACHINES_REMOTE_REMOVE, async (event, did: unknown, opts: unknown): Promise<RemoteActionResult> => {
    if (!trusted(event)) { logWarn('[machines] remote remove refused: not the app window'); return refuse(MACHINES_NOT_APP) }
    const m = machines
    if (!m) return refuse(REMOTE_NOT_AVAILABLE)
    if (typeof did !== 'string' || !REMOTE_DID_RE.test(did)) return refuse(NOT_LISTED)
    // 2.1.3-beta.20 section 3.1.8: `forget`, only as `true`; anything else is Remove as before.
    const forget = !!opts && typeof opts === 'object' && (opts as Record<string, unknown>).forget === true
    // The record of the machine's sessions goes in the list's `forgotten`
    // hook (where the list is made), as the machine leaves the list; not
    // here, where an answer past the wait says "no answer" while the Remove
    // still runs (2.1.3-beta.31, lane L12a).
    return codedRemote(await answer('remote remove', REMOTE_REMOVE_TIMEOUT_MS, async () => {
      // 2.1.3-beta.39: what a session left in a running container of the machine is removed before the machine goes, for as long as the sweep takes up to its bound.
      await sweepContainersOf(m, did, CONTAINER_SWEEP_WAIT_MS)
      return m.remove(did, forget ? { forget: true } : {})
    }, () => refuse(MACHINES_NO_ANSWER)))
  })
}
