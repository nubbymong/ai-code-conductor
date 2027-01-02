# Remote helper threat model

The threats to the remote helper design in
`architecture/decisions/2026-11-14-adr-029-remote-sessions-run-through-a-device-helper.md`
and the protocol in `docs/remote/helper-protocol.md`. It covers the new design
only. Section numbers like "protocol 13" point into the protocol.

## 1 Assets

- **The local machine and the app:** the Conductor tools (browser, canvas,
  file transfer), local files, the local network and clipboard, the user's
  signed-in web sessions, the device records, the secrets in the OS keychain
  (ssh and saved sudo passwords), the user's ssh agent and Kerberos tickets.
- **The user's account on the remote host:** its files, and the CLI's own
  credentials there. The helper opens no CLI file except the one named edit
  (protocol 8), and never sends, logs or keeps a credential.
- **Also:** session content (code, prompts, statusline data, uploaded
  screenshots), the helper binary's integrity on every device, and the user's
  consent (what is installed on a host, and when).

## 2 Trust boundaries

| Party | Trust |
| --- | --- |
| The app (signed, installed by the user) and the local machine | Trusted. |
| The ssh transport (the system OpenSSH, fixed options, a pinned host key) | Trusted for privacy and integrity once the key is pinned (3.8). |
| The remote host | Untrusted input. The user agreed to run the helper there; nothing it sends is believed without checks. |
| Other users on the remote host | Untrusted. They must not reach the user's helper, files or sessions. |
| A container target | Less trusted than its host, even under the same user name. Facts that decide trust come from the host side, never from the container (3.4). |
| The remote CLI | Partly trusted: the user's own agent, but it acts on model output and may be steered by what it reads. It reaches the local machine only through the remote allow-list (3.5). Like any process of that user, it can reach the user's other sessions on the same device. |

**Accepted boundary.** Another process running as the same user on the host
can reach that user's session sockets and files on that device, as the user's
own shell can. No design that runs as the user can do better without root.

**Out of scope, and what is still claimed.** A host controlled by root or by
the same user can do anything that user can, including answering the hash
check falsely. The design still claims that such a host cannot run a program
on the local machine, read or write local files, or reach the local network,
except through the remote allow-list (3.5) and the terminal view (3.3); cannot
take the local ssh agent, a Kerberos ticket, the app's environment or another
device's secrets (3.8); and cannot reach a session on another device unless
the two share one home folder (3.4). Each claim holds from its step in 2.1.

### 2.1 When each guarantee holds

| Guarantee | Enforced by | True from |
| --- | --- | --- |
| Host folders per device id; clean-up and removal only behind this install's marker, another install's folder read-only to the app; sessions `elsewhere` or `unknown` never ended or removed by the app, an `unmanaged` or `orphaned` one only on the user's explicit end, shown by the CLI's stopped state (protocol 7); removal reads a session as dead only on positive proof | fixed scripts, app | R2; states R6, R9 |
| Fixed ssh options, minimal environment and per-connection pins; on a terminal `-e none` and the environment first, the rest later | app | R2 (execs), R6 (side channel); terminal R2, R10 |
| Saved ssh passwords only through askpass, under its release rules | app | R2 (execs), R10 (terminal) |
| Host home recorded once; no host text is pasted or typed into a terminal (ADR-032, from 2.1.3-beta.21; before it, the only pasted host text was a checked upload path); remote terminal: never a clipboard read in answer to anything the host sends, and a clipboard write only within every limit of ADR-069, from 2.1.3-beta.42 (before it, none); the user's own Alt+V or Snap is 3.3's ADR-032 row; links `http` or `https` only, on a click | app | R2; ADR-032 rows from 2.1.3-beta.21; ADR-069 from 2.1.3-beta.42 |
| Remote allow-list: tools list filtered, argument rules, no local render roots, inline canvas content under the egress-confined policy, remote-session flag | app (Conductor server) | R2 (route before R8), R8 (side channel) |
| Browser tools for a remote session: `http` and `https` only, filtering proxy, throwaway context | app | R8 (refused before) |
| Device records under a MAC, the only store of host-key pins; consent re-checked against pin and hash | app | R2 (pins), R3 (records) |
| Budgets per connection; consent per target with a hash of the agreed list | app, helper | R6 |
| Payloads filtered; host paths and CLI session ids typed remote-only; remote resume runs on the host | app | R6 (status), R7 (events) |
| A session's identity comes from its connection alone | app | R6, kept through R8 and after |
| One closed named edit outside `~/.aicc`, the app's own marked skill folders in a CLI's skills folder (protocol 1, `homeskills`) and, from 2.1.3-beta.44, what `carryservers` adds to the machine user's own settings file when a tab switches to the machine's own sign-in: MCP servers by name, with the start folder's approvals of its own server file, never replacing an entry there (protocol 1). What `account`, `signout` and `journals` also write outside it is named in the header of `remote-helper/scripts.ts`. No CLI token or app secret on the host and no forwarded port | helper; app | R7; R8 |
| The helper opens no TCP or UDP socket (one exception, on the app's own computer only: the tool events port, 3.13) | dependency review; build checks; seccomp on Linux | R5 (checks, helper dark), R6 (shipped roles), R9 (holder) |
| Nothing typed into a shell; no tmux; the terminal is not parsed | app | R3 (setup), R9 (no tmux), R10 (launch), R11 (sudo, no parsing) |
| sudo release rules (3.7); shared homes found from the host side (3.4) | app, helper | R11 |

Until R12 the old path runs beside the new; each step's pass covers both, a
rollback returns to the earlier beta's rows, and every row has a negative test.

## 3 Threats and mitigations

### 3.1 A tampered or replaced helper binary

- The helper ships inside the signed app with a manifest of every released
  helper's hash (as built from 2.1.3-beta.17, a file beside the Linux helper,
  next point, not compiled in); the host never downloads it. The launcher execs only
  on a hash match, which the app checks again. This catches corruption, wrong
  files and changes by other users past the folder modes; not root or the same
  user (section 2). `emit`, `mcp` and `askpass` are not hash-checked. The macOS
  helper of This computer is signed with the app (Windows at R13); the Linux
  helpers and, from 2.1.3-beta.29, the macOS helpers for a remote Mac rely on
  the manifest.
- **The manifest for a remote machine (from 2.1.3-beta.17).** It is a file the
  Windows installer carries beside the Linux helper
  (`resources/helper/manifest.json`: the Linux helper's path, version and
  SHA-256), written by the release job before packaging and checked against
  the packaged file by `npm run verify:helper`; it lists only the Linux
  helpers that installer carries (x86-64 and, from 2.1.3-beta.19, arm64),
  and from 2.1.3-beta.29 the two macOS helpers (Apple silicon and Intel),
  never the Windows helper (signing changes its bytes).
- **Remote step 1 (2.1.3-beta.17, Linux hosts, key sign-in).** The Linux
  helper goes to a host only after the user's yes, by standard input to a
  staging folder. The app compares its SHA-256 with the installer's
  manifest, which the app re-hashes before upload, and commits it only on a
  match. From 2.1.3-beta.19 the architecture the host's probe reports
  (`uname -m`) only selects one row of a fixed table, by equality (x86_64:
  linux-x64/aicc-helper; aarch64: linux-arm64/aicc-helper); any other is
  refused before anything is sent, and the answer never forms a path (from
  2.1.3-beta.29 the system and the architecture select it together; see Mac
  hosts, below). The Add
  question names each file this build carries with its SHA-256 (both Linux
  files at 2.1.3-beta.19), its one-time token holds every one of those hashes,
  and the file sent must be the one it named for that row. The app also
  refuses a bundled file that is not built for its row's ELF machine (a Mac
  row's check is under Mac hosts, below). The
  launcher hashes it again before every start and runs it only on
  the expected hash. Every script checks $HOME (absolute, a real folder,
  owned, not open to others) before it acts. Every script except probe and
  install also checks that ~/.aicc and the device folder are private and that
  the device folder carries this install's owner marker; install makes them
  when they are missing, checks that they are private, and checks the marker
  when the device folder is already there. No Claude token, and no address, port or credential of the app's computer, goes to the host. From 2.1.3-beta.18 a remote session's own settings.json and mcp.json go to `~/.aicc/<did>/sessions/<sid>/` (0700, files 0600) by the fixed `files` script, contents on standard input; besides the host user's own `~/.claude/settings.json` keys (less `mcpServers`, written back to that host only, as the usual SSH session file carries them), they name the helper's status, hook and relay modes, its store and the session id only, and go at the session's end (`unsession`) or at the next Check (`sweep`). The host settings files a launch reads first (`reads`) are printed as hex and parsed in the app as data, never run. From 2.1.3-beta.42, where a program's settings file in an added account is its own (Codex's config.toml), that file under the account's folder is read the same way, and the `account` script takes one more value, `settings held` (`any`, `-` for no file, or the SHA-256 of the bytes read): it writes or removes the file only while it still holds them, never through a link, and otherwise answers `settings changed` and writes nothing (what is promised about a write that lands between that look and the move: ADR-068, rule 5). Until the security round, a tab through the helper has the tool set an SSH tab has today, served through its holder with no credential.
  No value a host reported is put on a command line. Remove also takes away
  the holders' run folder, /tmp/aicc-<uid>, when it is the user's and empty
  (rmdir only). A machine's first connection takes an unknown host key
  (trust on first use, as a plain SSH tab does); later execs take only that
  key, from the user's own known_hosts (the app's own pin store, section 3.8,
  is not built yet). An adversarial pass of step 1 is owed to the security
  round before 2.1 stable.
- **Mac hosts (2.1.3-beta.29; design notes).** The Windows installer also
  carries two macOS helpers, `darwin-arm64/aicc-helper` (Apple silicon) and
  `darwin-x64/aicc-helper` (Intel), and the manifest lists them after the
  Linux ones. Each is built on GitHub's macOS runner and signed ad hoc
  (`codesign --force --sign -`), because an Apple silicon Mac runs no unsigned
  arm64 program. An ad hoc signature names no signer, so it is not a trust
  anchor: a Mac file's integrity rests on the same chain as a Linux file's,
  the signed installer that carries it, the manifest hash written before
  packaging, the app's re-hash before upload, the staged hash compared before
  commit, and the launcher's hash check before every start. Packaging signs
  Windows programs only, so a macOS file's bytes, and its manifest hash, are
  the build job's. The build job checks each file for one architecture
  (`lipo -archs`), a valid signature (`codesign --verify --strict`) and
  libraries under `/usr/lib` only (`otool -L`), each check first shown to
  refuse a control, and `npm run verify:helper` checks the packaged copies.
  - *Row selection.* The system (`uname -s`) and the architecture (`uname -m`)
    select one row together, each by equality: Linux with `x86_64` or
    `aarch64`, Darwin with `arm64` or `x86_64`. Any other pair is refused
    before anything is sent, and neither answer forms a path, so a Linux
    aarch64 host can never be handed the Apple silicon file.
  - *File check.* The app refuses a bundled file that is not its row's kind,
    read at fixed offsets: for a Mac row, a thin 64-bit Mach-O executable
    (magic `0xfeedfacf`; a universal file, `0xcafebabe`, is refused) for the
    row's CPU type, whose load commands carry a code signature
    (`LC_CODE_SIGNATURE`). A wrong file reads as a changed install and is
    uploaded nowhere.
  - *Private folders.* A macOS listing marks a file with extended attributes
    `@`, and `@` takes the place where `+` would mark an access list. The
    folder check takes `@` only after a second read (`ls -lde`) shows no
    access list entry; any entry is refused with the private-folder reason,
    as `+` is on Linux. The check never clears an attribute.
  - *Logout.* A Mac has no logind. Its record reads logout clean-up `off`, as
    an earlier probe on a macOS test machine saw a holder outlive an SSH logout, so an
    SSH Persistent session there is kept until the user ends it.
  - *Sign-in.* Claude Code on a Mac keeps its sign-in in the login keychain
    when it can, and an SSH session finds that keychain locked (on a test Mac
    it answered User interaction is not allowed). The app adds no keychain
    code and unlocks nothing; the account folder it makes there is private,
    as on Linux.
  - *Observed, and not.* On GitHub's macOS runners (Apple silicon, and Intel
    natively), the ad hoc signed helper was added, checked and held sessions
    over the runner's own sshd; the Apple silicon runner reported Gatekeeper's
    assessments enabled. Its first run on a user's own Mac, under that Mac's
    settings, is not observed.
- **This computer (2.1.3-beta.6, plain and partner terminals).** There is no
  host and no manifest here: the hash manifest in the first point of this
  section is for remote machines, and on This computer the trust anchor is the signed install
  plus the hash check below: the helper installed with the signed app
  (`resources/helper/`, signed with the app on Windows and macOS; the release
  workflow checks the helper's own signature, signer and timestamp on Windows,
  and its signature, team and hardened runtime on macOS).
  The app copies it into a per-user folder outside the install folder (so an
  update can replace the installed file while holders run from the copy), in a
  folder named for its version and hash. Before every run of the copy (each
  `hold`, `list` and `selftest`) the app hashes the copy and compares it with
  the installed file's SHA-256, taken at start; a mismatch is copied again
  once, and a second mismatch marks the helper failed and starts nothing
  through it. From 2.1.3-beta.44 the helper is always on: there is no setting
  for it, every start makes the copy, and every terminal on this computer is
  started through it (a tab that cannot be says so and runs the usual way).
  Once it is up, the start removes every other version folder whose version no
  holder listed or held reports. A holder's hello must name the
  nonce from its record, and the app writes nothing to the endpoint before
  that hello has been read. This catches a corrupted or swapped copy; like the
  remote case it does not stop the same user, who can already run any program
  as themselves.
- **The bundled ConPTY on This computer (from 2.1.3-beta.7, the launch field
  `conpty`).** A launch may ask a holder on Windows for the bundled ConPTY.
  The holder then loads `conpty.dll` only from the `conpty` folder beside its
  own program file, by its full path, never from a path in a message: with
  `LoadLibraryExW` and `LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR` plus
  `LOAD_LIBRARY_SEARCH_SYSTEM32`, so only that folder and System32 are
  searched for what it needs, and with critical-error dialogs off for the
  load. The folder and both files (the DLL and the `OpenConsole.exe` it
  starts) must be plain, not a link, a junction or another reparse point,
  and the holder keeps all three open from that check until the
  pseudoconsole is made, so within the holder nothing can swap them between
  its check and its use. Files can still be added to the folder, which is
  searched for what the DLL needs; only the same user can do that, as below.
  A DLL that is missing, does not load or lacks one of
  its three calls is answered `io`, and nothing starts; one that lacks a call
  is unloaded again. The app's install code can put node-pty's two files from
  the signed install into that folder of the per-user copy, hash node-pty's
  files when it does, and check the copies against those hashes before each
  use, as for the helper: a mismatch is copied again once, and a second
  mismatch makes only the bundled ConPTY unavailable. The app does not use
  this yet. The app's check and the holder's load happen in two processes,
  so the same user can swap the files between them. Like the helper's own
  check, this catches a corrupted or swapped copy but does not stop the same
  user, who can already run any program as themselves.
- **An exact command line on This computer (from 2.1.3-beta.7, the launch
  field `line`).** `line` changes what a program reads, never which program
  starts: `CreateProcessW` starts `argv[0]` by that exact path with no
  search, and `line` is refused with a batch file there, which Windows would
  start through cmd.exe. That check reads the name Windows opens: with
  `line`, a name with a part made only of dots and spaces (such as `.` or
  `..`, which Windows resolves first) or a trailing separator is refused,
  and the holder checks once more on the full name `GetFullPathNameW` makes,
  as Rust's own `Command` does. A command interpreter runs what its line
  says, so `line` gives nothing `argv` could not already say; like `argv`,
  it comes only from the same user's app.
- **macOS entitlements of the shipped helper.** electron-builder signs every
  Mach-O in the bundle with `entitlementsInherit`, which is the app's own
  `build/entitlements.mac.plist`: allow-jit, allow-unsigned-executable-memory,
  allow-dyld-environment-variables, network.client, network.server and
  files.user-selected.read-write. The helper needs none of them, and
  electron-builder has no per-file entitlements, so the helper carries the
  app's set. Signing the helper on its own with no entitlements is a follow-up.
  What it opens is a same-user concern (section 2): the app starts the helper
  with a short, fixed environment (`HELPER_ENV_NAMES` in
  `src/main/session-helper/manager.ts`), and the helper's own source has no
  network code but the tool events port's listener (3.13; checked by the
  Helper job).

### 3.2 Downgrade

- New sessions start only on the bundled helper; the hello's `helper` field is
  information only. A live session keeps the helper its spec names, if the
  manifest knows its hash (protocol 7). A hello offering only older protocols
  is refused. Re-placement is at most once per target per app run, with a
  notice, never because of a host's version list.

### 3.3 A malicious or compromised host sending crafted messages

- Length checked first, hard size and depth limits, no compression, a strict
  schema per type, budgets (protocol 12). Malformed input closes with no
  automatic reconnect; `denied` and `busy` are only rate-limited. No message
  makes the app run a program, open a URL, or read or write a local file,
  except `mcp` messages within the remote allow-list (3.5).
- Payloads pass a per-provider field allow-list (protocol 8). Host paths and
  remote CLI session ids are remote-only types: never a local path or map key,
  never given to local transcript, resume, usage or canvas code; a remote
  resume runs on the host.
- A message cannot name a session: identity comes from the connection alone, and
  a hello naming another `sid` fails. Host text has control and format characters
  removed wherever it is shown.
- **The terminal view.** Not parsed (from R11). For a remote terminal the app
  never reads the local clipboard in answer to anything the host sends. From
  2.1.3-beta.42 it writes it for an OSC 52 the host sends that passes every
  limit of ADR-069, and for nothing else: a write, never a query; the `c`
  selection alone; text only, at most 100,000 bytes, control characters other
  than tab and newline removed; from the tab in front of a focused window; and
  within two seconds of the user's own click or right press that the program
  is given, or of a copy key the terminal gives it. What those limits do not
  stop is said in ADR-069. The user's own Alt+V or Snap is ADR-032's row
  (below). The
  app cleans window titles. Links open only on a click, only `http` or `https`
  after normalisation, through one checked open path, showing the real target
  when an OSC 8 link's text differs (tested with `file:` and UNC links).
- **A picture from this computer to a host** (ADR-032, from 2.1.3-beta.21).
  Only on the user's own key press (Alt+V, or Ctrl+V with only a picture on
  the clipboard) or Snap, and only for the one session on screen, the app reads
  this computer's clipboard (for Snap, takes main's own capture) and sends a
  picture, never text, to that session's
  holder by `file.put` on the tab's own connection (protocol section 15).
  Nothing the host sends starts it. The host gets the picture's bytes and its
  hash and never names a local path; the reply carries the hash only, and no
  path is typed into the terminal. The paste key that follows is one raw write
  from the provider table, never inside a bracketed paste. For a helper tab the
  key is read from the host's own keybindings file and mapped through a fixed
  chord-to-bytes table, so a host picks at most a chord from that table, never
  raw bytes.
- **The stand-in serving it** (ADR-032, from 2.1.3-beta.21). On a Linux host
  the helper's clipboard stand-in (protocol section 15) serves the picture to
  the CLI. It is reached through a two-line fixed sh script per name (`xclip`,
  `wl-paste`) in `sessions/<sid>/bin/` (folder 0700, each script 0700), put
  first on the CLI's `PATH`, which runs the helper by absolute path for that
  one session. Until 2.1.3-beta.41 the app wrote the scripts through its fixed
  `files` script; from 2.1.3-beta.42 the holder does (the last bullet of this
  list), and the app's launch only puts the folder first on `PATH` where it is
  there. It answers only the list and read shapes Claude Code sends,
  only with the current picture from its own session's `paste/`, and only an
  image type; it reads no other file, and touches no host clipboard or display.
  Anything else goes to the real tool by the absolute path recorded at launch,
  never through `PATH`, or exits non-zero. Any process of the session's user
  on that host can read the current picture by running `xclip` in that
  session, as the agent can on a desktop: the same user, the same trust as the
  session. The picture stays in the session folder until the next picture or
  the session's end.
- **The data-control socket serving it** (ADR-032 R4, from 2.1.3-beta.25,
  Linux only). For a launch that asks for it (`pictures` `clipboard`, or
  `wayland` from an app before 2.1.3-beta.42; protocol section 15)
  the holder serves a Wayland socket, `sessions/<sid>/wl` (the session folder
  and `sessions/` checked open to nobody else, the socket 0600, every peer's
  user id checked, a socket of another kind in its place left and none made),
  named in the CLI's `WAYLAND_DISPLAY`. When that path is too long for a
  socket's address (a home folder of more than 23 bytes) the CLI is given a
  link to it in the user's run folder (`/tmp/aicc-<uid>/wl-<sid>`, the
  folder checked and set back to 0700 first, as for the holder's own
  socket); only a link that names the same socket is ever replaced or
  removed, and anything else in its place is left and no socket is made.
  The holder makes the link again (after a cleaner of /tmp) only in a run
  folder that is still a real folder of the user's own, open to nobody else,
  as its clients check it. The CLI's own connect through the link makes no
  such check: if a cleaner of /tmp took the run folder and another user made
  one of that name first, that user would control the name the CLI
  connects to and could serve it a picture of their choosing, and would
  receive whatever the CLI or its commands copy through that name (`wl-copy`);
  the holder's own socket cancels every copy. That needs a
  hostile program of another local user and a cleaner removing a folder
  whose contents are marked as used every hour; it is recorded, not
  guarded, and a home folder of 23 bytes or less never uses the link. It serves a seat with no
  capabilities and the two data-control managers, no compositor, so no
  window can be drawn; it offers only the session's current picture, and only
  a PNG, read with the stand-in's checks, and writes it only into the
  descriptor a client passes. It takes nothing from a client: a copy's source
  is cancelled at once. Its work is bounded (one client at a time, idle and
  lifetime limits, message, string, object, descriptor, type and picture
  sizes, one picture written at a time within a time limit), and a
  malformed request ends the connection. The same trust as the `xclip`
  stand-in: any process of the session's user can read the current picture
  through it. Such a launch also has `DBUS_SESSION_BUS_ADDRESS` pointed at an
  address no bus answers, so the CLI's start cannot activate the host's
  desktop services through the session bus. The commands the CLI runs
  inherit both variables: they have no session bus, they find a Wayland
  display with no compositor (`wl-paste` reads the picture, as `xclip` does
  through the stand-in), and while one holds a connection open it holds the
  one client's turn: each of the CLI's connections in that time waits 2 s
  and is then closed unread, so a paste then finds no picture (refused, not
  delayed). A quiet connection (such as `wl-paste --watch`) is closed after
  10 s with no request, one that keeps sending requests after 60 s. That is
  a nuisance the session's own commands can cause, not a way in. The app
  leaves Codex's `shell_environment_policy` as the user's Codex config there
  sets it (2.1.3-beta.25 plan phase 5): overriding it from the command line
  would replace the user's own exclusions, and what it would keep from the
  commands is the picture they can already read as Claude Code's commands
  read it through the stand-in; a paste that a command blocks says so, and
  types nothing more (`docs/remote/helper-protocol.md` section 15). An
  attach to a kept session reads only whether the session folder's `wl` is
  a 0600 socket of the user's own, never a link, and connects to nothing
  (the `wlsock` fixed script).
- **The Mac writer and the turn serving it** (ADR-032 amendment, helper
  0.5.0, lane MACP41; a Mac host only, capability `picture`). The holder puts
  the picture on the account's general pasteboard itself. The upload never has
  a name on the disk: its partial file is opened and its name removed before
  the first byte, so `paste/` is empty whatever the end, and the writer takes
  that open file as its standard input. The writer is the helper's own program
  started once more as `__clipboard png|jpg <holder pid>` (the one hidden mode
  of that name on a Mac; Windows has its own, below), with no terminal, a
  cleared environment, and ended by the holder after 8 s. It takes a type word
  and the holder's process id, never a path, and nothing the host sends
  reaches it. It loads the Objective-C runtime and AppKit by their full system
  paths at run time (no other mode does; no crate and no link-time
  framework), checks the size (at most 20 MiB) and the first bytes of its
  type itself, and checks just before it writes that its parent is still the
  holder that started it, else it writes nothing. It writes `public.png` or
  `public.jpeg` for this computer only, so the picture is not handed on to the
  person's other Apple devices, and replaces whatever was copied there; it
  reads nothing from the clipboard. Where nobody is signed in at the desktop
  there is no pasteboard service: the holder looks it up before it takes a
  byte, and answers `signed-out`; it never loads that service itself (ADR-032
  amendment). A Mac's pasteboard is the account's, not the session's, so the
  holder keeps one picture at a time per account: an exclusive, non-waiting
  lock on its own run folder (or on `picture.lock` in it, only where the
  system refuses a lock on a folder), taken at `file.put` before any byte and
  freed by the system if the holder dies. The turn ends when an upload is
  refused, fails or its link closes before `file.stored`, at the app's
  `file.done` (counted only from the connection that sent the picture, and
  only for that picture), 30 s after `file.stored`, or when the holder ends,
  and it is never freed while a writer this holder started is alive. What this
  does not stop: any program of the same account can read the pasteboard, and
  can hold the lock to block image paste (it could already do far more); a
  person, a clipboard manager or a local session on that Mac copying something
  in the one to four seconds between `file.stored` and the assistant's read
  replaces the picture, and a clipboard manager may keep it; and macOS may ask
  the person before an assistant reads the clipboard (macOS 26 and later).
  An assistant that does not read its terminal for 15 to 30 s (the key may go
  up to 15 s after `file.stored`, and the turn ends 30 s after it), and then
  takes the key, may read another picture.
- **The Windows writer and the file it reads** (ADR-032 amendment, helper
  0.5.0, lane MACP41 stage 4; a Windows host only, capability `picture`). The
  holder stores the picture under its name in the session's own `paste/`
  folder (the session's folder, `sessions/` and `paste/` are refused when they
  are a link, a junction or any other reparse point; their owner and access
  rules come from the profile folder they are made in and are not read (there
  is no mode check on Windows, as there is on Linux); a name that is a plain one, at
  most one picture kept, 20 MiB per picture), then, only when its hash and its first bytes are right, starts its
  own program once more as `__clipboard <name>` (the one hidden mode of that
  name on Windows; a Mac has its own, above), in that folder, with none of its
  handles and no console. The mode takes a name and nothing else (a build with
  debug assertions takes a delay in milliseconds too; a release build refuses
  it), opens the file once, not a link, and keeps it open share-read, so no
  program can write to, delete or replace the file that GDI+ reads, and writes
  the clipboard of its own window station (each SSH connection's own, never the
  console user's). It reads nothing from the clipboard. The holder waits 8 s,
  or until it is itself ending, ends a mode still running and waits for it to
  be gone, then removes the file whatever the mode answered, so `paste/` is empty
  after every picture and every end, and the answer is closed: `file.stored`,
  `wrong-type`, or `io` with a fixed text that names the clipboard. What this
  does not stop: a holder killed while the mode reads leaves the file in the
  user's own session folder (inside their profile folder, with the access rules
  it gives, never read by the app) until the session's folder is cleared; any program of the same account on that host can read the
  clipboard of a window station it can open, as it could before; a clipboard
  manager there may keep the picture; and a person or program copying something
  in between replaces it.
- **The scripts a Linux holder writes** (ADR-032 amendment, helper 0.5.0, lane
  MACP41 stages 5 and 6; a Linux host only; the capability `picture` is offered
  there from 2.1.3-beta.42, in the place of `wayland`, and the app writes no
  script of its own). For a launch that names `pictures` `programs` or
  `programs-path`, the holder writes two text files, `xclip` and `wl-paste`,
  in `sessions/<sid>/bin/` beside its store, the folder 0700 and each script
  0700 of the user's own, the bytes the app's fixed `files` script wrote until
  2.1.3-beta.41 (two lines: `exec '<helper>' clip --store '<store>' --session
  '<sid>' --as <name> [--real '<path>'] -- "$@"`, held to one shared vector
  file by the helper's own tests). Nothing else is written and nothing is run
  by this step; the scripts are run later by the assistant, by the user's own
  `PATH`, and run only the helper's `clip` mode, which serves the one stored
  picture and hands anything else to the real tool. The folder is the
  session's own, private as the folder above it is (a link, a file, another
  user's folder or any mode but 0700 is refused, `not-private`, and nothing is
  written through a link); a script's place that holds a folder, a socket, a
  pipe or a device is left as it is (`in-the-way`); one that holds a plain file
  with other bytes, another mode or owner, or a link, is replaced by the new
  script's rename, which replaces a link itself and never writes through it; a
  script that is already there with the same bytes is left untouched. Each new
  script is made new under a name of its own, closed, and renamed into place,
  so no file open for writing is ever run and no half of a script is seen. What
  the scripts cannot hold is refused before anything is made, whole, and
  answered `io` (the one word the closed set has for it): a single quote, a
  backslash, a colon (the `PATH` separator) or an ASCII control character in
  the helper's, the store's or the folder's path (a newline included); the
  session still starts, with no pictures, and a `file.put` is answered
  `no-reader` with that word, which the tab says in the one set of words that
  names no system and no path. A real tool's path with a single quote, a
  backslash or a control character is left out of the script, which then has no
  `--real`. A space, a leading dash, a double quote, `$`, a backtick and glob
  characters are held by the quotes; a test runs the scripts with such folder
  names and compares the arguments the helper gets. For `programs-path` the
  holder also puts that folder first on the program's `PATH` once the scripts
  are there, made or found (the folder was checked as private and the user's
  own); for `programs` the launch's own text puts it first, where it is a folder
  and no link (`[ -d ] && [ ! -L ]`, the same refusal of a link as the
  holder's, which writes nothing through one). A picture put by `file.put` is stored in the session's `paste/`
  (0600, the one picture kept, 20 MiB at most, as on the other systems), and
  stays there for the scripts and the socket to read until the next picture or
  the holder's end; its first bytes are checked against its name's type before
  it is kept (`wrong-type`, nothing kept), a session whose assistant reads the
  clipboard itself refuses a `.jpg` name `wrong-type` before a byte, and a
  session that could not be given pictures refuses `file.put` `no-reader` with
  its reason before a byte. One owner: the holder's end removes `paste/`; `bin/`
  goes with the session's folder, by the app's `unsession` as before. What this
  does not cover: the scripts name the helper by the path its folder spells, so
  a helper moved or deleted while a session runs makes its scripts fail, and
  the real tool is named as the holder's own `PATH` finds it, which may not be
  the one a login shell would find.

### 3.4 Other users, shared homes and containers

- `~/.aicc` and everything under it is 0700, files 0600 (the binary 0700),
  checked and set by the fixed scripts from `$HOME` down; the helper sets umask
  077 and checks again. A home that is `/`, a link, or writable by its group or
  by others, or that sits under an ancestor writable by either, is refused; no
  group is exempt, since another account can be a member, even of a group named
  like the user. The only file outside the home is the node id, in a user-owned
  0700 folder checked the same way, holding nothing secret (protocol 13).
- On a machine that is not the app's own, the helper listens on no port,
  network or loopback (on the app's own computer a holder may open one loopback
  port for a session's tool events, 3.13). The session socket sits
  in its 0700 folder; its owner checks the peer's user id on every connection.
  The holder marks the socket and its folder as used every hour and binds the
  socket again at the same name if a cleaner of /tmp takes it, the folder's
  owner, mode and link checks made again; a folder another user made first is
  refused, never used.
- **The field mode** (from 2.1.3-beta.19). `aicc-helper field` reads one
  string of at most 1 KiB, with no control character, from one JSON file of at
  most 5 MiB that the app's provider package names by a path under `$HOME` (no
  `.` or `..` part); it follows a link as the CLI does, then reads only a
  regular file of the user's own, opened without waiting and checked again
  once open; it writes nothing and runs nothing. What it prints is data the
  app checks again before showing it. The app reads one host field at each
  helper tab start, named by the provider package; the value is display text
  only, bounded to one line of 1 KiB with no control character, and shown only
  after the account label's display gate. From helper 0.5.0 two more names are
  on its list: `signIn.method`, which answers only `apiKey` or `account` for
  Codex's `auth.json` and gives back nothing of a key or a token, and
  `usageLimits`, the object of the limits read below.
- **The limits read** (helper 0.5.0, 2.1.3-beta.42, capability `limits`). The
  app sends the path under the home folder that its provider package names, and
  the holder answers one closed object made from that `.claude.json`: the
  limits the CLI last read, their time and account id, and the folder's
  account id and address. The walk is the field mode's (at most 5 MiB, a
  regular file of the user's own, checked again once open), and a link that
  leads out of the home folder gives nothing. Bounds: 16 limits, every text at
  most 128 bytes with no control character, percentages from 0 to 100, the
  report at most 8 KiB; anything of another shape gives no copy at all. Nothing
  else of the file leaves, and nothing is written or run. A hostile machine
  can send figures of another account: the app draws and files a copy only
  when the copy's account id is the folder's and the folder's address is the
  tab's account, never moves the tab's account by it, and checks every field
  again (`src/shared/helper-limits.ts`).
- **The limits reading** (helper 0.6.0, 2.1.3-beta.43, capability `reading`).
  A second program run under the machine's sign-in, beside the session, so the
  saved copy stays young. The only line it can run is the one the app declared
  at the launch (`term.launch` `reading`), built by the provider package from
  the session's own program and sign-in folder with fixed arguments that turn
  off every setting source, MCP server and tool and keep no conversation.
  `reading.run` carries no argument, so no message can name what is run, and
  nothing is run that a launch could not already run. Its input and output are
  the null device: no byte of it reaches the app, a log or a file through the
  holder. It is ended after 60 seconds, with the session and with the holder,
  with what it started. For a tab with a post-connect command the line is built
  as for a tab without one, so the command never runs again and neither it nor
  its variables are in the line or its environment. The machine's own
  program does the asking; the app never sees its sign-in. A hostile machine
  can send any `reading.done`: it decides nothing but that the copy is read
  again, and the copy is checked as above. One run at a time for a machine and
  sign-in folder, none in a session's first 30 seconds and none while it says
  it is signed out. One run at a time is the rule of one app and of one holder,
  not of the machine.
- **The Codex session file** (from 2.1.3-beta.25; from helper 0.5.0 on
  Windows too, and every 15 seconds of a turn and once after it). The holder
  reads the one session file a hook event named, under the Codex home folder, with no link below
  `sessions`, and posts numbers and labels only; a file the event names
  outside that folder is never read.
- **Remote kept sessions** (from 2.1.3-beta.19, section 1.2). Three doors for
  the app's window only (`machines:remote:sessions`; `endSession` with a device
  id and an `rm` plus 30 hex helper session id; `endTab` with an app session id
  and an optional device id), each input pattern-checked before any exec. The
  renderer's session mark (`remoteVia`) lets it skip the two checks made for a
  new session only (logind, and its config under tmux), because its session is
  held already (remote-helper/route.ts); every other check of the route still
  applies to it. (The mark's other use, keeping a tab off the usual SSH path,
  ended with that path in 2.1.3-beta.40.)
  The start-up list removes no session folder and no helper copy (from
  2.1.3-beta.25; until then it deleted private session
  folders whose holder had no record, on a connection the user did not start
  for a clean-up). The helper's list mode it runs still drops the store's
  records of holders that have ended, with their socket files, and the
  store's old temporary files: the helper's own run state. A start uses a holder record only of the kind it
  asked for, and attaches only to a launched until-ended holder. The Check's
  sweep (from 2.1.3-beta.24) deletes only
  `~/.aicc/<did>/helper/<name>` folders, and only when `helper/` itself is a
  private real folder of the user's (as the install requires); each one's name
  must pass the helper folder pattern (`grep -E -x`, the twin of
  HELPER_FOLDER_RE), and it must be a real folder holding only its
  `aicc-helper`, never this build's, a staging folder or a link. It goes only
  when no session whose holder has a record names it in that session's own
  folder (`grep -r -F` for `/helper/<name>/`; any answer but "not there",
  a missing or unreadable session folder included, keeps it). A store that
  does not read, a record being written or a record of another name keeps
  them all. Every delete path is built in the script from the device folder
  and that checked name, quoted and `${A:?}`/`${V:?}` guarded. The app reads
  the script's `helpers-removed` and `helpers-kept` words strictly (a name must
  pass HELPER_FOLDER_RE, a size must be plain digits, a last line cut short is
  not read), shows the user only a count and a total size, logs the names, and
  uses nothing read on the machine again. The same sweep then deletes only
  `~/.aicc/<did>/sessions/<sid>` folders (from 2.1.3-beta.25,
  each named): only when `sessions/` and the folder are
  private real folders of the user's (`pv`, so not a link), its name is a
  session id's (SID_RE's shape, checked in the script with its characters
  written out, so a host's locale cannot widen it), and the store holds no
  record for it. Its size is read first from the files' metadata (`find -type
  f`, no link followed, then `ls -lnq`; no file's bytes are read), and the
  delete path is built from the device folder and that checked name,
  `${A:?}`/`${X:?}` guarded. At most 1024 go at one Check
  (SWEEP_SESSIONS_MAX), the most the app names from one answer. The app reads
  the `sessions-removed` and `sessions-kept` words strictly (SID_RE, plain
  digits, no cut last line), shows the user a count and a total size, and logs
  the names; an answer cut short before a kind's removed line is logged as
  such, with any folder it removed not named. A hostile host can make the
  sweep keep a folder (a record in the store) or report one it did not
  remove, but cannot steer a delete outside `sessions/`.
- **Shared homes.** Each device id has its own marked folder, so clean-up and
  removal never cross devices or installs; other folders are only listed (3.9).
- **Containers.** The facts come from the host's fixed script running the
  engine's inspect (protocol 14), never from the container, whose own report
  can only add "shared". A target is **shared** if it has: a bind whose source
  is under or equal to the host home, the runtime folder or `~/.aicc`, an
  ancestor of the home or runtime folder, an engine socket (any Unix socket, or
  anything under `/run` or `/var/run`), or `/proc`, `/sys` or `/dev` or below
  one; a host PID, IPC, user, network, UTS or cgroup namespace; `Privileged`; a
  non-empty `CapAdd` or `CapDrop`; a `SecurityOpt` other than the engine
  default; or a non-empty `Devices`. Sources are compared by real path and by
  device and inode, against `$HOME` and each of its ancestors. Facts are read
  again at every placement and user-started launch, and every exec names the
  inspected container id. A changed mount list or id, a missing field, a failed
  parse or a detection that has not answered counts as shared; a user confirm
  clears only a change, never a list match. On shared, the consent screen says
  so and no saved sudo password is released automatically (3.7).
- **Containers, as built in 2.1.3-beta.39 (CON39 PR 2).** A tab in a container
  runs through a helper placed in that container, a less trusted zone than its
  machine under the same user name. What is built: the container's id comes
  from the machine's fixed script and every exec names it (protocol 14), never
  a name, an image or text of the config; the helper's folder is the
  container user's own (0700, files 0600) under a device id derived for the
  container; the saved sudo password reaches only the machine's sudo, as the
  first line of an exec's input that the machine's own shell reads before
  anything runs (host-scripts.ts SUDO_STDIN_HEAD: `IFS= read -r`, then an
  auth-only `sudo -S -v`, then the exec under `sudo -n` of the same shell, the
  container reading only the stream after that line), and appears in no
  launch, log or saved record (for the tab's life the app holds it in
  memory on that tab's derived record, never saved, serialised or sent over
  IPC); the engine's way in is chosen by the container being found under it
  (a podman store of the user's is never read for an entry that says sudo);
  no sudo answer is made for a container tab; and the folder, with a
  session's files in it, is removed when the last tab in the container ends,
  or at the next start, Check or Remove if it could not be then. What is NOT
  built, and is owed to the pre-stable round: the shared-mount inspection
  above and the container's own consent. A container whose mounts share the
  user's home is therefore not told apart in this build.
- **Containers from a Windows machine and a Mac (CON39 PR 4).** A container on
  a Windows machine adds two commands the app builds, both from checked values
  only: the machine-side facts script, which is on the closed script list (in
  the Windows table), and a fixed exec wrapper around the closed list's
  scripts (a fixed spec of its own beside the list). The wrapper starts the engine with
  the container's id (64 hex, read by the facts script at that start), the fixed
  frame, and the sh script's values; the sh script's text, which is one of the
  fixed scripts and the only thing the container's shell runs, is the first
  line of the exec's input, and what follows it is data to that script. No
  sudo exists there, so the saved sudo password is not used, not sent and not
  passed on (it still arrives with the start's options and is held for the tab
  by its caller; this path puts it in no command, no input and no log), and
  `container.sudoLine` is never made. The engine is found by its own two names
  in absolute drive folders of the account's `Path` and Docker Desktop's own
  folder, never the current folder, so a program of that name in a folder the
  attacker controls but the account does not have on its `Path` is not run;
  one on the account's own `Path` is the engine, as it is for the account's
  own shell. On a Mac, the fixed folder list put after the machine's `PATH`
  (by the facts script only where `uname -s` says Darwin, and by the exec as a
  single-quoted `/bin/sh` head, `ENGINE_PATH_HEAD`, on a Mac alone) is a lookup only: a program of the engine's
  name in a folder the account can write is run as the account would run it by
  hand, no wider than the account's own `PATH`, and a folder earlier on the
  machine's own `PATH` still wins. The same folder list also feeds sudo's own
  lookup of the engine, on a machine whose sudo keeps the caller's PATH (macOS's
  default sudoers sets no `secure_path`): where the machine's own `PATH` holds
  no engine, a program named like it in `/opt/homebrew/bin` (often owned by
  another admin account), `/opt/podman/bin` or `~/.docker/bin` would run as root
  under an entry that says sudo. Owed to the pre-stable round: resolve the
  engine to an absolute path before a sudo call and refuse one that root does
  not own. A Windows container (Docker Desktop in Windows mode) is refused,
  never joined.
- **A container config's own command (lane CPC39).** A config's own After
  connecting, run command beside its container runs on the machine, as the
  machine's login shell runs a command, in a one-shot session of its own, and
  the tab enters the container only when that session ends with exit status 0.
  What is built: the command's text reaches the machine only in the step's
  launch environment (AICC_POST_CONNECT) or, for a Windows cmd.exe command
  that holds a percent sign, in the session's own folder (emptied once it
  ran), and a fixed wrapper evaluates it; it is on no process's command line;
  the step holds no sudo token, no askpass and no sudo variable, so the saved
  sudo password, which the engine's exec reads as the first line of its input,
  never reaches the command (a test reads the step's launch for every sudo
  name); the step is a new per-tab holder of kind away, anchored only where
  logind ends a login's processes (the clean-up setting on), and only on a
  machine whose helper file is this build's; an exit status gates the
  container, and a missing exit status, a lost link and Ctrl-C all fail closed
  (a step that was closed starts no container either), so a container is never
  entered because a command's end could not be read; and the `container`
  script prints one more fixed fact, `mac`, from its own `uname -s` test: a
  number chosen from two fixed words, never text of a config. What is NOT
  built: the step's own exports do not reach the engine, and a command that
  sudo asks about asks in the terminal, as on any machine tab.
- **Machines sharing a home.** Each spec names its machine identity (machine
  id, host name, node id) and boot (protocol 1). The app never ends or removes
  a session on another or an unknown machine; the removal script refuses while
  one exists, naming the host to use, with the exits in protocol 13. Clones
  identical in all three parts are not told apart. An `unmanaged` folder, or an
  `orphaned` one (holder gone, CLI not shown stopped), is kept, never resumed
  over, until a new boot or a confirmed `end` makes it `stale` (protocol 7).

### 3.5 Conductor tools reached from the host

- The caller is the host, not only the CLI: any process that can reach the
  session socket, the user's other processes on that device included (the
  accepted boundary), can call the session's tools under its allow-list.
- **As built in 2.1.3-beta.18 (section 3.2):** a tab through the session
  helper on another machine reaches the Conductor's tools through its holder
  (the relay, `mcp` frames). It is served as the tab's session with no
  credential, and it gets the tool set an SSH tab has today. The remote
  allow-list above lands with the security round before any default.
- **As built in 2.1.3-beta.38 (ADR-046, the remote cutover): the list, and a
  name gate.** Every remote tab now goes through the session helper (no
  switch; in beta.38 a NOT-YET shape still took the usual SSH path, and from
  2.1.3-beta.39, PR 5, the list is empty: no tab takes it), so this list is no
  longer behind a default. `src/main/remote-helper/remote-tools.ts` has one
  row for each tool the Conductor's server registers, with the two review
  tools' rows beside their registrations (`codex-review-mcp-tool.ts`
  `REVIEW_REMOTE_TOOLS`), joined as `REMOTE_TOOL_LIST`. Each row names the
  tool, its class (the table below: local, browser, canvas, review), whether
  a session on another machine is served it today, and its argument rule in
  words. 32 rows, 31 served; `app_state` is not (only the Ask Conductor
  session on this computer is offered it). The server's one tool wrapper
  (`createServer`) reads, once per connection, whether its session is remote:
  anything but a session main knows runs on this computer, by the paste
  module's `sessionWhere` (a tab through the helper on another machine, a tab
  on the usual SSH path, a session not known, or none). For a remote session
  a tool with no row, or a row not served, is not registered: it is neither
  listed nor run, and the log says why. Every tool a remote tab had before is
  served, so nothing it had is taken away. Tested both ways
  (`tests/unit/main/remote-tool-list.test.ts`: every registered tool has a
  row and every row a registration; an unlisted tool is refused to a remote
  session and not to a local one).
- **Still owed, not claimed by that build:** the per-tool argument rules as
  checks (today they are words on each row), and a gate by the classes of
  the table below (today the gate is by name, serving what a remote tab
  already had); the browser's
  filtering proxy and the remote session's own browser context (below); the
  canvas's egress-confined policy (below); and the adversarial pass a new
  row needs. Each is for the security round before stable.
- **As built in 2.1.3-beta.40 (ADR-059, the old path deleted): what left the
  surface.** The old SSH path's code is gone, so a remote tab reaches the
  Conductor's server by one route only, the helper's `mcp` forward (the
  side channel above). Four things that path put on a host or in the app are
  gone with it: the reverse port forward and the per-session key file the
  host's hook read (`ccc-attn-<session>.key`), the shell shim and the
  attention hook the app wrote into the host's Claude folder, the edits it
  made to the host's user settings and `~/.claude.json`, and the
  `fetch_host_screenshot` tool, which served a picture from this computer's
  screenshots folder to the session that asked, a remote session included (its
  switch, `hostTransfer`, is read by nothing; a saved value stays in the file). The status line and the attention signal
  come from the helper, bounded as protocol section 11 says. The app types
  no tmux command, sudo answer or setup line into a host's terminal any more.
  Nothing was added to the surface: no IPC channel, no tool, no argument.
- **Default deny, from R2.** The Conductor server marks every SSH session
  remote, and a remote session gets only the tools on the remote allow-list,
  one list on every route (before R8 and on the side channel). The list is a
  fixture file naming each tool, its class and its argument rule; a registered
  tool not in it is neither listed nor run. Per-session switches apply on top.
  A new tool joins only with a fixture row, argument rules and an adversarial
  pass. From R8 the session comes from the side channel alone; a message that
  names one is refused. No tool returns local-machine or local-network data
  unless the list allows it. Version 1 classes:

| Class of tool | For a remote session |
| --- | --- |
| Reading the app's screenshot or other local folders; script evaluation in a browser; local accounts, other sessions, local files or settings | not allowed (remote images arrive by `file.put` on the session's own connection, protocol section 15, ADR-032; the R2 and R7 uploads were not built) |
| Opening, reading or driving a page (every navigate or open tool, the in-app browser's included) | from R8 only, in that session's own browser context, through the filtering proxy below. After URL normalisation the scheme is `http` or `https` only; any other (`file`, `chrome`, `view-source`, `data`, `javascript`, `blob`, `filesystem`, `about` other than `about:blank`) is refused before the browser sees it, and page-initiated navigations to them are refused in the remote context |
| Showing on the canvas; its review notes | inline content only: no local path, no local URL, no local render root; served only under the egress-confined design policy (connections only to the app, WebRTC blocked, DNS prefetch off, resource hints stripped, including ones a script adds); review notes on that session's own canvas only |
| `codex_review` from a Claude Code helper tab whose machine record names Codex (from 2.1.3-beta.21) | runs on the host, never on this computer: one exec of the helper's one-shot run mode (protocol section 4) in the tab's working folder there, on that machine's own Codex sign-in. The change it reviews is read on the host by a fixed script and passes through main as capped data, never written to disk here and never opened as a path; no local path reaches it. The model and the effort pass ADR-031's allow-lists, against the host's own Codex list, before any exec; a working folder that is the host home or above is refused, as locally. On a machine whose architecture this build has not proven (probes PV1 and PV2, `helper/probes/README.md` "Results": Linux x86-64 from 2.1.3-beta.21, arm64 not yet), it is refused with the reason before anything is read or run there, and nothing runs on this computer instead. It joins with a fixture row and argument rules, as any new tool |

- **The browser.** All of a remote session's browser traffic goes through an
  app-run filtering proxy that resolves each name itself, connects to the
  address it checked (so rebinding cannot swap it) and refuses by that
  address. It never chains to a system or PAC proxy, and loopback is not
  bypassed. Non-proxied WebRTC UDP and QUIC are off; each redirect is a new
  request through the proxy. Denied: `0.0.0.0/8` and `::`; loopback; private
  and unique-local; link-local; `100.64.0.0/10`; IPv4-mapped and NAT64 forms;
  multicast and broadcast; benchmark `198.18.0.0/15`; reserved `240.0.0.0/4`;
  the app machine's own addresses; names ending in `.local`; and a per-device
  deny list of names and ranges the user edits. **Its limit:** it cannot tell
  an internal service on a public or VPN-routed address, or a name the user's
  corporate or split DNS resolves; the consent text says so.
- **Context.** Each remote session gets an isolated, throwaway, empty browser
  context, shared with no local session or signed-in partition, or the call is
  refused. Downloads, file choosers, permissions and other windows are refused.
- **Tests.** R2: every registered tool is in the fixture or refused, and a
  remote tools list holds only the fixture's tools; a canvas render naming a
  local path registers no render root. R8: a remote canvas render registers no
  render root and takes its identity from the side channel; a script-added
  resource hint makes no connection; and each of these is refused: a call naming
  another session; `file:`, `view-source:file:`, `chrome://version`,
  `data:text/html`, `javascript:`, `blob:` and a page-initiated `file:`
  navigation; a name resolving to loopback; rebinding; `0.0.0.0`; `100.x`; a
  redirect chain; a system proxy; WebRTC; a download; a deny-listed name.

### 3.6 Uploaded files

- The app picks the name; the file cannot follow or replace a link; caps, hash
  check and partial-file removal apply (protocol 8, section 15's `file.put`).
  From 2.1.3-beta.21 (ADR-032) the reply carries the hash only and nothing is
  pasted: no host path is typed into any terminal, and the CLI reads the
  picture through the stand-in (3.3). `paste/` goes with the session and the
  device; the Feature Guide tells the user it is removed when the session
  ends (`src/shared/app-knowledge.ts`).

### 3.7 sudo answers

- sudo asks through `SUDO_ASKPASS`, the session's `askpass` wrapper (outside
  every mount source, protocol 14), which asks the app over the side channel.
  The app accepts `sudo.ask` only while a container launch it started for that
  session waits, for that target, one at a time; otherwise `denied`. The helper
  also checks, best effort, that the asker descends from the sudo it started.
- **A saved sudo password** is released without a click only on a launch the
  user started (opening the session, or Retry), once for that action, counted
  when sent; never on an automatic reconnect, a second question in the same
  launch, or a shared target (3.4). Each release shows a notice naming device
  and target. A host compromised at the user's level can collect it then, as
  it could a typed sudo password; these rules stop it choosing the moment.
- The answer travels once, in one `sudo.answer`, into a zeroising secret type
  with no display form; the frame buffer is wiped, it goes only to the askpass
  pipe, and `serve` and `askpass` run with core dumps off. Neither side logs
  it; a test searches core, log and spool for a canary secret. Working without
  a terminal is pending probe P5.

### 3.8 The local ssh command, passwords and host keys

- Every ssh the app starts carries the fixed options and the minimal
  environment, checked with `ssh -G` (protocol 2); a CI canary proves no app
  variable, config `SetEnv` or askpass variable reaches the host. A user's
  `ProxyCommand` gets only the device's extra variables, none secret-named.
- Saved passwords go only through askpass, under its release rules (protocol
  3), kept only in a real secret store (pending probe P2 on Windows);
  keyboard-interactive prompts and all other host text go to the user, never
  during an automatic reconnect.
- The MAC-checked device record is the only store of a host-key pin; each ssh
  gets a per-connection known-hosts file written from it and deleted after, so
  a planted line is never trusted. The first connection asks the user and
  releases nothing; jump hops are pinned too; a changed key stops the device,
  an authentication failure its automatic reconnects.

### 3.9 Consent, removal and clean-up

- R2 and R3 place no helper. R2 writes only the marker under `~/.aicc/<did>/`
  (its image upload was not built; from 2.1.3-beta.21 a picture arrives by
  `file.put` into `sessions/<sid>/paste/`, protocol section 15); outside
  `~/.aicc`, R3's setup writes only the files it
  records in the device record, backing up any it replaces (protocol 13).
- The helper is placed only after the user agrees (ADR decision 2) on a screen
  that also names the folder-trust edit in plain words. Consent is per target;
  the record keeps a hash of the agreed list, and a change asks again.
- **Clean-up.** The app itself acts only on `stale` sessions (protocol 7): it
  offers remote resume, then removes the folder only if its own record holds
  it. A live session it has no record of appears in the device report and ends
  only on a user action; an `orphaned` one is offered "reattach or end". A
  detached session ends at its maximum lifetime (7 days by default, per
  device). From R4 the Devices page lists the `~/.aicc` folders of other
  installs read-only, with by-hand removal steps; the app never writes to or
  deletes one, even on a confirm (protocol 1, 13).
- **Remove device** (from R4; R3 and R6 ship with the consent screen's by-hand
  removal steps) ends the sessions the user chose, restores each named edit
  (at the floor it shows the edit to undo), puts back R3's backups and removes
  R3's files, runs the removal script (protocol 13), checks its folder is gone,
  and removes copies in running containers, the device record with its pins
  and the device's saved secrets, any copy under an older key included. An
  unreachable host is marked removed, with the command to clean it by hand.
- **The update flow's machines page** (2.1.3-beta.38, the upgrade migration,
  as built). Consent is asked in a second place: once per computer, straight
  after the notes, a page offers every machine an old SSH config reaches. Its
  rows reach no machine. A row's Install is a press, never a prompt: it runs
  the Add panel's own PREPARE for one of that machine's configs, then shows
  the Add panel's consent (its words and details unchanged), and only that
  consent's Install runs the Add panel's own ADD; the other system's answer
  asks again. Install all asks each consent in turn, never two at once, and
  never adds on one answer. No password is typed on the page: a saved one
  signs in through the askpass as for Add, and a key's passphrase is asked
  in the sign-in dialog, which opens over the onboarding pages.
  The page's two channels (`upgrade:move:plan`, `upgrade:move:answer`) answer
  the app window only, their request schema-checked; they add no machine of
  their own. Its mark (`upgrade-move.json`, beside the machines file) holds
  the version, the time, whether it asked and the targets by `user@host:port`;
  no password, key or command. Nothing an older build saved is rewritten,
  but for End: a session it ended leaves the saved registry of left-running
  sessions (the renderer saves session-state.json again without that entry),
  as the Machines page's End does.
- **End on that page** ends a session an older build left under tmux without
  the old session code: on the user's press, for an entry whose saved
  destination still matches its config, it runs over the app's own ssh the
  clean-up the old code ran (the tmux session by its sanitised id, its
  files; in a container `sudo -n` only). It signs in as Add does: the press
  is the user's own (a key's passphrase is asked in the sign-in dialog), and
  a config that keeps a password signs in with it through the askpass, read
  from the credential store at the ssh, never typed or on a command line.
  It reads no sudo password: where sudo would ask, the page shows the
  command to run on the machine.

### 3.10 Supply chain of the Rust build

- Pinned toolchain, committed `Cargo.lock`, `--locked`, vendored sources built
  `--offline`, the crates.io registry only (no git or path dependencies); CI
  actions pinned by commit, images by digest. `cargo-deny` allow-lists crates,
  build scripts and procedural macros and limits features on socket-capable
  crates; `cargo-audit` runs in CI. Budget: under 25 crates, no async runtime,
  no TLS or HTTP crate; a new crate is its own ADR-009 item.
- **The holder's screen (from 2.1.3-beta.12): six more packages, 18 of the
  24.** `vt100` 0.18.1 (MIT, 5,111 lines of Rust in `src/`), the terminal
  parser and screen, and what it brings: `vte` 0.15.0 (Apache-2.0 or MIT,
  4,144), the escape sequence state machine; `unicode-width` 0.2.3 (MIT or
  Apache-2.0, 23,234, nearly all of it width tables); `itoa` 1.0.19 (MIT or
  Apache-2.0, 494); `arrayvec` 0.7.8 (MIT or Apache-2.0, 2,413); and
  `memchr` 2.8.3 (Unlicense or MIT, 15,824). Each is pinned exactly in
  `Cargo.lock` with its crates.io checksum. None has a build script or a
  procedural macro, none opens a file, a socket or a process, and none
  depends on anything outside the six. `vt100` is built without its default
  `std` feature, which only adds a `std::io::Write` for the parser and turns
  on `vte`'s own `std`: without it `vte` keeps an OSC string in a fixed
  1 KiB buffer instead of a vector that grows with the string. Read for
  2.1.3-beta.12 (plan section A3): all of `vt100`'s parser, screen, grid,
  row, cell and callback code and the escape sequences it acts on; `vte`'s
  state machine (where a sequence begins and ends, its parameter limits and
  saturating values, the string states and their buffers, the UTF-8 decoding
  across chunks); and, of the other four, the code those two call:
  `memchr::memchr` and its runtime CPU dispatch, `ArrayVec`'s push,
  capacity check and clear, `itoa::Buffer` (used only for vt100's formatted
  output, which the helper does not call), and `unicode-width`'s character
  lookup. `unsafe` is in `memchr` (vector search), `arrayvec`, `itoa` and
  `vte` (UTF-8 it has already checked, read without a second check, and the
  slices of an OSC string handed to the parser); `vt100` has none. The ADR-009 pass owed before stable reviews the six as a source
  diff, as every `Cargo.lock` change is.
- **Build and signing are apart.** The build job holds no secrets and has no
  network. A separate signing job takes only the finished artifact, checks it
  against the reproducible-build comparison and signs, so no build script or
  procedural macro runs where signing material is.
  Not yet in 2.1.3-beta.6: the helper for This computer is built by
  `cargo build --release --locked` inside each release packaging job, before
  that job's signing steps, so electron-builder signs it with the app. That job
  already runs the app's npm install and build, so the helper's pinned crates
  add to code that runs there rather than open a new place. The separate build
  and signing jobs, vendored `--offline` sources and the reproducible-build
  comparison come with the remote helper.
- **The control against a hostile dependency is source review.** Every
  `Cargo.lock` change is reviewed as a source diff by someone other than its
  author, who records an audit per crate version in the repository's audit
  file (`cargo-vet` style); any `Cargo.lock` or `deny.toml` change is an
  ADR-009 trigger. A name allow-list cannot stop a bad new version of an
  allowed crate, and run-time checks cannot stop code that runs before them.
- **No TCP or UDP sockets: defence in depth against a helper that opens a
  socket itself.** Linux: a seccomp filter (no-new-privileges, audit
  architecture checked) allows `socket` and `socketpair` only for Unix-domain
  sockets and denies the three `io_uring` calls, `socketcall` where it exists,
  and `ptrace`. Children inherit it for good, so every process not on the path
  that starts the CLI installs it first in `main` (`serve`, `attach`, `emit`,
  `mcp`, `askpass`, the one-shot commands); on that path the spawner installs
  none and reads one byte, and the holder installs it right after starting the
  CLI, before reading any socket (protocol 5). An R9 test asserts the CLI child
  can open an internet socket and run sudo while `serve` cannot. The filter
  does not stop code in `serve` that makes the unfiltered spawner start a
  holder, which runs its spec's `argv` before its own filter; source review is
  the control there. macOS: no run-time enforcement in version 1. Every OS: a
  source lint (no `std::net`, raw sockets or name lookups outside one
  local-socket module), a symbol check and a CI system-call trace of every
  role; two canaries (a plain internet socket, and a raw-syscall one from a
  pre-`main` initialiser, also through io_uring) must turn them red on every
  run. Programs the helper starts are not covered. The `bridge` mode
  (2.1.3-beta.17) opens no network socket: it connects to the holder's local
  Unix socket with the same checks as any client and copies bytes between it
  and its own standard input and output.
- **One file may use the network (from helper 0.6.0, ADR-061).** The source
  lint (the Helper job's "No networking in the helper source" step) fails for
  any file that names the standard library's networking, or Windows' own
  (`WinSock`), but `helper/src/hook_http.rs` and its test, and fails when that
  file names an address other than 127.0.0.1, looks a name up, makes a
  connection, sends datagrams, binds anything but 127.0.0.1 on a port the
  system picks or takes more of `WinSock` than the wait for a connection's
  bytes. It is a lint of the source text, not an enforcement at run time.
- Reproducible builds: Linux built twice and compared; macOS compared before
  signing, with the post-signing hash in the manifest. Decoders are fuzzed on
  both sides. Rust gets a separate reviewer with a Rust brief.

### 3.11 Logging and recordings

- The helper log sits in the session folder, owner-only, capped at 1 MiB and
  removed with the session. Neither side logs secrets, file bytes, MCP or
  statusline payloads; logs carry types, sizes, ids and reason codes, at most
  100 deduplicated lines a minute per connection.
- **Recordings (R5.1)** keep an allow-list of fields per message type; secrets,
  raw frames, MCP bodies and payload strings become typed placeholders, and an
  unknown type stops the recorder. They are written outside the repository and
  viewed by a human before commit. Runs use a fake sudo and test accounts; CI
  scans fixtures for secrets and host values, with a planted-canary test.

### 3.12 Device records on the local machine

- Device records (target, pinned host keys, home, consent and install state,
  the probe report) live under the app's resources folder, trusted to the OS
  user and protected only against a lower-privilege process planting or
  editing them. Each carries a MAC under a purpose-bound subkey of a
  per-install secret, kept per OS user and machine in the OS secret store,
  never in the resources folder (which may be synced). With no real secret
  store, records live in an owner-only credential-style file in the per-user
  data folder and passwords are not saved. A record whose MAC fails is treated
  as absent until the user checks the device.
- A stored consent flag is never trusted alone: before placing or starting
  anything, the app confirms it covers the pinned key, helper hash and
  placement list in use, or asks again. No field the app treats as a local
  path ever holds a host-supplied path.

### 3.13 What a holder on this computer keeps open

- **A holder keeps none of the app's open handles (from 2.1.3-beta.7).** The
  app's starter (`hold --detach`) is given every handle the app lets a child
  inherit, and the holder outlives the app. On Windows the starter starts the
  holder with a handle list naming only the holder's standard error pipe,
  both when the holder leaves the starter's job and when the job keeps it. On
  macOS and Linux the holder closes every descriptor from 3 up before it
  serves: with `close_range` on Linux, else from `/proc/self/fd` or
  `/dev/fd`, else every number up to the higher of its descriptor limits, at
  most 1,048,576 (`helper/src/detach.rs`). Tested by
  `a_detached_holder_keeps_none_of_its_starters_handles`, the in-job start's
  own test, and a test of each way of closing.
- The holder also runs in the store folder, never the app's, so it keeps no
  folder of the app's open (protocol 15).
- **A plain terminal's end (capability `usual-end`, from 2.1.3-beta.44).** Its
  holder ends only what a terminal without the helper ends: a program with a
  window or a console of its own (Windows), or one kept from a hangup (macOS,
  Linux), runs on after the tab closes, after `exit` and after a quit, outside
  any holder and listed by nothing in the app. The holder then removes its
  record and its endpoint and exits. A Claude Code or Codex session keeps the
  whole-tree end. The ask is a field of the app's own launch, behind the
  capability, and the holder takes only `true`.
- **Hook events through a holder (capability `hooks`, from 2.1.3-beta.8).**
  Any process of the same user can post a hook event to a holder
  (`aicc-helper hook`, or a `hook.event` of its own on the endpoint). That is
  the same boundary as today, where any process of the same user can read a
  session's gateway token from its settings file and post to the hooks
  gateway. The holder only numbers an event and passes it on: it runs, opens
  and writes nothing for it, and keeps at most 256 events and 2 MiB while no
  connection takes them (with a launch's `conversation` word it also keeps the
  names of files its events give, and opens them only for a list or a read,
  3.14). The app treats every hook payload as untrusted text,
  and a transcript path from one passes `sanitiseTranscriptPath` before it is
  used, in the app-side change that sends hooks through the helper (ADR-030
  slice S12). The hook mode reads untrusted input on its standard input, keeps
  at most 4 MiB of it, and never exits other than 0; nothing it reads there
  is printed, so nothing it reads reaches the CLI's conversation through it.
  From 2.1.3-beta.31 (the session's inbox, capability `inbox`, ADR-033) it
  prints one thing: for the main agent's `Stop` or prompt only, the
  session's canvas decisions the holder offered it, which Claude Code adds to
  the conversation. That text comes only from lines the app put, and the
  holder takes a put only from the connection attached to the session's
  terminal that acked `inbox` beside `local`, which can type into the
  session anyway. Each line is at most 400 characters with no control
  character, and the hook mode builds the object with the helper's own JSON
  writer (`helper/src/hook.rs`, `helper/src/inbox.rs`). Owed to the
  adversarial round before stable (#320).
- **The tool events port (capability `hook-http`, from helper 0.6.0,
  ADR-061; protocol 15).** A holder on the app's own computer, started with
  `hold --hook-port`, opens one port on 127.0.0.1 when the app asks, before the
  launch, and the session's CLI posts its `PreToolUse` and `PostToolUse`
  events there. A holder on another machine is never started with the flag. From
  2.1.3-beta.43 the app asks for the port for a Claude Code session on its own
  computer. A loopback port, unlike the pipe or socket, can be reached by every
  account of the computer, so a request must show a token
  of 32 random bytes, checked from the head, before any of the event is looked
  at or waited for (bytes of it that came in the same read as the head of a
  refused request are thrown away), and compared in constant time. The port
  answers nothing but a status: no answer can allow,
  refuse or change a tool call, and the session's canvas decisions are never
  offered there. A request with an `Origin` header or another `Host` is
  refused, so a web page in a browser adds nothing. All of one request has 2 s,
  at most 32 connections and 8 MiB of bodies are held at once, and with no
  place free a connection that has not shown the token gives its place up
  first. The port stays bound as long as the holder runs, so that it is not let
  go while the CLI might still ask it.

  What is left, written down on purpose. Another account of the same computer
  can fill the port's places and so make a tool call wait: the app gives each
  of a tool call's two events 5 s, so about 10 s for a tool call if whoever
  holds the port never answers. By a flood heavy enough to fill the system's
  own queue of waiting connections it can also make a tool's event be lost; it
  reads nothing and adds nothing. On Windows that last rests on the system's
  documentation and not on a test here: the holder binds with no socket option,
  and the table for a second bind made by another user account, in "Using
  SO_REUSEADDR and SO_EXCLUSIVEADDRUSE"
  (<https://learn.microsoft.com/en-us/windows/win32/winsock/using-so-reuseaddr-and-so-exclusiveaddruse>),
  gives an error for the same address and port, with `SO_REUSEADDR` or
  without; not tried on a machine. Another program of the same user can read the
  file the app writes the address and token into for the CLI (the session's
  settings file, when the app asks for the port), and so the token: with it
  that program can add events of those two kinds to that one session's list,
  and nothing else. It could already post a hook event of any kind to the
  holder's endpoint (the item above). A program of the same user that asks for
  the port on the endpoint before the app does is given it and the app is
  refused; such a program can already launch and end the session. The holder
  writes neither the token nor the address in its record, its report, a log
  line or a file (`helper/tests/hook_http.rs` looks for the token and for
  127.0.0.1). Owed to the one adversarial pass over
  the release candidate (ADR-009).
- **Tool streams through a holder (capability `mcp`, from 2.1.3-beta.10).**
  The relay (`aicc-helper mcp`, protocol 15, "Tool streams") carries a
  session's tool calls between its CLI and the connection attached to the
  session's terminal. From 2.1.3-beta.11 the app names it to a held
  session's CLI, which starts it, behind a switch (the next item). What a relay may do: open one stream
  at a time, at most 8 in a session, and pass JSON-RPC messages on it to the
  attached connection that acked `mcp`, at most 1,048,320 bytes each, and get
  that connection's answers. What it may not: use the terminal (a launch,
  attach, resize, detach or end from a connection that opened a stream is
  refused and the connection closed; typed bytes from it are refused too),
  reach another session (a holder serves one session, and the app connection
  is that holder's own), or name another relay's stream (each side sees only
  its own number for a stream). The holder passes a message on and nothing
  more: it runs, opens and writes nothing for it. Any process of the same user
  can connect to the endpoint and open a stream, so it can reach whatever the
  app answers on one; that is the boundary there is today, where any process
  of the same user can read a session's settings or launch flags and reach the
  Conductor server. So the step that wires a session's tools to a relay keeps
  3.5's rule for a stream: the session a call acts for comes from the stream
  (the holder it came through) alone, never from a message, a message that
  names another session is refused, and the session's own allow-list and
  switches apply. The relay trusts a holder only once its hello carries the
  record's nonce and session, so a process that took the endpoint's name first
  is sent nothing. A connection that acked `mcp` may send frames of up to 16
  MiB, as any connection may before a launch: 16 connections at most. Two
  limits for that step to settle: a tool message to a relay is written from
  the attached connection's own thread, so a relay that does not read holds
  that connection's other messages for up to 5 s (the write's limit, after
  which the relay's connection is closed); and the app must send only JSON the
  holder reads (no escaped lone surrogate, at most 31 levels inside the
  message), or the frame is `bad-frame` and the app's connection is closed.
  Tested in `helper/tests/relay.rs`:
  `a_connection_that_opened_a_tool_stream_never_uses_the_terminal`,
  `a_relays_message_over_what_the_app_takes_is_too_large_and_its_stream_goes_on`,
  `a_session_has_at_most_its_bound_of_tool_streams_and_a_closed_one_makes_room`,
  `with_no_stream_to_have_the_relay_exits_1_at_once_and_prints_nothing` (an
  app connection that did not ack `mcp` is passed nothing) and
  `a_holder_from_before_tool_streams_is_sent_nothing`. An adversarial pass of
  it is owed to the security round before 2.1 stable.
- **A held session's Conductor tools through its holder (from 2.1.3-beta.11,
  on this computer for every held agent session from 2.1.3-beta.44).**
  A held Claude Code session's per-session MCP config file, and the launch of
  a held session whose CLI names its tool servers in its launch flags, name a
  program to start as the session's `conductor` tool server: the helper copy,
  by its path, with `mcp --store <folder> --session <sid>`, in place of the
  loopback address and credential. Those two paths go only into that session's
  own file, written owner-only by the writer that wrote the credential it
  replaces, or into its own launch, and never into a log line. The app serves
  a stream only for a session it switched, under the tab's id (the holder it
  came through, as above), so the tool set is the one that session's record
  gives. A session that cannot be switched keeps the loopback route, with one
  log line saying why, and the loopback server and its credential stay for it,
  for SSH sessions, for sessions that are not held, and for the status line. A
  launch through cmd.exe takes the relay only when cmd.exe's quoting rule
  carries its arguments unchanged; the rule is not widened, so a path with a
  space (the installed app's folder) keeps such a launch on the loopback
  route. An adversarial pass is owed to the same security round: the path
  written into the file, an argument that changes what that CLI starts, a
  session switched while its holder is another session's, and a fall-back that
  leaves a session with no tools and no word.
- **Kept tool streams (capability `away`, from 2.1.3-beta.12).** A stream
  whose relay acked `away` is kept while no connection takes tool streams
  (protocol 15, "Kept streams"), so a relay now outlives the app connection
  it was with. What a kept stream holds open: the relay's connection to the
  holder (one of its 16) and one of the session's 8 tool streams, until a
  connection that takes tool streams attaches, the relay or its CLI goes, the
  program exits (each kept stream then ends within a quarter of a second), or
  the session ends. It does not hold the session open: the away clock runs as
  it does without one, a holder that ends tells no one, and the relay reads
  the end of its connection and exits 1. What the relay holds meanwhile: at
  most 32 calls and 4 MiB of them, each for 30 s, and the ids of at most 64
  calls with the app and 64 it answered in the app's place; a call past the
  bounds gets the fixed answer at once, and a CLI that does not read what it
  is sent is cut off at 64 MiB, as before. Of each message the relay reads
  only whether it is a call and that call's `id` and `method`, and of each
  answer only its `id` (and of a cancel, the call it names): it
  never reads or changes a call's arguments or a result, and the only
  message it writes in the app's place is the fixed answer, with the id of
  the call it answers. It never sends a call a second time: one the app had
  when it went is answered at once and dropped, and an answer the app sends
  to it all the same is dropped. Held calls go, once the app is back, only to
  the connection the holder gives the stream to, the next attach that takes
  tool streams, which is the same session's (a holder serves one session).
  A message the holder read before the stream left an app is refused
  (`not-connected`), never passed to a later one; the relay has answered its
  call. A relay that did not ack `away`, and a relay of a holder that does
  not offer it, are as before. Tested in `helper/tests/relay.rs`:
  `when_the_app_lets_go_a_relay_that_acked_away_keeps_its_stream_for_the_next_attach`,
  `a_call_made_while_the_app_is_away_waits_for_it_and_one_the_app_had_is_answered_at_once`,
  `a_call_still_held_when_its_time_is_up_gets_the_fixed_answer_and_is_dropped`,
  `at_most_32_calls_and_4_mib_wait_and_a_cancel_drops_a_held_call`,
  `an_open_while_nothing_takes_tool_streams_is_kept_counts_toward_the_bound_and_ends_with_the_program`,
  `a_kept_stream_ends_with_its_session_when_the_away_clock_runs_out` and
  `a_relay_acks_away_only_when_its_holder_offers_it`, and the bounds by the
  unit tests in `helper/src/relay.rs`. An adversarial pass of it is owed to
  the security round before 2.1 stable: a CLI that makes
  the relay hold without bound, an answer made for another call's id, a held
  call that reaches a connection that should not get it, and a relay kept
  alive after its session.
- **The holder's screen and its two reads (capability `screen`, from
  2.1.3-beta.12; from 2.1.3-beta.13 a plain terminal's connections ack it,
  and a take-over asks `screen.read` once, for the holder's size, from
  2.1.3-beta.43 on another machine too (two numbers, each held to 1 to
  1000); from 2.1.3-beta.14 a held Codex session's connections ack it and `title`, and
  its composer rule reads it to decide when main types into Codex).** The
  holder parses its
  session's output into a screen (`helper/src/screen.rs`, the `vt100` crate,
  3.10) on the thread that carries that output, after the ring and the
  attached connection have the bytes. Output is untrusted, so the parse is
  bounded: a CSI parameter above 9999 is cut to 9999 before the parser (a
  repeat then writes at most 9999 cells, and every other sequence's work is
  bounded by the screen's size, at most 1000 by 1000 cells); an OSC string is
  kept to 1 KiB and other strings not at all; a screen holds at most its
  cells, 200 lines of scrollback, an alternate screen and, from
  2.1.3-beta.14, the last title of at most 1024 characters (measured in the
  Helper job: 1.04 MiB at 120 by 40 with all of them full, 67.21 MiB at 1000
  by 1000, the largest size a launch may ask for). A panic in the parser is
  caught, the screen is then not kept, and the output goes on. What a read
  may return: the
  screen's size, the cursor, its rows and its last 200 lines as text (so
  anything the session printed, which the app's own terminal already holds
  for the same session), its modes as fixed words and yes or no values,
  never bytes the app passes on, and (from 2.1.3-beta.14, only to a
  connection that acked `title` beside `screen`) the window title the
  output last set, with no control character in it (from 2.1.3-beta.15 the
  first C1 control ends its string at U+009C and drops it at any other, as
  xterm.js does; the others are dropped), at most 1024 characters
  and never more than the first 1 KiB of its OSC string. A read reaches only its own holder's screen
  (a holder serves one session), may be made by any connection of the same
  user that acked `screen` (the endpoint's boundary, above), never by a
  relay, changes no offset, attach or size, and is one message of at most
  1 MiB. Tested in `helper/tests/screen.rs` and the unit tests of
  `src/screen.rs`, `src/holder.rs` and `src/serve.rs`. An adversarial pass of
  it is owed to the security round before 2.1 stable:
  output made to stall or crash the parser, memory growth past the bound, a
  read that reaches another session's screen, a read used to change state,
  reads made back to back to hold the screen's lock against the output
  thread, and an answer that reads ready while Codex shows a prompt.
- **A program the helper starts for the app keeps none of the app's handles
  (from 2.1.3-beta.8, Windows).** `aicc-helper start` (protocol 15, "Starting
  a program") starts the program the app names, by the drive-absolute path it
  is given, with inheritance off and no standard handles, so nothing the app had
  open reaches it; the helper itself exits at once. The mode gives the app no
  new power: the app can already start any program it names, and this only
  starts one holding fewer handles. It never searches PATH, and it refuses a
  batch file and a name Windows would open as another, so the file it starts
  is the file named. It prints the program's pid and creation time, and the
  app ends the program only while that pid still has that creation time. The
  app starts only the vision browser through it, from the browser's own
  folder. Tested by `the_program_it_starts_keeps_none_of_the_starters_handles`
  (with a control that inherits the same pipe end, so the test can fail) and
  `it_says_which_process_it_started_in_the_form_the_app_checks`
  (`helper/tests/start.rs`).
- **The helper ends only the program it started, and only while its pid has its
  creation time (from 2.1.3-beta.8, Windows).** `aicc-helper end` (protocol 15,
  "Ending a program it started") is given a pid and a creation time, both plain
  digits. It opens that process and holds it open from the check to the end, so
  the pid cannot pass to another process in between, and ends it and the
  processes under it only while the pid has that creation time; a process made
  earlier than its parent, or after the system time the helper reads just
  before it reads the process list, is not taken to be under it. A listed pid
  can pass to a new process only after the list is read, so that process is
  never taken to be under it. It gives the app no new power: the app can
  already end any process of its user (`taskkill`). It reads the process list
  itself, with no PowerShell and no WMI, so an exit that cannot wait gets an
  answer in milliseconds, a second more at most when an end fails (it waits
  that long, in all, for a process it could not end to finish exiting). Tested
  by `it_ends_what_it_started_only_while_the_pid_has_that_start_time` (another
  creation time leaves the process running) and
  `it_ends_the_processes_under_it_too` (`helper/tests/start.rs`).
- **At the app's start, the helper ends only the console hosts the run before
  left (from 2.1.3-beta.9, Windows).** `aicc-helper console-hosts` (protocol
  15, "Console hosts a run left") is given the pid and creation time the app
  recorded for its run before, both plain digits from a file in the user's own
  data folder (a dev or test run's own data folder instead, as for
  `vision-started.json`). It ends a process only when it is a console host by
  name and by program file, runs as the helper's own user, is listed with that
  pid as its parent, and was made after that creation time and before both the
  helper's own and that of whatever process has the pid now; it holds each open
  from its check to its end. It ends nothing while that pid still has that
  creation time. It gives the app no new power: the app can already end any
  process of its user. What it rests on is the identity of the run before, and
  two limits of it are owed to the security round before 2.1 stable:
  only the process that has the pid now bounds what
  counts, so a process that took the pid and has exited too is not seen; and
  the record is a file any program of the same user can write, as that program
  could end the user's processes itself. The first, as a case: the run before
  dies, a console program of the same user gets its pid and starts its own
  `conhost.exe`, then exits while a child keeps that console (a batch file that
  runs `start /b server` and ends, say). Nothing has the pid now, so the bound
  is the helper's own start, and that host (made after the record, before the
  helper, by the same user, from Windows' own program file) is ended: the child
  loses its console. Tested in `helper/tests/console_hosts.rs` by
  `it_ends_the_console_host_a_run_ended_from_outside_left_and_nothing_else` (a
  run that still runs, a record naming a pid another run has now, and a record
  of another start end nothing; a run's own host is ended and another run's is
  not),
  `a_record_whose_pid_another_process_took_after_its_run_had_gone_ends_nothing`
  and `a_record_from_before_windows_last_started_ends_nothing`, and the bounds
  by the unit tests in `helper/src/consoles.rs`.
- **While the app runs, the helper ends only the console host of a terminal
  whose program has ended (from 2.1.3-beta.14, Windows).** `aicc-helper
  end-console-host` (protocol 15, "A terminal's console host after its program
  has ended") is given two times of digits the app took itself, just before
  and just after node-pty made one terminal's pseudoconsole on Windows' own
  ConPTY, each widened by 50 ms (the app's clock, Date.now(), runs up to one
  Windows clock tick behind the creation times Windows stamps), and the app
  runs it only once node-pty has reported that terminal's program's exit, and
  no sooner than 6 s and that 50 ms after the start
  (`src/main/console-host-end.ts`); nothing from a file, the renderer or
  another process reaches its command line. The time is not what keeps a
  running terminal's host: a widened time can hold the host of another
  terminal started within about 50 ms of it (for example tabs switched
  through quickly). It ends a process only when it is `conhost.exe` by
  name and by program file (Windows' own `System32\conhost.exe`), still runs,
  runs as the helper's own user, is listed with the process that started the
  helper as its parent, was made in that time, after that process and before
  the helper, was made at least 6 s before the helper (node-pty gives a
  program 5 s to start in its pseudoconsole, and until then a running
  terminal's host has no program), and is the console host of no process that
  still runs and was made no earlier than the host (each listed process's
  `ProcessConsoleHostProcess`, read with when that process was made: a process
  made before the host never keeps it, whatever it answers, flag bits
  included, because a terminal's program, and what it starts, are made after
  its host, so an older process names the host's pid only as a pid that
  passed on to the host from a console host that had gone, as a maker's pid
  (a process with no console answers the pid of the process that made it,
  flag bit 0 clear), or after attaching to the host's console from outside
  the terminal, which the helper cannot tell from a pid that passed on; a
  process made with the host or after it, or at a time that cannot be read,
  keeps it; a process the helper cannot open is not read, and one that runs
  but cannot be read stops the mode from ending anything). It ends each one
  that is, so two terminals started within about 50 ms of each other whose
  programs have both ended have both hosts ended, and holds each open from
  its check to its end. This gives up one case on purpose: a process made
  before the host that attached to its console from outside the terminal no
  longer keeps the host, so the host is ended while that process is still
  attached to it. The rule also rests on creation times from one clock that
  is not set back in the moment between a host and its program; a step back
  then, with two terminals started together and one ended, could end a
  running terminal's host. A time longer than ten seconds is refused. It
  gives the app no new power: the app can already end any process of its
  user. Tested in
  `helper/tests/console_hosts.rs` by
  `a_terminal_whose_program_ended_has_its_console_host_ended_once_and_no_other`
  (a host less than 6 s old is not ended, nor a running terminal's host
  outside the time),
  `a_terminal_whose_program_still_runs_keeps_its_host_when_asked_for_with_its_own_start`,
  `a_time_that_holds_a_running_terminal_and_an_ended_one_ends_only_the_ended_ones_host`,
  `two_ended_terminals_in_one_time_have_both_hosts_ended_by_one_ask_and_a_running_one_keeps_its_host`
  (an ended terminal's host made before the time is kept),
  `a_start_time_it_cannot_take_is_refused` and
  `a_terminals_program_names_its_host_with_flag_bit_0_set_and_a_detached_process_names_no_other_host`
  (that a terminal's program names its host, read on each CI Windows runner),
  the bounds and that rule (`keeps_host`) by the unit tests in
  `helper/src/consoles.rs`, and the app's side in
  `tests/unit/main/console-host-end.test.ts`. Its adversarial pass is owed to
  the security round before 2.1 stable.
- **A record names the program the next start ends (from 2.1.3-beta.9,
  Windows).** The app writes the pid and creation time `start` printed to
  `vision-started.json` in its user data folder (a dev or test run's own data
  folder instead, so a dev run never ends an installed app's browser), and at
  its next start, and before each launch of the vision browser, ends that pid
  through `aicc-helper end` only while it has that creation time. The
  record is read strictly (a plain file of at most 256 bytes holding exactly a
  pid and a creation time of digits); one that does not read is removed and
  ends nothing. A process of the same user that writes it can make the next
  start end a process of that user with exactly that pid and creation time,
  which it could already end itself. When the helper in the install folder is
  gone, the app runs the session helper's per-user copy only after reading its
  SHA-256 again (3.1). Tested in `tests/unit/main/vision-manager-start-mode.test.ts`.
- **The capture mode reads only the screen its own session shows, and writes
  only new files in the folder it is given (from 2.1.3-beta.14, Windows;
  from 2.1.3-beta.16 the app runs it for the new Snap, `src/main/snap/`).** `aicc-helper capture` (protocol 15,
  "Capturing the displays") is a command line, not a message: no connection,
  holder or remote host can ask for it, and it opens no endpoint. It grabs the
  whole displays of the desktop its own process sees, as any program of the
  user can, and refuses (exit 3) when that desktop is not the one on the
  screen or its window station is shown on no display. It writes
  `display-<n>.bmp` files into the absolute folder it is given, each made new
  (never over a file that is there, so it cannot be pointed at a file to
  replace it), and removes what it wrote when a run fails. Each display is at
  most 16384 pixels on a side and a run at most 16 displays, so one run writes
  at most 16 files, each at most 1 GiB of pixels after a 54-byte header.
  Its window-manager DLLs (user32, gdi32, shcore) load only when the mode
  or the clipboard mode (`__clipboard` on Windows, whose own code calls user32 alone;
  its process also loads gdi32, which user32 itself imports) runs; no other
  mode loads them (they are delay-loaded, and
  `scripts/check-pe-imports.mjs` fails a build that imports one at load
  time). Tested in `helper/tests/capture.rs`
  and the unit tests of `helper/src/capture.rs`; probe P21 measures it on the
  test machine and, for the console half, on the GitHub Windows runner. An
  adversarial pass of it, and of the app's run of it, is owed to the security
  round before 2.1 stable.
- **The app runs the capture mode for Snap (from 2.1.3-beta.16, Windows).**
  Main starts the helper beside the app by its full path, with `capture --out`
  and a new folder of its own under the user data folder
  (`snap-capture/press-*`; only `press-*` folders directly inside it are ever
  removed), arguments as a list and no shell, and ends it through its own
  handle after 2 s. It takes only `display-<n>.bmp` names from the helper's
  one line, never a path, reads at most 16 pictures of at most 16384 by 16384
  pixels, and removes the folder before the overlay opens and on every path.
  An app that is not packaged also takes a test-only helper path
  (`CCC_E2E_SNAP_HELPER`) when it is absolute; a packaged app never reads it.
  Tested in `tests/unit/main/snap/` and by snap-e2e.
- **Snap's overlay shows a capture and answers only a rectangle, Whole screen
  or a cancel (from 2.1.3-beta.16, Windows).** One window per display
  (`src/main/snap/overlay.ts`), sandboxed, with context isolation and no Node,
  its navigation and new windows refused; its page loads only its own script
  and style under a `default-src 'none'` policy and shows one `data:` picture.
  Its preload (`src/preload/snap-overlay.ts`) has two calls, the picture asked
  for once and one answer; main answers only its own overlay pages, clamps a
  rectangle to its display, and closes every overlay window on Escape, a
  failed load, a gone renderer, a destroyed window or a page not ready in 5
  seconds. Tested in `tests/unit/main/snap-overlay.test.ts`. An adversarial
  pass of it is owed to the security round before 2.1 stable.
- **Hooks gateway token of a Codex session served while its tab is not shown
  (B1e, from 2.1.3-beta.17, Windows).** Kept through the kill before its
  take-over and replaced by the take-over's token in the same synchronous
  spawn; dropped at every other end, before any launch of the tab mints its
  own. An adversarial pass of it is owed to the security round before 2.1
  stable.
- **The Codex hook forwarder runs the session helper its session names (from
  2.1.3-beta.18, Windows, section 5).** For a held Codex session, the
  forwarder runs the helper named by `AICC_HELPER_PATH` in its environment
  to hand an event to the session's holder, in place of posting it to the
  hooks gateway. An adversarial pass of it is owed to the security round
  before 2.1 stable.
- **The app's own process keeps a clock holder (capability `app`, from
  2.1.3-beta.24).** A `term.launch` or a `term.attach` may
  name a process id (`appPid`, protocol 15), and while that process runs a
  clock holder does not end by its away clock. Who can send it: only a
  connection that read the holder's hello with the record's nonce and
  session and acked `local`, which is any process of the same user (the
  endpoint's boundary, above). Such a process can already keep the holder
  alive by staying attached, or end it, so naming a process gives it nothing
  more than a way to keep the session running with no connection open: for as
  long as the process it named runs, and no longer. The app sends it only to
  a holder on This computer that offers `app`; a remote holder is never sent
  it. What the holder does with it: it reads that process's start stamp once
  at the launch or the attach, and once a second while nobody is attached
  (`helper/src/pids.rs` `running_stamp`). On Windows it opens the process
  with `PROCESS_QUERY_LIMITED_INFORMATION` and `SYNCHRONIZE` only, waits on
  it for no time and reads its creation time, and closes the handle before
  the look returns; it never reads its memory, never signals it and never
  keeps a handle open. On macOS it reads the `kern.proc.pid` sysctl, which
  any user may read for any process; on Linux, `/proc/<pid>/stat`. It needs
  no right a process of the same user lacks. A look that fails (no such
  process, access denied, a zombie, a stamp that cannot be read) counts as
  not running, so the away clock then runs as before: a failure never keeps
  a holder. An id given to another process since has another start stamp and
  keeps nothing. Nothing the holder reads about that process is sent
  anywhere or written down. Tested by the unit tests of `pids.rs`, `serve.rs`
  and `request.rs` and by `helper/tests/app_process.rs`. An adversarial pass
  of it is owed to the security round before 2.1 stable:
  a process named so that a holder outlives the app on purpose, a look
  that reads as running when it should not, and a look that blocks the
  holder's clock.

### 3.14 The conversation files (capability `conversation`, from helper 0.7.0; protocol 15)

- **What it gives, and to whom.** The bytes of the session's own conversation
  files, to a connection to the session's holder that acks `conversation`
  beside `local`: whoever can do that already holds the record's nonce and can
  read and type into the session's terminal. Nothing else is opened: no new
  listener, no new process, and nothing at rest.
- **What a request can reach.** A request is a number and a list's generation;
  no path is sent or answered. A file is listed only when an event of this
  session named it (or, where the launch says so, it lies in the folder of the
  same name beside one, or in the named file's own folder with a first line that
  names that conversation), ends in `.jsonl`, and is a regular file of the
  user's own that is no link, pipe or device. A read opens that very file (its
  volume and file id) or answers `not-found`, so a link or a folder exchanged
  between the list and the read is refused.
- **What is not defended.** A process of the same user can post a hook event
  (the boundary of the hook events above) and so name a `.jsonl` file of that
  user's for this session's list; it can already read that file. Folders above
  a named file may be links, and on Windows the file's owner is not read.
  A list is at most 512 entries and 8192 directory entries looked at, a read at
  most 1 MiB, one at a time, on a thread of its own, with terminal output first.
  An app given bytes it did not ask for closes the connection.

## 4 Review

- Every R step that ships code takes the ADR-009 adversarial pass, scoped to
  the old and new parts live in that beta (2.1).
- Design-stage adversarial pass and the PR review's comments are applied; the
  final result is recorded in the PR.
