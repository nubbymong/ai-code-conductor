# ADR-030: One session helper on every machine, and one owner for every job

- Status: Accepted (owner decisions D1 to D20 of 2026-11-15; plan approved on
  the Agent Canvas, 2026-11-15). Only the scope of 2.1.3-beta.4 is approved for
  building. Every later slice comes back one beta at a time, and each of the
  twenty-one probes below can still stop or reshape the slice it gates.
- Date: 2026-11-15
- Builds on: ADR-029 (remote sessions run through a device helper),
  `docs/remote/helper-protocol.md` (protocol version 1),
  `docs/remote/helper-threat-model.md`
- Related: ADR-009 (adversarial review), ADR-028 (beta cadence). Amended by ADR-032 (2026-11-28; `2026-11-28-adr-032-images-reach-every-cli-through-its-own-clipboard-paste.md`): every picture goes in through the CLI's own clipboard paste. Each line it changes is marked "ADR-032" in place, with the text it supersedes struck through; line numbers are unchanged. The Watchdog row of the parity table is also amended in place in 2.1.3-beta.26. Amended by ADR-061 (2026-12-24; `2026-12-24-adr-061-the-holder-takes-tool-events-on-a-loopback-port-on-the-apps-computer-only.md`): on the app's own computer a holder may open one loopback port, when the app asks, for the two hook events of a tool call.
- Supersedes in ADR-029: decision 4, decision 10 and the step plan R1 to R14
  (see "What this changes in ADR-029")

## Context

ADR-029 moved remote sessions onto a small helper. It left three things as
they were:

- A local session lives inside the app's main process, so an update, a quit or
  a crash of the app ends it.
- Most features are built twice, once for local sessions and once over SSH,
  and the two drift apart.
- `src/main/pty-manager.ts` (over 8,000 lines) owns the terminal, the launch, the
  status parsing and the SSH branch together, so almost any session change
  pays every gate, the live SSH matrix included.

The owner set the goals of the 2.1.3 line: clear roles per component, a
simpler SDLC, updating the app without restarting sessions, one link for local
and remote sessions that carries every feature, Snap replaced, proper image
and text paste, and services with a measured cost.

## Decision

1. The session helper of ADR-029 holds every session, on This computer as
   well as on remote machines. The app becomes a client of its own sessions.
2. Fourteen components, and every job has exactly one owner (the table below).
3. The owner decisions D1 to D20 below are the design.
4. The work is an ordered list of slices in two halves, local first. Each half
   goes dormant, opt-in, default (the cutover), delete. This ADR names four
   milestones: the local cutover, the local deletion, the remote cutover and
   the remote deletion (the old SSH path is gone).

## What this changes in ADR-029

- **Kept.** One holder process per session; no daemon, no listening network
  port, nothing on `PATH`; consent, upload, hash check and self-test; the fixed
  ssh options and short environment; the default-deny tool list for remote
  sessions; framed messages with strict schemas and size limits; the labelled
  plain terminal as the floor; the review gates. **ADR-061 (2026-12-24):** "no listening network port" holds for every machine but the app's own.
- **Widened.** The helper also runs on This computer (D1). ADR-029's devices
  are called machines, and This computer is always one of them.
- **Superseded: decision 4** (no Claude token is copied to the host). An
  account with the Token sign-in kind sends its token to the holder inside the
  launch frame, held in memory only (D7). A Standard login account, and a
  machine set to use its own login, still copy nothing.
- **Superseded: decision 10** (Windows hosts wait). Windows hosts are in this
  line (D10).
- **Amended: decision 6.** The terminal's remote command is still the helper,
  run by exec. The helper now starts the CLI through the host's login shell,
  after the saved post-connect command (D8).
- **Amended: decision 7.** ~~Image paste goes through the holder into a
  per-session paste folder (D5), not a one-shot upload before the helper
  exists.~~ **ADR-032 (2026-11-28):** image paste goes through the holder's clipboard stand-in or clipboard write, fed by `file.put`; no path is inserted.
- **Amended: the remote data rule of the helper protocol (Payload
  allow-lists).** When D9 lands, forwarded conversation content passes through
  one checked intake. A remote path is still never opened.
- **Replaced: the step plan R1 to R14**, by the ordered slices of D2. Probes
  P1 to P6 are carried; P6 no longer gates session launch (D8). Eleven probes
  are added.
- ~~**Unchanged.** Codex over SSH stays in the feature queue.~~ **ADR-032 (2026-11-28):** Codex over SSH is in 2.1.3 (ADR-032, owner 28 Nov); Codex remote sessions are planned for 2.1.3-beta.24. **Built in 2.1.3-beta.25 (2026-12-02):** see declared exception 2 and "Codex sessions as built" under Probes.

## Components

Rows are numbered so that "does not own" can name the owner.

| # | Component | Runs | Owns | Does not own | Talks to |
|---|---|---|---|---|---|
| 1 | Core shell | Electron main process | The window and preload IPC; config and session state files; the one service registry (start, stop, health and restart of every service row, routed to the supervisor that holds the process; today's three supervisors stay); start-up and quit order; the updater (check, verify, detach every holder, install, then ask row 3 to re-open tabs and re-attach); the order of steps in the first-run flow and the upgrade assistant | Any PTY or CLI process; helper rows (read-only on Services); tool logic; account rules; paste staging; what a status or hook frame means; what is queued, or how long a session lives, while the app is away | Renderer through preload; core modules by direct call; workers over message ports |
| 2 | Renderer UI | Sandboxed window | Drawing and user input only; reporting the paste key to core | Any state of record; any file or process access; where a session runs; reading a session's screen to decide whether the app may type (moves to rows 3 and 14); the paste decision (row 8) | Core only, through preload |
| 3 | Session client and launch spec builder (new; replaces `pty-manager.ts`) | Module in core | The one list of sessions (live, detached, leftover) and their attach state; finding leftover sessions by asking each machine's helper; the one launch spec (program, arguments, environment, folder, account binding, provider files, the saved post-connect command as a pre-launch step, the lifetime kind); mapping every saved config shape to a launch spec; attach, detach, replay by offset, resize, write; re-opening tabs after an update or crash; `submit`, the one function through which the app itself types into a CLI; handing each incoming frame to its one owner | The PTY, the CLI and the screen (row 4); chunking a large write and the away clock (row 4); what an account is (row 6); what a tool does (row 7); what a frame means (row 13); when a CLI takes typed text (row 14); ssh options and host keys (row 5); conversation content (row 10) | Holders, with protocol frames: a named pipe or Unix socket on This computer, one ssh exec per session for a remote machine (the bridge, 2.1.3-beta.17; protocol change 16); renderer through core IPC |
| 4 | Session helper (new, Rust) | One holder process per session on the session's machine, the same binary on every system; no daemon, no port (**ADR-061:** on the app's own computer it may open one loopback port, when the app asks). Short-lived modes: statusline, hook, mcp relay, run, capture, list, self-test, and the clipboard stand-in (ADR-032) | The PTY and the CLI process; applying the launch spec exactly; the output ring with offsets; the one screen of record and the last-output time; the session folder and its removal at session end; enforcing the lifetime kind and the away clock; answering list mode; while the app is away, a bounded queue of status and hook events, holding a tool call about 30 seconds, and letting a held permission question fall back to the CLI's own prompt; chunking a large write on whole characters; transfer and paste-folder caps; holding an account token in memory only; forwarding the conversation file; screen grabbing in capture mode; **ADR-032 (2026-11-28):** serving its session's clipboard read on a host (the stand-in on Linux; writing the clipboard on Windows and macOS hosts), still making no decision | Any decision (which account, sign-in kind or tools; retry or not; what to launch; which lifetime kind; whether a screen is ready; what a paste becomes); any pattern about a CLI's screen text; writing a token to disk or argv; the host's own login; its own install, update or health row (row 5); what conversation content means (row 10) | The session client only (frames); the CLI through its short-lived modes |
| 5 | Machines (new) | Module in core plus a page | One record per machine, This computer always present (OS, shell, CLI paths, pinned host key, helper version and hash, last self-test); installing, checking, re-provisioning and removing the helper on Linux, macOS and Windows hosts; the helper store on This computer; helper health rows; ssh connection settings; the transport over which row 3 asks a machine what is running; the Machines page. It stores three per-machine values for their owners: the tool allow-list (row 7), the "use this host's own login" switch (row 6), the Tokenomics exclusion (row 10) | The session list (row 3; the page shows it and its buttons call row 3); session lifetime (rows 3 and 4); the allow or deny decision; which login a launch uses; what is indexed; launch specs | Local file copy for This computer; fixed-option ssh commands for remote machines |
| 6 | Accounts | Module in core | Accounts managed once for local and remote: the registry; each account's sign-in kind; the token in the OS secure store on the app machine; per-account config folders for Standard login; which login a launch on a given machine uses; usage reads; the one in-use lease per account. It hands row 3 an account binding for a launch | Launching anything; carrying the token to the CLI (rows 3 and 4); a host's own CLI login files; a CLI's environment variable names (row 14); Codex accounts on a remote host until their probe passes | Session client (binding and lease); account web views; data workers for attribution |
| 7 | Tool host (the MCP service) | Inside core, with a real health row | The tool router; which session is offered which tools; the remote default-deny decision and its allow-list rules; the tool entry points | The transport to the CLI and what a call sees while the app is away (row 4); session identity (the holder the call arrived on); the canvas store and the browser (row 12); starting reviewer processes (row 11) | Session client (tool frames); rows 11 and 12 by direct call |
| 8 | Paste and Snap (new module) | Module in core plus the Snap overlay window | Image paste and Snap, local and remote, one path: the decision that the app takes the paste key when the clipboard holds an image; the limits table and the paste-folder cap; ~~delivery by `file.put` to the session's holder, then asking row 3 to insert the returned path~~ **ADR-032 (2026-11-28):** delivery through the CLI's own clipboard paste: on this computer the app writes the picture only when the clipboard does not already hold what the CLI reads, then asks row 3 to send the CLI's paste key; for a remote session it sends the picture to the holder by `file.put`, and the holder serves the CLI's clipboard read; the Snap overlay, the crop, and the macOS screen-recording permission check. Until the old paths are deleted it also runs today's delivery route for sessions still on them | Screen grabbing (row 4); text paste (rows 3 and 4); when and how a CLI takes typed text (row 14); the paste folder on disk and its deletion (row 4); any shared image library; other file kinds, drag and drop, annotation tools, window capture | Helper capture mode as a child process; session client |
| 9 | Watchdog | In-process service in core | Limit, rate-limit and stop-failure detectors per CLI; reset-time parsing; whether and when to retry, and with what text; the sleep state shown to the user | The screen (row 4); whether the screen will take typed text (row 14); typing the retry (row 3); hook transport; other hook events | Session client (screen tail, last-output time, submit); row 13 (StopFailure) |
| 10 | Data workers (session logging, usage index) | Two Electron utility processes, each under its own supervisor | `transcripts.db` and `tokenomics.db`; tailing local transcript files; whether the usage index runs at all and what it excludes; the bounded transcript walks; taking a Token session's conversation before its per-session folder is deleted; the intake of conversation content forwarded from a remote machine (size caps, content checks, its own store) | Session lifecycle; finding the local transcript path (row 13); carrying remote content (rows 3 and 4); deleting a session folder (row 4); storing the per-machine exclusion (row 5); prices and model data | Core over message ports |
| 11 | App-wide services (Sentinel, Insights, cloud agents, reviewers, Ask Conductor, model registry, pull request integration, vendor status) | Modules in core, one service row each | Their own schedule, inputs and results. Each asks for a one-shot run by handing a launch spec to row 3 | Starting processes (helper run mode); account rules (row 6); reading a screen or deciding it is ready (rows 4 and 14); anything per session | Session client; row 13; Accounts; network |
| 12 | App-bound views (canvas store, canvas marker queue, vision browser, browser pane, account web sessions, artifacts viewer) | Core and renderer, tied to Electron | Canvas versions, review notes and their serving; the canvas marker queue, held until the turn boundary; the headless browser and its targets; vision screenshot files, ~~handed to the calling session through row 8's route~~ **ADR-032 (2026-11-28):** handed to the calling session as the parity table's Vision screenshots row says (ADR-030's target, unchanged), not through row 8's paste route; web views and their navigation rules | Reach into a session (rows 3 and 7); typing a marker or deciding the prompt is ready (rows 3 and 14); file transfer (row 8) | Tool host by direct call; session client; rows 8 and 13; renderer |
| 13 | Session signals (status and hook consumers) | Module in core. Until the old path is deleted it also owns the hooks gateway utility process | What a status frame and a hook frame mean: statusline data, the attention indicator, the hook event stream and its per-session ring, redaction, turn boundaries. It answers no permission: the app answers none today (the parity table's "Permission answers from the app"), and answering one, on This computer only, would need protocol change 3 first. It hands the transcript path to row 10, StopFailure to row 9 and the turn boundary to row 12 | How frames arrive or are queued (rows 3 and 4); which fields a CLI's payload keeps (row 14); limit detection and retry (row 9); drawing (row 2) | Session client; rows 9, 10 and 12; renderer through core IPC |
| 14 | Provider packages (Claude, Codex) | Modules in core plus shared pure code | Everything that is knowledge about one CLI: launch arguments, environment variable names, provider files; the managed-launch project gate; which status and hook fields are kept; how to read that CLI's screen for the ready state and how to submit text; ~~whether that CLI attaches an inserted image path like its own paste~~ **ADR-032 (2026-11-28):** that CLI's image paste key per OS (read from the CLI's own keybindings where it has them), the image formats its clipboard read takes, and whether it reads a copied file itself; the stricter check on a remote-drawn screen; the text of the status strip controls | Sessions, launching or writing (row 3); the screen (row 4); limit detectors and retry (row 9); which account or sign-in kind (row 6); the paste decision (row 8) | Called by rows 3, 6, 8, 9 and 13; no process, no transport |

## Owner decisions

- **D1 Update without restart.** A local session gets a holder too, so the CLI
  never knows the app went away. This is detach and re-attach, not save and
  resume. The holder keeps the PTY, the output and the screen; status and hook
  events queue in it; a held permission question falls back to the CLI's own
  prompt; a tool call waits about 30 seconds for the app, then is answered
  "The app is not connected, try again shortly" (amended 2.1.3-beta.42: it
  read "AI Code Conductor is updating, try again shortly", which is not true
  for a link that dropped). The window restarts and re-attaches with
  scrollback.
- **D2 Schedule.** An ordered list of slices, judged on progress. Each beta
  takes as many as fit, and the next is re-cut from the measured pace. Order
  is fixed only where it matters: dormant before cutover, cutover before
  deletion, each probe before the build it gates. The owner approves one beta
  at a time.
- **D3 Snap engine.** Our own capture mode in the helper and our own overlay.
  The macOS crash is root-caused first and the engine on macOS follows the
  finding: the current capture library stays if the fault is our wrapper, the
  system framework is used if the library is the crash, and Electron's
  `desktopCapturer` sits behind our overlay if a helper child cannot capture.
  The third-party Snap package is deleted either way.
- **D4 Snap scope.** Whole screen or a rectangle. No annotation tools and no
  window capture.
- **D5 Paste.** Images and text. ~~With an image on the clipboard the app takes
  the paste key, sends the image to the holder's per-session paste folder and
  inserts the path so the CLI attaches it, the same local and remote. A probe
  first checks that Claude Code and Codex attach an inserted path like their
  own paste; a CLI that does not keeps its own paste on This computer.~~ **Images, ADR-032 (2026-11-28):** superseded by ADR-032's decisions 1 to 6: every picture goes in through the CLI's own clipboard paste, on this computer and on remote machines, and no path is typed or inserted anywhere. The rest of D5 stands. Text
  paste goes through the holder, chunked on whole characters. The paste folder
  is capped and deleted when the session ends (for pasted and Snapped pictures, on hosts only, ADR-032; vision screenshots keep the parity table's Vision screenshots target, parked Q6), and the shared screenshots
  library goes away (declared exception 13 keeps it until the remote deletion). Other file kinds and drag and drop are not in 2.1.3.
- **D6 Remote gains.** Remote sessions get the hook event stream, canvas notes
  at the turn boundary, Watchdog StopFailure, and ~~image paste into plain and
  partner terminals~~ (**ADR-032, 2026-11-28:** Alt+V reaches the program in a plain or partner terminal as a key, and no path is typed). The event stream is internal plumbing with no page.
- **D7 Accounts.** Managed once in the app, for local and remote. Each account
  has a sign-in kind.
  - Token: a long-lived token from the CLI's own setup-token flow, kept in the
    OS secure store on the app machine and sent to the holder inside the
    launch frame, never in argv and never on the host's disk. The holder gives
    it only to that CLI's environment, with a per-session config folder that
    is deleted at session end. The host's own login is untouched.
  - Standard login: the full sign-in. Locally it binds by a per-account config
    folder instead of moving the home folder, which lifts the macOS
    multi-account limit. Remotely it means the host's own login or a sign-in
    done on that host.
  - A per-machine switch says "use this host's own login".
  - Central Codex accounts on a remote host wait for their own probe. Until it
    passes, Codex there uses the host's sign-in.
  - Token or Standard as the default kind is decided after the probes.
  - 2026-11-27, from 2.1.3-beta.20: sign in on this machine ships first.
    Each Claude Code account of this computer signs in once on a Linux
    machine, by the CLI's own sign-in in a helper tab there, into the
    account's own folder on that machine (`~/.aicc/accounts/<profile id>/`,
    owner-only); the sign-in stays on that machine and nothing is copied
    between machines. Lending an account from this computer (the Token kind
    above) comes next and is not in this beta, so
    the Machines card offers one way to sign in and no Lend. Codex accounts do
    not sign in on machines yet. **2.1.3-beta.25 (2026-12-02):** they do, the same way:
    a folder per account under `~/.aicc/accounts` (owner-only), used as the Codex
    home, signed in by `codex login --device-auth` in a helper tab there, and read
    by the helper's field mode for the email, plan and expiry in the sign-in's
    claims (never a token). Lend for Codex still waits for P14.
    **2.1.3-beta.43 (#862):** on a Linux machine Claude Code is given the
    account's folder by a second name, `<folder>/.claude`, a link in the folder
    to itself. Claude Code asks the user before it writes through a link into
    `~/.claude` from a path with no `.claude` in it, which its saved tool
    results there were. Chosen over moving the folder: nothing moves, so no
    sign-in can be lost or doubled, a running session keeps its path, and an
    app of an earlier version finds the same folder. A Mac is unchanged (P13);
    a Windows machine is not mended yet.
- **D8 SSH post-connect command.** Saved configs are unchanged. The helper
  runs the command in the session's own terminal through the host's login
  shell, then starts the CLI in the same shell, so the folder, the environment
  and any prompt carry over. The button overlay goes. On failure the tab shows
  the error and offers "Open a plain shell".
  **2.1.3-beta.26 (2026-12-02):** built for a Terminal
  only tab (#485) and for a Claude Code or Codex tab (#486), on a machine whose login
  shell is of the sh family and with no sudo password saved for the command (those
  keep the usual SSH path, and a Codex tab starts nothing and says what to change).
  The command reaches the machine in a variable of the launch, never in its argv,
  and runs in the home folder, after the rc files, under a fixed wrapper (protocol
  section 15, `POST_CONNECT_WRAPPER` and `POST_CONNECT_CLI_WRAPPER`). Three
  deviations from the text above, each to match what the usual path does: the CLI
  starts in the session's folder, not the folder the command left (the usual path's
  setup line goes there after the command), so what carries over is what the command
  exported; on failure, or when Ctrl-C stops the command, the tab says why in one
  line and the plain shell is opened at once rather than offered behind a button (the
  usual path's prompt is there at once too, and a button would need a new message);
  and a prompt the command sets without exporting it does not carry over (the shell
  or CLI after it is a new process). The command is not shown before it runs, as on
  the usual path; change 10's "shown on the consent screen" waits for the pre-stable
  adversarial pass. A CLI tab's command read as opening a shell or a
  session of its own (`su`, `sudo -i`, `ssh` on, a tmux attach, a container's or a
  development environment's shell, `exec`; `src/shared/post-connect-shape.ts`) keeps
  the usual path for Claude Code, which starts the CLI inside that shell, and starts
  nothing for Codex, so no saved shape is worse off with the switch on (D14). One not
  read that way runs the CLI only after that shell is left, on this machine as this
  user: a known issue with a workaround in the Feature Guide.
  **2.1.3-beta.26 (2026-12-02):** a sudo password saved for the command
  no longer keeps the usual path: the command's sudo is answered through the helper
  with it (the parity row Containers and sudo, below), for a Terminal only tab and a
  CLI tab alike, and a Codex tab with one starts as any other. Its review: only a
  sudo the command calls by that name is answered, so a sudo password saved for a
  command that calls none that way (a script, `/usr/bin/sudo`) keeps the usual path
  still, where that path types it at any sudo prompt (sudo-rs's `[sudo: authenticate]
  Password:` too since the sudo live check); a Codex tab and a kept tab go
  through the helper all the same.
- **D9 Remote sessions on Logs and Tokenomics.** Included, as the last remote
  slice. The helper forwards the conversation file, and everything a host
  sends is treated as untrusted: size caps, checked content, no remote path
  opened. Per-machine Tokenomics exclusion lands with it.
- **D10 Windows remote hosts.** Included. The same helper, installed under the
  user's local application data folder, provisioned with PowerShell commands
  and launched through the host's sshd. The holder replaces tmux and psmux on
  every system, so Windows hosts gain re-attach. Only a truly unsupported host
  opens as a labelled plain terminal. **As built in 2.1.3-beta.30 (2026-12-06):** a
  Windows machine is added and its tabs run through the helper ("Windows hosts as
  built"); re-attach holds only where the Check reads that Windows lets the holder
  outlive its connection, and the card says which. A host the helper does not take
  is refused at Add or Check with the reason, and the few tabs it cannot run keep
  the usual SSH path and say why, rather than opening as a labelled plain terminal.
- **D11 Tokenomics fixes.** Token counts in the headline row and a tokens or
  cost switch on the chart; an on or off switch in Settings (off means the
  worker is not started, and recorded data is kept); exclusion per account
  now and per machine with D9; the worker's cost measured and shown on its
  Services row; the transcript walks counted, with a test that fails if a
  walk widens.
- **D12 Future seams.** Recorded below, not built. 2.1.4 is a focus release on
  files.
- **D13 Session lifetime.** tmux is not a requirement: the holder detaches on
  every system and a re-attach replays what was missed. Behaviour stays as
  today. A plain SSH session ends when its tab is closed, or when the app has
  been away longer than a grace of 2 minutes, so an update, a crash or a
  network blip does not end it at once and nothing is left running. An SSH
  Persistent session runs until the user ends it. After an update or crash the
  app re-opens its tabs and re-attaches. At start-up and on demand the app
  asks each machine's helper which sessions are running (a short-lived list
  mode, no daemon), and the Machines page shows them with Re-attach and End. A
  host that needs a typed password is asked when the user opens it (as built
  in 2.1.3-beta.26: also when the user presses Add, Check or
  Remove; an automatic reconnect asks nothing, uses an answer the user asked
  the app to keep for the run, and otherwise says sign-in is needed). A
  session already under tmux at the remote cutover stays on the old path until
  it ends. From 2.1.3-beta.19 (section 1.2): a session already under tmux
  stays on the old path until it ends, enforced by the registry tmux entry and
  the open-tab checks. An SSH Persistent tab through the helper is held by an
  until-ended holder (S25's second kind, `hold --until-ended`): with nobody
  attached it ends once its program has exited; until an app has attached for
  the first time, no sooner than the default 120 s after its start. It also
  ends at `term.end`, or with the machine. As built in 2.1.3-beta.26
  (after P3 on a clean-up host failed): on a machine whose logind ends a
  login's processes at its end, no holder outlives the exec that started it,
  so every tab's holder there is started by the anchor script (a hold with
  the away clock in an exec that stays open until the holder ended and its
  folder went), and an SSH Persistent tab there is not kept: its session ends
  with the tab, a quit or a lost connection, and its next start carries on
  its conversation by id (claude --resume <id> in the folder it ran in, or
  codex resume <id>). Claude Code's id is kept only
  once its transcript is there: from a turn's hook event, or a start that
  resumed it; the SessionStart of a new start or a /clear names one with no
  transcript yet, so a tab nothing was typed in carries on with --continue
  (the recheck, F4). A machine whose
  logind gave the Check no answer (no loginctl there, or no logind) keeps
  what it had before: the one-shot hold, and the
  usual SSH path for an SSH Persistent tab; a Codex tab there, which has no
  usual path, goes through the helper not kept, on the one-shot hold.
- **D14 Existing users and configs.** Every saved config shape maps to the new
  path automatically, with nothing re-entered, and the mapping is tested
  against real shapes. No screen is removed before its replacement is live and
  the default. The old path stays one click away through each cutover.
  **As built in 2.1.3-beta.38 (ADR-046):** superseded for the remote half:
  every saved shape is mapped in one tested table, with no switch and no old
  path one click away; a shape the helper cannot run yet starts on the old
  path and says so on its tab, on a closed list that can only shrink.
  **As built in 2.1.3-beta.39 and beta.40 (ADR-046, ADR-059):** the list is
  empty (PR 5) and the old path's code is deleted (PR 6).
- **D15 Release spacing.** Each half goes dormant, opt-in, default, delete. A
  cutover and its deletion are at least one beta apart, with at least 2 days
  of daily use and no regression in between. Soak time is separate from
  building pace. **As built in 2.1.3-beta.38 (ADR-046):** superseded for the
  remote half: the remote sessions setting went from preview to gone in one
  step, with no default stage; the old path's deletion waits for the NOT-YET
  list to be empty, not for a spacing of betas. **As built in 2.1.3-beta.40
  (ADR-059):** the list was empty in beta.39 and the deletion is one PR of
  the next beta.
- **D16 Upgrade assistant.** On the first start after updating to 2.1.3
  stable, an assistant walks an existing user through what changed: the
  Machines page built from their saved SSH configs, consent to install the
  helper per host, sign-in kinds, the new Snap and paste. It can be skipped
  and re-opened from Settings, and it is built near the end.
- **D17 Shorter first run.** Before stable, first-run setup and the guided
  tour are cut to the essentials: one flow for new users, the assistant for
  upgraders, sharing steps where sensible.
- **D18 Service overhead.** Every always-running service (usage index, logging
  index, hooks gateway, Watchdog, statusline watcher, PTY integrity monitor,
  Sentinel, model registry) is measured idle and busy, the worst are
  optimised, and each shows its measured cost on its Services row. Tokenomics
  is a service like any other: off means nothing runs, on catches up from
  where it stopped, and a manual Rescan reads everything again. A walk depth
  changes only if the measurement shows it helps.
- **D19 Quit.** Quitting types a session's exit keys only into a session
  where the app started the CLI. Since 2.1.3-beta.15 each provider package
  names its own: Claude Code's are Escape, Ctrl-C and `/exit`; Codex's are
  Escape at once, Ctrl-C at 30 ms and a backstop Ctrl-C at 1,500 ms, with no
  `/exit`. Every other tab is closed, which detaches. A session the app
  wrapped in its own tmux session (SSH Persistent) is detached on quit, never
  sent its exit keys, whoever started the CLI in it: D13 and Q9 keep it
  running.
- **D20 Sessions the app did not start.** No new option. Attaching to a tmux
  session started elsewhere already works as a Terminal only SSH config whose
  post-connect command is the attach command. On the helper path the same
  config becomes a launch spec whose only step is that command. App features
  inside such a session (statusline, account, usage, attention, tools) are not
  pursued.

## Parity table

One line per feature: what it is today, and what it is once both halves have
cut over.

| Feature | Today, local | Today, remote | Target |
|---|---|---|---|
| Terminal output, input, resize, scrollback | The PTY is a child of the main process | ssh in a PTY; with persistence on, tmux owns the screen | The holder owns the PTY; raw frames with offsets; replay on attach |
| Text paste | Chunked in main, whole characters kept | The same writer, into the ssh PTY | A write through the holder, which chunks on whole characters |
| CLI launch | Claude: a shell, then a typed launch line. Codex: a direct start | A typed setup line, then a typed launch line | One launch spec applied by the holder; nothing typed |
| Saved session configs | Local, account binding and Codex shapes | SSH with a post-connect field and a persistent option; containers and sudo | Every saved shape maps to a launch spec, nothing re-entered (D14) |
| Statusline | A Node bridge posts to a loopback port, with a file fallback | A Node shim over a reverse forward, with a terminal-marker fallback | The helper's statusline mode sends a status frame; row 13 owns what it means |
| Hook event stream and attention indicator | The CLI makes an HTTP call per hook to a gateway in its own utility process | No hook event stream; attention by a marker a small remote hook writes to the terminal | Hook frames. Local keeps the full payload. Remote keeps hook name, tool name, notification text and a short error-kind label on StopFailure, and gets the stream for the first time (D6) |
| Permission answers from the app | None: the CLI's own prompt decides. The gateway answers every request at once, PreToolUse and PermissionRequest included, and has no hold for an answer (the dormant one was deleted in 2.1.3-beta.14); the per-session settings register no `PermissionRequest`, and a held Claude Code session's PreToolUse runs the helper's hook mode, which answers nothing | None | None planned: the CLI's own prompt, local and remote, the app away or not. `hook.ask` and `hook.answer` (protocol change 3) only if the app answers permissions again |
| Sleep indicator | Only when the Watchdog is on | The same | The holder reports the last-output time; core shows the state |
| Watchdog: limit detection and automatic retry | Off by default; a headless terminal in main per watched session | A stricter send check for a remote-drawn screen; no StopFailure | Core detectors read the holder's screen; retry through `submit`; the stricter check stays for every remote machine; StopFailure on remote too (D6). **Amended 2.1.3-beta.26 (2026-12-02):** on a Codex screen the check's model rule names the tab's model only once Codex has reported it after a turn; before that the footer may name any model with one of Codex's levels, and a busy or blocked screen is still read as not ready |
| Conductor tools | HTTP on a loopback port with a per-session token | The same server through the reverse forward | A stdio relay in the helper; remote calls pass the default-deny list; a call made while the app is away is held about 30 seconds, then answered "updating" (D1) |
| Vision screenshots | The tool writes a file into the shared screenshots folder | The same file, fetched by the host transfer tool | Handed to the calling session's paste folder: same cap, deleted with the session |
| Canvas review markers | Claude: the renderer's terminal reads the prompt and types. Codex: a second headless pane in main (from 2.1.3-beta.14, the holder's screen for a held session) | Claude: the same renderer typing, with no turn boundary | The marker queue calls `submit`; it works with no window attached; the turn boundary comes from hook frames on both (D6) |
| Codex composer submit | A headless pane in main for every local Codex session; from 2.1.3-beta.14 a held one (agent sessions' setting on) is read from the holder's screen and has no pane | Not applicable | The composer rule reads the holder's screen; the pane is deleted |
| Status strip controls (Compact, model, effort) | Typed by the renderer after it reads its own terminal | The same (not checked separately for SSH) | The control calls `submit` against the holder's screen |
| Canvas rendering of project files | The project folder and the session worktree | None; inline content only | ~~Unchanged (declared exception 3)~~ **ADR-032 (2026-11-28):** remote canvas files come in 2.1.3-beta.28 (planned; declared exception 3 reopened) |
| Image paste | Focus outside the terminal: the app saves the image and types the path. Focus in the terminal: the CLI pastes it itself | Claude: a prompt asking the agent to call a tool. Plain and partner terminals: a hint only | ~~D5: the app takes the key wherever the focus is; identical local and remote, for every session kind~~ **ADR-032 (2026-11-28):** the CLI's own clipboard paste wherever the focus is: the app writes the clipboard on this computer, the helper serves or writes it on a remote machine; no path anywhere |
| Snap | A third-party overlay and native add-on; rectangle and window capture | The same capture, then the tool prompt route | The helper's capture mode and our overlay; whole screen or a rectangle (D3, D4); ~~delivered as an image paste~~ **ADR-032 (2026-11-28):** delivered as the CLI's own clipboard paste; the picture stays on this computer's clipboard |
| Recent images and storyboard | None. The Recent menu was rendered nowhere and it alone sent a storyboard; the menu, its sender and the screenshot:listRecent chain were deleted in 2.1.3-beta.19 | None | None planned |
| Other file kinds and drag and drop | None | None | Not in 2.1.3 (D5) |
| Partner terminal | A second shell PTY in main | A second ssh terminal that types a `cd` line | A second holder in the session's folder on the same machine; ~~image paste reaches it (D6)~~ **ADR-032 (2026-11-28):** Alt+V reaches it as a key, and no path is typed (D6 as amended) |
| Ask Conductor hand-off | A one-shot help session on the app machine | Not applicable | A launch spec and `submit`, on the app machine only |
| Session logging | Claude and Codex sessions | Never | Local unchanged. Remote: the helper forwards the conversation file to row 10's checked intake (D9) |
| Usage index (Tokenomics) | Cost-only headline and chart; always on; no exclusions | None | Token counts and a tokens or cost switch; on or off in Settings; exclusion per account; counted walks (D11). Remote sessions and exclusion per machine with D9 |
| Persistence, resume and update | Nothing survives the main process | A tmux ladder on POSIX hosts; Windows hosts have no re-attach | The holder survives an update, a crash and a dropped link on every system; replay by offset; tabs re-open and re-attach; the CLI's own resume only after a machine restart |
| Restarting the CLI on its machine to apply its update | A Restart starts the CLI again (a held one: its holder ends first) | A plain SSH tab's Restart starts the CLI again; an SSH Persistent tab's re-attaches to tmux, where the CLI that ran goes on | **As built:** Restart Claude Code (or Codex) on its machine, for a tab through the helper (the status strip's Restart menu). The tab's next Restart ends its session there whatever its kind (`term.end` over the tab's own connection, as End does, never a let-go), and that Restart's start launches the CLI again in a new holder on the tab's conversation (`--resume <id>`, else `--continue`), with the tab's account, folder, options and partner terminal kept; a holder still running for the tab at that start is ended first and never attached to (`replaceKept`). Not a relaunch inside the same holder: section 15's `term.launch` is once per holder, so that would be a protocol and helper change, and nothing here needs it. Claude Code's footer line "Update installed ... restart to apply" offers the action in one click, read from the tab's screen by the rule its renderer descriptor gives (`updateInstalledOnScreen`: Claude Code's `claudeUpdateInstalled`); Codex's notice asks for an install first, so it gives none and has no offer. The Machines card shows the Claude Code and Codex versions the last Check found (shown only: no install or update). A plain Restart is unchanged, as is a local one. The CI job's live check runs it on a kept tab with a real Claude Code. The ticket asked for the CLI to be relaunched in the same holder, with the attach surviving; this row ends the session and starts a new holder under the same session id, and the tab's own view is mounted again, as a local Restart does (the update applies, and the tab, conversation, account, folder and partner terminal carry on). The owner has not acknowledged that deviation yet: it is asked for when the lane is aggregated |
| Session lifetime and leftover sessions | A session ends with the app | A plain SSH session ends with its tab; a persistent one offers Leave running under tmux | D13: the 2-minute grace, SSH Persistent until ended, list mode at start-up and on demand, Re-attach and End on Machines. As built in 2.1.3-beta.26 (P3 on a clean-up host): where logind ends a login's processes at its end, every tab's holder is held by an exec kept open for it, SSH Persistent is not kept ("no re-attach") and its next start carries on its conversation; where logind gave the Check no answer, as before (a Codex tab there not kept) |
| Containers and sudo | Not applicable | A typed entry command and a typed sudo password | Container entry as a helper step; sudo through askpass frames. **As built in 2.1.3-beta.26:** sudo in a post-connect command, by its name, runs as `sudo -A` with the helper's asker mode as its askpass (a fixed step of both post-connect wrappers defines a `sudo` function for the command only, and forgets it after; a form that asks for no password, `sudo -k`, `-K`, `-V` or `-h` alone, runs as typed, as sudo-rs, Ubuntu's sudo from 25.10, refuses it beside `-A`); the asker asks the session's holder (capability `sudo`, protocol section 15), which passes the ask to the app's connection; the app answers the first ask carrying its launch's one-time token with the config's saved sudo password, once, before the CLI's first hook event or status line and within 120 s, and declines every other. The password goes over the session's connection only, never in a launch, an argument, a variable or a log line. A Terminal only tab in a container runs its container's entry (the app's composed `exec` or `start`) as a step after its post-connect command, so it goes through the helper too; after the entry it prints one neutral line (`CONTAINER_LEFT`) before its login shell on the machine takes the tab. A CLI tab in a container keeps the usual SSH path (Codex: starts nothing): its CLI would run inside the container, where the helper is not, and placing one there (protocol section 14) is not built. A config that saves a sudo password while its own post-connect command (with a Terminal only tab's entry after it) calls no sudo by that name keeps the usual SSH path, which types the password at any sudo prompt, sudo-rs's `[sudo: authenticate] Password:` included (`ROUTE_WHY.sudoNotByName`, the review and live check); a Terminal only tab with no command of its own goes through the helper, its composed entry calling sudo by name or none (the recheck at the lane merge, F7); a Codex tab and a kept tab, which have no usual path, go through the helper all the same. Not answered, so asked in the terminal: a sudo inside a script or called by its full path beside one called by name, `su`, `doas`, a sudo typed later. An ask the app declines (every ask after its one answer: a wrong saved password, a second sudo on a machine that asks for every one) is asked in the terminal by the asker itself, as an askpass on a terminal does (`/dev/tty`, echo off, sudo's own prompt), and with no terminal to ask in it fails as before. The CI job's live check runs a real sudo with a password rule and `sudo docker exec -it` into a real container (P5's "not measured" engine step) |
| SSH sign-in: passwords and key passphrases | Not applicable | The saved password typed at ssh's own prompt in the terminal; a passphrase or another password typed by the user there | As built in 2.1.3-beta.26: the app's askpass (the helper's askpass mode). A config's saved password, once per ssh, at ssh's own password prompt for that machine, on a known host key only, not again after a refusal until Check, Add or a new password (until then that machine signs in by key as before, and nothing is asked for it). A key's passphrase, and a password for a machine none of whose configs keeps one the app can use, typed in the app's dialog for an ssh the user started (Add, Check, Remove, a tab opened or re-attached), kept in memory for the steps of that press (its three-minute window, so it is asked once) and for the run only on Keep, and dropped once refused; an automatic step asks nothing and says sign-in is needed. Every other ssh signs in by key as before, and so does a machine reached through a jump host. Not built: keyboard-interactive and one-time-code hosts, confirm prompts |
| SSH post-connect command | Not applicable | A saved command typed after connect, behind an overlay of buttons | D8: run through the login shell in the session's terminal, then the CLI in the same shell; the overlay is removed |
| Remote host kinds | Not applicable | Live packs for Linux and macOS hosts and a prototype Windows path | The helper on Linux (x64, arm64, 32-bit ARM), macOS and Windows hosts (D10); anything else is a labelled plain terminal |
| App accounts | Windows and Linux, by moving the home folder; off on macOS | The host's own login | D7: Token or Standard login per account; remote by Token in the launch frame, or the host's own login by the per-machine switch |
| Codex sessions | Yes | Refused | ~~Remote Codex stays in the feature queue (declared exception 2)~~ **ADR-032 (2026-11-28):** Codex remote sessions come in 2.1.3-beta.24 (planned; declared exception 2 reopened). **Built in 2.1.3-beta.25 (2026-12-02):** a Codex config on a Linux machine runs through the helper only, never the usual SSH path; its launch, hooks, status line, typing, Watchdog, tools, pictures, accounts and reviews both ways are under "Codex sessions as built" |
| Plain terminal | A shell PTY in main | An ssh terminal | The holder; an unsupported host opens as a labelled plain terminal |
| First-run setup terminal | Its own PTY in the setup handlers | Not applicable | Through the helper, or the one PTY the app keeps (declared exception 10) |

## Protocol changes

Seventeen changes to protocol version 1. Each is written into
`docs/remote/helper-protocol.md` by the slice that first uses it, inside that
slice's adversarial pass.

1. **Local transport.** A named pipe or Unix socket on This computer.
2. **Capture mode.** A command-line mode on This computer only; display frames
   only.
3. **Held-hook reply.** `hook.ask` and `hook.answer`, on This computer only.
   Needed only if the app answers permissions again: it answers none today
   (the parity table), and S16 does not need it (P20).
4. **Local hook and status payloads.** The full payload on This computer; the
   remote keep-list is unchanged except for change 13.
5. **Screen reads.** `screen.tail` and `screen.read`, both read-only.
6. **One-shot run mode**, beside `external` and `held`.
7. **`file.put` on This computer.** ~~The per-session cap and the removal of the
   paste folder at session end apply locally too.~~ **ADR-032 (2026-11-28):** not needed for paste. `file.put` is built for remote sessions only, and no pasted or Snapped picture goes through a paste folder on This computer.
8. **Large writes.** The holder chunks a write on whole characters.
9. **Away behaviour.** A bounded queue for status and hook events; the mcp
   relay holds a call about 30 seconds, then answers the fixed updating
   message; a held permission falls back to the CLI's own prompt.
10. **Launch through the login shell**, with the saved post-connect command as
    a pre-launch step in the session's terminal. This widens "it starts only
    its spec's argv" to a fixed wrapper around the login shell; the command
    text is the user's own saved text, shown on the consent screen.
11. **Account secret slot.** One secret-typed field in the launch frame:
    memory only, never argv, never disk, given only to that CLI's environment.
12. **Conversation forward.** A new frame kind that carries conversation file
    content from a host to one checked intake. A remote path is still never
    opened.
13. **Remote hook keep-list.** One added field: a short error-kind label on
    StopFailure, cleaned and capped like the other labels.
14. **Session lifetime.** The launch spec carries a lifetime kind and the
    holder runs the away clock; list mode is used on This computer too.
    From 2.1.3-beta.19 `hold --until-ended` gives the second kind: a holder
    with no away clock. With nobody attached it ends once its program has
    exited; until an app has attached for the first time, no sooner than the
    default 120 s after its start, and one never launched ends at that time
    too. It also ends at `term.end`, or with the machine. Its record carries
    `"away":null` and `"lifetime":"until-ended"` and list mode prints it; a
    clock holder's record is unchanged. The same build adds the field mode,
    one string from a JSON file under the home, which the account label reads.
15. **Host platforms.** Windows hosts, with the user's local application data
    folder as the install root, PowerShell one-shot commands and a named pipe
    on the host. Not a frame change; numbered so a reference to it is exact.
16. **One ssh exec per remote session** (2.1.3-beta.17, remote step 1). The
    helper's `bridge` mode copies a remote holder's connection, section 15's
    frames as a local holder's endpoint carries them, to an `ssh -T` exec's
    standard input and output byte for byte, so a session's terminal and the
    helper's messages ride one connection. This changes the shape the owner
    agreed on 2026-11-14 (a second ssh connection per session) and component
    row 3 for the helper path. The reason: one code path with local sessions,
    and the remote terminal never passes through a console on Windows, which
    is where the SSH status line breaks today. `serve` and `attach` stay
    unbuilt and unchanged.
17. **The app's own process** (2.1.3-beta.24). Capability
    `app`: `appPid` in `term.launch` and `term.attach`, on This computer only.
    A clock holder does not end by its away clock (change 14) while that
    process, by its id and start stamp, runs, so a stalled app finds its
    sessions still held; once it is gone the away clock runs as before.

## Declared exceptions

"Every feature, local and remote" holds with these exceptions.

1. Accounts. A Token account works on any machine. A Standard login account is
   not carried to a remote host. Claude Code Remote Control and extra-usage
   credits need Standard login (probe P12, result under Probes). Codex on a remote host uses the
   host's sign-in until probe P14 passes. **2.1.3-beta.25 (2026-12-02):** a Codex
   account signs in on each machine itself (per-machine sign-in, as Claude Code's
   does); P14 did not run (owed), so a central Codex sign-in used on several
   machines still waits. If probe P17 fails, Standard login
   keeps the home move on Windows and Linux, so two binding methods remain.
2. ~~Codex over SSH stays in the feature queue.~~ **Reopened by ADR-032 (2026-11-28):** Codex over SSH is in 2.1.3 (the owner's answer to Q7); Codex remote sessions are planned for 2.1.3-beta.24. **Built in 2.1.3-beta.25 (2026-12-02):** Codex sessions run on a
   Linux machine through the helper ("Codex sessions as built"). Still outside it: Windows and macOS
   hosts, Codex on arm64 (PR3, PV1 and PV2 are owed) and a reviewer account per tab. **2.1.3-beta.29
   (2026-12-04):** a Codex config to a Mac is taken and not tried ("Mac hosts as built"); Windows hosts
   are still outside it. **2.1.3-beta.30 (2026-12-06):** a Codex config to a Windows machine
   starts through the helper and showed its own sign-in screen on both Windows runners; a whole
   session there, its hooks and a reviewer account per tab are not proven ("Windows hosts as
   built").
3. Canvas rendering of a remote machine's project files waits for a canvas
   source seam. Remote canvas content is inline only. **Reopened by ADR-032 (2026-11-28):** remote canvas files are in 2.1.3, planned for 2.1.3-beta.28; until then this holds.
4. The remote hook payload is cut down, so a permission answer from the app
   could only be for This computer; the app gives none today (the parity
   table). A remote session asks in its own terminal.
5. A truly unsupported host (for example FreeBSD), or a host that refuses the
   upload, opens as a labelled plain terminal with no features.
6. Paste covers images and text only. ~~If probe P11 fails for one CLI, that CLI
   keeps its own paste on This computer.~~ **ADR-032 (2026-11-28):** removed; every CLI uses its own paste.
7. Snap is whole screen or a rectangle. Linux capture stays experimental. The
   old engine stays one click away on Windows and Linux until the old Snap
   package is deleted.
8. Update. The window restarts; sessions do not. A session in the middle of a
   task may see one tool call wait about 30 seconds or be answered "updating",
   and one permission question in its own terminal. A plain session ends if
   the app stays away longer than the 2-minute grace.
9. App-bound views (row 12) have no Services rows of their own in this line.
10. The first-run setup terminal may remain the one PTY the app owns. This is
    settled no later than the shorter first-run flow (D17).
11. Hooks on This computer, only if probe P16 fails: the HTTP hook gateway and
    its utility process stay, hook events fired while the app is away are lost
    instead of queued, and one loopback listener remains.
12. A session already under tmux at the remote cutover stays on the old path
    until it ends (parked question Q10). **As built in 2.1.3-beta.38
    (ADR-046):** superseded: such a session is on the NOT-YET list
    (`sessionUnderTmux`, `restoredUnmarked`, `configUnderTmux`, lift MIG38),
    and its tab says Usual SSH path, with End for its own session.
13. The shared screenshots folder lives until the remote deletion, because the
    old remote route uses it until then. ~~Helper sessions never write to it.~~ **ADR-032 (2026-11-28):** Helper sessions never read it; Snap saves its picture there for every session until the remote deletion, for the C2 proof and the tool route.

## SDLC targets

A check that prints these numbers on every PR is its own slice, after beta 4.
Values for today were read from the code where a file is named, and are
otherwise carried from earlier measurement.

| Number | Today | Target |
|---|---|---|
| CI time per PR | Median about 26 minutes; the Windows test job sets it | Windows test job at or under 15 minutes; Rust helper job at or under 10 minutes |
| Files per change | Median 14.5 | Median at or under 10 after the local deletion (observed, not enforced) |
| Gates per change | A change in `pty-manager.ts` owes 14 | At most 13 for a change that leaves the live radius; no file on both the adversarial list and the live radius after the remote deletion |
| Live SSH matrix rows | Six per-host packs under `tests/live` | None for a PR that leaves the radius; a radius of no files at the remote deletion; then about 8 helper rows per helper release, one on a Windows host |
| `src/main/pty-manager.ts` lines | 8,367 on 2026-11-15 (#681 raised it from 8,128 before the check existed; #689 added one line) | Capped at its length on beta when the check was added: `PTY_MANAGER_LINE_CAP` in `scripts/ci/pr-numbers.mjs` is the one source of the number, and the check fails a PR that grows the file past it unless the PR carries the `cap-override` label; lower after the local deletion; gone at the remote deletion, replaced by a session client and launch spec builder of under 2,000 lines together (estimate) |
| Loopback listeners the app opens | 2 | 1 after the local deletion if probe P16 passed; 0 after the remote deletion (1 if P16 failed) |
| Utility processes | 3 | 2 after the local deletion if probe P16 passed |
| Supervisors | 3 (shown through one registry from beta 4) | 2 once the hooks gateway is gone |
| PTY owners in the app | 3 files | 0 or 1 after the remote deletion |
| Native add-ons loaded in main | 1 at start, and 2 once the previous Snap has taken a press, read on the GitHub Windows runner by snap-e2e with one Claude Code tab (run 45271463233 before the cutover, run 45273010875 after it): at start only node-pty's `conpty.node`; a press of the previous Snap adds `node-screenshots`, which its package loads at its first capture (the earlier figure of 2 counted it at start). From 2.1.3-beta.16 on Windows the package's 36 JS files also load only at that first press, not at start; the count at start stays 1 | 1 once the old Snap package is deleted; 0 or 1 after the remote deletion |
| Headless terminals in main (the Watchdog and the Codex session screen) | 2 (from 2.1.3-beta.14, 1 for a held Codex session) | 1 after the local deletion; 0 after the remote deletion |
| Readers of one session's screen | Up to 3 | 1 |
| Installer size | Not printed | Printed from the first build that carries the helper, and again when the Linux and macOS host builds and the Windows host builds are added |

- **Pace.** After each release the next beta is cut from the measured hours
  per slice, not from a calendar. Soak time (D15) is not in those hours.
- **Honest cost.** Until the remote deletion the SDLC is heavier, not lighter:
  a Rust toolchain and signing, twenty-one probes on real machines, two session
  paths side by side, and five dedicated adversarial rounds that the decisions
  add (the token on This computer, the token on a remote machine, the remote
  conversation intake, Windows provisioning, the user's own pre-launch
  command).
- **Test-only items.** The frame recorder and CI replay, the latency and
  throughput budget job, the CI sshd rows, the screen fixture comparison and
  the saved-config mapping suite run in CI or on test machines only and ship
  nothing to users.
- **Gates that stay.** Every slice that touches an ADR-009 path takes the
  pass, a default flip included when what it switches on is such a path. A
  docs-only or CI-only slice outside those paths does not, and an unsure case
  fails closed. For beta releases the owner decided on 2026-11-15 that the
  pass may be owed at merge: every owed pass runs in one security round
  before the stable release, and nothing reaches stable with a pass owed.
  The SSH statusline live matrix stayed in force for its radius until the
  owner retired it on 2026-11-22 (`AGENTS.md`, Release Process); a check that
  the session helper works across devices replaces it when the remote helper
  needs one. A security finding follows the
  embargo rule in `SECURITY.md`; none is described here.

## Probes

Each probe runs before the slice it gates. P1 to P6 keep ADR-029's numbers;
their questions, gates and fallbacks are restated for the slice plan.

| Probe | Question | Gates | If it fails |
|---|---|---|---|
| P1 | Does a helper status frame arrive within 2 seconds on a host where the statusline is missing today? | Remote sessions through the helper | That machine stays on the old path until the cause is found |
| P2 | Do saved passwords pass through askpass with the Windows ssh client? | Adding a remote machine | The in-process SSH library ADR-029 names as the fallback |
| P3 | Does a holder outlive the ssh logout that started it? | Remote sessions through the helper | That host kind is labelled "no re-attach" and resumes by conversation id |
| P4 | **Withdrawn by ADR-032 (2026-11-28), replaced by its PR1.** ~~Does a CLI on a remote host attach an image from an inserted path?~~ | ~~Remote paste~~ | ~~The host transfer tool stays for remote sessions, through the helper relay~~ |
| P5 | Can sudo be answered without a terminal, through askpass frames? | Containers and sudo | The user answers the sudo prompt in the session's own terminal |
| P6 | Is the `PATH` of an ssh exec the same as the login `PATH`? | One-shot commands only | CLI paths come from a login-shell lookup in the probe report |
| P7 | On Windows, do a detached holder and its console child survive app exit and the installer? | Local sessions through the holder; update without restart | The helper store is excluded from the installer's close step; or the system console host is used |
| P8 | The same survival question on macOS and Linux | Update without restart | On that system an update keeps today's end-and-resume behaviour and says so |
| P9 | Can a signed helper started by the app capture the screen on macOS, and does a denied permission return a clean error? | Snap replaced | Electron's `desktopCapturer` behind our overlay on macOS |
| P10 | What is the root cause of the macOS Snap crash? | The Snap engine on macOS | Build with the current library behind a capture interface and the permission check first; switch engine only on a second crash |
| P11 | Do Claude Code and Codex attach an image from an inserted path like their own paste, as a bracketed paste and as typed text? | ~~Image paste, local and remote~~ **ADR-032 (2026-11-28):** nothing; its result (below) is kept as a record | ~~That CLI keeps its own paste locally and the tool route remotely~~ |
| P12 | On a Token session: are the rate limits in the statusline data, what does the usage read answer, and is Remote Control unavailable? | Token sign-in, and the default kind | Token accounts show "usage not available" and Standard login is the default |
| P13 | On macOS, where does Claude Code keep its account file under a per-account config folder, and do keychain entries separate? | Standard login by config folder on macOS | macOS multi-account is delivered by the Token kind only |
| P14 | Can one centrally held Codex sign-in be used on more than one machine? | Central Codex accounts on a remote host | Codex on a remote host uses the host's sign-in |
| P15 | On a Windows host, can a helper started by sshd create a console terminal that outlives the connection, and which shell does sshd give an exec? | Windows remote hosts | The terminal is carried as frames on the side connection; the owner is told before Windows machines become the default |
| P16 | What does starting one helper process per hook event cost on Windows? | Hooks through the holder | Declared exception 11 |
| P17 | On Windows and Linux, does binding a Standard login by config folder separate identity the way moving the home folder does? | Standard login by config folder there | Declared exception 1 |
| P18 | On Windows, how do Claude Code and Codex start a tool server over standard input and output, and is it gone when the CLI ends? | Tools through the helper (S15) | The relay's start is planned again for that CLI, whose sessions keep today's loopback route to the tools until then |
| P19 | After a re-attach that starts in the middle of a session's output, does a resize make Claude Code and Codex redraw their screen, on Windows, macOS and Linux? | What a mid-stream re-attach does, and what the holder's screen is for (S13) | On that system the holder repaints the terminal on attach from its own screen, with the holder screen's next step and before S16's second half and S25 there |
| P20 | Once the app run that started a CLI is gone: what do Claude Code's http PreToolUse hook and Codex's hook forwarder do when the endpoint refuses, answers 401 or 404, or never answers; does Claude Code read its `--settings` hooks or its `--mcp-config` again while it runs; does each CLI list its tools again on `notifications/tools/list_changed`? | S16's second half: steps 2, 4 and 6 (CONTEXT.d/2026-11-19-what-a-held-agent-session-needs.md) | PreToolUse goes through the hook mode (step 2) before step 4 keeps that CLI's session; a take-over writes nothing into a file the CLI reads only once; step 6 is dropped for a CLI that does not list again, and its held session keeps the tool list it started with |
| P21 | On Windows, can the helper's capture mode, started from the signed-in user's own session, capture each display in physical pixels at that display's scale within 2 seconds, and does a run from a session with no desktop fail cleanly? | Snap replaced on Windows (S8, D3) | Electron's `desktopCapturer` behind our overlay on Windows, and the capture mode's Windows path is planned again |

P12 result (2026-11-15): a Token session runs and keeps its usage figures;
Remote Control and extra-usage credits need a Standard login; which kind is
the default is decided before the accounts slice.

P3 and P6 result (2026-11-21, a Linux host with key sign-in: Ubuntu 24.04 with systemd,
bash as its login shell; the static Linux helper, aicc-helper 0.1.0, the
`helper-linux-musl` artifact of the Helper dispatch on f3080a34, run 44948601556; the
probe runs on the test PC and starts nothing there but ssh and scp): P3 HOLDS, on the line
`helper/probes/README.md` wrote before measuring. P6 is SAME on that file's line, which
compares the exec with a login shell started with `-l`, and a no-go on ADR-029's own go
line for P6, which compares the exec with the user's interactive login shell: the P6
fallback applies on this host (below). P3: six ssh sessions each
started a holder with `hold --detach` and logged out as the command ended, three with a
terminal (`ssh -tt`) and three without (`ssh -T`, an exec). A new connection found every
holder alive, by its pid and its own command line, 10 to 11.4 s and 60 to 61.4 s after its
own logout: 3 of 3 runs of each form. Each holder was still in the scope of the login that
started it (`session-<n>.scope`); nothing moved it out. The host's logind has
KillUserProcesses off and KillExcludeUsers empty, and the user has Linger on. So this host
does not clean up at logout. Not measured: a host with user-process cleanup on, the case
ADR-029's host role names, and anything past 60 s (ADR-029's go line says five minutes).
Remote sessions through the helper are unblocked on a host with these settings; a host
with cleanup on stays open until one is measured, and the "no re-attach" label is not
needed for the kind measured. P6: the exec's PATH was
`/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/games:/usr/local/games:/snap/bin`,
and the login shell started from it with `-l` (the probe's reading of D8's "through the
host's login shell"; D8 does not say whether that shell is interactive) had the same
entries in the same order;
node was `/usr/bin/node` in both, and claude and codex were found in neither. The login
shell started with `-il` (recorded only) had one more entry in front, `~/.npm-global/bin`,
and found Claude Code there. So on this host the CLI sits on a path only an interactive
shell sets, which neither an exec nor `-l` reads: a start by `-l` does not find it, and its
path has to come from a lookup through `-il`, the route ADR-029's P6 fallback names. Why
the entry shows only with `-i` was not looked into. Not measured: zsh, csh, tcsh or fish
as the login shell, a `.bashrc` that returns early for a shell that is not interactive,
macOS, a password host, a home mounted `noexec`. Rocky Linux 10: not run. Its one connect,
limited to 8 s, failed at the address on file and the probe recorded "host off", a label it
also gave a refused connection and a name that does not resolve, so whether the host was
off is not known; owed to beta.14, where the same probe runs on it. Rocky Linux 10: not
run; its one 8 s connect failed on 2026-11-22 (host off); owed to beta.15. Rocky Linux
10 result (2026-11-23, plan 2.1.3-beta.15 C7; Rocky Linux 10.2, kernel
6.12, key sign-in, bash as the login shell; the `helper-linux-musl` artifact of CI run
45113319953, SHA-256 5c0cba8ec27548c2d61037bb8891cc921ab1397a34300060995dd1e3f72912af; the probe at the
beta.15 aggregate): the probe printed "P3 HOLDS - alive at 60 s in 3 of 3 runs of each form"
and "P6 SAME - the same PATH entries in order, and the same file (or none) for each program".
logind's KillUserProcesses was no and the user's Linger was yes, so this is a second host
that does not clean up at logout; each holder was still in its login's session scope at
10 s and 60 s. A host with cleanup on is still not measured. P6: the exec, `-l` and `-il`
had the same PATH, and all three found claude at `/usr/local/bin/claude` and node at
`/usr/bin/node` (codex in none), so on this host no lookup through `-il` is needed. The
host was left as found. Three
things in the probe changed after the 2026-11-21 run, none in what it measures: a refused
connection and an unknown name have labels of their own, a host name with a colon is not run, and a host without pgrep is
reported as not left as found. On 2026-11-21 the host that answered was left as found: every holder ended, the probe's temporary folder
deleted, and `/tmp/aicc-<uid>`, which was not there before, not there after; nothing was
made on the other. The probe is `helper/probes/p3-p6-linux.cjs`.

Remote step 1 (2.1.3-beta.17, plan sections A1 and A2) ships off
by default, behind a Settings switch, before P1 and P2 run. P1 (the status line through the
helper) needs a status frame on the session's one stream, which beta.18 adds (S26: the helper's
status mode and the `status` capability, section 3.1; routed to the tab's strip, section 3.2);
P1 still gates any default, and beside it a second gate: the account label, the per-model
weekly buckets and extra usage reach a helper tab before any default. From 2.1.3-beta.19
(section 3) a helper tab's status line names its account and, where this computer holds that
account, shows the per-model weekly buckets and extra usage. At every start of the tab, launch or attach, the app reads one
field of the host's ~/.claude.json (oauthAccount.emailAddress) through the helper's field mode,
never the file, and passes it through the account label's display gate; the buckets and extra
usage are this computer's own usage reading of that account (the Account usage page's figure),
never the host's, through the usage source the provider package hands
(ProviderRemoteLaunch.accountUsage), so the helper still reads no credential and calls no
network. For an account this computer does not hold, none named, or a held account with no
current reading (a stale one counts as none), the strip says not available. A usage read on the
host with its token is not built. P1 on Ubuntu 24.04
(the 2.1.3-beta.18 host line, section 3.2): the strip's first value came before Claude Code's
ready prompt in all five runs (4 to 210 ms before it in the four timed). P1 on Rocky Linux 10.2
(x86-64) (2.1.3-beta.19 section 1.2's host line, SSH Persistent through the holder, Claude Code
2.1.332): the first status update (the account label, read at launch) came before the ready
prompt in all four runs, 953 to 2,781 ms before it, and the first with Claude Code's own values
from 196 ms before it to 8 ms after it. On the owner's Raspberry Pi 5 (arm64) (the same
section's Pi line, four runs): 3,429 to 4,621 ms before it, and Claude Code's own values 250 to
470 ms after it. P2 (saved passwords through
askpass) gates password hosts; step 1 takes key sign-in only, so a config with a saved password
keeps the usual SSH path. (As built in 2.1.3-beta.26: password hosts take the
app's askpass, not the in-process SSH library; see the P2 result's as-built note below.) Decided for step 1: a session's terminal and the helper's messages
ride ONE `ssh -T` exec per session, the helper's `bridge` mode (`bridge --store
~/.aicc/<did>/store --session <sid>`), which copies the holder's section 15 connection to ssh's
pipes byte for byte: no `ssh -tt` terminal and no `serve` side channel, so remote sessions take
the local holders' one code path and no ConPTY sits on the remote terminal (protocol change 16;
component row 3). S24, the helper half (A1): `aicc-helper bridge` (macOS and Linux) carries one
holder connection over an `ssh -T` exec's standard input and output, byte for byte, and never
reads a frame; the Windows installer carries the static Linux helpers
(`resources/helper/linux-x64/aicc-helper`, and from 2.1.3-beta.19
`resources/helper/linux-arm64/aicc-helper`, built natively on GitHub's arm64 runner) and
`resources/helper/manifest.json` (`{v:1, files:[{path, version, sha256}, {path, version,
sha256}]}`, the x86-64 file first), written before packaging and listing the Linux helpers
only, because electron-builder signs `aicc-helper.exe` in the package. S24, the app half (A2;
Windows app, Linux x86-64 hosts and, from 2.1.3-beta.19, arm64 (aarch64) hosts, picked by a
fixed table on `uname -m`, key sign-in): a machine is added once on Machines from a saved SSH
config: a question naming the file, its size and SHA-256; the file uploaded on standard input
into ~/.aicc/<did>; its SHA-256 there compared with the installer's manifest; version and
self-test; a record of OS, architecture, home, login shell, the CLI's path and the PATH from one
-il lookup, the helper's version and hash, and the last check; Check and Remove. S25's first
session kind (off by default): a tab whose saved config's Connection is SSH (detachable: false),
key sign-in, no post-connect command, no container, to an added and checked Linux machine
holding this build's helper, runs through a holder there: hold --detach by one exec, then the
bridge on one ssh -T exec per session whose pipes carry the holder's frames; the CLI starts
through the host's login shell (<shell> -il -c exec "$0" "$@" <claude> <args>, D8). A dropped
link attaches again from the last byte seen with the replay (section 11's back-off, within the
2-minute away clock); a closed tab or a quit sends term.end, once more on a new link if the old
one dropped as it closed. remote-helper-e2e run 45337753429: 20,000 lines printed while the
bridge was stopped came back once each. Not through the helper yet: the status line and usage,
the Agent Canvas, the browser and the Conductor's other tools, hook events, image paste. With
the switch off no SSH tab reads or writes anything of remote step 1: a tab's start asks for the
machine records and the manifest only once the switch is saved on. The Machines page on Windows
shows its Linux machines section with the switch on or off, and reads the manifest, the Linux
helper and the records when it is opened (the first read makes the records file with this
install's id). A machine holding another session
helper than the app's reads not checked on its card, and its new tabs take the usual SSH path,
until Check installs the app's helper (from 2.1.3-beta.19 a tab whose session the helper keeps
there starts nothing and names that step instead). 2.1.3-beta.18 section 2: the launch
of such a tab comes from the tab's provider package (SessionProvider.remoteLaunch,
providers/types.ts ProviderRemoteLaunch: hostReads, then launch giving the program, arguments,
the CLI's own variables, the session's files and the status and hook keep-lists), asked through
the registry by the tab's provider id; core keeps ssh, the upload, routing, frames, the login
shell's -il wrapper, the host account's variables, LANG, TERM and COLORFGBG, and names no CLI
flag or variable. The launch is the same, byte for byte (13,000-row characterisation against
d0be048e).

S25's second session kind (2.1.3-beta.19 section 1.2): an SSH Persistent tab
goes through the holder, kept until it is ended (hold --until-ended). The route admits it only
when the machine's last Check read logind as not cleaning up at logout and the tab is not under
tmux (its own last start on the usual path, a restored tab with no mark, a registry tmux entry,
or an open usual-path tab). The saved record's remoteVia: helper marks it; a marked tab never
takes the usual path. Close, quit and update let it go (term.detach); End sends term.end over
its own link. A start's hold exit 3 plus list mode attaches to a launched until-ended holder and
launches nothing; one still waiting for its launch, and a clock holder, are ended first. A hold
whose record is of the other kind than asked is ended at once. List mode at start-up and on the
Machines page lists kept sessions with Re-attach and End, and removes folders whose holder is
gone (6.3). A Check's sweep removes the earlier helper folders only while the store holds no
holder's record (from 2.1.3-beta.24: each earlier folder that no held
session's own files name, and the Check's answer names what it removed and kept). The tab's
first attach to its holder, launched or kept, arms its Session
Watchdog (the fix round after the host line).

Beta.18 (plan section 3.1): the helper gains a status mode
(`aicc-helper status`, a CLI's status line command) and a `status` capability: the holder keeps
the newest status in one slot and sends it as `status` to each app connection that acked it, at
most 10 a second, so a tab through the helper can have a status line (P1 still gates any
default). A launch may declare the hook kinds its session takes (`hookKinds`, at most 16), so
another CLI's hook events can go through its holder (S12's remaining step, section 5); the hook
and status modes read their store and session from `AICC_HELPER_STORE` and
`AICC_HELPER_SESSION` when the command line leaves them out.

2.1.3-beta.18 section 3.2 carries them, together and still off by default:
a tab through the helper gets its status line (its CLI's status line command is the helper's
status mode, which posts `status.set` to the holder; the holder sends the newest as a `status`
frame on the tab's one stream to its connection, which acks `status`), its hook events (the
hook mode; `event` frames; the connection acks `hooks`) and the Conductor's tools (the relay;
`mcp` frames; the connection acks `mcp` while the app serves its tools; each stream is served
as the tab's session with no credential): S27's tools half. Its own files go into
`~/.aicc/<did>/sessions/<sid>/` before its launch (the provider package's `files`: Claude
Code's settings.json and, while the app serves its tools, mcp.json; the host's settings files
are read first, as data, so the session keeps the host's own hooks before the app's; the
user's own file is read as Claude Code reads it, a link followed) and go at its end or at the
next Check. Each status and hook payload is cut to the provider's keep-list; a remote path in
it is display text, never handed to the transcript binder or the usage sink.

2.1.3-beta.18 section 4 (seam audit S3; component rows 3 and 14): the five
input doors (Watchdog retry, prompt button, image, canvas marker, Ask hand-off) type through the
run screen of the session's own provider (SessionRunScreen's retry, prompt, marker, image and ask
members); Claude Code's typing rules moved into the Claude Code package unchanged; a provider
with no member for a door takes nothing there; codexRunScreen is gone.

2.1.3-beta.19 section 6.2 (component rows 3 and 14): a held terminal's lone
Enter typed while it was detached waits behind the frame before it at the attach again only
when the run's provider's run screen declares that wait (SessionRunScreen.heldEnterWaitMs;
Claude Code's and Codex's declare 300 ms, PROMPT_ENTER_DELAY_MS). HelperPty is told the
provider whose CLI it runs (the manager's agent sessions and take-overs, a remote tab from its
launch plan) and asks the registry; a plain terminal and a provider that declares none send
what was queued at once.

2.1.3-beta.19 section 2 (seam audit S1's local half and S2; component rows 3
and 14): a local session of a provider whose CLI is the terminal's own program starts by its
package's local launch group (SessionProvider.localLaunch). The Codex package holds the launch
the PTY manager's direct branch held, moved unchanged; the PTY manager names no provider,
starts any provider whose package has the group and refuses one with none, and its rows keep
Claude Code's shell launch alone until the local cutover. What the app makes around a local
session and drops when it ends is each package's lifecycle object (SessionProvider.lifecycle:
bind, the account a take-over asks for, take over, serve while not shown, unbind, describe);
the take-over, the serving, the teardown's first part and the description ask the session's
provider's object, never its name or launch style. The teardown's telemetry and registration
parts stay core's, with the records they clean, until the local cutover.

P7 result (2026-11-15, Windows test machine, the skeleton holder from #685 and a silent
install of 2.1.3-beta.4): yes. A detached holder is not in a job object, and it and its
console child survive the app process tree being ended and the installer running; a
new process re-attaches, types, and replays from an offset. One condition: the helper
must run from a per-user folder outside the install folder, because the installer
removes the install folder's files (run from there, the holder survived but its program
file was gone, so nothing could attach again). Local sessions through the holder (S6)
are unblocked on Windows on that condition.

P16 result (2026-11-18, Windows test machine, Defender real-time protection on as
shipped, the signed helper of 2.1.3-beta.7 from its per-user copy, the same file as in
the published installer): pass, on the pass line as the plan wrote it, which counts the
CPU of the hook chain's own processes. Claude Code 2.1.296 starts a command hook through
Git for Windows: `bin\bash.exe -c "<command>"` starts `usr\bin\bash.exe`, which starts
the command, and the launcher gets a console of its own, so one event is four
processes. `aicc-helper list` behind that launcher, standing in for one hook event (all
a hook mode does but send one frame), ran 350 times (300 at 2 a second, 50 back to back)
with no failure: p95 wall time 36.4 ms, longest 41.8 ms, mean CPU 29.1 ms per event,
against a pass line of 150 ms, 750 ms and 50 ms set before measuring (nine earlier full
runs gave the same picture). The helper is about 3 ms of that CPU; Git Bash and its
console host are the rest. Outside the chain, per event and net of idle, Defender's own
process used 20.1 ms, the program starting the launcher 0.7 ms and the holder 0.1 ms,
which with the chain is already 50.0 ms; counted from the processors' idle cycles, the
whole machine spent 57.2 ms per event (55.2 to 55.9 ms in the three runs before), the
probe's own process (3.2 ms, the starter's 0.7 ms among it) included. So the chain
passes the CPU line, and an event costs this machine about 53 to 57 ms of CPU in all.
Defender had already scanned the helper before the measured runs (here, as for a held
session, the holder started from the same file first); a fresh copy in a new folder took
112 ms on its first start, and a first start of a new version's bytes, which every
update brings, was not measured. The stand-in is `list`, not the hook mode. Today's HTTP
hook, for reference, taken as the gateway takes it (a new connection for each POST, the
token checked, the body parsed; not what the gateway then does with the event), takes
about 1.0 ms of wall time and 1.5 ms of CPU per POST, client and server. One fast
desktop CPU was measured (`helper/probes/p16-windows-hook-cost.ps1`). Hooks through the
holder (S12) are unblocked on the machine measured; the hook command must be written for
Git Bash (forward slashes, quoted paths).

P18 result (2026-11-19, Windows test machine, Claude Code 2.1.328 and Codex 0.157.1, each
with no account signed in and no API key, in a fresh environment whose home, app data and
config folders were in the probe's own temporary folder): pass for both, on the line the
beta 10 plan wrote before measuring, in two measured runs (the second with the script as of
e7bcfcd6, after review fixes that change neither what it measures nor its verdict on these
runs). Each CLI's own add command (`claude mcp add --scope user`, `codex mcp add`) stored
the program's path as given, a path with a space included, and each CLI started the program
as its own direct child: no shell between them, the path and arguments as given, its input,
output and error output as pipes, and the CLI's working folder as its own. Each start also
made a console host for the program (a console of its own; whether it has a window was not
checked), as P16 found for a hook's launcher. In 8 of 8 runs per CLI (in each measured run,
three from a folder with no space in its path and one with), the stand-in answered its
first request 19 to 25 ms after node's clock started in it (its load before that is not
counted; 185 to 198 ms after Claude Code started, 157 to 296 ms after Codex did), against a
line of 5 s. Claude Code sends `server/discover` before `initialize` (the stand-in refused
it as unknown, and Claude Code went on); Codex sends `initialize` first, and in the two
check runs before the measured ones it began its turn within a second while `initialize`
was still unanswered. The two end the program differently. At a normal end Claude Code
closes the program's input and the program ends itself, 9 to 20 ms before the CLI exits; at
Codex's end the program is ended without end of input (none seen in 8 of 8 runs; exit
status 1, as a forced end gives, in the 7 whose end the process trace caught; which process
ended it was not recorded). With the CLI ended from outside (Stop-Process on the CLI alone,
while the stand-in held its first request), another process ended the program within 2 s
for both (exit status 0, no end of input seen, in each measured run). That fits a job
object that ends its processes when the CLI goes, which was not checked directly, since the
probe's own SSH session runs in a job. In 20 of 20 runs, nothing of the run (CLI, program
or console host) was still running 2 s after the CLI's end. Claude Code passes the program
its whole environment and adds its own variables; Codex passed only 17 of the variables it
was given (APPDATA, COMSPEC, LOCALAPPDATA, PATH, PATHEXT, PROGRAMDATA, PROGRAMFILES,
PROGRAMFILES(X86), PROGRAMW6432, SYSTEMDRIVE, SYSTEMROOT, TEMP, TMP, USERDOMAIN, USERNAME,
USERPROFILE, WINDIR), without HOME or CODEX_HOME, so the relay must take what it needs from
its command line, as `--store` and `--session` do. For S15: the relay can be a plain
program the CLI starts by its full path; it cannot count on end of input to send
`mcp.close` (only Claude Code's normal end gives one), so the holder takes a relay
connection that drops as a closed stream; and each relay has a console host of its own
while it runs. Limits: the stand-in is a node script, not the helper; Claude Code was
measured through its connection check (`claude mcp list`) and Codex through a `codex exec`
whose turn a local model stand-in refused, not through an interactive session; one machine.
The probe is `helper/probes/p18-windows-tool-server-start.ps1`. The check of a real tool
call through the relay, with signed-in CLIs, is owed at the step that wires it.

P19 result (2026-11-19, Claude Code 2.1.328 and Codex 0.157.1, each with no account and a
made-up key, pointed at a stand-in model on a loopback port that streams one reply of 300
lines, in a fresh environment, on a terminal of 120 by 40; the Windows test machine, build
22621, on node-pty's bundled ConPTY and on the system's; GitHub's windows-2025 (build
26100, both ConPTYs), macos-latest and ubuntu-latest runners in CI run 44533910780; 3 runs
per state): REPAINTS for both CLIs on all three systems, on the line the beta 11 plan
wrote before measuring. At every state each CLI reached (its first screen with no account,
its ready prompt, the middle of its reply, after the reply), and every state was reached
in 3 of 3 runs, a terminal fed only the last 64 KiB of the output (or its second half when
there was less), cut at a byte, showed the same rows as one fed everything after a nudge:
the PTY one row shorter, then back 300 ms later. In every run they were already equal at
the first sample, 250 ms after the size was back. Before any resize the rows differed (1
to 32 of the 40) at every state but these, where they were already equal and the nudge had
nothing to put right: Claude Code after its reply (on every system), Codex's first screen
on macOS and Linux, and Claude Code in the middle of its reply under the system ConPTY (in
3 of 3 runs on the test machine, 2 of 3 on the runner). Claude Code's whole output stayed
under 64 KiB at every state but after its reply on macOS and Linux, so its replays were the
second half of the output. A same-size resize, what the app
sends after an attach today, is not enough on the bundled ConPTY, macOS or Linux: at a
still screen the CLI wrote nothing after it, and it matched only where nothing was needed.
On the system ConPTY it is enough at every state, on both builds: the console host built
into Windows draws the whole screen again on any resize. Both CLIs draw their session on
the alternate screen (Claude Code from its prompt on, Codex from its first screen), and
the switch comes before the cut, so the re-attached terminal stayed on the normal screen
with the right rows, on every system but the test machine's system ConPTY, whose console
host passes no alternate screen through (the runner's build 26100 does). The default
shell, a row with no verdict, showed the same rows before any resize, but 30 to 49 of its
last 200 lines differed: lines the cut lost stay lost. What it means, as the plan fixed
before measuring: a mid-stream re-attach can rely on the CLI's own repaint after a nudge,
on every system measured; the holder's screen is for the readers; the nudge and the
"output is missing" notice are planned for beta 12 in `helper-pty.ts`, and no repaint
message is added to the protocol. The step that plans the nudge also decides how the
re-attached terminal gets back to the screen the CLI is on. Not measured: the holder's own
PTY code (it makes the same system calls; on Windows a session's launch field picks the
ConPTY), the app's real attach path, a signed-in account's screens, Codex with its
background server on Windows and macOS (the counted runs gave it `--no-daemon`: 0.157.1
refuses that server in an elevated session, which the test machine's SSH session and the
Windows runner are, and on macOS the server's socket path under the runner's temporary
folder is too long; the earlier dispatch on 0c49af32, run 44532520348, ran Codex with its
server on ubuntu-latest and read REPAINTS there too, 3 of 3 at every state), and any size
but 120 by 40. The probe is `helper/probes/p19-record.cjs`.
A shell at its prompt, which P19 gave no verdict, is what the nudge moves (2.1.3-beta.13, plan
section A4): the console built into Windows, one row shorter, drops its top
row, so the tab loses a row and the shell writes a row low; on that console the redraw is now one
resize at the tab's own size, which P19 found enough there.

P19, second run (2026-11-19 to 20, plan 2.1.3-beta.12 A2; the question is P19's own, so it has
no number of its own). Claude Code 2.1.328, Codex 0.157.1 and Codex 0.170.0, with no account
and the same stand-in model, at 120 by 40; CI runs 44636688885 (Codex 0.157.1) and 44636706580
(Codex 0.170.0) on windows-2025 (both ConPTYs), macos-latest and ubuntu-latest, and one reading
per version on the Windows test machine, build 22621, on both ConPTYs; 3 runs per state. The
decision lines were fixed before measuring and are in the probe's header. The modes, as
xterm.js reports them for each pane, two seconds after the nudge (KEPT when the panes agree in
3 of 3 runs at every state reached, LOST when they differ in 2 of 3 or more at some state). On
Linux, macOS, the Windows runner (both ConPTYs) and the test machine's bundled ConPTY: Claude
Code LOSES the screen in use, bracketed paste and focus reporting, and KEEPS mouse reporting
(it sets it again when it redraws) and the rest; Codex, both versions, LOSES the screen in use,
bracketed paste, mouse reporting and focus reporting, and KEEPS the rest. The rest is
application cursor keys, application keypad, insert, origin, reverse wraparound and
synchronized output (off throughout) and wraparound (on). On the test machine's system
ConPTY, which passes no alternate screen through, the screen in use reads KEPT for both CLIs
and Codex's focus reporting reads KEPT (pane 1 never has either on there); bracketed paste is
LOST for both, focus reporting LOST for Claude Code, mouse reporting LOST for Codex and KEPT
for Claude Code. Not in xterm.js's
modes, so not measured: the mouse encoding and whether the cursor is shown. What it means, as
fixed before measuring: the screen in use and bracketed paste (both CLIs) and mouse reporting
(Codex) are LOST and the app's terminal acts on them, so they are restored from the holder's
screen in the step that first shows an agent session again from the middle (S16's second
half), and `screen.read` carries them from the holder screen's step on; focus reporting is
LOST and not in that step's list of modes, so that step decides it; nothing changes in the
re-attach fix. Codex 0.170.0's rows: REPAINTS on Linux, macOS and both Windows ConPTYs, on the
runner and on the test machine, 3 of 3 at its first screen, its ready prompt, the middle and
the end of the long reply and the end of a short one; a same-size resize was enough at every
state on the system ConPTY and at none elsewhere; Codex 0.157.1 and Claude Code read REPAINTS
again. Console hosts, counted 1, 2, 5, 10, 30 and 60 s after node-pty reported the program's
exit, before anything was stopped: on the system ConPTY, STAYS. The pseudo console's
conhost.exe, a child of the process that opened the PTY, was still running at 60 s in 21 of 22
runs in each runner dispatch and in 22 of 23 and 13 of 14 runs on the test machine, though
node-pty's kill ran right after each exit; the one run without one in each was the only run
whose program the kill ended. On the bundled ConPTY, ENDS BY ITSELF (no host of the probe's at
any time). The app gives the system ConPTY to Claude Code sessions and plain terminals, so a
session that ended there by itself left its console host running until the app quit (5 of 5
on the published beta.13). The cause is in node-pty 1.2.0-beta.15 (`src/win/conpty.cc`): its
exit thread drops the pseudoconsole, unclosed, when the program exits, so the kill after it
closes nothing. From 2.1.3-beta.14 the app ends that host through the helper's
`end-console-host` mode once node-pty reports the exit (protocol 15, "A
terminal's console host after its program has ended"). Codex started with its background server
(no `--no-daemon`) in the test machine's elevated SSH session: 0.157.1 FAILS on both ConPTYs,
printing "Error: start the Windows daemon from a non-elevated terminal; shared clients must
not inherit administrator privileges" and exiting with code 1 before its composer; 0.170.0
RUNS A TURN on both and leaves no server process. What a Codex tab does when the app itself
runs elevated is sized for beta 13. The hint rows (the row under Codex's
footer; a left arrow, a warning sign and a middle dot are written here as `<left arrow>`,
`<warning sign>` and `.`): for 0.170.0 all four RECORDED: its ready row is `<left arrow> for
agents . ? for shortcuts` (the agents form is drawn by default), the queue hint `tab to queue
message` while a draft waits during a turn, `<left arrow> for agents . f6 for shortcuts` with
the shortcuts key rebound, and `<warning sign> 1 warning . f2 to view` at the right of the row
with a tool server that cannot start. For 0.157.1 the queue hint, the rebound row (`f6 for
shortcuts`) and the warning were RECORDED and the agents form NOT REACHED (60 s waited on every
system; 0.157.1 draws no agents form). From the first prompt sent on, both versions also draw
`<warning sign> 1 warning . f2 to view` at the right of the hint row, in every launch that
sends one (what it warns of was not read), and Codex 0.170.0 adds the thread's title to its
footer, which wraps to a second row when its working folder and title do not fit in the 120
columns (in these runs on macOS and Windows, whose temporary folders are longer than Linux's;
not on Linux). The screen corpus gains 33 recordings from these runs (each under 256 KiB,
2,972,596 bytes of recordings in all, under 3 MiB; none cut): Codex 0.170.0's ready, mid-reply and
after-reply on all four systems; each hint row reached, of both versions, on the bundled
ConPTY and macOS; Codex 0.157.1's mid-reply and after-reply on three systems and its mid-reply
on Linux. The mid-reply and hint row recordings are record only (to 300 ms after the mark).
As these runs left the corpus, Codex's screen reader read all 33 unrecognised: it took one row
under the footer, exactly `? for shortcuts`, and each of them ends in another row. No mid-reply
or queue-hint screen holds an `esc to interrupt` row, the reader's only sign of busy: Codex drew
its working row once, right after Enter, and not while the reply streamed. The reader fix in the
same beta (plan 2.1.3-beta.12 C3) reads 12 of the 33; the other 21, a footer
wrapped onto two rows (8) or a warning count at the right of the hint row (13), still read
unrecognised and are listed in the corpus test as known misreads. Since 2.1.3-beta.17 C7
the reader takes the warning count as well, and since 2.1.3-beta.19 section
4 the footer wrapped onto two rows as recorded; the corpus test now lists 2
known misreads: Codex 0.157.1's and Codex 0.170.0's macOS mid-reply, which read ready (#370).
Not measured: a signed-in account's
screens (whether a real model gives the warning, or a hint row A2 could not reach without an
account), the holder's own PTY code, the app's real attach path, any size but 120 by 40.

P20 result (2026-11-21, plan 2.1.3-beta.13 C1, the Windows test machine, build 22621, on
node-pty's bundled ConPTY; Claude Code 2.1.328, Codex 0.157.1 and Codex 0.171.0, the newest
tested release; each with no account and a made-up key, in a fresh environment, pointed at a
stand-in model on a loopback port that answers a turn with a tool call reading a file in the
run's folder; 3 runs per case, the runs of a case side by side). The decision lines were fixed
before measuring and are in the probe's header. (a) Both CLIs RUN THE TOOL whatever the hook
endpoint does. Claude Code's http PreToolUse, in the entry the app writes: a refused
connection, a 401 and a 404 (what the gateway answers a session it does not know) each cost
0.1 to 0.2 s, as the control's 200 `{}` does, and the session's terminal shows
"PreToolUse:Read hook failed" with "HTTP 404 from <the hook URL>" ("HTTP 401", and "HTTP
undefined" for the refused connection) at the tool call. An endpoint that never answers holds
the tool call 600 s (599,994 to 599,997 ms in 3 of 3 runs: Claude Code's own limit, since the
app gives the hook no timeout), then the tool runs, and no line names the hook. Codex, both
versions, through the app's forwarder: the tool runs 0.3 to 0.4 s after the call in every
case, as in the control, and nothing on screen says a hook failed; the forwarder delivered
SessionStart, UserPromptSubmit, PreToolUse, PostToolUse and Stop with the session's token.
Against an endpoint that never answers, every request was closed 15 to 473 ms after it came,
before the forwarder's own 2 s limit. That is the probe ending the run, not Codex: in every
run the five requests closed within 12 ms of each other and 546 to 565 ms before the CLI's
exit, whatever the time since the turn's Stop event (15 to 148 ms), and the probe ends a run
with two Ctrl+C 500 ms apart (the time of the first was not recorded). How long a request that
is never answered is held while the session goes on was not measured; the forwarder's own
limit is 2 s and the hook's timeout 10 s. What it means, as fixed before measuring: after an
update, a held Claude Code
session's PreToolUse on the gateway loses only the event, so step 2 of S16's second half (the
hook mode) is a default, not a gate on step 4; its cost until then is the "hook failed" lines,
one per tool call; a gateway that hangs stalls each tool call 10 minutes (recorded, no gate);
Codex is as S16's list expected (its hooks are asynchronous, item 4 there). (b) Claude Code READS ONCE, both files. With the
PreToolUse URL changed in its `--settings` file (a temporary file renamed over it, as the app
writes it), the next turn's hook reached the old URL in 3 of 3 runs, about 3.8 s after the
change, and nothing was shown. With its tool server ended and its `--mcp-config` naming
another, `/mcp` and Reconnect started the old one again in 3 of 3 runs ("Reconnected to
conductor."), and nothing started a server before `/mcp` in the 5 s waited. So a take-over
cannot give a running Claude Code a new gateway port or secret through its settings file:
PreToolUse reaches a new run through the hook mode (step 2), or only while the new gateway has
the old port and takes the session's old secret again (the second way in item 3 of S16's
list); and the relay command a
session starts with must stay valid for the CLI's life, as S15 built it (it names the store and
the session, not the app run). (c) Claude Code LISTS AGAIN: `tools/list` came 1 to 4 ms after
the notification, and the next turn named the added tool, in 3 of 3 runs. Codex, both
versions, DOES NOT LIST AGAIN: no `tools/list` after the notification, and the next turn named
only the first tool, in 3 of 3 runs each. So step 6 sends `notifications/tools/list_changed`
to Claude Code only; a held Codex session keeps the tool list it started with until it starts
again. The app answers no permission today (the parity table), so S16 needs no protocol
change 3. Not measured: a signed-in account and a real model, the app's own gateway and launch
path (the probe writes the same entries), a settings file written in place, Claude Code's other
hook events, macOS and Linux, Codex below 0.157.1 (the tested range starts at 0.153.4). The
probe is `helper/probes/p20-probe.cjs`.

S16 steps 5 and 6 (2.1.3-beta.17, plan section B1), Windows, behind the
agent sessions' setting. The start after an update keeps each recorded session whose provider's
take-over is wired (Claude Code and Codex), whose holder's record is in the store and whose tab
is in the saved file, for that tab, and a keeper stops its away clock while the session waits
for it: up to 5 minutes from the start, except as B1c below sets out for a tab Resume restored.
The restored tab's launch is replaced by a take-over (pty-manager.ts, one entry;
launch-bindings.ts takeOverKeptLaunch): nothing is spawned, written into a file the CLI reads
once, or typed. The holder's terminal is attached as a plain take-over's is, with its hook
events and tool streams on from the attach. The launch's bindings are made again: a tool host
record with no credential; for Claude Code the status line URL file (only where the launch wrote
one), the account capture and registrations, and the transcript bind by the saved conversation
from the recorded launch folder; for Codex, only on the account the tab's launch is prepared on,
its hook.json rewritten in the kept folder with this run's port and a new token, the lease, the
pane and live-only colour answers, and the telemetry by the saved conversation id, or, for a
session started through the resume list, by its pick file, which an update that keeps the
session keeps with its folder: the release records the file, the folder's
identity as made and the decision read last, the take-over binds them as the launch did, seeded
with the conversation the session is on, so the list's next decision is read, and the folder
goes with the session's other files once it is kept no longer. An update from 2.1.3-beta.16
still removes it at the release. Step 6 sends `notifications/tools/list_changed` on a given-back
stream for Claude Code only, per P20 (c). Any other recorded session is ended at the start as
before. Step 7 (macOS and Linux, P8) is not built.

B1c: a restored tab not on screen starts, and takes its session over, only
when it is shown. The renderer says which tabs Resume restored (pty:tabsRestored) and which tab
is shown (pty:tabShown), so the 5-minute limit stops from Resume until the tab is shown, and a
closed tab ends its session at once. The start empties the session's status line address file,
which names the last run's address and credential, until the take-over writes it again. B1d:
while a restored tab is not shown, the session kept for it is served its
Conductor tool calls from 3 s after Resume. The launch bindings make the tool host's record with
no credential, and the review and canvas registrations from the tab's configured folder, which
pty:tabsRestored now carries. A keeper that acks mcp is given the kept tool streams. A Codex
session's hook file is written again with a new token, and no transcript is claimed before the
take-over. A kept session whose CLI ends by itself is ended with its record, and its tab
resumes by itself.

B1e: from the serving's wait after Resume, the keeper of a Claude Code
session kept for its restored tab acks `hooks`, served or not, so its hook events reach the tab
at once; the take-over goes on from the last `seq` that keeper took. While a session waits for
its tab's take-over, no transcript is bound from its hook events or its status line
(routeHookTranscriptPath, keptForItsTab). A Codex session's serving token is kept through the
kill before its take-over and replaced by the take-over's own, so the Hooks gateway keeps the
tab's hook record; any other end drops it.

At an update the app lets go of each connection that takes hook events with `term.detach` and
waits for the answer (B1f), so a Claude Code session's hook events made after
the let-go reach the next start. A Codex session's made from the let-go until the next run
writes its hook file again were lost (P20 (a)). From 2.1.3-beta.18 (S12's remaining step, plan
section 5), a held Codex session's launch names the helper's hook mode in its environment
(AICC_HELPER_PATH, AICC_HELPER_STORE, AICC_HELPER_SESSION) and declares Codex's six kinds
(`hookKinds`). Its forwarder runs the hook mode, and its events wait in its holder and reach the
take-over. The release marks the kept record (`hooks: "holder"`). A session kept by
2.1.3-beta.17 or earlier has no mark and still has its hook file written again at the take-over;
that branch is deleted one beta later. With this, S12's app half is done. The
first update into 2.1.3-beta.17 still has the Claude Code window, because the old app does the
let-go. The holder's hook queue (256 events or 2 MiB, the oldest dropped first) now holds only
what a session makes while no app takes its hook events: from the old app's exit until 3 s
after Resume.

P21 result (2026-11-22, plan 2.1.3-beta.14 C6, the Windows test machine, build 22621, with the
`helper-windows` artifact of Helper run 45032133403 on 0e2d6f98, whose `aicc-helper.exe` has
SHA-256 51a33a39f8d4d046445081e3f4c93736a82e65048ef10ec0565e6c1529fb5b36). The decision lines
were fixed before measuring and are in the probe's header. From the SSH session (session 0,
elevated): FAILS CLEANLY. In 3 of 3 runs the mode exited 3 in 13 to 61 ms with "no desktop to
capture: this process runs on a window station no display shows (`Service-0x0-...$`): a service
or an SSH session", printed nothing on stdout and left no file. In that session Windows lists no
attached display mode (EnumDisplaySettings), yet still gives one display of 1024 by 768 at 96 DPI
(EnumDisplayMonitors and GetDpiForMonitor), so the window station check is what stops the run, not
the display list. From the console session: CANNOT MEASURE. Nobody was signed in on the test
machine's console: `quser` listed no user and LogonUI ran in session 1. Its auto sign-in is set
(AutoAdminLogon 1, user User) with no DefaultPassword value under the Winlogon key (a password
kept as an LSA secret was not read, so why it did not sign in is not known), and Winlogon's last
sign-in notice is from 2026-10-30, so the start of 2026-11-18 signed nobody in. The probe's scheduled task,
which runs only while its user is signed in, was registered and started and did not run (0x00041303,
"the task has not run"); it was removed, and nobody was signed in by hand. So the console runs'
time, sizes, DPI and pixels and the second scale were not measured, and mixed scaling was not
measured (the machine has one display). What it means, as fixed before measuring: no verdict for
the console session, so the console half was taken again, on the GitHub Windows runner (next
paragraph); the SSH half needs nothing. The machine was left as found (no task,
no file, its scale and name lookups as they were). The probe is `helper/probes/p21-capture.cjs`
with `p21-windows.ps1`.

P21 console result (2026-11-23, plan 2.1.3-beta.15 B5, the `probe-p21` job of ci.yml on the
GitHub Windows runner, CI run 45091643024, with the helper that job built in release from the
same commit). The decision lines are the probe's header's. The runner is Windows Server 2025
(10.0.26100, image windows-2025-vs2026 20261116.315.1); the reading is from the runner's own
session (session 2, elevated; whether it is the machine's console session was not read).
CAPTURES: in 3 of 3 runs the mode exited 0 in 50 to 62 ms and wrote the one display Windows
listed, 1024 by 768 at 100%, as a picture that is not all black; LogonUI did not run in the
session. The SSH half was not run there (`P21 SSH: NOT RUN`); the test machine's FAILS CLEANLY
of 2026-11-22 stands. Not measured: a signed-in user's session that is not elevated (the case
Snap runs in), Windows 11, a second scale, mixed scaling, more than one display, any size but
1024 by 768. The probe is `helper/probes/p21-capture.cjs` with `p21-windows.ps1`; the job is
`probe-p21` in `.github/workflows/ci.yml`.

P21 basic-user reading (2026-11-23, plan 2.1.3-beta.16 A1, the `snap-e2e` job of ci.yml on the
GitHub Windows runner, CI run 45264100584 on 5b5ab894, with the helper that job built in
release). From `runas /trustlevel:0x20000` (the Basic User level), the token held the
Administrators group for deny only, at the High mandatory level (`whoami /groups`). CAPTURES:
the mode exited 0 and wrote the one display Windows listed, 1024 by 768 at 100%, its size and
header matching its line. Two earlier dispatches of the same step (45260050397, 45263269386)
also captured, but are not counted: two faults in the step, since fixed, kept their exit status
or token from being read. Not measured: a session at the Medium level, where a signed-in user
who is not elevated runs (runas's Basic User level did not lower the level on the runner),
Windows 11, a second scale, mixed scaling, more than one display. The owner's first press of
the new Snap is the first reading at that level, and the previous Snap takes any failed press.
The step is `scripts/ci/snap-basic-user.mjs`.

P21 in the app (2026-11-23, plan 2.1.3-beta.16 A1, snap-e2e run 45273010875 on the GitHub
Windows runner, windows-2025, one 1024 by 768 display at 100%):

- the app's new Snap ran the mode with its 2 s bound in 13 presses (3 each of a rectangle, the
  whole screen and Escape, 1 with no choice saved, 3 in D7 with a helper that is not there);
  the helper took 66 to 153 ms in the 9 runs whose times were recorded;
- the overlay was on screen 307 to 464 ms after the press;
- a capture from a token with the Administrators group for deny only (runas
  /trustlevel:0x20000), still at the High mandatory level, CAPTURES in 362 ms.

Not measured: a Medium-level (not elevated) signed-in session, Windows 11, a second scale, more
than one display.

P11 result (2026-11-23, plan 2.1.3-beta.16 X1; the Windows test machine,
build 22621, on node-pty's bundled ConPTY, as the app gives a local session's PTY; Claude Code
2.1.330, and Codex 0.157.1 started with gpt-5.5, the model the app's Codex tab there starts
with; each with no account and a made-up key, in a fresh environment whose home, app data and
config folders were in the probe's own temporary folder, pointed at a stand-in model on a
loopback port that records whether the turn carries an image and which picture it is). The
decision lines were fixed before measuring and are in the probe's header. The picture was a 96
by 64 JPEG named as Snap names one, in the shape of the app's default screenshots folder
(`AI Code Conductor\resources\screenshots` under the run's local app data, a path with
spaces). For both CLIs, the path as a bracketed paste, then a space and a sentence 1.5 s later,
then Enter 0.7 s after that, ATTACHES: in 3 of 3 runs the turn carried the probe's picture, the
same bytes; each CLI showed "[Image #1]" in its prompt before the sentence was typed, and the
turn's text held the placeholder, not the path. Today's typed form (the sentence and the path
typed as one write, then Enter as its own write) is NOT: in 3 of 3 runs the turn reached the
model with no image and the path as words. Each CLI had asked for bracketed paste in every run.
Recorded once each, with no verdict: a path with no space, and the spaced path in double
quotes, both attached as a paste. What it means, as fixed before measuring: X1.2 is built for
Claude Code (a local Claude Code session gets an image as a bracketed paste of the path, then
the sentence, then Enter); Codex's paste waits for beta.17, since its submit primitive refuses
a control character. P11 does not fail for either CLI on This computer on Windows, so declared
exception 6 is not taken there. Two probe fixes came from a one-run check before the measured
run (Codex's offer of a newer model answered with "Use existing model"; the model name in
Codex's footer, which it writes in capitals, matched in any case). Neither changes a decision
line. The measured runs were two invocations of the same code, one per CLI. Not measured: waits
shorter than 1.5 s and 0.7 s; a session held by the session helper; a path long enough to be
written in slices; macOS and Linux; a remote host (P4); other versions of either CLI. The probe
is `helper/probes/p11-probe.cjs` with `p11-model-stand-in.cjs` (SHA-256 of each read with LF
line ends: e3cbf104113c4f46af357449276c8f6c431f694b15694b870c3dcedba67eaa8b and
58594bda5ceb37617630c1350c0cfbf0bcadb5fac7d0ed5b4bf3f5045e03a5cd; the probe file as of
fec8023d).

C6 reading and build (2026-11-24, plan 2.1.3-beta.17 C6; P11's stand-in,
Codex 0.157.1 with GPT-5.5, the Windows test machine, bundled ConPTY, 120 by 40, no build): with
"[Image #1]" in the composer, Codex's screen reads ready but not empty, so the submit primitive
alone never types the sentence; read past the placeholder it reads ready and empty, and the
sentence typed after it confirms (4 of 4). The placeholder showed 251 to 314 ms after the paste
(8 of 8); Ctrl+U cleared it in about 80 ms and the next turn carried no picture (4 of 4, with
and without the sentence typed); one Backspace left it; an em dash typed after it reached the
turn (3 of 3); the turn carried the same picture (3 of 3). Built on that: a local Codex session
gets a saved image as a bracketed paste of its path, its placeholder read on the screen its
composer rule reads (the holder's for a held session, main's pane otherwise), then the sentence
through the submit primitive read past the placeholder, confirmed, then Enter; what it cannot
paste it takes back with Ctrl+U, only while the composer holds nothing but the paste, and the
renderer types the old line by its Codex rule. Since C9 the image rule reads
Codex's warning count as C7's readers do, so an image goes in as Codex's own paste while the
count shows. Since 2.1.3-beta.18 section 7.5 (snap-e2e run 45582381926, Codex 0.157.1 on GitHub's
Windows Server 2025 runner), Snap pictures of 200 by 120 and 1024 by 768 pressed while the count
shows went from the saved file to Codex's turn in 1.1 to 1.2 s, inside the 5 s wait. Not measured:
a picture larger than 1024 by 768, a held session on the real CLI, macOS and Linux.

Results of the 2.1.3-beta.25 probe pack (plan phase 1, 1 Dec 2026). Each
probe is a script under `helper/probes/` named `b25-<probe>-...`, committed with its question and
decision line in its header before it ran; a fix to a probe's mechanics is its own later commit,
and the probe ran again after it. The lines owed at the end of the pack (PR3, P14 and P13's
keychain unlock line) have scripts committed the same way, before they run. The readings stay
outside the repository.

P2 result (2026-12-01; the Windows 11 test VM's ssh client, OpenSSH_for_Windows_9.5p1, signing
in by password to the Rocky Linux 10 x86-64 test host; `b25-P2-windows-askpass.ps1`): FAIL on its
decision line, for one narrow cause. Started as the app starts it (no console input, no window),
from the user's desktop session, ssh called the askpass once with its password prompt
(`<user>@<host>'s password: `) and the connection opened in 242 ms; an unknown host key reached
the askpass as a prompt of its own (the host-key question), the askpass refused it, nothing was
released, nothing was added to the known-hosts file, and ssh ended with 255 in 52 ms. The cause:
an askpass in a folder whose name holds a non-ASCII letter is never started ("CreateProcessW
failed error:2", then "Permission denied" with no password sent). A space alone, a UNC path
(`\\localhost\C$\...`) and the 8.3 short path of that same non-ASCII folder all opened. Without
SSH_ASKPASS_REQUIRE=force ssh waited on its hidden console until the probe ended it at 40 s.
From the VM's own sshd session (session 0) every ssh.exe stayed alive after its end, with or
without askpass and whether .NET or Node started it (a start through cmd.exe hung, was ended and
kept no readings), so the line was taken in the desktop session, where the app runs. Not measured: a one-time code (the host offers password,
not keyboard-interactive), a jump host and the app's ProxyCommand, a non-ASCII user name itself,
a macOS sshd. The decision line's consequence, fixed before the run, stands: password hosts need
the in-process SSH library (ADR-029's fallback). The readings put the cause in how the Windows
ssh client starts a non-ASCII askpass path, which an askpass path of ASCII letters only (its 8.3
short path, or an ASCII install folder) avoids; taking that route instead is the owner's
decision, open until beta.26's askpass part is built.

As built in 2.1.3-beta.26, on the ASCII-path route, which still awaits the
owner's confirmation (the in-process SSH library stays the fallback if it is not confirmed):
password hosts take the app's askpass, the session helper's own askpass mode. An app folder
whose name has a letter outside ASCII is given to ssh by its 8.3 short name, looked up once at
start-up through cmd.exe by its full path under SystemRoot; where Windows keeps no plain short
name (8.3 names off on that volume), password sign-in and the user's prompts stay off, every
ssh signs in by key as before, and the tab and the Add list say why. Built: a config's saved
password (once per ssh, at ssh's own password prompt for the target's user and host or its
`ssh -G` names, on a host key already known only, not again after a refusal until the user
presses Check or Add or saves another password, and until then that machine's every ssh signs
in by key as before and nothing is asked for it, within an asking window or past it; a machine
whose configs keep a password the app cannot use, different ones, one that does not read or is
too long, is not held back: its saved password is not sent, but its ssh at the user's press
gets the dialogs below, a key's passphrase included); a key's passphrase and a password for a
machine none of whose configs keeps a saved password the app can use, typed by the user in the
app's dialog, asked only for an ssh started while the user is at that machine (Add, Check,
Remove, a tab opened or re-attached; a restored tab is not), shared by ssh asking the same at
once, held in memory for the steps of what the user started
there (to the end of that three-minute window, so one press asks once) and for the run only
when the user ticks Keep, and dropped at once when the machine refuses it; such an ssh keeps the
sign-in methods the user's own ssh configuration names and turns off only keyboard-interactive,
and password sign-in too where no password answer can come to it (the user is not at that machine
and none is held), so it never reaches a prompt nothing answers, which ssh would send empty as a
failed try against the account, and a password question the user cancels or lets time out ends
that ssh before the askpass answers, for the same reason (it fails as "sign-in was cancelled");
an automatic step asks nothing, answers from what is held, and otherwise ends as "sign-in
needed". Every other ssh signs in by key exactly as before, an Add's first connection from a key
config whose machine another config keeps a password for included (a later Check or tab from
that key config takes that saved password, as every config of its user, host and port does), and
so does a machine reached through a jump host. Not
built, and not measured by P2: a jump host and the app's ProxyCommand, a non-ASCII user name, a
keyboard-interactive or one-time-code host (refused by the argv), a
confirm prompt, and the cleaned text of a prompt in none of ssh's own forms (refused). An
OpenSSH before 8.4 (the Windows 10 client is 8.1) keeps key sign-in as before and asks nothing,
a press of Check included, and a Permission denied says the app cannot ask, and why.
The Windows ssh client, the named pipe and the short name are unit tested only; the CI check
(Linux) runs the saved password, the typed password and a passphrase key against real sshd.

P5 result (2026-12-01; the Rocky Linux 10 x86-64 test host, sudo 1.9.17p2, from an ssh exec
with no terminal; `b25-P5-sudo-askpass.py`): PASS. `sudo -A -k id -u` took the password from an
askpass that read it from a FIFO the probe fed (the stand-in for an askpass frame; never in a
file, an argument or the environment), called it once, and printed 0 in 62 to 68 ms; `sudo -S
-k -p '' id -u` with the password on standard input printed 0; neither output held the password
and no file did. The control (neither -A nor -S) was refused: "a terminal is required to read the
password". A wrong answer, then the right one: sudo printed "Sorry, try again.", called the
askpass a second time and ran (exit 0). The first run's wrong-then-right step was mis-fed by the
probe (fixed; its go-line steps passed the same both times). Not measured: an engine command
through `sudo -A <engine> exec -i` (only `id -u` and `true` ran as root), and sudoers' own
settings (not read). Sudo through askpass frames is unblocked for beta.26.

P3 on a clean-up host result (2026-12-01; the Rocky Linux 10 x86-64 test host with a logind
drop-in setting KillUserProcesses=yes and the user's linger off for the run; the linux-x64
helper 0.1.0 the 2.1.3-beta.24 installer carries, SHA-256
acd68ed6662e70b1a19dc323e4150e2657ee364598bf28f697b9e88ec60a49e1; `b25-P3-cleanup-host.sh`):
FAIL, DOES NOT HOLD by either route. Started plainly (`hold --detach`) the holder was gone at
10 s in 6 of 6 runs (3 with ssh -T, 3 with ssh -tt); started in a user scope of its own
(`systemd-run --user --scope`) it was gone at 10 s in 6 of 6 as well, because with no linger the
user manager stops once the last session ends. Recorded: with linger back on and clean-up still
on, plain holders were gone at 60 s (0 of 3) and user-scope holders lived (3 of 3). So on a host
that cleans up at logout a holder lives only in a user scope of its own, and only while the user
has linger: such a host without linger takes the fallback ("no re-attach", resume by
conversation id), and the Check's refusal of SSH Persistent where logind cleans up (2.1.3-beta.19)
stays. The host was put back as found at once: no drop-in and no drop-in folder, Linger yes,
KillUserProcesses no as logind reports it, the same running user units and listening sockets;
the user manager is a new instance after the linger change.

The fallback as built (2.1.3-beta.26). The result above also meant that no tab of
any kind could go through the helper on such a host: a plain SSH tab's holder, a Terminal only
tab's and a Codex session's were each gone 10 s after the one-shot hold exec ended, so their
start failed. Now every tab's holder on a machine whose logind reads on (KillUserProcesses yes,
the user not excluded) is started by the anchor script: the same hold with the away clock, in an exec whose standard input the app
keeps open (runScript `openWhen`), so the login, and with it the holder, lasts as long as the
tab. The app closes it only once the holder ended and the session's folder went; one that ends
first (its ssh link lost, or ended on the machine) ends the tab's session, and the tab and the
log say why. Nothing moves the holder out of its login: no systemd-run, no linger (the Pi's note
3). An SSH Persistent tab there goes through the helper not kept ("no re-attach", the away
clock, no saved mark), where it used to keep the usual SSH path (a Codex one started nothing);
its next start carries on its conversation once it showed it, was restored or is a Re-attach
(Claude Code by --resume and the conversation id its hook events named, in the folder it ran in,
and --continue only with none known; Codex by its conversation id; it used
to be --continue for Claude Code, the newest in the folder, which could be another tab's). A
restored tab with no mark goes
through the helper there too, since no session under tmux the app started there outlived its
connection; only a tab of the config that started on the usual path in this run holds the config
there. The machine's card says SSH Persistent tabs are not kept there, and why. A record no Check
of 2.1.3-beta.19 or later wrote keeps the usual path until a Check. A machine whose logind gave
the Check no answer (unread: no loginctl there, or no logind, where processes outlive a logout)
is not such a host, and nothing measured it, so it keeps what it had before:
the one-shot hold for every tab, and the usual SSH path, where tmux keeps it, for an
SSH Persistent one; a Codex tab, which has no usual path and started nothing there, goes through
the helper not kept, on the one-shot hold. The Check reads the logind manager's own settings
(`loginctl show-session` with no session named), not the ssh login's session, so an sshd's
UsePAM changes nothing it reads: the CI job's sshd with UsePAM no read KillUserProcesses no
(dispatched run 47007864093). On a KillUserProcesses yes host such a login still reads on, and
its anchored holder, in no session scope there, outlives its exec, which does no harm. The Remote helper e2e job's
logind check (tests/live/remote-logind.live.ts) shows P3 again on the runner, then an anchored
tab alive past it and ended with its anchor.

P3 and P6 on macOS result (2026-12-01; the macOS 27 test VM, 27.2.1 on arm64, zsh as the login
shell; the helper from the 2.1.3-beta.24 macOS DMG, SHA-256
9320d24671e1b3f1e94a6f403083d39d87b05211dbf8fb704305f4ddb8ac2c33;
`b25-P3-macos-holder-survival.sh`, `b25-P6-macos-zsh-path.sh`): P3 PASS (HOLDS): alive at 10 s
and 60 s in 3 of 3 runs with ssh -T and 3 of 3 with ssh -tt, each holder in a session of its own
under launchd. P6 FAIL (DIFFERS): the exec's PATH is `/usr/bin:/bin:/usr/sbin:/sbin`; zsh with
-l (and with -il) adds Homebrew's folders in front (from `.zprofile`) and the system's cryptex
folders (from path_helper, which `/etc/zprofile` runs), and node is found only there. Claude Code 2.1.332 and Codex 0.157.1, put in `~/.local/bin` by
their own installers, were on neither PATH (the Claude Code installer only advises adding it).
So on macOS the CLI paths come from the Check's login-shell lookup, as ADR-029's P6 fallback
says, and a CLI in `~/.local/bin` that no shell file adds is found by neither lookup. The first
P3 run's clean-up stopped on zsh's no-match rule (fixed; the folder was cleared and the probe ran
again with the same result).

P13 result (2026-12-01; the macOS 27 test VM, Claude Code 2.1.332 run once with a made-up key and
no network; `b25-P13-macos-claude-account.sh`): FAIL on its third part. (a) With CLAUDE_CONFIG_DIR
naming a folder, Claude Code wrote its `.claude.json` (and its sessions, projects and backups)
inside that folder and changed nothing in `~/.claude.json` or `~/.claude`. (b) Read from its
binary, not measured with a sign-in: the keychain service name is
`Claude Code<OAUTH_FILE_SUFFIX>-credentials` followed by a hyphen and the first 8 hex digits of
the SHA-256 of the config folder whenever CLAUDE_CONFIG_DIR (or CLAUDE_SECURESTORAGE_CONFIG_DIR) is set, so each folder keeps an
item of its own. (c) From an SSH session the login keychain refused a write and a read of its
settings ("User interaction is not allowed", exit 36), with the test user signed in at the
desktop. So Standard login by config folder separates accounts on a Mac by (a) and (b), and a
helper tab on a macOS host reached over SSH cannot read a Standard login kept in the login
keychain without unlocking that keychain in its own session: the decision line's fallback for
(c), as far as this run measured. Not measured: unlocking the login keychain from the SSH
session (`security unlock-keychain` with the user's password, the usual route over SSH on
macOS). That line is owed with the owner's time at the Mac (plan n3), as
`b25-P13-macos-keychain-unlock.sh`, committed with its decision line before it runs; its PASS
would leave Standard login on macOS hosts open, with an unlock step, for the owner to decide
before beta.27 builds it. Owed as well: the separation shown with two real sign-ins at the Mac
(plan n3), and whether Claude Code falls back to a file when the keychain refuses it, which only
a sign-in over SSH shows.

P14 result (2026-12-01): not run, owed. It needs one Codex sign-in used on the Rocky Linux 10
x86-64 test host and the Raspberry Pi arm64 test login at once, and the Pi's test login did not
accept the Windows 11 test VM's key. Its script, `b25-P14-codex-shared-signin.py`, is committed
with its decision line before it runs: a copy of one sign-in in a throwaway Codex home on each
host, a turn on each, a forced renewal on one and then the other, and whether either copy is
signed out. Owed first: the Pi's admin adds the VM's key to the test login on the owner's word
and installs Codex there; the owner names the one test sign-in to share (a FAIL may sign it out
on both hosts), approves its device sign-in, and allows that sign-in on both hosts.

P15 result (2026-12-01; the Windows 11 test VM over its own Win32-OpenSSH 9.5p1 server, from the
test PC's connections; `b25-P15-windows-console-survival.ps1`): PASS. A holder started from an
ssh exec with CREATE_BREAKAWAY_FROM_JOB (DETACHED_PROCESS, no inherited handles) made a pseudo
console (ConPTY) with cmd.exe in it, which echoed a line typed from that connection. 10.6 s and
61.8 s after the connection ended, a new connection found the holder and its cmd.exe alive (the
same process ids and start times), and a line typed from it came back in 130 to 137 ms. The
control, started the same way without breakaway, was gone at 10 s with its cmd.exe: the sshd
job has KILL_ON_JOB_CLOSE, and BREAKAWAY_OK (LimitFlags 0x2800). An exec's shell is cmd.exe
(`cmd.exe /c "<command>"` under sshd; OpenSSH's DefaultShell is not set); both run in session 0.
The first run's end phase counted its own processes as left over (fixed; run again, same
result). Its check lines wrote the heartbeat as PowerShell's whole provider object, about 190 MB
a line (fixed after the pack's check; a third run gave the same result, at 10.6 s and 61.4 s, in
234 and 124 ms). So on a Windows host the holder makes the session's console terminal itself, started
with job breakaway, and the app starts the helper with cmd.exe syntax unless DefaultShell is set.

Probe pack at a glance (2.1.3-beta.25, plan phase 1; results as of 2 Dec 2026). The paragraphs
above and the PR rows of ADR-032 carry each reading; this is the list. No host or address is named
here: each probe ran on a Linux x86-64 test host, a Windows 11 test VM, a macOS 27 test VM or a
Raspberry Pi arm64 test login.

| Probe | Result | What follows |
|---|---|---|
| PR2 (Codex pastes from a private data-control socket) | PASS on the Linux x86-64 host: the picture attached with the same pixels in 3 of 3 runs. The Pi leg and the CI leg did not run | The holder serves the socket (built in 2.1.3-beta.25) |
| P5 (sudo answered without a terminal) | PASS | Sudo through askpass frames is unblocked for 2.1.3-beta.26 |
| P2 (Windows ssh asks the app's askpass) | FAIL on one cause: an askpass in a folder with a non-ASCII letter is never started; a space, a UNC path and the 8.3 short path all work | Built in 2.1.3-beta.26 on the ASCII-path askpass (the 8.3 short name), awaiting the owner's confirmation; the in-process SSH library stays the fallback. Not built: keyboard-interactive and one-time-code hosts (a machine reached through a jump host signs in by key as before) |
| P3 on a clean-up host (Linux) | FAIL: no holder survives KillUserProcesses=yes without linger; with linger only a holder in a user scope of its own does | The fallback, built in 2.1.3-beta.26: every tab's holder there is held by an exec kept open for it, and SSH Persistent goes through the helper not kept ("no re-attach"), resuming by conversation |
| P3 on macOS | PASS: the holder outlives the ssh logout | None needed |
| P6 on macOS | FAIL: an exec's PATH lacks what zsh -l adds | CLI paths come from the Check's login-shell lookup |
| P13 (Claude Code's account folder on macOS) | FAIL on the third part: the login keychain refuses an ssh session. The account file and the keychain item name follow the config folder | Unlocking the keychain from the ssh session is not yet tried (owed); the owner decides before 2.1.3-beta.27 |
| PR5 (the macOS pasteboard over ssh) | FAIL on the logged-out half: it works only with a desktop login | The prompt screen is owed to the owner at the Mac |
| P15 (a Windows console terminal outlives ssh) | PASS with job breakaway; an exec's shell is cmd.exe | The holder makes the console terminal itself on a Windows host |
| The macOS prompt list, PR3, PV1, PV2, P14 | Owed: the Pi's test login did not accept the VM's key, and the Mac screen checks need the owner | Scripts are committed with their decision lines and have not run |

Codex sessions as built (2.1.3-beta.25, 2026-12-02). The Codex package
has a remote launch beside Claude Code's, marked helper-only: a Codex config on another machine runs
through the helper and never on the usual SSH path, and where the helper cannot take it nothing starts
and the tab says what to change. Linux hosts only. The launch is the local launch's arguments less its
Windows shapes, with the conductor server as the helper's relay and the hooks run by the helper's hook
mode. Codex's six hook kinds reach the app with only the kind, the conversation id and the turn, tool and
call ids (no prompts, tool inputs, transcript path or folder). The status line has no Codex status
command: the hook mode reads the end of Codex's one session file (its four folders and the file the
user's own, at most 1 GiB, only the last 512 KiB read) at each hook event and posts numbers and labels.
Typing reads the holder's screen with Codex's composer rule, so the Watchdog, prompt buttons, broadcast,
canvas notes, Compact, the model pill and Plan mode's first command reach it; nothing is typed into a
session kept for the tab. Pictures: the holder serves Codex's clipboard read from a private data-control
socket in the session folder (capability `wayland`; PNG only; one client at a time; a copy is cancelled
at once), the app presses Ctrl+V on the holder's screen and types its sentence only once [Image #N]
shows. A launch with such a socket gets a session bus address that never answers, so Codex's start does
not activate the user's desktop services; the commands Codex runs inherit WAYLAND_DISPLAY and can read
the session's picture, as Claude Code's commands read it through the xclip stand-in, and while one holds
the socket a paste times out and says so. `shell_environment_policy` is not overridden, because a
command-line override would replace the user's own list on that machine. Accounts: see D7 above. A
Codex session can ask for a Claude review, run on the machine by the run mode with the Claude package's
review argv, behind the same REMOTE_REVIEW_PROVEN gate as the Codex review from a Claude Code tab, so
arm64 is refused until PV1 and PV2 have run. Not built: a reviewer account for either direction, Lend
for Codex (P14), Windows and macOS hosts, and remote canvas files (2.1.3-beta.28). Not tried: Codex on
arm64 (PR3 owed); a whole Codex session on a real host belongs to the host lines of plan phase 7.

Mac hosts as built (2.1.3-beta.29, 2026-12-04). Add takes a Mac, Apple silicon
or Intel, through the same host table as Linux: `uname -s` and `uname -m` select one row together,
each by equality (Darwin with `arm64`: darwin-arm64; Darwin with `x86_64`: darwin-x64), and the
Windows installer carries both files in the manifest after the Linux ones. Each is built on GitHub's
macOS runner and signed ad hoc, and the app hands out only a thin 64-bit Mach-O executable for its
row's CPU that carries a code signature (threat model 3.1, "Mac hosts"). The shipped Intel file is
cross-built on the Apple silicon runner and run there once under Rosetta, and the crate's tests run
under Rosetta; the macos-x64 end-to-end leg builds the same target natively on `macos-15-intel` and
runs every check on that build (fact F4, run 47357668646). The 32-bit ARM Linux row is
held and out of the table: its helper ran on that job neither natively nor emulated (facts F2 and
F14, run 47358355166). Routing refuses only a Windows host, so Claude Code tabs, Terminal only tabs,
partner terminals and Codex configs to a Mac go through the helper. The card names macOS and its
version from `sw_vers` with a plain laptop outline, and a launch on a Mac sets `LANG` to
en_US.UTF-8. Logout (plan D8): a Mac has no logind, and its record reads logout clean-up `off` on the
strength of P3 on macOS (above), so an SSH Persistent tab there is kept until the user ends
it. CLI lookup (plan D9, option 1): no new lookup;
a CLI that the login zsh cannot find is not found, and the Known issues entry names the `.zprofile`
line, the shape the macOS legs use. Private folders (plan D13, option 2): `pv` takes `@` only when
`ls -lde` prints one line, so an access list that `@` hides is still refused; fact F11 was true on
both macOS runners (runs 47351715855, 47353534871 and 47357668646), so no folder is cleared of its
attributes, and a refused folder now gives the private-folder sentence rather than a failed hash
check (L4.10). Claude Code sign-in (plan D12, option 3): the macOS leg took the keychain readings
with no account (run 47328573078, macos-arm64, over the job's own sshd with `UsePAM yes`,
`launchctl managername` Background, macOS 26.7.2) and its line was FILE and KEYCHAIN AFTER UNLOCK:
K0, the control, reached the stand-in with the environment key; K1, a sign-in kept as a file in the
config folder and no keychain item, was read and sent; K2, an item and no file in a keychain
unlocked in that same session, was read; K3, the same keychain locked, gave "Not logged in" and no
request; K4, both, sent the keychain's token, so the item wins over the file; K5, the runner's login
keychain read over ssh, answered "User interaction is not allowed" (exit 36), as P13 did on a macOS
test machine; K6, a Codex sign-in by API key, left auth.json in place and `codex login status` over ssh read
it. FILE holds, so no refusal was added and the existing flow (sign in from the machine's card, the
sign-in read from the account's own folder) stands; the app adds no keychain code. Limits: a
throwaway keychain on a runner is not a user's login keychain, FILE shows the read side only, and
whether Claude Code's own sign-in over SSH writes that file when the keychain turns it away needs a
real account, which no leg has; the Known issues entry says so and offers no workaround. Not built:
image paste on a Mac (the clipboard stand-in and the Wayland socket are Linux only, so a paste or
Snap there says image paste is not available), and reviews on a Mac (REMOTE_REVIEW_PROVEN has no
Darwin entry, so a review there is refused as arm64 is). Not proven: the first run of the ad hoc
signed helper on a user's own Mac, a Claude Code sign-in with a real account on a Mac, and a whole
Codex session on a Mac.

Windows hosts as built (2.1.3-beta.30, 2026-12-06; lanes
L4 to L8). Add takes a Windows machine, x64 or Arm64 (Windows 10 version 1809, Windows Server 2019
or later, its OpenSSH server on), from the app on every system. Add asks the
question for the system its config's Remote OS names, and asks again, before anything is sent,
when the probe reads the other kind. No control in the session dialog sets a config's remote OS
yet, so a config made in the app names none: its Add asks for the sh files first and asks again
once the probe reads Windows, and the dialog and the spawn door hold its session folder to the
POSIX folder rule (no drive path, no backslash: `remoteFolderRefusal(folder, remoteOs ===
'windows')`). Every live check marked its configs Windows by hand, so that path is unit tested
only. Every exec there is one fixed Windows PowerShell script sent
as `-EncodedCommand`, the same text under whatever its OpenSSH DefaultShell is (cmd.exe, Windows
PowerShell, PowerShell 7 or Git Bash), so nothing is typed into that shell; its status travels as
a line, `AICC-EXIT <nonce> <status>` on standard error, read as 0 to 254 and as 1 otherwise, never
0 when no line came (docs/remote/helper-protocol.md section 2). Three files go to
`<LocalApplicationData>\aicc\<device id>\helper\<folder>`: `aicc-helper.exe`,
`conpty\conpty.dll` and `conpty\OpenConsole.exe`, each checked by its SHA-256, and the launch
hash is taken over all three (`windowsLaunchHash`). Refused at Add or Check, with the reason: a
machine older than 1809, a PowerShell in a restricted language mode, WSL as the SSH shell, and a
policy that stops the helper from starting. A WSL distribution with an sshd of its own is added as
a Linux machine, its card saying its sessions last only while Windows keeps it running. A launch
there carries `envBase: "own"` (the ssh logon's environment, the launch's variables over it) and
`conpty: "bundled"`, falling back once to the system ConPTY; an npm `.cmd` launcher starts through
cmd.exe by `line` (helper-protocol.md section 15). Git for Windows is not needed: the status line
and hook commands read alike under Git Bash and PowerShell, and Claude Code and Codex are found on
the account's Path and in the usual install folders. D10's re-attach holds only where Windows lets
the holder outlive the connection that started it: the Check's self-test reads the job (`job`,
`left` or `stayed`), and the card says SSH Persistent tabs are kept there (left) or are not kept
there, no re-attach (stayed), where such a tab ends with its connection and carries on its
conversation at its next start. Each hold's own reading (`AICC-JOB inside|outside`) is checked
against the record; on a disagreement that start ends, says Press Check, and the record is
corrected (`noteJobReading`). A post-connect command runs first in the SSH shell, and the cases the
helper cannot run there keep the usual SSH path and say why, each with its step (route.ts
`windows*`). Image paste goes onto the machine's clipboard (ADR-032's Windows row, as built);
code reviews are refused (`REMOTE_REVIEW_PROVEN` has no Windows entry); a container is not
entered. User names follow the one shared rule, and a name the ssh on this computer refuses on its
command line (an apostrophe, a backtick, `& ( ) { }`; a backslash or `$` from OpenSSH 10.6) is
said at Add and Check before connecting (helper-protocol.md section 2; the apostrophe login is
still open). Each account folder there holds a copy of the user's CLAUDE.md and
AGENTS.md with a hash record, refreshed at each launch until the account's CLI changes its copy.
Proven on GitHub's runners only. On windows-2025 x64: the module checks under all four shells;
real Claude Code turns under cmd.exe, also with Git for Windows hidden; an account name with a
space, profile folders with an accented letter and an apostrophe, and an administrator account. On
windows-11-arm: the module checks under cmd.exe and Windows PowerShell, and real Claude Code turns
under cmd.exe. Codex there starts and shows its own sign-in screen. Not proven: a real Windows on Arm PC, Windows
10, Windows 11 x64, a domain account, a whole Codex session and its hooks there, the packaged
app's DPAPI key, WSL as the SSH shell, and security software that flags encoded commands (the
2.1.3-beta.30 changelog's scope statement).

The Windows sentences as built (plan screen S5; the latest lane fragment's wording, which is the
code's). Why a tab keeps the usual SSH path, after "because" (`ROUTE_WHY`), and its step
(`ROUTE_FIX`):

- `windowsSudo`: "its config saves a sudo password and has a post-connect command, and on a
  Windows machine the session helper answers no sudo prompt in this preview (the sudo asks in the
  terminal)"; step: "remove its config's saved sudo password or its post-connect command, then
  Restart". **As built in 2.1.3-beta.38:** given by no rule; such a tab goes through the helper
  all the same, and its sudo asks in the terminal (ADR-046).
- `windowsContainer`: "it enters a container, and the session helper enters none on a Windows
  machine in this preview"; step: "set its config's Runtime to On the host, then Restart".
- `windowsGitBashCli`: "its post-connect command would run in Git Bash, its Windows machine's ssh
  shell, which rewrites a value that looks like a folder and starts a command file through cmd.exe
  by its own rules, so the session helper does not start the CLI after it there in this preview";
  step: "remove its config's post-connect command, or set that machine's OpenSSH DefaultShell to
  cmd.exe or PowerShell and press Check on the Machines page, then Restart".
- `windowsCmdPercent`: "its post-connect command holds %, and on a Windows machine whose ssh shell
  is cmd.exe the session helper runs it without expanding a %NAME% in it in this preview"; step:
  "write its config's post-connect command without %, or remove it, then Restart".
- `windowsCmdLine`: "its post-connect command holds rem, if, for, a label or a line end, leaves a
  quote, a bracket or the line open, closes a bracket it did not open, or has an empty command or a
  redirection with no file, which on a Windows machine whose ssh shell is cmd.exe keeps the session
  helper from starting the CLI after it in this preview"; step: "make its config's post-connect
  command one line without rem, if, for or a label, with its quotes and brackets closed and each
  command and redirection whole, or remove it, then Restart".
- `windowsPostCommandShell`: "its Windows machine's record does not keep where its ssh shell (its
  OpenSSH DefaultShell) is, and the session helper runs a post-connect command there only in that
  shell"; step: "press Check on the Machines page, then Restart".
- `windowsShell`: "its Windows machine's ssh shell (its OpenSSH DefaultShell) is one the session
  helper does not run through in this preview"; step: "set that machine's OpenSSH DefaultShell to
  a shell the session helper runs through, press Check on the Machines page, then Restart".

On the card: "SSH Persistent tabs are kept here after a disconnect, until you end them." or "SSH
Persistent tabs are not kept here (no re-attach)." with "This machine ends a session when its
connection closes. A tab's next start carries on its conversation."; on a WSL distribution: "This
is a WSL distribution: its sessions last only while Windows keeps the distribution running." At
Add, the consent leads with "Three files go into a private folder in your account's local
application data folder there." and "The app puts them there with PowerShell commands."; asked
again: "<label> is <kind>, so different files go there. Nothing was installed yet."; a refused
name: "It cannot be added: <the reason>." A record that does not keep its shell or folder: "the
record of <host> does not keep where its ssh shell (<shell>) is, so a terminal there does not
start through the session helper; press Check on its card", and "<name>'s launch names files in
the session helper's folder on <host>, and its record does not keep where that folder is (its
local application data folder); press Check on its card". The sentence L6 gave a launch that
reads settings files there is no longer reached: L8 added both scripts.

## Parked questions

None blocks beta 4. Each default stands until the owner is asked, before the
slice named.

- **Q6** What replaces the shared screenshots folder for vision screenshots?
  Default: per session only, deleted when the session ends. (Before local image
  paste.) Recent images and storyboards left this question in 2.1.3-beta.19:
  the menu behind both was deleted.
- **Q7** Is Codex on remote machines part of 2.1.3? ~~Default: no. The helper is
  the same for every CLI, so it is one provider slice later.~~ (Before remote
  sessions through the helper.) **Answered by the owner, 2026-11-28 (ADR-032):** yes, "it is all 2.1.3". Codex remote sessions are planned for 2.1.3-beta.24, and declared exceptions 2 and 3 are reopened; their builds come in their own betas.
- **Q8** Does a Token session see the machine's own skills, agents, memory and
  past conversations? Default: yes; only the sign-in is private to the
  session. (Before Token sign-in.)
- **Q9** What does a normal quit do to local sessions, and does the 2-minute
  grace apply after an update or crash? Default: a normal quit ends local and
  plain SSH sessions as today, and SSH Persistent keeps running; after an
  update or crash a local session waits 2 minutes for the app. (Before update
  without restart.)
- **Q10** What does a user see when a tmux session from the old path is still
  running after the build that deletes that path is installed? Default: it
  keeps running; Machines lists it as started by an older version, with End
  and Open as a plain terminal. (Before the remote deletion.)

## Future seams

Recorded here, not built in 2.1.3 (D12).

1. **Browser access to the whole app, and the app's own remote control**,
   through a tunnel service (Cloudflare Tunnel is the one named). The seam: a
   typed message API between UI and core that does not depend on Electron
   IPC; more than one viewer per session; Electron-only UI behind capability
   flags; authentication always in front, and the core never exposed bare.
2. **Canvas plugins.** The seam only.
3. **What 2.1.3 does so the seams stay open, at no extra cost.** Frames
   between core and holder never assume a single viewer. Row 2 holds no state
   of record. Each session keeps the helper version that started it, so the
   helper can later update apart from the app.

**2.1.4 is a focus release on the files the app creates, copies or watches:**
compressing or archiving old transcripts and logs, retention, disk use. The
per-session paste folder (D5) and the counted walks (D11) are the only
file-hygiene items taken into 2.1.3.

## Limits and Codex figures as built (2.1.3-beta.42, PARI42 PR 8)

A session on a machine shows the limits its CLI keeps there, so an account this
computer does not hold has figures for the first time. The holder gives them by
one closed read (capability `limits`), and for an older holder the installed
helper's field mode gives the same object. The copy is never trusted by itself:
it is drawn and filed only when the file's two account names agree with each
other and with the tab's account, and it never moves the tab's account. After an
attach that account is the one the session was launched on: for one this
computer does not hold, the launch's kept record (tab-launch-accounts.json)
holds a one-way SHA-256 digest of its address with a fixed text in front, never
the address, and a session launched before the digest was kept shows no copy for
such an account until it is restarted. For an account it holds, the profile's
address gives the copy only while it is still the one that digest names: a
profile that has signed in as another account since gives none. The hook mode
reads Codex's session file whole at a session's start, a prompt and a Stop (to
32 MiB), and its last 512 KiB at every other event. For a session on a session
helper the holder also reads Codex's session file every 15 seconds while a turn
runs and once 15 seconds after it, on Windows too, and sends the newest report
of each limit, the account's credits and the lines and time.
Protocol: helper-protocol.md section 15, "The limits read" and "The Codex
status, from the session file".

## Codex from npm kept through an app update (2.1.3-beta.43, #876)

A held Codex session's Conductor tools go through its holder only when the
launch is a list the relay's arguments can join, and an app update keeps only a
session whose tools do. An npm install on Windows (codex.cmd) was one cmd.exe
line, which the relay's arguments cannot be put on (the installed helper's
folder has spaces), so such a session kept the loopback route and every update
ended it.

- One function in the Codex package answers how a found Codex is started
  (`src/main/providers/codex/codex-start.ts`), and every start of a tab asks
  it: a fresh start, an exact resume, the resume list, and so the held launch.
- codex.exe is itself. A codex.cmd whose text is one of the forms npm's and
  pnpm's writers make, with the `@openai/codex` package standing where it
  points, is node with the package's own entry, as a list. Both are read from
  disk; nothing is run to find out. The node is the launcher's own choice:
  node.exe beside it, else the first on the session's PATH.
- Any other batch file (Volta's, which starts cmd.exe itself; a wrapper of the
  user's own; an install that is not whole) starts through cmd.exe as before and
  keeps the loopback route. The held launch no longer rewrites a cmd.exe line.
- Runs that are not tabs (sign-in, status, reviews, analysis) are not changed.
- A session an earlier version started this way stays on the loopback route for
  its life: the update to this version ends it and its tab resumes its
  conversation. Nothing moves a running session.

## A machine renews its own saved limits (2.1.3-beta.43, PARI42 PR 9)

The copy the limits read gives is written by the CLI itself, and nothing brought
it up to date while a session sat idle or worked for hours without asking. The holder now
runs one fixed line the app declares at the launch (capability `reading`): the
session's own program and sign-in folder, run once with no terminal to bring its
own copy up to date. `machine-limits.ts` decides when, from one table of five clocks.

Read from a real CLI before this was built (24 December 2026, Claude Code
2.1.278 and 2.1.332 on Linux): `-p "/usage" --output-format json
--no-session-persistence --setting-sources "" --strict-mcp-config --tools ""`
exits 0, makes no model call and takes one to two seconds (18 once on Windows);
it starts no hook, tool or MCP server, keeps no conversation and rewrites no
synced skill or plugin. Without `--setting-sources ""` every run writes the
synced skills and plugins again, so the flag stands and a test holds it.
`--bare` answers with no figure, as it does not use the claude.ai sign-in. A
run within half a minute of the last one did not move the copy's time (the CLI
answers from its own copy while that is young), so a run counts by the copy's
age after it (under 15 minutes), never by its exit code. One run at a time for a
machine and sign-in folder, none in a session's first 30 seconds and none while
it is signed out. The oldest version tried is 2.1.278, the package's own floor, and no second number is kept.

It runs in the launch's folder (the tab's own, or the home folder where a
post-connect command ran first): with no setting source no project settings are
read either way, and it needs no field of its own. Not chosen: the app asking
the usage service itself (it would need the sign-in); a run over a new ssh
connection (a Mac's Keychain is locked there); a run for every tab (there is one
for each machine and sign-in folder). Protocol: helper-protocol.md section 15,
"The limits reading".

## Consequences

- A local session no longer dies with the app, and the app can be updated
  while sessions run.
- One code path serves local and remote sessions, so a feature is built once
  and remote sessions gain what they never had (D6, D9, D10).
- `pty-manager.ts`, tmux and psmux as host requirements, the typed launch
  lines, the shims, the post-connect overlay, the third-party Snap package,
  the shared screenshots folder and the hidden terminals in the main process
  all go by the end of the line.
- Two session paths run side by side until the remote deletion, and the old
  path stays one click away through each cutover (D14, D15).
- A second language (Rust) and a signed helper binary enter the release
  pipeline, on This computer first.
- For the first time the app keeps a long-lived account token in its own
  secure store and sends it to a holder (D7), which is why those slices have
  adversarial rounds of their own.
