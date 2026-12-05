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
  code points; its refusal says what a name may hold.
- L5.8 (planning #531) Every CLI lookup of the sh probe, the exec's and the login shell's -il
  run's, is `(unalias <cli>; unset -f <cli>; command -v <cli>) 2>/dev/null`, so an rc file's
  function or alias of the name no longer hides the CLI; the version reads run the program
  through `$W` (`command` where there is no timeout). A machine whose Check passed with no
  Claude Code found says so in one quiet line on its card.

A decision beyond the plan's text (C4): a refusal of the sh probe at a home folder check also
tries the Windows probe next, because Git Bash's owner mapping can refuse there before the
probe's `os` line. If the Windows probe gives no answer, the sh refusal stands.

ADR-009 notes for the security-sensitive parts (planning #320; plan section 9, items 1, 10, 12,
14 and 15): the ssh argv keeps its shape. The command is one argument of ssh's; the user name
is one argument of its own after `-l`, with `--` before the host; ssh starts with no shell. The
wider user name rule is still a positive list. It never takes a leading dash, a control or
format character, a quote, other punctuation, a leading or trailing space or backslash, or a
second backslash, so the name cannot become an option, cannot split, and Windows argument
quoting of a name never meets a backslash before a quote. The name is never part of a command
sent to a host nor a script value. The Windows values are checked against their allow-lists
before they are written into the script, and nothing a host printed reaches a command line.
The status line is read only with the exec's own nonce; a line it cannot read gives 1, never
0. The adversarial pass for these items is owed before stable (tabled for betas by the owner's
rule).

Open points: the caller that passes the CLI names to the Windows probe and runs the C4 order is
L5.4 (part 2). The tab half of #531, where the route's reason reaches the renderer, is in other
lanes' files (reported in the lane's return). The Windows version on the card waits for the
card's system name (L9/S3). The Windows rows for the probe's architecture answer are L3's.
