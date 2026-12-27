/**
 * The remote preview from a macOS, Linux or Windows app machine, through the
 * REAL app (plan 2.1.3-beta.30, steps L7.6 and L7.9). The
 * built app (out/main/index.js, under Playwright's Electron) adds the CI
 * runner as another machine on the Machines page, starts tabs on it through
 * the session helper, and removes it, as a user does. #519's scenarios E1 to
 * E7, in this order (each needs the one before it):
 *   E1 Add a machine from its saved SSH config (since 2.1.3-beta.32, lane L6:
 *      the Add panel in the right bar, Fill from config, Add, the question,
 *      Install), then Check it from its bar: the helper's folder is there on
 *      the machine. Remove is its bar's menu, asked first.
 *   E2 A Claude Code tab on it starts through the session helper (the main
 *      process's own line says so, kept until it is ended): the fake CLI the
 *      job put on the login PATH answers what is typed, runs in the config's
 *      folder, and sees what the login shell's rc file exported.
 *   E6 Its partner terminal: a login shell on the machine, through the
 *      session helper too, in the session's folder. (Command buttons v1: on
 *      a tab on another machine the Partner tool opens the Partner menu, and
 *      the machine's own name in it opens this partner.)
 *   E17 (Command buttons v1, ADR-040; right after E6) Its second partner:
 *      This computer in the Partner menu opens a shell on this computer, as
 *      the app's own account, in the app's home folder; the machine's partner
 *      stays open (the menu says open), and the header's switch moves between
 *      the two.
 *   E18 (Command buttons v1, PR 2; right after E17) Its command buttons: a
 *      Global button with a secret set to This computer ends in the This
 *      computer mark and its hover is the place; pressed, it types into this
 *      computer's partner, which finds the secret's variable, and the
 *      machine's partner does not; a button set to the session's machine
 *      types into the machine's partner, in the session's folder.
 *   E21 (2.1.3-beta.43, lane MEM43, #848; right after E18) The partner on the
 *      machine prints 3,000 numbered lines and the top of its tab draws the
 *      earlier ones: every number once, in order.
 *   E3 Its connection dropped (the bridge's ssh on this computer ended): the
 *      tab comes back by itself on a new connection to the same program.
 *   E5 A tab whose config has a post-connect command: the command first, then
 *      the program, which sees what the command exported.
 *   E4 Kept through a quit: the app quits with Save sessions, the helper's
 *      session outlives it on the machine, and when the app opens again the
 *      tab re-attaches to the SAME session, its earlier output replayed.
 *   E7 Every tab closed (the kept one ended with its close dialog's End),
 *      then Remove on the Machines page: the helper's folder is gone and no
 *      helper process of that machine is left.
 *   E23 (2.1.3-beta.45; after E14, with the machine E7 removed) The data folder
 *      is left as 2.1.2 left it (its marks, and a saved tab of the key config),
 *      and the app opens again: What is new, then page 2, where Set up on the
 *      machine's row adds it on the real sshd. The way on opens the sessions
 *      with no Resume sessions window, the saved tab starts on the machine and
 *      answers. The machine is removed again after.
 *   E24 (2.1.3-beta.45; Linux and macOS, after the saved password's case) The
 *      pictures of the pages after an update and of a machine not set up, on
 *      the real sshd: a password asked and a wrong one, a key file and its
 *      passphrase, Stop, setting up and done, on page 2, in a tab and in the
 *      window. They go to REMOTE_HELPER_OUT/after-update.
 * The saved password row also saves the Machines page's four screens beside
 * the approved mockup "Accounts and Machines" v3 (machinesScreens, lane L6).
 *   E8 (lane L7 part 2g) A Terminal only config whose folder holds `&` is
 *      refused at the spawn's door (ipc/pty-handlers.ts): its tab shows the
 *      door's sentence, which names the character, and nothing is started.
 *   E9 (lane L7 part 2g, Windows; 2.1.3-beta.38, the remote cutover,
 *      ADR-046) With the machine removed, the start of a Terminal only
 *      config starts nothing: from 2.1.3-beta.45 the window that sets the
 *      machine up stands instead, and Cancel leaves no tab. Until beta.38 it
 *      took the usual SSH path and signed in as the space-name account.
 *   E13 (2.1.3-beta.31 plan step L10.6; run after E5, while
 *      the machine E1 added is there) The path a user takes: a config made
 *      in the config editor, which names no Remote OS. On Windows its
 *      remote directory is a drive path under the account's profile folder
 *      (a name with a space) to a folder whose name holds an apostrophe
 *      (`O'Brien's Work aicc-app-e2e-<run>`), typed with backslashes: the
 *      editor's Machine tray offers the added machine (the pick is its own
 *      address, port and user, never typed), the editor takes the folder;
 *      the saved config names the machine's target and no Remote OS; its tab
 *      starts through the session helper in that folder.
 *      On Linux and macOS the control: the same editor refuses a drive path
 *      for the added machine in the spawn door's sentence (the state under
 *      Folder, on its hover), and Save is held.
 *      (Numbered E13, not E10: E10 and E11 name other checks of these jobs,
 *      the password check and the scrollback reading.)
 *   E15 (2.1.3-beta.31, lane L7; after E5) NOT the planned
 *      RC1 reproduction row, and RC1's trigger is not reproduced here. The
 *      plan's row (a local tab the session helper holds, restarted 8 times,
 *      an image paste, then a canvas decision at Claude Code's own prompt)
 *      needs a fake CLI that draws Claude Code's prompt box and runs its Stop
 *      hook. The fake CLI (helper/src/bin/aicc-fake-cli.rs) does neither, so
 *      that row is not built (lane L7 fix round 1). The fake CLI is in no
 *      beta.31 lane's file list (plan section 4), so the orchestrator assigns
 *      its prompt-box and Stop-hook mode and the local held-tab row. What E15
 *      checks: a canvas decision filed for a Claude Code tab through the
 *      session helper on the added machine, as the canvas files one (a
 *      render, then the approval's marker line, which names its canvas), is
 *      held by the app's typing, and its "held:" line names the rule the
 *      holder's screen reading held it by, as a word and row counts, never a
 *      row's text (RC1's logging). On the fake CLI that rule can only be a
 *      screen with no Claude Code prompt box. There is no delivery part:
 *      nothing on the fake CLI can take the decision. Closed, the tab's
 *      decision is kept as not reached (ENDED, session-gone), the notices
 *      list it, and Dismiss removes it (RC2).
 *   E14 (lane L10's fix round, Windows; after E9, with the machine E7
 *      removed) The rest of that path, the steps the editor's own sentence
 *      (D25) names: the editor-made config, edited, opens with its target as
 *      its own row (not added) and says to add the machine first for its
 *      drive path; it is saved with ~; the machine is added on the Machines
 *      page and checked; the folder is changed back to the drive path,
 *      which the editor now takes; its tab starts there through
 *      the session helper. The machine is removed again after. It is added
 *      from the KEY config, as E1 adds it: this job's app carries the Windows
 *      row's files alone, and Add from a config that names no Remote OS asks
 *      first for a Linux machine or a Mac, which needs a Linux row's file
 *      (every package carries every row). That Add, asked again for Windows,
 *      runs in tests/live/remote-windows-host.live.ts on both Windows legs.
 *   E20 (2.1.3-beta.42, lane MACP41, stage 3; before E15) A picture pasted by the
 *      built app into a Claude Code tab on the machine E1 added: a config whose
 *      post-connect command makes the fake CLI draw Claude Code's prompt box;
 *      the app's own route (the picture on this computer's clipboard, the
 *      machine's turn, the key pressed from outside the terminal, the sentence
 *      and Enter) answers `sent`, and the fake CLI shows its placeholder in the
 *      prompt and takes the line. The fake CLI reads no clipboard, so this is
 *      the app's half on each system; the picture's pixels at the model are
 *      tests/live/remote-paste.live.ts, with the real Claude Code and Codex.
 *   E22 (2.1.3-beta.44; after E19) Two Claude Code configs on the machine E1
 *      added, alike but for New conversation each time, the fake CLI as Claude
 *      Code: each takes a prompt and is restarted. Without the switch the next
 *      run's line carries the conversation on (`--resume`), with it the line
 *      carries none; closed and opened again, the one with the switch starts a
 *      new conversation. The line is read off the run's own process.
 *   E16 (2.1.3-beta.31, lane L16.6; after E15,
 *      while the machine E1 added is there) A config whose extra CLI
 *      arguments are the owner's form, `--dangerously-load-development-channels
 *      server:<name>`: its tab starts through the session helper, the fake
 *      CLI got the two words last, one argument each, and the tab wears the
 *      channel mark whose tooltip names the channel.
 *   The RC1 reproduction row (2.1.3-beta.31, lane L7r; its own
 *      describe, last, with an app of its own) The row E15's entry says was
 *      not built: the fake CLI now has a Claude Code mode
 *      (AICC_FAKE_CLI_AS=claude: Claude Code's prompt box and footer as
 *      src/shared/claude-screen.ts reads them, and its UserPromptSubmit and
 *      Stop hooks run through the hook command the app installs). A LOCAL
 *      Claude Code tab on the runner, held by the session helper on this same
 *      machine (no SSH), is restarted eight times inside two minutes (the
 *      count and the window of 6 Dec 2026), then a canvas decision is filed at
 *      its idle prompt, a second one while a turn runs (handed over at the
 *      turn's end), and a picture is pasted. What it does NOT exercise of
 *      that day: an account rotation (the restarts of 6 Dec came during one),
 *      a Restart pressed while a run is still starting (each press here waits
 *      for the last run's ready prompt), the tab hidden behind the canvas
 *      pane when a decision is filed (it is in front here), and the real
 *      Claude Code (the fake CLI draws only what claude-screen.ts reads). So
 *      a row that finds nothing does not clear RC1, and one that finds
 *      something names a trigger for the fake CLI only. Its readings
 *      (app-machine-rc1-readings.json and the RC1-ROW line): every why-not-
 *      ready word main logged for the tab (a word and row counts, never a
 *      row's text), whether each decision reached the fake CLI and how (its
 *      own record of what it was given), whether the app saw the
 *      picture's placeholder, and after each restart the sizes the tab and
 *      the holder have (numbers only) and how many runs of the fake CLI the
 *      press started (runsStarted; the RC1-ROW line names a restart that
 *      started more than one). It records; it does not judge: a
 *      decision that never arrived is a reading (RC1 reproduced), not a
 *      failure. The fake CLI reads no clipboard, so "seen" means the app
 *      read the placeholder its key put there; on Linux the app sends that
 *      key only with an xclip or wl-paste on its PATH, so the row puts
 *      stand-ins there that are never asked for a picture.
 *   The direct start rows (2.1.3-beta.32, lane L3; their own
 *      describe, last, Windows only, with an app of their own for each tab)
 *      A local Claude Code tab on this runner whose Claude Code is a native
 *      claude.exe: the fake CLI this commit built, copied as claude.exe
 *      first on the app's PATH (AICC_FAKE_CLI_AS=claude), the install the
 *      owner's PC runs (fact F4 asks which install a row runs; npm's
 *      launcher, claude.cmd, keeps its PowerShell start by D24, and a row on
 *      it would prove nothing here). Its folder's name holds a space and an
 *      apostrophe. Once not held, then held by the session helper: launched
 *      from its saved config after main's one profile line (login-env.ts),
 *      restarted five times, then Settings' Start in PowerShell is switched
 *      on as a user does and it is restarted five times more. For each
 *      start: the way main's line says it went; the programs between the app
 *      and the fake CLI's run (F4: no powershell.exe on a direct start, and
 *      one on a PowerShell start, the control that the check sees one);
 *      the run's own argument list and folder (F6: one list for every start,
 *      whichever way, each of the app's options a single argument); a
 *      SessionStart hook (held with its hooks through the holder: run, and its
 *      event reaching the app; otherwise the hooks gateway's http hook, which
 *      the fake CLI is given and does not send, so the row posts what Claude
 *      Code does with it: a SessionStart to the URL, with the headers, in the
 *      run's own --settings file, and the event must reach the tab's feed in
 *      the app; that Claude Code itself sends it is Claude Code's); and the time from the press
 *      to the run's first ready screen (F5, the median of five each way).
 *      The app's screens no longer give agent templates (#443 retired them),
 *      so F6's templates are proved by claude-direct-launch*.test.ts (the
 *      CI-only one with the real readers). Readings:
 *      app-machine-direct-readings.json and the DIRECT-START lines.
 * On a Linux or macOS app machine (step L7.9) also a saved password: the
 * password is saved for its config through the app's own door (as the New
 * Session dialog saves it), the app is quit and started again, and that next
 * start adds, checks and opens the job's password-only sshd in a Terminal only
 * tab, every ssh signed in by the app's askpass with the password it read back
 * from Electron's storage, then removes it. The readings name the storage
 * Electron used. On Linux (fact F21) that is the back end Electron chose: the
 * job starts a GNOME keyring on a D-Bus session for it, and as a control the
 * readings also hold what a bare Electron (F21's probe) reads in the same
 * session. On macOS it is the Keychain (lane L7 part 2c): the job makes a
 * keychain of the run's, unlocked, the account's default as a signed-in
 * user's login keychain is, and the only keychain it searches (so no search
 * reaches the runner's login keychain, whose lock the run does not control),
 * and this file gives the app's own home (a folder of the run's,
 * isolated-env.ts) the same default and search list: the macos-arm64 run
 * showed that an isolated HOME starts with an empty keychain list
 * (app-home-keychain.was = []), so the app's home must be given the run's
 * keychain. The readings
 * name the item of Electron's storage key found there after the save (its
 * service and account, read by `security find-generic-password` without -g
 * or -w, so never its secret), and, as a control, whether the first start,
 * which keeps Playwright's --use-mock-keychain, left one. Playwright's
 * Electron loader appends --password-store=basic and --use-mock-keychain to
 * every app it launches; every relaunch here loads
 * helpers/keep-store-choice.cjs right after it (a second `-r`), which takes
 * them away, so the app's storage is chosen as a user's start chooses it.
 *
 * On a Windows app machine (step L7.6's windows-x64 run, lane L7 part 2e)
 * the machine is the runner's own OpenSSH server, signed in to as the
 * Windows set-up's space-name account, `aicc sp` (tests/live/windows-host-setup.ps1;
 * the standard account up to lane L7 part 2f, which moved the check to a
 * name with a space, the owner's rule of 6 Dec 2026): its
 * key is named for 127.0.0.1 in this runner's ssh config for the run (put
 * back after), which the app's ssh reads whatever home the app is given
 * (Win32-OpenSSH takes the home folder from the account's profile, not from
 * USERPROFILE); its tabs run in a folder of the run's in that account's
 * profile whose name holds a space (`My Work aicc-app-e2e-<run>`), named in
 * the configs by its drive path, which the spawn's door takes for a Windows
 * config since lane L7 part 2f; the helper's folder is <profile>\AppData\Local\aicc\<device>; the
 * processes are read through WMI (the runner's account is an
 * administrator); what is typed is in the account's ssh shell's own words
 * (its OpenSSH DefaultShell, read here: cmd.exe or a PowerShell); E2 reads
 * the account's own variable the job set (no rc file there). Its saved
 * password is the same account's on the set-up's password-only port,
 * and Electron's storage is DPAPI's: its key in a Local State file of the
 * app's Electron folders (read in the folders the start names: its session
 * data folder, then its user-data folder; on Windows Electron keeps Local
 * State in the session data folder, which the app sets under the run's
 * root, so every start of the run shares it, and that is what lets the
 * start that reads the password back decrypt what the one before saved).
 *
 * What the Windows runs have covered: ONE ssh shell (the runner's, cmd.exe:
 * the readings say 'none (cmd.exe)') and ONE account a run (the standard one,
 * then the space-name one from lane L7 part 2f). The
 * PowerShell and pwsh words of SAY, and readWindowsShell's results for them,
 * have never run, green or red; they are written from the live file's rounds
 * (tests/live/remote-windows-host.live.ts runs every outer shell; the app
 * check does not), so a run whose DefaultShell is a PowerShell is their
 * first proof, not a repeat.
 *
 * Where it runs: ONLY the dispatch-only Remote helper e2e jobs of ci.yml, on
 * their linux-x64, macos-arm64 and windows-x64 entries, after every module
 * check of the entry (the machine is the runner itself, over its localhost
 * sshd; nothing else is reached). The job puts the entry's helper (on
 * Windows the row's helper and its two console files), its manifest and the
 * app's own helper where this unpackaged app reads them (beside out/main),
 * and gives the account the fake CLI as `claude` on its login PATH (on
 * Windows its own Path). With no REMOTE_HELPER_HOSTS (any other run) it is
 * skipped; in the job it fails, never skips, when anything else it needs is
 * not there.
 *
 * What it takes, from the environment:
 *   REMOTE_HELPER_HOSTS        the job's hosts file ({ "host": "127.0.0.1", "user": ..., "port": ... });
 *                              on Windows the set-up's (its accounts, their keys and password
 *                              files, and its password-only port), of which the space-name
 *                              account is the machine's, by key and on that port by password
 *   REMOTE_HELPER_OUT          the folder for the readings (and menu-evidence/, written when a
 *                              bar's "..." menu did not open or closed itself: menuEvidence;
 *                              and red/, written only when a test ends red: keepRed)
 *   REMOTE_HELPER_ROW          the entry's row of the helper table (the leg), recorded
 *   REMOTE_APP_PASSWORD_PORT   (Linux, macOS) the password-only sshd's port
 *   REMOTE_APP_PASSWORD_FILE   (Linux, macOS) a 0600 file holding the password of the
 *                              account that sshd signs in, read here; the password is
 *                              in no argument, variable, log line or reading
 *   REMOTE_APP_PASSWORD_USER   (macOS) that account, when not the hosts file's: the job's
 *                              throwaway one (the runner's own holds a secure token, so
 *                              its password is not set without the old one); its device
 *                              folder is then read as that account (sudo -n -H -u)
 *   REMOTE_APP_SECRET_SERVICE  (Linux) what the job started for Electron's storage
 *                              (`gnome-keyring`), or `none`
 *   REMOTE_APP_KEYCHAIN        (macOS) the keychain of the run's the job made the
 *                              account's default (its path; the job keeps no password
 *                              of it)
 *
 * What it cannot reach, each with the check that holds it: a host other than
 * the app machine itself (the jobs have one runner; the module checks run
 * each host row); a Windows app machine on Arm (the windows-arm64 entry runs
 * the module checks only); a packaged app (the release dry run); a real
 * Claude Code turn (the restart check, with the model stand-in); the macOS
 * Local Network permission (localhost is exempt, #448). The app's read of a saved password
 * from the macOS Keychain (credential-store.ts through Electron's safeStorage)
 * is proved here, by the app as Electron runs it from npm, in a keychain of the
 * run's; what it does not reach is the packaged, signed app's own item in a
 * user's login keychain, which stays with the pre-stable pass on a real Mac
 * (#320). On Windows the same holds for DPAPI: the npm Electron's key, in the
 * session data folder of the run's, is read; the packaged app's own, in a
 * user's profile, stays with the pre-stable pass.
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page, type TestInfo } from '@playwright/test'
import { execFile, spawnSync } from 'child_process'
import { randomBytes } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { shootNow, shootSizes } from './helpers/flow-shots'
import { closeIsolatedApp, launchIsolatedApp, type LaunchProbe } from './helpers/electron-app'
import { localEvidenceScrub, scrubValue, type EvidenceScrub } from './helpers/launch-evidence'
import { keepRedEvidence } from './helpers/red-evidence'
import { isolatedHomeDir, isolatedLaunchEnv } from './helpers/isolated-env'
import { bounded, clickKept } from './helpers/launch-stall'
import { joinScreens } from './helpers/earlier-lines'
import { remoteFolderRefusal } from '../../src/shared/remote-names'
import { DRIVE_PATH_NEEDS_MACHINE } from '../../src/shared/remote-os'
import { editorMachineRow, editorOf, editorSave, fillEditorFolder, fillEditorName, openEditorGroup, openNewConfigEditor, pickEditorHarness } from './helpers/config-editor'
import { onMachine, withoutFields } from './helpers/log-line'
import { moveAsideAppHelper } from './helpers/app-helper'
import { approvalMarkerLineFor } from '../../src/shared/canvas-marker-line'
import { CLAUDE_NOT_READY_WHYS, claudeWhyOfTag } from '../../src/shared/claude-screen'
import { commandSecretEnvName, commandSecretKey } from '../../src/shared/command-secret'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
/** Keeps the app's own storage choice under Playwright (Linux and macOS; see the file). */
const KEEP_STORE_CHOICE = path.resolve(__dirname, 'helpers/keep-store-choice.cjs')
const HOSTS = process.env.REMOTE_HELPER_HOSTS ?? ''
const OUT = process.env.REMOTE_HELPER_OUT ?? ''
const IS_LINUX = process.platform === 'linux'
const IS_MAC = process.platform === 'darwin'
/** A Windows app machine (step L7.6's windows-x64 run, lane L7 part 2e). */
const IS_WIN = process.platform === 'win32'
/** The saved password case runs on a Linux, a macOS and a Windows app machine (step L7.9; Windows from lane L7 part 2e). */
const SAVED_PASSWORD_CASE = IS_LINUX || IS_MAC || IS_WIN
/**
 * 2.1.3-beta.42 (lane REACH41, PR 2), Linux only: the folder of the key sshd the job started (its sshd_config and sshd.pid), which
 * E3b stops under the kept tab and starts again. Empty where the job did not give it (E3b is then skipped, with its reason).
 */
const SSHD_DIR = IS_LINUX ? (process.env.REMOTE_APP_SSHD_DIR ?? '') : ''
/** macOS: the keychain of the run's that the job made the account's default (its path). */
const KEYCHAIN = process.env.REMOTE_APP_KEYCHAIN ?? ''
/** The run's own mark: the session folder on the machine and the post-connect command's value. */
const RUN = randomBytes(6).toString('hex')
/** Windows: the set-up's account the app signs in as (lane L7 part 2f: a
 *  name with a space, `aicc sp`; the standard account before). */
const WIN_ACCOUNT = 'space-name'
/** The machine account's home on this runner: the runner's own on Linux and
 *  macOS; on Windows the WIN_ACCOUNT account's profile folder (read in beforeAll). */
let machineHome = os.homedir()
/** The folder the tabs run in on the machine (in the machine account's home: the machine is this runner);
 *  on Windows a name with a space (`My Work aicc-app-e2e-<run>`, set in beforeAll). */
let FOLDER = path.join(machineHome, `aicc-app-e2e-${RUN}`)
/**
 * That folder as the configs name it: on Linux and macOS the folder itself;
 * on Windows its drive path, with forward slashes (`C:/Users/aicc sp/My Work
 * aicc-app-e2e-<run>`). The spawn's door (ipc/pty-handlers.ts) takes a drive
 * path for a Windows config since lane L7 part 2f (shared/remote-names.ts
 * remoteFolderProblem); before, it took only `~` and `_ . / -` with letters
 * and digits, so lane L7 part 2e named `~/aicc-app-e2e-<run>` (its first
 * dispatch: E2's tab never started on a drive path).
 */
/** A mutation run's faults (lane L7 part 2f), each by name: empty except in
 *  a mutation run's own commit, undone by the next. `folder-elsewhere`: on
 *  Windows the configs name the account's profile folder in place of the
 *  run's folder with a space, so E2 must see its tab start somewhere else. */
const MUTANTS: ReadonlySet<string> = new Set<string>([])
const remoteFolder = (): string => IS_WIN ? (MUTANTS.has('folder-elsewhere') ? machineHome : FOLDER).split('\\').join('/') : FOLDER
const PC_MARK = `pc-${RUN}`
/** Windows: the System32 programs this file runs (the runner's own). */
const SYSTEM_ROOT = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
const POWERSHELL = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const REG = path.join(SYSTEM_ROOT, 'System32', 'reg.exe')
/** Windows: the machine's ssh shell (its OpenSSH DefaultShell, none: cmd.exe), read in beforeAll; what is typed there is in its words. */
let winShell: 'cmd' | 'powershell' | 'pwsh' = 'cmd'
/**
 * Windows: the app's user-data folder of every start after the first, one for
 * all of them, as a user's own starts share theirs. It is NOT what keeps the
 * DPAPI-protected key: Electron keeps Local State in the session data folder
 * (the app sets it under the run's root, so every start shares it whatever its
 * user-data folder is; runs 47655196861 and 47657288154 read the key there, and
 * the earlier read in the user-data folder found no file). Kept as harmless:
 * it matches how a user's starts are.
 */
const WIN_RELAUNCH_USER_DATA = 'electron-userdata-relaunched'

const KEY = { id: 'cfg-e2e-app-key', label: 'E2E key' }
const POST = { id: 'cfg-e2e-app-post', label: 'E2E post-connect' }
/** E3c (2.1.3-beta.42, lane REACH41, PR 3): a second SSH Persistent tab, whose session is ended while its machine is out, so the key tab's program (the later cases use it) is left alone. */
const GONE = { id: 'cfg-e2e-app-gone', label: 'E2E ended meanwhile' }
/** E20 (2.1.3-beta.42, lane MACP41, stage 3): a Claude Code config on the machine whose post-connect command makes the fake CLI draw Claude Code's prompt box, so the app's paste route reads it ready. */
const PICTURE = { id: 'cfg-e2e-app-picture', label: 'E2E picture' }
/** E22 (2.1.3-beta.44): two Claude Code configs on the machine: one with New conversation each time, and its control without. */
const EACH = { id: 'cfgE2eAppEach', label: 'E2E each time' }
const SAME = { id: 'cfgE2eAppSame', label: 'E2E carried on' }
// Of the app's own id shape (plain letters and digits): the credentials door takes no other key (src/main/credential-key.ts).
const PASSWORD = { id: 'cfgE2eAppPassword', label: 'E2E password' }
/** E8 (lane L7 part 2g): a Terminal only config whose folder holds `&`, which the spawn's door refuses. */
const AMPERSAND = { id: 'cfgE2eAppAmpersand', label: 'E2E ampersand folder' }
/** E9 (lane L7 part 2g, Windows): a Terminal only config on the key port, opened once the machine is removed (from 2.1.3-beta.45 its start asks to set the machine up, and nothing starts). */
const USUAL = { id: 'cfgE2eAppUsual', label: 'E2E usual path' }
/** E16 (2.1.3-beta.31, lane L16.6): a Claude Code config whose extra CLI
 *  arguments are the owner's form, a development channel. */
const CHANNEL = { id: 'cfgE2eAppChannel', label: 'E2E channel' }
const CHANNEL_WORDS = ['--dangerously-load-development-channels', 'server:aicc-e2e-channel'] as const
/** E18 (Command buttons v1, PR 2): two Global command buttons, seeded. The
 *  first carries a secret and runs on This computer; the second runs on the
 *  session's machine (no place: the session's, as a partner button always ran).
 *  Ids of the app's own shape (the secret's key and variable are made of them). */
const HERE_BUTTON = { id: `cbE2eHere${RUN}`, label: 'E2E here' }
const MACHINE_BUTTON = { id: `cbE2eMachine${RUN}`, label: 'E2E machine' }
/** E18: the here button's secret, saved by E17 before this computer's partner starts. */
const HERE_SECRET = `hs${RUN}`
/** E13: the label of the config made in the config editor (its id is the app's). */
const DIALOG_LABEL = 'E2E dialog drive path'
/** E13, Windows: the folder that config names, a drive path under the account's profile folder (a name
 *  with a space) to a folder whose name holds an apostrophe; set and made in beforeAll. */
let DIALOG_FOLDER = ''
/** E8: the door's sentence for a folder holding `&` (shared/remote-names.ts remoteFolderRefusal), for the system the config names. */
const AMPERSAND_REFUSED = IS_WIN
  ? 'The remote directory cannot hold & (U+0026): it takes letters, digits, spaces, an apostrophe, . _ - ~ / \\ and a drive such as C:\\ at its start only.'
  : 'The remote directory cannot hold & (U+0026): it takes letters, digits, spaces, an apostrophe and . _ - ~ / only.'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this spec needs it (see the file's header)`)
  return v
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** `p`, or a clear error when it gives no answer within `ms` (on a Mac, a Keychain question no one can answer here would hold it). */
const within = <T>(ms: number, p: Promise<T>, what: string): Promise<T> =>
  Promise.race([p, sleep(ms).then((): never => { throw new Error(`${what}: no answer within ${ms} ms (on a Mac, the Keychain may be asking a question no one can answer here)`) })])

// --- readings ---
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }
/** What the app's main process printed (its log lines), in order. */
const mainLines: string[] = []
/** The password, once read; kept out of every reading. */
let password = ''
/** Chromium's own lines on Electron's storage (Linux: the relaunched app logs them), in order. */
const storageLines: string[] = []

/** Write the readings; whether the password was found in them or in a main-process line (then nothing of them is written). */
function writeReadings(): boolean {
  const lines = mainLines.filter((l) => /\[(remote-helper|remote-machines|askpass)\]|session helper|askpass/i.test(l)).slice(-400)
  const text = JSON.stringify({ readings, mainLines: lines }, null, 2)
  const leaked = password !== '' && (text.includes(password) || mainLines.some((l) => l.includes(password)))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'app-machine-readings.json'), leaked ? '{"leaked":true}' : text)
  }
  return leaked
}

// --- the machine (this runner) ---
type Hosts = { host: string; user: string; port: number }
let hosts: Hosts
/** Windows: the set-up's hosts file (tests/live/windows-host-setup.ps1), of which the WIN_ACCOUNT account is the machine's. */
type WindowsHosts = { host: string; port: number; passwordPort: number; accounts: Array<{ role: string; user: string; sid: string; key: string; passwordFile: string | null }> }
/** The password-only sshd's port: the job's (Linux, macOS), or on Windows the set-up's. */
let passwordPort = ''
/** Windows: the password file of the account the password-only port signs in. */
let winPasswordFile = ''
/** Windows: this runner's ssh config as found, put back after the run (null: there was none). */
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')
let sshConfigAsFound: Buffer | null | undefined

/** Windows: a profile folder by its account's SID, from the machine's own profile list. */
function profileOf(sid: string): string {
  const r = spawnSync(REG, ['query', `HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList\\${sid}`, '/v', 'ProfileImagePath'], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
  const raw = /ProfileImagePath\s+REG_\w+\s+(.+)$/m.exec(String(r.stdout ?? ''))?.[1]?.trim()
  const p = raw?.replace(/%([^%]+)%/g, (all, v: string) => process.env[v] ?? all)
  if (!p || !path.win32.isAbsolute(p) || !fs.existsSync(p)) throw new Error(`the ${WIN_ACCOUNT} account has no profile folder this runner reads (${JSON.stringify(raw ?? null)}): it has not signed in yet`)
  return p
}

/** Windows: the machine's ssh shell, as its OpenSSH DefaultShell names it (none: cmd.exe). */
function readWindowsShell(): 'cmd' | 'powershell' | 'pwsh' {
  const r = spawnSync(REG, ['query', 'HKLM\\SOFTWARE\\OpenSSH', '/v', 'DefaultShell'], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
  const p = r.status === 0 ? /DefaultShell\s+REG_\w+\s+(.+)$/m.exec(String(r.stdout ?? ''))?.[1]?.trim() ?? null : null
  note('ssh-shell', p ?? 'none (cmd.exe)')
  if (p === null || /\\cmd\.exe$/i.test(p)) return 'cmd'
  if (/\\powershell\.exe$/i.test(p)) return 'powershell'
  if (/\\pwsh\.exe$/i.test(p)) return 'pwsh'
  throw new Error(`the machine's ssh shell is ${p}: this run's post-connect command is written for cmd.exe and the PowerShells only (the live file's E13 round runs Git Bash's), so it needs one of them`)
}

/**
 * What is typed into a shell on the machine, in its words: the POSIX shell's, or the Windows ssh shell's.
 * Run so far on Windows: the cmd.exe words only (the windows-x64 runner's ssh shell; the standard account, the space-name one from lane L7 part 2f).
 * The PowerShell and pwsh words below have never run, green or red.
 */
const SAY = {
  /** E5's post-connect command: the run's mark exported for the CLI after it. */
  postConnect: (): string => !IS_WIN ? `export AICC_APP_PC=${PC_MARK}` : winShell === 'cmd' ? `set "AICC_APP_PC=${PC_MARK}"` : `$env:AICC_APP_PC = '${PC_MARK}'`,
  /** E20's post-connect command: the fake CLI as Claude Code, which draws the prompt box and footer src/shared/claude-screen.ts reads. */
  fakeClaude: (): string => !IS_WIN ? 'export AICC_FAKE_CLI_AS=claude' : winShell === 'cmd' ? 'set "AICC_FAKE_CLI_AS=claude"' : "$env:AICC_FAKE_CLI_AS = 'claude'",
  /** E6: the partner's folder (and on POSIX a sum, so the typed line is not the answer). */
  partner: (): string => !IS_WIN ? 'echo "PARTNER:$((6*7)):$(pwd -P)"' : winShell === 'cmd' ? 'echo PARTNER:%CD%' : "Write-Output ('PARTNER:' + (Get-Location).Path)",
  /** E17: this computer's partner of the tab, in this computer's shell (a local tab's: Windows PowerShell on Windows, the login shell elsewhere): the account and the folder. */
  here: (): string => !IS_WIN ? 'echo "HERE:$((6*7)):$(id -un):$(pwd -P)"' : "Write-Output ('HERE:' + $env:USERNAME + ':' + (Get-Location).Path)",
  /** E18: the machine button's line, in the machine's partner: its folder (and on POSIX a sum). */
  machine: (): string => !IS_WIN ? 'echo "MACHINE:$((6*7)):$(pwd -P)"' : winShell === 'cmd' ? 'echo MACHINE:%CD%' : "Write-Output ('MACHINE:' + (Get-Location).Path)",
  /** E18: the here button's secret variable, read in the machine's partner (cmd leaves an unset one as typed). */
  secretOnMachine: (name: string): string => !IS_WIN ? `echo "MSECRET:\${${name}}:END"` : winShell === 'cmd' ? `echo MSECRET:%${name}%:END` : `Write-Output ('MSECRET:' + $env:${name} + ':END')`,
  /** The password case's Terminal only tab: a sum on POSIX, the account's name on Windows. */
  password: (): string => !IS_WIN ? 'echo "PW:$((6*7))"' : winShell === 'cmd' ? 'echo PW:%USERNAME%' : "Write-Output ('PW:' + $env:USERNAME)",
}

/** Windows: every process as JSON (its id, its parent's, its command line), for processes() and processesAsync() (a start's readings, launchWatch). */
const PROCESS_LIST_PS = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; ConvertTo-Json -Compress -Depth 2 -InputObject @(Get-CimInstance -ClassName Win32_Process | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; args = [string]$_.CommandLine } })"

/** Every process on this runner: its id, its parent's and its command line, whole (on Windows through WMI, every account's: the runner's account is an administrator). */
function processes(): Array<{ pid: number; ppid: number; args: string }> {
  if (IS_WIN) {
    const read = PROCESS_LIST_PS
    const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', read], { encoding: 'utf8', timeout: 60_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
    let got: unknown
    try { got = JSON.parse(String(r.stdout ?? '')) } catch { throw new Error(`the process list did not read (exit ${r.status}): ${String(r.stderr ?? '').slice(0, 300)}`) }
    return (Array.isArray(got) ? got : [got]).map((p) => ({ pid: Number((p as { pid: unknown }).pid), ppid: Number((p as { ppid: unknown }).ppid), args: String((p as { args: unknown }).args ?? '') }))
  }
  const r = spawnSync('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'args='], { encoding: 'utf8', timeout: 15_000 })
  return String(r.stdout ?? '').split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), args: m[3] }))
}

/** Whether a command line holds `word` as one word of its own. */
const hasWord = (args: string, word: string): boolean => new RegExp(`(^|[\\s"])${escape(word)}([\\s"]|$)`).test(args)

/** Windows: the script a command line's `-EncodedCommand` carries (the plan's C1 wrapper), as text; '' for none. */
function encodedScript(args: string): string {
  const b64 = /-EncodedCommand\s+"?([A-Za-z0-9+/=]+)/.exec(args)?.[1]
  return b64 ? Buffer.from(b64, 'base64').toString('utf16le') : ''
}

/** Windows: whether a command line is an ssh's (the program's own name, with or without its path or quotes). */
const isSshLine = (args: string): boolean => /(^|[\\/"\s])ssh(\.exe)?("|\s|$)/i.test(args)
/** Windows: what a C1 script names of itself: its helper mode (`$g='<mode>'`) and its session value (`$X = '<id>'`). */
function scriptNames(args: string): { mode: string | null; session: string | null } {
  const text = encodedScript(args)
  return { mode: /\$g='([a-z-]+)'/.exec(text)?.[1] ?? null, session: /\$X = '([^']+)'/.exec(text)?.[1] ?? null }
}
/** Windows: the last bridge search's reading (every ssh on this computer, how far under the app's main process, what its script names). */
let bridgeReading: unknown = null

/** The ssh this computer runs for a helper session's bridge: a child of the app's main process (on Windows, under it, the C1 wrapper's bridge script for that session). */
function bridgeSsh(appPid: number, helperSid: string): Array<{ pid: number; args: string }> {
  if (IS_WIN) {
    const all = processes()
    const parent = new Map(all.map((p) => [p.pid, p.ppid]))
    /** How many steps up from `pid` the app's main process is (1: its child), looking 4 up; 0 for none. */
    const under = (pid: number): number => {
      let at = pid
      for (let step = 1; step <= 4; step++) {
        const up = parent.get(at)
        if (up === undefined || up === 0) return 0
        if (up === appPid) return step
        at = up
      }
      return 0
    }
    const found = all.filter((p) => under(p.pid) > 0 && isSshLine(p.args) && scriptNames(p.args).mode === 'bridge' && scriptNames(p.args).session === helperSid)
    const program = new Map(all.map((p) => [p.pid, /([^\\/"\s]+\.exe)/i.exec(p.args)?.[1] ?? '?']))
    /** The programs between the app's main process and `pid`, the nearest the app first. */
    const between = (pid: number): string[] => {
      const names: string[] = []
      for (let at = parent.get(pid); at !== undefined && at !== appPid && names.length < 4; at = parent.get(at)) names.unshift(program.get(at) ?? '?')
      return names
    }
    bridgeReading = {
      appPid,
      found: found.map((p) => ({ pid: p.pid, under: under(p.pid), between: between(p.pid) })),
      ssh: all.filter((p) => isSshLine(p.args)).map((p) => ({ pid: p.pid, ppid: p.ppid, under: under(p.pid), ...scriptNames(p.args), args: p.args.replace(/-EncodedCommand\s+"?[A-Za-z0-9+/=]+/, '-EncodedCommand <script>').slice(0, 240) })),
    }
    return found
  }
  return processes().filter((p) => p.ppid === appPid && /(^|\/)ssh\s/.test(p.args) && p.args.includes(' bridge --store ') && p.args.trimEnd().endsWith(` ${helperSid}`))
}

/** The device folder `did` in the home `home`: ~/.aicc/<did>, or on Windows <profile>\AppData\Local\aicc\<did>. */
const deviceFolder = (home: string, did: string): string => IS_WIN ? path.join(home, 'AppData', 'Local', 'aicc', did) : path.join(home, '.aicc', did)

/** The helper's processes on the machine for device `did` (they run from its folder). */
const helperProcessesOf = (did: string) => processes().filter((p) => p.args.includes(IS_WIN ? `\\aicc\\${did}\\` : `.aicc/${did}`))

/** The account the password-only sshd signs in: the hosts file's, or on macOS the job's throwaway one. */
let passwordUser = ''
/** macOS: what the first start, which keeps Playwright's --use-mock-keychain, read of its storage, and whether it left an item in the run's keychain. */
let keychainControl: (Awaited<ReturnType<typeof storageOf>> & { item: ReturnType<typeof storageKeyItem> }) | null = null

/** Whether the device folder `did` is in `user`'s home on this runner; another account's is read as that account. */
function deviceFolderThere(user: string, did: string): boolean {
  // Windows: the password-only port signs in the machine's own account (WIN_ACCOUNT), whose profile this runner's administrator reads.
  if (IS_WIN || user === os.userInfo().username) return fs.existsSync(deviceFolder(machineHome, did))
  const r = spawnSync('sudo', ['-n', '-H', '-u', user, 'sh', '-c', 'if [ -d "$HOME/.aicc/$1" ]; then echo THERE; else echo GONE; fi', 'sh', did], { encoding: 'utf8', timeout: 30_000 })
  const said = String(r.stdout ?? '').trim()
  if (said !== 'THERE' && said !== 'GONE') throw new Error(`the device folder of ${user} could not be read: ${String(r.stderr ?? '').slice(0, 300)}`)
  return said === 'THERE'
}

// --- the Keychain (macOS) ---
/** `security` as this runner's account runs it, or with `home` as HOME (as the app, whose home is a folder of the run's, runs it). */
function security(args: string[], home?: string): { status: number | null; out: string } {
  // With `home`, only what `security` needs: none of the runner's environment besides (e2e-isolated-env.test.ts).
  const env = home ? { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home, USER: os.userInfo().username, LOGNAME: os.userInfo().username } : process.env
  const r = spawnSync('/usr/bin/security', args, { encoding: 'utf8', timeout: 30_000, env })
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}

/** The keychain paths a `security list-keychains` or `default-keychain` answer names, in order. */
const keychainPaths = (out: string): string[] => [...out.matchAll(/"([^"]+)"/g)].map((m) => m[1])

/** The keychain set-up `home` gives a program run with it as HOME: its default keychain and its search list. */
const keychainsOf = (home?: string) => ({
  default: keychainPaths(security(['default-keychain', '-d', 'user'], home).out)[0] ?? null,
  list: keychainPaths(security(['list-keychains', '-d', 'user'], home).out),
})

/**
 * Give the app's own home the keychain set-up the job gave the account: the
 * run's keychain its default and the only one in its search list. The app's
 * HOME is a folder of the run's (isolated-env.ts), where nothing names a
 * keychain: the macos-arm64 run showed that such a HOME starts with an empty
 * keychain list (app-home-keychain.was = []) while the account's own list
 * already held the run's keychain, so the app's home must be given it here.
 * Before the first start, so no start of the app finds no default keychain.
 */
function useRunKeychain(home: string): { was: string[]; now: { default: string | null; list: string[] } } {
  for (const d of [['Library', 'Preferences'], ['Library', 'Keychains']]) fs.mkdirSync(path.join(home, ...d), { recursive: true })
  const was = keychainsOf(home).list
  const said = [
    security(['list-keychains', '-d', 'user', '-s', KEYCHAIN], home),
    security(['default-keychain', '-d', 'user', '-s', KEYCHAIN], home),
  ]
  const now = keychainsOf(home)
  if (said.some((r) => r.status !== 0) || now.default !== KEYCHAIN || now.list.join('\n') !== KEYCHAIN) {
    throw new Error(`the app's home was not given the run's keychain as its default and only keychain: ${JSON.stringify({ was, now, said: said.map((r) => r.out.slice(0, 200)) })}`)
  }
  return { was, now }
}

type KeychainItem = { found: boolean; keychain?: string; service?: string; account?: string; status: number | null }

/** The run's keychain's item for `service`, read by `security find-generic-password` without -g or -w: its account, never its secret. */
function keychainItem(service: string): KeychainItem {
  const r = security(['find-generic-password', '-s', service, KEYCHAIN])
  if (r.status !== 0) return { found: false, status: r.status }
  const attr = (k: string) => new RegExp(`"${k}"<blob>="([^"]*)"`).exec(r.out)?.[1]
  return { found: true, status: 0, keychain: /^keychain: "([^"]+)"/m.exec(r.out)?.[1], service: attr('svce'), account: attr('acct') }
}

/** Each item the run's keychain holds, as its service and account only (`security dump-keychain` without -d reads no secret). */
function keychainItems(): Array<{ service: string; account: string }> {
  const out = security(['dump-keychain', KEYCHAIN]).out
  return out.split(/^keychain: /m).slice(1).map((item) => {
    const attr = (k: string) => new RegExp(`"${k}"<blob>="([^"]*)"`).exec(item)?.[1] ?? '?'
    return { service: attr('svce'), account: attr('acct') }
  })
}

/**
 * The item of Electron's storage key in the run's keychain: "<the app's name>
 * Safe Storage", or, should Electron have named it under another name of the
 * app's, the one item there whose service ends so. Neither: not found.
 */
function storageKeyItem(appName: string): KeychainItem & { lookedFor: string } {
  const lookedFor = `${appName} Safe Storage`
  const named = keychainItem(lookedFor)
  if (named.found) return { ...named, lookedFor }
  const others = keychainItems().filter((i) => i.service.endsWith(' Safe Storage'))
  return { ...(others.length === 1 ? keychainItem(others[0].service) : named), lookedFor }
}

// --- the app ---
let dataDir = ''
let live: { app: ElectronApplication; page: Page } | null = null

function seed(dir: string): void {
  const config = path.join(dir, 'resources', 'CONFIG')
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(settingsFile, JSON.stringify({
    ...settings,
    // The DOM renderer, so the terminal's rows can be read.
    terminal: { ...((settings.terminal as Record<string, unknown> | undefined) ?? {}), gpuRendering: false },
    gpuDefaultOnMigrated: true,
  }, null, 2))
  // On Windows the config names its remote OS (plan C12): Add offers a config only the helpers of the system it names.
  const ssh = (port: number, extra: Record<string, unknown> = {}) => ({ host: hosts.host, port, username: hosts.user, remotePath: remoteFolder(), ...(IS_WIN ? { remoteOs: 'windows' } : {}), ...extra })
  const base = { workingDirectory: FOLDER, color: '#89b4fa', sessionType: 'ssh', provider: 'claude' }
  const configs: Array<Record<string, unknown>> = [
    // SSH Persistent (no `detachable`): kept by the helper until it is ended.
    { ...base, id: KEY.id, label: KEY.label, sshConfig: ssh(hosts.port) },
    // E3c: the same, a tab of its own.
    { ...base, id: GONE.id, label: GONE.label, sshConfig: ssh(hosts.port) },
    // SSH (detachable off), with a post-connect command (in the machine's ssh shell's words).
    { ...base, id: POST.id, label: POST.label, sshConfig: ssh(hosts.port, { detachable: false, postCommand: SAY.postConnect() }) },
    // E20 (lane MACP41, stage 3): SSH (detachable off), the fake CLI drawn as Claude Code by its post-connect command.
    { ...base, id: PICTURE.id, label: PICTURE.label, sshConfig: ssh(hosts.port, { detachable: false, postCommand: SAY.fakeClaude() }) },
    // E22: SSH (detachable off), the fake CLI as Claude Code; the first starts a new conversation each time.
    { ...base, id: EACH.id, label: EACH.label, alwaysNewConversation: true, sshConfig: ssh(hosts.port, { detachable: false, postCommand: SAY.fakeClaude() }) },
    { ...base, id: SAME.id, label: SAME.label, sshConfig: ssh(hosts.port, { detachable: false, postCommand: SAY.fakeClaude() }) },
    // E8 (lane L7 part 2g): the run's folder with `&x` after it, which the spawn's door refuses.
    { ...base, id: AMPERSAND.id, label: AMPERSAND.label, shellOnly: true, sshConfig: ssh(hosts.port, { detachable: false, remotePath: `${remoteFolder()}&x` }) },
    // E9 (lane L7 part 2g): a Terminal only tab on the key port, the machine's account.
    { ...base, id: USUAL.id, label: USUAL.label, shellOnly: true, sshConfig: ssh(hosts.port, { detachable: false }) },
    // E16 (lane L16.6): SSH (detachable off), its extra CLI arguments a development channel.
    { ...base, id: CHANNEL.id, label: CHANNEL.label, sshConfig: ssh(hosts.port, { detachable: false }), claudeOptions: { extraArgs: CHANNEL_WORDS.join(' ') } },
  ]
  // Linux, macOS and Windows: a Terminal only config on the password-only sshd, its password saved by the app (below).
  if (SAVED_PASSWORD_CASE) configs.push({ ...base, id: PASSWORD.id, label: PASSWORD.label, shellOnly: true, sshConfig: ssh(Number(passwordPort), { username: passwordUser, detachable: false, hasPassword: true }) })
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify(configs, null, 2))
  // E18: the two Global command buttons; this computer's runs `echo` with its
  // secret, the machine's prints its folder. The upgrade review is marked done.
  const buttons = [
    { id: HERE_BUTTON.id, label: HERE_BUTTON.label, scope: 'global', kind: 'shell', target: 'partner', place: 'here', prompt: 'echo', defaultArgs: ['HSECRET:{secret}:END'], hasSecretArg: true, color: '#A6E3A1', order: 0 },
    { id: MACHINE_BUTTON.id, label: MACHINE_BUTTON.label, scope: 'global', kind: 'shell', target: 'partner', prompt: SAY.machine(), color: '#89DCEB', order: 1 },
  ]
  fs.writeFileSync(path.join(config, 'commands.json'), JSON.stringify(buttons, null, 2))
  fs.writeFileSync(path.join(config, 'command-bar-ui.json'), JSON.stringify({ upgradeReviewVersion: 1 }, null, 2))
  // macOS: the app's own home names the run's keychain as its default, as the account does for the run.
  if (IS_MAC) note('app-home-keychain', useRunKeychain(isolatedHomeDir(dir)))
}

function watch(app: ElectronApplication): void {
  app.on('console', (m) => { mainLines.push(withoutFields(m.text())) })
  // Chromium's lines on its storage back end (Linux, where the relaunch turns its log on).
  app.process().stderr?.on('data', (b: Buffer) => {
    for (const l of String(b).split('\n')) if (/os_crypt|OSCrypt|key_storage|[Ll]ibsecret|[Kk]eyring/.test(l)) storageLines.push(l.trim().slice(0, 300))
  })
}

/** Electron's storage as a bare Electron reads it here (fact F21's probe), under `env`: the control for the app's own reading. */
function probeStorage(env: Record<string, string | undefined>, sandbox: boolean): string {
  const bin = path.resolve(__dirname, '../../node_modules/electron/dist/electron')
  const probe = path.resolve(__dirname, '../live/remote-host-facts-safe-storage.cjs')
  const r = spawnSync(bin, [...(sandbox ? [] : ['--no-sandbox']), probe], { env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 60_000, input: '' })
  const line = String(r.stdout ?? '').split('\n').find((l) => l.startsWith('AICC-F21 '))
  return line ? line.slice('AICC-F21 '.length) : `no reading (status ${r.status}${r.error ? `, ${r.error.message}` : ''}): ${String(r.stderr ?? '').trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`
}

/**
 * Electron's storage as the app's main process sees it: whether it can
 * encrypt, the back end it chose (Linux only), whether a made-up value comes
 * back from a round trip, the app's name (its Keychain item's name on macOS),
 * and whether Playwright's --use-mock-keychain is on its command line. On
 * macOS the first use reads the Keychain, or adds the item there.
 */
async function storageOf(app: ElectronApplication) {
  return within(30_000, app.evaluate(({ app: a, safeStorage }) => {
    const available = safeStorage.isEncryptionAvailable()
    let backend: string | null = null
    try { backend = safeStorage.getSelectedStorageBackend() } catch { backend = null }
    let roundTrip = false
    try { roundTrip = available && safeStorage.decryptString(safeStorage.encryptString('aicc-e2e')) === 'aicc-e2e' } catch { roundTrip = false }
    return { available, backend, roundTrip, name: a.getName(), mockKeychain: a.commandLine.hasSwitch('use-mock-keychain') }
  }), "Electron's storage")
}

/**
 * Windows: the key of Electron's storage as Chromium keeps it there, in a
 * Local State file (`os_crypt.encrypted_key`: base64 of a prefix naming what
 * protects it, then the protected key): the first of `folders` (each a name
 * for messages and the folder) whose Local State names one, and that prefix,
 * never the key.
 */
function localStateKey(folders: ReadonlyArray<readonly [string, string]>): { found: true; folder: string; protectedBy: string } | { found: false; why: string } {
  const why: string[] = []
  for (const [name, folder] of folders) {
    let state: { os_crypt?: { encrypted_key?: unknown } }
    try { state = JSON.parse(fs.readFileSync(path.join(folder, 'Local State'), 'utf8')) } catch (err) { why.push(`the ${name} folder's did not read (${(err as NodeJS.ErrnoException).code ?? (err as Error).message.slice(0, 80)})`); continue }
    const b64 = state.os_crypt?.encrypted_key
    if (typeof b64 !== 'string' || b64 === '') { why.push(`the ${name} folder's names no os_crypt.encrypted_key`); continue }
    return { found: true, folder: name, protectedBy: /^[A-Za-z0-9]+/.exec(Buffer.from(b64, 'base64').subarray(0, 8).toString('latin1'))?.[0] ?? 'an unnamed prefix' }
  }
  return { found: false, why: why.join('; ') || 'no folder to read' }
}

/** Open the app again at the same data dir (a fresh Electron user-data dir, on Windows the one every relaunch takes; the app's own data is in the data dir). */
async function relaunch(tag: string): Promise<{ app: ElectronApplication; page: Page }> {
  // On Linux, Chromium's log on for its storage lines (which back end it tried, and why it gave one up).
  // On Linux and macOS the storage chosen as a user's start chooses it: Playwright's loader (its own `-r`,
  // first) appends --password-store=basic and --use-mock-keychain, and helpers/keep-store-choice.cjs, the
  // next `-r`, takes them away (--use-mock-keychain on macOS, where it would keep the app off the Keychain).
  const keep = SAVED_PASSWORD_CASE ? ['-r', KEEP_STORE_CHOICE] : []
  const log = IS_LINUX ? ['--vmodule=key_storage*=1,libsecret*=1,os_crypt*=1'] : []
  // On Windows every start after the first takes one user-data folder, as a user's starts share theirs (the DPAPI key is in the session data folder's Local State, which every start shares: see WIN_RELAUNCH_USER_DATA).
  const userData = path.join(dataDir, IS_WIN ? WIN_RELAUNCH_USER_DATA : `electron-userdata-${tag}`)
  const app = await electron.launch({ args: [...keep, APP_PATH, ...log, `--user-data-dir=${userData}`], env: isolatedLaunchEnv(dataDir, IS_LINUX ? { ELECTRON_ENABLE_LOGGING: '1' } : {}) })
  watch(app)
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('[data-tour="new-config"]', { timeout: 30_000 })
  return { app, page }
}

/** Tree-kill an app that did not quit by itself. */
function hardKill(app: ElectronApplication | undefined): void {
  let pid: number | undefined
  try { pid = app?.process().pid } catch { return }
  if (!pid) return
  // Windows has no process groups: its tree by taskkill.
  if (IS_WIN) { spawnSync(path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 30_000 }); return }
  try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
}

/** Quit the app as a user does with no tab open (it asks nothing then), and wait until its process has ended. */
async function quitWithNoTabs(what: string): Promise<void> {
  const app = live!.app
  const page = live!.page
  const exited = new Promise<number | null>((resolve) => app.process().once('exit', (code) => resolve(code)))
  await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0) })
  const code = await Promise.race([exited, sleep(60_000).then(() => 'timeout' as const)])
  note(`${what}-quit`, { exit: code })
  if (code === 'timeout') {
    const asked = await page.locator('[data-testid="close-dialog-save"]').isVisible().catch(() => false)
    hardKill(app)
    live = null
    throw new Error(`${what}: the app did not quit within 60 s${asked ? '; it asked about open tabs, and none was open' : ''}`)
  }
  live = null
}

const pageOf = (): Page => { if (!live) throw new Error('the app is not running'); return live.page }
const appPid = (): number => { const pid = live?.app.process().pid; if (!pid) throw new Error('the app has no process'); return pid }

async function openPage(page: Page, view: string): Promise<void> {
  await page.locator(`aside [data-tour="nav-${view}"]`).click()
  await expect(page.locator(`[data-testid="page-tab"][data-page="${view}"][aria-current="page"]`)).toBeVisible({ timeout: 10_000 })
}

/** Bring a session's tab to the front from the sidebar's Running tab, and give its id. */
async function openSession(page: Page, label: string): Promise<string> {
  await page.locator('[data-testid="panel-tab-running"]').click()
  const card = page.locator('.session-card').filter({ hasText: label }).first()
  await expect(card, `no session card for ${label} in the Running tab`).toBeVisible({ timeout: 30_000 })
  await card.click()
  const active = page.locator('[data-terminal-active]')
  await expect(active).toHaveCount(1, { timeout: 15_000 })
  const id = await active.getAttribute('data-terminal-session')
  if (!id) throw new Error('the active terminal names no session')
  return id
}

/** Launch a saved config from the sidebar's Saved tab, as a user does: the
 *  row is its start (2.1.3-beta.33 lane SB, the sidebar mockup v8). */
async function launchConfig(page: Page, label: string): Promise<string> {
  await page.locator('[data-testid="panel-tab-saved"]').click()
  const row = page.locator('[data-testid="config-row"]').filter({ hasText: label }).first()
  await expect(row, `no saved config row for ${label}`).toBeVisible({ timeout: 15_000 })
  // The row's name for a reader is its start, also on a row whose last start failed (its tooltip then says "Not started").
  const say = await row.getAttribute('aria-label')
  if (say !== `Start ${label}`) throw new Error(`${label} cannot be launched: ${say}`)
  await row.press('Enter')
  return openSession(page, label)
}

/** A terminal's rows as text, by its PTY id. */
async function screenOf(page: Page, ptyId: string): Promise<string> {
  const rows = await page.evaluate((id) => Array.from(document.querySelectorAll(`[data-terminal-session="${id}"] .xterm-rows > div`))
    .map((row) => (row.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\s+$/, '')), ptyId)
  return rows.join('\n')
}

/** 2.1.3-beta.42 (REACH41, PR 3): the word on tab `ptyId`'s toast, or '' where it shows none. */
async function tabWord(page: Page, ptyId: string): Promise<string> {
  const word = page.locator(`[data-testid="tab-toast-anchor"][data-session="${ptyId}"] [data-testid="tab-toast-text"]`).first()
  return ((await word.textContent({ timeout: 1_000 }).catch(() => null)) ?? '').trim()
}

/** Type into a session as its terminal does (the renderer's own pty write). */
async function type(page: Page, ptyId: string, data: string): Promise<void> {
  await page.evaluate(([id, d]) => {
    (window as unknown as { electronAPI: { pty: { write: (id: string, data: string) => void } } }).electronAPI.pty.write(id, d)
  }, [ptyId, data] as const)
}

/** Wait until the terminal `ptyId` shows `want`; on a timeout, the error carries its last rows. */
async function shows(page: Page, ptyId: string, want: string | RegExp, what: string, ms = 30_000): Promise<string> {
  const until = Date.now() + ms
  let screen = ''
  while (Date.now() < until) {
    screen = await screenOf(page, ptyId)
    if (typeof want === 'string' ? screen.includes(want) : want.test(screen)) return screen
    await sleep(250)
  }
  note(`screen-${what}`, screen.split('\n').filter((l) => l.trim()).slice(-30))
  throw new Error(`${what}: the terminal did not show ${String(want)} within ${ms} ms; its rows:\n${screen.split('\n').filter((l) => l.trim()).slice(-30).join('\n')}`)
}

/** The approved Command buttons v1 shots' two sizes, 1600 by 1000 and 1280 by 720 (the viewport emulated: the runner's screen
 *  may be smaller), `fn` run at each; then the window's own size again, so the checks after it see what they saw before. */
async function atShotSizes(page: Page, fn: (width: number) => Promise<void>): Promise<void> {
  const own = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  try {
    for (const [width, height] of [[1600, 1000], [1280, 720]] as const) {
      let emulated = true
      try { await page.setViewportSize({ width, height }) } catch { emulated = false }
      await sleep(600)
      const drawn = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
      note(`shot-size-${width}`, { asked: { width, height }, emulated, drawn, own })
      await fn(width)
    }
  } finally {
    try { await page.setViewportSize(own) } catch { /* never emulated */ }
    await sleep(600)
  }
}

/** At rest for a shot: the pointer off everything, and every motion inside `selector` over (a tool's colour going back once
 *  its partner left view: the first command-row-far.png caught the Partner tool half green). An endless one is not waited
 *  for, and nothing waits past 3 s. */
async function atRest(page: Page, selector: string): Promise<void> {
  await page.mouse.move(1, 1)
  await sleep(300)
  await page.locator(selector).first().evaluate((el) => Promise.race([
    Promise.all(el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => undefined))),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]))
}

/** The main process's line for tab `ptyId`'s start, among its lines from `from` on: through the session helper (its session id), or the reason it was not. */
async function routeOf(ptyId: string, from = 0, ms = 60_000): Promise<{ line: string; helperSid: string }> {
  const esc = ptyId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const through = new RegExp(`\\[remote-helper\\] ${esc}: .*through the session helper on .*, session ([A-Za-z0-9_.-]+)`)
  const not = new RegExp(`\\[remote-helper\\] ${esc}: (the usual SSH path|nothing started), because (.*)$`)
  const until = Date.now() + ms
  while (Date.now() < until) {
    for (const l of mainLines.slice(from)) {
      const m = through.exec(l)
      if (m) return { line: l, helperSid: m[1] }
      const n = not.exec(l)
      if (n) throw new Error(`${ptyId} did not start through the session helper: ${n[1]}, because ${n[2]}`)
    }
    await sleep(250)
  }
  throw new Error(`no line from the main process says how ${ptyId} started, within ${ms} ms; its remote lines:\n${remoteLines().slice(-20).join('\n')}`)
}

/** The main process's remote-helper lines (the post-connect command and the password are never among them). */
const remoteLines = () => mainLines.filter((l) => l.includes('[remote-helper]'))

/** Watch the Machines page's toast (2.1.3-beta.32, lane L6): every one it shows from now on, in order (each action's toast is a new line; data-ok says how it went). */
async function watchNotice(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { aiccNotices: Array<{ text: string; ok: boolean }>; aiccNoticeWatch?: MutationObserver }
    w.aiccNoticeWatch?.disconnect()
    w.aiccNotices = []
    const box = document.querySelector('[data-testid="machines-toast"]')
    if (!box) throw new Error('the Machines page has no toast')
    const watch = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of Array.from(r.addedNodes)) {
          if (n instanceof HTMLElement && n.hasAttribute('data-ok')) w.aiccNotices.push({ text: (n.textContent ?? '').trim(), ok: n.getAttribute('data-ok') === 'true' })
        }
      }
    })
    watch.observe(box, { childList: true })
    w.aiccNoticeWatch = watch
  })
}

/** The first toast the Machines page showed since watchNotice. */
async function nextNotice(page: Page, what: string, ms = 180_000): Promise<{ ok: boolean; text: string }> {
  const got = await page.waitForFunction(() => (window as unknown as { aiccNotices?: Array<{ text: string; ok: boolean }> }).aiccNotices?.[0] ?? null, null, { timeout: ms, polling: 250 })
    .catch(() => { throw new Error(`${what}: the Machines page said nothing within ${ms} ms`) })
  return (await got.jsonValue()) as { ok: boolean; text: string }
}

/** Add the machine of saved config `configId` on the Machines page, as a user does since 2.1.3-beta.32 (lane L6):
 *  Add a machine opens the Add panel in the right bar, Fill from config fills its address, user, port and
 *  sign-in from the saved config, Add connects and reads the machine, then Install answers its question. Its device id.
 *  With Password, `password` is typed in the Add panel's own password field (step L5.5), as a user does:
 *  Connect's first contact gives it to ssh through the askpass, so ssh's own question never comes up (a question that
 *  does fails the run); Add then keeps it under the new machine's id. */
async function addMachine(page: Page, configId: string, what: string, password?: string): Promise<string> {
  await openPage(page, 'machines')
  const section = page.locator('[data-testid="remote-machines"]')
  await expect(section, 'the Machines page has no other-machines section: the remote machines deps were not plugged in').toBeVisible({ timeout: 20_000 })
  const notAvailable = page.locator('[data-testid="remote-not-available"]')
  if (await notAvailable.count()) throw new Error(`the app cannot add a machine: ${await notAvailable.innerText()}`)
  const before = await page.locator('[data-testid="remote-machine"]').count()
  await page.locator('[data-testid="remote-add"]').click()
  const panel = page.locator('[data-testid="machines-bar"][data-mode="add-machine"]')
  await expect(panel, `${what}: the Add panel did not open`).toBeVisible({ timeout: 10_000 })
  // Fill from config lists the page's last read of the saved configs, made when the page came to the front: wait for
  // the read after the latest change (a password saved just now) before calling the config missing.
  const fill = panel.locator('[data-testid="machines-add-fill"]')
  const item = page.locator(`[data-testid="machines-add-fill-item"][data-config="${configId}"]`)
  await expect.poll(async () => {
    if (!(await page.locator('[data-testid="machines-add-fill-menu"]').count())) await fill.click()
    return item.count()
  }, { message: `${what}: Fill from config does not offer the saved config`, timeout: 20_000 }).toBe(1)
  await item.click()
  note(`${what}-fill`, { address: await panel.locator('[data-testid="machines-add-address"] [data-copy="data"]').textContent({ timeout: 5_000 }), password: await panel.locator('[data-testid="machines-add-sign-in-password"]').getAttribute('aria-pressed') })
  if (password !== undefined) {
    // Step L5.5: the Add panel's own password field, on the Password side (Fill from config chose it for this config).
    const field = panel.locator('[data-testid="machines-add-password"]')
    await expect(field, `${what}: the Add panel shows no password field`).toBeVisible({ timeout: 5_000 })
    await field.fill(password)
  }
  await panel.locator('[data-testid="machines-add-submit"]').click()
  const consent = page.locator('[data-testid="remote-consent"]')
  const refused = panel.locator('[data-testid="machines-add-reason"], [data-testid="machines-add-duplicate"]')
  if (password !== undefined) {
    const signIn = page.locator('[data-testid="remote-sign-in"]')
    await expect(consent.or(refused).or(signIn).first(), `${what}: Add said nothing and asked nothing within 120 s`).toBeVisible({ timeout: 120_000 })
    const asked = (await signIn.count()) > 0
    note(`${what}-sign-in-asked`, asked)
    // The password typed in the panel answers ssh's prompt: ssh's own question must not come up.
    if (asked) throw new Error(`${what}: ssh's own password question came up although the password was typed in the Add panel`)
  }
  await expect(consent.or(refused).first(), `${what}: Add said nothing within 120 s`).toBeVisible({ timeout: 120_000 })
  if (await refused.count()) throw new Error(`${what}: Add did not ask to install: ${(await refused.first().innerText()).replace(/\s+/g, ' ')}`)
  note(`${what}-question`, (await consent.locator('[data-testid="remote-consent-text"]').innerText()).split('\n').filter((l) => l.trim()))
  await watchNotice(page)
  await consent.locator('[data-testid="remote-consent-install"]').click()
  const said = await nextNotice(page, `${what}: Add`)
  note(`${what}-add`, said)
  expect(said.ok, `${what}: Add said: ${said.text}`).toBe(true)
  await expect(page.locator('[data-testid="remote-machine"]')).toHaveCount(before + 1, { timeout: 30_000 })
  // An Add that worked opens the new machine's bar: its card is the current one.
  const did = await page.locator('[data-testid="remote-machine"][aria-current="true"]').getAttribute('data-did', { timeout: 10_000 })
  if (!did || !/^[A-Za-z0-9_-]{8,}$/.test(did)) throw new Error(`${what}: the new card names no device id (${did})`)
  return did
}

const cardOf = (page: Page, did: string) => page.locator(`[data-testid="remote-machine"][data-did="${did}"]`)

/** Open machine `did`'s bar from its card (its name: the card's own buttons, Check and Rename, keep their clicks). */
async function openMachineBar(page: Page, did: string): Promise<void> {
  await cardOf(page, did).locator('[data-testid="remote-machine-name"]').click()
  await expect(cardOf(page, did)).toHaveAttribute('aria-current', 'true', { timeout: 10_000 })
  await expect(page.locator('[data-testid="machines-bar"][data-mode="machine"]')).toBeVisible({ timeout: 10_000 })
}

async function checkMachine(page: Page, did: string, what: string): Promise<void> {
  await openMachineBar(page, did)
  await watchNotice(page)
  await page.locator('[data-testid="machines-bar-check"]').click()
  const said = await nextNotice(page, `${what}: Check`)
  note(`${what}-check`, said)
  expect(said.ok, `${what}: Check said: ${said.text}`).toBe(true)
}

/**
 * 2.1.3-beta.37, lane MENU: watch a "..." menu open, so a menu that does not open, or closes itself, says why. From
 * before the click on its trigger (`testId`) until menuWatchStop, the page records, each with its time from the start
 * (ms) and its target (its data-testid, else its tag and classes): every scroll and resize the window hears (capture,
 * so a scroll of any element), every wheel, mousedown and click (with where the pointer was and where the trigger was),
 * each change of the trigger's aria-expanded, and the trigger or its menu coming and going. Once, a click on a freshly
 * opened bar's menu left no menu for 30 s (1 run in 89, cause not proven); menuEvidence writes these out on the next.
 */
async function menuWatch(page: Page, testId: string): Promise<void> {
  await page.evaluate((id) => {
    type Row = Record<string, unknown>
    const w = window as unknown as { aiccMenuWatch?: { rows: Row[]; stop: () => void } }
    w.aiccMenuWatch?.stop()
    const t0 = performance.now()
    const rows: Row[] = []
    const at = () => Math.round((performance.now() - t0) * 10) / 10
    const push = (row: Row) => { if (rows.length < 500) rows.push(row) }
    const name = (t: EventTarget | null): string => {
      if (t === window) return 'window'
      if (t === document) return 'document'
      if (!(t instanceof Element)) return String(t)
      const tid = t.getAttribute('data-testid')
      if (tid) return `[data-testid="${tid}"]`
      const cls = typeof t.className === 'string' ? t.className.trim().split(/\s+/).filter(Boolean).slice(0, 6).join('.') : ''
      return `${t.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`
    }
    const trigger = () => document.querySelector(`[data-testid="${id}"]`)
    const box = (el: Element | null) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }
    }
    const onEvent = (e: Event) => {
      const row: Row = { at: at(), type: e.type, target: name(e.target), trusted: e.isTrusted }
      if (e instanceof MouseEvent) { row.x = e.clientX; row.y = e.clientY; row.trigger = box(trigger()) }
      if (e.type === 'scroll') {
        if (e.target instanceof Element) { row.scrollTop = e.target.scrollTop; row.scrollLeft = e.target.scrollLeft } else row.scrollY = window.scrollY
      }
      push(row)
    }
    const capture = { capture: true, passive: true }
    window.addEventListener('scroll', onEvent, capture)
    window.addEventListener('resize', onEvent, capture)
    for (const type of ['wheel', 'mousedown', 'click'] as const) document.addEventListener(type, onEvent, capture)
    const sel = `[data-testid="${id}"], [data-testid="${id}-menu"]`
    const changes = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes') {
          if (r.target instanceof Element && r.target.getAttribute('data-testid') === id) push({ at: at(), type: 'aria-expanded', value: r.target.getAttribute('aria-expanded') })
          continue
        }
        for (const [type, nodes] of [['added', r.addedNodes], ['removed', r.removedNodes]] as const) {
          for (const n of Array.from(nodes)) {
            if (!(n instanceof Element)) continue
            for (const hit of n.matches(sel) ? [n] : Array.from(n.querySelectorAll(sel))) push({ at: at(), type, target: name(hit) })
          }
        }
      }
    })
    changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded'] })
    push({ at: 0, type: 'start', trigger: box(trigger()), expanded: trigger()?.getAttribute('aria-expanded') ?? null })
    w.aiccMenuWatch = {
      rows,
      stop: () => {
        window.removeEventListener('scroll', onEvent, { capture: true })
        window.removeEventListener('resize', onEvent, { capture: true })
        for (const type of ['wheel', 'mousedown', 'click'] as const) document.removeEventListener(type, onEvent, { capture: true })
        changes.disconnect()
      },
    }
  }, testId)
}

/** Stop menuWatch; what it recorded. */
async function menuWatchStop(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(() => {
    const w = window as unknown as { aiccMenuWatch?: { rows: Array<Record<string, unknown>>; stop: () => void } }
    const rows = w.aiccMenuWatch?.rows ?? []
    w.aiccMenuWatch?.stop()
    delete w.aiccMenuWatch
    return rows
  })
}

/**
 * 2.1.3-beta.37, lane MENU: a "..." menu that did not open, closed itself, or whose item stayed refused, written out
 * under OUT/menu-evidence/ as `<what>-*`: what menuWatch recorded and the page as it is now (the bar's data-mode, the
 * machine card's aria-current, the trigger's aria-expanded and box, the menu, the item and its reason, the focused
 * element) in events.json, a screenshot, and the page's DOM. Kept in the readings too. A reading that holds the run's
 * password is not written (as writeReadings). Its own failure is noted and never hides the check's.
 */
async function menuEvidence(page: Page, what: string, menu: { trigger: string; item: string; did: string }): Promise<void> {
  try {
    const events = await menuWatchStop(page).catch((e: unknown) => [{ type: 'unread', why: String(e) }])
    const now = await page.evaluate(({ trigger, item, did }) => {
      const one = (s: string) => document.querySelector(s)
      const box = (el: Element | null) => {
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }
      }
      const t = one(`[data-testid="${trigger}"]`)
      const m = one(`[data-testid="${trigger}-menu"]`)
      const i = one(`[data-testid="${trigger}-${item}"]`) as HTMLButtonElement | null
      const active = document.activeElement
      const tb = box(t)
      const over = tb ? document.elementFromPoint(tb.left + tb.width / 2, tb.top + tb.height / 2) : null
      return {
        bars: Array.from(document.querySelectorAll('[data-testid="machines-bar"]')).map((b) => b.getAttribute('data-mode')),
        cardCurrent: one(`[data-testid="remote-machine"][data-did="${did}"]`)?.getAttribute('aria-current') ?? null,
        triggers: document.querySelectorAll(`[data-testid="${trigger}"]`).length,
        triggerExpanded: t?.getAttribute('aria-expanded') ?? null,
        triggerBox: tb,
        // What a click on the trigger's middle would land on now (the trigger, or what covers it).
        atTrigger: over ? `${over.tagName.toLowerCase()}${over.getAttribute('data-testid') ? `[data-testid="${over.getAttribute('data-testid')}"]` : ''}` : null,
        menu: m !== null,
        menuBox: box(m),
        // Refused by aria-disabled since the one menu part (2.1.3-beta.38).
        item: i ? { disabled: i.disabled || i.getAttribute('aria-disabled') === 'true', why: one(`[data-testid="${trigger}-${item}-why"]`)?.textContent ?? null } : null,
        focused: active ? `${active.tagName.toLowerCase()}${active.getAttribute('data-testid') ? `[data-testid="${active.getAttribute('data-testid')}"]` : ''}` : null,
        window: { width: window.innerWidth, height: window.innerHeight, scrollY: window.scrollY },
      }
    }, menu)
    const reading = { what, now, events }
    note(`${what}-menu-evidence`, reading)
    if (!OUT) return
    const dir = path.join(OUT, 'menu-evidence')
    fs.mkdirSync(dir, { recursive: true })
    const hides = (text: string) => password !== '' && text.includes(password)
    const json = JSON.stringify(reading, null, 2)
    fs.writeFileSync(path.join(dir, `${what}-events.json`), hides(json) ? '{"leaked":true}' : json)
    const dom = await page.content()
    fs.writeFileSync(path.join(dir, `${what}-dom.html`), hides(dom) ? '<!-- leaked: not written -->' : dom)
    await page.screenshot({ path: path.join(dir, `${what}.png`), timeout: 10_000 })
  } catch (e) {
    note(`${what}-menu-evidence-failed`, String(e))
  }
}

/** Remove the machine `did` on the Machines page (every tab on it closed first): its bar's menu, Remove, then the question's Remove. */
async function removeMachine(page: Page, did: string, what: string): Promise<void> {
  // Leave the page and come back, so it reads its machines again (no tab runs there now).
  await openPage(page, 'insights')
  await openPage(page, 'machines')
  const card = cardOf(page, did)
  await expect(card).toBeVisible({ timeout: 20_000 })
  await openMachineBar(page, did)
  // The bar has just slid in: its menu is watched from before the click, so a menu that does not open or closes
  // itself is written out with what happened around it (menuEvidence), not left as a missing item.
  const trigger = page.locator('[data-testid="machines-bar-menu"]')
  const remove = page.locator('[data-testid="machines-bar-menu-remove"]')
  await menuWatch(page, 'machines-bar-menu')
  try {
    // The click is inside the try: a click that fails (the trigger covered, or never stable after the slide-in) is
    // another way for the menu not to open, and is written out the same. Its own bound, well under the test's,
    // makes a click that never lands throw here while the app is still open (no action timeout is set).
    await trigger.click({ timeout: 20_000 })
    await expect(trigger, `${what}: the bar's menu did not open or closed itself`).toHaveAttribute('aria-expanded', 'true', { timeout: 10_000 })
    // Remove is refused (greyed, its reason under it) while a tab on the machine is open or the page is busy.
    await expect(remove, `${what}: Remove in the bar's open menu is missing or still refused (a tab open there, or the page busy)`).toBeEnabled({ timeout: 30_000 })
  } catch (e) {
    await menuEvidence(page, what, { trigger: 'machines-bar-menu', item: 'remove', did })
    throw e
  }
  await menuWatchStop(page)
  await remove.click()
  const question = page.locator('[data-testid="machines-remove-question"]')
  await expect(question).toBeVisible({ timeout: 10_000 })
  note(`${what}-remove-question`, (await question.innerText()).split('\n').filter((l) => l.trim()))
  await watchNotice(page)
  await question.locator('[data-testid="machines-remove-question-confirm"]').click()
  const said = await nextNotice(page, `${what}: Remove`)
  note(`${what}-remove`, said)
  expect(said.ok, `${what}: Remove said: ${said.text}`).toBe(true)
  await expect(card).toHaveCount(0, { timeout: 30_000 })
}

/**
 * 2.1.3-beta.32, lane L6: the Machines page's four screens, each beside its frame of the approved mockup "Accounts and
 * Machines" v3 (frame "machines"), saved with the job's readings under machines-screens/:
 *   1280-this-computer.png   This computer full width, the other machines in two columns (two where the run has two),
 *                            This computer's bar open, the window 1280 wide (the frame's bar "bar-this-computer").
 *   remote-accounts.png      A machine's bar with its Accounts count expanded (the frame's bar for another
 *                            machine, its accounts list open).
 *   add-panel.png            The Add panel (the frame's bar "add-machine").
 *   one-column.png           One column, the list under 600 px wide (the page's one-column rule): the window cannot go
 *                            under 1280 px, so the sidebar is dragged wider, as a user does, with the bar open.
 * The window and the sidebar are put back as they were after.
 */
async function machinesScreens(page: Page, dids: readonly string[]): Promise<void> {
  if (!OUT) return
  const dir = path.join(OUT, 'machines-screens')
  fs.mkdirSync(dir, { recursive: true })
  const win = await live!.app.browserWindow(page)
  const was = await win.evaluate((w) => ({ ...w.getBounds(), maximized: w.isMaximized() }))
  const layout = () => page.evaluate(() => {
    const list = document.querySelector('[data-testid="machines-list"]')
    const ul = document.querySelector('[data-testid="remote-machine-list"]')
    return { listWidth: Math.round(list?.getBoundingClientRect().width ?? 0), cols: ul?.getAttribute('data-cols') ?? null, cards: document.querySelectorAll('[data-testid="remote-machine"]').length }
  })
  const shot = async (name: string): Promise<void> => {
    await sleep(400)
    await page.screenshot({ path: path.join(dir, name) })
    note(`machines-screen-${name}`, await layout())
  }
  try {
    await win.evaluate((w, b) => { if (w.isMaximized()) w.unmaximize(); w.setBounds(b); w.show() }, { x: was.x, y: was.y, width: 1280, height: 800 })
    note('machines-screen-window', await win.evaluate((w) => ({ bounds: w.getBounds(), content: w.getContentBounds() })))
    await openPage(page, 'machines')
    await expect(page.locator('[data-testid="remote-machine"]')).toHaveCount(dids.length, { timeout: 20_000 })
    await page.locator('[data-testid="machines-this-name"]').click()
    await expect(page.locator('[data-testid="machines-bar"][data-mode="machine"]')).toBeVisible({ timeout: 10_000 })
    await shot('1280-this-computer.png')
    const count = cardOf(page, dids[0]).locator('[data-testid="remote-machine-accounts"]')
    if (await count.count()) await count.click()
    else {
      // A machine with no account signed in shows no count on its card: open its bar, then its Accounts.
      await openMachineBar(page, dids[0])
      await page.locator('[data-testid="machines-bar-accounts-toggle"]').click()
    }
    await expect(page.locator('[data-testid="machines-bar-accounts-toggle"]')).toHaveAttribute('aria-expanded', 'true', { timeout: 10_000 })
    await shot('remote-accounts.png')
    await page.locator('[data-testid="remote-add"]').click()
    await expect(page.locator('[data-testid="machines-bar"][data-mode="add-machine"]')).toBeVisible({ timeout: 10_000 })
    await shot('add-panel.png')
    await page.locator('[data-testid="machines-add-cancel"]').click()
    await page.locator('[data-testid="machines-this-name"]').click()
    // At 1280 with the bar open the list is two columns (the mockup's narrowest page); read, not held: the readings say.
    note('machines-screen-1280-bar-open', await layout())
    const handle = page.locator('[data-testid="sidebar-resize-handle"]')
    const box = await handle.boundingBox()
    if (!box) throw new Error('the sidebar has no resize handle')
    await page.mouse.move(box.x + box.width / 2, box.y + 200)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 170, box.y + 200, { steps: 8 })
    await page.mouse.up()
    await expect.poll(async () => (await layout()).cols, { message: 'the list did not go to one column under 600 px', timeout: 10_000 }).toBe('1')
    await shot('one-column.png')
    await handle.dblclick()
  } finally {
    await win.evaluate((w, b) => { w.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height }); if (b.maximized) w.maximize() }, was)
  }
}

/** Close tab `label` with its tab's close button; a kept one is ended with its dialog's End session
 *  (the choice, then the action, which says End session once it is picked). */
async function closeTab(page: Page, label: string, kept: boolean): Promise<void> {
  await page.getByRole('button', { name: `Close ${label}`, exact: true }).first().click({ force: true })
  if (kept) {
    const end = page.locator('[data-testid="ssh-close-end"]')
    await expect(end, `${label}: the close dialog of a kept session did not come`).toBeVisible({ timeout: 10_000 })
    await end.click()
    const action = page.locator('[data-testid="ssh-close-action"]')
    await expect(action, `${label}: the close dialog's action did not turn to End session`).toHaveText('End session')
    await action.click()
  }
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card').filter({ hasText: label })).toHaveCount(0, { timeout: 30_000 })
}

/**
 * E13: open New config as a user does (the sidebar's Saved tab, "+ New", Config), pick the machine added
 * above in the Machine tray (a host is never typed: the pick is the machine's own address, port and user),
 * and type the label and `folder`. The editor, the state under Folder (none while the folder is taken; its
 * sentence on the state's hover) and Save.
 */
async function newSshConfigDialog(page: Page, folder: string) {
  const dialog = await openNewConfigEditor(page, 10_000)
  await pickEditorHarness(page, 'claude')
  await editorMachineRow(page, { user: hosts.user, host: hosts.host, port: hosts.port }).click()
  // A plain SSH config, as the connection card this case used to pick made it: a new config on a machine is Persistent until the switch is turned off.
  await openEditorGroup(page, 'session')
  await page.locator('[data-testid="session-persistent-switch"]').setChecked(false)
  await fillEditorName(page, DIALOG_LABEL)
  await fillEditorFolder(page, folder)
  return { dialog, said: page.locator('[data-ux-id="state-field-folder"]'), save: editorSave(page) }
}

/** E14: open saved config `label` in the editor as a user does (its row's menu, Edit, on the sidebar's Saved tab). */
async function editConfigDialog(page: Page, label: string) {
  await page.locator('[data-testid="panel-tab-saved"]').click()
  const row = page.locator('[data-testid="config-row"]').filter({ hasText: label }).first()
  await expect(row, `no saved config row for ${label}`).toBeVisible({ timeout: 15_000 })
  await row.click({ button: 'right' })
  await page.getByTestId('ctx-edit').click()
  const dialog = editorOf(page)
  await expect(dialog, `the editor of ${label} did not open`).toBeVisible({ timeout: 10_000 })
  return { dialog, said: page.locator('[data-ux-id="state-field-folder"]'), folder: page.locator('#config-editor-folder'), save: editorSave(page) }
}

/** E13 and E14: the config the editor made, as the app saved it; null until it is written. */
function dialogConfig(): { id?: string; sshConfig?: Record<string, unknown> } | null {
  try {
    const configs = JSON.parse(fs.readFileSync(path.join(dataDir, 'resources', 'CONFIG', 'configs.json'), 'utf8')) as Array<{ id?: string; label?: string; sshConfig?: Record<string, unknown> }>
    return configs.find((c) => c.label === DIALOG_LABEL) ?? null
  } catch {
    return null // not written yet, or caught mid-write
  }
}

/** The session holders of the machine `did` running on this runner: a `hold` of its store (E4 reads one live, so E7's "none left" is a read that can find one). */
const heldOf = (did: string) => {
  const store = IS_WIN ? `\\aicc\\${did}\\store` : `.aicc/${did}/store`
  return processes().filter((p) => p.args.includes(store) && / hold /.test(p.args))
}

/** Wait until no session holder of the machine `did` runs (its tabs closed); what is left, if any. */
async function holdersGone(did: string, ms: number): Promise<string[]> {
  const held = () => heldOf(did).map((p) => p.args.replace(machineHome, '~').slice(0, 300))
  const until = Date.now() + ms
  while (Date.now() < until && held().length > 0) await sleep(1000)
  return held()
}

// --- the run ---
/** What the steps hand on. */
const run: { did?: string; keyTab?: string; helperSid?: string; folderReal?: string; dialogFolderReal?: string; e15Tab?: string; e15Line?: string; hereSecret?: boolean } = {}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

test.describe('the remote preview from a macOS, Linux or Windows app machine, through the real app (#519 E1 to E9, and the drive path rows E13 and E14; E9 and E14 on the windows-x64 entry only)', () => {
  test.skip(!HOSTS, 'the Remote helper e2e jobs\' linux-x64, macos-arm64 and windows-x64 entries only: it needs their localhost sshd')
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    if (IS_WIN) {
      // The set-up's hosts file: the WIN_ACCOUNT account is the machine's, by its key here and by its password on the password-only port.
      const win = JSON.parse(fs.readFileSync(HOSTS, 'utf8')) as WindowsHosts
      const acct = (win.accounts ?? []).find((a) => a.role === WIN_ACCOUNT)
      if (!acct || !acct.passwordFile) throw new Error(`the Windows hosts file names no ${WIN_ACCOUNT} account with a key and a password`)
      // Lane L7 part 2f: a name with a space, the case the check is for.
      if (!/\S \S/.test(acct.user)) throw new Error(`the ${WIN_ACCOUNT} account's name holds no space: ${JSON.stringify(acct.user)}`)
      hosts = { host: win.host, user: acct.user, port: Number(win.port) }
      passwordPort = String(win.passwordPort)
      winPasswordFile = acct.passwordFile
      // Its key, for the app's own ssh (it names no key itself): this runner's ssh config, put back after the run.
      const key = acct.key.split('\\').join('/')
      if (/["\r\n]/.test(key)) throw new Error(`the key file's path cannot go in an ssh config: ${JSON.stringify(acct.key)}`)
      sshConfigAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
      fs.mkdirSync(path.dirname(SSH_CONFIG), { recursive: true })
      fs.writeFileSync(SSH_CONFIG, `# tests/e2e/remote-app-machine.spec.ts: the ${WIN_ACCOUNT} account's key, for the app's own ssh\nHost ${hosts.host}\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
      machineHome = profileOf(acct.sid)
      // Lane L7 part 2f: a folder whose name holds a space, named by its drive path (remoteFolder).
      FOLDER = path.join(machineHome, `My Work aicc-app-e2e-${RUN}`)
      winShell = readWindowsShell()
    } else {
      hosts = JSON.parse(fs.readFileSync(HOSTS, 'utf8')) as Hosts
      if (SAVED_PASSWORD_CASE) passwordPort = need('REMOTE_APP_PASSWORD_PORT')
    }
    // The machine is this runner itself, over its localhost sshd, and nothing else.
    if (hosts.host !== '127.0.0.1') throw new Error('this spec runs against the CI job\'s own sshd on 127.0.0.1 only')
    need('REMOTE_HELPER_OUT')
    note('leg', { platform: process.platform, arch: process.arch, row: process.env.REMOTE_HELPER_ROW ?? null, port: hosts.port })
    passwordUser = process.env.REMOTE_APP_PASSWORD_USER || hosts.user
    if (SAVED_PASSWORD_CASE) {
      password = fs.readFileSync(IS_WIN ? winPasswordFile : need('REMOTE_APP_PASSWORD_FILE'), 'utf8').replace(/\r?\n$/, '')
      if (password.length < 16) throw new Error('the password file holds no password of the run')
      if (IS_LINUX) need('REMOTE_APP_SECRET_SERVICE')
      if (IS_MAC && !fs.existsSync(need('REMOTE_APP_KEYCHAIN'))) throw new Error(`the run's keychain is not there: ${KEYCHAIN}`)
    }
    // On Windows made by this runner's administrator in the account's profile, whose access it takes on.
    fs.mkdirSync(FOLDER, { recursive: true })
    run.folderReal = fs.realpathSync(FOLDER)
    // E13, Windows: the dialog-made config's folder, an apostrophe in its name, made the same way.
    if (IS_WIN) {
      DIALOG_FOLDER = path.join(machineHome, `O'Brien's Work aicc-app-e2e-${RUN}`)
      fs.mkdirSync(DIALOG_FOLDER, { recursive: true })
      run.dialogFolderReal = fs.realpathSync(DIALOG_FOLDER)
    }
    const first = await launchIsolatedApp({ seedExtra: (dir) => seed(dir) })
    dataDir = first.dataDir
    live = { app: first.app, page: first.page }
    watch(first.app)
    // The unpackaged app reads the host helpers and its own helper beside out/main (app.getAppPath()); the job puts them there.
    const appPath = await first.app.evaluate(({ app }) => app.getAppPath())
    const row = process.env.REMOTE_HELPER_ROW ?? ''
    const placedFiles = IS_WIN
      ? ['helper/target/helper-manifest/manifest.json', 'helper/target/release/aicc-helper.exe', ...['aicc-helper.exe', 'conpty/conpty.dll', 'conpty/OpenConsole.exe'].map((f) => `helper/target/helper-${row}/${f}`)]
      : ['helper/target/helper-manifest/manifest.json', 'helper/target/release/aicc-helper']
    const placed = placedFiles.map((f) => ({ f, there: fs.existsSync(path.join(appPath, f)) }))
    note('app', { appPath: path.relative(path.resolve(__dirname, '../..'), appPath), placed })
    for (const p of placed) expect(p.there, `the job did not put ${p.f} where the app reads it (${appPath})`).toBe(true)
    // macOS, the control: this first start keeps Playwright's --use-mock-keychain (no keep-store-choice.cjs).
    // Whether its storage, used once here, left an item in the run's keychain (recorded, not judged).
    if (IS_MAC) {
      const s = await storageOf(first.app)
      keychainControl = { ...s, item: storageKeyItem(s.name) }
      note('keychain-control-first-start', keychainControl)
    }
  })

  test.afterAll(async ({}, testInfo) => {
    test.setTimeout(60_000)
    await keepRed(testInfo, dataDir, live?.page ?? null)
    // #849: what the app's reading once a minute costs on this runner. Electron's own two calls of it are timed in the
    // running app, twenty times; then the minute lines it wrote (figures and counts only, each ending with its own ms).
    // Bounded: where the test ended red because main hangs, the rest of this hook keeps its time.
    const cost = await bounded(async () => await live?.app.evaluate(async ({ app }) => {
      const times = 20
      let list = 0
      let memory = 0
      let processes = 0
      for (let i = 0; i < times; i++) {
        const t0 = performance.now()
        processes = app.getAppMetrics().length
        const t1 = performance.now()
        await process.getProcessMemoryInfo()
        list += t1 - t0
        memory += performance.now() - t1
      }
      return { processes, getAppMetricsMs: +(list / times).toFixed(3), ownMemoryMs: +(memory / times).toFixed(3) }
    }), 10_000)
    // No answer in time, or the app had gone: nothing to note.
    if (cost.outcome === 'answered') {
      note('minute-cost', cost.value)
      console.log(`[minute cost] ${process.platform} ${process.arch}: ${JSON.stringify(cost.value)}`)
    }
    try {
      const minutes = fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8').split('\n').filter((l) => l.includes('[minute] '))
      note('minute-lines', minutes.slice(-5))
      console.log(`[minute lines] ${process.platform} ${process.arch}, ${minutes.length} written; the last:\n${minutes.slice(-5).join('\n')}`)
    } catch { /* a start that wrote no log */ }
    const leaked = writeReadings()
    // As every isolated app is closed (a quit raced with 5 s, then the process
    // tree killed): a tab left open keeps the app from quitting by itself.
    if (live) await closeIsolatedApp({ app: live.app, page: live.page, dataDir })
    live = null
    for (const d of [dataDir, FOLDER, DIALOG_FOLDER]) {
      try { if (d) fs.rmSync(d, { recursive: true, force: true }) } catch { /* best effort */ }
    }
    // Windows: this runner's ssh config as it was found.
    if (sshConfigAsFound !== undefined) {
      if (sshConfigAsFound) fs.writeFileSync(SSH_CONFIG, sshConfigAsFound)
      else fs.rmSync(SSH_CONFIG, { force: true })
    }
    if (leaked) throw new Error('the password was found in a main-process line or a reading')
  })

  test('E1: the machine is added from its saved config on the Machines page, and checked', async () => {
    test.setTimeout(240_000)
    const page = pageOf()
    run.did = await addMachine(page, KEY.id, 'key')
    expect(fs.existsSync(deviceFolder(machineHome, run.did)), 'the helper\'s folder is not on the machine after Add').toBe(true)
    await checkMachine(page, run.did, 'key')
    note('E1', { did: run.did.slice(0, 8), card: (await cardOf(page, run.did).innerText()).split('\n').filter((l) => l.trim()) })
  })

  test('E2: a Claude Code tab starts through the session helper, kept until it is ended; its program answers, in its folder, with what its login gives it (the rc file\'s export; on Windows the account\'s own variable)', async () => {
    test.setTimeout(180_000)
    const page = pageOf()
    const from = mainLines.length
    const id = await launchConfig(page, KEY.label)
    run.keyTab = id
    const route = await routeOf(id, from)
    note('E2-route', route.line)
    expect(route.line, 'not kept until it is ended (an SSH Persistent tab on a machine that keeps it)').toContain(', kept until it is ended')
    expect(route.line).toMatch(new RegExp(onMachine(run.did!)))
    run.helperSid = route.helperSid
    await shows(page, id, 'FAKE-CLI READY', 'E2-banner', 60_000)
    await type(page, id, 'hello\r')
    await shows(page, id, 'echo: hello', 'E2-echo')
    await type(page, id, 'pwd\r')
    // A Windows path's letters in either case.
    await shows(page, id, new RegExp(`cwd: (${escape(FOLDER)}|${escape(run.folderReal!)})$`, IS_WIN ? 'mi' : 'm'), 'E2-folder')
    if (IS_WIN) {
      // No rc file on a Windows machine: the account's own variable the job's accounts step set (plan C11).
      await type(page, id, 'env ANTHROPIC_BASE_URL\r')
      await shows(page, id, /env ANTHROPIC_BASE_URL=http:\/\/127\.0\.0\.1:\d+/, 'E2-account-variable')
    } else {
      await type(page, id, 'env AICC_RC_MARK\r')
      await shows(page, id, 'env AICC_RC_MARK=from-rc', 'E2-rc')
    }
    const bridges = bridgeSsh(appPid(), route.helperSid)
    // Windows: every ssh on this computer as the search read it (how far under the app, what its script names).
    if (IS_WIN) note('E2-bridge', bridgeReading)
    expect(bridges, `no bridge ssh of this tab runs on this computer${IS_WIN ? `; the ssh programs here: ${JSON.stringify(bridgeReading)}` : ''}`).toHaveLength(1)
  })

  test('E6: its partner terminal is a login shell on the machine, through the session helper, in the session\'s folder', async () => {
    test.setTimeout(120_000)
    const page = pageOf()
    const id = run.keyTab!
    const from = mainLines.length
    // A tab on another machine: the Partner tool opens the Partner menu; the
    // machine, by its own name, opens this partner (Command buttons v1).
    await page.locator('[data-testid="partner-toggle"]').click()
    await page.locator('[data-testid="partner-menu-machine"]').click()
    const partner = `${id}-partner`
    const route = await routeOf(partner, from)
    note('E6-route', route.line)
    expect(route.line).toMatch(new RegExp(`${escape(partner)}: a partner terminal ${onMachine(run.did!)}`))
    await sleep(IS_WIN ? 3000 : 1500)
    await type(page, partner, `${SAY.partner()}\r`)
    // On Windows the folder as the shell names it (the typed line names none), its letters in either case.
    if (IS_WIN) await shows(page, partner, new RegExp(`PARTNER:(${escape(FOLDER)}|${escape(run.folderReal!)})\\\\?$`, 'mi'), 'E6-partner')
    else await shows(page, partner, `PARTNER:42:${run.folderReal}`, 'E6-partner')
    await page.locator('[data-testid="partner-toggle"]').click()
    await expect(page.locator(`[data-terminal-session="${id}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
  })

  // Command buttons v1 (ADR-040): a tab on another machine has a second
  // partner terminal, on this computer. Picked from the Partner menu, it is a
  // shell here as the app's own account, in the app's home folder (no ssh, no
  // folder sent: main starts it at home); the machine's partner E6 opened
  // stays open, and the header's switch moves between the two.
  test('E17: This computer in the Partner menu opens a shell here, as the app\'s own account in its home folder; both partners stay open and the header switches between them', async () => {
    test.setTimeout(120_000)
    const page = pageOf()
    const id = run.keyTab!
    const partner = `${id}-partner`
    const here = `${id}-partner-here`
    await page.locator('[data-testid="partner-toggle"]').click()
    const menu = page.locator('[data-testid="partner-menu"]')
    await expect(menu).toHaveCount(1)
    // E6 opened the machine's partner: the menu says so.
    await expect(menu.locator('[data-testid="partner-menu-machine"]')).toContainText('open')
    await expect(menu.locator('[data-testid="partner-menu-this-computer"]')).not.toContainText('open')
    // Photographed beside the approved Command buttons v1 (the window is this suite's own size).
    if (OUT) await menu.screenshot({ path: path.join(OUT, 'partner-menu.png') })
    // E18's secret, saved first: main puts a command button's secret in a
    // shell's environment when that shell starts. The save needs this start's
    // storage to encrypt. Linux's first start cannot (Playwright starts the
    // app with its basic text store, which Electron's storage does not
    // encrypt with; the saved password case starts the app again without
    // it), so there E18 reads the variable empty on both sides and says so;
    // on macOS and Windows the storage must encrypt.
    const store = await storageOf(live!.app)
    note('E17-secret-store', { available: store.available, backend: store.backend })
    run.hereSecret = store.available
    if (store.available) {
      const secretSaved = await page.evaluate(([k, v]) => (window as unknown as { electronAPI: { credentials: { save: (id: string, pw: string) => Promise<boolean> } } }).electronAPI.credentials.save(k, v), [commandSecretKey(HERE_BUTTON.id), HERE_SECRET] as const)
      expect(secretSaved, `the app did not save the button's secret; its credentials lines: ${mainLines.filter((l) => l.includes('[credentials]')).slice(-5).join(' | ') || 'none'}`).toBe(true)
    } else {
      expect(IS_LINUX, `Electron's storage cannot encrypt in this start (back end ${store.backend ?? 'unknown'}); only Linux's first start is expected not to`).toBe(true)
    }
    await menu.locator('[data-testid="partner-menu-this-computer"]').click()
    await expect(page.locator(`[data-terminal-session="${here}"][data-terminal-active]`)).toHaveCount(1, { timeout: 15_000 })
    const head = page.locator('[data-testid="partner-header"]:visible')
    // The app's home folder: the isolated one this run gives it (isolated-env.ts).
    const appHome = isolatedHomeDir(dataDir)
    await expect(head.locator('[data-testid="partner-folder"]')).toHaveText(appHome, { timeout: 10_000 })
    await sleep(IS_WIN ? 3000 : 1500)
    await type(page, here, `${SAY.here()}\r`)
    const user = os.userInfo().username
    // On Windows the folder as the shell names it: the run's temporary folder
    // can be given in its short 8.3 form (RUNNER~1), which PowerShell shows
    // long; either form, its letters in either case.
    if (IS_WIN) await shows(page, here, new RegExp(`HERE:${escape(user)}:(${escape(appHome)}|${escape(fs.realpathSync.native(appHome))})\\\\?$`, 'mi'), 'E17-here')
    else await shows(page, here, `HERE:42:${user}:${fs.realpathSync(appHome)}`, 'E17-here')
    // The header with this computer's partner in view, and the tool that is green while a partner is.
    if (OUT) await head.screenshot({ path: path.join(OUT, 'partner-header-here.png') })
    if (OUT) await page.locator('[data-testid="partner-toggle"]').screenshot({ path: path.join(OUT, 'partner-tool-in-view.png') })
    // Both stay open: each its own terminal, each switch's dot filled.
    await expect(page.locator(`[data-terminal-session="${partner}"]`)).toHaveCount(1)
    await expect(page.locator(`[data-terminal-session="${here}"]`)).toHaveCount(1)
    await expect(head.locator('[data-testid="partner-switch-machine"]')).toHaveAttribute('data-s', 'ok')
    await expect(head.locator('[data-testid="partner-switch-this-computer"]')).toHaveAttribute('aria-pressed', 'true')
    // The header's switch moves between them.
    await head.locator('[data-testid="partner-switch-machine"]').click()
    await expect(page.locator(`[data-terminal-session="${partner}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
    await expect(head.locator('[data-testid="partner-switch-machine"]')).toHaveAttribute('aria-pressed', 'true')
    if (OUT) await head.screenshot({ path: path.join(OUT, 'partner-header-machine.png') })
    await head.locator('[data-testid="partner-switch-this-computer"]').click()
    await expect(page.locator(`[data-terminal-session="${here}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
    // And back to the agent, both left open.
    await head.locator('[data-testid="partner-back"]').click()
    await expect(page.locator(`[data-terminal-session="${id}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
    await expect(page.locator(`[data-terminal-session="${here}"]`)).toHaveCount(1)
    note('E17', { here: 'open', machine: 'open' })
  })

  // Command buttons v1, PR 2: where a button runs. On this tab (on another
  // machine) a button set to This computer ends in the This computer mark,
  // its hover the place; pressed, it brings this computer's partner into view
  // and types there, and that shell has the button's secret (E17 saved it
  // before the shell started), which the machine's partner has not. A button
  // set to the session's machine types into the machine's partner.
  test('E18: a Global button with a secret set to This computer types into this computer\'s partner, which finds its variable and the machine\'s does not; a session\'s machine button types into the machine\'s partner', async () => {
    test.setTimeout(240_000)
    const page = pageOf()
    const id = run.keyTab!
    const partner = `${id}-partner`
    const here = `${id}-partner-here`
    const name = commandSecretEnvName(HERE_BUTTON.id)!
    const chip = (b: { id: string }) => page.locator(`[data-testid="command-row"] [data-testid="command-chip"][data-command-id="${b.id}"]`)
    await expect(chip(HERE_BUTTON)).toBeVisible({ timeout: 15_000 })
    await expect(chip(MACHINE_BUTTON)).toBeVisible()
    // The mark and the hover: the place, and nothing else.
    await expect(chip(HERE_BUTTON).locator('[data-testid="command-here-mark"]')).toHaveCount(1)
    await expect(chip(MACHINE_BUTTON).locator('[data-testid="command-here-mark"]')).toHaveCount(0)
    await expect(chip(HERE_BUTTON)).toHaveAttribute('title', 'This computer')
    const machineHover = await chip(MACHINE_BUTTON).getAttribute('title')
    note('E18-hover', { here: 'This computer', machine: machineHover })
    expect(machineHover, 'the machine button\'s hover names no place').toBeTruthy()
    expect(machineHover).not.toBe('This computer')
    // The far tab's half of the approved shots (review fix round), each asserted before it is taken: the row at rest at
    // both sizes (no partner in view, so the Partner tool is not green), then the dialog a press of Add opens here.
    const tool = page.locator('[data-testid="partner-toggle"]')
    await expect(tool).not.toHaveAttribute('data-on', '')
    const dialog = page.locator('[data-ux-id="cb-dialog"]')
    const whereRow = (key: string) => page.locator(`[data-testid="command-where-${key}"]`)
    await atShotSizes(page, async (w) => {
      await atRest(page, '[data-testid="command-bar"]:visible')
      if (OUT) await page.locator('[data-testid="command-row"]').screenshot({ path: path.join(OUT, `command-row-far-${w}.png`) })
      // New button on this tab (its config saved, so Shows in is This config only), Command pressed (a new button opens on the kind
      // picked last, Prompt the first time): the machine by its name ending in its connection mark, chosen, then This computer
      // ending in this computer's mark; More closed.
      await page.locator('[data-testid="command-add-button"]').click()
      await expect(dialog).toBeVisible({ timeout: 10_000 })
      await page.locator('[data-testid="command-kind-shell"]').click()
      await expect(page.locator('[data-testid="command-kind-shell"]')).toHaveAttribute('aria-checked', 'true')
      await page.locator('[data-testid="command-label"]').fill('Deploy')
      await page.locator('[data-testid="command-text"]').fill('make deploy')
      await expect(whereRow('session').locator('.nd-row-n')).toHaveText(machineHover!)
      await expect(whereRow('session')).toHaveAttribute('aria-checked', 'true')
      await expect(whereRow('session').locator('[data-testid^="place-mark-"]')).toHaveCount(1)
      await expect(whereRow('session').locator('[data-testid="place-mark-local"]')).toHaveCount(0)
      await expect(whereRow('here').locator('.nd-row-n')).toHaveText('This computer')
      await expect(whereRow('here').locator('[data-testid="place-mark-local"]')).toHaveCount(1)
      await expect(page.locator('[data-testid="command-more"]')).toHaveAttribute('aria-expanded', 'false')
      await atRest(page, '[data-ux-id="cb-dialog"]')
      const box = await dialog.evaluate((el) => ({ width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight }))
      note(`E18-dialog-far-${w}`, { box, where: await page.locator('[data-testid="command-field-runs"]').innerText() })
      expect(box.width).toBe(440)
      if (OUT) await dialog.screenshot({ path: path.join(OUT, `command-dialog-far-${w}.png`) })
      // More open, Shows in All configs: the machine's row notes it is the session's machine; with the machine chosen, Secret is
      // off and unavailable, this computer only.
      await page.locator('[data-testid="command-more"]').click()
      // The centred dialog grows and moves as the part opens: the press waits for it to rest, and is read as taken.
      await atRest(page, '[data-ux-id="cb-dialog"]')
      await page.locator('[data-testid="command-scope-global"]').click()
      await expect(page.locator('[data-testid="command-scope-global"]')).toHaveAttribute('aria-checked', 'true')
      await expect(whereRow('session').locator('[data-ux-id="cb-where-session-machine-note"]')).toHaveText('session\'s machine')
      await expect(page.locator('[data-testid="command-secret-unavailable"]')).toHaveText('this computer only')
      await expect(page.locator('[data-testid="command-secret-toggle"]')).toBeDisabled()
      await atRest(page, '[data-ux-id="cb-dialog"]')
      if (OUT) await dialog.screenshot({ path: path.join(OUT, `command-dialog-far-more-${w}.png`) })
      // This computer chosen, the secret can be had.
      await whereRow('here').click()
      await expect(page.locator('[data-testid="command-secret-toggle"]')).toBeEnabled()
      await expect(page.locator('[data-testid="command-secret-unavailable"]')).toHaveCount(0)
      // Escape closes it, nothing made.
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(page.locator('[data-testid="command-row"] [data-testid="command-chip"][data-command-id^="cbE2e"]')).toHaveCount(2)
    })
    // The here button: this computer's partner comes into view and has the
    // secret (where E17 could save it: see there).
    await chip(HERE_BUTTON).click()
    await expect(page.locator(`[data-terminal-session="${here}"][data-terminal-active]`)).toHaveCount(1, { timeout: 15_000 })
    await shows(page, here, run.hereSecret ? `HSECRET:${HERE_SECRET}:END` : 'HSECRET::END', 'E18-here-secret')
    // The session's machine button: the machine's partner comes into view,
    // the line runs in the session's folder. (A terminal out of view is not
    // drawn, so each is read while it is in view.)
    await chip(MACHINE_BUTTON).click()
    await expect(page.locator(`[data-terminal-session="${partner}"][data-terminal-active]`)).toHaveCount(1, { timeout: 15_000 })
    if (IS_WIN) await shows(page, partner, new RegExp(`MACHINE:(${escape(FOLDER)}|${escape(run.folderReal!)})\\\\?$`, 'mi'), 'E18-machine')
    else await shows(page, partner, `MACHINE:42:${run.folderReal}`, 'E18-machine')
    // The machine's partner: the variable is not there.
    await type(page, partner, `${SAY.secretOnMachine(name)}\r`)
    const machineScreen = await shows(page, partner, new RegExp(`^MSECRET:(%${escape(name)}%)?:END\\s*$`, 'm'), 'E18-machine-no-secret')
    expect(machineScreen.includes(HERE_SECRET), 'the secret reached the machine\'s partner').toBe(false)
    // This computer's partner, in view again: the machine button typed nothing there.
    const head = page.locator('[data-testid="partner-header"]:visible')
    await head.locator('[data-testid="partner-switch-this-computer"]').click()
    await expect(page.locator(`[data-terminal-session="${here}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
    await sleep(1000)
    const hereScreen = await screenOf(page, here)
    expect(hereScreen.includes(run.hereSecret ? `HSECRET:${HERE_SECRET}:END` : 'HSECRET::END'), 'this computer\'s partner is not the one E18 pressed into').toBe(true)
    expect(hereScreen.includes('MACHINE:'), 'the machine button typed into this computer\'s partner').toBe(false)
    // Back to the agent, both partners left open.
    await head.locator('[data-testid="partner-back"]').click()
    await expect(page.locator(`[data-terminal-session="${id}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
    note('E18', { here: run.hereSecret ? 'secret found' : 'typed here; no secret saved in this start', machine: 'no secret; typed' })
  })

  // 2.1.3-beta.43 (lane MEM43, #848): a tab keeps 1,000 lines on screen, and
  // scrolling to its top draws the earlier ones from main's copy of what it was
  // sent, on a tab of another machine as on one here. The machine's partner (a
  // login shell there) prints 3,000 numbered lines; the earlier lines are read a
  // screen at a time, down to the terminal's own end.
  test('E21: scrolling to the top of a tab on another machine draws its earlier lines, every one once and in order', async () => {
    test.setTimeout(180_000)
    const page = pageOf()
    const partner = `${run.keyTab!}-partner`
    await page.locator('[data-testid="partner-toggle"]').click()
    await page.locator('[data-testid="partner-menu-machine"]').click()
    await expect(page.locator(`[data-terminal-session="${partner}"][data-terminal-active]`)).toHaveCount(1, { timeout: 15_000 })
    const print = !IS_WIN ? 'seq -f "RB-%g" 1 3000' : winShell === 'cmd' ? 'for /L %i in (1,1,3000) do @echo RB-%i' : '1..3000 | % { "RB-$_" }'
    await type(page, partner, `${print}\r`)
    await shows(page, partner, /^RB-3000$/m, 'E21-printed', 60_000)

    const at = page.locator(`[data-terminal-session="${partner}"]`)
    const earlier = at.locator('[data-testid="earlier-reader"]')
    // By Shift+Page Up in the terminal: a wheel notch moves a few rows only.
    await at.locator('.xterm-helper-textarea').first().focus()
    await expect.poll(async () => {
      if (await earlier.count() === 0) await page.keyboard.press('Shift+PageUp')
      return earlier.count()
    }, { message: 'the earlier lines are on view', timeout: 60_000, intervals: [50] }).toBe(1)

    const rows = (over: boolean): Promise<string[]> => page.evaluate(({ id, over }) => {
      const pane = document.querySelector(`[data-terminal-session="${id}"]`)
      const reader = pane?.querySelector('[data-testid="earlier-reader"]') ?? null
      return Array.from((over ? reader : pane)?.querySelectorAll('.xterm-rows > div') ?? [])
        .filter((row) => over || !row.closest('[data-earlier]'))
        .map((row) => (row.textContent ?? '').replace(/\u00a0/g, ' ').trim())
    }, { id: partner, over })
    const shift = async (key: 'PageUp' | 'PageDown'): Promise<void> => {
      await page.keyboard.press(`Shift+${key}`)
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    }
    // To the top: at the top of the copy's newest part the whole copy takes its place.
    let last = ''
    for (let i = 0; i < 800; i++) {
      await shift('PageUp')
      const now = (await rows(true)).join('\n')
      if (now === last) {
        if (await earlier.getAttribute('data-earlier') === 'all') break
        await expect(at.locator('[data-testid="earlier-reader"][data-earlier="all"]'), 'the whole copy takes its place').toHaveCount(1, { timeout: 60_000 })
        last = ''
        continue
      }
      last = now
    }
    const numbers = (list: string[]): number[] => list.flatMap((row) => {
      const m = /^RB-(\d+)$/.exec(row)
      return m ? [Number(m[1])] : []
    })
    const joined = joinScreens()
    for (let i = 0; i < 800 && await earlier.count() === 1; i++) {
      joined.add(numbers(await rows(true)))
      await shift('PageDown')
    }
    joined.add(numbers(await rows(false)), true)
    const seen = joined.seen
    expect(joined.problem, 'every screen goes on from the one before').toBeNull()
    const gap = seen.findIndex((n, i) => n !== i + 1)
    note('E21', { read: seen.length, first: seen[0] ?? null, last: seen[seen.length - 1] ?? null })
    expect(gap < 0 ? '' : `after ${gap === 0 ? 'the start' : seen[gap - 1]} came ${seen[gap]}`, 'none missing').toBe('')
    expect(seen.length).toBe(3000)

    await page.locator('[data-testid="partner-header"]:visible [data-testid="partner-back"]').click()
    await expect(page.locator(`[data-terminal-session="${run.keyTab!}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
  })

  // 2.1.3-beta.32 (lane L17 step L17.2): the Services overlay
  // with the helpers' own reports. The machine's helper (built from this
  // branch) holds E2's tab and its partner, and reports to the app: its card
  // shows its sessions and its figures, never No report. Simple, then
  // Advanced (its card open: the half hour of CPU and memory, the sessions
  // named), each photographed into the run's readings. 2.1.3-beta.43 (#850,
  // the approved Services v2): one card for each machine, read as the page
  // opens; no press opens anything.
  test('S1: the Services overlay shows the machine\'s helper by its own report, in Simple and in Advanced', async () => {
    test.setTimeout(90_000)
    const page = pageOf()
    const pill = page.locator('[data-conductor-pill]').first()
    await pill.click()
    const panel = page.locator('[data-testid="services-panel"]')
    await expect(panel).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(panel).toHaveAttribute('data-view', 'simple')
    const card = panel.locator(`[data-helper="${run.did}"]`)
    await expect(card).toHaveCount(1, { timeout: 15_000 })
    const stats = card.locator('[data-stats]')
    // The status is read when the overlay opens, then every 10 s; the figures once, as it opens.
    // Each figure is its own part (textContent runs them together: the
    // first dispatch read "2 sessions0.1% CPU4 MBreachable").
    await expect(stats.locator('[data-part="sessions"]')).toHaveText(/^[1-9][0-9]* sessions?$/, { timeout: 30_000 })
    await expect(stats).toContainText(/% CPU| MB| GB/, { timeout: 30_000 })
    await expect(stats).not.toContainText(/no report/i)
    await expect(panel.locator('[data-helper="this-computer"]')).toHaveCount(1)
    note('S1-card', (await card.innerText()).split('\n').filter((l) => l.trim()))
    await sleep(500)
    if (OUT) await panel.screenshot({ path: path.join(OUT, 'services-simple.png') })
    await panel.locator('[data-testid="services-view-advanced"]').click()
    await expect(panel).toHaveAttribute('data-view', 'advanced')
    await expect(card.locator('[data-history]')).toBeVisible({ timeout: 10_000 })
    await expect(card.locator('[data-fold="more"]')).toHaveAttribute('data-open', 'true')
    await expect(panel.locator('[data-testid="services-week"]')).toBeVisible()
    await sleep(800)
    if (OUT) await panel.screenshot({ path: path.join(OUT, 'services-advanced.png') })
    note('S1-advanced', (await card.innerText()).split('\n').filter((l) => l.trim()))
    // The figures, read as the page opened: the app's own on This computer's
    // card (getAppMetrics), its main part holding memory, with the
    // time it was read; the machine's, through this branch's helper on its
    // links: the Helper block, then one line per session, E2's tab by its
    // sidebar name and E6's partner as its terminal, each with memory read.
    const local = panel.locator('[data-helper="this-computer"]')
    await expect(local.locator('[data-testid="svc-helper-this-computer-usage-time"]')).toHaveText(/^\d\d:\d\d:\d\d$/, { timeout: 10_000 })
    await expect(local.locator('[data-testid="svc-helper-this-computer-usage-app-main"] [data-cell="mem"]')).toHaveText(/\d/)
    note('S1-app-usage', (await local.locator('[data-testid="svc-helper-this-computer-usage-app"]').innerText()).split('\n').filter((l) => l.trim()))
    const use = card.locator('.svc-use')
    await expect(use.locator('[data-testid$="-usage-time"]')).toHaveText(/^\d\d:\d\d:\d\d$/, { timeout: 15_000 })
    await expect(use.locator('.svc-use-r[data-total]').first().locator('[data-cell="mem"]')).toHaveText(/\d/)
    // A session line by its whole name (a partner's is its tab's and "terminal").
    const sessionRow = (name: string) => use.locator('.svc-use-r[data-session]').filter({ has: page.locator('.svc-use-n').filter({ hasText: new RegExp(`^${name}$`) }) })
    const own = sessionRow(KEY.label)
    await expect(own).toHaveCount(1)
    await expect(own.locator('[data-cell="mem"]')).toHaveText(/\d/)
    await expect(own.locator('[data-cell="cpu"]')).toHaveText(/\d/)
    await expect(sessionRow(`${KEY.label} terminal`)).toHaveCount(1)
    note('S1-machine-usage', (await use.innerText()).split('\n').filter((l) => l.trim()))
    // The machine's card is drawn whole across: nothing runs sideways in it or in the cards' box.
    await card.scrollIntoViewIfNeeded()
    const drawn = await card.evaluate((el) => {
      const box = el.closest('[data-testid="svc-main-scroll"]')!
      return { sideways: box.scrollWidth > box.clientWidth + 1, cut: el.scrollWidth > el.clientWidth + 1 }
    })
    note('S1-card-drawn', drawn)
    expect(drawn).toEqual({ sideways: false, cut: false })
    await sleep(500)
    if (OUT) await panel.screenshot({ path: path.join(OUT, 'services-usage.png') })
    await panel.locator('[data-testid="services-view-simple"]').click()
    await pill.click()
    await expect(panel).toHaveCount(0, { timeout: 10_000 })
  })

  test('E3: its connection dropped, the tab comes back by itself to the same program', async () => {
    test.setTimeout(120_000)
    const page = pageOf()
    const id = run.keyTab!
    const sid = run.helperSid!
    const [link] = bridgeSsh(appPid(), sid)
    expect(link, 'no bridge ssh of the tab to end').toBeDefined()
    process.kill(link.pid, 'SIGTERM')
    const until = Date.now() + 60_000
    let next: { pid: number } | undefined
    while (Date.now() < until && !next) {
      next = bridgeSsh(appPid(), sid).find((p) => p.pid !== link.pid)
      if (!next) await sleep(250)
    }
    note('E3', { ended: link.pid, next: next?.pid ?? null })
    expect(next, 'no new connection within 60 s').toBeDefined()
    await type(page, id, 'after-drop\r')
    await shows(page, id, 'echo: after-drop', 'E3-after')
  })

  // 2.1.3-beta.42 (lane REACH41, PR 2): the machine itself is out of reach for longer than the tab's quick tries (95 s), then it
  // comes back. The machine's one owner of the tries (reach.ts) goes on trying by itself, attaches the tab to the program it
  // already runs (no hold, no launch: no second banner), and nobody presses anything. Written for the Linux entry, where the
  // job's own key sshd is a process this spec may stop and start (REMOTE_APP_SSHD_DIR); the owner's timings are proved on a
  // fake clock (tests/unit/remote-helper/reach.test.ts), this is the one time it is seen against a real sshd.
  // Registered only where the job gives the sshd's folder (the Linux entries; the job's own step gives it, and
  // tests/unit/scripts/remote-helper-e2e-job.test.ts holds that it does): the stop and start of an sshd are that job's.
  if (SSHD_DIR !== '') test('E3b: its machine out of reach past the quick tries, then back: the tab attaches again by itself to the same program, no press', async () => {
    test.setTimeout(480_000)
    const page = pageOf()
    const id = run.keyTab!
    const sid = run.helperSid!
    await type(page, id, 'before-outage\r')
    await shows(page, id, 'echo: before-outage', 'E3b-before')
    const banners = (screen: string): number => screen.split('FAKE-CLI READY').length - 1
    const before = banners(await screenOf(page, id))
    const from = mainLines.length
    // The runner's own shell for the sshd's stop and start: its PATH and home, and the folder (no copy of the whole environment).
    const sshd = (script: string): number | null => spawnSync('bash', ['-c', script], { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', SSHD_DIR }, encoding: 'utf8', timeout: 30_000 }).status
    const listening = (): boolean => spawnSync('bash', ['-c', 'nc -z 127.0.0.1 2222'], { timeout: 10_000 }).status === 0
    let stopped = false
    const words = new Set<string>()
    try {
      // The sshd stops (the connections it already carries stay), then the tab's own link is cut: every new connection is refused.
      expect(sshd('sudo -n kill "$(cat "$SSHD_DIR/sshd.pid")"'), 'the sshd was not stopped').toBe(0)
      stopped = true
      for (let i = 0; i < 40 && listening(); i++) await sleep(250)
      expect(listening(), 'the sshd still listens').toBe(false)
      for (const link of bridgeSsh(appPid(), sid)) process.kill(link.pid, 'SIGTERM')
      // Past the quick tries: the owner says so in the app's own log, and goes on by the minute.
      const quick = Date.now() + 240_000
      // The tab says where it waits (REACH41 PR 3): one toast, its word changing in place, never a word per try.
      while (Date.now() < quick && !mainLines.slice(from).some((l) => l.includes('still not reached after its quick tries'))) { const w = await tabWord(page, id); if (w) words.add(w); await sleep(1000) }
      note('E3b-owner', mainLines.slice(from).filter((l) => l.includes('[remote-helper]')).slice(-12))
      expect(mainLines.slice(from).some((l) => l.includes('still not reached after its quick tries')), 'the owner did not report its quick tries over within 240 s').toBe(true)
    } finally {
      // Always put the sshd back: the legs after this one use it.
      if (stopped) {
        sshd('sudo -n "$(command -v sshd)" -f "$SSHD_DIR/sshd_config" -E "$SSHD_DIR/sshd.log"')
        for (let i = 0; i < 40 && !listening(); i++) await sleep(250)
      }
    }
    expect(listening(), 'the sshd did not start again').toBe(true)
    // No press: the owner's next try (by the minute) finds the machine and attaches the tab.
    const back = Date.now() + 150_000
    while (Date.now() < back && !mainLines.slice(from).some((l) => l.includes('reached again'))) await sleep(1000)
    note('E3b-back', mainLines.slice(from).filter((l) => l.includes('[remote-helper]')).slice(-12))
    expect(mainLines.slice(from).some((l) => l.includes('reached again')), 'the owner did not report the machine reached again within 150 s').toBe(true)
    // The words the tab showed while it waited are the machine's own (shared/machine-reach.ts), and the toast is gone once the link is back.
    note('E3b-words', [...words])
    expect([...words].every((w) => ['Reconnecting', 'Checking', 'Unreachable', 'Needs Check'].includes(w)), `a word on the tab that is not the machine's: ${[...words].join(', ')}`).toBe(true)
    expect(words.size, 'the tab said nothing of where it waited').toBeGreaterThan(0)
    for (let i = 0; i < 60 && (await tabWord(page, id)) !== ''; i++) await sleep(500)
    expect(await tabWord(page, id), 'the toast stayed after the link was back').toBe('')
    await type(page, id, 'after-outage\r')
    const screen = await shows(page, id, 'echo: after-outage', 'E3b-after', 60_000)
    // The same program: no second banner, so nothing was launched; and the earlier line is still its own.
    expect(banners(screen), 'a second banner: a program was launched').toBe(before)
    expect(screen).toContain('echo: before-outage')
  })

  // E3c (2.1.3-beta.42, lane REACH41, PR 3): the same outage, and the session ends on the machine meanwhile (its holder is stopped). The
  // tab ends as what it is, Ended with Restart, and nothing is launched there by the app: no holder of its session runs after the
  // machine is back. Linux only, as E3b (the job stops and starts its own sshd).
  if (SSHD_DIR !== '') test('E3c: a kept tab whose session ended while its machine was out: Ended, and no program is launched there', async () => {
    test.setTimeout(480_000)
    const page = pageOf()
    const did = run.did!
    const holdersBefore = new Set(heldOf(did).map((p) => p.pid))
    const from = mainLines.length
    const id = await launchConfig(page, GONE.label)
    const route = await routeOf(id, from)
    expect(route.line, 'not kept until it is ended').toContain(', kept until it is ended')
    await shows(page, id, 'FAKE-CLI READY', 'E3c-banner', 60_000)
    const mine = () => heldOf(did).filter((p) => !holdersBefore.has(p.pid))
    expect(mine().length, 'the tab\'s holder is not running on the machine').toBeGreaterThan(0)
    const sshd = (script: string): number | null => spawnSync('bash', ['-c', script], { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', SSHD_DIR }, encoding: 'utf8', timeout: 30_000 }).status
    const listening = (): boolean => spawnSync('bash', ['-c', 'nc -z 127.0.0.1 2222'], { timeout: 10_000 }).status === 0
    const quickFrom = mainLines.length
    let stopped = false
    try {
      expect(sshd('sudo -n kill "$(cat "$SSHD_DIR/sshd.pid")"'), 'the sshd was not stopped').toBe(0)
      stopped = true
      for (let i = 0; i < 40 && listening(); i++) await sleep(250)
      expect(listening(), 'the sshd still listens').toBe(false)
      for (const link of bridgeSsh(appPid(), route.helperSid)) process.kill(link.pid, 'SIGTERM')
      // Its session ends on the machine while nothing can reach it.
      for (const h of mine()) process.kill(h.pid, 'SIGTERM')
      for (let i = 0; i < 60 && mine().length > 0; i++) await sleep(500)
      expect(mine().length, 'the tab\'s holder did not stop').toBe(0)
      const quick = Date.now() + 240_000
      while (Date.now() < quick && !mainLines.slice(quickFrom).some((l) => l.includes('still not reached after its quick tries'))) await sleep(1000)
    } finally {
      if (stopped) {
        sshd('sudo -n "$(command -v sshd)" -f "$SSHD_DIR/sshd_config" -E "$SSHD_DIR/sshd.log"')
        for (let i = 0; i < 40 && !listening(); i++) await sleep(250)
      }
    }
    expect(listening(), 'the sshd did not start again').toBe(true)
    // No press: the owner's next try finds the machine, lists no session of the tab, and the tab says Ended.
    const back = Date.now() + 150_000
    let word = ''
    while (Date.now() < back && word !== 'Ended') { word = await tabWord(page, id); await sleep(1000) }
    note('E3c-lines', mainLines.slice(quickFrom).filter((l) => l.includes('[remote-helper]')).slice(-12))
    expect(word, 'the tab did not say Ended within 150 s').toBe('Ended')
    // Nothing was launched there: no holder of its session runs, and none started after the word.
    await sleep(5_000)
    expect(mine().length, 'a program was launched there by the app').toBe(0)
    // A kept tab asks End or Leave running when it is closed, whatever it reads (a tab that never ran asks nothing); the user ends it.
    await closeTab(page, GONE.label, true)
  })

  test('E5: a tab whose config has a post-connect command runs it first; its program sees what the command exported', async () => {
    test.setTimeout(180_000)
    const page = pageOf()
    const from = mainLines.length
    const id = await launchConfig(page, POST.label)
    const route = await routeOf(id, from)
    note('E5-route', route.line)
    expect(route.line).toContain(', its post-connect command first')
    // An SSH tab (detachable off): held with the away clock, not kept.
    expect(route.line).not.toContain(', kept until it is ended')
    // The command itself is never in the remote module's lines.
    expect(remoteLines().join('\n')).not.toContain(PC_MARK)
    await shows(page, id, 'FAKE-CLI READY', 'E5-banner', 60_000)
    await type(page, id, 'env AICC_APP_PC\r')
    await shows(page, id, `env AICC_APP_PC=${PC_MARK}`, 'E5-export')
    await closeTab(page, POST.label, false)
  })

  // E20 (2.1.3-beta.42, lane MACP41, stage 3): the built app pastes a picture into a Claude Code tab on the machine
  // the app added, through the session helper, on every leg of the three jobs that has the app (linux-x64, macos-arm64,
  // windows-x64). The assistant here is the fake CLI drawn as Claude Code (its post-connect command says so), and it
  // reads no clipboard: what this row shows is that the BUILT app's route (its queue, its door, its press of the key
  // from outside the terminal, the sentence and Enter) takes the picture to the machine and presses the key, and that
  // the assistant it reached showed its placeholder in the prompt and took the line. The picture itself (its pixels at
  // the model) is tests/live/remote-paste.live.ts, with the real Claude Code and Codex, under plain Node: not the app.
  test('E20: a picture pasted into the Claude Code tab on the machine by the built app: the route says it was sent, and the assistant showed its placeholder in its prompt and took the line', async () => {
    test.setTimeout(240_000)
    const page = pageOf()
    const from = mainLines.length
    const id = await launchConfig(page, PICTURE.label)
    const route = await routeOf(id, from)
    note('E20-route', route.line)
    // The fake CLI as Claude Code: its pointer row and footer, no turn running, no picture in the prompt yet.
    const pointer = new RegExp('^ {0,2}' + String.fromCodePoint(0x276f) + '\\s*$', 'm')
    const readyAt = Date.now() + 90_000
    let screen = ''
    while (Date.now() < readyAt) {
      screen = await screenOf(page, id)
      if (pointer.test(screen) && screen.includes('? for shortcuts') && !screen.includes('esc to interrupt')) break
      await sleep(250)
    }
    note('E20-ready', screen.split('\n').filter((l) => l.trim()).slice(-12))
    expect(pointer.test(screen) && screen.includes('? for shortcuts'), 'the fake CLI did not draw Claude Code\'s ready prompt on the machine').toBe(true)
    // One clipboard.write of one image/png item, as src/main/paste/clipboard-writer.ts writes; read back as the paste module reads it.
    const held = await live!.app.evaluate(async ({ clipboard, nativeImage, ClipboardItem }) => {
      const width = 64
      const height = 48
      const bgra = Buffer.alloc(width * height * 4)
      for (let i = 0; i < bgra.length; i += 4) { bgra[i] = 0x40; bgra[i + 1] = 0x80; bgra[i + 2] = 0xc0; bgra[i + 3] = 0xff }
      const png = nativeImage.createFromBitmap(bgra, { width, height }).toPNG()
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
      return (await clipboard.read()).some((it) => Array.isArray(it?.types) && it.types.includes('image/png'))
    })
    expect(held, 'the clipboard does not hold the picture written to it').toBe(true)
    const pasteFrom = mainLines.length
    const pasted = await page.evaluate(async (sid) => {
      const p = (window as unknown as { electronAPI: { paste: { imageKey: (a: unknown) => Promise<{ outcome: string; reason?: string; note?: string }> } } }).electronAPI.paste
      // From outside the terminal: the route presses the key itself, then types its sentence and Enter.
      return p.imageKey({ sessionId: sid, chord: 'image', focused: false })
    }, id)
    const pasteLines = mainLines.slice(pasteFrom).filter((l) => /\[(paste|clipboard-paste)\]/.test(l))
    const lines = pasteLines.slice(-12)
    note('E20-paste', { outcome: pasted.outcome, ...(pasted.reason ? { reason: pasted.reason } : {}), ...(pasted.note ? { note: pasted.note } : {}), lines })
    if (pasted.outcome !== 'sent') note('E20-screen', (await screenOf(page, id)).split('\n').filter((l) => l.trim()).slice(-20))
    expect(pasted, `the route did not send the picture: ${JSON.stringify(pasted)}`).toEqual({ outcome: 'sent' })
    // The assistant's own placeholder, in its prompt and then in the line it took, on this tab's screen.
    await shows(page, id, /\[Image #1\]/, 'E20-placeholder', 30_000)
    // No picture path or content in the lines the paste module printed for it (the tags [paste] and [clipboard-paste]), and at least one such line: a check of no line passes on nothing.
    expect(pasteLines.length, 'the paste module logged no line for the paste').toBeGreaterThan(0)
    for (const l of pasteLines) expect(l, 'a line names a picture\'s path').not.toMatch(/\.(png|jpe?g)\b|[\\/]\.aicc[\\/]/i)
    await closeTab(page, PICTURE.label, false)
  })

  // E15 (2.1.3-beta.31, lane L7): NOT the planned reproduction row. See the header for
  // what it checks and what it does not.
  test('E15: a canvas decision for a Claude Code tab through the session helper is held, and the holder\'s screen reading says why, as a word and row counts, never screen text', async () => {
    test.setTimeout(180_000)
    const page = pageOf()
    const from = mainLines.length
    const id = await launchConfig(page, POST.label)
    run.e15Tab = id
    await routeOf(id, from)
    await shows(page, id, 'FAKE-CLI READY', 'E15-banner', 60_000)
    // As the canvas files it: the render, then the approval's marker line with the canvas's own fields.
    const rendered = await page.evaluate(async (sid) => {
      const c = (window as unknown as { electronAPI: { canvas: { render: (a: unknown) => Promise<{ canvasId: string; versionId: string }> } } }).electronAPI.canvas
      return c.render({ sessionId: sid, source: { mode: 'design', html: '<!doctype html><p>E15</p>' } })
    }, id)
    const line = approvalMarkerLineFor(rendered.versionId, rendered.canvasId)
    run.e15Line = line
    const delivery = await page.evaluate(async ([sid, cid, l, vid]) => {
      const c = (window as unknown as { electronAPI: { canvas: { agentMarker: (a: unknown) => Promise<{ delivery: string; reason?: string }> } } }).electronAPI.canvas
      return c.agentMarker({ sessionId: sid, canvasId: cid, line: l, ref: { versionId: vid, verdict: 'approved' } })
    }, [id, rendered.canvasId, line, rendered.versionId] as const)
    note('E15-filed', { delivery })
    expect(delivery.delivery, `the marker was not filed: ${JSON.stringify(delivery)}`).toMatch(/^(sent|queued)$/)
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const heldRe = new RegExp(`\\[canvas-marker\\] ${esc}: a marker for Claude Code is held: (.*)$`)
    const until = Date.now() + 60_000
    let held: string | null = null
    while (Date.now() < until && held === null) {
      for (const l of mainLines.slice(from)) { const m = heldRe.exec(l); if (m) { held = m[1]; break } }
      if (held === null) await sleep(500)
    }
    note('E15-held', held)
    expect(held, 'no "held:" line for the marker within 60 s').not.toBeNull()
    const why = claudeWhyOfTag(held)
    expect(why, `the held line names no rule: ${held}`).not.toBeNull()
    expect(CLAUDE_NOT_READY_WHYS).toContain(why!.why)
    expect(why!.rows).toBeGreaterThan(0)
    // Never a row's text: the fake CLI's own words are not in it.
    expect(held).not.toContain('FAKE-CLI')
    expect(held).not.toContain('echo:')
  })

  test('E15: closed, the tab\'s decision is kept as not reached, listed with Send again, and Dismiss removes it', async () => {
    test.setTimeout(120_000)
    const page = pageOf()
    const id = run.e15Tab!
    await closeTab(page, POST.label, false)
    type Notice = { key: string; line: string; reason?: string; ended: boolean }
    const api = (sid: string) => page.evaluate(async (s) => (window as unknown as { electronAPI: { canvas: { decisionNotices: (a: unknown) => Promise<unknown> } } }).electronAPI.canvas.decisionNotices({ sessionId: s }), sid)
    let notices: Notice[] = []
    const until = Date.now() + 30_000
    while (Date.now() < until) {
      notices = (await api(id)) as Notice[]
      if (notices.length > 0) break
      await sleep(500)
    }
    note('E15-notices', notices.map((n) => ({ reason: n.reason, ended: n.ended })))
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({ line: run.e15Line, ended: true, reason: 'session-gone' })
    const dismissed = await page.evaluate(async ([s, k]) => (window as unknown as { electronAPI: { canvas: { decisionDismiss: (a: unknown) => Promise<{ dismissed: boolean }> } } }).electronAPI.canvas.decisionDismiss({ sessionId: s, key: k }), [id, notices[0].key] as const)
    expect(dismissed).toEqual({ dismissed: true })
    expect(await api(id)).toEqual([])
  })

  // E16 (2.1.3-beta.31, lane L16.6; after E15, while the machine E1 added
  // is there): the owner's form, `--dangerously-load-development-channels server:<name>`, in a
  // config's extra CLI arguments. The saved config passes the spawn's door, its tab starts through
  // the session helper, the program gets the two words last, as typed, one argument each (the fake
  // CLI's argv, in hex, so where an argument ends shows on every system), and the tab wears the
  // channel mark whose tooltip names the channel. Real Claude Code's warning on that start is
  // tests/live/remote-extra-args.live.ts.
  test('E16: a config whose extra arguments load a development channel starts through the session helper; the program gets the words as typed, one argument each, and the tab wears the channel mark', async () => {
    test.setTimeout(180_000)
    const page = pageOf()
    const from = mainLines.length
    const id = await launchConfig(page, CHANNEL.label)
    const route = await routeOf(id, from)
    note('E16-route', route.line)
    await shows(page, id, 'FAKE-CLI READY', 'E16-banner', 60_000)
    await type(page, id, 'argv\r')
    const hexOf = (s: string): string => Buffer.from(s, 'utf8').toString('hex')
    const last = `,${CHANNEL_WORDS.map(hexOf).join(',')}`
    // The argv line wraps over several rows at the terminal's width: read with the rows joined.
    const joined = async (): Promise<string> => (await screenOf(page, id)).split('\n').join('')
    await expect.poll(joined, { timeout: 30_000, message: 'E16: no argv line ending in the two words' }).toMatch(new RegExp(`argv \\d+: [0-9a-f,]*${last}`))
    const argv = /argv (\d+): ([0-9a-f,]+)/.exec(await joined())
    note('E16-argv-count', argv ? Number(argv[1]) : null)
    expect(argv, 'no argv line').not.toBeNull()
    // The two words are the program's last arguments, one each, as typed.
    expect(argv![2].split(',').slice(-2), 'the two words are not the program\'s last arguments').toEqual(CHANNEL_WORDS.map(hexOf))
    const mark = page.locator('[data-testid="tab-extra-args-mark-channel"]').first()
    await expect(mark, 'the tab wears no channel mark').toBeVisible({ timeout: 10_000 })
    expect(await mark.getAttribute('aria-label')).toContain(`Channels: ${CHANNEL_WORDS[1]} (development)`)
    await closeTab(page, CHANNEL.label, false)
  })

  if (IS_WIN) {
    test('E13: a config made in the config editor for the machine added as Windows takes a drive path under a folder with a space and an apostrophe, and its tab starts there through the session helper', async () => {
      test.setTimeout(180_000)
      const page = pageOf()
      const { dialog, said, save } = await newSshConfigDialog(page, DIALOG_FOLDER)
      // The picked machine is the one Add recorded as Windows: the editor reads it, and takes the folder (no state under Folder).
      await expect(said, 'the editor refused the drive path for the machine added as Windows').toHaveCount(0, { timeout: 10_000 })
      const from = mainLines.length
      await save.click()
      await expect(dialog).toHaveCount(0, { timeout: 10_000 })
      // What the dialog saved names no Remote OS (nothing set by hand): the machine's record decides it.
      const savedSsh = (): Record<string, unknown> | null => dialogConfig()?.sshConfig ?? null
      await expect.poll(savedSsh, { timeout: 15_000 }).not.toBeNull()
      note('E13-saved', savedSsh())
      expect(savedSsh()?.remotePath).toBe(DIALOG_FOLDER)
      // The pick wrote the machine's own target, never a typed one.
      expect(savedSsh(), 'the saved target is not the machine\'s').toMatchObject({ host: hosts.host, port: hosts.port, username: hosts.user })
      expect(savedSsh()?.remoteOs, 'the dialog-made config names a Remote OS').toBeUndefined()
      // A new config is launched when it is created.
      const id = await openSession(page, DIALOG_LABEL)
      const route = await routeOf(id, from)
      note('E13-route', route.line)
      expect(route.line).toMatch(new RegExp(onMachine(run.did!)))
      await shows(page, id, 'FAKE-CLI READY', 'E13-banner', 60_000)
      await type(page, id, 'pwd\r')
      // A Windows path's letters in either case.
      await shows(page, id, new RegExp(`cwd: (${escape(DIALOG_FOLDER)}|${escape(run.dialogFolderReal!)})$`, 'mi'), 'E13-folder')
      await closeTab(page, DIALOG_LABEL, false)
    })
  } else {
    test('E13: the control on a Linux or macOS app machine: a config made in the config editor for the machine added there refuses a drive path in the spawn door\'s sentence (the state under Folder, on its hover), and Save is held', async () => {
      test.setTimeout(60_000)
      const page = pageOf()
      const folder = 'C:\\Users\\O\'Brien\\My Work'
      const { dialog, said, save } = await newSshConfigDialog(page, folder)
      // The added machine (a Linux machine or a Mac): the door's own sentence, which names the colon.
      await expect(said, 'the editor took a drive path for a Linux machine or a Mac').toHaveAttribute('title', remoteFolderRefusal(folder, false)!, { timeout: 10_000 })
      await expect(save).toBeDisabled()
      note('E13-control', await said.getAttribute('title'))
      await page.locator('[data-testid="config-editor-cancel"]').click()
      await expect(dialog).toHaveCount(0, { timeout: 10_000 })
    })
  }

  test('E4: kept through a quit: the app quits with Save sessions, and opened again the tab re-attaches to the same session, its output replayed', async () => {
    test.setTimeout(300_000)
    let page = pageOf()
    const id = run.keyTab!
    const sid = run.helperSid!
    await openSession(page, KEY.label)
    await type(page, id, 'before-quit\r')
    await shows(page, id, 'echo: before-quit', 'E4-before')
    // The quit a user makes: the app asks, and Save sessions keeps the tab for the next start.
    const app = live!.app
    const exited = new Promise<number | null>((resolve) => app.process().once('exit', (code) => resolve(code)))
    await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0) })
    const save = page.locator('[data-testid="close-dialog-save"]')
    await expect(save, 'the app did not ask before it quit').toBeVisible({ timeout: 20_000 })
    await save.click()
    const code = await Promise.race([exited, sleep(60_000).then(() => 'timeout' as const)])
    note('E4-quit', { exit: code })
    if (code === 'timeout') { hardKill(app); throw new Error('the app did not quit within 60 s of Save sessions') }
    live = null
    // The session outlives the app on the machine: its holder still runs there.
    const holders = processes().filter((p) => (IS_WIN ? hasWord(p.args, sid) : p.args.includes(` ${sid} `)) && / hold /.test(p.args))
    note('E4-holder-after-quit', holders.map((p) => p.args.replace(machineHome, '~').slice(0, 300)))
    expect(holders.length, 'the kept session\'s holder is not running on the machine after the quit').toBe(1)
    // The control of E7's two "none left" reads: while this holder runs, each finds it (a read of an
    // absence that cannot find a live holder, as when the command line names the folder in another form, would pass for nothing).
    const seenBy = { heldOf: heldOf(run.did!).map((p) => p.pid), helperProcessesOf: helperProcessesOf(run.did!).map((p) => p.pid) }
    const blind = Object.entries(seenBy).filter(([, pids]) => !holders.every((h) => pids.includes(h.pid))).map(([name]) => name)
    note('E4-holder-seen-by', { holder: holders.map((p) => p.pid), ...seenBy })
    expect(blind, `E7's reads of what is left do not find the kept session's holder, which runs now (${blind.join(', ')}); its command line: ${holders[0]?.args.replace(machineHome, '~').slice(0, 300)}`).toEqual([])
    const from = mainLines.length
    live = await relaunch('2')
    page = live.page
    const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
    await expect(prompt, 'the app did not offer the saved tab again').toBeVisible({ timeout: 30_000 })
    // The first press a user makes in a start: a window that draws and takes no input (issue #816) fails here, its readings kept.
    await clickKept(prompt.getByRole('button', { name: 'Resume', exact: true }), 'E4-resume', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }), {
      dataDir, repoRoot: WATCH_REPO_ROOT, record: note,
      attach: (name, body) => test.info().attach(name, { body, contentType: 'application/json' }),
    })
    // 2.1.3-beta.42 (#825, every session back behind one cover): the Resume answer brings the tab back behind the Restoring cover and the app
    // starts it itself, so its route is told before anyone opens it: the machine answers, and the tab re-attaches to the session it kept.
    const behind = await routeOf(id, from)
    note('E4-route-behind-the-cover', behind.line)
    expect(behind.helperSid, 'the tab was not started behind the cover, on the session it had before the quit').toBe(sid)
    await expect(page.getByTestId('restoring-overlay'), 'the Restoring cover did not go by itself').toHaveCount(0, { timeout: 45_000 })
    const again = await openSession(page, KEY.label)
    note('E4-tab', { sameId: again === id })
    const route = await routeOf(again, from)
    note('E4-route', route.line)
    expect(route.helperSid, 'the tab did not re-attach to the session it had before the quit').toBe(sid)
    run.keyTab = again
    await shows(page, again, 'echo: before-quit', 'E4-replay', 60_000)
    await type(page, again, 'after-quit\r')
    await shows(page, again, 'echo: after-quit', 'E4-after')
  })

  // E4b (2.1.3-beta.42, WAIT42 PR 7): the same quit with Save sessions, and the machine silent when the app opens: its sshd's listening process is
  // stopped with SIGSTOP (the Linux entries, where the job gives the sshd's folder, as E3b). The kernel still completes a connection to it and nobody
  // ever answers. Two limits hold: the app's own connect limit (its ssh's ConnectTimeout, 8 s, which covers the wait for the machine's first line)
  // and the run's limit for one session (10 s). The app's comes first: the tab's start says its machine was not reached and the run keeps the tab
  // with the design's word, No answer; the run's 10 s stands behind it, with the same word. Read in this order: the cover up, the tab's own row on
  // it kept with that word, the count, the cover gone by itself, the tab in the list. Only then SIGCONT, in the finally block, and the tab, opened,
  // is on the session it kept, as E4's was.
  if (SSHD_DIR !== '') test('E4b: the machine silent when the saved tab is resumed: the cover keeps the tab with No answer and goes by itself, and it attaches to the same session once the machine answers', async () => {
    test.setTimeout(480_000)
    let page = pageOf()
    const id = run.keyTab!
    const sid = run.helperSid!
    const app = live!.app
    const exited = new Promise<number | null>((resolve) => app.process().once('exit', (code) => resolve(code)))
    await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0) })
    const save = page.locator('[data-testid="close-dialog-save"]')
    await expect(save, 'the app did not ask before it quit').toBeVisible({ timeout: 20_000 })
    await save.click()
    const code = await Promise.race([exited, sleep(60_000).then(() => 'timeout' as const)])
    if (code === 'timeout') { hardKill(app); throw new Error('the app did not quit within 60 s of Save sessions') }
    live = null
    // --norc: what these scripts print is read, and bash reads ~/.bashrc first for a child Node starts (its stdin is a socket); the job's prints a line.
    const sshd = (script: string) => spawnSync('bash', ['--norc', '-c', script], { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', SSHD_DIR }, encoding: 'utf8', timeout: 30_000 })
    // The first line the machine says on a new connection, waited for `secs`: status 0 means the connection was taken.
    const firstLine = (secs: number) => sshd(`exec 3<>/dev/tcp/127.0.0.1/2222 || exit 2; line=; IFS= read -r -t ${secs} line <&3; printf '%s' "$line"`)
    let stopped = false
    try {
      expect(sshd('sudo -n kill -STOP "$(cat "$SSHD_DIR/sshd.pid")"').status, 'the sshd process was not stopped').toBe(0)
      stopped = true
      expect(sshd('ps -o stat= -p "$(cat "$SSHD_DIR/sshd.pid")"').stdout.trim(), 'the sshd process is not in the stopped state').toMatch(/^T/)
      const silent = firstLine(3)
      expect([silent.status, silent.stdout], 'the stopped sshd did not take the connection and stay silent').toEqual([0, ''])
      live = await relaunch('3')
      page = live.page
      const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
      await expect(prompt, 'the app did not offer the saved tab again').toBeVisible({ timeout: 30_000 })
      const from = mainLines.length
      const pressed = Date.now()
      await clickKept(prompt.getByRole('button', { name: 'Resume', exact: true }), 'E4b-resume', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }), {
        dataDir, repoRoot: WATCH_REPO_ROOT, record: note,
        attach: (name, body) => test.info().attach(name, { body, contentType: 'application/json' }),
      })
      await expect(page.getByTestId('restoring-overlay'), 'the Restoring cover was not drawn with the machine silent').toBeVisible({ timeout: 10_000 })
      // The tab's own row and the count, read in one pass: with a tab kept the cover stays 2 s after the run has ended.
      const keptRow = () => page.evaluate((label) => {
        const cover = document.querySelector('[data-testid="restoring-cover"]')
        const row = [...(cover?.querySelectorAll('[data-testid="restoring-chip"][data-st="kept"]') ?? [])].find((c) => (c.textContent ?? '').includes(label))
        if (!cover || !row) return null
        const read = (el: Element | null) => el?.textContent ?? ''
        return { why: read(row.querySelector('[data-testid="restoring-chip-why"]')), count: read(cover.querySelector('[data-wait-number]')), note: read(cover.querySelector('[data-wait-note]')) }
      }, KEY.label)
      await expect.poll(keptRow, { message: 'the cover did not keep the tab with No answer and count it', timeout: 30_000, intervals: [100] }).toEqual({ why: 'No answer', count: '0 of 1 sessions', note: '1 kept' })
      note('E4b-kept-after-ms', Date.now() - pressed)
      await expect(page.getByTestId('restoring-overlay'), 'the Restoring cover did not go by itself with the machine silent').toHaveCount(0, { timeout: 30_000 })
      note('E4b-cover-gone-after-ms', Date.now() - pressed)
      await expect(page.locator(`[data-session-id="${id}"]`), 'the tab is not in the list').toHaveCount(1, { timeout: 15_000 })
      note('E4b-tab-word', await tabWord(page, id))
      // The app's own word of the try: the machine was not reached at this tab's start, so the tab waits for it and only attaches.
      await expect.poll(() => mainLines.slice(from).some((l) => l.includes('was not reached at its start')), { message: 'the app did not say the tab\'s machine was not reached', timeout: 10_000 }).toBe(true)
    } finally {
      if (stopped) sshd('sudo -n kill -CONT "$(cat "$SSHD_DIR/sshd.pid")"')
    }
    expect(firstLine(10).stdout, 'the sshd did not answer again').toMatch(/^SSH-/)
    // The machine answers: the tab, opened, attaches to the session the machine kept, its output replayed (E4's own end).
    const again = await openSession(page, KEY.label)
    expect(again, 'the tab is the same one').toBe(id)
    run.keyTab = again
    // Its screen replays the session it had before the quit: the machine kept it, and the tab is on it (the same helper session `sid`).
    await shows(page, again, 'echo: after-quit', 'E4b-replay', 240_000)
    expect(heldOf(run.did!).some((p) => (IS_WIN ? hasWord(p.args, sid) : p.args.includes(` ${sid} `))), 'the kept session no longer runs on the machine').toBe(true)
    await type(page, again, 'after-silence\r')
    await shows(page, again, 'echo: after-silence', 'E4b-after')
  })

  // E4c (2.1.3-beta.43, WAIT42 PR 8): the same quit with Save sessions, and the kept session left out at the next start: its chip unticked (with no
  // other saved tab, none is chosen, so Resume is off) and Don't open. No tab opens, its program still runs on the machine, and it stands under Left
  // running; its card, pressed, attaches to the same session, so the legs after find the tab as E4b left it.
  test('E4c: a kept session left out at the next start runs on, stands under Left running, and its card attaches to it again', async () => {
    test.setTimeout(300_000)
    let page = pageOf()
    const id = run.keyTab!
    const sid = run.helperSid!
    const app = live!.app
    const exited = new Promise<number | null>((resolve) => app.process().once('exit', (code) => resolve(code)))
    await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0) })
    const save = page.locator('[data-testid="close-dialog-save"]')
    await expect(save, 'the app did not ask before it quit').toBeVisible({ timeout: 20_000 })
    await save.click()
    const code = await Promise.race([exited, sleep(60_000).then(() => 'timeout' as const)])
    if (code === 'timeout') { hardKill(app); throw new Error('the app did not quit within 60 s of Save sessions') }
    live = null
    live = await relaunch('2b')
    page = live.page
    const keep = {
      dataDir, repoRoot: WATCH_REPO_ROOT, record: note,
      attach: (n: string, body: string) => test.info().attach(n, { body, contentType: 'application/json' }),
    }
    const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
    await expect(prompt, 'the app did not offer the saved tab again').toBeVisible({ timeout: 30_000 })
    const chip = prompt.getByRole('checkbox', { name: new RegExp(escape(KEY.label)) })
    await expect(chip).toHaveAttribute('aria-checked', 'true')
    await clickKept(chip, 'E4c-untick', () => expect(chip).toHaveAttribute('aria-checked', 'false'), keep)
    await expect(prompt.getByRole('button', { name: 'Resume', exact: true })).toBeDisabled()
    await clickKept(prompt.getByRole('button', { name: 'Don\'t open', exact: true }), 'E4c-dont-open', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }), keep)
    await page.locator('[data-testid="panel-tab-running"]').click()
    const card = page.locator(`[data-testid="left-running-card"][data-session-id="${id}"]`)
    await expect(card, 'the session left out does not stand under Left running').toBeVisible({ timeout: 15_000 })
    await expect(page.locator(`[data-terminal-session="${id}"]`), 'a tab was opened for a session left out').toHaveCount(0)
    expect(heldOf(run.did!).some((p) => (IS_WIN ? hasWord(p.args, sid) : p.args.includes(` ${sid} `))), 'the session left out no longer runs on the machine').toBe(true)
    // The card reads what its machine says before a press opens anything.
    await expect(card.getByTestId('left-running-state')).toHaveAttribute('data-lr', 'ready', { timeout: 45_000 })
    const from = mainLines.length
    await clickKept(card, 'E4c-open', () => expect(page.locator(`[data-terminal-session="${id}"]`)).toHaveCount(1, { timeout: 30_000 }), keep)
    const route = await routeOf(id, from)
    note('E4c-route', route.line)
    expect(route.helperSid, 'the card did not attach to the session left running').toBe(sid)
    await shows(page, id, 'echo: after-quit', 'E4c-replay', 60_000)
    await type(page, id, 'after-left\r')
    await shows(page, id, 'echo: after-left', 'E4c-after')
  })

  // Command buttons v1, PR 2 (review fix round): the first press of a button set to This computer, on a partner never
  // opened in this start (E4's quit ended this computer's partner, and a start opens none). The press opens it and types
  // its line at the shell's first output, so each system's own shell must take what is typed before its prompt: once, no
  // keystroke lost. This start keeps the app's own storage choice (keep-store-choice.cjs), so the button's secret is
  // saved here on Linux too (E17's first start could not), before this computer's partner starts, and that shell has it.
  test('E19: a button set to This computer, pressed before this computer\'s partner was ever opened in this start, opens it and runs its line once, with its secret', async () => {
    test.setTimeout(120_000)
    const page = pageOf()
    const id = await openSession(page, KEY.label)
    const here = `${id}-partner-here`
    const store = await storageOf(live!.app)
    note('E19-secret-store', { available: store.available, backend: store.backend })
    const secretAgain = await page.evaluate(([k, v]) => (window as unknown as { electronAPI: { credentials: { save: (id: string, pw: string) => Promise<boolean> } } }).electronAPI.credentials.save(k, v), [commandSecretKey(HERE_BUTTON.id), HERE_SECRET] as const)
    expect(secretAgain, `the app did not save the button's secret in this start; its credentials lines: ${mainLines.filter((l) => l.includes('[credentials]')).slice(-5).join(' | ') || 'none'}`).toBe(true)
    // Never opened in this start: no terminal of it yet.
    await expect(page.locator(`[data-terminal-session="${here}"]`)).toHaveCount(0)
    const chip = page.locator(`[data-testid="command-row"] [data-testid="command-chip"][data-command-id="${HERE_BUTTON.id}"]`)
    await expect(chip).toBeVisible({ timeout: 15_000 })
    await chip.click()
    await expect(page.locator(`[data-terminal-session="${here}"][data-terminal-active]`)).toHaveCount(1, { timeout: 15_000 })
    const want = `HSECRET:${HERE_SECRET}:END`
    await shows(page, here, want, 'E19-first-press', 45_000)
    // Once: a second write of the line would print it again.
    await sleep(IS_WIN ? 3000 : 1500)
    const screen = await screenOf(page, here)
    const times = screen.split(want).length - 1
    note('E19', { times, rows: screen.split('\n').filter((l) => l.trim()).slice(-8).map((l) => l.split(HERE_SECRET).join('<secret>')) })
    expect(times, 'the first press ran its line more than once').toBe(1)
    await page.locator('[data-testid="partner-header"]:visible [data-testid="partner-back"]').click()
    await expect(page.locator(`[data-terminal-session="${id}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
  })

  // E22 (2.1.3-beta.44): New conversation each time, on the machine. The app learns a tab's conversation from the stand-in's hooks
  // at its first turn; what the next run's line then carries is what the switch decides.
  test('E22: a Claude Code config with New conversation each time, on the machine: restarted, and closed and opened again, its program starts a new conversation', async () => {
    test.setTimeout(600_000)
    const page = pageOf()
    await collectHookEvents(page)
    for (const config of [SAME, EACH]) {
      const from = mainLines.length
      const id = await launchConfig(page, config.label)
      const { helperSid } = await routeOf(id, from)
      const first = await cliRun(helperSid, [], `E22 ${config.label}`)
      expect(carriedOn(first), 'a new tab carries no conversation on').toBeUndefined()
      const one = await runName(page, id, [], `E22 ${config.label}`)
      await rc1Ready(page, id, `E22-${config.id}`, 90_000)
      const since = Date.now()
      await type(page, id, 'hello\r')
      await expect.poll(() => hookSeen(page, id, 'Stop', since), { timeout: 60_000, message: 'the turn\'s end did not reach the app' }).toBe(true)
      await openSession(page, config.label)
      await page.locator('[data-testid="strip-restart"]').filter({ visible: true }).click()
      await confirmRestart(page)
      const second = await cliRun(helperSid, first.map((p) => p.pid), `E22 ${config.label}, restarted`)
      const two = await runName(page, id, [one], `E22 ${config.label}, restarted`)
      note(`E22-${config.id}`, { first: one, second: two, carried: carriedOn(second)?.slice(0, 8) ?? null })
      if (config === SAME) expect(carriedOn(second)?.slice(0, 8), 'without the switch a Restart carries the conversation on').toBe(one)
      else expect(carriedOn(second), 'with the switch a Restart carries none on').toBeUndefined()
      await closeTab(page, config.label, false)
      if (config !== EACH) continue
      const after = mainLines.length
      const reopened = await launchConfig(page, config.label)
      const route = await routeOf(reopened, after)
      const third = await cliRun(route.helperSid, [...first, ...second].map((p) => p.pid), 'E22 opened again')
      expect(carriedOn(third), 'opened again, it carries none on').toBeUndefined()
      await runName(page, reopened, [one, two], 'E22 opened again')
      await closeTab(page, config.label, false)
    }
  })

  test('E7: every tab closed, the kept one ended, Remove takes the machine away: its folder is gone and no helper process of it is left', async () => {
    test.setTimeout(300_000)
    const page = pageOf()
    const did = run.did!
    await openSession(page, KEY.label)
    await closeTab(page, KEY.label, true)
    // Every session of the machine ends with its tab (a partner the quit left ends on its away clock).
    const held = await holdersGone(did, 180_000)
    note('E7-held-before-remove', held)
    expect(held, 'a session holder of the machine still runs after its tabs were closed').toEqual([])
    await removeMachine(page, did, 'key')
    const until = Date.now() + 30_000
    while (Date.now() < until && helperProcessesOf(did).length > 0) await sleep(500)
    const left = helperProcessesOf(did)
    note('E7', { folder: fs.existsSync(deviceFolder(machineHome, did)), processes: left.map((p) => p.args.replace(machineHome, '~').slice(0, 300)) })
    expect(fs.existsSync(deviceFolder(machineHome, did)), 'the helper\'s folder is still on the machine').toBe(false)
    expect(left, 'a helper process of the machine is still running').toEqual([])
  })

  test('E8: a Terminal only config whose folder holds & is refused at the spawn\'s door with its sentence, and its tab starts nothing (lane L7 part 2g)', async () => {
    test.setTimeout(120_000)
    const page = pageOf()
    const from = mainLines.length
    const id = await launchConfig(page, AMPERSAND.label)
    // The tab writes a launch that failed in its terminal (TerminalView, describeLaunchFailure): the door's
    // one line, the refused field and its sentence, which the rows may wrap; read without white space.
    const flat = (s: string) => s.replace(/\s+/g, '')
    const want = flat(`ssh.remotePath: ${AMPERSAND_REFUSED}`)
    const until = Date.now() + 30_000
    let screen = ''
    while (Date.now() < until && !flat(screen).includes(want)) { screen = await screenOf(page, id); await sleep(250) }
    note('E8-screen', screen.split('\n').filter((l) => l.trim()).slice(-20))
    expect(flat(screen), 'the tab does not show the door\'s sentence').toContain(want)
    expect(flat(screen)).toContain(flat('Failed to launch session: Invalid parameters'))
    // Nothing started: no line of the main process routes it or starts its ssh.
    await sleep(3000)
    const started = mainLines.slice(from).filter((l) => l.includes(`${id}:`) && /\[(remote-helper|ssh)\]/.test(l))
    note('E8-lines', started)
    expect(started, 'a main-process line says the refused tab started').toEqual([])
    await closeTab(page, AMPERSAND.label, false)
  })

  if (IS_WIN) {
    test('E9: with the machine removed, the start of a Terminal only config asks to set the machine up and starts nothing (lane L7 part 2g; 2.1.3-beta.45)', async () => {
      test.setTimeout(180_000)
      const page = pageOf()
      const from = mainLines.length
      await page.locator('[data-testid="panel-tab-saved"]').click()
      const row = page.locator('[data-testid="config-row"]').filter({ hasText: USUAL.label }).first()
      await expect(row, `no saved config row for ${USUAL.label}`).toBeVisible({ timeout: 15_000 })
      await row.press('Enter')
      // The window that sets this machine up; nothing has started and nothing is asked of the machine (ADR-046).
      const setUp = page.locator('[data-testid="look-machine-window"]')
      await expect(setUp).toBeVisible({ timeout: 30_000 })
      await expect(setUp).toContainText('Set up this machine')
      await setUp.getByTestId('look-window-cancel').click()
      await expect(setUp).toHaveCount(0, { timeout: 15_000 })
      await sleep(2000)
      note('E9-lines', mainLines.slice(from).filter((l) => l.includes('[remote-helper]')).slice(-20))
      expect(mainLines.slice(from).some((l) => l.includes('the usual SSH path')), 'something took the usual SSH path').toBe(false)
      await page.locator('[data-testid="panel-tab-running"]').click()
      await expect(page.locator('.session-card').filter({ hasText: USUAL.label })).toHaveCount(0)
    })

    test('E14: the steps the dialog\'s own sentence names, on the machine E7 removed: the dialog-made config is saved with ~, the machine is added, then the config\'s folder is changed to the drive path and its tab starts there through the session helper', async () => {
      test.setTimeout(480_000)
      const page = pageOf()
      if (!dialogConfig()?.id) throw new Error('E14: the config E13 made in the config editor is not saved')
      const savedSsh = (): Record<string, unknown> | null => dialogConfig()?.sshConfig ?? null
      // The machine is not added now: the config opens with its target drawn as its own row (not added), the drive path gets the one sentence to add it first (D25) on the state under Folder, and Save is held.
      let edit = await editConfigDialog(page, DIALOG_LABEL)
      await expect(edit.said, 'the editor did not say to add the machine first for a machine that is not added').toHaveAttribute('title', DRIVE_PATH_NEEDS_MACHINE, { timeout: 15_000 })
      await expect(edit.save).toBeDisabled()
      // The sentence's own way out: a folder under ~ for now.
      await edit.folder.fill('~')
      await expect(edit.said, 'the editor refused ~').toHaveCount(0, { timeout: 10_000 })
      await edit.save.click()
      await expect(edit.dialog).toHaveCount(0, { timeout: 10_000 })
      await expect.poll(() => savedSsh()?.remotePath, { timeout: 15_000 }).toBe('~')
      // Add the machine, from the KEY config as E1 does: this job's app carries the Windows row's
      // files alone (ci.yml writes its manifest --only-present), and a config that names no Remote OS
      // is first asked for a Linux machine or a Mac, which needs a Linux row's file; every package
      // carries every row. That Add, asked again for Windows, runs in the Windows host live file
      // (tests/live/remote-windows-host.live.ts, 4b) on both Windows legs.
      const did = await addMachine(page, KEY.id, 'E14')
      await checkMachine(page, did, 'E14')
      note('E14-card', (await cardOf(page, did).innerText()).split('\n').filter((l) => l.trim()))
      expect(savedSsh()?.remoteOs, 'Add set a Remote OS on the config').toBeUndefined()
      // Then change the folder to the drive path: the dialog now takes it, for the machine added as Windows.
      edit = await editConfigDialog(page, DIALOG_LABEL)
      await edit.folder.fill(DIALOG_FOLDER)
      await expect(edit.said, 'the editor refused the drive path for the machine added from the config').toHaveCount(0, { timeout: 15_000 })
      await edit.save.click()
      await expect(edit.dialog).toHaveCount(0, { timeout: 10_000 })
      await expect.poll(() => savedSsh()?.remotePath, { timeout: 15_000 }).toBe(DIALOG_FOLDER)
      note('E14-saved', savedSsh())
      expect(savedSsh()?.remoteOs, 'the config names a Remote OS').toBeUndefined()
      // Its tab starts in that folder, through the session helper on the machine this test added.
      const from = mainLines.length
      const id = await launchConfig(page, DIALOG_LABEL)
      const route = await routeOf(id, from)
      note('E14-route', route.line)
      expect(route.line).toMatch(new RegExp(onMachine(did)))
      await shows(page, id, 'FAKE-CLI READY', 'E14-banner', 60_000)
      await type(page, id, 'pwd\r')
      // A Windows path's letters in either case.
      await shows(page, id, new RegExp(`cwd: (${escape(DIALOG_FOLDER)}|${escape(run.dialogFolderReal!)})$`, 'mi'), 'E14-folder')
      await closeTab(page, DIALOG_LABEL, false)
      // The machine goes again, as E7 left it, before the saved password's case.
      const held = await holdersGone(did, 180_000)
      note('E14-held-before-remove', held)
      expect(held, 'a session holder of the machine still runs after its tab was closed').toEqual([])
      await removeMachine(page, did, 'E14')
    })
  }

  test('E23: after an update, Set up on the row of page 2 adds the machine, and the session saved for it starts there and answers', async () => {
    test.setTimeout(600_000)
    await quitWithNoTabs('E23')
    const config = path.join(dataDir, 'resources', 'CONFIG')
    const read = <T>(name: string): T => JSON.parse(fs.readFileSync(path.join(config, name), 'utf8')) as T
    const write = (name: string, v: unknown) => fs.writeFileSync(path.join(config, name), JSON.stringify(v, null, 2))
    const meta = read<Record<string, unknown>>('app-meta.json')
    delete meta.updateFlow
    write('app-meta.json', { ...meta, setupVersion: '2.1.2', lastRunVersion: '2.1.2', lastSeenVersion: '2.1.2' })
    const saved = read<Array<Record<string, unknown>>>('configs.json').find((c) => c.id === KEY.id)
    if (!saved) throw new Error('E23: the key config is not saved')
    const { id: configId, ...fields } = saved
    write('session-state.json', { sessions: [{ ...fields, id: 'tabE2eAfterUpdate', configId }], activeSessionId: 'tabE2eAfterUpdate', savedAt: Date.now() })

    live = await relaunch('23')
    const page = live.page
    await expect(page.getByTestId('look-whats-new')).toBeVisible({ timeout: 40_000 })
    await page.getByTestId('look-main').click()
    const finish = page.getByTestId('look-finish')
    await expect(finish).toBeVisible({ timeout: 40_000 })
    const row = finish.getByTestId(`look-machine-${hosts.user}@${hosts.host}:${hosts.port}`)
    await expect(row.getByTestId('look-machine-sessions')).toContainText(KEY.label)
    await row.getByTestId('look-machine-act').click()
    await expect(row, 'Set up on page 2 did not finish').toHaveAttribute('data-state', 'done', { timeout: 240_000 })
    await page.getByTestId('look-main').click()
    await expect(finish).toHaveCount(0, { timeout: 20_000 })
    await expect(page.getByTestId('resume-sessions-dont-open')).toHaveCount(0)
    // A tab with no mark of its own may be started twice (the look for a session an earlier build left, then the new one), so
    // the screen is read off whichever run stands.
    await expect.poll(async () => (await screenOf(page, await openSession(page, KEY.label))).includes('FAKE-CLI READY'), { timeout: 180_000, message: 'the saved tab did not start on the machine' }).toBe(true)
    const id = await openSession(page, KEY.label)
    await type(page, id, 'back\r')
    await shows(page, id, 'echo: back', 'E23-echo')
    // The machine goes again, as E7 left it, before the saved password's case.
    await openPage(page, 'machines')
    const did = await page.locator('[data-testid="remote-machine"]').first().getAttribute('data-did', { timeout: 30_000 })
    if (!did) throw new Error('E23: the machine added from page 2 names no device id')
    await openSession(page, KEY.label)
    await closeTab(page, KEY.label, true)
    const held = await holdersGone(did, 180_000)
    note('E23-held-before-remove', held)
    expect(held, 'a session holder of the machine still runs after its tab was closed').toEqual([])
    await removeMachine(page, did, 'E23')
  })

  if (SAVED_PASSWORD_CASE) {
    test('a saved password (a Linux, macOS or Windows app machine): saved through the app, read back by its next start, the password-only machine is added, checked and opened, every ssh signed in by the app\'s askpass with it', async () => {
      // 2.1.3-beta.32, lane L6: 180 s more for the screens' second machine (Add, then Remove).
      test.setTimeout(600_000)
      let page = pageOf()
      const storage = await storageOf(live!.app)
      /** What the app's storage is, in one line for the job's summary (written once the storage is known). */
      let backendLine = ''
      if (IS_LINUX) {
        const service = need('REMOTE_APP_SECRET_SERVICE')
        // What the app's main process sees of the D-Bus session and the keyring, and, as the control, what a
        // bare Electron (fact F21's probe) reads here under the app's own launch environment: as F21 ran it
        // (no sandbox), sandboxed, and without the library path the Python set-up exported.
        const appEnv = await live!.app.evaluate(({ app }) => ({ passwordStore: app.commandLine.getSwitchValue('password-store'), desktop: process.env.XDG_CURRENT_DESKTOP ?? null, bus: Boolean(process.env.DBUS_SESSION_BUS_ADDRESS), keyringControl: Boolean(process.env.GNOME_KEYRING_CONTROL), runtimeDir: process.env.XDG_RUNTIME_DIR ?? null, libraryPath: process.env.LD_LIBRARY_PATH ?? null, noSandbox: process.argv.includes('--no-sandbox') }))
        const control = {
          asF21: probeStorage(isolatedLaunchEnv(dataDir, {}), false),
          sandboxed: probeStorage(isolatedLaunchEnv(dataDir, {}), true),
          noLibraryPath: probeStorage(isolatedLaunchEnv(dataDir, { LD_LIBRARY_PATH: undefined }), false),
        }
        note('storage', { secretService: service, ...storage, appEnv, control, chromium: storageLines.slice(-40) })
        backendLine = `${storage.backend ?? 'unknown'} (encryption available: ${storage.available}; the job's secret service: ${service})`
        if (OUT) fs.writeFileSync(path.join(OUT, 'app-storage-backend.txt'), `${backendLine}\n`)
        // With a secret service the job started, Electron's storage must use it; without one, the readings say the proof ran without it.
        if (service !== 'none') expect(storage.backend, `Electron's storage did not use the job's secret service (${service}); the app's main process sees ${JSON.stringify(appEnv)}; a bare Electron here reads ${JSON.stringify(control)}; Chromium said: ${storageLines.slice(-12).join(' | ') || 'nothing'}`).not.toMatch(/^(basic_text|unknown)$/)
      }
      if (IS_MAC) {
        // The app's own home, as macOS reads it (its default keychain and search list), and the account's.
        note('storage', { ...storage, keychain: KEYCHAIN, asTheAppsHome: keychainsOf(isolatedHomeDir(dataDir)), asTheAccount: keychainsOf() })
        expect(storage.mockKeychain, "Playwright's --use-mock-keychain is still on the app's command line: keep-store-choice.cjs did not take it away").toBe(false)
        expect(storage.available, "Electron's storage says it cannot encrypt: the app found no Keychain it could use").toBe(true)
      }
      /** Windows: the folders this start keeps Electron's files in, as it names them; Local State is read in them after the quit. */
      let electronFolders: { userData: string; sessionData: string } | null = null
      if (IS_WIN) {
        note('storage', storage)
        expect(storage.available, "Electron's storage says it cannot encrypt: DPAPI was not there for the app").toBe(true)
        electronFolders = await live!.app.evaluate(({ app }) => ({ userData: app.getPath('userData'), sessionData: app.getPath('sessionData') }))
        note('electron-folders', electronFolders)
      }
      expect(storage.roundTrip, "Electron's storage did not read back what it wrote").toBe(true)
      const saved = await page.evaluate(([id, pw]) => (window as unknown as { electronAPI: { credentials: { save: (id: string, pw: string) => Promise<boolean> } } }).electronAPI.credentials.save(id, pw), [PASSWORD.id, password] as const)
      expect(saved, `the app did not save the password; its credentials lines: ${mainLines.filter((l) => l.includes('[credentials]')).slice(-5).join(' | ') || 'none'}`).toBe(true)
      if (IS_MAC) {
        // The key Electron's storage encrypted the password with is an item of the run's keychain: the Keychain, not a stand-in.
        const item = storageKeyItem(storage.name)
        note('keychain-after-save', item)
        expect(item.found, `no "${item.lookedFor}" item in the run's keychain (${KEYCHAIN}) after the save; it holds: ${keychainItems().map((i) => `${i.service} (account ${i.account})`).join(', ') || 'nothing'}; the app's home reads ${JSON.stringify(keychainsOf(isolatedHomeDir(dataDir)))}`).toBe(true)
        const firstStart = keychainControl?.item.found ? 'found the item there already' : keychainControl ? 'left no item there' : 'was not read'
        backendLine = `keychain: the item "${item.service}" (account "${item.account}") in the run's keychain, the app's default (encryption available: ${storage.available}; Playwright's --use-mock-keychain taken away; the first start, which kept it, ${firstStart})`
        if (OUT) fs.writeFileSync(path.join(OUT, 'app-storage-backend.txt'), `${backendLine}\n`)
      }
      // The next start reads the password back: the app quits (no tab is open, so it asks nothing) and
      // starts again, with nothing of Electron's storage in memory, and that start signs in with it.
      await quitWithNoTabs('password-save')
      if (IS_WIN && electronFolders) {
        // The key Electron's storage encrypted the password with: in a Local State file, as Chromium keeps it on
        // Windows ("DPAPI" then the key protected for this account), read in the session data folder the start
        // named, then in its user-data folder. Recorded, not judged: the next start's sign-in with the password is the proof.
        const key = localStateKey([['session data', electronFolders.sessionData], ['user-data', electronFolders.userData]])
        note('local-state-key', key)
        backendLine = `DPAPI: Electron's storage key in the Local State of the app's ${key.found ? `${key.folder} folder, protected by ${key.protectedBy}` : `folders, not found: ${key.why}`} (encryption available: ${storage.available}); the next start, with the same folders, reads the password back`
        if (OUT) fs.writeFileSync(path.join(OUT, 'app-storage-backend.txt'), `${backendLine}\n`)
      }
      live = await relaunch('3')
      page = live.page
      await sleep(2000)
      expect(await page.getByRole('dialog', { name: /Resume sessions/i }).isVisible(), 'the app offered tabs again after a quit with none open').toBe(false)
      const next = await storageOf(live.app)
      note('storage-next-start', { ...next, ...(IS_MAC ? { item: storageKeyItem(next.name) } : {}) })
      if (IS_LINUX) expect(next.backend, "the next start's storage is not the one the password was saved with").toBe(storage.backend)
      if (IS_MAC) expect(next.mockKeychain, "Playwright's --use-mock-keychain is on the next start's command line").toBe(false)
      // A start's first page is the one it left in front; Add's page reads its list when it comes to the front.
      // The first press of this start goes as row E4's does (issue #816): a window that takes no input fails here, its readings kept.
      await clickKept(page.locator('aside [data-tour="nav-insights"]'), 'saved-password-first-press', () => expect(page.locator('[data-testid="page-tab"][data-page="insights"][aria-current="page"]')).toBeVisible({ timeout: 10_000 }), {
        dataDir, repoRoot: WATCH_REPO_ROOT, record: note,
        attach: (name, body) => test.info().attach(name, { body, contentType: 'application/json' }),
      })
      // Fill from config fills the address and Password; Add asks for the password itself (lane L5, D56).
      const did = await addMachine(page, PASSWORD.id, 'password', password)
      expect(deviceFolderThere(passwordUser, did), 'the helper\'s folder is not on the machine after Add').toBe(true)
      await checkMachine(page, did, 'password')
      // 2.1.3-beta.32, lane L6: the Machines page's screens. The key machine is added beside this one for two cards
      // where the password account is another account (its own helper, so another machine: the macOS entry); where
      // it is the key's own account, one helper serves both, so the screens have one card (the readings say so).
      if (OUT) {
        const second = passwordUser !== hosts.user ? await addMachine(page, KEY.id, 'screens') : null
        await machinesScreens(page, second ? [second, did] : [did])
        if (second) await removeMachine(page, second, 'screens')
      }
      const from = mainLines.length
      const id = await launchConfig(page, PASSWORD.label)
      const route = await routeOf(id, from)
      note('password-route', route.line)
      expect(route.line).toMatch(new RegExp(`${escape(id)}: a Terminal only tab ${onMachine(did)}`))
      await sleep(IS_WIN ? 3000 : 1500)
      await type(page, id, `${SAY.password()}\r`)
      // On Windows the account's name as its shell says it (the typed line names it not), its letters in either case.
      await shows(page, id, IS_WIN ? new RegExp(`PW:${escape(passwordUser)}$`, 'mi') : 'PW:42', 'password-shell')
      await closeTab(page, PASSWORD.label, false)
      note('password-held-before-remove', await holdersGone(did, 180_000))
      await removeMachine(page, did, 'password')
      expect(deviceFolderThere(passwordUser, did), 'the helper\'s folder is still on the machine').toBe(false)
      // The password went to no main-process line.
      expect(mainLines.some((l) => l.includes(password)), 'the password is in a main-process line').toBe(false)
    })
  }

  // 2.1.3-beta.45: what takes a real machine, pictured. The password sshd and the key sshd are two machines to the app: the second
  // is named localhost, for which this runner's ssh config offers no key, so the app asks for the key file, then for its passphrase.
  if (SAVED_PASSWORD_CASE && !IS_WIN) {
    test('E24: after an update, the pictures of page 2, the tab and the window: a password and a wrong one, a key file and its passphrase, Stop, setting up and done', async () => {
      test.setTimeout(900_000)
      if (live) await quitWithNoTabs('E24')
      const shots = path.join(need('REMOTE_HELPER_OUT'), 'after-update')
      const config = path.join(dataDir, 'resources', 'CONFIG')
      const read = <T>(name: string): T => JSON.parse(fs.readFileSync(path.join(config, name), 'utf8')) as T
      const write = (name: string, v: unknown) => fs.writeFileSync(path.join(config, name), JSON.stringify(v, null, 2))
      const keys = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-e2e-pp-'))
      const keyFile = path.join(keys, 'id_e2e')
      const passphrase = randomBytes(18).toString('hex')
      const made = spawnSync('ssh-keygen', ['-t', 'ed25519', '-N', passphrase, '-C', 'aicc-e2e-passphrase', '-f', keyFile, '-q'], { timeout: 30_000 })
      expect(made.status, 'ssh-keygen made no key').toBe(0)

      const base = { workingDirectory: FOLDER, color: '#89b4fa', sessionType: 'ssh', provider: 'claude', shellOnly: true }
      const ssh = (host: string, port: number, username: string) => ({ host, port, username, remotePath: remoteFolder(), detachable: false })
      const A = { ...base, id: 'cfgE2eAfterPassword', label: 'E2E after password', sshConfig: ssh(hosts.host, Number(passwordPort), passwordUser) }
      const B = { ...base, id: 'cfgE2eAfterKey', label: 'E2E after key', color: '#a6e3a1', sshConfig: ssh('localhost', hosts.port, hosts.user) }
      write('configs.json', [...read<Array<{ id: string }>>('configs.json').filter((c) => c.id !== A.id && c.id !== B.id), A, B])
      const meta = read<Record<string, unknown>>('app-meta.json')
      delete meta.updateFlow
      write('app-meta.json', { ...meta, setupVersion: '2.1.2', lastRunVersion: '2.1.2', lastSeenVersion: '2.1.2' })
      write('settings.json', { ...read<Record<string, unknown>>('settings.json'), theme: 'system' })
      const tabOf = (c: typeof A, id: string) => { const { id: configId, ...fields } = c; return { ...fields, id, configId } }
      write('session-state.json', { sessions: [tabOf(A, 'tabE2eAfterPassword'), tabOf(B, 'tabE2eAfterKey')], activeSessionId: 'tabE2eAfterPassword', savedAt: Date.now() })

      const authorized = path.join(os.homedir(), '.ssh', 'authorized_keys')
      const authorizedAsFound = fs.readFileSync(authorized)
      const sshAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
      try {
        fs.writeFileSync(authorized, Buffer.concat([authorizedAsFound, Buffer.from('\n'), fs.readFileSync(`${keyFile}.pub`)]))
        fs.writeFileSync(SSH_CONFIG, `# tests/e2e/remote-app-machine.spec.ts E24: no key is offered for localhost\nHost localhost\n  IdentityFile "${path.join(keys, 'no-such-key')}"\n  IdentitiesOnly yes\n\n${sshAsFound ?? ''}`, { mode: 0o600 })

        live = await relaunch('24')
        const page = live.page
        await expect(page.getByTestId('look-whats-new')).toBeVisible({ timeout: 40_000 })
        await page.getByTestId('look-main').click()
        const finish = page.getByTestId('look-finish')
        await expect(finish).toBeVisible({ timeout: 40_000 })
        const rowA = finish.getByTestId(`look-machine-${passwordUser}@${hosts.host}:${passwordPort}`)
        const rowB = finish.getByTestId(`look-machine-${hosts.user}@localhost:${hosts.port}`)
        await expect(rowA).toBeVisible()
        await expect(rowB).toBeVisible()
        await shootSizes(page, shots, 'p2-two-machines-real')

        // A password asked for, a wrong one, then the right one.
        await rowA.getByTestId('look-machine-act').click()
        await expect(rowA).toHaveAttribute('data-state', 'ask', { timeout: 60_000 })
        await shootSizes(page, shots, 'p2-password')
        await rowA.getByTestId('look-machine-secret').fill(`not-${passphrase}`)
        await rowA.getByTestId('look-machine-act').click()
        await expect(rowA).toHaveAttribute('data-state', 'badpw', { timeout: 60_000 })
        await shootSizes(page, shots, 'p2-wrong-password')
        await rowA.getByTestId('look-machine-secret').fill(password)
        await rowA.getByTestId('look-machine-act').click()
        await expect(rowA).toHaveAttribute('data-state', /^(setting-up|done)$/, { timeout: 30_000 })
        await shootNow(page, shots, 'p2-setting-up')
        await expect(rowA).toHaveAttribute('data-state', 'done', { timeout: 240_000 })
        await expect(rowA.getByTestId('look-machine-sessions-label')).toHaveText('Back:', { timeout: 120_000 })
        await shootSizes(page, shots, 'p2-done-sessions-back')

        // A key file asked for and typed, its passphrase asked, and Stop while it is asked.
        await rowB.getByTestId('look-machine-act').click()
        await expect(rowB).toHaveAttribute('data-state', 'key', { timeout: 60_000 })
        await shootSizes(page, shots, 'p2-key')
        await rowB.getByTestId('look-machine-key').fill(keyFile)
        await shootSizes(page, shots, 'p2-key-chosen')
        await rowB.getByTestId('look-machine-act').click()
        await expect(rowB.getByTestId('look-machine-secret')).toBeVisible({ timeout: 60_000 })
        await shootSizes(page, shots, 'p2-passphrase')
        await rowB.getByTestId('look-machine-stop').click()
        await expect(rowB.getByTestId('look-machine-note')).toHaveText('Stopped. Set up goes on from here.', { timeout: 60_000 })
        await shootSizes(page, shots, 'p2-stopped')

        // On to the sessions: the machine set up has its session; the other's tab says what is missing, with the button that goes on.
        await page.getByTestId('look-main').click()
        await expect(finish).toHaveCount(0, { timeout: 20_000 })
        await expect(page.getByTestId('resume-sessions-dont-open')).toHaveCount(0)
        await openSession(page, B.label)
        const pane = page.getByTestId('look-not-set-up')
        await expect(pane).toBeVisible({ timeout: 30_000 })
        await shootSizes(page, shots, 'c-tab-stopped')
        await pane.getByTestId('look-machine-act').click()
        const dialog = page.getByTestId('look-machine-window')
        await expect(dialog).toBeVisible({ timeout: 20_000 })
        await dialog.getByTestId('look-machine-act').click()
        await expect(dialog).toHaveAttribute('data-state', 'key', { timeout: 60_000 })
        await shootSizes(page, shots, 'c-window-key')
        await dialog.getByTestId('look-window-cancel').click()
        await expect(dialog).toHaveCount(0)
        // The tab asks for the key file itself, then for its passphrase.
        await pane.getByTestId('look-machine-key').fill(keyFile)
        await pane.getByTestId('look-machine-act').click()
        await expect(pane.getByTestId('look-machine-secret')).toBeVisible({ timeout: 60_000 })
        await shootSizes(page, shots, 'c-tab-passphrase')
        await pane.getByTestId('look-machine-secret').fill(passphrase)
        await pane.getByTestId('look-machine-act').click()
        await expect(pane).toHaveAttribute('data-state', 'setting-up', { timeout: 60_000 })
        await shootNow(page, shots, 'c-tab-setting-up')
        await expect(page.getByTestId('look-not-set-up')).toHaveCount(0, { timeout: 240_000 })
        const bId = await openSession(page, B.label)
        await type(page, bId, 'echo aicc-after-$((40+2))\r')
        await shows(page, bId, 'aicc-after-42', 'E24-tab-started', 90_000)
        await shootSizes(page, shots, 'c-tab-started')

        // The password machine taken away again, then a start of its config: the window that sets it up. The key machine
        // stays, as taking it away would ask for the passphrase once more.
        await closeTab(page, B.label, false)
        await closeTab(page, A.label, false)
        const removePasswordMachine = async (on: Page): Promise<void> => {
          const target = `${passwordUser}@${hosts.host}:${passwordPort}`
          const did = await on.evaluate(async (t) => {
            const api = (window as unknown as { electronAPI: { machines: { remote: { state: () => Promise<{ machines: Array<{ did: string; target: string }> }> } } } }).electronAPI
            return (await api.machines.remote.state()).machines.find((m) => m.target === t)?.did ?? null
          }, target)
          expect(did, `${target} is not on the Machines page`).toBeTruthy()
          await openPage(on, 'machines')
          await holdersGone(did!, 180_000)
          await removeMachine(on, did!, 'E24')
        }
        await removePasswordMachine(page)
        // A new run of the app holds nothing typed for these machines, so ssh asks for the password again.
        await quitWithNoTabs('E24-window')
        live = await relaunch('24w')
        const again = live.page
        const asked = again.getByTestId('look-machine-window')
        await again.locator('[data-testid="panel-tab-saved"]').click()
        const saved = again.locator('[data-testid="config-row"]').filter({ hasText: A.label }).first()
        await expect(saved, `no saved config row for ${A.label}`).toBeVisible({ timeout: 15_000 })
        await saved.press('Enter')
        await expect(asked).toBeVisible({ timeout: 30_000 })
        await shootSizes(again, shots, 'c-window')
        await asked.getByTestId('look-machine-act').click()
        await expect(asked).toHaveAttribute('data-state', 'ask', { timeout: 60_000 })
        await shootSizes(again, shots, 'c-window-password')
        await asked.getByTestId('look-machine-secret').fill(`not-${passphrase}`)
        await asked.getByTestId('look-machine-act').click()
        await expect(asked).toHaveAttribute('data-state', 'badpw', { timeout: 60_000 })
        await shootSizes(again, shots, 'c-window-wrong-password')
        await asked.getByTestId('look-machine-secret').fill(password)
        await asked.getByTestId('look-machine-act').click()
        await expect(asked).toHaveAttribute('data-state', 'setting-up', { timeout: 60_000 })
        await shootNow(again, shots, 'c-window-setting-up')
        await expect(asked).toHaveCount(0, { timeout: 240_000 })
        const aId = await openSession(again, A.label)
        await type(again, aId, 'echo aicc-after-$((40+3))\r')
        await shows(again, aId, 'aicc-after-43', 'E24-window-started', 90_000)
        await closeTab(again, A.label, false)
        await removePasswordMachine(again)
        expect(mainLines.some((l) => l.includes(password) || l.includes(passphrase)), 'a secret is in a main-process line').toBe(false)
      } finally {
        fs.writeFileSync(authorized, authorizedAsFound)
        if (sshAsFound) fs.writeFileSync(SSH_CONFIG, sshAsFound)
        else fs.rmSync(SSH_CONFIG, { force: true })
        try { fs.rmSync(keys, { recursive: true, force: true }) } catch { /* best effort */ }
      }
    })
  }
})

// --- the RC1 reproduction row (2.1.3-beta.31, lane L7r; see the header) ---
/** Its saved config: a Claude Code tab on this runner, which the session helper holds. */
const RC1 = { id: 'cfgE2eRc1Held', label: 'E2E RC1 held tab' }
/** The count and the window of 6 Dec 2026: eight restarts inside two minutes. */
const RC1_RESTARTS = 8
const RC1_WINDOW_MS = 120_000
/** The turn the second decision is filed in (`busy <seconds>`): long enough that the filing, a render and an IPC, is well inside it. */
const RC1_TURN_SECS = 15
/** Where the job builds the fake CLI, from the repo's root: the Linux and macOS entries' release build, the Windows entry's debug build. */
const RC1_FAKE_CLI = IS_WIN ? 'helper/target/debug/aicc-fake-cli.exe' : 'helper/target/remote-helper-e2e/aicc-fake-cli'
/** What the fake CLI's Claude Code mode answers to `--version` (aicc-fake-cli.rs VERSION_LINE): a build without the mode prints its line program's banner instead. */
const RC1_VERSION_LINE = '2.1.332 (Claude Code)'
/**
 * Linux: a stand-in xclip and wl-paste. The app sends Claude Code's image paste key there only when one of them is
 * on the PATH (linux-clipboard-tools.ts), because Claude Code reads the clipboard with it; the fake CLI reads no
 * clipboard, so neither is ever asked for a picture here.
 */
const RC1_CLIPBOARD_STAND_IN = '#!/bin/sh\n# The RC1 row (tests/e2e/remote-app-machine.spec.ts): the fake CLI reads no clipboard.\nexit 1\n'

const rc1: Record<string, unknown> = {}
/** What the row's app printed in its main process, in order. */
const rc1Lines: string[] = []
let rc1App: Awaited<ReturnType<typeof launchIsolatedApp>> | null = null
/** The row's app start, read step by step (launchWatch). */
let rc1Watch: LaunchWatch | null = null
/** The row's folder (the fake CLI as `claude`, the stand-ins, the tab's folder), and the fake CLI's record file. */
let rc1Base = ''
let rc1Log = ''

/**
 * An app start, read step by step: the RC1 row's (beta.36: in one run its beforeAll ran out of its two minutes inside
 * launchIsolatedApp, before any tab, with nothing said of where) and, since beta.37, each of the direct rows' (CI run
 * 49049037190: the held start never returned, and its readings kept nothing of it). Each step's time from the start of
 * the launch; what the main process printed, Playwright's call log when electron.launch threw, the app's own log, and
 * the start's processes, kept for the readings when the start did not finish. A start that finishes runs as before.
 */
type LaunchSnapshot = { label: string; ms: number; processes?: Array<{ pid: number; ppid: number; args: string }>; appLog?: string | null; error?: string }
type LaunchStart = { at: string; steps: Array<{ step: string; ms: number }>; error?: string; output?: string; appLog?: string | null; debugFiles?: string[]; snapshots: LaunchSnapshot[] }
/** electron.launch's own limit for the RC1 row's start: under the beforeAll's 120 s, so a launch that hangs throws its call log (the main process's lines) instead of the hook running out. */
const RC1_LAUNCH_LIMIT_MS = 90_000
/** When a start, not yet ready, is read while it waits (ms from the start of its launch). */
const LAUNCH_SNAPSHOT_AT_MS = [45_000, 80_000]
/** The repo's root, which a start's record names as <repo> (the scrub in launchWatch). */
const WATCH_REPO_ROOT = path.resolve(__dirname, '../..')

/** Every process, without blocking this process (the launch it reads goes on meanwhile). */
function processesAsync(): Promise<Array<{ pid: number; ppid: number; args: string }>> {
  return new Promise((resolve, reject) => {
    const parse = (rows: unknown): Array<{ pid: number; ppid: number; args: string }> => (Array.isArray(rows) ? rows : [rows])
      .map((p) => ({ pid: Number((p as { pid: unknown }).pid), ppid: Number((p as { ppid: unknown }).ppid), args: String((p as { args: unknown }).args ?? '') }))
    if (IS_WIN) {
      execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', PROCESS_LIST_PS], { encoding: 'utf8', timeout: 30_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
        if (err) { reject(err); return }
        try { resolve(parse(JSON.parse(String(stdout)))) } catch (e) { reject(e) }
      })
      return
    }
    execFile('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'args='], { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      if (err) { reject(err); return }
      resolve(String(stdout).split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter((m): m is RegExpExecArray => !!m)
        .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), args: m[3] })))
    })
  })
}

/** The last `bytes` of a file, or null when it does not read. */
function fileTail(file: string, bytes: number): string | null {
  try {
    const buf = fs.readFileSync(file)
    return buf.subarray(Math.max(0, buf.length - bytes)).toString('utf8')
  } catch { return null }
}

/** The app's own log in its data dir (debug-logger.ts: <data dir>/debug/app.log), its last 64 KB. */
const startAppLog = (dataDir: string): string | null => fileTail(path.join(dataDir, 'debug', 'app.log'), 64 * 1024)

/** What a red test leaves in the job's folder (helpers/red-evidence.ts), read in an afterAll before the app is closed and its data dir removed; nothing for a test that passed. */
const keepRed = (testInfo: TestInfo, dir: string, page: Page | null): Promise<void> =>
  keepRedEvidence(testInfo, { outDir: OUT, dataDir: dir, repoRoot: WATCH_REPO_ROOT, password, appLog: startAppLog, tail: fileTail, window: page })

/** A start's processes: those whose command line names its data dir, and every process under them (a child the main process started names no data dir), each command line's first 400 characters. */
async function startProcesses(dataDir: string): Promise<Array<{ pid: number; ppid: number; args: string }>> {
  const all = await processesAsync()
  const ids = new Set(all.filter((p) => p.pid !== process.pid && p.args.includes(dataDir)).map((p) => p.pid))
  for (let grew = true; grew;) {
    grew = false
    for (const p of all) if (!ids.has(p.pid) && ids.has(p.ppid)) { ids.add(p.pid); grew = true }
  }
  return all.filter((p) => ids.has(p.pid)).map((p) => ({ pid: p.pid, ppid: p.ppid, args: p.args.slice(0, 400) }))
}

/** One start's watch: the probe launchIsolatedApp is given, the record (LaunchStart) it fills, and the reads of a start that did not finish. */
type LaunchWatch = {
  start: LaunchStart
  probe: LaunchProbe
  /** The start's data dir, once its first step has named it ('' before). */
  dataDir: () => string
  /** Whether the start reached its last step, ready. */
  finished: () => boolean
  /** The launch threw: its error, kept. */
  failed: (err: unknown) => void
  /** The launch settled: the timed reads (LAUNCH_SNAPSHOT_AT_MS) are not taken. */
  stop: () => void
  /** From an afterAll, for a start that did not finish: the reads taken while it waited (each bounded), then its output, its app log and what is left of its processes. */
  readUnfinished: () => Promise<void>
}

/** A watch for the next start, from now: read at LAUNCH_SNAPSHOT_AT_MS while it is not ready, and when it fails. `launchTimeoutMs` is electron.launch's own limit (absent, Playwright's).
 *  The record goes into the readings file, a public artifact: every string in it (main's output, the app's log, the processes' command lines, an
 *  error) is scrubbed when it is written (launch-evidence.ts scrubValue), by a scrub made as soon as the start's first step names its data dir. */
function launchWatch(launchTimeoutMs?: number): LaunchWatch {
  const t0 = Date.now()
  const start: LaunchStart = { at: new Date(t0).toISOString(), steps: [], snapshots: [] }
  /** What is put in place of this computer's folders and account in the record; remade once the start's data dir is named (a failed start's is removed before the afterAll, and its real path is read while it is there). */
  let scrub: EvidenceScrub = localEvidenceScrub(undefined, WATCH_REPO_ROOT)
  Object.defineProperty(start, 'toJSON', {
    value: () => {
      try {
        return scrubValue(start, scrub)
      } catch {
        // Nothing unscrubbed is written, and the readings file still is.
        return { scrubFailed: true }
      }
    },
    enumerable: false,
  })
  /** The start's data dir as soon as it is made (launchIsolatedApp's probe), so a start that never returns can be read. */
  let dataDir = ''
  /** What its main process printed after electron.launch returned, its last 64 KB. */
  let output = ''
  /** The reads of the start taken while it waited, each settled before the readings are written. */
  const reads: Array<Promise<void>> = []
  let lastStep = 'none'
  /** A read of the start while it waits, added to `start` when it settles. */
  const snapshot = (label: string): void => {
    const dir = dataDir
    if (!dir) return
    reads.push(startProcesses(dir).then(
      (procs) => { start.snapshots.push({ label, ms: Date.now() - t0, processes: procs, appLog: startAppLog(dir) }) },
      (err) => { start.snapshots.push({ label, ms: Date.now() - t0, error: String((err as Error)?.message ?? err).slice(0, 500), appLog: startAppLog(dir) }) },
    ))
  }
  /** What a start that did not finish leaves to read in its data dir: the main process's output, its app log and its debug files. A read that finds nothing (the dir is already removed) keeps what an earlier one found. */
  const read = (dir: string): void => {
    start.output = output
    start.appLog = startAppLog(dir) ?? start.appLog
    try { start.debugFiles = fs.readdirSync(path.join(dir, 'debug')) } catch { start.debugFiles = start.debugFiles ?? [] }
  }
  const timers = LAUNCH_SNAPSHOT_AT_MS.map((ms) => setTimeout(() => { if (lastStep !== 'ready') snapshot(`${ms / 1000} s, last step ${lastStep}`) }, ms))
  const probe: LaunchProbe = {
    step: (name, at, dir) => {
      if (dir !== dataDir) scrub = localEvidenceScrub(dir, WATCH_REPO_ROOT)
      dataDir = dir
      start.steps.push({ step: name, ms: at - t0 })
      lastStep = name
    },
    output: (stream, text) => { output = `${output}[${stream}] ${text}`.slice(-64 * 1024) },
    ...(launchTimeoutMs !== undefined ? { launchTimeoutMs } : {}),
    // A start that failed after the app launched: the helper then closes the app and removes its data dir, so what is left of it is read first.
    beforeClose: async (dir, err) => {
      start.error = String((err as Error)?.message ?? err).slice(-32 * 1024)
      read(dir)
      snapshot('start failed')
      await Promise.allSettled(reads)
    },
  }
  return {
    start,
    probe,
    dataDir: () => dataDir,
    finished: () => lastStep === 'ready',
    failed: (err) => { start.error = String((err as Error)?.message ?? err).slice(-32 * 1024) },
    stop: () => { for (const t of timers) clearTimeout(t) },
    readUnfinished: async () => {
      await Promise.race([Promise.allSettled(reads), sleep(25_000)])
      start.output = output
      if (dataDir) {
        read(dataDir)
        snapshot('afterAll')
        await Promise.race([Promise.allSettled(reads), sleep(35_000)])
      }
    },
  }
}

type Rc1Record = { t: string; at: number; pid: number; session: string; text?: unknown; reason?: unknown; event?: unknown; key?: unknown; raw?: unknown; commandHooks?: unknown; cols?: unknown; rows?: unknown }

/** The fake CLI's records (one JSON object a line, every run of it the row started), in order. */
function rc1Records(): Rc1Record[] {
  let text = ''
  try { text = fs.readFileSync(rc1Log, 'utf8') } catch { return [] }
  const out: Rc1Record[] = []
  for (const l of text.split('\n')) {
    if (!l.trim()) continue
    try { out.push(JSON.parse(l) as Rc1Record) } catch { /* a line still being written */ }
  }
  return out
}
const rc1Of = (t: string, since = 0): Rc1Record[] => rc1Records().filter((r) => r.t === t && r.at >= since)

/**
 * How a decision's line reached the fake CLI since `since`: each way it came, in order (typed at its prompt, with
 * other text beside it or alone; a Stop hook's block; a hook's added context). A line typed with something else already
 * at the prompt (a placeholder, a prefix) still reached it: only the way is told apart.
 */
function rc1Reached(line: string, since: number): string[] {
  const ways: string[] = []
  for (const r of rc1Records()) {
    if (r.at < since) continue
    if (r.t === 'prompt' && typeof r.text === 'string' && r.text.includes(line)) ways.push(r.text === line ? 'typed at its prompt' : 'typed at its prompt, with other text')
    if (r.t === 'stop-block' && typeof r.reason === 'string' && r.reason.includes(line)) ways.push("a Stop hook's block")
    if (r.t === 'context' && typeof r.text === 'string' && r.text.includes(line)) ways.push(`a ${String(r.event)} hook's added context`)
  }
  return ways
}

type Rc1Why = { where: 'marker' | 'paste'; why: string; rows: number; footerRows: number; size?: string }
/**
 * The paste's other not-seen line (run-screen.ts logNotSeen): the prompt read ready, and showed no new picture. It is
 * no not-ready word, so it is not one of CLAUDE_NOT_READY_WHYS; the row reads it under this word.
 */
const RC1_NO_NEW_PICTURE = 'no-new-picture'

/** Every why-not-ready reading main logged for tab `id` from line `from` on: a marker held, a picture's placeholder not seen (and why, or that the prompt read ready and showed none). Words and counts only. */
function rc1Whys(id: string, from = 0): Rc1Why[] {
  const e = escape(id)
  const marker = new RegExp(`\\[canvas-marker\\] ${e}: a marker for Claude Code is held: (.*)$`)
  const paste = new RegExp(`\\[clipboard-paste\\] ${e}: no placeholder seen on [^:]+: ([a-z-]{1,20}) \\((\\d{1,5}) rows read, (\\d{1,5}) under the prompt box\\)(?:, the holder's screen (\\d{1,5}x\\d{1,5}))?$`)
  const noNew = new RegExp(`\\[clipboard-paste\\] ${e}: no placeholder seen on [^:]+: the prompt showed no new picture$`)
  const out: Rc1Why[] = []
  for (const l of rc1Lines.slice(from)) {
    const m = marker.exec(l)
    const tag = m ? claudeWhyOfTag(m[1]) : null
    if (tag) out.push({ where: 'marker', ...tag })
    const p = paste.exec(l)
    if (p) out.push({ where: 'paste', why: p[1], rows: Number(p[2]), footerRows: Number(p[3]), ...(p[4] ? { size: p[4] } : {}) })
    if (noNew.test(l)) out.push({ where: 'paste', why: RC1_NO_NEW_PICTURE, rows: 0, footerRows: 0 })
  }
  return out
}

/** Main's own line for how the tab's run started, from line `from` on: held with its hook events through its holder, held with its hooks on the hooks gateway (and why), or not held (and why); null for no line within `ms`. */
async function rc1Route(id: string, from: number, ms: number): Promise<{ held: boolean; hooks: 'holder' | 'gateway' | 'none'; line: string } | null> {
  const e = escape(id)
  const holder = new RegExp(`\\[session-helper\\] ${e}: its hook events go through its holder`)
  const gateway = new RegExp(`\\[session-helper\\] ${e}: its hooks stay on the hooks gateway, because`)
  const usual = new RegExp(`\\[session-helper\\] ${e}: started the usual way, because`)
  const until = Date.now() + ms
  for (;;) {
    for (const l of rc1Lines.slice(from)) {
      if (holder.test(l)) return { held: true, hooks: 'holder', line: l }
      if (gateway.test(l)) return { held: true, hooks: 'gateway', line: l }
      if (usual.test(l)) return { held: false, hooks: 'none', line: l }
    }
    if (Date.now() >= until) return null
    await sleep(250)
  }
}

/**
 * Wait until tab `id`'s terminal view shows the fake CLI's ready, empty prompt: its pointer row with nothing typed, its
 * footer, no busy row. With `run` (a function giving the first eight characters of a run's session id, called on each
 * poll) it must also be THAT run's screen: the fake CLI names its run on its first row, so the view of the run a
 * Restart replaced, not yet cleared, cannot pass for the new run's prompt. `run` is a function and not an id taken
 * once so that it names the NEWEST run each time: a Restart that started two runs would otherwise leave the wait on
 * the first one's screen, and the failure would blame the prompt. While it gives no id, nothing passes.
 */
async function rc1Ready(page: Page, id: string, what: string, ms: number, run?: () => string | undefined): Promise<void> {
  const pointerRow = new RegExp(`^ {0,2}${String.fromCodePoint(0x276f)}\\s*$`)
  const until = Date.now() + ms
  let screen = ''
  while (Date.now() < until) {
    screen = await screenOf(page, id)
    const rows = screen.split('\n')
    const runNow = run?.()
    const ofRun = !run || (runNow !== undefined && rows.some((r) => new RegExp(`^aicc-fake-cli ${escape(runNow)}:`).test(r)))
    if (rows.some((r) => pointerRow.test(r)) && screen.includes('? for shortcuts') && !screen.includes('esc to interrupt') && ofRun) return
    await sleep(250)
  }
  rc1[`screen-${what}`] = screen.split('\n').filter((l) => l.trim()).slice(-30)
  throw new Error(`${what}: the fake CLI's ready prompt did not show within ${ms} ms`)
}

/** The first eight characters of the session id of the newest run of the fake CLI that has started (what its first row names); undefined while none has. */
const rc1NewestRun = (): string | undefined => rc1Of('start').pop()?.session.slice(0, 8)

/** The holder's size for the newest run of the fake CLI, `<cols>x<rows>`: the one its start record names, and the one its latest resize record names (its own view of its terminal, kept as the tab's fit reaches it); null for no run. */
function rc1HolderSize(): { start: string; now: string } | null {
  const records = rc1Records()
  const newest = [...records].reverse().find((r) => r.t === 'start')
  if (!newest) return null
  let start = ''
  let now = ''
  for (const r of records) {
    if (r.pid !== newest.pid || (r.t !== 'start' && r.t !== 'resize')) continue
    now = `${String(r.cols)}x${String(r.rows)}`
    if (r.t === 'start') start = now
  }
  return { start, now }
}

/**
 * RC1's candidate (b), the holder's size differing from the tab's after the restarts: the tab's own size beside the
 * holder's. The tab's rows are those its terminal view shows (the DOM renderer draws one div a row); its columns are
 * what the view last reported to main, and `appliedCols` what main last applied to the PTY (the diagnostics' pty
 * rows; null when main keeps none for the tab, as the first run of this row found for a held tab). `same` is null
 * when a size is unknown. Numbers only (A15). The view reports its columns about a second after a new mount, and
 * main keeps none for the new mount before that (the first run of this row read `?` for them right after each
 * restart): with `waitMs` the reading waits up to that long for them, which also spaces the restarts as a person
 * would; `tab` then still says `?` for a size that never came.
 */
async function rc1Sizes(page: Page, id: string, waitMs = 0): Promise<{ holderAtStart: string | null; holderNow: string | null; tab: string; appliedCols: number | null; same: boolean | null }> {
  const read = () => page.evaluate(async (sid) => {
    const rows = document.querySelectorAll(`[data-terminal-session="${sid}"] .xterm-rows > div`).length
    type Health = { pty?: { sessions: Array<{ sessionId: string; rendererCols: number | null; appliedCols: number | null }> } }
    const api = (window as unknown as { electronAPI: { serviceHealth: { get: () => Promise<Health> } } }).electronAPI
    const mine = (await api.serviceHealth.get()).pty?.sessions.find((s) => s.sessionId === sid)
    return { rows, cols: mine?.rendererCols ?? null, appliedCols: mine?.appliedCols ?? null }
  }, id)
  const until = Date.now() + waitMs
  let tab = await read()
  while (tab.cols === null && Date.now() < until) {
    await sleep(250)
    tab = await read()
  }
  const holder = rc1HolderSize()
  const shown = `${tab.cols ?? '?'}x${tab.rows > 0 ? tab.rows : '?'}`
  return {
    holderAtStart: holder?.start ?? null,
    holderNow: holder?.now ?? null,
    tab: shown,
    appliedCols: tab.appliedCols,
    same: holder && !shown.includes('?') ? holder.now === shown : null,
  }
}

/** The Restart on the tab's status strip, with the tab in front. */
async function rc1Restart(page: Page): Promise<void> {
  await openSession(page, RC1.label)
  const restart = page.locator('button[title="Restart session"]').first()
  await expect(restart, 'no Restart on the tab\'s status strip').toBeVisible({ timeout: 10_000 })
  await restart.click()
  await confirmRestart(page)
}

/** 2.1.3-beta.34 (Restart session v2): every press of Restart opens its
 *  warning first, and only the warning's Restart restarts. */
async function confirmRestart(page: Page): Promise<void> {
  const go = page.locator('[data-testid="restart-warning-restart"]')
  await expect(go, 'no Restart in the Restart session warning').toBeVisible({ timeout: 10_000 })
  await go.click()
}

/** A canvas decision for tab `id`, filed as the canvas files one (E15's way): the render, then the approval's marker line. */
async function rc1Decide(page: Page, id: string, tag: string): Promise<{ line: string; delivery: { delivery: string; reason?: string } }> {
  const rendered = await page.evaluate(async ([sid, html]) => {
    const c = (window as unknown as { electronAPI: { canvas: { render: (a: unknown) => Promise<{ canvasId: string; versionId: string }> } } }).electronAPI.canvas
    return c.render({ sessionId: sid, source: { mode: 'design', html } })
  }, [id, `<!doctype html><p>RC1 row, ${tag}</p>`] as const)
  const line = approvalMarkerLineFor(rendered.versionId, rendered.canvasId)
  const delivery = await page.evaluate(async ([sid, cid, l, vid]) => {
    const c = (window as unknown as { electronAPI: { canvas: { agentMarker: (a: unknown) => Promise<{ delivery: string; reason?: string }> } } }).electronAPI.canvas
    return c.agentMarker({ sessionId: sid, canvasId: cid, line: l, ref: { versionId: vid, verdict: 'approved' } })
  }, [id, rendered.canvasId, line, rendered.versionId] as const)
  return { line, delivery }
}

/** Wait up to `ms` for a decision's line to reach the fake CLI; each way it came (none: it did not). */
async function rc1Arrival(line: string, since: number, ms: number): Promise<string[]> {
  const until = Date.now() + ms
  let ways = rc1Reached(line, since)
  while (ways.length === 0 && Date.now() < until) {
    await sleep(500)
    ways = rc1Reached(line, since)
  }
  return ways
}

/** The row's app's main-process lines a reader needs: the session helper's, the markers', the paste's. */
const rc1MainLines = (): string[] => rc1Lines.filter((l) => /\[(session-helper|canvas-marker|clipboard-paste|paste|decision-inbox|canvas)\]/.test(l)).slice(-400)

function seedRc1(dir: string, folder: string): void {
  const config = path.join(dir, 'resources', 'CONFIG')
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(settingsFile, JSON.stringify({
    ...settings,
    // The DOM renderer, so the terminal's rows can be read.
    terminal: { ...((settings.terminal as Record<string, unknown> | undefined) ?? {}), gpuRendering: false },
    gpuDefaultOnMigrated: true,
  }, null, 2))
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify([
    { id: RC1.id, label: RC1.label, workingDirectory: folder, color: '#89b4fa', sessionType: 'local', provider: 'claude' },
  ], null, 2))
}

// Declared where the remote preview's describe above runs (its test.skip says where), so this file keeps that one skip.
if (HOSTS) {
  test.describe('the RC1 reproduction row (2.1.3-beta.31, lane L7r): a Claude Code tab on this runner held by the session helper, restarted eight times inside two minutes, then a canvas decision and a picture paste', () => {
    test.describe.configure({ mode: 'serial' })

    test.beforeAll(async () => {
      test.setTimeout(120_000)
      need('REMOTE_HELPER_OUT')
      const fake = path.resolve(__dirname, '../..', RC1_FAKE_CLI)
      if (!fs.existsSync(fake)) throw new Error(`the fake CLI is not where the job builds it: ${RC1_FAKE_CLI}`)
      // This commit's build, with the Claude Code mode: its --version answer (a build without the mode answers its banner).
      const version = spawnSync(fake, ['--version'], { encoding: 'utf8', timeout: 30_000, input: '', env: { AICC_FAKE_CLI_AS: 'claude', PATH: process.env.PATH ?? '', SystemRoot: SYSTEM_ROOT } })
      const said = String(version.stdout ?? '').trim()
      rc1.fakeCli = { path: RC1_FAKE_CLI, version: said, status: version.status }
      if (said !== RC1_VERSION_LINE) throw new Error(`the fake CLI the job built has no Claude Code mode: its --version said ${JSON.stringify(said.slice(0, 120))}`)
      rc1Base = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-rc1-'))
      const bin = path.join(rc1Base, 'bin')
      const folder = path.join(rc1Base, 'work')
      fs.mkdirSync(bin, { recursive: true })
      fs.mkdirSync(folder, { recursive: true })
      // The fake CLI as `claude`, first on the app's PATH: the app finds it there (Windows: its PATH walk; Linux and macOS: the login shell's PATH).
      fs.copyFileSync(fake, path.join(bin, IS_WIN ? 'claude.exe' : 'claude'))
      if (!IS_WIN) fs.chmodSync(path.join(bin, 'claude'), 0o755)
      if (IS_LINUX) for (const tool of ['xclip', 'wl-paste']) fs.writeFileSync(path.join(bin, tool), RC1_CLIPBOARD_STAND_IN, { mode: 0o755 })
      rc1Log = path.join(OUT, 'app-machine-rc1-fake-cli.jsonl')
      fs.rmSync(rc1Log, { force: true })
      const folderReal = fs.realpathSync(folder)
      rc1.leg = { platform: process.platform, arch: process.arch, row: process.env.REMOTE_HELPER_ROW ?? null }
      // The start, step by step (launchWatch): read while it waits, and kept when it does not finish.
      const watch = launchWatch(RC1_LAUNCH_LIMIT_MS)
      rc1Watch = watch
      rc1.start = watch.start
      try {
        rc1App = await launchIsolatedApp({
          seedExtra: (dir) => seedRc1(dir, folderReal),
          env: () => ({ PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`, AICC_FAKE_CLI_AS: 'claude', AICC_FAKE_CLI_LOG: rc1Log }),
          probe: watch.probe,
        })
      } catch (err) {
        watch.failed(err)
        throw err
      } finally {
        watch.stop()
      }
      rc1App.app.on('console', (m) => { rc1Lines.push(withoutFields(m.text())) })
    })

    test.afterAll(async ({}, testInfo) => {
      test.setTimeout(120_000)
      // The app's data dir: the started app's, or the one a start that did not finish had made (its processes are ended below).
      const dataDir = rc1App?.dataDir ?? rc1Watch?.dataDir() ?? ''
      await keepRed(testInfo, dataDir, rc1App?.page ?? null)
      // A start that did not finish: the reads taken while it waited (each bounded), then its output, its app log and
      // what is left of its processes, into the readings.
      if (rc1Watch && !rc1Watch.finished()) await rc1Watch.readUnfinished()
      if (OUT) {
        fs.mkdirSync(OUT, { recursive: true })
        fs.writeFileSync(path.join(OUT, 'app-machine-rc1-readings.json'), JSON.stringify({ readings: rc1, mainLines: rc1MainLines(), fakeCli: rc1Records() }, null, 2))
      }
      await closeIsolatedApp(rc1App ?? undefined)
      rc1App = null
      // Whatever the row started and the app's quit did not end: the fake CLI's runs (from the row's folder) and the holders (their store in the app's data folder).
      const left = [rc1Base, dataDir].filter((d) => d !== '')
      const mine = left.length === 0 ? [] : processes().filter((p) => p.pid !== process.pid && left.some((d) => p.args.includes(d)))
      for (const p of mine) {
        if (IS_WIN) spawnSync(path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe'), ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, timeout: 30_000 })
        else { try { process.kill(p.pid, 'SIGKILL') } catch { /* gone */ } }
      }
      if (mine.length > 0) console.log(`RC1-ROW left processes ended: ${mine.length}`)
      for (const d of left) {
        try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* best effort */ }
      }
    })

    test('RC1 row: the tab restarted eight times inside two minutes, then a decision at its idle prompt, a decision during a turn, and a picture pasted; the readings say why the prompt did not read ready, whether each decision reached the fake CLI and how, and whether the picture was seen', async () => {
      test.setTimeout(480_000)
      const page = rc1App!.page
      const steps: Record<string, unknown> = {}
      rc1.steps = steps

      // 1. The tab, launched from its saved config: held by the session helper, the fake CLI's prompt on its terminal view.
      const launchFrom = rc1Lines.length
      const id = await launchConfig(page, RC1.label)
      rc1.tab = id
      const route = await rc1Route(id, launchFrom, 60_000)
      steps.launch = { route }
      expect(route, 'no line from main says how the tab started').not.toBeNull()
      expect(route!.held, `the tab is not held by the session helper: ${route!.line}`).toBe(true)
      await rc1Ready(page, id, 'launch', 60_000)
      steps.launch = { route, runs: rc1Of('start').length }
      expect(rc1Of('start').length, 'no run of the fake CLI started').toBeGreaterThanOrEqual(1)

      // 2. Eight restarts inside two minutes (the count and the window of 6 Dec 2026): each one a new run of the fake CLI whose prompt shows again.
      const restarts: Array<Record<string, unknown> & { sizes: Awaited<ReturnType<typeof rc1Sizes>> }> = []
      steps.restarts = restarts
      const first = Date.now()
      for (let i = 1; i <= RC1_RESTARTS; i++) {
        const left = RC1_WINDOW_MS - (Date.now() - first)
        if (left <= 0) throw new Error(`the two minutes ran out after ${i - 1} restarts`)
        const runsBefore = rc1Of('start').length
        const lineFrom = rc1Lines.length
        const clicked = Date.now()
        await rc1Restart(page)
        const until = clicked + Math.min(left, 30_000)
        while (Date.now() < until && rc1Of('start').length <= runsBefore) await sleep(200)
        const newRun = rc1Of('start').length > runsBefore
        let ready = false
        // The newest run's own screen, named afresh on each poll: its first row carries the first eight characters of its session id.
        if (newRun) ready = await rc1Ready(page, id, `restart-${i}`, Math.max(1000, until - Date.now()), rc1NewestRun).then(() => true, () => false)
        // Read, not waited for: the line comes before the run it names starts.
        const r = await rc1Route(id, lineFrom, 0)
        const ms = Date.now() - clicked
        // A reading, taken after the press's own time is counted: the tab's size and the holder's (RC1's candidate b); it waits up to 3 s for the view's columns.
        const sizes = await rc1Sizes(page, id, 3000)
        // How many runs of the fake CLI this one press started, counted once the sizes are read (a second start would have come by then): above one, the restart started a run too many, which RC1 may need.
        const runsStarted = rc1Of('start').length - runsBefore
        restarts.push({ i, ms, newRun, ready, held: r?.held ?? null, hooks: r?.hooks ?? 'no line', runsStarted, sizes })
        if (!newRun || !ready) throw new Error(`restart ${i}: ${newRun ? 'the fake CLI\'s prompt did not show again' : 'no new run of the fake CLI'} within its time`)
      }
      const took = Date.now() - first
      steps.restartWindow = { restarts: RC1_RESTARTS, ms: took }
      expect(took, 'the eight restarts took more than two minutes').toBeLessThanOrEqual(RC1_WINDOW_MS)

      // 3. A canvas decision at the fake CLI's idle prompt: did it reach it within 30 s, and how; why any marker was held.
      const idleFrom = rc1Lines.length
      const idleAt = Date.now()
      const idle = await rc1Decide(page, id, 'idle')
      expect(idle.delivery.delivery, `the decision was not filed: ${JSON.stringify(idle.delivery)}`).toMatch(/^(sent|queued)$/)
      const idleWays = await rc1Arrival(idle.line, idleAt, 30_000)
      steps.decisionAtIdle = { delivery: idle.delivery, reached: idleWays, whys: rc1Whys(id, idleFrom) }

      // 4. A second decision filed while a turn runs (`busy <RC1_TURN_SECS>`): handed over at the turn's end (its Stop hook through the holder, or typed once it ended).
      await rc1Ready(page, id, 'before-turn', 30_000)
      const turnFrom = rc1Lines.length
      const turnAt = Date.now()
      await type(page, id, `busy ${RC1_TURN_SECS}\r`)
      await shows(page, id, 'esc to interrupt', 'RC1-turn', 15_000)
      const inTurn = await rc1Decide(page, id, 'turn')
      // When the filing returned, and whether the fake CLI's turn was still running then (no turn-end record yet): the reading is of a decision filed in a turn only if so.
      const filedAt = Date.now()
      const filedInTurn = rc1Of('turn-end', turnAt).every((r) => r.at > filedAt)
      expect(inTurn.delivery.delivery, `the decision was not filed: ${JSON.stringify(inTurn.delivery)}`).toMatch(/^(sent|queued)$/)
      const turnWays = await rc1Arrival(inTurn.line, turnAt, 45_000)
      steps.decisionInTurn = {
        delivery: inTurn.delivery,
        filedMs: filedAt - turnAt,
        filedInTurn,
        reached: turnWays,
        whys: rc1Whys(id, turnFrom),
        stops: rc1Of('turn-end', turnAt).map((r) => ({ at: r.at - turnAt })),
        stopBlocks: rc1Of('stop-block', turnAt).length,
      }

      // 5. A picture: written to the clipboard in main, then the image paste key as the terminal sends it (focused).
      await rc1Ready(page, id, 'before-paste', 45_000)
      const pasteFrom = rc1Lines.length
      const pasteAt = Date.now()
      // One clipboard.write of one image/png item, as src/main/paste/clipboard-writer.ts writes; read back as the paste module reads it (clipboard-image.ts).
      const held = await rc1App!.app.evaluate(async ({ clipboard, nativeImage, ClipboardItem }) => {
        const width = 64
        const height = 48
        const bgra = Buffer.alloc(width * height * 4)
        for (let i = 0; i < bgra.length; i += 4) { bgra[i] = 0x40; bgra[i + 1] = 0x80; bgra[i + 2] = 0xc0; bgra[i + 3] = 0xff }
        const png = nativeImage.createFromBitmap(bgra, { width, height }).toPNG()
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
        return (await clipboard.read()).some((it) => Array.isArray(it?.types) && it.types.includes('image/png'))
      })
      const pasted = await page.evaluate(async (sid) => {
        const p = (window as unknown as { electronAPI: { paste: { imageKey: (a: unknown) => Promise<{ outcome: string; reason?: string; note?: string }> } } }).electronAPI.paste
        return p.imageKey({ sessionId: sid, chord: 'image', focused: true })
      }, id)
      await sleep(1500)
      // The sizes once the view has had its second to report (rc1Sizes): the settled reading of RC1's candidate (b).
      const sizesAtEnd = await rc1Sizes(page, id)
      steps.sizesAtEnd = sizesAtEnd
      const keys = rc1Of('paste-key', pasteAt)
      steps.paste = {
        clipboardHoldsPicture: held,
        outcome: pasted.outcome,
        ...(pasted.reason ? { reason: pasted.reason } : {}),
        ...(pasted.note ? { note: pasted.note } : {}),
        keyReachedFakeCli: keys.map((k) => String(k.key)),
        pictureSeen: pasted.outcome === 'pasted' || pasted.outcome === 'sent',
        whys: rc1Whys(id, pasteFrom),
      }
      expect(held, 'the clipboard does not hold the picture written to it').toBe(true)
      expect(['pasted', 'sent', 'not-pasted']).toContain(pasted.outcome)

      // The readings: every why-not-ready word main logged for the tab, and whether each decision reached the fake CLI by the row's end.
      const whys = rc1Whys(id, launchFrom)
      // A why word is one of the app's; the paste's other line (the prompt read ready and showed no new picture) has no word of the app's.
      for (const w of whys.filter((x) => x.why !== RC1_NO_NEW_PICTURE)) expect(CLAUDE_NOT_READY_WHYS as readonly string[], `a why word the app does not have: ${w.why}`).toContain(w.why)
      const runs = rc1Of('start')
      const summary = {
        leg: rc1.leg,
        held: route!.hooks,
        // Each run of the fake CLI: whether its terminal was raw, and how many command Stop hooks it was given (the only kind it runs).
        runs: runs.map((r) => `${r.raw === true ? 'raw' : 'not-raw'}:stop=${String((r.commandHooks as Record<string, unknown> | undefined)?.Stop ?? '?')}`).join(' '),
        markerStillHeld: rc1Lines.slice(launchFrom).filter((l) => l.includes(`[canvas-marker] ${id}: a marker for Claude Code is still held`)).length,
        restarts: restarts.map((r) => `${String(r.i)}:${String(r.ms)}ms:${String(r.hooks)}`).join(' '),
        // Only when a restart started more than one run of the fake CLI: which restart, and how many runs (restart:runs).
        ...(restarts.some((r) => Number(r.runsStarted) > 1) ? { restartsStartingManyRuns: restarts.filter((r) => Number(r.runsStarted) > 1).map((r) => `${String(r.i)}:${String(r.runsStarted)}`).join(' ') } : {}),
        restartWindowMs: took,
        // After each restart: h = the holder's size now (its own latest record), t = the tab's (the view's columns, waited for up to 3 s, and the rows its view shows; ? is a size that did not come); a ! marks a restart where the two differ. The columns main applied are in the readings file (steps.restarts), where a held tab has none.
        sizes: restarts.map((r) => `${String(r.i)}:h${r.sizes.holderNow ?? '?'}/t${r.sizes.tab}${r.sizes.same === false ? '!' : ''}`).join(' '),
        sizeMismatches: restarts.filter((r) => r.sizes.same === false).length,
        sizesAtEnd: `h${sizesAtEnd.holderNow ?? '?'}/t${sizesAtEnd.tab}${sizesAtEnd.same === false ? '!' : ''}`,
        whyWords: whys.map((w) => `${w.where}:${w.why}(${w.rows}/${w.footerRows}${w.size ? `,${w.size}` : ''})`),
        decisionAtIdle: { delivery: idle.delivery.delivery, reachedWithin30s: idleWays, reachedByEnd: rc1Reached(idle.line, idleAt) },
        decisionInTurn: { delivery: inTurn.delivery.delivery, filedMs: filedAt - turnAt, filedInTurn, reachedWithin45s: turnWays, reachedByEnd: rc1Reached(inTurn.line, turnAt) },
        paste: { outcome: pasted.outcome, reason: pasted.reason ?? null, keyReachedFakeCli: keys.length > 0, pictureSeen: pasted.outcome === 'pasted' || pasted.outcome === 'sent' },
      }
      rc1.summary = summary
      console.log(`RC1-ROW ${JSON.stringify(summary)}`)
      await closeTab(page, RC1.label, false)
      // A step the row claims ran, and did not: the readings above are kept, and the row is not green.
      expect(filedInTurn, 'the turn had ended before the second decision was filed: the decision during a turn did not run').toBe(true)
    })
  })
}

// --- the direct start rows (2.1.3-beta.32, lane L3; Windows only; see the header) ---
/** Its saved config: a Claude Code tab on this runner, in a folder whose name holds a space and an apostrophe. */
const DIRECT = { id: 'cfgE2eDirectStart', label: 'E2E direct start' }
/** Restarts each way, per tab (fact F5: five starts each way). */
const DIRECT_STARTS = 5
/** What the row's Claude Code is: the install fact F4 asks it to name. */
const DIRECT_INSTALL = 'the fake CLI this commit built (helper/target/debug/aicc-fake-cli.exe, AICC_FAKE_CLI_AS=claude), copied as a native claude.exe first on the app\'s PATH: the install the owner\'s PC runs; not npm\'s launcher (claude.cmd), whose start stays PowerShell\'s (D24)'

const directReadings: Record<string, unknown> = {}
/** What the row's app printed in its main process, in order (the app of the phase running). */
const directLines: string[] = []
let directApp: Awaited<ReturnType<typeof launchIsolatedApp>> | null = null
/** The start of the phase running, read step by step as the RC1 row reads its own (launchWatch). */
let directWatch: LaunchWatch | null = null
/** The row's folder (the fake CLI as claude.exe, the tab's folder), the tab's folder, and the fake CLI's record file. */
let directBase = ''
let directFolder = ''
let directLog = ''
/** The data folders of the row's apps, for the clean-up. */
const directDataDirs: string[] = []

type DirectRecord = { t: string; at: number; pid: number; session: string; args?: unknown; cwd?: unknown; event?: unknown; code?: unknown; type?: unknown; settings?: unknown; settingsErrors?: unknown }

/** The fake CLI's records (one JSON object a line), in order. */
function directRecords(): DirectRecord[] {
  let text = ''
  try { text = fs.readFileSync(directLog, 'utf8') } catch { return [] }
  const out: DirectRecord[] = []
  for (const l of text.split('\n')) {
    if (!l.trim()) continue
    try { out.push(JSON.parse(l) as DirectRecord) } catch { /* a line still being written */ }
  }
  return out
}

/** The first of main's lines from `from` on that `re` matches, waited for up to `ms`; null for none. */
async function directLine(re: RegExp, from: number, ms: number): Promise<RegExpExecArray | null> {
  const until = Date.now() + ms
  for (;;) {
    for (const l of directLines.slice(from)) {
      const m = re.exec(l)
      if (m) return m
    }
    if (Date.now() >= until) return null
    await sleep(250)
  }
}

/** A command line's program, by its file name alone, in lower case. */
function directProgram(args: string): string {
  const first = args.startsWith('"') ? args.slice(1, args.indexOf('"', 1) > 0 ? args.indexOf('"', 1) : undefined) : args.split(/\s/)[0]
  return path.win32.basename(first).toLowerCase()
}

/** The programs above process `pid`, nearest first, up to the app's main process (not included), the session helper holding the run (included: how
 *  it was itself started is not the tab's start), or the first one gone; at most twelve. */
function directAbove(pid: number, appMain: number): string[] | null {
  const byPid = new Map(processes().map((p) => [p.pid, p]))
  let p = byPid.get(pid)
  if (!p) return null
  const out: string[] = []
  for (let i = 0; i < 12; i++) {
    const parent = byPid.get(p.ppid)
    if (!parent || parent.pid === appMain || parent.pid === p.pid) break
    out.push(directProgram(parent.args))
    if (/^aicc-helper(\.exe)?$/.test(out[out.length - 1])) break
    p = parent
  }
  return out
}

/** Wait until tab `id` shows run `run`'s ready prompt (the fake CLI names its run on its first row): its pointer row, its footer, no busy row. The time it showed, or null. */
async function directReady(page: Page, id: string, run: string, ms: number): Promise<number | null> {
  const pointerRow = new RegExp(`^ {0,2}${String.fromCodePoint(0x276f)}\\s*$`)
  const first = new RegExp(`^aicc-fake-cli ${escape(run)}:`)
  const until = Date.now() + ms
  while (Date.now() < until) {
    const rows = (await screenOf(page, id)).split('\n')
    if (rows.some((r) => first.test(r)) && rows.some((r) => pointerRow.test(r)) && rows.some((r) => r.includes('? for shortcuts')) && !rows.some((r) => r.includes('esc to interrupt'))) return Date.now()
    await sleep(100)
  }
  return null
}

/** Since 2.1.3-beta.40 main keeps no hook event, so there is no feed to read back (the old check read `hooks.getBuffer`): the window is told each
 *  event as it arrives, so one collector in the page, installed before the first launch, keeps what this test needs of each (a HookEventSignal:
 *  session, event, agent, time). Once per app. */
async function collectHookEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Seen = { sessionId: string; event: string; ts: number }
    const w = window as unknown as { __hooksSeen?: Seen[]; electronAPI: { hooks: { onEvent: (cb: (e: Seen) => void) => () => void } } }
    if (w.__hooksSeen) return
    const seen: Seen[] = []
    w.__hooksSeen = seen
    w.electronAPI.hooks.onEvent((e) => { seen.push({ sessionId: e.sessionId, event: e.event, ts: e.ts }) })
  })
}

/** E22: whether a hook event `event` of tab `id` has reached the app's window at or after `since` (the collector above). */
async function hookSeen(page: Page, id: string, event: string, since: number): Promise<boolean> {
  return page.evaluate(([sid, name, t]) => {
    const w = window as unknown as { __hooksSeen?: Array<{ sessionId: string; event: string; ts: number }> }
    return (w.__hooksSeen ?? []).some((e) => e.sessionId === sid && e.event === name && e.ts >= t)
  }, [id, event, since] as const)
}

/** E22: wait for a Claude Code run of the machine session `sid` on this runner that is none of `before`, by its command line: each
 *  run names its --settings file, in that session's folder. */
async function cliRun(sid: string, before: number[], what: string): Promise<Array<{ pid: number; args: string }>> {
  const until = Date.now() + 90_000
  for (;;) {
    const now = processes().filter((p) => !before.includes(p.pid) && p.args.includes('--settings') && p.args.includes(sid) && !/ (hold|bridge) /.test(p.args))
    if (now.length > 0) return now
    if (Date.now() >= until) throw new Error(`${what}: no run of the fake CLI for session ${sid} on the machine`)
    await sleep(500)
  }
}

/** E22: the conversation a run's line carries on (`--resume <id>`), or undefined. */
const carriedOn = (runs: Array<{ args: string }>): string | undefined => runs.map((p) => /--resume["']?\s+["']?([0-9a-fA-F-]{36})/.exec(p.args)?.[1]).find((id) => id !== undefined)

/** E22: the name the fake CLI draws on its first row, the first eight characters of its run's conversation, once it is none of `not`. */
async function runName(page: Page, id: string, not: string[], what: string): Promise<string> {
  const until = Date.now() + 90_000
  for (;;) {
    const name = [...(await screenOf(page, id)).matchAll(/^aicc-fake-cli ([0-9a-f]{8}):/gm)].map((m) => m[1]).find((n) => !not.includes(n))
    if (name !== undefined) return name
    if (Date.now() >= until) throw new Error(`${what}: the fake CLI named no new run`)
    await sleep(250)
  }
}

/** Whether a SessionStart hook event of tab `id` reached the app's window at or after `since`, waited for up to `ms` (the collector above): the
 *  same question as before the change, "a SessionStart of this tab since the press", asked of what the window was told. */
async function directHookArrived(page: Page, id: string, since: number, ms: number): Promise<boolean> {
  const until = Date.now() + ms
  for (;;) {
    const seen = await page.evaluate(([sid, t]) => {
      const w = window as unknown as { __hooksSeen?: Array<{ sessionId: string; event: string; ts: number }> }
      return (w.__hooksSeen ?? []).some((e) => e.sessionId === sid && e.event === 'SessionStart' && e.ts >= t)
    }, [id, since] as const)
    if (seen || Date.now() >= until) return seen
    await sleep(250)
  }
}

/**
 * What Claude Code does with the http hook its settings give it for SessionStart: POST the event to that entry's URL
 * with that entry's headers. The fake CLI sends none, so for a tab whose hooks are the hooks gateway's this does it
 * from the run's OWN --settings file (read while the tab is open: closing it removes the file), and the app's gateway
 * is what answers: the URL, the session's token and its route are the ones the run was given, so what is proved is
 * that the hook the app gave a direct start is one its own gateway takes for that tab. (That Claude Code itself sends
 * it is Claude Code's.) Never printed: the file holds the session's token. The gateway's status as text, or why not posted.
 */
async function directPostHttpHook(runArgs: unknown, runSession: string): Promise<string> {
  const a = Array.isArray(runArgs) ? runArgs.map(String) : []
  const at = a.indexOf('--settings')
  if (at < 0 || !a[at + 1]) return 'the run was given no --settings'
  let settings: { hooks?: { SessionStart?: Array<{ hooks?: Array<{ type?: unknown; url?: unknown; headers?: unknown }> }> } }
  try { settings = JSON.parse(fs.readFileSync(a[at + 1], 'utf8')) } catch { return 'its --settings file could not be read' }
  const entries = (Array.isArray(settings?.hooks?.SessionStart) ? settings.hooks!.SessionStart! : []).flatMap((g) => (Array.isArray(g?.hooks) ? g.hooks! : []))
  const http = entries.find((h) => h?.type === 'http' && typeof h.url === 'string')
  if (!http) return 'its --settings holds no http SessionStart hook'
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries((http.headers && typeof http.headers === 'object' ? http.headers : {}) as Record<string, unknown>)) if (typeof v === 'string') headers[k] = v
  try {
    const res = await fetch(String(http.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: runSession, cwd: directFolder }),
      signal: AbortSignal.timeout(10_000),
    })
    return String(res.status)
  } catch (e) {
    return `the post failed: ${(e as Error)?.name ?? 'error'}`
  }
}

/** Main's [login-env] line, said once at its start: on its console when this spec listened in time, else in its log file
 *  (<data dir>/debug/app.log, as the snap spec reads it); null when neither has it within `ms`. */
async function directProfileLine(dataDir: string, ms: number): Promise<string | null> {
  const until = Date.now() + ms
  for (;;) {
    const fromConsole = directLines.map((l) => /^\[login-env\] (.*)$/.exec(l)).find((m) => m !== null)
    if (fromConsole) return fromConsole[1]
    let text = ''
    try { text = fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8') } catch { /* not written yet */ }
    const fromFile = /\[login-env\] ([^\r\n]*)/.exec(text)
    if (fromFile) return withoutFields(fromFile[1])
    if (Date.now() >= until) return null
    await sleep(250)
  }
}

/** Settings, General, Terminal: Start in PowerShell, set as a user sets it, and read back where main reads it at the next start. */
async function directSwitch(page: Page, on: boolean): Promise<void> {
  await openPage(page, 'settings')
  const box = page.locator('[data-testid="setting-start-in-powershell"] input[type="checkbox"]')
  await expect(box, 'no Start in PowerShell switch in Settings').toBeVisible({ timeout: 10_000 })
  if ((await box.isChecked()) !== on) await box.click()
  await expect(box).toBeChecked({ checked: on })
  await expect.poll(() => page.evaluate(async () => {
    const api = (window as unknown as { electronAPI: { config: { loadAll: () => Promise<{ data: Record<string, unknown> }> } } }).electronAPI
    const settings = (await api.config.loadAll()).data.settings as { startClaudeInPowerShell?: boolean } | undefined
    return settings?.startClaudeInPowerShell === true
  }), { timeout: 10_000, message: 'the switch was not saved' }).toBe(on)
}

/** The arguments a run was given, with an exact resume's `--resume <id>` taken out (a Restart may resume the conversation, whichever way it starts). */
const directOptions = (args: unknown): string[] => {
  const a = Array.isArray(args) ? args.map(String) : []
  const at = a.indexOf('--resume')
  return at >= 0 ? [...a.slice(0, at), ...a.slice(at + 2)] : a
}

type DirectStart = {
  i: number; want: 'direct' | 'powershell'; way: string | null; why: string | null; pid: number | null; args: string[]; cwd: string | null
  startMs: number | null; firstScreenMs: number | null; above: string[] | null; powershellAbove: boolean | null; hookArrived: boolean; hookAs: string | null
  /** A hook the fake CLI is given and does not send: what the app's gateway answered to the same POST made from the run's --settings (directPostHttpHook), else null. */
  hookPosted: string | null
  settingsRead: number | null; settingsErrors: string[]
}

/** One start of tab `id`, pressed at `pressed` (main's lines from `from` on): which way main says it went, the fake CLI's run, what is above it, its hook, and its times.
 *  `holderHooks`: its hooks go through the session helper's holder, as commands the fake CLI runs; otherwise they are the hooks gateway's (http), which the fake CLI is given and does not send, so the same POST is made from the run's own --settings (directPostHttpHook). */
async function directStartOf(page: Page, id: string, i: number, from: number, pressed: number, want: DirectStart['want'], holderHooks: boolean): Promise<DirectStart> {
  const wayRe = new RegExp(`\\[pty-manager\\] Claude ${escape(id)} starts (directly, with no PowerShell under the tab|through PowerShell: (.*))$`)
  const way = await directLine(wayRe, from, 30_000)
  let rec: DirectRecord | undefined
  for (const until = Date.now() + 60_000; !rec && Date.now() < until;) {
    rec = directRecords().filter((r) => r.t === 'start' && r.at >= pressed).pop()
    if (!rec) await sleep(100)
  }
  const readyAt = rec ? await directReady(page, id, rec.session.slice(0, 8), 60_000) : null
  const above = rec ? directAbove(rec.pid, directApp!.app.process().pid ?? -1) : null
  // Its SessionStart hook as the fake CLI met it: run (a command), or given and not run (http).
  let hook: DirectRecord | undefined
  for (const until = Date.now() + 15_000; rec && !hook && Date.now() < until;) {
    hook = directRecords().find((r) => (r.t === 'hook' || r.t === 'hook-skipped') && r.pid === rec!.pid && r.event === 'SessionStart')
    if (!hook) await sleep(100)
  }
  // The event reaching the app. A hook the fake CLI runs (the holder's) sends one. The gateway's http hook it does not send: the POST Claude Code
  // would make is made from the run's own --settings, and the event must reach the app's window for the tab.
  const postedAt = Date.now()
  const hookPosted = !holderHooks && rec ? await directPostHttpHook(rec.args, rec.session) : null
  const hookArrived = holderHooks ? await directHookArrived(page, id, pressed, 30_000) : hookPosted === '200' ? await directHookArrived(page, id, postedAt, 15_000) : false
  return {
    i, want,
    way: way ? (way[1].startsWith('directly') ? 'direct' : 'powershell') : null,
    why: way?.[2] ?? null,
    pid: rec?.pid ?? null,
    args: rec ? directOptions(rec.args) : [],
    cwd: typeof rec?.cwd === 'string' ? rec.cwd : null,
    startMs: rec ? rec.at - pressed : null,
    firstScreenMs: readyAt === null ? null : readyAt - pressed,
    above,
    powershellAbove: above === null ? null : above.includes('powershell.exe'),
    hookArrived,
    hookAs: hook ? (hook.t === 'hook' ? `ran ${String(hook.code)}` : `given ${String(hook.type)}`) : null,
    hookPosted,
    // The --settings files the run read at its start, and what it could not read.
    settingsRead: typeof rec?.settings === 'number' ? rec.settings : null,
    settingsErrors: Array.isArray(rec?.settingsErrors) ? rec!.settingsErrors.map(String) : [],
  }
}

function seedDirect(dir: string, folder: string): void {
  const config = path.join(dir, 'resources', 'CONFIG')
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(settingsFile, JSON.stringify({
    ...settings,
    // The switch off, as a new install has it.
    startClaudeInPowerShell: false,
    // The DOM renderer, so the terminal's rows can be read.
    terminal: { ...((settings.terminal as Record<string, unknown> | undefined) ?? {}), gpuRendering: false },
    gpuDefaultOnMigrated: true,
  }, null, 2))
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify([
    { id: DIRECT.id, label: DIRECT.label, workingDirectory: folder, color: '#a6e3a1', sessionType: 'local', provider: 'claude' },
  ], null, 2))
}

/** The median of the numbers given (null for none). */
const directMedian = (xs: Array<number | null>): number | null => {
  const s = xs.filter((x): x is number => x !== null).sort((a, b) => a - b)
  return s.length === 0 ? null : s[Math.floor(s.length / 2)]
}

/**
 * One tab, held by the session helper or not, in an app of its own: launched from its saved config, then restarted
 * five times with the switch off and five times with it on. Each start's reading (directStartOf), and the checks.
 */
async function directPhase(held: boolean): Promise<void> {
  // Not held: the app of this phase has no helper to copy, the one way a tab is not held.
  const putBack = held ? () => {} : moveAsideAppHelper({ mayBeAbsent: true })
  try {
    await directRun(held)
  } finally {
    putBack()
  }
}

async function directRun(held: boolean): Promise<void> {
  const phase = held ? 'held' : 'not held'
  const bin = path.join(directBase, 'bin')
  directLines.length = 0
  const reading: Record<string, unknown> = { phase }
  directReadings[phase] = reading
  // The start, step by step, as the RC1 row reads its own (launchWatch): read while it waits, and kept when it does not
  // finish (CI run 49049037190: the held start never returned, and nothing of it was kept).
  const watch = launchWatch()
  directWatch = watch
  reading.start = watch.start
  try {
    directApp = await launchIsolatedApp({
      seedExtra: (dir) => seedDirect(dir, directFolder),
      env: () => ({ PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`, AICC_FAKE_CLI_AS: 'claude', AICC_FAKE_CLI_LOG: directLog }),
      probe: watch.probe,
    })
  } catch (err) {
    watch.failed(err)
    throw err
  } finally {
    watch.stop()
  }
  directDataDirs.push(directApp.dataDir)
  directApp.app.on('console', (m) => { directLines.push(withoutFields(m.text())) })
  const page = directApp.page
  await collectHookEvents(page)
  // The profile reading main does once at its start (login-env.ts): its one line, before the first tab is launched.
  reading.profile = await directProfileLine(directApp.dataDir, 60_000)

  const starts: DirectStart[] = []
  reading.starts = starts
  let from = directLines.length
  let pressed = Date.now()
  const id = await launchConfig(page, DIRECT.label)
  reading.tab = id
  let holderHooks = false
  if (held) {
    const route = await directLine(new RegExp(`\\[session-helper\\] ${escape(id)}: (its hook events go through its holder|its hooks stay on the hooks gateway, because|started the usual way, because)`), 0, 30_000)
    reading.route = route?.[0] ?? null
    expect(route, 'no line from main says how the tab started').not.toBeNull()
    expect(route![1], `the tab is not held by the session helper: ${route![0]}`).not.toMatch(/^started the usual way/)
    holderHooks = route![1] === 'its hook events go through its holder'
  } else {
    const route = await directLine(new RegExp(`\\[session-helper\\] ${escape(id)}: started the usual way`), 0, 30_000)
    reading.route = route?.[0] ?? null
    expect(route, 'no line from main says the tab started the usual way').not.toBeNull()
  }
  reading.hooks = holderHooks ? 'holder' : 'gateway'
  starts.push(await directStartOf(page, id, 0, from, pressed, 'direct', holderHooks))
  for (let i = 1; i <= 2 * DIRECT_STARTS; i++) {
    if (i === DIRECT_STARTS + 1) await directSwitch(page, true)
    await openSession(page, DIRECT.label)
    const restart = page.locator('button[title="Restart session"]').first()
    await expect(restart, 'no Restart on the tab\'s status strip').toBeVisible({ timeout: 10_000 })
    from = directLines.length
    await restart.click()
    pressed = Date.now()
    await confirmRestart(page)
    starts.push(await directStartOf(page, id, i, from, pressed, i <= DIRECT_STARTS ? 'direct' : 'powershell', holderHooks))
  }
  await openSession(page, DIRECT.label)
  await closeTab(page, DIRECT.label, false)

  const restarts = starts.slice(1)
  const directOnes = restarts.filter((s) => s.want === 'direct')
  const viaShell = restarts.filter((s) => s.want === 'powershell')
  const summary = {
    leg: process.env.REMOTE_HELPER_ROW ?? null,
    phase,
    install: 'fake CLI as a native claude.exe',
    profile: reading.profile,
    hooks: reading.hooks,
    // Each start: d (direct) or p (PowerShell) as main said, then what was above the run up to the app (F4), the press to its first screen (F5), its SessionStart hook as the fake CLI met it, and +app when the event reached the app.
    starts: starts.map((s) => `${s.i}:${s.way === 'direct' ? 'd' : s.way === 'powershell' ? 'p' : '?'}:[${(s.above ?? ['?']).join('>')}]:${s.firstScreenMs ?? '?'}ms:${s.hookAs ?? 'no hook'}${s.hookPosted !== null ? `(post ${s.hookPosted})` : ''}${s.hookArrived ? '+app' : ''}`).join(' '),
    firstStartWhy: starts[0].why,
    // F5: the median time from the press to the first screen, five restarts each way.
    firstScreenMedianMs: { direct: directMedian(directOnes.map((s) => s.firstScreenMs)), powershell: directMedian(viaShell.map((s) => s.firstScreenMs)) },
    startMedianMs: { direct: directMedian(directOnes.map((s) => s.startMs)), powershell: directMedian(viaShell.map((s) => s.startMs)) },
    // F6: every start's own argument list is one list, whichever way it started; and its folder.
    argsSameEveryStart: starts.every((s) => JSON.stringify(s.args) === JSON.stringify(starts[0].args)),
    argCount: starts[0].args.length,
    cwdIsFolder: starts.every((s) => s.cwd !== null && s.cwd.toLowerCase() === directFolder.toLowerCase()),
  }
  reading.summary = summary
  console.log(`DIRECT-START ${JSON.stringify(summary)}`)

  expect(reading.profile, 'main said nothing of the PowerShell profile within 60 s of its start').not.toBeNull()
  // The first start may come before the profile's reading (it is said, and then it is PowerShell's); every restart after it is read.
  if (starts[0].way !== 'direct') expect(starts[0].why, `the first start went through PowerShell: ${starts[0].why ?? 'no line'}`).toBe('the PowerShell profile has not been read yet')
  for (const s of starts) {
    const as = s.i === 0 ? 'the launch' : `restart ${s.i}`
    expect(s.pid, `${phase}, ${as}: no run of the fake CLI started`).not.toBeNull()
    expect(s.firstScreenMs, `${phase}, ${as}: the fake CLI's ready prompt did not show`).not.toBeNull()
    // Its SessionStart hook: the holder's, run and its event at the app; or the hooks gateway's, given to the run (the fake CLI sends no http hook),
    // and a SessionStart posted to the URL, with the headers, in the run's own --settings taken by the app's gateway, which tells the window of it.
    if (holderHooks) expect(s.hookArrived, `${phase}, ${as}: no SessionStart hook event reached the app through its holder (${s.hookAs ?? 'no hook'})`).toBe(true)
    else {
      expect(s.hookAs, `${phase}, ${as}: the run was not given the hooks gateway's SessionStart hook`).toBe('given http')
      expect(s.hookPosted, `${phase}, ${as}: the hooks gateway did not take the SessionStart posted from the run's --settings (${s.hookPosted ?? 'not posted'})`).toBe('200')
      expect(s.hookArrived, `${phase}, ${as}: the SessionStart the gateway took did not reach the app's window for the tab`).toBe(true)
    }
    expect(s.cwd?.toLowerCase(), `${phase}, ${as}: the run's folder`).toBe(directFolder.toLowerCase())
    expect(s.args, `${phase}, ${as}: the run's own argument list differs from the launch's`).toEqual(starts[0].args)
    // Its --settings, one argument naming a file it read at its start.
    expect(s.settingsErrors, `${phase}, ${as}: the run could not read a --settings it was given`).toEqual([])
    expect(s.settingsRead, `${phase}, ${as}: the run read no --settings file`).toBeGreaterThanOrEqual(1)
    if (s.i === 0 && s.way !== 'direct') continue
    expect(s.way, `${phase}, ${as}: the way main says it went`).toBe(s.want)
    expect(s.above, `${phase}, ${as}: the processes above the run were not read`).not.toBeNull()
    // F4: no powershell.exe above a direct start; one above a PowerShell start (the control: the check sees one when it is there).
    expect(s.powershellAbove, `${phase}, ${as} (${s.want}): above the run: ${(s.above ?? []).join(' > ')}`).toBe(s.want === 'powershell')
  }
  for (const s of viaShell) expect(s.why).toBe('Start in PowerShell is on')
  // The app's own options reached the run as single arguments: its per-session settings file (read by the run at each start, above).
  expect(starts[0].args.indexOf('--settings'), 'the run was not given --settings').toBeGreaterThanOrEqual(0)
  for (const a of starts[0].args) expect(/^['"]|['"]$/.test(a), `an argument still quoted: ${a}`).toBe(false)
  await closeIsolatedApp(directApp)
  directApp = null
}

// Declared where the remote preview's describe above runs (its test.skip says where), and on Windows only, so this file keeps that one skip.
if (HOSTS && IS_WIN) {
  test.describe('the direct start rows (2.1.3-beta.32, lane L3): a local Claude Code tab on this runner whose Claude Code is a native claude.exe, not held and held by the session helper, five restarts each way', () => {
    test.describe.configure({ mode: 'serial' })

    test.beforeAll(async () => {
      test.setTimeout(120_000)
      need('REMOTE_HELPER_OUT')
      const fake = path.resolve(__dirname, '../..', RC1_FAKE_CLI)
      if (!fs.existsSync(fake)) throw new Error(`the fake CLI is not where the job builds it: ${RC1_FAKE_CLI}`)
      const version = spawnSync(fake, ['--version'], { encoding: 'utf8', timeout: 30_000, input: '', env: { AICC_FAKE_CLI_AS: 'claude', PATH: process.env.PATH ?? '', SystemRoot: SYSTEM_ROOT } })
      const said = String(version.stdout ?? '').trim()
      if (said !== RC1_VERSION_LINE) throw new Error(`the fake CLI the job built has no Claude Code mode: its --version said ${JSON.stringify(said.slice(0, 120))}`)
      directReadings.install = DIRECT_INSTALL
      directBase = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-direct-'))
      const bin = path.join(directBase, 'bin')
      fs.mkdirSync(bin, { recursive: true })
      fs.copyFileSync(fake, path.join(bin, 'claude.exe'))
      // The folder: a space and an apostrophe in its name.
      const folder = path.join(directBase, `My O'Brien Work aicc-direct-${RUN}`)
      fs.mkdirSync(folder, { recursive: true })
      directFolder = fs.realpathSync.native(folder)
      directLog = path.join(OUT, 'app-machine-direct-fake-cli.jsonl')
      fs.rmSync(directLog, { force: true })
    })

    test.afterAll(async ({}, testInfo) => {
      test.setTimeout(120_000)
      await keepRed(testInfo, directApp?.dataDir ?? directWatch?.dataDir() ?? '', directApp?.page ?? null)
      // A start that did not finish: read as the RC1 row reads its own (launchWatch), into the readings.
      if (directWatch && !directWatch.finished()) await directWatch.readUnfinished()
      if (OUT) {
        fs.mkdirSync(OUT, { recursive: true })
        fs.writeFileSync(path.join(OUT, 'app-machine-direct-readings.json'), JSON.stringify({ readings: directReadings, mainLines: directLines.filter((l) => /\[(pty-manager|login-env|session-helper)\]/.test(l)).slice(-400), fakeCli: directRecords().filter((r) => r.t === 'start' || r.t === 'hook') }, null, 2))
      }
      await closeIsolatedApp(directApp ?? undefined)
      directApp = null
      // Its folder, its apps' data folders, and the one a start that did not finish had made.
      const left = [...new Set([directBase, ...directDataDirs, directWatch?.dataDir() ?? ''])].filter((d) => d !== '')
      const mine = left.length === 0 ? [] : processes().filter((p) => p.pid !== process.pid && left.some((d) => p.args.includes(d)))
      for (const p of mine) spawnSync(path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe'), ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, timeout: 30_000 })
      if (mine.length > 0) console.log(`DIRECT-START left processes ended: ${mine.length}`)
      for (const d of left) {
        try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* best effort */ }
      }
    })

    test('direct start, not held: no powershell.exe above the run, its own arguments and folder, its hook, and the time to its first screen, both ways', async () => {
      test.setTimeout(480_000)
      await directPhase(false)
    })

    test('direct start, held by the session helper: the same, through the holder', async () => {
      test.setTimeout(480_000)
      await directPhase(true)
    })
  })
}
