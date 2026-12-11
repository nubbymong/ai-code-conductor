## 2026-12-11 -- beta.35 lane CXSB: the app chooses Codex's Windows sandbox

Before this lane, every Codex session the app started on Windows left the
sandbox to Codex. A Codex account with no sandbox saved stopped at Codex's
own question (how to set up its sandbox), and an account that chose the
administrator sandbox sat on Codex's setup screen, Input disabled, for as
long as the setup ran or after it failed. The tab said nothing. ADR-037
records the decision; this entry records what was built and read.

### What changed

1. **The choice (Part 1).** `codexWindowsSandboxChoice` (providers/codex/
   session-flags.ts) is one pure rule for every route: the direct start,
   the npm launcher's cmd.exe line, the resume list, a held launch, another
   machine's launch frame and the cloud agent run. On Windows, and not on
   Unrestricted: MXC where Codex is 0.162.0 or later and the app's own MXC
   check passed; else the administrator sandbox where the account folder's
   setup marker reads at version 5 and its users file is there, the
   account's own config does not choose the non-admin sandbox, and no
   session failed in it since the marker last changed; else the non-admin
   sandbox. It rides as `-c windows.sandbox=<choice>` after the approval
   policy. The app writes no Codex config file and never starts a setup.
   - The MXC check is a background operation of the CLI runner (20 s), run
     once per Codex version after discovery, in a fresh account folder and
     run folder removed afterwards, never on a session's start.
   - Another Windows machine: the non-admin sandbox, always (the remote
     launch is asked twice and must give the same words, so the host's
     folder cannot drive it).
   - Review, session analysis and Insights run no command: on Windows they
     carry the non-admin entry, keyed by mode only. The usage read
     (app-server) is unchanged.
2. **The deny set (Part 2): stopped.** See "Left out".
3. **The tab state (Part 3).** The shared screen reader learns Codex's
   sandbox screens (setup running, setup failed, the setup question), each
   by two of its own rows in the bottom 16, so a reply quoting one line is
   not read as one. Setup running is its own screen kind; all three hold the
   composer like the existing blocked screens, and nothing is typed into
   them. Main tells the tab through the existing `statusline:update`
   message (`sandboxState`), and the tab shows a held toast: Sandbox setup,
   N min, Stop (ends the session); or, on failure or the question, Sandbox
   setup failed / Sandbox setup asked with Restart. A session that shows
   the setup after a launch given MXC or the administrator sandbox is noted,
   and its next start takes the next rule. The state is on the session for
   S2.11 (sidebar) to draw; the sidebar is not drawn here.
4. **The administrator sandbox (Part 4).** Left in place. No Remove action
   was built (see "Left out"); the Feature Guide gives Codex's own command.
5. **Remote and background runs (Part 5).** As in 1.
6. **Words (Part 6).** The Feature Guide known issue, the tip, the New agent
   dialog's Windows note, the training cards, Sentinel's launch surface and
   the help workspace note now say what the app does.

### Readings (GitHub-hosted runners only; nothing was run on a desktop)

Runs 48781415368 and 48786319835 (rc input 0.177.1, information only) and
48786170217 (the gate, rc input 0.172.0), each with 0.153.4 (minimum) and
0.155.1 (pinned), on windows-2025, macos-latest and ubuntu-latest:

| Codex | mxc entry | elevated / unelevated | Windows TUI, no entry | Windows TUI, unelevated | Windows TUI, mxc | MXC check (windows-2025) | `codex sandbox --help` |
|---|---|---|---|---|---|---|---|
| 0.153.4 | refused at load (unknown variant), never given below 0.162.0 | load | ready, no sandbox screen | ready, no sandbox screen | not given | not asked | no subcommand |
| 0.155.1 | as 0.153.4 | load | ready, no sandbox screen | ready, no sandbox screen | not given | not asked | no subcommand |
| 0.172.0 | loads (all three systems) | load | ready, no sandbox screen | ready, no sandbox screen | ready, no sandbox screen | not available: "native MXC is unavailable on this executor" (build 26100) | uninstall |
| 0.177.1 | loads (all three systems) | load | ready, no sandbox screen | ready, no sandbox screen | ready, no sandbox screen | not available, as 0.172.0 | uninstall |

The deny profile's launch spelling (`default_permissions`, `extends` and
one `filesystem` inline table of literal strings) loads with `codex
features list` on all four versions and all three systems. That proves the
spelling is read, not that a deny entry holds. The prove-red run
48786226980 turned the new entry and TUI cases red on every leg.

Limits of these readings:

- No runner showed Codex's setup screens, with or without an entry, so the
  reader's three screens are pinned from screens recorded on a desktop
  (fixtures), not from a runner.
- No runner had MXC available, so `mxc` is proven to load, not to run
  commands; no runner set up an administrator sandbox (never started by
  this lane anywhere).
- Fact F6 on macOS with 0.172.0 fails (no ready composer): Codex's footer
  wraps a long temporary path onto a second row above a new hint row, and
  the screen reader reads the screen as unrecognised. The reader before
  this lane reads that screen the same way, so it is not this lane's; it
  is left for the composer reader's owner.
- The non-admin sandbox on 0.153.4 and 0.155.1 cannot write to the project
  on its own (Standard asks before each edit; Auto's edits fail), and
  PowerShell does not start in it: recorded on a desktop before this lane,
  and in the Feature Guide.
- Codex marks `-c` deprecated from 0.175.0; 0.177.1 still loads every
  entry the app gives with it. A Codex that drops `-c` needs these keys
  moved to what replaces it.
- `codex sandbox uninstall` exists from 0.162.0 (cli/src/
  sandbox_uninstall.rs), must run as administrator, and keeps the account
  folder (its clean-up is given no home), so the marker the app reads stays
  after it. Read from Codex's source and listed by `codex sandbox --help`
  on 0.172.0 and 0.177.1; never run.

### Left out, with reasons

- **The deny set (Part 2).** A deny entry exists only in Codex's permission
  profiles, and it can hold only under MXC (and the administrator sandbox).
  No runner had MXC, and the administrator sandbox is never set up here, so
  no real CLI proved a deny entry holding on 0.153.4, 0.155.1 or the rc,
  only that its spelling loads. As the brief says for that case, Part 2
  stops: no launch gives a profile.
  The spelling stays, read by the conformance job. The deny set on macOS
  and Linux is planning work.
- **Remove on the Accounts menu (Part 4, Q2).** The command must run as
  administrator, after every Codex session is closed, and only on 0.162.0
  or later; a one-click action needs a new IPC channel and an elevated
  start the app does not have, and nothing could prove it here (the lane
  never runs it). The Feature Guide gives the command instead.
- **A toast for a session on another machine.** The screen reader runs on
  the helper's screen too, but only sessions bound to this window (local
  launches and take-overs) have a port to the tab.
- **Stop and Codex's setup helper.** Stop ends the session as the tab's
  existing kill does; whether an elevated setup helper Windows started for
  Codex ends with it was not read.

### Owner defaults taken

Q1 yes (the non-admin sandbox without asking), Q2 yes (Remove on the
Accounts menu, else the Feature Guide gives the command: the latter, as
above), Q3 no (the app changes no permission an earlier setup left on a
folder).

### ADR-009 note (for planning #320, the pass tabled to the round before stable)

Security-sensitive touches in this lane:

- PTY argv for Codex on every route: a new `-c windows.sandbox=<mxc|
  elevated|unelevated>` entry from a closed set, after the approval policy;
  the review, analysis and Insights constants gain the non-admin entry on
  Windows.
- Reads beside Codex's credentials: the account folder's
  `.sandbox/setup_marker.json` (its `version` only, 1 MB cap, no link
  followed) and the presence of `.sandbox-secrets/sandbox_users.json`
  (never read); the account's config.toml read for a saved sandbox choice.
- A new background CLI operation: `codex sandbox` (the MXC check and its
  deny probe) in a fresh account folder and run folder, removed after.
- A new field on an existing main-to-tab message (`sandboxState` on
  `statusline:update`); no new IPC channel. Stop uses the existing kill,
  Restart the existing restart.
- Not added: any deny profile on a launch, any Remove action, any
  `codex sandbox uninstall` or setup run, any permission change.
