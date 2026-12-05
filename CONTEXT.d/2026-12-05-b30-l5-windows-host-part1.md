## 2026-12-05 -- beta.30 lane L5 part 1: the Windows script table, the Windows probe, the exec's status reader and user name rule, and planning #531 (steps L5.1, L5.2, L5.7, L5.8)

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas with every section 13 default standing. Lane L5 builds the app side of a Windows host.
This part is steps L5.1, L5.2, L5.7 and L5.8 (planning #531), in that order. Not here: part 2
(L5.3 to L5.6: install, commit, the helper's own scripts, the caller that picks a probe, the
Machines card and Add for Windows), which waits for the S3/S4 mockup v2 build brief.

What changed, and why:

- L5.1 A second script table, `src/main/remote-helper/scripts-windows.ts`, beside `scripts.ts`
  (C1, C2, C3). A Windows command is `powershell.exe -NoProfile -NonInteractive -InputFormat
  None -EncodedCommand <base64 of UTF-16LE>`, the same text under every ssh shell there (cmd,
  powershell, pwsh, Git Bash). The script's first statement is `$ErrorActionPreference =
  'Stop'`; it ends only through its closing step, which writes `AICC-EXIT <nonce> <status>` to
  standard error through .NET and exits. The values line holds only values that match their
  allow-lists; the body calls no cmdlet (a Restricted policy blocks them, fact F15) and keeps
  to 2900 characters, so the command stays under cmd's 8152 (fact F7). A machine in
  ConstrainedLanguage mode answers `language` and a refusal, never a .NET call (fact F8).
  `host-scripts.ts` picks the table by the machine's flavour; a Windows machine asked for a
  script its table does not have yet is refused before ssh starts, naming the step that adds
  it. Only the probe is in the table in this part.
  A change from C3's text, recorded for the plan's owner: C3 moves an over-budget script's
  text to standard input under a short fixed loader; no loader is built, and an over-budget
  script is refused before ssh starts. F7 found the budget holding (its fallback "not
  needed"), the probe is the longest script of this part (2806 of 2900 characters), and
  standard input is the upload's, the bridge's and the run mode's own stream (C1), which F4
  found right only when written before the script reads; a helper that inherits the handle
  (the bridge) cannot follow a loader that has read ahead of it. The rule handed to part 2:
  every Windows script keeps within the budget, and a step whose work does not fit splits it
  over more execs (as L5.3's upload in checked chunks does, F4's fallback); a loader only for
  a script that reads no standard input of its own, on L5.3's reader of it; a script that can
  do neither is a plan change.
- L5.2 The Windows probe reads, all as hex: the system, the process's and the machine's
  architecture (an x64 answer on an arm64 PC shows as such, C8), Windows' name and build
  (`os-release.ts` `windowsRelease`: Windows 10, 11 or Server and the feature update), the
  account and its profile and local application data folders, SystemRoot (never Path), which
  of the 21 required variable names the logon lacks (C11), the OpenSSH default shell,
  PowerShell's version, and where each CLI asked for is. It writes nothing; its text is pinned
  by hash. `windows-probe.ts` reads it strictly: one line that is not hex refuses the whole
  answer. The sh probe gains two reads (C4): the kernel release and whether ssh's connection
  variable is set, which tell WSL behind a Windows ssh server (refused) from a distribution's
  own ssh server (Linux).
- L5.7 `ssh-exec.ts`: `runScript` and `openScriptStream` take the machine's flavour. A Windows
  exec's code is read from its closing line (its own nonce, the last such line, looked for in
  the last 1 KiB of standard error first, then the first 64 KiB): the line's status for 0 to
  254, else 1, never 0 with no line; ssh's own 255, a forced end and a status outside 0 to 255
  stay as they are. A POSIX exec's status is untouched. An exit outside 0 to 255 with no line
  on a Windows machine is worded as either side's. The user name rule (C14) takes letters and
  digits of any script, combining marks, a space and one backslash inside the name, up to 64
  code points, never a dash right after a space (OpenSSH from 9.6 refuses that in a user name
  given on its command line); its refusal says what a name may hold.
- L5.8 (planning #531) Every CLI lookup of the sh probe, the exec's and the login shell's -il
  run's, is `(unalias <cli>; unset -f <cli>; command -v <cli>) 2>/dev/null`, so an rc file's
  function or alias of the name no longer hides the CLI; the version reads run the program
  through `$W` (`command` where there is no timeout). A machine whose Check passed with no
  Claude Code found says so in one quiet line on its card. And the tab: with "Remote sessions
  through the session helper" on, a tab whose start takes the usual SSH path, for any reason
  the route or the launch gives, says why in one line above its terminal, where a Switch
  account's note goes (main sends it on the tab's own `pty:usualPathNote` channel before the
  usual path starts; `pty-manager.ts` is not touched and still takes null as that path).
  Nothing is sent while the switch is off. A suite for the Linux and macOS jobs runs the
  probe's own lookup lines on real shells (sh, bash, zsh, dash where present) with the name
  shadowed by a function and by an alias.

A decision beyond the plan's text (C4), for the plan's owner to add to C4 or to reject: a
refusal of the sh probe at one of its three home checks that read a folder's owner or access
(`home-not-yours`, `home-open-to-others`, `home-folder-owner`) also tries the Windows probe
next. Those checks run before the probe's `os` line, Git Bash reads a Windows folder's owner
and access through its own mapping, and an administrator's profile folder is owned by
BUILTIN\Administrators (fact F9), so on a Windows machine whose ssh shell is Git Bash C4's
MINGW branch would never be reached. The home checks of the folder's shape refuse at once,
as before. If the Windows probe gives no answer, the sh refusal stands. The rule for the
caller (L5.4): that second exec reuses the first exec's sign-in and never asks the user
again; one that would ask is not run, and the sh refusal stands.

ADR-009 notes for the security-sensitive parts (planning #320; plan section 9, items 1, 10, 12,
14 and 15, and one new main-to-renderer channel): the ssh argv keeps its shape. The command is
one argument of ssh's; the user name is one argument of its own after `-l`, with `--` before the
host; ssh starts with no shell. The wider user name rule is still a positive list. It never
takes a leading dash, a control or format character, a quote, other punctuation, a leading or
trailing space or backslash, or a second backslash, so the name cannot become an option, cannot
split, and Windows argument quoting of a name never meets a backslash before a quote. The name
is never part of a command sent to a host nor a script value. The Windows values are checked
against their allow-lists before they are written into the script, and nothing a host printed
reaches a command line. The status line is read only with the exec's own nonce; a line it cannot
read gives 1, never 0. Item 10: `powershell.exe` is found by name, by the outer shell's own
search (C1: the same command text under every shell); under cmd.exe that search looks in the
exec's starting folder, the account's profile folder, before Path, so what runs is what the
account itself has there or on its Path. The app adds no folder to that search, and nothing in
this part writes on the host. Item 12: the probe's architecture answers are kept as short words
(`AMD64`, `ARM64`) and are only ever compared by equality when a row is chosen; no row is chosen
from them in this part. Item 14: the probe writes nothing and starts nothing (its text is pinned
by hash and tested for it), so a system mismatch found at Add stops before any write; the
consent per system is L5.4's. A dash right after a space is now refused in a user name, as
OpenSSH's own check does. OpenSSH from 10.6 also refuses a backslash and a dollar sign in a user
name on its command line: with such an ssh on the app's machine a `DOMAIN\user` name, which C14
takes, fails at ssh in ssh's words, while `user@domain`, which C14 takes too, signs in. The new
channel `pty:usualPathNote` carries one line of main's own words with the route's reason to the
tab; the preload passes only a string of 1 to 1000 characters to the callback, the view shows it
through `terminalNoteLine` (controls and spoofing characters replaced), and nothing goes from
the renderer to main on it. The adversarial pass for these items is owed before stable (tabled
for betas by the owner's rule).

Open points: the caller that passes the CLI names to the Windows probe and runs the C4 order is
L5.4 (part 2), with the sign-in rule above. The C3 and C4 records above wait for the plan
owner's word. The Windows version on the card waits for the card's system name (L9/S3). The
Windows rows for the probe's architecture answer are L3's.

Review fix round (one Opus review, nine findings): the #531 tab half built (above); the C3
change recorded and its rule handed to part 2; the C4 branch narrowed to the owner and access
checks and its caller's sign-in rule written down; the real-shell suite added; the no-Claude
Code card line's comment put back in order; an unused reason dropped from a table test; the
item 10, 12 and 14 notes added; a dash right after a space refused in a user name. A commit
subject of the first round fails commitlint's subject case (it starts with "Windows"); it is
not rewritten (no amend), only the PR title is checked, and every commit of this round was
checked with commitlint before it was made.
