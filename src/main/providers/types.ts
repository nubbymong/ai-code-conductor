import type { BrowserWindow } from 'electron'
import type { IPty, IPtyForkOptions } from 'node-pty'
import type { CodexOptions, LegacyVersion, PromptButtonResult, ProviderId, RunRightsReport, SessionSandboxState, SshConfig, StatuslineData, SubmitTextResult } from '../../shared/types'
import type { HarnessOptions } from '../../shared/providers/options'
import type { AccountUsage, AllowanceCredits, CreditsInfo, UsageBucket } from '../../shared/usage-types'
import type { RealmOwnership, ProjectGateResult } from '../../shared/providers'
import type { HarnessStatus } from '../../shared/providers/harness'
import type { HookEvent } from '../../shared/hook-types'
import type { AccountLease, ProviderSettingsPart } from './core'

/** The model names a run's footer may carry, as the screen readers take
 *  them: `listed` names, and whether a name on no list passes too. The same
 *  shape as the screen module's own type, declared here so the provider
 *  contract reaches no provider's module (the dependency boundaries). */
export interface RunFooterModels {
  readonly listed: readonly string[]
  readonly unlisted: boolean
}

/** What a launch carries whatever the program (the part every harness shares).
 *  Exactly these keys (SPAWN_SHARED_KEYS, src/main/providers/spawn-part.ts,
 *  held by tests/unit/main/spawn-parts.test.ts): a field only one program reads
 *  is that harness's part (SpawnOptions.harnessPart), never one of these. */
export interface SpawnShared {
  sessionId: string
  /** Provider discriminator. Defaults to 'claude' if unspecified. */
  provider?: ProviderId
  cwd?: string
  cols?: number
  rows?: number
  ssh?: SshConfig
  configLabel?: string
  useResumePicker?: boolean
  // Widened to string — the IPC schema's charset guard is the real contract.
  effortLevel?: string
  model?: string
  /** Host (CCC) effective light/dark scheme, stamped into COLORFGBG so Claude
   *  Code's startup theme auto-detection matches the terminal. Resolved by the
   *  caller from AppSettings.theme + the OS preference. Absent = no COLORFGBG. */
  hostColorScheme?: 'light' | 'dark'
  /** Ask Conductor: the user's question, launched as Claude's opening prompt so
   *  nobody has to paste it. It goes in the spawn
   *  ENV and the command text carries only a REFERENCE to the variable, so the
   *  question is never parsed by the shell — free text is exactly the input that
   *  would otherwise need quoting to be safe — and never reaches PSReadLine's
   *  on-disk history. Absent = no opening prompt (an ordinary session). */
  askPrompt?: string
}

/** What a provider's builder is asked for: the shared part, and the one field
 *  the harness's own part rides in. The core never reads `harnessPart`: only the
 *  session's own package does, through its `spawnPart` (SpawnPartContract), which
 *  refuses a field that is not its own, by name. Codex's part is present only when
 *  `provider === 'codex'`; it carries the session's realm launch (credentials
 *  removed, CODEX_HOME set), which main sets and the renderer never sends. */
export interface SpawnOptions extends SpawnShared {
  readonly harnessPart?: unknown
}

/** Who a part is parsed for: `main` is what the app's own launch code builds
 *  (every key of the part); anything else is the window's, what the renderer's
 *  request may carry (only the part's window keys). The strict check is the
 *  default of a wrong or missing word: only the word `main` is taken as the app's. */
export type SpawnPartOrigin = 'window' | 'main'

/** A part, parsed: the part as the package takes it, or the fields it refused. */
export type SpawnPartParsed<P> =
  | { readonly ok: true; readonly part: P }
  | { readonly ok: false; readonly refused: readonly string[]; readonly message: string }

/** What a harness's own launch part is: its keys (every one it carries), the
 *  ones the window may send (`windowKeys`; the others are the app's own, built by
 *  main), the ones a launch of this harness cannot start without (`requires`,
 *  asked of the window's request only), and the check. The part's parse refuses a
 *  field that is not the harness's own, and, for a part that is not the app's own,
 *  a main-only field, by name; it checks each value it keeps with the harness's
 *  own schema. The origin is required. A main-only key may share its name with a
 *  field of the window's request (a restored tab's `resume`): the request's value
 *  is held by the shared schema, and main works the part's value out again. */
export interface SpawnPartContract<P extends object = object> {
  readonly owner: string
  readonly keys: readonly string[]
  readonly windowKeys: readonly string[]
  readonly requires: readonly string[]
  parse(raw: unknown, origin: SpawnPartOrigin): SpawnPartParsed<P>
}

/** What a provider's builder hands the PTY. `commandLine` (Windows only): the
 *  whole command line after `cmd`, which node-pty passes VERBATIM -- a cmd.exe
 *  `/s /c` line cannot survive its per-argument quoting; when present it is
 *  what runs, and `args` is empty. Codex (P3.5): `cwd`, the directory the CLI
 *  must start in when it is not the configured one (an exact resume in the
 *  conversation's own directory); `resumeId`, the conversation it resumes;
 *  `pickFile`, where the resume picker records the conversation it opens. */
export interface ProviderSpawnCommand {
  cmd: string
  args: string[]
  env: Record<string, string>
  commandLine?: string
  /** Codex (CXSB, 2.1.3-beta.35): the Windows sandbox the launch was given
   *  (from the launch part's codexSandbox), or null for none: what main records of
   *  the launch for its run's sandbox states. Absent: the builder says none. */
  codexWindowsSandbox?: 'mxc' | 'elevated' | 'unelevated' | null
  cwd?: string
  resumeId?: string
  /** No rollout of the resumed conversation records the directory the
   *  session kept: it starts in the configured one (the caller says so). */
  resumeCwdMismatch?: boolean
  /** The rollout of the resumed conversation the builder chose. */
  resumePath?: string
  pickFile?: string
  /** The folder made for the pick file, as it was when made (fix round 3). */
  pickFolder?: PickFolderIdentity
  /** Codex (P3.10): the launch carries the app's hooks (see
   *  the launch part's codexHooks). */
  hooksInstalled?: boolean
  /** Codex (WP2 PR 4, P4.1): the launch line as the app's log may hold it,
   *  built by the builder, which knows which values are long or private and
   *  names them by length. Absent: main logs no argument. */
  logLine?: string
  /** Codex (WP2 PR 4, P4.3): the launch carries `askPrompt` as its prompt on
   *  argv, after `--` (the direct route's fresh launch, PB4). Otherwise main
   *  holds the question and types it through the run's screen (its pane, or a
   *  held run's holder's screen) at the first ready, empty composer. */
  askPromptOnArgv?: boolean
}

/** A folder as it was when made: what it is (its device and file id, exact)
 *  and where it really is (every link on the way resolved). The resume
 *  picker's pick folder is used only while it is still this folder. */
export interface PickFolderIdentity {
  id: string
  real: string
}

/** 2.1.3-beta.17: a launch's pick file with its folder
 *  as made, and the resume picker's last decision its watcher read (the
 *  conversation it opened, or when it chose a new one): what an app update
 *  that keeps the session running records, for the next run's watcher. */
export interface ResumePick {
  file: string
  folder: PickFolderIdentity
  decided?: { id: string } | { fresh: number }
}

/** The session helper's relay mode for one held session's `conductor` tool
 *  server (2.1.3-beta.11, plan section B2): `<helperPath> mcp --store <store>
 *  --session <sid>`, which the CLI starts as its tool server and which
 *  reaches the Conductor tools through the session's holder. */
export interface HeldToolRelay {
  /** The per-user helper copy's absolute path. */
  helperPath: string
  /** The helper's store folder. */
  store: string
  /** The holder's session id. */
  sid: string
}

/** A held session's launch as the PTY manager handed it to the session
 *  helper: the program, its arguments (one string: the cmd.exe line that goes
 *  verbatim, ProviderSpawnCommand.commandLine) and its environment. */
export interface HeldToolLaunch {
  file: string
  args: readonly string[] | string
  env: Readonly<Record<string, string | undefined>>
}

/** What a provider's heldToolLaunch answers: the launch's argument list in its
 *  relay form, or why the launch keeps its loopback route. `no-tools`: the
 *  launch names none of the app's loopback
 *  entries for this session (the built-in tools are off, or the server was not
 *  started when it was built). `unsafe-path`: a path the relay needs cannot
 *  ride the launch exactly. `cmd-line`: the launch is a cmd.exe line, or
 *  hands its arguments to one, which the relay's never go on. */
export type HeldToolLaunchAnswer =
  | { args: string[] }
  | { refused: 'no-tools' | 'unsafe-path' | 'cmd-line' }

/** 2.1.3-beta.18 section 2: what a remote launch is
 *  given of the tab: its saved launch options, the folder it starts in on
 *  the host and the app's settings as this start read them. Not the tab's
 *  SSH options: they hold its sign-in. */
export interface RemoteLaunchOptions {
  readonly model?: string
  readonly effortLevel?: string
  readonly permissionMode?: string
  /** The config's extra arguments, as one string. */
  readonly extraArgs?: string
  readonly disableAutoMemory?: boolean
  /** 2.1.3-beta.25 phase 2: a Codex config's own
   *  options (its model, reasoning effort, permissions preset and extra
   *  arguments), as pty:spawn checked them. Absent: not a Codex session. */
  readonly codexOptions?: Readonly<CodexOptions>
  /** The harness's own entry of the slot, as its package's check at pty:spawn answered it. */
  readonly harnessOptions?: HarnessOptions
  /** The tab starts again on its last conversation (its SSH options' `reconnect`). */
  readonly reconnect: boolean
  /** 2.1.3-beta.25 phase 2: the conversation the tab's CLI was last on, by
   *  the id its own hook events named this run (its provider's
   *  conversationOf), kept across a Restart and forgotten when the tab is
   *  closed. Untrusted text from the host: the provider checks it before an
   *  argument carries it. Absent: none is known. */
  readonly conversation?: string
  /** 2.1.3-beta.25 phase 2 (review round 2): the user asked to pick the
   *  conversation (Restart and pick a conversation): the provider opens its
   *  CLI's own list of conversations there, never the one `conversation`
   *  names. Only for a provider that resumes by its hook events (its
   *  conversationOf). */
  readonly pickConversation?: boolean
  /** The folder the session starts in on the host, absolute. */
  readonly cwd: string
  /** The app's saved settings as this start read them; null when they do not read. */
  readonly settings: Readonly<Record<string, unknown>> | null
  /** The app serves its Conductor tools to this session (2.1.3-beta.18
   *  section 3.2): the built-in tools are on and their server is started.
   *  False: the launch names no tool server of the app's. */
  readonly tools: boolean
  /** The app's skills the switches keep from this start, by folder name (conductor-tools-switch.ts skillsSwitchedOff). Absent: none. */
  readonly skillsOff?: readonly string[]
  /** 2.1.3-beta.20 section 3.1.7: the tab's account is signed in on the host
   *  in a folder of its own, and the CLI runs with this as its config
   *  folder: absolute, `<host home>/.aicc/accounts/<profile id>`. Absent: the
   *  CLI runs on the host's own sign-in (a config with no account, or one
   *  the host's own sign-in is). */
  readonly configDir?: string
  /** #862: the same folder under the name the CLI is given as its config
   *  folder, where that is not `configDir` (a link inside it, on a Linux
   *  machine: RemoteAccounts.configLink). A package puts it in its config
   *  variable; every read of the folder the app makes stays on `configDir`. */
  readonly cliConfigDir?: string
  /** 2.1.3-beta.20 section 3.1.4: a sign-in tab. The launch runs the CLI's
   *  own sign-in in `configDir` instead of a session, for the account of
   *  `email` when this computer knows it, by the account's own sign-in
   *  `method` as this computer records it (the provider package checks it
   *  against the CLI's choices). */
  readonly signIn?: { readonly email?: string; readonly method?: string }
  /** The tab names one of this computer's accounts: the launch holds the project's own settings on the machine to what
   *  a start here holds them to. Absent: no account is chosen and nothing is asked. */
  readonly accountChosen?: boolean
  /** The machine as the app names it, for a sentence the launch says. Set with `accountChosen`. */
  readonly machineName?: string
  /** 2.1.3-beta.34 (lane NS): the tab's name, for a provider whose CLI takes
   *  one at its start (Claude Code's `--name`), as main's
   *  session-name-launch.ts launchSessionName gives it. Absent: none (an Ask
   *  Conductor tab, a sign-in tab, a name with nothing left). */
  readonly sessionName?: string
}

/** The machine a remote launch runs on, as its last check on the Machines
 *  page read it (remote-helper/machines.ts RemoteMachineRecord, structurally). */
export interface RemoteLaunchMachine {
  /** The host account's home folder and user name. */
  readonly home: string
  readonly user: string
  /** Where the check found Claude Code's CLI on the host (the login shell's
   *  `-il` lookup, else the exec's PATH); null: not found. A saved shape that
   *  changes when a second provider runs over SSH. */
  readonly claudePath: string | null
  /** 2.1.3-beta.25 phase 2 (the second provider over SSH): where the check
   *  found Codex on the host, by the same lookup, and its version as
   *  `codex --version` printed it (null: it did not read). Absent: not
   *  found, or no Check of 2.1.3-beta.21 or later wrote the record. */
  readonly codex?: { readonly path: string; readonly version: string | null }
  /** 2.1.3-beta.30 (plan lane L6; L5's hand-off 3): the host's flavour, as
   *  its record keeps it (remote-helper host-flavour.ts): `windows`, a
   *  Windows machine, whose paths are drive paths and whose Check looks for
   *  a CLI on its logon's Path and in the usual install folders. Absent: a
   *  POSIX one, as every record before that beta. */
  readonly flavour?: 'posix' | 'windows'
}

/** 2.1.3-beta.30 (plan lane L6; L5's hand-off 3): where machine `m`'s last
 *  Check looked for a CLI it did not find, as the sentence that says so
 *  names it: a Windows machine's probe looks on its logon's Path and in the
 *  usual install folders (the remote helper's scripts-windows.ts probe), any
 *  other on the PATH of its login shell. */
export function remoteCliNotFoundWhere(m: Pick<RemoteLaunchMachine, 'flavour'>): string {
  return m.flavour === 'windows' ? 'not on its Path or in the usual places there' : 'not on the PATH of its login shell there'
}

/** The session helper on the host, for a command a session's file names
 *  (`<helperPath> <mode> --store <store> --session <sid>`: the status, hook
 *  and relay modes): absolute paths on the host, and the holder's session id.
 *  `folder` (2.1.3-beta.18 section 3.2): the session's own folder on the
 *  host, absolute, where core writes the launch's `files`; the launch names
 *  them there. */
export type RemoteHelperCommands = Readonly<HeldToolRelay> & { readonly folder: string }

/** A file on the host a remote launch needs read before it starts: `path`
 *  under the host user's home folder, the folder the session starts in, or
 *  the root of the git checkout that folder is in; plain names joined by `/`,
 *  none of them `.` or `..`. `cwd-followed` and `checkout-followed` are the
 *  session folder and that root again, the file read as a CLI reads it (a link
 *  followed, no owner asked, up to MAX_PROJECT_SETTINGS_BYTES; the session
 *  folder also when it is the home folder): for a check of the project's own
 *  settings. */
export interface RemoteHostRead {
  readonly from: 'home' | 'cwd' | 'checkout' | 'cwd-followed' | 'checkout-followed'
  readonly path: string
}

/** 2.1.3-beta.19 section 3: one string field of a file
 *  on the host, read through the session helper's field mode (`aicc-helper
 *  field --file <path under home> --key <dotted key>`), never the file:
 *  `file`, a path under the host user's home folder, plain names joined by
 *  `/`, none of them `.` or `..`; `key`, the field's dotted path, plain names
 *  joined by `.`. The helper answers the one string at that key or nothing. */
export interface RemoteHostField {
  readonly file: string
  readonly key: string
}

/** 2.1.3-beta.19 section 3: where a helper tab's weekly
 *  bars and extra usage come from, this computer's own reading of the account
 *  the tab's start named, never the host: the provider's account profiles on
 *  this computer, and one usage read of one of them. The provider package's,
 *  as its account field is: core looks nothing up for a provider that gives
 *  none (session-signals/helper-status.ts setHelperAccount). */
export interface RemoteAccountUsage {
  /** 2.1.3-beta.25 plan phase 5: the account this source reads for the tab,
   *  by its id on this computer, for a provider whose accounts here carry no
   *  email (Codex: the app never reads its sign-in here). The tab runs in that
   *  account's own folder on its machine, so it is that account whatever
   *  email the host's read names; the read names the label only. It is read
   *  only while `profiles` lists it. Absent: the profile with the read's email. */
  readonly account?: string
  /** The provider's account profiles on this computer, with the email each is signed in as. */
  profiles(): Promise<ReadonlyArray<{ id: string; accountEmail?: string }>>
  /** One usage read of one of those profiles. */
  usage(profileId: string): Promise<AccountUsage>
  /** A reading this source marks `stale` is
   *  still the account's own reading, account-wide, and the strip shows it
   *  with each window past its reset as no figure, never 0% (Claude Code's: the last one
   *  main holds of an idle account, from Anthropic's figure for the account
   *  on every machine). Absent: a stale reading is no reading (Codex's: one
   *  from this computer's own history never sees the machine's sessions). */
  readonly staleReadingShown?: boolean
  /** The tab's session is open on `profileId`
   *  here, or, with null, ended or moved to another account. A provider that
   *  counts a session's account in use (Claude Code's Account usage page)
   *  counts the tab's. Absent: the tab is not counted. */
  tabSession?(tabId: string, profileId: string | null): void | Promise<void>
  /** The windows the tab's own status frame
   *  reported for that account (usage/remote-tab-usage.ts
   *  helperFrameBuckets), as its session's live reading. Each carries
   *  `readingAt` when the status said when it was read (a machine's own
   *  clock, from a provider whose statuses say it): that provider's source
   *  files the reading with that time, never now. Absent: not kept. */
  tabReading?(tabId: string, profileId: string, buckets: UsageBucket[]): void | Promise<void>
  /** 2.1.3-beta.42 (PARI42 PR 8): the saved copy of the limits the tab's machine keeps, both of its account names agreed, with the
   *  time it was read there by this computer's clock (`at`): filed under that account by a frame's checks. Absent: not kept. */
  tabCopy?(tabId: string, profileId: string, reading: { buckets: UsageBucket[]; credits?: CreditsInfo; at: number }): void | Promise<void>
  /** PARI42 D18: the tab has sent a status (any frame of its status line, with or without a window in it, also the one its holder
   *  kept and replays at an attach), told after the tab's session on its account is open. A provider that counts a session's account
   *  in use only while the session reports (Claude Code's, whose status line the app can switch off: the session then runs on the
   *  user's own and sends the app none) holds the account from this on, until the tab's next start or end. Absent: nothing says that
   *  the tab reports, so a source whose tabSession opens the tab through that store (noteHelperTabSession) never has it counted:
   *  such a source must tell its statuses here too. */
  tabStatus?(tabId: string): void | Promise<void>
}

/** 2.1.3-beta.20 section 3: a sign-in's two files, the one that names its
 *  account and the one that holds its credentials: paths under the host
 *  user's home folder for the host's own sign-in, plain names in the
 *  account's folder for an account's. */
export interface RemoteSignInFiles {
  readonly identity: string
  readonly credentials: string
}

/**
 * 2.1.3-beta.20 section 3 (Sign in on this machine; ADR-030 D7 Standard
 * login): what core needs of a provider to keep its accounts signed in on a
 * host, each in a folder of its own there (`~/.aicc/accounts/<profile id>/`,
 * which core makes, owner-only). Every name, key and word here is the
 * package's; core puts each through its own pattern before a script takes it,
 * and the helper's field mode reads only the keys on its own list.
 */
export interface RemoteAccounts {
  /** 2.1.3-beta.25 plan phase 4: the provider these
   *  accounts are. Core keeps each machine's reads, and what each tab and
   *  sign-out names, per provider. Absent: the default provider (Claude
   *  Code's, whose shapes name no provider, as before). */
  readonly provider?: ProviderId
  /** 2.1.3-beta.25 phase 4: which account folders under `~/.aicc/accounts/`
   *  are this provider's: a folder name of its own accounts' id shape. A
   *  read, Remove's sign-outs and what they name leave every other folder to
   *  its own provider. Absent: every folder. */
  owns?(folderName: string): boolean
  /** 2.1.3-beta.25 phase 4: the spawn option that names a tab's account:
   *  `profileId` (Claude Code's account profiles), or `providerAccountId`
   *  (a provider whose sessions run under a registry account). Absent:
   *  `profileId`. */
  readonly accountOption?: 'profileId' | 'providerAccountId'
  /** The provider's accounts on this computer, in their order, each with
   *  the email it is signed in as, when this computer knows it. Plan phase 4
   *  fix round 2: `stopped`, an account this computer starts no session on
   *  now (Codex: made inactive, or blocked until its sign-in here is
   *  confirmed); it is still listed, and a tab on it starts nothing there.
   *  A package whose settings part has `choices` lists here, as
   *  `settingsLeftOut`, the ones the account has turned off: with none listed,
   *  they all come along on a machine. */
  profiles(): Promise<ReadonlyArray<{ id: string; accountEmail?: string; name?: string; stopped?: true; settingsLeftOut?: readonly string[] }>>
  /** 2.1.3-beta.25 plan phase 5: the provider's archived accounts on this
   *  computer, each with its name. They are on no machine list (profiles
   *  leaves them out), but they are still on this computer, so a tab on one
   *  starts nothing and says the account needs attention, as for a `stopped`
   *  one, never that it is no longer on this computer. Absent: none. */
  archived?(): Promise<ReadonlyArray<{ id: string; name?: string }>>
  /** A sign-in's files: the host's own, and an account folder's. */
  readonly files: { readonly own: RemoteSignInFiles; readonly folder: RemoteSignInFiles }
  /** The keys of a sign-in's fields: the account its identity file names,
   *  and its credentials' plan, tier (absent: the provider has none) and
   *  expiry (an integer, in `expiresIn`). */
  readonly keys: { readonly identity: string; readonly plan: string; readonly tier?: string; readonly expiresAt: string }
  /** 2.1.3-beta.25 phase 4: the expiry's unit, `ms` (absent) or `s`. */
  readonly expiresIn?: 'ms' | 's'
  /** 2.1.3-beta.25 phase 4: when an account's own folder signed in there is
   *  taken as that account's. `email` (absent): only when it names the email
   *  this computer knows for the account. `folder`: also when this computer
   *  knows no email for it (a provider whose accounts here carry none): the
   *  folder was made for that account and signed in from its own sign-in
   *  tab; never when this computer knows another email for it. The machine's
   *  own sign-in is taken as an account's only by its email, and never for a
   *  `folder` provider's account (2.1.3-beta.37 review round): there the
   *  email only tells that a folder is someone else's. */
  readonly folderMatch?: 'email' | 'folder'
  /** 2.1.3-beta.25 phase 4: the CLI's name, and where a sign-in the app
   *  could not sign out with the service is ended (the end of a sentence:
   *  "in your Claude account settings on claude.ai"), for what main says.
   *  Absent: Claude Code's. */
  readonly cliName?: string
  readonly endItThere?: string
  /** The account folder's links (section 3.1.3), each only ever into the
   *  CLI's own folder in the host user's home (`home`, a plain name): the
   *  folders, made there when missing, and the files. */
  readonly links: { readonly home: string; readonly folders: readonly string[]; readonly files: readonly string[] }
  /** The variable that names the CLI's config folder: the sign-out sets it
   *  to the account's folder. */
  readonly configVar: string
  /** #862: on a Linux machine, the name of a link the `account` script makes
   *  inside an account's folder, to the folder itself, and the CLI is given
   *  the folder by (host-accounts.ts accountConfigLink). Claude Code takes
   *  what is under a `.claude` folder as its own; a path with none that leads
   *  through a link into `~/.claude` makes it ask the user before it writes.
   *  Absent: the CLI is given the folder itself. */
  readonly configLink?: string
  /** 2.1.3-beta.44: `<file>:<key>`, the file in an account's folder and the key that is true once the CLI's first-run
   *  questions are done there. Written only where the file is missing, for a start a setup token signs in. */
  readonly firstRun?: string
  /** The CLI's own sign-out (section 3.1.8): a program name and its words. */
  readonly signOut: { readonly program: string; readonly args: readonly string[] }
  /** The package's settings part (ADR-068), the same object, where an added account takes the user's own settings on a
   *  machine: a start on it reads the user's file, and the folder is brought up to date with what the part composes: a
   *  copy where the account's file is the app's (`whole`), else composed with the account's own file, which the start
   *  reads too, and written only over what was read. Absent: a launch leaves the folder's settings file as it is. */
  readonly settings?: ProviderSettingsPart
}

/** A host read as it came back: its text, or null when it was not read (not
 *  there, not a regular file, or over the bound; and for a `cwd` or
 *  `checkout` read, a link, not the host user's own, or open to others). A
 *  `home` read is read as Claude Code reads the user's own file: a link is
 *  followed (remote-helper/scripts.ts ONE_READ). */
export interface RemoteHostFile extends RemoteHostRead {
  readonly content: string | null
  /** The bytes `content` was decoded from. */
  readonly bytes?: Buffer
  /** Why a file that is there was not taken: a word of the machine's read. Absent with no `bytes`: there is none. */
  readonly skipped?: string
}

/** What a remote launch starts. `program`: the CLI on the host, an absolute
 *  path. `env`: the CLI's own variables, never one core sets (the host
 *  account's, LANG, TERM, COLORTERM, COLORFGBG). `files`: for the session's
 *  own folder on the host, each a plain name and its text. `statusKeep` and
 *  `hookKeep`: the fields of a status payload and of a hook event the app
 *  keeps (a nested field by its dotted path); none: nothing kept. */
export interface RemoteLaunch {
  readonly program: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
  readonly files: ReadonlyArray<{ readonly name: string; readonly content: string }>
  readonly statusKeep: readonly string[]
  readonly hookKeep: readonly string[]
  /** 2.1.3-beta.25 phase 2: the hook kinds the CLI's
   *  events are named by, as a held session on this computer declares them
   *  (SessionProvider.heldHookKinds; Codex: its six). The holder takes them
   *  in the launch (`hookKinds`, to a holder that takes them) and the tab's
   *  connections report only events of them. Absent: the fifteen Claude Code's
   *  settings file injects (session-helper/protocol.ts HELPER_HOOK_KINDS; a
   *  holder of helper 0.4.0 or older takes the first nine). */
  readonly hookKinds?: readonly string[]
  /** 2.1.3-beta.42 (PARI42 PR 6, D45): the launch's `files` include the four files of a plugin under the four flat names
   *  canvas/canvas-plugin-text.ts gives them (PLUGIN_FLAT_NAMES), and its argument names the plugin's folder in the session's own:
   *  core then has the machine's `plugin` script move them there, after the files are written (remote-helper/session.ts
   *  pluginFilesExec). Absent or false: nothing is moved. */
  readonly pluginFiles?: boolean
  /** Skills for a CLI that lists them only from its own folder on the host: `home` is that folder's name in the host user's home,
   *  `names` the flat names (among `files`) to place as `skills/<name>/SKILL.md` there; the app's own marked folders not named are
   *  taken away (the `homeskills` script). Absent: the skills there are left as they are. */
  readonly homeSkills?: { readonly home: string; readonly names: readonly string[] }
  /** 2.1.3-beta.25 plan phase 3, fix round 1: the
   *  provider's run screen types into the session by reading its holder's
   *  screen there (Codex's composer rule: prompt buttons, broadcast, canvas
   *  notes, the Watchdog's retry, Compact, the model pill, a Plan mode
   *  launch's /plan), so the tab's own connection asks the holder for
   *  `screen` and `title` (remote-helper/session.ts readsScreen), at a launch
   *  and at an attach to a kept session alike. Absent or false: only a launch
   *  with the clipboard stand-in reads the holder's screen (Claude Code's
   *  paste placeholder), as before. */
  readonly readsScreen?: boolean
  /** Lane MACP41 (stage 2, issue 813; docs/remote/helper-protocol.md section 15, "The session's picture"):
   *  how the CLI reads a picture, said once for every system: `programs` (it runs clipboard programs: Claude
   *  Code) or `clipboard` (it reads the system's clipboard itself: Codex). Core adds the third word the holder
   *  knows, `programs-path`, to a launch that runs no shell text (remote-helper/session.ts remoteLaunchSpec),
   *  where only the holder can put the session's `bin` first on PATH; where shell text runs, core's text does
   *  that, and only where the folder is there. A provider says neither where it is not the holder's to make
   *  scripts or a socket for it. The launch sends it to a holder that offers `picture` only (an older holder
   *  refuses the field), and a launch that names it asks for `screen` and `title` too, as `readsScreen` does:
   *  the paste reads the CLI's placeholder on the holder's screen. Absent: the CLI reads no picture this way. */
  readonly pictures?: 'programs' | 'clipboard'
  /** 2.1.3-beta.44 (docs/remote/helper-protocol.md section 15, "The conversation files"): which members of the CLI's hook events name
   *  the session's own conversation files, what else is one, and the format they are written in. Core sends the first three to a holder
   *  that offers `conversation`, and copies what it gives (logging/machine-conversations.ts). Absent (a sign-in): no files. */
  readonly conversationFiles?: {
    readonly named: readonly string[]
    readonly beside?: true
    readonly firstLine?: { readonly type: string; readonly id: string }
    readonly format: 'claude-jsonl' | 'codex-rollout'
  }
  /** 2.1.3-beta.21 (ADR-032, row 14; plan block 5.1): the key the app sends
   *  for the CLI's own image paste in this session, from the provider's
   *  table and what its host reads found (Claude Code: `chat:imagePaste` in
   *  the keybindings file of the config folder the session's CLI uses,
   *  mapped through the package's fixed chord-to-bytes table, so a host
   *  picks at most a chord from that table, never raw bytes). Absent: the
   *  session takes no image paste (a sign-in). */
  readonly imagePasteKey?: PasteKey
  /** 2.1.3-beta.25 plan phase 3: one of the CLI's own
   *  commands the app types at the CLI's first ready prompt after this
   *  launch, through the run screen of the tab's provider (a Codex Plan mode
   *  launch's `/plan`: the session starts read-only, then Codex's own Plan
   *  mode is turned on, as on this computer). Never on an attach to a kept
   *  session. Absent: none. */
  readonly firstCommand?: string
}

/** A status line as a provider gives it for the tab's strip: StatuslineData's
 *  fields less the session id, which core sets to the tab's own. */
export type RemoteStatusLine = Partial<Omit<StatuslineData, 'sessionId'>> & {
  /** 2.1.3-beta.42 (PARI42 PR 8): the limits the machine's session reports by name, and its account's credits. Only a
   *  provider's mapping sets them (a host's own keys are cut before it), and main alone turns them into the strip's fields. */
  machineLimits?: UsageBucket[]
  machineCredits?: AllowanceCredits | null
  /** The five-hour and weekly pair's time is not known (its report has none that reads): drawn so, and filed nowhere. */
  machineTimeUnknown?: true
  /** 2.1.3-beta.42 (#847): what the machine's session record says it may do, its labels read from closed lists. Only a
   *  provider's mapping sets it, and main alone makes it the tab's `rights`. */
  machineRights?: RunRightsReport
}

/** 2.1.3-beta.42 (#847): what a provider's run part may say of its launch here, read by the start's answer: the version
 *  of the CLI it resolved. A part that read none leaves the member out. */
export interface LaunchedRunPart { cliVersion?: string }

/** What a tab is told of its run on another machine (ProviderRemoteLaunch.runFacts). */
export interface RemoteRunFacts {
  readonly cliVersion?: string | null
  readonly rights?: RunRightsReport
}

/** 2.1.3-beta.43 (PARI42 PR 9, scope 5.6 and 5.8): the one run by which a machine renews the saved copy of its limits: the
 *  session's own program, sign-in folder and variables, with fixed arguments. The session helper is given it in the launch and runs
 *  it itself, with no argument from any later message and no output kept. */
export interface RemoteLimitsReading {
  program: string
  args: string[]
  env: Record<string, string>
  /** The oldest version of the CLI on the machine that answers it; the session's own status says which one is there. */
  minimumVersion: string
  /** The CLI's version as its status payload says it (the kept fields of one status); null: it says none. A field of the status
   *  the machine posts, not of the strip's: main reads it for this run alone. */
  versionOf(status: Readonly<Record<string, unknown>>): string | null
  /** True while this computer's own reads of the service the run asks are paused by a rate limit: nothing is run then. Absent: never. */
  paused?(): Promise<boolean>
}

/** A command of the CLI ready to run here for one account (ProviderSetupToken.prepare), or why it cannot be, in a sentence.
 *  `release` lets the account's hold go once the run has ended. */
export type ProviderSetupCommand =
  | { file: string; args: string[]; env: Record<string, string>; cwd: string; release(): void }
  | { refused: string }

/** A long-lived sign-in the CLI makes by a command of its own, for the user's other machines (2.1.3-beta.44): the program's own
 *  words, and how its output reads. Core keeps the token (setup-token.ts) and never uses it for a request of its own. */
export interface ProviderSetupToken {
  /** The arguments that make one. */
  readonly args: readonly string[]
  /** `args` in the account's own folder here, with the environment of a managed launch of that account, for a terminal that is
   *  not shown. */
  prepare(profileId: string): Promise<ProviderSetupCommand>
  /** The variable a start on a machine hands it to the CLI in. */
  readonly envVar: string
  /** The variables the CLI takes before it: such a start carries none of them, nor its shell's. */
  clears(): readonly string[]
  /** How long one lasts, in days. */
  readonly days: number
  /** The part every token begins with: all of one the window is ever given to show. */
  readonly start: string
  /** The token on the screen of that command: whole on a line of its own, 'broken' where it is not, null where there is none. */
  read(screen: readonly string[]): { token: string } | 'broken' | null
  /** The address the command said it signed in, or null where it said none. */
  account(screen: readonly string[]): string | null
}

/** A provider's launch of a session on another machine through the session
 *  helper there, in two steps. Core (src/main/remote-helper) asks it by the
 *  tab's provider id through the registry and keeps ssh, the upload, routing,
 *  frames, the login shell's `-il` wrapper, the host account's variables,
 *  LANG, TERM and the terminal's light or dark scheme; it names no flag or
 *  variable of a CLI. Both steps are pure: they read and write nothing.
 *  Core asks for the launch twice: once before anything is read on the host
 *  (`reads` all null), to check the start, then with the reads; the
 *  program, its arguments and its variables do not change with what was
 *  read (a launch whose program, arguments or variables differ is refused),
 *  only the files and keep-lists may. */
export interface ProviderRemoteLaunch {
  /** The folder in the home on the machine from whose `skills/` this CLI lists the app's skills (RemoteLaunch.homeSkills),
   *  so a Remove and a Check can take them out of it. Absent: the CLI takes them another way. */
  readonly skillsHome?: string
  /** The host files the launch needs read first, in order; none: nothing is read. */
  hostReads(options: RemoteLaunchOptions, machine: RemoteLaunchMachine): readonly RemoteHostRead[]
  /** 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4): the CLI's
   *  own updater on the machine, run there through the session helper's
   *  one-shot run mode before a restart with an update waiting: argv[0] is
   *  an absolute path on the host, no shell reads it. `version`: the release
   *  to install, a plain release number, when the updater takes one.
   *  `real`: the program's real path there (updateReadsRealPath). Refused,
   *  with its state, where there is no updater it can run. Absent: no
   *  install step runs there. */
  updateArgv?(machine: RemoteLaunchMachine, version: string | null, real?: string): readonly string[] | { refused: string }
  /** The program whose real path (a link's target) the update tells the
   *  install by, read on a POSIX machine first; null or absent: none is
   *  read. */
  updateRealPathOf?(machine: RemoteLaunchMachine): string | null
  /** The kinds of machine whose updateArgv always refuses, whatever their
   *  record says: no update is advertised for a tab there (the renderer is
   *  told through program-update:reading). Absent: none. */
  readonly updateNotOn?: readonly ('posix' | 'windows')[]
  /** 2.1.3-beta.42 (#847): what a tab is told of its run when its holder starts. A launch: the version of the CLI the
   *  machine's last Check read. A kept session joined: nothing of its mode is known until it says. Absent: nothing is told. */
  runFacts?(machine: RemoteLaunchMachine, start: 'launch' | 'attach'): RemoteRunFacts
  /** The launch. `reads`: what hostReads named, in its order, as read. */
  launch(options: RemoteLaunchOptions, machine: RemoteLaunchMachine, helper: RemoteHelperCommands, reads: readonly RemoteHostFile[]): RemoteLaunch
  /** 2.1.3-beta.25 phase 2 (plan question Q1, decided):
   *  true when the provider's tabs on another machine have only ever run
   *  through the session helper (Codex): where the helper cannot take such a
   *  tab, nothing starts and the tab says the step that mends it
   *  (remote-helper/route.ts). Absent or false: a provider that also had the
   *  usual SSH path (Claude Code), deleted in 2.1.3-beta.40; its tab the helper
   *  cannot take starts nothing and says why, by its reason's own state. */
  helperOnly?: boolean
  /** 2.1.3-beta.25 phase 2: the conversation one hook event of the tab
   *  names, already cut to the launch's `hookKeep`, as an id the provider's
   *  own resume takes, or null. Untrusted input from the host: only an id of
   *  the provider's own shape. Core keeps the newest for the tab and hands it
   *  to its next launch (RemoteLaunchOptions.conversation): a Restart, or a
   *  kept session gone on the host. Absent: none is kept.
   *  Null for an event that does not show the conversation can
   *  be resumed yet (Claude Code: its SessionStart at a start or a /clear,
   *  before any transcript), so a tab keeps the one it can carry on. */
  conversationOf?(payload: Readonly<Record<string, unknown>>): string | null
  /** 2.1.3-beta.42 (PARI42 PR 4, D4): the conversation one status of the tab names, as an id the provider's own resume takes, or null:
   *  a second source for a tab whose hook events were never heard. Only when the status shows the conversation has a transcript to
   *  find (Claude Code: tokens above 0), and only an id of the provider's own shape; the status was read by the provider's own
   *  `statusLine` first. Untrusted input from the host. Core keeps it as it keeps a hook event's, but never an id that an event
   *  named as one with no turn since (`emptyConversationOf`). Absent: the provider's statuses name none. */
  conversationOfStatus?(line: Readonly<RemoteStatusLine>): string | null
  /** 2.1.3-beta.42 (PARI42 PR 4, D4): the arguments the package's launch puts on the CLI's line to start in a conversation, from the
   *  options core hands it: the CLI's own list when `pickConversation`, the id (`conversation`, of the package's own shape only)
   *  when the start is a reconnect, nothing otherwise. Never the newest conversation in the folder. Core asks it, with the options
   *  the launch gets, to know whether a start meant to carry on carries anything (remote-helper/conversation-word.ts), so the one
   *  rule is the package's own and is never repeated in core. Absent: the package's launch resumes nothing. */
  resumeArgs?(o: Pick<RemoteLaunchOptions, 'conversation' | 'reconnect' | 'pickConversation'>): readonly string[]
  /** 2.1.3-beta.42 (PARI42 PR 4, D4): the conversation one hook event of the tab says has just begun and has no turn yet (Claude
   *  Code: a SessionStart at a start or a /clear), as an id of the provider's own shape, or null. Core remembers it for the tab until a
   *  turn names a conversation: a tab whose conversation is empty has nothing to lose at its Restart (no word is said), and a status
   *  that names it with a stale figure is not taken for a conversation with a transcript. Untrusted input from the host. Absent: none. */
  emptyConversationOf?(payload: Readonly<Record<string, unknown>>): string | null
  /** 2.1.3-beta.42 (PARI42 PR 5, D8): true when one hook event of the tab, as its launch's keep-list cut it, says that a sign-in
   *  finished inside the session (Claude Code's authentication-complete notification, which its /login ends with). Core then reads
   *  the tab's machine once, and the tab takes the account that read finds for it (remote-helper/sign-in-notice.ts). Untrusted input
   *  from the host: it can only ask for that one bounded read. Absent: the provider names no such event, and its tabs are not watched. */
  signInDone?(event: Readonly<{ kind: string; payload: Readonly<Record<string, unknown>> }>): boolean
  /** The provider's resume by id finds a
   *  conversation only from the folder it ran in (Claude Code keeps its
   *  conversations by project folder), so core hands its next launch the
   *  kept id only when the launch starts in the folder that conversation ran
   *  in; otherwise none, and the launch begins a new conversation in that
   *  folder (2.1.3-beta.42: never the newest one there). Absent or false: the
   *  id goes whatever the folder (Codex finds a conversation by its id alone). */
  resumesInItsFolder?: boolean
  /** 2.1.3-beta.33: the CLI's own folder in the
   *  machine's home folder whose `projects/<project folder>/<conversation>/
   *  subagents/` holds a conversation's background work (Claude Code:
   *  `.claude`). A start on another account than the tab's start before,
   *  resuming a conversation by id, has that folder copied there under the
   *  id the CLI goes on under, once a hook event names it with its
   *  transcript (remote-helper/journals.ts). Absent: nothing is carried. */
  companionHome?: string
  /** 2.1.3-beta.44: the JSON file in a sign-in's folder there that keeps the MCP servers of the account, at the top level
   *  (`mcpServers`) and of each folder (`projects`), with the folder's approvals of its own server file (Claude Code:
   *  `.claude.json`, in the home folder for the machine's own sign-in). A start on another sign-in than the tab's start
   *  before adds what the new one does not have before its program starts (remote-helper/carried-servers.ts). Absent: the
   *  accounts there share them, or nothing is carried. */
  mcpServersFile?: string
  /** 2.1.3-beta.25 plan phase 3: one hook event's
   *  payload, already cut to the launch's `hookKeep`, as the provider keeps
   *  it: each field only in its own shape, a field too long, of another type
   *  or holding a path dropped. Untrusted input from the host. Absent: the
   *  cut payload as it is. */
  hookFields?(payload: Readonly<Record<string, unknown>>): Record<string, unknown>
  /** 2.1.3-beta.19 section 3: the host file field that
   *  names the account the tab's CLI is signed in as, which the tab's status
   *  line and header show (an email address, or nothing). Core reads it with
   *  the host reads at every start of the tab, launch or attach
   *  (remote-helper/host-reads.ts readHostForStart). Absent or null: no
   *  account is read for the tab. */
  accountField?(options: RemoteLaunchOptions, machine: RemoteLaunchMachine): RemoteHostField | null
  /** 2.1.3-beta.42 (PARI42 PR 8, scope 5.2): the file, under the home folder there, in which the CLI keeps a saved copy of its
   *  limits and the account it belongs to, in the shape the helper's limits read takes (`limits.read`, and the field name
   *  `usageLimits` of an older holder): the same file as the account field's. Absent: the CLI keeps none, and nothing asks. */
  limitsCopyFile?(options: RemoteLaunchOptions, machine: RemoteLaunchMachine): string | null
  /** 2.1.3-beta.43 (PARI42 PR 9, scope 5.8): how the CLI renews that copy by itself, for a session's launch. Null for a start that
   *  has none (a sign-in). Absent: the CLI has no such run, and its saved copy is only read. */
  limitsReading?(options: RemoteLaunchOptions, machine: RemoteLaunchMachine, helper: RemoteHelperCommands): RemoteLimitsReading | null
  /** 2.1.3-beta.42 (PARI42 PR 8, D15): the field of the CLI's sign-in file on the machine whose value is one of two words,
   *  `apiKey` or `account`, read at each start by an installed helper that knows the name. Absent or null: not read. */
  signInMethodField?(options: RemoteLaunchOptions, machine: RemoteLaunchMachine): RemoteHostField | null
  /** 2.1.3-beta.19 section 3: the source of the tab's
   *  weekly bars and extra usage for the account its account field named:
   *  this computer's own reading of that account, when it holds it. Handed
   *  with each start's account read; the same source each time, so one
   *  reading serves every tab on an account. Absent: the tab shows no bars
   *  of its own and says they are not available. 2.1.3-beta.25 plan phase 5:
   *  given the start's launch options, so a provider whose accounts here
   *  carry no email names the tab's account by the folder its CLI runs in
   *  (RemoteAccountUsage.account); undefined for a start it reads none for
   *  (Codex on the machine's own sign-in). */
  accountUsage?(options?: RemoteLaunchOptions): RemoteAccountUsage | undefined
  /** 2.1.3-beta.20 section 3 (Sign in on this machine): the provider's
   *  accounts as they sign in on a host, each in a folder of its own there
   *  (RemoteAccounts). Absent: its accounts are not signed in on hosts, and
   *  its tabs run on the host's own sign-in. */
  accounts?(): RemoteAccounts
  /** 2.1.3-beta.44: the CLI's long-lived sign-in for other machines, where it has one. Absent: its accounts have none. */
  setupToken?: ProviderSetupToken
  /** 2.1.3-beta.21: true when a tab of this provider
   *  may ask for a review on its machine, in its folder there, by its
   *  reviewing provider (the tool host's rule, offeredReviewTool: a Claude
   *  Code tab's reviewer is Codex; 2.1.3-beta.25 plan phase 4, a Codex
   *  tab's is Claude Code). Core registers the tab for it at each start
   *  (remote-helper/review-sessions.ts). Absent: never. */
  reviewsOnMachine?: boolean
  /** 2.1.3-beta.42 (PARI42 PR 6, D47): true when the provider's CLI lists its tools again on being told they may have changed
   *  (`notifications/tools/list_changed`; a local take-over's list is `listsAgain`, session-helper/app-wiring.ts). A tab's start that
   *  attached to a session kept for it serves the first connection's tool streams with `toolsChanged` for such a CLI, which listed the
   *  app's tools from the run before. Asked of the package, never of a name. Absent: never told. */
  listsToolsAgain?: boolean
  /** 2.1.3-beta.42 (PARI42 PR 6, D35): how long after a start of a tab on a machine, with no status line that shows anything, the tab is
   *  told that no limits are coming (`usageUnavailable: 'no-reading'`), as a local tab is when its rollout is not claimed by then
   *  (the same number, one rule). One one-shot wait per start (remote-helper/signals.ts RemoteSignals), never for a tab that waits for
   *  the user to pick a conversation or whose launch keeps no status line. Asked of the package, never of a name. Absent: never told. */
  noReadingAfterMs?: number
  /** The tab's status line from one status the CLI posted, already cut to
   *  the launch's `statusKeep` (2.1.3-beta.18 section 3.2). Untrusted input;
   *  a remote path in it is display text only, never a transcript path.
   *  Null: nothing to show. Absent: a provider whose tabs get no status line
   *  this way. */
  statusLine?(payload: Readonly<Record<string, unknown>>): RemoteStatusLine | null
}

/** 2.1.3-beta.19 section 2: the launch pty:spawn prepared
 *  for a session's account (src/main/pty-manager.ts CodexLaunch, by shape):
 *  the lease on the account, the executable setup proved, the realm's
 *  environment and where the realm writes its transcripts; main only. */
export interface LocalAccountLaunch {
  readonly lease: AccountLease
  readonly executable: string
  readonly env: Record<string, string>
  readonly sessionsDir: string
  readonly freshConversation?: boolean
  readonly home?: string
  readonly ownership?: RealmOwnership
}

/** The saved options a local launch reads, as pty:spawn hands them over.
 *  `codexLaunch` is the account's launch, under the name pty:spawn gives it. */
export interface LocalLaunchOptions {
  /** The tab's configured folder as the app holds it (the launch's `resolvedCwd` is this, resolved). */
  readonly cwd?: string
  readonly resume?: { uuid: string; cwd: string }
  readonly useResumePicker?: boolean
  readonly isAsk?: boolean
  readonly askPrompt?: string
  /** LOGS40: a new tab that starts from a conversation's text; askPrompt is kept for it as for Ask. */
  readonly startFrom?: boolean
  readonly codexOptions?: CodexOptions
  /** The harness's own entry of the slot, as its package's check at pty:spawn answered it. */
  readonly harnessOptions?: HarnessOptions
  readonly codexLaunch?: LocalAccountLaunch
}

/** What a local launch is given of its session: the window, the tab's id,
 *  the provider the launch looked up in the registry (its id and its session
 *  provider, the one the launch builds through), the saved options, the
 *  configured folder resolved, and the terminal's size. */
export interface LocalLaunchRequest {
  /** What the package's prepare answered, handed to its start by the manager; absent from a request to prepare, and
   *  from the start of a group that has none (Codex's). The options it reads there (LocalLaunchShellOptions) are this
   *  request's own `options`, passed once. */
  readonly prepared?: LocalLaunchPrepared
  readonly win: BrowserWindow
  readonly sessionId: string
  readonly id: ProviderId
  readonly provider: SessionProvider
  readonly options: LocalLaunchOptions | undefined
  readonly resolvedCwd: string
  readonly cols: number
  readonly rows: number
}

/** A launch's hooks between their minting and their keeping (sessions/launch-bindings.ts CodexHooks, by shape). */
export interface LocalLaunchHooks { hookFile: { hookFile: string; dispose(): void } | null; tokenMinted: boolean }

/** S2.7: the bounds of the second provider's two tab facts (the tab's slot,
 *  sessions/session-directory.ts): the conversation each tab is on, and the
 *  rollout its watcher holds for its Session Context. pty-manager.ts exports
 *  them under their names; the package bounds its tab facts by them. */
export const KEPT_CODEX_CONVERSATIONS_MAX = 512
export const CODEX_CONTEXT_ROLLOUTS_MAX = 512

/** S2.7, second part: the bound of the transcript and the projects folder
 *  Claude Code's run part keeps (providers/claude/session-part.ts), each
 *  field the oldest run's first past it. pty-manager.ts exports it under its
 *  name. */
export const CLAUDE_TRANSCRIPTS_MAX = 512

/** S2.7: a run's provider part as the doors hand it (sessions/session-directory.ts RunPart). */
export interface LifecycleRunPart { readonly id: ProviderId; readonly part: unknown }

/** 2.1.3-beta.19 section 2: the PTY manager's
 *  per-session records and the launch bindings' doors a provider's lifecycle
 *  object uses (sessions/launch-bindings.ts LaunchBindingPorts and its
 *  helpers, by shape). Several are Codex's records, kept in core until they
 *  move with the local cutover. Handed to the object, never imported by it,
 *  so no package reaches pty-manager.ts or the launch bindings. */
export interface LifecycleCore {
  noteGatewayToken(sessionId: string, codex: boolean): void
  dropGatewayToken(sessionId: string): void
  markCodexConversationUncertain(uuid: string): void
  /** P3.6's doubt about a conversation goes (the core's record). Unguarded:
   *  whether a session's own hook may clear it (no live launch resumed it by
   *  id) is the provider's own question, asked first (S2.7). */
  dropConversationDoubt(uuid: string): void
  /** Whether P3.6 doubts the conversation (the core's record). */
  conversationUncertain(uuid: string): boolean
  endSessionNotIndexed(sessionId: string, now: number, opts?: { coversStay?: boolean }): void
  /** S2.7 (sessions/session-directory.ts): the provider part a read or a
   *  release by the tab's id reaches: the run whose end is being walked, else
   *  the current run, else the spawn under way. Null when none carries one. */
  partOf(sessionId: string): LifecycleRunPart | null
  /** S2.7: the spawn under way's part of `provider`, made by `make` when it
   *  has none; undefined when the spawn's part is another provider's. */
  spawnPartOf(sessionId: string, provider: ProviderId, make: () => unknown): unknown
  /** S2.7: every current run's part of `provider`, then every spawn under way's, with its tab's id. */
  partsOf(provider: ProviderId): Array<[string, unknown]>
  /** S2.7: the parts the tab's runs still carry (its current run's, then each ending one's), for the ledger's reader. */
  tabPartsOf(sessionId: string, provider: ProviderId): unknown[]
  /** S2.7: the tab's bounded facts (its slot, one per provider id), each fact in its own order and bound. */
  tabFact(sessionId: string, provider: ProviderId, fact: string): unknown
  setTabFact(sessionId: string, provider: ProviderId, fact: string, value: unknown, max: number): void
  dropTabFact(sessionId: string, provider: ProviderId, fact: string): void
  /** S2.7, second part: read and let go of by the spawn under way, which still holds the tab's record. */
  takeTabFact(sessionId: string, provider: ProviderId, fact: string): unknown
  /** S2.7, second part: the tab runs left out of the logs since `since`, as `provider` (a fact of its record), or null. */
  notIndexedOf(sessionId: string): { readonly since: number; readonly provider: ProviderId } | null
  /** S2.7, second part: the tab's launch is not yet known as not indexed (the mark goes). */
  dropNotIndexed(sessionId: string): void
  tabFacts(provider: ProviderId, fact: string): Array<[string, unknown]>
  /** S2.7: whether `proc` is the tab's current run: false before its adoption, once it is ending, and for another tab's. */
  isCurrentProcess(sessionId: string, proc: IPty): boolean
  /** S2.7: the agent the tab's current run runs, or null (none, or a terminal). */
  currentAgent(sessionId: string): ProviderId | null
  /** S2.7.4: which account the tab runs on (sessions/session-directory.ts accountOf): its provider and the account's
   *  id there (null: the provider's default account), or null when none is known. */
  accountOf(sessionId: string): { readonly provider: ProviderId; readonly id: string | null } | null
  codexRunWriters(codexRun: IPty): { write: (data: string) => void; writeColourAnswer: (bytes: string) => void }
  bindCodexLease(sessionId: string, lease: AccountLease): void
  bindCodexPane(binding: { sessionId: string; codexRun: IPty; runScreen: SessionRunScreen | undefined; cols: number; rows: number; write: (data: string) => void; writeColourAnswer: (bytes: string) => void; version?: string | null }): { filter(data: string): string }
  /** B1e: a gateway token the kill before a take-over
   *  kept for a session served while its tab was not shown is settled:
   *  `replaced` when the take-over wrote its own over it. */
  settleServedToken(sessionId: string, replaced?: boolean): void
}

/** The PTY manager's records and doors a local launch uses besides its
 *  provider's lifecycle core: the hooks' minting and keeping, its records of
 *  resumed conversations and leases, Ask Conductor's question, and its spawn
 *  of an agent's terminal. Handed to the launch, never imported by it. */
export interface LocalLaunchCore extends LifecycleCore {
  mintCodexHooks(sessionId: string, provider: SessionProvider): LocalLaunchHooks
  keepCodexHooks(sessionId: string, hooks: LocalLaunchHooks, hooked: boolean): LocalLaunchHooks
  readonly takenCodexLeases: Pick<WeakSet<AccountLease>, 'add'>
  releaseCodexLeaseOnExit(proc: IPty, lease: AccountLease): void
  closeRunScreens(sessionId: string): void
  typeAskQuestion(win: BrowserWindow, sessionId: string, question: string): Promise<unknown>
  /** A launch's command for its CLI's first ready prompt (session-input/first-command.ts), the tab told when it was
   *  not sent. `current`: whether the tab's terminal is still the one this launch started. */
  typeFirstCommand(win: BrowserWindow, sessionId: string, command: string, current: () => boolean): void
  askLaunchFolderHolds(folder: string | undefined, launchFolder: string): boolean
  spawnAgentPty(ctx: { sessionId: string; kind: ProviderId }, file: string, args: string[] | string, opts: IPtyForkOptions & { useConpty?: boolean }): IPty
  noteAgentRunFolder(proc: IPty, sessionId: string, folder: string): void
  watchBundledConptyEarlyExit(sessionId: string, proc: IPty): void
  /** The per-run files (settings, tool config) and the gateway token a start took, given back: for a start that
   *  failed after taking them, and for the session's end. */
  releaseRunFiles(sessionId: string): void
  releaseRunToken(sessionId: string): void
  removeFailedLaunchFiles(sessionId: string): void
  /** The conversation a Restart or an account switch captured for the tab, taken once and never for a later
   *  start (sessions/launch-bindings.ts). */
  resumeTargetTaken(sessionId: string): { uuid: string; cwd: string } | undefined
  /** The same target, read and kept. */
  resumeTargetOf(sessionId: string): { uuid: string; cwd: string } | undefined
  /** The folder the app keeps its own files in. */
  resourcesDirectory(): string
  /** Whether `profileId` names an account that is set up here: an account's id, checked before it is joined to a path
   *  (pty:spawn checks a named id's type and not its characters), whose folder is there. */
  accountSetUpHere(profileId: string): boolean
  /** The primary account, when its folder is there. */
  primaryAccountSetUpHere(): string | undefined
}

/** One side process a launch owns beside the tab's terminal (a private server
 *  the program is a client of, not the shared one a user may run): started with
 *  the tab's run and ended with it, by the tab's restart, its close and its
 *  end. The tab's checklist items (tab, restartClose) are the harness's to do
 *  with it; the app only ends what the launch started. A harness whose program
 *  needs none has none.
 *
 *  NOT WIRED YET. This is the definition: the app's release table has no row
 *  that calls `stop`, and only a local launch can declare one (a held launch
 *  and a machine's launch have no member for it). A harness that sets it today
 *  would leak what it started. Both come with the first harness that owns a
 *  side process. */
export interface LaunchSideProcess {
  /** Ends the process and what it holds (its credential, its port). Idempotent
   *  and never throws; ends only what this launch started. */
  stop(): void
}

/** What a local launch started: the session's terminal, and when (taken
 *  right before the spawn: the moment the session became not indexed, when
 *  it launched so). `sideProcess`: the one side process the launch owns, if
 *  any (LaunchSideProcess; not wired yet: nothing stops it). */
export interface LocalLaunchStarted {
  readonly ptyProcess: IPty
  readonly launchedAt: number
  readonly sideProcess?: LaunchSideProcess
  /** A start in the shell the PTY manager prepared (Claude Code's) always answers the first two: the folder it
   *  launched in, and the conversation it resumes (or null). A start that does not move the folder answers
   *  neither, and the manager reads the folder it gave. */
  readonly launchCwd?: string
  readonly conversation?: string | null
  /** Whether anything this start gave the run can report a move to another conversation (read from what was written
   *  for the run, not from a setting). Read only for a provider the transcript binder records; absent: nothing. */
  readonly reportsMoves?: boolean
  /** The launch line the manager types into that shell after its short wait, while the run is still the registered
   *  one (absent: the program was started directly, and nothing is typed). */
  readonly typedLine?: string
}

/** The options of a start in the shell the PTY manager serves, as its package's prepare and start read them (Claude
 *  Code's). A start that has no prepare (Codex's) does not read them. */
export interface LocalLaunchShellOptions extends LocalLaunchOptions {
  readonly legacyVersion?: { enabled: boolean; version: string }
  readonly provider?: ProviderId
  readonly agentsConfig?: ReadonlyArray<{ name: string; description: string; prompt: string; model?: string; tools?: string[] }>
  readonly effortLevel?: string
  readonly model?: string
  readonly permissionMode?: string
  readonly extraArgs?: string
  readonly disableAutoMemory?: boolean
  /** The account the tab names. */
  readonly profileId?: string
  /** Set by a hold's answer: the start is not held for the same thing again. */
  readonly refreshAwaited?: boolean
  readonly projectGate?: ProjectGateResult
  readonly projectGateDirs?: string[]
  readonly shellOnly?: boolean
}

/** What the start options of a held launch are asked again with, over its own. */
export interface LocalLaunchHeldOptions {
  readonly refreshAwaited: true
  readonly projectGate?: ProjectGateResult
  readonly projectGateDirs?: string[]
}

/** A start on this computer that is not ready: the PTY manager holds it and asks again. */
export interface LocalLaunchHold {
  readonly kind: 'hold'
  /** The account the wait holds: no renewal of its sign-in begins meanwhile. */
  readonly account: string
  /** Said in the log when the hold begins. */
  readonly why: string
  readonly until: Promise<LocalLaunchHeldOptions>
}

/** A package's answer before its start (SessionProvider.localLaunch.prepare): ready, with the account, the worktree
 *  its session says and what the start is handed, or a hold. A start it refuses, it throws, in the words the tab is
 *  told. */
export type LocalLaunchPreparation =
  | LocalLaunchHold
  | {
    readonly kind: 'ready'
    readonly account: string | undefined
    readonly designatedWorktree: string | null
    readonly prepared: Omit<LocalLaunchPrepared, 'started'>
  }

export interface LocalLaunchPrepared {
  readonly spawnCmd: string
  readonly spawnArgs: string[]
  readonly finalSpawnEnv: Record<string, string>
  readonly resolvedProfileId: string | undefined
  readonly designatedWorktree: string | null
  readonly askCeiling: string | undefined
  /** Notes a folder the launch could not check (the managed launch's preflight record). */
  recordUnverifiedDirectory(directory: string): void
  /** Called once the process is started, so a failure after it ends it. */
  started(proc: IPty): void
  /** The package's own steps its start asks for: which program it runs (and the version it is pinned to),
   *  where the resume list's script is, the check that a folder it launches in is one the project settings
   *  check covered, and the environment of an Ask Conductor launch inside its git ceiling. */
  resolveProgram(legacyVersion?: { enabled: boolean; version: string }): { cmd: string; args: string[] }
  getResumePickerPath(forResumeList: boolean): string | null
  assertGatedDirectory(options: unknown, actual: string, what: string, record: (directory: string) => void): void
  askGitEnvironment(env: NodeJS.ProcessEnv, ceiling: string, platform: NodeJS.Platform): NodeJS.ProcessEnv
}

/** 2.1.3-beta.19 section 2: how a provider starts a local session. The PTY
 *  manager asks the session's provider for it through the registry and names
 *  no provider (src/main/pty-manager.ts localLaunchOf): it runs any provider
 *  that has this group, and refuses one with none. A group with `prepare`
 *  starts in the shell the manager serves. Without it the provider's CLI is
 *  the terminal's own program and `start` starts the CLI itself (it hands the
 *  PTY manager no program to start), so it owes what the PTY manager's own
 *  branches do for a session: the terminal started through
 *  `core.spawnAgentPty`; its data sent to the window on `pty:data:<session id>`
 *  only while this terminal is the session's (`core.isCurrentProcess`), counted
 *  by the PTY integrity monitor and fed to the Watchdog first; what its run
 *  needs bound (its lifecycle object's `bind`); and, for a launch it refuses
 *  or that fails, a throw having started nothing, or having ended what it
 *  started and let go of what it took. */
export interface ProviderLocalLaunch {
  /** With a start in the shell the PTY manager serves: asked first, once for each pass of a start, before anything is
   *  started. The manager then routes that terminal's output, types the line the start answers and takes back what
   *  was started when a later step fails. Absent: the start does all of this itself. */
  prepare?(request: LocalLaunchRequest, core: LocalLaunchCore): LocalLaunchPreparation
  start(request: LocalLaunchRequest, core: LocalLaunchCore): LocalLaunchStarted
  /** True when the launch keeps the opening text of a Start from this (the Logs page: a new tab on a conversation whose
   *  file is gone; spawn option startFrom) and delivers it as the Ask question is. A launch that does not say so drops
   *  the text, so the Logs page offers no Start from this on this harness's conversations. */
  readonly carriesStartFrom?: true
  /** #852: whether the conversation in this file may have had full access last (the Logs page's Resume, whose new tab
   *  knows nothing else of it). A harness that does not say so reads none. */
  readonly conversationMayHaveFullAccess?: (file: string) => Promise<boolean>
}

/** #847: when a session's run began, and whether its resume kept full access the conversation had: what a take-over reads
 *  its record from. */
export interface KeptRunStart {
  readonly since: number
  readonly full?: true
  /** The Codex version the run was started with. */
  readonly version?: string
}

/** A kept session as the session helper's record gives it to a take-over
 *  (sessions/kept-launches.ts KeptSessionFacts, by shape). */
export interface LifecycleKeptSession {
  readonly conversation: string | null
  readonly account: string | null
  readonly hookFolder: string | null
  readonly pick?: ResumePick
  readonly run?: KeptRunStart
  readonly folder: string | null
  readonly at: number
  readonly hooks?: 'holder'
}

/** A kept session served while its tab is not shown (sessions/kept-launches.ts KeptUnseen, by shape). */
export interface LifecycleKeptUnseen {
  readonly sessionId: string
  readonly provider: ProviderId
  readonly hookFolder: string | null
  readonly pick?: ResumePick
  readonly folder: string | null
  readonly hooks?: 'holder'
}

/** The restored tab's launch a take-over replaces (sessions/launch-bindings.ts
 *  KeptTakeOverBinding, by shape): the provider the launch looked up, the
 *  configured folder resolved, the terminal's size, and what pty:spawn
 *  prepared (an account launch's lease and sessions folder, the account a
 *  launch names, an Ask Conductor launch). */
export interface LifecycleTakeOver {
  readonly win: BrowserWindow
  readonly sessionId: string
  readonly launch: { readonly id: ProviderId; readonly provider: SessionProvider }
  readonly resolvedCwd: string
  readonly cols: number
  readonly rows: number
  readonly codexLaunch?: { lease: AccountLease; sessionsDir: string }
  readonly profileId?: string
  readonly isAsk?: boolean
}

/** A provider's part of what the release of a kept session records of it
 *  (sessions/kept-launches.ts KeptLaunchFacts): what it knows, each field
 *  absent or null when it does not. */
export interface LifecycleFacts {
  readonly conversation?: string | null
  readonly account?: string | null
  readonly hookFolder?: string | null
  readonly pick?: ResumePick
  readonly run?: KeptRunStart
}

/** 2.1.3-beta.19 section 2: what the app makes around a
 *  provider's local session and drops when it ends, the provider's own part
 *  (S2 of the seam audit). The launch bindings (sessions/launch-bindings.ts)
 *  ask the session's provider for it through the registry, never by its
 *  name: the take-over of a kept session, its serving while its tab is not
 *  shown, the first part of its teardown and its description for keeping.
 *  `bind` is what a launch binds once its process has started; its input is
 *  the provider's own launch's, and only that launch calls it (its local
 *  launch group, its take-over, or Claude Code's shell launch, kept in core
 *  until the local cutover). */
export interface ProviderLifecycle<Bind = unknown> {
  bind(binding: Bind, core: LifecycleCore): void
  /** The account a take-over asks the session helper for: null, no take-over
   *  (the launch was not prepared for one); no `account`, any; else that one
   *  (null: the provider's default account). */
  keptAccount(take: LifecycleTakeOver): { readonly account?: string | null } | null
  /** The bindings of a kept CLI that runs, in place of a launch's, before its
   *  holder is attached. Answers the account profile the session runs on, for
   *  the launch it replaces (undefined: none, or the default account). */
  takeOver(take: LifecycleTakeOver, proc: IPty, kept: LifecycleKeptSession, launchCwd: string, core: LifecycleCore): string | undefined
  /** Its tool calls served while its tab is not shown: the registrations from
   *  the tab's configured folder, and what reaches this run of its hooks. */
  serveUnseen(kept: LifecycleKeptUnseen, provider: SessionProvider, resolvedCwd: string, core: LifecycleCore): void
  /** The teardown's first part (every kill and exit): what the provider's own
   *  launch holds for the session goes. A no-op when it holds nothing. */
  unbind(sessionId: string, core: LifecycleCore): void
  /** What it knows of the session, for its release by an app update. */
  describe(sessionId: string, core: LifecycleCore): LifecycleFacts
  /** A take-over's answer to LocalLaunchStarted.reportsMoves, asked right after takeOver: the kept run's. Absent:
   *  nothing. */
  keptRunReportsMoves?(sessionId: string): boolean
  // S2.7: what pty-manager.ts and the launch bindings ask of the provider's own
  // run part, tab facts and records, each by a neutral name; a provider that
  // keeps none of them has none of these. pty-manager.ts's exports whose body
  // was the second provider's are one-line pass-throughs to them.
  /** The account lease a run's part holds, if any. */
  partLease?(part: unknown): AccountLease | undefined
  /** The kill takes the run's lease out of its part: its process's end holds it from then on. */
  takePartLease?(part: unknown): AccountLease | undefined
  /** A lease is the spawn under way's from here (its part made when it has none). */
  holdLease?(sessionId: string, lease: AccountLease, core: LifecycleCore): void
  /** A hook file the launch carries is kept with the spawn's part, and the launch is hooked. */
  holdHooks?(sessionId: string, hookFile: { hookFile: string; dispose(): void }, core: LifecycleCore): void
  /** What the reached part holds of its launch's hooks goes, its hook file disposed. */
  forgetHooks?(sessionId: string, core: LifecycleCore): void
  /** The session's gateway token was minted, by the launch of provider `minter` (S2.7.3, the harness contract: the
   *  minting provider's id, which replaced the core's one hook-file flag). Every registered lifecycle is told; one
   *  keeps its mark when `minter` is its own id, and drops it otherwise, since another provider's launch replaced the
   *  token. */
  gatewayTokenMinted?(sessionId: string, minter: ProviderId): void
  /** The session's gateway token went. */
  gatewayTokenDropped?(sessionId: string): void
  holdsGatewayToken?(sessionId: string): boolean
  /** A hook named the transcript the session is on: true when the session is this provider's (whatever was taken). */
  hookTranscript?(sessionId: string, transcriptPath: string, core: LifecycleCore): boolean
  /** A hook's event, after its transcript path. */
  hookEvent?(e: { sessionId?: unknown; event?: unknown; payload?: unknown }, core: LifecycleCore): void
  /** The carry of a switched conversation's workflow journals (HDEF39 PR 2): a Switch Account that carried the
   *  conversation goes on under a new id, and the old companion folder's journals are copied under it once the
   *  new id is reported. The app tells every registered lifecycle that holds one: a launch of the tab (null: one
   *  that runs no such session here), a transcript path its hooks or status line reported, and a close that is not a
   *  Restart. A door never throws. The prompts a session that stayed on the conversation sends come through
   *  `hookEvent`. */
  switchCarry?: {
    launched(sessionId: string, launch: { account: string; resumes: string | null | undefined } | null): void
    reported(sessionId: string, transcriptPath: string): void
    forget(sessionId: string): void
  }
  /** The teardown's second part, the provider's half: its run's records go now; the answer, when it has a telemetry,
   *  stops it at that telemetry's place in the teardown. */
  unbindTelemetry?(sessionId: string, keptForUpdate: boolean, core: LifecycleCore): (() => void) | null
  /** The Ask mark, read by the session input, gone at the teardown's third part. */
  isAsk?(sessionId: string, core: LifecycleCore): boolean
  dropAsk?(sessionId: string, core: LifecycleCore): void
  /** Its tab facts and run records, read for session:save, a carry, the Session Context and the picker. */
  keptConversation?(sessionId: string, core: LifecycleCore): { uuid: string; cwd: string } | undefined
  keptConversationSource?(sessionId: string, core: LifecycleCore): { uuid: string; cwd: string; accountId: string; uncertain: boolean; unconfirmed: boolean } | undefined
  contextRollout?(sessionId: string, core: LifecycleCore): { path: string; sessionsDir: string } | null
  conversationsOpenElsewhere?(sessionId: string, accountId: string | undefined, core: LifecycleCore): string[]
  conversationHeldElsewhere?(sessionId: string, uuid: string, core: LifecycleCore): boolean
  /** What a not-indexed session of this provider marks from the moment it is not indexed: its folders' spellings and its held rollout. */
  notIndexedKeys?(sessionId: string, core: LifecycleCore): { folders: readonly string[]; rollout: string | undefined }
  // S2.7, second part: what the launch bindings and pty-manager.ts's hook route hand the run part of a provider that
  // keeps its transcript by the folder its run was launched in.
  /** The file the conversation `conversationId` of a launch in `launchFolder` is kept in; null when there is none to
   *  name. An exact resume binds it at the launch, before a hook or the status line names it. */
  conversationFile?(launchFolder: string, conversationId: string): string | null
  /** The folder the session's run was launched in (after its adoption, at its logging run's binding). `reached`: this
   *  provider's own run part, when the door that called already found it by the tab's id (read by the member itself
   *  when omitted). */
  noteRunFolder?(sessionId: string, launchCwd: string, core: LifecycleCore, reached?: unknown): void
  /** A hook, the status line or the exact resume named the transcript the session's run is on. `reached`: as for
   *  noteRunFolder (every hook event of a session comes here: one lookup of the part, not two). */
  noteTranscript?(sessionId: string, transcriptPath: string, core: LifecycleCore, reached?: unknown): void
  /** The session runs not indexed, as this provider, from `since`: the first windows it marks, written at once. */
  openNotIndexedWindows?(sessionId: string, since: number, now: number, core: LifecycleCore): void
  // S2.7, second part: the conversation a respawn of the tab captured before its own kill, kept in the tab's slot of a
  // provider that resumes one (only its spawn's capture can read one), for the launch that follows.
  /** A respawn captured it: kept for the launch that follows. */
  keepResumeTarget?(sessionId: string, target: { uuid: string; cwd: string }, core: LifecycleCore): void
  /** The one kept for the tab's next launch, if any. */
  resumeTarget?(sessionId: string, core: LifecycleCore): { uuid: string; cwd: string } | undefined
  /** It goes: at the kill's cleanup row, or for a start that asks for a new conversation. */
  dropResumeTarget?(sessionId: string, core: LifecycleCore): void
  /** The launch that follows read it and lets go of it, the record its spawn holds kept. */
  takeResumeTarget?(sessionId: string, core: LifecycleCore): { uuid: string; cwd: string } | undefined
  /** The teardown ledger's reader: each of its facts the provider keeps, by the ledger's name. */
  factsForTest?(sessionId: string, core: LifecycleCore): Record<string, boolean>
}

/** How a session's telemetry finds its transcript. `cwd`: the resolved
 *  working directory the PTY runs in, which Codex uses to claim a new
 *  rollout. `spawnTimestamp`: Date.now() captured immediately before
 *  pty.spawn(), the lower bound of that claim (ts >= spawn - 5s).
 *  `sessionsDir`: where the session's realm writes its transcripts (Codex).
 *  Codex (P3.5): `resumeId`, the conversation the launch resumes (claimed
 *  wherever it is); `pickFile`, where the resume picker records its pick;
 *  `onClaim`, told which conversation the session is on once claimed.
 *  Claude ignores all of it (its telemetry is the statusline file watcher). */
export interface TelemetryOptions {
  cwd: string
  spawnTimestamp: number
  sessionsDir?: string
  resumeId?: string
  /** The rollout the launch chose for `resumeId`: claimed without a walk
   *  when it is still that conversation's, in this realm. */
  resumePath?: string
  pickFile?: string
  /** The pick file's folder as it was made: no pick is read, and nothing
   *  there removed, unless it is still that folder. */
  pickFolder?: PickFolderIdentity
  /** A take-over of a launch through the picker: the
   *  decision the last run's watcher read, read here as the first. */
  picked?: ResumePick['decided']
  /** #847: how this run's reading of the session's rights begins. `since`: when the run it reads began (default: this launch).
   *  `unknownStart`: that time is not known (a session an app update kept, with no record of it), so the mode is not known
   *  until a line says it. `keepsFullAccess`: the launch resumes a conversation and names no rights, so full access the
   *  conversation had is kept (Codex 0.160.0 and later). */
  rights?: { since?: number; unknownStart?: boolean; keepsFullAccess?: boolean }
  /** `certain` (P3.6): false when the rollout could have been another
   *  launch's (two new sessions in one folder, P3.5's recorded limit).
   *  `exact` (P3.10): the conversation is known, not inferred: a resume by
   *  id, the one a picker named, or the one the session's own hook reported
   *  (`fromHook`). */
  onClaim?: (claim: { id: string; cwd: string; certain: boolean; exact?: boolean; fromHook?: boolean }) => void
  /** Told when a claim is let go (the picker decided again after it). */
  onRelease?: () => void
  /** P3.6 (VM finding V2): the conversation the session is on when another
   *  session holds its rollout (a resume by id, the one a picker named, or
   *  since P3.10 the one its own hook reported): the session's all the
   *  same. Since P3.10 its rollout is read here too, as the holder reads it,
   *  so both tabs show its figures. onRelease is told when a later decision
   *  takes it back. */
  onShared?: (conversation: { id: string; cwd: string; exact?: boolean; fromHook?: boolean }) => void
  /** P3.12: the rollout claimed (path, the realm's sessions folder, exact,
   *  shared), told with each onClaim or onShared, and null when a claim is
   *  let go. Checked by the watcher; nothing else supplies it. */
  onRollout?: (rollout: { path: string; sessionsDir: string; exact: boolean; shared: boolean; identity?: string } | null) => void
}

export interface TelemetrySource {
  /** Stop the underlying watcher / tail when the session ends.
   *  `keepPickFolder`: an app update keeps the session
   *  running, so its pick folder stays for its resume picker. */
  stop(opts?: { keepPickFolder?: boolean }): void
  /** Codex: the launch's pick, while its folder is still
   *  the one made; null otherwise. */
  pick?(): ResumePick | null
  /** Codex (P3.10): the session's own hook reported `rolloutPath` as the
   *  conversation it is on. The watcher claims it exactly (it checks the
   *  path is a rollout inside its realm whose session_meta names the id in
   *  its name), or confirms the claim it has. Returns what it claimed,
   *  `not-the-users` for a rollout the user did not start (#878), or null
   *  when the path is refused. */
  noteExactRollout?(rolloutPath: string): { id: string; cwd: string } | 'not-the-users' | null
  /** Codex (P3.10): another session's hook proved `rolloutPath` is that
   *  session's conversation: a claim of it here that was only inferred is
   *  let go, and claiming goes on. True when a claim was let go. */
  refuteInferredClaim?(rolloutPath: string): boolean
  /** Codex (P3.12 round 1): a claim made beside another session's whose
   *  holder has let it go is this session's now: reported again. */
  recheckShared?(): boolean
}

/** 2.1.3-beta.15 B3: one key a quit types into a
 *  session's CLI: `data`, written `atMs` after the quit began. */
export interface ExitKey {
  readonly data: string
  readonly atMs: number
}

export interface HistorySession {
  provider: ProviderId
  sessionId: string
  cwd: string
  label: string
  model?: string
  lastModified: number
}

/** Where a harness's own event stream sends what it reports for one session
 *  (ProviderStatusStream). */
export interface StatusStreamSink {
  /** One status the stream reported, as it happened. */
  status(status: HarnessStatus): void
  /** The stream is connected, the first time and after every reconnect: the
   *  status as it stands now, read again, or null when the program says none.
   *  A stream may drop what it misses while it is down, so no status a gap
   *  hid is ever assumed: this is how the app learns it. Called before any
   *  later `status` of that connection. */
  connected(current: HarnessStatus | null): void
}

/** A program's own event stream as the source of a session's status and events
 *  (the status and events items of the harness checklist), for a program that
 *  reports them itself instead of through hooks (a client of a server that
 *  streams its sessions' events). The package subscribes per session and says
 *  what it reads in the three states the app shows; a harness with hooks, or
 *  none, has no stream, and the screen stays the fallback of the status item.
 *  Never a way to read the program's content: states only.
 *
 *  NOT WIRED YET. This is the definition: nothing in the app subscribes to a
 *  stream or turns what it reports into a session's attention, so a harness
 *  that sets one today is read by nobody. Hooks and the screen are the only
 *  sources the app reads. The subscription, and its read again at every
 *  reconnect, come with the first harness that has a stream. */
export interface ProviderStatusStream {
  /** Subscribe to the program's event stream for `sessionId`. Returns the way to
   *  stop: after `stop`, the sink is called no more. Never throws; a stream that
   *  cannot be opened says nothing (the screen's status stands). */
  subscribe(sessionId: string, sink: StatusStreamSink): { stop(): void }
}

/** What one hook event of a CLI means for Needs you: it asks the user, a
 *  finished turn waits for its next prompt (no question), or someone is acting. */
export type EventMeaning = 'asks' | 'waits' | 'acting'

/** How a CLI starts a command hook: through Git for Windows' bash, or through
 *  /bin/sh (hooks/helper-hook-commands.ts). */
export type HookLauncher = 'git-bash' | 'sh'

/** The address of a holder's tool events port, as hook.listen answered it. */
export interface HelperToolPost {
  port: number
  token: string
}

/** The session helper's hook mode for one held session. */
export interface HelperHookTarget {
  /** The per-user helper copy's absolute path. */
  helperPath: string
  /** The helper's store folder. */
  store: string
  /** The holder's session id. */
  sid: string
  launcher: HookLauncher
  /** 2.1.3-beta.43 (ADR-061): the address of its holder's tool events port,
   *  for a session on this computer whose two tool events go by http; absent,
   *  every kind is a command. */
  post?: HelperToolPost
}

/** What switching a held session's hooks to the session helper's hook mode did
 *  (SessionProvider.useHelperHooks). */
export type HelperHooksResult =
  /** The settings file now sends every injected event through the helper. */
  | 'switched'
  /** The file holds no gateway hooks of this session (the gateway was down
   *  or switched off at the spawn, or the file was not written): nothing to
   *  switch. */
  | 'no-gateway-hooks'
  /** A path the launcher cannot take safely (helperHookCommand). */
  | 'unsafe-path'
  /** The file could not be written; it was left as it was. */
  | 'not-written'

/** What switching a held session's tool file to the session helper's relay did
 *  (SessionProvider.useHelperTools). */
export type HelperMcpConfigResult =
  /** The file's `conductor` entry now starts the helper's relay. */
  | 'switched'
  /** The file holds no `conductor` entry in the loopback form the launch wrote
   *  for this session (the built-in tools are off, the server was not started
   *  at the spawn, or the file was not written): nothing to switch. */
  | 'no-conductor'
  /** A path the relay needs cannot be written into the file exactly. */
  | 'unsafe-path'
  /** The file could not be written; it was left as it was. */
  | 'not-written'

/** #861: how a CLI's hooks differ for the one rule that says when a session
 *  waits on the user (attention-source.ts). Each is left out where it does not
 *  hold. */
export interface AttentionHookTraits {
  /** Its approval hooks are not waited for: a request may come before its own
   *  call's PreToolUse, and its other calls run on beside a waiting approval.
   *  A PreToolUse of the same turn and tool that began this close before the
   *  request is the call's own. */
  readonly ownCallWindowMs?: number
  /** It has no notification for a finished turn that waits for the next prompt:
   *  the app marks the session this long after the turn ends. */
  readonly waitingMarkAfterTurnMs?: number
  /** A prompt event of its main agent only ever comes from its user, whom a
   *  question on the screen does not let type: a prompt then answers every
   *  question, a sub-agent's too. */
  readonly promptIsAlwaysTheUsers?: boolean
  /** Whether a prompt event's text is one the CLI made itself (a task or an
   *  agent reporting back), not its user's words (#882). */
  readonly promptIsItsOwn?: (text: string) => boolean
}

/** 2.1.3-beta.43 (ADR-061): see SessionProvider.heldToolPost. `refusal`
 *  answers why one launch's tool events stay commands, a short sentence for
 *  the app's log with no address, token or path in it, or null when they may
 *  go by http. It only reads files. */
export interface HeldToolPost {
  refusal(launch: { settingsPath: string; cwd: string; env: Readonly<Record<string, string>>; version: string | null }): Promise<string | null>
}

/** What the app hands a harness at its own start (SessionProvider.startAtBoot). */
export interface ProviderStartAtBoot {
  /** This process's environment: the PATH a launch reads. */
  readonly env: NodeJS.ProcessEnv
  /** Bring this process's PATH up to date from the registry (windows-path-refresh.ts). */
  readonly refreshPath: () => Promise<unknown>
}

/** One thing waited for before a harness's program is started on this computer
 *  (SessionProvider.startWaits). */
export interface ProviderStartWait {
  /** What is waited for, in the words the log gives a hold. */
  readonly hold: string
  /** Whether it still runs, or is still to be made. */
  readonly pending: () => boolean
  /** The wait, bounded by the package. Asked when its turn comes. Never rejects. */
  readonly wait: () => Promise<void>
  /** What was answered can have run out by the time a launch is made: waited
   *  again just before it, and the one wait of a run outside a tab. */
  readonly beforeAnyLaunch?: true
  /** For work that reads what this brings and starts no program (a check, the
   *  question of the shell profile): resolves once that is there. `onBound`
   *  says it when the package's bound ends the wait; without one the package
   *  says its own line. Never rejects. */
  readonly settled?: (onBound?: (waitMs: number) => void) => Promise<void>
  /** Beside a check that walks PATH anyway: look up, without being waited for,
   *  what the next start will read. */
  readonly lookAhead?: () => void
}

/** What a sign-in tab's line is built from (SessionProvider.signInTabLine). */
export interface ProviderSignInTab {
  readonly platform: 'win32' | 'posix'
  /** The tab's folder. */
  readonly cwd: string
  /** The program a tab of this harness would start. */
  readonly program: string
  /** The line clears, after the shell's own files ran, the names that decide who signs in
   *  (terminal-launch-line.ts). */
  readonly leftOutFromEnv: boolean
}

export interface SessionProvider {
  readonly id: ProviderId
  readonly displayName: string

  resolveBinary(legacyVersion?: LegacyVersion): { cmd: string; args: string[] } | null
  /** See ProviderSpawnCommand. */
  buildSpawnCommand(opts: SpawnOptions): ProviderSpawnCommand
  /** What this harness's own launch fields are (SpawnPartContract): the one
   *  field of a launch the core never reads. A launch's `harnessPart` is
   *  parsed here, and a field that is not this harness's is refused by name. */
  readonly spawnPart: SpawnPartContract
  /** Optional: the variables a terminal tab (a shell, which starts no harness)
   *  carries for this harness, read from the app's settings (null when they
   *  cannot be read, which is the default) and from what the tab's config says
   *  of it. A program the user starts by hand in any terminal tab still finds
   *  its protective settings there. Every registered provider that offers it is
   *  asked (terminalTabEnvOf), so the tab's shell names none. */
  terminalTabEnv?(settings: Readonly<Record<string, unknown>> | null, tab?: { readonly disableAutoMemory?: boolean }): Record<string, string>
  /** Optional: the NAME=value words of an elevated terminal tab's environment
   *  that this harness needs kept through sudo, which resets the environment.
   *  Only plain values that are no secret: they stand on the command line.
   *  Every registered provider that offers it is asked (terminalTabKeepsOf). */
  terminalTabKeeps?(env: Readonly<Record<string, string | undefined>>): string[]
  /** Optional, with localSignInTab: off Windows, the PATH the tab's shell is
   *  given where the user's login shell cannot run the sign-in line and this
   *  CLI is on the PATH that shell builds; else null. */
  signInTabPath?(source: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | null
  /** Whether `data` shows the provider's UI running. `commandSent`: whether
   *  the launch command has been written yet (Claude reads more of the screen
   *  as its UI once it has; absent = it has). */
  detectUiRunning(data: string, commandSent?: boolean): boolean
  /** 2.1.3-beta.15 B3: the keys a quit types into this
   *  provider's CLI when the app started it, in order, each at its time from
   *  the quit's start. Only the session input module types them
   *  (sendExitKeys, for the PTY manager's gracefulExitPty). */
  readonly exitKeys: readonly ExitKey[]

  /** Optional: the program's own event stream as the source of a session's
   *  status and events, for a harness that reports them itself and not through
   *  hooks (ProviderStatusStream; not wired yet: nothing subscribes). Neither
   *  shipped harness has one: their hooks do. */
  readonly statusStream?: ProviderStatusStream

  /** Optional -- Claude only; Codex has no statusline shim. */
  deployStatuslineScript?(resourcesDir: string): Promise<void>
  /** Optional (Claude Code's, for one; WP2 PR 4: offered here so no module
   *  outside the package imports its statusline code): strip the global
   *  statusLine stanza and planted script an older build left in the user's
   *  own settings; the boot heal asks each package that has one, best-effort. */
  healGlobalStatusline?(): void
  /** Optional (Claude Code's, for one): hand one parsed statusline payload to
   *  the session's telemetry subscribers (ingestSessionTelemetry). The app's
   *  statusline dispatcher calls it for each payload of a tab launched with
   *  this assistant, and for one of a tab with no launch of record. */
  deliverStatusline?(data: StatuslineData): void
  /** Optional -- Claude only: the `statusLine` value of a local session's
   *  settings file, running the bundled bridge script with the session id and
   *  the path of its status-URL file; null when a path the command would
   *  carry is one the shell would read as more than a path (the app sets up
   *  no status line); undefined when the deployed script is not one a launch
   *  may run (the provider says why in the log; the app sets up no status
   *  line). */
  statuslineSetting?(resourcesDir: string, sessionId?: string, statusUrlFile?: string): { type: 'command'; command: string } | null | undefined
  /** Optional -- Claude only: the session's statusline POST URL on the
   *  conductor MCP server ('' while the server is not bound or the MCP is off;
   *  throws rather than build a URL that fails its charset guard). */
  statusPostUrl?(sessionId: string, mcpPort: number, includeConductorMcp: boolean): string
  /** Optional -- Codex: remove the conductor block an older build wrote into
   *  the user's own provider config; the MCP server asks at start and stop. */
  removeLegacyMcpServerConfig?(): void
  /** Optional -- Codex (2.1.3-beta.11, plan section B2): the launch of a
   *  session the session helper holds, with its `conductor` tool server
   *  started as the helper's relay in place of the loopback address, its
   *  switch and its credential variable, which the launch named before the
   *  holder existed. Asked only for the launch a holder runs; the usual start
   *  keeps the arguments the builder made. Pure: it reads nothing and writes
   *  nothing. */
  heldToolLaunch?(sessionId: string, launch: HeldToolLaunch, relay: HeldToolRelay): HeldToolLaunchAnswer
  /** Optional -- Claude only (2.1.3-beta.18 section 2): the launch of a
   *  session on another machine through the session helper there. Absent:
   *  the provider has no launch on another machine. */
  readonly remoteLaunch?: ProviderRemoteLaunch
  /** Optional -- both packages declare it (2.1.3-beta.19 section 2): how a
   *  local session of this provider starts (pty-manager.ts localLaunchOf). A
   *  provider with none starts no session on this computer. */
  readonly localLaunch?: ProviderLocalLaunch
  /** Optional -- both packages declare it (2.1.3-beta.19 section 2): what
   *  the app makes around the provider's local session and drops when it
   *  ends (bind, take over, serve while not shown, unbind, describe). A
   *  provider with none: its kept sessions are not taken over or served, and
   *  its sessions' teardown asks every registered provider's. */
  readonly lifecycle?: ProviderLifecycle
  /** Optional -- both packages declare it (2.1.3-beta.18, ADR-030 S12): the
   *  kinds a held session's holder takes and its connections report; how
   *  they reach the holder is the app's hook route (a file of the session's
   *  switched by useHelperHooks, else its launch, as `hookKinds`). At most 16
   *  plain words (ASCII letters and digits) of at most 64 characters, none
   *  twice. Absent, its held sessions keep their hooks as they are. */
  readonly heldHookKinds?: readonly string[]
  /** Optional -- Claude only (2.1.3-beta.43, ADR-061): a CLI that can send a
   *  held session's two tool events to its holder by http, with no process
   *  started for them. Absent: every hook of its held sessions is a command. */
  readonly heldToolPost?: HeldToolPost
  /** Optional -- #855: the tools by which the CLI asks the user a question and
   *  waits for the answer, as its hook events name them (Codex:
   *  request_user_input). The start of such a call raises Needs you
   *  (attention-source.ts); its end, or the next prompt, clears it. Absent: a
   *  CLI that tells of a question another way (Claude Code, by its
   *  PermissionRequest and its Notification). */
  readonly questionTools?: readonly string[]
  /** Optional -- #861: what the one rule for Needs you must know of this CLI's
   *  hooks, where it differs. Absent: its hooks are waited for, it says for
   *  itself when a finished turn waits, and it may send a prompt event by
   *  itself. */
  readonly attentionHooks?: AttentionHookTraits
  /** Optional: what one hook event of this CLI means for Needs you; null when
   *  it means nothing here (so does any answer that is not one of the three
   *  words). The one rule (attention-source.ts) asks the session's own package
   *  first, and any package for an event its own says nothing of. A package
   *  that throws: the event means nothing. Of the app's own event names, those
   *  of a call, a prompt, an answer, a turn's end and an interrupt are handled
   *  by name: 'asks' for one of them raises no question by itself. 'waits' is
   *  taken before that and only marks the session, so 'waits' for a turn's end
   *  would leave its questions and its calls as they are: answer null for it. */
  eventMeaning?(e: HookEvent): EventMeaning | null
  /** Optional: switch the hooks a session of this CLI on this computer was
   *  started with to the session helper's hook mode, for a CLI that reads them
   *  from a file of the session's, written just after its spawn. `onSwitched`
   *  is handed the way back of a switch made; `cliVersion` is the version of
   *  this CLI the tab will run, null where it is not known: the app has a
   *  reading for one CLI only (versionReadByApp). Absent: a held session's
   *  hooks go by its launch (heldHookKinds). */
  useHelperHooks?(sessionId: string, target: HelperHookTarget, onSwitched?: (back: () => boolean) => void, cliVersion?: string | null): HelperHooksResult
  /** Optional: the CLI version the app reads at its start and hands the
   *  session helper's wiring (app-wiring.ts setClaudeVersionSource) is this
   *  CLI's. Only then is a held launch of it given that version
   *  (useHelperHooks `cliVersion`, and what heldToolPost is asked about).
   *  Absent: it is given null, since no other reading is of its CLI. */
  readonly versionReadByApp?: true
  /** Optional: take the app's hooks out of one settings file of this CLI's
   *  sessions on this computer (the hooks switched off, or a start-up sweep).
   *  A file with none is left as it is. */
  removeSessionHooks?(settingsPath: string): void
  /** Optional: switch the Conductor tools of a session of this CLI on this
   *  computer to the session helper's relay, for a CLI that reads them from a
   *  file of the session's, written just after its spawn. `onSwitched` is
   *  handed the way back of a switch made. A CLI whose launch names its tool
   *  server answers with heldToolLaunch instead. */
  useHelperTools?(sessionId: string, relay: HeldToolRelay, onSwitched?: (back: () => boolean) => void): HelperMcpConfigResult
  /**
   * Optional -- copy the provider's resume-picker script into
   * `<resourcesDir>/scripts/`. Both providers implement this in P4. The
   * Claude version copies `scripts/resume-picker.js`; the Codex version
   * copies `scripts/codex-resume-picker.js`.
   */
  deployResumePickerScript?(resourcesDir: string): Promise<void>
  /** Optional -- Codex (P3.10 round 4): prepare the folders the provider's
   *  hooks use, asynchronously and only while the provider is on, with
   *  `secureFolders`, the app's owner-only folder rule (given folders in
   *  order, it makes each this user's alone and reads it back; on Windows in
   *  one PowerShell call). A no-op while they are still ready. Resolves
   *  whether the launch's hook folder is ready. Never throws. `kept`
   *  (2.1.3-beta.14, S16 step 4): the per-launch hook
   *  folders the session helper's records of the sessions an app update kept
   *  running name, asked when left-behind folders are swept; the sweep passes
   *  those by, whatever their age. */
  prepareHookFolders?(resourcesDir: string, secureFolders: (dirs: readonly string[]) => Promise<ReadonlyArray<{ dir: string; ok: boolean; detail?: string }>>, kept?: () => readonly string[]): Promise<boolean>
  /** Optional -- Codex (2.1.3-beta.14, S16 step 4): remove the per-launch
   *  hook folder of a session an app update kept running, once that session
   *  is no longer kept. Only a per-launch folder of this install's own hook
   *  root, emptied of what the app put there and removed as the sweep of
   *  left-behind folders removes one; any other path is left as it is. Never
   *  throws. */
  removeSessionHookFolder?(dir: string): void
  /** Optional -- Codex (2.1.3-beta.17): at start, remove
   *  the per-launch resume-list folders a run left in the system's temp
   *  folder when it ended without its sessions' own end (a kill, a crash, a
   *  quiet uninstall), a day old or more and holding nothing but what the
   *  list writes; never a running session's. Never throws. */
  sweepLeftoverPickFolders?(): void
  /** Optional -- Codex (2.1.3-beta.17, S16 step 5): the hook file of a
   *  session an app update kept running, written again in that session's own
   *  per-launch folder (`dir`, the release's record) with this run's port and
   *  a token minted for the take-over: its CLI's hook reads the file at every
   *  event. Only a per-launch folder of this install's own hook root, as
   *  removeSessionHookFolder takes; the answer removes it the same way. Null
   *  when it cannot be written: nothing is started here. */
  rewriteSessionHooks?(dir: string, sessionId: string, port: number, secret: string): { hookFile: string; dispose(): void } | null
  /** Optional -- Codex: the pick folder of a session an
   *  update kept running, once it is kept no longer: removed as its watcher's
   *  stop removes it, only while it is still the folder made. Never throws. */
  removeSessionPickFolder?(pick: ResumePick): void
  /** Optional -- Codex (2.1.3-beta.5): on macOS and Linux a launch that opens
   *  the resume list runs it on the node the user's login shell names. This
   *  asks that shell once, off the event loop, and keeps the answer for the
   *  launch to read, so no launch starts the shell in place. A no-op on
   *  Windows and once an answer is kept. Never rejects. */
  warmResumeListNode?(): Promise<void>
  /** Optional -- Codex (2.1.3-beta.6): a launch that resumes a conversation
   *  finds its rollout and compares the conversation's recorded folder with
   *  the tab's folder by real path too (a symlinked folder, a Windows
   *  junction), and checks that the tab's folder is a folder and not the home
   *  folder or above it. The real paths and the checks are asked of the disk
   *  off the event loop, each bounded, and kept for the launch to read; the
   *  walk of the sessions folder itself stays synchronous, as it was in the
   *  builder. `sessionsDir` is the launch's own realm's sessions folder,
   *  `sessionId` the tab's session, `configuredCwd` the folder the request
   *  names. Never rejects; with nothing kept the launch compares the exact
   *  spelling and asks the disk in place, as before. */
  warmResumeLookup?(target: { uuid: string; cwd: string }, sessionsDir: string, sessionId?: string, configuredCwd?: string): Promise<void>
  /** Optional -- Codex (P3.10): write the session's hook file (the Hooks
   *  gateway's port, the session id and its token, owner-only, in a folder
   *  made for the launch inside the app's own data folder, P3.10 round 1)
   *  for `buildSpawnCommand`'s `codexHooks`, with the way to remove it when
   *  the session's resources go. Null when it cannot be written, or when the
   *  hook folders were not prepared (round 4, prepareHookFolders): nothing is
   *  started here. */
  prepareSessionHooks?(sessionId: string, port: number, secret: string): { hookFile: string; dispose(): void } | null
  /** Optional -- Codex (P4.1): the skills folder of the provider home a
   *  launch runs in when the app stages its skills there per launch (a
   *  managed account's own folder, by path), else null (this computer's own
   *  sign-in, whose copies the app keeps through its own record instead,
   *  src/main/canvas/codex-user-skills.ts). Path arithmetic only. */
  stagedSkillsDir?(home: string, resourcesDir: string): string | null
  /** Optional: how the session input module's doors type into this
   *  provider's sessions (2.1.3-beta.18 section 4: each door asks the
   *  session's own provider here, and one with no rule for a door takes
   *  nothing there), and for Codex (P4.1, PB9) main's own reading of each
   *  run's screen and the submit primitive that types into its composer. */
  readonly runScreen?: SessionRunScreen
  /** Optional (ADR-032 row 14; plan 2.1.3-beta.21 phase 2, 2.1.2): this
   *  CLI's own clipboard image paste: its key per OS, the formats its read
   *  takes, and whether it reads a copied file itself. Absent: the paste
   *  module pastes no picture into this provider's sessions. */
  readonly clipboardPaste?: ClipboardPasteRule
  /** Optional: this provider's accounts sign
   *  in on this computer in a tab the app starts the CLI in, so the user only
   *  signs in, when the CLI asks or with its own sign-in command. The
   *  add-account and re-auth tabs ask for it (pty:spawn's
   *  localAccountSignIn), and local-sign-in-tab.ts asks here whether the
   *  tab's provider has it. Absent: such a tab is a plain terminal tab and
   *  starts nothing. Claude Code's alone today. A package that has it gives
   *  the line the tab types (signInTabLine): the registry refuses one
   *  without. */
  readonly localSignInTab?: true
  /** Optional: what this harness does at the app's start, once, before any
   *  window exists, so that its waits (startWaits) are pending from the
   *  return. */
  startAtBoot?(boot: ProviderStartAtBoot): void
  /** Optional: what a start of this harness on this computer waits for, in the
   *  order it is waited; an empty list for nothing. `resumeList`: the start
   *  opens the resume list. Absent: it waits for nothing. */
  startWaits?(start: { readonly resumeList: boolean }): readonly ProviderStartWait[]
  /** True when a local start that names no account runs on the app's primary account profile: pty:spawn holds such a
   *  start while the app's start steps that make the first profile still run. */
  readonly primaryAccountByDefault?: true
  /** True when its local start writes the session's owner-only token files and the app's canvas plugin tree: on
   *  Windows pty:spawn has them made ready off the main thread, and holds the start for them where it must. */
  readonly writesTokenFiles?: true
  /** True when an Ask Conductor launch of it on this computer takes the app's Ask Conductor mod: pty:spawn has the
   *  mod made ready ahead of the start and marks the launch. */
  readonly takesAskMod?: true
  /** Optional: whether a start on this computer would run its program directly,
   *  with no shell under the tab, once the shell profile's reading is in hand.
   *  `settings` reads the app's settings. Undefined while which program that
   *  would be is not known. Starts nothing and walks no PATH. Absent: never. */
  startsWithoutShell?(settings: () => Readonly<Record<string, unknown>> | null): boolean | undefined
  /** With localSignInTab: the line that tab types, which starts this CLI so the
   *  user only signs in. */
  signInTabLine?(tab: ProviderSignInTab): string
  /** Optional: the app's transcript binder
   *  (src/main/logging/transcript-binder.ts) binds this provider's
   *  transcripts and keeps, for each of its sessions, the durable record of
   *  the conversation it is on (the transcripts database's
   *  session_conversation row, written on every exact bind). The start asks
   *  here, by a restored tab's own provider id, whether that record can be
   *  the tab's conversation (session-restore-newest.ts, wired in
   *  app-session-durability.ts). Absent: the provider's tabs are never read
   *  against those records and restore as saved. A start on this computer
   *  asks it too: before a Restart ends the running process it reads the
   *  conversation the binder holds, and the run it registers for the log is
   *  one the binder is told of. Claude Code's alone: the binder reads Claude
   *  Code's transcripts. */
  readonly recordedByTranscriptBinder?: true
  /** True when the transcripts of this provider's local sessions are bound by
   *  the Codex log binder, from the session file each launch claims: the start
   *  tells that binder the run began, and marks its conversations when the run
   *  is not indexed. Codex's alone. */
  readonly recordedByRolloutBinder?: true
  /** Subscribe to live telemetry for a spawned session (see TelemetryOptions). */
  ingestSessionTelemetry(
    sessionId: string,
    opts: TelemetryOptions,
    onUpdate: (data: StatuslineData) => void,
  ): TelemetrySource
  listHistorySessions(): Promise<HistorySession[]>
  resumeCommand(sessionId: string): { cmd: string; args: string[] }
  configureMcpServer(serverConfig: { name: string; url: string }): Promise<void>
}

/** 2.1.3-beta.14 B2: one read of the screen a session
 *  helper's holder keeps for a session (its `screen.read`): the size, the rows
 *  from the top (every row, unless `cut`: then only the bottom ones), and the
 *  window title the session's output last set ('' when it set none; null when
 *  the connection did not ask for it). Untrusted text, read strictly by the
 *  session helper's protocol reader before it gets here. */
export interface HeldScreenRows {
  cols: number
  rows: number
  cut: boolean
  title: string | null
  lines: ReadonlyArray<{ text: string; typed: string; inverse?: string; width?: number; end?: number }>
}

/** #861: what a run's screen says of a question, by the reading of the CLI
 *  that runs it. */
export interface ScreenQuestionReading {
  /** A question is up, none is, or (null) the screen does not say. */
  shows: 'question' | 'none' | null
  /** The question shown is one no hook of the CLI tells of. */
  unhooked?: true
  /** The CLI's composer is on the screen. */
  composer?: true
  /** A question drawn above the composer, which it leaves free, told by no hook (#882). */
  aboveComposer?: true
}

/** WP2 PR 4, P4.1: main's own pane of a session's run (bounded, headless, fed
 *  the run's output from its first byte) and the submit primitive, the one
 *  door through which main types a text into the session's composer. Every
 *  method is keyed by the app's session id; a respawn opens a new pane.
 *  2.1.3-beta.14 B2: a run its session helper holds is read from the
 *  holder's screen instead, and has no pane (`held`). 2.1.3-beta.21 (ADR-032):
 *  and the CLI's own clipboard image paste (`submitClipboard`). (The door
 *  for a saved image's path, `submitImage` and the `image` member, went with
 *  the path route in 2.1.3-beta.22.)
 *
 *  2.1.3-beta.18 section 4 (ADR-030 component rows 3 and
 *  14): each door of the session input module types through the run screen
 *  of the provider that runs the session, by that package's rule for the
 *  door (`retry`, `prompt`, `marker`, `ask`, `clipboard`); a provider with no
 *  member for a door takes nothing there. A package that reads no screen of
 *  its own (Claude Code's) answers `has` false, does nothing at open, feed,
 *  resize and close, and has no `submit`; main opens a pane for a Codex run
 *  only. */
export interface SessionRunScreen {
  /** Open the pane for a session's new run, replacing any earlier one.
   *  `write`: one raw write into that run's process. `current`: whether that
   *  process is still the session's. `clamp`: what every chunk goes through
   *  before the pane parses it (the Watchdog's CSI clamp), with the pane's
   *  own state across chunks. `held` (B2): the run is a terminal a session
   *  helper may hold, which is known only once its first byte comes. Asked
   *  then: a read of the holder's screen, and no pane is opened; none (the
   *  terminal started the usual way, or its holder reads no screen), the pane
   *  is opened then, before that byte is fed. `remote` (2.1.3-beta.25 plan
   *  phase 3): the run is a tab through the session helper
   *  on another machine, read from its holder there from its open and never
   *  a pane, by the stricter check for a screen a remote machine drew (the
   *  footer naming one of `models`, where known); `sandbox` (2.1.3-beta.35,
   *  CXSB), where the run's sandbox states go (the tab's window): absent,
   *  nowhere. `startedVersion`: the CLI version the run was started with, where
   *  known; for a run launched on another machine it is the version that
   *  machine's last Check read, and none for one only attached to. A package
   *  that reads no screen of its own does nothing with it. */
  open(sessionId: string, opts: { cols: number; rows: number; write: (data: string) => void; current: () => boolean; clamp: (data: string, state: { residual: string }) => string; held?: () => (() => Promise<HeldScreenRows>) | undefined; remote?: { read: () => Promise<HeldScreenRows>; models: () => RunFooterModels | null; system?: 'windows' | 'posix'; sandbox?: (state: SessionSandboxState | null) => void }; startedVersion?: () => string | null | undefined }): void
  /** The run's output, as its terminal receives it. */
  feed(sessionId: string, data: string): void
  /** Keep the pane at the real pane's size (a holder keeps its own). */
  resize(sessionId: string, cols: number, rows: number): void
  /** The run ended or the session went: a submission still waiting reports
   *  the session gone and types nothing more. */
  close(sessionId: string): void
  /** #861: whether the run's screen shows a question of this CLI now, by the
   *  package's own reading of it; null when there is no reading. `held`: the
   *  read of the holder's screen where a session helper holds the run (a
   *  package that reads its own run screen takes none). Never rejects. Absent:
   *  the package reads no screen for this, and a question ends by its events
   *  alone. */
  readQuestion?(sessionId: string, held?: () => Promise<HeldScreenRows>): Promise<ScreenQuestionReading | null>
  /** #861: for a CLI that can ask before its first hook: told of each run
   *  opened (`open` true) and ended (false), so its screen is read from the
   *  start. One sink for every run; absent: its questions all come after a
   *  hook. */
  onRun?(sink: (sessionId: string, open: boolean) => void): void
  /** Whether main reads this session's screen now: through its pane, through
   *  its holder, or (a held run before its first byte) through whichever its
   *  first byte decides. */
  has(sessionId: string): boolean
  /** Type `text` into the composer and submit it, confirmed on screen, after
   *  anything already in flight for the run; waits up to `readyWaitMs` for
   *  the ready, empty composer. Never rejects. `readyBy` (Date.now()'s clock)
   *  ends that wait at the latest, time spent queued included; `stillWanted`
   *  says no and nothing is typed (2.1.3-beta.10 section A2: the Watchdog's
   *  retry sets both). `firstReady` (2.1.3-beta.25 plan phase 3, fix round
   *  1: a launch's command for the CLI's first ready prompt): once the
   *  screen shows the prompt taken first (the user's typing, a turn running),
   *  nothing is typed and `interrupted` is told. Absent (2.1.3-beta.18
   *  section 4): the package reads no screen to confirm a text on. */
  submit?(sessionId: string, text: string, opts: { readyWaitMs: number; readyBy?: number; stillWanted?: () => boolean; command?: boolean; firstReady?: { interrupted: () => void }; whileWorking?: 'take' | 'after'; onWaiting?: () => void; explain?: boolean }): Promise<SubmitTextResult>
  /** #847, #853: whether `command` is one of the CLI's own control lines,
   *  which the app may type for the user, and when: 'take' while a turn runs,
   *  'idle' only at the ready prompt; null for any other text, which is not
   *  typed. Absent: the package has none of its own to type this way. */
  controlLine?(command: string): 'take' | 'idle' | null
  /** 2.1.3-beta.44: `text` as this CLI's prompt is to be given it, for a
   *  door that types a text and submits nothing ("Type it only"). Absent: as
   *  written. */
  typedText?(text: string): string
  /** ADR-032 (plan 2.1.3-beta.21 phase 2): the CLI's own clipboard image
   *  paste on the package's own screen reading, after anything already in
   *  flight for the run (the door member `clipboard` says what it does).
   *  Never rejects. Absent: the package reads no screen of its own. */
  submitClipboard?(sessionId: string, key: string, sentence: string | null, opts: { readyWaitMs: number; placeholderWaitMs: number; pressKey?: PressKey }): Promise<RunScreenClipboardResult>

  // 2.1.3-beta.18 section 4: the doors' members. The session input module
  // calls each for a session this provider runs, with the door's own waits
  // and the run the door was asked for (`typing`); a member types only
  // through `typing`, or through the package's own submit primitive. Absent:
  // the door takes nothing for this provider, logs one line, and never types
  // another provider's way.

  /** The Watchdog's retry (submitRetry): `text` into the session. A rule
   *  that reads the screen answers whether it was delivered, waiting up to
   *  `readyWaitMs` and no later than `readyBy`, and types nothing once
   *  `stillWanted` says no; a rule that types at once answers nothing.
   *  `enterDelayMs`: how long an Enter typed as its own write follows the
   *  text's last slice. */
  retry?(sessionId: string, text: string, opts: { readyWaitMs: number; readyBy: number; stillWanted?: () => boolean; enterDelayMs: number }, typing: RunScreenTyping): void | Promise<SubmitTextResult>
  /** A command bar prompt button's Send (submitPrompt; "Type it only" is
   *  the door's own, for any provider with this member): `text`, then its
   *  submission. `readyWaitMs`: how long a rule that reads the screen waits
   *  for the ready, empty composer; `maxCodePoints`: the longest text the
   *  door hands such a rule; `enterDelayMs`: how long an Enter typed as its
   *  own write follows the text's last slice. Never rejects. */
  prompt?(sessionId: string, text: string, opts: { readyWaitMs: number; maxCodePoints: number; enterDelayMs: number; onWaiting?: () => void; stillWanted?: () => boolean }, typing: RunScreenTyping): Promise<PromptButtonResult>
  /** An Agent Canvas marker line (submitMarker), filed on `canvasId` when the
   *  caller named one. A rule that reads the screen answers whether it was
   *  delivered, waiting up to `readyWaitMs`; a rule that holds the line for
   *  later answers nothing and tells the canvas itself. */
  marker?(sessionId: string, line: string, opts: { readyWaitMs: number; canvasId?: string; onWaiting?: () => void }, typing: RunScreenTyping): void | Promise<SubmitTextResult>
  /** Ask Conductor's question (askQuestion, handOffAskQuestion; a provider
   *  without it takes a live tab's through `prompt`), for a
   *  session that launched as Ask, waiting up to `readyWaitMs` for the
   *  ready, empty composer; `removed` is told how many characters were taken
   *  out first, when any were, because the prompt would drop them. Logs the
   *  question by its length only. `stillWanted` saying no before the text is
   *  written (`writing` true: it goes now): nothing is typed (`session-gone`). Never rejects. */
  ask?(sessionId: string, question: string, opts: { readyWaitMs: number; removed: (count: number) => void; stillWanted?: (writing?: boolean) => boolean }): Promise<SubmitTextResult>
  /** ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.3): the CLI's own clipboard
   *  image paste (pasteFromClipboard). `key` goes as ONE write through
   *  `typing`, never inside a bracketed paste; then the rule reads the CLI's
   *  image placeholder within `placeholderWaitMs`. With a `sentence` (a press
   *  from outside the terminal, and Snap) it then types the sentence and
   *  Enter; without one it types nothing more (the user is writing). No path
   *  is typed, and nothing is taken back. Never rejects. */
  clipboard?(sessionId: string, key: string, sentence: string | null, opts: { readyWaitMs: number; placeholderWaitMs: number; enterDelayMs: number }, typing: RunScreenTyping): Promise<RunScreenClipboardResult>
  /** 2.1.3-beta.19 section 6.2: how long, in ms, a lone
   *  Enter typed while one of this provider's held terminals was detached
   *  waits behind the frame before it once the terminal is attached again
   *  (session-helper/helper-pty.ts, flushQueued), so the CLI reads them
   *  apart: the holder writes frames that come back to back into one read.
   *  Absent, or not a positive number: what was queued goes at once, as for
   *  a plain terminal. */
  readonly heldEnterWaitMs?: number
}

/** 2.1.3-beta.18 section 4: what a door of the session
 *  input module hands a run screen's member for one run, the session's
 *  terminal process when the door was asked. Every byte a member types goes
 *  through `write`, the module's write port (writePty: its duplicate guard,
 *  its 256-byte slices, its launch-pending buffer), as every byte main types
 *  into a session does. */
export interface RunScreenTyping {
  /** The key that leaves tmux's scrollback view, for an SSH Persistent
   *  session ('' for every other session): a write starts with it where
   *  copy-mode would take the keys. */
  readonly leave: string
  /** True for a tab that runs through the session helper on its machine
   *  (2.1.3-beta.18 fix round): the holder there writes each write into the
   *  program whole, so a line and its Enter in one write reach the CLI as one
   *  read, and Claude Code (2.1.332, measured) takes a control character as a
   *  key only in a read shorter than 64 characters. A member types an Enter
   *  there as its own write. False for every other session. */
  readonly wholeWrites: boolean
  /** Whether the session's terminal process is still the run the door was
   *  asked for (false when it had none). */
  live(): boolean
  /** One write into the session's terminal through the write port. */
  write(data: string): void
  /** Resolves `delayMs` after the last slice the write port cuts `data`, just
   *  written, into has gone. */
  settled(data: string, delayMs: number): Promise<void>
  /** 2.1.3-beta.21 (ADR-032; plan block 5.1): the holder's screen of a tab
   *  through the session helper on its machine whose connection reads it
   *  (the remote helper's remoteTabScreen, read when the door is asked), for
   *  a member that reads the CLI's screen there (Claude Code's clipboard
   *  paste, its placeholder). Absent for every other session, and for a tab
   *  whose connection reads no screen now. */
  readonly heldScreen?: () => Promise<HeldScreenRows>
  /** 2.1.3-beta.25: for a tab through the session helper
   *  on its machine, `data` written into the run the door was asked for once
   *  `after` settles: through the write port while that run is still the
   *  session's; and when the tab is closed, restarted or the app quits
   *  meanwhile, a tab kept until it is ended (SSH Persistent) lets go of its
   *  holder only once it went (a few seconds at most), so a line typed just
   *  before (a canvas note's) is not left unsent at the prompt there.
   *  Resolves true when it was written, false when the run ended first.
   *  Absent for every other session. */
  readonly owedWrite?: (data: string, after: Promise<void>) => Promise<boolean>
  /** Lane MACP41 (stage 2, issue 813): for a picture into a tab on another machine, the one-use press
   *  of the picture just stored (session-helper/picture-press.ts), tied to the connection that got
   *  `file.stored`. The clipboard paste member presses its key through it and never through `write`:
   *  it writes the key to that connection only, once, while that connection is still the tab's,
   *  attached and open, and says `sent` when the key is written (the placeholder wait starts then),
   *  `expired` when its 15 s window is over or the door had answered (nothing written; the member says
   *  `busy`), or `link-changed` when the tab is no longer on that connection (nothing written; the member
   *  says `not-connected`). Absent for every other session, whose key goes through `write`. */
  readonly pressKey?: PressKey
  /** 2.1.3-beta.25: with owedWrite, true while the tab, closed, restarted or
   *  quit, waits for what is owed to its session before it lets go of its
   *  holder (an owed write may still go then). */
  readonly lettingGo?: () => boolean
}

/** Lane MACP41: what pressing a picture's key came to (RunScreenTyping.pressKey). */
export type PressKey = (key: string) => Promise<'sent' | 'expired' | 'link-changed'>

/** ADR-032: what a run screen's clipboard paste member did. `placeholder`:
 *  the key went and the CLI showed its image placeholder; `sent`: and then
 *  the sentence and Enter. Otherwise why not: the session gone; the ready
 *  composer not seen in the wait before the key (`busy`, a press from outside
 *  the terminal only); no placeholder within the wait; the sentence not
 *  confirmed (the picture is at the prompt, unsent, and nothing was taken
 *  back); a prompt up after the key, before the placeholder or the
 *  sentence's Enter (`prompt-on-screen`: Enter or the key again could act on
 *  the prompt, so the hint asks for neither; review rounds 2 and 3, R2-1 and
 *  R3-1); main reads no screen for the session (`no-screen`). */
export type RunScreenClipboardResult =
  // `unsure` (here and on `sentence-not-sent`): the placeholder was not seen, and nothing says the picture did not arrive.
  | { outcome: 'placeholder' | 'sent'; unsure?: true }
  /** 2.1.3-beta.31 (plan S28): `why`, when the last reading
   *  found no prompt, says why in the provider's own word (Claude Code's
   *  run screen: shared/claude-screen.ts ClaudeNotReadyWhy), for the paste
   *  hint's words. A plain word here: provider core names no provider's
   *  module (tests/wp1/dependency-boundaries.test.ts R1); a word the
   *  hint's words do not know adds nothing (shared/clipboard-paste.ts). */
  | { outcome: 'no-placeholder'; why?: string }
  /** Lane MACP41: a tab on another machine's key could not be pressed because the link it was
   *  bound to is no longer the tab's (`not-connected`): nothing was typed. */
  | { outcome: 'session-gone' | 'busy' | 'prompt-on-screen' | 'no-screen' | 'not-connected' }
  | { outcome: 'sentence-not-sent'; unsure?: true }

/** ADR-032 (row 14): a CLI's image paste key, as the bytes of one write, or
 *  none: `unbound`, the account's keybindings took the default away and
 *  bound nothing; `unexpressible`, it bound a chord the fixed chord table
 *  cannot send. `from` says where the chord came from. */
export type PasteKey =
  | { bytes: string; chord: string; from: 'default' | 'keybindings' }
  | { bytes: null; chord: string | null; why: 'unbound' | 'unexpressible' }

/** ADR-032 (row 14; plan 2.1.3-beta.21 phase 2, 2.1.2): one CLI's own
 *  clipboard image paste, per OS. It replaced the renderer's per-provider
 *  image line (session-capabilities.ts IMAGE_LINES); the line itself went
 *  with the path route in 2.1.3-beta.22. */
export interface ClipboardPasteRule {
  /** The key the app sends for the CLI's image paste in a session on this
   *  computer: `accountDir` is the config folder the session's launch gave
   *  the CLI (its account's own config folder, the one the CLI reads its
   *  files from, not the account's home; null on this computer's own
   *  sign-in), whose own keybindings a CLI may read. */
  key(ctx: { platform: NodeJS.Platform; accountDir: string | null }): PasteKey
  /** Whether the CLI's clipboard read takes a copied image file itself, so
   *  the app writes nothing for one. */
  readsCopiedFile(platform: NodeJS.Platform): boolean
  /** The clipboard formats the CLI's read takes on `platform` (what the
   *  writer for that OS must leave on the clipboard). */
  formats(platform: NodeJS.Platform): readonly string[]
  /** Whether the program the CLI's clipboard read runs is missing on this
   *  computer (plan 2.1.3-beta.21 phase 3: Claude Code on Linux runs xclip
   *  or wl-paste), so the app sends no key and the hint names it; the paste
   *  module awaits it before the key. Absent: the CLI reads the clipboard
   *  itself. */
  clipboardToolMissing?(platform: NodeJS.Platform): boolean | Promise<boolean>
}
