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
     after discovery, in a fresh account folder and run folder removed
     afterwards, never on a session's start. Its answer is kept (fix round)
     by the program (path, size, change time, file id), its version and the
     Windows build (round 2: the system's version plus the size and change
     time of System32's processmodel.dll), in
     CONFIG/codex-sandbox-readings.json (16 answers at
     most, owner-only, written atomically): a check that passed is not run
     again until one of those changes; one that did not pass runs again at
     each start of the app; a session's MXC refusal (Part 3) is kept and
     outranks a check.
   - Another Windows machine: the non-admin sandbox, always (the remote
     launch is asked twice and must give the same words, so the host's
     folder cannot drive it). The Feature Guide carries it as a known issue
     with its workaround (Codex in a terminal on the machine itself).
   - Review, session analysis and Insights run no command: on Windows they
     carry the non-admin entry, keyed by mode only; a review on a Windows
     machine through the session helper carries it too (fix round), by the
     machine record's flavour. The usage read (app-server) is unchanged.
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
   - Strict MXC shows no screen: a command it cannot run carries Codex's
     words ("failed to prepare MXC sandbox: native MXC is unavailable on
     this executor", sandboxing/src/manager.rs, rust-v0.162.0 to
     rust-v0.177.1). Fix round: the run's reader finds them on the screen
     (round 2: only on a run whose launch was given MXC, and only on a row
     of Codex's own shape); the state `mxc-unavailable` stands for the rest
     of the run
     (toast Sandbox unavailable, Restart); the words go to the app log once;
     the MXC answer becomes not available, from the session, so the next
     start takes the next rule.
   - Each run keeps its own sink (fix round): it goes when the run ends, and
     a new run of the session starts with none. A run on another machine
     through the session helper gets the toast too (its opener's port,
     through the owning window, while the tab's terminal is that run); it
     notes nothing.
4. **The administrator sandbox (Part 4).** Left in place. No Remove action
   was built (see "Left out"). The Feature Guide's known issue gives Codex's
   own command and the step after it: `codex sandbox uninstall` keeps the
   account folder, so the marker stays and the rule keeps giving the
   administrator sandbox; changing the `sandbox = "elevated"` line Codex's
   setup wrote under `[windows]` in the account's config.toml to
   `"unelevated"` (round 2: change it, add it only where there is none) is
   the saved choice the rule honours.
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

- No runner showed Codex's setup screens, with or without an entry. The
  reader's three screens are built from Codex's source
  (tui/src/chatwidget/windows_sandbox_prompts.rs: the same words at
  rust-v0.153.4, rust-v0.155.1, rust-v0.172.0 and rust-v0.177.1), not
  recorded anywhere. From the fix round the conformance job pins each word
  the reader keys on (and from 0.162.0 the MXC refusal's words) in the
  native program the npm launcher starts, on every leg, asserted on
  Windows, with a prove-red word; the screens' layout stays unproven.
- No runner had MXC available, so `mxc` is proven to load, not to run
  commands; no runner set up an administrator sandbox (never started by
  this lane anywhere).
- The MXC check runs Codex's documented `codex sandbox
  --permission-profile :workspace` line, not a session's own shape
  (`--sandbox workspace-write --ask-for-approval on-request -c
  windows.sandbox=mxc`, a command run by the agent). That a session's
  commands run under MXC where the check passed is unproven; a session
  that cannot is now read (Part 3) and its answer kept.
- Read from Codex's source (rust-v0.153.4, windows-sandbox-rs
  identity.rs `refresh_logon_sandbox_creds` and elevated_impl.rs
  `retry_runner_spawn_once`): when a sandbox account's sign-in fails at
  a command (its accounts removed by `codex sandbox uninstall`, or their
  passwords set again by another account folder's setup), Codex deletes
  the folder's users file and runs its administrator setup again then,
  at the command, not at the start: a Windows administrator prompt, and
  no screen of the TUI's. Declined, the command fails; the users file is
  gone, so the next start reads the sandbox as not set up and the rule
  gives the next sandbox. The Feature Guide says to answer No. Not run.
- Fact F6 on macOS with 0.172.0 fails (no ready composer): Codex's footer
  wraps a long temporary path onto a second row above a new hint row, and
  the screen reader reads the screen as unrecognised. The reader before
  this lane reads that screen the same way, so it is not this lane's; it
  is left for the composer reader's owner. Round 2 proof: run 48808193108
  (ci.yml dispatched on beta at 695d44879, this lane's base, with only
  codex_rc_version=0.172.0) fails the same job the same way: the same 8
  F6 cases, "Codex reached its ready composer: expected false to be
  true", and the same screen (the path wrapped onto a "work" row over
  Codex's agents hint row); every other Codex leg green. No
  earlier dispatch of the last 400 (back to 2026-12-05) had an rc leg at
  0.172.0: the seven with an rc leg checked 0.157.1. Filed as planning
  #582 after round 2, and fixed in this lane in review round 3 (below).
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
  or later; a one-click action needs a new IPC channel, an elevated start
  the app does not have (a new spawn site the WP1 ledger would list) and a
  confirmation, and nothing could prove it here (the lane never runs it).
  The Feature Guide gives the command and the saved choice instead (4).
  Still open: after the uninstall, the rule gives the administrator
  sandbox until the saved choice is set, and the next session can raise
  the administrator prompt above.
- **A Windows machine's own sandbox.** The machine's Check record holds no
  marker, saved choice or MXC answer, and the remote launch's words may
  not change with what the host reads; carrying them in the Check is
  machines.ts work with its own remote end-to-end proof. A known issue
  with its workaround instead.
- **Stop and Codex's setup helper.** Stop ends the session as the tab's
  existing kill does; whether an elevated setup helper Windows started for
  Codex ends with it was not read.

### Files outside the lane's list (fix round), with reasons

- `src/main/providers/compose.ts`: hands the Codex package its MXC answer
  store in the CONFIG folder (getConfigDir, read only).
- `src/main/remote-helper/index.ts`: the remote run screen's sandbox port,
  sent to the owning window.
- `src/main/providers/core/package.ts`, `src/main/codex-review-remote.ts`:
  the remote review's argv takes the machine's flavour.

### Owner defaults taken

- Q1 yes (the non-admin sandbox without asking): built.
- Q2 default yes (Remove on the Accounts menu): NOT built in this lane. The
  Accounts page has a per-account menu, so the fallback ("else the Feature
  Guide gives the command") was not the case that held; the action was
  left out for the reasons under "Left out" (a new IPC channel, an
  elevated start the app does not have, a new spawn site for the WP1
  ledger, nothing could prove it here). The Feature Guide gives Codex's
  command and the config change instead. The Remove item stays open for
  the owner.
- Q3 no (the app changes no permission an earlier setup left on a
  folder): kept.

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
- Fix round: a new file in CONFIG, codex-sandbox-readings.json (the
  program's path, size, change time and file id, its version, the Windows
  build and the MXC answer with Codex's words from a session; no account
  data), read with no link followed and a 64 KB cap, every entry checked,
  written atomically and owner-only; a bad file gives no answer.
- Fix round: the remote helper's run screen sends `statusline:update`
  (`sandboxState` only) to the window that started the tab, while that
  tab's terminal is the run; a remote run notes nothing.
- Fix round: a review on a Windows machine through the session helper
  gains `-c windows.sandbox=unelevated` before its `-`, from the closed
  set, by the machine record's flavour.
- Round 2: one stat (size and change time, no link followed) of
  System32's processmodel.dll for the MXC answers' key; no process is
  started and nothing in it is read.
- Round 2: Codex's MXC refusal is acted on only after a launch given MXC,
  and only on a row of Codex's own shape; a config.toml that sets the
  sandbox key twice gives no saved choice (still read only).
- Round 3: none new. The composer reader, which decides when the app
  types into Codex, takes one more footer shape (#582), every other shape
  it refused before still refused; the MXC refusal is read across the rows
  of one command's output block.
- Round 4: the owner-only folder rule (the rights on a Codex account
  folder, where its sign-in lives) now says when its Windows PowerShell
  call was ended by its time limit (`timedOut`, beside `unread`; no
  verdict either way), and a Codex account folder's prepare asks such a
  call once more, then gives the new code `timed-out` instead of
  `permissions`; the rights written are unchanged. The composer reader
  takes one more footer shape (a Windows folder moved whole onto row
  two) and takes no break after "/" where Codex takes none; no new IPC.
- Not added: any deny profile on a launch, any Remove action, any
  `codex sandbox uninstall` or setup run, any permission change.

### Review round 2 (the Opus recheck of the fix round)

- MAJOR 1, the uninstall workaround: fixed. The Feature Guide says to
  change the `sandbox = "elevated"` line Codex's own setup wrote under
  `[windows]` (rust-v0.153.4 tui/src/config_update.rs) to "unelevated",
  and to add it only where there is none: a second key is a TOML
  duplicate that stops Codex. Test pin and ADR in step. The optional
  change taken: a config that sets the key twice gives no saved choice.
- MINOR 2, the MXC refusal reader: fixed. Read only on a run whose launch
  was given MXC (`watchCodexRunSandbox`; a remote run never is, and a
  take-over, which can be an MXC run, carries no record of its launch's
  sandbox: corrected in round 3), dropped by the sink for any other
  launch, and only on a row
  of Codex's own shape. The recheck's example pattern (the words right
  after the glyphs) would miss Codex's own row: by its source at
  rust-v0.172.0 a session's failed command shows `execution error:
  UnsupportedOperation("native MXC is unavailable on this executor")`
  (core/src/tools/events.rs, sandboxing/src/lib.rs), so Codex's own error
  words may come first. Built from source, not recorded. Left: a comment
  row that quotes the words at column 0 still matches; Codex indents a
  command's output, so it does not draw one there.
- MINOR 3, the remote helper's sandbox port: tested (a state to the
  tab's window while its terminal is the run, then only the end, nothing
  to a window that is gone); four mutants red.
- MINOR 4, Q2: said plainly under "Owner defaults taken".
- NIT 5, the build key: the size and change time of System32's
  processmodel.dll join the system's version, so an update that replaces
  MXC's host asks the check again; the Feature Guide line stays.
- NIT 6, the binary pin's prove-red: dispatched once on this round's tip
  with `conformance_prove_red`; the result is in the lane's report.
- CI, Codex CLI rc (macos-latest): pre-existing, not this lane's (run
  48808193108 on the base, under Readings). Not re-run, nothing filed.
- Each new guard went red under its own mutant (14, M19 to M32), and
  green with the fix.

### Review round 3 (the Opus recheck of round 2: four NITs, and planning #582)

- NIT 1, the take-over: a take-over can be an MXC run (it binds a held
  run this app launched, with the launch's sandbox entry), but it carries
  no record of that sandbox. The comments in session-screen.ts and
  lifecycle.ts, the round-2 line above and a test comment now say so. The
  path is pinned: its setup screens reach the tab, its MXC refusal is not
  read, nothing is noted (accepted: Codex's own rows still show it, and
  the next launch given MXC reads it).
- NIT 2: the Feature Guide's workaround says "Without that change".
- NIT 3, a wrapped refusal row: Codex's command preview wraps each
  output row at a space to the pane less four cells, further rows four
  spaces in, three rows at most (tui/src/tool_output.rs and
  exec_cell/render.rs at rust-v0.172.0). The rows of one such block under
  its corner row are read as one row, joined at a space. Built from
  source, not recorded. Not read: words past the third row (Codex cuts
  them), a row at another indent, a blank row between.
- NIT 4: ADR-037's long line re-wrapped.
- Planning #582, the composer reader: Codex 0.172.0's footer wrap
  (bottom_pane/status_line.rs wrap_rows, wrapping.rs: textwrap's Unicode
  line breaks, first fit) also breaks a long folder inside itself, after
  a "/" that no digit follows or at a hyphen between letters or digits.
  The reader now takes that shape at the pane's edge, with the title on
  row two after a turn. A model of the rule reproduces the F6 screen of
  run 48808193108 and every recorded title wrap; the Windows (at a
  hyphen; Codex shows "~\...") and Linux shapes are built by it. Still
  refused: a wrap at a space inside the folder, a cut between letters, a
  "/" before a digit, a part that would have fitted, three rows, another
  indent. Every existing composer suite is green and unchanged. One Fixed
  line in the beta.35 changelog.
- Each new guard went red under its own mutant (12, M33 to M44), and
  green with the fix.
- CI: dispatched once on this round's final tip with the helper, the
  Windows tests and the rc at 0.172.0; the result is in the lane's report.

### Review round 4 (the Opus recheck of round 3: one MAJOR, one MINOR, two NITs)

- MAJOR 1, CI red (run 48822382732, windows-2025 part 4, the first case of
  the host-quarantined codex-realm-isolation suite): not this lane's code.
  That case's first prepare ran the owner-only rule's one Windows
  PowerShell call, which ran past its 30 s limit (the case took 30.3 s,
  4.8 s on the run before, with the same files around it; the 170 s
  PowerShell suites had ended a minute before, so nothing heavy ran
  beside it). A killed call read nothing, and the Codex folder's prepare
  said permissions: a user on a slow machine would be told to check who
  owns the resources folder. Not new: run 48680785804 (another branch)
  timed out the first case of owner-only-folders-real the same way.
  Fixed: the rule says `timedOut` on such a call, the prepare asks it
  once more (the folders are its own and small, so a timeout is a slow
  start, not a large folder) and a second one is `timed-out`, never
  permissions; the suite's real-rule cases get a budget for that ask
  (150 s). The 30 s limit is unchanged: the read was slow, not shown
  wrong. Warming PowerShell first would not have helped: it had run for
  minutes on that runner already.
- MINOR 2, #582 on Windows: Codex shows "~\..." and takes no break at a
  backslash, so a folder with no hyphen or space moves whole onto row
  two, row one ending at the dot. Read now, at an empty composer and
  after a turn, by the same fit rule. A model of Codex's wrap (textwrap's
  UAX #14 breaks, break_words, first fit) over 40,000 generated footers
  at 80 to 160 columns: every two-row shape reads ready except a wrap
  at a space inside the folder or at the folder and the title. Still not
  read, and named in the Feature Guide's known issue and the changelog
  line: three rows or more (a folder longer than one row, or a title
  that does not fit after the folder), a wrap at a space inside the
  folder or just before the title. The issue's own text is left to the
  orchestrator.
- NIT 3: after "/", no break before . , ; : / ! ? ) ] } (LB13), a hyphen
  or | (LB21), a quotation mark (LB19) or a digit (LB25). A dot folder
  after a slash now reads; the cut before it stays refused.
- NIT 4: the Feature Guide and the changelog say a session that
  re-attached after the app restarted or updated shows no Sandbox
  unavailable until it is restarted.
- Files outside the lane's list, with reasons: `src/main/owner-only-folders.ts`
  (the `timedOut` flag), `src/main/providers/codex/realm-folders.ts` (the
  ask-again and `timed-out`), `src/main/providers/core/package.ts` and
  `src/shared/providers/accounts-view.ts` (the code, and its mirror),
  their two test files, and `tests/wp1/codex-realm-isolation.test.ts`.
- Each new guard went red under its own mutant (18, M45 to M62), and
  green with the fix; the isolation suite's budget is CI-only (host
  quarantine).
- CI: dispatched once on this round's final tip with the helper, the
  Windows tests and the rc at 0.172.0; the result is in the lane's report.

### Review round 5 (the Opus recheck of round 4: one MINOR, two NITs)

- MINOR 1, #582, a folder on another drive: Codex shows any folder that is
  not under the user folder in full (`format_directory_display`), so
  `F:\Projects\...` and a network folder reach the footer whole. The
  break rules were taken from the crate Codex uses (unicode-linebreak
  0.1.5 at rust-v0.172.0, textwrap 0.16.2: no break after a hyphen, which
  the hyphen splitter owns, and none at a space's side) and the reader now
  holds the real pair table for printable ASCII, 8,836 ordered pairs,
  498 of them breaks, where round 4 had one rule for the slash. That
  puts a break after the drive letter's colon (before the backslash) and
  between the two backslashes of a network folder. The model was
  checked against the crate's own conformance file (6,424 cases, no
  mismatch). Over 40,000 generated footers (POSIX, `~`, drive, network,
  verbatim `\\?\C:` folders; titles with and without hyphen and slash;
  80 to 160 columns): 12,529 two-row footers, 8,953 read ready, no
  unexpected reading; the 3,576 left refused are all in the named shapes
  below. The base reader read 5,551 of the 9,120 other-drive and network
  two-row footers, this one 6,302; a second seed gave the same. No cut
  inside a folder or before it is read that a first-fit wrap would not
  make (0 of 1.5 million offered, the base reader took 985). 35 unit
  cases in the wrapped-footer file (drive letter short and long, with
  and without hyphens, empty and after a turn, network, edges at 98 and
  99 cells, a Chinese-character cut refused, the whole 94 by 94 grid
  against the crate's pairs), 4 of them red on the round 4 reader.
  Still not read, and the Feature Guide's known issue and the changelog
  line say exactly this: three rows or more; a wrap at a space inside
  the folder; a wrap between the folder and the conversation's title
  (before its dot, or after it with the title whole on row two); a cut
  beside a character of the folder that is not a letter (accented ones
  count as letters), digit or ordinary punctuation (Chinese, Japanese,
  a long dash: the reader takes every character past ASCII as one
  letter); two spaces in a row; a pane whose width is not known.
- NIT 2: the user guide (the sandbox toast sentence) and the tip say
  what the Feature Guide says: a session that re-attached after the app
  restarted or updated shows Sandbox unavailable only once it is
  restarted.
- NIT 3, pre-existing: the other callers of the owner-only rule treated a
  call killed at its 30 s limit as a refusal. The hook folders' prepare
  now asks once more when every answer is `timedOut`, says a second one
  as the time limit (one `[codex] hooks:` warning, never the folder not
  being this user's alone, and no plain-copy blame), and keeps the
  failure for the usual five minutes. The scripts folders' check already
  asked once more on no read; a `timedOut` answer now counts as no
  read, and its warning says the time limit, not the rule's raw text.
  Account profiles already asked again (round 4). The real owner-only
  suite's cases get 150 s each: a case makes up to six real calls, each
  bounded at 30 s by the rule, and on a slow runner (run 48680785804's
  first case was ended at 30000 ms) the calls can each finish in time and
  add up past a case's own bound. This suite calls the rule directly and
  never asks again, so a call ended at its limit still fails its case;
  the cold start is the warm-up's job. Host-quarantined, so CI only.
- Files outside the lane's list, with reasons: `src/main/script-folders.ts`
  and its test (the scripts folders' ask-again on `timedOut`),
  `tests/unit/main/owner-only-folders-real.test.ts` (the budget),
  `docs/USER_GUIDE.md` and `src/renderer/tips-library.ts` (NIT 2).
- ADR-009 note (planning #320): the reader's break table takes more footer
  shapes only, it sends nothing and runs nothing. The hook and scripts
  folders' prepare gain one more ask of the same owner-only rule when its
  call was ended by its time limit: the rights written are the same, no
  folder passes on a time-out, no new IPC, no new argument. The adversarial
  pass stays tabled to the round before stable.
- Each new guard went red under its own mutant: 35 for the break table (34
  killed; the one that survived, dropping the check for a space after the
  character, changes no reading because the word split already stops
  there), 16 for the time-out guards (one survivor was a redundant
  non-empty check, removed from the code; one was a missing case, the
  answer count, added, and red under its mutant now).
- CI: dispatched once on this round's final tip with the helper, the
  Windows tests and the rc at 0.172.0; the result is in the lane's report.

### Review round 6 (the Opus recheck of round 5: three NITs, all words)

- NIT 1: the list of what is still unread named only Chinese and Japanese
  folders, while the reader takes every character past ASCII as one letter
  (a dash such as U+2013 or U+2014 is cut after by Codex and read as no
  break). The Feature Guide's known issue and its pinned test, the changelog
  line and `CHANGELOG.md`, the round 5 list above, ADR-037's #582 note and
  the break-table comment in `codex-screen.ts` now say it: a cut beside a
  character of the folder that is not a letter (accented ones count as
  letters), digit or ordinary punctuation (Chinese, Japanese, a long
  dash). The same finding's
  small point is fixed: a folder read after its drive letter is one outside
  the user folder (`F:`, `C:\src`), not only one on another drive.
- NIT 2: the real owner-only suite's 150 s budget said it was one
  ask-again's room, which this suite never uses (each case asks the rule
  directly, one Windows PowerShell call per ask, and a call ended at its
  limit still fails its case). The comment, the round 5 line above and
  ADR-037's last bullet now say the true reason: up to six real calls a
  case, each bounded at 30 s by the rule, which on a slow runner can each
  end in time and add up past a case's own bound (run 48680785804 ended its
  first case at 30000 ms); the cold start is the warm-up's job. The ADR no
  longer says the callers' outcomes are unchanged: a check that ran past its
  limit is asked once more instead of read as a refusal.
- NIT 3: the user guide's sandbox bullet is re-wrapped to the file's width
  (same words).
- Words only: no behaviour change, no new guard, no mutant. The pinned
  Feature Guide test carries the new wording. No file outside the lane's list
  was touched this round, and nothing on a security-sensitive path (ADR-009
  note for planning #320: none this round).
- CI: dispatched once on this round's final tip with the helper, the
  Windows tests and the rc at 0.172.0; the result is in the lane's report.

### Review round 7 (the Opus recheck of round 6: two NITs, both words)

- NIT 1: round 6 said flatly that a folder with characters other than
  plain English letters, digits and ordinary punctuation is not read when
  cut beside one; an accented letter is read (Codex gives it the letter
  class, as the reader does). The Feature Guide's known issue and its
  pinned test, the changelog line and `CHANGELOG.md`, the round 5 and
  round 6 lines above and ADR-037's #582 note now say: characters other
  than letters (accented ones too), digits and ordinary punctuation (such
  as Chinese or Japanese characters, or a long dash), cut beside one. The
  `codex-screen.ts` comments were already right and are unchanged.
- NIT 2: the round 5 NIT 3 line now says each real call is bounded at 30 s
  by the rule, not ended by it.
- Words only: no behaviour change, no new guard, no mutant. Nothing on a
  security-sensitive path (ADR-009 note for planning #320: none this
  round).
- CI: dispatched once on this round's final tip with the helper, the
  Windows tests and the rc at 0.172.0; the result is in the lane's report.
