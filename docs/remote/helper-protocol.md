# Remote helper protocol, version 1

The messages between the app and the helper on a remote device, and the ssh
commands that carry them, for steps R2 to R11. Decision and step plan:
`architecture/decisions/2026-11-14-adr-029-remote-sessions-run-through-a-device-helper.md`;
threats: `docs/remote/helper-threat-model.md`. **Pending probe Pn** marks what a
probe (ADR) must confirm. R5 fixtures fix field types, lengths and refusals.

## 1 Names and places

- **Device id (`did`).** 32 random lower-case hex characters, made by the app
  install once per target (a host, or a container on it; R2 at a saved SSH
  config's first upload), so installs and devices never share one.
- **Layout.** Everything lives under `~/.aicc/<did>/` (the node id aside,
  section 13); `~/.aicc` holds only `did` folders. In one: `owner`, a marker
  with the `did` and app install id; `helper/<version>-<hash12>/aicc-helper`
  (first 12 hex of its SHA-256; never on `PATH`); `sessions/<sid>/` (0700: spec,
  provider files, socket `s`, `seq`, a bounded spool, the helper log, `holder`
  from R9, `paste/`; from 2.1.3-beta.21 `bin/`, the clipboard stand-in's two scripts, 0700, section 15; from 2.1.3-beta.25 on Linux `wl`, the holder's data-control socket, 0600, section 15, with a short link to it in the run folder when its path is too long for a socket's address); `backup/`; and `edits` (section 8). Nothing is written,
  run or deleted in a `did` folder whose marker lacks this install's ids; the
  app never removes another install's folder, it only lists it (section 8).
- **Step 1 as built (2.1.3-beta.17).** Under `~/.aicc/<did>/`: `owner`,
  holding `aicc-owner 1 <did> <install id>`;
  `helper/<version>-<first 12 hex>/aicc-helper` (0700); `helper/.new-<nonce>/`
  for an upload until the app commits or discards it; and `store/` (the
  holders' records, section 15). A remote tab's session id is `rm` and 30 hex
  of a hash of its app id.
- **Session files (2.1.3-beta.18, section 3.2).** Before the hold, the fixed
  `reads` script prints, as hex, up to four host settings files the provider
  names (Claude Code: `~/.claude/settings.json`; the session folder's
  `.claude/settings.json` and `.claude/settings.local.json`; its git checkout
  root's `.claude/settings.local.json`), parsed in the app as data, never
  run. Each is a regular file of at most 256 KiB. The user's own file is read
  as Claude Code reads it, a link followed (a dotfiles link keeps its hooks);
  a project or checkout-root file only when it and every folder on its way
  are no link and the host user's own, not writable by others (by its group
  only when that is the user's own group). A checkout root is used only when
  it is not the session folder, the home folder or a folder above it. After
  the hold, the fixed `files` script writes the launch's `settings.json` (the
  host user's own `~/.claude/settings.json` keys less `mcpServers`, as the
  usual SSH setup's session file carries them, since Claude Code takes a
  top-level `effortLevel` as the session's effort from every settings source
  but the user's own (in ~/.claude/settings.json it is a legacy effort some
  models take), a `--settings` file among them; over them, the status line is the status mode and hooks are the
  host's own, then the hook mode's, identical entries once) and, while
  the app serves its tools, `mcp.json` (`conductor` is the relay) and, from
  2.1.3-beta.42, the plugin's four files, flat (`plugin.json`, `sk-canvas.md`,
  `sk-plan.md`, `sk-vision.md`), into
  `sessions/<sid>/` (folder 0700, files 0600), contents on standard input
  after a `<name>:<size>,...` layout value, each file staged, size-checked
  and moved over its name. Besides the host's own settings, they name the
  helper's path, the store and the session id only. From 2.1.3-beta.42, while
  the app serves its tools, `settings.json` also allows its three canvas read
  tools (`mcp__conductor__canvas_snapshot`, `canvas_review` and `canvas_inbox`)
  without a question, and the fixed `plugin` script, run right after `files` at
  the same launch, places the four flat files into the plugin's tree,
  `sessions/<sid>/plugin/` (`.claude-plugin/plugin.json` and
  `skills/<name>/SKILL.md` for `agent-canvas`, `canvas-plan` and
  `conductor-vision`), which the session is started on with `--plugin-dir`.
  Its one value besides the session's own is the comma list of the names to
  place: any of those four flat names and no other (PLUGIN_NAMES_RE in
  `src/main/remote-helper/scripts.ts`; the script's own `case` judges every name
  before anything is made or moved, `bad-plugin-name`). Each folder is made 0700
  and checked private one by one (`plugin-folder-not-private`), each file moved
  with `mv -f` over the one a Restart of the tab left. A skill file an earlier
  start of the tab placed there and this one is not given is removed, and
  nothing else is deleted: the plugin folder goes with the session's folder, by
  `unsession` or `sweep`.
  A name whose file is not a plain file of the session folder
  (`plugin-file-missing`), a folder where a file goes (`file-is-a-folder`) and a
  session folder that is not there or not private (`no-session-folder`,
  `session-folder-not-private`) are each refused by name. A Windows host runs
  the script's twin with the same value and the same names, each folder checked
  private (no access given to another) and each file replaced or moved in one
  step. `unsession` removes
  the folder once the holder's record is gone; at a Check, `sweep` removes
  any folder whose holder is gone, and names each (from 2.1.3-beta.25);
  nothing else but Remove removes one. Such a session's app connection acks
  `status` and `hooks`, and `mcp` while the app serves its tools, beside
  `local`. From 2.1.3-beta.19 (section 3), beside `reads` at every start of
  such a session, launch or attach, the `field` script runs the helper's
  field mode through the launcher, `field --file <file> --key <key>`, the
  file relative to the home folder as the field mode takes it (file and key
  from the tab's provider package; Claude Code: `.claude.json` and
  `oauthAccount.emailAddress`); its one string is the tab's account label
  after the app's display gate, and a read with no answer leaves the tab
  with no label and never fails the start.
- **Skills in a CLI's own folder** (2.1.3-beta.44, the fixed `homeskills`
  script). A CLI that lists skills only from its own folder in the home
  (Codex: `.codex`) is given the app's skills there, at each launch of its tab,
  after `files`. Its two values besides the session's own are that folder's
  name (`CLI_HOME_RE`) and the comma list of the skill files to place, among
  the session's files (`sk-canvas.md`, `sk-plan.md`, `sk-vision.md`), or `-`
  for none (`SKILL_FILES_RE`). Each named file goes to
  `skills/<name>/SKILL.md` there, beside the mark file
  `.ai-code-conductor-skill` (the session's `sk-mark`), and a folder carrying
  the mark whose skill is not named is taken away. It writes only a folder it
  makes itself or one that carries the mark: a folder of that name without the
  mark (`own skill`), a link at one (`linked skill`), and a linked CLI or
  skills folder (`skills linked`) are left as they are and said, and a folder
  of the app's that could not be removed says `left skill`. Taking away removes
  the skill file, then the mark, then the folder only if that left it empty.
  With `-` the script takes away only and needs neither the app's folder nor a
  session: it runs that way at a launch with the CLI's skills switched off,
  after the removal script at a machine's Remove, at a Check while that CLI is
  off in the app, and in a container before its removal script. A Windows host
  runs the script's twin by the same rules, a junction told from its own
  attributes.
- **MCP servers at an account change** (2.1.3-beta.44, the fixed
  `carryservers` script). For a CLI that keeps MCP servers in each sign-in's
  own settings file (Claude Code: `.claude.json`), it runs before a tab's
  program starts on another sign-in than the one it last ran on there; not for
  a start that only attaches, a sign-in tab or a tab in a container. Its values
  besides the device's ids are the sign-in it comes from and the one it goes to
  (`ACCOUNT_SOURCE_RE`: a profile id, or `-`, the machine's own) and the
  settings file's name (`PLAIN_NAME_RE`); it is given the folder the next start
  runs in as well. It reads two files of that name, one for each sign-in: the
  machine's own is in the home folder, an account's in its folder under
  `~/.aicc/accounts/`, marked this install's. To the file of the sign-in the
  tab goes to it adds what that one lacks by name: the servers of the top level
  and of the start folder's entry, and that folder's approvals of its own
  server file. Nothing there is replaced, another folder's entry is left alone
  and the app's own old entries are not carried. It prints words and the
  servers' names (hex of each name's JSON string), never an entry. The new file
  is staged beside the target and moved over it only while the target is as it
  was read (`carried changed` when it is not). A link or a folder at the target,
  a file over 4 MiB or one that is not JSON is left as it is, and a carry that
  could not be made stops no start. A Windows host runs the script's twin by
  the same rules.
- **Accounts signed in on the machine** (2.1.3-beta.20 section 3, Sign in
  on this machine). Each account of the app signed in there has a folder of
  its own, `~/.aicc/accounts/<profile id>/` (0700; beside the device
  folders, as an account's sign-in is the machine user's, not one
  install's), holding the marker `.aicc-account` (`aicc-account 1 <profile
  id> <install id>`, a regular file): no script reads or removes such a
  folder without this install's marker. A folder whose marker names another
  install (the app on another computer of the user, or on a shared login,
  signed in on the same host login) is that computer's: `accounts` names it
  `AICC-FIELD <nonce> <profile id> elsewhere` and reads nothing of it, and
  `account` and `signout` refuse it (`account-folder-elsewhere`), but for
  `account adopt`, the user's own choice in the account's Machines row on the
  Accounts page for a folder of one of this computer's accounts (its own from
  an earlier install whose id was lost), which rewrites only its marker. A folder with the marker of
  the 2.1.3-beta.20 builds before the install id was in it (`aicc-account 1
  <profile id>`) is read after `AICC-FIELD <nonce> <profile id> old`; one
  whose profile id the app names (one of its accounts) is this computer's,
  and `account` rewrites its marker (`adopted old`); any other is left, and
  Remove names it (`old <id>`). The folder
  is the CLI's config folder for that account
  (`CLAUDE_CONFIG_DIR`): its sign-in files (`.credentials.json`,
  `.claude.json`) are its own, the shared folders (projects, memory, agents,
  skills, commands, plugins) and `CLAUDE.md` are links into `~/.claude`
  only, and `settings.json` is the app's sanitised copy of
  `~/.claude/settings.json`. From 2.1.3-beta.43 (#862), on a Linux machine
  the folder also holds `.claude`, a link to itself, which `account` makes
  (its last value; `-` for none), and Claude Code is given
  `<folder>/.claude` as `CLAUDE_CONFIG_DIR`: what is under it is then a path
  Claude Code takes as its own, so it does not ask before writing to its saved
  results through the `projects` link. Nothing is moved; the app's reads and
  `signout` use the folder's own path, and the helper is told nothing of the
  name, so a helper of any version serves it. The link is made only where
  nothing stands under the name, and `account` answers `config-link ok`,
  `taken` (something else is there, left as it is) or `failed` (no link could
  be made). Neither of the last two stops a start: the CLI is then given the
  folder's own name, and the app's log says so, once for each account folder
  and run of the app. Three fixed scripts: `account` makes the
  folder at a sign-in (`make`) or brings its links and settings copy up to
  date at a launch on it (`refresh`, which makes nothing and answers `gone`
  for a folder that is not there). From 2.1.3-beta.42 a program whose settings
  file in the folder is its own (Codex's `config.toml`, its accounts under the
  same folder) has that file read by `reads` at a start on it, with the user's
  own, and `account` takes one more value, `settings held`: `any` (the app's
  copy), `-` (no file) or the SHA-256 of the bytes read. It writes or removes
  the file only while that still holds, never through a link, and otherwise
  answers `settings changed`; a file there that cannot be opened, or whose read
  ends short, is `skip mode` to `reads`, never an empty one. What is promised
  about a write that lands between that look and the move: ADR-068, rule 5.
  `accounts`, through the launcher, reads
  every sign-in there and the machine's own in one exec, each file by the
  helper's field mode with `--keys` (below), printing `AICC-FIELD <nonce>
  <own or profile id> <id or cr>` before each answer; `signout` runs the
  CLI's own `claude auth logout` with `CLAUDE_CONFIG_DIR` set to one
  account's folder and then removes that folder only (`folder`), each
  folder of this install's that a comma list of profile ids names (`list`,
  for Remove: then it names the folders it left, this install's that the
  list did not name, `left <id>`, and another computer's, `elsewhere <id>`;
  with the device folder already gone it signs nothing out and answers
  `device gone`, and Remove goes on), or the machine's own sign-in with the
  variable unset and nothing removed (`own`, only after the user confirmed
  it). The app reads at Check, at the start-up list, at the end of a
  sign-in tab, at each launch of a tab on an account, and before and after
  a sign-out; nothing polls. An attach to a session kept for a tab reads
  too, for the tab's account state only: it never stops the attach.
- **Field mode's keys** (`helper/src/field.rs`, from 2.1.3-beta.20).
  `field --file <file> --keys <k1,k2,...>` reads 1 to 8 keys of one JSON
  file under the home folder and prints one JSON object of the keys it
  found, in the order given, each a string (1 to 1024 bytes, no control
  character) or an integer of 0 to 2^53 - 1; `{}` when it found none;
  nothing when the file is not a regular file of the user's own (missing,
  another user's, a folder, a FIFO, over 5 MiB, not JSON). `--key` keeps its
  one-string output. Both read only the keys on the helper's own list,
  `ALLOWED_KEYS`: `oauthAccount.emailAddress` (the account a sign-in names,
  in `.claude.json`), `claudeAiOauth.subscriptionType`,
  `claudeAiOauth.rateLimitTier` and `claudeAiOauth.expiresAt` (its plan,
  tier and expiry, in `.credentials.json`; the machine's own sign-in is
  `~/.claude.json` and `~/.claude/.credentials.json`, and an account's own
  folder holds both files). The Claude package names these keys
  (`CLAUDE_REMOTE_ACCOUNTS`, `src/main/providers/claude/remote-launch.ts`),
  and the helper itself never prints a token: it refuses any key with a part
  named `accessToken` or `refreshToken`, in any case, whatever the list
  says. A key off the list is a command line the mode does not take: exit 2,
  nothing read. From helper 0.5.0 (2.1.3-beta.42) the list has two more
  names, neither a member of a file: `usageLimits`, which prints the object
  `{now, copy, account}` of the limits read (section 15, "The limits read")
  as one JSON line, and `signIn.method`, which reads how Codex is signed in
  from its `auth.json` and prints one of two fixed words, `apiKey` or
  `account`, or nothing. Neither gives back a member of the file that could
  hold a secret. On Windows (from 2.1.3-beta.30, step L4.11) the home folder
  is the profile folder (`USERPROFILE`, a drive path), every part of the
  path a plain Windows name (no stream, device name or trailing dot), and
  the file must be a regular file of at most 5 MiB, a link followed; its
  owner is not read there, and the app's `accounts` script checks each
  account folder it names private first.
- **Session id (`sid`)**, chosen by the app: `^[A-Za-z0-9][A-Za-z0-9_-]{7,31}$`.
  Every socket bind and connect happens after a `chdir` into the session
  folder, by the name `s`, so a long home never meets the path limit.
- **Host home.** Learned once per target (R2's upload named it, and was not
  built; from remote step 1 the machine's first Check reads it, and from R3 the
  probe): starts with `/`, at most 1,024 bytes of valid UTF-8, no control (Cc)
  or format (Cf) character. Every later path must start with exactly it; a
  different home stops the device until the user checks it again.
- **Machine and boot.** Each session spec holds a boot id (Linux
  `/proc/sys/kernel/random/boot_id`, macOS `kern.bootsessionuuid`) and a
  machine identity: the machine id (Linux `/etc/machine-id`, macOS
  `IOPlatformUUID`; empty or `uninitialized` is none), the host name (macOS
  `scutil --get LocalHostName`; Linux the kernel host name) and the node id
  (section 13), made on every host so clones made before install differ. From
  R6 it also holds the CLI's pid and start time once known (none known reads
  as live, section 13). The app keeps only an app-keyed hash. Identities are
  one machine only when every part matches; the same machine id under another
  host name flags "cloned machine id"; no machine id and no node id is unknown.

## 2 The local ssh command

The app runs one ssh by absolute path, resolved once at start (Windows: the
system OpenSSH unless the user picks another, **pending probe P2**; elsewhere
the first `ssh` on `PATH`), and reads its `ssh -V`.

**Environment.** Every ssh the app starts (terminal included, from R2) and its
askpass and `ProxyCommand` children get an environment from a fixed allow-list,
never the app's own: `PATH`, `HOME`, `USER`, `LOGNAME`, `LANG`, `TERM`
(terminal), `SSH_AUTH_SOCK`, `KRB5CCNAME`, fixed Windows system variables, the
askpass variables, and the device's extra variables (names the user adds for a
`ProxyCommand`, from R2; shown at consent; refused when one holds `KEY`,
`TOKEN`, `SECRET`, `PASS` or `AUTH`). Config `SendEnv` patterns add to the
command line's and cannot be cleared, so this environment is the control.

**Fixed options** (they beat the user's config): all on one-shot execs and the
side channel (R2, R6); on the terminal `-e none` from R2, the rest from R10.

| Options | Why |
| --- | --- |
| `-a -x`, `ForwardAgent=no`, `ForwardX11=no`, `ForwardX11Trusted=no`, `GSSAPIDelegateCredentials=no`, `ClearAllForwardings=yes`, `Tunnel=no`, `PermitLocalCommand=no`, `ControlMaster=no`, `ControlPath=none` | the host gets no local agent, display or Kerberos ticket; the config adds no forward, local command or shared connection |
| `-e none`, `EnableEscapeCommandline=no` (9.2+); `SetEnv=AICC_NONE=1` | no escape sequences, so pasted text cannot add a forward or end the link; ssh keeps the first `SetEnv` it is given, so no config `SetEnv` applies |
| `StrictHostKeyChecking=yes`, `UserKnownHostsFile` and `GlobalKnownHostsFile` both the per-connection file (path rules below), `UpdateHostKeys=no`, `VerifyHostKeyDNS=no`; `KnownHostsCommand=none` (8.5+) | only the app's pin counts, and the host cannot change it |
| `RemoteCommand=none`; `StdinNull=no`, `SessionType=default`, `ForkAfterAuthentication=no` (8.7+); `NumberOfPasswordPrompts=1`, `BatchMode=no` | the command and stdin are the app's; one password try (BatchMode would turn askpass off) |
| `-T` (side channel, one-shot) or `-tt` (terminal); `-p <port> -l <user> -- <target>` | nothing after `--` is an option |

A versioned key is used only from that `ssh -V` on. Before a device's first
connection per app run, `ssh -G` with the set must print every fixed value, a
`hostkeyalias` no other device has, only the dummy `setenv`, and no `sendenv`
pattern matching a built variable but `LANG` and `TERM`, or the device is
refused, naming the key. `ssh -G` cannot show what ssh sends; the CI canary
below carries that claim. The user ~~matches `^[A-Za-z0-9_][A-Za-z0-9._@-]{0,63}$`~~
follows, from 2.1.3-beta.30, the one rule the app and the helper share
(`src/shared/remote-names.ts`, `REMOTE_USER_RULE`): at most 64 characters,
letters of any script, digits, spaces inside it, an apostrophe and the other
characters Windows allows in a user name; never a control or invisible
character, white space at either end, a dash first or right after a space,
more than one backslash or one at either end, `@` first, a name of dots
alone, or a character Windows forbids in one (`" / [ ] : ; | = , + * ? < >`).
The ssh on this computer refuses more when the user is named on its command
line: an apostrophe, a backtick, `&`, `(`, `)`, `{` or `}` under OpenSSH 9.6
and later and the earlier builds with the same fix (the 9.5p2 Windows ships
among them), and a backslash or a `$` under 10.6 and later. For such a name
only, the app writes a configuration file of its own for that one ssh (`Host
<target>`, `User "<name>"`, then `Host *` with an `Include` of the user's own
and the system's file) and gives it with `-F`, with no `-l`; the file is in a
folder of its own that only the user can read, and is removed when the machine
answers or ssh ends (`ssh-user-file.ts`). What the file may hold is an allowed
list, so a `%` or a `${` refuses the name, and OpenSSH 10.0, which checks the
file's name too, refuses it (`ssh-exec.ts` `sshUserProblem`, by `ssh -V`); Add
and Check say so before connecting. Every other name goes after `-l`. The
target (name, address or
config alias) `^[A-Za-z0-9][A-Za-z0-9._:-]{0,252}$`,
the port 1 to 65535; a value that breaks its pattern stops before ssh starts.

Step 1's execs (2.1.3-beta.17) use, for a key-only host: `-a -x -T -e none`,
BatchMode=yes, ForwardAgent=no, ForwardX11=no, ForwardX11Trusted=no,
GSSAPIDelegateCredentials=no, ClearAllForwardings=yes, Tunnel=no,
PermitLocalCommand=no, ControlMaster=no, ControlPath=none, RemoteCommand=none,
UpdateHostKeys=no, ConnectTimeout=8, ServerAliveInterval=15,
ServerAliveCountMax=3, and, from the ssh -V that knows them,
SetEnv=AICC_NONE=1 (7.8), StdinNull=no, SessionType=default,
ForkAfterAuthentication=no (8.7) and EnableEscapeCommandline=no (9.2); the
environment is an allow-list. The host key is the user's own known_hosts
entry: accept-new on a machine's first connection (Add), as a plain SSH tab
does, and yes on every later exec; the app's own pin store is not built yet.

**A Windows machine's execs and their status line (2.1.3-beta.30, plan C1
and C2).** Every exec to a Windows machine is `powershell.exe -NoProfile
-NonInteractive -InputFormat None -EncodedCommand <base64 of UTF-16LE>`, the
same text under every ssh shell there (cmd.exe, Windows PowerShell,
PowerShell 7, Git Bash), with its values on one fixed line near the top of
the script, never as arguments (`scripts-windows.ts`). Windows PowerShell
gives any status but 0 or 1 back as 1 under `-EncodedCommand`, and an outer
PowerShell does the same to an inner one's, so the status travels as a line:
every script ends through one closing step, which writes
`AICC-EXIT <nonce> <status>` to standard error and exits, with 1 for a status
outside 0 to 254. The app reads the line (`readExecStatus`): ssh's own 255,
an end by a signal and a status outside 0 to 255 read as they are; otherwise
the line's status when it is 0 to 254, and 1 for any other status or for no
line, never 0, since an exec whose closing step did not run did not succeed.
An exit outside 0 to 255 with no line is worded as either side's: ssh on this
computer, or the machine's own shell.

**Host keys.** The MAC-checked device record (threat model 3.12) is the only
store of a pin. Each ssh gets a 0600 known-hosts file the app writes from it in
its private data folder, with that device's pins only (jump hops included),
deleted when ssh ends; a planted line is never trusted (a test plants one). The
path goes to ssh with forward slashes, in double quotes inside the option (ssh
splits on whitespace, reads a backslash as an escape and expands `%`); one
still holding a backslash, `"` or `%` is refused, naming it. A UNC data folder
(a redirected profile) is not used: the file goes in a local, owner-only folder
with no space. A target's first connection (R2's upload, not built; from remote step 1 the
first exec to the machine; or R3's probe)
uses `StrictHostKeyChecking=ask`: the question goes to the user through
askpass, saying whether the user's own known hosts trust that key; nothing
saved is released on it. On a yes the app reads the new line into the record
and MACs it again. A changed key stops the device until the user checks it.

**Jump hosts.** A `ProxyJump` from `ssh -G` becomes the app's own
`ProxyCommand`: the same ssh, options, environment and pins, with `-W %h:%p`.
On Windows each path in it uses forward slashes and is quoted for the command
line, then again for ssh's own splitter; one holding `"`, `%`, `^` or a
backslash is refused, naming it. A user's own `ProxyCommand` is kept, marked
"jump host not pinned by the app". **CI (R2, every app OS):** the sshd job of
ADR step R2 asserts that `ssh -G` prints each fixed value under a hostile
config; that no app variable (a config `SendEnv` naming one included), config
`SetEnv` or askpass variable reaches the sshd (`AcceptEnv *`); and that each odd
known-hosts and `ProxyCommand` path, also nested in a jump host, connects or is
refused as named.

## 3 askpass

ssh asks for passwords, codes and host-key answers through the app's askpass
program (per app OS; OpenSSH 8.4+, or off Windows the older rule below, else only passphrase-free keys; it says why).

- **How it is reached.** Each ssh gets `SSH_ASKPASS`, `SSH_ASKPASS_REQUIRE=force`
  and `AICC_ASKPASS_TOKEN`, random, bound to that connection and device, for
  its life and at most 4 prompts. The program sends token and prompt over an
  owner-only endpoint (Unix socket or current-user named pipe); it prints the answer.
- **Released without the user:** a saved password, only when the prompt is
  exactly OpenSSH's password prompt built from `ssh -G` (`user`, `hostname`,
  and `hostkeyalias` when set), the connection started pinned, the device has
  no jump host, nothing was released on this connection yet, and the password
  has not failed since the user last entered or confirmed it.
- **Always the user's:** key passphrases, confirm prompts, host-key questions,
  one-time codes, keyboard-interactive prompts (the usual form on macOS, PAM
  and one-time-code hosts) and any other text; a prompt not in one of ssh's
  own local forms shows as cleaned text under "text written by <device>". An
  automatic reconnect shows no dialog and ends as "sign-in needed".
- **A failed release** (ssh ends before a hello or result, or prints
  `Permission denied`) stops release and automatic reconnect until the user acts.

**As built in 2.1.3-beta.26.** The program is the session helper
itself in its askpass mode (`helper/src/askpass.rs`: `AICC_ASKPASS_TOKEN` set and a
first argument that is none of its commands), and the server is the app's
`src/main/remote-helper/askpass.ts`. `AICC_ASKPASS_ENDPOINT` names the endpoint:
`\\.\pipe\aicc-askpass-<32 hex>` on Windows (Node's pipe, its default security; the
token is the gate), `askpass.sock` in a 0700 folder of the user's on Linux (the CI
check; the program checks the folder and the peer's uid, and takes only a full path
shorter than 100 bytes, so the folder is made in the temporary folder where the
socket's path there fits, else in `/tmp`). One line each way:
`AICC-ASKPASS 1 <64 hex token> <prompt as hex>`, then `ok <answer as hex>` or `no`.
Released: a config's saved password, once per ssh, at `<user>@<host>'s password: `
for the target's user and its host (or `ssh -G`'s hostname or hostkeyalias), on a host
key already known only (`StrictHostKeyChecking=yes`, a first connection's included); a
refused password is not released again for that target until the user presses Check
or Add, or saves another password, and until then every ssh to that target signs in by
key exactly as before (`BatchMode=yes`, no askpass), within an asking window or past
it: nothing is asked for it, and no ssh reaches its password prompt, where one the
askpass leaves unanswered would still be a password try. A target whose configs keep a
password the app cannot use (they keep different passwords, one does not read or is
too long) is not held back: its saved password is not sent and the reason is the note
a `Permission denied` shows, but its ssh at a press gets the user's own dialogs below,
a key's passphrase included (an Add from a key config with a passphrase is asked once
and every step of it signs in), as a machine no config keeps a password for does. So the
password dialog below is only ever for a machine none of whose configs keeps a saved
password the app can use. The user's: a key's passphrase (`Enter passphrase
for key '<file>': `) and a password for such a machine (the prompt
above), typed in the app's dialog (main's `sign-in-dialog.ts`, the renderer's
`RemoteSignInDialog`, `machines:remote:signInAsk` and `machines:remote:signInAnswer`,
the answer from the app window's main frame only). The dialog is shown only for an ssh
started while the user is at that machine: within three minutes of Add, Check, Remove, or
opening or re-attaching a tab there. Several ssh asking the same thing at once share
one dialog; it waits 90 s (the askpass waits 120 s, and the exec's own timer waits
while it is open). The answer is held in main's memory for what the user started on
that machine, to the end of its three-minute window as it stood when they answered,
so the next ssh of an Add, a Check or a tab's start (each its own connection) take it
without asking again; and for the rest of the run when the user ticks Keep. A held
answer the machine refuses is dropped at once. An automatic step (a reconnect, the
start-up list, a restored tab) shows no dialog: it answers from what is held, or
refuses, and ends as "sign-in needed". Where no password answer can come to an ssh
that is given no saved password (the user is not at that machine with a dialog to show,
and no typed password is held for it), that ssh also runs with
`PasswordAuthentication=no` (its `BatchMode=no` stays, so a held passphrase still
answers), so it never reaches a password prompt it cannot answer: an askpass that
fails there leaves ssh to send an empty password, which the machine counts as a failed
try against the account, once per automatic step. Its `Permission denied (...)` list
naming password ends it as "sign-in needed", as an unanswered prompt did. A password
question the user cancels, or lets time out, ends that ssh before the askpass answers
(ssh is blocked on the answer, and given none sends an empty password), and it fails
as "sign-in was cancelled", final like a refused sign-in; a passphrase question that
is cancelled ends nothing, since a key that does not load sends nothing to the machine.
A typed password on a first connection goes
after `accept-new`, and the dialog says so; a saved password never does. Refused, not
shown: host-key questions, confirm prompts, keyboard-interactive and one-time-code
prompts, and any other text. An ssh that may release a saved password runs with
`BatchMode=no`, `NumberOfPasswordPrompts=1` and
`PreferredAuthentications=publickey,password`; one whose askpass answers only what the
user types or holds runs with `BatchMode=no`, `NumberOfPasswordPrompts=1` and
`KbdInteractiveAuthentication=no` (and `PasswordAuthentication=no` where no password
answer can come to it, above), keeping the sign-in methods the user's own ssh
configuration names (GSSAPI, host-based); every other ssh signs in by key exactly as
before. A machine reached through a jump host signs in by key as before. On Windows the
program's path goes to ssh in ASCII letters only (P2's one failure, the Windows ssh
client's): an app folder whose name has a letter outside ASCII is given by its 8.3 short
name, looked up once through cmd.exe, else (2.1.3-beta.39) by an owner-only copy of the
program in this account's folder of plain ASCII under ProgramData
(`aicc-askpass-<12 hex of a hash of the account>`), made owner-only before anything is put
in it, named by its SHA-256 (`aicc-helper-<12 hex>.exe`), written whole and then moved into
place, and checked against that SHA-256 before each lease (made again once when it
changed; not run when it still does not match: key sign-in, with a note). On macOS and
Linux the program goes to ssh as it is, whatever its folder's name. An ssh before 8.4
ignores `SSH_ASKPASS_REQUIRE`; off Windows it runs the askpass by its older rule, with no
terminal attached and `DISPLAY` set: the lease of such an ssh adds `DISPLAY` and the app
starts that ssh detached (a session of its own), which the probe job
(`scripts/ci/askpass-older-ssh-probe.sh`, OpenSSH 8.2) holds. A Windows ssh before 8.4 was
not probed (neither with `DISPLAY` set nor with no console at all; P2 ran a 9.5 ssh with a
hidden console, no `DISPLAY` and no `SSH_ASKPASS_REQUIRE`, which waited on the console), so
there the ssh's version is the app's problem, until a probe holds the rule there; the app
runs the first `ssh.exe` that `PATH` names. Where the
app cannot run this (no helper program, on Windows no plain short name and no copy, a
Windows ssh before 8.4), a tab whose config keeps a password starts nothing and says
its state (No password sign-in, or Update ssh), and every ssh signs in by key as before
and asks nothing, at a press of Check or Add too. A `Permission denied` of such an ssh says why:
its saved password was not sent, or, for a machine whose configs keep no password, that
the app cannot ask for a key's passphrase or a password here (`ASKPASS_TEXT.cannotAsk`),
never to press Check.

## 4 Remote command lines

Every command the app starts on a host is an exec over ssh, never typed into
a shell. ssh joins the words into one string the login shell parses, so each
item's alphabet (no space, quote, backslash or metacharacter) is checked first.

| Item | Pattern or source |
| --- | --- |
| fixed text | the sub-commands and flags below, and the fixed scripts (sections 13, 14) run as `/bin/sh -c '<script>'` (the first contact's, the probe, as `/bin/sh -s` with its text on stdin) |
| `did`, `sid`; nonce | section 1; 32 lower-case hex characters, new for every exec |
| helper folder; expected hash | `^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?-[0-9a-f]{12}$`; 64 hex. Both only from the app's manifest, never from host data |
| numbers; image name; engine and container (R11) | protocol version, offset, size: decimal integers in range; `paste-<n>.<ext>` (the R2 upload's, not built; ADR-032's `file.put` carries the name in-band); `docker` or `podman`; a container name (for inspect only) `^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$`, then the id inspect returned, 64 hex |

No value a host reported (home, tool or CLI path) is put on a command line:
scripts build paths from `$HOME` and find their tools themselves. Script text
holds no single quote, backslash or newline, and no `!` other than before a
blank, a `=` or a `(` (csh and tcsh read any other as history, inside single
quotes too), so POSIX shells, csh, tcsh and fish pass it to `/bin/sh`
unchanged. The remote helper test checks a machine and starts a program on it
with fish (Linux) and tcsh (Mac) as the login shell.
Values come as arguments after the script; content comes on stdin.

| Command, through the launcher (section 13) | Connection | From |
| --- | --- | --- |
| `serve --proto 1 --nonce <n> --session <sid>` | `ssh -T`, the side channel, while connected | R6; superseded by `bridge` in step 1 (one connection per session) |
| `attach --session <sid> --from <offset>` | `ssh -tt`, the terminal, while connected | R9; superseded by `bridge` in step 1 (one connection per session) |
| `bridge --store <store> --session <sid>` | `ssh -T`, the session's one connection (its terminal and its messages), while connected | step 1 (2.1.3-beta.17): copies its standard input to the holder's socket and the socket to its standard output, byte for byte; exit 0 the holder closed, 3 no holder, 2 usage, 1 otherwise |
| `selftest`, `list`, `end --session <sid>`, each `--nonce <n>` | one-shot exec | R6 |
| `run --nonce <n> --timeout <seconds>` | one `ssh -T` exec with no terminal; its request and the program's input on standard input | 2.1.3-beta.21 (protocol change 6, the one-shot run mode, below); Windows from 2.1.3-beta.30 |
| `tools` | one-shot exec, nothing on standard input; This computer runs the app's bundled helper file itself (plan 2.1.3-beta.32 D55) | 2.1.3-beta.32, helper 0.2.0 (the tools mode, below); the app's side is plan lane L5 |
| `memory` | one-shot exec, nothing on standard input; another machine only (This computer is read by the app itself, in a worker thread) | 2.1.3-beta.34, lane MB (the memory mode, below); the Memory page |

The CLI or sudo starts `emit` (statusline and hook command, R6, R7), `mcp`
(stdio MCP server, R8) and `askpass` (sudo wrapper, R11), each with
`--session <sid>`. The prompt sudo passes to `askpass` is not forwarded.
(R11's `askpass` command line was not built. From 2.1.3-beta.26,
sudo in a post-connect command starts the helper itself as its askpass,
in its asker mode, with no command line of its own: section 8, sudo in a
post-connect command, and section 15, sudo asks.)

Remote step 1 (2.1.3-beta.17, `src/main/remote-helper/scripts.ts`): each exec
is `/bin/sh -c '<fixed script>' aicc <values>`; the script text holds no
quote, backslash or line end. From 2.1.3-beta.43 the first contact (the
probe) is `/bin/sh -s <values>`, its script the first line of the exec's
standard input: it is asked before the app knows the machine's ssh shell, and
cmd.exe would run the pieces of a `-c` text as commands of its own. Its text
closes its input first (`exec </dev/null`), so no program it starts reads or
waits on it. A Windows machine under cmd.exe or PowerShell finds no
`/bin/sh`, and its Windows probe
follows. Results come as `AICC-RESULT <nonce> <key>
<value>` word lines, ending with `AICC-RESULT <nonce> end ok|refused
<reason>`, and the launcher prints `AICC-HASH <nonce>
ok|mismatch|missing|no-tool <hex>` before it runs the helper. Anything an rc
file prints before those lines is dropped, up to 64 KiB. The section 15
frames of one session ride one `ssh -T` bridge exec, not a `-tt` terminal plus
a side connection (ADR-030 protocol change 16).

From 2.1.3-beta.19 `hold` takes the holder kind K (`away` | `until-ended`):
`away` runs `--away 120`, `until-ended` runs `--until-ended`. The app reads the
record `hold` prints with `readRecord` and uses it only when its kind is the one
asked for. From 2.1.3-beta.26 `anchor` (the same values, no kind)
runs that `hold` with `--away 120`, not by `exec`: when it exits with a status
other than 0 the script exits with it (3: a holder for that session runs
already), and once the record is out it prints `AICC-RESULT <nonce> anchored
yes` and reads its standard input to its end, which the app keeps open for the
tab's life (a section 5 host that cleans up at logout). A refusal of the folder
checks or the launcher prints its `end refused` line and exits 0 with no
`anchored` line; the app reads that as the hold refused. On a Windows host
that read is a second start of the helper, its named mode `wait` (below,
after the run mode; plan step L4.9), from 2.1.3-beta.30; the app's anchor
script ran the self-test's line echo, `__echo`, there before that mode came.
`list` (section 1.2): through the launcher, list mode's one line printed as
it is, and nothing else; the list Remove and a tab's start take, and, from 2.1.3-beta.25, the app's start-up and Machines list, the list before
an End or a sign-out and for a session left running. It removes no session
folder and no helper copy (those lists run on connections
the user did not start for a clean-up). From 2.1.3-beta.19 (section 6.3) to
2.1.3-beta.24 the start-up and Machines list was a script of its own,
`sessions`, that also removed every private session folder whose holder had
no record and printed `AICC-RESULT swept <n>`; from 2.1.3-beta.25 that script
is gone. The list mode `list` runs still drops the store's records of holders
that have ended, with their socket files, and the store's old temporary
files. `probe` adds `logind-kill`, `logind-exclude` and
`linger` (`loginctl show-session -p KillUserProcesses` / `KillExcludeUsers
--value`; `loginctl show-user <user> -p Linger --value`; empty when not read).
From 2.1.3-beta.23 `probe` also adds `os-release` (the
first 4096 bytes of `/etc/os-release`, else `/usr/lib/os-release`) and `board`
(the first 128 bytes of `/proc/device-tree/model`), each printed as one run of
lower-case hex so nothing in the file can end its line, and `rpi-os yes` when
`/etc/rpi-issue` is there (nothing is read from it). Each is only read, as the
user, and empty when the file is not there; the app treats both as untrusted
text: it decodes them bounded, keeps four os-release keys each checked
against its own alphabet and the model as one plain line, and shows them only
as text on the machine's card
(`src/main/remote-helper/os-release.ts`).
`setup` (2.1.3-beta.42, a script of its own, no helper): the last exec of a
Check whose self-test passed, which also runs for the Check an automatic helper
update makes at a tab's start. It takes the three values every script takes,
makes the folder checks every fixed script makes first (section 13), and only reads. It is its own script
because the Windows probe's command has no room left under its length limit and
a Mac has no `timeout`, so a read that hung inside the probe would end the whole
probe. On a Mac it prints the exit status of `launchctl print gui/<uid>` (digits)
and the `sleep` line of the AC Power block of `pmset -g custom` (hex, at most 200
bytes). On a Linux machine it prints logind's `IdleAction` and `IdleActionUSec`
(`loginctl show-session -p IdleAction -p IdleActionUSec`, hex, at most 128 bytes),
whether `sleep.target` and `suspend.target` are both masked (`systemctl is-enabled`,
hex, at most 64 bytes, and that read's exit status as digits, only to tell a
machine with no systemctl, 127, from a read that gave no answer), whether the
machine is a container (the exit status of `systemd-detect-virt --container
--quiet`, as digits), and the `Type` of each of at most sixteen sessions
(`loginctl list-sessions`, then `show-session <ids> -p Type`; with more than
sixteen listed, or an id that is not letters and digits, no `ok` is printed and
no type is asked; otherwise only an `ok` line and `Type=` lines are kept).
On Windows it prints the sshd service's `Start` value (registry, hex), the number
of processes named sshd, and the values of eight hex digits that end the lines
of `powercfg /query` for the sleep timeout and for the hibernate timeout
(powercfg started by its full path in the system folder, ended after 3 s). Each
POSIX read runs under `timeout 3` where `timeout` exists, the exec is ended at
20 s, and nothing is written or changed. Nothing the machine printed reaches
the app as text: only hex, digits and a count, and the app takes only the exact
forms it knows (`src/shared/machine-setup.ts`). A read that fails, hangs or prints
another form is *not read*, never *missing*.
`sweep`: after list mode, each `helper/<version>-<hash12>` folder but this
build's (its name checked against the helper folder pattern by `grep -E -x`, a
real folder holding only its `aicc-helper`) goes, its file then the emptied
folder, unless the own folder (`sessions/<sid>/`) of a session whose holder
has a record names it (`grep -r -F` for `/helper/<folder>/`; any answer but
"not there", a missing session folder included, keeps it). A store that does
not read, a `<sid>.json.<...>` being written, or a record of another name keeps
them all, and a `helper/` that is not a private real folder of the user's (as
the install requires) has nothing under it read or removed. It prints
`AICC-RESULT helpers-removed <folder>:<bytes> ...` and
`AICC-RESULT helpers-kept <folder> ...`; the app names both
in the Check's answer and logs one line per folder, also from an answer cut
short before its end line, but never from a last line that no line end follows
(it may be cut inside a word) (from 2.1.3-beta.24;
before it, `helpers <n>`, and none went while any holder had
a record). Last, each session folder whose holder has no record goes, and each
whose holder has one stays: only when `sessions/` and the folder are private
real folders of the user's (`pv`; a link is not one) and its name is a session
id's (SID_RE: a letter or digit, then 7 to 31 letters, digits, `_` or `-`);
any other is left and not named. Its files' size is read before it goes, from
their metadata (`find -type f`, which follows no link, gives each file to
`ls -lnq`, whose fifth word is its size; no file's bytes are read), and it is
named only once it is gone. At most 1024 go at one Check (SWEEP_SESSIONS_MAX, the most
the app names from one answer): the loop stops there and the rest wait for the
next Check. It prints `AICC-RESULT sessions-removed <sid>:<bytes> ...` and
`AICC-RESULT sessions-kept <sid> ...`; the app reads them as strictly (SID_RE,
plain digits), says in the Check's answer how many ended sessions' files it
removed and their total size, and logs one line per folder, removed or kept
(from 2.1.3-beta.25; before it, `swept <n>`). The script
removes each folder inside its loop and prints a kind's lines after it, and a
dropped link does not stop it on the machine, so an answer that ends after the
launcher's hash line and before a kind's removed line says so in the log: any
folder it removed is not named. `list` never removes a helper folder or a
session folder.

No script's shell pattern holds a character range (from 2.1.3-beta.25):
each bracket names its characters one by one
(`[${nt}0123456789abcdef]`, not `[!0-9a-f]`; `nt` is the `!`, section 4). A range follows the host's locale
where bash before 5.0 runs as `/bin/sh` (globasciiranges is off; RHEL and
Rocky 8 ship bash 4.4), so under a UTF-8 locale `[A-Za-z]` also takes an e
with an acute accent, and a name check such as the sweep's would let through a
folder the app does not read. A `grep` given a range (the helper folder check
above, and the one that picks git's variables before git runs) runs under
`LC_ALL=C`, whose ranges go by the characters' codes.

**The one-shot run mode** (ADR-030 protocol change 6, from 2.1.3-beta.21;
probe PV1 of the 2.1.3-beta.21 plan, phase 6, **passed on Linux x86-64** on 28 Nov 2026 and is
pending on arm64, helper/probes/README.md "Results"). A `codex_review` from a
Claude Code helper tab runs on that tab's machine: the app starts, through the
launcher, `run --nonce <n> --timeout <seconds>` on one `ssh -T` exec, beside
the tab's own connection. `--timeout` is the review's own timeout, 30 to 900
seconds (300 by default; `src/main/review-request.ts:15`, `:20-21`, `:43`); each
option is given once, and nothing else is taken. No value a host reported is
put on the command line: the run mode reads its request from standard input,
one line holding a JSON object with exactly `argv`, `cwd` and `env` (and, on
Windows only, at most one `line` besides them, below), at most 64 KiB, and
then the rest of its standard input, at most 2 MiB, is the program's
standard input (the review's prompt). A request that is not one
line, is over 64 KiB, or is not exactly that object is refused. The run mode
reads the whole prompt before it starts the program, and a prompt over 2 MiB
is refused, never cut. `argv`, `cwd` and `env` follow
`term.launch`'s rules (section 15, Launch): `argv[0]` is an absolute path,
started by that exact path with no search of `PATH` and no shell between
(`execve`), and `env` is the program's whole environment. What they hold is the
app's choice, never the run mode's: ADR-031's review argv (the review constant
in `src/main/providers/codex/cli-runner.ts`, plus the model and the effort),
`argv[0]` the machine record's Codex path, `cwd` the tab's working folder on
the host, and `env` the host account's variables as a helper tab's launch has
them (`src/main/remote-helper/session.ts:139`). The program leads a new
session and process group, and its standard input is closed after the prompt.
Its standard output is copied to the run mode's, byte for byte, at most 4 MiB,
and the first byte past that ends the run (`cut`, below). Its standard error
is copied to the run mode's, at most 64 KiB; the rest is read and dropped,
which ends nothing. If the copied output did
not end with a line end (a cut, or a last write with no newline), the run mode
writes one before the result line, so the result line is always the last line
it writes. Then the run mode prints one line,
`AICC-RESULT <nonce> {"code":<n>|null,"signal":<n>|null,"timeout":<bool>,"cut":<bool>}`,
and exits 0. The app takes the last line of the exec's standard output as the
result line, and treats an exec whose last line is not `AICC-RESULT` with this
exec's nonce and that object as failed. It reads everything between the
launcher's `AICC-HASH` line and that last line as the program's output, as
data (JSON events), never as marked lines, and reads the exec with a standard output cap above the run mode's (the
4 MiB, an added line end, the preamble, the hash line and the result line), not
`EXEC_STDOUT_MAX`'s 2 MiB (`src/main/remote-helper/ssh-exec.ts:165`). The run
mode ends the program's whole group (hangup, then kill after 2 s, as a holder
ends a tree, section 15) when the program exits, when `--timeout` seconds have
passed since it started (`timeout` true), when its standard output passes its cap
(`cut` true), and when its own standard output closes before the program has
exited (the app ended the exec, section 10); it then exits. The end of its
standard input is not an end: it comes once the prompt is read. It
exits 1, with a message on standard error and nothing started, when the request
is refused or the program cannot start, and 2 on a command line it does not
take. It writes no file, opens no connection and starts nothing but `argv`.
When its standard output closed first it writes no result line (it cannot)
and exits 1.

**On Windows** (from 2.1.3-beta.30, plan step L4.5; `helper/src/run.rs`,
`helper/tests/run_windows.rs`) the run mode takes the same command line,
request, bounds and result line, with these differences. `argv[0]` and `cwd`
are drive-absolute (`C:\...` or `C:/...`; a name alone, `C:x`, `\x` and a
share are refused), and `argv[0]` is never a batch file, which Windows would
run through cmd.exe, nor a name Windows opens as another (a part of dots
alone, a trailing separator, dot or space): the rule `start` keeps (section
15, "Starting a program"). The program is started by that exact path, with a
command line built from `argv` as the holder builds one, or with the
request's `line` (from 2.1.3-beta.30, plan step L4.10). `line` is the exact
command line the program reads, passed to `CreateProcessW` whole, for a
command file (an npm-installed CLI's `.cmd` shim), which Windows starts only
through cmd.exe and which `argv[0]` may never be. It is taken only with
`argv` holding one item, cmd.exe in the system folder by its full path,
`<SystemRoot>\System32\cmd.exe`, with SystemRoot read from the run mode's
own environment (trailing separators dropped) and compared with its ASCII
letters in any case; the path written any other way (with `/`, or another
folder's cmd.exe) is refused. The line is a string of 1 to 32766 UTF-16
units with no NUL, given once, as `term.launch`'s `line` is (section 15).
On macOS and Linux a request with `line` is refused ("line is for Windows
only"), and so is one whose `line` names any other program; nothing starts.
cmd.exe runs what its line says, so the field gives nothing `argv` could
not. The app builds it by the launch's shim rule
(`src/main/remote-helper/session.ts` `windowsProgramStart`):
`"<cmd.exe>" /d /v:off /s /c ""<file>" "<arg>" ..."`, no AutoRun, no `!`
expansion, the file and each value in double quotes; a file whose path holds
`" % & ^` or a control character, and a value that holds `%`, `"` or a
control character, are refused there before anything is sent. `env` is laid over
the run mode's own environment, names compared without case, as a launch on
the holder's own is (the launch field `envBase` "own", plan step L4.7,
`helper/src/request.rs`), with no folder put
in front of Path: a Windows host has no login shell to build a program's
environment, and the run mode's own is the ssh logon's. The program is created
suspended, put in a job object of the run mode's that ends every process in
it when its last handle closes, and only then run, so all it starts is in
the job; it inherits its three pipes and no other handle, and runs with a
console of its own and no window. The run mode ends the whole job at once
(there is no hangup to send first) when the program exits, at the timeout,
at the cut, and when its own standard output closes. It learns that last one
from a write that fails: the writing end of a Windows pipe cannot be asked
whether its reader has gone without the right to read its attributes, which
the end a child is handed does not carry. A program that prints nothing more
after the exec closed is ended at its timeout, or, with the run mode, by the
job OpenSSH for Windows holds a connection's processes in, which it ends at
the disconnect (ADR-032, PR4). `code` is the 32-bit code Windows keeps, read
unsigned (a program ended by an access violation reads 3221225477, which the
app's reader takes: any safe integer); it is null when the run mode ended the
program, and `signal` is always null.

As built (2.1.3-beta.21, phase 6): `helper/src/run.rs`; the app's side is
`src/main/remote-helper/review.ts` (`runOnHost`, `parseRunResult`) and the
`run` fixed script (`scripts.ts`). The program's session is ended as a holder
ends a tree (hangup and continue to the session, then a kill after 2 s; the
holder's own `signal_session` and `session_left`). A review's material is read
on the host by the `reviewread` fixed script (review-diff.ts's hardened git, or
the named files, as hex, under the same 512 KB bound, refused never cut; the
range as review-diff.ts parses it), and a Check reads where Codex is, its
version, the exec's git and the models Codex's own picker lists there (the
`cliread` fixed script, in a fresh, empty config folder of its own, removed
after it). Codex's argv, its output reader and its version and model list
rules come from the Codex package (core's `ProviderRemoteReview`).

**The wait mode** (from 2.1.3-beta.30, plan step L4.9; `helper/src/wait.rs`,
`helper/tests/wait_mode.rs`; every system). `aicc-helper wait` takes no
argument: any, one that is not Unicode included, is a usage error (2), at
once. It reads its standard input to the end with the helper's own reader, the
one `bridge` reads an exec's standard input with, keeps none of it, prints
nothing and exits 0; when standard input cannot be read it writes one line on
standard error and exits 1. On Windows a pipe whose writer has gone reads as
its end. It writes no file, opens no connection and starts nothing. It is the
named wait for a script that must hold its exec open for a tab's life and has
no reader of its own: the Windows `anchor`, whose second start runs it
(`src/main/remote-helper/scripts-windows.ts`), where it once ran the
self-test's line echo (`__echo`, not a public command). A helper before
2.1.3-beta.30 has no `wait` and answers it with a usage error, 2, at once, so
a script runs it only with a helper of this version or later.

**The tools mode** (from 2.1.3-beta.32, helper 0.2.0, plan v3.3 lane L4,
`helper/src/tools.rs`, `helper/tests/tools.rs`).
`aicc-helper tools` takes no argument: any, one that is not Unicode
included, is a usage error (2), with nothing probed. It prints one line of
JSON, version 1, and a line end, and exits 0; 1 when standard output cannot
be written. It is the helper's own command with an askpass or sudo token
set. The line:

```text
{"v":1,"tools":[{"tool":"docker","installed":true,"running":true,"counted":true,"count":3,"running_count":1}]}
```

- One entry for each tool of the machine's system that was found, in this
  order, and none for a tool not found (plan D31): Windows `hyper-v`, `wsl`,
  `docker-desktop`; Linux `docker`, `podman`; macOS
  `utm`, `docker`. Any other system: `"tools":[]`.
- The fields are fixed, each entry's in this order: `tool`, `installed`
  (always true), `running`, `counted`, `count`, `running_count`. `counted`
  is false where the counts could not be read: a probe out of time, a list
  the sign-in may not read, an answer the mode does not understand, an
  engine on another machine, and UTM, which is name only. `count` and
  `running_count` are then left out. A count is at most 100000,
  `running_count` at most `count`, and the line at most 4096 bytes with its
  line end (the app's bounds, `src/shared/machine-tools.ts`).
- `running` is true where the probe saw the tool run, and false where it
  did not: with `counted` false, that is either a tool seen stopped or one
  the probe could not read. The line has no third state; each tool below
  says which of its cases reads which, so the app words a not-counted entry
  as not read rather than as stopped (plan lanes L5, L6).
- Counts only (plan D32): every value is a tool id from the list, a boolean
  or a number. No name from the machine is in the line: a program's output,
  and a file a probe reads, is read on the machine and reduced to counts
  there, and an answer that is not the expected form is not counted, never
  copied.
- Each tool is probed on a thread of its own. Each probe has 2 seconds, the
  Hyper-V probe 5, and the mode 8 in all (plan D33); a probe's programs
  share its time (WSL's two lists, Hyper-V's state and count). A program is
  started only by a full path, from a fixed place or from a full `PATH`
  entry (a relative or empty entry is skipped), with no shell, standard
  input closed, without `DOCKER_HOST`, `DOCKER_CONTEXT`, `CONTAINER_HOST`,
  `CONTAINER_CONNECTION`, `SSH_ASKPASS` and `SSH_ASKPASS_REQUIRE` in its
  environment, and its output read up to 1 MiB (past that, not counted).
  One still running at its limit is ended, waited for at most a quarter
  second (so it leaves no zombie), and reads as not read; one that ends has
  a quarter second at least for its output to arrive. A program is looked
  at every 10 milliseconds, so its limit is noticed up to one look late, and
  waiting for it to end is in looks too, up to one more. So a probe ends
  within its time, a quarter second and two looks (0.27 seconds), and the
  mode within 8.3 seconds (8 and 0.27, rounded up), the helper's own start
  and print aside. That is the bound of the programs the mode starts, not of
  its file checks: the stat of each `PATH` entry and of the home folder, the
  reads of Docker's config and its context records, and on Linux the read of
  the first 4096 bytes of a `docker` it found, have no time limit
  of their own, so a hard-mounted network home that stops answering can hold
  the mode past it. A reader of the mode sets its own timeout with margin
  (plan lane L5).
- No probe elevates, asks for access, or starts, stops or changes a machine
  or a container. The helper itself writes no file and opens no
  connection. The programs it starts keep their own state: Podman makes
  its runtime folders on first use, Windows PowerShell writes its module
  cache, and wsl.exe may start the WSL service (never a distribution).
- Docker (Linux, macOS): the command-line tool at `/usr/bin`,
  `/usr/local/bin` or `/snap/bin` on Linux; `/usr/local/bin`,
  `/opt/homebrew/bin`, Docker Desktop's
  `/Applications/Docker.app/Contents/Resources/bin` or `~/.docker/bin` on
  macOS; then the full `PATH` entries. Found, it is installed. Its
  endpoint is read as the tool reads it: `DOCKER_HOST`; else the context
  `DOCKER_CONTEXT` names, or the `currentContext` of Docker's config file
  (`$DOCKER_CONFIG/config.json`, else `~/.docker/config.json`; nothing else
  is taken from it), by the context's own record under `contexts/meta`;
  else the system's own socket. The tool is run only for an endpoint of
  this machine, a socket by its full path (`unix:///...`), given to it with
  `--host`. An endpoint on another machine (TCP, ssh, another machine's
  pipe), or one that cannot be read: not running, not counted, and nothing
  is started, so nothing connects to it.
- Docker on Linux, Podman's wrapper: a `docker` that is the podman-docker
  package's script (what it holds, read up to 4096 bytes, starts with `#!`
  and names `podman`; it ends in `exec /usr/bin/podman "$@"`) is Podman's
  tool under Docker's name, and given `--host` it would switch Podman to a
  remote connection. It is passed over, and the next `docker` found is
  taken; with none, there is no Docker entry, Podman having its own, so the
  same containers are not counted twice. Docker's own tool is a program of
  megabytes, never read as a script. On macOS the `docker` found is taken as
  it is.
- Docker on Linux: where systemd's `docker.socket` is installed (it starts
  a stopped engine at the first connection to its socket), the engine's
  own socket (`/var/run/docker.sock`, `/run/docker.sock`) is listed only
  when the engine's pidfile (`/run/docker.pid`) shows it runs; otherwise
  it is not running, and nothing connects, so nothing starts it.
- Docker's list: `ps --all --format {{.State}}`, one state word a line,
  each line a container, `running` one that runs. A list read: running,
  counted. A list not of state words, or over its bound: running, not
  counted. A refusal that says "permission denied" (the sign-in may not use
  the engine): running, not counted. Any other failure, or no answer in
  time: not running, not counted; a stopped or starting engine can hang
  its tool, so a slow list is taken as not running.
- Podman (Linux): its tool found as Docker's, the same list, run as
  `podman --remote=false ps --all --format {{.State}}`, without
  `CONTAINER_HOST` and `CONTAINER_CONNECTION`. The environment and
  `--remote=false` together keep it from following a connection to another
  machine: the flag overrides a `containers.conf` (`[engine] remote = true`,
  or a file `CONTAINERS_CONF` names) that would send the list through its
  default connection, so it lists this machine's containers only. Podman 2.0
  and later take the flag; an older one (1.x, end of life) fails the list,
  which reads not running. Podman needs no engine: a list that does not
  answer in time reads running, not counted; a refusal, running, not
  counted; any other failure, not running.
- UTM (macOS): `UTM.app` in `/Applications` or in the home folder's
  `Applications`. It runs when `/usr/bin/pgrep -x UTM` finds it. Never
  counted: asking UTM for its machines raises a macOS permission question.
- Windows' folders come from `SystemRoot`, `ProgramFiles` and
  `USERPROFILE` (Docker's config), each used only when it is a full path
  from a drive, with no quote and no control character; otherwise no tool
  under it is looked for.
- Hyper-V (Windows): `System32\vmms.exe`, which only the Hyper-V role
  installs. Found, `System32\sc.exe query vmms` gives the service's state
  by its number, as sc.exe's labels may be in the user's language: exit
  code 1060 (no such service), no entry; stopped (or starting, stopping,
  paused), not running, not counted, and nothing more is run. Running,
  Windows PowerShell, by its System32 path
  (`System32\WindowsPowerShell\v1.0\powershell.exe`) with
  `-NoLogo -NoProfile -NonInteractive -Command`, counts the machines
  `Get-VM` lists and those running, and prints only those numbers. The
  read has no verb that starts, stops or changes a machine. The list read:
  running, counted. A list `Get-VM` refuses (the sign-in is not in Hyper-V
  Administrators), or a count that does not answer in time: running, not
  counted. Where sc.exe gives no state (refused, or not answering), the
  read's own state is taken; with neither: not running, not counted. Where
  sc.exe says running, the read, taken after it, can still say `stopped`
  (the service stopped between the two): then not running, not counted. The
  read's `absent`, or no answer, leaves sc.exe's running as it is: running,
  not counted.
- WSL (Windows): the WSL package's `wsl.exe` in Program Files, else
  System32's where the optional feature is on
  (`System32\lxss\LxssManager.dll`); never System32's alone, which only
  offers to install WSL. `--list --quiet`, then `--list --running --quiet`:
  one name a line (UTF-16, or UTF-8), and exit code 0, with no
  distribution too (WSL's own source prints its messages only without
  `--quiet`). Counted on the machine and never sent; Docker Desktop's own
  `docker-desktop` and `docker-desktop-data` are left out. One running:
  running; none running: not running, counted. A list that ends with
  another code (a failure or a refusal, its message in the user's
  language), holds a line that is not a name, is not text, is over its
  bound or does not answer in time: not running, not counted.
- Docker Desktop (Windows): `Docker\Docker\Docker Desktop.exe` in Program
  Files. Its own `resources\bin\docker.exe` lists the states as Docker's
  does above, at the endpoint read as above (Docker's config in
  `USERPROFILE`'s `.docker`, else the system's own pipe), a pipe of this
  machine (`npipe:////./pipe/...`) only; a refusal that says "access is
  denied" is "not allowed". Installed without that tool: not running, not
  counted.
- A helper before 0.2.0 has no `tools` and answers it with a usage error,
  2, at once: such a machine has no stamps until the app brings it this
  helper, and its Check is not failed by it (plan lane L5).

**The memory mode** (from 2.1.3-beta.34, lane MB; `helper/src/memory.rs`,
`helper/tests/memory.rs`). What Claude Code's memory and rules are on the
machine, as counts and sizes, for the app's Memory page: a machine's card
there is filled from it. `aicc-helper memory` takes no argument: any, one
that is not Unicode included, is a usage error (2) and nothing is read. It
prints one line of JSON, version 1, and exits 0; 1 when standard output
cannot be written:

```text
{"v":1,"sep":"/","global":{"lines":28,"bytes":1946},"projects":[{"key":"-home-you-code-infra","path":"~/code/infra","gone":false,"claude":{"lines":64,"bytes":3174},"index":{"lines":88,"bytes":9626},"notes":61,"in_index":55,"note_bytes":214300}],"truncated":false}
```

- `sep`: the machine's path separator. `global`: `~/.claude/CLAUDE.md`
  (its lines and bytes), or null where there is none. The home folder is
  `HOME` (`USERPROFILE` on Windows), only when it is a full path; without
  one the line has no project and `global` is null.
- One entry for each project memory folder, `~/.claude/projects/<key>/memory`
  (a plain folder, not a link), in the keys' order, at most 256: `key`, the
  folder's own name; `path`, the project folder the key stands for, written
  from `~` under the home folder; `gone`, no folder answers to the key any
  more (moved or deleted: the page's Left behind); `claude`, the project's
  `CLAUDE.md` or `.claude/CLAUDE.md` (the latter with `"in_dot_claude":true`,
  so the page's Copy path names the file that is there); `agents`, its
  `AGENTS.md` with `load`, how Claude Code takes it (`imported` by
  CLAUDE.md, `only` with no CLAUDE.md, `off` beside a CLAUDE.md that does
  not import it); `git`, `true` where the project folder is a git
  repository's own folder (its `.git` is a folder, not a link; or a file, 4
  KiB read, `gitdir: <path>` naming a git folder that is a repository of its
  own, as a submodule's does: a plain folder holding `HEAD` and no
  `commondir`; a worktree's `.git` file names a git folder that holds
  `commondir`, so it is not one), absent otherwise; `worktrees`, that
  repository's other worktrees' folders (each
  `<git folder>/worktrees/<name>/gitdir`, 4 KiB read, a full path ending in
  `.git`; at most 256, written from `~` like `path`), absent where there is
  none;
  `index`, its `MEMORY.md`; `notes`, the `*.md` files at the memory
  folder's top (MEMORY.md aside); `in_index`, how many of them MEMORY.md
  names; and `note_bytes`, their bytes. Each file as `{"lines","bytes"}`; a
  member is absent where its file is not there (or is a link), and a
  project left behind has no `claude`, `agents`, `git` or `worktrees`.
- `git` and `worktrees` let the page place a running session where Claude
  Code keys its memory: a repository's folder for every folder in it and
  for its other worktrees, else the folder the session started in. A folder
  above the session's that is no repository (the home folder) does not hold
  it.
- The project folder is found as Claude Code names the memory folder: the
  folder's path with each character that is not an ASCII letter or digit
  written `-` (src/shared/project-key.ts). The key is matched against the
  folder names on the way down from its root (`/`, or a drive `X:\`, case
  aside on Windows); a key no folder answers to is `gone`, its `path` the
  deepest folder reached and what of the key is left. A key over 200
  characters (Claude Code cuts those and adds a hash) or of another shape is
  not walked: its `path` is the key, not `gone`, with no rules files.
- Counts, sizes and those folders only. No note's name leaves the machine,
  nor any text of any file: MEMORY.md and CLAUDE.md are read there (4 MiB
  each at most) and reduced to their lines, whether MEMORY.md names each
  note, and whether CLAUDE.md imports AGENTS.md (`@AGENTS.md` or
  `@./AGENTS.md`); a worktree's `gitdir` file is reduced to the worktree's
  folder, and a `.git` file to whether it names a repository's own git folder.
- It only reads: nothing is written, started or changed.
- Bounded: 20,000 names a folder, 600 folders listed to match the keys, 40
  levels, 256 worktrees a repository, 8 seconds for the whole mode, and 256
  KiB for the line (projects past it are left out). A reading cut short by
  a bound says so: `truncated` true, and the page's card says Partial. The
  worktree cap is the one bound that does not: the worktrees only place a
  running session, and every folder, note and rules file is read in full, so
  a repository with more is not Partial.
- The app (`src/main/memory-remote.ts` readMemoryLine) reads the line
  strictly: another version, a field it does not name, in the line or in a
  project, or a count that is not one, and the machine is Not read. It asks
  only a machine whose last Check passed with this build's helper
  (`machines:remote:memory`, the fixed `memory` script of each table); a
  helper before this mode answers a usage error, 2, and the machine is Not
  read.

**The probes' gate.** A review runs on a machine only once probes PV1 and PV2
(`tests/live/remote-review.live.ts`, helper/probes/README.md) have passed on
a host of its architecture: Rocky for Linux x86-64, the Pi for Linux arm64.
The proof is a property of the app build, never of a file on the machine:
`REMOTE_REVIEW_PROVEN` in `src/main/codex-review-remote.ts` holds one entry
for each architecture, null until the commit that records a PASS in
helper/probes/README.md sets it to the Codex and git versions that run
passed with (the live file prints the entry). While a machine's architecture
has no entry, a review there is refused with the reason before anything is
read or run there, and nothing runs on this computer instead. Once it has
one, a review runs on any machine of that architecture whose Codex is not
older than the oldest version the app runs (`CODEX_MIN_SUPPORTED_VERSION`)
and, for modes `working` and `range`, whose git read at its last Check: no
exact version is matched, and nothing of it is written or read on the host.

## 5 Processes

- Until R9 the old terminal path starts the CLI and `serve` owns the socket
  while connected; with none, `emit` spools and exits 0 (it never makes a
  session folder). From R9 one holder owns the CLI's PTY, the socket and
  `seq`, keeps `holder` locked for life; `serve` and `attach` relay to it.
- **Who starts the holder (R9).** Before it installs its filter or reads a
  frame, `serve` starts a spawner: the same verified binary run again,
  unfiltered, reading only one fixed byte from a pipe. On `session.start`
  `serve` writes that byte; the spawner starts a holder in a new session
  (`setsid`) without testing for one, and exits with `serve`. The holder first
  takes the exclusive lock on `holder` and exits if it cannot, so concurrent
  starts leave one holder and one CLI. It then writes `holder` (machine
  identity, boot id, pid, start time), reads only its spec and start size,
  starts the CLI, records the CLI's pid and start time in the spec, and
  installs its filter before it reads any socket (threat model 3.10).
  Outliving logout: probe P3 held for 60 s on a Linux host that does not clean up at
  logout (ADR-030); **pending probe P3** for a container host (ADR-029's other P3
  host role). Rocky Linux 10 (2026-11-23): P3 held for
  60 s in 3 of 3 runs of each form, on a second host that does not clean up at logout
  (KillUserProcesses no, Linger yes). macOS (2026-12-01): P3 held. On a host that does
  clean up (2026-12-01, KillUserProcesses yes, linger off): P3 FAILED, every holder gone
  10 s after the exec that started it ended. From 2.1.3-beta.26 the app
  starts each holder on such a host (not on one whose logind gave the Check no answer,
  which keeps the one-shot `hold`) with the `anchor` script (section 4), so the holder
  lives as long as that exec: the
  app keeps the exec's standard input open for the tab's life and ends it only once the
  holder ended and the session's folder went. Such a host keeps no session past its
  connection (no until-ended holder there; ADR-030 D13).
- Only the holder outlives a connection; `mcp` lives as long as the CLI, the
  rest for one call. The holder exits when the session ends, a non-detachable
  terminal closes, or a detached session reaches its maximum lifetime.
- **Two relay slots.** The holder has a control slot (`serve`) and a terminal
  slot (`attach`). The newest connection of a role takes its slot; the older of
  that role gets `replaced` and exits (another app instance shows "taken over").
  A `serve` never replaces an `attach`, so status, hooks and MCP keep flowing
  while the terminal is open (test: ADR R9).

## 6 Framing

**Marked lines.** The app reads only these lines, `<nonce>` being the exec's:

```
AICC-HASH <nonce> <state> <hex>   (the launcher, section 13)
AICC-HELLO <nonce> <json>         (serve)
AICC-RESULT <nonce> <json>        (every one-shot exec and fixed script)
```

Only the first `AICC-HASH` counts; a second one, or a hello with none before
it, fails the exec. Earlier output (banners, rc files) is discarded up to
64 KiB, then `no-hello`. A hello line is at most 4 KiB, a result line 1 MiB; a
zero exit with no result line is a failure.

**Frames.** After the hello: 4 bytes length of the rest (unsigned, big-endian),
1 byte kind (0 = JSON control, 1 = raw bytes), 4 bytes channel id (0 =
control), then the payload. The reader refuses an oversize length before it
allocates. Hard limits: JSON 1 MiB helper to app and 16 MiB app to helper (a
tool result can carry a screenshot); raw 64 KiB both ways; JSON depth 32.

## 7 Handshake and versions

The hello carries `proto` (versions spoken), `helper` (version and `sha256`,
information only), `os`, `arch`, `caps`, and `session`: its `sid` and a state.
From helper 0.7.1 a holder's hello also carries `cpus`, a whole number from 1
to 4096: the processors its process may run on, which the app shows CPU figures
as shares of. It is left out where the system does not say, a helper before it
sends none, and an app before it ignores it; a `cpus` that is anything else is
taken as none.
A hello with another `sid` or a broken schema fails as `no-hello`; unknown
hello fields are ignored. The app answers `hello.ack` `{proto, caps}`. States:

| State | When | What the app does |
| --- | --- | --- |
| `new`; `live` (R9) | no folder yet; a `held` session whose holder answers | starts it; attaches |
| `unmanaged` | a folder on this machine and boot, not ended, whose spec `mode` is `external` or absent, or any spec while the running app predates holders (a rollback); the old path keeps the CLI. On an app that speaks holders a `held` spec is never `unmanaged` | keeps it, never offers resume, never removes it; it leaves this state only through a new boot, a confirmed end (see `stale`; never a closed tab or detach) or a user action (tests: ADR R6, R9) |
| `stale` | this machine identity and a new boot (another boot id, begun after the session started); or a confirmed end, the CLI's stopped state shown by section 13's pid and start-time test, never a result line alone (for an `unmanaged` session the app's end is the old path's own kill plus `session.end`; a no-op `end` is not an end); or, from R9, a `held` spec with no holder answering, the `holder` lock free and the CLI provably stopped (section 13's test on its recorded pid and start time): each beats `unmanaged` | offers remote resume (section 8), then removes the folder only if its own record holds it |
| `orphaned` (R9) | a `held` spec on this machine and boot whose holder does not answer, not `stale`: the `holder` lock is held or cannot be tested, or the CLI's record shows it live, is missing or cannot be read (a CLI can outlive its holder by ignoring hangup) | keeps it; never offers resume, never starts a holder over it, never removes it; offers "reattach or end": reattach asks the holder again and repeats the test (a stopped CLI makes it `stale`); end is the confirmed end above |
| `elsewhere`; `unknown` | another machine identity, or a boot begun before the session; no identity | never ended or removed by the app, and `end` refuses them; section 13 gives them an exit for removal |

**Mismatch.** No common version: `proto-mismatch`, close, the device waits for
the user (never a re-provision on a host's version list). An older helper gets
no new session until re-provisioned; a newer one, the highest common version.
**Frozen core** (never changes within version 1): the hello (`proto`,
`helper`, `session`), the hash line, the `serve` and `attach` command lines and
every `core` message in section 8. The `list` and `end` command lines, results
and the removal script never change in any version; relay-to-holder messages
and session folder files carry their own format version, frozen likewise.

**Rules for change.** New messages or fields only behind a new capability;
changing or removing a message or the frame layout makes version 2. The app
speaks the current and previous version, keeping N-1 until no session begun on
it can still be within its maximum lifetime. New sessions start only on the
bundled helper (the manifest holds every released hash); a live one keeps the
helper folder its spec names, and a fixed script removes an old helper folder
only when `list` shows no live session naming it.

## 8 Messages

Every control message is a JSON object with a type `t`. Requests carry an
`id`; a reply carries `re`; events carry a `seq` (section 9).

| Type | Sent by | Reply | Fields and purpose | Cap, step |
| --- | --- | --- | --- | --- |
| `hello.ack`; `ping` / `pong` | app; either | none; `pong` | chosen version and capabilities; heartbeat | core, R6 |
| `error` | either | none | `{re?, code, text}`, text at most 512 characters | core, R6 |
| `probe` | app | `probe.report` | what the host has (below) | core, R6 |
| `session.attach` | app | `session.attached` | `{id, since_seq}`; reply `{re, ring_start, ring_end}` | core, R6 |
| `session.end` | app | `session.ended` | stop this session (TERM, KILL after 5 s); its folder goes only once the CLI's stopped state is shown (section 7) | core, R6 |
| `session.list` | app | `session.list.result` | up to 256 `{sid, state, helper, mode, started}`, this `did` only | core, R6 |
| `status`; `event` | helper | event | `{seq, payload}`, one statusline update; `{seq, kind, payload}`, one hook event | `status`, R6; `hooks`, R7 (not the local `hooks` of section 15) |
| `session.prepare` | app | `session.prepared` | `{id, files, edits, env, argv, cwd, mode}`; one result per file and edit | `hooks`, R7 |
| `file.put` | app | `file.stored` | one picture into the session's `paste/` (below); from 2.1.3-beta.21 on the session's one connection, by section 15's rules (ADR-032) | `paste`, section 15 (the `files` of R7 was not built) |
| `mcp.open`, `mcp`, `mcp.close` | helper (`mcp` either) | none | `{stream}`; `mcp` adds one JSON-RPC `message` | `mcp`, R8 |
| `session.start`; `session.detach` | app | `session.started`; `session.detached` | `{id, cols, rows}`, reply `{re, pid}`; close relays, keep the session | `held`, R9 |
| `session.exit` | helper | event | `{seq, code, signal}` | `held`, R9 |
| `sudo.ask` | helper | `sudo.answer` / `sudo.decline` | `{id, layer}`; answer `{re, secret}` | `sudo`, R11 (not built: what was built from 2.1.3-beta.26 is section 15's `sudo` capability) |

**Sessions come from the connection** (R6, through R8, and after). No
host-to-app message carries a session id the app acts on; each side channel
serves the one session it was opened for, and `session.end` ends that one. A
session found by `session.list` is ended by a one-shot `end`.

**What the helper may ask and run.** Its requests (`sudo.ask`, `mcp`) are
questions the app may refuse; none makes the app run, open or write anything.
It starts only its spec's `argv`, on `session.start`; from 2.1.3-beta.21 also
the `argv` of a `run` exec the app started (section 4) and, in the clipboard
stand-in, the real tool its script names (section 15); and from helper 0.6.0
(2.1.3-beta.43) one more fixed line the app declared at the launch, on
`reading.run`, which carries no argument and returns no output (section 15,
the limits reading). No general exec or file-read request exists. `argv[0]` is a CLI path from the probe report or login
shell; `cwd` is absolute; `env` names come from the provider's fixed list, none
secret-named (section 2); `files` go only into the session folder by declared
names; `edits` name rows of the closed list below; `mode` is `external` or `held`.

**A plain terminal's launch, and the post-connect command before it** (ADR-030
protocol change 10 in part, D20; from 2.1.3-beta.26). A Terminal
only tab or a partner terminal through the helper is one `term.launch`
(section 15) with no new message, field or capability: the holder sees an
ordinary launch. Its `argv` is the host user's login shell from the machine's
Check, `[<shell>, '-il']` for one of the sh family (bash, zsh, sh, dash, ksh,
mksh, ash or yash, by its name, `machines.ts` `shellIsSh`) and
`[<shell>, '-l']` for any other; its `cwd` is the home folder, or for a
partner the config's remote folder there; its `env` is the host account's
variables, `LANG`, `TERM`, `COLORTERM` and the light or dark scheme (`COLORFGBG`)
(`remotePlainLaunchSpec`, `src/main/remote-helper/session.ts`). A partner's
launch that the holder answers `io` (its folder is not there, say) is sent
once more with `cwd` the home folder, and the tab says so in one line, as the
usual path's failed `cd` left it at home; any other launch that fails is the
tab's end. A Terminal only tab's saved post-connect command runs first, as a
pre-launch step in that same terminal. On an sh-family login shell
`argv` is `[<shell>, '-il', '-c', <wrapper>, <shell>]`, where the wrapper is
the app's fixed text (`POST_CONNECT_WRAPPER`; for a login shell outside the sh
family, from 2.1.3-beta.39, see below):

```
aicc_post_connect=$AICC_POST_CONNECT; unset AICC_POST_CONNECT; case $- in *a*) aicc_sudo_a=1; set +a ;; *) aicc_sudo_a= ;; esac; aicc_sudo=${AICC_SUDO_TOKEN-}; aicc_sudo_store=${AICC_SUDO_STORE-}; aicc_sudo_sid=${AICC_SUDO_SESSION-}; aicc_sudo_pass=${AICC_SUDO_ASKPASS-}; unset AICC_SUDO_TOKEN AICC_SUDO_STORE AICC_SUDO_SESSION AICC_SUDO_ASKPASS; case $aicc_sudo in '') ;; *) unalias sudo 2>/dev/null; eval 'sudo() ( case ${#}:${1-} in 1:-k|1:-K|1:-V|1:-h|1:--reset-timestamp|1:--remove-timestamp|1:--version|1:--help) command sudo "$@" ;; *) AICC_SUDO_TOKEN=$aicc_sudo; AICC_SUDO_STORE=$aicc_sudo_store; AICC_SUDO_SESSION=$aicc_sudo_sid; SUDO_ASKPASS=$aicc_sudo_pass; export AICC_SUDO_TOKEN AICC_SUDO_STORE AICC_SUDO_SESSION SUDO_ASKPASS; unset AICC_ASKPASS_TOKEN AICC_ASKPASS_ENDPOINT; command sudo -A "$@" ;; esac; )' ;; esac; case $aicc_sudo_a in 1) set -a ;; esac; unset aicc_sudo_a; if [ -n "${BASH_VERSION-}" ] && ! shopt -oq posix; then trap '[ -z "${aicc_sudo-}" ] || unset -f sudo; unset aicc_post_connect aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass; if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout; fi; exec "$0" -i' EXIT; trap 'trap - EXIT; exit 129' HUP; eval 'exit() { set -- "${1-$?}"; trap - EXIT; builtin exit "$1"; }; logout() { set -- "${1-$?}"; trap - EXIT; builtin logout "$1"; }'; else trap '[ -z "${aicc_sudo-}" ] || unset -f sudo; unset aicc_post_connect aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass; if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout; fi; exec "$0" -i' INT; fi; eval "$aicc_post_connect"; trap - INT EXIT HUP; [ -z "${aicc_sudo-}" ] || unset -f sudo; unset aicc_post_connect aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass; if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout; fi; exec "$0" -i
```

The command is the user's own saved text. It is carried in the launch's `env`
as `AICC_POST_CONNECT`, never in `argv` (another user of the machine can read
a process's arguments, not its environment) and never in a log line; the
wrapper unsets the variable before the command runs, runs it after the rc
files as the usual path's typed line runs at the prompt, and then starts the
user's shell again as an interactive shell in its place (`exec "$0" -i`), also
when Ctrl-C stops the command anywhere in it, a loop included (the stop guard,
set only while the command runs: on bash outside its POSIX mode an EXIT trap,
which its `-c` path runs after Ctrl-C, with `exit`, `logout` and the
helper's hangup passing by it; on any other sh-family shell a trap on INT).
`exit` in the command ends the terminal with its
status, as it ends the usual path's connection. On bash the wrapper's own
functions (`exit` and `logout`) are forgotten before the shell takes its
place (`forgetOnBash`): bash exports a function under an rc file's `set -a`
(in its POSIX mode too), and they would reach the shell after the command
and every bash started from it. A command on a
login shell outside the sh family (2.1.3-beta.39, lane LEG39, PR 2; until then it
kept the usual SSH path, the reason `postCommandShell`) goes through the helper
too, by the kind of that shell, read from its own file name
(`loginShellKind`, `src/main/remote-helper/route.ts`): `fish`, `csh` and `tcsh`
have a wrapper each, and any other (nu, xonsh, a PowerShell on Linux, rc) runs
the command through the machine's `/bin/sh`. A fish or csh login shell runs only
the command, in its own syntax, and hands its status to the machine's sh; the
launch is `[<shell>, '-il', '-c', FISH_POST_CONNECT]` for fish and
`[<shell>, '-ic', CSH_POST_CONNECT]` for csh and tcsh (the csh family takes `-l`
only alone), in the folder the launch gives it (the session's folder for a Terminal
only tab, the home folder for a CLI tab):

```
function aicc_stop --on-signal INT; exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh 130; end; eval "set -e AICC_POST_CONNECT; $AICC_POST_CONNECT"; exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh $status
```

```
set aicc_command = $AICC_POST_CONNECT:q; unsetenv AICC_POST_CONNECT; eval $aicc_command:q; exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh $status
```

The wrapper's text is the same for every command and holds nothing of it. The
command is in `AICC_POST_CONNECT` as for every shell, erased before it runs (by
the same `eval` in fish; csh takes it into a shell variable of its own by `:q`,
one word with its newlines kept, because csh refuses a newline from a variable
inside double quotes, and unsets the environment variable before the `eval`); the text the machine's sh runs next (`AICC_POST_CONNECT_TAIL`,
`LOGIN_PLAIN_TAIL` here) and what it starts from (`AICC_POST_CONNECT_HAND`: the
login shell, in single-quoted words as the CLI wrapper keeps its arguments) are
in the launch's environment too, so no fish or csh quoting is ever in play:

```
aicc_hand=$AICC_POST_CONNECT_HAND; unset AICC_POST_CONNECT_TAIL AICC_POST_CONNECT_HAND; eval "set -- $aicc_hand"; unset aicc_hand; exec "$1" -i
```

It starts the login shell again, interactive, in the folder and with the
environment the command left (`set -gx` in fish, `setenv` in csh), whatever the
command's status was, as the sh family's wrapper does. `exit` in the command ends
the terminal with its status. A Ctrl-C while the command runs, as measured on a
pseudo-terminal in CI (the holder starts every tab on one, so the login shell has job
control; run 49935139599): fish would end its whole `-c` text (status 130, the tab
ends with no line and no shell), so its text begins with a function on the signal,
`function aicc_stop --on-signal INT`, which hands the tail status 130 (a handler on the
`fish_exit` event did not run on that stop); tcsh and a Mac's csh end the command only,
so the tail runs with status 1 and its line says the command failed (exit status 1);
Debian's own csh package (the Berkeley csh) ends the whole `-c` text, as it does for any
builtin of the shell that fails in the command (a `cd` to a missing folder, an
undefined variable): its own message, status 1, and no line and no
shell. That last case is named in the known issues, with the way through (the command
as a call to `sh`, or tcsh or fish as the login shell). Any other login shell outside the sh family is
`['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_WRAPPER, <shell>]`: the sh family's
wrapper text with the one change that the shell is started again with `-l`, the
flag a plain terminal starts it with (`-i` is the sh family's), and the command
is read as sh text. A sudo password saved for the command is answered for that
kind only, not for fish or csh (their command does not run in sh: its sudo asks
in the terminal). From
2.1.3-beta.26 a sudo password saved for the command no longer
kept the tab off the helper (the usual path, deleted in 2.1.3-beta.40): its sudo is answered through the helper (below), and a Terminal only tab whose
config runs in a container entered the container after the command until
2.1.3-beta.39; it is now the container's login shell, with the helper placed in
the container (section 14). Not built yet: change 10's
"shown on the consent screen" (the command is not shown before it runs;
the usual path, deleted in 2.1.3-beta.40, did not show it either); it goes with the pre-stable adversarial pass on the session helper.

**A CLI tab's post-connect command, as a pre-launch step** (ADR-030 D8;
from 2.1.3-beta.26). A Claude Code or Codex tab through the
helper whose config has a post-connect command is one `term.launch` too, with
no new message, field or capability. Its `argv` is
`[<shell>, '-il', '-c', <wrapper>, <shell>, <session folder>, <stand-in
folder or empty>, <the CLI's name>, <program>, <arguments>...]`, where the
program and its arguments are the CLI's launch exactly as without the
command, and the wrapper is the app's fixed text (`POST_CONNECT_CLI_WRAPPER`):

```
aicc_post_connect=$AICC_POST_CONNECT; unset AICC_POST_CONNECT; case $- in *a*) aicc_sudo_a=1; set +a ;; *) aicc_sudo_a= ;; esac; aicc_sudo=${AICC_SUDO_TOKEN-}; aicc_sudo_store=${AICC_SUDO_STORE-}; aicc_sudo_sid=${AICC_SUDO_SESSION-}; aicc_sudo_pass=${AICC_SUDO_ASKPASS-}; unset AICC_SUDO_TOKEN AICC_SUDO_STORE AICC_SUDO_SESSION AICC_SUDO_ASKPASS; case $aicc_sudo in '') ;; *) unalias sudo 2>/dev/null; eval 'sudo() ( case ${#}:${1-} in 1:-k|1:-K|1:-V|1:-h|1:--reset-timestamp|1:--remove-timestamp|1:--version|1:--help) command sudo "$@" ;; *) AICC_SUDO_TOKEN=$aicc_sudo; AICC_SUDO_STORE=$aicc_sudo_store; AICC_SUDO_SESSION=$aicc_sudo_sid; SUDO_ASKPASS=$aicc_sudo_pass; export AICC_SUDO_TOKEN AICC_SUDO_STORE AICC_SUDO_SESSION SUDO_ASKPASS; unset AICC_ASKPASS_TOKEN AICC_ASKPASS_ENDPOINT; command sudo -A "$@" ;; esac; )' ;; esac; case $aicc_sudo_a in 1) set -a ;; esac; unset aicc_sudo_a; aicc_sh=$0; aicc_dir=$1; aicc_bin=$2; aicc_cli=$3; shift 3; aicc_exec=; for aicc_a in "$@"; do aicc_q=; while :; do case $aicc_a in *\'*) aicc_q=$aicc_q${aicc_a%%\'*}"'\''"; aicc_a=${aicc_a#*\'} ;; *) aicc_q=$aicc_q$aicc_a; break ;; esac; done; aicc_exec="$aicc_exec '$aicc_q'"; done; unset aicc_a aicc_q; set --; aicc_plain() { printf '\r\n[%s, so %s was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.%s]\r\n' "$1" "$aicc_cli" "${2-}"; set -- "$aicc_sh"; [ -z "${aicc_sudo-}" ] || unset -f sudo; unset aicc_post_connect aicc_status aicc_sh aicc_dir aicc_bin aicc_cli aicc_exec aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass; if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout aicc_plain; fi; exec "$1" -i; }; if [ -n "${BASH_VERSION-}" ] && ! shopt -oq posix; then trap 'aicc_plain "The post-connect command was stopped"' EXIT; trap 'trap - EXIT; exit 129' HUP; eval 'exit() { set -- "${1-$?}"; trap - EXIT; builtin exit "$1"; }; logout() { set -- "${1-$?}"; trap - EXIT; builtin logout "$1"; }'; else trap 'aicc_plain "The post-connect command was stopped"' INT; fi; eval "$aicc_post_connect"; aicc_status=$?; trap - INT EXIT HUP; [ -z "${aicc_sudo-}" ] || unset -f sudo; case $aicc_status in 0) ;; 130) aicc_plain "The post-connect command was stopped" ;; *) aicc_plain "The post-connect command failed (exit status $aicc_status)" " If the command can fail for a harmless reason, end it with ; true in the config's After connecting, run, and $aicc_cli starts anyway." ;; esac; cd -- "$aicc_dir" || aicc_plain "The session's folder could not be opened" " If the folder is missing, make it here first."; case $aicc_bin in '') ;; *) if [ -d "$aicc_bin" ] && [ ! -L "$aicc_bin" ]; then PATH="$aicc_bin${PATH:+:$PATH}"; export PATH; fi ;; esac; eval "set -- $aicc_exec"; unset aicc_post_connect aicc_status aicc_sh aicc_dir aicc_bin aicc_cli aicc_exec aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass; if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout aicc_plain; fi; exec "$@"
```

Its `cwd` is the home folder, where the usual path types the command at the
login shell's first prompt; its `env` is the CLI's, with the command as
`AICC_POST_CONNECT` (never in `argv`, never in a log line), unset before the
command runs. The wrapper keeps its own arguments in variables of its own (the
CLI's program and arguments as one string of single-quoted words, a `'` in one
written `'\''`) and clears them (`set --`) before the command runs, so the
command, and a script it sources with no arguments of its own, sees no
positional parameters, as at the usual path's prompt; the CLI's are given back
(`eval "set -- $aicc_exec"`) only after it. After the command it goes to the
session's folder, as the usual path's setup line does after the command, so
the CLI starts there with what the command exported, the clipboard stand-in's
folder first on `PATH` after anything the command put there, and none of the
wrapper's variables (nor, on bash, its functions). Where the CLI cannot start
after it (the command failed, Ctrl-C stopped it, by the same stop guard as
above, or the folder could not be opened), the tab says why in one line and
the user's shell, interactive, takes its place at once (D8 offers "Open a
plain shell" after the error; there is no button to press). A failed
command's line also says to end the command with `; true` when it can fail
for a harmless reason, because Restart runs it again, where the usual path
asks whether to launch anyway. `exit` in the command ends the tab with its
status. A command the app reads as opening a shell or a session of its own
(`src/shared/post-connect-shape.ts`: su, sudo -i, ssh on, a tmux attach, a
container's or a development environment's shell, `exec` of a program; `exec` with only
redirections, as `exec >>log 2>&1`, is a step, but not with a named descriptor or a here-string,
`exec {fd}>log` or `exec <<< a`, which dash does not run), which the CLI would
wait behind until that shell ends, is no step: from 2.1.3-beta.39 (lane LEG39,
PR 4) it is the **opens wrapper's** (below) if it ends in a shell of the closed
table, and refused (`postCommandOpens`, Opens a shell) otherwise. The table's
rewrite is sh text, so it is carried only where an sh runs the command: the sh
family's login shell, and any other login shell outside it that is not fish or
csh (the machine's own sh, as below). Fish and the csh family read the command
as their own text and have no wrapper that gives the CLI to a shell it opens, so
a shell of the table is refused there too (`postCommandOpensOn`).

A command on a login shell outside the sh family (2.1.3-beta.39, lane LEG39, PR 2)
runs through the helper too, with the forms of a Terminal only tab above: fish
`[<shell>, '-il', '-c', FISH_POST_CONNECT]`, csh and tcsh
`[<shell>, '-ic', CSH_POST_CONNECT]`, in the home folder, the command in
`AICC_POST_CONNECT`, and in the environment the tail the machine's sh runs after it
(`AICC_POST_CONNECT_TAIL`, `LOGIN_CLI_TAIL`) and the hand-over it starts from
(`AICC_POST_CONNECT_HAND`: the login shell, the session's folder, the stand-in's
folder or empty, the CLI's name, its program and its arguments, each in single quotes, a
`'` in one written `'\''`). The tail is the sh wrapper's own ending, with the command's
status as its first argument:

```
aicc_status=$1; aicc_hand=$AICC_POST_CONNECT_HAND; unset AICC_POST_CONNECT_TAIL AICC_POST_CONNECT_HAND; eval "set -- $aicc_hand"; unset aicc_hand; aicc_sh=$1; aicc_dir=$2; aicc_bin=$3; aicc_cli=$4; shift 4; aicc_exec=; for aicc_a in "$@"; do aicc_q=; while :; do case $aicc_a in *\'*) aicc_q=$aicc_q${aicc_a%%\'*}"'\''"; aicc_a=${aicc_a#*\'} ;; *) aicc_q=$aicc_q$aicc_a; break ;; esac; done; aicc_exec="$aicc_exec '$aicc_q'"; done; unset aicc_a aicc_q; set --; aicc_plain() { printf '\r\n[%s, so %s was not started. This is a plain shell on the machine: type exit to close the tab, or Restart it to try again.%s]\r\n' "$1" "$aicc_cli" "${2-}"; set -- "$aicc_sh"; [ -z "${aicc_sudo-}" ] || unset -f sudo; unset aicc_post_connect aicc_status aicc_sh aicc_dir aicc_bin aicc_cli aicc_exec aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass; if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout aicc_plain; fi; exec "$1" -i; }; case $aicc_status in 0) ;; 130) aicc_plain "The post-connect command was stopped" ;; *) aicc_plain "The post-connect command failed (exit status $aicc_status)" " If the command can fail for a harmless reason, end it with ; true in the config's After connecting, run, and $aicc_cli starts anyway." ;; esac; cd -- "$aicc_dir" || aicc_plain "The session's folder could not be opened" " If the folder is missing, make it here first."; case $aicc_bin in '') ;; *) if [ -d "$aicc_bin" ] && [ ! -L "$aicc_bin" ]; then PATH="$aicc_bin${PATH:+:$PATH}"; export PATH; fi ;; esac; eval "set -- $aicc_exec"; unset aicc_post_connect aicc_status aicc_sh aicc_dir aicc_bin aicc_cli aicc_exec aicc_sudo aicc_sudo_store aicc_sudo_sid aicc_sudo_pass; if [ -n "${BASH_VERSION-}" ]; then unset -f exit logout aicc_plain; fi; exec "$@"
```

On status 0 it goes to the session's folder, puts the stand-in first on `PATH`
after anything the command put there, and starts the CLI in its place with what
the command exported and none of its shell-only variables; otherwise it says why
in one line and starts the login shell interactive (`-i`), as the sh wrapper
does. Any other login shell outside the sh family is
`['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_CLI_WRAPPER, <shell>, ...]`: the CLI
wrapper above with the fallback shell started by `-l`. A tab that is attached
under tmux runs none of these (the re-attach is its step, section 15's tmux
form). The known issues name what is not as the sh family has it: a fish or csh
command's sudo asks in the terminal (no saved password is answered there, and no
token is made or secret kept for that start), and on Debian's own csh package a
failing builtin or a Ctrl-C ends the tab. One more is recorded here only: the
command's own children see the tail's two variables for as long as it runs (the
tail's fixed text and the CLI's program and arguments, never a secret). Two
deviations from D8's text: "the folder carries over" holds for the variables the
command exports, not for its folder, because the usual path's setup line
also goes to the session's folder after the command; and the plain shell is
opened, not offered (ADR-030, the D8 note of 2026-12-02).

**A post-connect command that opens a shell** (from 2.1.3-beta.39, lane LEG39, PR 4).
A CLI tab's command that ends in a shell of the same user on the same machine
of a closed table (`nix develop`, `nix-shell`, `poetry shell`, `pipenv shell`,
`scl enable <collections> bash`, a plain `bash`, `zsh` or `sh`, alone or with
`-l` or `--login`) has the CLI made that shell's own command, so it runs inside
the shell as the usual path typed it in. `postCommandOpensRewrite`
(`src/shared/post-connect-shape.ts`) reads the LAST simple command of the text,
which must be the only one that opens a shell, with nothing after it but blanks,
`;` and a comment (read in one pass: a run of `#` cannot make it slow), no
redirection and no pipe into it, the program by its own name (not through `env`,
`exec`, `sudo`, `command`, `time`, `nohup` or a path), and not one the command can
skip: after a `||`, or after a test (`[`, `[[`, `test`, `command`, `type`, `which`,
`hash`, `false`, the programs whose status says "not found" and nothing else, `grep`,
`egrep`, `fgrep`, `pgrep`, `pidof`, `getent` and `cmp`, read past `time`, `builtin`, `nohup`,
`nice`, `env`, `ssh-agent`, `sudo` and `doas`, so `time [ -f x ]` and `sudo test -f /x`
are tests, past a redirection written before the program too, so `2>/dev/null [ -f x ]`
and `>/dev/null 2>&1 command -v nix` are tests (a here-string `<<<` and a named descriptor `{fd}>` count as
redirections: `<<< a grep -q a && bash` and `{fd}>/dev/null [ -f x ] && bash` are refused), or `((`, an arithmetic test, whatever
opening brackets follow it, but not the `$((` of an expansion, whatever bracket follows
its two: `echo $(((1+2)*3)) && bash` is rewritten) with `&&`, anywhere back along its list,
where the shell would not open, the CLI would not start, and nothing would say why.
That check fails closed: the list is read right to left with the brackets of a
substitution, a `( )` and a `{ }` group counted, so a `;` or a newline INSIDE one
does not end it (`[ $(uname) = Linux ] && bash`, ``test `hostname` = a && nix develop``,
`[[ ( -f x ) ]] && bash` are refused; a group's closing brace counts whether or not a
redirection follows it, written apart or against the brace, so
`{ command -v nix; } >/dev/null 2>&1 && nix develop` and `{ [ -f x ]; }>/dev/null && bash`
are refused too), a `&>` or `&>>` is a redirection and `|&` a pipe
(`command -v nix &>/dev/null && nix develop` is refused), a newline right after `&&`
or `||` (blanks and comments between) or after a backslash goes on with the same
list, and only a `;`, a newline that ends a line or a lone `&` at the list's own
level ends it. It rewrites that
command: `nix develop ... -c sh -c <start>`, `nix-shell ... --run <start>`,
`poetry run sh -c <start>` (`pipenv` too), `scl enable <collections> <start>` (the
user's `--`, where they wrote one, is dropped: with no `--` scl takes the last word
as the command and runs a lone word as written, in every version read, while after
a `--` it joins the words by one of THREE rules that quote nothing or quote every
word, the 1.x line with bare spaces, 20130529 to 20140815 (RHEL 7's package) with
EVERY word in double quotes, the first too, and 2.0.x with the first bare and each
later one in double quotes; so the start is ONE word and both spellings become
`scl enable <collections> '<start>'`), `bash -lc <start>`. The `<start>` is single-quoted text: `cd -- <folder> || exit 1`,
`export` of the launch's own variables (the provider's and the terminal's, each value
in single quotes; a shell that clears its environment, `nix-shell --pure` or
`nix develop -i`, would otherwise give the CLI none of them, an account's folder
included; not `HOME`, `USER`, `LOGNAME`, `SHELL` or `PATH`, which the shell owns; a
name a shell cannot set is refused at the launch), the account's `LANG`, `TERM` and
`COLORTERM` set only where the shell has none (`[ -n "${LANG-}" ] || LANG=...`, and
for `TERM` `case ${TERM-} in ''|dumb) TERM=... ;; esac`: bash gives itself
`TERM=dumb` where its environment has none, as it has in `nix develop -i`, which drops
`TERM`, so `dumb` reads as none too; then `export LANG TERM COLORTERM`), so what the user's own command exported before the
shell, as `export LANG=de_DE.UTF-8 && nix develop`, is the value the CLI gets, as it
is on the step path, the clipboard stand-in's folder first on `PATH` where there is one, and
`exec` of the CLI's program and arguments, each in single quotes. The holder's own
`WAYLAND_DISPLAY` and `DBUS_SESSION_BUS_ADDRESS` (the socket Codex reads a picture
from) are set on the login shell's process by the holder and cannot be carried: a
shell that clears its environment drops them. The login shell's `-c` text is the
fixed `POST_CONNECT_OPENS_WRAPPER` (`src/main/remote-helper/session.ts`): the
rewritten command from `AICC_POST_CONNECT` (unset first), `SUDO_STEP`, the stop
guard with an rc file's `set -a` off while its functions are made, `eval` of the
command with no positional parameters, then `exit` with its status. Nothing
starts after the command, so the CLI's status is the tab's, a failed command
ends the tab with its status, and Ctrl-C ends it with 130. Any other command that
opens a shell is refused, in the route (`postCommandOpens`, class `refused`,
Opens a shell, Edit config) and again at the launch. A Windows machine's are all
refused: the table is the POSIX shells'. A tab whose session an earlier build left
under tmux (`tmux` in the route) is attached to first, whatever the command: the
attach step never runs it, so the route does not refuse it and the launch reads none.

The pair with a login shell outside the sh family (LEG39 PR 2 with PR 4): the shell
kind decides which wrapper carries a command that opens a shell. The sh family's
login shell runs the opens wrapper as `[<shell>, '-il', '-c', POST_CONNECT_OPENS_WRAPPER,
<shell>, ...]`; any other login shell that is not fish or csh (nu, xonsh, a PowerShell
on Linux, rc) runs it through the machine's own sh, `['/bin/sh', '-il', '-c',
POST_CONNECT_OPENS_WRAPPER, <shell>, ...]`, as PR 2 runs the command as sh text there,
and never starts that login shell; fish, csh and tcsh refuse every command that opens
a shell, a shell of the table too (`postCommandOpens`, Opens a shell, Edit config, in
the route and at the launch, one decision, `postCommandOpensOn`), because the rewrite
is sh text and neither has a wrapper that hands the CLI to the shell a command opens.
A command that opens no shell keeps PR 2's wrappers on every kind.

**What the start text is, and is not** (ADR-009 note, 2.1.3-beta.39). The command
BEFORE the rewrite stays in `AICC_POST_CONNECT`, never an argument. The REWRITTEN
command carries the start text as an argument of the process it opens: `bash -lc
'<start>'`, `nix develop -c sh -c '<start>'`, `nix-shell --run '<start>'`,
`poetry run sh -c '<start>'`, `scl enable <collections> '<start>'`, so the machine's
process list shows it to the machine's other users for as long as that process lives
(with scl 1.x, the whole session). Today's values in it are paths, switches and ids
(the session's folder, the account's folder, the terminal's colours, the locale, the
CLI's own flags), never a credential. No secret may be added to the variables a launch
sets without moving it out of this text first.

**Sudo in a post-connect command** (ADR-030 parity row Containers and sudo;
from 2.1.3-beta.26; a Terminal only tab's container, which this section once
covered, is section 14's since 2.1.3-beta.39).
Both wrappers above begin with the same fixed step (`SUDO_STEP`,
`src/main/remote-helper/session.ts`). When the tab's config saves a sudo
password that can be passed on (1 to 1024 bytes, no NUL, CR or LF) and it has
a post-connect command, its launch's `env` carries, beside
`AICC_POST_CONNECT`, `AICC_SUDO_TOKEN` (64 lower-case hex, new at each start),
`AICC_SUDO_STORE` and `AICC_SUDO_SESSION` (the session's store and id) and
`AICC_SUDO_ASKPASS` (the helper's path), never the password. The step turns an
rc file's `set -a` off while it reads them into its own variables, unsets
them, and puts `set -a` back. With a token it defines, for the command only,
a `sudo` function (an alias named `sudo` is dropped first) that runs `command
sudo -A "$@"` in a subshell with the token, store and session exported and
`SUDO_ASKPASS` set to the helper, so only that sudo is given them. The
subshell unsets the app's ssh askpass variables (`AICC_ASKPASS_TOKEN`,
`AICC_ASKPASS_ENDPOINT`) before that sudo runs: an ssh config's `SendEnv`
and the machine's `AcceptEnv` could carry them to the login shell, and the
helper reads its askpass mode before its asker mode.
A form of sudo's that asks for no password, alone (`-k`,
`-K`, `-V`, `-h`, and their long names), runs as typed, with no `-A` and none
of the step's variables: sudo-rs (Ubuntu's sudo from 25.10) refuses each
beside `-A`. After the command the function is
forgotten and the step's variables are unset, on every way out, before the
CLI or the shell takes its place. With no token the step changes nothing,
and sudo asks in the terminal, as before.

sudo runs its askpass, the helper, with its prompt as its arguments. With
`AICC_SUDO_TOKEN` set and a first argument that is none of the helper's
commands, the helper is in its asker mode (`helper/src/sudo.rs`): it reads
the session's record from the store, connects to its holder, acks
`["core","sudo"]` (no `local`), and sends `sudo.ask` with the token and the
prompt (control characters dropped, cut to 256 bytes). It asks again every
250 ms while the holder answers `not-connected` (the app attaches after the
launch), for at most 30 s. On `sudo.answered` it writes the password and a
line end to sudo and exits 0. On a decline, any other answer, a holder that
does not offer `sudo`, or the 30 s, it asks in the terminal, as an askpass on
a terminal does: it opens `/dev/tty`, and when it is
in that terminal's foreground process group it writes sudo's prompt there,
reads one line with echo off (input typed before the prompt dropped), puts
the terminal's settings back, and writes the line and a line end to sudo
(exit 0). The prompt it writes is the one sudo gave it, so it reads as
sudo's own: `[sudo] password for <user>: ` from the original sudo,
`[sudo: authenticate] Password: ` from sudo-rs. A signal while it reads
(Ctrl-C, a hangup, Ctrl-Z) puts the terminal back and is raised again. With
no terminal to ask in it writes nothing and exits 1, so sudo is given no
password (the original sudo then stops asking). What is typed goes to sudo
only: never echoed, logged or sent to the holder. The holder's side is
section 15's sudo asks.

The app's side (`RemoteDriver.answerSudo`): a tab's connection acks `sudo`
only when its start made a sudo answer. It answers the first ask that carries
its launch's token (compared in constant time) with the saved password, once,
before its CLI's first hook event or status line and within 120 s of the
start, and declines every other ask. The password, the token and sudo's
prompt are never logged; the password goes over the session's own connection
only, never in a launch, an argument or a variable.

A tab whose config runs in a container is not entered by a command any more
(2.1.3-beta.39): the app places a helper in the container (section 14), so the
tab's shell is the container's own. A config with a post-connect command of its own beside its container (read
from its Runtime or named by a `containerRef`; 2.1.3-beta.39, lane CPC39) runs
that command on the machine first, as a one-shot step session of its own (kind
`away`, the machine's own login shell, no plan and no sudo answer; anchored
where logind ends a login's processes, as any tab's holder is) started through
the same helper as any session there, with the command's text in the step's
launch environment as every post-connect command is (never an argument; a file
for a Windows cmd.exe command that holds a percent sign, emptied once it ran),
and the tab enters the container only when the step ends with exit status 0.
Any other end, a status, Ctrl-C (130), an exit frame with no status or a lost
link, starts nothing in the container: the refusal `containerCommandFailed`
(Command failed, Retry) names how it ended, and a step that never started ends
the tab with the notice of its own start. The step's output is the tab's until
it ends, its typing, size and close are the step's, and it is the tab until it
ends (a command that opens a shell of its own, or ends with `exit 0`). The
saved sudo password is the engine's alone: the step has no token, no askpass
and no sudo variable, so a sudo in the command asks in the terminal, and what
the command exports does not reach the engine, which the machine's own
start-up files give instead (the ones a command run over ssh reads). When the
step's shell exits, the holder ends what the command left running in the step's
session (a hang-up, then a kill; on Windows the job), so a background process
does not live on into the container's phase. A legacy docker or podman exec line in the
command is the way in and is not run. A partner terminal never enters one. A Runtime the app does not compose (a
container name or folder it refuses, a Runtime of a kind it does not know) is
refused with its state. A container on a Windows machine takes the same route (2.1.3-beta.39, CON39 PR
4): the `windowsContainer` reason is gone, and (CPC39) the reason
`containerPostCommand` is gone with it, the NOT-YET list held three reasons
(`password`, `postCommandOpens`, `postCommandShell`), held two after LEG39 PR 2
(`password`, `postCommandOpens`) and holds one since LEG39 PR 4 (`password`:
`postCommandOpens` is class `refused`). A step on a login shell outside the sh family is
`[<shell>, '-il', '-c', FISH_STEP]` for fish and `[<shell>, '-ic', CSH_STEP]` for csh
and tcsh, the command read in that shell's syntax and the step ended with its
status, and `['/bin/sh', '-il', '-c', MACHINE_STEP_WRAPPER, <shell>]` for any other:

```
eval "set -e AICC_POST_CONNECT; $AICC_POST_CONNECT"; exit $status
```

```
set aicc_command = $AICC_POST_CONNECT:q; unsetenv AICC_POST_CONNECT; eval $aicc_command:q; exit $status
```

The Windows step forms
are the post-connect command's own, started as a one-shot session that ends
with the command's status: cmd.exe's one line (`(call )` first, so a command
that sets no status ends 0), its file for a command that holds a percent sign
(the command's lines, then `exit %errorlevel%`), Windows PowerShell's and
PowerShell 7's encoded script and Git Bash's wrapper. The `container` script
prints one more fixed fact, `mac` (1 where its own `uname -s` says Darwin, 0
elsewhere; a Windows machine's table says 0), from which a Mac's execs carry
the engine's folders, never from the system the record saved.

A config that saves a sudo password, whose own post-connect command calls no
sudo by that name (`callsSudoByName`, `src/shared/post-connect-shape.ts`: a simple command
whose first word, past assignments and reserved words, is `sudo`), goes through the
helper all the same (from 2.1.3-beta.38, `ROUTE_WHY.sudoNotByName`), and its sudo asks in the terminal;
until then it kept the usual SSH path, which typed the saved password at the first sudo prompt
whatever ran it, sudo-rs's `[sudo: authenticate] Password:` included. A Codex tab, and a
tab whose session the helper keeps, always went through the helper; their sudo asks in the terminal. A Terminal only tab
with no command of its own types nothing and goes through the helper either
way. A sign-in tab never runs the config's
command, so its route does not read it.

Not answered through the helper, so these ask in the terminal as typed: a
sudo the command does not call by that name in a command that also calls
one by name (one inside a script, or `/usr/bin/sudo`), `su`, `doas`, and
sudo typed later in the shell or the CLI. The ask after the one answer (a
wrong saved password, or a second sudo on a machine that asks again for
every one) is declined, and the asker asks in the terminal: type the
password there, as on the usual path.

- `probe.report`: OS, kernel, architecture, userland bitness and ARM version,
  login shell, home (section 1) and its filesystem type, the device and inode
  numbers of `$HOME` and `~/.aicc`, machine identity, boot id, the hash tool
  found, each CLI (name, absolute path, version), container engines, sudo
  mode, the names and ages of other `~/.aicc` entries (listed, never opened),
  self-test result (one validator, R3 included); a container's trust facts
  come from the host (section 14).
- `file.put` (ADR-032, from 2.1.3-beta.21) rides the session's one connection
  (section 15, capability `paste`), not a side channel: `{id, name, size,
  sha256}`, then `size` bytes as kind 1 frames on that connection's paste
  channel. `name` is `paste-<n>.png` or `paste-<n>.jpg`; only into `paste/`,
  20 MiB each, 100 MiB per session. `file.stored` is `{re, sha256}`: it
  carries no path, and nothing is pasted. The CLI reads the picture through its
  own clipboard paste, served by the stand-in (section 15). The full rules are
  section 15's; probe PH1 passed (ADR-032's probe table). Probe P4
  (attachment by a pasted path) is withdrawn.
- `mcp` goes to the Conductor MCP server as the side channel's session, under
  the remote allow-list (threat model 3.5), no local render root, inline
  content only. `sudo.ask` `layer` names the target.

**Payload allow-lists.** `status` and `event` payloads (at most 64 KiB) keep
only the fields the provider declares per kind, typed as number, label (at most
128 characters, cleaned as in section 12), remote path or remote CLI session
id; the decoder drops the rest first. A remote path is display text, never
opened, given to transcript, resume or usage code, or stored as a local path.
A remote CLI session id is a typed `{did, id}` (`id` a canonical lower-case
UUID, never starting with `-`) in remote-only fields, never read by local
transcript, resume, relocation, usage or canvas code, never a local map key.
**Remote resume** is its own path: the `{did, id}` goes only into that device's
`session.prepare` `argv` (before R7, the old path's remote launch line) as its
own word after the CLI's resume flag, and runs on the host. A fixture sends a
local conversation's id; no local resume or transcript code runs. Usage shows
under the device record's account. Version 1, Claude Code (R5 fixtures):
`status` keeps model id and name; context used, size and percentage; cost and
duration totals; CLI version; the remote CLI session id; remote paths `cwd`,
`transcript_path` and the workspace folders. `event` keeps hook name, the
remote CLI session id, notification text (a label of at most 1,024
characters) and tool name; prompts, tool inputs and results are dropped.
As built (2.1.3-beta.18, section 3.2; providers/claude/remote-launch.ts
CLAUDE_STATUS_KEEP and CLAUDE_HOOK_KEEP), `status` keeps `model.id`,
`model.display_name`, `context_window.used_percentage`,
`remaining_percentage`, `context_window_size` and
`current_usage.input_tokens`, `output_tokens`,
`cache_creation_input_tokens` and `cache_read_input_tokens`,
`cost.total_cost_usd`, `total_duration_ms`, `total_lines_added` and
`total_lines_removed`, `version`, `session_id`, `cwd`, `transcript_path`,
`workspace.current_dir` and `workspace.project_dir`, `session_name` (from
2.1.3-beta.34: the session's name, whose first 128 characters reach the tab as
`sessionName`, where a /rename there renames the tab), `effort.level` and
`fast_mode` (from 2.1.3-beta.42: the effort word, kept only as a short plain
lower-case word, a letter, then letters, digits, `_` or `-`, 32 characters at
most, so a level the app does not know yet passes on as the local status line
passes it on, and the fast mode, kept only as true or false, reach the tab as
`effortLevel` and `fastMode`), and `used_percentage`
and `resets_at` of `rate_limits.five_hour` and `rate_limits.seven_day`.
`event` keeps `hook_event_name`, `session_id`, `message`,
`notification_type`, `tool_name`, `transcript_path`, `agent_id`,
`agent_type` (whether the agent is a workflow's is all the window is told of
it), `effort.level`, `error`, `reason`, `error_type` and `source`. A kept value
is a string of at most 4,096 characters, a finite number or a boolean;
anything else is dropped. A status is delivered under the tab's own id,
never a session id from the payload. Its strings are then bounded at 256
characters (session-signals/status-post.ts STATUS_STRING_MAX). The kept `session_id`
reaches the tab only as `conversationId`, and only in Claude Code's own UUID
shape (providers/claude/remote-launch.ts claudeRemoteStatusLine); the tab's id
stays the id the status is delivered under. It is the key by which the
renderer's name pickup tells one conversation of the tab from the next (a
/clear or a /resume there starts another; renderer/lib/sessionNamePickup.ts),
held in that tab's own memory, at most 32 a run. So it is the one place in
this protocol a remote CLI session id is a local map key, as a display key only: never a
route, and nothing reads it for transcript, resume, relocation, usage or
canvas.

**Named edits (closed list, from R7).** One row: `claude-folder-trust` sets
`projects["<cwd>"].hasTrustDialogAccepted` to `true` in the CLI's config file
(`~/.claude.json`, or under `CLAUDE_CONFIG_DIR`) for exactly the `cwd` the user
chose, turning off the CLI's trust prompt there. The helper changes bytes only
inside that value (or inserts that key), writes a new file with the same mode,
and renames it over the old one only if that is unchanged just before (else
`io`; a writer in that last moment can still lose one update). A golden-file
test covers fake secrets, integers past 2^53, unicode escapes, key order, CRLF,
no final newline and a concurrent writer. The old value goes to `edits`.
ADR-029's probe P4 was named here to confirm file and key (its second half,
the folder-trust record); ADR-032 withdraws P4, and no probe has taken that
half over yet. A CLI flag, if one exists, replaces the row; a new row needs
its own adversarial pass.

| Error code | Meaning | Closes |
| --- | --- | --- |
| `bad-frame`; `unknown-type` | length over the limit or under 5, unknown kind, bad or too-deep JSON, raw bytes with no open transfer; a type the version and capabilities do not allow | yes |
| `proto-mismatch`, `no-hello`, `hash-mismatch`; `replaced` | sections 7, 6, 13; a newer connection of the same role took its slot (section 5) | yes |
| `bad-field`, `too-large` | a field breaks its schema; a size rule is broken | no (budget, section 12) |
| `busy`; `not-found`, `not-connected`, `denied`, `timeout`, `io`, `internal` | one already open, a budget full, or already started; as named | no |

## 9 Ids and ordering

Request ids are unique per connection (app even, helper odd); each request gets
one reply, its result or `error` with `re`. Each event takes its session's next
`seq` (until R9 from the `seq` file under a lock, then from the holder), which
survives reconnects. The spool keeps the last status and 50 other events;
`session.attach` replays those above `since_seq`, and the app drops a `seq` it
has seen; a gap is logged, and noted on the session if a hook event was lost.

## 10 Timeouts

| What | Limit | On expiry |
| --- | --- | --- |
| hello; a one-shot exec | 20 s; 60 s, from ssh start, paused while an askpass prompt is open | `no-hello`; ssh stopped, exec failed |
| the one-shot run mode (`run`, section 4; from 2.1.3-beta.21) | the review's own timeout (300 s default, at most 900 s, `src/main/review-request.ts:15`, `:20-21`, `:43`) plus 30 s, from ssh start: the exec's own `timeoutMs` (`src/main/remote-helper/ssh-exec.ts:285`), not the one-shot exec's 60 s (`EXEC_TIMEOUT_MS`, `:171`). The run mode itself ends the program at the review's own timeout after its start (`--timeout`) | ssh stopped, exec failed; the run mode ends the program's group (on Windows its job, at the next write that fails) when its standard output closes |
| a reply; `probe`, `session.prepare`, `session.start`, `session.end` | 10 s; 30 s | `timeout` |
| `file.put` (section 15) | 30 s between chunks; reply 10 s after the last | `timeout`, partial file removed |
| heartbeat; helper with no frame from the app | `ping` every 15 s; 60 s | no `pong` in 45 s: link dropped; the relay exits, the holder stays (from 2.1.3-beta.24 a clock holder on This computer stays past its away time while the app process that launched it, or last attached to it naming itself, runs, section 15's `appPid`, so a stalled app finds it and attaches again) |
| an MCP tool call | the tool's limit, at most 10 min; a codex_review, its timeout plus 90 s (the host read's 60 s, `src/main/remote-helper/ssh-exec.ts:171`, and the run's 30 s), at most 990 s. As built in 2.1.3-beta.21, neither the relay, the holder nor the app's tool stream limits a call: a codex_review on a machine is bounded by the host read's exec (60 s), its run's exec (its timeout plus 30 s) and the CLI's own MCP timeout, as a review here is | `timeout` to the CLI |
| `sudo.ask` waiting for the user | 120 s | askpass fails; sudo reports it |

## 11 A dropped connection

- The holder (from R9) keeps the CLI running. With no `serve`: `emit` spools,
  an MCP call gets `not-connected`, a `sudo.ask` fails at once.
- **Automatic reconnect** only after a link drop (no `pong` in 45 s, or ssh
  ending after a hello): `serve`, then `session.attach` with the last `seq`;
  back-off 1, 2, 4, 8, 16 s, 5 tries, 5 more on wake or network return; then
  it waits for the user. Never after an authentication failure, a prompt it may
  not answer (section 3), a host-key question or change, `hash-mismatch`,
  `proto-mismatch`, `replaced`, `bad-frame`, `unknown-type` or malformed
  input, nor for a one-time-code device. It is never a user-started launch.
- **Terminal reattach (R9).** From a 2 MiB output ring the holder replays
  what follows the offset the app attaches from: the byte after the last one
  it showed, or 0 for a terminal it takes over. When the ring no longer holds
  that offset, the holder answers from `ring_start` with `truncated` true
  (section 15, Attach). What
  the app on This computer does then (2.1.3-beta.12): it does not clear the
  view or reset the terminal. It holds the replay until it reaches
  `ring_end`, over a dropped connection too (the attach again, with no new
  gap, holds its own replay to its `ring_end`), and at most until the
  terminal ends or 2 s pass. A take-over on a holder that offers the screen
  reads (section 15) asks the holder's size before its attach (2.1.3-beta.13;
  from 2.1.3-beta.43 a take-over on another machine does too). Nothing waits
  for the tab to reach that size (until 2.1.3-beta.43 it waited up to 3 s): a
  tab at the holder's size has its replay shown as it comes, and one at
  another size has it written at the holder's size (2.1.3-beta.15). For that
  one the app keeps the replay, cut or whole, until it is all in (or the 2 s
  above pass), then tells the tab the holder's size and the replay's length
  just before the replay. The tab writes the replay at that size and is then
  fitted to its own, and the holder hears the tab's size only after that fit,
  or 3 s after the replay if the tab gives none. A replay that turns out to
  have nothing to show sends the tab's size when it comes due. The replay is
  shown in one piece: the cancel
  character, the attribute reset and one line of its own, "[Earlier output
  of this terminal is no longer held, so it is not shown.]", then all of the
  replay the holder still holds (2.1.3-beta.43: the tab keeps 1,000 lines on
  screen, the app keeps the newest 8 MiB of the text it sends the window, in
  memory only, and draws the earlier lines from that copy when the user
  scrolls to the top; ADR-071). The line right after the notice can start
  part-way through. Nothing is cut and the cursor is not moved. Once the
  replay is shown and the program still runs, it asks the program to redraw
  (probe P19): on the console built into Windows by one resize at the tab's
  own size (that console draws its whole screen again on any resize, from its
  own top row, and at the same size moves no row under a shell at its prompt;
  from 2.1.3-beta.15 the tab writes the paint after a size it sent where it
  holds the lines, when they match:
  src/renderer/components/terminal/consoleRepaint.ts); on node-pty's
  bundled ConPTY, macOS and Linux by a resize one row shorter and, 300 ms
  later, back to the tab's size. A replay still coming in at the 2 s cap shows
  what had arrived, and the rest follows. The screen in use and the input modes the
  program set before `ring_start` are not restored yet.

## 12 Strict validation and budgets

The host is untrusted input. The app decodes frames off its main thread and
checks each control message against a strict schema per type (unknown types
and fields refused, hello fields excepted; bounded strings; finite integers in
range; ids from small alphabets). A host-supplied path is never used locally
or stored in a field the app treats as a local path. Host text (errors,
versions, prompts, notifications, labels) shows as capped plain text with
control (Cc) and format (Cf) characters removed, bidi and zero-width included,
in the window and OS notifications. No host-derived text is typed into a
terminal (ADR-032, from 2.1.3-beta.21): `file.put`'s reply carries the hash
only, and a helper tab's paste key is a chord from the app's fixed
chord-to-bytes table, which the host's keybindings file can only choose from.
(Before ADR-032 this rule allowed one exception: an upload path equal to the
recorded home plus the expected folder and name.)

**Budgets per connection** (the helper applies the same to the app):

| What | Limit | On breach |
| --- | --- | --- |
| messages, helper to app; `status`, `event` | 200 a second, bursts of 400; 10 a second per session | dropped and counted; for messages, close after 10 s over (banner; reconnect kept) |
| bytes, helper to app | 8 MiB a second | close (banner; reconnect kept) |
| MCP streams; MCP calls in flight | 4; 8 | `busy` |
| `bad-field`, `too-large` replies (malformed input); `denied`, `busy` replies | 20 in 60 s; 5 a second, bursts of 20 | close, no automatic reconnect; dropped and counted, never a close |
| ssh stderr, stdout after a result line | 64 KiB kept | the rest discarded and counted |

## 13 Fixed scripts

**Folder checks first.** Before any write or exec, every fixed script checks
that `$HOME` is an absolute real folder (not a link, not `/`), owned by the
user, and that neither it nor any ancestor of its real path is writable by its
group or by others (an ancestor is owned by the user or root); that `~/.aicc`,
`~/.aicc/<did>` and each folder below it uses are real folders owned by the
user, set to 0700; and that the marker holds this install's ids. Owner and mode
come from `ls -ldn` against `id -u`; no group is exempt, not even one named
like the user, as another account can be a member. A failure prints a refusal
naming the folder and mode as `AICC-RESULT`, and the device stays at the floor.
Tested under dash, bash, busybox sh and macOS sh (fixtures: ADR step R2).

- **Launcher.** Starts every helper command (`did`, helper folder, expected
  hash, nonce, command words). It finds `sha256sum`, `shasum -a 256` or
  `openssl dgst -sha256` with `command -v`, in that order (none: the floor).
  The hex is the first field (the last for `openssl`) and exactly 64 lower-case
  hex characters, else `tool-failed` (tested: GNU, busybox, macOS, OpenSSL 1.1
  and 3). It prints the `AICC-HASH` line (state `ok`, `mismatch`, `missing`,
  `no-tool` or `tool-failed`) and execs only on `ok`, on every start; the app
  checks the hex against its manifest again before `hello.ack`.
- **Install** (R6 and re-provision; `did`, helper folder, size, expected
  hash, nonce; the binary on stdin; umask 077). It takes a lock (`mkdir
  helper/.lock`, cleared after 15 minutes), removes this `did`'s `helper/.new-*`
  and `selftest-*` leftovers older than 15 minutes, writes the marker if the
  folder is new, makes `helper/.new-<nonce>` with a plain `mkdir`, reads
  exactly `<size>` bytes (`head -c`, else `dd`; then a size check), hashes,
  sets 0700, and renames it to the helper folder only if that name does not
  exist (a wrong-hash one is removed first). A self-test in `selftest-<nonce>/`
  (session folder, socket, PTY, binary echo) follows.
- **`end` and removal.** `end` signals a holder only on the spec's own
  machine, after the socket's peer pid and start time match `holder` (for an
  `orphaned` session, the CLI's recorded pid and start time); else it does
  nothing, and the result says not ended (section 7). The removal script (also
  at the floor) refuses while any session is not provably dead, by pid and
  start time (`/proc` or `ps`), never a lock. **Provably dead** needs
  positive proof: this machine's identity, and a new boot (section 7), or the
  same boot, a recorded pid and start time (the CLI's in the spec; from R9 the
  holder's in `holder`) and a successful read showing each recorded pid absent
  or with another start time. A missing record, an unreadable `/proc` or `ps`,
  or a start-time format mismatch reads as live. A `sessions/<sid>/` folder
  with no spec is no session. A session on another machine counts as live, the
  result naming that host, and goes only on the user's confirm naming it; on an
  unknown machine, only on the user's confirm that no other machine shares this
  home; on this machine, only on the user's confirmed end. It then deletes
  `~/.aicc/<did>`, the node id, and `~/.aicc` if empty (tests: ADR R6, R9, R11).
- **Node id.** The install script makes `/var/tmp/aicc-<uid>/node-<did>` if
  absent (random 32 hex; the folder checked like `~/.aicc`, 0700), outside any
  shared home; if that fails, there is none. A lost one makes old sessions
  `elsewhere`; the exit above clears them.
- **R2 upload** (not built; superseded by `file.put` on the session's one
  connection, section 15, which returns no path, ADR-032). (One ssh connection each until R7.) `/bin/sh -c '<upload
  script>' aicc <did> <sid> <name> <size> <nonce>`, image (at most 20 MiB) on
  stdin. With the folder checks down to `paste/`, it refuses at 100 MiB there,
  reads exactly `<size>` bytes to a temporary file, hashes it, links it to
  `<name>` with a plain `ln` (fails if the name exists; no hard links is a
  named refusal) and prints `AICC-RESULT` with `path`, `sha256`, `tool`. **R2
  session end** (`aicc <did> <sid> <nonce>`) removes that session's folder and
  this `did`'s paste files over 7 days old; from R6 threat model 3.9 rules.
- **R3 probe and setup.** The probe prints `probe.report` as `AICC-RESULT`.
  Setup sends each file on stdin (at most 256 KiB a file, 1 MiB a run). Outside
  `~/.aicc` it writes only files the provider declares under the CLI's config
  folder, each absent or a user-owned regular file (not a link); one already
  there goes to a recorded backup in `backup/`, which Remove device puts back.
  Each is written fresh, renamed, and recorded with its hash.
- **R6 wiring.** Per-session settings (R7: `session.prepare`) set the statusline
  command to `"$HOME"/.aicc/<did>/helper/<folder>/aicc-helper emit --session <sid>`,
  `$HOME` quoted, only checked values added (fixture: a home with a space).
- **Container** (from 2.1.3-beta.39; section 14). Run on the machine, never in a
  container, and it touches no file: its words are the operation (`inspect` or
  `start`), the engine (`docker` or `podman`), the sudo policy (`plain`, `n` or
  `stdin`) and the container's name, each checked against a closed list or a
  name pattern before ssh starts. It tries each way the policy allows ON THIS
  CONTAINER, never by whether the engine answers: as its user, then with
  `sudo -n`, then (only for `stdin`, the saved sudo password the first line of
  its input, read with `IFS= read -r` and given to sudo once) an auth-only
  `sudo -S -v` followed by `sudo -n` of the same shell, and the way that
  finds the container by its name is the way (podman keeps one store for the
  user and another for root, so an entry that says sudo never reads the user's
  own). It then reads the id once, by the name, and the state and platform, and
  starts a stopped container, all by that id. It prints the container's id (64
  hex), state, system and how it ran the engine, or one refusal word:
  `no-engine` (the engine, or sudo for an entry that says sudo, is not
  installed; an entry with no sudo whose user cannot run the engine; the daemon
  is down), `no-container` (a way that works does not hold it), `no-sudo` (the
  entry says sudo and the machine's sudo took no password: none saved, or the
  one saved refused), `no-ticket` (sudo took the saved password and the next
  `sudo -n` of the same shell found no ticket), `cannot-start`, `bad-name` or
  `bad-operation`.

## 14 Containers (R11)

Built in 2.1.3-beta.39 (containers under machines, CON39 PR 2) for a Linux or
Mac machine and a Linux container, and (PR 4) for a Windows machine with
Docker Desktop and a Linux container: a tab of a config that runs in a container
(a name saved under its machine, a Runtime, or a typed docker or podman exec
line) runs through the session helper placed in that container. What it does
not build is the last bullet. What a Windows machine and a Mac do differently
is the next-to-last two.

- **Facts from the machine.** Before anything runs in a container, one fixed
  machine-side script (`container`, section 13) resolves the entry's name to
  the container's id with `<engine> inspect --type container`, and prints the
  id, the state, the system the engine reports and how the engine ran (its
  user's own rights, `sudo -n`, or `sudo` with the saved sudo password
  as the first line of its input: the first of the three the entry allows
  that finds the container, so a config that never used sudo is never refused
  for an entry that says sudo, and a podman entry that says sudo never reads
  the user's own store). A stopped container is started only when its entry says it
  starts one; the name goes no further. A container that is not a Linux one,
  has no `/bin/sh`, or cannot be read starts nothing and says which: Stopped,
  Not found, Not supported, No engine, or (sudo took no password) Needs sudo
  password, with Edit config.
- **The exec.** Every later exec is `[sudo -n ]<engine> exec -i <id> /bin/sh -c
  '<fixed script>' aicc <values>`: the same fixed scripts, unchanged, with the
  id (64 lower-case hex) the machine gave at that start, never a name, an
  image or text of the config. The probe alone is `... <id> /bin/sh -s
  <values>`, its text the first line of the input (from 2.1.3-beta.43),
  after the password's line where there is one (below). The streams (the bridge to the holder) run
  through that exec too. Where the machine's sudo needs the saved password, the
  exec is wrapped by one fixed head (`SUDO_STDIN_HEAD`, `host-scripts.ts`): a
  `/bin/sh -c` on the machine that reads the first line of its input itself
  (`IFS= read -r`), gives it to `sudo -S -v` (an authentication that starts no
  engine), unsets it, and runs the engine under `sudo -n`, which never reads
  standard input for a password; the container reads only the stream after that
  line. The script ends `; exit $?`, which keeps the shell as the parent of
  both sudo calls (a ticket made with no terminal is keyed on the process that
  asked, and dash and bash 5.1 and later run a last command in place of the
  shell, under another parent) and carries the engine's own exit status.
- **Placing.** The probe, the upload (the binary on standard input), its hash
  and the self-test run in the container as they do on a machine, into
  `~/.aicc/<did>/` of the container's user (folders 0700, files 0600). The
  container's `did` is derived (the hash of the host's `did` and the entry's
  name), so its device folder never crosses the machine's or another
  container's. A helper already placed there is used by the next tab; one
  that fails its hash or self-test is discarded and the start fails.
- **One holder for each tab.** The tab's holder runs in the container as the
  container's user and outlives the exec that started it and a dropped ssh;
  a new exec attaches to it again. The app counts the tabs it holds in a
  container, so a second tab places nothing.
- **Removal.** When the last tab in a container ends, the app waits for its
  holder to be gone (`list` shows none, up to 20 seconds), then runs
  `homeskills` with `-` for each CLI folder the app places skills in (the
  marked skill folders in the container's home go; what stays is logged and
  holds nothing up) and then the removal script, so nothing of the app stays in
  a container between sessions. A container stopped or silent at that moment is
  named as left. A container that runs has the same done, after its `list` shows
  no session, at a machine's Check, at its Remove, and at the end of the next
  session in it. A container that shares the home folder of the machine's user
  shares these skill folders too, and the next Codex start on the machine puts
  them back.
- **sudo.** The saved sudo password is the container engine's alone: read by
  the machine's shell and handed to its sudo from the first line of the exec's
  input, never in a command line, a saved record, a log line, or the container.
  While a tab runs, the app holds it in memory for that tab only (the derived
  record's `container.sudoLine`, never saved or sent over IPC), as every exec
  of the tab writes it again. The sudo ticket the auth-only step makes is the
  one `sudo -n` of the same shell finds (run on each real shell and on a real
  sudo by the e2e job); a machine whose sudo keeps no ticket
  (`timestamp_timeout=0`) says No engine, in words that name it. The saved
  password the machine's sudo does not take, or none saved, says Needs sudo
  password, with Edit config; no dialog asks for it yet (PR 3). A container tab
  gets no sudo answer of its own (no askpass wrapper, no token): a sudo inside
  the container asks in the terminal. A podman entry is keyed by its name alone,
  so two configs that name one container in the user's store and in root's
  share one entry.
- **From a Windows machine (PR 4).** Two pieces. The machine-side `container`
  script is on the closed script list and has a Windows row (the same
  operations and refusals, `scripts-windows.ts`): it finds the engine by name
  (`docker.exe` or `podman.exe`) in the absolute drive folders of the account's
  `Path` and in Docker Desktop's own folder under the machine's Program Files,
  never the current folder, runs it with no shell, and prints the id, state,
  system and `sudo plain`; a state the engine cannot read is `no-container`, as
  on the sh table. Its policy value is `plain` alone, because a Windows
  machine has no sudo, so a saved sudo password is not used, not sent and not
  logged (it still arrives with the start's options; this path puts it in no
  command, no input and no log). The exec is a fixed exec wrapper around the
  closed list's scripts, a fixed spec of its own beside the list (as the POSIX
  exec's engine words are), in the same encoded form as every Windows exec,
  always form 2 so the frame's double quotes survive Windows PowerShell 5.1,
  that starts `<engine>.exe exec -i <id> /bin/sh -c
  'IFS= read -r t; eval "$t"' aicc <values>`. The sh script's text does not
  fit a Windows command (2900 characters) and is never in it: the app writes it
  as the first line of the exec's input, in the place the sudo password's line
  takes on a POSIX machine, and the container's shell reads that one line (a
  byte at a time from a pipe) and runs it; the rest of the input (the upload,
  the bridge frames) reaches the script untouched. The values the sh script
  takes ride the wrapper's one input value, one to a line. The image, the
  container's name and any text of the config are in no line of it. Shown by:
  the commands run in the real Windows PowerShell against a stand-in engine
  (CI, Windows legs), the frame on a real `sh` (CI), and the frame in a real
  container through the real engine (Linux leg of the e2e job); a real Docker
  Desktop on Windows is not shown by any job.
- **On a Mac (PR 4).** A Mac's non-login `sh -c` has no engine folder on its
  `PATH`, so the `container` script appends a fixed list (`ENGINE_FOLDERS`) to
  it first: `/usr/local/bin`, `/opt/homebrew/bin`, `/opt/podman/bin`,
  `$HOME/.docker/bin` and Docker Desktop's own resources folder, after the
  machine's own `PATH`, and only where the machine's `uname -s` says Darwin (the
  script is one text for every POSIX machine, and a Linux machine's execs carry
  no folders, so a Linux machine's facts must not find an engine its execs
  could not run). The container exec of a Mac says the same list before the
  engine's, as a head (`ENGINE_PATH_HEAD`): `/bin/sh -c 'PATH="$PATH:...";
  export PATH; exec "$@"' aicc `, placed before the sudo words and the engine.
  The account's login shell reads the exec line (ssh runs `$SHELL -c <line>`),
  and a single-quoted word is literal in the sh family, csh, tcsh and fish, so
  the line leaves the login shell only plain words. Two forms were tried and are
  not used: a leading `PATH=... docker` is sh's own form (csh, tcsh and fish
  before 3.1 take no `NAME=value command`), and `env "PATH=$PATH:..."` is
  expanded by the login shell before `env` runs, which the sh family and fish
  3.0 or later take, while csh and tcsh read `$PATH:` followed by `/` as a
  variable with a modifier and stop (Bad : modifier in $), and PowerShell and nu
  read `$PATH` as their own variable. Shown by: a text pin that the line leaves a
  login shell only plain words (for every engine and way, on any system), and
  (CI, the Linux legs of the e2e job) the line run whole under each login shell
  whose row ran there: in run 49650004955 the rows that ran on the Linux legs
  were sh, dash, bash and the tcsh and csh login rows (37 tests each leg). ksh,
  zsh and fish get a row only where the runner has them, so fish rests on the text pin alone until the Linux legs install it (they do, from lane CPC39, with zsh and ksh). Not shown: the
  csh and tcsh of macOS itself, and a real Mac. No text of a config, an entry or the machine goes into either. A sudo
  that resets `PATH` may hide the engine from `sudo -n`; that is named, not
  shown. Both read Mac from the live `uname -s` (lane CPC39): the `container` script prints one more fixed fact, `r mac "$mac"` (1 only where its own `uname -s` says Darwin, otherwise 0; a Windows machine's script prints `mac 0`), the reader takes it strictly (anything but 0 or 1 is an unread fact and the machine "did not answer about its container"), and the exec's head follows it, never the machine record's saved system. A record kept from before a reinstall, or one no Check has read, no longer sends a Mac's exec without the engine's folders.
- **Not built.** The shared-mount inspection (the mount list of the entry's
  container, and threat model 3.4's shared list applied to it), the
  container's own consent, and probe P5 (the removal run in every configured
  container) are the pre-stable round's. Until then a container is treated
  as it is: a place the helper runs in with the container user's rights, with
  the machine's own consent and nothing more.

## 15 Local transport (protocol change 1)

The same helper holds terminals on the user's own computer, so a local session
outlives an app crash (ADR-030). There is no ssh and no daemon: one holder
process per session, each on its own endpoint, started by the app and found
again through a record it writes. Frames (section 6), the hello (section 7),
`ping`, `error` and the error codes are those of version 1; the `local`
capability adds the messages below. Fixtures: `helper/fixtures/local.json`.

**Starting a holder.** The app runs

```
aicc-helper hold --store <folder> --session <sid> [--label <text>] [--away <seconds> | --until-ended] [--ring-bytes <n>] [--hook-port] --detach
```

and reads one line from stdout: the holder's record (below). Exit 0 means the
holder is running and listening. Exit 3 means a holder for that session is
already running; it is left alone, and the app connects to it. Anything else
failed, with a message on stderr, within 15 s; a holder that fails before it
is ready says why, and `--detach` passes that on. `hold` without `--detach`
exits the same way. `--away` is 1 to 86400 seconds, default 120;
`--until-ended` (from 2.1.3-beta.19, protocol change 14) is given in place of
`--away`, never beside it (exit 2), and starts a holder with no away clock
(below); `--ring-bytes` 1 KiB to 64 MiB, default 2 MiB; a label is at most 128
characters, none of them a control character. Each option is given at most
once; an unknown one fails. `--detach` makes the store folder if it is missing
(and checks it, as below), then starts the holder in it, with the store named
by its full path, so the holder keeps no folder of the app's open. The holder
keeps none of the app's handles either: on Windows it is started with a
handle list that names only its standard error pipe, and on macOS and Linux it
closes every descriptor from 3 up as it starts. `--hook-port` (from helper
0.6.0, ADR-061), given only for a session on the app's own computer, lets the
holder open the tool events port when asked (below), and `--detach` passes it
on; without it the holder opens no port. `--announce` (from 2.1.3-beta.44),
which `--detach` gives the holder it starts, has the holder write the line
`AICC-READY` on stderr once its record is written, so `--detach` waits for
that line rather than for its next look at the record.

The holder runs in a new session (Unix `setsid`). On Windows it runs as a
detached process outside the app's job when that job lets a process leave it;
a job that does not keeps the holder inside it, and the holder then ends when
the job does (`--detach` says so in a note on stderr). Nothing else tells the
app whether a holder outlived it: list mode at start-up is the check.

**Starting a program (Windows only).** The app starts the vision browser with

```
aicc-helper start [--hide] --cwd <folder> -- <program> [args...]
```

The program is started by the exact path given, which `CreateProcessW` is
handed as the program, so nothing is searched for; the arguments after it are
quoted as the holder quotes a launch's `argv`. It runs as a detached process
in a process group of its own, in `<folder>`, with its window hidden under
`--hide`, and it inherits no handle: inheritance is off and its standard
input, output and error are nothing. The helper is given every handle the app
lets a child inherit, as any child of the app is, but it exits at once. The
program and the folder must each be a drive-absolute path (`C:\...` or
`C:/...`; a share, a rooted path such as `\x` and a name with only a drive are
refused). The program must not be a batch file, and must not be a name Windows
opens as another (a part of dots alone, a trailing separator, a trailing dot
or space). It takes at most 256 arguments of at most 8192 characters, the
folder is at most 4096 characters, and none of them may hold a NUL character.
The program is created suspended; its creation time is read from the process
handle the start returned, and only then does it run. On success the helper
prints one line, `{"pid":<n>,"created":"<t>"}`, and exits 0 without waiting for
the program. `created` is the program's creation time as
`Win32_Process.CreationDate.ToFileTimeUtc()` gives it (steps of 100 ns since
1601, UTC, to the microsecond), so the app ends that process later only while
its pid still has that creation time. A program it refuses, or one that cannot
be started, exits 1 with a message on stderr, and nothing has run: a creation
time that cannot be read ends a program that has not run yet. A command line
it cannot read exits 2. On macOS and Linux the mode exits 1. The app runs it
from the install folder (`resources/helper`): it does not outlive the app, so
it needs no per-user copy.

**Ending a program it started (Windows only).** The app ends that program with

```
aicc-helper end --pid <n> --created <t>
```

`<n>` is a pid of up to 10 digits, above 0, and `<t>` a creation time of 1 to
20 digits in the form `start` prints; each is given once and nothing else is
taken. The helper opens that process and holds it open from its check to its
end, so the pid cannot pass to another process in between. When the pid still
has that creation time and the process still runs, the helper ends it and every
process under it, prints `ended` and exits 0. The processes under it come from
one read of the process list, and the helper reads the system time just before
that read. A process counts as under its parent only when it was made no
earlier than the parent and no later than that time: one made earlier names a
parent id that has since passed to another process, and one made later may have
taken a listed pid after the list was read. A pid is freed and passed on only
after the list is read, so a process that takes one is always made after that
time; one made while the list is read is left out too, and keeps running. A
list it cannot read in full (the snapshot fails, or reading an entry fails with
any error but the end of the list) ends nothing: a list read in part would
leave processes under it running once it is gone. The processes under it are
ended once it is gone, also when it exits by itself after the check, and it
prints `ended` only when none of the processes it checked still runs. An end
that fails waits for the process to exit before it counts: Windows refuses to
end a process whose own exit is under way, but marks it exited only once that
exit is done. One that exits within the wait exited by itself; one that runs
past it still runs. The wait is one bound for the whole end, one second in all
however many ends fail, so such an end answers up to a second later; an end
that succeeds waits for nothing. When no process has that pid, the one that has
it was made at another time, or it had already exited when it was checked, it
ends nothing, prints `left` and exits 0. It exits 1 with a message on stderr in
three cases, and the app then keeps the program tracked. When it cannot tell
(the process cannot be opened or read, or the process list cannot be read), it
ends nothing. When the process still runs and cannot be ended, it ends nothing.
When a process under it cannot be ended and may still run, it ends the rest. A
command line it cannot read exits 2. It reads the process list and each
process's times itself, with no PowerShell and no WMI, so it answers in
milliseconds: the app uses it on the exits that cannot wait (quit, an update
install, SIGTERM) as well as at a stop and a relaunch. From 2.1.3-beta.9 the
app also records the pid and creation time `start` printed in
`vision-started.json` in its user data folder (a dev or test run's own data
folder instead) until an end answers `ended` or
`left`, and at its next start, and before each launch of the vision browser, it
ends the program that record names through this mode alone. It runs the mode
from the install folder, or, when that file is gone (an uninstall for all users
can remove it while the app runs), from the per-user copy the session helper
put in place in that run, whose SHA-256 it checks again first; with neither it
runs nothing and keeps the record. On macOS and Linux the mode exits 1.

**Console hosts a run left (Windows only, from 2.1.3-beta.9).** Each terminal
tab of the app is a pseudoconsole, and Windows starts its console host
(`conhost.exe`, or node-pty's bundled `OpenConsole.exe` for a tab that asks for
it) as a child of the app's main process. When the app is ended from outside,
nothing closes the pseudoconsole, and on some Windows builds the host keeps
running until sign-out. So the app records its own pid and creation time at
start-up (`app-run.json` in its user data folder, a dev or test run's own data
folder instead, as for `vision-started.json`;
`src/main/console-host-leftovers.ts`) and at the next start runs, once,

```
aicc-helper console-hosts [--pid <n> --created <t>]
```

with that record, `<n>` and `<t>` as for `end`. The helper reads its own
creation time, then the process list once, and ends each process that is named
`conhost.exe` (its program file Windows' own `System32\conhost.exe`) or
`OpenConsole.exe` (a file of that name), is listed with `<n>` as its parent,
was made in a later microsecond than `<t>` and before both the helper's own
creation time and the creation time of any process that has `<n>` now, and
runs as the helper's own user. Each is held open from its check to its end, so
its pid cannot pass on in between. A pid passes on only once its process has
gone, so a process made after the pid's new owner names that owner as its
parent, not the run before. It ends nothing when `<n>` still has `<t>` and that
process still runs, when the process that has `<n>` now cannot be opened or
read (its creation time, or whether it still runs), or when `<t>` is before
Windows last started (with a minute's slack). It also names the process that
started it, its parent in the same list, made before it, for the app to
record: it prints one line, `{"pid":<n>,"created":"<t>","ended":<k>}`, and
exits 0, with a note for the app's log on stderr when it ended nothing for one
of those reasons or could not end a host. It exits 1 with a message, ending
nothing, when it cannot read its own creation time or its own user, the process
list, the process that started it, or the system folder (where Windows' own
`conhost.exe` is); the app then does not record that run. It exits 2 on a
command line it cannot read. No PowerShell and no WMI. On macOS and Linux the
mode exits 1. The app runs it from the install folder, as it runs `start` and
`end`.

**A terminal's console host after its program has ended (Windows only, from
2.1.3-beta.14).** On Windows' own ConPTY a terminal's console host ends only
when its pseudoconsole is closed. node-pty (1.2.0-beta.19) drops the
pseudoconsole, unclosed, as soon as the program exits, so the host would run
until the app quits. node-pty's bundled ConPTY ends its host with the program
and is left alone. So the app times each terminal it starts on Windows' own
ConPTY: Date.now() just before and just after node-pty's spawn, widened by
50 ms on each side, because that clock can run up to one Windows clock tick
behind the clock Windows stamps creation times with
(`src/main/console-host-end.ts`). Once node-pty reports the program's exit, and
no sooner than 6 s plus that 50 ms after the start, the app runs, once,

```
aicc-helper end-console-host --made-from <t> --made-to <t>
```

with `<t>` in steps of 100 ns since 1601 (UTC). `--made-to` is not included,
and it is at most ten seconds after `--made-from`. The helper reads its own
creation time, then the process list once, and ends each process that meets all
of these: it is named `conhost.exe` and its program file is Windows' own
`System32\conhost.exe`; it is listed with the process that started the helper
as its parent; it was made in that time, after that process and before the
helper; it still runs, as the helper's own user; it was made at least 6 s
before the helper (node-pty gives a program 5 s to start in its pseudoconsole,
and until then a running terminal's host has no program); and it is the console
host of no process that still runs and was made no earlier than the host (each
listed process's `ProcessConsoleHostProcess`, read with when that process was
made). A process made before the host never keeps it, whatever it answers: a
terminal's program, and what it starts, are made after its host, so an older
process names the host's pid only as a pid that has passed on to the host from a
console host that had gone, as a maker's pid (a process with no console answers
the pid of the process that made it), or after attaching to the console from
outside the terminal. A process made with the host or after it, or at a time
that could not be read, keeps it. The widened time can hold the host of a
terminal started just before or after. What keeps a running terminal's host is
those last two rules, not the time. The order rule rests on creation times from
one clock that is not set back in the moment between a host and its program; a
step back then, with two terminals started together and one ended, could end a
running terminal's host. Two terminals started within about 50 ms of each other
whose programs have both ended get both hosts ended. Each host is held open
from its check to its end. It ends nothing when no process meets all
of that, or when a process that still runs, and could be opened, cannot be read
for its console host (a process that cannot be opened is not read). It prints
the line `console-hosts` prints, naming the process that started it, with
`ended` how many it ended, and exits 0. It writes a note on stderr when it kept
a host for one of those reasons or could not end one. It exits 1, ending
nothing, when it cannot read its own creation time or its own user, the process
list, the process that started it, or the system folder. It exits 2 on a
command line it cannot read, a time longer than ten seconds included. No
PowerShell and no WMI. On macOS and Linux the mode exits 1. The app runs it from
the install folder, as it runs `console-hosts`.

**Capturing the displays (Windows only, from 2.1.3-beta.14).** Protocol change
2 (ADR-030): a command-line mode on This computer only, display pictures only,
for Snap (D3, D4). From 2.1.3-beta.16 the app runs it for Snap on Windows,
where the new Snap is the default (`src/main/snap/`), with a 2 s bound after
which it ends the helper through its own handle; probe P21 measured it first
(ADR-030, Probes).

```
aicc-helper capture --out <folder>
```

`<folder>` is an absolute path to a folder that is there already; `--out` is
given once and nothing else is taken. The mode makes itself aware of each
display's own scale (per-monitor DPI awareness, version 2), so every size is in
physical pixels. It first checks that it can see the screen: its window station
is the one a display shows (a service or an SSH session has none), and the
desktop on the screen is its own (not the sign-in screen, a locked screen or an
elevation prompt). Then it lists the displays, the primary one first and the
rest from the top left, grabs each whole display from the screen and writes it
to `display-<n>.bmp` in the folder, `<n>` from 1: a 32-bit BMP whose rows run
from the bottom, every fourth byte 255. Whole displays only, never a window or
a part of one (the rectangle of D4 is cut by the overlay); at most 16 displays,
each at most 16384 pixels on a side. Each file is made new: a file already
there is never written over, and the run then fails. A run that fails removes
every file it wrote, so it leaves all of them or none. It prints one line,

```
{"displays":[{"file":"display-1.bmp","left":0,"top":0,"width":1920,"height":1080,"dpi":144,"scale":150,"primary":true}]}
```

with each display's bounds on the virtual screen in physical pixels, its
effective DPI and that as a percentage of 96, rounded, and exits 0. It exits 1
with a message on stderr when a grab or a write fails, or `<folder>` is not a
folder that is there; 2 on a command line it does not take; 3 when there is no desktop to
capture (it cannot see the screen, or Windows lists no display), with the
reason on stderr; and 4 on macOS and Linux, where it is not supported yet. It
makes no window, and uses no PowerShell and no WMI. Its window-manager DLLs
(user32, gdi32, shcore) load only when this mode or the clipboard mode
(`__clipboard`) runs; no other mode loads them. The clipboard mode's own
code calls user32 alone, and its process also loads gdi32, which user32
itself imports.

**Endpoint: only this user can connect.** The endpoint is no network socket.
The one network socket a holder can open is the tool events port (below), on
the app's own computer only.

- **Windows:** the named pipe `\\.\pipe\aicc-helper-<sid>-<32 hex>`. Its
  security descriptor is `O:<the user's SID>D:P(A;;GA;;;<the user's SID>)`:
  the current user owns it, and its list has one entry, that user, nothing
  inherited. The owner counts as much as the list, since an owner may always
  change the list. The first instance is made with
  `FILE_FLAG_FIRST_PIPE_INSTANCE` (a name someone else made is never joined)
  and every instance refuses remote clients. The holder keeps an instance
  listening while it can, one that a client came to and left included. A
  later instance takes on the pipe's descriptor, not its own, so the holder
  joins a later instance only if the pipe's owner and its list are the
  user's. The descriptor is the control. The holder never impersonates a
  client. The helper's own client opens the pipe with
  `SECURITY_IDENTIFICATION`; the app's client opens it at the level its
  runtime chooses, which would matter only to a holder that impersonates.
- **macOS and Linux:** the Unix socket `/tmp/aicc-<uid>/<sid>-<16 hex>.sock`,
  at most 75 bytes (a 10-digit user id, a 32-character session id), under the
  104 a socket path may have on macOS. From 2.1.3-beta.25 the run folder may
  also hold `wl-<sid>`, a link to a session's data-control socket (Linux
  only, below) whose own path is too long for a socket's address. The folder must be a real folder (not a
  link) owned by the user and is set to exactly 0700; the socket is 0600 from
  the moment it exists (it is bound under a umask of 0177). The holder serves
  a connection only when the peer's user id is its own (`SO_PEERCRED` on
  Linux, `getpeereid` on macOS; any other Unix serves none); one that is not is
  closed before a byte is written. The holder marks the socket and its folder
  as used every hour, so a cleaner of `/tmp` (systemd-tmpfiles takes entries
  untouched for 10 days) passes them by; if the socket is taken all the same,
  the holder binds the same name again within a quarter of a second, making
  the folder again with the same checks, and writes its record back if list
  mode removed it meanwhile.
- **What a client checks before it writes anything.** On Unix, with `lstat`
  (no link is followed): the folder is a folder, the user owns it, and its
  mode has no bit for the group or others (`mode & 0o077` is 0); the socket is
  a socket the user owns. The helper's own client also checks the peer's user
  id; the app's client cannot read it, so it relies on the folder and on the
  hello. On both OSes a client then reads the hello line and checks that it
  carries the record's `nonce` and `session` before it sends its first frame;
  a hello that does not marks a stale record, and the client closes without
  writing.

**The record.** `<store>/<sid>.json`, written whole (a temporary
`<sid>.json.<pid>.tmp`, then a rename), 0600 in a 0700 store on Unix. Exactly
these fields, in this order; the record of a holder that runs until it is
ended (from 2.1.3-beta.19) adds `lifetime` right after `away`, and its `away`
is `null`:

| Field | Meaning |
| --- | --- |
| `v` | 1 |
| `session`, `label` | the session id; the label given to `hold` |
| `pid` | the holder's process id |
| `endpoint` | the pipe or socket, of the shape above for this `session` |
| `nonce` | 32 lower-case hex: what the holder's hello carries |
| `helper` | the helper's version |
| `started` | when the holder started, milliseconds since 1970 (UTC) |
| `away` | the away clock, in seconds; `null` for a holder that runs until it is ended |
| `lifetime` | only in an until-ended holder's record: `until-ended` |
| `attached` | whether a connection is attached to the terminal |
| `child` | `waiting` (nothing launched), `running` or `exited` |
| `code` | `null`, then the program's exit code once `child` is `exited` |

Each field's range: `session` matches the session id pattern; `label` as
above; `pid` 1 to 2^32 - 1; `helper` 1 to 64 characters, none a control
character; `started` 0 to 2^53 - 1; `away` 1 to 86400, or `null` beside
`lifetime` `until-ended` (no other mix of the two shapes reads); `code` a whole number
from -2^31 to 2^32 - 1 (a Windows exit code is unsigned). A reader refuses a
record with any other field set, a field of another type or out of range, or
an endpoint that is not its session's. The record says where to connect; only
the hello proves it: the app connects, and the hello must carry the record's
`nonce` and `session`. `child` goes to `running` only from `waiting`, so an
exit recorded first is never written over, and each write of `attached` says
what is true at that moment.

The helper never removes the store's lock file, `<store>/.lock`; it is held
with the OS's own file lock while a holder checks for a live holder of its session and
writes its record, while list mode removes a stale record, and while a holder
removes its own. So of two holders started for one session at the same moment
one finds the other's record and live endpoint and exits, and list mode never
removes a record that a new holder wrote in place of the stale one it asked
about.

**List mode.** `aicc-helper list --store <folder>` prints one line,
`{"v":1,"sessions":[...],"removed":<n>,"skipped":<n>}`, fields in that order;
`sessions` holds records, oldest `started` first, then by session id. This is
a local command of its own: it takes no `--nonce` and prints no `AICC-RESULT`
line, and the remote `list --nonce <n>` of section 4 is unchanged. A record
whose holder process is not running, or whose endpoint has nothing on it or
answers without the record's nonce, is stale: it is removed with its socket file
and counted in `removed`, under the store's lock and only if the record is
still the one it found stale. A file named like a record that is not a version
1 record is left alone and counted in `skipped`. A temporary file older than
60 s is removed. A holder that does not answer in time (2 s to connect, 3 s for
the whole hello line) is kept and listed; so is one whose socket takes no more
connections (a full backlog is a timeout, never "nothing there"). On Linux a
refused connection means nothing listens. macOS refuses a connection to a full
queue exactly as one to a socket with nothing on it, so there a refusal is
tried again until the 2 s are up and then counts as no answer. On macOS and
Windows, a record whose endpoint gives no answer is still stale when its
process id now names a process that started more than 60 s after the record's
`started`: a holder starts before it writes its record, so that id has been
given to another process. A holder started for the session treats such a
record the same way, and replaces it. Both OSes stamp a process with the time
it started, and no later change to the clock moves that stamp. macOS gives it
to any user for any process, root's included (the `kern.proc.pid` sysctl, as
`ps` reads it). The 60 s allow for the clock being set back in the moment
between a holder's start and its record. On macOS a process that got the id
within those 60 s is not caught: the record stays listed, and a holder started
for the session exits 3. macOS hands ids out in turn, so that is not likely.
On Windows a crashed holder's pipe is gone, which is already stale. Linux does
not use this rule. It gives a start only as ticks after the boot, and the boot
time moves with every change to the clock, so after the clock is set forward a
live holder could read as started after its own record. It does not need the
rule either: a crashed holder's socket there is refused or missing, and both
are stale. A missing store lists nothing and is not made. An until-ended
holder's record is listed with its `lifetime`.
The app uses list mode at start-up, to attach every held terminal again, and
for the Machines page. From 2.1.3-beta.44 the helper is always on: every
start copies it, and once it is up removes every other version folder whose
version no listed or held record's `helper` names.

**Reading one field (from 2.1.3-beta.19).** `aicc-helper field --file <path
under home> --key <dotted key>` (macOS and Linux; on Windows it prints
nothing) prints the string at the key and one line end, or nothing, and exits
0; it exits 2 on a command line it does not take. The path is relative to
`HOME`, or absolute inside it, every part a plain name; `HOME` is absolute and
not `/`. The file is opened as Claude Code opens it, a link followed, and must
then be a regular file of the user's own of at most 5 MiB; it is opened
without waiting and checked again once open. The key names object members
from the top, separated by dots: 1 to 16 parts, at most 256 bytes, no control
character; a member named twice on the way gives nothing. The value is a
string of 1 to 1024 bytes with no control character. It writes nothing. The
app's provider package names the file and the key.

**Reading several fields (from 2.1.3-beta.20).** `aicc-helper field --file
<path under home> --keys <dotted key>[,<dotted key>...]` reads the same file
once and prints one JSON object and one line end, or nothing. It takes 1 to 8
keys, each once; the object holds each key it found, in the order given, as
its string (1 to 1024 bytes, no control character) or its integer (digits
only, 0 to 2^53 - 1, so the app reads it exactly), and is `{}` when the file
holds none of them. Nothing is printed, with exit 0, when the file is
missing, is not a regular file of the user's own (another user's, a folder, a
FIFO), is over 5 MiB or is not JSON. Both `--key` and `--keys` read only the
keys on the helper's own list, and refuse a key with a part named
`accessToken` or `refreshToken` (in any case) by name first, so the helper
itself never prints a token. A key off the list, a key given twice or more
than 8 keys is a command line it does not take: exit 2, nothing read. The
keys for Claude Code are listed under "Field mode's keys" in section 1.

**A connection.** The holder first writes its hello line, then a line end:
`caps` is `["core","local"]` in a holder from before hook events,
`["core","local","hooks"]` from 2.1.3-beta.8,
`["core","local","hooks","mcp"]` from 2.1.3-beta.10,
`["core","local","hooks","mcp","away","screen"]` from 2.1.3-beta.12 and
`["core","local","hooks","mcp","away","screen","title"]` from 2.1.3-beta.14 and
`["core","local","hooks","mcp","away","screen","title","status"]`
from 2.1.3-beta.18 and
`["core","local","hooks","mcp","away","screen","title","status","paste"]`
from 2.1.3-beta.21 and
`["core","local","hooks","mcp","away","screen","title","status","paste","app"]`
from 2.1.3-beta.24 (and on Linux from 2.1.3-beta.25,
`["core","local","hooks","mcp","away","screen","title","status","paste","app","wayland"]`),
and from 2.1.3-beta.26 the same with `sudo` last (sudo asks, below)
(and on Windows from 2.1.3-beta.30 with `clipboard` where Linux has
`wayland`, before `sudo`, until helper 0.5.0, whose Windows holder offers
`picture` there), and from 2.1.3-beta.31 the same with `inbox`
after `sudo` (the session's inbox, below), and from helper 0.3.0
(2.1.3-beta.32) the same with `health` after `inbox` (the holder's
report, below), and from helper 0.4.0 (2.1.3-beta.36) the same with `usage`
after `health`, last (the usage read, below), and from helper 0.5.0
(2.1.3-beta.42) the same with `limits` after `usage`, last (the limits read,
below), and from helper 0.6.0 (2.1.3-beta.43) the same with `hook-http` after
`limits` (the tool events port, below), and from helper 0.6.0 too the same
with `reading` after `hook-http` (the limits reading, below), and from helper
0.7.0 (2.1.3-beta.44) the same with `conversation` after `reading` (the
conversation files, below), and from 2.1.3-beta.44 the same with `usual-end`
after `conversation`, last (the usual end, below),
`session.state` is `new` before a launch and `live`
after. `app` is only offered: it says the holder takes `appPid` in a
launch and in an attach (below), and an ack of it allows nothing more.
`wayland` is only offered too, by a holder on Linux: it says the holder takes
`wayland` in a launch (below, and the data-control socket at the end of this
section), and an ack of it allows nothing more. `clipboard` is only offered
too, by a holder on Windows from helper 0.3.0 to 0.4.0 (2.1.3-beta.30 to
beta.41): it says the holder puts a picture `file.put` stored on its
clipboard (section 15, `file.put`), and an ack of it allows nothing more. A
holder from helper 0.5.0 offers `picture` there instead (section 15, the
session's picture), and no system offers `clipboard` any more. The app's first frame must be a `hello.ack` with exactly `t`,
`proto` and `caps`: `proto` 1, `caps` holding `core` and nothing
the holder did not offer; `local` allows the messages below, `hooks` the hook
events, `mcp` the tool streams, `away`, beside `mcp`, kept tool streams,
`screen` the screen reads and `title`, beside `screen`, the title in them, and
`status` the status line, and `paste` the session's pictures, and `sudo`,
beside `local`, the sudo asks passed to the app, or, without `local`, an
asker's own, and `inbox`, beside `local`, the session's inbox, and `health`,
with or without `local`, the holder's report, and `usage`, with or without
`local`, the usage read, and `limits`, with or without `local`, the limits
read, and `hook-http`, beside `local`, the tool events port, and `reading`,
beside `local`, the limits reading, and `conversation`, beside `local`, the
session's conversation files (all below). `usual-end` is only offered: it
says the holder takes `usualEnd` in a launch, and the app need not ack it. A
first frame that is raw, or JSON off channel 0, gets `bad-frame`; another type
`unknown-type`, another version `proto-mismatch`, anything else `bad-field`;
then the holder closes the connection. With no `hello.ack` in 10 s it sends
`timeout` and closes; after that, with no frame from the app in 60 s it sends
`timeout` and closes (the app pings every 15 s). Each limit is for the whole
frame: one sent a byte at a time must still be whole in time. (One exception:
a frame begun within a picture's chunk wait, the session's pictures, below.) A
frame's JSON is at most 4 KiB before the `hello.ack`, at most 64 KiB once the
session is launched or a launch is under way (on a connection that acked
`mcp`, which may carry a tool result, 16 MiB then too), and otherwise 16 MiB
as section 6 allows: a larger one is `bad-frame` and a close, refused on its
header before its payload is read, and a payload's buffer grows only as its
bytes arrive. At most 16 connections at once: the next one gets the hello,
`busy`, and is closed. When the holder closes a connection after a last
message (an `error`, `term.detached`, `term.ended`, `term.exit`), it stops
writing first, so the app reads that message and then the end of the stream;
the app then closes its end (the holder cuts the connection 2 s later
regardless). A write that has not finished in 5 s closes the connection;
the 5 s are for the whole message, however slowly the app reads it. A type
the connection does not allow gets `unknown-type` and a close; 20
`bad-field` or `too-large` replies in 60 s are allowed, the next one closes.

Which errors close the connection here (for the local transport this replaces
the last column of section 8's table):

| Error code | Closes |
| --- | --- |
| `bad-frame`, `unknown-type`, `proto-mismatch`, `replaced` | yes |
| `timeout` | yes: no `hello.ack` in 10 s, or no frame in 60 s |
| `bad-field` | yes for the first frame; otherwise no, within the budget of 20 in 60 s |
| `too-large` | no, within that budget |
| `busy` | yes when 16 connections are served already, the connection fell 256 chunks behind, or no thread could be started to carry its live output; no for typed input not taken, a second launch, a limits reading while one runs (from helper 0.6.0), a ninth tool stream, a second picture while one is being sent, a sudo ask past the four open (from 2.1.3-beta.26), a put of a new key into a full inbox (from 2.1.3-beta.31), or a second conversation list or read while one runs (from helper 0.7.0) |
| `not-found`, `not-connected`, `io`, `declined` (from 2.1.3-beta.26, to an asker) | no |

| Type | Reply | Fields and rules |
| --- | --- | --- |
| `term.launch` | `term.launched` `{re, pid}`, and `wayland` for a launch that asked for it (from 2.1.3-beta.25) | `{id, argv, cwd, env, cols, rows}`, `hookKinds` if wanted (from 2.1.3-beta.18), `appPid` if wanted (from 2.1.3-beta.24), on Windows `line` and `conpty` if wanted, on Linux `wayland` if wanted (from 2.1.3-beta.25), `inbox` if wanted (from 2.1.3-beta.31), `reading` if wanted (from helper 0.6.0; the limits reading), `conversation` if wanted (from helper 0.7.0), and `usualEnd` if wanted (from 2.1.3-beta.44; the usual end) (below); once per holder, then `busy`; a program that does not start gets `io`, and a later launch may try again (from helper 0.7.1, where the holder can tell why, its text after `could not start the program: ` begins with `the folder is not there: `, `the folder is a file: `, `the folder cannot be opened: ` or `the program is not there: `, never with a path); while the session is ending, `not-found` |
| `term.attach` | `term.attached` `{re, from, ring_start, ring_end, truncated, running, code?}` | `{id, from}`, `appPid` if wanted (from 2.1.3-beta.24, below); then the output from `from` on channel 1, then live output; before a launch, or while the session is ending, `not-found` |
| `term.resize` | `term.resized` `{re}` | `{id, cols, rows}`; only the attached connection, else `not-connected` |
| `term.detach` | `term.detached` `{re}` | `{id}`; only the attached connection, else `not-connected`; the holder then closes the connection and the session keeps running |
| `term.end` | `term.ended` `{re, code?}` | `{id}`; ends the session's whole process tree (a launch with `usualEnd`: the usual end, below; `code` is then left out if the program still runs), removes the record and the endpoint, and the holder exits; a `term.end` from another connection while the session is ending gets its own `term.ended`; from 2.1.3-beta.42 the record is removed before any `term.ended` or `term.exit` is sent, waiting for the store's lock up to 5 s and then removing it without the lock |
| `term.exit` | none | `{code}`, from the holder to the attached connection, once: after the program's last output, and also when another connection ended the session, which then closes this one |
| `hook.event` | `hook.taken` `{re, seq, offer?}` | `{id, kind, payload, spent?}`; only on a connection that acked `hooks`, attached or not; while the session is ending, `not-found` (hook events, below); `spent` and `offer` from 2.1.3-beta.31 (hook events and the session's inbox, below) |
| `event` | none | `{seq, kind, payload, lost?, spent?, held?, refused?}`, from the holder to the attached connection, only if that connection acked `hooks`; the last three from 2.1.3-beta.31, only if it acked `inbox` too (hook events, below) |
| `status.set` | `status.taken` `{re, seq}` | `{id, payload}`; only on a connection that acked `status`, attached or not; while the session is ending, `not-found` (the status line, below) |
| `status` | none | `{seq, payload}`, from the holder to each connection that acked `status` beside `local` (the status line, below) |
| `mcp.open` | none | `{stream}`; from a relay that is not attached, for its one stream, and from the holder to the attached connection that acked `mcp`, on the holder's number for it, for a new stream or a kept one it is given; with no such connection, `not-connected`, or `mcp.away` for a relay that acked `away` while the program runs (tool streams, below) |
| `mcp` | none | `{stream, message}`, one JSON-RPC message: from a relay on its stream, and from the attached connection on a stream it was sent `mcp.open` for; each passed to the other side on that side's number; from a relay while its stream is kept, `not-connected` (tool streams, below) |
| `mcp.close` | none | `{stream}`; from a relay, and from the holder to whichever side is still there when the other ends (tool streams, below) |
| `mcp.away` | none | `{stream}`, from the holder to a relay that acked `away`, on the relay's number: no connection takes its stream now, and the stream is kept (kept streams, below) |
| `mcp.back` | none | `{stream}`, from the holder to a relay that acked `away`, on the relay's number: a connection takes its kept stream again (kept streams, below) |
| `sudo.ask` | from an asker: `sudo.answered` `{re, secret}`, or `error` `declined`, `not-connected`, `busy` | from 2.1.3-beta.26, `sudo` (sudo asks, below). From an asker (acked `sudo`, not `local`): `{id, token, prompt}`, the token 64 lower-case hex, the prompt at most 256 bytes and no control character. From the holder to the attached connection that acked `sudo` beside `local`: `{ask, token, prompt}`, `ask` the holder's number for it |
| `sudo.answer` | `sudo.passed` `{re}` | from 2.1.3-beta.26, `sudo`: `{id, ask, secret?}` from the app's connection the ask was passed to; `secret` (1 to 1024 bytes, no NUL, CR or LF) answers it, none declines it; an ask not open there, `not-found` |
| `screen.read` | `screen.rows` `{re, cols, rows, cursor, modes, title?, cut, lines}` | `{id}`; only on a connection that acked `screen`, attached or not, and never from a relay (`unknown-type`); `title` only on a connection that acked `title` too; before a launch, or while the session is ending, `not-found` (screen reads, below) |
| `screen.tail` | `screen.lines` `{re, cut, lines}` | `{id, count}`, `count` from 1 to 200; as `screen.read` (screen reads, below) |
| `inbox.put` | `inbox.state` `{re, items}` | from 2.1.3-beta.31, `inbox` (the session's inbox, below): `{id, key, line}`; only the attached connection that acked `inbox` beside `local`, else `not-connected`; only in a session whose launch asked for the inbox, else `bad-field`; a new key into a full inbox, `busy` |
| `inbox.take` | `inbox.took` `{re, items}` | from 2.1.3-beta.31, `inbox`: `{id, keys}`, 1 to 32 keys; as `inbox.put` |
| `inbox.list` | `inbox.state` `{re, items}` | from 2.1.3-beta.31, `inbox`: `{id}`; as `inbox.put` |
| `inbox.state` | none | from 2.1.3-beta.31, `inbox`: `{items}`, no `re`, from the holder's hook pump to the attached connection that acked `inbox`, after an item was handed or came back from an offer |
| `inbox.printed` | none | from 2.1.3-beta.31, `inbox`: `{keys}`, 1 to 32 keys, none twice, no id, from a connection that acked `inbox` (the hook mode's): each key offered on that connection is handed; a refusal (`bad-field`) has no `re` |
| `file.put` | `file.stored` `{re, sha256}` | `{id, name, size, sha256}`, then the picture's bytes on the paste channel; only on a connection that acked `paste`, and only the attached connection, else `not-connected`; one at a time per session, else `busy`; before a launch, or while the session is ending, `not-found` (the session's pictures, below) |
| `health.read` | `health.report` `{re, version, up, started, held, cpu, mem, errors, history}` | from helper 0.3.0, `health` (the holder's report, below): `{id}`; on any connection that acked `health`, with or without `local`, attached or not, before a launch and after; read-only |
| `usage.read` | `usage.report` `{re, at, own, session}` | from helper 0.4.0, `usage` (the usage read, below): `{id}`; on any connection that acked `usage`, with or without `local`, attached or not, before a launch and after; read-only |
| `limits.read` | `limits.report` `{re, now, copy, account}` | from helper 0.5.0, `limits` (the limits read, below): `{id, file}`; on any connection that acked `limits`, with or without `local`, attached or not, before a launch and after; read-only |
| `hook.listen` | `hook.listening` `{re, port, token}` | from helper 0.6.0, `hook-http` (the tool events port, below): `{id}`; only on a connection that acked `hook-http` beside `local`, in a holder started with `--hook-port`, once, before the launch |
| `reading.run` | `reading.done` `{re, code}` | from helper 0.6.0, `reading` (the limits reading, below): `{id}`; only on a connection that acked `reading` beside `local`; one at a time, else `busy`; with none declared, before a launch, while launching or ending, or once the program has exited, `not-found`; a program that does not start, `io` |
| `conversation.list` | `conversation.listing` `{re, gen, cut, entries}` | from helper 0.7.0, `conversation` (the conversation files, below): `{id}`; only on a connection that acked `conversation` beside `local`, attached or not; one list or read at a time per session, else `busy` |
| `conversation.read` | raw frames on channel 3, then `conversation.chunk` `{re, gen, n, from, len, size}` | from helper 0.7.0, `conversation`: `{id, gen, n, from, max}`; as `conversation.list`; an entry that is not the newest list's, or no longer that file, `not-found` |

Ids are even, as in section 9, and at most 2^53 - 1. Every message has exactly
its fields; `code` is present only once the program has exited. The tool
stream messages carry no id: a refusal of one has no `re`.

- **Launch.** `argv` holds 1 to 256 strings of at most 8192 characters, none
  with a NUL character; `argv[0]` is an absolute path (no search of `PATH`).
  `cwd` is an absolute path of at most 4096 characters. `env` is an object of
  strings and is the program's whole environment: nothing of the holder's own
  is added, except `TERM=xterm-256color` on macOS and Linux when `env` has no
  `TERM`. It has at most 1024 entries; a name is 1 to 255 characters with no
  `=` or NUL character, a value at most 32767 characters with no NUL
  character. On Windows, where a name is read without case, two names that
  differ only in case are refused; on macOS and Linux they are two variables
  (from 2.1.3-beta.44; an earlier holder refuses them on every OS).
  `cols` and `rows` are whole numbers from 1 to 1000.
- **Launch on Windows: `line` and `conpty`.** A launch may carry two more
  fields, on Windows only; on macOS and Linux either is `bad-field`, and a
  holder from before them refuses either with `bad-field` too.
  `line` is the exact command line the program reads (`CreateProcessW`'s
  `lpCommandLine`), for a program that reads its line in a way no argument
  list can say, such as `cmd.exe /d /s /c` running an npm `.cmd` file.
  `CreateProcessW` starts the program at `argv[0]`, by that exact path with
  no search (`lpApplicationName`), so with `line`, `argv` holds that program
  alone. `line` is only the text that program reads: a command interpreter
  runs what its line says, so `line` gives nothing `argv` could not already
  say. `argv[0]` may not be a batch file (a name ending in `.bat` or `.cmd`,
  in any case, once trailing dots and spaces are dropped): Windows starts a
  batch file through cmd.exe, which would read the line as commands. The
  name checked must be the name Windows opens, so with `line`, `argv[0]` may
  not end in `\` or `/` or have a part made only of dots and spaces, such as
  `.` or `..`, which Windows resolves before it opens the file
  (`C:\x\tool.cmd\.` opens `C:\x\tool.cmd`; a `\\.\` path is refused too).
  The holder checks these rules once more on the full name Windows makes of
  `argv[0]` (`GetFullPathNameW`). `line` is 1 to 32766 UTF-16 units long
  with no NUL character (Windows takes a command line of at most 32767
  units, counting the NUL that ends it): a longer one is `too-large`; an
  empty one, one with NUL, one that is not a string, one with more than the
  program in `argv`, or one for a batch file or a name Windows would change
  is `bad-field`.
  `conpty` is `"bundled"`, or left out for Windows' own ConPTY; any other
  value is `bad-field`. With it, the terminal runs on the `conpty.dll` in a
  `conpty` folder beside the helper's own program file, which starts the
  `OpenConsole.exe` beside it; no path in a message is ever used. The folder
  and both files must be plain (not a link or another reparse point), and
  the holder keeps all three open from that check until the pseudoconsole is
  made: neither file can be written, renamed or removed, and the folder
  cannot be renamed or removed, between the check and the pseudoconsole's
  making; files can still be added to the folder. It
  loads the library by its full path with `LoadLibraryExW`, searching only
  its folder and System32 for what it needs
  (`LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR` and `LOAD_LIBRARY_SEARCH_SYSTEM32`), and
  makes three of node-pty's calls on it: `ConptyCreatePseudoConsole`,
  `ConptyResizePseudoConsole` and `ConptyClosePseudoConsole`.
  `ConptyReleasePseudoConsole`, which node-pty calls after the start, is not
  made, so a session ends as it does on Windows' own ConPTY: when the program
  exits, the holder closes the pseudoconsole. When the folder or a file is
  missing or not plain, or the library does not load or lacks one of those
  calls, the launch gets `io` and nothing is started; a library that lacks a
  call is unloaded again, and a later launch may try again. The app's install
  code can put node-pty's two files in that folder of its copy of the helper
  and check them against node-pty's own before each use, as it checks the
  helper. ~~The app does not yet send either field or copy those files.~~
  **As built in 2.1.3-beta.30 (lanes L5 and L6):** the app puts
  `conpty\conpty.dll` and `conpty\OpenConsole.exe` beside the helper on a
  Windows machine, each checked by its SHA-256 with the helper (the launch
  hash covers all three), and every launch there carries `conpty: "bundled"`;
  when the holder cannot use the bundled files, the app tries that start once
  more on Windows' own ConPTY. It sends `line` only for an npm `.cmd`
  launcher, which then runs through `cmd.exe` with the launcher and each
  argument quoted (`session.ts` `windowsProgramStart`).
- **Launch on Windows: `envBase` and `pathFirst`** (from 2.1.3-beta.30, plan
  C11, step L4.7). Two more fields, on Windows only; on macOS and Linux
  either is `bad-field`, and a holder from before them refuses either with
  `bad-field` too. `envBase` is `"own"` or left out: with it, the program's
  environment is the holder's own (on a host, the ssh logon's) with the
  launch's `env` laid over it, names compared without case, a launch's
  variable taking the base's place under its own spelling, Path keeping its
  name (`Path` when there was none), and a base variable no environment
  block can hold (such as `=C:`) left out. The holder reads its own
  environment at each start and checks the merged result before anything
  is made. `pathFirst`, only with `envBase`, is 1 to 8 absolute folders,
  each at most 4096 characters with no `;`, `"` or NUL, put in that order in
  front of the holder's own Path; without `envBase` it is `bad-field`. As
  built, the app sends `envBase: "own"` with `conpty` on every launch to a
  Windows machine, and no `pathFirst` yet.
- **Launch: `hookKinds`** (from 2.1.3-beta.18). A launch may declare the hook
  kinds its session takes: an array of at most 16 plain words, each 1 to 64
  ASCII letters or digits, none given twice; an empty array is a session that
  takes none. More than 16 words, or a word over 64 characters, is
  `too-large`; any other break of that shape is `bad-field`. A holder launched
  with it takes a `hook.event` of those kinds only (another kind is
  `bad-field`); one launched without it, and a holder not yet launched, takes
  the app's own kinds (below). A holder from before 2.1.3-beta.18 refuses the field
  with `bad-field`; a holder whose hello offers `status` takes it.
- **Launch and attach: `appPid`** (from 2.1.3-beta.24). A
  launch may name the app's own process: a whole number from 1 to 2^32 - 1,
  on every system; anything else is `bad-field`. An attach may name it too,
  by the same rule: the process of the app that attaches. A holder from
  before 2.1.3-beta.24 refuses the field in either with `bad-field`; a holder
  whose hello offers `app` takes it, and the app sends it only then, and only
  to a holder on This computer (a holder on another machine cannot see the
  app's process): in every launch, and in every attach it makes, the
  keeper's after a crash or an update, a restored tab's take-over, the
  Machines page's Re-attach and an attach again after a drop. When the
  launch starts its program, or the attach is taken, the holder reads that
  process's start stamp at once, while the process is sending it: on Windows
  its creation time, the process opened only to read its limited information
  and to wait on it; on macOS its start time; on Linux its start in clock
  ticks after the boot, from `/proc/<pid>/stat`. A process it cannot read,
  or one that is not running, keeps nothing. The id and the stamp together
  are that app process: the same id with another stamp is a process that got
  the id later, and keeps nothing either. The process an attach names takes
  the place of the one before, one that could not be read included (then
  none keeps the holder); an attach that names none leaves the one before as
  it is. So a session the running app took over (after an update or a
  crash) is kept by it as one it launched is. A refused attach changes
  nothing. What it changes is the away clock, below.
- **Launch: `wayland`** (from 2.1.3-beta.25, Linux only; ADR-032 R4). A
  launch may ask for the session's private Wayland data-control socket with
  `true`; any other value, the field on macOS or Windows, and a launch that
  asks while its `env` names `WAYLAND_DISPLAY` or `DBUS_SESSION_BUS_ADDRESS`
  (in any case: the holder sets both) are `bad-field`. A holder from before
  2.1.3-beta.25 refuses the field with `bad-field`; a holder whose hello
  offers `wayland` takes it, and the app sends it only then. The holder makes
  and serves the socket before the program starts (the data-control socket,
  at the end of this section) and adds two variables to the program's
  environment: `WAYLAND_DISPLAY`, the socket's absolute path (or, when that
  path is over the 107 bytes a socket's address holds, its short name in the
  run folder, `/tmp/aicc-<uid>/wl-<sid>`), and `DBUS_SESSION_BUS_ADDRESS`,
  `unix:path=/dev/null`, an address no bus can answer at. Its `term.launched`
  then carries `wayland`: `ok`, or why there is no socket, one of
  `path-too-long` (even its short name would be over 107 bytes: never for a
  session id a holder takes, which is at most 32 characters), `not-private`
  (the session's folder or `sessions/`, or the run folder when a short name
  is needed, is a link, another user's, or open to other users), `in-the-way`
  (something that is not a socket of the user's is where the socket goes, or
  something that is not a link to it is where its short name goes) or `io`.
  Without a socket the program still starts, with no `WAYLAND_DISPLAY` and
  the bus address still set; image paste in that tab is then not
  available. A reply
  to any other launch is as before, with no `wayland`. A later launch after
  one whose program did not start takes the same socket.
- **Attach.** `from` is an offset in the output, as in section 11: past
  `ring_end` is `bad-field`; older than the ring holds is answered from
  `ring_start` with `truncated` true. The app on This computer then holds the
  replay to its end and shows a line of its own saying earlier output is not
  shown, then the last of the replay that the tab keeps, with the screen and
  input modes the part it leaves out set, and, while the
  program runs, asks it to redraw by a resize at the tab's size on the
  console built into Windows, else one row shorter and back (section 11);
  it does not yet restore the screen in use or the
  input modes set before `ring_start`. Typed input goes to the holder as raw
  frames on channel 1, accepted only from the attached connection: raw bytes on
  any other connection or channel are `bad-frame` and a close (but a picture's
  bytes on the paste channel, channel 2, while its `file.put` is open; the
  session's pictures, below). Typed input is
  queued for the program and never waited on: while at most 64 frames of typed
  input wait (the program has stopped reading), more gets `busy` and is not
  taken. The program must never see input with a gap in it, so once one frame
  is refused, every later raw frame on that connection is refused too, each
  with a `busy` of its own, in order, until the app's next `ping`. The app
  keeps each raw frame to at most 64 KiB, sends a `ping` after every 16 frames
  or 1 MiB of typed input, and waits for its `pong` before it sends more.
  When the `pong` comes, the number of `busy` replies before it is the number
  of frames not taken, the last ones before the `ping`: the app sends them
  again. When the stream ends before the `pong`, the app cannot tell which of
  those frames were taken (a `busy` just before the end may be the one a
  connection that fell behind gets, below, not a refusal of input). It sends
  none of them again, so nothing is ever typed twice, and attaches again from
  the last offset it saw: the replay shows what reached the program. A newer
  attach, from any connection, takes the terminal: the older
  connection gets `replaced` and is closed. An attach again on the same
  connection drops what was still queued for the earlier one: after its reply
  comes only the output from its `from`. Nothing live follows `term.detached`
  or `term.ended`. A connection that falls 256 chunks behind the output gets
  `busy` and is closed; it attaches again from the last offset it saw. After
  the program has exited an attach still replays, with `running` false and
  `code`, and nothing live follows.
- **The whole tree.** On Windows the program starts suspended inside a job
  object that ends every process in it when the job closes, so its children
  are ended with it, even if the holder itself is killed. On macOS and Linux it
  leads a new session and process group; ending sends hangup to that group and
  to every other process in the session (a shell puts each job in a group of
  its own), and kill after 2 s. A process that left the session itself (a
  daemon that called setsid) is not reached, as a closed terminal would not
  reach it. Once the program has been reaped and nothing is left in its
  session (or all of it was sent a kill), the holder sends that session no
  signal again: its id may by then name another process. When the program
  exits on its own, the rest of its tree is ended the same way; that is a
  choice, so that no process is left running with no terminal and no holder
  to reach it. The holder stays, so the app can read the last output and the
  exit code: it waits up to 2 s for the output that is still coming before it
  reports the exit.
- **The usual end (capability `usual-end`, from 2.1.3-beta.44).** A launch with
  `usualEnd: true` (the only value; otherwise the field is left out) is a plain
  terminal's. It ends as the app's own terminal would without the helper, not
  by the tree rule above. On Windows the job ends nothing when it closes and
  lets a process leave it; ending closes the pseudoconsole, which ends what is
  attached to that console, and a process with a window or a console of its
  own runs on. The console is closed when the program exits on its own too, so
  a process still attached to it ends then. On macOS and Linux ending sends
  hangup to the first process only, as a closed terminal does, and no kill: a
  process kept from a hangup (`nohup`), or in another session, runs on. A
  holder that is itself ended takes what a closed terminal would: on Windows
  what is attached to its console, on macOS and Linux what the system's
  hangup reaches.
- **The away clock.** With no connection attached, the holder ends its session
  after `away` seconds, counted from its start, from each detach and from each
  attached connection that drops. An attach stops the clock. The clock and an
  attach or a launch are settled under one lock, so an attach at the moment the
  clock runs out either stops it or gets `not-found`, never `term.attached` and
  then the end. A holder that ends this way removes its record and its
  endpoint, as `term.end` does. From 2.1.3-beta.24, a
  holder whose launch or last attach that named one named the app's process
  (`appPid`, above) looks, once a second while nobody is attached, whether
  that same process (its id and its stamp) still runs, and counts its `away`
  seconds from the later of the last detach or drop and the last look that
  found it running. So while the app process runs, the holder does not end by
  its away clock, however long nothing reaches it: an app whose main process
  stalls for minutes (the holder drops its connection after 60 s with no
  frame, section 10) finds it there and attaches again once it recovers.
  Once that process is gone, or cannot be looked at, the clock runs out
  `away` seconds after the last look that found it, as after a dropped
  connection, so a quit, a crash and an update's hand-over to the next
  version (which takes the terminal over within those seconds and launches
  nothing) are as before. A holder launched without `appPid`, and never
  attached by an app that names one, keeps today's clock. One thing this
  changes for the app: a holder kept this way that it can no longer reach
  (its endpoint answers nothing, or the holder does not answer `term.end`)
  no longer ends itself `away` seconds after the app lets go of it. It ends
  once that app process is gone. The app's wait for an agent session's
  earlier holder to end (before a new start of that session) gives up after
  its own cap, and that start is refused, instead of finding the holder gone
  by its away clock.
- **Until it is ended (from 2.1.3-beta.19, protocol change 14).** A holder
  started with `--until-ended` has no away clock. With nobody attached it ends
  once its program has exited; until an app has attached for the first time,
  no sooner than the default 120 s after its start, and one never launched
  ends at that time too. An app attached at the exit is told (`term.exit`),
  and the holder ends when that app lets go. It also ends at `term.end`, or
  with the machine. While nobody is attached it keeps the newest status,
  queues hook events and keeps a relay's stream, as any holder does. Every
  clock is monotonic, never the wall clock.

**Hook events (capability `hooks`, from 2.1.3-beta.8).** This local `hooks` is
only `hook.event` and `event` on a holder's own endpoint; the remote `hooks`
of section 8 (R7) is a separate capability that also carries
`session.prepare`. A Claude Code session's hooks can reach the app through its
holder instead of the hooks gateway. A holder from 2.1.3-beta.8 offers `hooks`
in its hello. The app acks `["core","local","hooks"]` only on the connections
of a Claude Code session, or (from 2.1.3-beta.18) a Codex session, it started
through the holder (on this computer, every such session it holds, from
2.1.3-beta.44), and only
when the hello offers `hooks`; every other connection acks `["core","local"]`
and is never sent a hook event. For such a Claude Code session, while the
hooks gateway is on and listening, the app switches the session's settings
file to the hook mode for every injected event, `PreToolUse` included (from
2.1.3-beta.14; before it `PreToolUse` stayed on the hooks gateway), once the
holder answers `term.launched` and before the attach sends the launch line; a
holder without `hooks` leaves the session on the gateway.

From 2.1.3-beta.18 a held Codex session's hooks go through its holder too.
Codex runs one hook command for every session, and keys its trust on the
command's text, so the app switches no file. The launch its holder runs
carries `hookKinds` (`SessionStart`, `UserPromptSubmit`, `PreToolUse`,
`PostToolUse`, `PermissionRequest`, `Stop`) and, in its environment,
`AICC_HELPER_PATH` (the helper copy), `AICC_HELPER_STORE` and
`AICC_HELPER_SESSION`. These are sent only to a holder that offers `hooks` and
`status`. The app's forwarder (`scripts/ccc-codex-hook.js`) runs
`<AICC_HELPER_PATH> hook` with the event on its standard input, only when that
path's real path is this user's helper copy as the app lays it out (no link at
any level the app made, one name), the store is that helper folder's `store`
and the session has the helper's shape; otherwise it does nothing. A Codex
session that is not held keeps its hook file and the gateway.

The app reads each `event` strictly (on channel 0 only, its fields only, `seq`
from 1, `kind` one of the kinds the session's launch declared (`hookKinds`),
or of the app's own when it declared none (from 2.1.3-beta.18), and the payload's
`hook_event_name`, the payload at most 65,280 bytes and the message at most
64 KiB), drops a `seq` it has seen (an app before 2.1.3-beta.14 also dropped a
`PreToolUse`), takes none while the hooks gateway is off or not listening, and
treats the payload as untrusted text. Fixtures: the `hooks` part of
`helper/fixtures/local.json`.

- **The hook mode.** A CLI runs, as a command hook,

  ```
  aicc-helper hook --store <folder> --session <sid>
  ```

  and writes the event as JSON on its standard input. Either option may be
  left out (from 2.1.3-beta.18): the store is then read from the variable
  `AICC_HELPER_STORE` and the session from `AICC_HELPER_SESSION`; an option
  given wins over its variable, and a variable that is empty or not Unicode
  counts as left out. The hook mode reads its standard input to the end and
  keeps at most 4 MiB: a larger event is lost. The input must be a JSON
  object, at most 32 levels deep, whose `hook_event_name` is one plain word
  of 1 to 64 ASCII letters or digits (from 2.1.3-beta.18; before it, one of
  the kinds the app injects). The app's own kinds, taken when a launch
  declares none: `PreToolUse`, `PostToolUse`, `Notification`,
  `SessionStart`, `Stop`, `UserPromptSubmit`, `SubagentStart`,
  `SubagentStop`, `StopFailure` and, from helper 0.5.0, `PermissionRequest`,
  `PermissionDenied`, `PostToolUseFailure`, `Elicitation`,
  `ElicitationResult` and `Interrupt`
  (a holder from before takes the first nine). Which kinds a session
  takes is its holder's to decide (`hookKinds`, above), and a kind it does
  not take is answered `bad-field` and lost, and that names none of its own
  members twice (the helper would
  read the first, the app's `JSON.parse` the last). A `\u` escape of a code
  unit from D800 to DFFF that is not half of a pair, which Node writes when a
  string is cut inside a pair (a tool's output cut in the middle of an
  emoji), reads as U+FFFD, the replacement character, rather than losing the
  event. It reads the session's record with the store's strict reader and
  connects with the helper's own client, as list mode does: the endpoint's
  checks above, then the hello's `nonce` and `session`. A holder whose hello
  does not offer `hooks` (one from before 2.1.3-beta.8) is sent nothing, not
  even the ack. Otherwise the hook mode sends `hello.ack` with `caps`
  `["core","local","hooks"]` (from 2.1.3-beta.31
  `["core","local","hooks","inbox"]` when the hello offers `inbox`) and one
  `hook.event`, and waits for the reply. To a holder that offers `inbox` the
  event carries `spent` (below): the whole milliseconds the hook mode had
  used of its 2 s when it sent it, so on a new connection after `busy` its
  tries at the door are counted in it, and from 2.1.3-beta.42, on Windows and
  macOS, so is the time its process took to start (below).
  A holder that serves 16 connections already turns the next away at its
  door: its hello, then `error` `busy` with no `re`, then the end of the
  connection. From 2.1.3-beta.31 the hook mode then connects again, about
  every 50 ms, and sends the event again on the new connection, so a burst
  of hook modes costs it time, not its event.
  All of it is done within 2 s of its start. From 2.1.3-beta.42 the hook mode
  counts that from its process's birth where the system says it (Windows and
  macOS), so a slow start comes out of the 2 s, but a run always has at least
  500 ms from where it stands (a process that took over 1.5 s to start so ends
  later than 2 s after it). A birth that cannot be read (Linux and other
  Unix), that is after now, or that is more than 60 s old is not believed: the
  2 s count from the start of the run, as before. It always exits 0 and never
  writes to standard error, and it writes to standard output only to hand
  over the session's canvas decisions (from 2.1.3-beta.31, the session's
  inbox, below): Claude Code adds what a
  SessionStart or UserPromptSubmit hook prints to the conversation, and an
  exit other than 0 (2 above all) changes what the CLI does. Whatever fails
  (no store, a session id that breaks its pattern, an argument that is not
  Unicode, a record whose holder is gone, `busy` all through its 2 s, input whose
  `hook_event_name` is not a plain word, a kind the holder does not take or
  names a member twice, input over 32 levels deep, no reply
  in time) loses that one event, silently. The hook mode writes no file (a
  stale record is left as it is, not removed as list mode removes it) and
  starts no process.
- **The payload** is the event as Claude Code wrote it, sent as compact JSON.
  It is kept as it is when it is at most 48 KiB and at most 31 levels deep
  (the message that carries it is then at most 32). Otherwise `tool_input`
  and `tool_response` become `{"cut": <bytes>}`, the size of what they held
  as JSON, every other string whose JSON (quotes and escapes counted) is
  over 4 KiB is cut, at a character boundary, to its longest beginning that
  is not, and the payload gains `"cut": true` (in place of a `cut` member of
  its own), so a string cut here does not pass for whole. If that is still
  too large or too deep, only `hook_event_name`, `session_id`,
  `transcript_path`, `cwd`, `tool_name` and `agent_id` (from 2.1.3-beta.31,
  so a subagent's event still says whose it is) stay, those that are
  strings, with `"cut": true`: about 25 KiB at most. So a `hook.event` from
  the hook mode always fits the 64 KiB a frame may hold once the session is
  launched.
- **`hook.event`** `{id, kind, payload, spent?}`: `kind` a kind the session takes
  (those its launch declared in `hookKinds`, or the app's own), `payload` a JSON
  object of at most 65,280 bytes as compact JSON (64 KiB less 256, the
  room the `event` around it needs) that names none of its own members twice
  and whose `hook_event_name` is `kind`; `spent` (from 2.1.3-beta.31), when
  given, a whole number of milliseconds up to 2^53 - 1, else `bad-field`
  (a holder from before refuses the member `bad-field`, so the hook mode
  sends it only to one that offers `inbox`). Any connection whose `hello.ack`
  named `hooks` may send it, attached to the terminal or not, within the
  limits above (16 connections, the budget of 20 `bad-field` or `too-large`
  replies in 60 s, the frame's JSON limit). A kind the session does not take; a
  payload that is not an object, names a member twice or whose
  `hook_event_name` is not `kind`; or a field missing, unknown or given
  twice is `bad-field`. A larger payload is `too-large`, before a launch and
  after it, while the frame carrying it is within the frame's JSON limit; a
  frame over that limit (64 KiB once the session is launched) is `bad-frame`
  and a close, as above, whatever it carries. On a connection that did not
  ack `hooks` it is `unknown-type` and a close. The reply is `hook.taken`
  `{re, seq}`, and from 2.1.3-beta.31 `offer` beside them when the holder
  hands the session's canvas decisions to that event (the session's inbox,
  below). The holder only numbers the event and passes it on: it runs,
  opens and writes nothing for it. From 2.1.3-beta.31 the reply comes at
  once, however slowly the app reads: the holder numbers the event and
  queues it, answers, and leaves the writing to the app to its hook pump
  (below), so a hook mode's connection is never held, and never keeps its
  slot, while the app is slow.
- **`event`** `{seq, kind, payload, lost?, spent?, held?, refused?}`, from the
  holder, on channel 0, at most 64 KiB of JSON: its payload is at most 65,280
  bytes and the rest at most 107 (153 for the longest kind a launch may
  declare; 76 more with the three numbers below). Each `hook.event` takes the
  session's next `seq`, from 1, and
  waits in the session's queue of at most 256 events and 2 MiB of payload,
  the oldest dropped first; the next event sent carries `lost`, the number
  dropped before it, and an event with nothing dropped before it has no
  `lost`. One thread of the holder, its hook pump (from 2.1.3-beta.31),
  writes the queue to the attached connection if that connection acked
  `hooks`, oldest first and at once; a connection that did not is never sent
  one. So events go in `seq` order whoever posted them. A connection that
  acked `hooks` gets every waiting event after its `term.attached` reply and
  replay, then each new one; live output may come between them. Each event
  is written within 5 s, and a connection that does not take one in that
  time is closed while it and those after it wait on. While the app reads
  slowly, events wait in the queue, and its bounds hold then as they do
  while no such connection is attached: before 2.1.3-beta.31 the hook
  mode's own connection wrote them, so a slow app held every hook mode back
  instead (the waiting events went within 5 s in all). An event the pump was
  writing when the queue dropped it still counts as sent. No event follows
  `term.detached`, `replaced`, `term.exit`, `term.ended`, or either `busy` an
  attach can end with (the connection fell too far behind, or no thread could
  carry its output): one that comes later waits for the next attach. At an
  app update the app lets go of each connection that acked `hooks` with
  `term.detach`, not a close, and reads the events the holder sent before the
  answer (2.1.3-beta.17, B1f): a Windows named pipe has no half-close, so a
  connection the app only closes stays attached until the app's handle
  closes, and each event written to it meanwhile counts as sent. From
  2.1.3-beta.17 the app's keeper of a session kept for a restored tab not yet
  shown acks `hooks`, so the holder hands it the queue then; the take-over's
  connection gets only what came after. An event
  whose send failed waits for the next attach, and the app drops a `seq` it
  has already seen (section 9). A holder that ends drops its queue.
- **The numbers** (from 2.1.3-beta.31, plan step L13.4, fact F12). To an
  attached connection that acked `inbox` beside `hooks`, an event whose
  `hook.event` carried `spent` carries, after `lost`, all three of: `spent`,
  as its hook mode said; `held`, the whole milliseconds it waited in the
  queue, from its `seq` to its write; and `refused`, how many connections
  the door turned away (`busy`) and, from helper 0.6.0, how many events the
  tool events port did not keep (below), together, since the holder last wrote
  an event, with the numbers or without. Each is a whole number up to
  2^53 - 1. An event
  whose `hook.event` had no `spent` (a hook mode from before) carries none
  of them, and a connection that did not ack `inbox` is sent an event as
  before, whatever its hook mode said. They are for reading how hook modes
  fare under load: none changes what the holder does.

**The tool events port (capability `hook-http`, from helper 0.6.0,
ADR-061).** A held session's CLI can post its two tool events to the session's
holder over HTTP on this computer, so that a tool call starts no process of the
helper's. It is for a holder on the app's own computer only: a holder on
another machine is never started with `--hook-port`, and opens no port. From
2.1.3-beta.43 the app asks for it for a Claude Code session on its own computer,
and writes `http://127.0.0.1:<port>/event` with the header
`X-CCC-Hook-Token` as the two tool events' hooks in the session's settings file;
every other kind stays the helper's command. A session whose CLI would not post
there, or whose holder gives no port, is given the command for all of them, and
the app log says why. Fixtures: the `hook_listen` part of
`helper/fixtures/local.json`, and `hook_http` in
`helper/fixtures/limits.json`.

- **Asking.** `hook.listen` `{id}`, from a connection that acked `hook-http`
  beside `local`, in a holder started with `hold --hook-port`, before the
  launch and once. The holder listens on 127.0.0.1, on a port the system picks,
  and answers `hook.listening` `{re, port, token}`: `port` the number, `token`
  32 random bytes as 64 hex digits, made then. It refuses with `bad-field`
  without `--hook-port`, `busy` when asked a second time or once a launch is
  taken or under way, `not-found` while the session is ending, and `io` when no
  port could be opened. On a connection that did not ack `hook-http` beside
  `local` the type is one it does not allow.
- **Life.** The port stays bound until the holder's process ends, whatever the
  app's connection does and whatever taking a connection reports: a port that
  was let go could be taken by another program, which the CLI would then ask
  before a tool call. The token is in the holder's memory only. The holder
  writes neither the token nor the port in its record, its report, a log line
  or a file.
- **A request.** One request a connection, answered `Connection: close`; a
  second one on the same connection is not read. Only `POST /event`, HTTP/1.x.
  The head is at most 8 KiB; one `Content-Length` is needed, and the body at
  most 4 MiB. All is checked from the head, before any of the body is looked at
  or waited for (what of a refused request's body came in the same read as the
  head is thrown away),
  in this order: its size (431); exactly one `X-CCC-Hook-Token` header equal to
  the token, compared in constant time (401); the request line (400), the
  method (405) and the path (404); a `Host` of exactly `127.0.0.1:<port>` and
  no `Origin` header (403); no `Transfer-Encoding`, no line without a colon
  and no second `Content-Length` (400), one `Content-Length` (411) of digits
  only (400). A head that is not UTF-8 gets 400.
- **Time and room.** The whole request has 2 s from the moment its connection
  is taken; a caller that has not sent its head by then is cut, with no
  answer. At most 32 connections and 8 MiB of bodies at once. With no place
  free, the oldest connection that has not shown the token gives its own up
  once it is 100 ms old; with all 32 shown, a new one waits. A body waits for
  room until its 2 s are up.
- **The answer.** Once the token was right and the head was this port's, the
  answer is an empty 200, whether the event is kept or not. No answer has a
  body, none carries a decision, and the inbox is never offered here. So a
  body that found no room before its time was up, and one that had not come
  whole by then, is not kept, is counted in `refused` and gets that same 200,
  as the 2 s end.
- **The event.** The body is the payload the CLI would give its hook command,
  read exactly as the hook mode reads it (above): a name given twice refuses
  it, broken text is mended, and a large event is cut to its kept fields. Only
  `PreToolUse` and `PostToolUse` are taken, and only where the launch declared
  them, or declared none. It is queued as a `hook.event` is, with the session's
  next `seq`, and the 200 is sent once it is in the queue, never after the app
  has it. One that is over 4 MiB, is not such a payload or is of another kind
  is dropped and counted in `refused`, the count an event carries (the numbers,
  above); nothing of it is written. While the session is ending nothing is
  kept. An event that came this way has `spent`, the whole milliseconds since
  its connection was taken.

**The status line (capability `status`, from 2.1.3-beta.18).** A session's
status line can reach the app through its holder. A holder from 2.1.3-beta.18
offers `status`, last in its hello. The holder only numbers a status and
passes the newest on: it runs, opens and writes nothing for one. Fixtures: the
`status` part of `helper/fixtures/local.json`.

- **The status mode.** A CLI runs, as its status line command,
  `aicc-helper status [--store <folder>] [--session <sid>]` (an option left
  out is read as the hook mode reads it) and writes the status as JSON on its
  standard input. The status mode reads that to the end and keeps at most
  4 MiB. It sends the status only when it is one JSON object, at most 31
  levels deep, that names none of its own members twice, of at most 65,280
  bytes as compact JSON; nothing is cut. An escaped lone surrogate reads as
  U+FFFD, as in the hook mode. It reads the session's record and connects as
  the hook mode does; a holder whose hello does not offer `status` is sent
  nothing. Otherwise it sends `hello.ack` with `caps` `["core","status"]` and
  one `status.set`, and waits for the reply. All of it is done within 2 s of
  its start. It always exits 0 and never writes to standard output or
  standard error; whatever fails loses that one update, silently, and the
  next carries the whole status again.
- **`status.set`** `{id, payload}`: `payload` a JSON object of at most 65,280
  bytes as compact JSON that names none of its own members twice. Any
  connection whose `hello.ack` named `status` may send it, attached or not;
  on one that did not it is `unknown-type` and a close. A larger payload is
  `too-large`; one that is not an object or names a member twice, or a field
  missing, unknown or given twice, is `bad-field`. The reply is
  `status.taken` `{re, seq}`; while the session is ending, `not-found`.
- **`status`** `{seq, payload}`, from the holder, on channel 0, at most
  65,332 bytes of JSON. The holder keeps the newest status only, in one slot:
  each `status.set` takes the session's next status `seq`, from 1 (its own
  count, apart from the hook events'), and replaces the one before. It goes
  to each connection whose `hello.ack` named `status` beside `local` (an
  app's connection; one that acked `status` without `local`, as the status
  mode does, posts and is sent none): the newest the holder holds once, right
  after that connection's ack, before anything else it is sent, then each
  newer one, in rounds that begin at least 100 ms apart (10 a second for the
  session, section 12), the newest posted between two rounds going and the
  ones before it not. A connection is never sent a `seq` twice, nor an older
  one after a newer. No status follows `term.detached`, `replaced`,
  `term.exit`, `term.ended`, or either `busy` an attach can end with. The app
  drops a `seq` it has already seen. A holder that ends drops its status.

**The Codex status, from the session file (from 2.1.3-beta.25; the fields
named below from helper 0.5.0, 2.1.3-beta.42).** A launch that sets
`AICC_HELPER_STATUS_FROM=codex-session-file` has the hook mode read Codex's
one session file at each hook event (the whole of it, to 32 MiB, at a
session's start, a prompt and a `Stop`; its last 512 KiB at every other
event, a tool's before and after) and post numbers and labels with
`status.set`: never a text, a path or a folder of the file. The file is
`sessions/<year>/<month>/<day>/rollout-<stamp>-<conversation>.jsonl` under
`CODEX_HOME` (or `.codex` under the home folder), matched to the event's
`session_id`; each folder below the home folder and the file are this user's
own and no link (but `sessions`, which may be a link to the user's own
`.codex/sessions`), and the file is at most 1 GiB. The payload's fields, each
optional: `model`, `effort`, `window`, `tokens`, `last`, `at` and `limits`
(the newest report of any limit, as before; from 0.5.0 with `at`, the time of
the line that gave it, which is not always the count's: the app dates the
five-hour and weekly pair by it, and a status with `now` and no `limits.at`,
which is a line with no time that reads, is of a time not known; for a helper
from before 0.5.0, which sends neither, the status's own `at` is used), and
from 0.5.0:

| Field | What it holds |
| --- | --- |
| `reports` | at most 8 entries, the newest report of each limit by its id: `{id, name?, plan?, at?, primary?, secondary?, credits?}`, each window as in `limits`. `credits` `{has, unlimited, balance?}`, or `{none: true}` when the report says there are none now, only on the account's own limit (`codex`) |
| `lines` | `{added, removed}`, the lines the conversation's completed edits added and removed, counted over the whole file |
| `now` | the helper's wall clock when it read the file, in milliseconds since 1970 (UTC). A report's age is `now` less its `at`, both by the machine's clock, so a wrong clock there does no harm and an old report is old in the app. A report with no time that reads, or later than `now` by more than a minute, is of a time not known: the app never calls it new |
| `ms` | the time of the conversation: the turns recorded as done before this session, and the time since it began |
| `rights` | what the conversation's settings say the session may do: `{turn?, conv?}`, the running turn's and the conversation's, each `{sandbox, asks, reviewer, wider?, plan?}` with `sandbox` one of `read-only`, `workspace`, `none`, `other`; `asks` one of `on-request`, `never`, `other`; `reviewer` one of `user`, `assistant`, `other`; `wider` and `plan` only `true`. Labels alone: no path, folder or policy text. Not sent at a session's start or a prompt (the newest may be the last run's), and not by a part of a longer file that does not decide both. A status without it leaves the app's as it was |

Read by its end alone, a file longer than 512 KiB posts the parts above
`reports` and `now` only: the app keeps what the last whole read said of the
rest. `lines` and `ms` are left out, never a part, for a file over 32 MiB or
with a line of an edit over 8 MiB. The app drops any name it does not keep, so an
older app shows what it did. Of a file over 32 MiB the holder reads its last 32 MiB, for the reports alone.

- **While a turn runs.** The holder also reads the status itself: from a
  `UserPromptSubmit`, `PreToolUse` or `PostToolUse` hook event of the main
  agent until its `Stop`, it looks at the last session file an event named
  every 15 seconds (a tool's event does not put the look off), reads it, to
  32 MiB, only when its size changed since it last looked, and posts what it
  reads as a status. After the `Stop` it looks once more, 15 seconds later,
  whatever the size, for figures Codex wrote after its hook had read the file,
  and then no more; a prompt or tool event of a new turn drops that look, and
  so does another conversation's start. A look that a `Stop` or a new turn
  overtook is not posted: the hook mode's own status is the newer one.
- **On Windows.** The same read with Windows paths: `CODEX_HOME` or
  `.codex` under the profile folder, a drive path of plain names, the file
  under it (the drive letter compared without case). No link or junction is
  followed below the `sessions` folder, which itself may be a link to the
  user's own `.codex\sessions`. The owner of a file is not read there, as
  the field mode's file is not.

**Tool streams (capability `mcp`, from 2.1.3-beta.10).** A session's tool
server can be a relay that its CLI starts, carrying the session's tool calls
through its holder to the app, so the Conductor tools no longer depend on a
port of one app run. These are the three messages section 8 names for R8, on
a holder's own endpoint. A holder from 2.1.3-beta.10 offers `mcp` in its
hello. From 2.1.3-beta.11 the app acks it and names the relay to a held
session's CLI ("What the app wires", below). The holder only numbers a stream
and passes its messages on: it reads no message, and runs, opens and writes
nothing for one. Fixtures: the `mcp` part of `helper/fixtures/local.json`, and
for kept streams (capability `away`, from 2.1.3-beta.12, the tool half of
protocol change 9) its `away` part.

- **The relay mode.** A CLI starts, as a tool server on its standard input
  and output,

  ```
  aicc-helper mcp --store <folder> --session <sid>
  ```

  as its own child, with pipes and no shell. The store and session come from
  the command line alone, never from the environment, which a CLI may pass
  almost none of. The relay reads the session's record with the store's
  strict reader and connects with the helper's own client, as list mode and
  the hook mode do: the endpoint's checks above, then the hello's `nonce` and
  `session`, with 2 s to connect and 2 s for the whole hello line. A holder
  whose hello does not offer `mcp` (one
  from before 2.1.3-beta.10) is sent nothing, not even the ack. Otherwise the
  relay sends `hello.ack` with `caps` `["core","local","mcp"]`, and
  `["core","local","mcp","away"]` when the hello offers `away` (a holder
  from before 2.1.3-beta.12 is sent nothing new), `mcp.open`
  for its one stream, number 1, and a `ping`: the holder answers a
  connection's messages in order, so the `pong` says the open was taken (a
  refusal comes before it), and the relay reads nothing on standard input
  until it comes, 10 s at most. Then it sends each line it reads as one
  `mcp`, and writes the message of each `mcp` the holder sends on that stream
  as one line on standard output, as compact JSON. It passes whatever method
  comes, in the order it came, and waits for no `initialize`. It pings when
  it has sent nothing for 15 s, so the connection is not dropped as idle.
  With `away` acked it holds and answers some calls while the app is away
  (kept streams, below). Standard output is written
  by a thread of its own, so the relay sees the end of its stream even while
  the CLI is not reading; at most 64 MiB of lines wait for the CLI (one more
  and the relay exits 1), and once the holder ends the stream or the
  connection is lost those still waiting have 5 s to go; at the end of its
  input the relay exits at once and drops them.
  A line that is not one JSON object or array (an empty line, text that is
  not JSON, a value more than 31 levels deep, an escaped lone surrogate), or
  whose message is over 1,048,320 bytes as compact JSON, is dropped and the
  next line read; a line over 1 MiB is read to its end and dropped the same
  way. It exits 0 when its standard input ends, after `mcp.close`. It exits 1
  as soon as its stream cannot be had or cannot go on: a command line it does
  not take, no record or no holder, a holder without `mcp`, `not-connected`
  to its open, `busy`, no `pong` to the open in time, an `mcp.close` from the
  holder, any other `error` but `too-large` (and, with `away` acked, but a
  `not-connected` once the stream is had, which refused one message), a CLI
  64 MiB behind, or the connection lost.
  An input that ends at once still exits 1 when the stream was never had.
  Standard output carries only the messages: it
  prints nothing else, writes nothing on standard error and writes no file.
- **`mcp.open`** `{stream}`, from a connection that acked `mcp` and is not
  attached to the terminal, for the one stream it may have open at a time
  (`stream` its own number for it, a whole number from 1 to 2^53 - 1). From
  then on that connection is a relay for the rest of its life: a
  `term.launch`, `term.attach`, `term.resize`, `term.detach` or `term.end`
  from it is `unknown-type` and a close, as raw bytes from it are
  `bad-frame` and a close. An attached connection opens no stream
  (`bad-field`), nor a relay a second one while one is open (`bad-field`).
  The holder numbers each stream itself, from 1, never using a number twice
  in its life, and sends `mcp.open` with its number to the attached
  connection that acked `mcp`. With no such connection attached the answer
  is `not-connected` (a relay that acked `away` has its stream kept instead,
  below); with 8 streams open, kept ones among them, `busy`. Neither refusal
  takes a number.
  Only an attach that carries live output takes tool streams: one that only
  replays a program that has exited takes none, and ends any its connection
  had.
- **`mcp`** `{stream, message}`: `message` is a JSON object (one JSON-RPC
  message) or an array (a batch). From a relay, on its stream, it goes to the
  attached connection on the holder's number; its message is at most
  1,048,320 bytes as compact JSON (1 MiB less 256, the room the `mcp` around
  it needs), or it is `too-large` and nothing is passed on, while the stream
  goes on. From the attached connection, on a stream it was sent `mcp.open`
  for, it goes to that stream's relay on the relay's number; its message is
  at most 16,776,960 bytes (16 MiB less 256), or it is `too-large`. A number
  that is not one of the sender's open streams is `not-found`. Each side
  sees only its own number for a stream, so neither can name another's.
- **`mcp.close`** `{stream}`: from a relay, its stream ends and the attached
  connection is told (`mcp.close`, on the holder's number). A relay whose
  connection goes without it (a CLI's end does not always end its tool
  server's input) ends its stream the same way. The attached connection does
  not send it (`not-found`): its streams end with its attach. When it lets
  go (`term.detach`, a newer attach, `term.exit`, falling behind or no thread
  for its output, a dropped connection) every stream it carried ends and
  each relay is told, on the relay's number, except a stream whose relay
  acked `away`, which is kept (below); it is not told itself, and no tool
  message follows its last word, as no hook event does. A holder that ends
  tells no one: each relay reads the end of its connection.
- **What the app wires (2.1.3-beta.11).** Each connection of a held agent
  session (on this computer, from 2.1.3-beta.44, every one the helper can
  hold) acks
  `mcp`, and the session's CLI is given the relay as its `conductor` tool
  server: the helper copy's path, then `mcp --store <folder> --session
  <sid>`. A Claude Code session's per-session MCP config file is switched to
  it once the holder launched the session and before its launch line is
  typed; a CLI that names its tool servers in its launch flags gets it in the
  launch the holder runs instead, in place of the loopback address, its
  switch and its credential variable. The server keeps its name, so the
  tools a session is allowed and their approvals apply unchanged. The app
  serves a stream only for a session it switched, under the tab's id, and
  only while its tool server is started. A session that cannot be switched
  (no `mcp` in its holder's hello, the helper copy not known, the tool
  server not started, no conductor entry of the app's in the file or the
  launch, the file not written, a path that cannot be given exactly, a
  launch through cmd.exe whose quoting rule cannot carry the relay's
  arguments, or a relay form the helper would refuse) keeps the
  loopback route, with one log line. A run of the app's own is never
  switched.
- **Kept streams (capability `away`, from 2.1.3-beta.12).** A holder offers
  `away`, and only a relay acks it, beside `mcp` (without `mcp` it keeps
  nothing). For a stream whose relay acked it, while the session's program
  runs: when the attached connection lets go, the stream is kept with no app
  side and its relay is sent `mcp.away` on its number, in place of
  `mcp.close`; and an `mcp.open` while no connection takes tool streams is
  taken, numbered and kept the same way, and answered `mcp.away` in place of
  `not-connected`. A kept stream counts toward the 8. An `mcp` from its relay
  is `not-connected` and the stream goes on, as is one the holder reads after
  the stream left the app it was with. The next attach that takes tool
  streams (it acked `mcp` and carries live output) is given every kept
  stream: `mcp.open` on the holder's number, as for a new one, in the order
  they were opened, then `mcp.back` to each relay on its number. A stream
  kept just after such an attach took tool streams (the connection it was
  with let go at that moment) is given to it the same way within a quarter
  of a second. A relay that did not ack `away` is served as before. A session keeps nothing past its
  program: once the program has exited each kept stream ends, its relay told
  `mcp.close` within a quarter of a second, and an `mcp.open` before the
  launch or after the exit is `not-connected`, `away` or not. A kept stream
  does not hold the session open: the away clock runs as it does without one.
- **The relay while away.** With `away` acked, of each message it passes the
  relay reads whether it is a call (an object with an `id`, a string or a
  number, and a `method`, a string) and that call's `id` and `method`, and of
  each message from the app whether it is an answer (an object with an `id`
  and no `method`) and its `id`: nothing more, and every message goes on
  exactly as it came. A call passed to the app and not yet answered is
  remembered by its id, 64 at most (past that the oldest is forgotten and
  falls to the CLI's own timeout), and the app's answer clears it, as does a
  cancel (`notifications/cancelled`) the CLI sends for it; a batch
  is no call, so the calls in one are not remembered. Only an id
  that is a string, or a whole number written in plain digits, at most 15 of
  them, is remembered, as only such an id comes back from the app as it went.
  On `mcp.away` each remembered call is answered at once with the fixed
  answer below: it reached an app that is gone, and it is never sent a second
  time, as a tool call may not be safe to repeat; an answer the app sends to
  one all the same is dropped. From then on a call read from the CLI is held,
  not sent: at most 32 calls and 4 MiB of them (as compact JSON) wait, and a
  call past either is answered at once. Each held call has 30 s, then gets the
  fixed answer and is dropped (4 s in a build with debug assertions, the one
  the helper's tests run; the installers carry the release build). Anything
  else read meanwhile is dropped, except a cancel
  (`notifications/cancelled`) of a held call, which drops that call with no
  answer. A batch (an array) is answered at once, with one array of the fixed
  answer to each call in it, and never held. On `mcp.back` the held calls go
  to the holder in the order they came, and then everything is as before. The
  fixed answer has ADR-030 D1's words (from 2.1.3-beta.42 they are true both
  while the app updates and when a link drops; a holder kept from before says
  "AI Code Conductor is updating, try again shortly"). To `tools/call` it is a result the
  model reads,
  `{"jsonrpc":"2.0","id":<id>,"result":{"content":[{"type":"text","text":"The app is not connected, try again shortly"}],"isError":true}}`;
  to any other call, a JSON-RPC error,
  `{"jsonrpc":"2.0","id":<id>,"error":{"code":-32603,"message":"The app is not connected, try again shortly"}}`.
  The relay's exits stay: 0 at the end of its input, 1 when its stream ends
  from the holder's side or the connection is lost.
- **What is not here yet.** A kept stream is given to the next attach of the
  same holder, which within one run of the app is the app again: it attaches
  by itself after a dropped link. From 2.1.3-beta.17 it is given to a new
  run of the app too, after an update on Windows: the update lets a held
  agent session's CLI run on and records it (S16 step 4), the next start
  keeps it for its restored tab, and that tab's attach is given each kept
  stream (step 5); on such a stream the tool host first sends
  `notifications/tools/list_changed` to a CLI that lists its tools again
  (Claude Code; step 6). From 2.1.3-beta.17 (B1d) the next start serves a
  session kept for a restored tab that is not shown yet. 3 s after Resume its
  keeper attaches again with mcp, so the holder gives it the kept streams,
  and the app serves them under the tab's id. The tab's take-over attaches in
  its place later, and the streams are given to it in turn. A call in flight
  at that moment is answered with an error, and a retry works. Elsewhere an
  update ends every agent session, and
  after a crash an agent session is not shown again. A relay that did not ack `away` (its holder does not offer it) whose
  stream ended stays ended: when the app's connection to a session's holder
  drops and comes back, that session's CLI has no tool server until it
  starts one again (in Claude Code, /mcp) or the session is restarted. Nothing tells a
  CLI that its tool list changed after the app came back. The app's side,
  when it sends `mcp`, must keep each message to what the holder reads: JSON
  with no escaped lone surrogate and at most 31 levels deep, or the frame is
  `bad-frame` and its connection is closed.

**Screen reads (capability `screen`, from 2.1.3-beta.12).** Protocol change 5
(ADR-030), written by the slice that first uses it. The holder keeps the
session's screen: every byte of output goes to the ring first, and then to a
screen of the session's size with 200 lines of scrollback, for the session's
whole life, attached or not; a resize resizes both. A connection that acked
`screen` asks about it with two read-only requests, answered from that
screen whether or not the connection is the attached one. Neither attaches,
types, resizes or ends; neither moves an offset, replays anything or changes
which connection is attached; and the holder decides nothing from what a
screen shows (ADR-030 row 4). A relay (a connection that opened a tool
stream) asks for neither: `unknown-type` and a close, as for the terminal
messages. From 2.1.3-beta.13 a plain terminal's connections ack `screen`,
and a take-over asks `screen.read` once, before its attach, for the
holder's size: a tab at that size has its replay shown as it comes, and one
at another size has it written at the holder's size (from 2.1.3-beta.15;
nothing waits for the tab to reach that size from 2.1.3-beta.43)
(src/main/session-helper/helper-pty.ts). From 2.1.3-beta.14 a held Codex
session's connections ack `screen` and `title`, and the app's composer rule
for that session reads `screen.read` each time it looks, in place of a pane of
its own (src/main/providers/codex/session-screen.ts). From 2.1.3-beta.15 only
a connection that acked both reads it: one that acked `screen` alone (a holder
that offers no `title`) gets main's own pane, since the title's spinner is the
rule's only busy sign while a reply streams. From 2.1.3-beta.21 (ADR-032) a
helper tab on another machine whose CLI reads pictures through the clipboard
stand-in (below) acks `screen` and `title` on its own connection, and the
Claude package's clipboard paste reads `screen.read` for Claude Code's
`[Image #N]` placeholder after the paste key (src/main/providers/claude/
run-screen.ts holderPlaceholders). From 2.1.3-beta.43 a take-over on another
machine reads the holder's size as one on this computer does; a tab whose CLI
reads no pictures that way acks `screen` alone for it, and a holder that
offers no screen reads cannot say its size, so its replay is shown as it
comes. Nothing else in the app asks yet.

- **`screen.read`** `{id}` is answered `screen.rows`: `cols` and `rows`, the
  screen's size; `cursor` `{row, col}`, the cursor's cell from 0 (its column
  is `cols` while a wrap is pending after the last cell was written);
  `modes`; `title`, only on a connection that acked `title` (below); `cut`;
  and `lines`, the rows of the screen in use from its top,
  below any scrollback. Each row is what the app's readers take from a row
  of xterm.js (`readXtermScreen`): `text`, the row's characters (an empty
  cell a space); `typed`, the same with every dim cell blanked; `inverse`,
  the same with every cell that is not inverse blanked (a blanked cell is as
  many spaces as its character has UTF-16 units), each with its trailing
  white space trimmed; `width`, the screen's columns; and `end`, the cell
  just past the last one that is not blank. The modes are fixed words and
  yes or no values, never bytes to pass on: `screen` (`normal` or
  `alternate`), `bracketed_paste`, `application_cursor` (application cursor
  keys), `application_keypad`, `mouse` (`none`, `press`, `press-release`,
  `button-motion` or `any-motion`), `mouse_encoding` (`default`, `utf8` or
  `sgr`) and `cursor_hidden`. No other mode is answered: the screen does not
  keep focus reporting, synchronized output, the keyboard protocols, wrap
  (it always wraps) or insert mode, and keeps origin mode without a way to
  read it.
- **`screen.tail`** `{id, count}`, `count` 1 to 200, is answered
  `screen.lines`: `cut`, and `lines`, the last `count` lines of scrollback
  and screen together, oldest first (fewer when fewer are held; the
  alternate screen has no scrollback). Each line is `text`, its cells up to
  the last one that holds a character (an erased cell holds none, a written
  space does), as the Watchdog's pane gives a line
  (`translateToString(true)`), and `typed`, the line's cells with every dim
  one blanked, its trailing white space trimmed.
- **The title (capability `title`, from 2.1.3-beta.14).** A holder offers
  `title` after `screen`, and it counts only beside `screen`. On a connection
  that acked both, `screen.rows` carries `title`: the window title the
  session's output last set with OSC 0 or OSC 2, as xterm.js takes it
  (everything after the first `;`, a later one replacing it; OSC 1, the icon
  name alone, leaves it), and empty when the output set none. The first C1
  control (U+0080 to U+009F) in the string ends it at ST (U+009C) and drops
  it at any other, keeping the earlier title, as xterm.js does (from
  2.1.3-beta.15); the other control characters are dropped (DEL too, which
  xterm.js keeps, as no title on the wire holds a control character), and it
  is bounded: the screen keeps the first 1 KiB
  of an OSC string and its first 16 parts between `;`s, so a title is cut at
  its fifteenth `;`, and at most 1024 characters of it are kept. It is counted
  before the rows in the one message, so it is never left out. A connection
  that did not ack `title`, and every connection to a holder from before it
  (which does not offer it), get `screen.rows` as before, with no `title`.
  The app refuses a `title` on such a connection, and one that is not text,
  holds a control character or is over 1024 characters. From 2.1.3-beta.14 a
  held Codex session's connections ask for it (its composer rule reads the
  spinner in it); nothing else in the app does.
- **One message.** Each answer is one message within what a frame to the app
  holds (1 MiB of JSON). Rows that do not fit are left out from the top of
  `screen.rows` and from the oldest end of `screen.lines`, and the answer
  says so with `cut` true; `lines` then holds the bottom rows (the first is
  row `rows` less their number) or the newest lines. A screen of a common
  size is never cut; one of 1000 by 1000 wide characters is.
- **Widths.** The screen counts a character's cells by current Unicode, and
  xterm.js 6.0.0 by Unicode 6, so a row holding a character the two count
  differently can differ from the app's own terminal. The rows of the screen
  corpus where they do are named in `helper/tests/screen.rs`.
- **Other differences from xterm.js.** Four more, none of them in the
  screen corpus, so no test compares them. The screen does not draw the
  replacement character (U+FFFD, which is also what a byte that is not UTF-8
  is in the app's terminal), where xterm.js draws it in one cell, so the
  rest of that run of text sits one cell to the left. It has no line drawing
  character set (`ESC ( 0`), so those characters stay the letters they were
  sent as. A change of width cuts or pads each row, where xterm.js can
  wrap the lines of its normal screen again. And the title differs where the
  screen's parser (vte 0.15.0) reads a string otherwise than xterm.js, limits
  of that parser: an OSC 0 or 2 cut short by CAN or SUB still sets the
  title, where xterm.js drops it (the parser tells only whether BEL ended a
  string); U+009D begins no string, outside a string or inside one, where
  xterm.js begins an OSC there; and a string that a C1 control ends in
  xterm.js (ST, U+009C, which sets its title; any other, which drops it)
  ends for the screen only at the next BEL, ESC, CAN or SUB, so the rows can
  differ from that control on (what xterm.js prints or carries out after it
  is not on the screen's rows), and the title U+009C sets comes then. DEL in
  a title is dropped, where xterm.js keeps it (above).
- **The bound.** A CSI parameter above 9999 reaches the screen's parser as
  9999, as main cuts it for its own panes, so a repeat (`CSI n b`) writes at
  most 9999 cells and no other sequence's work grows with its parameter; an
  OSC string is kept to its first 1 KiB, and DCS, SOS, PM and APC strings are
  not kept. A screen whose parser fails is no longer kept: a read then gets
  `io`, and the output, the ring and the attached connection go on.
- Vectors: the `screen` part of `helper/fixtures/local.json`.

**The session's pictures (capability `paste`, from 2.1.3-beta.21; ADR-032;
probe PH1 passed).** `file.put` brings one picture from this computer to a
remote session's holder, for the CLI's own clipboard paste there (the
clipboard stand-in, below). A holder from 2.1.3-beta.21 offers `paste` in its
hello on every system. The app acks it only on the connection of a helper tab
on a remote machine, never for a session on this computer, whose pictures go
through this computer's own clipboard (ADR-032 decision 8). A holder never
sends `file.put`.

- **`file.put`** `{id, name, size, sha256}`. `name` is `paste-<n>.png` or
  `paste-<n>.jpg`, `<n>` a decimal number of 1 to 9 digits with no leading
  zero; any other name, or one already in `paste/`, is `bad-field`. `size` is
  1 to 20 MiB (20,971,520 bytes), and with what `paste/` holds the session
  keeps within 100 MiB there: over either is `too-large`. `sha256` is 64
  lower-case hex characters. Every refusal comes before a byte is taken.
- **The bytes** follow as raw frames (kind 1) on channel 2, the paste channel,
  from the same connection, each at most 64 KiB, `size` bytes in all, in
  order. A byte past `size` is `too-large` and ends the upload, its file
  removed. Raw bytes on channel 2 with no upload open are `bad-frame` and a
  close, as on any other channel. Typed input on channel 1 is not held up by
  an upload.
- **Where it goes.** The holder makes `sessions/<sid>/paste/` in the session
  folder beside the store (`<store>/../sessions/<sid>`, section 1) when it is
  missing, 0700, and `sessions/` and the session folder above it the same
  way; each of the three must then be a real folder, not a link, and on macOS
  and Linux also the user's own and open to nobody else, else `io` (on Windows
  the link check is the one made: owner and mode are not read). It writes the
  bytes to a new file `paste/.part-<n>` (0600; made new,
  never through a link and never over a file). After the last byte it checks
  the SHA-256: equal, it renames the file to `name`, removes the picture before
  it, and answers `file.stored` `{re, sha256}` within 10 s of the last chunk;
  not equal, it removes the file and answers `bad-field`. With 30 s and no
  chunk the upload ends with `timeout` and its partial file is removed, as
  for one whose connection closes, detaches or is replaced. At the session's
  end the holder removes the pictures and any partial file in `paste/`, then
  the folder itself; `paste/` also goes with the session folder (`unsession`,
  section 1; the Check's `sweep`).
- **A frame begun in the chunk wait.** A frame whose first byte comes within
  the holder's 30 s chunk wait is read whole, within 60 s of that byte, even
  when the wait runs out meanwhile, and the connection stays up. When the wait
  did run out meanwhile, a chunk of the picture with bytes in it is still
  taken as usual; after any other frame, an empty chunk among them, the upload
  then ends with `timeout`. This is an exception to the rule above (a
  connection) that each limit is for the whole frame.
- **On a Windows host (from 2.1.3-beta.30, plan step L4.6; ADR-032 R1 and
  probe PR4; from helper 0.5.0 it is the Windows part of `picture`, below, and
  the picture is removed once it is on the clipboard).** A CLI there reads a
  pasted picture from that machine's own
  clipboard, so after the rename the holder also puts the picture on the
  clipboard of its own window station, where its CLI runs as its descendant
  (each SSH connection is its own logon with its own window station, so this
  is never the console user's clipboard). It does so only when the first
  bytes it took begin as the name's type does (PNG `89 50 4E 47 0D 0A 1A
  0A`, JPEG `FF D8 FF`); other bytes are stored as above and put on no
  clipboard. It starts its own program once more as a hidden mode
  (`__clipboard <name>`, `helper/src/hostclip.rs`), in `paste/`, holding
  none of its handles, with no console, and waits up to 8 s for it, then
  ends it. The mode opens the file once (not a link, at most 20 MiB) and
  keeps that open, allowing others to read it and not to write, delete or
  replace it, while it decodes the file with Windows' own GDI+
  (`gdiplus.dll` from the system folder, no codec but Windows' own), so what
  GDI+ reads is the file it checked. It takes at most 2^25 pixels, writing
  them once, into the memory the clipboard takes, and from a message-only
  window of its own empties the clipboard and writes CF_DIB (32 bits a
  pixel, rows from the bottom) and, for a PNG, the registered `PNG` format
  holding the file's own bytes; what it wrote stays after it ends. The answer is then
  `file.stored`, still within 10 s of the last chunk. When the clipboard
  write fails or runs out of time it is `io` with `re`, its text naming the
  clipboard and why, and the picture stays stored (a later `file.put`
  replaces it as usual). A holder that does this offered `clipboard` in its
  hello (from 2.1.3-beta.30, plan step L4.6 carried in lane L8 part 2, to
  beta.41); a holder from helper 0.5.0 offers `picture` instead, and the app
  takes a Windows tab's image paste from a holder that offers `picture`, or,
  as before, `clipboard`, and for any other says why image paste is not
  available in that tab. This paragraph is what a holder of helper 0.4.0 and
  before does; the next ones are what 0.5.0 does.
- **What it is not.** The reply carries no path, and nothing is pasted or
  typed from it: the app then sends the CLI's own paste key as typed input on
  channel 1 (ADR-032 decision 3), and the CLI reads the picture through the
  stand-in, or on a Windows host from the clipboard. The holder decides
  nothing about the picture and never reads it (ADR-030 row 4); on a Windows
  host only the short-lived mode above does.

**The clipboard stand-in (from 2.1.3-beta.21; ADR-032; probe PR1 passed on
the Rocky test host, 28 Nov 2026).**
On a Linux host Claude Code reads a picture by running `xclip` or `wl-paste`,
which it finds by `PATH` (ADR-032's table). The stand-in is two scripts,
`xclip` and `wl-paste`, in `sessions/<sid>/bin/` (the folder 0700, each script
0700, not the 0600 of the other session files, section 1). Until
2.1.3-beta.41 the app wrote them, through the `files` fixed script (its values
then carried this build's helper folder and `clip`, or `none`); from
2.1.3-beta.42 (lane MACP41, stage 6) the holder writes them itself, from the
launch's `pictures` (the Linux part of the picture request, below), and the
app's script table has no stand-in value in `files`, no `standin` script and
no `wlsock` script. Each script is two lines:

```
#!/bin/sh
exec '<helper>' clip --store '<store>' --session '<sid>' --as <name> [--real '<path>'] -- "$@"
```

`<helper>` and `<store>` are the session's helper and store paths, `<name>` is
the script's own name. A link alone could not name the session: the CLI runs
it by `PATH` as `xclip`, and `/proc/self/exe` is the helper binary. `--real` is
the absolute path of the real tool of that name, as the holder finds it on its
own `PATH` outside the session's `bin/`, and is left out when there is none. No
path holding a single quote, a backslash, a colon or a control character is
written (the closed set has no word of its own for it: `io`, below). The
launch puts `sessions/<sid>/bin` first on `PATH` where that folder is there:
core's `remoteLaunchSpec` (`src/main/remote-helper/session.ts`, through
`pictureBinFolder`) does it inside the `-c` wrapper text, after the rc files,
when the Claude package's remote launch says its CLI runs clipboard programs
(`pictures: 'programs'`, a `RemoteLaunch` field, not a variable:
`remoteLaunchSpec`'s check of the provider's environment refuses a variable
the launch sets itself, `PATH` among them). The wrapper text
(`CLIP_STAND_IN_WRAPPER`) is
`if [ -d "$1" ] && [ ! -L "$1" ]; then PATH="$1${PATH:+:$PATH}"; export PATH; fi; shift; exec "$0" "$@"`,
the folder the first argument after the program, so no host path is in the
text and an empty `PATH` gets no trailing colon. The test `[ -d ... ] && [ ! -L
... ]` is the whole of the app's part: a folder the holder never made (a Mac's,
a session with no pictures, a name the scripts cannot hold), or a link in its
place (which the holder refuses too: `not-private`, nothing written through
it), changes nothing, and the same text is sent whatever the machine's system. The same step is in each
form that runs shell text (after a post-connect command, the tail of fish and
csh, the shell the command opened: each guarded the same way). Where no shell
text runs (a login shell outside the sh family with no command: the program
starts itself) the launch says `programs-path` instead, and the holder puts
`bin/` first on the program's `PATH` itself when it made the scripts. A folder
that holds a colon, a single quote, a backslash or a control character gets
no `bin` argument; the session starts, the holder answers `file.put` with
`no-reader` and `why` `io`, and the tab says so (the picture paragraph below).
`bin/` is removed with the session's folder, by the app's `unsession` (one
owner: the holder's end removes `paste/` only).

A start that attaches to a session kept until it is ended runs no `files`
exec and, from 2.1.3-beta.42, no read of the stand-in or the socket: the
holder's hello says whether it takes pictures (`picture`; a holder kept from
2.1.3-beta.25 to beta.41 offers `wayland` or, on Windows, `clipboard`, and
serves the tab by what its own launch made, a PNG only for a CLI that reads
the clipboard itself), and a holder that offers none of them is told so in
the paste hint ("start this tab again to paste pictures into it").

```
aicc-helper clip --store <folder> --session <sid> --as xclip|wl-paste [--real <path>] -- [args...]
```

`--session` must match the session id pattern, so no path part reaches a
folder name, and each option is given once; `--` ends them. `--store` is an
absolute path of plain names below a folder of its own. The mode reads only
`sessions/<sid>/paste/` beside the store (by the store's own parent, never
through `..`): the store's parent, `sessions`, the session's folder and
`paste/` must each be a real folder of the user's own, 0700, never a link.
The current picture is the file there named `paste-<n>.png` or
`paste-<n>.jpg` (with more than one, the highest `<n>`; two names sharing it
are no current picture), a regular file of the user's own of 1 byte to
20 MiB, opened without following a link and without waiting, that begins
with its type's
signature (PNG's eight bytes, JPEG's `FF D8 FF`: text under a picture's name
is no picture); its type, `image/png` or `image/jpeg`, comes from its name.
It answers only these shapes, Claude Code's (PR1 read the exact argument
lists Claude Code 2.1.332 sends, on the Rocky test host: `-selection clipboard
-o -t TARGETS`, then `-selection clipboard -o -t image/png`; and, with
`WAYLAND_DISPLAY` set, `--list-types`, then `--type image/png`):

- as `xclip`: `-selection clipboard`, `-o` and `-t TARGETS`, in any order,
  each once: it prints the current picture's type and a line end, and exits 0;
- as `xclip`: `-selection clipboard`, `-o` and `-t <type>`, `<type>` the
  current picture's type: it writes the picture's bytes and exits 0;
- as `wl-paste`: `--list-types` (or `-l`): it prints the type and a line end,
  and exits 0;
- as `wl-paste`: `--type <type>` (or `-t <type>`), with or without
  `--no-newline` (or `-n`), `<type>` the current picture's type: it writes the
  picture's bytes and exits 0.

With no current picture, each of those prints nothing and exits 1 (a list,
and a read of `image/png` or `image/jpeg`). Any other
use (another shape, another type, a text read, a write to the clipboard) goes
to the real tool: its `--real` path is started by `execve`, with no search of
`PATH`, the arguments after `--` as given and the environment unchanged, and
its exit status is the tool's. With no `--real` it prints nothing and exits 1.
The mode never serves text, never reads another session's folder or any other
file, and never touches a display or the host's clipboard itself; it starts no
process but the real tool, writes nothing and opens no connection. It exits 2
on a command line it does not take, a `--real` that is not absolute or lies
inside the session's `bin/` (by its names, or by its real path) included. On
Windows a command line it takes exits 1; one it does not take exits 2.
`bin/` goes with the session folder at the session's end.
Code: `helper/src/clip.rs`, its tests `helper/tests/clip.rs`.

From helper 0.5.0 (lane MACP41 stage 5) a Linux holder writes the same two
scripts itself, from a launch's `pictures` (the Linux part of the picture
request, below), and from stage 6 (2.1.3-beta.42) the app writes none. Its
text is what the app's `files` script wrote through beta.41, byte for byte:
both were held to `helper/fixtures/standin.json` (the two `echo` lines of the
old `files` script, expanded with each vector's values; the holder's
`picture::standin_script`, in `helper/tests/fixtures.rs`). A kept session
whose scripts an earlier launch wrote has scripts of the same bytes, and the
holder finds them and leaves them, or replaces them when they are not.

**The data-control socket (capability `wayland`, from 2.1.3-beta.25, Linux
only; ADR-032 R4; probe PR2 passed on the Rocky test host, 1 Dec 2026).**
Codex on a Linux host reads a picture through arboard, which asks a Wayland
compositor's data-control protocol first whenever `WAYLAND_DISPLAY` is set
(ADR-032's table). For a launch that asks for it (`wayland`, above) the
holder binds one Unix socket, `wl`, in the session's own folder
(`<store>/../sessions/<sid>/wl`, the folder and `sessions/` made when missing
and checked as `file.put` checks them: real folders of the user's own, open
to nobody else; the socket 0600), serves it from a thread of its own before
the program starts, and names it in the program's `WAYLAND_DISPLAY` by its
absolute path. A socket left in its place by a holder of the same session
that was killed before its end is taken away first (one holder of a session
runs at a time); anything else there is left, and the launch's answer says
`in-the-way`.

A long home folder: the session folder's path is the home folder, then 84
bytes (`/.aicc/`, a 32-character device id, `/sessions/`, a 32-character
session id, `/wl`), and a socket's address holds 107, so a home folder of
more than 23 bytes (`/home/` and a login of 18 characters or more, or a
directory service's `/home/user@corp.example.com`) leaves the socket's own
path out of reach. The socket is still made in the session folder, bound by
a short name of that folder (its open descriptor under `/proc/self/fd`), and
the program is given a short name for it: `wl-<sid>` in the user's run
folder (`/tmp/aicc-<uid>`, the holder's own socket's folder, checked and set
back to 0700 first), a link to the socket that a client's connect follows,
at most 56 bytes. A link there that names the same socket (a holder of the
session killed before its end) is taken away first; anything else there is
left, and the answer says `in-the-way`. The holder keeps the link as it keeps
its own socket in that folder: made again within a tick when it is gone (a
cleaner of /tmp), but only while the run folder is still a real folder of
the user's own and open to nobody else, as the holder's clients check it;
and marked as used every hour. It goes with the socket at the session's
end. The program's own connect through the link checks nothing of the
folder (threat model 3.3).

What it serves is the least of Wayland PR2 found Codex needs, and nothing
more: three globals, `wl_seat` version 7 (no capabilities, named `seat0`;
its pointer, keyboard and touch are refused with `missing_capability`),
`ext_data_control_manager_v1` version 1 and `zwlr_data_control_manager_v1`
version 2, and no `wl_compositor`, so nothing can draw a window on it. A
data device's selection is the session's current picture (as the clipboard
stand-in reads it, above, with the same checks) when that picture is a PNG,
offered as `image/png` alone; with no picture, or a JPEG one (the stand-in's
for Claude Code), the selection is empty. The primary selection is always
empty. A `receive` of `image/png` from that offer gets the picture's bytes,
written into the descriptor the client passed by a thread of the holder's
within 10 s (2 s in a build with debug assertions), one picture at a time;
a `receive` of any other type, or while a picture is being written, has its
descriptor closed unwritten. A client that sets a selection (a copy, for
`wl-copy`) has its source cancelled at once: the socket takes nothing from a
client, and the selection stays the session's picture. The picture goes from
`paste/` into the client's descriptor and nowhere else.

The refusals, each ending the connection (a protocol error is sent first,
as `wl_display.error`, and the connection closed, as a compositor does):

- **Another user.** A connection whose peer user id is not the holder's is
  closed before a byte is read or written, as on the holder's own socket.
- **A second client.** One client is served at a time. A connection that
  comes while another is served waits for it, at most 2 s, and is closed
  unread if it is still served then. Codex opens three short connections per
  paste, one after the other (PR2), so none waits.
- **Time.** No request for 10 s (2 s in a build with debug assertions), or a
  connection served for 60 s (6 s), and it is closed; so is one that does not
  read its events within 5 s of their being written.
- **Sizes.** A message over 4096 bytes (libwayland's own limit) or not a
  whole number of 4-byte words, `invalid_method`; a string over 256 bytes
  with its NUL, more than 64 objects on one connection, more than 4
  descriptors held and not yet used, or more than 16 types offered by one
  data source, `no_memory`. A picture over 20 MiB, or empty, is never
  offered.
- **Malformed requests.** An unknown object or new id taken or out of the
  client's range, a bind to a global that is not there, of another
  interface, or at version 0 or above the global's, an argument naming the
  wrong kind of object: `invalid_object`. An unknown request, a body that is
  not exactly its request's arguments, a string that is not UTF-8 or not
  ended by its one NUL, a `receive` with no descriptor beside it:
  `invalid_method`. A source set twice: the device's `used_source`; a type
  offered after the source was set: the source's `invalid_offer`.

The session bus: `DBUS_SESSION_BUS_ADDRESS` is `unix:path=/dev/null` for
such a launch. PR2 recorded that Codex's start reached the login's session
bus and that D-Bus then started that host's desktop services (portals,
PipeWire, at-spi), leaving one failed on a host with no display. A helper
tab's environment carries no bus address and no `XDG_RUNTIME_DIR` of its
own, but a D-Bus client in Rust finds `/run/user/<uid>/bus` without either;
an address that can be parsed and never answers is taken as "no session bus"
by every D-Bus library, with no fallback and no autolaunch. A private
`XDG_RUNTIME_DIR` was not taken: it would not stop a bus address the login
shell's files export, and it would move what the agent's own commands find
there (the user's systemd manager, rootless containers' run folder, agent
sockets). The cost: Codex and the commands it runs have no session bus in
such a tab (no OS keyring through the secret service, no desktop
notifications by D-Bus).

The commands Codex runs see `WAYLAND_DISPLAY` too, so they find a Wayland
display with no compositor: GUI toolkits, `xdg-open`, `pinentry` and
`wl-copy` or `wl-paste` take their Wayland path, and the first three fail
there where they would have had no display at all before; `wl-paste` reads
the session's picture, as the `xclip` stand-in gives it to Claude Code's
commands. While a command holds a connection open, it holds the one
client's turn: each of Codex's connections in that time waits 2 s and is
then closed unread (the second-client refusal, above), so a paste then finds
no picture. The paste is refused, not held back and made later. A quiet
connection (`wl-paste --watch`, which sends no request while it waits) is
closed after 10 s with no request; one that keeps sending requests is closed
after 60 s.

The app leaves Codex's `shell_environment_policy` as it is (2.1.3-beta.25
plan phase 5 decided it): the commands Codex runs keep both variables. A
`-c shell_environment_policy.exclude=[...]` on Codex's command line would
replace the whole array the user's own Codex config on that machine sets,
dropping the user's own exclusions (some of which may keep secrets from
commands), and the app reads no Codex config on a machine to merge them
(nor does it let a config's extra arguments carry `-c`). What it would keep
from those commands is the session's own picture, which they can read
through the socket as Claude Code's commands read it through the `xclip`
stand-in: the same reach, for a picture the user sent into that session.
What it would spare is bounded by the holder (a held connection ends after
10 s quiet or 60 s). The app's paste route said it plainly through beta.41: a
paste that showed no `[Image #N]` within 10 s said Codex did not show the
picture, that a command Codex is running may be reading its clipboard there,
and to press Alt+V again once it finishes, and typed nothing more. From
2.1.3-beta.42 (lane MACP41, stage 6) that line is the hint of a session kept
from beta.25 to beta.41 only (the route sends it when it sent a PNG only,
`pngOnly`). A session of a holder of this build gets the route's one line,
the same on every machine (the session did not show it, press Alt+V in the
session), because the route knows no system and the holder alone knows that
this one serves a socket; the cause is in the app's Known issues (the entry
for a Codex session on a Linux machine), and stage 10 decides whether the hint
says it again in words that name no system. A user who wants the commands
without them sets `shell_environment_policy` in Codex's own config on that
machine.

The socket goes at the session's end, with its short name when it has one,
and with the session folder (`unsession`; a Check's `sweep`). Code: `helper/src/wayland.rs`, its tests
`helper/tests/wayland.rs`.

The app's side. From 2.1.3-beta.25 to beta.41 (plan phase 5) a Codex session's
launch on a Linux machine asked for the socket (`wayland: true`) only from a
holder whose hello offered `wayland`, read `term.launched.wayland`, and, at an
attach to a session kept for the tab, read whether that session's `wl` was
there with the `wlsock` fixed script. From 2.1.3-beta.42 (lane MACP41, stage 6)
it asks by `pictures: 'clipboard'` (the picture request, below), to a holder
that offers `picture`, and reads nothing more: a Linux holder makes the socket
for that launch, a launch that could not be given it is `no-reader` with its
`why` at the first `file.put`, and the app has no `wlsock` script. A launch's
`wayland` member is still read by the holder (an app of before sends it); the
app sends none. A holder kept from beta.25 to beta.41 offers `wayland`, not
`picture`: the tab is served through the socket its own launch made, and the
paste route sends a PNG only to it (a picture whose PNG is over 20 MiB is too
large to send). The paste route sends the picture by `file.put`, presses
Ctrl+V, Codex's own key there, on the holder's screen, and types the sentence
and Enter once Codex's composer shows `[Image #N]` there, by Codex's run
screen's stricter check (the footer names the tab's model once Codex has
reported it after a turn, and before that any model with one of Codex's
levels).
Code: `src/main/remote-helper/session.ts` (pictureFrom),
`src/main/paste/helper-route.ts`; tests:
`tests/unit/remote-helper/remote-codex-paste.test.ts`, and a run with a
real Codex 0.157.1 through a holder in `tests/live/remote-paste.live.ts`
(CI's `remote-helper-e2e` job).

**Change.** The `hold` and `list` command lines and their exit codes, the
record and the listing are frozen within version 1; new fields need a new
record version or capability. A message may gain an optional field, as
`term.launch` gained `line` and `conpty` (2.1.3-beta.7): a holder from before
it refuses the field with `bad-field`. The `hook` command line (2.1.3-beta.8)
is frozen with them: its options, its exit status (always 0) and its silence.
From 2.1.3-beta.18 either of its options may be left out and read from
`AICC_HELPER_STORE` and `AICC_HELPER_SESSION`; every command line that worked
before works the same. The `status` command line (2.1.3-beta.18) is frozen the
same way: its options and variables, its exit status (always 0) and its
silence. `term.launch` gained `hookKinds` (2.1.3-beta.18) as it gained `line`
and `conpty`, and `appPid` (2.1.3-beta.24), which a holder whose hello offers
the capability `app` takes, in `term.attach` too, and `wayland` (2.1.3-beta.25,
Linux only), which a holder whose hello offers the capability `wayland` takes;
`term.launched` gained `wayland` with it, only in the reply to a launch that
asked. The data-control socket's wire protocol is Wayland's own, as the three
globals it serves define it. The `mcp` command line (2.1.3-beta.10) is frozen too: its
options, its exit status (0 at the end of its input, 1 otherwise) and a
standard output that carries only messages. The `capture` command line (2.1.3-beta.14) is frozen from
2.1.3-beta.16, when the app's Snap began to run it (`src/main/snap/`): its
options, its one line and its exit statuses. The `clip` command line and the
two-line scripts that run it, and the `run` command line of section 4 (both
written for 2.1.3-beta.21), are frozen the same way once the app first runs
them: their options, their request and output lines and their exit statuses.
`file.put` and `file.stored` on the paste channel are frozen with the `paste`
capability. The `sudo` capability (2.1.3-beta.26) is new and only offered,
last: a connection from before it acks none and is never sent a sudo ask.
`sudo.ask`, `sudo.answer`, `sudo.passed` and `sudo.answered` are frozen with
it, and so are the asker mode's variables (`AICC_SUDO_TOKEN`,
`AICC_SUDO_STORE`, `AICC_SUDO_SESSION`), its output (the password and a line
end, or nothing) and its exit statuses (0 answered, 1 otherwise). The
`inbox` capability (2.1.3-beta.31) is new and only offered, last until
`health` (helper 0.3.0): a
connection from before it acks none, sends none of its frames and is never
offered an item. `term.launch` gained `inbox` with it, as it gained
`appPid`. The hook command line's silence has one exception from then: the
one JSON object it prints for an offer, and only then; its options and its
exit status are as before. `inbox.put`, `inbox.take`, `inbox.list`,
`inbox.state`, `inbox.took`, `inbox.printed`, `hook.taken`'s `offer`,
`hook.event`'s `spent`, and `event`'s `spent`, `held` and `refused` are
frozen with it. The `health` capability (helper 0.3.0, 2.1.3-beta.32) is new
and only offered, last: a connection from before it acks none and never asks.
`health.read` and `health.report` are frozen with it, field for field and in
order (the report's table, below); a new field needs a new capability. It was
last until `usage` (helper 0.4.0). The `usage` capability (helper 0.4.0,
2.1.3-beta.36) is new and only offered, last: a connection from before it acks
none and never asks. `usage.read` and `usage.report` are frozen with it,
field for field and in order (the usage read's table, below); a new field
needs a new capability. `limits`, `hook-http` and `reading` came after it,
each new and only offered. The `conversation` capability (helper 0.7.0,
2.1.3-beta.44) is new and only offered, last: a connection from before it acks
none and never asks. `conversation.list`, `conversation.listing`,
`conversation.read`, `conversation.chunk`, channel 3 and the launch's
`conversation` field are frozen with it (the conversation files, below).

**Sudo asks (capability `sudo`, from 2.1.3-beta.26).** A
holder offers `sudo` last (from 2.1.3-beta.31, before `inbox`). A
connection that acks it beside `local` is the
app's and is passed the session's sudo asks; one that acks it without `local`
is an asker (the helper's asker mode, section 8), which sends `sudo.ask`.
An asker's ask goes to the connection attached to the
terminal, only when that one acked `sudo` and only once its attach's reply
has gone (as a hook event goes), on the holder's own number for it; with no
such connection the asker is answered `not-connected` at once, and it asks
again. At most four asks are open in a session, one per asker: the next gets
`busy`. The holder reads neither the token nor the password: the app's
`sudo.answer` decides, and the holder passes its `secret` to the asker as
`sudo.answered`, or `declined` for none, and answers the app `sudo.passed`.
An asker that goes takes its asks with it; an app connection that goes
answers each ask passed to it `not-connected`, so its asker asks again of the
next attach. A wrong-role message (a `sudo.ask` from the app's connection, a
`sudo.answer` from an asker, either from a connection that did not ack
`sudo`) gets `unknown-type` and a close. Code: `helper/src/sudo.rs`,
`helper/src/serve.rs`; tests: `helper/tests/sudo.rs`, the app's side in
`tests/unit/remote-helper/pty-manager-route.test.ts` and
`tests/unit/main/session-helper-connection-sudo.test.ts`, and a run on a real
sudo in `tests/live/remote-sudo.live.ts` (CI's `remote-helper-e2e` job).

**The session's inbox (capability `inbox`, from 2.1.3-beta.31).**
A session's canvas decisions can wait in its holder until the agent
has them, so none is lost while the app cannot type at the prompt. A decision
is in one place at a time: with the holder from the app's put until the app
takes it back, and only the place that has it delivers it. The holder keeps
the items in memory for the session's life: at most 32, each a key, one line,
a state and an offer count. It only keeps and passes them on: it runs, opens
and writes nothing for one. Step L13.2 of the beta.31 plan built the store
and its frames, step L13.3 the hand-over, which offers `inbox`, last in
the hello until helper 0.3.0's `health`, and step L13.4 the numbers an
event carries to a connection that acked it (hook events, above). Why one
place at a time, and why the hook pump: ADR-033. A connection that does not ack it beside `local` (an app or a hook mode from
before, or one that acks `inbox` without `local`) sees no change: each inbox frame is a type it does not allow
(`unknown-type` and a close), and a `hook.taken` to it carries no `offer`.

- **The launch member.** `term.launch` may carry `inbox`, `true` alone, on
  every system; any other value, or the member twice, is `bad-field`. The app
  sends it only in a Claude Code launch, and only to a holder that offers
  `inbox`: a holder from before refuses the member `bad-field`.
- **Who sends the frames.** Only a connection that acked `inbox` beside
  `local`, while it is the connection attached to the terminal (else
  `not-connected`), and only in a session whose launch asked for the inbox
  (else `bad-field`). Each frame has exactly its fields, each once; its id is
  even, as every request's.
- **An item.** `key`: an ASCII letter or digit, then up to 127 more of those,
  `:`, `_` or `-` (`^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$`), one per decision:
  the canvas id and the review id, or the canvas id, the version id and its
  verdict, joined by `:`. `line`: 1 to 400 characters (code points), none a
  control character; a longer one is `too-large`, any other break of the rule
  `bad-field`. `state`: `held` (it waits), `offered` (a hook reply that
  carries it is open) or `handed` (a hook mode said it printed it; kept until
  the app takes it or the session ends, so a put after an attach cannot make
  it held again). `offers`: how many times it was offered, 0 to 3.
- **`inbox.put`** `{id, key, line}` keeps the line under the key, held. A key
  the holder has, in any state, is left as it is. A new key while 32 items
  are kept is `busy`, and the connection stays. The reply is `inbox.state`.
- **`inbox.take`** `{id, keys}`, 1 to 32 keys, none twice: a held or a handed
  item goes; an offered one is left as it is. The reply is `inbox.took`
  `{re, items}`, one `{key, was}` per key named, in that order, `was` being
  `held`, `offered`, `handed` or `none`.
- **`inbox.list`** `{id}`: the reply is `inbox.state`.
- **`inbox.state`** `{re?, items}`: the whole list, each item's
  `{key, state, offers}` in the order the items were put, never a line.
  With `re`, the answer to a put or a list. Without, the holder's word to
  the attached connection that acked `inbox` beside `local`, after an item
  was handed or came back from an offer: written by the hook pump, under
  that connection's gate as an event is, so never inside an attach's reply
  and replay or after its last word, once for every change since the last
  one. A connection that does not take it in 5 s is closed; the next attach
  reads the list itself. The pump reads the list under that gate, and the
  holder reads or changes the inbox for a put, a take or a list, and writes
  its answer, under the same gate. So the app hears of each change in the
  order the inbox changed: a list the pump read before one of the app's
  frames never follows that frame's answer, and a frame that comes while
  the pump is writing to the app waits for that write.
- **The offer.** The hook mode acks `inbox` beside `hooks` when the hello
  offers it. To the main agent's `Stop` or `UserPromptSubmit` from such a
  connection (an event whose payload names no `agent_id`: a subagent's
  event, and any other kind, is offered nothing), in a session whose launch
  asked for the inbox, the holder answers `hook.taken` with `offer`, the
  `{key, line}` of every held item offered fewer than three times, oldest
  first, each now offered on that connection and its count one more. An
  item whose offer is open is offered to no other event, and an item
  offered three times waits for the app (the idle prompt, or a pull). The
  attached connection itself is offered nothing. One reply, as before: the
  offer waits on nothing. The items are offered before the event is queued
  for the app, so a take the app sends in answer to that same event finds
  them `offered`; while the session is ending the event is answered
  `not-found` and what was offered goes back to held.
- **What the hook mode prints.** On a reply with an offer, and only with at
  least 250 ms of its 2 s left (time to print and then say so before it
  ends at its deadline), the hook mode prints one JSON object and a line
  end, the lines joined by line ends: for a `Stop`,
  `{"decision":"block","reason":...}`, so the main agent carries on with
  them; for a prompt,
  `{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":...}}`.
  Claude Code waits 10 s for the command, so a print inside 2 s is one it
  still reads. Once the object is written whole it sends `inbox.printed`
  `{t, keys}` with the keys and exits 0. A reply that comes with less time
  left is not printed and no printed word is sent, so the items come back
  to held when the connection ends, rather than be handed in a print the
  holder may never hear of. It prints nothing for an offer of any other
  shape (1 to 32 items, each exactly a key of its shape and a line of its
  rule, no key twice) and for any other kind.
- **`inbox.printed`** `{keys}` (no id, no answer): each key named that is
  offered on this connection is handed; any other key changes nothing. A
  connection that ends without it puts what is still offered on it back to
  held, its offer counted. A missed print loses nothing; the one way to a
  second hand-over is a print whose printed word was never written (the
  app's rule is at least once).

Code: `helper/src/inbox.rs`, `helper/src/serve.rs`, `helper/src/hook.rs`;
tests: the store's own in `helper/src/inbox.rs`, the launch member in
`helper/src/request.rs`, the capability and the reply in
`helper/src/serve.rs`, and `helper/tests/hooks.rs`; the app's side of the
shapes: `src/main/session-helper/protocol.ts`.

**The holder's report (capability `health`, from helper 0.3.0, plan
2.1.3-beta.32 lane L17 step L17.1).** A holder says how it is
doing itself, for the app's Services overlay. It offers `health` last in its
hello, on every system. A connection that acks it, with `local` or without,
may send `health.read` `{t, id}` at any time after its ack, before a launch
and after it, attached or not; the holder answers at once with one
`health.report`. The read has exactly those two fields, each once, and an
even id; anything else is `bad-field` (with `re` when the id reads), which
counts toward the connection's budget, and the connection goes on. A
connection that did not ack `health` gets `unknown-type` and a close, as for
any type it does not allow. A holder from before 0.3.0 does not offer
`health` and answers the read the same way: an app that sends it only to a
holder whose hello offers it sees no change, and one that sends it anyway
loses that connection and reads it as no report. Asking changes nothing in
the session (no offset, attach, size, away clock, record or count of
errors), and nothing is run or written for it; on Linux it reads
`/proc/self/status` for its own memory.

The report's fields, in this order, each always present:

| Field | What it holds |
| --- | --- |
| `t`, `re` | `health.report`, and the read's id |
| `version` | the helper's version, at most 64 characters: the build's own constant |
| `up` | whole seconds from `started` to now, by the holder's own wall clock, so a time the machine slept is counted (the monotonic clock stops while a macOS or Linux machine sleeps); 0 if the wall clock was set back before `started`. A figure to show, never one the holder decides by |
| `started` | when the holder started, in milliseconds since 1970 (UTC): its record's `started` |
| `held` | 1 while the holder holds a launched session that is not ending; else 0 (nothing launched yet, or the session is ending). One holder holds one session, so the app adds a machine's holders up |
| `cpu` | the share of one CPU core the holder process used over its last sample window, in hundredths of a percent (`100` is 1 %), at most 1,000,000 (100 cores' worth; more is sent as that): the newest sample's, or before the first sample the share since the holder started; `null` when the system did not give it |
| `mem` | the holder process's resident memory now, in bytes; `null` when the system did not give it |
| `errors` | the `error` messages the holder has sent on any of its connections since it started, whatever their code, counted whether or not the write went through. A read does not change it: any number of readers see the same count. The app takes the change from the last report it read of the same holder (its record's session and `started`); a count lower than the last read is another holder |
| `history` | `{cpu, mem}`: two arrays of the same length, one entry per sample, oldest first, at most 30 (the last half hour); each entry as `cpu` and `mem` above, or `null` for a sample the system did not give |

Every number is a whole number from 0 to 2^53 - 1 (a larger one is sent as
that). The whole report is at most 4096 bytes as compact JSON; the largest
possible is 1,019 bytes. For example:

```
{"t":"health.report","re":2,"version":"0.3.0","up":185,"started":1765190000000,"held":1,"cpu":7,"mem":4329472,"errors":1,"history":{"cpu":[12,null,7],"mem":[4321280,null,4325376]}}
```

- **What is measured.** The holder process alone: not the program it
  launched, and not the other holders on the machine. It measures itself
  without starting a program. Its CPU time: `getrusage` for the process on
  macOS and Linux (user and system time, every thread, not its children),
  `GetProcessTimes` on Windows (kernel and user). Its resident memory:
  `VmRSS` in `/proc/self/status` on Linux (read up to 64 KiB), the task
  information `proc_pidinfo` gives about itself on macOS, and its working set
  from `K32GetProcessMemoryInfo` on Windows.
- **The samples.** The holder's clock thread takes one a minute (every second
  in a build with debug assertions, the one the tests run, so they see
  samples come): the share of one core used since the last CPU time read, and
  the memory then. A reading the system did not give is a sample of `null`s,
  and the next window runs from the last CPU time that was read. A report
  reads the memory once more and nothing else.
- **What is not in it.** No name, path or text from the machine: every value
  is a number the holder measured of itself, or the helper's own version. A
  holder is not told why the app started it, so the report has no start
  reason.

Code: `helper/src/health.rs`, `helper/src/serve.rs`; tests: the recorded
cases in `helper/src/health.rs`, the capability in `helper/src/serve.rs`,
and `helper/tests/health.rs` on each Helper runner. The app's contract:
`src/shared/helper-status.ts`, held to the helper's constants and this
section by `tests/unit/scripts/helper-status-line.test.ts`. The app's side,
which asks and shows, is step L17.2.

**The usage read (capability `usage`, from helper 0.4.0, plan 2.1.3-beta.36
lane SVB).** A holder gives the CPU time and memory of itself and of the
session it holds, for the app's Services overlay, which reads each machine
once as it opens, and again on Check now. It offers `usage` last in
its hello, on every system. A connection that acks it, with `local` or
without, may send `usage.read` `{t, id}` at any time after its ack, before a
launch and after it, attached or not; the holder answers at once with one
`usage.report`. The read has exactly those two fields, each once, and an even
id; anything else is `bad-field` (with `re` when the id reads), which counts
toward the connection's budget, and the connection goes on. A connection that
did not ack `usage` gets `unknown-type` and a close, as for any type it does
not allow. A holder from before 0.4.0 does not offer `usage` and answers the
read the same way: the app sends it only to a holder whose hello offers it.
Asking changes nothing in the session, and nothing is run or written for it.

The holder measures only in answer to a read: no thread, no timer, no history,
and nothing kept between reads. It never waits for the terminal to measure the
session: while another step holds the terminal (an end, a resize), the
session's figures are `null` that time. The app takes two reads a moment
apart and works each share out from the change in `cpu_us` over the change in
`at`.

The report's fields, in this order, each always present:

| Field | What it holds |
| --- | --- |
| `t`, `re` | `usage.report`, and the read's id |
| `at` | the holder's steady clock, in milliseconds from when it began serving: the two reads' `at` give the time between them on the holder's own clock |
| `own` | `{cpu_us, rss}`: the holder process's CPU time so far, user and system, every thread, in microseconds, and its resident memory now, in bytes (the readings of the holder's report, above) |
| `session` | `{cpu_us, rss, procs}`: the session's process tree: its CPU time so far in microseconds, its resident memory now in bytes, and how many processes the two cover, at most 256. All three `null` before a launch, on Linux and macOS once the session's program was reaped (its id may then name another session), and while the terminal is held by another step |

A figure the system did not give is `null`, never a zero. Every number is a
whole number from 0 to 2^53 - 1 (a larger one is sent as that). The whole
report is at most 512 bytes as compact JSON; the largest possible is 194
bytes. For example:

```
{"t":"usage.report","re":2,"at":61250,"own":{"cpu_us":1250000,"rss":4329472},"session":{"cpu_us":84600000,"rss":512753664,"procs":3}}
```

- **What the session's figures cover.** On Windows the terminal's own job,
  which holds the program and everything it started: the job's accounting
  gives the CPU time, of the processes that ended too, and its process list
  the processes whose working sets are added. On Linux the processes in
  `/proc` whose session id is the program's (it starts a session of its own):
  each one's user and system time with those of the children it has reaped,
  and its resident pages. On macOS the processes `proc_listallpids` lists whose
  session id is the program's: the task information `proc_pidinfo` gives of
  each (its CPU time in the machine's time base, and its resident size), the
  processes alive at the read only.
- **Bounded.** The walk looks at no more than 32,768 processes, and the
  session's figures cover no more than 256: a walk that reaches either bound
  gives `null` for the session, never the part read so far. On Windows a job
  of more than 256 processes gives a `null` memory and count, its CPU time
  still read from the accounting; so does a job with a process the holder
  cannot open or read while it runs (an elevated one, say), never the memory
  of the rest alone. A process that ended since the list was read is no
  member.
- **Known limits.** The Windows console host of a session is the holder's own
  child, outside the terminal's job, so it is in neither figure. A process that
  left the session for one of its own (a daemon that called setsid) is beyond
  the session's figure, as it is beyond ending the session. On macOS a process
  that ended between two reads takes its CPU time out of the second, so the
  change can fall: the app reads a fall as no share.
- **What is not in it.** Numbers only: no name, path or command line of any
  process is read into the report.

Code: `helper/src/usage.rs`, `helper/src/serve.rs`, `helper/src/holder.rs`,
`helper/src/pty/windows.rs`, `helper/src/pty/unix.rs`; tests: the recorded
cases in `helper/src/usage.rs`, the capability in `helper/src/serve.rs`, and
`helper/tests/usage.rs` on each Helper runner. The app's contract:
`src/shared/helper-usage.ts`, held to the helper's constants and this section
by `tests/unit/scripts/helper-usage-line.test.ts`; the app's read is
`src/main/helper-usage.ts`.

**The limits read (capability `limits`, from helper 0.5.0, 2.1.3-beta.42;
PARI42 PR 8).** Claude Code keeps the last answer to `/usage` in the
`.claude.json` of its sign-in folder
(`cachedUsageUtilization {fetchedAtMs, accountUuid, utilization.limits[]}`).
It holds no secret. A holder offers `limits` last in its hello, on every
system. A connection that acks it, with `local` or without, may send
`limits.read` `{t, id, file}` after its ack: `file` is a path under the home
folder, relative to it or absolute inside it, of 1 to 1024 bytes with no
control character (the app sends the path its provider package already names
for the account field). The read has exactly those three fields, each once,
and an even id; anything else is `bad-field` (with `re` when the id reads),
which counts toward the connection's budget, and the connection goes on. A
connection that did not ack `limits` gets `unknown-type` and a close. A
holder from before 0.5.0 does not offer it, and the app never asks it. The
holder reads the frames of a connection in order, so at most one read is in
flight for a connection.

The file is read by the field mode's own walk (section 1, "Field mode's
keys": under the home folder, a regular file of the user's own, at most 5 MiB,
opened without waiting and the file opened must be the one looked at), and a
link that leads out of the home folder is not followed for this read. It is
parsed once, and only a closed shape leaves. The answer is `limits.report`
`{t, re, now, copy, account}`, at most 8 KiB of JSON:

| Field | What it holds |
| --- | --- |
| `now` | the holder's wall clock, in milliseconds since 1970 (UTC). The age of the copy is `now - copy.at`, both by the machine's clock, so a wrong clock there does no harm |
| `copy` | `null`, or `{at, accountUuid, limits, extra}`: `at` is `fetchedAtMs` |
| `account` | `null`, or `{uuid, email}`, both from `oauthAccount` of the same file (`accountUuid`, `emailAddress`); `null` unless both read |

`limits` holds at most 16 entries, each `{group, kind, percent, resetsAt,
severity, model}`: `group` a text; `percent` a plain number from 0 to 100;
`kind`, `resetsAt`, `severity` and `model` (the file's
`scope.model.display_name`) a text or `null`. `extra` is `null`, or the
numbers and flags of `utilization.extra_usage`: `{is_enabled, utilization,
used_credits, monthly_limit, decimal_places, currency}`, `is_enabled` a
boolean; `utilization`, `used_credits` and `monthly_limit` each a plain number
of at least 0 or `null`; `decimal_places` a whole number from 0 to 8 or `null`,
the places the two amounts are written with; `currency` three ASCII letters or
`null`. The app reads the amounts by those two, as two decimals of dollars
when the file says neither. Every text is at most 128 bytes and free of
control characters. A value of another shape, a member named twice, more
than 16 limits or a report over 8 KiB gives `copy` `null`, never a part. No
other member of the file is ever given back. For example:

```
{"t":"limits.report","re":2,"now":1766368800000,"copy":{"at":1766368200000,"accountUuid":"00000000-0000-4000-8000-000000000001","limits":[{"group":"session","kind":"session","percent":12,"resetsAt":"2026-12-22T05:00:00Z","severity":"normal","model":null},{"group":"weekly","kind":"weekly_scoped","percent":40.5,"resetsAt":"2026-12-28T09:00:00Z","severity":"warning","model":"Model Name"}],"extra":{"is_enabled":true,"utilization":12,"used_credits":120,"monthly_limit":1000,"decimal_places":2,"currency":"USD"}},"account":{"uuid":"00000000-0000-4000-8000-000000000001","email":"a@example.com"}}
```

**Who asks, and what the app does with it.** One module asks, keyed by the
machine, the place (the machine or a container on it) and the sign-in folder:
once when a tab's connection is up, once when a tab reports new limit windows,
and at most once a minute for each key however many tabs; one answer serves
every tab of the key, and the ask goes after the launch or attach has
answered. The copy belongs to the folder's sign-in when `accountUuid` is
`account.uuid`, and that sign-in is the tab's when `account.email`, in its
canonical form, is the tab's. Either one missing or different, nothing of it
is drawn or filed. It is one more reading for the tab, never the newest by
rule: the higher figure in the same window, else the window that resets later.
A holder that does not offer `limits` is never asked: it is one kept running
since before the update, so only an attach reaches it, and for it alone the
app reads the same object through the installed helper's field mode,
`--key usageLimits`, when that helper is 0.5.0 or newer: once per start,
after the attach, one `ssh` call the start does not wait for.

Code: `helper/src/limits.rs`, `helper/src/field.rs`, `helper/src/serve.rs`;
tests: the cases in `helper/src/limits.rs`, the capability in
`helper/src/serve.rs`, the vectors in `helper/fixtures/local.json` `limits_read`,
read by `helper/tests/fixtures.rs` and by the app. The app's contract:
`src/shared/helper-limits.ts`; who asks: `src/main/remote-helper/machine-limits.ts`.

**The limits reading (capability `reading`, from helper 0.6.0; 2.1.3-beta.43,
PARI42 PR 9).** A machine renews its own saved copy of its limits: the holder
runs one fixed line the app declared at the launch, and keeps and sends nothing
of its output.

- **The launch field.** `term.launch` takes one more optional field,
  `reading`: an object with exactly `argv` and `env`, and on Windows `line` if
  wanted, each by the launch's own rules (`argv` 1 to 256 strings with
  `argv[0]` absolute, `env` at most 1024 entries, `line` only with `argv`
  holding the program alone). Any other member is `bad-field`. A holder from
  before 0.6.0 refuses the field with `bad-field`, so the app sends it only to
  a holder whose hello offers `reading`. The holder keeps it in memory for the
  session's life and writes it nowhere; a launch without it is the launch as
  before. It runs in the launch's `cwd`, and its environment is made as the
  launch's is: on macOS and Linux `env` is all of it; on Windows with
  `envBase`, the holder's own with `env` over it and `pathFirst` first.
- **The request.** `reading.run` `{t, id}`, on a connection that acked
  `reading` beside `local`. It carries no argument. The holder answers an
  error (`busy`, `not-found` or `io`, the table above), or starts the declared
  line and, once it is over, sends `reading.done` `{re, code}`: its exit code,
  or `null` when it was ended.
- **The run.** Its standard input, output and error are the null device. The
  holder runs one at a time and ends it after 60 seconds (10 in a debug build,
  for the tests), when the session ends, when the session's program has exited
  and at the holder's own end, with everything it started (its process session
  on macOS and Linux, a job on Windows). It runs none while it launches or
  ends.
- **What is run and when is the app's.** The provider package names the line:
  the session's own program and sign-in folder with fixed arguments.
  `machine-limits.ts` decides when: one at a time for a machine and sign-in
  folder, at most two machines at once, and at most four an hour. The holder
  reads no credential and nothing of the run: the program writes its own copy,
  and the limits read gives it.

Code: `helper/src/reading.rs`, `helper/src/serve.rs`, `helper/src/request.rs`;
tests: `helper/tests/reading.rs`. The app's side: the provider package's
`limitsReading` and `src/main/remote-helper/machine-limits.ts`.

**The conversation files (capability `conversation`, from helper 0.7.0,
2.1.3-beta.44).** A holder offers `conversation` on every system. A
connection that acks it beside `local` may list and read the conversation
files of its own session; no helper mode acks it, and a connection that did not
gets `unknown-type` and a close. A holder from before 0.7.0 does not offer it
and refuses a launch that has a `conversation` field (`bad-field`), so the app
sends the field and asks only where the hello offers it. A path is never sent
in a request and never answered, in an error text either.

- **The launch's word.** `term.launch` may carry `conversation`, on every
  system: `{named, beside, firstLine}`. `named` is 1 to 4 names of hook event
  members, none twice, each 1 to 64 of `a` to `z` and `_`; the first names the
  conversation's own file. `beside`, `true` or left out: the folder of the same
  name beside each named file counts. `firstLine`, `{type, id}` or left out:
  `type` a name by the same rule and `id` 1 to 4 such names joined by dots.
  Anything else is `bad-field`. The word says what the session's assistant
  does: the holder knows no assistant by name. With no word nothing of an event
  is read or kept.
- **What can be named.** Only what this session's own events say, whichever way
  an event came (the hook mode or the tool events port), noted where the holder
  keeps an event: the string at each `named` member that is an absolute path of
  plain parts ending in `.jsonl` (on Windows a drive path: no share, device or
  reserved name), at most 4096 bytes and no control character. The holder keeps
  512 names: past that the oldest that is not a conversation's own goes, and a
  conversation's own only when nothing else is left. The event's `session_id`,
  when a UUID, is the file's conversation id; an `agent_id` on the event makes
  the file an agent's, unless it was already named as the conversation's own.
- **What is listed.** A regular file of the user's own that is no link, pipe or
  device (on Windows no reparse point, and the owner is not read): each named
  file; with `beside`, each `.jsonl` file of the folder of the same name
  (the file's path without `.jsonl`), 4 levels down, no linked folder entered;
  with `firstLine`, each `.jsonl` file of a named file's own folder whose first
  line is a JSON object of that `type` whose `id` member is a conversation id
  that the events of that folder's files gave (a first line not yet whole, or
  over 256 KiB, names none). A list looks at 8192 directory entries at most.
  The folders above a named file may be links.
- **`conversation.list`** `{t, id}` is answered `conversation.listing`
  `{t, re, gen, cut, entries}`: `gen` is one more for each list; `cut` is true
  when more than 512 files were found or the walk stopped at its bound; each
  entry is `{n, kind, size, time, id}`: `n` the file's number; `kind`
  `conversation`, `agent` or `beside`; `size` in bytes; `time` its last change
  in milliseconds since 1970; `id`, only where an event gave one. The named
  files come first, the others newest first. A file keeps its number while it
  stays the same file under the same name and the holder remembers it: it
  remembers the numbers of the 2048 files it listed last, those of the newest
  list always among them.
- **`conversation.read`** `{t, id, gen, n, from, max}`: entry `n` of list
  `gen`, which must be the newest list; `gen` and `n` from 1, `from` from 0,
  `max` 1 to 1048576, anything else `bad-field`. An entry of no such list, or a
  file that is no longer the one listed (replaced, removed, a link, another
  user's), is `not-found`. The bytes from `from` come as raw frames on channel 3
  (from the holder only), at most 64 KiB each, then `conversation.chunk`
  `{t, re, gen, n, from, len, size}`: `len` the bytes sent, 0 past the end;
  `size` the file's length after them. A file that could not be read ends with
  `error` `io`.
- **One at a time.** One list or read runs for a session; another asked
  meanwhile is `busy`. It runs on a thread of its own that ends with it, a read
  holds one 64 KiB buffer, and terminal output being written to the same
  connection goes first (a frame of a read waits for it up to 50 ms). Nothing
  runs or is kept at rest but the names, the numbers and what first lines said.

The app takes a read's bytes only up to what it asked: more, an empty piece (the
holder never sends one), or any with no read open, end the connection. Code: `helper/src/conversation.rs`,
`helper/src/serve.rs`; tests: `helper/tests/conversation.rs`,
`helper/tests/hook_http.rs`, the cases in `helper/src/conversation.rs`,
`tests/unit/main/helper-conversation-files.test.ts`, and on real machines
`tests/live/conversation-files.ts`. The app's two calls are
`listConversation` and `readConversation` in
`src/main/session-helper/connection.ts`. From 2.1.3-beta.44 the app asks them for a
tab's conversation on a machine (`src/main/logging/machine-conversations.ts`): at a
turn's end, a sub-agent's end and once its connection is up after a start or an attach, from the byte its copy
has, one answer at a time for a machine.

**The session's picture (capability `picture`, from helper 0.5.0; lane
MACP41, issue #813; ADR-032 amended).** One request for every system:
`file.put` and `file.stored` keep their form (above), and on a holder that
offers `picture`, `file.stored` means the picture is where the session's
assistant reads it. Where it is, and what the holder does to put it there, is
that system's own part (`helper/src/picture.rs`: `prepare`, `ready`, `turn`,
`deliver`); the app chooses nothing by system. A holder offers `picture` only
once its system's part is complete: a Mac, Windows and, from stage 6 of the lane
(2.1.3-beta.42), Linux. Windows' `clipboard` and Linux's `wayland` are no
longer offered by any holder of helper 0.5.0 (a holder kept from before still
offers them, and the app serves its tab as it was). The app acks nothing for
it, and an ack of it changes nothing, as it did for `wayland` and
`clipboard`. From helper
0.5.0 one list of capabilities serves every system, with the system's own at
index 10, before `sudo`: `["core","local","hooks","mcp","away","screen","title",
"status","paste","app", <picture>, "sudo","inbox","health",
"usage"]`. The vectors are `helper/fixtures/local.json` `picture`, read by
`helper/tests/fixtures.rs` and `tests/unit/main/session-helper-protocol.test.ts`.

- **`term.launch` gets `pictures`** (every holder reads it from helper 0.5.0;
  none before does, and a holder before it refuses it with `bad-field`, so the
  app sends it only to one that offers `picture`): how the session's assistant
  reads a picture. `"programs"`: it runs clipboard programs (Claude Code);
  `"programs-path"`: the same, and this launch runs no shell text, so the holder
  itself puts `bin` first on the program's PATH; `"clipboard"`: it reads the
  system's clipboard itself (Codex). Any other value is `bad-field`. The Mac
  and Windows parts ignore the value; a Linux holder uses it from helper 0.5.0
  (the Linux part, below), and on Linux `"clipboard"` beside an `env` that names
  `WAYLAND_DISPLAY` or `DBUS_SESSION_BUS_ADDRESS` (in any case) is `bad-field`,
  as `wayland` is: the holder sets both for it. An app sends `pictures` to a holder that offers
  `picture` and never to one that offers `clipboard` or `wayland` (a Windows
  holder of helper 0.4.0 and before; a Linux holder of beta.25 to beta.41),
  served as it was. From 2.1.3-beta.42 every launch of the app that has a CLI
  reading a picture carries it, on every system: `programs` for Claude Code,
  `programs-path` where the launch runs no shell text (a login shell outside the
  sh family and no post-connect command: the holder puts `bin` first on the
  program's `PATH`), `clipboard` for Codex.
- **`file.done`** `{t, put}`, from the app, no answer: `put` is the id of the
  `file.put` whose turn may end (an even whole number up to 2^53 - 1, else
  `bad-field`). It counts only from the connection that sent that picture, only
  after `file.stored`, and for that picture; from any other connection, or for
  any other id, it changes nothing. A holder with no turn to end (Windows and
  Linux) reads it and ignores it.
- **The closed answers.** Each is an `error` with its `re`, a code from this
  list and fixed text for a log, never shown and never a path: `signed-out`
  (nobody is signed in at that machine's desktop, so there is no clipboard;
  answered before a byte is taken, so none is sent), `no-reader` (this session
  could not be given pictures when it started; it carries a closed word
  `why` after its text: `path-too-long`, `not-private`, `in-the-way` or `io`,
  the words `term.launched` carries for a socket that could not be made),
  `wrong-type` (the bytes do not begin as a picture of the type the name says,
  PNG `89 50 4E 47 0D 0A 1A 0A` or JPEG `FF D8 FF`; refused after the last
  byte), `busy` (below), and today's `not-connected`, `timeout`, `io`,
  `too-large` and `bad-field`. `busy` and `wrong-type` count toward no refusal
  budget; `bad-field` and `too-large` do, as before.
- **The Mac's part.** Nobody signed in at a Mac's desktop has no clipboard, and
  the holder does not load the pasteboard service to make one. Before it asks
  for a byte it looks the pasteboard service up in its own bootstrap (no
  framework, nothing started; usually under 1 ms): no answer is `signed-out`.
  The picture never has a name: the upload's partial file is made in the
  session's own `paste/` folder and its name removed before the first byte, so
  the bytes go to that open file alone, and on success, refusal, bad hash,
  failure, time-out, a lost connection or a killed holder no picture has a name
  on the disk (`paste/` is empty; the system frees the space when the last
  process using the file ends). The holder then starts itself as the hidden
  mode `__clipboard png|jpg <holder pid>` with that open file as its standard
  input, a cleared environment and no terminal, waits up to 8 s, and ends it
  if it is not done. Only that process loads AppKit and the Objective-C
  runtime, by their full system paths, at run time (no crate, nothing linked
  at build time). It reads at most 20 MiB, checks the first bytes itself, checks
  just before it writes that its parent is still the holder that started it
  (else it writes nothing), clears the pasteboard for this computer only, and
  writes the bytes as `public.png` or `public.jpeg`. What was copied there
  before is replaced. Its exit status says why it did not: 4 not its type
  (`wrong-type`), 7 no pasteboard (`signed-out`); any other end, and a writer
  that has to be ended for taking too long, is read again: `signed-out` when
  the pasteboard service is gone by then (somebody signed out after the
  look-up), else `io`.
- **The Windows part (from helper 0.5.0; lane MACP41 stage 4).** The picture is
  stored under its name in the session's `paste/` folder, as for Linux (the
  upload, the name, the hash and a single picture kept at a time are the ones
  above), because the writer opens it by that name. When the hash is right and
  the first bytes begin as the name's type does, the holder starts itself as
  `__clipboard <name>` (the hidden mode of `helper/src/hostclip.rs`, described
  in the bullet above), counts it so that its own end stops it, and waits for
  it in steps of 50 ms. The writer reads the file with Windows' own GDI+ and
  writes CF_DIB (and `PNG` for a PNG) to the clipboard of the holder's own
  window station, which is that session's alone, so a Windows part has no turn
  and no `busy` of its own. When the writer has ended, or has been ended and
  waited for (at 8 s, or when the holder is ending), the holder removes the
  file, trying again for 500 ms while the system still holds a file a writer
  has just closed, whatever the writer answered, and then answers: `file.stored`
  when the writer put the picture, `wrong-type` when the bytes did not begin as
  their type (checked before any writer starts, as on a Mac), `io` for every
  other failure with a fixed text that names the clipboard. All of it is within
  the 10 s of the last chunk. After every picture, put or refused, `paste/` is
  empty. A holder killed while the writer reads leaves the file, until the
  session's folder is cleared (the next picture to that session, or its end);
  a holder that is ending ends its writer and waits for it first. The file is
  the one thing the Windows part keeps on the disk for any time at all, and it
  is the user's own picture in the user's own session folder (the link check as
  above; owner and mode are not read on Windows). The Windows part does not
  look at the desktop: the clipboard it writes is its own window station's, as
  the bullet above sets out.
- **The Linux part (from helper 0.5.0; lane MACP41 stages 5 and 6).**
  A Linux holder reads `pictures` and acts on it, and from stage 6
  (2.1.3-beta.42) offers `picture`: the app writes no stand-in and no socket of
  its own, and every launch of the app carries `pictures`. A launch is given:
  for `programs` and `programs-path`, the two scripts of the stand-in above in
  `sessions/<sid>/bin/` beside the store, byte for byte the app's text, with
  `<helper>` the file the holder runs, as its own folder spells it (the app's
  `helper/<release>/aicc-helper` path when that names the same file, else its
  real path), and `--real` the first plain file with an execute bit named by an
  absolute entry of the holder's own `PATH`, left out when there is none or its
  path holds a single quote, a backslash or a control character, or lies under
  `bin/`. The folder is 0700 and made by the holder, or found a real folder of
  the user's own with exactly that mode, else `not-private` (a link, a file,
  another user's, any other mode; nothing is written through a link). Each
  script is written to a name of its own, made new, 0700, closed, and moved
  into its place. Scripts with the same bytes, owner and mode are found and
  left untouched, and one missing beside them is written. A plain file that is
  not the script (other bytes, another owner or mode, an earlier release's
  helper path) or a link at a script's place is replaced by that rename, as
  the app's own `files` script moves over either, and never written through
  (a session's id is its tab's, so a later holder meets the folder an earlier
  one left, with scripts that name an earlier release's helper). A folder, a
  socket, a pipe or a device there is left as it is, and the answer is
  `in-the-way`. Both places are looked at before either is written or
  replaced. A helper, store, `bin/` or session text
  that holds a single quote, a backslash, a colon or an ASCII control character
  (a newline included) cannot go into the scripts or onto a PATH: nothing is
  made and the answer is `io` (the closed set has no word of its own); a space,
  a leading dash, `"`, `$`, a backtick and glob characters are held by the
  scripts' quotes. `programs-path` also puts `bin/` first on the program's
  `PATH` (an empty or missing one gets the folder alone) whenever the scripts
  are there, made by this launch or found, as the app's own launch does for a
  folder it can use, and not when they could not be made; `programs` leaves
  `PATH` as the launch gave it, since the app's wrapper text puts the folder
  first. For `clipboard` the holder makes
  the session's data-control socket as for `wayland` (the launch's reply carries
  the `wayland` word only if the launch asked for it) and sets the same two
  variables. What could not be made is `no-reader`'s `why`: `file.put` answers
  it before any byte, for a session whose launch asked for a reader and could
  not be given one (a launch that named none takes the put). The picture a
  `file.put` brings stays under its name in the session's `paste/` folder,
  0600, for the scripts and the socket to read (the next one replaces it, as
  above; `paste/` goes with the holder's end, `bin/` with the session's
  folder, by the app's `unsession`); bytes that do not begin as the name's
  type are `wrong-type` and nothing is kept; a session that reads the
  clipboard itself (the socket serves a PNG only) refuses a `.jpg` name
  `wrong-type` before a byte. The bytes are checked before the hash, so a
  picture that is both the wrong type and the wrong hash is `wrong-type` on
  Linux. Nothing is delivered after `file.stored` and there is no turn.
- **The turn.** A Mac's clipboard is shared by every session of the account, so
  the helper, not the app, keeps one picture at a time per account: an
  exclusive, non-waiting lock (`flock`) on the helper's own run folder
  (`/tmp/aicc-<uid>`, one per account, already checked private), opened by its
  path at each turn, close-on-exec so the writer never inherits it, and after
  the lock the path must still name the folder locked (a folder that could not
  be opened, or is not the one locked, is tried once more and then answered
  `io`; it is never taken through the file). Only if the system refuses a
  lock on a folder, the same lock is taken on a file `picture.lock` in that
  folder, mode 0600, made once and never removed, with the same checks (a
  plain file of the user's own, never through a link, and the folder checked
  again after the file's lock). The system frees it
  when its holder ends, however it ends. It is taken at `file.put`, before any
  byte; when not free the answer is `busy`, and the app asks again. The
  session that holds it may take it again, so a second press in one tab is
  not refused. It ends: at once, when an upload is refused, fails or its link
  closes before `file.stored`, or when `file.stored` cannot be written (the
  turn is settled after the answer is written, so a link cut while the writer
  ran frees it when the writer has gone, not 30 s after); at `file.done`;
  30 s after `file.stored` when
  nothing ended it sooner (a link closed after `file.stored` does not end it);
  when the holder ends. Two rules keep another tab's picture from being
  pasted: the turn is never freed while a writer this holder started is alive
  (the holder's end ends the writer and waits for it first, and a writer
  checks its parent before it writes), and a second `file.put` of the same
  session that is refused or fails gives back the turn's earlier end time,
  while one that is stored starts a new 30 s.
- **What no lock can stop.** A person, a clipboard manager or a local session
  on that Mac copying something in the one to four seconds between
  `file.stored` and the assistant's read: the assistant then shows that
  instead. An assistant that does not read its terminal for 15 to 30 s (the
  key may go up to 15 s after `file.stored`, and the turn ends 30 s after
  it), and then takes the key, may read another picture.

Code: `helper/src/picture.rs`, `helper/src/paste.rs`, `helper/src/serve.rs`,
`helper/src/request.rs`; tests: the unit tests in `helper/src/picture.rs` and
`helper/src/paste.rs`, the vectors in `helper/tests/fixtures.rs`
(`helper/fixtures/standin.json` for the Linux scripts), `helper/tests/standin.rs`
(the Linux part, on the hosted Linux runners), and
`helper/tests/paste.rs` (module `mac`) on the hosted Mac runners, and (module
`host_clipboard`) on the hosted Windows runners.
